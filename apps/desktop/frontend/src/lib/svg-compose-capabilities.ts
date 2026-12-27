import {
  isWorkspaceDocument,
  loadWorkspaceFromLocal,
  localWorkspaceKey,
  saveWorkspaceToLocal,
  type SvgComposeCapabilities,
  type WorkspaceDocument,
  type WorkspaceInput,
} from "@tigawanna/svg-compose/ui";

import { completeDesktopFlush, onDesktopFlush } from "./desktop";
import { saveProjectExport } from "./exports";
import { pickProjectFiles } from "./project-files";
import { getActiveProjectId, getProjectClient } from "./projects/client";
import { subscribeToDocument } from "./projects/live-document";
import { isProjectId, type ProjectId } from "./projects/types";

interface NativeWorkspaceApp {
  WorkspaceID?: () => Promise<string>;
  LoadWorkspace?: () => Promise<WorkspaceDocument | null>;
  SaveWorkspace?: (document: WorkspaceDocument) => Promise<WorkspaceDocument>;
}

interface WorkspaceWindow extends Window {
  go?: {
    main?: {
      App?: NativeWorkspaceApp;
    };
  };
}

const nativeWorkspace = (): NativeWorkspaceApp | undefined =>
  typeof window === "undefined" ? undefined : (window as WorkspaceWindow).go?.main?.App;

async function loadWorkspaceFromHttp(): Promise<WorkspaceDocument | null> {
  const response = await fetch("/api/workspace", { cache: "no-store" });
  if (!response.ok) throw new Error(`Load failed (${response.status})`);
  const body = (await response.json()) as { document?: unknown };
  return isWorkspaceDocument(body.document) ? body.document : null;
}

async function saveWorkspaceToHttp(document: WorkspaceInput): Promise<WorkspaceDocument> {
  const response = await fetch("/api/workspace", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(document),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Save failed (${response.status})`);
  }
  const result = (await response.json()) as { document?: unknown };
  if (!isWorkspaceDocument(result.document)) {
    throw new Error("The server returned an invalid document");
  }
  return result.document;
}

/** Resolve a project id first; the native workspace hash is only a legacy fallback. */
async function resolveWorkspaceId(projectId?: string): Promise<string> {
  if (projectId && isProjectId(projectId)) return projectId;
  const active = getActiveProjectId();
  if (active) return active;
  try {
    return (await nativeWorkspace()?.WorkspaceID?.()) ?? "";
  } catch {
    return "";
  }
}

const asProjectDocument = (
  projectId: ProjectId,
  data: unknown,
  updatedAt: string,
): WorkspaceDocument | null => {
  const document = { ...(data as object), id: projectId, updatedAt };
  return isWorkspaceDocument(document) ? document : null;
};

/** The version of each project's drawing this window last loaded or saved. */
const knownVersions = new Map<ProjectId, string>();

async function loadProjectWorkspace(projectId: ProjectId): Promise<WorkspaceDocument | null> {
  const record = await getProjectClient().getDocument(projectId, "compose");
  if (!record) return null;
  knownVersions.set(projectId, record.updatedAt);
  return asProjectDocument(projectId, record.data, record.updatedAt);
}

async function saveProjectWorkspace(
  document: WorkspaceInput,
  projectId: ProjectId,
): Promise<WorkspaceDocument> {
  // Refused if an agent saved in the meantime; the editor then loads that version.
  const record = await getProjectClient().saveDocument(projectId, "compose", document, {
    base: knownVersions.get(projectId),
  });
  knownVersions.set(projectId, record.updatedAt);
  const saved = asProjectDocument(projectId, record.data, record.updatedAt);
  if (!saved) throw new Error("The projects API returned an invalid document");
  return saved;
}

/**
 * Remove a project's Compose browser backup when its project is deleted.
 */
export function clearComposeWorkspaceBackup(projectId: string): void {
  try {
    localStorage.removeItem(localWorkspaceKey(projectId));
  } catch {
    // Storage may be unavailable; nothing to clean up in that case.
  }
}

/** Stable desktop adapter; browser preview keeps the same-origin HTTP fallback. */
export const svgComposeCapabilities: SvgComposeCapabilities = {
  workspace: {
    id: resolveWorkspaceId,
    load: async (workspaceId) => {
      const id = workspaceId ?? (await resolveWorkspaceId());
      if (isProjectId(id)) return loadProjectWorkspace(id);
      // Legacy migration shim: native binding first, then the global HTTP API.
      const app = nativeWorkspace();
      if (!app?.LoadWorkspace) return loadWorkspaceFromHttp();
      const document = await app.LoadWorkspace();
      return isWorkspaceDocument(document) ? document : null;
    },
    save: async (document, workspaceId) => {
      const id = workspaceId ?? (await resolveWorkspaceId());
      if (isProjectId(id)) return saveProjectWorkspace(document, id);
      // Legacy migration shim; live edits now land in the project document API.
      const app = nativeWorkspace();
      if (!app?.SaveWorkspace) return saveWorkspaceToHttp(document);
      const saved = await app.SaveWorkspace({ ...document, id: "draft", updatedAt: "" });
      if (!isWorkspaceDocument(saved)) {
        throw new Error("The native bridge returned an invalid document");
      }
      return saved;
    },
    subscribe: (workspaceId, onChange) =>
      isProjectId(workspaceId) ? subscribeToDocument(workspaceId, "compose", onChange) : () => {},
  },
  backup: {
    load: loadWorkspaceFromLocal,
    save: saveWorkspaceToLocal,
  },
  lifecycle: {
    flushOnHide: (document, workspaceId) => {
      saveWorkspaceToLocal(document, { workspaceId });
      // Only legacy scopes still flush to the global /api/workspace shim.
      if (!workspaceId || !isProjectId(workspaceId)) {
        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon(
            "/api/workspace",
            new Blob([JSON.stringify(document)], { type: "application/json" }),
          );
        }
      }
    },
    subscribeToFlush: (callback) => onDesktopFlush("workspace", callback),
    acknowledgeFlush: (succeeded, requestId) =>
      completeDesktopFlush("workspace", succeeded, requestId),
  },
  export: {
    save: (name, dataURL, projectId) => {
      const id =
        projectId && isProjectId(projectId) ? projectId : (getActiveProjectId() ?? undefined);
      return saveProjectExport(id, "compose", name, dataURL);
    },
  },
  files: {
    pickSvgFiles: () =>
      pickProjectFiles({ title: "Import SVG from your project", accept: "svg", multiple: true }),
  },
};
