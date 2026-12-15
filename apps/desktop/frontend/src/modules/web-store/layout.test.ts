import { describe, expect, it } from "vite-plus/test";

import {
  applyLayoutDrag,
  clampSceneOffset,
  createScene,
  defaultSceneLayout,
  isSceneLayoutEmpty,
  LAYOUT_OFFSET_LIMIT,
  normalizeDocument,
  normalizeSceneLayout,
} from "./model";

describe("scene layout", () => {
  it("starts with every element at its automatic position", () => {
    const layout = defaultSceneLayout();
    expect(isSceneLayoutEmpty(layout)).toBe(true);
    expect(layout.headline).toEqual({ x: 0, y: 0 });
  });

  it("normalises missing, partial and malformed offsets", () => {
    const layout = normalizeSceneLayout({
      headline: { x: 0.2, y: -0.1 },
      card: { x: Number.NaN },
    });
    expect(layout.headline).toEqual({ x: 0.2, y: -0.1 });
    expect(layout.card).toEqual({ x: 0, y: 0 });
    expect(layout.brand).toEqual({ x: 0, y: 0 });
  });

  it("clamps offsets so an element cannot leave the canvas", () => {
    expect(clampSceneOffset({ x: 9, y: -9 })).toEqual({
      x: LAYOUT_OFFSET_LIMIT,
      y: -LAYOUT_OFFSET_LIMIT,
    });
  });

  it("moves one element without touching the others", () => {
    const moved = applyLayoutDrag(defaultSceneLayout(), "subtext", { x: 0.1, y: 0.05 });
    expect(moved.subtext).toEqual({ x: 0.1, y: 0.05 });
    expect(moved.headline).toEqual({ x: 0, y: 0 });
    expect(isSceneLayoutEmpty(moved)).toBe(false);
  });

  it("applies a drag delta to the layout captured when the drag started", () => {
    const start = applyLayoutDrag(defaultSceneLayout(), "card", { x: 0.2, y: 0 });
    expect(applyLayoutDrag(start, "card", { x: 0.1, y: 0 }).card.x).toBeCloseTo(0.3);
  });

  it("round-trips saved layouts through document normalisation", () => {
    const scene = createScene({
      layout: { ...defaultSceneLayout(), brand: { x: 0.3, y: -0.2 } },
    });
    const loaded = normalizeDocument({ scenes: [scene] });
    expect(loaded.scenes[0]?.layout.brand).toEqual({ x: 0.3, y: -0.2 });
    expect(loaded.scenes[0]?.layout.card).toEqual({ x: 0, y: 0 });
  });
});
