import { useState } from "react";
import { ReviewReport } from "./ReviewReport";
import type { ReviewEvidence, ReviewLocateResult } from "@utils/reviewEvidence";
import type { ReviewHistoryRecord } from "@utils/reviewHistory";
import { exportAsPDF, exportMarkdownContent } from "@utils/export";
import { canEditPythonRetry } from "@utils/reviewPythonRetry";
import { inspectReviewNode, REVIEW_NODE_LABELS } from "@utils/reviewNodeInspection";
import { ReviewNodeInspector } from "./ReviewNodeInspector";

const labels = {
  running: "未完成 / 执行中",
  completed: "审核完成",
  failed: "执行失败",
  stopped: "手动停止",
};
export function ReviewHistoryPanel({
  records,
  busy,
  onRefresh,
  onDelete,
  onClear,
  onResume,
  onEditPython,
  onLocateEvidence,
}: {
  records: ReviewHistoryRecord[];
  busy: boolean;
  onRefresh: () => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onResume?: (record: ReviewHistoryRecord) => void;
  onEditPython?: (record: ReviewHistoryRecord) => void;
  onLocateEvidence?: (evidence: ReviewEvidence) => ReviewLocateResult;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const filtered = records.filter(record => filter === "all" || record.status === filter);
  const selected = filtered.find(record => record.id === selectedId) ?? filtered[0];
  const exportRecord = async (format: "md" | "pdf") => {
    if (!selected || exporting) return;
    setExporting(true);
    setError("");
    const title = `${selected.note.title}-审核记录-${selected.id.slice(0, 8)}`;
    const content = `状态：${labels[selected.status]}\n\n审核笔记：${selected.note.title}\n\n规则文件：${selected.rule.name}\n\n开始：${new Date(selected.startedAt).toLocaleString()}\n\n完成：${selected.finishedAt ? new Date(selected.finishedAt).toLocaleString() : "未记录"}\n\n模型：${selected.model}\n\n服务商：${selected.provider}\n\n${selected.status !== "completed" ? "注意：这是一条未完成的审核记录，不能视为最终审核报告。\n\n" : ""}${selected.report || "尚未生成报告"}${selected.error ? `\n\n执行错误：${selected.error}` : ""}`;
    try {
      if (format === "md") exportMarkdownContent(content, title);
      else {
        await exportAsPDF({
          id: selected.id,
          title,
          content,
          createdAt: selected.startedAt,
          updatedAt: selected.finishedAt ?? selected.startedAt,
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="review-history-panel">
      <div className="review-workflow-actions">
        <h3>审核历史</h3>
        <button type="button" disabled={busy} onClick={onRefresh}>
          刷新历史
        </button>
        <button type="button" disabled={busy} onClick={() => setPendingDelete("all")}>
          清空审核历史
        </button>
      </div>
      {pendingDelete && (
        <div className="ai-model-error" role="alert">
          <p>
            {pendingDelete === "all" ? "确认清空全部审核历史？" : "确认删除所选审核记录？"}{" "}
            删除后不能在此恢复，原笔记与规则配置不受影响。
          </p>
          <div className="review-workflow-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (pendingDelete === "all") onClear();
                else onDelete(pendingDelete);
                setPendingDelete(null);
              }}
            >
              确认删除历史
            </button>
            <button type="button" onClick={() => setPendingDelete(null)}>
              取消删除
            </button>
          </div>
        </div>
      )}
      <p>
        最多保留最近 30
        条，并受总容量限制，较旧的已结束记录可能自动清理。运行会保存笔记、确认规则和报告快照，包含在应用备份中。
      </p>
      <label>
        筛选记录
        <select
          aria-label="筛选审核历史"
          value={filter}
          onChange={event => setFilter(event.target.value)}
        >
          <option value="all">全部状态</option>
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!filtered.length ? (
        <p>暂无对应的审核历史记录。</p>
      ) : (
        <>
          <label>
            历史记录
            <select
              aria-label="选择审核历史记录"
              value={selected?.id ?? ""}
              onChange={event => setSelectedId(event.target.value)}
            >
              {filtered.map(record => (
                <option key={record.id} value={record.id}>
                  {new Date(record.startedAt).toLocaleString()} · {record.note.title} ·{" "}
                  {labels[record.status]}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <article>
              <h3>
                {selected.note.title} · {labels[selected.status]}
              </h3>
              {selected.parentId && <p>本次继续自记录：{selected.parentId}</p>}
              {selected.codeEdited && (
                <p>本次修改了 Python 脚本，沿用上游审核检查点；原记录保留。</p>
              )}
              <p>
                检查点：
                {selected.checkpoint?.finalReport
                  ? "最终报告已保存"
                  : selected.checkpoint?.codeInputReport
                    ? "Python 输入已保存，可直接重试代码节点"
                    : selected.checkpoint?.initialReport
                      ? "完整初审已保存"
                      : "已确认的笔记与规则快照"}
              </p>
              {onResume && selected.status !== "completed" && (
                <button type="button" disabled={busy} onClick={() => onResume(selected)}>
                  重试 / 继续此任务
                </button>
              )}
              {onEditPython && canEditPythonRetry(selected) && (
                <button type="button" disabled={busy} onClick={() => onEditPython(selected)}>
                  修改代码并继续
                </button>
              )}
              <section aria-label="历史节点输入输出">
                {REVIEW_NODE_LABELS.map((name, index) => (
                  <ReviewNodeInspector
                    key={`${selected.id}-${index}`}
                    name={name}
                    data={inspectReviewNode(selected, index)}
                    sourceLabel={`历史记录 ${selected.id}`}
                  />
                ))}
              </section>
              <p>
                模型：{selected.model} · {selected.provider} · 二次复核：
                {selected.recheck ? "开启" : "关闭"}
                {selected.python?.enabled ? " · Python 代码处理已启用" : ""}
              </p>
              <p>
                规则：{selected.rule.name} · 提取方式：{selected.rule.method} · 规则指纹：
                {selected.rule.sha256 ?? "未生成，以规则快照为准"}
              </p>
              <p>
                开始：{new Date(selected.startedAt).toLocaleString()} · 结束：
                {selected.finishedAt
                  ? new Date(selected.finishedAt).toLocaleString()
                  : "未记录；刷新或关闭期间的任务不会自动续跑"}
              </p>
              {selected.status !== "completed" && (
                <p className="ai-model-error">未完成记录，以下内容不能作为最终审核结论。</p>
              )}
              {selected.error && <p className="ai-model-error">执行错误：{selected.error}</p>}
              <details>
                <summary>审核时的笔记快照</summary>
                <pre>{selected.note.content}</pre>
              </details>
              <details>
                <summary>审核时确认的规则文本</summary>
                <pre>{selected.rule.text}</pre>
              </details>
              <details>
                <summary>审核提示词</summary>
                <pre>{selected.prompt}</pre>
              </details>
              {selected.python?.enabled && (
                <details>
                  <summary>审核时的 Python 代码</summary>
                  <pre>{selected.python.code}</pre>
                </details>
              )}
              <ReviewReport
                key={selected.id}
                content={selected.report || "尚未生成报告"}
                note={selected.note}
                onLocate={onLocateEvidence}
              />
              <div className="review-workflow-actions">
                <button type="button" disabled={exporting} onClick={() => void exportRecord("md")}>
                  下载记录 MD
                </button>
                <button type="button" disabled={exporting} onClick={() => void exportRecord("pdf")}>
                  导出记录 PDF
                </button>
                <button type="button" disabled={busy} onClick={() => setPendingDelete(selected.id)}>
                  删除此记录
                </button>
              </div>
            </article>
          )}
        </>
      )}
      {error && (
        <p className="ai-model-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
