import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Images,
  Minus,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  TransformComponent,
  TransformWrapper,
  type ReactZoomPanPinchRef,
} from "react-zoom-pan-pinch";

import { StudioPortal } from "@/ui/portal";

export interface StudioPreviewItem {
  title: string;
  src: string;
}

export interface StudioSlicePreviewProps {
  items: StudioPreviewItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

type ViewMode = "single" | "sheet";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.closest("input, textarea, select, [role='textbox']") !== null;
}

/**
 * Shared slice preview. Both the npx/standalone Studio and the desktop shell
 * use this component, so the gallery and its contiguous "all slices" layout
 * stay identical on every surface.
 */
export function StudioSlicePreview({
  items,
  index,
  onIndexChange,
  onClose,
}: StudioSlicePreviewProps): ReactNode {
  const headingId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const thumbRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [view, setView] = useState<ViewMode>("single");
  const [zoomPercent, setZoomPercent] = useState(100);
  const closeRefHandler = useRef(onClose);
  const indexRefHandler = useRef(onIndexChange);
  const countRef = useRef(items.length);
  const viewRef = useRef(view);
  const stepRef = useRef<(delta: number) => void>(() => {});

  closeRefHandler.current = onClose;
  indexRefHandler.current = onIndexChange;
  countRef.current = items.length;
  viewRef.current = view;

  const hasItems = items.length > 0;
  const safeIndex = hasItems ? Math.min(Math.max(index, 0), items.length - 1) : 0;
  const active = items[safeIndex];

  function step(delta: number) {
    const count = countRef.current;
    if (count === 0) return;
    const current = Math.min(Math.max(index, 0), count - 1);
    indexRefHandler.current((current + delta + count) % count);
  }
  stepRef.current = step;

  useEffect(() => {
    setZoomPercent(100);
  }, [index, view]);

  useEffect(() => {
    if (!hasItems) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    function handleKey(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === "Escape") {
        event.preventDefault();
        closeRefHandler.current();
        return;
      }
      if (viewRef.current === "sheet" || countRef.current === 0) return;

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
          indexRefHandler.current(0);
          break;
        case "End":
          event.preventDefault();
          indexRefHandler.current(countRef.current - 1);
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
    if (view === "single") thumbRefs.current[safeIndex]?.scrollIntoView({ block: "nearest" });
  }, [safeIndex, view]);

  if (!active) return null;

  return (
    <StudioPortal>
      <div
        className="studio-slice-preview-backdrop"
        role="presentation"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div
          className="studio-slice-preview-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
        >
          <header className="studio-slice-preview-header">
            <div className="studio-slice-preview-heading">
              <div className="studio-slice-preview-heading-top">
                <span className="studio-slice-preview-eyebrow">Preview</span>
                <span className="studio-slice-preview-count">
                  {view === "single"
                    ? `${safeIndex + 1} / ${items.length}`
                    : `${items.length} slices`}
                </span>
              </div>
              <strong id={headingId} className="studio-slice-preview-title">
                {view === "single" ? active.title : "All slices · board order"}
              </strong>
            </div>
            <div className="studio-slice-preview-actions">
              <div className="studio-slice-preview-zoom">
                <button
                  type="button"
                  className="studio-slice-preview-icon"
                  aria-label="Zoom out"
                  title="Zoom out"
                  onClick={() => void transformRef.current?.zoomOut(0.25, 0)}
                >
                  <Minus size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="studio-slice-preview-zoom-value"
                  aria-label="Reset zoom"
                  title="Reset zoom to 100%"
                  onClick={() => void transformRef.current?.resetTransform(0)}
                >
                  {zoomPercent}%
                </button>
                <button
                  type="button"
                  className="studio-slice-preview-icon"
                  aria-label="Zoom in"
                  title="Zoom in"
                  onClick={() => void transformRef.current?.zoomIn(0.25, 0)}
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="studio-slice-preview-icon"
                  aria-label="Fit to view"
                  title="Fit image to view"
                  onClick={() => void transformRef.current?.fitToView({ animationTime: 0 })}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                </button>
              </div>
              <div className="studio-slice-preview-views" role="group" aria-label="Preview layout">
                <button
                  type="button"
                  className={`studio-slice-preview-icon${view === "single" ? " is-active" : ""}`}
                  aria-label="One slice at a time"
                  aria-pressed={view === "single"}
                  title="One slice at a time"
                  onClick={() => setView("single")}
                >
                  <ImageIcon size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`studio-slice-preview-icon${view === "sheet" ? " is-active" : ""}`}
                  aria-label="All slices laid out together"
                  aria-pressed={view === "sheet"}
                  title="All slices laid out together"
                  onClick={() => setView("sheet")}
                >
                  <Images size={14} aria-hidden="true" />
                </button>
              </div>
              {view === "single" ? (
                <>
                  <button
                    type="button"
                    className="studio-slice-preview-icon"
                    aria-label="Previous slice"
                    title="Previous slice (Left arrow)"
                    onClick={() => step(-1)}
                  >
                    <ChevronLeft size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="studio-slice-preview-icon"
                    aria-label="Next slice"
                    title="Next slice (Right arrow)"
                    onClick={() => step(1)}
                  >
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </>
              ) : null}
              <button
                ref={closeRef}
                type="button"
                className="studio-slice-preview-icon studio-slice-preview-close"
                aria-label="Close preview"
                title="Close preview (Escape)"
                onClick={onClose}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="studio-slice-preview-stage">
            <TransformWrapper
              key={`${view}-${safeIndex}-${active.src}`}
              ref={transformRef}
              initialScale={1}
              minScale={0.25}
              maxScale={8}
              centerOnInit
              centerZoomedOut
              limitToBounds={view === "single"}
              smooth={false}
              wheel={{ step: 0.25 }}
              doubleClick={{ mode: "toggle", step: 0.5, animationTime: 0 }}
              velocityAnimation={{ disabled: true }}
              onTransform={(_, state) => setZoomPercent(Math.round(state.scale * 100))}
            >
              <TransformComponent
                wrapperClass="studio-slice-preview-transform-wrapper"
                contentClass="studio-slice-preview-transform-content"
                wrapperStyle={{ width: "100%", height: "100%" }}
              >
                {view === "single" ? (
                  <img src={active.src} alt={active.title} draggable={false} />
                ) : (
                  <div className="studio-slice-preview-sheet" role="group" aria-label="All slices">
                    {items.map((item, itemIndex) => (
                      <img
                        key={`${item.src}-${itemIndex}`}
                        src={item.src}
                        alt={item.title}
                        draggable={false}
                      />
                    ))}
                  </div>
                )}
              </TransformComponent>
            </TransformWrapper>
            <span className="studio-slice-preview-hint" aria-hidden="true">
              {view === "single"
                ? "Scroll to zoom · Drag to pan · Double-click to toggle"
                : "All slices sit side by side in board order · Scroll to zoom · Drag to pan"}
            </span>
          </div>

          <div className="studio-slice-preview-strip" role="group" aria-label="Slices">
            {items.map((item, itemIndex) => (
              <button
                key={`${item.src}-${itemIndex}`}
                ref={(node) => {
                  thumbRefs.current[itemIndex] = node;
                }}
                type="button"
                className={`studio-slice-preview-thumb${
                  itemIndex === safeIndex && view === "single" ? " is-active" : ""
                }`}
                aria-label={`Show ${item.title}`}
                aria-pressed={itemIndex === safeIndex && view === "single"}
                onClick={() => {
                  onIndexChange(itemIndex);
                  setView("single");
                }}
              >
                <img src={item.src} alt="" />
                <span className="studio-slice-preview-thumb-title">{item.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </StudioPortal>
  );
}
