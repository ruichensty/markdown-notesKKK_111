import { afterEach, describe, expect, it, vi } from "vitest";
import { runReviewWorkflow, prepareReviewRules } from "../reviewWorkflow";
const config = { baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "deepseek-flash" };
const note = { id: "n1", title: "待审笔记", content: "# 标题\n需要审核的正文" };
const stream = () => new Response('data: {"choices":[{"delta":{"content":"审核报告"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
const options = (rules = new File(["必须包含标题"], "rules.md")) => ({ note, rules, prompt: "逐条审核", recheck: false, config, confirmedRules: { file: rules, text: "必须包含标题", method: "local" as const }, signal: new AbortController().signal, onStage: vi.fn(), onDelta: vi.fn() });
afterEach(() => vi.unstubAllGlobals());
describe("review workflow", () => {
  it("does not save responses without confirmed completion as checkpoints", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"部分输出"}}]}\n\n')));
    const onCheckpoint = vi.fn(async () => {});
    await expect(runReviewWorkflow({ ...options(), onCheckpoint })).rejects.toMatchObject({ kind: "incomplete" });
    expect(onCheckpoint).not.toHaveBeenCalled();
  });
  it("resumes a failed recheck using a completed initial report without rerunning initial audit", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream()); vi.stubGlobal("fetch", fetchMock);
    const input = options();
    const onCheckpoint = vi.fn(async () => {});
    await runReviewWorkflow({ ...input, recheck: true, checkpoint: { initialReport: "已完成的初审" }, onCheckpoint });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(input.onStage.mock.calls.map(call => call[0])).toEqual([0, 1, 3, 4]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages.at(-2).content).toBe("已完成的初审");
    expect(onCheckpoint).toHaveBeenLastCalledWith({ initialReport: "已完成的初审", finalReport: "审核报告" });
  });
  it("persists initial success before a later node can fail", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(stream()).mockResolvedValueOnce(new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const onCheckpoint = vi.fn(async () => {});
    await expect(runReviewWorkflow({ ...options(), recheck: true, onCheckpoint })).rejects.toThrow();
    expect(onCheckpoint).toHaveBeenCalledOnce();
    expect(onCheckpoint).toHaveBeenCalledWith({ initialReport: "审核报告" });
  });
  it("restores a final checkpoint without another model request", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(runReviewWorkflow({ ...options(), checkpoint: { initialReport: "初审", finalReport: "最终报告" } })).resolves.toBe("最终报告");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not advance to recheck if checkpoint persistence fails", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream()); vi.stubGlobal("fetch", fetchMock);
    await expect(runReviewWorkflow({ ...options(), recheck: true, onCheckpoint: async () => { throw new Error("检查点保存失败"); } })).rejects.toThrow("检查点保存失败");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("rejects truncated DeepSeek extraction and still removes its uploaded file", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: "file-api-truncated" })))
      .mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"部分规则"},"finish_reason":"length"}]}\n\n'))
      .mockResolvedValueOnce(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(prepareReviewRules(options(new File(["binary"], "rules.pdf")))).rejects.toThrow("截断");
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
  });
  it("does not send any request without confirmed rules", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(runReviewWorkflow({ ...options(), confirmedRules: undefined })).rejects.toThrow("先预览");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("reads UTF-8 text locally for preview", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const prepared = await prepareReviewRules(options());
    expect(prepared.text).toBe("必须包含标题");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses the edited confirmed text without parsing a file again", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream()); vi.stubGlobal("fetch", fetchMock);
    const input = options();
    input.confirmedRules.text = "人工修订的规则";
    await runReviewWorkflow(input);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).messages[1].content).toContain("人工修订的规则");
  });
  it("sends only the selected note and rule text and returns a report", async () => {
    const fetchMock = vi.fn().mockResolvedValue(stream());
    vi.stubGlobal("fetch", fetchMock);
    const input = options();
    await expect(runReviewWorkflow(input)).resolves.toBe("审核报告");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.tools).toBeUndefined();
    expect(body.messages[1].content).toContain("必须包含标题");
    expect(body.messages[1].content).toContain("1: # 标题");
    expect(input.onStage.mock.calls.map(call => call[0])).toEqual([0, 1, 2, 4]);
  });
  it("runs an optional second review", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => stream());
    vi.stubGlobal("fetch", fetchMock);
    await runReviewWorkflow({ ...options(), recheck: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.messages.at(-2).content).toBe("审核报告");
    expect(body.messages.at(-1).content).toContain("二次复核");
  });
  it("uploads DeepSeek document rules and cleans up the remote file", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: "file-api-test" }))).mockResolvedValueOnce(stream()).mockResolvedValueOnce(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    const prepared = await prepareReviewRules({ ...options(new File(["binary"], "rules.docx")) });
    expect(prepared).toMatchObject({ text: "审核报告", method: "deepseek-ai" });
    const form = fetchMock.mock.calls[0][1].body as FormData;
    expect(form.get("purpose")).toBe("text_recognition");
    expect(form.get("expires_after[seconds]")).toBe("3600");
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.messages[1].content).toContainEqual({ type: "file", file_id: "file-api-test" });
    expect(fetchMock.mock.calls[2][1].method).toBe("DELETE");
  });
  it("uses Zhipu cloud parsing before the model call", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ status: "succeeded", content: "智谱解析规则" }))).mockResolvedValueOnce(stream());
    vi.stubGlobal("fetch", fetchMock);
    const prepared = await prepareReviewRules({ ...options(new File(["pdf"], "rules.pdf")), config: { ...config, baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" } });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/ai/zhipu/files/parser/sync");
    expect(prepared.text).toBe("智谱解析规则");
  });
  it("rejects an unsupported file model before uploading", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(prepareReviewRules({ ...options(new File(["pdf"], "rules.pdf")), config: { ...config, model: "deepseek-chat" } })).rejects.toThrow("deepseek-flash");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not truncate overlong notes or send cancelled tasks", async () => {
    await expect(runReviewWorkflow({ ...options(), note: { ...note, content: "a".repeat(60001) } })).rejects.toThrow("60000");
    const controller = new AbortController(); controller.abort();
    await expect(runReviewWorkflow({ ...options(), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
