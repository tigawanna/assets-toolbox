// @vitest-environment jsdom

import { describe, expect, it, vi } from "vite-plus/test";

import { createStudioCollections } from "../src/lib/studio-collections";
import { defaultBoard, type StudioSnapshot } from "../src/lib/studio";
import type { StudioHostApi } from "../src/ui/capabilities";
import { createStudioMutations } from "../src/ui/mutations";

function setup(loadStudio: () => Promise<StudioSnapshot>, renameBoard = vi.fn()) {
  const collections = createStudioCollections(`test:mutations:${crypto.randomUUID()}`);
  const api = { document: { loadStudio, renameBoard } } as unknown as StudioHostApi;
  return createStudioMutations({ projectId: "p_1234567890ab", collections, api });
}

const board = (name: string): StudioSnapshot => ({
  board: defaultBoard(name),
  nodes: [],
  events: [],
  assets: [],
});

describe("flush", () => {
  it("does not report unsaved work after a board fails to load", async () => {
    const mutations = setup(() => Promise.reject(new Error("Project not found")));
    await expect(mutations.hydrate()).rejects.toThrow("Project not found");
    await expect(mutations.reload()).rejects.toThrow("Project not found");
    expect(await mutations.flush()).toBe(true);
  });

  it("still reports a failed save, also after a failed reload", async () => {
    const load = vi.fn().mockResolvedValueOnce(board("Board")).mockRejectedValue(new Error("busy"));
    const mutations = setup(load, vi.fn().mockRejectedValue(new Error("disk full")));
    await mutations.hydrate();
    await expect(mutations.renameBoard({ name: "New" })).rejects.toThrow("disk full");
    await expect(mutations.reload()).rejects.toThrow("busy");
    expect(await mutations.flush()).toBe(false);
  });
});

describe("a board in a background tab", () => {
  it("opens again when its tab is shown again", async () => {
    const load = vi.fn().mockResolvedValue(board("Board"));
    const mutations = setup(load);
    expect(await mutations.hydrate()).toBe(true);
    // Hiding a tab runs its effect cleanups, but React keeps this same object.
    mutations.dispose();
    expect(await mutations.hydrate()).toBe(true);
    expect(mutations.isCurrent()).toBe(true);
  });

  it("ignores a load that finishes after the tab is hidden, then loads again", async () => {
    let finish: (snapshot: StudioSnapshot) => void = () => {};
    const load = vi
      .fn()
      .mockImplementationOnce(() => new Promise<StudioSnapshot>((resolve) => (finish = resolve)))
      .mockResolvedValue(board("Board"));
    const mutations = setup(load);
    const first = mutations.hydrate();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    mutations.dispose();
    const second = mutations.hydrate();
    finish(board("Old"));
    expect(await first).toBe(false);
    expect(await second).toBe(true);
  });
});
