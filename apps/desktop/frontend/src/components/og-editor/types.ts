// Layer model, drag state and shared constants for the OG visual editor.

import type { CSSProperties, ReactNode } from "react";

export interface OgDesignResult {
  dataUrl: string;
  width: number;
  height: number;
}

export interface OgEditorDraft {
  layers: Layer[];
  selectedId: string | null;
  width: number;
  height: number;
  /** New for every saved change, so a PNG can name the design it shows. */
  version?: string;
}

export interface OgVisualEditorProps {
  title?: string;
  description?: string;
  siteLabel?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  /** The saved design, or null while the card still uses the automatic layout. */
  draft: OgEditorDraft | null;
  /** Grows when `draft` was replaced from outside the editor. */
  revision: number;
  onDraftChange: (draft: OgEditorDraft) => void;
  onExport: (result: OgDesignResult) => void;
  /** Short save status for the header. */
  status: string;
  /** Extra header buttons. */
  actions?: ReactNode;
  /** Fields for the card's text and size, shown in the inspector. */
  details?: ReactNode;
}

export type TextAlign = "left" | "center" | "right";

export interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextLayer extends LayerBase {
  kind: "text";
  text: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  color: string;
  align: TextAlign;
}

export interface ShapeGradient {
  start: string;
  end: string;
  angle: number;
  startPosition?: number;
  endPosition?: number;
  middle?: { color: string; position: number } | null;
}

export const GRADIENT_DIRECTIONS: ReadonlyArray<{ angle: number; label: string; glyph: string }> = [
  { angle: 0, label: "Bottom to top", glyph: "↑" },
  { angle: 45, label: "Bottom-left to top-right", glyph: "↗" },
  { angle: 90, label: "Left to right", glyph: "→" },
  { angle: 135, label: "Bottom-right to top-left", glyph: "↖" },
  { angle: 180, label: "Top to bottom", glyph: "↓" },
  { angle: 225, label: "Top-right to bottom-left", glyph: "↙" },
  { angle: 270, label: "Right to left", glyph: "←" },
  { angle: 315, label: "Top-left to bottom-right", glyph: "↘" },
];

export const GRADIENT_PRESETS: ReadonlyArray<{ start: string; end: string; angle: number }> = [
  { start: "#ff7a18", end: "#af002d", angle: 180 },
  { start: "#f6d365", end: "#fda085", angle: 135 },
  { start: "#ff9a9e", end: "#fecfef", angle: 180 },
  { start: "#a1c4fd", end: "#c2e9fb", angle: 135 },
  { start: "#84fab0", end: "#8fd3f4", angle: 135 },
  { start: "#fbc2eb", end: "#a6c1ee", angle: 135 },
  { start: "#4facfe", end: "#00f2fe", angle: 90 },
  { start: "#43e97b", end: "#38f9d7", angle: 135 },
  { start: "#fa709a", end: "#fee140", angle: 135 },
  { start: "#30cfd0", end: "#330867", angle: 135 },
  { start: "#c471ed", end: "#f64f59", angle: 135 },
  { start: "#0f100f", end: "#b65e37", angle: 135 },
];

export interface ShapeLayer extends LayerBase {
  kind: "rect" | "ellipse";
  fill: string;
  fillImage?: string;
  fillGradient?: ShapeGradient;
  radius: number;
}

export interface ImageLayer extends LayerBase {
  kind: "image";
  src: string;
}

export type Layer = TextLayer | ShapeLayer | ImageLayer;

export interface LayerPatch {
  name?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  fontSize?: number;
  fontWeight?: number;
  lineHeight?: number;
  color?: string;
  align?: TextAlign;
  fill?: string;
  fillImage?: string;
  fillGradient?: ShapeGradient | null;
  radius?: number;
  src?: string;
}

export interface DragState {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  originWidth: number;
  originHeight: number;
  mode: "move" | "resize";
  corner?: "nw" | "ne" | "sw" | "se";
}

export type StyleVars = CSSProperties & Record<`--${string}`, string>;

export const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", Roboto, "Noto Sans", Ubuntu, Cantarell, "Helvetica Neue", Arial, sans-serif';
export const ACCENT_FILL = "#b65e37";
export const SOFT_FILL = "#efa77f";
