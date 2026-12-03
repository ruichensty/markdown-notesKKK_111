import { useCallback, useRef, useState } from "react";
import type { AiChatConfig } from "./useAiChat";
import type { AiNoteContext } from "@types";
import {
  runNoteAgent,
  type AgentChange,
  type AgentStep,
  type NoteAgentHost,
} from "@utils/noteAgent";

export interface NoteAgentPanelState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  steps: AgentStep[];
  pendingChange: AgentChange | null;
  decide: (approved: boolean) => void;
}

export function useNoteAgent(config: AiChatConfig, host: NoteAgentHost) {
  const [enabled, setEnabled] = useState(false);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [pendingChange, setPendingChange] = useState<AgentChange | null>(null);
  const decisionRef = useRef<((approved: boolean) => void) | null>(null);

  const decide = useCallback((approved: boolean) => decisionRef.current?.(approved), []);
  const run = async (
    messages: { role: string; content: string }[],
    signal: AbortSignal,
    onDelta: (text: string) => void,
    noteContext?: AiNoteContext | null
  ) => {
    setSteps([]);
    try {
      const result = await runNoteAgent({
        config,
        messages,
        host: noteContext
          ? {
              readOnly: true,
              getNotes: () => [
                {
                  id: noteContext.noteId ?? "referenced-note",
                  title: noteContext.title,
                  content: noteContext.content,
                },
              ],
              getCurrentNote: () => ({
                id: noteContext.noteId ?? "referenced-note",
                title: noteContext.title,
              }),
              applyChange: async () => {
                throw new Error("指定范围分析仅允许读取所选内容");
              },
            }
          : host,
        signal,
        onStep: (step, index) =>
          setSteps(current => {
            const next = [...current];
            next[index] = step;
            return next;
          }),
        confirm: (change, signal) =>
          new Promise<boolean>((resolve, reject) => {
            signal.throwIfAborted();
            const abort = () => {
              cleanup();
              reject(new DOMException("已停止", "AbortError"));
            };
            const cleanup = () => {
              signal.removeEventListener("abort", abort);
              decisionRef.current = null;
              setPendingChange(null);
            };
            decisionRef.current = approved => {
              cleanup();
              resolve(approved);
            };
            signal.addEventListener("abort", abort, { once: true });
            setPendingChange(change);
          }),
      });
      signal.throwIfAborted();
      onDelta(result);
    } finally {
      setSteps(current =>
        current.map(step =>
          step.status === "running"
            ? { ...step, status: "error", detail: signal.aborted ? "已停止" : "执行中断" }
            : step
        )
      );
    }
  };

  return { enabled, setEnabled, steps, pendingChange, decide, run };
}
