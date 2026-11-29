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
};
