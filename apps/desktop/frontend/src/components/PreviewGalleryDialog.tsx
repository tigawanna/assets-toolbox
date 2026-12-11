import { useEffect, useId, useRef, useState, type JSX } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Minus, Plus, RotateCcw, Trash2, X } from "lucide-react";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";

import "./preview-gallery.css";

export interface PreviewGalleryItem {
  title: string;
  src: string;
}

export interface PreviewGalleryDialogProps {
  items: PreviewGalleryItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  actionLabel?: string;
  onAction?: () => void;
  /** Shows a delete button (and the Delete key) that removes the image at this index. */
  onDelete?: (index: number) => Promise<void> | void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest("input, textarea, select, [role='textbox']") !== null;
}

export function PreviewGalleryDialog(props: PreviewGalleryDialogProps): JSX.Element {
  const { items, index, onIndexChange, onClose } = props;
  const headingId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [zoomPercent, setZoomPercent] = useState(100);
  const closeHandlerRef = useRef(onClose);
  const indexHandlerRef = useRef(onIndexChange);
  const indexRef = useRef(0);
  const countRef = useRef(items.length);
  const stepRef = useRef<(delta: number) => void>(() => {});
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const canDelete = typeof props.onDelete === "function";
  const canDeleteRef = useRef(canDelete);
  canDeleteRef.current = canDelete;

  closeHandlerRef.current = onClose;
  indexHandlerRef.current = onIndexChange;
  countRef.current = items.length;

  const hasItems = items.length > 0;
  const safeIndex = hasItems ? Math.min(Math.max(index, 0), items.length - 1) : 0;
  const active = items[safeIndex];
  indexRef.current = safeIndex;

  function step(delta: number): void {
    const count = countRef.current;
    if (count === 0) return;
    const current = Math.min(Math.max(indexRef.current, 0), count - 1);
    indexHandlerRef.current((current + delta + count) % count);
  }
  stepRef.current = step;

  // A fresh wrapper per image resets pan/zoom when navigating the gallery.
  useEffect(() => {
    setZoomPercent(100);
    setConfirmingDelete(false);
    setDeleteError("");
  }, [index]);

  async function deleteActive(): Promise<void> {
    if (!props.onDelete || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await props.onDelete(indexRef.current);
      setConfirmingDelete(false);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : "Could not delete this file.");
    } finally {
      setDeleting(false);
    }
  }

  useEffect(() => {
    if (!hasItems) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    function handleKey(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (event.key === "Delete" && canDeleteRef.current && countRef.current > 0) {
        event.preventDefault();
        setConfirmingDelete(true);
        return;
      }
      if (countRef.current === 0) return;

      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          stepRef.current(-1);
          break;
        case "ArrowRight":
          event.preventDefault();
          stepRef.current(1);
          break;
        case "Home":
          event.preventDefault();
          indexHandlerRef.current(0);
          break;
        case "End":
          event.preventDefault();
          indexHandlerRef.current(countRef.current - 1);
          break;
      }
    }

    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [hasItems]);

  useEffect(() => {
    thumbRefs.current[safeIndex]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [safeIndex]);

  // React renders null as nothing while the public signature stays JSX.Element.
  if (!active) return null as unknown as JSX.Element;

  return createPortal(
    <div
      className="preview-gallery-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="preview-gallery-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <header className="preview-gallery-header">
          <div className="preview-gallery-heading">
            <div className="preview-gallery-heading-top">
              <span className="preview-gallery-eyebrow">Preview</span>
              <span className="preview-gallery-count">
                {safeIndex + 1} / {items.length}
              </span>
            </div>
            <strong id={headingId} className="preview-gallery-title">
              {active.title}
            </strong>
          </div>
          <div className="preview-gallery-actions">
            <div className="preview-gallery-zoom">
              <button
                type="button"
                className="preview-gallery-icon-button"
                aria-label="Zoom out"
                title="Zoom out"
                onClick={() => void transformRef.current?.zoomOut(0.25, 0)}
              >
                <Minus size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="preview-gallery-zoom-value"
                aria-label="Reset zoom"
                title="Reset zoom to 100%"
                onClick={() => void transformRef.current?.resetTransform(0)}
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                className="preview-gallery-icon-button"
                aria-label="Zoom in"
                title="Zoom in"
                onClick={() => void transformRef.current?.zoomIn(0.25, 0)}
              >
                <Plus size={14} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="preview-gallery-icon-button"
                aria-label="Fit to view"
                title="Fit image to view"
                onClick={() => void transformRef.current?.fitToView({ animationTime: 0 })}
              >
                <RotateCcw size={13} aria-hidden="true" />
              </button>
            </div>
            {canDelete && confirmingDelete ? (
              <div className="preview-gallery-confirm" role="group" aria-label="Confirm delete">
                <span>{deleteError || "Delete this file?"}</span>
                <button
                  type="button"
                  className="preview-gallery-action"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="preview-gallery-action preview-gallery-danger"
                  onClick={() => void deleteActive()}
                  disabled={deleting}
                  autoFocus
                >
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              </div>
            ) : null}
            {canDelete && !confirmingDelete ? (
              <button
                type="button"
                className="preview-gallery-icon-button preview-gallery-delete"
                aria-label="Delete this file"
                title="Delete this file (Delete)"
                onClick={() => setConfirmingDelete(true)}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            ) : null}
            {props.actionLabel ? (
              <button
                type="button"
                className="preview-gallery-action"
                onClick={() => {
                  onClose();
                  props.onAction?.();
                }}
              >
                {props.actionLabel}
              </button>
            ) : null}
            <button
              type="button"
              className="preview-gallery-icon-button"
              aria-label="Previous image"
              title="Previous image (Left arrow)"
              onClick={() => step(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="preview-gallery-icon-button"
              aria-label="Next image"
              title="Next image (Right arrow)"
              onClick={() => step(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <button
              ref={closeButtonRef}
              type="button"
              className="preview-gallery-icon-button preview-gallery-close"
              aria-label="Close preview"
              title="Close preview (Escape)"
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="preview-gallery-stage">
          <TransformWrapper
            key={`${safeIndex}-${active.src}`}
            ref={transformRef}
            initialScale={1}
            minScale={0.25}
            maxScale={8}
            centerOnInit
            centerZoomedOut
            limitToBounds
            smooth={false}
            wheel={{ step: 0.25 }}
            doubleClick={{ mode: "toggle", step: 0.5, animationTime: 0 }}
            velocityAnimation={{ disabled: true }}
            onTransform={(_, state) => setZoomPercent(Math.round(state.scale * 100))}
          >
            <TransformComponent
              wrapperClass="preview-gallery-transform-wrapper"
              contentClass="preview-gallery-transform-content"
              wrapperStyle={{ width: "100%", height: "100%" }}
            >
              <img src={active.src} alt={active.title} draggable={false} />
            </TransformComponent>
          </TransformWrapper>
          <span className="preview-gallery-hint" aria-hidden="true">
            Scroll to zoom · Drag to pan · Double-click to toggle
          </span>
        </div>

        <div className="preview-gallery-strip" role="group" aria-label="Gallery images">
          {items.map((item, itemIndex) => (
            <button
              key={`${item.src}-${itemIndex}`}
              ref={(node) => {
                thumbRefs.current[itemIndex] = node;
              }}
              type="button"
              className={`preview-gallery-thumb${itemIndex === safeIndex ? " preview-gallery-thumb-active" : ""}`}
              aria-label={`Show ${item.title}`}
              aria-pressed={itemIndex === safeIndex}
              onClick={() => onIndexChange(itemIndex)}
            >
              <img src={item.src} alt="" />
              <span className="preview-gallery-thumb-title">{item.title}</span>
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
