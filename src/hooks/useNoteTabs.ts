import { useMemo, useState } from "react";
import type { Note } from "@types";

export function useNoteTabs(notes: Note[], activeId: string | null) {
  const [ids, setIds] = useState<string[]>([]);
  const byId = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes]);
  const available = ids.filter(id => byId.has(id));
  if (activeId && byId.has(activeId) && !available.includes(activeId)) available.push(activeId);
  if (ids.length !== available.length || ids.some((id, i) => id !== available[i])) {
    setIds(available);
  }
  const close = (id: string) => {
    const index = available.indexOf(id);
    if (index < 0) return activeId;
    const next = available.filter(item => item !== id);
    setIds(next);
    return id === activeId ? (next[index] ?? next[index - 1] ?? null) : activeId;
  };
  return { tabs: available.map(id => byId.get(id)!), close };
}
