// Starter layouts: the default OG layers and the template gallery.

import type { Layer, ShapeLayer, TextAlign, TextLayer } from "./types";

let layerSequence = 0;
// Saved cards keep their ids, so a new session must not hand out the same ones.
const layerSession = Date.now().toString(36);

export function makeLayerId(): string {
  layerSequence += 1;
  return `og-layer-${layerSession}-${layerSequence}`;
}

export function dimension(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && (value ?? 0) > 0 ? Math.round(value ?? fallback) : fallback;
}

export function createOgLayers(
  props: { title?: string; description?: string; siteLabel?: string; imageUrl?: string },
  designWidth: number,
  designHeight: number,
): Layer[] {
  const inset = Math.max(24, Math.round(designWidth * 0.06));
  const hasImage = Boolean(props.imageUrl);
  const contentWidth = hasImage ? Math.round(designWidth * 0.55) : designWidth - inset * 2;
  const layers: Layer[] = [
    {
      id: makeLayerId(),
      kind: "rect",
      name: "Background",
      x: 0,
      y: 0,
      width: designWidth,
      height: designHeight,
      fill: "#121612",
      radius: 0,
    },
    {
      id: makeLayerId(),
      kind: "text",
      name: "Site label",
      x: inset,
      y: Math.round(designHeight * 0.12),
      width: contentWidth,
      height: Math.round(designHeight * 0.08),
      text: props.siteLabel?.trim() || "PROJECT",
      fontSize: Math.max(14, Math.round(designWidth * 0.022)),
      fontWeight: 600,
      lineHeight: 1.2,
      color: "#efa77f",
      align: "left",
    },
    {
      id: makeLayerId(),
      kind: "text",
      name: "Headline",
      x: inset,
      y: Math.round(designHeight * 0.42),
      width: contentWidth,
      height: Math.round(designHeight * 0.34),
      text: props.title?.trim() || "Your headline",
      fontSize: Math.max(28, Math.round(designWidth * 0.064)),
      fontWeight: 700,
      lineHeight: 1.05,
      color: "#f3f1e9",
      align: "left",
    },
  ];

  if (props.description?.trim()) {
    layers.push({
      id: makeLayerId(),
      kind: "text",
      name: "Description",
      x: inset,
      y: Math.round(designHeight * 0.76),
      width: contentWidth,
      height: Math.round(designHeight * 0.16),
      text: props.description.trim(),
      fontSize: Math.max(16, Math.round(designWidth * 0.025)),
      fontWeight: 400,
      lineHeight: 1.3,
      color: "#b8bdb2",
      align: "left",
    });
  }

  if (props.imageUrl) {
    layers.push({
      id: makeLayerId(),
      kind: "image",
      name: "Image",
      x: Math.round(designWidth * 0.64),
      y: Math.round(designHeight * 0.12),
      width: Math.round(designWidth * 0.3),
      height: Math.round(designHeight * 0.5),
      src: props.imageUrl,
    });
  }

  return layers;
}

export type OgTemplateInput = {
  title?: string;
  description?: string;
  siteLabel?: string;
  imageUrl?: string;
};

export function textLayer(
  name: string,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fontSize: number,
  color: string,
  fontWeight = 600,
  align: TextAlign = "left",
): TextLayer {
  return {
    id: makeLayerId(),
    kind: "text",
    name,
    x,
    y,
    width,
    height,
    text,
    fontSize,
    fontWeight,
    lineHeight: 1.2,
    color,
    align,
  };
}

export function rectLayer(
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  radius = 0,
): ShapeLayer {
  return { id: makeLayerId(), kind: "rect", name, x, y, width, height, fill, radius };
}

export interface OgTemplate {
  id: string;
  name: string;
  description: string;
  create: (input: OgTemplateInput, width: number, height: number) => Layer[];
}

function ellipseLayer(
  name: string,
  centerX: number,
  centerY: number,
  diameter: number,
  fill: string,
): ShapeLayer {
  return {
    ...rectLayer(name, centerX - diameter / 2, centerY - diameter / 2, diameter, diameter, fill),
    kind: "ellipse",
  };
}

/** Rough line count: close enough to choose a size without measuring on a canvas. */
export function estimateLines(text: string, width: number, fontSize: number): number {
  const perLine = Math.max(1, Math.floor(width / (fontSize * 0.55)));
  let lines = 0;
  for (const paragraph of text.split("\n")) {
    let used = 0;
    lines += 1;
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const needed = used === 0 ? word.length : used + 1 + word.length;
      if (needed <= perLine) {
        used = needed;
        continue;
      }
      if (used > 0) lines += 1;
      lines += Math.ceil(word.length / perLine) - 1;
      used = word.length % perLine || perLine;
    }
  }
  return lines;
}

interface CopyArea {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Largest headline size; long headlines shrink from here until they fit. */
  headlineSize: number;
  label: string;
  headline: string;
  description: string;
  align?: TextAlign;
  /** Where the block sits when it is shorter than the area. */
  anchor?: "top" | "middle" | "bottom";
}

/**
 * Label, headline and description as one block, sized to the text so a long
 * title neither spills out nor runs into the description.
 */
function copyBlock(input: OgTemplateInput, area: CopyArea): Layer[] {
  const label = input.siteLabel?.trim() || "PROJECT";
  const title = input.title?.trim() || "Your headline";
  const description = input.description?.trim() ?? "";
  const labelSize = Math.max(12, area.headlineSize * 0.3);
  const bodySize = Math.max(14, area.headlineSize * 0.38);
  const lineHeight = 1.08;

  const labelHeight = labelSize * 1.3;
  const labelGap = area.headlineSize * 0.34;
  const bodyLines = description ? Math.min(3, estimateLines(description, area.width, bodySize)) : 0;
  const bodyHeight = bodyLines * bodySize * 1.35;
  const bodyGap = description ? area.headlineSize * 0.36 : 0;
  const room = area.height - labelHeight - labelGap - bodyHeight - bodyGap;

  let fontSize = area.headlineSize;
  while (
    fontSize > area.headlineSize * 0.4 &&
    estimateLines(title, area.width, fontSize) * fontSize * lineHeight > room
  ) {
    fontSize *= 0.94;
  }
  const headlineHeight = estimateLines(title, area.width, fontSize) * fontSize * lineHeight;
  const total = labelHeight + labelGap + headlineHeight + bodyGap + bodyHeight;
  const spare = Math.max(0, area.height - total);
  let top = area.y;
  if (area.anchor === "bottom") top += spare;
  else if (area.anchor !== "top") top += spare / 2;

  const text = (
    name: string,
    value: string,
    y: number,
    height: number,
    size: number,
    color: string,
    weight: number,
  ) =>
    textLayer(
      name,
      value,
      area.x,
      y,
      area.width,
      height,
      size,
      color,
      weight,
      area.align ?? "left",
    );

  const headlineTop = top + labelHeight + labelGap;
  const layers: Layer[] = [
    text("Site label", label, top, labelHeight, labelSize, area.label, 700),
    {
      ...text("Headline", title, headlineTop, headlineHeight, fontSize, area.headline, 800),
      lineHeight,
    },
  ];
  if (description) {
    const bodyTop = headlineTop + headlineHeight + bodyGap;
    layers.push({
      ...text("Description", description, bodyTop, bodyHeight, bodySize, area.description, 400),
      lineHeight: 1.35,
    });
  }
  return layers;
}

function markLayer(input: OgTemplateInput, centerX: number, centerY: number, size: number) {
  if (!input.imageUrl) return [];
  const mark: Layer = {
    id: makeLayerId(),
    kind: "image",
    name: "Image",
    x: centerX - size / 2,
    y: centerY - size / 2,
    width: size,
    height: size,
    src: input.imageUrl,
  };
  return [mark];
}

/** Whole pixels keep edges sharp and the inspector readable. */
function wholePixels(layers: Layer[]): Layer[] {
  return layers.map((layer) => ({
    ...layer,
    x: Math.round(layer.x),
    y: Math.round(layer.y),
    width: Math.round(layer.width),
    height: Math.round(layer.height),
    ...(layer.kind === "text" ? { fontSize: Math.round(layer.fontSize) } : {}),
  }));
}

function template(
  id: string,
  name: string,
  description: string,
  draw: (input: OgTemplateInput, width: number, height: number) => Layer[],
): OgTemplate {
  return {
    id,
    name,
    description,
    create: (input, width, height) => wholePixels(draw(input, width, height)),
  };
}

export const OG_TEMPLATES: readonly OgTemplate[] = [
  template(
    "ember",
    "Ember",
    "A low sun in maroon and amber, with your mark in the light.",
    (input, width, height) => {
      const sunX = width * 0.82;
      const sunY = height * 0.6;
      const rings = [
        ["Glow 1", 1.5, "#5e1a18"],
        ["Glow 2", 1.16, "#7d2719"],
        ["Glow 3", 0.84, "#a63e1d"],
        ["Sun", 0.54, "#e08a3c"],
      ] as const;
      return [
        {
          ...rectLayer("Background", 0, 0, width, height, "#3d0f16"),
          fillGradient: { start: "#260a10", end: "#5a1a17", angle: 120 },
        },
        ...rings.map(([name, size, fill]) => ellipseLayer(name, sunX, sunY, height * size, fill)),
        ...markLayer(input, sunX, sunY, height * 0.27),
        ...copyBlock(input, {
          x: width * 0.07,
          y: height * 0.12,
          width: width * 0.48,
          height: height * 0.76,
          headlineSize: height * 0.135,
          label: "#f0a35e",
          headline: "#fff1e0",
          description: "#e6bfa6",
        }),
      ];
    },
  ),
  template(
    "blocks",
    "Blocks",
    "Coffee brown beside a grid of bold geometric tiles.",
    (input, width, height) => {
      // Square cards get narrower tiles, so the text keeps more than half the width.
      const tileWidth = Math.min(height / 3, width * 0.21);
      const tileHeight = height / 3;
      const tile = Math.min(tileWidth, tileHeight);
      const left = width - tileWidth * 2;
      const at = (column: number, row: number) =>
        [left + tileWidth * column, tileHeight * row] as const;
      const square = (column: number, row: number, fill: string) => {
        const [x, y] = at(column, row);
        return rectLayer(`Tile ${row * 2 + column + 1}`, x, y, tileWidth + 1, tileHeight + 1, fill);
      };
      const dot = (column: number, row: number, size: number, fill: string) => {
        const [x, y] = at(column, row);
        return ellipseLayer("Dot", x + tileWidth / 2, y + tileHeight / 2, tile * size, fill);
      };
      const [barX, barY] = at(1, 2);
      return [
        rectLayer("Background", 0, 0, width, height, "#2a1a12"),
        square(0, 0, "#a63e1d"),
        square(1, 0, "#5a0f1c"),
        square(0, 1, "#1f4a43"),
        square(1, 1, "#e08a3c"),
        square(0, 2, "#4a1d3f"),
        square(1, 2, "#7d2719"),
        dot(0, 0, 0.72, "#e8b04e"),
        dot(1, 0, 0.72, "#a63e1d"),
        dot(1, 0, 0.36, "#f2c48d"),
        dot(0, 2, 1, "#c4553a"),
        dot(0, 2, 0.5, "#4a1d3f"),
        ...[0.2, 0.44, 0.68].map((offset, index) =>
          rectLayer(
            `Bar ${index + 1}`,
            barX + tile * 0.18,
            barY + tile * offset,
            tile * (0.64 - index * 0.16),
            tile * 0.12,
            "#f2c48d",
            tile * 0.06,
          ),
        ),
        ...(input.imageUrl
          ? markLayer(input, left + tileWidth * 1.5, tileHeight * 1.5, tile * 0.62)
          : [dot(1, 1, 0.6, "#5a0f1c")]),
        dot(0, 1, 0.6, "#3f8574"),
        ...copyBlock(input, {
          x: width * 0.06,
          y: height * 0.12,
          width: left - width * 0.12,
          height: height * 0.76,
          headlineSize: height * 0.125,
          label: "#e8a057",
          headline: "#fbead6",
          description: "#c9ab93",
        }),
      ];
    },
  ),
  template(
    "window",
    "App window",
    "Your app drawn as a window over deep green.",
    (input, width, height) => {
      const x = width * 0.56;
      const y = height * 0.2;
      const w = width * 0.52;
      const h = height * 0.9;
      const bar = height * 0.085;
      const side = w * 0.2;
      const row = (index: number, size: number, fill: string) =>
        rectLayer(
          `Row ${index + 1}`,
          x + side + w * 0.06,
          y + bar + h * (0.36 + index * 0.115),
          w * size,
          h * 0.055,
          fill,
          h * 0.027,
        );
      return [
        {
          ...rectLayer("Background", 0, 0, width, height, "#10291f"),
          fillGradient: { start: "#0b1f18", end: "#1c4636", angle: 115 },
        },
        rectLayer("Window shadow", x - 14, y + 18, w, h, "#081611", 22),
        rectLayer("Window", x, y, w, h, "#17382c", 18),
        rectLayer("Title bar", x, y, w, bar, "#24513f", 18),
        ...["#e2703a", "#e8b04e", "#6fae8a"].map((fill, index) =>
          ellipseLayer("Button", x + bar * (0.55 + index * 0.5), y + bar / 2, bar * 0.26, fill),
        ),
        rectLayer("Sidebar", x, y + bar, side, h - bar, "#12302a"),
        ...[0, 1, 2, 3].map((index) =>
          rectLayer(
            "Menu item",
            x + side * 0.2,
            y + bar + h * (0.07 + index * 0.085),
            side * (index === 1 ? 0.62 : 0.5),
            h * 0.03,
            index === 1 ? "#e8a057" : "#2f6350",
            h * 0.015,
          ),
        ),
        rectLayer(
          "Panel",
          x + side + w * 0.06,
          y + bar + h * 0.07,
          w * 0.5,
          h * 0.23,
          "#c4553a",
          14,
        ),
        ...markLayer(input, x + side + w * 0.15, y + bar + h * 0.185, h * 0.15),
        row(0, 0.46, "#2f6350"),
        row(1, 0.34, "#2f6350"),
        row(2, 0.42, "#e8a057"),
        row(3, 0.28, "#2f6350"),
        ...copyBlock(input, {
          x: width * 0.06,
          y: height * 0.12,
          width: width * 0.44,
          height: height * 0.76,
          headlineSize: height * 0.12,
          label: "#e8b04e",
          headline: "#eff7e9",
          description: "#a9c7b4",
        }),
      ];
    },
  ),
  template(
    "centre",
    "Centre stage",
    "Your mark on a plum stage with the headline below it.",
    (input, width, height) => {
      const tile = height * 0.25;
      const middle = width / 2;
      const top = height * 0.1;
      return [
        {
          ...rectLayer("Background", 0, 0, width, height, "#2f1231"),
          fillGradient: { start: "#1d0b22", end: "#54203f", angle: 180 },
        },
        ellipseLayer("Stage 1", middle, height * 1.42, height * 2.1, "#6b2743"),
        ellipseLayer("Stage 2", middle, height * 1.56, height * 2.1, "#8c3440"),
        rectLayer("Mark tile", middle - tile / 2, top, tile, tile, "#e2703a", tile * 0.24),
        ...(input.imageUrl
          ? markLayer(input, middle, top + tile / 2, tile * 0.66)
          : [ellipseLayer("Mark", middle, top + tile / 2, tile * 0.46, "#ffd9a8")]),
        ...copyBlock(input, {
          x: width * 0.12,
          y: top + tile + height * 0.05,
          width: width * 0.76,
          height: height * 0.52,
          headlineSize: height * 0.115,
          label: "#f3a76c",
          headline: "#fff0e6",
          description: "#efc9c0",
          align: "center",
          anchor: "top",
        }),
      ];
    },
  ),
  template(
    "terminal",
    "Terminal",
    "For developer tools: a code panel in warm syntax colours.",
    (input, width, height) => {
      const x = width * 0.57;
      const y = height * 0.14;
      const w = width * 0.37;
      const h = height * 0.72;
      const colours = ["#e2703a", "#e8b04e", "#7fb69a", "#8a6a58", "#d48a9b"];
      // Each line: indent, then [length, colour] runs, in fractions of the panel.
      const lines: Array<[number, Array<[number, number]>]> = [
        [
          0,
          [
            [0.14, 0],
            [0.26, 1],
          ],
        ],
        [
          0.06,
          [
            [0.2, 2],
            [0.3, 3],
          ],
        ],
        [
          0.06,
          [
            [0.12, 4],
            [0.22, 1],
            [0.14, 2],
          ],
        ],
        [0.12, [[0.34, 3]]],
        [
          0.06,
          [
            [0.18, 0],
            [0.24, 2],
          ],
        ],
        [0, [[0.1, 0]]],
        [
          0,
          [
            [0.22, 4],
            [0.32, 1],
          ],
        ],
      ];
      const step = (h * 0.74) / lines.length;
      return [
        rectLayer("Background", 0, 0, width, height, "#1b120e"),
        rectLayer("Edge", 0, 0, width * 0.012, height, "#e2703a"),
        rectLayer("Panel", x, y, w, h, "#2b1d17", 18),
        ...["#e2703a", "#e8b04e", "#7fb69a"].map((fill, index) =>
          ellipseLayer("Button", x + w * (0.07 + index * 0.055), y + h * 0.09, h * 0.035, fill),
        ),
        ...lines.flatMap(([indent, runs], index) => {
          let left = x + w * (0.08 + indent);
          return runs.map(([length, colour]) => {
            const run = rectLayer(
              `Code ${index + 1}`,
              left,
              y + h * 0.2 + step * index,
              w * length,
              step * 0.34,
              colours[colour] ?? "#8a6a58",
              step * 0.17,
            );
            left += w * (length + 0.03);
            return run;
          });
        }),
        ...markLayer(input, width * 0.06 + height * 0.06, height * 0.14, height * 0.12),
        ...copyBlock(input, {
          x: width * 0.06,
          y: height * (input.imageUrl ? 0.25 : 0.12),
          width: width * 0.45,
          height: height * (input.imageUrl ? 0.63 : 0.76),
          headlineSize: height * 0.12,
          label: "#e2703a",
          headline: "#f8e9dc",
          description: "#b89c8b",
        }),
      ];
    },
  ),
  template(
    "strata",
    "Strata",
    "A wide headline above layered bands of earth colours.",
    (input, width, height) => {
      const bands = ["#7d2719", "#a63e1d", "#c96a2c", "#e39a45"];
      const from = height * 0.68;
      const band = (height - from) / bands.length;
      return [
        rectLayer("Background", 0, 0, width, height, "#4a0f1b"),
        ...bands.map((fill, index) =>
          rectLayer(`Band ${index + 1}`, 0, from + band * index, width, band + 1, fill),
        ),
        ellipseLayer("Moon", width * 0.87, height * 0.27, height * 0.3, "#e39a45"),
        ...(input.imageUrl
          ? markLayer(input, width * 0.87, height * 0.27, height * 0.18)
          : [ellipseLayer("Moon shade", width * 0.895, height * 0.245, height * 0.25, "#4a0f1b")]),
        ...copyBlock(input, {
          x: width * 0.06,
          y: height * 0.1,
          width: width * 0.68,
          height: height * 0.5,
          headlineSize: height * 0.14,
          label: "#f0b064",
          headline: "#fff0df",
          description: "#e8bfae",
          anchor: "top",
        }),
      ];
    },
  ),
];
