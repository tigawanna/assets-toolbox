import { useSyncExternalStore } from "react";

import { onAgentEdit } from "./desktop";
import { isProjectId, isToolId, type ToolId } from "./projects/types";
import { loadGlobalSettings, scheduleSettingsSync, SETTINGS_APPLIED_EVENT } from "./settings";
import { wailsBridgeReady } from "./v3-bridge";

/**
 * "Follow agent": when an agent starts editing over MCP, the window opens the
 * page it is editing first, so the edit happens on screen. On unless turned
 * off. Go reads the setting from settings.json and does the waiting; see
 * internal/app/follow.go.
 */
export const FOLLOW_AGENT_KEY = "assets-toolbox-follow-agent";
const CHANGED = "assets-toolbox:follow-agent";

export function isFollowingAgent(): boolean {
  try {
    return localStorage.getItem(FOLLOW_AGENT_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setFollowingAgent(on: boolean): void {
  try {
    localStorage.setItem(FOLLOW_AGENT_KEY, String(on));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
  scheduleSettingsSync();
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  window.addEventListener(SETTINGS_APPLIED_EVENT, listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener(SETTINGS_APPLIED_EVENT, listener);
  };
}

export function useFollowingAgent(): boolean {
  return useSyncExternalStore(subscribe, isFollowingAgent);
}

/**
 * Show what settings.json says, since that is what Go acts on. Settings can only
 * be read once the bridge is up; the general load in main.tsx may run too early.
 */
export async function loadFollowingAgent(): Promise<void> {
  if (!(await wailsBridgeReady)) return;
  const saved = (await loadGlobalSettings())?.[FOLLOW_AGENT_KEY];
  if (typeof saved !== "boolean" || saved === isFollowingAgent()) return;
  try {
    localStorage.setItem(FOLLOW_AGENT_KEY, String(saved));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

type OpenPage = (path: string, page: ToolId) => void;
let openPage: OpenPage | null = null;

/** Shows a page the live MCP server is about to edit. False when no window can. */
export function openPageForAgent(projectId: string, page: ToolId): boolean {
  openPage?.(`/projects/${projectId}/${page}`, page);
  return openPage !== null;
}

/** Calls `open` with the path of each tool page an agent is about to edit. */
export function openPagesForAgent(open: OpenPage): () => void {
  openPage = open;
  let stopped = false;
  let stopListening: (() => void) | undefined;
  void wailsBridgeReady.then(() => {
    if (stopped) return;
    stopListening = onAgentEdit((edit) => {
      const { projectId, page } = (edit ?? {}) as { projectId?: unknown; page?: unknown };
      if (typeof projectId !== "string" || !isProjectId(projectId)) return;
      if (typeof page !== "string" || !isToolId(page)) return;
      open(`/projects/${projectId}/${page}`, page);
    });
  });
  return () => {
    stopped = true;
    if (openPage === open) openPage = null;
    stopListening?.();
  };
}
