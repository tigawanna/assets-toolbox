import { describe, expect, it } from "vite-plus/test";

import {
  brandAssetGroup,
  brandHeadTags,
  buildBrandAgentPrompt,
  buildBrandInstructions,
  mergeGeneratedFiles,
  renderBrandHeadTags,
  type BrandGeneratedFile,
} from "./generated-set";

function file(name: string, assetId: string, path?: string): BrandGeneratedFile {
  return {
    name,
    assetId,
    group: brandAssetGroup(name),
    bytes: 10,
    path,
    generatedAt: "2026-12-12T00:00:00Z",
  };
}

describe("brand generated set", () => {
  it("groups files by what produced them", () => {
    expect(brandAssetGroup("favicon.ico")).toBe("icons");
    expect(brandAssetGroup("web-app-manifest-192x192.png")).toBe("icons");
    expect(brandAssetGroup("og.png")).toBe("og");
    expect(brandAssetGroup("site.webmanifest")).toBe("manifest");
  });

  it("renders head tags only for the files that exist", () => {
    const files = [
      file("favicon.ico", "a1"),
      { ...file("og.png", "a2"), width: 1200, height: 630 },
    ];
    expect(renderBrandHeadTags(brandHeadTags(files))).toEqual([
      '<link rel="icon" href="/favicon.ico" sizes="any">',
      '<meta property="og:image" content="/og.png">',
      '<meta property="og:image:width" content="1200">',
      '<meta property="og:image:height" content="630">',
      '<meta name="twitter:card" content="summary_large_image">',
      '<meta name="twitter:image" content="/og.png">',
    ]);
  });

  it("regenerating icons keeps the social card and manifest", () => {
    const kept = [
      file("favicon.ico", "a_old1"),
      file("favicon.svg", "a_old2"),
      file("og.png", "a_og"),
      file("site.webmanifest", "a_man"),
    ];
    const fresh = [
      file("favicon.ico", "a_new1"),
      file("og.png", "a_ignored"),
      file("site.webmanifest", "a_ignored2"),
    ];
    const { next, superseded } = mergeGeneratedFiles(kept, fresh, new Set(["icons"]));
    expect(next.map((item) => item.assetId)).toEqual(["a_new1", "a_og", "a_man"]);
    // favicon.svg was not produced this time, so it goes with the old icon set.
    expect(superseded.map((item) => item.assetId)).toEqual(["a_old1", "a_old2"]);
  });

  it("builds a prompt that points at the stored files", () => {
    const prompt = buildBrandAgentPrompt(
      [
        file("favicon.ico", "a1", "assets/brand-assets/favicon.ico"),
        { ...file("og.png", "a2", "assets/brand-assets/og-1.png"), width: 1200, height: 630 },
        file("site.webmanifest", "a3", "assets/brand-assets/site.webmanifest"),
      ],
      { folderBacked: true },
    );
    expect(prompt).toContain("- .assets-toolbox/assets/brand-assets/favicon.ico");
    expect(prompt).toContain(".assets-toolbox/assets/brand-assets/og-1.png (copy it as og.png)");
    expect(prompt).toContain('<link rel="manifest" href="/site.webmanifest">');
    expect(prompt).toContain('<meta property="og:image:width" content="1200">');
    expect(prompt).not.toContain("apple-touch-icon");
  });

  it("has no prompt without files", () => {
    expect(buildBrandAgentPrompt([], { folderBacked: true })).toBe("");
  });

  it("points the hand-off prompt at the README in the same folder", () => {
    const prompt = buildBrandAgentPrompt(
      [file("favicon.ico", "a1", "assets/brand-assets/favicon.ico")],
      { folderBacked: true },
    );
    expect(prompt).toContain("README.md");
    expect(prompt).toContain(".assets-toolbox/assets/brand-assets/favicon.ico");
  });

  it("writes placement notes for Next.js, TanStack Start, SPAs and plain HTML", () => {
    const instructions = buildBrandInstructions(
      [
        file("favicon.ico", "a1", "assets/brand-assets/favicon.ico"),
        { ...file("og.png", "a2", "assets/brand-assets/og.png"), width: 1200, height: 630 },
        file("site.webmanifest", "a3", "assets/brand-assets/site.webmanifest"),
        file(
          "web-app-manifest-192x192.png",
          "a4",
          "assets/brand-assets/web-app-manifest-192x192.png",
        ),
      ],
      { folderBacked: true },
    );
    expect(instructions).toContain("# Brand assets");
    expect(instructions).toContain("| `favicon.ico` | `app/favicon.ico` |");
    expect(instructions).toContain("| `og.png` | `app/opengraph-image.png` |");
    expect(instructions).toContain("| `site.webmanifest` | `app/manifest.webmanifest` |");
    expect(instructions).toContain(
      "- `web-app-manifest-192x192.png` → `public/web-app-manifest-192x192.png`",
    );
    expect(instructions).toContain("## TanStack Start");
    expect(instructions).toContain("head: () => ({");
    expect(instructions).toContain('{ rel: "manifest", href: "/site.webmanifest" },');
    expect(instructions).toContain("## Vite / React SPA");
    expect(instructions).toContain('<link rel="icon" href="/favicon.ico" sizes="any">');
    expect(instructions).toContain("1200 × 630");
    expect(instructions).not.toContain("apple-touch-icon");
  });

  it("has no placement notes without files", () => {
    expect(buildBrandInstructions([], { folderBacked: true })).toBe("");
  });
});
