import { useSyncExternalStore } from "react";

/**
 * What an agent connected to this window is doing, for the status bar. MCP has
 * no "I am done" signal, so an agent says so with studio_finish, and a quiet
 * agent is shown as paused rather than as finished.
 */
export interface AgentActivity {
  phase: "none" | "working" | "paused" | "done";
  /** The current step, or the agent's closing sentence. */
  detail: string;
  edits: number;
}

const QUIET_MS = 20_000;
const NONE: AgentActivity = { phase: "none", detail: "", edits: 0 };

let current = NONE;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: AgentActivity): void {
  current = next;
  for (const listener of listeners) listener();
}

export function noteAgentStep(detail: string, isEdit: boolean): void {
  // The first step after finishing starts a new count.
  const edits = current.phase === "done" ? 0 : current.edits;
  set({ phase: "working", detail, edits: edits + (isEdit ? 1 : 0) });
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => set({ ...current, phase: "paused" }), QUIET_MS);
}

export function noteAgentDone(summary: string): void {
  clearTimeout(quietTimer);
  set({ ...current, phase: "done", detail: summary });
}

export function getAgentActivity(): AgentActivity {
  return current;
}

export function useAgentActivity(): AgentActivity {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, getAgentActivity);
}
