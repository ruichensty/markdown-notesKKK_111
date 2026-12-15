type Change = "added" | "removed" | "same";
interface Segment {
  kind: Change;
  lines: string[];
}

export function compareNoteLines(before: string, after: string) {
  const oldLines = before ? before.split(/\r?\n/) : [];
  const newLines = after ? after.split(/\r?\n/) : [];
  let start = 0;
  let a = oldLines.length;
  let b = newLines.length;
  while (start < a && start < b && oldLines[start] === newLines[start]) start++;
  while (a > start && b > start && oldLines[a - 1] === newLines[b - 1]) {
    a--;
    b--;
  }
  const segments: Segment[] = [];
  const push = (kind: Change, line: string) => {
    const last = segments[segments.length - 1];
    if (last?.kind === kind) last.lines.push(line);
    else segments.push({ kind, lines: [line] });
  };
  for (let i = 0; i < start; i++) push("same", oldLines[i]);
  const width = b - start + 1;
  const cells = (a - start + 1) * width;
  const coarse = cells > 2000000 && start !== a && start !== b;
  let i = start;
  let j = start;
  if (!coarse && i < a && j < b) {
    const table = new Uint32Array(cells);
    for (let row = a - 1; row >= start; row--) {
      for (let column = b - 1; column >= start; column--) {
        const pos = (row - start) * width + column - start;
        table[pos] =
          oldLines[row] === newLines[column]
            ? 1 + table[pos + width + 1]
            : Math.max(table[pos + width], table[pos + 1]);
      }
    }
    while (i < a && j < b) {
      const pos = (i - start) * width + j - start;
      if (oldLines[i] === newLines[j]) {
        push("same", oldLines[i++]);
        j++;
      } else if (table[pos + width] >= table[pos + 1]) push("removed", oldLines[i++]);
      else push("added", newLines[j++]);
    }
  }
  while (i < a) push("removed", oldLines[i++]);
  while (j < b) push("added", newLines[j++]);
  for (; i < oldLines.length; i++) push("same", oldLines[i]);
  const count = (kind: Change) =>
    segments.reduce((n, group) => n + (group.kind === kind ? group.lines.length : 0), 0);
  return { segments, added: count("added"), removed: count("removed"), coarse };
}
