import { describe, expect, it } from "vite-plus/test";

import { decodeBase64Text, formatPreviewText, isTextAsset } from "./text-preview";

function toBase64(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

describe("isTextAsset", () => {
  it("accepts text and JSON MIME types", () => {
    expect(isTextAsset({ name: "notes", mime: "text/plain" })).toBe(true);
    expect(isTextAsset({ name: "config", mime: "application/json" })).toBe(true);
    expect(isTextAsset({ name: "site", mime: "application/manifest+json" })).toBe(true);
  });

  it("falls back to the extension when the MIME type is generic", () => {
    expect(isTextAsset({ name: "README.md", mime: "application/octet-stream" })).toBe(true);
    expect(isTextAsset({ name: "expo-assets.config.json", mime: "" })).toBe(true);
    expect(isTextAsset({ name: "archive.zip", mime: "application/octet-stream" })).toBe(false);
  });

  it("leaves images, SVG included, to the image thumbnail", () => {
    expect(isTextAsset({ name: "icon.svg", mime: "image/svg+xml" })).toBe(false);
    expect(isTextAsset({ name: "icon.png", mime: "image/png" })).toBe(false);
  });
});

describe("decodeBase64Text", () => {
  it("decodes UTF-8", () => {
    expect(decodeBase64Text(toBase64("héllo — ✓"))).toEqual({
      text: "héllo — ✓",
      truncated: false,
    });
  });

  it("cuts long content and reports it", () => {
    expect(decodeBase64Text(toBase64("abcdef"), 3)).toEqual({ text: "abc", truncated: true });
  });
});

describe("formatPreviewText", () => {
  it("pretty-prints valid JSON", () => {
    expect(formatPreviewText({ name: "a.json", mime: "" }, '{"a":[1,2]}')).toBe(
      '{\n  "a": [\n    1,\n    2\n  ]\n}',
    );
  });

  it("returns invalid JSON and other text unchanged", () => {
    expect(formatPreviewText({ name: "a.json", mime: "" }, "{oops")).toBe("{oops");
    expect(formatPreviewText({ name: "a.md", mime: "" }, "# Title")).toBe("# Title");
  });
});
