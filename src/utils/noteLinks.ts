import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { Note } from "@types";

interface MarkdownNode {
  type: string;
  children?: MarkdownNode[];
  value?: string;
  url?: string;
}

export const NOTE_LINK_PREFIX = "#markdown-note=";
const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
const linksByNote = new WeakMap<Note, Set<string>>();

function transformLinks(node: MarkdownNode, titles?: Set<string>) {
  if (
    !node.children ||
    [
      "link",
      "linkReference",
      "image",
      "imageReference",
      "code",
      "inlineCode",
      "html",
      "math",
      "inlineMath",
    ].includes(node.type)
  )
    return;
  const children: MarkdownNode[] = [];
  for (const child of node.children) {
    if (child.type !== "text" || !child.value?.includes("[[")) {
      transformLinks(child, titles);
      children.push(child);
      continue;
    }
    const text = child.value;
    let offset = 0;
    for (const match of text.matchAll(/\[\[([^[\]\r\n]+)\]\]/g)) {
      const title = match[1].trim();
      if (!title) continue;
      titles?.add(title);
      const index = match.index!;
      if (index > offset) children.push({ type: "text", value: text.slice(offset, index) });
      children.push({
        type: "link",
        url: NOTE_LINK_PREFIX + encodeURIComponent(title),
        children: [{ type: "text", value: title }],
      });
      offset = index + match[0].length;
    }
    if (offset < text.length) children.push({ type: "text", value: text.slice(offset) });
  }
  node.children = children;
}

export function remarkNoteLinks() {
  return (tree: unknown) => transformLinks(tree as MarkdownNode);
}

function referencesOf(note: Note) {
  const cached = linksByNote.get(note);
  if (cached) return cached;
  const titles = new Set<string>();
  if (note.content.includes("[[")) transformLinks(parser.parse(note.content), titles);
  linksByNote.set(note, titles);
  return titles;
}

export function noteLinkIndex(notes: Note[], current: Note) {
  const targets = new Map<string, Note | null>();
  for (const note of notes) {
    const title = note.title.trim();
    if (!title || note.deletedAt) continue;
    targets.set(title, targets.has(title) ? null : note);
  }
  const title = current.title.trim();
  const backlinks =
    targets.get(title)?.id === current.id
      ? notes.filter(
          note => !note.deletedAt && note.id !== current.id && referencesOf(note).has(title)
        )
      : [];
  return { targets, backlinks };
}
