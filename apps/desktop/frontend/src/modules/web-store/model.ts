import { DEFAULT_WEB_STORE_ASSET_ID, type WebStoreAssetId } from "./presets";

export type WebStoreMode = "crop" | "compose";

export interface CropTransform {
  /** 1 shows as much of the image as the ratio allows; higher values zoom in. */
  zoom: number;
  /** -1 … 1. Positive values move the image right/down inside the frame. */
  x: number;
  y: number;
}

export const CROP_ZOOM_MIN = 1;
export const CROP_ZOOM_MAX = 3;

export const DEFAULT_CROP: CropTransform = { zoom: 1, x: 0, y: 0 };

/** The movable pieces of a composed scene. */
export type SceneElement = "brand" | "headline" | "subtext" | "card";

export const SCENE_ELEMENTS: readonly SceneElement[] = ["brand", "headline", "subtext", "card"];

export const SCENE_ELEMENT_LABELS: Record<SceneElement, string> = {
  brand: "Brand",
  headline: "Headline",
  subtext: "Supporting line",
  card: "Browser window",
};

/** Offset from the automatic position, in fractions of the canvas size. */
export interface SceneOffset {
  x: number;
  y: number;
}

export type SceneLayout = Record<SceneElement, SceneOffset>;

/** Offsets stop short of the edges so a dragged element stays grabbable. */
export const LAYOUT_OFFSET_LIMIT = 0.45;

export function defaultSceneLayout(): SceneLayout {
  return {
    brand: { x: 0, y: 0 },
    headline: { x: 0, y: 0 },
    subtext: { x: 0, y: 0 },
    card: { x: 0, y: 0 },
  };
}

export function clampSceneOffset(offset: Partial<SceneOffset> | undefined): SceneOffset {
  const x = Number.isFinite(offset?.x) ? (offset?.x as number) : 0;
  const y = Number.isFinite(offset?.y) ? (offset?.y as number) : 0;
  return {
    x: Math.max(-LAYOUT_OFFSET_LIMIT, Math.min(LAYOUT_OFFSET_LIMIT, x)),
    y: Math.max(-LAYOUT_OFFSET_LIMIT, Math.min(LAYOUT_OFFSET_LIMIT, y)),
  };
}

export function normalizeSceneLayout(
  layout: Partial<Record<SceneElement, Partial<SceneOffset>>> | undefined,
): SceneLayout {
  const normalized = defaultSceneLayout();
  for (const element of SCENE_ELEMENTS) {
    normalized[element] = clampSceneOffset(layout?.[element]);
  }
  return normalized;
}

/** Move one element by a delta, keeping every other element where it is. */
export function applyLayoutDrag(
  layout: SceneLayout | undefined,
  element: SceneElement,
  delta: SceneOffset,
): SceneLayout {
  const normalized = normalizeSceneLayout(layout);
  const current = normalized[element];
  return {
    ...normalized,
    [element]: clampSceneOffset({ x: current.x + delta.x, y: current.y + delta.y }),
  };
}

export function isSceneLayoutEmpty(layout: SceneLayout | undefined): boolean {
  return SCENE_ELEMENTS.every((element) => {
    const offset = layout?.[element];
    return !offset || (offset.x === 0 && offset.y === 0);
  });
}

export interface WebStoreScene {
  id: string;
  headline: string;
  subtext: string;
  screenshotAssetId: string;
  background: string;
  backgroundEnd: string;
  accent: string;
  textColor: string;
  layout: SceneLayout;
}

export interface WebStoreDocument {
  version: 1;
  mode: WebStoreMode;
  assetId: WebStoreAssetId;
  cropSourceAssetId: string;
  crop: CropTransform;
  logoAssetId: string;
  brandName: string;
  website: string;
  showBrowserChrome: boolean;
  scenes: WebStoreScene[];
  activeScene: number;
}

const SCENE_DEFAULTS = {
  headline: "Everything you need,\nright in your browser.",
  subtext: "Fast, private, and built for the way you work.",
  screenshotAssetId: "",
  background: "#0b1020",
  backgroundEnd: "#1d4ed8",
  accent: "#60a5fa",
  textColor: "#ffffff",
} satisfies Omit<WebStoreScene, "id" | "layout">;

let sceneSequence = 0;

export function newSceneId(): string {
  sceneSequence += 1;
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `scene-${Date.now()}-${sceneSequence}`;
}

export function createScene(overrides: Partial<Omit<WebStoreScene, "id">> = {}): WebStoreScene {
  return {
    id: newSceneId(),
    ...SCENE_DEFAULTS,
    ...overrides,
    layout: normalizeSceneLayout(overrides.layout),
  };
}

export function createWebStoreDocument(): WebStoreDocument {
  return {
    version: 1,
    mode: "crop",
    assetId: DEFAULT_WEB_STORE_ASSET_ID,
    cropSourceAssetId: "",
    crop: { ...DEFAULT_CROP },
    logoAssetId: "",
    brandName: "Your app",
    website: "your-app.example",
    showBrowserChrome: true,
    scenes: [createScene()],
    activeScene: 0,
  };
}

/**
 * A stable fallback for useProjectDocument. Only used when the project has no
 * saved document yet; resetting the workspace calls createWebStoreDocument.
 */
export const WEB_STORE_DEFAULTS: WebStoreDocument = {
  version: 1,
  mode: "crop",
  assetId: DEFAULT_WEB_STORE_ASSET_ID,
  cropSourceAssetId: "",
  crop: { ...DEFAULT_CROP },
  logoAssetId: "",
  brandName: "Your app",
  website: "your-app.example",
  showBrowserChrome: true,
  scenes: [createScene()],
  activeScene: 0,
};

export function sceneDefaults(): Omit<WebStoreScene, "id" | "layout"> {
  return { ...SCENE_DEFAULTS };
}

export function clampCropTransform(crop: Partial<CropTransform> | undefined): CropTransform {
  const zoom = Number.isFinite(crop?.zoom) ? (crop?.zoom as number) : 1;
  const x = Number.isFinite(crop?.x) ? (crop?.x as number) : 0;
  const y = Number.isFinite(crop?.y) ? (crop?.y as number) : 0;
  return {
    zoom: Math.min(CROP_ZOOM_MAX, Math.max(CROP_ZOOM_MIN, zoom)),
    x: Math.max(-1, Math.min(1, x)),
    y: Math.max(-1, Math.min(1, y)),
  };
}

export function normalizeDocument(
  saved: Partial<WebStoreDocument> | null | undefined,
): WebStoreDocument {
  const fallback = createWebStoreDocument();
  const scenes =
    Array.isArray(saved?.scenes) && saved.scenes.length > 0
      ? saved.scenes.map((scene) => ({
          ...createScene(scene),
          id: scene.id || newSceneId(),
        }))
      : fallback.scenes;
  const activeScene = Math.min(Math.max(0, Math.trunc(saved?.activeScene ?? 0)), scenes.length - 1);
  return {
    ...fallback,
    ...saved,
    version: 1,
    mode: saved?.mode === "compose" ? "compose" : "crop",
    crop: clampCropTransform(saved?.crop),
    scenes,
    activeScene: Number.isFinite(activeScene) ? activeScene : 0,
  };
}

export function referencedAssetIds(document: WebStoreDocument): string[] {
  const ids = new Set<string>();
  for (const scene of document.scenes) {
    if (scene.screenshotAssetId) ids.add(scene.screenshotAssetId);
  }
  if (document.cropSourceAssetId) ids.add(document.cropSourceAssetId);
  if (document.logoAssetId) ids.add(document.logoAssetId);
  return [...ids];
}

export function fileSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "web-store";
}
