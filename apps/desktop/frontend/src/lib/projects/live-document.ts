import { onDocumentChanged, setDocumentWatched } from "../desktop";
import type { ProjectId, ToolId } from "./types";

/** Same content, whatever the key order. `undefined` counts as missing. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (!sameData(left[key], right[key])) return false;
  }
  return true;
}

/**
 * Combine unsaved edits with a newer saved version: fields edited here since
 * `base` keep the local value, everything else takes the saved one.
 */
export function mergeOutsideEdit<T>(base: T, mine: T, theirs: T): T {
  if (!isFields(base) || !isFields(mine) || !isFields(theirs)) return theirs;
  const merged: Record<string, unknown> = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (!sameData(base[key], mine[key])) merged[key] = mine[key];
  }
  return merged as T;
}

function isFields(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Calls `onChange` when something other than this page writes the page's
 * document, such as an agent using the MCP server. Go watches the file while
 * at least one subscriber is open, and treats the page as "on screen".
 */
export function subscribeToDocument(
  projectId: ProjectId,
  page: ToolId,
  onChange: () => void,
): () => void {
  const stopListening = onDocumentChanged((change) => {
    const edit = change as { projectId?: string; page?: string } | undefined;
    if (edit?.projectId === projectId && edit.page === page) onChange();
  });
  if (!stopListening) return () => {}; // browser preview
  setDocumentWatched(projectId, page, true);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    stopListening();
    setDocumentWatched(projectId, page, false);
  };
}
