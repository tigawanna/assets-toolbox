import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vite-plus/test";

import { encodeOpaquePng } from "@/lib/png";

describe("encodeOpaquePng", () => {
  it("writes 24-bit pixels that read back the same", async () => {
    const pixels = [
      [250, 0, 10],
      [5, 255, 20],
      [0, 1, 2],
      [128, 64, 32],
    ];
    const png = await encodeOpaquePng(
      new Uint8ClampedArray(pixels.flatMap((pixel) => [...pixel, 255])),
      2,
      2,
    );
    const file = Buffer.from(png!);
    expect(file.readUInt32BE(16)).toBe(2);
    expect(file.readUInt32BE(20)).toBe(2);
    expect([file[24], file[25]]).toEqual([8, 2]); // 8 bits, colour type 2: no alpha
    const rows = inflateSync(file.subarray(41, 41 + file.readUInt32BE(33)));
    const read = [0, 1].flatMap((y) => {
      const row = rows.subarray(y * 7, y * 7 + 7);
      const first = [...row.subarray(1, 4)];
      return [first, first.map((value, channel) => (value + row[4 + channel]!) & 255)];
    });
    expect(read).toEqual(pixels);
  });

  it("leaves see-through pictures alone", async () => {
    expect(await encodeOpaquePng(new Uint8ClampedArray([1, 2, 3, 254]), 1, 1)).toBeNull();
  });
});
