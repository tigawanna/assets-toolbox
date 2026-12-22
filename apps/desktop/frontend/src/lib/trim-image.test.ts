import { describe, expect, it } from "vite-plus/test";

import { opaqueBounds } from "./trim-image";

function pixels(width: number, height: number, opaque: Array<[number, number]>) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of opaque) data[(y * width + x) * 4 + 3] = 255;
  return { data, width, height } as Pick<ImageData, "data" | "width" | "height">;
}

describe("opaqueBounds", () => {
  it("finds the drawn area inside transparent margins", () => {
    expect(
      opaqueBounds(
        pixels(10, 8, [
          [2, 3],
          [6, 5],
        ]),
      ),
    ).toEqual({ x: 2, y: 3, width: 5, height: 3 });
  });

  it("returns null for a fully transparent image", () => {
    expect(opaqueBounds(pixels(4, 4, []))).toBeNull();
  });
});
