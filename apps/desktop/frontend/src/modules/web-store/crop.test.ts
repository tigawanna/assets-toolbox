import { describe, expect, it } from "vite-plus/test";

import { coverScale, cropSourceRect, panCropTransform } from "./crop";
import { clampCropTransform } from "./model";

const image = { width: 2000, height: 1000 };
const output = { width: 1280, height: 800 };

describe("crop geometry", () => {
  it("covers the output and centres the source window at 100%", () => {
    expect(coverScale(image, output)).toBe(0.8);
    expect(cropSourceRect(image, output, { zoom: 1, x: 0, y: 0 })).toEqual({
      x: 200,
      y: 0,
      width: 1600,
      height: 1000,
    });
  });

  it("zooms in from the centre", () => {
    expect(cropSourceRect(image, output, { zoom: 2, x: 0, y: 0 })).toEqual({
      x: 600,
      y: 250,
      width: 800,
      height: 500,
    });
  });

  it("pans to the edges of the available slack", () => {
    const right = cropSourceRect(image, output, { zoom: 2, x: 1, y: -1 });
    expect(right.x).toBe(0);
    expect(right.y).toBe(500);
    const left = cropSourceRect(image, output, { zoom: 2, x: -1, y: 1 });
    expect(left.x).toBe(1200);
    expect(left.y).toBe(0);
  });

  it("turns a drag in output pixels into pan offsets", () => {
    const panned = panCropTransform(image, output, { zoom: 2, x: 0, y: 0 }, 640, -320);
    expect(panned.x).toBeCloseTo(2 / 3, 5);
    expect(panned.y).toBeCloseTo(-4 / 5, 5);
  });

  it("clamps zoom and pan to safe values", () => {
    expect(clampCropTransform({ zoom: 9, x: -8, y: 4 })).toEqual({ zoom: 3, x: -1, y: 1 });
    expect(clampCropTransform({ zoom: 0.2, x: 0, y: 0 }).zoom).toBe(1);
  });
});
