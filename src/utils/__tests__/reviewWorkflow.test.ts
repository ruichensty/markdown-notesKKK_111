import { afterEach, describe, expect, it, vi } from "vitest";
import { runReviewWorkflow } from "../reviewWorkflow";
const config = { baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "deepseek-flash" };
const note = { id: "n1", title: "待审笔记", content: "# 标题\n需要审核的正文" };
const stream = () => new Response('data: {"choices":[{"delta":{"content":"审核报告"}}]}\n\ndata: [DONE]\n\n');
const options = (rules = new File(["必须包含标题"], "rules.md")) => ({ note, rules, prompt: "逐条审核", recheck: false, config, signal: new AbortController().signal, onStage: vi.fn(), onDelta: vi.fn() });
afterEach(() => vi.unstubAllGlobals());
describe("review workflow", () => {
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
    await runReviewWorkflow(options(new File(["binary"], "rules.docx")));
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
    await runReviewWorkflow({ ...options(new File(["pdf"], "rules.pdf")), config: { ...config, baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-flash" } });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/ai/zhipu/files/parser/sync");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).messages[1].content).toContain("智谱解析规则");
  });
  it("rejects an unsupported file model before uploading", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(runReviewWorkflow({ ...options(new File(["pdf"], "rules.pdf")), config: { ...config, model: "deepseek-chat" } })).rejects.toThrow("deepseek-flash");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not truncate overlong notes or send cancelled tasks", async () => {
    await expect(runReviewWorkflow({ ...options(), note: { ...note, content: "a".repeat(60001) } })).rejects.toThrow("60000");
    const controller = new AbortController(); controller.abort();
    await expect(runReviewWorkflow({ ...options(), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
