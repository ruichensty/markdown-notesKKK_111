import { useCallback, useEffect, useRef, useState } from "react";
import { ReviewReport } from "./ReviewReport";
import type { ReviewEvidence, ReviewLocateResult } from "@utils/reviewEvidence";
import type { AgentNote } from "@utils/noteAgent";
import type { AiChatConfig } from "@hooks/useAiChat";
import {
  DEFAULT_REVIEW_PROMPT,
  runReviewWorkflow,
  prepareReviewRules,
  type ReviewRulePreview,
} from "@utils/reviewWorkflow";
import { exportAsPDF, exportMarkdownContent } from "@utils/export";
import { ReviewHistoryPanel } from "./ReviewHistoryPanel";
import { ReviewPreflightPanel } from "./ReviewPreflightPanel";
import { ReviewTemplatePicker } from "./ReviewTemplatePicker";
import { checkReviewPreflight } from "@utils/reviewPreflight";
import { DEFAULT_PYTHON_CODE, type PythonStepConfig } from "@utils/pythonRunner";
import { PythonWorkflowNode } from "./PythonWorkflowNode";
import { ReviewNodeInspector } from "./ReviewNodeInspector";
import {
  inspectReviewNode,
  REVIEW_NODE_LABELS,
  reviewProviderLabel,
  type ReviewInspectionSource,
} from "@utils/reviewNodeInspection";
import { canEditPythonRetry, preparePythonRetry } from "@utils/reviewPythonRetry";
import {
  listReviewHistory,
  startReviewHistory,
  finishReviewHistory,
  deleteReviewHistory,
  clearReviewHistory,
  saveReviewCheckpoint,
  withReviewExecutionLock,
  type ReviewHistoryRecord,
} from "@utils/reviewHistory";
import {
  loadReviewTemplates,
  saveReviewTemplate,
  selectReviewTemplate,
  renameReviewTemplate,
  deleteReviewTemplate,
  restoreReviewRule,
  type ReviewConfigInput,
  type SavedReviewConfig,
  type ReviewWorkflowTemplate,
} from "@utils/reviewWorkflowConfig";

const WORKFLOW_NODES = REVIEW_NODE_LABELS;

export function ReviewWorkflow({
  notes,
  getNotes,
  preferredNoteId,
  config,
  onSettings,
  onLocateEvidence,
}: {
  notes: AgentNote[];
  getNotes: () => AgentNote[];
  preferredNoteId: string;
  config: AiChatConfig;
  onSettings: () => void;
  onLocateEvidence?: (evidence: ReviewEvidence) => ReviewLocateResult;
}) {
  const [noteId, setNoteId] = useState(preferredNoteId);
  const [lastPreferred, setLastPreferred] = useState(preferredNoteId);
  if (preferredNoteId !== lastPreferred) {
    setLastPreferred(preferredNoteId);
    setNoteId(preferredNoteId);
  }
  const [rules, setRules] = useState<File | null>(null);
  const [rulePreview, setRulePreview] = useState<ReviewRulePreview | null>(null);
  const [rulesConfirmed, setRulesConfirmed] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const previewController = useRef<AbortController | null>(null);
  const confirmedPreview =
    rulesConfirmed &&
    rulePreview?.file === rules &&
    !!rulePreview?.text.trim() &&
    rulePreview.text.length <= 40000;
  const [prompt, setPrompt] = useState(DEFAULT_REVIEW_PROMPT);
  const [recheck, setRecheck] = useState(false);
  const [python, setPython] = useState<PythonStepConfig>({
    enabled: false,
    code: DEFAULT_PYTHON_CODE,
  });
  const [codeTesting, setCodeTesting] = useState(false);
  const [codeLogs, setCodeLogs] = useState("");
  const [rememberRules, setRememberRules] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<ReviewConfigInput | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [configMessage, setConfigMessage] = useState("");
  const [configError, setConfigError] = useState(false);
  const [previousRuleName, setPreviousRuleName] = useState("");
  const [templates, setTemplates] = useState<ReviewWorkflowTemplate[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState("新工作流");
  const [pendingTemplate, setPendingTemplate] = useState<
    { kind: "switch"; id: string | null } | { kind: "delete"; id: string } | null
  >(null);
  const templateOperation = useRef(false);
  const configDirty =
    savedSnapshot &&
    (noteId !== savedSnapshot.noteId ||
      prompt !== savedSnapshot.prompt ||
      recheck !== savedSnapshot.recheck ||
      rules !== savedSnapshot.rules ||
      rememberRules !== savedSnapshot.rememberRules ||
      python.enabled !== (savedSnapshot.python?.enabled ?? false) ||
      python.code !== (savedSnapshot.python?.code ?? DEFAULT_PYTHON_CODE));
  const [stage, setStage] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<ReviewHistoryRecord[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [historyReadFailed, setHistoryReadFailed] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [historyMessage, setHistoryMessage] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [resumeCandidate, setResumeCandidate] = useState<ReviewHistoryRecord | null>(null);
  const [resumeEditing, setResumeEditing] = useState(false);
  const [resumeCode, setResumeCode] = useState("");
  const [inspectDraft, setInspectDraft] = useState(false);
  const [lastAttemptId, setLastAttemptId] = useState("");
  const [activePreflight, setActivePreflight] = useState<ReturnType<
    typeof checkReviewPreflight
  > | null>(null);
  const configLocked =
    busy ||
    previewBusy ||
    codeTesting ||
    configSaving ||
    !configLoaded ||
    !historyLoaded ||
    historyBusy;
  const [report, setReport] = useState("");
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");
  const [reportTitle, setReportTitle] = useState("审核报告");
  const [exporting, setExporting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const resumePanelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (resumeCandidate) {
      resumePanelRef.current?.scrollIntoView?.({ block: "start" });
      resumePanelRef.current?.focus({ preventScroll: true });
    }
  }, [resumeCandidate, resumeEditing]);
  const latestAttempt = history.find(record => record.id === lastAttemptId);
  const inspectionSource: ReviewInspectionSource =
    latestAttempt && !inspectDraft
      ? { ...latestAttempt, ...(busy ? { stage, status: "running" as const, report } : {}) }
      : {
          note: notes.find(note => note.id === noteId) ?? null,
          rule: {
            name: rules?.name ?? "",
            text: rulePreview?.text ?? "",
            method: rulePreview?.method ?? "",
          },
          ruleConfirmed: !!confirmedPreview,
          prompt,
          recheck,
          python,
          model: config.model,
          provider: reviewProviderLabel(config.baseUrl),
          status: "preview",
          stage: -1,
          report: "",
          error: "",
        };
  const inspectionLabel =
    latestAttempt && !inspectDraft ? `执行记录 ${latestAttempt.id}` : "待运行配置";
  const openResume = (record: ReviewHistoryRecord, edit = false) => {
    if (configLocked) return;
    if (edit && !canEditPythonRetry(record)) return;
    setResumeEditing(edit);
    setResumeCode(record.python?.code ?? "");
    setResumeCandidate(record);
  };
  useEffect(() => {
    let cancelled = false;
    listReviewHistory()
      .then(records => {
        if (!cancelled) {
          setHistory(records);
          setHistoryReadFailed(false);
        }
      })
      .catch(cause => {
        if (!cancelled) {
          setHistoryReadFailed(true);
          setHistoryMessage(
            `审核历史读取失败：${cause instanceof Error ? cause.message : String(cause)}`
          );
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const changeHistory = async (operation?: () => Promise<void>) => {
    if (historyBusy || busy) return;
    setHistoryBusy(true);
    setHistoryMessage("");
    try {
      if (operation) await operation();
      setHistory(await listReviewHistory());
      setHistoryReadFailed(false);
    } catch (cause) {
      setHistoryMessage(
        `审核历史操作失败：${cause instanceof Error ? cause.message : String(cause)}`
      );
    } finally {
      setHistoryBusy(false);
    }
  };
  const invalidatePreview = useCallback(() => {
    previewController.current?.abort();
    setRulePreview(null);
    setRulesConfirmed(false);
    setPreviewError("");
  }, []);
  const checklist = checkReviewPreflight({
    python,
    mode: "audit",
    note: notes.find(note => note.id === noteId),
    rules,
    preview: rulePreview,
    confirmed: rulesConfirmed,
    prompt,
    recheck,
    config,
    historyReady: historyLoaded && !historyReadFailed,
  });
  const previewChecklist = checkReviewPreflight({
    mode: "preview",
    rules,
    confirmed: false,
    prompt,
    recheck,
    config,
  });
  const resumeFile = resumeCandidate
    ? new File([resumeCandidate.rule.text], resumeCandidate.rule.name)
    : null;
  const resumeChecklist =
    resumeCandidate && resumeFile
      ? checkReviewPreflight({
          mode: "resume",
          note: resumeCandidate.note,
          rules: resumeFile,
          preview: {
            file: resumeFile,
            text: resumeCandidate.rule.text,
            method: resumeCandidate.rule.method as ReviewRulePreview["method"],
          },
          confirmed: true,
          prompt: resumeCandidate.prompt,
          recheck: resumeCandidate.recheck,
          python: resumeEditing ? { enabled: true, code: resumeCode } : resumeCandidate.python,
          config,
          checkpoint: resumeCandidate.checkpoint,
          source: resumeCandidate,
          historyReady: historyLoaded && !historyReadFailed,
        })
      : null;
  const previewRules = async () => {
    if (!rules || configLocked || previewController.current) return;
    if (!previewChecklist.canRun) {
      setPreviewError(previewChecklist.blockers.map(item => item.detail).join("；"));
      return;
    }
    const task = new AbortController();
    previewController.current = task;
    setPreviewBusy(true);
    setRulePreview(null);
    setRulesConfirmed(false);
    setPreviewError("");
    const timeout = window.setTimeout(
      () => task.abort(new DOMException("规则解析超时", "TimeoutError")),
      240000
    );
    try {
      const result = await prepareReviewRules({
        rules,
        config: { ...config },
        signal: task.signal,
      });
      task.signal.throwIfAborted();
      setRulePreview(result);
    } catch (cause) {
      setPreviewError(
        task.signal.aborted
          ? "规则解析已停止或超时，请重试"
          : cause instanceof Error
            ? cause.message
            : String(cause)
      );
    } finally {
      window.clearTimeout(timeout);
      previewController.current = null;
      setPreviewBusy(false);
    }
  };
  const rulesInputRef = useRef<HTMLInputElement | null>(null);
  const resetExecutionView = useCallback(() => {
    setComplete(false);
    setReport("");
    setError("");
    setStage(-1);
    setLastAttemptId("");
    setActivePreflight(null);
    setCodeLogs("");
    setShowHistory(false);
    setInspectDraft(false);
    setResumeCandidate(null);
    setResumeEditing(false);
    setResumeCode("");
  }, []);
  const applySavedTemplate = useCallback(
    (saved: SavedReviewConfig | null) => {
      const restored = saved ? restoreReviewRule(saved) : null;
      invalidatePreview();
      if (rulesInputRef.current) rulesInputRef.current.value = "";
      setNoteId(saved?.noteId ?? preferredNoteId);
      setPrompt(saved?.prompt ?? DEFAULT_REVIEW_PROMPT);
      setRecheck(saved?.recheck ?? false);
      setPython(saved?.python ?? { enabled: false, code: DEFAULT_PYTHON_CODE });
      setRules(restored);
      setRememberRules(!!restored);
      setPreviousRuleName(restored ? "" : (saved?.rule?.name ?? ""));
      setSavedAt(saved?.savedAt ?? null);
      setSavedSnapshot(
        saved
          ? {
              python: saved.python,
              noteId: saved.noteId,
              prompt: saved.prompt,
              recheck: saved.recheck,
              rules: restored,
              rememberRules: !!restored,
            }
          : null
      );
      resetExecutionView();
    },
    [preferredNoteId, invalidatePreview, resetExecutionView]
  );
  const unsavedTemplate =
    !!configDirty ||
    (templateId !== null &&
      templateName !== templates.find(item => item.id === templateId)?.name) ||
    (!templateId &&
      (prompt !== DEFAULT_REVIEW_PROMPT ||
        recheck ||
        python.enabled ||
        python.code !== DEFAULT_PYTHON_CODE ||
        !!rules ||
        rememberRules ||
        templateName !== "新工作流")) ||
    (!!resumeCandidate && resumeEditing && resumeCode !== resumeCandidate.python?.code);
  const applyTemplateRef = useRef(applySavedTemplate);
  useEffect(() => {
    applyTemplateRef.current = applySavedTemplate;
  }, [applySavedTemplate]);
  useEffect(() => {
    let cancelled = false;
    loadReviewTemplates()
      .then(collection => {
        if (cancelled) return;
        setTemplates(collection.items);
        setTemplateId(collection.activeId);
        const active = collection.items.find(item => item.id === collection.activeId);
        if (active) {
          setTemplateName(active.name);
          applyTemplateRef.current(active.config);
          setConfigMessage("已恢复本地工作流模板");
        }
      })
      .catch(cause => {
        if (cancelled) return;
        setConfigError(true);
        setConfigMessage(
          `配置读取失败，未恢复：${cause instanceof Error ? cause.message : String(cause)}`
        );
      })
      .finally(() => {
        if (!cancelled) setConfigLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const saveConfiguration = async (asNew = false) => {
    if (configLocked || templateOperation.current) return;
    templateOperation.current = true;
    const snapshot = { noteId, prompt, recheck, rules, rememberRules, python };
    setConfigSaving(true);
    setConfigError(false);
    try {
      let name = templateName;
      const current = templates.find(item => item.id === templateId);
      if (asNew && current && name.trim() === current.name) {
        let n = 1;
        do {
          name = `${current.name.slice(0, 44)}（副本${n === 1 ? "" : n}）`;
          n++;
        } while (
          templates.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())
        );
      }
      const collection = await saveReviewTemplate({
        id: asNew ? undefined : (templateId ?? undefined),
        name,
        input: snapshot,
        expectedUpdatedAt: asNew ? undefined : current?.updatedAt,
      });
      const active = collection.items.find(item => item.id === collection.activeId)!;
      setTemplates(collection.items);
      setTemplateId(collection.activeId);
      setTemplateName(active.name);
      const saved = active.config;
      setSavedSnapshot(snapshot);
      setSavedAt(saved.savedAt);
      if (asNew || !templateId) resetExecutionView();
      setConfigMessage(
        rememberRules && rules
          ? "配置及规则文件已保存到本地，应用备份也会包含规则文件"
          : "配置已保存到本地，刷新后请重新选择规则文件"
      );
    } catch (cause) {
      setConfigError(true);
      setConfigMessage(`配置保存失败：${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      templateOperation.current = false;
      setConfigSaving(false);
    }
  };
  const clearConfiguration = async () => {
    if (configLocked || templateOperation.current) return;
    if (templateId) setPendingTemplate({ kind: "delete", id: templateId });
    else if (unsavedTemplate) setPendingTemplate({ kind: "switch", id: null });
    else applySavedTemplate(null);
  };
  const performTemplateChange = async (action: NonNullable<typeof pendingTemplate>) => {
    if (configLocked || templateOperation.current) return;
    templateOperation.current = true;
    setConfigSaving(true);
    setConfigError(false);
    try {
      const current = templates.find(item => item.id === templateId);
      const collection =
        action.kind === "delete"
          ? await deleteReviewTemplate(action.id, current?.updatedAt)
          : await selectReviewTemplate(action.id);
      setTemplates(collection.items);
      setTemplateId(collection.activeId);
      const active = collection.items.find(item => item.id === collection.activeId);
      setTemplateName(active?.name ?? "新工作流");
      applySavedTemplate(active?.config ?? null);
      setPendingTemplate(null);
      setConfigMessage(
        action.kind === "delete"
          ? "模板已删除，审核历史保留"
          : active
            ? `已切换到「${active.name}」，请重新预览并确认规则`
            : "已新建未保存的工作流，其他模板保留"
      );
    } catch (cause) {
      setConfigError(true);
      setConfigMessage(`模板操作失败：${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      templateOperation.current = false;
      setConfigSaving(false);
    }
  };
  const chooseTemplate = (id: string | null) => {
    if (configLocked || templateOperation.current) return;
    if (unsavedTemplate) setPendingTemplate({ kind: "switch", id });
    else void performTemplateChange({ kind: "switch", id });
  };
  const renameTemplate = async () => {
    if (configLocked || templateOperation.current || !templateId) return;
    templateOperation.current = true;
    setConfigSaving(true);
    setConfigError(false);
    try {
      const current = templates.find(item => item.id === templateId);
      const collection = await renameReviewTemplate(templateId, templateName, current?.updatedAt);
      setTemplates(collection.items);
      setTemplateName(collection.items.find(item => item.id === templateId)!.name);
      setConfigMessage("模板已重命名，未保存的配置修改仍需点击保存配置");
    } catch (cause) {
      setConfigError(true);
      setConfigMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      templateOperation.current = false;
      setConfigSaving(false);
    }
  };
  useEffect(
    () => () => {
      controller.current?.abort();
      previewController.current?.abort();
    },
    []
  );
  const run = async (resumeRecord?: ReviewHistoryRecord, editedCode?: string) => {
    if (controller.current || configLocked) return;
    let editedRetry: ReturnType<typeof preparePythonRetry> | undefined;
    if (editedCode !== undefined) {
      try {
        if (!resumeRecord) throw new Error("请选择包含完整 Python 输入的历史任务");
        editedRetry = preparePythonRetry(resumeRecord, editedCode);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
        return;
      }
    }
    if (!resumeRecord && (!confirmedPreview || !rulePreview)) {
      setError("请先预览规则并确认内容后再运行审核");
      return;
    }
    const note = resumeRecord?.note ?? getNotes().find(note => note.id === noteId);
    const runRules = resumeRecord
      ? new File([resumeRecord.rule.text], resumeRecord.rule.name, { type: "text/plain" })
      : rules;
    const runPreview =
      resumeRecord && runRules
        ? {
            file: runRules,
            text: resumeRecord.rule.text,
            method: resumeRecord.rule.method as ReviewRulePreview["method"],
          }
        : rulePreview;
    const runPrompt = resumeRecord?.prompt ?? prompt;
    const runRecheck = resumeRecord?.recheck ?? recheck;
    const runPython = editedRetry?.python ?? (resumeRecord ? resumeRecord.python : { ...python });
    const runCheckpoint = editedRetry?.checkpoint ?? resumeRecord?.checkpoint;
    if (!note || !runRules || !runPreview) {
      setComplete(false);
      setError("请先选择待审核笔记和规则文件");
      return;
    }
    const executionCheck = checkReviewPreflight({
      python: runPython,
      mode: resumeRecord ? "resume" : "audit",
      note,
      rules: runRules,
      preview: runPreview,
      confirmed: resumeRecord ? true : rulesConfirmed,
      prompt: runPrompt,
      recheck: runRecheck,
      config,
      historyReady: historyLoaded && !historyReadFailed,
      checkpoint: runCheckpoint,
      source: resumeRecord,
    });
    if (!executionCheck.canRun) {
      setError(`运行前检查未通过：${executionCheck.blockers.map(item => item.detail).join("；")}`);
      return;
    }
    setActivePreflight(executionCheck);
    if (resumeRecord && executionCheck.reviewCalls > 0) {
      let provider = "";
      try {
        provider = new URL(config.baseUrl, location.origin).origin;
      } catch {
        provider = "";
      }
      if (config.model !== resumeRecord.model || provider !== resumeRecord.provider) {
        setError(
          "当前服务商或模型与历史记录不同，请先切回原设置；如需采用新设置，请重新发起审核。"
        );
        return;
      }
    }
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setComplete(false);
    setReport(runCheckpoint?.codeInputReport ?? runCheckpoint?.initialReport ?? "");
    setShowHistory(false);
    setError("");
    setStage(-1);
    setCodeLogs("");
    setInspectDraft(false);
    if (resumeRecord) setPython(runPython ?? { enabled: false, code: DEFAULT_PYTHON_CODE });
    setReportTitle(`${note.title || "未命名笔记"}-审核报告`);
    let historyRecord: ReviewHistoryRecord | null = null;
    let partialReport = runCheckpoint?.codeInputReport ?? runCheckpoint?.initialReport ?? "";
    let lastStage = -1;
    const runConfig =
      resumeRecord && executionCheck.reviewCalls === 0
        ? { baseUrl: resumeRecord.provider, model: resumeRecord.model, apiKey: "" }
        : { ...config };
    const archive = async (
      status: "completed" | "failed" | "stopped",
      reportText: string,
      errorText: string
    ) => {
      if (!historyRecord) return;
      try {
        await finishReviewHistory(historyRecord.id, {
          status,
          report: reportText,
          error: errorText,
          stage: lastStage,
        });
        setHistory(await listReviewHistory());
        setHistoryMessage("");
      } catch (cause) {
        setHistoryMessage(
          `历史归档失败，当前结果仍可查看或导出：${cause instanceof Error ? cause.message : String(cause)}`
        );
      }
    };
    const timeout = window.setTimeout(
      () => task.abort(new DOMException("审核超时，请重试或拆分文件", "TimeoutError")),
      240000
    );
    try {
      historyRecord = await startReviewHistory({
        codeEdited: !!editedRetry,
        python: runPython,
        note: { id: note.id, title: note.title, content: note.content },
        rule: { name: runRules.name, text: runPreview.text, method: runPreview.method },
        prompt: runPrompt,
        recheck: runRecheck,
        model: runConfig.model,
        baseUrl: runConfig.baseUrl,
        checkpoint: runCheckpoint,
        parentId: resumeRecord?.id,
        rootRunId: resumeRecord ? (resumeRecord.rootRunId ?? resumeRecord.id) : undefined,
      });
      setLastAttemptId(historyRecord.id);
      setHistory(await listReviewHistory());
      task.signal.throwIfAborted();
      const attemptId = historyRecord.id;
      await withReviewExecutionLock(historyRecord.rootRunId ?? attemptId, async () => {
        const result = await runReviewWorkflow({
          python: runPython,
          onCodeLog: text => setCodeLogs(current => (current + text + "\n").slice(0, 20000)),
          note: { ...note },
          rules: runRules,
          confirmedRules: runPreview,
          prompt: runPrompt,
          recheck: runRecheck,
          checkpoint: runCheckpoint,
          onCheckpoint: async checkpoint => {
            await saveReviewCheckpoint(attemptId, checkpoint);
            if (checkpoint.codeInputReport && !checkpoint.finalReport) {
              partialReport = checkpoint.codeInputReport;
              setReport(checkpoint.codeInputReport);
            }
            setHistory(await listReviewHistory());
          },
          config: runConfig,
          signal: task.signal,
          onStage: value => {
            lastStage = value;
            setStage(value);
          },
          onDelta: text => {
            partialReport += text;
            setReport(current => current + text);
          },
        });
        task.signal.throwIfAborted();
        setReport(result);
        setComplete(true);
        await archive("completed", result, "");
      });
    } catch (cause) {
      const message = task.signal.aborted
        ? task.signal.reason?.name === "TimeoutError"
          ? "审核超时，请重试或拆分文件"
          : "已停止；当前内容不是完整报告"
        : cause instanceof Error
          ? cause.message
          : String(cause);
      const safeMessage = config.apiKey
        ? message.split(config.apiKey).join("[凭据已隐藏]")
        : message;
      setError(safeMessage);
      await archive(
        task.signal.aborted && task.signal.reason?.name !== "TimeoutError" ? "stopped" : "failed",
        partialReport,
        safeMessage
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
          <p>笔记 + 规则 → AI 审核{python.enabled ? " → Python 处理" : ""} → 审核报告</p>
        </div>
        <div className="review-workflow-actions">
          {latestAttempt && (
            <button type="button" disabled={busy} onClick={() => setInspectDraft(value => !value)}>
              {inspectDraft ? "查看本次执行数据" : "查看当前配置数据"}
            </button>
          )}
          <button type="button" onClick={() => setShowHistory(current => !current)}>
            {showHistory ? "返回当前报告" : `审核历史（${history.length}）`}
          </button>
          <button
            type="button"
            disabled={configLocked || !!pendingTemplate}
            onClick={() => void saveConfiguration()}
          >
            {configSaving ? "正在保存…" : "保存配置"}
          </button>
          <button
            type="button"
            disabled={configLocked || !!pendingTemplate}
            onClick={() => void clearConfiguration()}
          >
            清除已保存配置
          </button>
          <button type="button" onClick={onSettings}>
            AI 设置
          </button>
          {busy ? (
            <button type="button" onClick={() => controller.current?.abort()}>
              停止工作流
            </button>
          ) : (
            <button
              type="button"
              className="review-run"
              disabled={configLocked || !checklist.canRun}
              onClick={() => void run()}
            >
              运行审核
            </button>
          )}
        </div>
      </header>
      <ReviewTemplatePicker
        items={templates}
        activeId={templateId}
        name={templateName}
        disabled={configLocked || !!pendingTemplate}
        onNameChange={setTemplateName}
        onSelect={id => chooseTemplate(id || null)}
        onSaveAs={() => void saveConfiguration(true)}
        onRename={() => void renameTemplate()}
        onDelete={() => templateId && setPendingTemplate({ kind: "delete", id: templateId })}
        onNew={() => chooseTemplate(null)}
      />
      {pendingTemplate && (
        <div
          className="review-template-confirm"
          role="alertdialog"
          aria-label={
            pendingTemplate.kind === "delete" ? "确认删除工作流模板" : "确认切换工作流模板"
          }
        >
          <p>
            {pendingTemplate.kind === "delete"
              ? "删除此模板及其中记住的规则文件？当前未保存的修改也会丢弃，其他模板和审核历史保留。"
              : "当前有未保存的修改，切换会丢弃这些修改并清除规则确认及当前结果展示。若要保留，请先取消并保存配置。"}
          </p>
          <div className="review-workflow-actions">
            <button
              type="button"
              disabled={configLocked}
              onClick={() => void performTemplateChange(pendingTemplate)}
            >
              {pendingTemplate.kind === "delete" ? "确认删除模板" : "放弃修改并切换"}
            </button>
            <button
              autoFocus
              type="button"
              disabled={configSaving}
              onClick={() => setPendingTemplate(null)}
            >
              取消模板操作
            </button>
          </div>
        </div>
      )}
      {!resumeCandidate && (
        <ReviewPreflightPanel result={busy && activePreflight ? activePreflight : checklist} />
      )}
      {resumeCandidate && (
        <div
          className="review-config-status review-resume-panel"
          ref={resumePanelRef}
          tabIndex={-1}
          role="region"
          aria-label="确认继续审核"
        >
          {resumeChecklist && (
            <ReviewPreflightPanel result={resumeChecklist} title="继续任务前检查" />
          )}
          <p>
            继续「{resumeCandidate.note.title}
            」：将使用该历史记录的笔记、确认规则、提示词及 Python 脚本快照，不带入当前编辑内容。
            {resumeEditing
              ? "本次仅将 Python 脚本替换为下方编辑后的版本，创建新的关联记录，不覆盖原记录。"
              : ""}
            起点：
            {resumeCandidate.checkpoint?.finalReport
              ? "保存已完成结果"
              : resumeCandidate.checkpoint?.codeInputReport && resumeCandidate.python?.enabled
                ? resumeEditing
                  ? "Python 代码节点（使用修改后的脚本）"
                  : "Python 代码节点（使用历史脚本）"
                : resumeCandidate.checkpoint?.initialReport && resumeCandidate.recheck
                  ? "二次复核"
                  : "AI 审核（重新执行该节点）"}
            。需要重新执行的 AI 请求可能再次计费。
          </p>
          {resumeEditing && (
            <div className="review-resume-editor">
              <p>
                只重跑 Python 和报告输出，不再次调用
                AI。试运行默认使用历史报告输入；修改测试报告不会改变正式续跑输入。
              </p>
              <details>
                <summary>原脚本（只读）</summary>
                <pre className="review-python-log">{resumeCandidate.python?.code}</pre>
              </details>
              <PythonWorkflowNode
                key={resumeCandidate.id}
                config={{ enabled: true, code: resumeCode }}
                disabled={configLocked}
                canDisable={false}
                onChange={value => setResumeCode(value.code)}
                initialTestReport={resumeCandidate.checkpoint?.codeInputReport}
                getInput={() => ({
                  note: {
                    title: resumeCandidate.note.title,
                    content: resumeCandidate.note.content,
                  },
                  rules: resumeCandidate.rule.text,
                })}
                onTestingChange={setCodeTesting}
                runLogs=""
              />
            </div>
          )}
          <div className="review-workflow-actions">
            <button
              type="button"
              disabled={configLocked || !resumeChecklist?.canRun}
              onClick={() => {
                const record = resumeCandidate;
                setResumeCandidate(null);
                void run(record, resumeEditing ? resumeCode : undefined);
              }}
            >
              {resumeEditing ? "使用新代码继续" : "确认继续"}
            </button>
            <button type="button" disabled={codeTesting} onClick={() => setResumeCandidate(null)}>
              取消继续
            </button>
          </div>
        </div>
      )}
      <p className="review-config-status">
        运行审核会在当前浏览器保存笔记、确认规则和报告快照，随应用备份导出。最多保留最近 30
        条，较旧记录可能因容量限制清理。
      </p>
      {historyMessage && (
        <p className="ai-model-error" role="alert">
          {historyMessage}
        </p>
      )}
      <div className="review-config-status" role={configError ? "alert" : "status"}>
        <span>
          {!configLoaded
            ? "正在读取本地配置…"
            : unsavedTemplate
              ? "配置有未保存的修改"
              : savedAt
                ? `已保存 · ${new Date(savedAt).toLocaleString()}`
                : "尚未保存配置"}
        </span>
        {configMessage && <span>{configMessage}</span>}
      </div>
      <div className="review-workflow-body">
        <div className="review-workflow-nodes" aria-label="审核工作流节点">
          {WORKFLOW_NODES.map((label, index) => (
            <section
              key={label}
              className="review-node"
              data-state={
                (index === 3 && !recheck) || (index === 4 && !python.enabled)
                  ? "skipped"
                  : complete || (index === 5 && !python.enabled ? 4 : index) < stage
                    ? "done"
                    : (index === 5 && !python.enabled ? 4 : index) === stage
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
                  {(index === 3 && !recheck) || (index === 4 && !python.enabled)
                    ? "未启用"
                    : complete || (index === 5 && !python.enabled ? 4 : index) < stage
                      ? "完成"
                      : (index === 5 && !python.enabled ? 4 : index) === stage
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
                    disabled={configLocked}
                    value={noteId}
                    title={notes.find(note => note.id === noteId)?.title || "选择待审核笔记"}
                    onChange={event => setNoteId(event.target.value)}
                  >
                    <option value="">从文件树或此处选择笔记</option>
                    {noteId && !notes.some(note => note.id === noteId) && (
                      <option value={noteId}>所选笔记已不可用，请重新选择</option>
                    )}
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
                      ref={rulesInputRef}
                      disabled={configLocked}
                      type="file"
                      accept=".md,.markdown,.txt,.pdf,.doc,.docx"
                      onChange={event => {
                        invalidatePreview();
                        setRules(event.target.files?.[0] ?? null);
                        setPreviousRuleName("");
                        setError("");
                      }}
                    />
                  </label>
                  <p>
                    {rules
                      ? `${rules.name} · ${(rules.size / 1024).toFixed(1)} KB`
                      : "支持 MD、TXT、Word 和 PDF，最大 20 MB"}
                  </p>
                  <div className="review-workflow-actions">
                    <button
                      type="button"
                      disabled={configLocked || !previewChecklist.canRun}
                      onClick={() => void previewRules()}
                    >
                      {rulePreview ? "重新提取规则" : "预览规则"}
                    </button>
                    {previewBusy && (
                      <button type="button" onClick={() => previewController.current?.abort()}>
                        取消规则解析
                      </button>
                    )}
                  </div>
                  {rules && previewChecklist.blockers.length > 0 && (
                    <p className="review-preflight-blocks">
                      无法预览：{previewChecklist.blockers.map(item => item.detail).join("；")}
                    </p>
                  )}
                  <p role="status">
                    {previewBusy
                      ? "正在准备规则预览，尚未开始审核…"
                      : confirmedPreview
                        ? "规则已确认，可以运行审核"
                        : "请先预览并核对规则，再勾选确认。"}
                  </p>
                  <p>
                    MD/TXT 在本地读取；Word/PDF
                    点击预览后会上传当前服务商，可能产生解析费用。DeepSeek 另需一次 AI
                    原文提取，必须人工检查遗漏或改写。
                  </p>
                  {previewError && (
                    <p className="ai-model-error" role="alert">
                      {previewError}
                    </p>
                  )}
                  {rulePreview?.file === rules && rulePreview && (
                    <>
                      <p>
                        {rulePreview.method === "deepseek-ai"
                          ? "AI 提取结果，不能保证与原文件完全一致"
                          : rulePreview.method === "zhipu"
                            ? "智谱解析结果，请核对原文件"
                            : "本地读取的规则原文"}{" "}
                        · {rulePreview.text.length} 字符
                      </p>
                      <label>
                        规则预览（可修改）
                        <textarea
                          rows={9}
                          disabled={busy || configSaving}
                          value={rulePreview.text}
                          onChange={event => {
                            setRulePreview({ ...rulePreview, text: event.target.value });
                            setRulesConfirmed(false);
                          }}
                        />
                      </label>
                      <label className="review-toggle">
                        <input
                          type="checkbox"
                          checked={rulesConfirmed}
                          disabled={
                            busy ||
                            configSaving ||
                            !rulePreview.text.trim() ||
                            rulePreview.text.length > 40000
                          }
                          onChange={event => setRulesConfirmed(event.target.checked)}
                        />
                        我已核对规则内容，确认用于审核
                      </label>
                      <p>
                        审核只使用上方确认的文本，不重复解析原文件。修改文本后需重新确认；预览修改和确认状态不会随保存配置保留。
                      </p>
                      {rulePreview.text.length > 40000 && (
                        <p className="ai-model-error" role="alert">
                          规则超过 40000 字符，请拆分或缩小范围后再确认。
                        </p>
                      )}
                    </>
                  )}
                  {previousRuleName && !rules && (
                    <p>上次规则：{previousRuleName}（仅保存名称，请重新上传）</p>
                  )}
                  <label className="review-toggle">
                    <input
                      type="checkbox"
                      checked={rememberRules}
                      disabled={configLocked || !rules}
                      onChange={event => setRememberRules(event.target.checked)}
                    />
                    保存配置时记住此规则文件
                  </label>
                  <p>
                    勾选后文件内容保存在当前浏览器 IndexedDB，随应用备份导出；Word/PDF
                    预览时会发送服务商。取消勾选后再次保存可移除已记住的规则内容。
                  </p>
                  <p>
                    此选项只控制配置中的原始文件；审核历史仍保存确认规则文本，需要时请单独删除历史记录。
                  </p>
                  <p>
                    点击预览时按文件类型处理规则，确认后运行才发送笔记和确认文本。DeepSeek
                    原文件预览需 deepseek-flash，云端解析可能单独计费。
                  </p>
                </>
              )}
              {index === 2 && (
                <>
                  <p>当前模型：{config.model || "尚未配置"}</p>
                  <label>
                    审核提示词
                    <textarea
                      disabled={configLocked}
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
                    disabled={configLocked}
                    type="checkbox"
                    checked={recheck}
                    onChange={event => setRecheck(event.target.checked)}
                  />
                  增加一次 AI 调用，复核规则依据和报告证据
                </label>
              )}
              {index === 4 && (
                <PythonWorkflowNode
                  key={templateId ?? "draft"}
                  config={python}
                  disabled={configLocked}
                  onChange={setPython}
                  onTestingChange={setCodeTesting}
                  runLogs={codeLogs}
                  getInput={() => {
                    const note = getNotes().find(note => note.id === noteId);
                    return {
                      note: { title: note?.title ?? "", content: note?.content ?? "" },
                      rules: rulePreview?.text ?? "",
                    };
                  }}
                />
              )}
              {index === 5 && (
                <p>生成只读报告，支持 Markdown 下载和 PDF 打印保存，不修改原笔记。</p>
              )}
              <ReviewNodeInspector
                key={`${latestAttempt?.id ?? "draft"}-${inspectDraft}`}
                name={label}
                data={inspectReviewNode(inspectionSource, index)}
                sourceLabel={inspectionLabel}
              />
            </section>
          ))}
        </div>
        <section className="review-workflow-output" aria-label="审核报告">
          {showHistory && (
            <ReviewHistoryPanel
              records={history}
              busy={configLocked}
              onRefresh={() => void changeHistory()}
              onDelete={id => void changeHistory(() => deleteReviewHistory(id))}
              onClear={() => void changeHistory(clearReviewHistory)}
              onResume={record => openResume(record)}
              onEditPython={record => openResume(record, true)}
              onLocateEvidence={onLocateEvidence}
            />
          )}
          <div hidden={showHistory}>
            <h3>{reportTitle}</h3>
            {error && (
              <p className="ai-model-error" role="alert">
                {error}
              </p>
            )}
            {error && history.some(record => record.id === lastAttemptId) && (
              <button
                type="button"
                disabled={configLocked}
                onClick={() => openResume(history.find(record => record.id === lastAttemptId)!)}
              >
                从检查点重试
              </button>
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
            {error && latestAttempt && canEditPythonRetry(latestAttempt) && (
              <button
                type="button"
                disabled={configLocked}
                onClick={() => openResume(latestAttempt, true)}
              >
                修改代码并继续
              </button>
            )}
            {report && (
              <ReviewReport
                key={lastAttemptId}
                content={report}
                note={latestAttempt?.note}
                onLocate={onLocateEvidence}
              />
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
          </div>
        </section>
      </div>
    </div>
  );
}
