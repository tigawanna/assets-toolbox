import { cropSourceRect } from "./crop";
import type { CropTransform, SceneElement, SceneLayout, WebStoreScene } from "./model";
import type { WebStoreAssetSpec } from "./presets";

const FONT =
  '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", Roboto, "Noto Sans", Ubuntu, Cantarell, "Helvetica Neue", Arial, sans-serif';

const MONO =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace';

export interface CompositionImages {
  screenshot?: HTMLImageElement | null;
  logo?: HTMLImageElement | null;
}

export interface CompositionOptions {
  brandName: string;
  website: string;
  showBrowserChrome: boolean;
}

export interface CompositionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where each movable element ended up, in canvas pixels. */
export type CompositionTargets = Record<SceneElement, CompositionRect>;

const EMPTY_RECT: CompositionRect = { x: 0, y: 0, width: 0, height: 0 };

interface TextLayout {
  lines: string[];
  size: number;
  lineHeight: number;
}

/** Layout offsets are fractions of the canvas, so they scale with every size. */
function elementOffset(
  layout: SceneLayout | undefined,
  element: SceneElement,
  width: number,
  height: number,
): { dx: number; dy: number } {
  const offset = layout?.[element] ?? { x: 0, y: 0 };
  return { dx: offset.x * width, dy: offset.y * height };
}

function textTarget(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  maxWidth: number,
  align: "left" | "center" = "left",
): CompositionRect {
  if (lines.length === 0) return EMPTY_RECT;
  let widest = 0;
  for (const line of lines) widest = Math.max(widest, ctx.measureText(line).width);
  const width = Math.min(Math.max(24, widest), maxWidth);
  return {
    x: align === "center" ? x - width / 2 : x,
    y,
    width,
    height: Math.max(lineHeight, lines.length * lineHeight),
  };
}

function unionRects(a: CompositionRect, b: CompositionRect): CompositionRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** Outline one element on the preview so a drag has an obvious target. */
export function drawTargetOutline(
  ctx: CanvasRenderingContext2D,
  rect: CompositionRect,
  label: string,
): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  const inset = 5;
  const x = rect.x - inset;
  const y = rect.y - inset;
  const width = rect.width + inset * 2;
  const height = rect.height + inset * 2;
  ctx.save();
  ctx.strokeStyle = "#60a5fa";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  roundedPath(ctx, x, y, width, height, 8);
  ctx.stroke();
  ctx.setLineDash([]);
  const chip = `${label}`;
  ctx.font = `600 13px ${FONT}`;
  const chipWidth = ctx.measureText(chip).width + 16;
  fillRounded(ctx, x, y - 24, chipWidth, 20, 6, "#60a5fa");
  ctx.fillStyle = "#0b1020";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(chip, x + 8, y - 13);
  ctx.restore();
}

function cssColor(value: string, fallback: string): string {
  const trimmed = value.trim();
  return /^#[0-9a-f]{3,8}$/i.test(trimmed) || /^rgb/i.test(trimmed) ? trimmed : fallback;
}

function roundedPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function fillRounded(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string | CanvasGradient,
): void {
  ctx.save();
  roundedPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function sourceSize(image: CanvasImageSource): { width: number; height: number } {
  if (typeof HTMLImageElement !== "undefined" && image instanceof HTMLImageElement) {
    return {
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
    };
  }
  if (typeof HTMLCanvasElement !== "undefined" && image instanceof HTMLCanvasElement) {
    return { width: image.width, height: image.height };
  }
  const candidate = image as { width?: number; height?: number };
  return { width: candidate.width ?? 0, height: candidate.height ?? 0 };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const source = sourceSize(image);
  if (source.width <= 0 || source.height <= 0) return;
  const scale = Math.max(width / source.width, height / source.height);
  const drawWidth = source.width * scale;
  const drawHeight = source.height * scale;
  ctx.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
}

function drawAmbientGlow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  accent: string,
): void {
  const blobs = [
    { x: width * 0.86, y: height * 0.12, r: width * 0.3, alpha: 0.2 },
    { x: width * 0.68, y: height * 0.86, r: width * 0.24, alpha: 0.14 },
    { x: width * 0.12, y: height * 0.9, r: width * 0.18, alpha: 0.1 },
  ];
  for (const blob of blobs) {
    const gradient = ctx.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r);
    gradient.addColorStop(0, accent);
    gradient.addColorStop(1, "transparent");
    ctx.save();
    ctx.globalAlpha = blob.alpha;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  textColor: string,
): void {
  ctx.save();
  ctx.strokeStyle = textColor;
  ctx.globalAlpha = 0.045;
  ctx.lineWidth = 1;
  const step = Math.max(28, width / 32);
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.restore();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    if (paragraph.trim() === "") {
      if (lines.length < maxLines) lines.push("");
      continue;
    }
    let line = "";
    for (const word of paragraph.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  if (lines.length <= maxLines) return lines;
  const clipped = lines.slice(0, maxLines);
  const last = clipped[maxLines - 1] ?? "";
  let trimmed = last;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  clipped[maxLines - 1] = `${trimmed}…`;
  return clipped;
}

function layoutText(
  ctx: CanvasRenderingContext2D,
  text: string,
  options: {
    maxWidth: number;
    maxLines: number;
    maxSize: number;
    minSize: number;
    weight: number;
    family?: string;
    lineHeight?: number;
  },
): TextLayout {
  const family = options.family ?? FONT;
  for (let size = Math.max(1, Math.round(options.maxSize)); size >= options.minSize; size -= 1) {
    ctx.font = `${options.weight} ${size}px ${family}`;
    const lines = wrapText(ctx, text, options.maxWidth, options.maxLines);
    if (lines.length <= options.maxLines) {
      return { lines, size, lineHeight: options.lineHeight ?? size * 1.1 };
    }
  }
  ctx.font = `${options.weight} ${options.minSize}px ${family}`;
  const lines = wrapText(ctx, text, options.maxWidth, options.maxLines);
  return {
    lines,
    size: options.minSize,
    lineHeight: options.lineHeight ?? options.minSize * 1.1,
  };
}

function drawTextLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number,
  maxWidth: number,
): number {
  ctx.textBaseline = "top";
  let offset = 0;
  for (const line of lines) {
    ctx.fillText(line, x, y + offset, maxWidth);
    offset += lineHeight;
  }
  return offset;
}

function drawLogo(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null | undefined,
  brandName: string,
  x: number,
  y: number,
  size: number,
  accent: string,
): void {
  const radius = size * 0.28;
  if (image) {
    ctx.save();
    roundedPath(ctx, x, y, size, size, radius);
    ctx.clip();
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x, y, size, size);
    drawCover(ctx, image, x, y, size, size);
    ctx.restore();
    return;
  }
  const gradient = ctx.createLinearGradient(x, y, x + size, y + size);
  gradient.addColorStop(0, accent);
  gradient.addColorStop(1, "rgba(255,255,255,0.35)");
  fillRounded(ctx, x, y, size, size, radius, gradient);
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${Math.round(size * 0.46)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText((brandName.trim()[0] || "A").toUpperCase(), x + size / 2, y + size / 2 + 1);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
}

function drawBrowserCard(
  ctx: CanvasRenderingContext2D,
  options: {
    image?: HTMLImageElement | null;
    brandName: string;
    website: string;
    accent: string;
    x: number;
    y: number;
    width: number;
    height: number;
    unit: number;
    radius: number;
    chrome: boolean;
  },
): void {
  const { x, y, width, height, unit, radius } = options;
  const chromeHeight = options.chrome ? Math.max(18, 42 * unit) : 0;
  const chromeBar = Math.max(18, chromeHeight);

  ctx.save();
  ctx.shadowColor = "rgba(2, 6, 23, 0.45)";
  ctx.shadowBlur = 42 * unit;
  ctx.shadowOffsetY = 20 * unit;
  fillRounded(ctx, x, y, width, height, radius, "#f8fafc");
  ctx.restore();

  ctx.save();
  roundedPath(ctx, x, y, width, height, radius);
  ctx.clip();
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(x, y, width, height);

  if (options.chrome) {
    ctx.fillStyle = "#e9eef5";
    ctx.fillRect(x, y, width, chromeBar);
    const dotRadius = Math.max(2.5, 5.2 * unit);
    const dotY = y + chromeBar / 2;
    for (const [index, color] of ["#ff5f57", "#febc2e", "#28c840"].entries()) {
      ctx.beginPath();
      ctx.arc(x + 19 * unit + index * 16 * unit, dotY, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    const addressX = x + 74 * unit;
    const addressWidth = Math.max(40, width - 102 * unit);
    fillRounded(
      ctx,
      addressX,
      y + chromeBar * 0.26,
      addressWidth,
      chromeBar * 0.48,
      chromeBar * 0.24,
      "#ffffff",
    );
    ctx.fillStyle = "#64748b";
    ctx.font = `500 ${Math.max(7, 12 * unit)}px ${MONO}`;
    ctx.textBaseline = "middle";
    ctx.fillText(
      options.website || "your-app.example",
      addressX + 10 * unit,
      y + chromeBar / 2,
      addressWidth - 20 * unit,
    );
  }

  const screenY = y + chromeBar;
  const screenHeight = height - chromeBar;
  if (options.image) {
    drawCover(ctx, options.image, x, screenY, width, screenHeight);
  } else {
    const placeholder = ctx.createLinearGradient(x, screenY, x + width, y + height);
    placeholder.addColorStop(0, "#eff6ff");
    placeholder.addColorStop(1, "#dbeafe");
    ctx.fillStyle = placeholder;
    ctx.fillRect(x, screenY, width, screenHeight);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = options.accent;
    ctx.beginPath();
    ctx.arc(x + width * 0.78, screenY + screenHeight * 0.18, width * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 ${Math.max(9, 16 * unit)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Your screenshot", x + width / 2, screenY + screenHeight / 2);
    ctx.textAlign = "left";
  }
  ctx.restore();
}

function drawSmallTile(
  ctx: CanvasRenderingContext2D,
  spec: WebStoreAssetSpec,
  scene: WebStoreScene,
  options: CompositionOptions,
  images: CompositionImages,
): CompositionTargets {
  const { width, height } = spec;
  const accent = cssColor(scene.accent, "#60a5fa");
  const background = cssColor(scene.background, "#0b1020");
  const backgroundEnd = cssColor(scene.backgroundEnd, "#1d4ed8");
  const textColor = cssColor(scene.textColor, "#ffffff");
  const pad = width * 0.065;

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, background);
  gradient.addColorStop(1, backgroundEnd);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  drawAmbientGlow(ctx, width, height, accent);
  drawGrid(ctx, width, height, textColor);

  const logoSize = Math.round(width * 0.098);
  const brandOffset = elementOffset(scene.layout, "brand", width, height);
  ctx.font = `650 ${Math.max(11, Math.round(width * 0.036))}px ${FONT}`;
  const brandWidth = ctx.measureText(options.brandName).width;
  const brandGap = width * 0.026;
  const brandRowWidth = logoSize + brandGap + brandWidth;
  const brandX = (width - brandRowWidth) / 2 + brandOffset.dx;
  const brandY = pad * 0.72 + brandOffset.dy;
  drawLogo(ctx, images.logo, options.brandName, brandX, brandY, logoSize, accent);
  ctx.fillStyle = textColor;
  ctx.globalAlpha = 0.9;
  ctx.textBaseline = "middle";
  ctx.fillText(
    options.brandName,
    brandX + logoSize + brandGap,
    brandY + logoSize / 2,
    Math.max(10, brandWidth),
  );
  ctx.globalAlpha = 1;
  const brandTarget: CompositionRect = {
    x: brandX,
    y: brandY,
    width: brandRowWidth,
    height: logoSize,
  };

  // Base positions ignore each element's own offset so moving one block never
  // nudges the others.
  const headlineTop = pad * 0.72 + logoSize + height * 0.065;
  const headline = layoutText(ctx, scene.headline, {
    maxWidth: width - pad * 2,
    maxLines: 2,
    maxSize: width * 0.081,
    minSize: Math.max(12, width * 0.052),
    weight: 700,
    lineHeight: width * 0.086,
  });
  const headlineOffset = elementOffset(scene.layout, "headline", width, height);
  const headlineX = width / 2 + headlineOffset.dx;
  const headlineY = headlineTop + headlineOffset.dy;
  ctx.fillStyle = textColor;
  ctx.textAlign = "center";
  ctx.font = `700 ${headline.size}px ${FONT}`;
  drawTextLines(ctx, headline.lines, headlineX, headlineY, headline.lineHeight, width - pad * 2);
  const headlineTarget = textTarget(
    ctx,
    headline.lines,
    headlineX,
    headlineY,
    headline.lineHeight,
    width - pad * 2,
    "center",
  );

  let subtextTarget: CompositionRect = EMPTY_RECT;
  if (scene.subtext.trim()) {
    // The supporting line keeps its automatic spot under the headline unless it
    // is dragged itself, so moving one block never nudges the other.
    const subtextTop = headlineTop + headline.lines.length * headline.lineHeight + height * 0.018;
    const subtext = layoutText(ctx, scene.subtext, {
      maxWidth: width - pad * 2.6,
      maxLines: 2,
      maxSize: width * 0.041,
      minSize: Math.max(8, width * 0.032),
      weight: 500,
      lineHeight: width * 0.05,
    });
    const subtextOffset = elementOffset(scene.layout, "subtext", width, height);
    const subtextX = width / 2 + subtextOffset.dx;
    const subtextY = subtextTop + subtextOffset.dy;
    ctx.globalAlpha = 0.72;
    ctx.font = `500 ${subtext.size}px ${FONT}`;
    drawTextLines(ctx, subtext.lines, subtextX, subtextY, subtext.lineHeight, width - pad * 2.6);
    ctx.globalAlpha = 1;
    subtextTarget = textTarget(
      ctx,
      subtext.lines,
      subtextX,
      subtextY,
      subtext.lineHeight,
      width - pad * 2.6,
      "center",
    );
  }
  ctx.textAlign = "left";

  const cardWidth = width * 0.62;
  const cardHeight = height * 0.27;
  const cardOffset = elementOffset(scene.layout, "card", width, height);
  const cardX = (width - cardWidth) / 2 + cardOffset.dx;
  const cardY = height - cardHeight - pad * 0.55 + cardOffset.dy;
  drawBrowserCard(ctx, {
    image: images.screenshot,
    brandName: options.brandName,
    website: options.website,
    accent,
    x: cardX,
    y: cardY,
    width: cardWidth,
    height: cardHeight,
    unit: width / 1280,
    radius: Math.max(8, width * 0.018),
    chrome: options.showBrowserChrome,
  });

  return {
    brand: brandTarget,
    headline: headlineTarget,
    subtext: subtextTarget,
    card: { x: cardX, y: cardY, width: cardWidth, height: cardHeight },
  };
}

function drawWide(
  ctx: CanvasRenderingContext2D,
  spec: WebStoreAssetSpec,
  scene: WebStoreScene,
  options: CompositionOptions,
  images: CompositionImages,
): CompositionTargets {
  const { width, height } = spec;
  const unit = Math.max(0.35, width / 1280);
  const accent = cssColor(scene.accent, "#60a5fa");
  const background = cssColor(scene.background, "#0b1020");
  const backgroundEnd = cssColor(scene.backgroundEnd, "#1d4ed8");
  const textColor = cssColor(scene.textColor, "#ffffff");
  const pad = width * 0.055;
  const copyWidth = width * 0.43;

  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, background);
  gradient.addColorStop(1, backgroundEnd);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  drawAmbientGlow(ctx, width, height, accent);
  drawGrid(ctx, width, height, textColor);

  const brandOffset = elementOffset(scene.layout, "brand", width, height);
  const logoSize = Math.max(30, 52 * unit);
  const logoX = pad + brandOffset.dx;
  const logoY = pad + brandOffset.dy;
  drawLogo(ctx, images.logo, options.brandName, logoX, logoY, logoSize, accent);
  ctx.fillStyle = textColor;
  ctx.font = `650 ${Math.max(12, 18 * unit)}px ${FONT}`;
  ctx.textBaseline = "middle";
  const brandTextX = logoX + logoSize + 14 * unit;
  const brandTextMax = Math.max(20, copyWidth - logoSize - 14 * unit);
  ctx.fillText(options.brandName, brandTextX, logoY + logoSize / 2, brandTextMax);
  const brandTextWidth = Math.min(ctx.measureText(options.brandName).width, brandTextMax);
  const brandTarget = unionRects(
    { x: logoX, y: logoY, width: logoSize, height: logoSize },
    {
      x: brandTextX,
      y: logoY + logoSize / 2 - 12 * unit,
      width: brandTextWidth,
      height: 24 * unit,
    },
  );

  const headlineTop = height * 0.27;
  const headline = layoutText(ctx, scene.headline, {
    maxWidth: copyWidth,
    maxLines: 3,
    maxSize: 58 * unit,
    minSize: Math.max(16, 30 * unit),
    weight: 700,
    lineHeight: 62 * unit,
  });
  const headlineOffset = elementOffset(scene.layout, "headline", width, height);
  const headlineX = pad + headlineOffset.dx;
  const headlineY = headlineTop + headlineOffset.dy;
  ctx.fillStyle = textColor;
  ctx.font = `700 ${headline.size}px ${FONT}`;
  drawTextLines(ctx, headline.lines, headlineX, headlineY, headline.lineHeight, copyWidth);
  const headlineTarget = textTarget(
    ctx,
    headline.lines,
    headlineX,
    headlineY,
    headline.lineHeight,
    copyWidth,
  );

  let subtextTarget: CompositionRect = EMPTY_RECT;
  if (scene.subtext.trim()) {
    const subtext = layoutText(ctx, scene.subtext, {
      maxWidth: copyWidth * 0.94,
      maxLines: 3,
      maxSize: 21 * unit,
      minSize: Math.max(9, 13 * unit),
      weight: 500,
      lineHeight: 29 * unit,
    });
    const subtextOffset = elementOffset(scene.layout, "subtext", width, height);
    const subtextX = pad + subtextOffset.dx;
    const subtextY =
      headlineTop + headline.lines.length * headline.lineHeight + 22 * unit + subtextOffset.dy;
    ctx.globalAlpha = 0.74;
    ctx.font = `500 ${subtext.size}px ${FONT}`;
    drawTextLines(ctx, subtext.lines, subtextX, subtextY, subtext.lineHeight, copyWidth * 0.94);
    ctx.globalAlpha = 1;
    subtextTarget = textTarget(
      ctx,
      subtext.lines,
      subtextX,
      subtextY,
      subtext.lineHeight,
      copyWidth * 0.94,
    );
  }

  const cardWidth = Math.min(width * 0.44, copyWidth * 1.02);
  const cardHeight = Math.min(height * 0.76, cardWidth * 1.02);
  const cardOffset = elementOffset(scene.layout, "card", width, height);
  const cardX = width - pad - cardWidth + cardOffset.dx;
  const cardY = (height - cardHeight) / 2 + cardOffset.dy;
  drawBrowserCard(ctx, {
    image: images.screenshot,
    brandName: options.brandName,
    website: options.website,
    accent,
    x: cardX,
    y: cardY,
    width: cardWidth,
    height: cardHeight,
    unit,
    radius: Math.max(10, 20 * unit),
    chrome: options.showBrowserChrome,
  });

  return {
    brand: brandTarget,
    headline: headlineTarget,
    subtext: subtextTarget,
    card: { x: cardX, y: cardY, width: cardWidth, height: cardHeight },
  };
}

export function renderComposition(
  ctx: CanvasRenderingContext2D,
  spec: WebStoreAssetSpec,
  scene: WebStoreScene,
  options: CompositionOptions,
  images: CompositionImages,
): CompositionTargets {
  ctx.clearRect(0, 0, spec.width, spec.height);
  if (spec.kind === "promo" && spec.width / spec.height < 1.7) {
    return drawSmallTile(ctx, spec, scene, options, images);
  }
  return drawWide(ctx, spec, scene, options, images);
}

export function renderCrop(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  spec: WebStoreAssetSpec,
  crop: CropTransform,
): void {
  const rect = cropSourceRect(
    { width: image.naturalWidth || image.width, height: image.naturalHeight || image.height },
    spec,
    crop,
  );
  ctx.clearRect(0, 0, spec.width, spec.height);
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(0, 0, spec.width, spec.height);
  if (rect.width <= 0 || rect.height <= 0) return;
  ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height, 0, 0, spec.width, spec.height);
}

export function renderEmpty(
  ctx: CanvasRenderingContext2D,
  spec: WebStoreAssetSpec,
  text: string,
): void {
  const gradient = ctx.createLinearGradient(0, 0, spec.width, spec.height);
  gradient.addColorStop(0, "#161b26");
  gradient.addColorStop(1, "#25324a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, spec.width, spec.height);
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.lineWidth = Math.max(1, spec.width / 640);
  const inset = spec.width * 0.03;
  ctx.strokeRect(inset, inset, spec.width - inset * 2, spec.height - inset * 2);
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = `600 ${Math.max(11, spec.width * 0.018)}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, spec.width / 2, spec.height / 2);
  ctx.textAlign = "left";
}

export function createCanvas(spec: WebStoreAssetSpec): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = spec.width;
  canvas.height = spec.height;
  return canvas;
}

export function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas rendering is unavailable.");
  return ctx;
}

export function renderCompositionCanvas(
  spec: WebStoreAssetSpec,
  scene: WebStoreScene,
  options: CompositionOptions,
  images: CompositionImages,
): HTMLCanvasElement {
  const canvas = createCanvas(spec);
  renderComposition(canvasContext(canvas), spec, scene, options, images);
  return canvas;
}

export function renderCropCanvas(
  spec: WebStoreAssetSpec,
  image: HTMLImageElement,
  crop: CropTransform,
): HTMLCanvasElement {
  const canvas = createCanvas(spec);
  renderCrop(canvasContext(canvas), image, spec, crop);
  return canvas;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not decode that image."));
    image.src = src;
  });
}

export function dataUrlBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const encoded = comma === -1 ? dataUrl : dataUrl.slice(comma + 1);
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
