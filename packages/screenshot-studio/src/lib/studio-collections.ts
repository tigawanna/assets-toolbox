import {
  createCollection,
  localOnlyCollectionOptions,
  queryOnce,
  type Collection,
} from "@tanstack/db";

import {
  defaultBoard,
  type AssetRow,
  type BoardRow,
  type EventRow,
  type StudioNode,
  type StudioSnapshot,
} from "@/lib/studio";

export interface StudioCollectionQueue {
  enqueue<T>(work: () => Promise<T>): Promise<T>;
  idle(): Promise<void>;
  flush(): Promise<void>;
}

type AnyStudioCollection =
  | Collection<BoardRow, string>
  | Collection<StudioNode, string>
  | Collection<EventRow, string>
  | Collection<AssetRow, string>;

function createQueue(): StudioCollectionQueue {
  let current: Promise<void> = Promise.resolve();
  return {
    enqueue<T>(work: () => Promise<T>): Promise<T> {
      const run = current.then(work);
      current = run.then(
        () => {},
        () => {},
      );
      return run;
    },
    idle: () => current,
    flush: () => current,
  };
}

async function clear(collection: AnyStudioCollection): Promise<void> {
  const rows = await queryOnce((q) =>
    q.from({ row: collection }).select(({ row }) => ({ id: row.id })),
  );
  for (const row of rows) await collection.delete(row.id).when("settled");
}

/** Make a stored row equal to `next`, including fields that `next` no longer has. */
function overwrite<T extends object>(draft: T, next: T): void {
  for (const key of Object.keys(draft) as Array<keyof T>) {
    if (!(key in next)) draft[key] = undefined as T[keyof T];
  }
  Object.assign(draft, next);
}

/**
 * Create an isolated row projection for one mounted Studio. Collection IDs and
 * the serialization queue are scoped to this instance; nothing is module-global.
 */
export function createStudioCollections(scopeId: string) {
  const id = (name: string) => `${scopeId}:${name}`;
  const board = createCollection(
    localOnlyCollectionOptions<BoardRow, string>({
      id: id("board"),
      getKey: (row) => row.id,
    }),
  );
  const nodes = createCollection(
    localOnlyCollectionOptions<StudioNode, string>({
      id: id("nodes"),
      getKey: (row) => row.id,
    }),
  );
  const events = createCollection(
    localOnlyCollectionOptions<EventRow, string>({
      id: id("events"),
      getKey: (row) => row.id,
    }),
  );
  const assets = createCollection(
    localOnlyCollectionOptions<AssetRow, string>({
      id: id("assets"),
      getKey: (row) => row.id,
    }),
  );
  const queue = createQueue();

  async function clearAll(): Promise<void> {
    await Promise.all([clear(board), clear(nodes), clear(events), clear(assets)]);
  }

  async function replaceBoardRow(next: BoardRow): Promise<void> {
    const current = await queryOnce((q) =>
      q.from({ row: board }).select(({ row }) => ({ id: row.id })),
    );
    if (current.length === 1 && current[0]?.id === next.id) {
      await board
        .update(next.id, (draft) => {
          overwrite(draft, next);
        })
        .when("settled");
      return;
    }
    for (const row of current) await board.delete(row.id).when("settled");
    await board.insert(next).when("settled");
  }

  async function replaceNodeRow(next: StudioNode): Promise<void> {
    const current = await queryOnce((q) =>
      q.from({ row: nodes }).select(({ row }) => ({ id: row.id })),
    );
    if (current.some((row) => row.id === next.id)) {
      await nodes
        .update(next.id, (draft) => {
          overwrite(draft, next);
        })
        .when("settled");
    } else {
      await nodes.insert(next).when("settled");
    }
  }

  async function pruneNodeRows(keep: Set<string>): Promise<void> {
    const current = await queryOnce((q) =>
      q.from({ row: nodes }).select(({ row }) => ({ id: row.id })),
    );
    for (const row of current) {
      if (!keep.has(row.id)) await nodes.delete(row.id).when("settled");
    }
  }

  async function replaceNodeRows(next: StudioNode[]): Promise<void> {
    await pruneNodeRows(new Set(next.map((node) => node.id)));
    for (const node of next) await replaceNodeRow(node);
  }

  async function replaceAssetRow(next: AssetRow): Promise<void> {
    const current = assets.get(next.id);
    if (current === undefined) {
      await assets.insert(next).when("settled");
      return;
    }
    if (current.data === next.data && current.name === next.name && current.mime === next.mime) {
      return;
    }
    await assets
      .update(next.id, (draft) => {
        overwrite(draft, next);
      })
      .when("settled");
  }

  async function appendEventRows(all: EventRow[]): Promise<void> {
    const current = await queryOnce((q) =>
      q.from({ row: events }).select(({ row }) => ({ id: row.id })),
    );
    const seen = new Set(current.map((row) => row.id));
    for (const event of all) {
      if (seen.has(event.id)) continue;
      await events.insert(event).when("settled");
      seen.add(event.id);
    }
  }

  async function merge(snapshot: StudioSnapshot): Promise<void> {
    await replaceBoardRow(snapshot.board ?? defaultBoard());
    await appendEventRows(snapshot.events);
    await Promise.all(snapshot.assets.map((asset) => replaceAssetRow(asset)));
    await replaceNodeRows(snapshot.nodes);
  }

  async function apply(snapshot: StudioSnapshot): Promise<void> {
    await clearAll();
    await board.insert(snapshot.board ?? defaultBoard()).when("settled");
    await Promise.all([
      ...snapshot.nodes.map((node) => nodes.insert(node).when("settled")),
      ...snapshot.events.map((event) => events.insert(event).when("settled")),
      ...snapshot.assets.map((asset) => assets.insert(asset).when("settled")),
    ]);
  }

  return {
    scopeId,
    board,
    nodes,
    events,
    assets,
    queue,
    clear: () => queue.enqueue(clearAll),
    mergeSnapshot: (snapshot: StudioSnapshot) => queue.enqueue(() => merge(snapshot)),
    applySnapshot: (snapshot: StudioSnapshot) => queue.enqueue(() => apply(snapshot)),
    replaceAsset: (asset: AssetRow) => queue.enqueue(() => replaceAssetRow(asset)),
    replaceNode: (node: StudioNode) => queue.enqueue(() => replaceNodeRow(node)),
    replaceNodes: (next: StudioNode[]) => queue.enqueue(() => replaceNodeRows(next)),
    replaceProjection: (next: { board: BoardRow; nodes: StudioNode[] }) =>
      queue.enqueue(async () => {
        await replaceBoardRow(next.board);
        await replaceNodeRows(next.nodes);
      }),
    dropNode: (nodeId: string) =>
      queue.enqueue(async () => {
        await nodes.delete(nodeId).when("settled");
      }),
    pruneNodes: (keep: Set<string>) => queue.enqueue(() => pruneNodeRows(keep)),
    replaceBoard: (next: BoardRow) => queue.enqueue(() => replaceBoardRow(next)),
    appendEvents: (all: EventRow[]) => queue.enqueue(() => appendEventRows(all)),
  };
}

export type StudioCollections = ReturnType<typeof createStudioCollections>;
