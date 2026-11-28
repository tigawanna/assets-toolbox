import type { WorkspaceDocument, WorkspaceInput } from "./workspace";

export type SvgComposeFlush = () => Promise<boolean>;

/** Host-owned persistence and lifecycle operations for one mounted editor. */
export type SvgComposeCapabilities = {
  workspace: {
    id(): Promise<string>;
    load(): Promise<WorkspaceDocument | null>;
    save(document: WorkspaceInput): Promise<WorkspaceDocument>;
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
