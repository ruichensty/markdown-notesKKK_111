import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ run: vi.fn(), preview: vi.fn(), get: vi.fn(), set: vi.fn(), stored: null as unknown, history: null as unknown }));
vi.mock("@/storage/libraryStorage", () => ({ idbGetSetting: mocks.get, idbSetSetting: mocks.set }));
vi.mock("@utils/reviewWorkflow", () => ({ DEFAULT_REVIEW_PROMPT: "按规则逐条检查", runReviewWorkflow: mocks.run, prepareReviewRules: mocks.preview }));
import { ReviewWorkflow } from "../ReviewWorkflow";
import type { ReviewHistoryRecord } from "@utils/reviewHistory";
const note = { id: "n1", title: "待审核笔记", content: "完整正文" };
async function setup(overrides = {}) {
  const view = render(<ReviewWorkflow notes={[note]} getNotes={() => [note]} preferredNoteId="n1" config={{ baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "deepseek-flash", ...overrides }} onSettings={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "保存配置" })).toBeEnabled());
  return view;
}
async function confirmRules() {
  fireEvent.click(screen.getByRole("button", { name: "预览规则" }));
  await screen.findByLabelText("规则预览（可修改）");
  fireEvent.click(screen.getByLabelText("我已核对规则内容，确认用于审核"));
}
beforeEach(() => {
  mocks.preview.mockReset(); mocks.preview.mockImplementation(async ({ rules }: { rules: File }) => ({ file: rules, text: "预览规则内容", method: "local" })); mocks.run.mockReset(); mocks.get.mockReset(); mocks.set.mockReset(); mocks.stored = null;
  mocks.history = null;
  mocks.get.mockImplementation(async (key: string) => key === "review-history-v1" ? mocks.history : mocks.stored);
  mocks.set.mockImplementation(async (key: string, value: unknown) => { if (key === "review-history-v1") mocks.history = value; else mocks.stored = value; });
});
describe("review workflow UI", () => {
  it('edits failed Python code after remount and preserves original snapshots without AI credentials',async()=>{
    mocks.run.mockImplementationOnce(async options=>{options.onStage(4);await options.onCheckpoint({initialReport:'完整初审',codeInputReport:'保存的复核报告'});throw new Error('旧脚本异常');});
    const view=await setup();
    fireEvent.change(screen.getByLabelText('上传规则文件'),{target:{files:[new File(['规则'],'edit.md')]}});await confirmRules();
    fireEvent.click(screen.getByLabelText('启用 Python 代码节点'));
    const oldCode="raise ValueError('old')";
    fireEvent.change(screen.getByLabelText('Python 代码'),{target:{value:oldCode}});
    fireEvent.click(screen.getByRole('button',{name:'运行审核'}));
    await waitFor(()=>expect((mocks.history as ReviewHistoryRecord[])[0]?.status).toBe('failed'));
    const original=JSON.parse(JSON.stringify((mocks.history as ReviewHistoryRecord[])[0]));
    view.unmount();await setup({apiKey:'',baseUrl:'',model:''});
    fireEvent.change(screen.getByLabelText('审核提示词'),{target:{value:'不应进入旧任务的新提示词'}});
    fireEvent.click(screen.getByRole('button',{name:'审核历史（1）'}));
    fireEvent.click(screen.getByRole('button',{name:'修改代码并继续'}));
    const panel=screen.getByRole('region',{name:'确认继续审核'});
    expect(within(panel).getByLabelText('测试报告')).toHaveValue('保存的复核报告');
    const newCode="output=inputs['report']+'\\n已修正'";
    fireEvent.change(within(panel).getByLabelText('Python 代码'),{target:{value:newCode}});
    mocks.run.mockImplementationOnce(async options=>{await options.onCheckpoint({...options.checkpoint,finalReport:'修正后的最终报告'});return '修正后的最终报告';});
    expect(within(panel).getByRole('button',{name:'使用新代码继续'})).toBeEnabled();
    fireEvent.click(within(panel).getByRole('button',{name:'使用新代码继续'}));
    await waitFor(()=>expect((mocks.history as ReviewHistoryRecord[])[0]?.status).toBe('completed'));
    expect(mocks.run.mock.calls[1][0]).toMatchObject({python:{enabled:true,code:newCode},checkpoint:{initialReport:'完整初审',codeInputReport:'保存的复核报告'},note:original.note,prompt:original.prompt,config:{apiKey:''}});
    const records=mocks.history as ReviewHistoryRecord[];
    expect(records[0]).toMatchObject({codeEdited:true,parentId:original.id,rootRunId:original.rootRunId});
    expect(records.find(record=>record.id===original.id)).toEqual(original);
  });
  it("lists missing inputs before any AI call", async () => {
    await setup();
    expect(screen.getByText(/运行前检查 ·/)).toBeInTheDocument();
    expect(screen.getByText(/请选择非空 MD\/TXT/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "运行审核" })).toBeDisabled();
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
  });
  it("continues a stored task from its checkpoint only after confirmation", async () => {
    mocks.run.mockImplementation(async (input: { onCheckpoint: (point: { initialReport: string }) => Promise<void> }) => { await input.onCheckpoint({ initialReport: "保存的初审" }); throw new Error("复核中断"); });
    const view = await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "resume.md")] } });
    await confirmRules();
    fireEvent.click(screen.getByLabelText("增加一次 AI 调用，复核规则依据和报告证据"));
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    await waitFor(() => expect((mocks.history as { status: string }[])[0]?.status).toBe("failed"));
    view.unmount(); await setup();
    fireEvent.click(screen.getByRole("button", { name: "审核历史（1）" }));
    fireEvent.click(screen.getByRole("button", { name: "重试 / 继续此任务" }));
    expect(mocks.run).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "确认继续审核" })).toHaveTextContent("二次复核");
    mocks.run.mockResolvedValueOnce("恢复后的最终报告");
    fireEvent.click(screen.getByRole("button", { name: "确认继续" }));
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    expect(mocks.run.mock.calls[1][0]).toMatchObject({ checkpoint: { initialReport: "保存的初审" }, note: { content: "完整正文" } });
    await waitFor(() => expect((mocks.history as { status: string }[]).some(record => record.status === "completed")).toBe(true));
  });
  it("restores review history with original snapshots on remount without another AI call", async () => {
    mocks.run.mockImplementation(async (input: { onStage: (value: number) => void }) => { input.onStage(4); return "归档报告内容"; });
    const view = await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "history.md")] } });
    await confirmRules();
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    await waitFor(() => expect((mocks.history as { status: string }[])[0]?.status).toBe("completed"));
    view.unmount();
    await setup();
    fireEvent.click(screen.getByRole("button", { name: "审核历史（1）" }));
    expect(screen.getByText("归档报告内容")).toBeInTheDocument();
    expect(screen.getByText("审核时的笔记快照")).toBeInTheDocument();
    expect(screen.getByText("完整正文")).toBeInTheDocument();
    expect(mocks.run).toHaveBeenCalledOnce();
  });
  it("does not call AI if the initial history record cannot be saved", async () => {
    await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "history.md")] } });
    await confirmRules();
    mocks.set.mockRejectedValueOnce(new Error("历史存储空间不足"));
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("历史存储空间不足");
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("requires confirmation, and edits invalidate confirmation", async () => {
    await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "rule.md")] } });
    expect(screen.getByRole("button", { name: "运行审核" })).toBeDisabled();
    await confirmRules();
    expect(screen.getByRole("button", { name: "运行审核" })).toBeEnabled();
    fireEvent.change(screen.getByLabelText("规则预览（可修改）"), { target: { value: "修订后的规则" } });
    expect(screen.getByLabelText("我已核对规则内容，确认用于审核")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "运行审核" })).toBeDisabled();
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("invalidates preview when another rule file is selected", async () => {
    await setup();
    const input = screen.getByLabelText("上传规则文件");
    fireEvent.change(input, { target: { files: [new File(["规则一"], "one.md")] } });
    await confirmRules();
    fireEvent.change(input, { target: { files: [new File(["规则二"], "two.md")] } });
    expect(screen.queryByLabelText("规则预览（可修改）")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "运行审核" })).toBeDisabled();
  });
  it("does not upload or run until the user clicks run, then enables report downloads", async () => {
    mocks.run.mockImplementation(async (input: { onStage: (i: number) => void }) => { input.onStage(4); return "# 审核结果\n符合规则"; });
    await setup();
    const file = new File(["审核规则"], "rule.md");
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [file] } });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeDisabled();
    await confirmRules();
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    expect(await screen.findByText("符合规则")).toBeInTheDocument();
    expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ note, rules: file }));
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeEnabled();
  });
  it("keeps failed reports unavailable for export", async () => {
    mocks.run.mockRejectedValue(new Error("模型不可用")); await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "rule.txt")] } });
    await confirmRules();
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("模型不可用");
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeDisabled();
  });
  it("stops pending execution without marking a partial report complete", async () => {
    mocks.run.mockImplementation((input: { signal: AbortSignal }) => new Promise((_, reject) => input.signal.addEventListener("abort", () => reject(input.signal.reason), { once: true })));
    await setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "rule.md")] } });
    await confirmRules();
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    fireEvent.click(screen.getByRole("button", { name: "停止工作流" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("已停止"));
    expect(screen.getByRole("button", { name: "导出审核 PDF" })).toBeDisabled();
  });
  it("restores saved prompts and optional rule bytes on remount without running AI", async () => {
    const view = await setup();
    fireEvent.change(screen.getByLabelText("审核提示词"), { target: { value: "自定义审核要求" } });
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["必须包含标题"], "remembered.md")] } });
    fireEvent.click(screen.getByLabelText("保存配置时记住此规则文件"));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    await waitFor(() => expect(mocks.set).toHaveBeenCalledOnce());
    view.unmount();
    await setup();
    expect(screen.getByLabelText("审核提示词")).toHaveValue("自定义审核要求");
    expect(screen.getByLabelText("保存配置时记住此规则文件")).toBeChecked();
    expect(screen.getByText(/remembered.md ·/)).toBeInTheDocument();
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("clears a saved configuration and remembered rule", async () => {
    await setup();
    fireEvent.change(screen.getByLabelText("审核提示词"), { target: { value: "修改的要求" } });
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    await waitFor(() => expect(mocks.stored).not.toBeNull());
    await waitFor(() => expect(screen.getByRole("button", { name: "清除已保存配置" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "清除已保存配置" }));
    await waitFor(() => expect(mocks.stored).toBeNull());
    await waitFor(() => expect(screen.getByLabelText("审核提示词")).toHaveValue("按规则逐条检查"));
  });
  it("reports storage errors without claiming a successful save", async () => {
    await setup();
    mocks.set.mockRejectedValueOnce(new Error("空间不足"));
    fireEvent.click(screen.getByRole("button", { name: "保存配置" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("配置保存失败：空间不足");
  });
  it("preserves default configuration and reports failed restores", async () => {
    mocks.get.mockImplementation(async (key: string) => { if (key !== "review-history-v1") throw new Error("读取被拒绝"); return mocks.history; });
    await setup();
    expect(screen.getByRole("alert")).toHaveTextContent("配置读取失败");
    expect(screen.getByLabelText("审核提示词")).toHaveValue("按规则逐条检查");
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
  });
});
