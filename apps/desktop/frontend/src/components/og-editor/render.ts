// Canvas rendering and CSS-variable helpers for OG layers.

import { type ShapeLayer, type Layer, type StyleVars, FONT_STACK } from "./types";

export function normalizeHex(value: string, fallback = "#000000"): string {
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, red, green, blue] = trimmed;
    return `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase();
  }
  return fallback;
}

export function traceRoundRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.arcTo(x + width, y, x + width, y + r, r);
  context.lineTo(x + width, y + height - r);
  context.arcTo(x + width, y + height, x + width - r, y + height, r);
  context.lineTo(x + r, y + height);
  context.arcTo(x, y + height, x, y + height - r, r);
  context.lineTo(x, y + r);
  context.arcTo(x, y, x + r, y, r);
  context.closePath();
}

export function splitLongWord(
  context: CanvasRenderingContext2D,
  word: string,
  maxWidth: number,
): string[] {
  const parts: string[] = [];
  let current = "";
  for (const character of word) {
    if (current && context.measureText(current + character).width > maxWidth) {
      parts.push(current);
      current = character;
    } else {
      current += character;
    }
  }
  if (current) parts.push(current);
  return parts;
}

export function wrapLines(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
): string[] {
  const maxWidth = Math.max(1, width);
  const lines: string[] = [];

  for (const paragraph of text.split("\n")) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }

    let line = "";
    for (const word of words) {
      if (context.measureText(word).width > maxWidth) {
        if (line) {
          lines.push(line);
          line = "";
        }
        const chunks = splitLongWord(context, word, maxWidth);
        lines.push(...chunks.slice(0, -1));
        line = chunks.at(-1) ?? "";
        continue;
      }
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }

  return lines.length > 0 ? lines : [""];
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  if (image.complete && image.naturalWidth > 0) return image;
  if (typeof image.decode === "function") {
    try {
      await image.decode();
      return image;
    } catch {
      // Fall through to the load events, which also cover stale decode failures.
    }
  }
  await new Promise<void>((resolve, reject) => {
    if (image.complete) {
      if (image.naturalWidth > 0) resolve();
      else reject(new Error("An image could not be loaded."));
      return;
    }
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("An image could not be loaded."));
  });
  return image;
}

export function drawCover(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const sourceWidth = image.naturalWidth;
  const sourceHeight = image.naturalHeight;
  if (sourceWidth <= 0 || sourceHeight <= 0 || width <= 0 || height <= 0) return;

  let cropWidth = sourceWidth;
  let cropHeight = sourceHeight;
  if (sourceWidth / sourceHeight > width / height) {
    cropWidth = sourceHeight * (width / height);
  } else {
    cropHeight = sourceWidth / (width / height);
  }
  context.drawImage(
    image,
    (sourceWidth - cropWidth) / 2,
    (sourceHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    x,
    y,
    width,
    height,
  );
}

export function applyShapeFill(context: CanvasRenderingContext2D, layer: ShapeLayer): void {
  const gradient = layer.fillGradient;
  if (!gradient) {
    context.fillStyle = layer.fill;
    return;
  }
  const angle = (gradient.angle * Math.PI) / 180;
  const centerX = layer.x + layer.width / 2;
  const centerY = layer.y + layer.height / 2;
  const deltaX = Math.sin(angle) * (layer.width / 2);
  const deltaY = -Math.cos(angle) * (layer.height / 2);
  const fill = context.createLinearGradient(
    centerX - deltaX,
    centerY - deltaY,
    centerX + deltaX,
    centerY + deltaY,
  );
  const clampStop = (value: number | undefined, fallback: number) =>
    Math.min(1, Math.max(0, (Number.isFinite(value) ? (value as number) : fallback) / 100));
  fill.addColorStop(clampStop(gradient.startPosition, 0), gradient.start);
  if (gradient.middle) {
    fill.addColorStop(clampStop(gradient.middle.position, 50), gradient.middle.color);
  }
  fill.addColorStop(clampStop(gradient.endPosition, 100), gradient.end);
  context.fillStyle = fill;
}

async function drawLayer(context: CanvasRenderingContext2D, layer: Layer): Promise<void> {
  const width = Math.max(0, layer.width);
  const height = Math.max(0, layer.height);
  if (width === 0 || height === 0) return;

  const image = layer.kind === "image" ? await loadImage(layer.src) : null;
  const shapeImage =
    (layer.kind === "rect" || layer.kind === "ellipse") && layer.fillImage
      ? await loadImage(layer.fillImage).catch(() => null)
      : null;
  context.save();
  // Canvas path state is not restored by save()/restore(), so each layer needs
  // a fresh path or later shapes would refill earlier ones.
  context.beginPath();
  try {
    if (layer.kind === "rect") {
      traceRoundRect(context, layer.x, layer.y, width, height, layer.radius);
      if (shapeImage) {
        context.clip();
        drawCover(context, shapeImage, layer.x, layer.y, width, height);
      } else {
        applyShapeFill(context, layer);
        context.fill();
      }
    } else if (layer.kind === "ellipse") {
      context.beginPath();
      context.ellipse(
        layer.x + width / 2,
        layer.y + height / 2,
        width / 2,
        height / 2,
        0,
        0,
        Math.PI * 2,
      );
      if (shapeImage) {
        context.clip();
        drawCover(context, shapeImage, layer.x, layer.y, width, height);
      } else {
        applyShapeFill(context, layer);
        context.fill();
      }
    } else if (layer.kind === "image" && image) {
      drawCover(context, image, layer.x, layer.y, width, height);
    } else if (layer.kind === "text") {
      context.font = `${layer.fontWeight} ${layer.fontSize}px ${FONT_STACK}`;
      context.textBaseline = "top";
      context.fillStyle = "#ffffff";
      context.fillStyle = layer.color;
      const lineHeight = layer.fontSize * layer.lineHeight;
      const lines = wrapLines(context, layer.text, width);
      lines.forEach((line, index) => {
        const lineWidth = context.measureText(line).width;
        let offset = 0;
        if (layer.align === "center") offset = (width - lineWidth) / 2;
        else if (layer.align === "right") offset = width - lineWidth;
        context.fillText(line, layer.x + Math.max(0, offset), layer.y + index * lineHeight);
      });
    }
  } finally {
    context.restore();
  }
}

export async function renderOgLayers(
  layers: Layer[],
  width: number,
  height: number,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) return "";
  for (const layer of layers) await drawLayer(context, layer);
  return canvas.toDataURL("image/png");
}

/** A plain-text handoff so an agent can reproduce the current card. */
export function describeOgDesign(layers: Layer[], width: number, height: number): string {
  const lines = [
    "Hi agent — here is an Open Graph card design from Assets Toolbox. Recreate it with the same layers, positions, sizes and colours.",
    `Canvas: ${width} × ${height}px. Layers are listed back to front; coordinates and sizes are in canvas pixels.`,
    "",
  ];
  layers.forEach((layer, index) => {
    const base = `${index + 1}. ${layer.name} — ${layer.kind}, x ${layer.x}, y ${layer.y}, ${layer.width}×${layer.height}`;
    if (layer.kind === "text") {
      lines.push(
        `${base}, text "${layer.text}", font ${layer.fontSize}px weight ${layer.fontWeight}, line height ${layer.lineHeight}, align ${layer.align}, colour ${layer.color}.`,
      );
    } else if (layer.kind === "image") {
      const source = layer.src.startsWith("data:") ? "embedded image" : layer.src;
      lines.push(`${base}, source ${source}.`);
    } else {
      let fill = `fill ${layer.fill}`;
      if (layer.fillImage) fill = `${fill} with image`;
      if (layer.fillGradient) {
        fill = `gradient ${layer.fillGradient.start} to ${layer.fillGradient.end} at ${layer.fillGradient.angle}°`;
      }
      lines.push(`${base}, ${fill}, radius ${layer.radius}.`);
    }
  });
  lines.push("", `Export the finished card as a ${width} × ${height} PNG named og-image.png.`);
  return lines.join("\n");
}

export function layerVars(layer: Layer, scale: number): StyleVars {
  const base: StyleVars = {
    "--og-x": `${layer.x * scale}px`,
    "--og-y": `${layer.y * scale}px`,
    "--og-w": `${layer.width * scale}px`,
    "--og-h": `${layer.height * scale}px`,
  };
  if (layer.kind === "text") {
    return {
      ...base,
      "--og-color": layer.color,
      "--og-font-size": `${layer.fontSize * scale}px`,
      "--og-font-weight": String(layer.fontWeight),
      "--og-line-height": String(layer.lineHeight),
      "--og-align": layer.align,
    };
  }
  if (layer.kind === "image") return base;
  const gradientStyle = layer.fillGradient;
  const gradient = gradientStyle
    ? `linear-gradient(${gradientStyle.angle}deg, ${gradientStyle.start} ${gradientStyle.startPosition ?? 0}%${
        gradientStyle.middle
          ? `, ${gradientStyle.middle.color} ${gradientStyle.middle.position}%`
          : ""
      }, ${gradientStyle.end} ${gradientStyle.endPosition ?? 100}%)`
    : "none";
  return {
    ...base,
    "--og-fill": layer.fill,
    "--og-fill-image": layer.fillImage ? `url("${layer.fillImage}")` : gradient,
    "--og-radius": `${layer.radius * scale}px`,
  };
}
