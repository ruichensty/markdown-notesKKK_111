import { afterEach, describe, expect, it, vi } from "vitest";
import { pythonSandboxHtml, runPythonStep, validPythonStep } from "../pythonRunner";

const input = {note: {title: "笔记", content: "正文"}, rules: "规则", report: "报告"};
afterEach(() => { vi.useRealTimers(); document.querySelectorAll("iframe").forEach(frame => frame.remove()); });
const message = (frame: HTMLIFrameElement, type: string, extra = {}) => {
  const id = JSON.parse(frame.srcdoc.match(/const id = ("[^"]+");/)![1]);
  window.dispatchEvent(new MessageEvent("message", {source: frame.contentWindow, data: {id, type, ...extra}}));
};
describe("browser Python runner", () => {
  it("uses an opaque sandbox, fixed runtime and restricted network policy", () => {
    const html = pythonSandboxHtml("test-id");
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("/python-runtime/");
    expect(html).not.toContain("cdn.jsdelivr.net");
    expect(html).not.toContain("allow-same-origin");
    expect(validPythonStep({enabled: true, code: " "})).toBe(false);
    expect(validPythonStep({enabled: true, code: "x".repeat(20001)})).toBe(false);
  });
  it("isolates messages, bounds logs and removes the execution frame on success", async () => {
    const log = vi.fn();
    const promise = runPythonStep({code: "output = inputs['report']", input, signal: new AbortController().signal, onLog: log});
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    window.dispatchEvent(new MessageEvent("message", {data: {type: "result", text: "forged"}}));
    expect(frame.isConnected).toBe(true);
    message(frame, "runtime-ready"); message(frame, "log", {text: "a".repeat(30000)}); message(frame, "log", {text: "extra"});
    message(frame, "result", {text: "完成报告"});
    message(frame, "stopped");
    await expect(promise).resolves.toBe("完成报告");
    expect(log).toHaveBeenCalledOnce(); expect(log.mock.calls[0][0]).toHaveLength(20000);
    expect(frame.isConnected).toBe(false);
  });
  it("terminates on cancellation and does not start already cancelled executions", async () => {
    const controller = new AbortController();
    const promise = runPythonStep({code: "while True: pass", input, signal: controller.signal});
    const frame = document.querySelector("iframe")!;
    controller.abort();
    message(frame, "stopped");
    await expect(promise).rejects.toMatchObject({name: "AbortError"});
    expect(document.querySelector("iframe")).toBeNull();
    await expect(runPythonStep({code: "output='x'", input, signal: controller.signal})).rejects.toMatchObject({name: "AbortError"});
  });
  it("times out execution even if a script repeats ready messages", async () => {
    vi.useFakeTimers();
    const promise = runPythonStep({code: "while True: pass", input, signal: new AbortController().signal});
    const rejection = expect(promise).rejects.toThrow("超过 10 秒");
    const frame = document.querySelector("iframe")!;
    message(frame, "runtime-ready");
    await vi.advanceTimersByTimeAsync(9000); message(frame, "runtime-ready");
    await vi.advanceTimersByTimeAsync(2001); await rejection;
    expect(vi.getTimerCount()).toBe(0);
  });
  it("times out unavailable runtime downloads and reports Python errors", async () => {
    vi.useFakeTimers();
    const promise = runPythonStep({code: "output='x'", input, signal: new AbortController().signal});
    const rejection = expect(promise).rejects.toThrow("加载超时");
    await vi.advanceTimersByTimeAsync(91001); await rejection;
    const next = runPythonStep({code: "raise ValueError('bad')", input, signal: new AbortController().signal});
    message(document.querySelector("iframe")!, "error", {text: "ValueError: bad"});
    message(document.querySelector("iframe")!, "stopped");
    await expect(next).rejects.toThrow("ValueError: bad");
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
