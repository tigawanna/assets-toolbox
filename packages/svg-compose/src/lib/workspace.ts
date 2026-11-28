import type { StageSnapshot, StageViewport } from "../canvas/stage";

const LOCAL_KEY = "svg-compose:workspace:v1";

export type WorkspaceDocument = {
  id: string;
  name: string;
  svg: string;
  viewport: StageViewport;
  updatedAt: string;
};

export type WorkspaceInput = Omit<WorkspaceDocument, "id" | "updatedAt">;

const isViewport = (value: unknown): value is StageViewport => {
  if (!value || typeof value !== "object") return false;
  const viewport = value as Record<string, unknown>;
  return [viewport.zoom, viewport.tx, viewport.ty].every(Number.isFinite);
};

export const isWorkspaceDocument = (value: unknown): value is WorkspaceDocument => {
  if (!value || typeof value !== "object") return false;
  const document = value as Record<string, unknown>;
  return (
    typeof document.svg === "string" &&
    typeof document.name === "string" &&
    typeof document.updatedAt === "string" &&
    isViewport(document.viewport)
  );
};

const localStorageKey = (workspaceId: string) =>
  workspaceId === "" ? LOCAL_KEY : `${LOCAL_KEY}:${workspaceId}`;

/** Load a validated browser backup, optionally namespaced by the host workspace. */
export function loadWorkspaceFromLocal(workspaceId = ""): WorkspaceDocument | null {
  try {
    const raw = localStorage.getItem(localStorageKey(workspaceId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isWorkspaceDocument(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Persist a browser backup without requiring a Node or native host. */
export function saveWorkspaceToLocal(
  document: WorkspaceInput,
  options: { workspaceId?: string; updatedAt?: string } = {},
): WorkspaceDocument | null {
  const saved: WorkspaceDocument = {
    ...document,
    id: "local",
    updatedAt: options.updatedAt ?? new Date().toISOString(),
  };
  try {
    localStorage.setItem(localStorageKey(options.workspaceId ?? ""), JSON.stringify(saved));
    return saved;
  } catch {
    return null;
  }
}

export const newestWorkspace = (
  server: WorkspaceDocument | null,
  local: WorkspaceDocument | null,
): WorkspaceDocument | null => {
  if (!server) return local;
  if (!local) return server;
  return Date.parse(local.updatedAt) > Date.parse(server.updatedAt) ? local : server;
};

export const documentKey = (snapshot: StageSnapshot) =>
  JSON.stringify([
    snapshot.svg,
    snapshot.viewport.zoom,
    snapshot.viewport.tx,
    snapshot.viewport.ty,
  ]);
