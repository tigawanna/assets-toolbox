import type { WorkspaceDocument, WorkspaceInput } from "./workspace";

export type SvgComposeFlush = () => Promise<boolean>;

/** Host-owned persistence and lifecycle operations for one mounted editor. */
export type SvgComposeCapabilities = {
  workspace: {
    /**
     * Resolve the workspace id used for both the host document and the browser
     * backup. Project-aware hosts use the `projectId` supplied by the editor;
     * standalone hosts can ignore it and return their own stable id.
     */
    id(projectId?: string): Promise<string>;
    /** Load a document by the resolved workspace id (optional for legacy hosts). */
    load(workspaceId?: string): Promise<WorkspaceDocument | null>;
    /** Save a document under the resolved workspace id (optional for legacy hosts). */
    save(document: WorkspaceInput, workspaceId?: string): Promise<WorkspaceDocument>;
    /**
     * Report saves made outside this editor, such as by an agent. The editor
     * then loads the document again and keeps the previous drawing in undo.
     */
    subscribe?(workspaceId: string, onChange: () => void): () => void;
  };
  backup: {
    load(workspaceId?: string): WorkspaceDocument | null;
    save(
      document: WorkspaceInput,
      options?: { workspaceId?: string; updatedAt?: string },
    ): WorkspaceDocument | null;
  };
  lifecycle: {
    flushOnHide?(document: WorkspaceInput, workspaceId?: string): void;
    subscribeToFlush?(callback: (requestId?: unknown) => void): (() => void) | undefined;
    acknowledgeFlush?(succeeded: boolean, requestId?: unknown): void;
  };
  /** Hosts that persist exports themselves (e.g. the desktop app) can replace browser downloads. */
  export?: {
    /** A null result means the host cannot persist exports; use a browser download. */
    save(name: string, dataURL: string, projectId?: string): Promise<string | null>;
  };
  /** Optional in-app browser for SVGs in the project folder or standard picture folders. */
  files?: {
    pickSvgFiles?(): Promise<File[] | null>;
  };
  /** Optional AI generator owned by the host (the editor only links to it). */
  ai?: {
    /** Leave the editor and open the host's generator. */
    open(): void;
    /**
     * Files the generator handed back for this project. The editor imports them
     * once its saved work is restored; each call empties the queue.
     */
    takePendingImports?(projectId?: string): File[];
  };
};
