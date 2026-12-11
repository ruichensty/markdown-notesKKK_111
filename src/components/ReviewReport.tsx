import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AgentNote } from "@utils/noteAgent";
import {
  parseReviewEvidence,
  remarkReviewCitations,
  reviewEvidenceRange,
  type ReviewEvidence,
  type ReviewLocateResult,
} from "@utils/reviewEvidence";

export function ReviewReport({
  content,
  note,
  onLocate,
}: {
  content: string;
  note?: AgentNote;
  onLocate?: (evidence: ReviewEvidence) => ReviewLocateResult;
}) {
  const [selection, setSelection] = useState<ReviewEvidence | null>(null);
  const [message, setMessage] = useState("");
  const locate = (evidence: ReviewEvidence) => {
    setSelection(evidence);
    try {
      setMessage(
        onLocate ? onLocate(evidence).message : "此处仅展示审核快照；请在笔记工作区中核对原文"
      );
    } catch {
      setMessage("暂时无法打开当前笔记，请先核对下方审核快照");
    }
  };
  const quote = selection
    ? reviewEvidenceRange(selection.note.content, selection.startLine, selection.endLine)?.quote
    : "";
  return (
    <>
      <div className="prose prose-sm max-w-none">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkReviewCitations]}
          components={{
            a: ({ href, children }) => {
              if (href?.startsWith("#review-lines-")) {
                const evidence = note ? parseReviewEvidence(href, note) : null;
                return (
                  <button
                    type="button"
                    className="review-evidence-link"
                    disabled={!evidence}
                    title={
                      evidence
                        ? `定位「${note!.title || "未命名笔记"}」第 ${evidence.startLine}–${evidence.endLine} 行`
                        : "引用格式或行号无效，或审核原文快照不可用"
                    }
                    onClick={() => evidence && locate(evidence)}
                  >
                    {children}
                  </button>
                );
              }
              return (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              );
            },
          }}
        >
          {content}
        </ReactMarkdown>
      </div>
      {selection && (
        <section className="review-evidence-preview" aria-label="审核原文引用">
          <strong>
            {selection.note.title || "未命名笔记"} · 审核快照第 {selection.startLine}–
            {selection.endLine} 行
          </strong>
          <p>行号来自审核报告，请结合下方原文人工核对。</p>
          <textarea
            className="scrollbar-thin"
            aria-label="审核时的原文片段"
            rows={5}
            readOnly
            value={quote ?? ""}
          />
          <p role="status">{message}</p>
          <div className="review-workflow-actions">
            <button type="button" onClick={() => locate(selection)}>
              再次定位当前笔记
            </button>
            <button type="button" onClick={() => setSelection(null)}>
              收起原文
            </button>
          </div>
        </section>
      )}
    </>
  );
}
