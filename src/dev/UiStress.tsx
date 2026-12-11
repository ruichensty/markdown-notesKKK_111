import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@context";
import { AiChatPanel } from "@components/AiChatPanel";
import Editor from "@components/Editor";
import Preview from "@components/Preview";
import { ReviewWorkflow } from "@components/ReviewWorkflow";
import type { Note } from "@types";
import {
  makeUiStressFixtures,
  stressLabels,
  stressModes,
  type StressMode,
} from "./uiStressFixtures";
import "../index.css";
import "./uiStress.css";

const noop = () => {};
const tts = {
  engine: "browser" as const,
  auto: false,
  browser: { voiceName: "", rate: 1 },
  api: { baseUrl: "", apiKey: "", model: "", voice: "", speed: 1 },
};
const speech = {
  supported: false,
  voices: [],
  speakingKey: null,
  speechError: null,
  speakMessage: noop,
  stop: noop,
};
const params = new URLSearchParams(location.search);
const rawMode = params.get("data");
const initialMode = stressModes.find(mode => mode === rawMode) ?? "demo";

export default function UiStress() {
  const [mode, setMode] = useState<StressMode>(initialMode);
  const [surface, setSurface] = useState(params.get("surface") ?? "chat");
  const [dark, setDark] = useState(false);
  const [largeText, setLargeText] = useState(false);
  const [fixtures, setFixtures] = useState(() => makeUiStressFixtures(initialMode));
  const [activeId, setActiveId] = useState<string | null>(fixtures.chats[0]?.id ?? null);
  const activeChat = fixtures.chats.find(chat => chat.id === activeId) ?? null;
  const note: Note = fixtures.notes[0] ?? {
    id: "ui-stress-empty",
    title: "",
    content: "",
    createdAt: 1,
    updatedAt: 1,
  };
  const updateUrl = (data: StressMode, view: string) => {
    const next = new URL(location.href);
    next.searchParams.set("data", data);
    next.searchParams.set("surface", view);
    history.replaceState(null, "", next);
  };
  const selectMode = (next: StressMode) => {
    const data = makeUiStressFixtures(next);
    setFixtures(data);
    setActiveId(data.chats[0]?.id ?? null);
    setMode(next);
    updateUrl(next, surface);
  };
  return (
    <div className="ui-stress" data-large-text={largeText}>
      <header className="ui-stress-controls">
        <strong>开发检查 · 模拟数据</strong>
        <select
          aria-label="检查区域"
          value={surface}
          onChange={event => {
            setSurface(event.target.value);
            updateUrl(mode, event.target.value);
          }}
        >
          <option value="chat">AI 对话</option>
          <option value="editor">编辑 / 预览</option>
          <option value="review">审核工作流</option>
        </select>
        <button
          onClick={() => {
            document.documentElement.classList.toggle("dark", !dark);
            setDark(!dark);
          }}
        >
          切换明暗
        </button>
        <button
          aria-pressed={largeText}
          onClick={() => {
            document.documentElement.style.fontSize = largeText ? "" : "200%";
            setLargeText(!largeText);
          }}
        >
          200% 字体
        </button>
        <small>使用独立浏览器或端口检查；无 API Key。请勿保存测试工作流配置。</small>
      </header>
      <main className="ui-stress-surface" key={`${surface}-${mode}`}>
        {surface === "chat" && (
          <div className="ai-workspace">
            <AiChatPanel
              embedded
              anchor={{ x: 0, y: 0 }}
              noteTitle={note.title}
              keyMissing={false}
              tts={tts}
              speech={speech}
              quickPrompts={[]}
              uiStyle="minimal"
              themeStyle={{}}
              getNoteContext={() => null}
              createNoteApplyPreview={() => null}
              onApplyNotePreview={() => ({ ok: false, message: "测试页不写入笔记" })}
              canUndoNoteApply={false}
              onUndoNoteApply={() => ({ ok: false, message: "没有修改" })}
              onToggleTtsAuto={noop}
              onToggleTtsEngine={noop}
              chats={fixtures.chats}
              activeChat={activeChat}
              activeChatId={activeChat?.id ?? null}
              onSelectChat={setActiveId}
              streaming={false}
              error={null}
              onSend={noop}
              onStop={noop}
              onNewChat={() => setActiveId(null)}
              onDeleteChat={id =>
                setFixtures(current => ({
                  ...current,
                  chats: current.chats.filter(chat => chat.id !== id),
                }))
              }
              onClose={noop}
              onOpenSettings={noop}
              getReferenceNotes={() => fixtures.notes}
            />
          </div>
        )}
        {surface === "editor" && (
          <div className="notes-panes notes-panes--split ui-stress-split">
            <Editor
              note={note}
              onUpdate={(_, changes) =>
                setFixtures(current => ({
                  ...current,
                  notes: current.notes.map(item =>
                    item.id === note.id ? { ...item, ...changes } : item
                  ),
                }))
              }
            />
            <Preview note={note} />
          </div>
        )}
        {surface === "review" && (
          <ReviewWorkflow
            notes={fixtures.notes}
            getNotes={() => fixtures.notes}
            preferredNoteId={note.id === "ui-stress-empty" ? "" : note.id}
            config={{ baseUrl: "https://example.test/v1", apiKey: "", model: "test-model" }}
            onSettings={noop}
          />
        )}
      </main>
      <nav className="ui-stress-switch" aria-label="测试数据">
        {stressModes.map(item => (
          <button key={item} aria-pressed={item === mode} onClick={() => selectMode(item)}>
            {stressLabels[item]}
          </button>
        ))}
      </nav>
    </div>
  );
}

if (import.meta.env.DEV)
  createRoot(document.getElementById("root")!).render(
    <ThemeProvider>
      <UiStress />
    </ThemeProvider>
  );
