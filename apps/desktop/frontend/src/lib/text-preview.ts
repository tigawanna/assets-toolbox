/** Extensions shown as plain text even when the stored MIME type is generic. */
const TEXT_EXTENSIONS = new Set([
  "json",
  "jsonc",
  "json5",
  "md",
  "mdx",
  "markdown",
  "txt",
  "text",
  "log",
  "csv",
  "tsv",
  "yml",
  "yaml",
  "toml",
  "ini",
  "env",
  "xml",
  "svg",
  "html",
  "css",
  "js",
  "mjs",
  "cjs",
  "ts",
  "tsx",
  "jsx",
  "sh",
]);

const TEXT_MIMES = new Set([
  "application/json",
  "application/ld+json",
  "application/manifest+json",
  "application/xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/javascript",
  "application/typescript",
]);

/** Files larger than this are cut off in the viewer to keep the page responsive. */
export const TEXT_PREVIEW_MAX_BYTES = 512 * 1024;

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * True for files to preview as text. Images (SVG included) keep their image
 * thumbnail, so they are excluded here.
 */
export function isTextAsset(asset: { name: string; mime: string }): boolean {
  if (asset.mime.startsWith("image/")) return false;
  if (asset.mime.startsWith("text/")) return true;
  if (TEXT_MIMES.has(asset.mime) || asset.mime.endsWith("+json")) return true;
  return TEXT_EXTENSIONS.has(extensionOf(asset.name));
}

/** Decodes base64 file content as UTF-8, keeping at most `maxBytes` bytes. */
export function decodeBase64Text(
  base64: string,
  maxBytes = TEXT_PREVIEW_MAX_BYTES,
): { text: string; truncated: boolean } {
  const binary = atob(base64);
  const length = Math.min(binary.length, maxBytes);
  const bytes = new Uint8Array(length);
  for (let index = 0; index < length; index += 1) bytes[index] = binary.charCodeAt(index);
  // A cut can split a multi-byte character; the decoder replaces that tail with U+FFFD.
  const text = new TextDecoder("utf-8").decode(bytes);
  return { text, truncated: binary.length > maxBytes };
}

/** Pretty-prints JSON with two-space indents; any other text, or invalid JSON, comes back unchanged. */
export function formatPreviewText(asset: { name: string; mime: string }, text: string): string {
  const isJson = asset.mime.includes("json") || extensionOf(asset.name) === "json";
  if (!isJson) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
