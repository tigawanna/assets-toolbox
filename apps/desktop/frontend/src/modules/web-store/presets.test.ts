import { describe, expect, it } from "vite-plus/test";

import { getWebStoreAsset, maxScenesFor, WEB_STORE_ASSETS } from "./presets";

describe("Chrome Web Store asset sizes", () => {
  it("matches the developer dashboard sizes", () => {
    expect(
      WEB_STORE_ASSETS.map((asset) => [asset.width, asset.height, asset.kind, asset.maxCount]),
    ).toEqual([
      [1280, 800, "screenshot", 5],
      [640, 400, "screenshot", 5],
      [440, 280, "promo", 1],
      [1400, 560, "promo", 1],
    ]);
  });

  it("falls back to the recommended screenshot size", () => {
    expect(getWebStoreAsset("missing").id).toBe("screenshot-1280");
    expect(maxScenesFor(getWebStoreAsset("screenshot-640"))).toBe(5);
    expect(maxScenesFor(getWebStoreAsset("marquee"))).toBe(1);
  });
});
