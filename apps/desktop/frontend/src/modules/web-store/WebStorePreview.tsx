import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { panCropTransform } from "./crop";
import {
  applyLayoutDrag,
  SCENE_ELEMENT_LABELS,
  type CropTransform,
  type SceneElement,
  type SceneLayout,
  type WebStoreScene,
} from "./model";
import type { WebStoreAssetSpec } from "./presets";
import {
  drawTargetOutline,
  renderComposition,
  renderCrop,
  renderEmpty,
  type CompositionImages,
  type CompositionOptions,
  type CompositionTargets,
} from "./render";

export type WebStorePreviewMode = "crop" | "compose";

/** Topmost element first, matching the draw order of the composition. */
const HIT_ORDER: readonly SceneElement[] = ["card", "subtext", "headline", "brand"];

const NUDGE_STEP = 0.005;

function hitTest(targets: CompositionTargets, x: number, y: number): SceneElement | null {
  for (const element of HIT_ORDER) {
    const rect = targets[element];
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return element;
    }
  }
  return null;
}

function wrapClass(spec: WebStoreAssetSpec): string {
  if (spec.kind !== "promo") return "web-store-canvas-wrap";
  if (spec.width <= 440) return "web-store-canvas-wrap is-compact";
  return "web-store-canvas-wrap is-wide";
}

function canvasClass(mode: WebStorePreviewMode, hasImage: boolean): string {
  if (mode === "compose") return "web-store-canvas is-composable";
  return hasImage ? "web-store-canvas is-draggable" : "web-store-canvas";
}

function previewLabel(mode: WebStorePreviewMode): string {
  return mode === "crop"
    ? "Crop preview. Drag the image to reposition it."
    : "Web Store listing preview. Drag an element to move it.";
}

interface WebStorePreviewProps {
  mode: WebStorePreviewMode;
  spec: WebStoreAssetSpec;
  crop: CropTransform;
  cropImage: HTMLImageElement | null;
  scene: WebStoreScene;
  options: CompositionOptions;
  images: CompositionImages;
  onCropChange: (crop: CropTransform) => void;
  onLayoutChange: (layout: SceneLayout) => void;
}

export function WebStorePreview({
  mode,
  spec,
  crop,
  cropImage,
  scene,
  options,
  images,
  onCropChange,
  onLayoutChange,
}: WebStorePreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetsRef = useRef<CompositionTargets | null>(null);
  const [selected, setSelected] = useState<SceneElement | null>(null);
  const cropDrag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    crop: CropTransform;
  } | null>(null);
  const composeDrag = useRef<{
    pointerId: number;
    element: SceneElement;
    startX: number;
    startY: number;
    layout: SceneLayout;
  } | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (mode === "crop") {
      targetsRef.current = null;
      if (cropImage) renderCrop(ctx, cropImage, spec, crop);
      else renderEmpty(ctx, spec, "Choose a screenshot to crop");
      return;
    }
    const targets = renderComposition(ctx, spec, scene, options, images);
    targetsRef.current = targets;
    if (selected) drawTargetOutline(ctx, targets[selected], SCENE_ELEMENT_LABELS[selected]);
  }, [crop, cropImage, images, mode, options, scene, selected, spec]);

  function canvasPoint(event: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return {
      x: ((event.clientX - rect.left) / rect.width) * spec.width,
      y: ((event.clientY - rect.top) / rect.height) * spec.height,
    };
  }

  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return;
    if (mode === "crop") {
      if (!cropImage) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      cropDrag.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        crop,
      };
      return;
    }
    const targets = targetsRef.current;
    if (!targets) return;
    const point = canvasPoint(event);
    const hit = hitTest(targets, point.x, point.y);
    setSelected(hit);
    if (!hit) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    composeDrag.current = {
      pointerId: event.pointerId,
      element: hit,
      startX: event.clientX,
      startY: event.clientY,
      layout: scene.layout,
    };
  }

  function pointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (mode === "compose") {
      const active = composeDrag.current;
      const targets = targetsRef.current;
      if (!active || active.pointerId !== event.pointerId) {
        if (targets) {
          const point = canvasPoint(event);
          event.currentTarget.style.cursor = hitTest(targets, point.x, point.y)
            ? "grab"
            : "default";
        }
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      event.currentTarget.style.cursor = "grabbing";
      onLayoutChange(
        applyLayoutDrag(active.layout, active.element, {
          x: (event.clientX - active.startX) / rect.width,
          y: (event.clientY - active.startY) / rect.height,
        }),
      );
      return;
    }

    const active = cropDrag.current;
    if (!active || active.pointerId !== event.pointerId || !cropImage) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const outputScale = spec.width / rect.width;
    onCropChange(
      panCropTransform(
        {
          width: cropImage.naturalWidth || cropImage.width,
          height: cropImage.naturalHeight || cropImage.height,
        },
        spec,
        active.crop,
        (event.clientX - active.startX) * outputScale,
        (event.clientY - active.startY) * outputScale,
      ),
    );
  }

  function pointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (composeDrag.current?.pointerId === event.pointerId) {
      composeDrag.current = null;
      event.currentTarget.style.cursor = "grab";
    }
    if (cropDrag.current?.pointerId === event.pointerId) {
      cropDrag.current = null;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function keyDown(event: ReactKeyboardEvent<HTMLCanvasElement>) {
    if (mode !== "compose" || !selected) return;
    if (event.key === "Escape") {
      setSelected(null);
      return;
    }
    const step = NUDGE_STEP;
    const moves: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    onLayoutChange(applyLayoutDrag(scene.layout, selected, move));
  }

  return (
    <figure className="web-store-preview" data-tour="web-store-preview">
      <figcaption className="web-store-preview-head">
        <span>
          <span className="web-store-preview-dot" aria-hidden="true" />
          Exact output
        </span>
        <span className="web-store-preview-size">
          {spec.width} × {spec.height} PNG
        </span>
      </figcaption>
      <div className={wrapClass(spec)}>
        <canvas
          ref={canvasRef}
          width={spec.width}
          height={spec.height}
          tabIndex={mode === "compose" ? 0 : -1}
          className={canvasClass(mode, Boolean(cropImage))}
          aria-label={previewLabel(mode)}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          onKeyDown={keyDown}
        />
        {mode === "crop" && cropImage ? (
          <div className="web-store-crop-guides" aria-hidden="true">
            <span className="web-store-crop-line is-v1" />
            <span className="web-store-crop-line is-v2" />
            <span className="web-store-crop-line is-h1" />
            <span className="web-store-crop-line is-h2" />
            <span className="web-store-crop-badge">drag to reposition</span>
          </div>
        ) : null}
      </div>
      <p className="web-store-preview-note">
        {mode === "crop"
          ? "Drag the preview to move the crop. Use the zoom slider for a tighter frame."
          : "Drag the headline, brand, supporting line or browser window to move it. Arrow keys nudge the selected element."}
      </p>
    </figure>
  );
}
