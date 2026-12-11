import { afterEach, describe, expect, it, vi } from "vitest";
import { streamAiCompletion } from "../aiClient";
import { readAiStream } from "../aiStream";
import { fetchAiWithTimeout } from "../aiTransport";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const frame = (content: string, reason?: string) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: reason }] })}\n\n`;
const encoder = new TextEncoder();
const opts = () => ({ baseUrl: "https://example.test/v1", apiKey: "test", model: "test", messages: [], signal: new AbortController().signal, onDelta: vi.fn() });

describe("AI stream framing", () => {
  it("decodes split Chinese UTF-8 and CRLF including an unterminated final event", async () => {
    const bytes = encoder.encode((frame("你好") + "data: [DONE]").replaceAll("\n", "\r\n"));
    let position = 0;
    const response = new Response(new ReadableStream({ pull(output) {
      if (position === bytes.length) output.close();
      else output.enqueue(bytes.slice(position, ++position));
    } }));
    const delta = vi.fn();
    await expect(readAiStream(response, delta)).resolves.toBe("你好");
    expect(delta).toHaveBeenCalledWith("你好");
  });

  it("accepts multi-line SSE data, heartbeat comments and adjacent single-line frames", async () => {
    const text = ': heartbeat\n\ndata: {"choices":\ndata: [{"delta":{"content":"A"}}]}\n\n' + frame("B").trimEnd() + '\ndata: [DONE]';
    await expect(readAiStream(new Response(text), vi.fn())).resolves.toBe("AB");
  });

  it("stops at a completion marker without waiting for the server to close", async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ start(output) { output.enqueue(encoder.encode(frame("完成", "stop"))); }, cancel }));
    const finish = vi.fn();
    await expect(readAiStream(response, vi.fn(), finish)).resolves.toBe("完成");
    expect(cancel).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledWith("stop");
  });

  it.each([
    [frame("部分"), "incomplete"],
    [frame("部分", "length"), "incomplete"],
    [frame("部分") + "data: broken\n\n", "protocol"],
    [frame("部分") + 'data: {"error":{"message":"服务故障"}}\n\n', "server"],
    [frame("部分") + 'event: error\ndata: {"message":"故障"}\n\n', "server"],
  ])("preserves partial output and reports failure: %s", async (text, kind) => {
    const delta = vi.fn();
    await expect(readAiStream(new Response(text), delta)).rejects.toMatchObject({ kind });
    expect(delta).toHaveBeenCalledWith("部分");
  });

  it("rejects an empty completed response", async () => {
    await expect(readAiStream(new Response("data: [DONE]\n\n"), vi.fn())).rejects.toMatchObject({ kind: "incomplete" });
  });

  it("supports a compatible JSON completion response", async () => {
    const response = new Response(JSON.stringify({ choices: [{ message: { content: "正文" }, finish_reason: "stop" }] }), { headers: { "content-type": "application/json" } });
    await expect(readAiStream(response, vi.fn())).resolves.toBe("正文");
  });

  it("propagates consumer failures instead of silently dropping them", async () => {
    await expect(readAiStream(new Response(frame("内容", "stop")), () => { throw new Error("显示失败"); })).rejects.toThrow("显示失败");
  });
});

describe("AI request deadlines", () => {
  it("times out waiting for headers and aborts the actual request without retrying", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const result = expect(streamAiCompletion({ ...opts(), timeouts: { responseMs: 50 } })).rejects.toMatchObject({ kind: "timeout", message: expect.stringContaining("未响应") });
    await vi.advanceTimersByTimeAsync(51);
    await result;
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("times out a stalled stream while keeping the text already emitted", async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(output) { output.enqueue(encoder.encode(frame("已收到"))); }, cancel }))));
    const options = opts();
    const result = expect(streamAiCompletion({ ...options, timeouts: { idleMs: 50 } })).rejects.toMatchObject({ kind: "timeout", message: expect.stringContaining("没有新数据") });
    await vi.advanceTimersByTimeAsync(51);
    await result;
    expect(options.onDelta).toHaveBeenCalledWith("已收到");
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("enforces a total deadline even with regular heartbeats", async () => {
    vi.useFakeTimers();
    let output!: ReadableStreamDefaultController<Uint8Array>;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream({ start(value) { output = value; } }))));
    const result = expect(streamAiCompletion({ ...opts(), timeouts: { totalMs: 100, idleMs: 60 } })).rejects.toMatchObject({ kind: "timeout", message: expect.stringContaining("总时长") });
    await vi.advanceTimersByTimeAsync(40);
    output.enqueue(encoder.encode(": heartbeat\n\n"));
    await vi.advanceTimersByTimeAsync(40);
    output.enqueue(encoder.encode(": heartbeat\n\n"));
    await vi.advanceTimersByTimeAsync(21);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("distinguishes a manual stop from a timeout after response headers", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream())));
    const controller = new AbortController();
    const response = await fetchAiWithTimeout("https://example.test", { signal: controller.signal });
    const result = expect(response.text()).rejects.toMatchObject({ kind: "abort" });
    controller.abort();
    await result;
  });

  it("covers non-streaming JSON body stalls", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new ReadableStream())));
    const response = await fetchAiWithTimeout("https://example.test", { signal: new AbortController().signal }, { idleMs: 40 });
    const result = expect(response.json()).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(41);
    await result;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears request timers after normal completion", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(frame("完成", "stop"))));
    await expect(streamAiCompletion(opts())).resolves.toBe("完成");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start a request when already cancelled", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController(); controller.abort();
    await expect(streamAiCompletion({ ...opts(), signal: controller.signal })).rejects.toMatchObject({ kind: "abort" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
