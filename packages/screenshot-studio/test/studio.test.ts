import { describe, expect, it } from "vite-plus/test";

import {
  applyStoreRules,
  cloneSceneCollection,
  deviceForStore,
  duplicateBoardName,
  presetForStore,
  variantBoardName,
} from "../src/lib/store-rules";
import { findPreset, listPresets } from "../src/lib/presets";
import {
  applyCollectionHandleDrag,
  boardBounds,
  boardCollections,
  COLLECTION_HANDLE,
  collectionOrigin,
  fitCamera,
  panCamera,
  patchCollection,
  removeSceneCollection,
  zoomCamera,
} from "../src/lib/scenes";
import {
  createDeviceNode,
  createLineNode,
  createOverlayNode,
  defaultBoard,
  deviceAspectLocked,
  deviceRadii,
  deviceLooksStretched,
  layerOrder,
  moveLayer,
  nextStackZ,
  resizeDevice,
  restoreDeviceAspect,
  retargetDevice,
  stackNodes,
} from "../src/lib/studio";

describe("retargetDevice", () => {
  it("swaps the model, keeps height, and recentres", () => {
    const node = createDeviceNode("foldable-open", defaultBoard());
    const next = retargetDevice(node, "phone-punch");
    expect(next.model).toBe("phone-punch");
    expect(next.name).toBe("Phone · punch hole");
    expect(next.height).toBeUndefined();
    expect(next.width).toBeLessThan(node.width);
    expect(next.x).toBeGreaterThan(node.x);
  });

  it("keeps a custom name", () => {
    const node = { ...createDeviceNode("phone-flat", defaultBoard()), name: "Hero shot" };
    expect(retargetDevice(node, "ipad").name).toBe("Hero shot");
  });

  it("no-ops when the model is unchanged", () => {
    const node = createDeviceNode("tablet", defaultBoard());
    expect(retargetDevice(node, "tablet")).toEqual({});
  });
});

describe("device aspect", () => {
  it("locks new devices and treats missing flags as locked", () => {
    const node = createDeviceNode("phone-punch", defaultBoard());
    expect(node.aspectLocked).toBe(true);
    expect(deviceAspectLocked(node)).toBe(true);
    expect(deviceAspectLocked({ ...node, aspectLocked: undefined })).toBe(true);
    expect(deviceAspectLocked({ ...node, aspectLocked: false })).toBe(false);
  });

  it("keeps ratio when resizing a locked device", () => {
    const node = createDeviceNode("iphone-island", defaultBoard());
    const next = resizeDevice(node, "height", node.height * 2);
    expect(next.height).toBe(node.height * 2);
    expect((next.width ?? 0) / (next.height ?? 1)).toBeCloseTo(node.width / node.height, 2);
  });

  it("restores a stretched frame and re-locks it", () => {
    const node = {
      ...createDeviceNode("phone-punch", defaultBoard()),
      width: 900,
      aspectLocked: false,
    };
    expect(deviceLooksStretched(node)).toBe(true);
    const next = restoreDeviceAspect(node);
    expect(deviceLooksStretched({ ...node, ...next })).toBe(false);
    expect(next.aspectLocked).toBe(true);
  });
});

describe("store rules", () => {
  it("names a clone for Apple or Android", () => {
    expect(variantBoardName("Hero phones", "app-store")).toBe("Hero phones · Apple");
    expect(variantBoardName("Hero phones · Apple", "play")).toBe("Hero phones · Android");
    expect(duplicateBoardName("Hero phones")).toBe("Hero phones copy");
  });

  it("maps Play phone portrait to App Store 6.9", () => {
    const board = defaultBoard("Hero");
    expect(presetForStore(board, "app-store")).toBe("iphone-6-9");
    expect(presetForStore({ ...board, store: "app-store", presetId: "iphone-6-9" }, "play")).toBe(
      "phone-portrait",
    );
  });

  it("swaps Android frames to iPhone when targeting Apple", () => {
    expect(deviceForStore("phone-punch", "app-store")).toBe("iphone-island");
    expect(deviceForStore("tablet", "app-store")).toBe("ipad");
    expect(deviceForStore("iphone-island", "play")).toBe("phone-punch");
    expect(deviceForStore("laptop", "app-store")).toBe("laptop");
  });

  it("resizes the board and retargets Android frames to iPhone", () => {
    const board = { ...defaultBoard("Launch"), sliceCount: 5 };
    const phone = createDeviceNode("phone-punch", board, 0);
    const next = applyStoreRules({ board, nodes: [phone] }, "app-store");
    expect(next.board.store).toBe("app-store");
    expect(next.board.presetId).toBe("iphone-6-9");
    expect(next.board.sliceCount).toBe(5);
    expect(next.nodes).toHaveLength(1);
    expect(next.nodes[0]?.type).toBe("device");
    if (next.nodes[0]?.type === "device") {
      expect(next.nodes[0].model).toBe("iphone-island");
      expect(next.nodes[0].height).toBeGreaterThan(phone.height);
    }
  });

  it("clones a scene strip onto the same board instead of a new project", () => {
    const board = defaultBoard("Launch");
    const phone = createDeviceNode("phone-punch", board, 0);
    const next = cloneSceneCollection(board, [phone], "col-main", "app-store");
    const collections = boardCollections(next.board);
    expect(collections).toHaveLength(2);
    expect(collections[0]?.store).toBe("play");
    expect(collections[1]?.store).toBe("app-store");
    expect(collections[1]?.name).toBe("Scenes · Apple");
    expect(next.board.name).toBe("Launch");
    expect(next.nodes).toHaveLength(2);
    expect(next.nodes[0]?.collectionId).toBe("col-main");
    expect(next.nodes[1]?.collectionId).toBe(collections[1]?.id);
    expect(next.nodes[1]?.collectionId).not.toBe("col-main");
    const source = collectionOrigin(next.board, "col-main");
    expect(collections[1]?.x).toBe(source.x);
    expect(collections[1]?.y).toBeGreaterThan(source.y);
  });

  it("clones a phone strip for tablets in a size Play takes", () => {
    const board = { ...defaultBoard("Launch"), sliceCount: 2 };
    const phone = createDeviceNode("phone-punch", board, 1);
    const next = cloneSceneCollection(board, [phone], "col-main", undefined, "tablet");
    const strip = boardCollections(next.board)[1]!;
    expect(strip).toMatchObject({
      name: "Scenes · Tablet",
      store: "play",
      presetId: "tablet-9x16",
    });
    const size = findPreset(strip.store, strip.presetId)!;
    expect(size.width / size.height).toBe(9 / 16);
    const tablet = next.nodes[1]!;
    if (tablet.type !== "device") throw new Error("expected a device");
    expect(tablet.model).toBe("tablet-portrait");
    expect(deviceLooksStretched(tablet)).toBe(false);
    // Still inside the second slice.
    expect(tablet.x).toBeGreaterThanOrEqual(size.width);
    expect(tablet.x + tablet.width).toBeLessThanOrEqual(size.width * 2);
  });

  it("keeps pictures in proportion on a Chromebook strip and crops backgrounds", () => {
    const board = defaultBoard("Launch");
    const picture = (id: string, box: { x: number; y: number; width: number; height: number }) => ({
      ...createOverlayNode(board, { kind: "image", slice: 0, imageId: "shot" }),
      ...box,
      id,
    });
    const next = cloneSceneCollection(
      board,
      [
        picture("back", { x: 0, y: 0, width: 1080, height: 1920 }),
        picture("screen", { x: 90, y: 480, width: 900, height: 1800 }),
      ],
      "col-main",
      undefined,
      "chromebook",
    );
    const [back, screen] = next.nodes.slice(2);
    expect(back).toMatchObject({ x: 0, y: 0, width: 1920, height: 1080, imageFit: "cover" });
    expect(screen!.width / screen!.height).toBeCloseTo(0.5, 2);
    expect(screen!.x + screen!.width / 2).toBeCloseTo(960, 0);
    expect(screen).not.toHaveProperty("imageFit");
  });

  it("keeps strips in the retired tablet size as they were", () => {
    expect(findPreset("play", "tablet-portrait")).toMatchObject({ width: 1600, height: 2560 });
    expect(listPresets().map((preset) => preset.id)).not.toContain("tablet-portrait");
  });

  it("removes a cloned strip and its nodes", () => {
    const board = defaultBoard("Launch");
    const phone = createDeviceNode("phone-punch", board, 0);
    const cloned = cloneSceneCollection(board, [phone], "col-main");
    const extra = boardCollections(cloned.board)[1];
    expect(extra).toBeDefined();
    const next = removeSceneCollection(cloned.board, cloned.nodes, extra!.id);
    expect(boardCollections(next.board)).toHaveLength(1);
    expect(next.nodes).toHaveLength(1);
    expect(next.nodes[0]?.collectionId).toBe("col-main");
  });

  it("keeps a filmstrip where you dragged it", () => {
    const board = patchCollection(defaultBoard("Launch"), "col-main", { x: 80, y: 400 });
    expect(collectionOrigin(board, "col-main")).toEqual({ x: 80, y: 400 });
  });

  it("frames dragged strips when fitting the camera", () => {
    const board = patchCollection(defaultBoard("Launch"), "col-main", { x: 800, y: 400 });
    const bounds = boardBounds(board);
    expect(bounds.minX).toBe(800);
    expect(bounds.minY).toBe(400 - COLLECTION_HANDLE);
    const camera = fitCamera(bounds, { width: 1000, height: 800 }, 0);
    expect(camera.pan.x + bounds.minX * camera.zoom).toBeCloseTo(
      (1000 - bounds.width * camera.zoom) / 2,
    );
    expect(camera.pan.y + bounds.minY * camera.zoom).toBeCloseTo(
      (800 - bounds.height * camera.zoom) / 2,
    );
  });

  it("zooms around the pointer, following a pinch exactly", () => {
    const start = { zoom: 0.5, pan: { x: 40, y: -20 } };
    const pointer = { x: 300, y: 200 };
    // A pinch from 1x to 1.5x, as the many small events a trackpad sends.
    let camera = start;
    for (let step = 0; step < 20; step += 1) {
      camera = zoomCamera(camera, pointer, (-100 * Math.log(1.5)) / 20);
    }
    expect(camera.zoom).toBeCloseTo(0.75);
    const under = (at: typeof start) => ({
      x: (pointer.x - at.pan.x) / at.zoom,
      y: (pointer.y - at.pan.y) / at.zoom,
    });
    expect(under(camera).x).toBeCloseTo(under(start).x);
    expect(under(camera).y).toBeCloseTo(under(start).y);
  });

  it("holds a wheel notch to one step and stays within the zoom limits", () => {
    const start = { zoom: 1, pan: { x: 0, y: 0 } };
    expect(zoomCamera(start, { x: 0, y: 0 }, -120).zoom).toBeCloseTo(1.083, 3);
    expect(zoomCamera(start, { x: 0, y: 0 }, 120).zoom).toBeCloseTo(0.923, 3);
    const closest = { zoom: 2.5, pan: { x: 7, y: 9 } };
    expect(zoomCamera(closest, { x: 50, y: 50 }, -120)).toEqual(closest);
  });

  it("scrolls up and down, and sideways with Shift however the browser reports it", () => {
    const start = { zoom: 1, pan: { x: 10, y: 20 } };
    const pan = (deltaX: number, deltaY: number, shiftKey: boolean) =>
      panCamera(start, { deltaX, deltaY, shiftKey }).pan;
    expect(pan(0, 120, false)).toEqual({ x: 10, y: -100 });
    // Shift+wheel, already turned sideways by the browser.
    expect(pan(120, 0, true)).toEqual({ x: -110, y: 20 });
    expect(pan(-120, 0, true)).toEqual({ x: 130, y: 20 });
    // Shift+wheel, left as it was.
    expect(pan(0, 120, true)).toEqual({ x: -110, y: 20 });
    // Two fingers sideways on a trackpad.
    expect(pan(30, 4, false)).toEqual({ x: -20, y: 20 });
  });

  it("folds title-bar drag into the filmstrip origin", () => {
    const next = applyCollectionHandleDrag({ x: 10, y: 40 }, { x: 30, y: -COLLECTION_HANDLE + 12 });
    expect(next.group).toEqual({ x: 40, y: 52 });
    expect(next.handle).toEqual({ x: 0, y: -COLLECTION_HANDLE });
  });

  it("caps Play collections at 8 slices", () => {
    const board = {
      ...defaultBoard("Wide"),
      store: "app-store" as const,
      presetId: "iphone-6-9",
      sliceCount: 10,
    };
    const last = createDeviceNode("iphone-island", board, 9);
    const next = applyStoreRules({ board, nodes: [last] }, "play");
    expect(next.board.sliceCount).toBe(8);
    expect(next.nodes).toEqual([]);
  });
});

describe("device corners and screen overlays", () => {
  it("falls back to catalog radii and honours per-node overrides", () => {
    const board = defaultBoard();
    const device = createDeviceNode("phone-punch", board);
    const fallback = deviceRadii(device);
    expect(fallback.frame).toBeGreaterThan(0);
    expect(fallback.screen).toBeGreaterThan(0);
    expect(deviceRadii({ ...device, frameRadius: 60, screenRadius: 42 })).toEqual({
      frame: 60,
      screen: 42,
    });
  });

  it("places an image as its own layer over a device without touching its screen", () => {
    const board = defaultBoard();
    const device = { ...createDeviceNode("phone-punch", board), id: "device-1" };
    const overlay = createOverlayNode(board, {
      kind: "image",
      slice: 0,
      imageId: "asset-1",
      assetName: "sticker.png",
      target: device,
    });
    expect(overlay.type).toBe("shape");
    expect(overlay.imageId).toBe("asset-1");
    expect(overlay.name).toBe("sticker.png");
    expect(overlay.collectionId).toBe(device.collectionId);
    expect(
      Math.abs(overlay.x + overlay.width / 2 - (device.x + device.width / 2)),
    ).toBeLessThanOrEqual(1);
    expect(device.screenAssetId).toBeUndefined();
    expect(device.screenColor).toBeUndefined();
  });

  it("creates a plain shape overlay when no image is given", () => {
    const overlay = createOverlayNode(defaultBoard(), { kind: "shape", slice: 0 });
    expect(overlay.type).toBe("shape");
    expect(overlay.imageId).toBeUndefined();
    expect(overlay.radius).toBeGreaterThan(0);
  });
});

describe("line nodes", () => {
  it("creates straight and smooth lines with editable points", () => {
    const board = defaultBoard();
    const line = createLineNode(board, { smooth: false, slice: 0 });
    const curve = createLineNode(board, { smooth: true, slice: 0 });
    expect(line.type).toBe("line");
    expect(line.points).toHaveLength(2);
    expect(line.smooth).toBe(false);
    expect(curve.points).toHaveLength(4);
    expect(curve.smooth).toBe(true);
    expect(
      curve.points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y)),
    ).toBe(true);
  });

  it("scales line points when store rules are applied", () => {
    const board = {
      ...defaultBoard("Wide"),
      store: "app-store" as const,
      presetId: "iphone-6-9",
      sliceCount: 10,
    };
    const line = createLineNode(board, { smooth: true, slice: 0 });
    const next = applyStoreRules({ board, nodes: [line] }, "play");
    const scaled = next.nodes[0];
    expect(scaled?.type).toBe("line");
    if (scaled?.type === "line") {
      expect(scaled.points).toHaveLength(line.points.length);
      expect(scaled.points).not.toEqual(line.points);
    }
  });
});

describe("stack order", () => {
  it("paints low z first and lists high z first", () => {
    const board = defaultBoard();
    const back = { ...createDeviceNode("phone-punch", board), id: "back", z: 0 };
    const front = { ...createDeviceNode("iphone-island", board), id: "front", z: 2 };
    const mid = { ...createDeviceNode("tablet", board), id: "mid", z: 1 };
    expect(stackNodes([front, back, mid]).map((node) => node.id)).toEqual(["back", "mid", "front"]);
    expect(layerOrder([front, back, mid])).toEqual(["front", "mid", "back"]);
    expect(nextStackZ([back, mid, front])).toBe(3);
    expect(moveLayer(["front", "mid", "back"], "back", 0)).toEqual(["back", "front", "mid"]);
  });
});
