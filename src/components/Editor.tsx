import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import type { AiEditorSnapshot, Note } from "@types";
import { useDebounce, useTypingSound } from "@hooks";
import { generateId } from "@utils/export";
import { idbDeleteFile, idbSaveFile } from "@/storage/libraryStorage";
import { validateDocumentImage } from "@utils/documentImage";
import { SearchReplace } from "./SearchReplace";
import { EditorToolbar } from "./EditorToolbar";
import { getFontStack } from "../constants/fonts";
import { useEditorPosition } from "@hooks/useEditorPosition";
import { createPortal } from "react-dom";
import { getSelectionToolbarPosition } from "@utils/selectionPosition";
import { scrollReviewSelection, type ReviewEvidenceRequest } from "@utils/reviewEvidence";

interface EditorProps {
  evidenceRequest?: ReviewEvidenceRequest | null;
  onReturnReview?: () => void;
  onSelectionAi?: (snapshot: AiEditorSnapshot, action: "analyze" | "polish") => void;
  note: Note;
  onUpdate: (id: string, data: { title?: string; content?: string }) => void;
  onSave?: () => void;
  onDraftStateChange?: (dirty: boolean) => void;
  searchRequest?: { noteId: string; query: string; token: number } | null;
  fontSize?: "sm" | "md" | "lg" | number;
  lineHeight?: number;
  fontFamily?: "sans" | "serif" | "mono";
  focusMode?: boolean;
  typewriterMode?: boolean;
  autoPair?: boolean;
  isMobile?: boolean;
  typingSound?: boolean;
  onAttachmentAdd?: (
    noteId: string,
    attachment: {
      id: string;
      fileName: string;
      fileType: string;
      fileSize: number;
      uploadedAt: number;
    }
  ) => void;
  onAttachmentError?: (message: string) => void;
}

export interface EditorHandle {
  scrollToLine: (line: number) => void;
  getSnapshot: () => AiEditorSnapshot;
  applyContent: (nextContent: string, selectionStart?: number, selectionEnd?: number) => void;
  applySnapshot: (nextTitle: string, nextContent: string) => void;
  flushDraft: () => void;
  acceptSavedSnapshot: (title: string, content: string) => void;
}

const FONT_SIZE_MAP: Record<string, number> = {
  sm: 12,
  md: 14,
  lg: 16,
};

const PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "`": "`",
  '"': '"',
  "'": "'",
};

function insertAtCursor(
  textarea: HTMLTextAreaElement,
  content: string,
  setContent: (v: string) => void,
  before: string,
  after: string,
  placeholder: string
) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = content.substring(start, end) || placeholder;
  const newText = content.substring(0, start) + before + selected + after + content.substring(end);
  setContent(newText);
  const newCursorPos = start + before.length;
  setTimeout(() => {
    textarea.focus();
    textarea.selectionStart = newCursorPos;
    textarea.selectionEnd = newCursorPos + selected.length;
  }, 0);
}

const Editor = forwardRef<EditorHandle, EditorProps>(function Editor(
  {
    note,
    onUpdate,
    onSave,
    onDraftStateChange,
    searchRequest,
    evidenceRequest,
    onReturnReview,
    fontSize = "md",
    lineHeight = 1.7,
    fontFamily = "mono",
    focusMode = false,
    typewriterMode = false,
    autoPair = true,
    isMobile = false,
    typingSound = false,
    onAttachmentAdd,
    onAttachmentError,
    onSelectionAi,
  },
  ref
) {
  const [title, setTitle] = useState(note.title);
  const [selectionTools, setSelectionTools] = useState<{
    noteId: string;
    content: string;
    start: number;
    end: number;
    left: number;
    top: number;
  } | null>(null);
  const [content, setContent] = useState(note.content);
  const [textColor, setTextColor] = useState("#000000");
  const [showSearch, setShowSearch] = useState(false);
  const [searchReplaceMode, setSearchReplaceMode] = useState(false);
  const [switching, setSwitching] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const noteIdRef = useRef(note.id);
  const titleRef = useRef(title);
  const contentRef = useRef(content);
  const dirtyRef = useRef(false);
  const onUpdateRef = useRef(onUpdate);
  const draftStateRef = useRef(onDraftStateChange);
  useEffect(() => {
    draftStateRef.current = onDraftStateChange;
  }, [onDraftStateChange]);
  const locatedRequestRef = useRef<number | null>(null);
  const evidenceTokenRef = useRef<number | null>(null);
  const [evidenceHighlight, setEvidenceHighlight] = useState<{
    token: number;
    content: string;
    startLine: number;
    endLine: number;
  } | null>(null);
  const rememberPosition = useEditorPosition(
    textareaRef,
    note.id,
    !switching && content === note.content,
    Boolean(
      (searchRequest && searchRequest.noteId === note.id) ||
      (evidenceRequest && evidenceRequest.noteId === note.id)
    )
  );
  const { playKey, playEnter, playBackspace } = useTypingSound(typingSound);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  const setDraftTitle = useCallback((nextTitle: string) => {
    titleRef.current = nextTitle;
    dirtyRef.current = true;
    draftStateRef.current?.(true);
    setTitle(nextTitle);
  }, []);

  const setDraftContent = useCallback((nextContent: string) => {
    contentRef.current = nextContent;
    dirtyRef.current = true;
    draftStateRef.current?.(true);
    setContent(nextContent);
  }, []);

  const flushDraft = useCallback(() => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    onUpdateRef.current(noteIdRef.current, {
      title: titleRef.current,
      content: contentRef.current,
    });
    draftStateRef.current?.(false);
  }, []);

  useEffect(() => {
    if (noteIdRef.current !== note.id) {
      flushDraft();
      noteIdRef.current = note.id;
      titleRef.current = note.title;
      contentRef.current = note.content;
      dirtyRef.current = false;
      setSwitching(true);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTitle(note.title);
          setContent(note.content);
          requestAnimationFrame(() => setSwitching(false));
        });
      });
    } else if (
      !dirtyRef.current &&
      (titleRef.current !== note.title || contentRef.current !== note.content)
    ) {
      titleRef.current = note.title;
      contentRef.current = note.content;
      setTitle(note.title);
      setContent(note.content);
    }
  }, [flushDraft, note.id, note.title, note.content]);

  useEffect(() => () => flushDraft(), [flushDraft]);

  useEffect(() => {
    if (
      !searchRequest ||
      searchRequest.noteId !== note.id ||
      switching ||
      content !== note.content ||
      locatedRequestRef.current === searchRequest.token
    )
      return;
    const frame = requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const terms = searchRequest.query
        .trim()
        .split(/\s+/)
        .map(term => term.replace(/^#/, ""))
        .filter(Boolean);
      const matches = terms
        .map(term => {
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          return new RegExp(escaped, "iu").exec(content);
        })
        .filter((match): match is RegExpExecArray => match !== null)
        .sort((a, b) => a.index - b.index);
      const match = matches[0];
      textarea.focus();
      textarea.setSelectionRange(match?.index ?? 0, match ? match.index + match[0].length : 0);
      const line = content.slice(0, match?.index ?? 0).split("\n").length - 1;
      textarea.scrollTop = Math.max(
        0,
        line * (parseFloat(getComputedStyle(textarea).lineHeight) || 20) - textarea.clientHeight / 3
      );
      locatedRequestRef.current = searchRequest.token;
    });
    return () => cancelAnimationFrame(frame);
  }, [searchRequest, note.id, note.content, switching, content]);

  useEffect(() => {
    if (
      !evidenceRequest ||
      evidenceRequest.noteId !== note.id ||
      switching ||
      content !== evidenceRequest.expectedContent ||
      evidenceTokenRef.current === evidenceRequest.token
    )
      return;
    if (
      evidenceRequest.start < 0 ||
      evidenceRequest.end <= evidenceRequest.start ||
      evidenceRequest.end > content.length
    )
      return;
    const frame = requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      const expected = evidenceRequest.expectedContent.replace(/\r\n?/g, "\n");
      if (!textarea || textarea.value !== expected) return;
      const start = evidenceRequest.expectedContent
        .slice(0, evidenceRequest.start)
        .replace(/\r\n?/g, "\n").length;
      const end = evidenceRequest.expectedContent
        .slice(0, evidenceRequest.end)
        .replace(/\r\n?/g, "\n").length;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(start, end);
      scrollReviewSelection(textarea, start);
      evidenceTokenRef.current = evidenceRequest.token;
      setEvidenceHighlight({
        token: evidenceRequest.token,
        content,
        startLine: content.slice(0, evidenceRequest.start).split("\n").length,
        endLine: content.slice(0, evidenceRequest.end).split("\n").length,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [evidenceRequest, note.id, switching, content]);

  const debouncedTitle = useDebounce(title, 500);
  const debouncedContent = useDebounce(content, 300);

  useImperativeHandle(ref, () => ({
    scrollToLine: (line: number) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 20;
      ta.scrollTop = line * lineH - ta.clientHeight / 3;
    },
    getSnapshot: () => {
      const ta = textareaRef.current;
      const currentContent = contentRef.current;
      return {
        noteId: noteIdRef.current,
        title,
        content: currentContent,
        selectionStart: ta?.selectionStart ?? currentContent.length,
        selectionEnd: ta?.selectionEnd ?? currentContent.length,
      };
    },
    applyContent: (
      nextContent: string,
      selectionStart = nextContent.length,
      selectionEnd = selectionStart
    ) => {
      setDraftContent(nextContent);
      window.setTimeout(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.selectionStart = Math.min(selectionStart, nextContent.length);
        ta.selectionEnd = Math.min(selectionEnd, nextContent.length);
      }, 0);
    },
    applySnapshot: (nextTitle: string, nextContent: string) => {
      setDraftTitle(nextTitle);
      setDraftContent(nextContent);
      window.setTimeout(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.selectionStart = ta.selectionEnd = 0;
      }, 0);
    },
    flushDraft,
    acceptSavedSnapshot: (nextTitle: string, nextContent: string) => {
      titleRef.current = nextTitle;
      contentRef.current = nextContent;
      dirtyRef.current = false;
      draftStateRef.current?.(false);
      setTitle(nextTitle);
      setContent(nextContent);
    },
  }));

  useEffect(() => {
    if (
      dirtyRef.current &&
      debouncedTitle === titleRef.current &&
      debouncedContent === contentRef.current
    ) {
      flushDraft();
    }
  }, [debouncedTitle, debouncedContent, flushDraft]);

  const scrollToCursorCenter = useCallback(() => {
    if (!typewriterMode) return;
    const ta = textareaRef.current;
    if (!ta) return;
    const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    const linesBefore = ta.value.substring(0, ta.selectionStart).split("\n").length - 1;
    ta.scrollTop = linesBefore * lineH - ta.clientHeight / 2;
  }, [typewriterMode]);

  const handleTitleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setDraftTitle(e.target.value);
    },
    [setDraftTitle]
  );

  const handleContentChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      setDraftContent(e.target.value);
    },
    [setDraftContent]
  );

  const insertImageMarker = useCallback(
    (marker: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const currentContent = contentRef.current;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newContent =
        currentContent.substring(0, start) + marker + currentContent.substring(end);
      setDraftContent(newContent);
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd = start + marker.length;
      }, 0);
    },
    [setDraftContent]
  );

  const attachImageFile = useCallback(
    async (file: File, targetNoteId: string) => {
      const attachmentId = generateId();
      let stored = false;
      try {
        await validateDocumentImage(file);
        if (!textareaRef.current || noteIdRef.current !== targetNoteId) return;
        const arrayBuffer = await file.arrayBuffer();
        await idbSaveFile(attachmentId, targetNoteId, arrayBuffer, file.name, file.type);
        stored = true;
        if (!textareaRef.current || noteIdRef.current !== targetNoteId) {
          await idbDeleteFile(attachmentId);
          return;
        }
        const safeName = file.name.replace(/[\]\r\n]/g, "_");
        insertImageMarker(`![${safeName}](attachment://${attachmentId})`);
        onAttachmentAdd?.(targetNoteId, {
          id: attachmentId,
          fileName: file.name,
          fileType: file.type,
          fileSize: arrayBuffer.byteLength,
          uploadedAt: Date.now(),
        });
      } catch (error) {
        if (stored) await idbDeleteFile(attachmentId).catch(() => {});
        onAttachmentError?.(error instanceof Error ? error.message : "图片附件处理失败");
      }
    },
    [insertImageMarker, onAttachmentAdd, onAttachmentError]
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.clipboardData.files).filter(file =>
        file.type.startsWith("image/")
      );
      if (files.length === 0) return;
      e.preventDefault();
      for (const file of files) void attachImageFile(file, note.id);
    },
    [attachImageFile, note.id]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLTextAreaElement>) => {
      const files = Array.from(e.dataTransfer.files).filter(file => file.type.startsWith("image/"));
      if (files.length === 0) return;

      e.preventDefault();
      for (const file of files) void attachImageFile(file, note.id);
    },
    [attachImageFile, note.id]
  );

  const wrapSelection = useCallback(
    (before: string, after: string, placeholder: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      insertAtCursor(textarea, contentRef.current, setDraftContent, before, after, placeholder);
    },
    [setDraftContent]
  );

  const insertBlockPrefix = useCallback(
    (prefix: string, placeholder: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const content = contentRef.current;
      const start = textarea.selectionStart;
      const atLineStart = start === 0 || content.charAt(start - 1) === "\n";
      insertAtCursor(
        textarea,
        content,
        setDraftContent,
        atLineStart ? prefix : "\n" + prefix,
        "",
        placeholder
      );
    },
    [setDraftContent]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;

      if (typingSound && !e.ctrlKey && !e.metaKey) {
        if (e.key === "Enter") playEnter();
        else if (e.key === "Backspace" || e.key === "Delete") playBackspace();
        else if (e.key.length === 1) playKey();
      }

      const textarea = textareaRef.current;
      if (!textarea) return;

      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        if (start === end) {
          const before = content.substring(0, start);
          const lineStart = before.lastIndexOf("\n") + 1;
          const line = before.substring(lineStart);
          const markerMatch = /^(\s*)(?:([-*+])\s+|(\d+)([.)])\s+|>\s?)/.exec(line);
          if (markerMatch) {
            e.preventDefault();
            const [markerText, indent, bullet, num, delim] = markerMatch;
            const hasContent = line.length > markerText.length;
            if (!hasContent) {
              const newText = content.substring(0, lineStart) + content.substring(start);
              setDraftContent(newText);
              setTimeout(() => {
                textarea.selectionStart = textarea.selectionEnd = lineStart;
              }, 0);
              return;
            }
            const nextMarker = bullet ? `${bullet} ` : num ? `${Number(num) + 1}${delim} ` : "> ";
            const insertText = `\n${indent}${nextMarker}`;
            const newText = content.substring(0, start) + insertText + content.substring(end);
            setDraftContent(newText);
            setTimeout(() => {
              textarea.selectionStart = textarea.selectionEnd = start + insertText.length;
            }, 0);
            return;
          }
        }
      }

      if (e.key === "Tab") {
        e.preventDefault();
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const newValue = content.substring(0, start) + "  " + content.substring(end);
        setDraftContent(newValue);
        setTimeout(() => {
          textarea.selectionStart = textarea.selectionEnd = start + 2;
        }, 0);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        e.stopPropagation();
        setShowSearch(true);
        setSearchReplaceMode(false);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        flushDraft();
        requestAnimationFrame(() => onSave?.());
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "h") {
        e.preventDefault();
        e.stopPropagation();
        setShowSearch(true);
        setSearchReplaceMode(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "b") {
        e.preventDefault();
        wrapSelection("**", "**", "粗体文字");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "i") {
        e.preventDefault();
        wrapSelection("*", "*", "斜体文字");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        wrapSelection("`", "`", "代码");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        wrapSelection("\n```\n", "\n```\n", "代码块");
        return;
      }

      if (autoPair && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const pair = PAIRS[e.key];
        if (pair) {
          const start = textarea.selectionStart;
          const end = textarea.selectionEnd;
          const hasSelection = start !== end;
          if (hasSelection) {
            e.preventDefault();
            const selected = content.substring(start, end);
            const newText =
              content.substring(0, start) + e.key + selected + pair + content.substring(end);
            setDraftContent(newText);
            setTimeout(() => {
              textarea.selectionStart = start + 1;
              textarea.selectionEnd = start + 1 + selected.length;
            }, 0);
          } else {
            e.preventDefault();
            const newText = content.substring(0, start) + e.key + pair + content.substring(end);
            setDraftContent(newText);
            setTimeout(() => {
              textarea.selectionStart = textarea.selectionEnd = start + 1;
            }, 0);
          }
          return;
        }
      }
    },
    [
      content,
      autoPair,
      wrapSelection,
      typingSound,
      playKey,
      playEnter,
      playBackspace,
      onSave,
      flushDraft,
      setDraftContent,
    ]
  );

  const handleBold = useCallback(() => wrapSelection("**", "**", "粗体文字"), [wrapSelection]);
  const handleItalic = useCallback(() => wrapSelection("*", "*", "斜体文字"), [wrapSelection]);
  const handleStrike = useCallback(() => wrapSelection("~~", "~~", "删除线文字"), [wrapSelection]);
  const handleCode = useCallback(() => wrapSelection("`", "`", "代码"), [wrapSelection]);
  const handleCodeBlock = useCallback(
    () => wrapSelection("\n```\n", "\n```\n", "代码块"),
    [wrapSelection]
  );
  const handleHeading = useCallback(
    (level: number) => {
      insertBlockPrefix("#".repeat(level) + " ", "标题");
    },
    [insertBlockPrefix]
  );
  const handleUnorderedList = useCallback(
    () => insertBlockPrefix("- ", "列表项"),
    [insertBlockPrefix]
  );
  const handleOrderedList = useCallback(
    () => insertBlockPrefix("1. ", "列表项"),
    [insertBlockPrefix]
  );
  const handleQuote = useCallback(() => insertBlockPrefix("> ", "引用文字"), [insertBlockPrefix]);

  const openSearch = useCallback(() => {
    setShowSearch(true);
    setSearchReplaceMode(false);
  }, []);
  const handleLink = useCallback(
    () => wrapSelection("[", "](https://)", "链接文字"),
    [wrapSelection]
  );
  const handleLineBreak = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const content = contentRef.current;
    const start = textarea.selectionStart;
    const newText = content.substring(0, start) + "  \n" + content.substring(start);
    setDraftContent(newText);
    setTimeout(() => {
      textarea.focus();
      textarea.selectionStart = textarea.selectionEnd = start + 3;
    }, 0);
  }, [setDraftContent]);

  const handleFontSize = useCallback(
    (size: number) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const content = contentRef.current;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = content.substring(start, end);
      const tag = `<span style="font-size:${size}px">`;
      const closeTag = "</span>";
      if (selected) {
        const newText =
          content.substring(0, start) + tag + selected + closeTag + content.substring(end);
        setDraftContent(newText);
      } else {
        const newText = content.substring(0, start) + tag + closeTag + content.substring(end);
        setDraftContent(newText);
        setTimeout(() => {
          textarea.focus();
          textarea.selectionStart = textarea.selectionEnd = start + tag.length;
        }, 0);
      }
    },
    [setDraftContent]
  );

  const handleColor = useCallback(
    (color: string) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      const content = contentRef.current;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = content.substring(start, end);
      setTextColor(color);
      const tag = `<span style="color:${color}">`;
      const closeTag = "</span>";
      if (selected) {
        const newText =
          content.substring(0, start) + tag + selected + closeTag + content.substring(end);
        setDraftContent(newText);
      } else {
        const newText = content.substring(0, start) + tag + closeTag + content.substring(end);
        setDraftContent(newText);
        setTimeout(() => {
          textarea.focus();
          textarea.selectionStart = textarea.selectionEnd = start + tag.length;
        }, 0);
      }
    },
    [setDraftContent]
  );

  const resolvedFontSize =
    typeof fontSize === "number" ? fontSize : (FONT_SIZE_MAP[fontSize] ?? 14);

  if (!note) {
    return null;
  }

  const focusOverlayStyle = focusMode
    ? {
        position: "absolute" as const,
        inset: 0,
        pointerEvents: "none" as const,
        background: `linear-gradient(to bottom, hsl(var(--foreground) / 0.06) 0%, transparent 30%, transparent 70%, hsl(var(--foreground) / 0.06) 100%)`,
        zIndex: 1,
      }
    : undefined;

  return (
    <div
      className={`editor-pane flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden ${switching ? "editor-pane--switching" : ""}`}
    >
      <div className="editor-titlebar">
        <div className="editor-titlebar-inner">
          <span className="editor-title-kicker">Writing</span>
          <input
            type="text"
            value={title}
            onChange={handleTitleChange}
            placeholder="Untitled"
            aria-label="笔记标题"
            title={title || "未命名笔记"}
            className="editor-title-input w-full bg-transparent border-none outline-none focus:ring-0 placeholder:text-muted-foreground/40 text-foreground"
          />
        </div>
      </div>

      <EditorToolbar
        onHeading={handleHeading}
        onBold={handleBold}
        onItalic={handleItalic}
        onStrike={handleStrike}
        onUnorderedList={handleUnorderedList}
        onOrderedList={handleOrderedList}
        onQuote={handleQuote}
        onCode={handleCode}
        onCodeBlock={handleCodeBlock}
        onLink={handleLink}
        onSearch={openSearch}
        onFontSize={handleFontSize}
        onColor={handleColor}
        onLineBreak={handleLineBreak}
        textColor={textColor}
        isMobile={isMobile}
      />

      {evidenceRequest?.token === evidenceHighlight?.token &&
        evidenceHighlight?.content === content && (
          <div className="editor-review-location" role="status">
            <span>
              审核定位 · 第 {evidenceHighlight.startLine}–{evidenceHighlight.endLine} 行
            </span>
            {onReturnReview && (
              <button type="button" onClick={onReturnReview}>
                返回审核报告
              </button>
            )}
          </div>
        )}
      {showSearch && (
        <SearchReplace
          content={content}
          onContentChange={setDraftContent}
          textareaRef={textareaRef}
          onClose={() => setShowSearch(false)}
          showReplace={searchReplaceMode}
        />
      )}

      <div className="flex-1 overflow-hidden relative">
        {focusOverlayStyle && <div style={focusOverlayStyle} />}
        <div className="editor-writing-surface h-full">
          <textarea
            ref={textareaRef}
            value={content}
            onChange={handleContentChange}
            onSelect={event => {
              rememberPosition();
              const textarea = event.currentTarget;
              if (
                textarea.selectionStart === textarea.selectionEnd ||
                !textarea.value.slice(textarea.selectionStart, textarea.selectionEnd).trim()
              ) {
                setSelectionTools(null);
                return;
              }
              setSelectionTools({
                noteId: noteIdRef.current,
                content: contentRef.current,
                start: textarea.selectionStart,
                end: textarea.selectionEnd,
                ...getSelectionToolbarPosition(textarea),
              });
            }}
            onScroll={() => {
              rememberPosition();
              setSelectionTools(null);
            }}
            onBlur={event => {
              rememberPosition();
              if (!(
                event.relatedTarget instanceof Element &&
                event.relatedTarget.closest(".editor-selection-toolbar")
              ))
                setSelectionTools(null);
            }}
            onKeyDown={event => {
              if (event.key === "Escape") setSelectionTools(null);
              handleKeyDown(event);
            }}
            onKeyUp={scrollToCursorCenter}
            onClick={scrollToCursorCenter}
            onPaste={handlePaste}
            onDrop={handleDrop}
            placeholder="Start writing with Markdown..."
            aria-label="Markdown 编辑器"
            className="editor-textarea w-full h-full bg-transparent border-none outline-none resize-none focus:ring-0 text-sm leading-relaxed scrollbar-thin"
            style={{
              fontFamily: getFontStack(fontFamily),
              fontSize: `${resolvedFontSize}px`,
              lineHeight: lineHeight,
              position: "relative",
              zIndex: 2,
            }}
          />
          {selectionTools &&
            selectionTools.noteId === note.id &&
            selectionTools.content === content &&
            createPortal(
              <div
                className="editor-selection-toolbar"
                role="toolbar"
                aria-label="选中文字操作"
                style={{ left: selectionTools.left, top: selectionTools.top }}
                onPointerDown={event => event.preventDefault()}
                onMouseDown={event => event.preventDefault()}
              >
                {(
                  [
                    { label: "加粗", run: handleBold },
                    { label: "斜体", run: handleItalic },
                    { label: "链接", run: handleLink },
                  ] as const
                ).map(action => (
                  <button
                    key={action.label}
                    type="button"
                    onClick={() => {
                      textareaRef.current?.setSelectionRange(
                        selectionTools.start,
                        selectionTools.end
                      );
                      action.run();
                      setSelectionTools(null);
                    }}
                  >
                    {action.label}
                  </button>
                ))}
                {onSelectionAi &&
                  (
                    [
                      { label: "AI 分析", action: "analyze" },
                      { label: "AI 润色", action: "polish" },
                    ] as const
                  ).map(item => (
                    <button
                      key={item.action}
                      type="button"
                      className="editor-selection-ai"
                      title="带入 AI 对话，确认后发送"
                      onClick={() => {
                        onSelectionAi(
                          {
                            noteId: noteIdRef.current,
                            title: titleRef.current,
                            content: contentRef.current,
                            selectionStart: selectionTools.start,
                            selectionEnd: selectionTools.end,
                          },
                          item.action
                        );
                        setSelectionTools(null);
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
              </div>,
              document.body
            )}
        </div>
      </div>
    </div>
  );
});

export default React.memo(Editor);
