import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ ai: vi.fn(), python: vi.fn() }));
vi.mock("../aiClient", async original => ({...await original<typeof import("../aiClient")>(), streamAiCompletion: mocks.ai}));
vi.mock("../pythonRunner", async original => ({...await original<typeof import("../pythonRunner")>(), runPythonStep: mocks.python}));
import { runReviewWorkflow } from "../reviewWorkflow";
afterEach(() => vi.resetAllMocks());
function options() {
  const rules = new File(["规则"], "rules.md");
  return {note: {id:"note", title:"标题", content:"正文"}, rules, confirmedRules:{file:rules,text:"规则",method:"local" as const}, prompt:"审核", recheck:false, config:{baseUrl:"https://example.test",apiKey:"not-passed-to-python",model:"test"}, signal:new AbortController().signal, onStage:vi.fn(), onDelta:vi.fn(), python:{enabled:true,code:"output=inputs['report']"}, onCheckpoint:vi.fn(async () => {})};
}
describe("Python review node", () => {
  it("saves its input checkpoint and passes only explicit context to Python", async () => {
    mocks.ai.mockImplementation(async options => {options.onFinishReason("stop"); return "完整初审";});
    mocks.python.mockResolvedValue("处理后的报告");
    const params = options();
    await expect(runReviewWorkflow(params)).resolves.toBe("处理后的报告");
    expect(mocks.python).toHaveBeenCalledWith(expect.objectContaining({input:{note:{title:"标题",content:"正文"},rules:"规则",report:"完整初审"}}));
    expect(JSON.stringify(mocks.python.mock.calls[0])).not.toContain("not-passed-to-python");
    expect(params.onCheckpoint).toHaveBeenNthCalledWith(2,{initialReport:"完整初审",codeInputReport:"完整初审"});
    expect(params.onCheckpoint).toHaveBeenLastCalledWith({initialReport:"完整初审",codeInputReport:"完整初审",finalReport:"处理后的报告"});
    expect(params.onStage).toHaveBeenLastCalledWith(5);
  });
  it("resumes at Python without repeating an already completed recheck", async () => {
    mocks.python.mockResolvedValue("最终报告");
    await expect(runReviewWorkflow({...options(),config:{baseUrl:"",apiKey:"",model:""},recheck:true,checkpoint:{initialReport:"初审",codeInputReport:"已完成复核"}})).resolves.toBe("最终报告");
    expect(mocks.ai).not.toHaveBeenCalled();
    expect(mocks.python.mock.calls[0][0].input.report).toBe("已完成复核");
  });
  it("keeps a completed AI checkpoint when Python fails without storing a final report", async () => {
    mocks.ai.mockImplementation(async options => {options.onFinishReason("stop");return "初审结果";});
    mocks.python.mockRejectedValue(new Error("ValueError"));
    const params=options();
    await expect(runReviewWorkflow(params)).rejects.toThrow("ValueError");
    expect(params.onCheckpoint).toHaveBeenLastCalledWith({initialReport:"初审结果",codeInputReport:"初审结果"});
    expect(params.onCheckpoint.mock.calls.some(([point]) => "finalReport" in point)).toBe(false);
  });
});
