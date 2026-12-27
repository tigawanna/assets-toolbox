import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  getDocument: vi.fn(),
  saveDocument: vi.fn(),
  activeProjectId: null as string | null,
}));

vi.mock("./projects/client", () => ({
  getActiveProjectId: () => state.activeProjectId,
  getProjectClient: () => ({
    getDocument: state.getDocument,
    saveDocument: state.saveDocument,
  }),
}));

import { clearComposeWorkspaceBackup, svgComposeCapabilities } from "./svg-compose-capabilities";
import type { WorkspaceInput } from "@tigawanna/svg-compose/ui";

const PROJECT_ID = "p_a1b2c3d4e5f6";
const input: WorkspaceInput = {
  name: "Untitled",
  svg: '<rect width="10" height="10"/>',
  viewport: { zoom: 1, tx: 0, ty: 0 },
};
const updatedAt = "2026-11-28T10:00:00.000Z";
const record = (data: unknown, id = PROJECT_ID) => ({
  projectId: id,
  tool: "compose",
  data,
  updatedAt,
});
const nativeWindow = window as Window & {
  go?: {
    main?: {
      App?: {
        WorkspaceID?: () => Promise<string>;
        LoadWorkspace?: () => unknown;
        SaveWorkspace?: (document: unknown) => unknown;
      };
    };
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  state.activeProjectId = null;
  delete nativeWindow.go;
  localStorage.clear();
  delete (navigator as unknown as { sendBeacon?: unknown }).sendBeacon;
});

describe("desktop Compose workspace scope", () => {
  it("prefers the supplied project id, then the active project, then the native hash", async () => {
    expect(await svgComposeCapabilities.workspace.id(PROJECT_ID)).toBe(PROJECT_ID);
    expect(await svgComposeCapabilities.workspace.id("not-a-project")).toBe("");

    state.activeProjectId = "p_b2c3d4e5f6a7";
    expect(await svgComposeCapabilities.workspace.id()).toBe(state.activeProjectId);

    state.activeProjectId = null;
    nativeWindow.go = {
      main: { App: { WorkspaceID: vi.fn().mockResolvedValue("workspace-hash") } },
    };
    expect(await svgComposeCapabilities.workspace.id()).toBe("workspace-hash");
  });

  it("loads and saves documents through the project document API", async () => {
    state.getDocument.mockResolvedValue(record(input));
    state.saveDocument.mockResolvedValue(record(input));

    expect(await svgComposeCapabilities.workspace.load(PROJECT_ID)).toEqual({
      ...input,
      id: PROJECT_ID,
      updatedAt,
    });
    expect(state.getDocument).toHaveBeenCalledWith(PROJECT_ID, "compose");

    const saved = await svgComposeCapabilities.workspace.save(input, PROJECT_ID);
    expect(state.saveDocument).toHaveBeenCalledWith(PROJECT_ID, "compose", input, {
      base: updatedAt,
    });
    expect(saved.updatedAt).toBe(updatedAt);
    expect(saved.id).toBe(PROJECT_ID);
  });

  it("rejects invalid project documents instead of hydrating them", async () => {
    state.getDocument.mockResolvedValue(record({ ...input, viewport: null }));
    expect(await svgComposeCapabilities.workspace.load(PROJECT_ID)).toBeNull();

    state.saveDocument.mockResolvedValue(record({ ...input, viewport: null }));
    await expect(svgComposeCapabilities.workspace.save(input, PROJECT_ID)).rejects.toThrow(
      "invalid document",
    );
  });

  it("keeps the native and HTTP workspaces as legacy migration shims", async () => {
    const document = { ...input, id: "draft", updatedAt };
    const LoadWorkspace = vi.fn().mockResolvedValue(document);
    const SaveWorkspace = vi.fn().mockResolvedValue(document);
    nativeWindow.go = { main: { App: { LoadWorkspace, SaveWorkspace } } };

    expect(await svgComposeCapabilities.workspace.load("")).toEqual(document);
    expect(await svgComposeCapabilities.workspace.save(input, "")).toEqual(document);
    expect(SaveWorkspace).toHaveBeenCalledWith({ ...input, id: "draft", updatedAt: "" });
    expect(state.getDocument).not.toHaveBeenCalled();

    delete nativeWindow.go;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ document }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ document }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(await svgComposeCapabilities.workspace.load("")).toEqual(document);
    expect(await svgComposeCapabilities.workspace.save(input, "")).toEqual(document);
    expect(fetchMock).toHaveBeenCalledWith("/api/workspace", expect.anything());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/workspace",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("backups up and clears project keys without touching the global shim", () => {
    const beacon = vi.fn();
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: beacon });

    svgComposeCapabilities.lifecycle.flushOnHide?.(input, PROJECT_ID);
    expect(localStorage.getItem(`svg-compose:workspace:v1:${PROJECT_ID}`)).toBeTruthy();
    expect(beacon).not.toHaveBeenCalled();

    svgComposeCapabilities.lifecycle.flushOnHide?.(input, "");
    expect(beacon).toHaveBeenCalledWith("/api/workspace", expect.anything());

    clearComposeWorkspaceBackup(PROJECT_ID);
    expect(localStorage.getItem(`svg-compose:workspace:v1:${PROJECT_ID}`)).toBeNull();
  });
});
