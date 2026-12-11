import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type {
  AiChat,
  AiSelectionRequest,
  AiNoteActionResult,
  AiNoteApplyMode,
  AiNoteApplyPreview,
  AiNoteContext,
  AiNoteContextMode,
  BuiltInAiUiStyle,
} from "@types";
import type { SpeechController } from "@hooks/useSpeech";
import type { AiQuickPrompt } from "../constants/aiPrompts";
import type { NoteAgentPanelState } from "@hooks/useNoteAgent";
import type { AgentNote } from "@utils/noteAgent";
import { buildNoteReferenceContext, type AiNoteReference } from "@utils/aiNoteReference";
import { AiNoteReferencePicker } from "./AiNoteReferencePicker";
import { exportAsPDF, exportMarkdownContent } from "@utils/export";

export interface TtsPanelConfig {
  engine: "browser" | "api";
  auto: boolean;
  browser: { voiceName: string; rate: number };
  api: { baseUrl: string; apiKey: string; model: string; voice: string; speed: number };
}

interface AiChatPanelProps {
  selectionRequest?: AiSelectionRequest | null;
  embedded?: boolean;
  referenceRequest?: { noteId: string } | null;
  getReferenceNotes?: () => AgentNote[];
  agent?: NoteAgentPanelState;
  anchor: { x: number; y: number };
  noteTitle: string | null;
  keyMissing: boolean;
  tts: TtsPanelConfig;
  speech: SpeechController;
  quickPrompts: AiQuickPrompt[];
  getNoteContext: (mode: AiNoteContextMode) => AiNoteContext | null;
  createNoteApplyPreview: (mode: AiNoteApplyMode, content: string) => AiNoteApplyPreview | null;
  onApplyNotePreview: (preview: AiNoteApplyPreview) => AiNoteActionResult;
  canUndoNoteApply: boolean;
  onUndoNoteApply: () => AiNoteActionResult;
  uiStyle: BuiltInAiUiStyle;
  themeStyle: React.CSSProperties;
  onToggleTtsAuto: () => void;
  onToggleTtsEngine: () => void;
  chats: AiChat[];
  activeChat: AiChat | null;
  activeChatId: string | null;
  onSelectChat: (id: string) => void;
  streaming: boolean;
  error: string | null;
  onSend: (text: string, noteContext: AiNoteContext | null) => void;
  onStop: () => void;
  onNewChat: () => void;
  onDeleteChat: (id: string) => void;
  onClose: () => void;
  onOpenSettings: () => void;
}

const PANEL_WIDTH = 480;
const PANEL_MAX_HEIGHT = 680;
const VIEWPORT_MARGIN = 8;
const BOTTOM_THRESHOLD = 56;
type ContextSelection = "none" | "reference" | "captured" | AiNoteContextMode;

interface ViewportBounds {
  width: number;
  height: number;
  left: number;
  top: number;
}

const MarkdownMessage = memo(function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="ai-msg-markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
    </div>
  );
});

function contentExcerpt(content: string, maxChars = 600): string {
  if (content.length <= maxChars) return content || "（空内容）";
  return `${content.slice(0, maxChars)}\n…（预览已截断）`;
}

function getViewportBounds(): ViewportBounds {
  const viewport = window.visualViewport;
  return viewport
    ? {
        width: viewport.width,
        height: viewport.height,
        left: viewport.offsetLeft,
        top: viewport.offsetTop,
      }
    : { width: window.innerWidth, height: window.innerHeight, left: 0, top: 0 };
}

function panelStyle(
  anchor: { x: number; y: number },
  viewport: ViewportBounds,
  expanded: boolean
): React.CSSProperties {
  const right = viewport.left + viewport.width;
  const bottom = viewport.top + viewport.height;
  const margin = Math.max(0, Math.min(VIEWPORT_MARGIN, viewport.width / 2, viewport.height / 2));
  const width = Math.max(0, Math.min(expanded ? 960 : PANEL_WIDTH, viewport.width - margin * 2));
  const height = Math.max(
    0,
    Math.min(expanded ? 900 : PANEL_MAX_HEIGHT, viewport.height - margin * 2)
  );
  const preferredLeft =
    anchor.x > viewport.left + viewport.width / 2 ? anchor.x - width - 12 : anchor.x + 68;
  const left = expanded
    ? viewport.left + (viewport.width - width) / 2
    : Math.max(viewport.left + margin, Math.min(right - width - margin, preferredLeft));
  const top = expanded
    ? viewport.top + (viewport.height - height) / 2
    : Math.max(viewport.top + margin, Math.min(bottom - height - margin, anchor.y - 40));
  return { left, top, width, height };
}

export function AiChatPanel(props: AiChatPanelProps) {
  const {
    anchor,
    noteTitle,
    keyMissing,
    tts,
    speech,
    quickPrompts,
    getNoteContext,
    createNoteApplyPreview,
    onApplyNotePreview,
    canUndoNoteApply,
    onUndoNoteApply,
    uiStyle,
    themeStyle,
    onToggleTtsAuto,
    onToggleTtsEngine,
    chats,
    activeChat,
    activeChatId,
    onSelectChat,
    streaming,
    error,
    onSend,
    onStop,
    onNewChat,
    onDeleteChat,
    onClose,
    onOpenSettings,
    agent,
    getReferenceNotes,
    embedded = false,
    referenceRequest,
    selectionRequest,
  } = props;

  const [input, setInput] = useState("");
  const [exportingReply, setExportingReply] = useState<number | null>(null);
  const exportLockRef = useRef(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [contextMode, setContextMode] = useState<ContextSelection>("none");
  const [noteReference, setNoteReference] = useState<AiNoteReference | null>(null);
  const [contextInfo, setContextInfo] = useState<AiNoteContext | null>(null);
  const [capturedContext, setCapturedContext] = useState<AiNoteContext | null>(null);
  const [lastSelectionRequest, setLastSelectionRequest] = useState<typeof selectionRequest>(null);
  if (selectionRequest !== lastSelectionRequest) {
    setLastSelectionRequest(selectionRequest);
    if (selectionRequest) {
      setCapturedContext(selectionRequest.context);
      setContextInfo(selectionRequest.context);
      setContextMode("captured");
      setInput(selectionRequest.prompt);
      setSendError(null);
    }
  }
  const [lastReferenceRequest, setLastReferenceRequest] = useState<typeof referenceRequest>(null);
  if (referenceRequest !== lastReferenceRequest) {
    setLastReferenceRequest(referenceRequest);
    if (referenceRequest) {
      const note = getReferenceNotes?.().find(note => note.id === referenceRequest.noteId);
      if (note) {
        const reference: AiNoteReference = {
          noteId: note.id,
          range: "full",
          sectionStart: null,
          startLine: 1,
          endLine: note.content.split("\n").length,
        };
        setNoteReference(reference);
        setContextMode("reference");
        setContextInfo(buildNoteReferenceContext(note, reference));
        setSendError(null);
      }
    }
  }
  const [contextPreviewOpen, setContextPreviewOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [pendingDeleteChatId, setPendingDeleteChatId] = useState<string | null>(null);
  const [noteApplyPreview, setNoteApplyPreview] = useState<AiNoteApplyPreview | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [viewport, setViewport] = useState<ViewportBounds>(getViewportBounds);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const agentDecisionRef = useRef<HTMLButtonElement>(null);
  const deleteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteButtonRef = useRef<HTMLButtonElement>(null);
  const cancelApplyButtonRef = useRef<HTMLButtonElement>(null);
  const followOutputRef = useRef(true);
  const { supported: ttsSupported, speakMessage, stop: stopSpeech, speechError } = speech;
  const autoReadKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!agent?.pendingChange) return;
    const frame = requestAnimationFrame(() => {
      agentDecisionRef.current?.focus({ preventScroll: true });
      agentDecisionRef.current?.scrollIntoView?.({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [agent?.pendingChange]);
  const style = panelStyle(anchor, viewport, expanded);

  const messages = useMemo(() => activeChat?.messages ?? [], [activeChat]);
  const ttsAvailable = ttsSupported || tts.engine === "api";
  const apiReady = tts.api.apiKey.trim() !== "" && tts.api.baseUrl.trim() !== "";

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (keyMissing) settingsButtonRef.current?.focus();
      else inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [keyMissing]);

  useEffect(() => {
    const visualViewport = window.visualViewport;
    const handleViewportChange = () => setViewport(getViewportBounds());
    window.addEventListener("resize", handleViewportChange);
    visualViewport?.addEventListener("resize", handleViewportChange);
    visualViewport?.addEventListener("scroll", handleViewportChange);
    return () => {
      window.removeEventListener("resize", handleViewportChange);
      visualViewport?.removeEventListener("resize", handleViewportChange);
      visualViewport?.removeEventListener("scroll", handleViewportChange);
    };
  }, []);

  useEffect(() => {
    return () => stopSpeech();
  }, [stopSpeech]);

  useEffect(() => {
    if (!tts.auto || streaming || !ttsAvailable || keyMissing) return;
    if (tts.engine === "api" && !apiReady) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || !last.content) return;
    const key = `${activeChatId}:${messages.length - 1}`;
    if (autoReadKeysRef.current.has(key)) return;
    autoReadKeysRef.current.add(key);
    speakMessage(key, last.content, {
      engine: tts.engine,
      browser: tts.browser,
      api: tts.api,
    });
  }, [
    messages,
    streaming,
    tts.auto,
    tts.engine,
    tts.browser,
    tts.api,
    ttsAvailable,
    apiReady,
    activeChatId,
    keyMissing,
    speakMessage,
  ]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && followOutputRef.current) list.scrollTop = list.scrollHeight;
  }, [activeChat?.messages, streaming, expanded, viewport]);

  const lastAssistantStreaming =
    streaming && messages.length > 0 && messages[messages.length - 1].role === "assistant";

  useEffect(() => {
    if (!quickOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setQuickOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [quickOpen]);

  useEffect(() => {
    if (!pendingDeleteChatId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setPendingDeleteChatId(null);
      window.requestAnimationFrame(() => deleteButtonRef.current?.focus());
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pendingDeleteChatId]);

  useEffect(() => {
    if (!noteApplyPreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setNoteApplyPreview(null);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [noteApplyPreview]);

  const readContext = (mode: Exclude<ContextSelection, "none">, reference = noteReference) => {
    if (mode === "captured") return capturedContext;
    if (mode !== "reference") return getNoteContext(mode);
    if (!reference) throw new Error("请先选择要分析的笔记");
    return buildNoteReferenceContext(
      getReferenceNotes?.().find(note => note.id === reference.noteId),
      reference
    );
  };

  const resolveContext = (): { valid: boolean; value: AiNoteContext | null } => {
    if (contextMode === "none") return { valid: true, value: null };
    let context: AiNoteContext | null;
    try {
      context = readContext(contextMode);
    } catch (error) {
      setContextInfo(null);
      setSendError(error instanceof Error ? error.message : String(error));
      return { valid: false, value: null };
    }
    if (!context) {
      setContextInfo(null);
      setSendError(
        contextMode === "selection" ? "请先在编辑器中选择一段文字" : "当前没有可引用的笔记内容"
      );
      return { valid: false, value: null };
    }
    setContextInfo(context);
    return { valid: true, value: context };
  };

  const handleContextModeChange = (mode: ContextSelection) => {
    setSendError(null);
    setContextMode(mode);
    setContextPreviewOpen(false);
    setActionMessage(null);
    if (mode === "none") {
      setContextInfo(null);
      return;
    }
    try {
      const context = readContext(mode);
      setContextInfo(context);
      if (!context)
        setActionMessage(mode === "selection" ? "请先在编辑器中选择一段文字" : "无法读取当前笔记");
    } catch (error) {
      setContextInfo(null);
      setActionMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleReferenceChange = (reference: AiNoteReference) => {
    setSendError(null);
    setNoteReference(reference);
    try {
      setContextInfo(readContext("reference", reference));
      setActionMessage(null);
    } catch (error) {
      setContextInfo(null);
      setActionMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const sendPrompt = (prompt: AiQuickPrompt) => {
    if (streaming || keyMissing) return;
    if (prompt.needsNote && contextMode === "none") return;
    const context = resolveContext();
    if (!context.valid) return;
    setQuickOpen(false);
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    onSend(prompt.text, context.value);
  };

  const handleSend = () => {
    const text = input.trim();
    setSendError(null);
    if (!text || keyMissing) return;
    if (streaming) {
      setSendError("上一条消息仍在处理中，请先点击“停止生成”，再发送新消息。");
      return;
    }
    const context = resolveContext();
    if (!context.valid) return;
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    onSend(text, context.value);
    setInput("");
  };

  const copyAssistantMessage = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setActionMessage("AI 回复已复制");
    } catch {
      setActionMessage("复制失败，请手动选择内容");
    }
  };

  const exportAssistantMessage = async (content: string, index: number, format: "md" | "pdf") => {
    if (exportLockRef.current || !content.trim()) return;
    exportLockRef.current = true;
    setExportingReply(index);
    const title = `${activeChat?.title || noteTitle || "AI 回复"}-回复${index + 1}`;
    try {
      if (format === "md") {
        exportMarkdownContent(content, title);
        setActionMessage("已发起 Markdown 文件下载");
      } else {
        const now = Date.now();
        await exportAsPDF({
          id: "ai-reply-export",
          title,
          content,
          createdAt: now,
          updatedAt: now,
        });
        setActionMessage("已打开 PDF 打印窗口，请选择“另存为 PDF”");
      }
    } catch (error) {
      setActionMessage(`导出失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      exportLockRef.current = false;
      setExportingReply(null);
    }
  };

  const openNoteApplyPreview = (mode: AiNoteApplyMode, content: string) => {
    const preview = createNoteApplyPreview(mode, content);
    if (!preview) {
      setActionMessage(
        mode === "replace-selection" ? "请先在编辑器中选择要替换的文字" : "无法创建应用预览"
      );
      return;
    }
    setNoteApplyPreview(preview);
    setActionMessage(null);
    window.requestAnimationFrame(() => cancelApplyButtonRef.current?.focus());
  };

  const closeNoteApplyPreview = () => {
    setNoteApplyPreview(null);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const confirmNoteApply = () => {
    if (!noteApplyPreview) return;
    const result = onApplyNotePreview(noteApplyPreview);
    setActionMessage(result.message);
    if (result.ok) {
      setNoteApplyPreview(null);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  const handleUndoNoteApply = () => {
    const result = onUndoNoteApply();
    setActionMessage(result.message);
  };

  const handleListScroll = () => {
    const list = listRef.current;
    if (!list) return;
    const awayFromBottom =
      list.scrollHeight - list.scrollTop - list.clientHeight > BOTTOM_THRESHOLD;
    followOutputRef.current = !awayFromBottom;
    setShowJumpToLatest(awayFromBottom);
  };

  const scrollToLatest = () => {
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    const list = listRef.current;
    list?.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  };

  const confirmDeleteChat = () => {
    if (!pendingDeleteChatId) return;
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    onDeleteChat(pendingDeleteChatId);
    setPendingDeleteChatId(null);
  };

  const requestDeleteChat = (id: string) => {
    setPendingDeleteChatId(id);
    window.requestAnimationFrame(() => cancelDeleteButtonRef.current?.focus());
  };

  const cancelDeleteChat = () => {
    setPendingDeleteChatId(null);
    window.requestAnimationFrame(() => deleteButtonRef.current?.focus());
  };

  const handleSelectChat = (id: string) => {
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    setPendingDeleteChatId(null);
    onSelectChat(id);
  };

  const handleNewChat = () => {
    followOutputRef.current = true;
    setShowJumpToLatest(false);
    setPendingDeleteChatId(null);
    onNewChat();
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div
      id="ai-assistant-dialog"
      className={`ai-chat-panel ai-ui--${uiStyle}${expanded ? " ai-chat-panel--expanded" : ""}${embedded ? " ai-chat-panel--workspace" : ""}`}
      style={{ ...themeStyle, ...(embedded ? {} : style) }}
      role={embedded ? "region" : "dialog"}
      aria-labelledby="ai-chat-title"
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {streaming
          ? "AI 正在生成回复"
          : speech.speakingKey
            ? "正在朗读 AI 回复"
            : error || speechError || "AI 助手已就绪"}
      </div>
      <div className="ai-chat-header">
        <div id="ai-chat-title" className="ai-chat-header-title">
          <span className="ai-chat-header-dot" />
          AI 助手
        </div>
        <div className="ai-chat-header-actions">
          <button
            type="button"
            className="ai-chat-select ai-chat-size-btn"
            hidden={embedded}
            onClick={() => setExpanded(current => !current)}
            title={expanded ? "还原对话框" : "展开对话框"}
            aria-label={expanded ? "还原对话框" : "展开对话框"}
            aria-pressed={expanded}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              {expanded ? (
                <path
                  d="M6 2v4H2m8 8v-4h4M6 6 2 2m8 8 4 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                <path
                  d="M2 6V2h4m8 8v4h-4M2 2l4 4m8 8-4-4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
            {expanded ? "收起" : "展开"}
          </button>
          <button
            type="button"
            className="ai-chat-select"
            onClick={onOpenSettings}
            title="切换 AI 服务商、API Key 和模型"
            aria-label="AI 设置"
          >
            设置
          </button>
          {chats.length > 0 && (
            <select
              className="ai-chat-select"
              value={activeChatId ?? ""}
              onChange={e => handleSelectChat(e.target.value)}
              aria-label="切换会话"
              title={activeChat?.title || "新会话"}
              disabled={streaming && agent?.enabled}
            >
              {activeChatId === null && (
                <option value="" disabled>
                  新会话
                </option>
              )}
              {chats.map(c => (
                <option key={c.id} value={c.id}>
                  {c.title || "新会话"}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="ai-chat-icon-btn"
            onClick={handleNewChat}
            title="新会话"
            aria-label="新建会话"
            disabled={streaming && agent?.enabled}
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M8 3v10M13 8H3" strokeLinecap="round" />
            </svg>
          </button>
          {activeChat && (
            <button
              ref={deleteButtonRef}
              type="button"
              className="ai-chat-icon-btn"
              onClick={() => requestDeleteChat(activeChat.id)}
              title="删除当前会话"
              aria-label="删除当前会话"
              disabled={streaming && agent?.enabled}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8h4.8l.6-8" strokeLinecap="round" />
              </svg>
            </button>
          )}
          <button
            type="button"
            className="ai-chat-icon-btn"
            onClick={() => {
              stopSpeech();
              onClose();
            }}
            title="关闭 (Esc)"
            aria-label="关闭 AI 助手"
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {pendingDeleteChatId && (
        <div className="ai-chat-confirm" role="alertdialog" aria-label="确认删除当前会话">
          <span>删除当前会话？此操作无法撤销。</span>
          <div className="ai-chat-confirm-actions">
            <button ref={cancelDeleteButtonRef} type="button" onClick={cancelDeleteChat}>
              取消
            </button>
            <button type="button" className="ai-chat-confirm-delete" onClick={confirmDeleteChat}>
              删除
            </button>
          </div>
        </div>
      )}

      {noteApplyPreview && (
        <div className="ai-note-apply-preview" role="alertdialog" aria-label="确认应用 AI 回复">
          <div className="ai-note-apply-header">
            <div>
              <strong>{noteApplyPreview.label}</strong>
              <span>{noteApplyPreview.noteTitle}</span>
            </div>
            <button
              type="button"
              className="ai-note-apply-close"
              onClick={closeNoteApplyPreview}
              aria-label="关闭应用预览"
            >
              ×
            </button>
          </div>
          {noteApplyPreview.mode !== "new-note" && (
            <div className="ai-note-apply-column">
              <span>修改前</span>
              <pre>{contentExcerpt(noteApplyPreview.beforeContent)}</pre>
            </div>
          )}
          <div className="ai-note-apply-column ai-note-apply-column--after">
            <span>{noteApplyPreview.mode === "new-note" ? "新笔记内容" : "修改后"}</span>
            <pre>{contentExcerpt(noteApplyPreview.afterContent)}</pre>
          </div>
          <div className="ai-note-apply-actions">
            <button ref={cancelApplyButtonRef} type="button" onClick={closeNoteApplyPreview}>
              取消
            </button>
            <button type="button" className="ai-note-apply-confirm" onClick={confirmNoteApply}>
              确认应用
            </button>
          </div>
        </div>
      )}

      {keyMissing && (
        <div className="ai-chat-notice">
          <p>尚未配置 AI 服务。需要在设置中填写 API Key 后才能对话，密钥仅保存在本机。</p>
          <button
            ref={settingsButtonRef}
            type="button"
            className="ai-chat-notice-btn"
            onClick={onOpenSettings}
          >
            去设置配置
          </button>
        </div>
      )}

      <div className="ai-chat-list" ref={listRef} onScroll={handleListScroll}>
        {agent && (
          <div className="ai-agent-controls">
            <label>
              <input
                type="checkbox"
                checked={agent.enabled}
                disabled={streaming}
                onChange={event => agent.setEnabled(event.target.checked)}
              />
              笔记 Agent
            </label>
            <p>
              {agent.enabled
                ? contextMode !== "none"
                  ? "本次仅分析所选范围，不读取其他笔记或修改内容。"
                  : "已允许按任务搜索和读取笔记库，相关内容会发送给当前 AI 服务商。每次写入需要确认。"
                : "开启后可用自然语言搜索、整理、新建和修改笔记。"}
            </p>
            {agent.steps.length > 0 && (
              <ol className="ai-agent-steps" aria-label="Agent 执行过程" aria-live="polite">
                {agent.steps.map((step, index) => (
                  <li key={index} data-status={step.status}>
                    <span>
                      {index + 1}. {step.label}
                    </span>
                    <small>{step.status === "running" ? "执行中" : step.detail}</small>
                  </li>
                ))}
              </ol>
            )}
            {agent.pendingChange && (
              <div className="ai-agent-preview" role="region" aria-label="Agent 笔记修改预览">
                <strong>
                  {agent.pendingChange.noteId ? "修改笔记" : "创建笔记"}：
                  {agent.pendingChange.title}
                </strong>
                {agent.pendingChange.before && (
                  <details>
                    <summary>修改前：{agent.pendingChange.before.title}</summary>
                    <pre>{agent.pendingChange.before.content}</pre>
                  </details>
                )}
                <details open>
                  <summary>{agent.pendingChange.noteId ? "修改后" : "新笔记内容"}</summary>
                  <pre>{agent.pendingChange.content}</pre>
                </details>
                <div className="ai-note-apply-actions">
                  <button ref={agentDecisionRef} type="button" onClick={() => agent.decide(false)}>
                    取消此次操作
                  </button>
                  <button
                    type="button"
                    className="ai-note-apply-confirm"
                    onClick={() => agent.decide(true)}
                  >
                    确认保存
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        {messages.length === 0 && (
          <>
            <div className="ai-chat-empty">
              {keyMissing
                ? "配置 API Key 后即可开始对话"
                : "你好！我是 AI 助手，可以回答问题、总结润色笔记。选择选区、章节或全文后，还能针对指定内容工作。"}
            </div>
            {!keyMissing && quickPrompts.length > 0 && (
              <div className="ai-quick-grid">
                {quickPrompts.slice(0, 8).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    className="ai-quick-chip"
                    onClick={() => sendPrompt(p)}
                    disabled={
                      streaming ||
                      (p.needsNote === true &&
                        (contextMode === "none" ||
                          (noteTitle === null && contextMode !== "reference")))
                    }
                    title={
                      p.needsNote && noteTitle === null && contextMode !== "reference"
                        ? `${p.text}（当前未打开笔记）`
                        : p.needsNote && contextMode === "none"
                          ? "请先选择要引用的笔记范围"
                          : p.text
                    }
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
            {!keyMissing &&
              quickPrompts.some(prompt => prompt.needsNote) &&
              noteTitle !== null &&
              contextMode === "none" && (
                <div className="ai-chat-context-note">
                  选择选区、章节或全文后，可使用总结、润色等笔记操作
                </div>
              )}
          </>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ai-msg ai-msg--user">
              <div className="ai-msg-bubble">{m.content}</div>
            </div>
          ) : (
            <div key={i} className="ai-msg ai-msg--assistant">
              {m.content ? (
                <>
                  <MarkdownMessage content={m.content} />
                  {ttsAvailable && (ttsSupported || apiReady) && (
                    <button
                      type="button"
                      className={`ai-msg-speak ${
                        speech.speakingKey === `${activeChatId}:${i}` ? "ai-msg-speak--active" : ""
                      }`}
                      onClick={() =>
                        speakMessage(`${activeChatId}:${i}`, m.content, {
                          engine: tts.engine,
                          browser: tts.browser,
                          api: tts.api,
                        })
                      }
                      title={
                        speech.speakingKey === `${activeChatId}:${i}`
                          ? "停止朗读"
                          : `朗读此消息（${tts.engine === "api" ? "云端语音" : "浏览器语音"}）`
                      }
                      aria-label={
                        speech.speakingKey === `${activeChatId}:${i}`
                          ? "停止朗读此回复"
                          : "朗读此 AI 回复"
                      }
                    >
                      {speech.speakingKey === `${activeChatId}:${i}` ? (
                        <svg viewBox="0 0 16 16" fill="currentColor">
                          <rect x="4" y="4" width="8" height="8" rx="1.5" />
                        </svg>
                      ) : (
                        <svg
                          viewBox="0 0 16 16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                        >
                          <path
                            d="M3 6.5v3h2.2L9 12.5v-9L5.2 6.5H3z"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path d="M11 6q1.4 2 0 4M12.8 4.5q2.2 3.5 0 7" strokeLinecap="round" />
                        </svg>
                      )}
                    </button>
                  )}
                  {!streaming && (
                    <div className="ai-msg-actions" aria-label="AI 回复操作">
                      <button type="button" onClick={() => void copyAssistantMessage(m.content)}>
                        复制
                      </button>
                      <button
                        type="button"
                        disabled={exportingReply !== null}
                        onClick={() => void exportAssistantMessage(m.content, i, "md")}
                      >
                        下载 MD
                      </button>
                      <button
                        type="button"
                        disabled={exportingReply !== null}
                        title="打开打印窗口，选择另存为 PDF"
                        onClick={() => void exportAssistantMessage(m.content, i, "pdf")}
                      >
                        {exportingReply === i ? "准备导出…" : "导出 PDF"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openNoteApplyPreview("append", m.content)}
                      >
                        追加
                      </button>
                      <button
                        type="button"
                        onClick={() => openNoteApplyPreview("replace-selection", m.content)}
                      >
                        替换选区
                      </button>
                      <button
                        type="button"
                        onClick={() => openNoteApplyPreview("new-note", m.content)}
                      >
                        新建笔记
                      </button>
                    </div>
                  )}
                </>
              ) : lastAssistantStreaming && i === messages.length - 1 ? (
                <div className="ai-msg-bubble ai-msg-typing">
                  <span />
                  <span />
                  <span />
                </div>
              ) : null}
            </div>
          )
        )}
      </div>

      {streaming && (
        <button type="button" className="ai-chat-stop" onClick={onStop}>
          停止生成
        </button>
      )}

      {showJumpToLatest && (
        <button type="button" className="ai-chat-jump-latest" onClick={scrollToLatest}>
          ↓ 回到最新
        </button>
      )}

      {error && (
        <div className="ai-chat-error" role="alert">
          {error}
        </div>
      )}
      {speechError && (
        <div className="ai-chat-error" role="alert">
          {speechError}
        </div>
      )}

      {(actionMessage || canUndoNoteApply) && (
        <div className="ai-note-action-status" role="status">
          <span>{actionMessage || "AI 修改已应用"}</span>
          {canUndoNoteApply && (
            <button type="button" onClick={handleUndoNoteApply}>
              撤销
            </button>
          )}
        </div>
      )}

      <div className="ai-chat-input-area">
        {contextMode === "reference" && getReferenceNotes && (
          <AiNoteReferencePicker
            notes={getReferenceNotes()}
            value={noteReference}
            onChange={handleReferenceChange}
            disabled={streaming}
          />
        )}
        {contextInfo && contextMode !== "none" && (
          <div className="ai-context-summary">
            <button
              type="button"
              className="ai-context-summary-main"
              onClick={() => setContextPreviewOpen(open => !open)}
              aria-expanded={contextPreviewOpen}
            >
              <span>{contextInfo.label}</span>
              <small>
                {contextInfo.sentChars} 字
                {contextInfo.truncated ? ` / 共 ${contextInfo.totalChars} 字` : ""}
              </small>
            </button>
            <button
              type="button"
              className="ai-context-refresh"
              onClick={() => handleContextModeChange(contextMode)}
              title="重新读取所选范围"
            >
              刷新
            </button>
            {contextInfo.truncated && (
              <p className="ai-reference-warning">
                内容较长，本次仅发送前 {contextInfo.sentChars} 字；可缩小范围后分析。
              </p>
            )}
            {contextPreviewOpen && <pre>{contextInfo.content}</pre>}
          </div>
        )}
        <div className="ai-chat-toolbar">
          <select
            className={`ai-context-select ${contextMode !== "none" ? "ai-context-select--active" : ""}`}
            value={contextMode}
            onChange={event => handleContextModeChange(event.target.value as ContextSelection)}
            disabled={streaming || (noteTitle === null && !getReferenceNotes)}
            aria-label="选择发送给 AI 的笔记范围"
          >
            <option value="none">不引用笔记</option>
            {capturedContext && <option value="captured">引用所选文字（快照）</option>}
            <option value="selection" disabled={noteTitle === null}>
              引用当前选区
            </option>
            <option value="section" disabled={noteTitle === null}>
              引用当前章节
            </option>
            <option value="full" disabled={noteTitle === null}>
              引用整篇笔记
            </option>
            {getReferenceNotes && <option value="reference">指定笔记与范围…</option>}
          </select>
          {messages.length > 0 && quickPrompts.length > 0 && !keyMissing && (
            <div className="ai-quick-anchor">
              <button
                type="button"
                className={`ai-chat-chip ${quickOpen ? "ai-chat-chip--active" : ""}`}
                onClick={() => setQuickOpen(o => !o)}
                disabled={streaming}
                aria-expanded={quickOpen}
                aria-controls="ai-quick-prompt-menu"
                title="快捷提问：点击选择预设问题直接发送"
              >
                ⚡ 快捷
              </button>
              {quickOpen && (
                <>
                  <div className="ai-quick-backdrop" onClick={() => setQuickOpen(false)} />
                  <div
                    id="ai-quick-prompt-menu"
                    className="ai-quick-popover"
                    role="menu"
                    aria-label="快捷提问"
                  >
                    {quickPrompts.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        className="ai-quick-item"
                        onClick={() => sendPrompt(p)}
                        disabled={
                          streaming ||
                          (p.needsNote === true &&
                            (contextMode === "none" ||
                              (noteTitle === null && contextMode !== "reference")))
                        }
                        role="menuitem"
                        title={
                          p.needsNote && noteTitle === null && contextMode !== "reference"
                            ? "当前没有打开的笔记"
                            : p.needsNote && contextMode === "none"
                              ? "请先选择要引用的笔记范围"
                              : p.text
                        }
                      >
                        <span className="ai-quick-item-label">{p.label}</span>
                        <span className="ai-quick-item-text">{p.text}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          {ttsAvailable && (
            <button
              type="button"
              className={`ai-chat-chip ${tts.engine === "api" ? "ai-chat-chip--active" : ""}`}
              onClick={() => {
                if (tts.engine === "browser" && !apiReady) {
                  stopSpeech();
                  onOpenSettings();
                  return;
                }
                stopSpeech();
                onToggleTtsEngine();
              }}
              title={
                tts.engine === "browser"
                  ? `当前：浏览器语音，点击切换到云端语音${apiReady ? "" : "（未配置，将打开设置）"}`
                  : "当前：云端语音，点击切回浏览器语音"
              }
              aria-label={`切换语音引擎，当前为${tts.engine === "api" ? "云端语音" : "浏览器语音"}`}
            >
              {tts.engine === "browser" ? "🔊 浏览器语音" : "☁️ 云端语音"}
            </button>
          )}
          {ttsAvailable && (
            <button
              type="button"
              className={`ai-chat-chip ${tts.auto ? "ai-chat-chip--active" : ""}`}
              onClick={onToggleTtsAuto}
              title="AI 回复完成后自动朗读（引擎、音色与语速在设置中调整）"
              aria-pressed={tts.auto}
            >
              自动朗读
            </button>
          )}
          <span className="ai-chat-hint">Enter 发送 · Shift+Enter 换行</span>
        </div>
        <div className="ai-chat-input-row">
          <textarea
            ref={inputRef}
            className="ai-chat-input"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={keyMissing ? "请先在设置中配置 API Key…" : "输入消息…"}
            rows={2}
            disabled={keyMissing}
            aria-label="发送给 AI 助手的消息"
          />
          <button
            type="button"
            className="ai-chat-send"
            onClick={handleSend}
            disabled={keyMissing || !input.trim()}
            title={keyMissing ? "请先配置 API Key" : streaming ? "上一条消息仍在处理中" : "发送"}
            aria-label="发送消息"
          >
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path
                d="M2.5 8l11-5.5L9.5 13.5 8 9l-5.5-1z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        {sendError && (
          <p className="ai-model-error" role="alert">
            {sendError}
          </p>
        )}
      </div>
    </div>
  );
}
