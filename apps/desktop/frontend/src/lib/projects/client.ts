import { createBrowserProjectClient } from "./browser-client";
import { createNativeProjectClient } from "./native-client";
import type {
  AssetId,
  AssetMoveRequest,
  AssetRecord,
  ModuleRecord,
  ProjectDiscovery,
  ProjectId,
  ProjectManifest,
  ProjectSummary,
  ToolId,
} from "./types";
import { isProjectId } from "./types";

/** Lets the store tell a page's own saves from anyone else's. */
export interface SaveDocumentOptions {
  /** The page doing the saving. */
  page?: ToolId;
  /** `updatedAt` of the version the edit started from; see DocumentConflictError. */
  base?: string;
}

/** The document was changed by someone else since `base`. Load it and merge. */
export class DocumentConflictError extends Error {}

export interface AddAssetInput {
  name: string;
  mime: string;
  base64: string;
  kind?: AssetRecord["kind"];
  origin?: AssetRecord["origin"];
  tags?: string[];
  /** Overwrite the asset with the same name and origin tool instead of adding one. */
  replace?: boolean;
  width?: number;
  height?: number;
}

export interface ProjectClient {
  listProjects(): Promise<ProjectSummary[]>;
  openProject(id: ProjectId): Promise<void>;
  /** Read-only check of a user-chosen folder, before opening or creating. */
  discoverProject(path: string): Promise<ProjectDiscovery>;
  /** Adopt or create a toolbox inside a user-chosen project folder. */
  openProjectPath(path: string, create: boolean): Promise<ProjectSummary>;
  /** Move an app-managed project's data into a user-chosen project folder. */
  moveProjectToFolder(id: ProjectId, path: string): Promise<ProjectSummary>;
  createProject(name: string): Promise<ProjectSummary>;
  getProject(id: ProjectId): Promise<ProjectManifest | null>;
  renameProject(id: ProjectId, name: string): Promise<ProjectSummary>;
  deleteProject(id: ProjectId): Promise<void>;
  getDocument<T>(projectId: ProjectId, tool: ToolId): Promise<ModuleRecord<T> | null>;
  saveDocument<T>(
    projectId: ProjectId,
    tool: ToolId,
    data: T,
    options?: SaveDocumentOptions,
  ): Promise<ModuleRecord<T>>;
  listAssets(projectId: ProjectId): Promise<AssetRecord[]>;
  addAsset(projectId: ProjectId, input: AddAssetInput): Promise<AssetRecord>;
  getAssetBlob(projectId: ProjectId, assetId: AssetId): Promise<string>;
  deleteAsset(projectId: ProjectId, assetId: AssetId): Promise<void>;
  moveAssets(projectId: ProjectId, request: AssetMoveRequest): Promise<AssetRecord[]>;
}

const ACTIVE_KEY = "assets-toolbox-project";

export function getActiveProjectId(): ProjectId | null {
  try {
    const value = localStorage.getItem(ACTIVE_KEY);
    return value && isProjectId(value) ? value : null;
  } catch {
    return null;
  }
}

export function setActiveProjectId(id: ProjectId | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  } catch {
    // The in-memory router state still works when storage is unavailable.
  }
}

export function hasNativeBackend(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean((window as Window & { go?: { main?: { App?: object } } }).go?.main?.App);
}

let cached: ProjectClient | null = null;

export function getProjectClient(): ProjectClient {
  if (!cached) {
    cached = hasNativeBackend() ? createNativeProjectClient() : createBrowserProjectClient();
  }
  return cached;
}

/** Test-only: drop the memoized client so a different backend can be selected. */
export function resetProjectClient(): void {
  cached = null;
}
