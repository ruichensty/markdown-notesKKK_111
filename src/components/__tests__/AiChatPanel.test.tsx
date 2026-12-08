import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as exportUtils from "@utils/export";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiChatPanel, type TtsPanelConfig } from "../AiChatPanel";
import type { SpeechController } from "@hooks/useSpeech";
import type { AiChat } from "@types";

const tts: TtsPanelConfig = {
  engine: "browser",
  auto: false,
  browser: { voiceName: "", rate: 1 },
  api: { baseUrl: "", apiKey: "", model: "", voice: "", speed: 1 },
};

const speech: SpeechController = {
  supported: false,
  voices: [],
  speakingKey: null,
  speechError: null,
  speakMessage: vi.fn(),
  stop: vi.fn(),
};

function renderPanel(overrides: Partial<React.ComponentProps<typeof AiChatPanel>> = {}) {
  const props: React.ComponentProps<typeof AiChatPanel> = {
    anchor: { x: 900, y: 500 },
    noteTitle: "测试笔记",
    keyMissing: false,
    tts,
    speech,
    quickPrompts: [],
    uiStyle: "companion",
    themeStyle: {},
    getNoteContext: mode => ({
      mode,
      title: "测试笔记",
      content: "需要保护的笔记内容",
      label: mode === "full" ? "全文" : "当前范围",
      sourceStart: 0,
      sourceEnd: 10,
      totalChars: 10,
      sentChars: 10,
      truncated: false,
    }),
    createNoteApplyPreview: vi.fn(() => null),
    onApplyNotePreview: vi.fn(() => ({ ok: true, message: "已应用" })),
    canUndoNoteApply: false,
    onUndoNoteApply: vi.fn(() => ({ ok: true, message: "已撤销" })),
    onToggleTtsAuto: vi.fn(),
    onToggleTtsEngine: vi.fn(),
    chats: [],
    activeChat: null,
    activeChatId: null,
    onSelectChat: vi.fn(),
    streaming: false,
    error: null,
    onSend: vi.fn(),
    onStop: vi.fn(),
    onNewChat: vi.fn(),
    onDeleteChat: vi.fn(),
    onClose: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
  render(<AiChatPanel {...props} />);
  return props;
}

describe("AiChatPanel", () => {
  it("prepares selected text for AI but waits for an explicit send", () => {
    const onSend = vi.fn();
    const context = { noteId: "selection-note", mode: "selection" as const, title: "原笔记", content: "所选片段", label: "当前选区", sourceStart: 5, sourceEnd: 9, totalChars: 4, sentChars: 4, truncated: false };
    renderPanel({ selectionRequest: { context, prompt: "请分析所选文字" }, onSend });
    expect(screen.getByRole("textbox")).toHaveValue("请分析所选文字");
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
    expect(onSend).toHaveBeenCalledWith("请分析所选文字", context);
  });

  it("embeds a full workspace and uses the note selected from the file tree", () => {
    const onSend = vi.fn();
    renderPanel({ embedded: true, referenceRequest: { noteId: "tree-note" }, getReferenceNotes: () => [{ id: "tree-note", title: "文件树笔记", content: "需要分析的正文" }], onSend });
    expect(screen.getByRole("region", { name: "AI 助手" })).toHaveClass("ai-chat-panel--workspace");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("选择要分析的笔记")).toHaveValue("tree-note");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "分析所选笔记" } });
    fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
    expect(onSend).toHaveBeenCalledWith("分析所选笔记", expect.objectContaining({ noteId: "tree-note", content: "需要分析的正文" }));
  });

  it("exports only the chosen reply as Markdown or PDF", async () => {
    const markdown = vi.spyOn(exportUtils, "exportMarkdownContent").mockImplementation(() => {});
    const pdf = vi.spyOn(exportUtils, "exportAsPDF").mockResolvedValue(undefined);
    const chat: AiChat = { id: "export-chat", title: "分析结果", createdAt: 1, updatedAt: 1, messages: [
      { role: "user", content: "不应出现在导出中的提问", ts: 1 },
      { role: "assistant", content: "# AI 答复\n\n结果正文", ts: 2 },
    ] };
    renderPanel({ activeChat: chat, activeChatId: chat.id, chats: [chat] });
    fireEvent.click(screen.getByRole("button", { name: "下载 MD" }));
    expect(markdown).toHaveBeenCalledWith(chat.messages[1].content, expect.any(String));
    fireEvent.click(screen.getByRole("button", { name: "导出 PDF" }));
    await waitFor(() => expect(pdf).toHaveBeenCalledWith(expect.objectContaining({ content: chat.messages[1].content })));
    expect(screen.getByText(/请选择“另存为 PDF”/)).toBeInTheDocument();
  });

  it("shows a recoverable export error when the print window is blocked", async () => {
    vi.spyOn(exportUtils, "exportAsPDF").mockRejectedValue(new Error("浏览器阻止了打印窗口"));
    const chat: AiChat = { id: "export-chat", title: "结果", createdAt: 1, updatedAt: 1, messages: [{ role: "assistant", content: "结果正文", ts: 2 }] };
    renderPanel({ activeChat: chat, activeChatId: chat.id, chats: [chat] });
    fireEvent.click(screen.getByRole("button", { name: "导出 PDF" }));
    expect(await screen.findByText("导出失败：浏览器阻止了打印窗口")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "导出 PDF" })).toBeEnabled();
  });

  it("submits a typed message by clicking send", () => {
    const onSend = vi.fn();
    renderPanel({ onSend });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "你好" } });
    fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
    expect(onSend).toHaveBeenCalledWith("你好", null);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("explains why a message cannot send while the previous request is running", () => {
    const onSend = vi.fn();
    renderPanel({ onSend, streaming: true });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "新消息" } });
    fireEvent.click(screen.getByRole("button", { name: "发送消息" }));
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("上一条消息仍在处理中");
    expect(screen.getByRole("textbox")).toHaveValue("新消息");
  });

  it("analyzes an explicitly chosen note range even without an open editor", () => {
    const onSend = vi.fn();
    const getNoteContext = vi.fn();
    renderPanel({ noteTitle: null, onSend, getNoteContext, getReferenceNotes: () => [{ id: "n2", title: "指定笔记", content: "第一行\n所选内容\n其他内容" }] });
    fireEvent.change(screen.getByLabelText("选择发送给 AI 的笔记范围"), { target: { value: "reference" } });
    fireEvent.change(screen.getByLabelText("选择要分析的笔记"), { target: { value: "n2" } });
    fireEvent.change(screen.getByLabelText("指定笔记的分析范围"), { target: { value: "lines" } });
    fireEvent.change(screen.getByLabelText("分析起始行"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("分析结束行"), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "分析这部分" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("分析这部分", expect.objectContaining({ noteId: "n2", content: "所选内容" }));
    expect(getNoteContext).not.toHaveBeenCalled();
  });

  it("revalidates a reference at send time instead of sending a deleted note snapshot", () => {
    const onSend = vi.fn();
    let notes = [{ id: "n2", title: "指定笔记", content: "正文" }];
    renderPanel({ onSend, getReferenceNotes: () => notes });
    fireEvent.change(screen.getByLabelText("选择发送给 AI 的笔记范围"), { target: { value: "reference" } });
    fireEvent.change(screen.getByLabelText("选择要分析的笔记"), { target: { value: "n2" } });
    notes = [];
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "分析正文" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByText(/所选笔记不存在/)).toBeInTheDocument();
  });

  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it("expands and restores the panel without losing the input draft", () => {
    renderPanel();
    const panel = screen.getByRole("dialog", { name: "AI 助手" });
    const width = Number.parseFloat(panel.style.width);
    const height = Number.parseFloat(panel.style.height);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "尚未发送的任务" } });
    fireEvent.click(screen.getByRole("button", { name: "展开对话框" }));
    expect(Number.parseFloat(panel.style.width)).toBeGreaterThan(width);
    expect(Number.parseFloat(panel.style.height)).toBeGreaterThanOrEqual(height);
    expect(screen.getByRole("button", { name: "还原对话框" })).toHaveAttribute("aria-pressed", "true");
    expect(input).toHaveValue("尚未发送的任务");
    fireEvent.click(screen.getByRole("button", { name: "还原对话框" }));
    expect(Number.parseFloat(panel.style.width)).toBe(width);
    expect(Number.parseFloat(panel.style.height)).toBe(height);
    expect(input).toHaveValue("尚未发送的任务");
  });

  it("keeps both panel sizes inside the visual viewport, including keyboard offsets", () => {
    vi.stubGlobal("visualViewport", { width: 320, height: 420, offsetLeft: 15, offsetTop: 180, addEventListener: vi.fn(), removeEventListener: vi.fn() });
    renderPanel({ anchor: { x: 900, y: 1200 } });
    const panel = screen.getByRole("dialog", { name: "AI 助手" });
    for (let i = 0; i < 2; i++) {
      const { left, top, width, height } = panel.style;
      expect(Number.parseFloat(left)).toBeGreaterThanOrEqual(15);
      expect(Number.parseFloat(top)).toBeGreaterThanOrEqual(180);
      expect(Number.parseFloat(left) + Number.parseFloat(width)).toBeLessThanOrEqual(335);
      expect(Number.parseFloat(top) + Number.parseFloat(height)).toBeLessThanOrEqual(600);
      if (i === 0) fireEvent.click(screen.getByRole("button", { name: "展开对话框" }));
    }
  });

  it("offers explicit note library access through the Agent switch", () => {
    const setEnabled = vi.fn();
    renderPanel({ agent: { enabled: false, setEnabled, steps: [], pendingChange: null, decide: vi.fn() } });
    fireEvent.click(screen.getByRole("checkbox", { name: "笔记 Agent" }));
    expect(setEnabled).toHaveBeenCalledWith(true);
  });

  it("shows complete proposed content and requires explicit save confirmation", () => {
    const decide = vi.fn();
    const content = "完整预览内容".repeat(150);
    renderPanel({ agent: {
      enabled: true, setEnabled: vi.fn(), steps: [{ label: "创建笔记", status: "running" }],
      pendingChange: { noteId: null, before: null, title: "待办", content }, decide,
    } });
    expect(screen.getByText(content)).toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认保存" }));
    expect(decide).toHaveBeenCalledWith(true);
  });

  it("allows cancelling an Agent change and stopping the task", () => {
    const decide = vi.fn();
    const onStop = vi.fn();
    renderPanel({ streaming: true, onStop, agent: {
      enabled: true, setEnabled: vi.fn(), steps: [],
      pendingChange: { noteId: null, before: null, title: "草稿", content: "正文" }, decide,
    } });
    expect(screen.getByRole("checkbox", { name: "笔记 Agent" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "新建会话" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "取消此次操作" }));
    expect(decide).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "停止生成" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("requires explicit consent before a note prompt can send note content", () => {
    const onSend = vi.fn();
    renderPanel({
      onSend,
      quickPrompts: [
        {
          id: "summarize",
          label: "总结笔记",
          text: "请总结笔记",
          needsNote: true,
        },
      ],
    });

    const prompt = screen.getByRole("button", { name: "总结笔记" });
    expect(prompt).toBeDisabled();

    fireEvent.change(screen.getByLabelText("选择发送给 AI 的笔记范围"), {
      target: { value: "full" },
    });
    expect(prompt).toBeEnabled();
    fireEvent.click(prompt);

    expect(onSend).toHaveBeenCalledWith(
      "请总结笔记",
      expect.objectContaining({ mode: "full", title: "测试笔记", content: "需要保护的笔记内容" })
    );
  });

  it("allows generation to stop before the first response token arrives", () => {
    const onStop = vi.fn();
    const activeChat: AiChat = {
      id: "chat-1",
      title: "测试会话",
      messages: [
        { role: "user", content: "你好", ts: 1 },
        { role: "assistant", content: "", ts: 2 },
      ],
      createdAt: 1,
      updatedAt: 2,
    };

    renderPanel({
      chats: [activeChat],
      activeChat,
      activeChatId: activeChat.id,
      streaming: true,
      onStop,
    });

    fireEvent.click(screen.getByRole("button", { name: "停止生成" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("confirms before deleting a conversation", () => {
    const onDeleteChat = vi.fn();
    const activeChat: AiChat = {
      id: "chat-1",
      title: "测试会话",
      messages: [],
      createdAt: 1,
      updatedAt: 1,
    };

    renderPanel({
      chats: [activeChat],
      activeChat,
      activeChatId: activeChat.id,
      onDeleteChat,
    });

    fireEvent.click(screen.getByRole("button", { name: "删除当前会话" }));
    expect(onDeleteChat).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: "确认删除当前会话" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "删除", exact: true }));
    expect(onDeleteChat).toHaveBeenCalledWith(activeChat.id);
  });

  it("previews an assistant response before applying it to a note", () => {
    const activeChat: AiChat = {
      id: "chat-1",
      title: "测试会话",
      messages: [{ role: "assistant", content: "AI 生成内容", ts: 1 }],
      createdAt: 1,
      updatedAt: 1,
    };
    const preview = {
      mode: "append" as const,
      noteId: "note-1",
      noteTitle: "测试笔记",
      label: "追加到笔记末尾",
      beforeContent: "原内容",
      afterContent: "原内容\n\nAI 生成内容",
      caretStart: 5,
      caretEnd: 12,
    };
    const onApplyNotePreview = vi.fn(() => ({ ok: true, message: "已应用" }));

    renderPanel({
      chats: [activeChat],
      activeChat,
      activeChatId: activeChat.id,
      createNoteApplyPreview: vi.fn(() => preview),
      onApplyNotePreview,
    });

    fireEvent.click(screen.getByRole("button", { name: "追加" }));
    expect(screen.getByRole("alertdialog", { name: "确认应用 AI 回复" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认应用" }));
    expect(onApplyNotePreview).toHaveBeenCalledWith(preview);
  });
});
