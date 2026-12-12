import { describe, expect, it } from "vite-plus/test";

import {
  brandAssetGroup,
  buildBrandAgentPrompt,
  mergeGeneratedFiles,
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
});
