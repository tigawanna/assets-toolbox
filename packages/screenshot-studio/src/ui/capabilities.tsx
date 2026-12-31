import type { CloneFormat } from "@/lib/store-rules";
import { createContext, useContext, type ReactNode } from "react";

import type { ProjectSummary, StudioSettings } from "@/core/types";
import type { DeviceModelId } from "@/devices/catalog";
import type { NewStrip } from "@/lib/strips";
import type { EventKind, ShapeKind, StoreName, StudioSnapshot } from "@/lib/studio";

export type StudioFlush = () => Promise<boolean>;

export interface CreateBoardInput {
  name?: string;
}

export interface CloneBoardInput {
  projectId: string;
  store?: StoreName;
  name?: string;
}

export interface DeleteBoardInput {
  projectId: string;
}

export interface FocusBoardInput {
  projectId: string | null;
}

export interface LoadSettingsInput {
  projectId?: string;
}

export interface RenameBoardInput {
  projectId: string;
  name: string;
  collectionId?: string;
}

export interface PatchBoardInput {
  projectId: string;
  collectionId?: string;
  x?: number;
  y?: number;
  background?: string;
  name?: string;
  store?: StoreName;
  presetId?: string;
  sliceCount?: number;
}

export interface ReplaceSnapshotInput {
  projectId: string;
  snapshot: StudioSnapshot;
}

export interface AddDeviceInput {
  projectId: string;
  model: DeviceModelId;
  slice?: number;
  collectionId?: string;
}

export interface AddDevicePairInput {
  projectId: string;
  android: DeviceModelId;
  apple: DeviceModelId;
  slice?: number;
  collectionId?: string;
}

export interface AddTextInput {
  projectId: string;
  role: "headline" | "subtext";
  slice?: number;
  collectionId?: string;
}

export interface AddShapeInput {
  projectId: string;
  slice?: number;
  collectionId?: string;
}

export interface AddOverlayInput {
  projectId: string;
  kind: "shape" | "image";
  slice?: number;
  collectionId?: string;
  targetId?: string;
  imageId?: string;
  assetName?: string;
  shape?: ShapeKind;
}

export interface AddLineInput {
  projectId: string;
  smooth?: boolean;
  slice?: number;
  collectionId?: string;
  targetId?: string;
}

export interface PatchNodeInput {
  projectId: string;
  id: string;
  patch: Record<string, unknown>;
  label: string;
  kind?: EventKind;
}

export interface RemoveNodeInput {
  projectId: string;
  id: string;
}

export interface AddAssetInput {
  projectId: string;
  name: string;
  mime: string;
  data: string;
}

export interface CloneSelectedNodeInput {
  projectId: string;
  id: string;
}

export interface ReorderStackInput {
  projectId: string;
  ids: string[];
}

export interface ApplyStoreInput {
  projectId: string;
  store: StoreName;
  collectionId?: string;
}

export interface AddCollectionsInput {
  projectId: string;
  /** Added in this order, as one step in the history. */
  strips: NewStrip[];
}

export interface CloneCollectionInput {
  projectId: string;
  collectionId: string;
  store?: StoreName;
  /** A copy in Google Play's tablet or Chromebook size. Takes the place of `store`. */
  format?: CloneFormat;
}

export interface RemoveCollectionInput {
  projectId: string;
  collectionId: string;
}

export interface SliceRangeInput {
  projectId: string;
  start: number;
  count?: number;
  collectionId?: string;
}

export interface RestoreHistoryInput {
  projectId: string;
  seq: number;
}

export interface StudioLifecycle {
  /** Register one mounted runtime. The host owns native active/flush events and acknowledgements. */
  register(flush: StudioFlush): (() => void) | void;
}

/**
 * Browser-safe host port. Inputs and results are plain values; TanStack Start's
 * `{ data }` server-function calling convention stays in host adapters.
 */
/** One exported PNG. */
export interface StudioExportFile {
  name: string;
  dataUrl: string;
}

export interface StudioHostApi {
  boards: {
    listBoards(): Promise<ProjectSummary[]>;
    createBoard(input?: CreateBoardInput): Promise<ProjectSummary>;
    cloneBoard(input: CloneBoardInput): Promise<ProjectSummary>;
    deleteBoard(input: DeleteBoardInput): Promise<{ ok: true }>;
    focusBoard(input: FocusBoardInput): Promise<unknown>;
    loadSettings(input?: LoadSettingsInput): Promise<StudioSettings>;
  };
  document: {
    loadStudio(projectId: string): Promise<StudioSnapshot>;
    patchBoard(input: PatchBoardInput): Promise<StudioSnapshot>;
    /** Always returns a complete snapshot, including collection renames. */
    renameBoard(input: RenameBoardInput): Promise<StudioSnapshot>;
    replaceSnapshot?(input: ReplaceSnapshotInput): Promise<StudioSnapshot>;
  };
  nodesAssets: {
    addDevice(input: AddDeviceInput): Promise<StudioSnapshot>;
    addDevicePair(input: AddDevicePairInput): Promise<StudioSnapshot>;
    addText(input: AddTextInput): Promise<StudioSnapshot>;
    addShape(input: AddShapeInput): Promise<StudioSnapshot>;
    addOverlay(input: AddOverlayInput): Promise<StudioSnapshot>;
    addLine(input: AddLineInput): Promise<StudioSnapshot>;
    patchNode(input: PatchNodeInput): Promise<StudioSnapshot>;
    removeNode(input: RemoveNodeInput): Promise<StudioSnapshot>;
    addAsset(input: AddAssetInput): Promise<StudioSnapshot & { assetId: string }>;
    cloneSelectedNode(input: CloneSelectedNodeInput): Promise<StudioSnapshot & { nodeId: string }>;
    reorderStack(input: ReorderStackInput): Promise<StudioSnapshot>;
  };
  stripsSlices: {
    applyStore(input: ApplyStoreInput): Promise<StudioSnapshot>;
    /** Adds empty strips in store sizes. */
    addCollections(input: AddCollectionsInput): Promise<StudioSnapshot>;
    cloneCollection(input: CloneCollectionInput): Promise<StudioSnapshot>;
    removeCollection(input: RemoveCollectionInput): Promise<StudioSnapshot>;
    cloneSlices(input: SliceRangeInput): Promise<StudioSnapshot>;
    deleteSlices(input: SliceRangeInput): Promise<StudioSnapshot>;
  };
  history: {
    /** With `group`, undoes that group only, and nothing if the last edit is not part of it. */
    undoEvent(input: { projectId: string; group?: string }): Promise<StudioSnapshot>;
    restoreHistory(input: RestoreHistoryInput): Promise<StudioSnapshot>;
  };
  subscribe(
    projectId: string,
    onChange: (snapshot: StudioSnapshot) => void | Promise<void>,
  ): () => void;
  lifecycle?: StudioLifecycle;
  /** Hosts that persist exports themselves (e.g. the desktop app) can replace browser downloads. */
  export?: {
    /** A null result means the host cannot persist exports; use a browser download. */
    saveFiles(files: StudioExportFile[], projectId?: string): Promise<string | null>;
  };
  /** Copies text the host's way, and tells the user. Without it the browser clipboard is used. */
  copyText?(text: string): Promise<void>;
  /** Opens a web page in the user's browser. Without it a new tab is used. */
  openUrl?(url: string): void;
  /** Optional in-app browser for images in the project folder or standard picture folders. */
  files?: {
    pickImageFiles?(): Promise<File[] | null>;
  };
}

const StudioCapabilitiesContext = createContext<StudioHostApi | null>(null);

export function StudioCapabilitiesProvider({
  api,
  children,
}: {
  api: StudioHostApi;
  children: ReactNode;
}) {
  return (
    <StudioCapabilitiesContext.Provider value={api}>{children}</StudioCapabilitiesContext.Provider>
  );
}

export function useStudioCapabilities(): StudioHostApi {
  const api = useContext(StudioCapabilitiesContext);
  if (api === null) throw new Error("StudioCapabilitiesProvider is required");
  return api;
}
