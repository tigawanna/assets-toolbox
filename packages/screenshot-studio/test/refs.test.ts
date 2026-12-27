import { describe, expect, it } from "vite-plus/test";

import { bandSelectionId, sliceSelectionId } from "../src/lib/bands";
import { parseStudioRef, studioRef } from "../src/lib/refs";
import {
  boardCollections,
  collectionSelectionId,
  patchCollection,
  revealCamera,
} from "../src/lib/scenes";
import { createTextNode, defaultBoard, writeBoardFill } from "../src/lib/studio";

const PROJECT = "p_1234567890ab";
const board = defaultBoard("Board");
const strip = boardCollections(board)[0]!;

describe("studio refs", () => {
  it("names layers, strips and slices, and reads them back", () => {
    const node = createTextNode(board, "headline");
    const layer = studioRef(PROJECT, node.id, board, [node]);
    expect(layer).toBe(`screenshot-studio/${PROJECT}/layer/${node.id}`);
    expect(parseStudioRef(` ${layer}\n`)).toEqual({
      projectId: PROJECT,
      kind: "layer",
      id: node.id,
    });

    const whole = studioRef(PROJECT, collectionSelectionId(strip.id), board, []);
    expect(parseStudioRef(whole)).toEqual({ projectId: PROJECT, kind: "strip", id: strip.id });

    const slice = studioRef(PROJECT, sliceSelectionId(strip.id, 1), board, []);
    expect(slice).toMatch(/\/slice\/2$/);
    expect(parseStudioRef(slice)?.slices).toEqual({ start: 1, count: 1 });
  });

  it("names every slice a painted background covers", () => {
    const background = writeBoardFill({
      color: "#000000",
      bands: [{ id: "band-1", start: 0, count: 2, color: "#ffffff" }],
    });
    const painted = patchCollection(board, strip.id, { background });
    const ref = studioRef(PROJECT, bandSelectionId("band-1"), painted, []);
    expect(ref).toMatch(/\/slice\/1-2$/);
    expect(parseStudioRef(ref)?.slices).toEqual({ start: 0, count: 2 });
  });

  it("rejects anything else", () => {
    for (const value of [
      "text-1",
      "screenshot-studio/p_1",
      "screenshot-studio/p_1/strip/a/slice/0",
    ]) {
      expect(parseStudioRef(value)).toBeNull();
    }
  });
});

describe("revealCamera", () => {
  const viewport = { width: 1000, height: 800 };
  const camera = { zoom: 0.5, pan: { x: 0, y: 0 } };

  it("stays still when the layer is already in view", () => {
    expect(revealCamera(camera, { x: 400, y: 400, width: 300, height: 200 }, viewport)).toBe(
      camera,
    );
  });

  it("pans at the same zoom to a layer out of view", () => {
    const next = revealCamera(camera, { x: 4000, y: 400, width: 300, height: 200 }, viewport);
    expect(next.zoom).toBe(0.5);
    expect(4150 * next.zoom + next.pan.x).toBe(500);
  });

  it("does not zoom in on something small, not even a flat line", () => {
    expect(revealCamera(camera, { x: 400, y: 400, width: 20, height: 0 }, viewport)).toBe(camera);
    const next = revealCamera(camera, { x: 4000, y: 400, width: 20, height: 0 }, viewport);
    expect(next.zoom).toBe(0.5);
    expect(4010 * next.zoom + next.pan.x).toBe(500);
  });

  it("zooms out for a layer too large to fit", () => {
    const next = revealCamera(camera, { x: 0, y: 0, width: 4000, height: 900 }, viewport);
    expect(next.zoom).toBeCloseTo((1000 - 112) / 4000);
  });
});
