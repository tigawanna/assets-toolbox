import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  LEGACY_LOCAL_KEY,
  localWorkspaceKey,
  loadWorkspaceFromLocal,
  migrateLegacyWorkspaceBackup,
  saveWorkspaceToLocal,
  STANDALONE_WORKSPACE_ID,
} from "../src/lib/workspace";

const sample = {
  name: "Untitled",
  svg: '<g id="icon"><rect width="10" height="10"/></g>',
  viewport: { zoom: 1.5, tx: 20, ty: -5 },
};

const legacy = (svg: string) => ({
  ...sample,
  svg,
  id: "local",
  updatedAt: "2026-11-20T10:00:00.000Z",
});

afterEach(() => {
  localStorage.clear();
});

describe("workspace key derivation", () => {
  it("namespaces each project and keeps a dedicated standalone key", () => {
    expect(localWorkspaceKey("p_a1b2c3d4e5f6")).toBe("svg-compose:workspace:v1:p_a1b2c3d4e5f6");
    expect(localWorkspaceKey("workspace-hash")).toBe("svg-compose:workspace:v1:workspace-hash");
    expect(localWorkspaceKey("")).toBe(`svg-compose:workspace:v1:${STANDALONE_WORKSPACE_ID}`);
  });

  it("isolates backups by project and never writes the legacy global key", () => {
    const first = saveWorkspaceToLocal(sample, { workspaceId: "p_a1b2c3d4e5f6" });
    const second = saveWorkspaceToLocal(
      { ...sample, svg: "<circle/>" },
      { workspaceId: "p_b2c3d4e5f6a7" },
    );

    expect(loadWorkspaceFromLocal("p_a1b2c3d4e5f6")).toEqual(first);
    expect(loadWorkspaceFromLocal("p_b2c3d4e5f6a7")).toEqual(second);
    expect(localStorage.getItem(LEGACY_LOCAL_KEY)).toBeNull();
    expect(localStorage.length).toBe(2);
  });
});

describe("legacy workspace migration", () => {
  it("moves the global backup into the first project that loads it", () => {
    localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(legacy("<rect/>")));

    expect(loadWorkspaceFromLocal("p_a1b2c3d4e5f6")?.svg).toBe("<rect/>");
    expect(localStorage.getItem(LEGACY_LOCAL_KEY)).toBeNull();
    expect(loadWorkspaceFromLocal("p_b2c3d4e5f6a7")).toBeNull();
  });

  it("writes the migrated document under the project key", () => {
    localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(legacy("<circle/>")));
    const migrated = migrateLegacyWorkspaceBackup("p_a1b2c3d4e5f6");

    expect(migrated?.svg).toBe("<circle/>");
    expect(loadWorkspaceFromLocal("p_a1b2c3d4e5f6")).toEqual(migrated);
  });

  it("drops a stale global key when the project already has a backup", () => {
    const current = saveWorkspaceToLocal(
      { ...sample, svg: "<path/>" },
      {
        workspaceId: "p_a1b2c3d4e5f6",
      },
    );
    localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(legacy("<rect/>")));

    expect(loadWorkspaceFromLocal("p_a1b2c3d4e5f6")).toEqual(current);
    expect(localStorage.getItem(LEGACY_LOCAL_KEY)).toBeNull();
    expect(loadWorkspaceFromLocal("p_b2c3d4e5f6a7")).toBeNull();
  });

  it("migrates into the standalone namespace for hosts without a project id", () => {
    localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(legacy("<rect/>")));

    expect(loadWorkspaceFromLocal()?.svg).toBe("<rect/>");
    expect(loadWorkspaceFromLocal(STANDALONE_WORKSPACE_ID)?.svg).toBe("<rect/>");
    expect(localStorage.getItem(LEGACY_LOCAL_KEY)).toBeNull();
  });

  it("ignores malformed legacy data", () => {
    localStorage.setItem(LEGACY_LOCAL_KEY, "not json");

    expect(loadWorkspaceFromLocal("p_a1b2c3d4e5f6")).toBeNull();
  });
});
