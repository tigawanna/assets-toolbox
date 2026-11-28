import { isWorkspaceDocument, type WorkspaceDocument, type WorkspaceInput } from "../lib/workspace";

type NativeWorkspaceApp = {
  WorkspaceID?: () => Promise<string>;
  LoadWorkspace?: () => Promise<WorkspaceDocument | null>;
  SaveWorkspace?: (document: WorkspaceDocument) => Promise<WorkspaceDocument>;
};

type WailsEventCallback = (...data: unknown[]) => void;

type WailsRuntime = {
  EventsOn: (eventName: string, callback: WailsEventCallback) => () => void;
  EventsEmit: (eventName: string, ...data: unknown[]) => void;
};

const FLUSH_REQUEST = "workspace:flush";
const FLUSH_COMPLETE = "workspace:flushed";

const nativeWorkspace = (): NativeWorkspaceApp | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as Window & { go?: { main?: { App?: NativeWorkspaceApp } } }).go?.main?.App;

const desktopRuntime = (): WailsRuntime | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as Window & { runtime?: WailsRuntime }).runtime;

/** Legacy direct-host entry points retained for existing package tests/consumers. */
export async function loadWorkspaceFromServer(): Promise<WorkspaceDocument | null> {
  const native = nativeWorkspace();
  if (native?.LoadWorkspace) {
    const document = await native.LoadWorkspace();
    return isWorkspaceDocument(document) ? document : null;
  }

  const response = await fetch("/api/workspace", { cache: "no-store" });
  if (!response.ok) throw new Error(`Load failed (${response.status})`);
  const body = (await response.json()) as { document?: unknown };
  return isWorkspaceDocument(body.document) ? body.document : null;
}

export async function saveWorkspaceToServer(document: WorkspaceInput): Promise<WorkspaceDocument> {
  const native = nativeWorkspace();
  if (native?.SaveWorkspace) {
    const saved = await native.SaveWorkspace({ ...document, id: "draft", updatedAt: "" });
    if (!isWorkspaceDocument(saved))
      throw new Error("The native bridge returned an invalid document");
    return saved;
  }

  const response = await fetch("/api/workspace", {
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

export async function getWorkspaceId(): Promise<string> {
  if (typeof window === "undefined") return "";
  const app = nativeWorkspace();
  if (!app?.WorkspaceID) return "";
  try {
    return await app.WorkspaceID();
  } catch {
    return "";
  }
}

export const onDesktopFlush = (callback: WailsEventCallback): (() => void) | undefined =>
  desktopRuntime()?.EventsOn(FLUSH_REQUEST, callback);

export const completeDesktopFlush = (succeeded = true, requestId?: unknown): void => {
  desktopRuntime()?.EventsEmit(FLUSH_COMPLETE, succeeded, requestId);
};
