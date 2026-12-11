import type { AgentNote } from "./noteAgent";

export interface ReviewEvidence {
  note: AgentNote;
  startLine: number;
  endLine: number;
}
export type ReviewLocateResult = { ok: boolean; message: string };
export interface ReviewEvidenceRequest {
  noteId: string;
  expectedContent: string;
  start: number;
  end: number;
  token: number;
}

export function reviewEvidenceRange(content: string, startLine: number, endLine: number) {
  const lines = content.split("\n");
  if (
    !Number.isSafeInteger(startLine) ||
    !Number.isSafeInteger(endLine) ||
    startLine < 1 ||
    endLine < startLine ||
    endLine > lines.length
  )
    return null;
  let start = 0;
  for (let i = 0; i < startLine - 1; i++) start += lines[i].length + 1;
  let end = start;
  for (let i = startLine - 1; i < endLine - 1; i++) end += lines[i].length + 1;
  end += lines[endLine - 1].replace(/\r$/, "").length;
  const quote = content.slice(start, end);
  return quote.trim() ? { start, end, quote } : null;
}

export function parseReviewEvidence(href: string, note: AgentNote): ReviewEvidence | null {
  const match = /^#review-lines-(\d+)(?:-(\d+))?$/.exec(href);
  if (!match) return null;
  const startLine = Number(match[1]);
  const endLine = Number(match[2] ?? match[1]);
  return reviewEvidenceRange(note.content, startLine, endLine)
    ? { note, startLine, endLine }
    : null;
}

export function resolveReviewEvidence(evidence: ReviewEvidence, currentContent: string) {
  const range = reviewEvidenceRange(evidence.note.content, evidence.startLine, evidence.endLine);
  if (!range) return { ok: false as const, message: "引用行号无效，或该范围没有可定位的正文" };
  if (currentContent === evidence.note.content)
    return { ok: true as const, start: range.start, end: range.end, moved: false };
  if (
    evidence.note.content.indexOf(range.quote) !== range.start ||
    evidence.note.content.indexOf(range.quote, range.start + 1) >= 0
  )
    return {
      ok: false as const,
      message: "笔记已修改，审核快照中的引用原文本身有重复，无法安全重定位；请核对审核快照",
    };
  const first = currentContent.indexOf(range.quote);
  if (first < 0)
    return {
      ok: false as const,
      message: "笔记已修改，引用原文已变化；请核对审核快照，不自动跳转",
    };
  if (currentContent.indexOf(range.quote, first + 1) >= 0)
    return {
      ok: false as const,
      message: "笔记已修改，引用原文出现多处，无法唯一定位；请核对审核快照",
    };
  return { ok: true as const, start: first, end: first + range.quote.length, moved: true };
}

export function scrollReviewSelection(textarea: HTMLTextAreaElement, offset: number) {
  const mirror = document.createElement("div");
  const computed = getComputedStyle(textarea);
  for (const property of [
    "font-family",
    "font-size",
    "font-weight",
    "line-height",
    "letter-spacing",
    "padding",
    "border",
    "box-sizing",
    "tab-size",
    "word-break",
  ])
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    pointerEvents: "none",
    left: "0",
    top: "0",
    width: `${textarea.getBoundingClientRect().width}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  mirror.textContent = textarea.value.slice(0, offset);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(marker);
  document.body.append(mirror);
  try {
    const fallback =
      (textarea.value.slice(0, offset).split("\n").length - 1) *
      (parseFloat(computed.lineHeight) || 20);
    textarea.scrollTop = Math.max(0, (marker.offsetTop || fallback) - textarea.clientHeight / 3);
  } finally {
    mirror.remove();
  }
}

interface CitationNode {
  type: string;
  value?: string;
  url?: string;
  children?: CitationNode[];
}
export function remarkReviewCitations() {
  return (tree: unknown) => {
    const visit = (node: CitationNode) => {
      if (
        ["link", "linkReference", "code", "inlineCode", "image", "imageReference", "html"].includes(
          node.type
        ) ||
        !node.children
      )
        return;
      const children: CitationNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text" || !child.value) {
          visit(child);
          children.push(child);
          continue;
        }
        const text = child.value;
        const pattern =
          /第\s*(\d{1,6})\s*(?:[-—–~～至到]\s*(\d{1,6}))?\s*行|\bL(\d{1,6})(?:\s*[-—–~～至到]\s*L?(\d{1,6}))?(?![\p{L}\p{N}_])/gu;
        let offset = 0;
        for (const match of text.matchAll(pattern)) {
          const position = match.index!;
          const start = match[1] ?? match[3];
          const end = match[2] ?? match[4] ?? start;
          if (position > offset)
            children.push({ type: "text", value: text.slice(offset, position) });
          children.push({
            type: "link",
            url: `#review-lines-${start}-${end}`,
            children: [{ type: "text", value: match[0] }],
          });
          offset = position + match[0].length;
        }
        if (offset < text.length) children.push({ type: "text", value: text.slice(offset) });
      }
      node.children = children;
    };
    visit(tree as CitationNode);
  };
}
