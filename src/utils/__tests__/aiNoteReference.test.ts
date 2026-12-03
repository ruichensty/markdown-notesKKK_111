import { describe, expect, it } from "vitest";
import { buildNoteReferenceContext, type AiNoteReference } from "../aiNoteReference";
import { collectHeadings } from "../aiNoteActions";

const note = { id: "note-2", title: "会议记录", content: "# 概要\n公开内容\n## 待办\n完成联调\n# 其他\n其他内容" };
const selection: AiNoteReference = { noteId: note.id, range: "full", sectionStart: null, startLine: 1, endLine: 6 };

describe("specified note context", () => {
  it("references a chosen note with source identity", () => {
    expect(buildNoteReferenceContext(note, selection)).toMatchObject({ noteId: note.id, title: note.title, content: note.content, totalChars: note.content.length });
  });

  it("includes child headings but excludes the next peer section", () => {
    const context = buildNoteReferenceContext(note, { ...selection, range: "section", sectionStart: 0 });
    expect(context.content).toBe("# 概要\n公开内容\n## 待办\n完成联调\n");
    expect(context.content).not.toContain("其他内容");
  });

  it("extracts inclusive one-based lines without including surrounding lines", () => {
    const context = buildNoteReferenceContext(note, { ...selection, range: "lines", startLine: 2, endLine: 2 });
    expect(context.content).toBe("公开内容");
    expect(note.content.slice(context.sourceStart, context.sourceEnd)).toBe(context.content);
    expect(context.label).toContain("第 2–2 行");
  });

  it("keeps original CRLF offsets and accepts a final empty line", () => {
    const source = { ...note, content: "one\r\ntwo\r\n" };
    const context = buildNoteReferenceContext(source, { ...selection, range: "lines", startLine: 2, endLine: 3 });
    expect(context.content).toBe("two\r\n");
    expect(source.content.slice(context.sourceStart, context.sourceEnd)).toBe(context.content);
  });

  it.each([[0, 1], [3, 2], [1, 7], [1.5, 2], [NaN, 2]])("rejects invalid line ranges %s to %s", (startLine, endLine) => {
    expect(() => buildNoteReferenceContext(note, { ...selection, range: "lines", startLine, endLine })).toThrow("有效行范围");
  });

  it("rejects deleted notes and invalid chapter locations", () => {
    expect(() => buildNoteReferenceContext(undefined, selection)).toThrow("不存在");
    expect(() => buildNoteReferenceContext(note, { ...selection, range: "section", sectionStart: 2 })).toThrow("有效章节");
  });

  it("ignores headings inside fenced code and preserves C# heading text", () => {
    expect(collectHeadings("# C#\n```md\n# 示例标题\n```\n## 真正章节 ##\n正文").map(heading => heading.text)).toEqual(["C#", "真正章节"]);
  });

  it("limits only the selected content and marks truncation", () => {
    const context = buildNoteReferenceContext({ ...note, content: `outside\n${"a".repeat(9000)}\nsecret` }, { ...selection, range: "lines", startLine: 2, endLine: 2 });
    expect(context).toMatchObject({ truncated: true, sentChars: 8000, totalChars: 9000 });
    expect(context.content).not.toContain("secret");
    expect(context.content).not.toContain("outside");
  });
});
