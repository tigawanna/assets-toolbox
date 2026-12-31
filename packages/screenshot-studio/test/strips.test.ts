import { describe, expect, it } from "vite-plus/test";

import { listPresets, STORE_LISTINGS } from "../src/lib/presets";
import { boardCollections, collectionFrame, collectionOrigin } from "../src/lib/scenes";
import { addStrips, checkSliceCount, exportStem, stripProblem } from "../src/lib/strips";
import { createDeviceNode, defaultBoard } from "../src/lib/studio";

const strip = (presetId: string, sliceCount: number, store: "play" | "app-store" = "play") => ({
  ...boardCollections(defaultBoard("Launch"))[0]!,
  store,
  presetId,
  sliceCount,
});

describe("store presets", () => {
  it("names the files of every size differently, starting with the store", () => {
    const files = listPresets().map((preset) => preset.file);
    expect(new Set(files).size).toBe(files.length);
    expect(files).toEqual(
      expect.arrayContaining([
        "android-play-store-phone",
        "android-play-store-desktop",
        "ios-app-store-tablet",
        "mac-app-store-desktop",
      ]),
    );
  });

  it("starts every size with a number of slices the store takes", () => {
    for (const listing of STORE_LISTINGS) {
      for (const preset of listing.presets) {
        expect(preset.store).toBe(listing.id);
        expect(stripProblem(strip(preset.id, preset.start, listing.id))).toBeNull();
      }
    }
  });

  it("keeps Google Play sizes inside the shapes Play takes", () => {
    const ratio = (id: string) => {
      const { width, height } = collectionFrame(strip(id, 1));
      return width / height;
    };
    expect(ratio("phone-portrait")).toBe(9 / 16);
    expect(ratio("tablet-9x16")).toBe(9 / 16);
    expect(ratio("tablet-16x9")).toBe(16 / 9);
    expect(ratio("chromebook")).toBe(16 / 9);
    expect(ratio("foldable-square")).toBe(1);
    expect(ratio("foldable-wide")).toBe(4 / 3);
    expect(ratio("foldable-cover")).toBe(10 / 16);
    expect(ratio("xr")).toBe(8 / 5);
  });
});

describe("adding strips", () => {
  it("replaces the unused starting strip and stacks the new ones without overlap", () => {
    const { board, added } = addStrips(
      defaultBoard("Launch"),
      [],
      [
        { store: "play", presetId: "phone-portrait" },
        { store: "play", presetId: "chromebook" },
        { store: "app-store", presetId: "ipad-13", slices: 3 },
      ],
    );
    const strips = boardCollections(board);
    expect(strips).toEqual(added);
    expect(strips.map((item) => [item.name, item.sliceCount])).toEqual([
      ["Phone", 5],
      ["Desktop", 4],
      ["iPad 13″", 3],
    ]);
    // The board itself mirrors its first strip.
    expect(board.presetId).toBe("phone-portrait");
    for (const [index, item] of strips.entries()) {
      const above = strips[index - 1];
      if (above === undefined) continue;
      const bottom = collectionOrigin(board, above.id).y + collectionFrame(above).height;
      expect(collectionOrigin(board, item.id).y).toBeGreaterThan(bottom);
    }
  });

  it("keeps a strip that has work on it, and gives repeated names a number", () => {
    const start = defaultBoard("Launch");
    const once = addStrips(
      start,
      [createDeviceNode("phone-punch", start, 0)],
      [{ store: "play", presetId: "phone-portrait" }],
    );
    const twice = addStrips(once.board, [], [{ store: "play", presetId: "phone-portrait" }]);
    expect(boardCollections(twice.board).map((item) => item.name)).toEqual([
      "Scenes",
      "Phone",
      "Phone 2",
    ]);
  });

  it("refuses unknown and retired sizes, and more slices than the store takes", () => {
    const add = (presetId: string, slices?: number) => () =>
      addStrips(defaultBoard(), [], [{ store: "play", presetId, slices }]);
    expect(add("nope")).toThrow("Unknown preset");
    expect(add("tablet-portrait")).toThrow("Unknown preset");
    expect(add("feature-graphic", 2)).toThrow("takes 1 to 1");
  });
});

describe("store limits", () => {
  it("says what is wrong with a strip", () => {
    expect(stripProblem(strip("feature-graphic", 5))).toContain("Remove 4");
    expect(stripProblem(strip("chromebook", 3))).toContain("Add 1");
    expect(stripProblem(strip("tablet-portrait", 5))).toContain("does not take this size");
  });

  it("stops at the store's limit but still lets an oversized strip shrink", () => {
    expect(() => checkSliceCount(strip("phone-portrait", 8), 9)).toThrow("at most 8");
    expect(() => checkSliceCount(strip("feature-graphic", 5), 4)).not.toThrow();
  });
});

describe("export names", () => {
  it("starts with the store and device, and leaves out names that say nothing more", () => {
    const named = (name: string, board = "My App") =>
      exportStem(board, { ...strip("phone-portrait", 5), name });
    expect(named("Phone")).toBe("android-play-store-phone-my-app");
    expect(named("Phone 2")).toBe("android-play-store-phone-my-app-2");
    expect(named("Dark mode")).toBe("android-play-store-phone-my-app-dark-mode");
    expect(named("Phone", "Untitled")).toBe("android-play-store-phone");
  });
});
