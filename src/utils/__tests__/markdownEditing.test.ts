import { describe, expect, it } from "vitest";
import { noteLinkIndex } from "../noteLinks";
import { compareNoteLines } from "../versionDiff";

const note = (id: string, title: string, content = "") => ({ id, title, content, createdAt: 1, updatedAt: 2 });

describe("Markdown note links", () => {
  it("only counts real references, once per source note", () => {
    const target = note("a", "项目复盘", "[[项目复盘]]");
    const source = note("b", "周报", "见 [[项目复盘]] 和 [[ 项目复盘 ]]");
    const code = note("c", "示例", "`[[项目复盘]]`\n\n~~~md\n[[项目复盘]]\n~~~\n\n[链接 [[项目复盘]]](https://example.org)");
    const trashed = { ...source, id: "d", deletedAt: 4 };
    expect(noteLinkIndex([target, source, code, trashed], target).backlinks).toEqual([source]);
    expect(noteLinkIndex([target, {...source, content: ""}], target).backlinks).toEqual([]);
  });
  it("does not send a reference to an arbitrary same-title note", () => {
    const a = note("a", "周报");
    const b = note("b", " 周报 ");
    const index = noteLinkIndex([a,b,note("c","计划","[[周报]]")],a);
    expect(index.targets.get("周报")).toBeNull();
    expect(index.backlinks).toEqual([]);
  });
});

describe("version differences", () => {
  it("keeps unchanged context between line edits and includes empty lines", () => {
    const diff=compareNoteLines("开头\r\n旧\r\n保留\r\n结束", "开头\n新\n保留\n\n结束");
    expect(diff.added).toBe(2);
    expect(diff.removed).toBe(1);
    expect(diff.segments.filter(s=>s.kind==="same").flatMap(s=>s.lines)).toEqual(["开头","保留","结束"]);
  });
  it("shows insertions and deletions against empty notes", () => {
    expect(compareNoteLines("", "第一行")).toMatchObject({added:1,removed:0});
    expect(compareNoteLines("第一行", "")).toMatchObject({added:0,removed:1});
  });
  it("bounds work for large replacements and retains the entire text", () => {
    const before = "前言\n" + "旧段\n".repeat(2000) + "尾声";
    const after = "前言\n" + "新段\n".repeat(2000) + "尾声";
    const {segments,coarse}=compareNoteLines(before,after);
    expect(coarse).toBe(true);
    expect(segments.filter(s=>s.kind!=="added").flatMap(s=>s.lines).join("\n")).toBe(before);
    expect(segments.filter(s=>s.kind!=="removed").flatMap(s=>s.lines).join("\n")).toBe(after);
  });
});
