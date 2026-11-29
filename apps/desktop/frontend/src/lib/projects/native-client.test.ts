import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { createNativeProjectClient } from "./native-client";
import type { ProjectSummary } from "./types";

const project: ProjectSummary = {
  id: "p_a1b2c3d4e5f6",
  name: "sync",
  updatedAt: "2026-01-01T00:00:00.000Z",
  path: "/home/dennis/work/sync",
  counts: { assets: 2, tools: 3 },
};

function mockFetch(response: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status < 400,
    status,
    text: async () => JSON.stringify(response),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("native project client folder operations", () => {
  it("discovers a folder without writing to it", async () => {
    const fetchMock = mockFetch({ exists: true, registered: false, name: "sync" });
    const result = await createNativeProjectClient().discoverProject("/home/dennis/work/sync");

    expect(result).toEqual({ exists: true, registered: false, name: "sync" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/discover",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ path: "/home/dennis/work/sync" }),
      }),
    );
  });

  it("passes the create flag when opening a folder", async () => {
    const fetchMock = mockFetch({ project, created: true });
    const result = await createNativeProjectClient().openProjectPath(
      "/home/dennis/work/sync",
      true,
    );

    expect(result).toEqual(project);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/projects/open-path",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ path: "/home/dennis/work/sync", create: true }),
      }),
    );
  });

  it("surfaces server errors", async () => {
    mockFetch({ error: "No toolbox in this folder" }, 404);
    await expect(
      createNativeProjectClient().openProjectPath("/home/dennis/work/sync", false),
    ).rejects.toThrow("No toolbox in this folder");
  });
});
