import { useSyncExternalStore } from "react";

/**
 * Editor-style tabs for the desktop shell.
 *
 * A tab is a location (pathname + search). Opening a location that already has
 * a tab activates that tab instead of adding a second one, so tabs behave like
 * open files in an editor. Tabs from different projects live side by side: the
 * project is part of the path, so jumping to a tab also switches the project.
 *
 * Pinned tabs always sit at the front and survive "Close others" and "Close
 * all". State is kept in localStorage so tabs come back on the next launch.
 */

export interface ShellTab {
  id: string;
  /** Pathname plus search string, e.g. "/projects/p_x/compose?returnTo=y". */
  path: string;
  pinned: boolean;
}

export interface TabsState {
  tabs: ShellTab[];
  activeId: string | null;
  /** Recently closed paths, newest last, for "Reopen closed tab". */
  closed: string[];
}

export const TABS_STORAGE_KEY = "assets-toolbox-tabs";
const MAX_CLOSED = 20;

export const emptyTabsState: TabsState = { tabs: [], activeId: null, closed: [] };

/** Two locations share a tab when their pathnames match; search is ignored. */
export function tabKey(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? "/";
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname || "/";
}

let idCounter = 0;
function newTabId(): string {
  idCounter += 1;
  return `t${Date.now().toString(36)}${idCounter.toString(36)}`;
}

function pinnedCount(tabs: ShellTab[]): number {
  return tabs.filter((tab) => tab.pinned).length;
}

export function activeTab(state: TabsState): ShellTab | undefined {
  return state.tabs.find((tab) => tab.id === state.activeId);
}

export function findTabByPath(state: TabsState, path: string): ShellTab | undefined {
  const key = tabKey(path);
  return state.tabs.find((tab) => tabKey(tab.path) === key);
}

/** Activates the tab for `path`, adding it after the active tab when missing. */
export function openPath(state: TabsState, path: string): TabsState {
  const existing = findTabByPath(state, path);
  if (existing) {
    if (existing.path === path && state.activeId === existing.id) return state;
    return {
      ...state,
      activeId: existing.id,
      tabs: state.tabs.map((tab) => (tab.id === existing.id ? { ...tab, path } : tab)),
    };
  }
  const tab: ShellTab = { id: newTabId(), path, pinned: false };
  const activeIndex = state.tabs.findIndex((item) => item.id === state.activeId);
  const insertAt = Math.max(activeIndex + 1, pinnedCount(state.tabs));
  const tabs = [...state.tabs];
  tabs.splice(insertAt, 0, tab);
  return { ...state, tabs, activeId: tab.id };
}

function rememberClosed(closed: string[], paths: string[]): string[] {
  return [...closed, ...paths].slice(-MAX_CLOSED);
}

/** Picks the tab to show after the active one closes: right neighbour, else left. */
function neighbourAfterClose(tabs: ShellTab[], remaining: ShellTab[], closedId: string) {
  const index = tabs.findIndex((tab) => tab.id === closedId);
  const keep = new Set(remaining.map((tab) => tab.id));
  for (let i = index + 1; i < tabs.length; i += 1) {
    if (keep.has(tabs[i]!.id)) return tabs[i]!.id;
  }
  for (let i = index - 1; i >= 0; i -= 1) {
    if (keep.has(tabs[i]!.id)) return tabs[i]!.id;
  }
  return null;
}

function closeWhere(state: TabsState, shouldClose: (tab: ShellTab, index: number) => boolean) {
  const removed = state.tabs.filter(shouldClose);
  if (removed.length === 0) return state;
  const remaining = state.tabs.filter((tab, index) => !shouldClose(tab, index));
  let activeId = state.activeId;
  if (activeId && !remaining.some((tab) => tab.id === activeId)) {
    activeId = neighbourAfterClose(state.tabs, remaining, activeId);
  }
  return {
    tabs: remaining,
    activeId,
    closed: rememberClosed(
      state.closed,
      removed.map((tab) => tab.path),
    ),
  };
}

/** Closes one tab, pinned or not. */
export function closeTab(state: TabsState, id: string): TabsState {
  return closeWhere(state, (tab) => tab.id === id);
}

/** Closes every unpinned tab except `id`. */
export function closeOtherTabs(state: TabsState, id: string): TabsState {
  const next = closeWhere(state, (tab) => !tab.pinned && tab.id !== id);
  return state.tabs.some((tab) => tab.id === id) ? { ...next, activeId: id } : next;
}

/** Closes unpinned tabs to the right of `id`. */
export function closeTabsToRight(state: TabsState, id: string): TabsState {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return state;
  return closeWhere(state, (tab, i) => i > index && !tab.pinned);
}

/** Closes every unpinned tab. */
export function closeAllTabs(state: TabsState): TabsState {
  return closeWhere(state, (tab) => !tab.pinned);
}

/** Pins to the end of the pinned group, or unpins to the start of the rest. */
export function togglePin(state: TabsState, id: string): TabsState {
  const tab = state.tabs.find((item) => item.id === id);
  if (!tab) return state;
  const rest = state.tabs.filter((item) => item.id !== id);
  const updated = { ...tab, pinned: !tab.pinned };
  const at = pinnedCount(rest);
  rest.splice(at, 0, updated);
  return { ...state, tabs: rest };
}

/** Moves a tab to `toIndex`, keeping it inside its pinned or unpinned group. */
export function moveTab(state: TabsState, id: string, toIndex: number): TabsState {
  const from = state.tabs.findIndex((tab) => tab.id === id);
  if (from < 0) return state;
  const tab = state.tabs[from]!;
  const rest = state.tabs.filter((item) => item.id !== id);
  const pins = pinnedCount(rest);
  const min = tab.pinned ? 0 : pins;
  const max = tab.pinned ? pins : rest.length;
  const target = Math.min(Math.max(toIndex, min), max);
  if (target === from) return state;
  rest.splice(target, 0, tab);
  return { ...state, tabs: rest };
}

/** The tab `offset` steps from the active one, wrapping around. */
export function cycleTab(state: TabsState, offset: number): ShellTab | undefined {
  if (state.tabs.length === 0) return undefined;
  const index = state.tabs.findIndex((tab) => tab.id === state.activeId);
  const length = state.tabs.length;
  return state.tabs[((((index < 0 ? 0 : index) + offset) % length) + length) % length];
}

/** Takes the newest closed path that has no open tab, for "Reopen closed tab". */
export function popClosed(state: TabsState): { state: TabsState; path: string | null } {
  const closed = [...state.closed];
  while (closed.length > 0) {
    const path = closed.pop()!;
    if (!findTabByPath(state, path)) return { state: { ...state, closed }, path };
  }
  return { state: { ...state, closed }, path: null };
}

function isTab(value: unknown): value is ShellTab {
  if (!value || typeof value !== "object") return false;
  const tab = value as Record<string, unknown>;
  return (
    typeof tab.id === "string" &&
    typeof tab.path === "string" &&
    tab.path.startsWith("/") &&
    typeof tab.pinned === "boolean"
  );
}

/** Parses stored state defensively; anything malformed falls back to empty. */
export function parseTabsState(raw: string | null): TabsState {
  if (!raw) return emptyTabsState;
  try {
    const value = JSON.parse(raw) as Partial<TabsState>;
    const seen = new Set<string>();
    const tabs = (Array.isArray(value.tabs) ? value.tabs : []).filter((tab): tab is ShellTab => {
      if (!isTab(tab) || seen.has(tabKey(tab.path))) return false;
      seen.add(tabKey(tab.path));
      return true;
    });
    // Pinned tabs first, whatever order was stored.
    tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    const activeId = tabs.some((tab) => tab.id === value.activeId)
      ? (value.activeId as string)
      : (tabs[0]?.id ?? null);
    const closed = (Array.isArray(value.closed) ? value.closed : [])
      .filter((path): path is string => typeof path === "string" && path.startsWith("/"))
      .slice(-MAX_CLOSED);
    return { tabs, activeId, closed };
  } catch {
    return emptyTabsState;
  }
}

function readStored(): TabsState {
  try {
    return parseTabsState(localStorage.getItem(TABS_STORAGE_KEY));
  } catch {
    return emptyTabsState;
  }
}

let state: TabsState = typeof localStorage === "undefined" ? emptyTabsState : readStored();
const listeners = new Set<() => void>();

export function getTabsState(): TabsState {
  return state;
}

export function updateTabs(next: TabsState | ((current: TabsState) => TabsState)): TabsState {
  const value = typeof next === "function" ? next(state) : next;
  if (value === state) return state;
  state = value;
  try {
    localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Tabs still work for this session when storage is unavailable.
  }
  for (const listener of listeners) listener();
  return state;
}

/** Test-only: reset the in-memory store. */
export function resetTabsStore(value: TabsState = emptyTabsState): void {
  state = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTabsState(): TabsState {
  return useSyncExternalStore(subscribe, getTabsState, getTabsState);
}
