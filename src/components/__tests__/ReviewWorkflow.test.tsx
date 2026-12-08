import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("@utils/reviewWorkflow", () => ({ DEFAULT_REVIEW_PROMPT: "按规则逐条检查", runReviewWorkflow: mocks.run }));
import { ReviewWorkflow } from "../ReviewWorkflow";
const note = { id: "n1", title: "待审核笔记", content: "完整正文" };
function setup() {
  return render(<ReviewWorkflow notes={[note]} getNotes={() => [note]} preferredNoteId="n1" config={{ baseUrl: "https://api.deepseek.com/v1", apiKey: "test", model: "deepseek-flash" }} onSettings={vi.fn()} />);
}
beforeEach(() => { mocks.run.mockReset(); });
describe("review workflow UI", () => {
  it("does not upload or run until the user clicks run, then enables report downloads", async () => {
    mocks.run.mockImplementation(async (input: { onStage: (i: number) => void }) => { input.onStage(4); return "# 审核结果\n符合规则"; });
    setup();
    const file = new File(["审核规则"], "rule.md");
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [file] } });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    expect(await screen.findByText("符合规则")).toBeInTheDocument();
    expect(mocks.run).toHaveBeenCalledWith(expect.objectContaining({ note, rules: file }));
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeEnabled();
  });
  it("keeps failed reports unavailable for export", async () => {
    mocks.run.mockRejectedValue(new Error("模型不可用")); setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "rule.txt")] } });
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("模型不可用");
    expect(screen.getByRole("button", { name: "下载审核 MD" })).toBeDisabled();
  });
  it("stops pending execution without marking a partial report complete", async () => {
    mocks.run.mockImplementation((input: { signal: AbortSignal }) => new Promise((_, reject) => input.signal.addEventListener("abort", () => reject(input.signal.reason), { once: true })));
    setup();
    fireEvent.change(screen.getByLabelText("上传规则文件"), { target: { files: [new File(["规则"], "rule.md")] } });
    fireEvent.click(screen.getByRole("button", { name: "运行审核" }));
    fireEvent.click(screen.getByRole("button", { name: "停止工作流" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("已停止"));
    expect(screen.getByRole("button", { name: "导出审核 PDF" })).toBeDisabled();
  });
});
