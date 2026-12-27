import type { EventRow, StudioSnapshot } from "@tigawanna/screenshot-studio/core";

// Native Studio state lives in <project>/.assets-toolbox/studio.sqlite. The
// Go store appends event rows, keeps a materialized state snapshot and compacts
// old full snapshots; the editor still works with a normal StudioSnapshot.

export interface StudioStoreState {
  state: StudioSnapshot | null;
  db: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  // Keeps the board's own saves from coming back to it as outside changes
  // (StudioEditorHeader in internal/projects/studio_watch.go).
  headers.set("X-Studio-Editor", "1");
  const response = await fetch(path, { ...init, headers });
  const body = await response.text();
  if (!response.ok) {
    let message = `Studio store error (${response.status})`;
    try {
      const parsed = JSON.parse(body) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      // Keep the status message.
    }
    throw new Error(message);
  }
  return body ? (JSON.parse(body) as T) : ({} as T);
}

function path(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/studio`;
}

export async function loadStudioStore(projectId: string): Promise<StudioStoreState> {
  return request<StudioStoreState>(path(projectId));
}

export async function appendStudioEvents(
  projectId: string,
  events: EventRow[],
  snapshot: StudioSnapshot,
): Promise<{ latestSeq: number; compacted: boolean }> {
  return request<{ latestSeq: number; compacted: boolean }>(path(projectId), {
    method: "POST",
    body: JSON.stringify({ events, state: snapshot }),
  });
}

export async function replaceStudioState(
  projectId: string,
  snapshot: StudioSnapshot,
  truncateAfter?: number,
): Promise<void> {
  await request(path(projectId) + "/state", {
    method: "PUT",
    body: JSON.stringify({ state: snapshot, truncateAfter }),
  });
}

export async function compactStudio(projectId: string): Promise<{ compacted: boolean }> {
  return request<{ compacted: boolean }>(path(projectId) + "/compact", { method: "POST" });
}
