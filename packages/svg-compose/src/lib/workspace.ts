import type { StageSnapshot, StageViewport } from "../canvas/stage";

const LOCAL_KEY = "svg-compose:workspace:v1";
/** Pre-project backup written by older builds; migration source only. */
export const LEGACY_LOCAL_KEY = LOCAL_KEY;
/** Namespace for hosts that have no project or native workspace id. */
export const STANDALONE_WORKSPACE_ID = "standalone";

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

/** Every browser backup lives under a namespace; the bare global key is legacy. */
export const localWorkspaceKey = (workspaceId: string) =>
  `${LOCAL_KEY}:${workspaceId || STANDALONE_WORKSPACE_ID}`;

const readDocument = (key: string): WorkspaceDocument | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isWorkspaceDocument(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * Move the old un-namespaced backup into the first workspace that asks for it.
 * Removing the source key is what keeps a second project from inheriting it.
 */
export function migrateLegacyWorkspaceBackup(workspaceId = ""): WorkspaceDocument | null {
  const legacy = readDocument(LEGACY_LOCAL_KEY);
  if (!legacy) return null;
  const key = localWorkspaceKey(workspaceId);
  try {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(legacy));
    localStorage.removeItem(LEGACY_LOCAL_KEY);
  } catch {
    // Storage may be unavailable; leave the source intact for a later attempt.
  }
  return legacy;
}

/** Load a validated browser backup, optionally namespaced by the host workspace. */
export function loadWorkspaceFromLocal(workspaceId = ""): WorkspaceDocument | null {
  const scoped = readDocument(localWorkspaceKey(workspaceId));
  // Always clear a stale legacy key, even when this project already has data.
  const migrated = migrateLegacyWorkspaceBackup(workspaceId);
  return scoped ?? migrated;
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
    localStorage.setItem(localWorkspaceKey(options.workspaceId ?? ""), JSON.stringify(saved));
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
