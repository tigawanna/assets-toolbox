import { clampCropTransform, type CropTransform } from "./model";

export interface PixelSize {
  width: number;
  height: number;
}

export interface SourceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The scale needed for the image to cover the output at zoom 1. Cropping never
 * letterboxes, so this is always the larger of the two axis ratios.
 */
export function coverScale(image: PixelSize, output: PixelSize, zoom = 1): number {
  if (image.width <= 0 || image.height <= 0) return 0;
  return Math.max(output.width / image.width, output.height / image.height) * zoom;
}

/**
 * The source rectangle drawn into the output. `crop.x` and `crop.y` pan within
 * the slack that zoom leaves; at zoom 1 the slack is zero on one axis.
 */
export function cropSourceRect(
  image: PixelSize,
  output: PixelSize,
  crop: Partial<CropTransform> | undefined,
): SourceRect {
  if (image.width <= 0 || image.height <= 0 || output.width <= 0 || output.height <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const transform = clampCropTransform(crop);
  const scale = coverScale(image, output, transform.zoom);
  const width = Math.min(image.width, output.width / scale);
  const height = Math.min(image.height, output.height / scale);
  const slackX = Math.max(0, image.width - width);
  const slackY = Math.max(0, image.height - height);
  return {
    x: slackX / 2 - (transform.x * slackX) / 2,
    y: slackY / 2 - (transform.y * slackY) / 2,
    width,
    height,
  };
}

/**
 * Translate a pointer drag measured in output pixels into a new crop. Dragging
 * right shows more of the image's left side, matching moving a physical photo.
 */
export function panCropTransform(
  image: PixelSize,
  output: PixelSize,
  crop: CropTransform,
  deltaX: number,
  deltaY: number,
): CropTransform {
  const transform = clampCropTransform(crop);
  const rect = cropSourceRect(image, output, transform);
  const slackX = Math.max(0, image.width - rect.width);
  const slackY = Math.max(0, image.height - rect.height);
  const scale = coverScale(image, output, transform.zoom);
  if (scale <= 0) return transform;
  return clampCropTransform({
    zoom: transform.zoom,
    x: slackX > 0 ? transform.x + deltaX / scale / (slackX / 2) : 0,
    y: slackY > 0 ? transform.y + deltaY / scale / (slackY / 2) : 0,
  });
}
