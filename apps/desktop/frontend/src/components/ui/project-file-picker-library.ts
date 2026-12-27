import type { PickFilesOptions } from "../../lib/project-files";
import type { AssetRecord, ToolId } from "../../lib/projects/types";

/** Picker root id for the open project's saved assets (not a folder on disk). */
export const LIBRARY_ROOT_ID = "library";

/** Whether a saved project asset suits what the importing tool accepts. */
export function acceptsLibraryAsset(
  asset: AssetRecord,
  accept: PickFilesOptions["accept"] = "images",
): boolean {
  const isSvg = asset.mime === "image/svg+xml" || asset.name.toLowerCase().endsWith(".svg");
  if (accept === "svg") return isSvg;
  return isSvg || asset.mime.startsWith("image/");
}

/** Newest first: the asset just made in another tool is the likely pick. */
export function sortLibraryAssets(assets: AssetRecord[]): AssetRecord[] {
  return [...assets].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

const TOOL_NAMES: Record<ToolId, string> = {
  compose: "Icon Compose",
  brand: "Brand Assets",
  og: "OG Images",
  expo: "Expo Assets",
  studio: "Screenshot Studio",
  "web-store": "Web Store Shots",
  sound: "Cabra Sound",
  inspect: "Social Inspect",
  ai: "AI Generate",
};

const KIND_NAMES: Record<AssetRecord["kind"], string> = {
  source: "Source",
  generated: "Generated",
  export: "Export",
  download: "Download",
};

/** Where an asset came from: the tool that made it, else its kind. */
export function libraryAssetSource(asset: AssetRecord): string {
  const tool = asset.origin?.tool;
  return (tool && TOOL_NAMES[tool]) || KIND_NAMES[asset.kind] || asset.kind;
}
