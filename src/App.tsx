import { useState, useRef, lazy, Suspense, useEffect, useCallback, useMemo } from "react";
import { ThemeProvider, ToastProvider, useToast, useTheme } from "@context";
import {
  useNotes,
  useFolders,
  useKeyboardShortcuts,
  useErrorHandler,
  useSettings,
  useWelcomeNote,
  useEyeCare,
  useHealthReminder,
  useTemplates,
} from "@hooks";
import {
  Toolbar,
  NoteList,
  Editor,
  StatusBar,
  ErrorBoundary,
  SettingsPanel,
  HomeView,
  UsageTimeWidget,
  DoodleCanvas,
  HealthReminderPopup,
  CommandPalette,
  TemplatePicker,
  TrashView,
  AiAssistantWidget,
  QRCodeDialog,
  NoteHistoryDialog,
} from "@components";
import { ContextMenuProvider } from "@components/ContextMenu";
import type { EditorHandle } from "@components/Editor";
import type {
  AiEditorSnapshot,
  AiSelectionRequest,
  AiNoteActionResult,
  AiNoteApplyMode,
  AiNoteApplyPreview,
  AiNoteContext,
  AiNoteContextMode,
  Note,
  NoteVersion,
} from "@types";
import {
  buildMobileOpenUrl,
  getMobileViewMode,
  getSharedViewMode,
  type SharedViewMode,
} from "@utils/mobileOpenUrl";
import { applyTemplateVariables } from "@utils/template";
import {
  buildAiNoteApplyPreview,
  buildAiNoteContext,
  deriveAiNoteTitle,
} from "@utils/aiNoteActions";
import { cleanupOrphanedFiles } from "@utils/storageMaintenance";
import { sameAgentNote, type NoteAgentHost } from "@utils/noteAgent";
import { loadSingleNote } from "@utils/storage";
import { useDesktopClose } from "@hooks/useDesktopClose";
import { useUnsavedChangesGuard } from "@hooks/useUnsavedChangesGuard";
import { useBackupReminder } from "@hooks/useBackupReminder";
import { applyAccent } from "./constants/accents";
import { BUILT_IN_QUICK_PROMPTS } from "./constants/aiPrompts";
import { ReviewWorkflow } from "@components/ReviewWorkflow";
import { LoginPage } from "@components/LoginPage";
import { NoteTabs } from "@components/NoteTabs";
import { useNoteTabs } from "@hooks/useNoteTabs";
import { shouldShowDemoLogin } from "@utils/loginPreferences";
import {
  resolveReviewEvidence,
  type ReviewEvidence,
  type ReviewEvidenceRequest,
  type ReviewLocateResult,
} from "@utils/reviewEvidence";

const Preview = lazy(() => import("./components/Preview"));
const ParticleBackground = lazy(() => import("./components/ParticleBackground"));

type ViewMode = SharedViewMode;

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < breakpoint);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, [breakpoint]);
  return isMobile;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <ContextMenuProvider>
            <DemoLoginWorkspace />
          </ContextMenuProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

function DemoLoginWorkspace() {
  const { showToast } = useToast();
  const [showLogin] = useState(shouldShowDemoLogin);
  const [entered, setEntered] = useState(false);
  return showLogin && !entered ? (
    <LoginPage
      onEnter={() => setEntered(true)}
      onPreferenceError={message => showToast(message, "warning")}
    />
  ) : (
    <AppContent fromLogin={entered} />
  );
}

function LoadingScreen() {
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-background z-50">
      <div className="animate-pulse mb-3 text-foreground/20">
        <svg
          viewBox="0 0 16 16"
          width="40"
          height="40"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.2}
        >
          <path d="M4.5 1.5h4.672a1 1 0 01.707.293l3.328 3.328a1 1 0 01.293.707V13a1.5 1.5 0 01-1.5 1.5h-7.5A1.5 1.5 0 013 13V3a1.5 1.5 0 011.5-1.5z" />
          <path d="M9 1.5V6h4.5" />
        </svg>
      </div>
      <p className="text-xs text-muted-foreground/50">Loading...</p>
    </div>
  );
}

function AppContent({ fromLogin }: { fromLogin: boolean }) {
  const { showToast } = useToast();
  const { handleStorageError } = useErrorHandler();
  const {
    settings,
    updateSettings,
    saveError: settingsSaveError,
    retrySave: retrySettingsSave,
    loaded: settingsLoaded,
    loadError: settingsLoadError,
    retryLoad: retrySettingsLoad,
    flush: flushSettings,
  } = useSettings();
  const { theme, toggleTheme } = useTheme();
  const isMobile = useIsMobile();

  useEffect(() => {
    applyAccent(settings.accentColor, theme);
  }, [settings.accentColor, theme]);
  const eyeCare = useEyeCare(settings.eyeCare);
  const healthReminder = useHealthReminder(
    settings.healthReminder,
    settings.reminderInterval,
    settings.focusMode
  );

  const [sidebarOpen, setSidebarOpen] = useState(!isMobile);
  const [previousMobile, setPreviousMobile] = useState(isMobile);
  if (previousMobile !== isMobile) {
    setPreviousMobile(isMobile);
    setSidebarOpen(!isMobile);
  }
  const [preferredView, setViewMode] = useState<ViewMode>("home");
  const viewMode = isMobile && preferredView === "split" ? "editor" : preferredView;
  const [showSettings, setShowSettings] = useState(false);
  const [aiWorkspaceOpen, setAiWorkspaceOpen] = useState(false);
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [workflowNoteId, setWorkflowNoteId] = useState("");
  const [aiWorkspaceTarget, setAiWorkspaceTarget] = useState<HTMLDivElement | null>(null);
  const [aiReferenceRequest, setAiReferenceRequest] = useState<{ noteId: string } | null>(null);
  const [aiSelectionRequest, setAiSelectionRequest] = useState<AiSelectionRequest | null>(null);
  const handleSelectionAi = useCallback(
    (snapshot: AiEditorSnapshot, action: "analyze" | "polish") => {
      const context = buildAiNoteContext(snapshot, "selection");
      if (!context) return;
      setAiReferenceRequest(null);
      setAiSelectionRequest({
        context,
        prompt:
          action === "polish"
            ? "请润色所选文字，保持原意，直接给出润色后的内容。"
            : "请分析所选文字，说明核心内容、存在的问题和改进建议。",
      });
      setAiWorkspaceOpen(true);
      setWorkflowOpen(false);
    },
    []
  );
  const openAiWorkspace = useCallback(() => {
    setWorkflowOpen(false);
    setAiWorkspaceOpen(true);
    if (!isMobile) setSidebarOpen(true);
  }, [isMobile]);
  const [settingsSection, setSettingsSection] = useState<"ai" | undefined>(undefined);
  const backupReminder = useBackupReminder();
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [showQrDialog, setShowQrDialog] = useState(false);
  const [showNoteHistory, setShowNoteHistory] = useState(false);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [sidebarDragWidth, setSidebarDragWidth] = useState<number | null>(null);
  const newNoteLockRef = useRef(false);
  const sharedUrlHandledRef = useRef(false);
  const storageMaintenanceRanRef = useRef(false);

  const { templates, saveError: templateSaveError, retrySave: retryTemplateSave } = useTemplates();

  const {
    notes,
    allNotes,
    currentNote,
    currentNoteId,
    setCurrentNoteId,
    createNote,
    updateNote,
    deleteNote,
    reorderNotes,
    reorderNotesInFolder,
    getFormattedDate,
    loaded,
    loadError,
    conflictNoteId,
    resolveConflict,
    retryLoad,
    saveError,
    saveStatus,
    retrySave,
    saveNow,
    saveEditorSnapshotNow,
    saveNoteVersion,
    deleteNoteVersion,
    versionSaveError,
    retryVersionSave,
    trashedNotes,
    restoreNote,
    restoreNoteAndSave,
    purgeNote,
    emptyTrash,
  } = useNotes(null, settings.autoSave);
  const activeTabId =
    viewMode !== "home" && currentNote && !currentNote.deletedAt ? currentNote.id : null;
  const { tabs, close: closeTab } = useNoteTabs(allNotes, activeTabId);

  const {
    folders,
    folderTree,
    createFolder,
    deleteFolder,
    updateFolder,
    saveError: folderSaveError,
    retrySave: retryFolderSave,
    loaded: foldersLoaded,
    loadError: foldersLoadError,
    retryLoad: retryFoldersLoad,
    flush: flushFolders,
  } = useFolders();

  const mobileOpenUrl = useMemo(
    () =>
      buildMobileOpenUrl(
        window.location.href,
        viewMode === "home" ? null : currentNoteId,
        viewMode
      ),
    [currentNoteId, viewMode]
  );

  useEffect(() => {
    if (!loaded || sharedUrlHandledRef.current) return;
    sharedUrlHandledRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const sharedNoteId = params.get("note");
    const sharedViewMode = getSharedViewMode(params.get("view"));

    if (!sharedNoteId) {
      if (sharedViewMode !== "home") return;
      const timer = window.setTimeout(() => setViewMode("home"), 0);
      return () => window.clearTimeout(timer);
    }

    const noteExists = allNotes.some(note => note.id === sharedNoteId);
    if (!noteExists) {
      showToast("此设备没有这篇笔记，数据不会自动同步", "warning", 5000);
      return;
    }

    const timer = window.setTimeout(() => {
      setSelectedFolderId(null);
      setCurrentNoteId(sharedNoteId);
      setSidebarOpen(!isMobile);
      setViewMode(isMobile ? getMobileViewMode(sharedViewMode) : sharedViewMode || "split");
      showToast("已打开二维码指定笔记", "success");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [allNotes, isMobile, loaded, setCurrentNoteId, showToast]);

  useEffect(() => {
    if (!loaded || storageMaintenanceRanRef.current) return;
    storageMaintenanceRanRef.current = true;
    void cleanupOrphanedFiles()
      .then(count => {
        if (count > 0) showToast(`已清理 ${count} 个未使用附件`, "success");
      })
      .catch(error => console.error("Failed to clean orphaned files:", error));
  }, [loaded, showToast]);

  useEffect(() => {
    if (saveError) {
      showToast("保存失败，请检查存储空间后重试", "error", 0, {
        label: "重试",
        onClick: retrySave,
      });
    }
  }, [saveError, retrySave, showToast]);

  useEffect(() => {
    if (!settingsSaveError) return;
    showToast("设置保存失败", "error", 0, {
      label: "重试",
      onClick: retrySettingsSave,
    });
  }, [retrySettingsSave, settingsSaveError, showToast]);

  useEffect(() => {
    if (!folderSaveError) return;
    showToast("文件夹保存失败", "error", 0, {
      label: "重试",
      onClick: retryFolderSave,
    });
  }, [folderSaveError, retryFolderSave, showToast]);

  useEffect(() => {
    if (!templateSaveError) return;
    showToast("模板保存失败", "error", 0, {
      label: "重试",
      onClick: retryTemplateSave,
    });
  }, [retryTemplateSave, showToast, templateSaveError]);

  useEffect(() => {
    if (!versionSaveError) return;
    showToast("笔记正文已保存，但历史版本保存失败", "warning", 0, {
      label: "重试版本保存",
      onClick: retryVersionSave,
    });
  }, [retryVersionSave, showToast, versionSaveError]);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<EditorHandle>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const [searchRequest, setSearchRequest] = useState<{
    noteId: string;
    query: string;
    token: number;
  } | null>(null);
  const searchTokenRef = useRef(0);
  const [evidenceRequest, setEvidenceRequest] = useState<ReviewEvidenceRequest | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const handleResolveConflict = useCallback(
    async (keepCopy: boolean) => {
      setResolvingConflict(true);
      try {
        const snapshot = editorRef.current?.getSnapshot();
        const result = await resolveConflict(keepCopy, snapshot);
        if (snapshot?.noteId === conflictNoteId) {
          editorRef.current?.acceptSavedSnapshot(result?.title ?? "", result?.content ?? "");
        }
      } catch (error) {
        handleStorageError(error as Error);
      } finally {
        setResolvingConflict(false);
      }
    },
    [conflictNoteId, handleStorageError, resolveConflict]
  );
  const currentNoteRef = useRef<Note | null>(null);
  useUnsavedChangesGuard(() => {
    if (
      saveStatus !== "saved" ||
      saveError ||
      conflictNoteId ||
      settingsSaveError ||
      folderSaveError
    )
      return true;
    const draft = editorRef.current?.getSnapshot();
    return Boolean(
      draft &&
      currentNote &&
      draft.noteId === currentNote.id &&
      (draft.title !== currentNote.title || draft.content !== currentNote.content)
    );
  });
  const [aiUndoPreview, setAiUndoPreview] = useState<AiNoteApplyPreview | null>(null);

  const handleBeforeDataReplace = useCallback(async () => {
    if (conflictNoteId) throw new Error("请先解决笔记冲突，再备份或导入");
    editorRef.current?.flushDraft();
    await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
    const results = await Promise.all([saveNow(), flushSettings(), flushFolders()]);
    if (!results[1] || !results[2]) throw new Error("设置或文件夹尚未保存，请重试后再备份或导入");
  }, [flushFolders, flushSettings, saveNow, conflictNoteId]);

  useDesktopClose(
    async () => {
      if (!loaded || !settingsLoaded || !foldersLoaded) {
        return;
      }
      if (saveError) throw new Error("笔记保存失败，请先重试保存再关闭窗口");
      if (conflictNoteId) throw new Error("请先处理笔记冲突，再关闭窗口");
      const snapshot = editorRef.current?.getSnapshot();
      if (
        !settings.autoSave &&
        (saveStatus === "dirty" ||
          (snapshot &&
            (snapshot.content !== currentNote?.content || snapshot.title !== currentNote?.title)))
      ) {
        throw new Error("自动保存已关闭，请先按 Ctrl+S 保存笔记后再关闭窗口");
      }
      if (snapshot && settings.autoSave) await saveEditorSnapshotNow(snapshot);
      else if (settings.autoSave) await saveNow();
      const results = await Promise.all([flushSettings(), flushFolders()]);
      if (results.some(result => !result)) throw new Error("设置或文件夹保存失败，窗口保持打开");
    },
    error => showToast(error instanceof Error ? error.message : "关闭前保存失败", "error", 6000)
  );

  useEffect(() => {
    currentNoteRef.current = currentNote;
  }, [currentNote]);

  const handleJumpToLine = useCallback((line: number) => {
    editorRef.current?.scrollToLine(line);
  }, []);

  const handleOpenNoteHistory = useCallback(() => {
    editorRef.current?.flushDraft();
    window.requestAnimationFrame(() => setShowNoteHistory(true));
  }, []);

  const getAiEditorSnapshot = useCallback((): AiEditorSnapshot | null => {
    const editorSnapshot = editorRef.current?.getSnapshot();
    if (editorSnapshot) return editorSnapshot;
    const note = currentNoteRef.current;
    if (!note) return null;
    return {
      noteId: note.id,
      title: note.title || "Untitled",
      content: note.content,
      selectionStart: note.content.length,
      selectionEnd: note.content.length,
    };
  }, []);

  const handleRestoreNoteVersion = useCallback(
    async (version: NoteVersion) => {
      const current = getAiEditorSnapshot();
      if (!current || current.noteId !== version.noteId) {
        throw new Error("当前笔记已切换，无法恢复这个版本");
      }
      await saveNoteVersion(
        { id: current.noteId, title: current.title, content: current.content },
        "restore"
      );
      if (editorRef.current && editorRef.current.getSnapshot().noteId !== current.noteId) {
        throw new Error("当前笔记已切换，恢复操作已停止");
      }
      editorRef.current?.applySnapshot(version.title, version.content);
      await saveEditorSnapshotNow({ ...current, title: version.title, content: version.content });
      if (editorRef.current?.getSnapshot().noteId === current.noteId) {
        editorRef.current.acceptSavedSnapshot(version.title, version.content);
      }
      showToast("历史版本已恢复，恢复前内容也已保存", "success");
    },
    [getAiEditorSnapshot, saveNoteVersion, saveEditorSnapshotNow, showToast]
  );

  const getAiNoteContext = useCallback(
    (mode: AiNoteContextMode): AiNoteContext | null => {
      const snapshot = getAiEditorSnapshot();
      return snapshot ? buildAiNoteContext(snapshot, mode) : null;
    },
    [getAiEditorSnapshot]
  );

  const agentNotesRef = useRef(allNotes);
  useEffect(() => {
    agentNotesRef.current = allNotes;
  }, [allNotes]);

  const agentHost = useMemo<NoteAgentHost>(() => {
    const getNotes = () => {
      const snapshot = getAiEditorSnapshot();
      return agentNotesRef.current.map(note =>
        snapshot?.noteId === note.id
          ? { ...note, title: snapshot.title, content: snapshot.content }
          : note
      );
    };
    return {
      getNotes,
      getCurrentNote: () => {
        const snapshot = getAiEditorSnapshot();
        return snapshot ? { id: snapshot.noteId, title: snapshot.title } : null;
      },
      applyChange: async (change, signal) => {
        signal.throwIfAborted();
        if (!loaded) throw new Error("笔记库尚未加载完成");
        if (!change.noteId) {
          const current = getAiEditorSnapshot();
          if (current) await saveEditorSnapshotNow(current);
          signal.throwIfAborted();
          const latest = getAiEditorSnapshot();
          if (
            current &&
            (!latest ||
              latest.noteId !== current.noteId ||
              latest.title !== current.title ||
              latest.content !== current.content)
          ) {
            throw new Error("当前笔记正在编辑或已切换，请暂停编辑后重新创建");
          }
          const note = createNote({ title: change.title, content: change.content });
          setViewMode(isMobile ? "editor" : "split");
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          await saveNow();
          if (!sameAgentNote((await loadSingleNote(note.id)) ?? undefined, note))
            throw new Error("新笔记已创建但尚未保存，请处理保存错误，不要重复创建");
          return { id: note.id, message: `已创建并保存「${change.title}」` };
        }
        const before = change.before;
        if (
          !before ||
          !sameAgentNote(
            getNotes().find(note => note.id === change.noteId),
            before
          )
        ) {
          throw new Error("笔记已变化或被删除，请重新读取后修改");
        }
        await saveNoteVersion(before, "manual");
        signal.throwIfAborted();
        if (
          !sameAgentNote(
            getNotes().find(note => note.id === change.noteId),
            before
          )
        ) {
          throw new Error("等待保存时笔记已变化，请重新读取后修改");
        }
        const snapshot = {
          noteId: change.noteId,
          title: change.title,
          content: change.content,
          selectionStart: 0,
          selectionEnd: 0,
        };
        if (editorRef.current?.getSnapshot().noteId === change.noteId) {
          editorRef.current.applySnapshot(change.title, change.content);
        }
        await saveEditorSnapshotNow(snapshot);
        if (
          !sameAgentNote((await loadSingleNote(change.noteId)) ?? undefined, {
            id: change.noteId,
            title: change.title,
            content: change.content,
          })
        ) {
          throw new Error("修改尚未保存，请处理保存错误；原内容已保留在历史版本中");
        }
        const editor = editorRef.current;
        const latest = editor?.getSnapshot();
        if (
          latest?.noteId === change.noteId &&
          latest.title === change.title &&
          latest.content === change.content
        ) {
          editor?.acceptSavedSnapshot(change.title, change.content);
        }
        return {
          id: change.noteId,
          message: `已修改并保存「${change.title}」，可通过历史版本恢复`,
        };
      },
    };
  }, [
    getAiEditorSnapshot,
    saveEditorSnapshotNow,
    createNote,
    isMobile,
    saveNow,
    saveNoteVersion,
    loaded,
  ]);

  const createAiNoteApplyPreview = useCallback(
    (mode: AiNoteApplyMode, content: string): AiNoteApplyPreview | null =>
      buildAiNoteApplyPreview(getAiEditorSnapshot(), mode, content),
    [getAiEditorSnapshot]
  );

  const applyAiNotePreview = useCallback(
    (preview: AiNoteApplyPreview): AiNoteActionResult => {
      if (preview.mode === "new-note") {
        const sourceNote = currentNoteRef.current;
        createNote({
          title: deriveAiNoteTitle(preview.afterContent),
          content: preview.afterContent,
          folderIds: sourceNote?.folderIds || [],
        });
        setViewMode("split");
        setAiUndoPreview(null);
        showToast("已创建 AI 笔记", "success");
        return { ok: true, message: "已创建新笔记" };
      }

      const latest = getAiEditorSnapshot();
      if (!latest || latest.noteId !== preview.noteId || latest.content !== preview.beforeContent) {
        return { ok: false, message: "笔记内容已变化，请重新生成应用预览" };
      }

      if (editorRef.current) {
        editorRef.current.applyContent(preview.afterContent, preview.caretStart, preview.caretEnd);
      } else if (preview.noteId) {
        updateNote(preview.noteId, { content: preview.afterContent });
      }
      setAiUndoPreview(preview);
      showToast(preview.label, "success");
      return { ok: true, message: `${preview.label}，可撤销` };
    },
    [createNote, getAiEditorSnapshot, showToast, updateNote]
  );

  const undoAiNoteApply = useCallback((): AiNoteActionResult => {
    const preview = aiUndoPreview;
    if (!preview || !preview.noteId) return { ok: false, message: "没有可撤销的 AI 修改" };
    const latest = getAiEditorSnapshot();
    if (!latest || latest.noteId !== preview.noteId || latest.content !== preview.afterContent) {
      setAiUndoPreview(null);
      return { ok: false, message: "笔记已继续编辑，无法安全撤销" };
    }

    if (editorRef.current) {
      editorRef.current.applyContent(preview.beforeContent, preview.caretStart, preview.caretStart);
    } else {
      updateNote(preview.noteId, { content: preview.beforeContent });
    }
    setAiUndoPreview(null);
    showToast("已撤销 AI 修改", "success");
    return { ok: true, message: "已撤销上一次 AI 修改" };
  }, [aiUndoPreview, getAiEditorSnapshot, showToast, updateNote]);

  const handleNewNote = useCallback(
    (folderIds?: string[], templateId?: string) => {
      if (newNoteLockRef.current) return;
      newNoteLockRef.current = true;

      try {
        let title = "";
        let content = "";

        if (templateId) {
          const tpl = templates.find(t => t.id === templateId);
          if (tpl) {
            title = tpl.name;
            content = tpl.content;
          }
        }

        editorRef.current?.flushDraft();
        const newNote = createNote({ title, content, folderIds });
        setViewMode(isMobile ? "editor" : "split");
        setWorkflowOpen(false);
        setAiWorkspaceOpen(false);
        if (isMobile) setSidebarOpen(false);
        showToast("新笔记已创建", "success");

        if (content) {
          requestAnimationFrame(() => {
            const applied = applyTemplateVariables(content, title);
            updateNote(newNote.id, { title, content: applied });
          });
        }
      } catch (error) {
        handleStorageError(error as Error);
      } finally {
        window.setTimeout(() => {
          newNoteLockRef.current = false;
        }, 500);
      }
    },
    [templates, createNote, updateNote, showToast, handleStorageError, isMobile]
  );

  const handleNewNoteFromPicker = useCallback(
    (templateId: string | undefined) => {
      handleNewNote(undefined, templateId);
    },
    [handleNewNote]
  );

  const handleInsertTemplate = useCallback(
    (templateId: string) => {
      const tpl = templates.find(t => t.id === templateId);
      const note = currentNoteRef.current;
      if (!tpl || !note) return;

      const editorSnapshot = editorRef.current?.getSnapshot();
      const source = editorSnapshot?.noteId === note.id ? editorSnapshot : null;
      const title = source?.title || note.title || "Untitled";
      const content = source?.content ?? note.content;
      const applied = applyTemplateVariables(tpl.content, title);
      const separator = content ? (content.endsWith("\n") ? "\n" : "\n\n") : "";
      const insertStart = content.length + separator.length;
      const newContent = content + separator + applied;
      if (source) {
        editorRef.current?.applyContent(newContent, insertStart, newContent.length);
      }
      updateNote(note.id, { content: newContent });
      showToast(`已插入模板「${tpl.name}」`, "success");
    },
    [templates, updateNote, showToast]
  );

  const handleNoteUpdate = useCallback(
    (id: string, data: { title?: string; content?: string }) => {
      try {
        updateNote(id, data);
      } catch (error) {
        handleStorageError(error as Error);
      }
    },
    [updateNote, handleStorageError]
  );

  const handleNoteSelect = useCallback(
    (id: string) => {
      editorRef.current?.flushDraft();
      setSearchRequest(null);
      setEvidenceRequest(null);
      setCurrentNoteId(id);
      if (isMobile) {
        setSidebarOpen(false);
      } else {
        setSidebarOpen(true);
      }
    },
    [isMobile, setCurrentNoteId]
  );
  const handleLocateReviewEvidence = useCallback(
    (evidence: ReviewEvidence): ReviewLocateResult => {
      const target = allNotes.find(note => note.id === evidence.note.id && !note.deletedAt);
      if (!target)
        return { ok: false, message: "原笔记已删除或不在当前笔记库中；下方仍可查看审核时的原文" };
      if (conflictNoteId)
        return { ok: false, message: "请先处理笔记冲突，再定位当前笔记；下方仍可查看审核快照" };
      const draft = editorRef.current?.getSnapshot();
      if (draft && draft.noteId !== target.id) {
        const previous = allNotes.find(note => note.id === draft.noteId);
        if (!previous || previous.content !== draft.content || previous.title !== draft.title)
          return { ok: false, message: "当前编辑器有未保存的修改，请先保存再定位其他笔记" };
      }
      const content = draft?.noteId === target.id ? draft.content : target.content;
      const resolved = resolveReviewEvidence(evidence, content);
      if (!resolved.ok) return resolved;
      handleNoteSelect(target.id);
      setSelectedFolderId(null);
      setSearchRequest(null);
      setEvidenceRequest({
        noteId: target.id,
        expectedContent: content,
        start: resolved.start,
        end: resolved.end,
        token: ++searchTokenRef.current,
      });
      setViewMode(!isMobile && viewMode === "split" ? "split" : "editor");
      setWorkflowOpen(false);
      setAiWorkspaceOpen(false);
      return {
        ok: true,
        message: resolved.moved
          ? "笔记已更新，已按唯一匹配的引用原文定位"
          : "已打开笔记并选中引用原文",
      };
    },
    [allNotes, conflictNoteId, handleNoteSelect, isMobile, viewMode]
  );
  const handleReturnReview = useCallback(() => {
    setWorkflowOpen(true);
    setAiWorkspaceOpen(false);
  }, []);

  const handleExportMenuToggle = useCallback(() => {
    setShowExportMenu(prev => !prev);
  }, []);

  const handleToggleSettings = useCallback(() => {
    setShowSettings(prev => !prev);
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen(prev => !prev);
  }, []);

  const handleViewModeChange = useCallback(
    (mode: "home" | "editor" | "preview" | "split") => {
      if (isMobile && mode === "split") {
        setViewMode("editor");
      } else {
        setViewMode(mode);
      }
    },
    [isMobile]
  );

  const handleRemoveFolderFromNotes = useCallback(
    (folderIds: string[]) => {
      const folderIdSet = new Set(folderIds);
      for (const note of allNotes) {
        if (note.folderIds && note.folderIds.some(id => folderIdSet.has(id))) {
          updateNote(note.id, {
            folderIds: note.folderIds.filter(id => !folderIdSet.has(id)),
          });
        }
      }
    },
    [allNotes, updateNote]
  );

  const handleGoHome = useCallback(() => {
    editorRef.current?.flushDraft();
    setCurrentNoteId(null);
    setViewMode("home");
    if (
      settings.homeLayout === "writer" ||
      settings.homeLayout === "curtain" ||
      settings.homeLayout === "dashboard"
    ) {
      setSidebarOpen(false);
    }
  }, [setCurrentNoteId, settings.homeLayout]);

  const handleOpenInEditor = useCallback(
    (id: string, query?: string) => {
      handleNoteSelect(id);
      setViewMode(mode => (isMobile ? "editor" : mode === "home" || query ? "split" : mode));
      setSearchRequest(query ? { noteId: id, query, token: ++searchTokenRef.current } : null);
    },
    [handleNoteSelect, isMobile]
  );

  const selectTab = useCallback(
    (id: string) => {
      if (id === activeTabId) return;
      editorRef.current?.flushDraft();
      setSearchRequest(null);
      setEvidenceRequest(null);
      setCurrentNoteId(id);
      if (isMobile) setSidebarOpen(false);
      setViewMode(mode => (mode === "home" ? (isMobile ? "editor" : "split") : mode));
    },
    [activeTabId, isMobile, setCurrentNoteId]
  );

  const closeNoteTab = (id: string) => {
    const next = closeTab(id);
    if (activeTabId !== id) return;
    if (next) selectTab(next);
    else handleGoHome();
    if (!settings.autoSave && (editorDirty || saveStatus === "dirty")) {
      showToast("草稿仍在当前窗口中，可按 Ctrl+S 保存全部修改", "info");
    }
  };

  const toggleShortcut = (key: "favoriteNoteIds" | "pinnedNoteIds") => {
    if (!activeTabId) return;
    const ids = settings[key];
    updateSettings({
      [key]: ids.includes(activeTabId)
        ? ids.filter(id => id !== activeTabId)
        : [activeTabId, ...ids],
    });
  };

  const handleStartNewNote = useCallback(() => {
    if (templates.length > 0) {
      setShowTemplatePicker(true);
    } else {
      handleNewNote();
    }
  }, [templates.length, handleNewNote]);

  const handleCloseCommandPalette = useCallback(() => {
    setShowCommandPalette(false);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setShowSettings(false);
    setSettingsSection(undefined);
  }, []);

  const handleOpenAiSettings = useCallback(() => {
    setSettingsSection("ai");
    setShowSettings(true);
  }, []);

  const handleCloseTemplatePicker = useCallback(() => {
    setShowTemplatePicker(false);
  }, []);

  const handleOpenTrash = useCallback(() => {
    setShowTrash(true);
  }, []);

  const handleCloseTrash = useCallback(() => {
    setShowTrash(false);
  }, []);

  const handleRestoreFromTrash = useCallback(
    async (id: string) => {
      try {
        await restoreNoteAndSave(id);
        handleNoteSelect(id);
        setShowTrash(false);
        showToast("笔记已恢复并保存", "success");
      } catch (error) {
        showToast(
          `恢复保存失败：${error instanceof Error ? error.message : "请重试保存"}。本地内容已保留，请使用保存重试。`,
          "error"
        );
        throw error;
      }
    },
    [restoreNoteAndSave, handleNoteSelect, showToast]
  );

  const handlePurgeFromTrash = useCallback(
    async (id: string) => {
      try {
        await purgeNote(id);
        showToast("已永久删除", "success");
      } catch (error) {
        handleStorageError(error as Error);
      }
    },
    [handleStorageError, purgeNote, showToast]
  );

  const handleEmptyTrash = useCallback(async () => {
    try {
      await emptyTrash();
      showToast("回收站已清空", "success");
    } catch (error) {
      handleStorageError(error as Error);
    }
  }, [emptyTrash, handleStorageError, showToast]);

  const handleExpandedFoldersChange = useCallback(
    (ids: string[]) => {
      updateSettings({ expandedFolders: ids });
    },
    [updateSettings]
  );

  const handleClearFolderSelection = useCallback(() => {
    setSelectedFolderId(null);
  }, []);

  const handleToggleFocusMode = useCallback(() => {
    updateSettings({ focusMode: !settings.focusMode });
  }, [updateSettings, settings.focusMode]);

  const handleToggleTypewriterMode = useCallback(() => {
    updateSettings({ typewriterMode: !settings.typewriterMode });
  }, [updateSettings, settings.typewriterMode]);

  const handleEditorSave = useCallback(() => {
    const snapshot = editorRef.current?.getSnapshot();
    const save = snapshot ? saveEditorSnapshotNow(snapshot) : saveNow();
    void save
      .then(saved => {
        if (saved) showToast("笔记已保存", "success");
      })
      .catch(() => {});
  }, [saveEditorSnapshotNow, saveNow, showToast]);

  useEffect(() => {
    if (!settings.autoSave) return;
    const flushLatestDraft = () => {
      const snapshot = editorRef.current?.getSnapshot();
      if (snapshot) void saveEditorSnapshotNow(snapshot).catch(() => {});
      else void saveNow().catch(() => {});
    };
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flushLatestDraft();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", flushLatestDraft);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", flushLatestDraft);
    };
  }, [saveEditorSnapshotNow, saveNow, settings.autoSave]);

  const handleDoodleClear = useCallback(() => {
    showToast("涂鸦已清除", "success");
  }, [showToast]);

  const aiConfig = useMemo(
    () => ({
      baseUrl: settings.aiApiBaseUrl,
      apiKey: settings.aiApiKey,
      model: settings.aiModel,
    }),
    [settings.aiApiBaseUrl, settings.aiApiKey, settings.aiModel]
  );

  const aiTts = useMemo(
    () => ({
      engine: settings.ttsEngine,
      auto: settings.aiTtsAuto,
      browser: { voiceName: settings.aiTtsVoiceName, rate: settings.aiTtsRate },
      api: {
        baseUrl: settings.ttsApiBaseUrl,
        apiKey: settings.ttsApiKey,
        model: settings.ttsApiModel,
        voice: settings.ttsApiVoice,
        speed: settings.ttsApiSpeed,
      },
    }),
    [
      settings.ttsEngine,
      settings.aiTtsAuto,
      settings.aiTtsVoiceName,
      settings.aiTtsRate,
      settings.ttsApiBaseUrl,
      settings.ttsApiKey,
      settings.ttsApiModel,
      settings.ttsApiVoice,
      settings.ttsApiSpeed,
    ]
  );

  const handleToggleTtsAuto = useCallback(() => {
    updateSettings({ aiTtsAuto: !settings.aiTtsAuto });
  }, [updateSettings, settings.aiTtsAuto]);

  const handleToggleTtsEngine = useCallback(() => {
    updateSettings({ ttsEngine: settings.ttsEngine === "browser" ? "api" : "browser" });
  }, [updateSettings, settings.ttsEngine]);

  const aiQuickPrompts = useMemo(
    () => [...BUILT_IN_QUICK_PROMPTS, ...settings.aiQuickPrompts],
    [settings.aiQuickPrompts]
  );

  const handleAiPosChange = useCallback(
    (pos: { x: number; y: number }) => {
      updateSettings({ aiWidgetPos: pos });
    },
    [updateSettings]
  );

  const handlePaletteSelectNote = useCallback(
    (id: string) => {
      setAiWorkspaceOpen(false);
      setWorkflowOpen(false);
      setSelectedFolderId(null);
      handleNoteSelect(id);
      if (viewMode === "home") setViewMode(isMobile ? "editor" : "split");
    },
    [handleNoteSelect, viewMode, isMobile]
  );

  const handlePaletteSelectFolder = useCallback((id: string) => {
    setSelectedFolderId(id);
    setSidebarOpen(true);
  }, []);

  const handlePaletteNewNote = useCallback(
    (templateId?: string) => {
      handleNewNote(undefined, templateId);
    },
    [handleNewNote]
  );

  const handleSplitDrag = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const container = (e.currentTarget as HTMLElement).parentElement;
    if (!container) return;
    const startX = e.clientX;
    const startWidth = Math.max(
      0,
      container.getBoundingClientRect().width - e.currentTarget.getBoundingClientRect().width
    );
    if (!startWidth) return;
    const leftPane = container.firstElementChild as HTMLElement;
    if (!leftPane) return;
    const startLeftWidth = leftPane.getBoundingClientRect().width;

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const minimum = Math.min(200, startWidth / 2);
      const newLeftWidth = Math.max(minimum, Math.min(startWidth - minimum, startLeftWidth + dx));
      setSplitRatio(newLeftWidth / startWidth);
    };
    const onPointerUp = () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerUp);
  }, []);

  const handleSidebarResize = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const frame = (e.currentTarget as HTMLElement).parentElement;
      if (!frame) return;
      const startX = e.clientX;
      const startWidth = frame.getBoundingClientRect().width;
      const clampWidth = (width: number) => Math.max(220, Math.min(460, width));

      const onPointerMove = (ev: PointerEvent) => {
        setSidebarDragWidth(clampWidth(startWidth + (ev.clientX - startX)));
      };
      const onPointerUp = (ev: PointerEvent) => {
        document.removeEventListener("pointermove", onPointerMove);
        document.removeEventListener("pointerup", onPointerUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        const next = clampWidth(startWidth + (ev.clientX - startX));
        setSidebarDragWidth(null);
        updateSettings({ sidebarWidth: next });
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      document.addEventListener("pointermove", onPointerMove);
      document.addEventListener("pointerup", onPointerUp);
    },
    [updateSettings]
  );

  const handleAttachmentAdd = useCallback(
    (
      noteId: string,
      attachment: {
        id: string;
        fileName: string;
        fileType: string;
        fileSize: number;
        uploadedAt: number;
      }
    ) => {
      const note = allNotes.find(n => n.id === noteId);
      if (!note) return;
      updateNote(noteId, {
        attachments: [...(note.attachments || []), attachment],
      });
    },
    [allNotes, updateNote]
  );

  const handleAttachmentError = useCallback(
    (message: string) => showToast(message, "error", 5000),
    [showToast]
  );

  const handleNoteDelete = useCallback(
    (id: string) => {
      const note = allNotes.find(n => n.id === id);
      const title = note?.title || "Untitled";
      deleteNote(id);
      showToast(`已将「${title}」移入回收站`, "success", 5000, {
        label: "撤销",
        onClick: () => restoreNote(id),
      });
    },
    [allNotes, deleteNote, restoreNote, showToast]
  );

  const handleBatchDelete = useCallback(
    (ids: string[]) => {
      for (const id of ids) {
        deleteNote(id);
      }
      showToast(`已将 ${ids.length} 条笔记移入回收站`, "success", 5000, {
        label: "撤销",
        onClick: () => {
          for (const id of ids) restoreNote(id);
        },
      });
    },
    [deleteNote, restoreNote, showToast]
  );

  const handleMoveNoteToFolder = useCallback(
    (noteId: string, folderId: string) => {
      const note = allNotes.find(n => n.id === noteId);
      if (!note) return;
      const currentFolders = note.folderIds || [];
      if (!currentFolders.includes(folderId)) {
        updateNote(noteId, { folderIds: [...currentFolders, folderId] });
        showToast("笔记已移动", "success");
      }
    },
    [allNotes, updateNote, showToast]
  );

  const handleMoveNoteToRoot = useCallback(
    (noteId: string) => {
      updateNote(noteId, { folderIds: [] });
      showToast("笔记已移出文件夹", "success");
    },
    [updateNote, showToast]
  );

  const handleBatchMoveToFolder = useCallback(
    (ids: string[], folderId: string) => {
      let count = 0;
      for (const id of ids) {
        const note = allNotes.find(n => n.id === id);
        if (!note) continue;
        const currentFolders = note.folderIds || [];
        if (!currentFolders.includes(folderId)) {
          updateNote(id, { folderIds: [...currentFolders, folderId] });
          count++;
        }
      }
      if (count > 0) showToast(`已移动 ${count} 条笔记`, "success");
    },
    [allNotes, updateNote, showToast]
  );

  const handleCopyNote = useCallback(
    (noteId: string) => {
      const note = allNotes.find(n => n.id === noteId);
      if (!note) return;
      createNote({
        title: `${note.title} (副本)`,
        content: note.content,
        folderIds: note.folderIds || [],
      });
      showToast("笔记已复制", "success");
    },
    [allNotes, createNote, showToast]
  );

  const handleReorderFolder = useCallback(
    (folderId: string, newParentId: string | null) => {
      updateFolder(folderId, { parentId: newParentId });
    },
    [updateFolder]
  );

  useWelcomeNote(loaded, notes, createNote, handleStorageError, showToast);

  useKeyboardShortcuts([
    {
      key: "s",
      ctrlKey: true,
      handler: handleEditorSave,
      preventDefault: true,
    },
    {
      key: "n",
      ctrlKey: true,
      handler: () => handleNewNote(),
      preventDefault: true,
    },
    {
      key: "k",
      ctrlKey: true,
      handler: () => setShowCommandPalette(prev => !prev),
      preventDefault: true,
      allowInEditable: true,
    },
    {
      key: "f",
      ctrlKey: true,
      handler: () => {
        searchInputRef.current?.focus();
      },
      preventDefault: true,
    },
    {
      key: "F8",
      handler: () => {
        const next = !settings.focusMode;
        updateSettings({ focusMode: next });
        showToast(next ? "焦点模式已开启" : "焦点模式已关闭", "success");
      },
    },
    {
      key: "F9",
      handler: () => {
        const next = !settings.typewriterMode;
        updateSettings({ typewriterMode: next });
        showToast(next ? "打字机模式已开启" : "打字机模式已关闭", "success");
      },
    },
    {
      key: "e",
      ctrlKey: true,
      handler: () => {
        if (!currentNote) return;
        const next =
          viewMode === "editor"
            ? isMobile
              ? "preview"
              : "split"
            : viewMode === "split"
              ? "preview"
              : "editor";
        setViewMode(next);
      },
      preventDefault: true,
    },
  ]);

  if (!loaded || !settingsLoaded || !foldersLoaded) {
    if (loadError || settingsLoadError || foldersLoadError) {
      return (
        <div
          role="alert"
          className="fixed inset-0 flex flex-col items-center justify-center gap-3 bg-background text-foreground"
        >
          <p>读取本地数据失败，已暂停编辑以保护数据。</p>
          <button
            type="button"
            onClick={() => {
              if (loadError) void retryLoad();
              if (settingsLoadError) void retrySettingsLoad();
              if (foldersLoadError) void retryFoldersLoad();
            }}
            className="rounded bg-primary px-4 py-2 text-primary-foreground"
          >
            重试读取
          </button>
        </div>
      );
    }
    return <LoadingScreen />;
  }

  return (
    <>
      {conflictNoteId && (
        <div
          role="alert"
          className="fixed bottom-6 left-1/2 z-[15000] -translate-x-1/2 rounded-xl border border-border bg-card p-4 shadow-xl"
        >
          <p className="mb-3 text-sm">另一标签页已更改这篇笔记。请选择要保留的内容。</p>
          <div className="flex gap-3">
            <button
              type="button"
              disabled={resolvingConflict}
              onClick={() => void handleResolveConflict(false)}
            >
              采用其他标签页版本
            </button>
            <button
              type="button"
              disabled={resolvingConflict}
              onClick={() => void handleResolveConflict(true)}
            >
              将本地内容另存为副本
            </button>
          </div>
        </div>
      )}
      {backupReminder.due && (
        <div
          role="status"
          className="fixed top-3 left-1/2 z-[16000] -translate-x-1/2 rounded-xl border border-border bg-card p-3 shadow-lg text-sm"
        >
          <p>距离上次确认备份已超过 {backupReminder.interval} 天，建议导出一份备份。</p>
          <button onClick={() => setShowSettings(true)} className="mr-3 text-primary">
            打开备份设置
          </button>
          <button
            onClick={() => {
              try {
                backupReminder.snooze();
              } catch {
                setShowSettings(true);
              }
            }}
          >
            明天提醒
          </button>
        </div>
      )}
      <div
        className="app-shell h-screen w-screen flex bg-background text-foreground relative overflow-hidden"
        data-from-login={fromLogin}
      >
        {!settings.focusMode && !settings.typewriterMode && settings.particleEffects && (
          <Suspense fallback={null}>
            <ParticleBackground isMobile={isMobile} />
          </Suspense>
        )}
        {isMobile && sidebarOpen && (viewMode !== "home" || aiWorkspaceOpen || workflowOpen) && (
          <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />
        )}
        {(viewMode !== "home" || aiWorkspaceOpen || workflowOpen) && (
          <div
            className={`workspace-sidebar-frame ${sidebarDragWidth !== null ? "sidebar-resizing" : ""}`}
          >
            <NoteList
              notes={notes}
              pinnedNoteIds={settings.pinnedNoteIds}
              favoriteNoteIds={settings.favoriteNoteIds}
              activeNoteId={
                workflowOpen
                  ? workflowNoteId
                  : aiWorkspaceOpen
                    ? (aiReferenceRequest?.noteId ?? null)
                    : currentNoteId
              }
              onNoteSelect={(id, query) => {
                if (workflowOpen) {
                  setWorkflowNoteId(id);
                  if (isMobile) setSidebarOpen(false);
                  return;
                }
                if (aiWorkspaceOpen) {
                  setAiReferenceRequest({ noteId: id });
                  if (isMobile) setSidebarOpen(false);
                } else handleOpenInEditor(id, query);
              }}
              onNewNote={handleStartNewNote}
              onNoteDelete={handleNoteDelete}
              onRemoveFolderFromNotes={handleRemoveFolderFromNotes}
              onReorderNotes={reorderNotes}
              onReorderNotesInFolder={reorderNotesInFolder}
              expandedFolders={settings.expandedFolders}
              onExpandedFoldersChange={handleExpandedFoldersChange}
              onBatchMoveToFolder={handleBatchMoveToFolder}
              searchInputRef={searchInputRef}
              getFormattedDate={getFormattedDate}
              sidebarWidth={sidebarDragWidth ?? settings.sidebarWidth}
              collapsed={!sidebarOpen}
              onJumpToLine={handleJumpToLine}
              isMobile={isMobile}
              onBatchDelete={handleBatchDelete}
              onMoveNoteToFolder={handleMoveNoteToFolder}
              onMoveNoteToRoot={handleMoveNoteToRoot}
              onCopyNote={handleCopyNote}
              onReorderFolder={handleReorderFolder}
              trashCount={trashedNotes.length}
              onOpenTrash={handleOpenTrash}
              selectedFolderId={selectedFolderId}
              onClearFolderSelection={handleClearFolderSelection}
              folderTree={folderTree}
              folders={folders}
              createFolder={createFolder}
              deleteFolder={deleteFolder}
              updateFolder={updateFolder}
            />
            {!isMobile && sidebarOpen && (
              <div
                className="sidebar-resize-handle"
                onPointerDown={handleSidebarResize}
                title="拖拽调整侧栏宽度"
              />
            )}
          </div>
        )}

        <div className="content-area flex-1 flex flex-col min-w-0 overflow-hidden relative">
          <Toolbar
            currentNote={currentNote}
            onNewNote={handleStartNewNote}
            showExportMenu={showExportMenu}
            onToggleExportMenu={handleExportMenuToggle}
            onToggleSidebar={handleToggleSidebar}
            viewMode={aiWorkspaceOpen || workflowOpen ? "editor" : viewMode}
            onViewModeChange={mode => {
              setAiWorkspaceOpen(false);
              setWorkflowOpen(false);
              handleViewModeChange(mode);
            }}
            onToggleSettings={handleToggleSettings}
            onOpenHistory={handleOpenNoteHistory}
            onOpenQrCode={() => setShowQrDialog(true)}
            onGoHome={() => {
              setAiWorkspaceOpen(false);
              setWorkflowOpen(false);
              handleGoHome();
            }}
            focusMode={settings.focusMode}
            typewriterMode={settings.typewriterMode}
            onToggleFocusMode={handleToggleFocusMode}
            onToggleTypewriterMode={handleToggleTypewriterMode}
            isMobile={isMobile}
          />

          <div className="workspace-tabs" role="tablist" aria-label="工作区">
            <button
              type="button"
              role="tab"
              id="notes-tab"
              aria-selected={!aiWorkspaceOpen && !workflowOpen}
              aria-controls="notes-workspace"
              onClick={() => {
                setAiWorkspaceOpen(false);
                setWorkflowOpen(false);
              }}
            >
              笔记
            </button>
            <button
              type="button"
              role="tab"
              id="ai-tab"
              aria-selected={aiWorkspaceOpen}
              aria-controls="ai-workspace"
              onClick={openAiWorkspace}
            >
              AI 对话
            </button>
            <button
              type="button"
              role="tab"
              id="workflow-tab"
              aria-selected={workflowOpen}
              aria-controls="review-workspace"
              onClick={() => {
                setWorkflowOpen(true);
                setAiWorkspaceOpen(false);
                if (!isMobile) setSidebarOpen(true);
              }}
            >
              审核工作流
            </button>
          </div>
          {!aiWorkspaceOpen && !workflowOpen && tabs.length > 0 && (
            <NoteTabs
              tabs={tabs}
              activeId={activeTabId}
              onSelect={selectTab}
              onClose={closeNoteTab}
              onNew={handleStartNewNote}
              favorite={!!activeTabId && settings.favoriteNoteIds.includes(activeTabId)}
              pinned={!!activeTabId && settings.pinnedNoteIds.includes(activeTabId)}
              onFavorite={() => toggleShortcut("favoriteNoteIds")}
              onPin={() => toggleShortcut("pinnedNoteIds")}
              split={viewMode === "split"}
              sync={settings.syncMarkdownScroll}
              onSync={() => updateSettings({ syncMarkdownScroll: !settings.syncMarkdownScroll })}
            />
          )}
          <div
            id="review-workspace"
            role="tabpanel"
            aria-labelledby="workflow-tab"
            hidden={!workflowOpen}
            className="ai-workspace"
          >
            <ReviewWorkflow
              notes={allNotes}
              getNotes={agentHost.getNotes}
              preferredNoteId={workflowNoteId}
              config={aiConfig}
              onSettings={handleOpenAiSettings}
              onLocateEvidence={handleLocateReviewEvidence}
            />
          </div>
          <div
            id="ai-workspace"
            role="tabpanel"
            aria-labelledby="ai-tab"
            hidden={!aiWorkspaceOpen}
            className="ai-workspace"
            ref={setAiWorkspaceTarget}
          />
          <div
            id="notes-workspace"
            role="tabpanel"
            aria-labelledby="notes-tab"
            className={
              aiWorkspaceOpen || workflowOpen
                ? "hidden"
                : "flex-1 flex min-h-0 min-w-0 overflow-hidden relative"
            }
          >
            {viewMode === "home" ? (
              <HomeView
                onNewNote={handleStartNewNote}
                notes={allNotes}
                onNoteSelect={handleOpenInEditor}
                layout={settings.homeLayout}
              />
            ) : currentNote && !currentNote.deletedAt ? (
              <div
                key={currentNote.id}
                className={`notes-panes flex-1 flex min-w-0 min-h-0 overflow-hidden${viewMode === "split" ? " notes-panes--split" : ""}`}
              >
                {(viewMode === "editor" || viewMode === "split") && (
                  <div
                    style={
                      viewMode === "split"
                        ? {
                            width: `calc(${splitRatio * 100}% - ${5 * splitRatio}px)`,
                            flexShrink: 0,
                            display: "flex",
                            minHeight: 0,
                            minWidth: 0,
                            overflow: "hidden",
                          }
                        : undefined
                    }
                    className={viewMode !== "split" ? "contents" : undefined}
                  >
                    <Editor
                      onSelectionAi={handleSelectionAi}
                      ref={editorRef}
                      note={currentNote}
                      onUpdate={handleNoteUpdate}
                      onSave={handleEditorSave}
                      onDraftStateChange={setEditorDirty}
                      searchRequest={searchRequest}
                      evidenceRequest={evidenceRequest}
                      onReturnReview={handleReturnReview}
                      fontSize={settings.fontSize}
                      lineHeight={settings.lineHeight}
                      fontFamily={settings.fontFamily}
                      focusMode={settings.focusMode}
                      typewriterMode={settings.typewriterMode}
                      autoPair={settings.autoPair}
                      isMobile={isMobile}
                      typingSound={settings.typingSound}
                      onAttachmentAdd={handleAttachmentAdd}
                      onAttachmentError={handleAttachmentError}
                    />
                  </div>
                )}
                {viewMode === "split" && (
                  <div className="split-handle" onPointerDown={handleSplitDrag} />
                )}
                {(viewMode === "preview" || viewMode === "split") && (
                  <Suspense
                    fallback={
                      <div className="flex-1 flex flex-col items-center justify-center bg-card/50">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                        <p className="text-xs text-muted-foreground mt-2">Loading preview...</p>
                      </div>
                    }
                  >
                    <Preview
                      note={currentNote}
                      showLineNumbers={settings.showLineNumbers}
                      syncScroll={viewMode === "split" && settings.syncMarkdownScroll}
                      notes={allNotes}
                      onOpenNote={selectTab}
                    />
                  </Suspense>
                )}
              </div>
            ) : (
              <HomeView
                onNewNote={handleStartNewNote}
                notes={allNotes}
                onNoteSelect={handleOpenInEditor}
                layout={settings.homeLayout}
              />
            )}

            {settings.doodleLayer && currentNote && (
              <DoodleCanvas visible={settings.doodleLayer} onClear={handleDoodleClear} />
            )}
          </div>

          <StatusBar
            allNotes={allNotes}
            currentNote={currentNote}
            saveStatus={
              editorDirty && saveStatus !== "error" && saveStatus !== "retrying"
                ? "dirty"
                : saveStatus
            }
            onRetrySave={retrySave}
          />
        </div>

        <UsageTimeWidget hidden={isMobile} />
        <AiAssistantWidget
          workspaceTarget={aiWorkspaceTarget}
          workspaceActive={aiWorkspaceOpen}
          onOpenWorkspace={openAiWorkspace}
          referenceRequest={aiReferenceRequest}
          selectionRequest={aiSelectionRequest}
          hidden={!settings.aiAssistant}
          noteId={currentNote?.id ?? null}
          noteTitle={currentNote ? currentNote.title || "Untitled" : null}
          noteContent={currentNote?.content ?? null}
          avatarMode={settings.aiAvatarMode}
          avatarSkin={settings.aiAvatarSkin}
          avatarCustomImageId={settings.aiAvatarCustomImageId}
          avatarTips={settings.aiAvatarTips}
          avatarTipDismissed={settings.aiAvatarTipDismissed}
          avatarAnimation={settings.aiAvatarAnimation}
          uiStyle={settings.aiUiStyle}
          customUiTheme={settings.aiCustomUiTheme}
          config={aiConfig}
          agentHost={agentHost}
          tts={aiTts}
          quickPrompts={aiQuickPrompts}
          getNoteContext={getAiNoteContext}
          createNoteApplyPreview={createAiNoteApplyPreview}
          onApplyNotePreview={applyAiNotePreview}
          canUndoNoteApply={aiUndoPreview?.noteId === currentNoteId}
          onUndoNoteApply={undoAiNoteApply}
          onToggleTtsAuto={handleToggleTtsAuto}
          onToggleTtsEngine={handleToggleTtsEngine}
          pos={settings.aiWidgetPos}
          onPosChange={handleAiPosChange}
          onDismissAvatarTip={() => updateSettings({ aiAvatarTipDismissed: true })}
          onOpenSettings={handleOpenAiSettings}
        />

        {eyeCare.isActive && (
          <div className="eyecare-indicator" title={eyeCare.phaseLabel}>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="5" />
              <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
            </svg>
            <span>{eyeCare.phaseLabel}</span>
          </div>
        )}
      </div>
      <HealthReminderPopup
        visible={healthReminder.visible}
        message={healthReminder.message}
        onDismiss={healthReminder.dismiss}
        onSnooze={healthReminder.snooze}
      />
      <SettingsPanel
        isOpen={showSettings}
        initialSection={settingsSection}
        onClose={handleCloseSettings}
        settings={settings}
        onUpdate={updateSettings}
        onInsertTemplate={handleInsertTemplate}
        onBeforeDataReplace={handleBeforeDataReplace}
      />
      <CommandPalette
        open={showCommandPalette}
        onClose={handleCloseCommandPalette}
        notes={allNotes}
        folders={folders}
        templates={templates}
        onSelectNote={handlePaletteSelectNote}
        onSelectFolder={handlePaletteSelectFolder}
        onNewNote={handlePaletteNewNote}
        onToggleTheme={toggleTheme}
        onToggleSettings={handleToggleSettings}
        onToggleFocusMode={handleToggleFocusMode}
        onToggleTypewriterMode={handleToggleTypewriterMode}
        onGoHome={handleGoHome}
        focusMode={settings.focusMode}
        typewriterMode={settings.typewriterMode}
      />
      <TemplatePicker
        open={showTemplatePicker}
        onClose={handleCloseTemplatePicker}
        templates={templates}
        onSelect={handleNewNoteFromPicker}
      />
      <TrashView
        open={showTrash}
        onClose={handleCloseTrash}
        notes={trashedNotes}
        onRestore={handleRestoreFromTrash}
        onPurge={handlePurgeFromTrash}
        onEmptyTrash={handleEmptyTrash}
      />
      <QRCodeDialog
        open={showQrDialog}
        url={mobileOpenUrl}
        hasCurrentNote={viewMode !== "home" && Boolean(currentNoteId)}
        onClose={() => setShowQrDialog(false)}
      />
      <NoteHistoryDialog
        open={showNoteHistory}
        note={currentNote}
        onClose={() => setShowNoteHistory(false)}
        onRestore={handleRestoreNoteVersion}
        onDeleteVersion={deleteNoteVersion}
      />
    </>
  );
}
