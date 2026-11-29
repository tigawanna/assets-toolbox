// @vitest-environment jsdom

import { defaultBoard, type StudioSnapshot } from "@tigawanna/screenshot-studio/core";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => {
  const documents = new Map<string, { data: unknown; updatedAt: string }>();
  const getDocument = vi.fn(async (projectId: string, tool: string) => {
    const stored = documents.get(`${projectId}:${tool}`);
    return stored === undefined ? null : { projectId, tool, ...stored };
  });
  const saveDocument = vi.fn(async (projectId: string, tool: string, data: unknown) => {
    const record = { projectId, tool, data, updatedAt: new Date().toISOString() };
    documents.set(`${projectId}:${tool}`, record);
    return record;
  });
  const addAsset = vi.fn(async () => ({ id: "a_0000000000000000" }));
  return { documents, getDocument, saveDocument, addAsset };
});

vi.mock("../projects/client", () => ({
  getProjectClient: () => ({
    getDocument: state.getDocument,
    saveDocument: state.saveDocument,
    addAsset: state.addAsset,
  }),
}));

import {
  addAsset,
  addText,
  createBoard,
  loadStudio,
  patchBoard,
  putStudio,
  resetStudioDocumentMigrations,
  studioBackendFor,
  studioDocumentKey,
} from "./browser-fns";
import { installIndexedDB } from "./indexeddb";
import {
  readProject as readStoredProject,
  resetProjectStorage,
  writeProject as writeStoredProject,
} from "./project-db";

const PROJECT_ID = "p_1234567890ab";
const LEGACY_TIME = "2024-01-01T00:00:00.000Z";

installIndexedDB();

function snapshot(name: string): StudioSnapshot {
  return { board: defaultBoard(name), nodes: [], events: [], assets: [] };
}

beforeEach(async () => {
  localStorage.clear();
  state.documents.clear();
  state.getDocument.mockClear();
  state.saveDocument.mockClear();
  state.addAsset.mockClear();
  resetStudioDocumentMigrations();
  await resetProjectStorage();
});

describe("Studio document key and backend derivation", () => {
  it("maps root projects to the generic studio document", () => {
    expect(studioBackendFor(PROJECT_ID)).toBe("document");
    expect(studioDocumentKey(PROJECT_ID)).toEqual({ projectId: PROJECT_ID, tool: "studio" });
  });

  it("keeps standalone board ids and the default id on the legacy path", () => {
    expect(studioBackendFor("a1b2c3d4")).toBe("legacy");
    expect(studioBackendFor(undefined)).toBe("legacy");
    expect(studioBackendFor("")).toBe("legacy");
  });
});

describe("Studio IndexedDB migration", () => {
  it("imports an existing snapshot once and never writes it back to IndexedDB", async () => {
    const legacy = snapshot("Legacy board");
    await writeStoredProject(PROJECT_ID, legacy, LEGACY_TIME);

    const loaded = await loadStudio({ data: { projectId: PROJECT_ID } });
    expect(loaded.board.name).toBe("Legacy board");
    expect(state.getDocument).toHaveBeenCalledWith(PROJECT_ID, "studio");
    expect(state.saveDocument).toHaveBeenCalledTimes(1);
    expect(state.saveDocument).toHaveBeenCalledWith(PROJECT_ID, "studio", legacy);

    await loadStudio({ data: { projectId: PROJECT_ID } });
    expect(state.saveDocument).toHaveBeenCalledTimes(1);

    const stored = await readStoredProject(PROJECT_ID);
    expect(stored?.updatedAt).toBe(LEGACY_TIME);
    expect(stored?.snapshot.board.name).toBe("Legacy board");
  });

  it("prefers an existing document and leaves the IndexedDB source untouched", async () => {
    state.documents.set(`${PROJECT_ID}:studio`, {
      data: snapshot("Document board"),
      updatedAt: LEGACY_TIME,
    });
    await writeStoredProject(PROJECT_ID, snapshot("Legacy board"), LEGACY_TIME);

    const loaded = await loadStudio({ data: { projectId: PROJECT_ID } });
    expect(loaded.board.name).toBe("Document board");
    expect(state.saveDocument).not.toHaveBeenCalled();
    expect((await readStoredProject(PROJECT_ID))?.snapshot.board.name).toBe("Legacy board");
  });

  it("starts from an empty snapshot when neither store has data", async () => {
    const loaded = await loadStudio({ data: { projectId: PROJECT_ID } });
    expect(loaded.board.name).toBe("Untitled");
    expect(state.saveDocument).not.toHaveBeenCalled();
  });
});

describe("Studio document client delegation", () => {
  it("routes board, node and asset mutations through saveDocument with a full snapshot", async () => {
    const added = await addText({ data: { projectId: PROJECT_ID, role: "headline" } });
    expect(state.saveDocument).toHaveBeenLastCalledWith(
      PROJECT_ID,
      "studio",
      expect.objectContaining({ nodes: [expect.objectContaining({ type: "text" })] }),
    );

    const patched = await patchBoard({ data: { projectId: PROJECT_ID, name: "Renamed" } });
    expect(patched.board.name).toBe("Renamed");
    expect(state.saveDocument).toHaveBeenLastCalledWith(
      PROJECT_ID,
      "studio",
      expect.objectContaining({ board: expect.objectContaining({ name: "Renamed" }) }),
    );

    const replaced = await putStudio({ data: { projectId: PROJECT_ID, snapshot: added } });
    expect(replaced).toBe(added);
    expect(state.saveDocument).toHaveBeenLastCalledWith(PROJECT_ID, "studio", added);

    const data = "data:image/png;base64,AA==";
    const withAsset = await addAsset({
      data: { projectId: PROJECT_ID, name: "logo.png", mime: "image/png", data },
    });
    expect(withAsset.assets.at(-1)).toMatchObject({ name: "logo.png", data });
    expect(state.saveDocument).toHaveBeenLastCalledWith(
      PROJECT_ID,
      "studio",
      expect.objectContaining({
        assets: expect.arrayContaining([expect.objectContaining({ data })]),
      }),
    );
    expect(state.addAsset).not.toHaveBeenCalled();
    expect(await readStoredProject(PROJECT_ID)).toBeNull();
  });

  it("keeps standalone boards on the IndexedDB path", async () => {
    const board = await createBoard({ data: { name: "Standalone" } });
    await addText({ data: { projectId: board.id, role: "headline" } });

    expect(state.getDocument).not.toHaveBeenCalled();
    expect(state.saveDocument).not.toHaveBeenCalled();
    expect((await readStoredProject(board.id))?.snapshot.nodes).toHaveLength(1);
  });
});
