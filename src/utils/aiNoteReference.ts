import type { AiNoteContext } from "@types";
import type { AgentNote } from "./noteAgent";
import {
  AI_NOTE_CONTEXT_MAX_CHARS,
  collectHeadings,
  getMarkdownSectionRange,
} from "./aiNoteActions";

export interface AiNoteReference {
  noteId: string;
  range: "full" | "section" | "lines";
  sectionStart: number | null;
  startLine: number;
  endLine: number;
}

export function buildNoteReferenceContext(
  note: AgentNote | undefined,
  reference: AiNoteReference
): AiNoteContext {
  if (!note || note.id !== reference.noteId)
    throw new Error("所选笔记不存在或已被删除，请重新选择");
  let start = 0;
  let end = note.content.length;
  let label = "全文";
  if (reference.range === "section") {
    const heading = collectHeadings(note.content).find(
      heading => heading.index === reference.sectionStart
    );
    if (!heading) throw new Error("请选择有效章节；笔记有更新时请重新选择");
    const section = getMarkdownSectionRange(note.content, heading.index);
    start = section.start;
    end = section.end;
    label = section.label;
  } else if (reference.range === "lines") {
    const lines = note.content.split("\n");
    const { startLine, endLine } = reference;
    if (
      !Number.isInteger(startLine) ||
      !Number.isInteger(endLine) ||
      startLine < 1 ||
      endLine < startLine ||
      endLine > lines.length
    )
      throw new Error(`请输入有效行范围：1–${lines.length}，结束行不能小于起始行`);
    start = lines.slice(0, startLine - 1).reduce((size, line) => size + line.length + 1, 0);
    end = start + lines.slice(startLine - 1, endLine).join("\n").length;
    label = `第 ${startLine}–${endLine} 行`;
  }
  const source = note.content.slice(start, end);
  const truncated = source.length > AI_NOTE_CONTEXT_MAX_CHARS;
  return {
    noteId: note.id,
    title: note.title,
    mode:
      reference.range === "full" ? "full" : reference.range === "section" ? "section" : "selection",
    label: `「${note.title || "未命名笔记"}」· ${label}`,
    sourceStart: start,
    sourceEnd: end,
    content: truncated
      ? `${source.slice(0, AI_NOTE_CONTEXT_MAX_CHARS)}\n…（内容过长已截断）`
      : source,
    totalChars: source.length,
    sentChars: Math.min(source.length, AI_NOTE_CONTEXT_MAX_CHARS),
    truncated,
  };
}
