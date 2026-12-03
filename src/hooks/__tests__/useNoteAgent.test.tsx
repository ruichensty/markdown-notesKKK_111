import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useNoteAgent } from "../useNoteAgent";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: {
      content: null,
      tool_calls: [{ id: "c1", type: "function", function: { name: "create_note", arguments: JSON.stringify({ title: "任务", content: "正文" }) } }],
    } }] })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "已处理" } }] })));
  vi.stubGlobal("fetch", fetchMock);
  const host = { getNotes: () => [], applyChange: vi.fn(async () => ({ id: "new", message: "已保存" })) };
  const config = { baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "test" };
  const hook = renderHook(() => useNoteAgent(config, host));
  const controller = new AbortController();
  const onDelta = vi.fn();
  return { ...hook, host, controller, onDelta, fetchMock };
}

describe("useNoteAgent", () => {
  it("limits scoped analysis to selected content and blocks other reads and writes", async () => {
    const test = setup();
    const getNotes = vi.spyOn(test.host, "getNotes");
    test.fetchMock.mockReset()
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [
        { id: "r1", type: "function", function: { name: "read_note", arguments: JSON.stringify({ noteId: "selected" }) } },
        { id: "r2", type: "function", function: { name: "read_note", arguments: JSON.stringify({ noteId: "other-note" }) } },
        { id: "w1", type: "function", function: { name: "create_note", arguments: JSON.stringify({ title: "不应创建", content: "正文" }) } },
      ] } }] })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "分析完成" } }] })));
    await act(async () => {
      await test.result.current.run([{ role: "user", content: "分析所选范围" }], test.controller.signal, test.onDelta, {
        noteId: "selected", mode: "selection", title: "指定笔记", content: "只允许这段", label: "第 2–2 行", sourceStart: 10, sourceEnd: 16, totalChars: 6, sentChars: 6, truncated: false,
      });
    });
    const first = JSON.parse(test.fetchMock.mock.calls[0][1].body);
    expect(first.tools).toHaveLength(2);
    const second = JSON.parse(test.fetchMock.mock.calls[1][1].body);
    const results = second.messages.filter((message: { role: string }) => message.role === "tool").map((message: { content: string }) => JSON.parse(message.content));
    expect(results[0].content).toBe("只允许这段");
    expect(results[1].error).toContain("不存在");
    expect(results[2].error).toContain("指定范围分析");
    expect(test.host.applyChange).not.toHaveBeenCalled();
    expect(getNotes).not.toHaveBeenCalled();
    expect(test.result.current.pendingChange).toBeNull();
  });

  it("waits for confirmation before persisting and then clears the pending preview", async () => {
    const test = setup();
    let task!: Promise<void>;
    act(() => { task = test.result.current.run([{ role: "user", content: "创建任务" }], test.controller.signal, test.onDelta); });
    await waitFor(() => expect(test.result.current.pendingChange?.title).toBe("任务"));
    expect(test.host.applyChange).not.toHaveBeenCalled();
    await act(async () => { test.result.current.decide(true); await task; });
    expect(test.host.applyChange).toHaveBeenCalledOnce();
    expect(test.result.current.pendingChange).toBeNull();
    expect(test.result.current.steps[0].status).toBe("done");
    expect(test.onDelta).toHaveBeenCalledWith("已处理");
  });

  it("aborts a pending approval without a write or a lingering confirmation", async () => {
    const test = setup();
    let task!: Promise<void>;
    act(() => { task = test.result.current.run([{ role: "user", content: "创建任务" }], test.controller.signal, test.onDelta); });
    const rejected = expect(task).rejects.toMatchObject({ name: "AbortError" });
    await waitFor(() => expect(test.result.current.pendingChange).not.toBeNull());
    await act(async () => { test.controller.abort(); await rejected; });
    expect(test.host.applyChange).not.toHaveBeenCalled();
    expect(test.result.current.pendingChange).toBeNull();
    expect(test.result.current.steps[0].detail).toBe("已停止");
    act(() => test.result.current.decide(true));
    expect(test.host.applyChange).not.toHaveBeenCalled();
  });
});
