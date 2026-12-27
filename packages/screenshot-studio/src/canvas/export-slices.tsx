import { useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import Konva from "konva";
import { Layer, Stage } from "react-konva";

import { BoardContent } from "@/canvas/board-content";
import { boardCollections, collectionAsBoard, nodesInCollection } from "@/lib/scenes";
import { fileSlug } from "@/lib/store-rules";
import { assetUrl, boardFillFor, boardSize, type StudioSnapshot } from "@/lib/studio";
import { encodeOpaquePng } from "@/lib/png";
import { bytesDataUrl, dataUrlToBytes, downloadBlob, uniqueFileNames } from "@/lib/files";
import type { StudioExportFile, StudioHostApi } from "@/ui/capabilities";

const IMAGE_LOAD_TIMEOUT_MS = 10_000;

interface SnapshotImage {
  url: string;
  label: string;
}

function snapshotImages(snapshot: StudioSnapshot): SnapshotImage[] {
  const images: SnapshotImage[] = [];
  const add = (id: string | undefined, label: string) => {
    const url = assetUrl(snapshot.assets, id);
    if (url !== "") images.push({ url, label });
  };

  const fill = boardFillFor(snapshot.board);
  add(fill.imageId, "board background");
  for (const band of fill.bands) add(band.imageId, `background band ${band.id}`);
  for (const node of snapshot.nodes) {
    if (node.hidden) continue;
    if (node.type === "device") add(node.screenAssetId, `${node.name} screen`);
    if (node.type === "shape") add(node.imageId, `${node.name} image`);
  }
  return images;
}

function preloadImage({ url, label }: SnapshotImage): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new window.Image();
    let settled = false;
    const finish = (cause?: unknown) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (cause === undefined) resolve();
      else reject(cause);
    };
    const timeout = window.setTimeout(
      () => finish(new Error(`Timed out loading image for ${label}`)),
      IMAGE_LOAD_TIMEOUT_MS,
    );
    const decode = () => {
      if (image.naturalWidth < 1 || image.naturalHeight < 1) {
        finish(new Error(`Image for ${label} has no readable dimensions`));
        return;
      }
      try {
        const decoded = image.decode();
        void decoded.then(
          () => finish(),
          () => finish(new Error(`Could not decode image for ${label}`)),
        );
      } catch {
        finish(new Error(`Could not decode image for ${label}`));
      }
    };
    image.onload = decode;
    image.onerror = () => finish(new Error(`Could not load image for ${label}`));
    image.decoding = "async";
    image.src = url;
    if (image.complete) decode();
  });
}

async function preloadSnapshotImages(images: SnapshotImage[]): Promise<void> {
  const unique = new Map<string, SnapshotImage>();
  for (const image of images) {
    if (!unique.has(image.url)) unique.set(image.url, image);
  }
  await Promise.all(Array.from(unique.values(), preloadImage));
}

/** The next frame, or soon anyway: a minimised window gets no frames. */
function nextFrame(run: () => void): void {
  let ran = false;
  const once = () => {
    if (ran) return;
    ran = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    run();
  };
  const frame = window.requestAnimationFrame(once);
  const timer = window.setTimeout(once, 100);
}

function waitForPaint(stage: Konva.Stage, expectedImageCount: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let frames = 0;
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timeout);
    };
    const done = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const fail = (cause: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(cause);
    };
    const timeout = window.setTimeout(
      () =>
        fail(
          new Error(
            expectedImageCount === 0
              ? "Timed out waiting for the export canvas to paint"
              : `Timed out waiting for ${expectedImageCount} snapshot images to mount`,
          ),
        ),
      IMAGE_LOAD_TIMEOUT_MS,
    );
    const tick = () => {
      if (settled) return;
      frames += 1;
      const images = stage.find("Image").map((node) => (node as Konva.Image).image());
      const mounted =
        images.length === expectedImageCount &&
        images.every(
          (image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
        );
      if (mounted && frames >= 2) {
        void (async () => {
          try {
            for (const image of images) {
              if (image instanceof HTMLImageElement) await image.decode();
            }
            done();
          } catch {
            fail(new Error("Could not decode a mounted snapshot image"));
          }
        })();
        return;
      }
      nextFrame(tick);
    };
    nextFrame(tick);
  });
}

function collectionSnapshots(snapshot: StudioSnapshot): StudioSnapshot[] {
  const collections = boardCollections(snapshot.board);
  const fallbackId = collections[0]?.id ?? "col-main";
  return collections.map((collection) => ({
    ...snapshot,
    board: {
      ...collectionAsBoard(snapshot.board, collection),
      name: `${snapshot.board.name} · ${collection.name}`,
    },
    nodes: nodesInCollection(snapshot.nodes, collection.id, fallbackId),
  }));
}

/** One slice as a PNG, without an alpha channel when nothing in it is see-through. */
async function sliceDataUrl(stage: Konva.Stage, width: number, height: number): Promise<string> {
  const canvas = stage.toCanvas({ pixelRatio: 1, x: 0, y: 0, width, height });
  const context = canvas.getContext("2d");
  if (context !== null && typeof CompressionStream !== "undefined") {
    const png = await encodeOpaquePng(
      context.getImageData(0, 0, width, height).data,
      width,
      height,
    );
    if (png !== null) return bytesDataUrl("image/png", png);
  }
  return canvas.toDataURL("image/png");
}

/** The part of a strip an offscreen stage shows, in the strip's own pixels. */
interface StageView {
  x: number;
  width: number;
  height: number;
  scale: number;
}

function OffscreenStage<T>({
  snapshot,
  view,
  expectedImageCount,
  draw,
  onDone,
  onError,
}: {
  snapshot: StudioSnapshot;
  view: StageView;
  expectedImageCount: number;
  draw: (stage: Konva.Stage) => Promise<T>;
  onDone: (result: T) => void;
  onError: (cause: unknown) => void;
}) {
  const stageRef = useRef<Konva.Stage>(null);
  const collection = boardCollections(snapshot.board)[0];

  useLayoutEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stage = stageRef.current;
        if (stage === null) throw new Error("Export canvas failed to mount");
        await waitForPaint(stage, expectedImageCount);
        if (cancelled) return;
        const result = await draw(stage);
        if (!cancelled) onDone(result);
      } catch (cause: unknown) {
        if (!cancelled) onError(cause);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [draw, expectedImageCount, onDone, onError]);

  return (
    <Stage
      ref={stageRef}
      width={Math.round(view.width * view.scale)}
      height={Math.round(view.height * view.scale)}
      x={-view.x * view.scale}
      scaleX={view.scale}
      scaleY={view.scale}
      listening={false}
    >
      <Layer listening={false}>
        <BoardContent
          board={snapshot.board}
          nodes={snapshot.nodes}
          assets={snapshot.assets}
          interactive={false}
          collectionId={collection?.id}
          onSelect={() => {}}
        />
      </Layer>
    </Stage>
  );
}

/** Draws a one-strip snapshot offscreen and hands its stage to `draw`. */
async function drawOffscreen<T>(
  snapshot: StudioSnapshot,
  view: StageView,
  draw: (stage: Konva.Stage) => Promise<T>,
): Promise<T> {
  const images = snapshotImages(snapshot);
  await preloadSnapshotImages(images);
  return new Promise((resolve, reject) => {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:fixed;left:-12000px;top:0;pointer-events:none;";
    document.body.appendChild(host);
    const root = createRoot(host);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      root.unmount();
      host.remove();
    };
    try {
      root.render(
        <OffscreenStage
          snapshot={snapshot}
          view={view}
          expectedImageCount={images.length}
          draw={draw}
          onDone={(result) => {
            finish();
            resolve(result);
          }}
          onError={(cause) => {
            finish();
            reject(cause);
          }}
        />,
      );
    } catch (cause: unknown) {
      finish();
      reject(cause);
    }
  });
}

function exportOneStrip(snapshot: StudioSnapshot): Promise<{ name: string; dataUrl: string }[]> {
  const { width, height } = boardSize(snapshot.board);
  const { sliceCount } = snapshot.board;
  return drawOffscreen(snapshot, { x: 0, width, height, scale: 1 }, async (stage) => {
    const slug = fileSlug(snapshot.board.name);
    const files: { name: string; dataUrl: string }[] = [];
    const pad = String(sliceCount).length;
    for (let index = 0; index < sliceCount; index += 1) {
      stage.x(-index * width);
      stage.draw();
      files.push({
        name: `${slug}-${String(index + 1).padStart(Math.max(2, pad), "0")}.png`,
        dataUrl: await sliceDataUrl(stage, width, height),
      });
    }
    return files;
  });
}

export interface StripPicture {
  /** JPEG data URL. */
  dataUrl: string;
  width: number;
  height: number;
}

/** One small picture of neighbouring slices, drawn exactly as they would export. */
export async function pictureOfSlices(
  snapshot: StudioSnapshot,
  options: { collectionId: string; start: number; count: number; maxSide: number },
): Promise<StripPicture> {
  const index = boardCollections(snapshot.board).findIndex(
    (item) => item.id === options.collectionId,
  );
  const strip = collectionSnapshots(snapshot)[index];
  if (strip === undefined) throw new Error("That strip is no longer on the board");
  const size = boardSize(strip.board);
  const area = { x: options.start * size.width, width: options.count * size.width };
  const scale = Math.min(1, options.maxSide / Math.max(area.width, size.height));
  return drawOffscreen(strip, { ...area, height: size.height, scale }, async (stage) => {
    stage.draw();
    const drawn = stage.toCanvas({ pixelRatio: 1 });
    // JPEG has no see-through pixels and would turn them black.
    const canvas = document.createElement("canvas");
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("Could not draw the picture");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(drawn, 0, 0);
    return {
      dataUrl: canvas.toDataURL("image/jpeg", 0.85),
      width: canvas.width,
      height: canvas.height,
    };
  });
}

/** Render every scene collection, or just one, and return one PNG data URL per slice. */
export async function exportSnapshotSlices(
  snapshot: StudioSnapshot,
  collectionId?: string,
): Promise<StudioExportFile[]> {
  const files: StudioExportFile[] = [];
  const wanted = boardCollections(snapshot.board).map(
    (item) => collectionId === undefined || item.id === collectionId,
  );
  // Slice names already start with the board and strip name, so they can share one folder.
  for (const [index, strip] of collectionSnapshots(snapshot).entries()) {
    if (wanted[index]) files.push(...(await exportOneStrip(strip)));
  }
  return uniqueFileNames(files);
}

/** Save every slice of a board as its own PNG, through the host when it can write files. */
export async function saveSnapshotSlices(
  snapshot: StudioSnapshot,
  projectId: string,
  host: StudioHostApi["export"],
): Promise<void> {
  const files = await exportSnapshotSlices(snapshot);
  if (await host?.saveFiles(files, projectId)) return;
  for (const file of files) {
    downloadBlob(
      new Blob([dataUrlToBytes(file.dataUrl) as BlobPart], { type: "image/png" }),
      file.name,
    );
  }
}
