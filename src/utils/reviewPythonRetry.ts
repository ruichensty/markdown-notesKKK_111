import type { ReviewHistoryRecord } from "./reviewHistory";
import { validPythonStep } from "./pythonRunner";

export function canEditPythonRetry(record: ReviewHistoryRecord): boolean {
  return (
    record.status !== "completed" &&
    !!record.python?.enabled &&
    !!record.checkpoint?.initialReport?.trim() &&
    !!record.checkpoint?.codeInputReport?.trim() &&
    !record.checkpoint?.finalReport
  );
}

export function preparePythonRetry(record: ReviewHistoryRecord, code: string) {
  if (!canEditPythonRetry(record))
    throw new Error("此任务没有可复用的 Python 输入检查点，请使用原流程继续或重新审核");
  const python = { enabled: true, code };
  if (!validPythonStep(python)) throw new Error("修改后的 Python 代码不能为空且不超过 20000 字符");
  return {
    python,
    checkpoint: {
      initialReport: record.checkpoint!.initialReport!,
      codeInputReport: record.checkpoint!.codeInputReport!,
    },
  };
}
