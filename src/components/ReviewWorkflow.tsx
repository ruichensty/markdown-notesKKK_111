import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { AgentNote } from "@utils/noteAgent";
import type { AiChatConfig } from "@hooks/useAiChat";
import { DEFAULT_REVIEW_PROMPT, runReviewWorkflow } from "@utils/reviewWorkflow";
import { exportAsPDF, exportMarkdownContent } from "@utils/export";

export function ReviewWorkflow({
  notes,
  getNotes,
  preferredNoteId,
  config,
  onSettings,
}: {
  notes: AgentNote[];
  getNotes: () => AgentNote[];
  preferredNoteId: string;
  config: AiChatConfig;
  onSettings: () => void;
}) {
  const [noteId, setNoteId] = useState(preferredNoteId);
  const [lastPreferred, setLastPreferred] = useState(preferredNoteId);
  if (preferredNoteId !== lastPreferred) {
    setLastPreferred(preferredNoteId);
    setNoteId(preferredNoteId);
  }
  const [rules, setRules] = useState<File | null>(null);
  const [prompt, setPrompt] = useState(DEFAULT_REVIEW_PROMPT);
  const [recheck, setRecheck] = useState(false);
  const [stage, setStage] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState("");
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const [reportTitle, setReportTitle] = useState("审核报告");
  const [exporting, setExporting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const run = async () => {
    if (controller.current) return;
    const note = getNotes().find(note => note.id === noteId);
    if (!note || !rules) {
      setComplete(false);
      setError("请先选择待审核笔记和规则文件");
      return;
    }
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setComplete(false);
    setReport("");
    setError("");
    setStage(-1);
    setReportTitle(`${note.title || "未命名笔记"}-审核报告`);
    const timeout = window.setTimeout(
      () => task.abort(new DOMException("审核超时，请重试或拆分文件", "TimeoutError")),
      240000
    );
    try {
      const result = await runReviewWorkflow({
        note: { ...note },
        rules,
        prompt,
        recheck,
        config: { ...config },
        signal: task.signal,
        onStage: setStage,
        onDelta: text => setReport(current => current + text),
      });
      task.signal.throwIfAborted();
      setReport(result);
      setComplete(true);
    } catch (cause) {
      setError(
        task.signal.aborted
          ? task.signal.reason?.name === "TimeoutError"
            ? "审核超时，请重试或拆分文件"
            : "已停止；当前内容不是完整报告"
          : cause instanceof Error
            ? cause.message
            : String(cause)
      );
    } finally {
      window.clearTimeout(timeout);
      controller.current = null;
      setBusy(false);
    }
  };
  const exportReport = async (format: "md" | "pdf") => {
    if (!complete || exporting) return;
    setExporting(true);
    try {
      if (format === "md") exportMarkdownContent(report, reportTitle);
      else {
        const now = Date.now();
        await exportAsPDF({
          id: "review-report",
          title: reportTitle,
          content: report,
          createdAt: now,
          updatedAt: now,
        });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="review-workflow">
      <header className="review-workflow-header">
        <div>
          <h2>文档审核工作流</h2>
          <p>笔记 + 规则 → AI 审核 → 审核报告</p>
        </div>
        <div className="review-workflow-actions">
          <button type="button" onClick={onSettings}>
            AI 设置
          </button>
          {busy ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              停止工作流
            </button>
          ) : (
            <button type="button" className="review-run" onClick={() => void run()}>
              运行审核
            </button>
          )}
        </div>
      </header>
      <div className="review-workflow-body">
        <div className="review-workflow-nodes" aria-label="审核工作流节点">
          {["选择笔记", "输入规则", "AI 审核", "二次复核", "输出报告"].map((label, index) => (
            <section
              key={label}
              className="review-node"
              data-state={
                index === 3 && !recheck
                  ? "skipped"
                  : complete || index < stage
                    ? "done"
                    : index === stage
                      ? error
                        ? "error"
                        : busy
                          ? "running"
                          : "done"
                      : "waiting"
              }
            >
              <div className="review-node-heading">
                <span>{index + 1}</span>
                <h3>{label}</h3>
                <small>
                  {index === 3 && !recheck
                    ? "未启用"
                    : complete || index < stage
                      ? "完成"
                      : index === stage
                        ? error
                          ? "中断"
                          : busy
                            ? "执行中"
                            : "完成"
                        : "等待"}
                </small>
              </div>
              {index === 0 && (
                <label>
                  待审核笔记
                  <select
                    disabled={busy}
                    value={noteId}
                    onChange={event => setNoteId(event.target.value)}
                  >
                    <option value="">从文件树或此处选择笔记</option>
                    {notes.map(note => (
                      <option key={note.id} value={note.id}>
                        {note.title || "未命名笔记"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {index === 1 && (
                <>
                  <label>
                    上传规则文件
                    <input
                      disabled={busy}
                      type="file"
                      accept=".md,.markdown,.txt,.pdf,.doc,.docx"
                      onChange={event => {
                        setRules(event.target.files?.[0] ?? null);
                        setError("");
                      }}
                    />
                  </label>
                  <p>
                    {rules
                      ? `${rules.name} · ${(rules.size / 1024).toFixed(1)} KB`
                      : "支持 MD、TXT、Word 和 PDF，最大 20 MB"}
                  </p>
                  <p>
                    点击运行才发送规则和笔记。Word/PDF 由所选服务商处理，可能产生解析费用；DeepSeek
                    文件输入需 deepseek-flash。
                  </p>
                </>
              )}
              {index === 2 && (
                <>
                  <p>当前模型：{config.model || "尚未配置"}</p>
                  <label>
                    审核提示词
                    <textarea
                      disabled={busy}
                      rows={6}
                      value={prompt}
                      onChange={event => setPrompt(event.target.value)}
                    />
                  </label>
                </>
              )}
              {index === 3 && (
                <label className="review-toggle">
                  <input
                    disabled={busy}
                    type="checkbox"
                    checked={recheck}
                    onChange={event => setRecheck(event.target.checked)}
                  />
                  增加一次 AI 调用，复核规则依据和报告证据
                </label>
              )}
              {index === 4 && (
                <p>生成只读报告，支持 Markdown 下载和 PDF 打印保存，不修改原笔记。</p>
              )}
            </section>
          ))}
        </div>
        <section className="review-workflow-output" aria-label="审核报告">
          <h3>{reportTitle}</h3>
          {error && (
            <p className="ai-model-error" role="alert">
              {error}
            </p>
          )}
          <p role="status">
            {busy
              ? stage === 3
                ? "正在复核；下方暂为初步报告"
                : "工作流执行中…"
              : complete
                ? "审核完成，AI 结论仍需人工确认"
                : report
                  ? "未完成，请处理问题后重新运行"
                  : "选择笔记并上传规则，运行后在这里查看报告。"}
          </p>
          {report && (
            <div className="prose prose-sm max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{report}</ReactMarkdown>
            </div>
          )}
          <div className="review-workflow-actions">
            <button
              type="button"
              disabled={!complete || exporting}
              onClick={() => void exportReport("md")}
            >
              下载审核 MD
            </button>
            <button
              type="button"
              disabled={!complete || exporting}
              title="在打印窗口选择另存为 PDF"
              onClick={() => void exportReport("pdf")}
            >
              导出审核 PDF
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
