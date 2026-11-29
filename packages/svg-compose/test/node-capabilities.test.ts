import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { nodeCapabilities } from "../src/host/node-capabilities";
import { LEGACY_LOCAL_KEY } from "../src/lib/workspace";

const input = {
  name: "Untitled",
  svg: '<rect width="10" height="10"/>',
  viewport: { zoom: 1, tx: 0, ty: 0 },
};
const saved = { ...input, id: "draft", updatedAt: "2026-11-28T10:00:00.000Z" };

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("standalone node host", () => {
  it("ignores project ids and keeps using the generic workspace API", async () => {
    const response = () =>
      new Response(JSON.stringify({ document: saved }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const fetchMock = vi.fn().mockResolvedValueOnce(response()).mockResolvedValueOnce(response());
    vi.stubGlobal("fetch", fetchMock);

    expect(await nodeCapabilities.workspace.id("p_a1b2c3d4e5f6")).toBe("");
    expect(await nodeCapabilities.workspace.load("p_a1b2c3d4e5f6")).toEqual(saved);
    expect(await nodeCapabilities.workspace.save(input, "p_a1b2c3d4e5f6")).toEqual(saved);
    expect(fetchMock).toHaveBeenCalledWith("/api/workspace", expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workspace",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("migrates a legacy global backup into the standalone namespace", () => {
    localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify({ ...saved, id: "local" }));

    expect(nodeCapabilities.backup.load()?.svg).toBe(input.svg);
    expect(localStorage.getItem(LEGACY_LOCAL_KEY)).toBeNull();
    expect(nodeCapabilities.backup.save(input)).toEqual(
      expect.objectContaining({ svg: input.svg }),
    );
  });
});
