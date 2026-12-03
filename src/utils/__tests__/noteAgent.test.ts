import { afterEach, describe, expect, it, vi } from "vitest";
import { runNoteAgent, type AgentChange, type AgentNote } from "../noteAgent";

const original: AgentNote = { id: "n1", title: "会议记录", content: "会议结论：下周发布。" };
const call = (name: string, args: unknown, id = "call1") => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });
const response = (toolCalls?: unknown[], content = "已完成") => new Response(JSON.stringify({ choices: [{ message: { content: toolCalls ? null : content, tool_calls: toolCalls } }] }));

function setup(responses: Response[]) {
  let notes = [{ ...original }];
  const fetchMock = vi.fn();
  responses.forEach(value => fetchMock.mockResolvedValueOnce(value));
  vi.stubGlobal("fetch", fetchMock);
  const applyChange = vi.fn(async (change: AgentChange) => {
    const id = change.noteId ?? "new";
    const updated = { id, title: change.title, content: change.content };
    notes = change.noteId ? notes.map(note => note.id === id ? updated : note) : [...notes, updated];
    return { id, message: "已保存" };
  });
  const confirm = vi.fn(async () => true);
  const onStep = vi.fn();
  const controller = new AbortController();
  const options = {
    config: { baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "test" },
    messages: [{ role: "user", content: "整理会议笔记" }],
    host: { getNotes: () => notes, applyChange },
    confirm,
    signal: controller.signal,
    onStep,
  };
  return { options, fetchMock, applyChange, confirm, controller, onStep, changeNote: () => { notes[0] = { ...notes[0], content: "用户继续编辑" }; } };
}

afterEach(() => vi.unstubAllGlobals());

describe("note Agent", () => {
  it("can write into an empty note using an approved append", async () => {
    const test = setup([response([call("read_note", { noteId: "n1" })]), response([call("update_note", { noteId: "n1", appendText: "# 新正文" })]), response()]);
    test.options.host.getNotes = () => [{ ...original, content: "" }];
    await runNoteAgent(test.options);
    expect(test.applyChange).toHaveBeenCalledWith(expect.objectContaining({ noteId: "n1", content: "# 新正文" }), test.controller.signal);
  });

  it("locates the current note without uploading its body before a read", async () => {
    const test = setup([response()]);
    Object.assign(test.options.host, { getCurrentNote: () => ({ id: original.id, title: original.title }) });
    await runNoteAgent(test.options);
    const body = JSON.parse(test.fetchMock.mock.calls[0][1].body);
    expect(body.messages[1].content).toContain(original.id);
    expect(body.messages[1].content).toContain(original.title);
    expect(JSON.stringify(body.messages)).not.toContain(original.content);
  });

  it("limits oversized tool batches before executing any actions", async () => {
    const test = setup([response(Array.from({ length: 17 }, (_, i) => call("search_notes", { query: "" }, `c${i}`)))]);
    await expect(runNoteAgent(test.options)).rejects.toThrow("工具调用上限");
    expect(test.onStep).not.toHaveBeenCalled();
  });

  it("searches, reads and creates a note after approval, then reports the actual result", async () => {
    const test = setup([
      response([call("search_notes", { query: "会议" })]),
      response([call("read_note", { noteId: "n1" })]),
      response([call("create_note", { title: "待办", content: "- [ ] 下周发布" })]),
      response(undefined, "已创建待办"),
    ]);
    await expect(runNoteAgent(test.options)).resolves.toBe("已创建待办");
    expect(test.confirm).toHaveBeenCalledOnce();
    expect(test.applyChange).toHaveBeenCalledWith({ noteId: null, before: null, title: "待办", content: "- [ ] 下周发布" }, test.controller.signal);
    const secondRequest = JSON.parse(test.fetchMock.mock.calls[1][1].body);
    const searchResult = JSON.parse(secondRequest.messages.at(-1).content);
    expect(searchResult.notes).toEqual([{ id: "n1", title: "会议记录" }]);
    expect(secondRequest.tools).toHaveLength(4);
    const finalRequest = JSON.parse(test.fetchMock.mock.calls[3][1].body);
    expect(JSON.parse(finalRequest.messages.at(-1).content)).toMatchObject({ approved: true, id: "new", message: "已保存" });
  });

  it("requires reading before updates", async () => {
    const test = setup([response([call("update_note", { noteId: "n1", title: "新标题" })]), response()]);
    await runNoteAgent(test.options);
    expect(test.applyChange).not.toHaveBeenCalled();
    expect(test.confirm).not.toHaveBeenCalled();
    expect(test.onStep).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error", detail: expect.stringContaining("先调用 read_note") }), 0);
  });

  it("uses exact replacements and preserves the original snapshot", async () => {
    const test = setup([
      response([call("read_note", { noteId: "n1" })]),
      response([call("update_note", { noteId: "n1", oldText: "下周", newText: "周五", title: "发布安排" })]), response(),
    ]);
    await runNoteAgent(test.options);
    expect(test.applyChange).toHaveBeenCalledWith({ noteId: "n1", before: original, title: "发布安排", content: "会议结论：周五发布。" }, test.controller.signal);
  });

  it("does not write if the user cancels", async () => {
    const test = setup([response([call("create_note", { title: "新笔记", content: "内容" })]), response()]);
    test.confirm.mockResolvedValue(false);
    await runNoteAgent(test.options);
    expect(test.applyChange).not.toHaveBeenCalled();
    const last = JSON.parse(test.fetchMock.mock.calls[1][1].body).messages.at(-1);
    expect(JSON.parse(last.content).approved).toBe(false);
  });

  it("rejects a write when the note changes during confirmation", async () => {
    const test = setup([response([call("read_note", { noteId: "n1" })]), response([call("update_note", { noteId: "n1", title: "新标题" })]), response()]);
    test.confirm.mockImplementation(async () => { test.changeNote(); return true; });
    await runNoteAgent(test.options);
    expect(test.applyChange).not.toHaveBeenCalled();
    expect(test.onStep).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error", detail: expect.stringContaining("笔记已变化") }), 1);
  });

  it("stops without writing when aborted during confirmation", async () => {
    const test = setup([response([call("create_note", { title: "新笔记", content: "内容" })])]);
    test.confirm.mockImplementation(async () => { test.controller.abort(); return true; });
    await expect(runNoteAgent(test.options)).rejects.toMatchObject({ name: "AbortError" });
    expect(test.applyChange).not.toHaveBeenCalled();
    expect(test.fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    call("delete_note", { noteId: "n1" }),
    call("create_note", { title: "", content: "内容" }),
    call("create_note", { title: "标题", content: 42 }),
    call("search_notes", { query: "", offset: -1 }),
    call("read_note", { noteId: "missing" }),
    { id: "bad", type: "function", function: { name: "create_note", arguments: "{" } },
  ])("returns invalid tool calls as errors without modifying notes: %j", async toolCall => {
    const test = setup([response([toolCall]), response()]);
    await runNoteAgent(test.options);
    expect(test.applyChange).not.toHaveBeenCalled();
    expect(test.onStep).toHaveBeenLastCalledWith(expect.objectContaining({ status: "error" }), 0);
  });

  it("rejects empty or ambiguous replacements", async () => {
    const test = setup([
      response([call("read_note", { noteId: "n1" })]),
      response([call("update_note", { noteId: "n1", oldText: "", newText: "覆盖" })]), response(),
    ]);
    await runNoteAgent(test.options);
    expect(test.applyChange).not.toHaveBeenCalled();
  });

  it("limits agent rounds", async () => {
    const test = setup(Array.from({ length: 8 }, (_, i) => response([call("search_notes", { query: "" }, `c${i}`)])));
    await expect(runNoteAgent(test.options)).rejects.toThrow("轮次上限");
    expect(test.fetchMock).toHaveBeenCalledTimes(8);
  });

  it("surfaces model/API failures instead of pretending a tool ran", async () => {
    const test = setup([new Response(JSON.stringify({ error: { message: "tools not supported" } }), { status: 400 })]);
    await expect(runNoteAgent(test.options)).rejects.toThrow("tools not supported");
    expect(test.applyChange).not.toHaveBeenCalled();
  });
});
