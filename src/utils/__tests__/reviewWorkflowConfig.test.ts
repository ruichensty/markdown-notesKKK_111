import { beforeEach, describe, expect, it, vi } from "vitest";
const storage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("@/storage/libraryStorage", () => ({ idbGetSetting: storage.get, idbSetSetting: storage.set }));
import { saveReviewConfig, loadReviewConfig, restoreReviewRule, validateReviewConfig, clearReviewConfig, REVIEW_CONFIG_KEY } from "../reviewWorkflowConfig";

const input = () => ({ noteId: "n1", prompt: "审核标题", recheck: true, rules: new File(["# 规则\n必须有标题"], "rules.md", { type: "text/markdown", lastModified: 123 }), rememberRules: false });
const readText = (file: File) => new Promise<string>(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(file); });
beforeEach(() => { storage.get.mockReset(); storage.set.mockReset(); storage.set.mockResolvedValue(undefined); });
describe("review workflow configuration", () => {
  it("persists Python source and rejects invalid enabled scripts", async () => {
    const python = {enabled: true, code: "output = inputs['report']"};
    const saved = await saveReviewConfig({...input(), python});
    expect(validateReviewConfig(JSON.parse(JSON.stringify(saved))).python).toEqual(python);
    expect(() => validateReviewConfig({...saved, python:{enabled:true,code:" "}})).toThrow("Python");
    expect(validateReviewConfig({...saved, python:undefined}).python).toBeUndefined();
  });
  it("stores metadata only by default, without rule bytes or credentials", async () => {
    const saved = await saveReviewConfig({ ...input(), apiKey: "should-not-store" } as ReturnType<typeof input>);
    expect(saved.rule?.chunks).toBeUndefined();
    expect(restoreReviewRule(saved)).toBeNull();
    expect(JSON.stringify(saved)).not.toContain("should-not-store");
    expect(storage.set).toHaveBeenCalledWith(REVIEW_CONFIG_KEY, saved);
  });
  it("preserves rule bytes and JSON backup compatibility when explicitly requested", async () => {
    const saved = await saveReviewConfig({ ...input(), rememberRules: true });
    const imported = validateReviewConfig(JSON.parse(JSON.stringify(saved)));
    const restored = restoreReviewRule(imported)!;
    expect(restored.name).toBe("rules.md");
    expect(restored.lastModified).toBe(123);
    expect(await readText(restored)).toBe("# 规则\n必须有标题");
  });
  it("does not retain old bytes after saving without remembering", async () => {
    await saveReviewConfig({ ...input(), rememberRules: true });
    const saved = await saveReviewConfig(input());
    expect(saved.rule?.chunks).toBeUndefined();
  });
  it("handles missing configuration and clears the whole record", async () => {
    storage.get.mockResolvedValueOnce(undefined);
    expect(await loadReviewConfig()).toBeNull();
    await clearReviewConfig();
    expect(storage.set).toHaveBeenCalledWith(REVIEW_CONFIG_KEY, null);
  });
  it("rejects corrupt rule bytes and incompatible versions", async () => {
    const saved = await saveReviewConfig({ ...input(), rememberRules: true });
    expect(() => validateReviewConfig({ ...saved, version: 99 })).toThrow("版本");
    expect(() => validateReviewConfig({ ...saved, rule: { ...saved.rule, chunks: ["!!!!"] } })).toThrow("内容无效");
    expect(() => validateReviewConfig({ ...saved, rule: { ...saved.rule, size: 1 } })).toThrow("大小不匹配");
  });
  it("does not silently accept failed reads or writes", async () => {
    storage.get.mockRejectedValueOnce(new Error("读取失败"));
    await expect(loadReviewConfig()).rejects.toThrow("读取失败");
    storage.set.mockRejectedValueOnce(new Error("配额不足"));
    await expect(saveReviewConfig(input())).rejects.toThrow("配额不足");
  });
});
