import { pickWebFiles } from "./file-picker";
import type { SvgComposeCapabilities } from "../lib/capabilities";
import {
  isWorkspaceDocument,
  loadWorkspaceFromLocal,
  saveWorkspaceToLocal,
  type WorkspaceDocument,
  type WorkspaceInput,
} from "../lib/workspace";

const WORKSPACE_PATH = "/api/workspace";

async function loadWorkspaceFromNode(): Promise<WorkspaceDocument | null> {
  const response = await fetch(WORKSPACE_PATH, { cache: "no-store" });
  if (!response.ok) throw new Error(`Load failed (${response.status})`);
  const body = (await response.json()) as { document?: unknown };
  return isWorkspaceDocument(body.document) ? body.document : null;
}

async function saveWorkspaceToNode(document: WorkspaceInput): Promise<WorkspaceDocument> {
  const response = await fetch(WORKSPACE_PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(document),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Save failed (${response.status})`);
  }
  const body = (await response.json()) as { document?: unknown };
  if (!isWorkspaceDocument(body.document)) {
    throw new Error("The server returned an invalid document");
  }
  return body.document;
}

/** Stable standalone adapter; this module is deliberately outside the UI entry graph. */
export const nodeCapabilities: SvgComposeCapabilities = {
  workspace: {
    id: async () => "",
    load: loadWorkspaceFromNode,
    save: saveWorkspaceToNode,
  },
  backup: {
    load: loadWorkspaceFromLocal,
    save: saveWorkspaceToLocal,
  },
  lifecycle: {
    flushOnHide: (document) => {
      saveWorkspaceToLocal(document);
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(
          WORKSPACE_PATH,
          new Blob([JSON.stringify(document)], { type: "application/json" }),
        );
      }
    },
  },
  files: {
    pickSvgFiles: () => pickWebFiles({ accept: "svg" }),
  },
};
