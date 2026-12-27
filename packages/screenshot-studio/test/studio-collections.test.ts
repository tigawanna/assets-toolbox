// @vitest-environment jsdom

import { queryOnce } from "@tanstack/db";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { createStudioCollections } from "../src/lib/studio-collections";
import {
  defaultBoard,
  type EventRow,
  type StudioNode,
  type StudioSnapshot,
} from "../src/lib/studio";

const collections = createStudioCollections("test:studio-collections");

function node(id: string): StudioNode {
  return {
    id,
    name: id,
    type: "text",
    text: id,
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    rotation: 0,
    opacity: 1,
    locked: false,
    hidden: false,
    fontSize: 24,
    fontWeight: 600,
    align: "left",
    color: "#ffffff",
  };
}

function event(id: string, seq: number): EventRow {
  return {
    id,
    seq,
    ts: new Date(seq * 1_000).toISOString(),
    kind: "add",
    label: id,
    nodeId: id,
    x: 0,
    y: 0,
    detail: "",
  };
}

function snapshot(name: string, nodeIds: string[], eventIds: string[]): StudioSnapshot {
  return {
    board: defaultBoard(name),
    nodes: nodeIds.map(node),
    events: eventIds.map((id, index) => event(id, index + 1)),
    assets: [],
  };
}

type StudioCollection =
  | typeof collections.board
  | typeof collections.nodes
  | typeof collections.events
  | typeof collections.assets;

async function ids(collection: StudioCollection): Promise<string[]> {
  const rows = await queryOnce((q) =>
    q.from({ row: collection }).select(({ row }) => ({ id: row.id })),
  );
  return rows.map((row) => row.id);
}

beforeEach(async () => {
  await collections.clear();
});

afterEach(async () => {
  await collections.clear();
});

describe("studio collection snapshots", () => {
  it("clears every collection when applying a snapshot", async () => {
    await collections.applySnapshot(snapshot("Old", ["old-node"], ["old-event"]));
    await collections.applySnapshot(snapshot("New", ["new-node"], ["new-event"]));

    expect(await ids(collections.board)).toEqual(["board"]);
    expect(await ids(collections.nodes)).toEqual(["new-node"]);
    expect(await ids(collections.events)).toEqual(["new-event"]);
    expect(await ids(collections.assets)).toEqual([]);
  });

  it("serializes apply and clear through the same queue", async () => {
    const first = snapshot("First", ["first-node"], ["first-event"]);
    const second = snapshot("Second", ["second-node"], ["second-event"]);

    await Promise.all([collections.applySnapshot(first), collections.applySnapshot(second)]);
    expect(await ids(collections.nodes)).toEqual(["second-node"]);
    expect(await ids(collections.events)).toEqual(["second-event"]);

    await Promise.all([collections.mergeSnapshot(first), collections.clear()]);
    expect(await ids(collections.board)).toEqual([]);
    expect(await ids(collections.nodes)).toEqual([]);
    expect(await ids(collections.events)).toEqual([]);
    expect(await ids(collections.assets)).toEqual([]);
  });

  it("inserts duplicate events only once during concurrent merges", async () => {
    const shared = event("shared", 1);
    const first = snapshot("First", ["first-node"], [shared.id, "first-event"]);
    const second = snapshot("Second", ["second-node"], [shared.id, shared.id, "second-event"]);

    await Promise.all([collections.mergeSnapshot(first), collections.mergeSnapshot(second)]);

    const eventIds = await ids(collections.events);
    expect(eventIds.filter((id) => id === shared.id)).toHaveLength(1);
    expect(eventIds).toContain("first-event");
    expect(eventIds).toContain("second-event");
    expect(await ids(collections.nodes)).toEqual(["second-node"]);
  });

  it("drops fields a merged snapshot no longer has and takes new image data", async () => {
    const before = snapshot("Board", ["title"], []);
    before.nodes[0] = { ...node("title"), collectionId: "phone" } as StudioNode;
    before.assets = [{ id: "shot", name: "shot.png", mime: "image/png", data: "data:old" }];
    await collections.applySnapshot(before);

    const after = snapshot("Board", ["title"], []);
    after.nodes[0] = { ...node("title"), color: "#3a0910" } as StudioNode;
    after.assets = [{ id: "shot", name: "shot.png", mime: "image/png", data: "data:new" }];
    await collections.mergeSnapshot(after);

    const title = collections.nodes.get("title") as StudioNode & { collectionId?: string };
    expect(title.collectionId).toBeUndefined();
    expect(title).toMatchObject({ color: "#3a0910" });
    expect(collections.assets.get("shot")?.data).toBe("data:new");
  });
});
