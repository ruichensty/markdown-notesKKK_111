import { describe, expect, it } from "vitest";
import { checkReviewPreflight, type ReviewPreflightInput } from "../reviewPreflight";
const config = { baseUrl: "https://api.deepseek.com/v1", apiKey: "private-key", model: "deepseek-chat" };
function input(): ReviewPreflightInput {
  const rules = new File(["规则"], "rules.md");
  return { mode: "audit", note: { id: "n1", title: "笔记", content: "正文" }, rules, preview: { file: rules, text: "确认文本", method: "local" }, confirmed: true, prompt: "审核", recheck: false, config, historyReady: true };
}
describe("review preflight", () => {
  it('does not require AI settings for a Python-only retry',()=>{
    const result=checkReviewPreflight({...input(),mode:'resume',recheck:true,python:{enabled:true,code:"output=inputs['report']"},checkpoint:{initialReport:'初审',codeInputReport:'完整复核'},source:{provider:'https://original.test',model:'original'},config:{baseUrl:'',apiKey:'',model:''}});
    expect(result.canRun).toBe(true);expect(result.reviewCalls).toBe(0);
    expect(result.items.some(item=>['url','key','model','source'].includes(item.id))).toBe(false);
  });
  it("checks Python code and accounts for saved input when resuming", () => {
    expect(checkReviewPreflight({...input(), python:{enabled:true,code:" "}}).canRun).toBe(false);
    const result = checkReviewPreflight({...input(), recheck:true, python:{enabled:true,code:"output='x'"}, checkpoint:{initialReport:"初审",codeInputReport:"复核"}});
    expect(result.canRun).toBe(true);
    expect(result.reviewCalls).toBe(0);
    expect(result.items.find(item=>item.id==='python')?.state).toBe('warn');
  });
  it("passes a valid text audit without exposing credentials or making a request", () => {
    const result = checkReviewPreflight(input());
    expect(result.canRun).toBe(true);
    expect(result.reviewCalls).toBe(1);
    expect(result.uploads).toBe(0);
    expect(JSON.stringify(result)).not.toContain("private-key");
    expect(result.items.find(item => item.id === "key")?.detail).toContain("未验证");
  });
  it("allows local text preview before any AI credentials are configured", () => {
    const result = checkReviewPreflight({ ...input(), mode: "preview", config: { baseUrl: "", apiKey: "", model: "" } });
    expect(result.canRun).toBe(true);
    expect(result.reviewCalls + result.previewCalls + result.uploads).toBe(0);
  });
  it.each(["javascript:alert(1)", "https://user:pass@example.test/v1", "https://example.test/v1?apiKey=secret", "api.example.test"])("blocks invalid Base URLs without echoing them: %s", baseUrl => {
    const result = checkReviewPreflight({ ...input(), config: { ...config, baseUrl } });
    expect(result.blockers.some(item => item.id === "url")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("apiKey=secret");
  });
  it("reports all missing audit inputs together", () => {
    const result = checkReviewPreflight({ ...input(), note: undefined, rules: null, preview: null, confirmed: false, prompt: "", config: { baseUrl: "", apiKey: "", model: "" }, historyReady: false });
    expect(result.blockers.map(item => item.id)).toEqual(expect.arrayContaining(["note", "file", "confirmed", "prompt", "url", "key", "model", "history"]));
  });
  it("detects binary model compatibility before upload", () => {
    const rules = new File(["binary"], "rules.pdf");
    const result = checkReviewPreflight({ ...input(), mode: "preview", rules });
    expect(result.blockers.some(item => item.id === "file-model")).toBe(true);
    const compatible = checkReviewPreflight({ ...input(), mode: "preview", rules, config: { ...config, model: "deepseek-flash" } });
    expect(compatible.canRun).toBe(true);
    expect(compatible.uploads).toBe(1);
    expect(compatible.previewCalls).toBe(1);
  });
  it("does not require a binary-capable model again after rule text is confirmed", () => {
    const rules = new File(["binary"], "rules.pdf");
    const result = checkReviewPreflight({ ...input(), rules, preview: { file: rules, text: "确认文本", method: "zhipu" } });
    expect(result.canRun).toBe(true); expect(result.uploads).toBe(0);
  });
  it("calculates remaining calls for retry checkpoints", () => {
    expect(checkReviewPreflight({ ...input(), recheck: true }).reviewCalls).toBe(2);
    expect(checkReviewPreflight({ ...input(), mode: "resume", recheck: true, checkpoint: { initialReport: "初审" } }).reviewCalls).toBe(1);
    expect(checkReviewPreflight({ ...input(), mode: "resume", recheck: true, checkpoint: { initialReport: "初审", finalReport: "最终" } }).reviewCalls).toBe(0);
  });
  it("requires matching providers and models when continuing history", () => {
    const result = checkReviewPreflight({ ...input(), mode: "resume", source: { provider: "https://other.test", model: "other-model" } });
    expect(result.blockers.some(item => item.id === "source")).toBe(true);
  });
  it("blocks oversized content and unconfirmed rule changes", () => {
    const source = input();
    const result = checkReviewPreflight({ ...source, note: { ...source.note!, content: "x".repeat(60001) }, preview: { ...source.preview!, text: "x".repeat(40001) } });
    expect(result.blockers.map(item => item.id)).toEqual(expect.arrayContaining(["note", "confirmed"]));
  });
});
