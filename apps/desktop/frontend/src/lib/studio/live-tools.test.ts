// @vitest-environment jsdom

import {
  boardCollections,
  defaultBoard,
  deviceFrameRatio,
  type DeviceNode,
  type StudioNode,
} from "@tigawanna/screenshot-studio/core";
import {
  createStudioCollections,
  createStudioMutations,
  type AgentEdit,
  type StudioLiveBoard,
} from "@tigawanna/screenshot-studio/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const documents = vi.hoisted(() => new Map<string, unknown>());
const pictures = vi.hoisted(() => [] as unknown[]);
const exported = vi.hoisted(() => [] as unknown[]);
vi.mock("@tigawanna/screenshot-studio/ui", async (original) => ({
  ...(await original<object>()),
  // jsdom has no canvas; the drawing itself is checked in the running app.
  pictureOfSlices: async (_snapshot: unknown, options: unknown) => {
    pictures.push(options);
    return { dataUrl: "data:image/jpeg;base64,AAAA", width: 540, height: 960 };
  },
  exportSnapshotSlices: async (_snapshot: unknown, strip: unknown) => {
    exported.push(strip);
    return [{ name: "board-01.png", dataUrl: "data:image/png;base64,AAAA" }];
  },
}));
vi.mock("../exports", () => ({
  saveProjectExports: async (projectId: string) => `/exports/${projectId}`,
}));
vi.mock("../projects/client", () => ({
  getActiveProjectId: () => null,
  hasNativeBackend: () => false,
  getProjectClient: () => ({
    getDocument: async (projectId: string) =>
      documents.has(projectId)
        ? { data: structuredClone(documents.get(projectId)), updatedAt: "" }
        : null,
    saveDocument: async (projectId: string, _tool: string, data: unknown) => {
      documents.set(projectId, structuredClone(data));
      return { data, updatedAt: "" };
    },
  }),
}));

import { getAgentActivity } from "../agent-activity";
import { openPagesForAgent, setFollowingAgent } from "../follow-agent";
import { desktopStudioApi } from "./api";
import { setLiveBoard } from "./live-board";
import { runLiveStudioTool } from "./live-tools";

const PROJECT = "p_1234567890ab";
const OTHER = "p_ba0987654321";

let edits: AgentEdit[];
let live: StudioLiveBoard;
let selected: string | null;

async function openBoard(projectId: string): Promise<StudioLiveBoard> {
  const collections = createStudioCollections(`test:${crypto.randomUUID()}`);
  const mutations = createStudioMutations({ projectId, collections, api: desktopStudioApi });
  await mutations.hydrate();
  mutations.commands.subscribeShowEdit(async (edit) => void edits.push(edit));
  return {
    projectId,
    mutations,
    read: () => ({
      board: collections.board.toArray[0]!,
      nodes: collections.nodes.toArray,
      assets: collections.assets.toArray,
    }),
    selection: () => selected,
  };
}

const layer = (result: unknown) =>
  (result as { layer: StudioNode & { ref: string; version: string } }).layer;
/** Edits the way an agent does: with the version it was last shown. */
const edit = async (args: { ref: string } & Record<string, unknown>) => {
  const { version } = layer(await runLiveStudioTool("studio_look", { ref: args.ref }));
  return layer(await runLiveStudioTool("studio_edit_layer", { version, ...args }));
};
const saved = (projectId = PROJECT) => documents.get(projectId) as { nodes: StudioNode[] };

beforeEach(async () => {
  documents.clear();
  for (const id of [PROJECT, OTHER]) {
    documents.set(id, { board: defaultBoard("Board"), nodes: [], events: [], assets: [] });
  }
  edits = [];
  selected = null;
  live = await openBoard(PROJECT);
  setLiveBoard(live);
});

afterEach(() => {
  setLiveBoard(null);
  setFollowingAgent(true);
});

describe("live studio tools", () => {
  it("adds a styled layer to the open board and saves it", async () => {
    const node = layer(
      await runLiveStudioTool("studio_add_layer", {
        kind: "headline",
        slice: 2,
        text: "Ship it",
        color: "#ff0000",
      }),
    );
    expect(live.read().nodes).toEqual([expect.objectContaining({ id: node.id, text: "Ship it" })]);
    expect(saved().nodes).toEqual([expect.objectContaining({ color: "#ff0000" })]);
    expect(node.ref).toBe(`screenshot-studio/${PROJECT}/layer/${node.id}`);
    expect(node).toMatchObject({ slice: 2 });
  });

  it("glides a layer to its place before saving, and takes a pasted ref", async () => {
    const { ref, id } = layer(await runLiveStudioTool("studio_add_layer", { kind: "subtext" }));
    edits = [];
    await edit({ ref, x: 40, y: 900 });
    expect(edits).toEqual([{ id, label: "Moving", to: { x: 40, y: 900 } }]);
    expect(saved().nodes[0]).toMatchObject({ x: 40, y: 900 });
  });

  it("keeps the user's undo history", async () => {
    const { id } = layer(await runLiveStudioTool("studio_add_layer", { kind: "headline" }));
    await edit({ ref: id, text: "Agent words" });
    await live.mutations.undo();
    expect(live.read().nodes[0]).toMatchObject({ text: "A feature that sells the shot" });
  });

  it("does not lose an edit the user makes at the same moment", async () => {
    const { id } = layer(await runLiveStudioTool("studio_add_layer", { kind: "headline" }));
    const other = layer(await runLiveStudioTool("studio_add_layer", { kind: "subtext" }));
    await Promise.all([
      live.mutations.patchNode({ id, patch: { color: "#00ff00" }, label: "User" }),
      edit({ ref: other.id, text: "Agent words" }),
    ]);
    expect(saved().nodes).toEqual([
      expect.objectContaining({ id, color: "#00ff00" }),
      expect.objectContaining({ id: other.id, text: "Agent words" }),
    ]);
  });

  it("keeps a device's proportions", async () => {
    const node = layer(
      await runLiveStudioTool("studio_add_layer", {
        kind: "device",
        device: "phone-punch",
        height: 1000,
      }),
    ) as unknown as DeviceNode;
    expect(node.height).toBe(1000);
    expect(node.width).toBe(Math.round(1000 * deviceFrameRatio("phone-punch")));
  });

  it("refuses settings a layer does not have, and leaves the board alone", async () => {
    await expect(
      runLiveStudioTool("studio_add_layer", { kind: "headline", fill: "#fff" }),
    ).rejects.toThrow("A text layer has no fill");
    await expect(
      runLiveStudioTool("studio_add_layer", { kind: "image", image: "nope" }),
    ).rejects.toThrow("No image nope");
    expect(live.read().nodes).toEqual([]);
  });

  it("reports what the user has selected", async () => {
    const { id, ref } = layer(await runLiveStudioTool("studio_add_layer", { kind: "headline" }));
    selected = id;
    expect(await runLiveStudioTool("studio_look", {})).toMatchObject({
      projectId: PROJECT,
      onScreen: true,
      selected: ref,
    });
  });

  it("paints one slice and leaves the rest of the strip", async () => {
    const { strips } = (await runLiveStudioTool("studio_look", {})) as {
      strips: { version: string }[];
    };
    const { strip } = (await runLiveStudioTool("studio_edit_strip", {
      version: strips[0]!.version,
      background: "#111111",
    })) as { strip: { version: string } };
    await runLiveStudioTool("studio_edit_strip", {
      version: strip.version,
      slice: 2,
      background: "#222222",
    });
    const result = await runLiveStudioTool("studio_look", {});
    expect((result as { strips: unknown[] }).strips[0]).toMatchObject({
      background: "#111111",
      sliceBackgrounds: [{ slice: 2, count: 1, background: "#222222" }],
    });
  });

  it("lists store sizes and adds a strip in one of them", async () => {
    const { sizes } = (await runLiveStudioTool("studio_sizes", {})) as {
      sizes: Record<string, unknown>[];
    };
    expect(sizes).toContainEqual(
      expect.objectContaining({ store: "play", size: "chromebook", width: 1920, height: 1080 }),
    );
    await runLiveStudioTool("studio_add_layer", { kind: "headline" });
    const made = await runLiveStudioTool("studio_add_strip", { store: "play", size: "chromebook" });
    expect(made).toMatchObject({
      strip: { name: "Desktop", slices: 4, maxSlices: 8, sliceWidth: 1920, sliceHeight: 1080 },
    });
    expect(boardCollections(live.read().board)).toHaveLength(2);
    await live.mutations.undo();
    expect(boardCollections(live.read().board)).toHaveLength(1);
    await expect(
      runLiveStudioTool("studio_add_strip", { store: "app-store", size: "chromebook" }),
    ).rejects.toThrow("mac (2880 × 1800)");
  });

  it("copies and deletes strips", async () => {
    const strip = boardCollections(live.read().board)[0]!.id;
    const copy = (await runLiveStudioTool("studio_copy_strip", { strip })) as {
      strip: { ref: string; version: string };
    };
    expect(boardCollections(live.read().board)).toHaveLength(2);
    await runLiveStudioTool("studio_delete_strip", {
      strip: copy.strip.ref,
      version: copy.strip.version,
    });
    expect(boardCollections(live.read().board).map((item) => item.id)).toEqual([strip]);
  });

  it("opens the board first when following, then edits what is on screen", async () => {
    const opened: string[] = [];
    const stop = openPagesForAgent((path) => {
      opened.push(path);
      void openBoard(OTHER).then(setLiveBoard);
    });
    await runLiveStudioTool("studio_add_layer", { projectId: OTHER, kind: "headline" });
    stop();
    expect(opened).toEqual([`/projects/${OTHER}/studio`]);
    expect(edits.length).toBeGreaterThan(0);
    expect(saved(OTHER).nodes).toHaveLength(1);
  });

  it("still edits a board in the background when not following", async () => {
    setFollowingAgent(false);
    const opened: string[] = [];
    const stop = openPagesForAgent((path) => void opened.push(path));
    await runLiveStudioTool("studio_add_layer", { projectId: OTHER, kind: "headline" });
    stop();
    expect(opened).toEqual([]);
    expect(saved(OTHER).nodes).toHaveLength(1);
    expect(live.read().nodes).toEqual([]);
  });

  it("leaves the window alone for a quiet agent, even when following", async () => {
    const opened: string[] = [];
    const stop = openPagesForAgent((id) => void opened.push(id));
    setFollowingAgent(true);
    await runLiveStudioTool("studio_add_layer", { projectId: OTHER, kind: "text", quiet: true });
    expect(opened).toEqual([]);
    expect(saved(OTHER).nodes).toHaveLength(1);
    stop();
  });

  it("puts quiet edits on the open board without animating them", async () => {
    await runLiveStudioTool("studio_add_layer", { kind: "text", quiet: true });
    await runLiveStudioTool("studio_group", {
      quiet: true,
      steps: [{ tool: "studio_add_layer", args: { kind: "text" } }],
    });
    expect(edits).toEqual([]);
    expect(live.read().nodes).toHaveLength(2);
    expect(live.read().nodes[0]).not.toHaveProperty("quiet");
  });

  it("exports every strip, or the one asked for", async () => {
    const strip = boardCollections(live.read().board)[0]!.id;
    expect(await runLiveStudioTool("studio_export", {})).toEqual({
      folder: `/exports/${PROJECT}`,
      files: ["board-01.png"],
    });
    await runLiveStudioTool("studio_export", { strip });
    expect(exported).toEqual([undefined, strip]);
  });

  it("counts edits and says when the agent is done", async () => {
    await runLiveStudioTool("studio_finish", { summary: "Earlier work" });
    await runLiveStudioTool("studio_add_layer", { kind: "headline" });
    expect(getAgentActivity()).toMatchObject({ phase: "working", edits: 1 });
    await runLiveStudioTool("studio_finish", { summary: "Added a headline" });
    expect(getAgentActivity()).toEqual({ phase: "done", detail: "Added a headline", edits: 1 });
  });

  it("refuses an edit planned before the user changed that layer", async () => {
    const mine = layer(await runLiveStudioTool("studio_add_layer", { kind: "headline" }));
    const other = layer(await runLiveStudioTool("studio_add_layer", { kind: "subtext" }));
    await live.mutations.patchNode({ id: mine.id, patch: { x: 333 }, label: "Move" });

    const stale = { ref: mine.ref, version: mine.version };
    await expect(runLiveStudioTool("studio_edit_layer", { ...stale, x: 1 })).rejects.toThrow(
      /changed this after you read it.*"x":333/,
    );
    await expect(runLiveStudioTool("studio_delete_layer", stale)).rejects.toThrow("changed this");
    await expect(runLiveStudioTool("studio_edit_layer", { ref: mine.ref, x: 1 })).rejects.toThrow(
      "Pass the version",
    );
    expect(live.read().nodes.find((node) => node.id === mine.id)).toMatchObject({ x: 333 });

    // Another layer is not affected, and restacking does not count as a change.
    const { orderVersion } = (await runLiveStudioTool("studio_look", {})) as {
      orderVersion: string;
    };
    await runLiveStudioTool("studio_order_layers", {
      refs: [mine.id, other.id],
      version: orderVersion,
    });
    await expect(
      runLiveStudioTool("studio_order_layers", {
        refs: [other.id, mine.id],
        version: orderVersion,
      }),
    ).rejects.toThrow("changed this");
    await runLiveStudioTool("studio_edit_layer", {
      ref: other.ref,
      version: other.version,
      text: "Fine",
    });
    expect(saved().nodes).toContainEqual(expect.objectContaining({ id: other.id, text: "Fine" }));
  });

  it("keeps a change the user makes while the layer is gliding", async () => {
    const node = layer(await runLiveStudioTool("studio_add_layer", { kind: "headline" }));
    let moved = false;
    live.mutations.commands.subscribeShowEdit(async () => {
      if (moved) return;
      moved = true;
      await live.mutations.patchNode({ id: node.id, patch: { x: 333 }, label: "Move" });
    });
    await expect(
      runLiveStudioTool("studio_edit_layer", { ref: node.ref, version: node.version, x: 1 }),
    ).rejects.toThrow("their change was kept");
    expect(saved().nodes[0]).toMatchObject({ x: 333 });
  });

  it("makes a group one undo step, with steps that use earlier ones", async () => {
    await live.mutations.addText({ role: "subtext" });
    const before = live.read().nodes;
    const result = (await runLiveStudioTool("studio_group", {
      label: "Build slide 2",
      picture: true,
      steps: [
        { tool: "studio_add_layer", args: { kind: "headline", slice: 2, text: "Hi" } },
        { tool: "studio_edit_layer", args: { ref: "$1", y: 500 } },
        { tool: "studio_add_layer", args: { kind: "shape", slice: 3 } },
      ],
    })) as { steps: { layer: { y: number; slice: number } }[]; picture: unknown; slices: string };
    expect(result.steps.map((step) => step.layer.slice)).toEqual([2, 2, 3]);
    expect(result.steps[1]!.layer.y).toBe(500);
    expect(result.picture).toEqual({ mime: "image/jpeg", data: "AAAA" });
    expect(result.slices).toBe("2-3");
    expect(live.read().nodes).toHaveLength(3);
    await live.mutations.undo();
    expect(live.read().nodes).toEqual(before);
  });

  it("takes a group back when a step fails", async () => {
    await expect(
      runLiveStudioTool("studio_group", {
        steps: [
          { tool: "studio_add_layer", args: { kind: "headline" } },
          { tool: "studio_edit_layer", args: { ref: "$1", radius: 4 } },
        ],
      }),
    ).rejects.toThrow(/Step 2 of 2 .*no radius.*back as it was/s);
    expect(live.read().nodes).toEqual([]);
    expect(await live.mutations.flush()).toBe(true);
  });

  it("does not take back the user's work with a failed group", async () => {
    let added = false;
    live.mutations.commands.subscribeShowEdit(async () => {
      if (added) return;
      added = true;
      await live.mutations.addText({ role: "subtext" });
    });
    await expect(
      runLiveStudioTool("studio_group", {
        steps: [
          { tool: "studio_add_layer", args: { kind: "headline" } },
          { tool: "studio_edit_layer", args: { ref: "$9", x: 1 } },
        ],
      }),
    ).rejects.toThrow("still there");
    expect(live.read().nodes).toHaveLength(2);
  });

  it("pictures the slices asked for, without changing the board", async () => {
    pictures.length = 0;
    const { ref } = layer(
      await runLiveStudioTool("studio_add_layer", { kind: "headline", slice: 3 }),
    );
    await runLiveStudioTool("studio_picture", { ref });
    await runLiveStudioTool("studio_picture", { slice: 2 });
    const whole = await runLiveStudioTool("studio_picture", {});
    expect(pictures).toEqual([
      expect.objectContaining({ start: 2, count: 1 }),
      expect.objectContaining({ start: 1, count: 1 }),
      expect.objectContaining({ start: 0, count: 5 }),
    ]);
    expect(whole).toMatchObject({ slices: "1-5", pixelsPerPicturePixel: 10 });
  });
});
