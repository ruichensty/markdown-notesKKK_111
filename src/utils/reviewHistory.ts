import { idbGetSetting, idbSetSetting } from "@/storage/libraryStorage";
import type { AgentNote } from "./noteAgent";
import type { ReviewCheckpoint } from "./reviewWorkflow";
import { validPythonStep, type PythonStepConfig } from "./pythonRunner";

export const REVIEW_HISTORY_KEY = "review-history-v1";
export const REVIEW_HISTORY_LIMIT = 30;
const MAX_CHARS = 3000000;
export interface ReviewHistoryRecord {
  codeEdited?: boolean;
  python?: PythonStepConfig;
  version: 1;
  id: string;
  startedAt: number;
  finishedAt: number | null;
  status: "running" | "completed" | "failed" | "stopped";
  note: AgentNote;
  rule: { name: string; text: string; method: string; sha256: string | null };
  prompt: string;
  recheck: boolean;
  model: string;
  provider: string;
  report: string;
  error: string;
  stage: number;
  checkpoint?: ReviewCheckpoint;
  parentId?: string;
  rootRunId?: string;
}
type StartInput = {
  codeEdited?: boolean;
  python?: PythonStepConfig;
  note: AgentNote;
  rule: { name: string; text: string; method: string };
  prompt: string;
  recheck: boolean;
  model: string;
  baseUrl: string;
  checkpoint?: ReviewCheckpoint;
  parentId?: string;
  rootRunId?: string;
};
type Outcome = Pick<ReviewHistoryRecord, "report" | "error" | "stage"> & {
  status: "completed" | "failed" | "stopped";
};
let queue: Promise<unknown> = Promise.resolve();

function checkedString(value: unknown, max: number): boolean {
  return typeof value === "string" && value.length <= max;
}
export function validateReviewHistory(value: unknown): ReviewHistoryRecord[] {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > REVIEW_HISTORY_LIMIT)
    throw new Error("审核历史格式或数量无效");
  const ids = new Set<string>();
  for (const item of value as ReviewHistoryRecord[]) {
    if (
      item?.codeEdited !== undefined &&
      (typeof item.codeEdited !== "boolean" ||
        (item.codeEdited &&
          (!item.parentId || !item.python?.enabled || !item.checkpoint?.codeInputReport)))
    )
      throw new Error("代码修改记录无效");
    if (item.python !== undefined && !validPythonStep(item.python))
      throw new Error("历史 Python 节点配置无效");
    if (
      !item ||
      item.version !== 1 ||
      !checkedString(item.id, 128) ||
      !item.id ||
      ids.has(item.id) ||
      !Number.isSafeInteger(item.startedAt) ||
      item.startedAt < 0 ||
      (item.finishedAt !== null &&
        (!Number.isSafeInteger(item.finishedAt) || item.finishedAt < item.startedAt)) ||
      !["running", "completed", "failed", "stopped"].includes(item.status)
    )
      throw new Error("审核历史记录无效");
    if ((item.status === "running") !== (item.finishedAt === null))
      throw new Error("审核历史完成状态无效");
    if (
      !item.note ||
      !checkedString(item.note.id, 4096) ||
      !checkedString(item.note.title, 4096) ||
      !checkedString(item.note.content, 60000) ||
      !item.rule ||
      !checkedString(item.rule.name, 1024) ||
      !checkedString(item.rule.text, 40000) ||
      !checkedString(item.rule.method, 100) ||
      (item.rule.sha256 !== null &&
        (typeof item.rule.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.rule.sha256)))
    )
      throw new Error("审核历史快照无效");
    if (
      !checkedString(item.prompt, 20000) ||
      typeof item.recheck !== "boolean" ||
      !checkedString(item.model, 512) ||
      !checkedString(item.provider, 512) ||
      !checkedString(item.report, 1000000) ||
      !checkedString(item.error, 10000) ||
      !Number.isInteger(item.stage) ||
      item.stage < -1 ||
      item.stage > 5
    )
      throw new Error("审核历史内容超出范围或无效");
    ids.add(item.id);
    if (item.parentId !== undefined && (!checkedString(item.parentId, 128) || !item.parentId))
      throw new Error("重试来源无效");
    if (item.rootRunId !== undefined && (!checkedString(item.rootRunId, 128) || !item.rootRunId))
      throw new Error("任务关联无效");
    if (item.checkpoint !== undefined) {
      const point = item.checkpoint;
      if (
        point &&
        point.codeInputReport !== undefined &&
        (!checkedString(point.codeInputReport, 1000000) ||
          !point.codeInputReport.trim() ||
          !point.initialReport)
      )
        throw new Error("Python 输入检查点无效");
      if (
        !point ||
        typeof point !== "object" ||
        (point.initialReport !== undefined &&
          (!checkedString(point.initialReport, 1000000) || !point.initialReport.trim())) ||
        (point.finalReport !== undefined &&
          (!checkedString(point.finalReport, 1000000) ||
            !point.finalReport.trim() ||
            !point.initialReport))
      )
        throw new Error("审核检查点无效");
    }
  }
  if (JSON.stringify(value).length > MAX_CHARS) throw new Error("审核历史总容量超出上限");
  return value as ReviewHistoryRecord[];
}

export async function listReviewHistory(): Promise<ReviewHistoryRecord[]> {
  return [...validateReviewHistory(await idbGetSetting<unknown>(REVIEW_HISTORY_KEY))].sort(
    (a, b) => b.startedAt - a.startedAt
  );
}

function locked<T>(operation: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> =>
    typeof navigator !== "undefined" && navigator.locks
      ? await navigator.locks.request(REVIEW_HISTORY_KEY, operation)
      : await operation();
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

async function store(records: ReviewHistoryRecord[], protectedId?: string) {
  while (records.length > REVIEW_HISTORY_LIMIT || JSON.stringify(records).length > MAX_CHARS) {
    let index = records.length - 1;
    while (index >= 0 && (records[index].status === "running" || records[index].id === protectedId))
      index--;
    if (index < 0) throw new Error("审核历史空间不足，请先导出或清理历史记录");
    records.splice(index, 1);
  }
  validateReviewHistory(records);
  await idbSetSetting(REVIEW_HISTORY_KEY, records);
}

async function fingerprint(text: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export async function startReviewHistory(input: StartInput): Promise<ReviewHistoryRecord> {
  const sha256 = await fingerprint(input.rule.text);
  return locked(async () => {
    const startedAt = Date.now();
    const record: ReviewHistoryRecord = {
      ...(input.codeEdited ? { codeEdited: true } : {}),
      ...(input.python ? { python: { ...input.python } } : {}),
      version: 1,
      id:
        globalThis.crypto?.randomUUID?.() ?? `${startedAt}-${Math.random().toString(36).slice(2)}`,
      startedAt,
      finishedAt: null,
      status: "running",
      note: { id: input.note.id, title: input.note.title, content: input.note.content },
      rule: { name: input.rule.name, text: input.rule.text, method: input.rule.method, sha256 },
      prompt: input.prompt,
      recheck: input.recheck,
      model: input.model,
      provider: new URL(
        input.baseUrl,
        typeof location !== "undefined" ? location.origin : "http://localhost"
      ).origin,
      report: "",
      error: "",
      stage: -1,
    };
    record.rootRunId = input.rootRunId ?? record.id;
    if (input.parentId) record.parentId = input.parentId;
    if (input.checkpoint) record.checkpoint = { ...input.checkpoint };
    validateReviewHistory([record]);
    await store([record, ...(await listReviewHistory())]);
    return record;
  });
}

export function finishReviewHistory(id: string, outcome: Outcome): Promise<void> {
  return locked(async () => {
    const records = await listReviewHistory();
    const existing = records.find(record => record.id === id);
    if (!existing) throw new Error("审核历史已被删除，当前报告仍可手动导出");
    const updated = {
      ...existing,
      status: outcome.status,
      report: outcome.report,
      error: outcome.error,
      stage: outcome.stage,
      finishedAt: Math.max(Date.now(), existing.startedAt),
    };
    records[records.indexOf(existing)] = updated;
    validateReviewHistory([updated]);
    await store(records, id);
  });
}

export function deleteReviewHistory(id: string): Promise<void> {
  return locked(async () => store((await listReviewHistory()).filter(record => record.id !== id)));
}

export function clearReviewHistory(): Promise<void> {
  return locked(() => idbSetSetting(REVIEW_HISTORY_KEY, []));
}

export function saveReviewCheckpoint(id: string, checkpoint: ReviewCheckpoint): Promise<void> {
  return locked(async () => {
    const records = await listReviewHistory();
    const index = records.findIndex(record => record.id === id);
    if (index < 0) throw new Error("记录已被删除，无法保存检查点");
    records[index] = { ...records[index], checkpoint: { ...checkpoint } };
    validateReviewHistory([records[index]]);
    await store(records, id);
  });
}

const activeRuns = new Set<string>();
export async function withReviewExecutionLock<T>(
  id: string,
  operation: () => Promise<T>
): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return await navigator.locks.request(
      `review-execution-${id}`,
      { ifAvailable: true },
      async lock => {
        if (!lock) throw new Error("此任务仍在其他窗口执行，请先停止原任务或等待它结束");
        return await operation();
      }
    );
  }
  if (activeRuns.has(id)) throw new Error("此任务仍在执行，请先停止原任务");
  activeRuns.add(id);
  try {
    return await operation();
  } finally {
    activeRuns.delete(id);
  }
}
