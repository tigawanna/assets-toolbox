import { concat, crc32 } from "@/lib/files";

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function bigEndian(value: number): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([new TextEncoder().encode(type), data]);
  return concat([bigEndian(data.length), body, bigEndian(crc32(body))]);
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * A 24-bit PNG from canvas pixels. A canvas always writes an alpha channel, and Google Play asks for a feature
 * graphic without one. Returns null when something is see-through, because then the alpha matters.
 */
export async function encodeOpaquePng(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8Array | null> {
  for (let index = 3; index < rgba.length; index += 4) {
    if (rgba[index] !== 255) return null;
  }
  const stride = width * 3 + 1;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    rows[row] = 1; // "Sub": each byte minus the same channel of the pixel before it, which compresses better.
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const to = row + 1 + x * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        const before = x === 0 ? 0 : rgba[from + channel - 4]!;
        rows[to + channel] = rgba[from + channel]! - before;
      }
    }
  }
  const header = concat([bigEndian(width), bigEndian(height), new Uint8Array([8, 2, 0, 0, 0])]);
  return concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", await deflate(rows)),
    chunk("IEND", new Uint8Array()),
  ]);
}
