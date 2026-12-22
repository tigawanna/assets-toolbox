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
    case "md":
      return "text/markdown";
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

/** Name of the usage notes kept beside the generated files. */
export const BRAND_INSTRUCTIONS_FILE = "README.md";
export const BRAND_INSTRUCTIONS_MIME = "text/markdown";

export interface BrandHeadTag {
  tag: "link" | "meta";
  attrs: ReadonlyArray<readonly [string, string]>;
}

function libraryLocation(file: BrandGeneratedFile, folderBacked: boolean): string {
  if (!file.path) return file.name;
  return folderBacked ? `.assets-toolbox/${file.path}` : file.path;
}

/** Element order in the document and in head-tag output. */
const BRAND_FILE_ORDER = [
  "favicon.ico",
  "favicon.svg",
  "favicon-32x32.png",
  "favicon-96x96.png",
  "apple-touch-icon.png",
  "web-app-manifest-192x192.png",
  "web-app-manifest-512x512.png",
  "site.webmanifest",
  "og.png",
];

function orderedBrandFiles(files: readonly BrandGeneratedFile[]): BrandGeneratedFile[] {
  const rank = (name: string) => {
    const index = BRAND_FILE_ORDER.indexOf(name);
    return index === -1 ? BRAND_FILE_ORDER.length : index;
  };
  return [...files].sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
}

/** The `<link>` and `<meta>` tags that wire the generated files into a page head. */
export function brandHeadTags(files: readonly BrandGeneratedFile[]): BrandHeadTag[] {
  const names = new Set(files.map((file) => file.name));
  const has = (name: string) => names.has(name);
  const tags: BrandHeadTag[] = [];
  const link = (...attrs: Array<readonly [string, string]>) => tags.push({ tag: "link", attrs });
  const meta = (...attrs: Array<readonly [string, string]>) => tags.push({ tag: "meta", attrs });

  if (has("favicon.ico")) link(["rel", "icon"], ["href", "/favicon.ico"], ["sizes", "any"]);
  if (has("favicon.svg"))
    link(["rel", "icon"], ["type", "image/svg+xml"], ["href", "/favicon.svg"]);
  for (const [name, size] of [
    ["favicon-32x32.png", "32x32"],
    ["favicon-96x96.png", "96x96"],
  ] as const) {
    if (has(name))
      link(["rel", "icon"], ["type", "image/png"], ["sizes", size], ["href", `/${name}`]);
  }
  if (has("apple-touch-icon.png")) {
    link(["rel", "apple-touch-icon"], ["sizes", "180x180"], ["href", "/apple-touch-icon.png"]);
  }
  if (has("site.webmanifest")) link(["rel", "manifest"], ["href", "/site.webmanifest"]);
  const og = files.find((file) => file.name === "og.png");
  if (og) {
    meta(["property", "og:image"], ["content", "/og.png"]);
    if (og.width && og.height) {
      meta(["property", "og:image:width"], ["content", String(og.width)]);
      meta(["property", "og:image:height"], ["content", String(og.height)]);
    }
    meta(["name", "twitter:card"], ["content", "summary_large_image"]);
    meta(["name", "twitter:image"], ["content", "/og.png"]);
  }
  return tags;
}

/** Render head tags as HTML, e.g. `<link rel="icon" href="/favicon.ico" sizes="any">`. */
export function renderBrandHeadTags(tags: readonly BrandHeadTag[]): string[] {
  return tags.map(({ tag, attrs }) => {
    const rendered = attrs.map(([key, value]) => ` ${key}="${value}"`).join("");
    return `<${tag}${rendered}>`;
  });
}

/** The hand-off prompt for an agent, naming where each kept file lives. */
export function buildBrandAgentPrompt(
  files: readonly BrandGeneratedFile[],
  options: BrandPromptOptions,
): string {
  if (files.length === 0) return "";

  const sourceLines = files.map((file) => {
    const location = libraryLocation(file, options.folderBacked);
    const stored = location.split("/").at(-1);
    return stored === file.name ? `- ${location}` : `- ${location} (copy it as ${file.name})`;
  });

  const where = options.folderBacked
    ? "in this repository"
    : "in the project's Assets Toolbox library (open it from the Projects tab to reveal the folder)";
  const head = renderBrandHeadTags(brandHeadTags(files));
  const names = new Set(files.map((file) => file.name));
  const has = (name: string) => names.has(name);

  const parts = [
    `Brand assets were generated with Assets Toolbox and are stored ${where}:`,
    sourceLines.join("\n"),
    `The same folder contains ${BRAND_INSTRUCTIONS_FILE} with exact placement notes for ` +
      "Next.js (App and Pages Router), TanStack Start, Vite/SPAs and plain HTML. Read it before " +
      "copying the files.",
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

const BRAND_FILE_NOTES: Record<string, string> = {
  "favicon.ico": "multi-size favicon (16, 32 and 48 px)",
  "favicon.svg": "vector favicon for browsers that support SVG icons",
  "favicon-32x32.png": "32 px PNG favicon",
  "favicon-96x96.png": "96 px PNG favicon",
  "apple-touch-icon.png": "180 px iOS home-screen icon",
  "web-app-manifest-192x192.png": "192 px maskable icon for the web manifest",
  "web-app-manifest-512x512.png": "512 px maskable icon for the web manifest",
  "site.webmanifest": "web app manifest (name, colours, start URL, display mode)",
  "og.png": "social card for Open Graph and Twitter",
};

function describeBrandFile(file: BrandGeneratedFile): string {
  if (file.name === "og.png" && file.width && file.height) {
    return `${BRAND_FILE_NOTES["og.png"]} (${file.width} × ${file.height})`;
  }
  return BRAND_FILE_NOTES[file.name] ?? "generated brand asset";
}

/** Next.js App Router file conventions: these are picked up without any <link> tags. */
const NEXT_APP_CONVENTIONS: Record<string, string> = {
  "favicon.ico": "app/favicon.ico",
  "favicon.svg": "app/icon.svg",
  "apple-touch-icon.png": "app/apple-icon.png",
  "site.webmanifest": "app/manifest.webmanifest",
  "og.png": "app/opengraph-image.png",
};

function renderHeadBlock(tags: readonly BrandHeadTag[]): string {
  return ["<head>", ...renderBrandHeadTags(tags).map((tag) => `  ${tag}`), "</head>"].join("\n");
}

function renderTanStackHead(tags: readonly BrandHeadTag[]): string {
  const rows = (kind: BrandHeadTag["tag"]) =>
    tags
      .filter((tag) => tag.tag === kind)
      .map(
        ({ attrs }) =>
          `      { ${attrs.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(", ")} },`,
      );
  const sections: string[] = [];
  const links = rows("link");
  if (links.length > 0) sections.push(`  links: [\n${links.join("\n")}\n  ],`);
  const metas = rows("meta");
  if (metas.length > 0) sections.push(`  meta: [\n${metas.join("\n")}\n  ],`);
  return ["head: () => ({", ...sections, "}),"].join("\n");
}

/**
 * A README.md written next to the generated files. An agent pointed at the
 * directory can read it and know exactly where each file belongs in Next.js,
 * TanStack Start, a Vite/SPA setup or a plain HTML site.
 */
export function buildBrandInstructions(
  files: readonly BrandGeneratedFile[],
  options: BrandPromptOptions,
): string {
  if (files.length === 0) return "";

  const names = new Set(files.map((file) => file.name));
  const has = (name: string) => names.has(name);
  const ordered = orderedBrandFiles(files);
  const tags = brandHeadTags(files);
  const lines: string[] = [];

  const sourceDir = options.folderBacked
    ? "`.assets-toolbox/assets/brand-assets/`"
    : "the project's Assets Toolbox library folder (Projects tab → reveal folder)";

  lines.push("# Brand assets");
  lines.push("");
  lines.push(
    "Generated with Assets Toolbox. This file sits next to the source copies of the brand set " +
      `(in ${sourceDir}) and is saved alongside them by Save all. Copy the files into ` +
      "your app; do not move or delete the originals here, so the set can be regenerated later.",
  );
  lines.push("");
  lines.push("## Files");
  lines.push("");
  lines.push("| File | What it is |");
  lines.push("| --- | --- |");
  for (const file of ordered) {
    lines.push(`| \`${file.name}\` | ${describeBrandFile(file)} |`);
  }
  lines.push("");

  // Next.js App Router
  const conventional = ordered.filter((file) => NEXT_APP_CONVENTIONS[file.name]);
  const extra = ordered.filter((file) => !NEXT_APP_CONVENTIONS[file.name]);
  lines.push("## Next.js (App Router)");
  lines.push("");
  if (conventional.length > 0) {
    lines.push(
      "Copy these into the `app` directory (next to `layout.tsx`) using Next.js file conventions. " +
        "Next.js picks them up automatically and writes the `<link>`/`<meta>` tags for you; no " +
        "manual tags are needed for these files:",
    );
    lines.push("");
    lines.push("| Source file | Copy to |");
    lines.push("| --- | --- |");
    for (const file of conventional) {
      lines.push(`| \`${file.name}\` | \`${NEXT_APP_CONVENTIONS[file.name]}\` |`);
    }
    lines.push("");
  }
  if (extra.length > 0) {
    lines.push("Put the remaining files in `public/` (served from `/`):");
    lines.push("");
    for (const file of extra) {
      lines.push(`- \`${file.name}\` → \`public/${file.name}\``);
    }
    lines.push("");
  } else {
    lines.push(
      "If you would rather keep all of them in `public/`, put every file there instead and " +
        "declare the tags yourself with the `metadata` export.",
    );
    lines.push("");
  }
  if (has("og.png")) {
    lines.push(
      "Set `metadataBase` in `app/layout.tsx` so the social image resolves to an absolute URL:",
    );
    lines.push("");
    lines.push("```ts");
    lines.push("export const metadata = {");
    lines.push('  metadataBase: new URL("https://your-domain.com"),');
    lines.push("};");
    lines.push("```");
    lines.push("");
  }

  // Next.js Pages Router
  lines.push("## Next.js (Pages Router)");
  lines.push("");
  lines.push(
    "Copy every file into `public/`, then render these tags in `pages/_document.tsx` inside " +
      "`<Head>` (or with `next/head`):",
  );
  lines.push("");
  lines.push("```html");
  lines.push(...renderBrandHeadTags(tags));
  lines.push("```");
  lines.push("");

  // TanStack Start
  lines.push("## TanStack Start");
  lines.push("");
  lines.push(
    "Copy every file into `public/` — TanStack Start serves `public/` from the site root — then " +
      "add these entries to the `head` option of the root route (`src/routes/__root.tsx`):",
  );
  lines.push("");
  lines.push("```ts");
  lines.push(renderTanStackHead(tags));
  lines.push("```");
  lines.push("");

  // Vite / SPA
  lines.push("## Vite / React SPA");
  lines.push("");
  lines.push(
    "Copy every file into `public/` (Vite copies it to the build root), then add these tags to " +
      "`index.html`:",
  );
  lines.push("");
  lines.push("```html");
  lines.push(...renderBrandHeadTags(tags));
  lines.push("```");
  lines.push("");

  // Plain HTML
  lines.push("## Plain HTML");
  lines.push("");
  lines.push(
    "Put the files next to `index.html` (or in whatever folder your server serves as the site " +
      "root) and add these tags inside `<head>`:",
  );
  lines.push("");
  lines.push("```html");
  lines.push(renderHeadBlock(tags));
  lines.push("```");
  lines.push("");

  // Notes
  const notes: string[] = [];
  if (has("site.webmanifest")) {
    notes.push(
      "`site.webmanifest` references `web-app-manifest-192x192.png` and " +
        "`web-app-manifest-512x512.png` by relative path, so keep those PNGs in the same " +
        "directory as the manifest.",
    );
  }
  if (has("og.png")) {
    notes.push(
      "`og:image` and `twitter:image` must be absolute URLs in production. Replace `/og.png` " +
        "in the tags above with `https://your-domain.com/og.png` (or set the framework's base URL, " +
        "such as Next.js `metadataBase`).",
    );
  }
  if (has("favicon.ico")) {
    notes.push("`favicon.ico` bundles the 16, 32 and 48 px sizes in one file.");
  }
  if (notes.length > 0) {
    lines.push("## Notes");
    lines.push("");
    for (const note of notes) lines.push(`- ${note}`);
    lines.push("");
  }

  return lines.join("\n");
}
