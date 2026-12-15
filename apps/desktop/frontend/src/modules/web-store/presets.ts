/**
 * Chrome Web Store image sizes from the developer dashboard's graphic-asset
 * fields. Screenshots come in two accepted sizes; the promo tiles are separate
 * listing images. The renderer always draws at the exact pixel size so an
 * export can be uploaded without resizing.
 */

export type WebStoreAssetId = "screenshot-1280" | "screenshot-640" | "small-promo" | "marquee";

export type WebStoreAssetKind = "screenshot" | "promo";

export interface WebStoreAssetSpec {
  id: WebStoreAssetId;
  label: string;
  shortLabel: string;
  kind: WebStoreAssetKind;
  width: number;
  height: number;
  maxCount: number;
  hint: string;
  /** Stable file stem used by exports. */
  fileName: string;
}

export const WEB_STORE_ASSETS: readonly WebStoreAssetSpec[] = [
  {
    id: "screenshot-1280",
    label: "Screenshot · 1280 × 800",
    shortLabel: "1280 × 800",
    kind: "screenshot",
    width: 1280,
    height: 800,
    maxCount: 5,
    hint: "Recommended listing size. Upload up to five.",
    fileName: "web-store-screenshot-1280x800",
  },
  {
    id: "screenshot-640",
    label: "Screenshot · 640 × 400",
    shortLabel: "640 × 400",
    kind: "screenshot",
    width: 640,
    height: 400,
    maxCount: 5,
    hint: "Smaller accepted size for listing screenshots.",
    fileName: "web-store-screenshot-640x400",
  },
  {
    id: "small-promo",
    label: "Small promo tile · 440 × 280",
    shortLabel: "440 × 280",
    kind: "promo",
    width: 440,
    height: 280,
    maxCount: 1,
    hint: "Shown in search results and category pages.",
    fileName: "web-store-small-promo-tile-440x280",
  },
  {
    id: "marquee",
    label: "Marquee promo tile · 1400 × 560",
    shortLabel: "1400 × 560",
    kind: "promo",
    width: 1400,
    height: 560,
    maxCount: 1,
    hint: "The wide banner used on the Chrome Web Store home page.",
    fileName: "web-store-marquee-promo-tile-1400x560",
  },
];

export const DEFAULT_WEB_STORE_ASSET_ID: WebStoreAssetId = "screenshot-1280";

export function getWebStoreAsset(id: string | undefined): WebStoreAssetSpec {
  return WEB_STORE_ASSETS.find((asset) => asset.id === id) ?? WEB_STORE_ASSETS[0]!;
}

export function isWebStoreAssetId(value: unknown): value is WebStoreAssetId {
  return WEB_STORE_ASSETS.some((asset) => asset.id === value);
}

export function maxScenesFor(asset: WebStoreAssetSpec): number {
  return asset.kind === "screenshot" ? asset.maxCount : 1;
}
