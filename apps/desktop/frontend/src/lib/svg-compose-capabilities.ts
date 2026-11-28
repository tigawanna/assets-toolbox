import {
  isWorkspaceDocument,
  loadWorkspaceFromLocal,
  saveWorkspaceToLocal,
  type SvgComposeCapabilities,
  type WorkspaceDocument,
  type WorkspaceInput,
} from "@tigawanna/svg-compose/ui";

import { completeDesktopFlush, onDesktopFlush } from "./desktop";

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

/** Stable desktop adapter; browser preview keeps the same-origin HTTP fallback. */
export const svgComposeCapabilities: SvgComposeCapabilities = {
  workspace: {
    id: async () => {
      try {
        return (await nativeWorkspace()?.WorkspaceID?.()) ?? "";
      } catch {
        return "";
      }
    },
    load: async () => {
      const app = nativeWorkspace();
      if (!app?.LoadWorkspace) return loadWorkspaceFromHttp();
      const document = await app.LoadWorkspace();
      return isWorkspaceDocument(document) ? document : null;
    },
    save: async (document) => {
      const app = nativeWorkspace();
      if (!app?.SaveWorkspace) return saveWorkspaceToHttp(document);
      const saved = await app.SaveWorkspace({ ...document, id: "draft", updatedAt: "" });
      if (!isWorkspaceDocument(saved)) {
        throw new Error("The native bridge returned an invalid document");
      }
      return saved;
    },
  },
  backup: {
    load: loadWorkspaceFromLocal,
    save: saveWorkspaceToLocal,
  },
  lifecycle: {
    flushOnHide: (document, workspaceId) => {
      saveWorkspaceToLocal(document, { workspaceId });
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(
          "/api/workspace",
          new Blob([JSON.stringify(document)], { type: "application/json" }),
        );
      }
    },
    subscribeToFlush: (callback) => onDesktopFlush("workspace", callback),
    acknowledgeFlush: (succeeded, requestId) =>
      completeDesktopFlush("workspace", succeeded, requestId),
  },
};
