import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ value: null as unknown, get: vi.fn(), set: vi.fn() }));
vi.mock("@/storage/libraryStorage", () => ({ idbGetSetting: mock.get, idbSetSetting: mock.set }));
import { startReviewHistory, finishReviewHistory, listReviewHistory, deleteReviewHistory, clearReviewHistory, validateReviewHistory, saveReviewCheckpoint, withReviewExecutionLock } from "../reviewHistory";
const input = () => ({ note: { id: "n1", title: "原笔记", content: "审核时的正文" }, rule: { name: "rules.md", text: "确认规则", method: "local" }, prompt: "逐项检查", recheck: false, model: "test-model", baseUrl: "https://user:password@example.test/v1?key=hidden-key" });
beforeEach(() => {
  mock.value = null; mock.get.mockReset(); mock.set.mockReset();
  mock.get.mockImplementation(async () => mock.value == null ? null : JSON.parse(JSON.stringify(mock.value)));
  mock.set.mockImplementation(async (_key: string, value: unknown) => { mock.value = JSON.parse(JSON.stringify(value)); });
});
describe("review history", () => {
  it("preserves a Python script snapshot and code input for retries", async () => {
    const python={enabled:true,code:"output=inputs['report']"};
    const record=await startReviewHistory({...input(),python});
    await saveReviewCheckpoint(record.id,{initialReport:"完整初审",codeInputReport:"完整复核"});
    await finishReviewHistory(record.id,{status:"failed",report:"完整复核",error:"Python failure",stage:4});
    const saved=(await listReviewHistory())[0];
    expect(saved.python).toEqual(python);expect(saved.checkpoint?.codeInputReport).toBe("完整复核");
    expect(()=>validateReviewHistory([{...saved,python:{enabled:true,code:" "}}])).toThrow("Python");
  });
  it("retains checkpoints and creates linked retry attempts without modifying the source", async () => {
    const first = await startReviewHistory(input());
    await saveReviewCheckpoint(first.id, { initialReport: "完整初审" });
    await finishReviewHistory(first.id, { status: "failed", report: "完整初审", error: "复核失败", stage: 3 });
    const original = (await listReviewHistory())[0];
    const child = await startReviewHistory({ ...input(), checkpoint: original.checkpoint, parentId: first.id, rootRunId: original.rootRunId });
    expect(child.parentId).toBe(first.id);
    expect(child.rootRunId).toBe(first.id);
    expect(child.checkpoint?.initialReport).toBe("完整初审");
    expect((await listReviewHistory()).find(record => record.id === first.id)?.status).toBe("failed");
  });
  it("blocks overlapping execution of the same task family", async () => {
    let release!: () => void;
    let entered!: () => void;
    const ready = new Promise<void>(resolve => { entered = resolve; });
    const first = withReviewExecutionLock("family", () => new Promise<void>(resolve => { release = resolve; entered(); }));
    await ready;
    await expect(withReviewExecutionLock("family", async () => {})).rejects.toThrow("仍在执行");
    release(); await first;
    await expect(withReviewExecutionLock("family", async () => "ok")).resolves.toBe("ok");
  });
  it("stores immutable snapshots, excludes credentials and round-trips as backup JSON", async () => {
    const source = input();
    const record = await startReviewHistory(source);
    source.note.content = "后来修改"; source.rule.text = "修改后的规则";
    await finishReviewHistory(record.id, { status: "completed", report: "最终报告", error: "", stage: 4 });
    const loaded = (await listReviewHistory())[0];
    expect(loaded.note.content).toBe("审核时的正文");
    expect(loaded.rule.text).toBe("确认规则");
    expect(loaded.status).toBe("completed");
    expect(loaded.provider).toBe("https://example.test");
    expect(JSON.stringify(loaded)).not.toContain("password");
    expect(JSON.stringify(loaded)).not.toContain("hidden-key");
    expect(validateReviewHistory(JSON.parse(JSON.stringify([loaded])))).toHaveLength(1);
  });
  it("serializes concurrent starts without dropping either record", async () => {
    await Promise.all([startReviewHistory(input()), startReviewHistory(input())]);
    expect(await listReviewHistory()).toHaveLength(2);
  });
  it("records failures and stops with partial reports without marking them complete", async () => {
    const first = await startReviewHistory(input());
    await finishReviewHistory(first.id, { status: "failed", report: "部分内容", error: "接口失败", stage: 2 });
    const second = await startReviewHistory(input());
    await finishReviewHistory(second.id, { status: "stopped", report: "", error: "已停止", stage: 1 });
    expect((await listReviewHistory()).map(record => record.status).sort()).toEqual(["failed", "stopped"]);
  });
  it("prunes older completed records to retain at most 30", async () => {
    for (let i = 0; i < 32; i++) { const record = await startReviewHistory(input()); await finishReviewHistory(record.id, { status: "completed", report: "报告", error: "", stage: 4 }); }
    expect(await listReviewHistory()).toHaveLength(30);
  });
  it("deletes individual records and clears only the history setting", async () => {
    const one = await startReviewHistory(input()); await startReviewHistory(input());
    await deleteReviewHistory(one.id); expect(await listReviewHistory()).toHaveLength(1);
    await clearReviewHistory(); expect(await listReviewHistory()).toEqual([]);
  });
  it("does not resurrect a deleted run or silently overwrite corrupt history", async () => {
    const record = await startReviewHistory(input()); await deleteReviewHistory(record.id);
    await expect(finishReviewHistory(record.id, { status: "completed", report: "报告", error: "", stage: 4 })).rejects.toThrow("已被删除");
    mock.value = { invalid: true };
    await expect(startReviewHistory(input())).rejects.toThrow("格式");
    await clearReviewHistory(); expect(await listReviewHistory()).toEqual([]);
  });
  it("propagates archive storage failures and keeps prior history intact", async () => {
    const record = await startReviewHistory(input());
    mock.set.mockRejectedValueOnce(new Error("空间不足"));
    await expect(finishReviewHistory(record.id, { status: "completed", report: "报告", error: "", stage: 4 })).rejects.toThrow("空间不足");
    expect((await listReviewHistory())[0].status).toBe("running");
  });
});
