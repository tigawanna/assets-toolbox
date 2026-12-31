import type { StudioCollections } from "@/ui/collections";
import type {
  AddAssetInput,
  AddCollectionsInput,
  AddDeviceInput,
  AddDevicePairInput,
  AddLineInput,
  AddOverlayInput,
  AddShapeInput,
  AddTextInput,
  ApplyStoreInput,
  CloneCollectionInput,
  CloneSelectedNodeInput,
  PatchBoardInput,
  PatchNodeInput,
  RemoveCollectionInput,
  RemoveNodeInput,
  RenameBoardInput,
  ReorderStackInput,
  RestoreHistoryInput,
  SliceRangeInput,
  StudioFlush,
  StudioHostApi,
} from "@/ui/capabilities";
import type { BoardRow, StudioNode, StudioSnapshot } from "@/lib/studio";

/** An agent's edit, shown on the canvas as it happens. */
export interface AgentEdit {
  /** Layer id, or a strip's selection id. */
  id: string;
  /** Short words for the tag beside it, such as "Moving". */
  label: string;
  /** Where the layer is going. It glides there before the edit is saved. */
  to?: { x?: number; y?: number; rotation?: number; opacity?: number };
}

type ShowEdit = (edit: AgentEdit) => Promise<void>;

/** The edits an agent makes, so a run of them can be undone as one. */
export type StudioEdits = Pick<
  StudioMutations,
  | "patchNode"
  | "removeNode"
  | "patchBoard"
  | "addDevice"
  | "addText"
  | "addOverlay"
  | "addLine"
  | "addAsset"
  | "cloneSelectedNode"
  | "reorderStack"
  | "addCollections"
  | "cloneCollection"
  | "removeCollection"
>;

type WithoutProject<T> = Omit<T, "projectId">;
type SnapshotResult<T> = T | null;

export interface StudioMutations {
  readonly projectId: string;
  readonly generation: number;
  readonly pendingCount: number;
  readonly failed: boolean;
  readonly lastError: unknown;
  captureGeneration(): number;
  isCurrent(generation?: number): boolean;
  hydrate(): Promise<boolean>;
  reload(): Promise<SnapshotResult<StudioSnapshot>>;
  mergeExternal(snapshot: StudioSnapshot): Promise<boolean>;
  subscribe(onError?: (cause: unknown) => void): () => void;
  track<T>(work: () => Promise<T>): Promise<T>;
  flush: StudioFlush;
  dispose(): void;
  commands: {
    fitCamera: () => void;
    subscribeFitCamera: (callback: () => void) => () => void;
    /** Resolves when the motion ends, at once when no canvas is on screen. */
    showEdit: ShowEdit;
    subscribeShowEdit: (callback: ShowEdit) => () => void;
  };
  patchNode(
    input: WithoutProject<PatchNodeInput>,
    optimisticNode?: StudioNode,
  ): Promise<SnapshotResult<StudioSnapshot>>;
  removeNode(input: WithoutProject<RemoveNodeInput>): Promise<SnapshotResult<StudioSnapshot>>;
  renameBoard(input: WithoutProject<RenameBoardInput>): Promise<SnapshotResult<StudioSnapshot>>;
  patchBoard(
    input: WithoutProject<PatchBoardInput>,
    optimisticBoard?: BoardRow,
  ): Promise<SnapshotResult<StudioSnapshot>>;
  replaceSnapshot(snapshot: StudioSnapshot): Promise<SnapshotResult<StudioSnapshot>>;
  addDevice(input: WithoutProject<AddDeviceInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addDevicePair(input: WithoutProject<AddDevicePairInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addText(input: WithoutProject<AddTextInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addShape(input: WithoutProject<AddShapeInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addOverlay(input: WithoutProject<AddOverlayInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addLine(input: WithoutProject<AddLineInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addAsset(
    input: WithoutProject<AddAssetInput>,
  ): Promise<SnapshotResult<StudioSnapshot & { assetId: string }>>;
  cloneSelectedNode(
    input: WithoutProject<CloneSelectedNodeInput>,
  ): Promise<SnapshotResult<StudioSnapshot & { nodeId: string }>>;
  reorderStack(
    input: WithoutProject<ReorderStackInput>,
    optimisticNodes?: StudioNode[],
  ): Promise<SnapshotResult<StudioSnapshot>>;
  applyStore(input: WithoutProject<ApplyStoreInput>): Promise<SnapshotResult<StudioSnapshot>>;
  addCollections(
    input: WithoutProject<AddCollectionsInput>,
  ): Promise<SnapshotResult<StudioSnapshot>>;
  cloneCollection(
    input: WithoutProject<CloneCollectionInput>,
  ): Promise<SnapshotResult<StudioSnapshot>>;
  removeCollection(
    input: WithoutProject<RemoveCollectionInput>,
    optimisticProjection?: { board: BoardRow; nodes: StudioNode[] },
  ): Promise<SnapshotResult<StudioSnapshot>>;
  cloneSlices(input: WithoutProject<SliceRangeInput>): Promise<SnapshotResult<StudioSnapshot>>;
  deleteSlices(input: WithoutProject<SliceRangeInput>): Promise<SnapshotResult<StudioSnapshot>>;
  /** Undoes the last edit or group. With `group`, only that group. */
  undo(group?: string): Promise<SnapshotResult<StudioSnapshot>>;
  /** The same edits, tagged so that one undo takes them all back. */
  grouped(group: string): StudioEdits;
  restore(input: WithoutProject<RestoreHistoryInput>): Promise<SnapshotResult<StudioSnapshot>>;
}

export interface CreateStudioMutationsOptions {
  projectId: string;
  collections: StudioCollections;
  api: StudioHostApi;
}

function latestSequence(snapshot: StudioSnapshot): number {
  return snapshot.events.reduce((latest, event) => Math.max(latest, event.seq), 0);
}

/** Per-mounted-screen orchestration for rows, host I/O, mutation order, and flush. */
export function createStudioMutations({
  projectId,
  collections,
  api,
}: CreateStudioMutationsOptions): StudioMutations {
  let generation = 0;
  let disposed = false;
  let mutationQueue: Promise<void> = Promise.resolve();
  let pendingOperations = 0;
  let idleWaiters: Array<() => void> = [];
  let mutationFailed = false;
  let lastError: unknown = null;
  let latestSeq = 0;
  const subscriptions = new Set<() => void>();
  const fitCameraListeners = new Set<() => void>();
  const showEditListeners = new Set<ShowEdit>();

  const isCurrent = (expected = generation) => !disposed && expected === generation;

  function beginGeneration(): number {
    generation += 1;
    return generation;
  }

  function captureGeneration(): number {
    return generation;
  }

  function beginOperation(): () => void {
    pendingOperations += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      pendingOperations -= 1;
      if (pendingOperations !== 0) return;
      const waiters = idleWaiters;
      idleWaiters = [];
      for (const resolve of waiters) resolve();
    };
  }

  async function waitForOperations(): Promise<void> {
    while (pendingOperations > 0) {
      await new Promise<void>((resolve) => idleWaiters.push(resolve));
    }
  }

  function recordFailure(cause: unknown, expected: number): void {
    if (!isCurrent(expected)) return;
    mutationFailed = true;
    lastError = cause;
  }

  /**
   * A failed read leaves nothing unsaved. Counting it as a failed save would
   * make flush() report unsaved work, and hosts then block leaving the board.
   */
  function recordLoadFailure(cause: unknown, expected: number): void {
    if (isCurrent(expected)) lastError = cause;
  }

  function serialize<T>(expected: number, work: () => Promise<T>): Promise<T | null> {
    const run = mutationQueue.then(async () => {
      if (!isCurrent(expected)) return null;
      return await work();
    });
    mutationQueue = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  async function persist<T extends StudioSnapshot>(
    work: () => Promise<T>,
  ): Promise<SnapshotResult<T>> {
    const endOperation = beginOperation();
    const expected = captureGeneration();
    if (!isCurrent(expected)) {
      endOperation();
      return null;
    }
    try {
      return await serialize(expected, async () => {
        const snapshot = await work();
        if (!isCurrent(expected)) return null;
        await collections.mergeSnapshot(snapshot);
        if (!isCurrent(expected)) return null;
        latestSeq = Math.max(latestSeq, latestSequence(snapshot));
        mutationFailed = false;
        lastError = null;
        return snapshot;
      });
    } catch (cause: unknown) {
      recordFailure(cause, expected);
      throw cause;
    } finally {
      endOperation();
    }
  }

  async function persistLive<T extends StudioSnapshot>(
    work: () => Promise<T>,
    optimistic?: () => Promise<void>,
  ): Promise<SnapshotResult<T>> {
    const endOperation = beginOperation();
    const expected = captureGeneration();
    if (!isCurrent(expected)) {
      endOperation();
      return null;
    }
    try {
      if (optimistic !== undefined) {
        await optimistic();
        if (!isCurrent(expected)) return null;
      }
      return await persist(work);
    } catch (cause: unknown) {
      recordFailure(cause, expected);
      throw cause;
    } finally {
      endOperation();
    }
  }

  async function hydrate(): Promise<boolean> {
    const endOperation = beginOperation();
    // Loading also reopens a disposed board: hosts that keep tabs alive run the
    // screen's cleanup when a tab is hidden, then show it with this same object.
    disposed = false;
    const expected = beginGeneration();
    mutationFailed = false;
    lastError = null;
    latestSeq = 0;
    try {
      await collections.clear();
      if (!isCurrent(expected)) return false;
      const snapshot = await api.document.loadStudio(projectId);
      if (!isCurrent(expected)) return false;
      await collections.applySnapshot(snapshot);
      if (!isCurrent(expected)) return false;
      latestSeq = latestSequence(snapshot);
      return true;
    } catch (cause: unknown) {
      recordLoadFailure(cause, expected);
      throw cause;
    } finally {
      endOperation();
    }
  }

  async function reload(): Promise<SnapshotResult<StudioSnapshot>> {
    const expected = captureGeneration();
    if (!isCurrent(expected)) return null;
    try {
      return await serialize(expected, async () => {
        const snapshot = await api.document.loadStudio(projectId);
        if (!isCurrent(expected)) return null;
        await collections.applySnapshot(snapshot);
        if (!isCurrent(expected)) return null;
        latestSeq = latestSequence(snapshot);
        mutationFailed = false;
        lastError = null;
        return snapshot;
      });
    } catch (cause: unknown) {
      recordLoadFailure(cause, expected);
      throw cause;
    }
  }

  async function mergeExternal(snapshot: StudioSnapshot): Promise<boolean> {
    const endOperation = beginOperation();
    const expected = captureGeneration();
    if (!isCurrent(expected) || latestSequence(snapshot) < latestSeq) {
      endOperation();
      return false;
    }
    try {
      return (
        (await serialize(expected, async () => {
          if (!isCurrent(expected) || latestSequence(snapshot) < latestSeq) return false;
          await collections.mergeSnapshot(snapshot);
          if (!isCurrent(expected)) return false;
          latestSeq = Math.max(latestSeq, latestSequence(snapshot));
          return true;
        })) ?? false
      );
    } catch (cause: unknown) {
      recordLoadFailure(cause, expected);
      throw cause;
    } finally {
      endOperation();
    }
  }

  function subscribe(onError?: (cause: unknown) => void): () => void {
    if (disposed) return () => {};
    const expected = captureGeneration();
    const unsubscribe = api.subscribe(projectId, (snapshot) => {
      if (!isCurrent(expected)) return;
      void mergeExternal(snapshot).catch((cause: unknown) => onError?.(cause));
    });
    subscriptions.add(unsubscribe);
    return () => {
      unsubscribe();
      subscriptions.delete(unsubscribe);
    };
  }

  async function flush(): Promise<boolean> {
    await waitForOperations();
    await mutationQueue;
    await collections.queue.flush();
    await waitForOperations();
    return !mutationFailed;
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    beginGeneration();
    for (const unsubscribe of subscriptions) unsubscribe();
    subscriptions.clear();
    fitCameraListeners.clear();
    showEditListeners.clear();
    void collections.clear().catch(() => {
      // The projection is unreachable after disposal; cleanup is best-effort.
    });
  }

  async function replaceFromHost(
    work: () => Promise<StudioSnapshot>,
  ): Promise<SnapshotResult<StudioSnapshot>> {
    const endOperation = beginOperation();
    const expected = captureGeneration();
    if (!isCurrent(expected)) {
      endOperation();
      return null;
    }
    try {
      return await serialize(expected, async () => {
        const snapshot = await work();
        if (!isCurrent(expected)) return null;
        await collections.applySnapshot(snapshot);
        if (!isCurrent(expected)) return null;
        latestSeq = latestSequence(snapshot);
        mutationFailed = false;
        lastError = null;
        return snapshot;
      });
    } catch (cause: unknown) {
      // The board was not touched, so there is no unsaved work to warn about.
      recordLoadFailure(cause, expected);
      throw cause;
    } finally {
      endOperation();
    }
  }

  type Scope = { projectId: string; group?: string };
  const scopeTo =
    (scope: Scope) =>
    <T extends object>(input: T): T & Scope => ({ ...scope, ...input });
  const scoped = scopeTo({ projectId });

  const edits = (scoped: ReturnType<typeof scopeTo>): StudioEdits => ({
    patchNode: (input, optimisticNode) =>
      persistLive(
        () => api.nodesAssets.patchNode(scoped(input)),
        optimisticNode === undefined ? undefined : () => collections.replaceNode(optimisticNode),
      ),
    removeNode: (input) =>
      persistLive(
        () => api.nodesAssets.removeNode(scoped(input)),
        () => collections.dropNode(input.id),
      ),
    patchBoard: (input, optimisticBoard) =>
      persistLive(
        () => api.document.patchBoard(scoped(input)),
        optimisticBoard === undefined ? undefined : () => collections.replaceBoard(optimisticBoard),
      ),
    addDevice: (input) => persist(() => api.nodesAssets.addDevice(scoped(input))),
    addText: (input) => persist(() => api.nodesAssets.addText(scoped(input))),
    addOverlay: (input) => persist(() => api.nodesAssets.addOverlay(scoped(input))),
    addLine: (input) => persist(() => api.nodesAssets.addLine(scoped(input))),
    addAsset: (input) => persist(() => api.nodesAssets.addAsset(scoped(input))),
    cloneSelectedNode: (input) => persist(() => api.nodesAssets.cloneSelectedNode(scoped(input))),
    reorderStack: (input, optimisticNodes) =>
      persistLive(
        () => api.nodesAssets.reorderStack(scoped(input)),
        optimisticNodes === undefined ? undefined : () => collections.replaceNodes(optimisticNodes),
      ),
    addCollections: (input) => persist(() => api.stripsSlices.addCollections(scoped(input))),
    cloneCollection: (input) => persist(() => api.stripsSlices.cloneCollection(scoped(input))),
    removeCollection: (input, optimisticProjection) =>
      persistLive(
        () => api.stripsSlices.removeCollection(scoped(input)),
        optimisticProjection === undefined
          ? undefined
          : () => collections.replaceProjection(optimisticProjection),
      ),
  });

  return {
    projectId,
    get generation() {
      return generation;
    },
    get pendingCount() {
      return pendingOperations;
    },
    get failed() {
      return mutationFailed;
    },
    get lastError() {
      return lastError;
    },
    captureGeneration,
    isCurrent,
    hydrate,
    reload,
    mergeExternal,
    subscribe,
    track<T>(work: () => Promise<T>): Promise<T> {
      const endOperation = beginOperation();
      return work().finally(endOperation);
    },
    flush,
    dispose,
    commands: {
      fitCamera: () => {
        for (const callback of fitCameraListeners) callback();
      },
      subscribeFitCamera(callback: () => void): () => void {
        fitCameraListeners.add(callback);
        return () => fitCameraListeners.delete(callback);
      },
      async showEdit(edit) {
        await Promise.all([...showEditListeners].map((callback) => callback(edit)));
      },
      subscribeShowEdit(callback) {
        showEditListeners.add(callback);
        return () => showEditListeners.delete(callback);
      },
    },
    ...edits(scoped),
    renameBoard: (input) => persist(() => api.document.renameBoard(scoped(input))),
    replaceSnapshot: (snapshot) => {
      if (api.document.replaceSnapshot === undefined) {
        throw new Error("This host does not support snapshot replacement");
      }
      return persist(() => api.document.replaceSnapshot!({ projectId, snapshot }));
    },
    addDevicePair: (input) => persist(() => api.nodesAssets.addDevicePair(scoped(input))),
    addShape: (input) => persist(() => api.nodesAssets.addShape(scoped(input))),
    applyStore: (input) => persist(() => api.stripsSlices.applyStore(scoped(input))),
    cloneSlices: (input) => persist(() => api.stripsSlices.cloneSlices(scoped(input))),
    deleteSlices: (input) => persist(() => api.stripsSlices.deleteSlices(scoped(input))),
    undo: (group) =>
      replaceFromHost(() =>
        api.history.undoEvent(group === undefined ? { projectId } : { projectId, group }),
      ),
    grouped: (group) => edits(scopeTo({ projectId, group })),
    restore: (input) => replaceFromHost(() => api.history.restoreHistory(scoped(input))),
  };
}

export function createStudioRuntime(options: CreateStudioMutationsOptions) {
  const collections = options.collections;
  return {
    collections,
    mutations: createStudioMutations(options),
  };
}
