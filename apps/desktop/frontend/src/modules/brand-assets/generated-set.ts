/**
 * The Brand Assets board keeps its generated files in the project library and
 * remembers them in the brand document, so they stay on the board between
 * visits until they are removed, regenerated or reset. This module holds the
 * pure parts of that: grouping, merging a regeneration into the kept set, and
 * the agent hand-off prompt built from where the files actually live.
 */

export type BrandAssetGroup = "icons" | "og" | "manifest";

export const BRAND_ASSET_GROUPS: readonly BrandAssetGroup[] = ["icons", "og", "manifest"];

export const BRAND_GROUP_LABELS: Record<BrandAssetGroup, string> = {
  icons: "Icons",
  og: "Social card",
  manifest: "Web manifest",
};

/** One generated file kept on the board, backed by a project library asset. */
export interface BrandGeneratedFile {
  name: string;
  assetId: string;
  group: BrandAssetGroup;
  bytes: number;
  /** Location inside the toolbox folder, e.g. "assets/brand-assets/og.png". */
  path?: string;
  /** Pixel size, when known (the social card records the size it was made at). */
  width?: number;
  height?: number;
  generatedAt: string;
}

export function brandAssetGroup(name: string): BrandAssetGroup {
  const lower = name.toLowerCase();
  if (lower.endsWith(".webmanifest")) return "manifest";
  if (lower === "og.png") return "og";
  return "icons";
}

export function brandAssetMime(name: string): string {
  const extension = name.toLowerCase().split(".").at(-1);
  switch (extension) {
    case "png":
      return "image/png";
    case "ico":
      return "image/x-icon";
    case "svg":
      return "image/svg+xml";
    case "webmanifest":
      return "application/manifest+json";
    case "json":
      return "application/json";
    default:
      return "application/octet-stream";
  }
}

/**
 * Merge freshly generated files into the kept set. Every file in a
 * regenerated group is replaced; files of other groups are kept untouched.
 * Returns the next set (in a stable display order) and the kept files that
 * were superseded, whose library assets the caller should remove.
 */
export function mergeGeneratedFiles(
  kept: readonly BrandGeneratedFile[],
  fresh: readonly BrandGeneratedFile[],
  groups: ReadonlySet<BrandAssetGroup>,
): { next: BrandGeneratedFile[]; superseded: BrandGeneratedFile[] } {
  const superseded = kept.filter((file) => groups.has(file.group));
  const retained = kept.filter((file) => !groups.has(file.group));
  const incoming = fresh.filter((file) => groups.has(file.group));
  return { next: sortGeneratedFiles([...retained, ...incoming]), superseded };
}

const GROUP_ORDER: Record<BrandAssetGroup, number> = { icons: 0, og: 1, manifest: 2 };

export function sortGeneratedFiles(files: readonly BrandGeneratedFile[]): BrandGeneratedFile[] {
  return [...files].sort(
    (a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.name.localeCompare(b.name),
  );
}

export interface BrandPromptOptions {
  /** Present for folder-backed projects, whose library sits in .assets-toolbox. */
  folderBacked: boolean;
}

function libraryLocation(file: BrandGeneratedFile, folderBacked: boolean): string {
  if (!file.path) return file.name;
  return folderBacked ? `.assets-toolbox/${file.path}` : file.path;
}

/** The hand-off prompt for an agent, naming where each kept file lives. */
export function buildBrandAgentPrompt(
  files: readonly BrandGeneratedFile[],
  options: BrandPromptOptions,
): string {
  if (files.length === 0) return "";
  const names = new Set(files.map((file) => file.name));
  const has = (name: string) => names.has(name);

  const sourceLines = files.map((file) => {
    const location = libraryLocation(file, options.folderBacked);
    const stored = location.split("/").at(-1);
    return stored === file.name ? `- ${location}` : `- ${location} (copy it as ${file.name})`;
  });

  const where = options.folderBacked
    ? "in this repository"
    : "in the project's Assets Toolbox library (open it from the Projects tab to reveal the folder)";

  const head: string[] = [];
  if (has("favicon.ico")) head.push(`<link rel="icon" href="/favicon.ico" sizes="any">`);
  if (has("favicon.svg")) head.push(`<link rel="icon" type="image/svg+xml" href="/favicon.svg">`);
  for (const [name, size] of [
    ["favicon-32x32.png", "32x32"],
    ["favicon-96x96.png", "96x96"],
  ] as const) {
    if (has(name)) head.push(`<link rel="icon" type="image/png" sizes="${size}" href="/${name}">`);
  }
  if (has("apple-touch-icon.png")) {
    head.push(`<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`);
  }
  if (has("site.webmanifest")) head.push(`<link rel="manifest" href="/site.webmanifest">`);
  const og = files.find((file) => file.name === "og.png");
  if (og) {
    head.push(`<meta property="og:image" content="/og.png">`);
    if (og.width && og.height) {
      head.push(`<meta property="og:image:width" content="${og.width}">`);
      head.push(`<meta property="og:image:height" content="${og.height}">`);
    }
    head.push(`<meta name="twitter:card" content="summary_large_image">`);
    head.push(`<meta name="twitter:image" content="/og.png">`);
  }

  const parts = [
    `Brand assets were generated with Assets Toolbox and are stored ${where}:`,
    sourceLines.join("\n"),
    "Copy them, keeping the file names above, into the public/static directory of every app in " +
      "this project that serves pages (for example the web app and the docs site). Do not move or " +
      "delete the originals; Assets Toolbox keeps them.",
  ];
  if (head.length > 0) {
    parts.push(
      "Then wire them into each app's HTML <head> (or its framework's metadata/head config), " +
        "replacing any existing favicon, manifest or social image tags:\n" +
        head.join("\n"),
    );
  }
  if (has("site.webmanifest")) {
    parts.push(
      "site.webmanifest references the web-app-manifest-*.png icons by relative path, so keep " +
        "them in the same directory as the manifest.",
    );
  }
  if (has("og.png")) {
    parts.push(
      "og:image should be an absolute URL in production: prefix /og.png with the site's origin " +
        "if the framework does not do it for you.",
    );
  }
  return parts.join("\n\n");
}
