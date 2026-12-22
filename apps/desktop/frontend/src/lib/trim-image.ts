/**
 * Crops an image to its non-transparent pixels, so a preview sizes the drawn
 * art the way the native generator does rather than the source's canvas or
 * SVG viewBox. Returns the original URL when there is nothing to trim or the
 * image cannot be read.
 */
export async function trimTransparent(src: string, maxSide = 512): Promise<string> {
  const image = new Image();
  image.decoding = "async";
  image.src = src;
  try {
    await image.decode();
  } catch {
    return src;
  }
  const naturalWidth = image.naturalWidth || maxSide;
  const naturalHeight = image.naturalHeight || maxSide;
  const scale = maxSide / Math.max(naturalWidth, naturalHeight);
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return src;
  context.drawImage(image, 0, 0, width, height);
  const bounds = opaqueBounds(context.getImageData(0, 0, width, height));
  if (!bounds || (bounds.width === width && bounds.height === height)) return src;
  const cropped = document.createElement("canvas");
  cropped.width = bounds.width;
  cropped.height = bounds.height;
  cropped
    .getContext("2d")
    ?.drawImage(
      canvas,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      bounds.width,
      bounds.height,
    );
  return cropped.toDataURL("image/png");
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The smallest rectangle holding every pixel with alpha above zero. */
export function opaqueBounds(pixels: Pick<ImageData, "data" | "width" | "height">): Bounds | null {
  const { data, width, height } = pixels;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}
