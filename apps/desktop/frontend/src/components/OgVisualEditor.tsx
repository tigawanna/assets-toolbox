import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  Circle,
  Copy,
  Download,
  ImagePlus,
  BookmarkPlus,
  LayoutTemplate,
  Redo2,
  RotateCcw,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import { copyText } from "../lib/dev-error-report";
import { pickProjectFiles } from "../lib/project-files";
import { hasNativeBackend } from "../lib/projects/client";
import { deleteTemplate, listTemplates, saveTemplate } from "../lib/templates/client";
import { type TemplateRecord } from "../lib/templates/types";
import { Checkbox } from "./ui/checkbox";
import { Select } from "./ui/select";
import {
  type OgEditorDraft,
  type OgVisualEditorProps,
  type TextAlign,
  GRADIENT_DIRECTIONS,
  GRADIENT_PRESETS,
  type Layer,
  type LayerPatch,
  type DragState,
  type StyleVars,
  ACCENT_FILL,
  SOFT_FILL,
} from "./og-editor/types";
import {
  makeLayerId,
  dimension,
  createOgLayers,
  type OgTemplate,
  OG_TEMPLATES,
} from "./og-editor/templates";
import { describeOgDesign, layerVars } from "./og-editor/render";
import { ColorControl, RangeField, NumberField, readFileAsDataUrl } from "./og-editor/fields";
import { loadImage, renderOgLayers } from "./og-editor/render";
import "../modules/brand-assets/og-editor.css";

// Public API kept here so importers do not depend on the og-editor/ layout.
export type { OgDesignResult, OgEditorDraft, OgVisualEditorProps } from "./og-editor/types";
export { createOgLayers, OG_TEMPLATES, type OgTemplate } from "./og-editor/templates";
export { renderOgLayers } from "./og-editor/render";

export function OgVisualEditor(props: OgVisualEditorProps): JSX.Element {
  const { onClose, onExport } = props;
  const designWidth = dimension(props.width, 1200);
  const designHeight = dimension(props.height, 630);

  const [layers, setLayers] = useState<Layer[]>(() => {
    const draft = props.initialDraft;
    if (
      draft &&
      Array.isArray(draft.layers) &&
      draft.layers.every((layer) => layer && typeof layer.id === "string")
    ) {
      return draft.layers;
    }
    return createOgLayers(props, designWidth, designHeight);
  });
  const [selectedId, setSelectedId] = useState<string | null>(
    props.initialDraft?.selectedId ?? null,
  );
  const [history, setHistory] = useState<Layer[][]>([]);
  const [future, setFuture] = useState<Layer[][]>([]);
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [showTemplates, setShowTemplates] = useState(
    !props.initialDraft || props.initialDraft.layers.length === 0,
  );
  const [templatePreviews, setTemplatePreviews] = useState<Record<string, string>>({});
  const [savedTemplates, setSavedTemplates] = useState<Array<TemplateRecord<OgEditorDraft>>>([]);
  const [templateName, setTemplateName] = useState("");
  const [templateError, setTemplateError] = useState("");
  const [focusTemplateInput, setFocusTemplateInput] = useState(false);
  const templateInputRef = useRef<HTMLInputElement>(null);

  const headingId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const fileTargetRef = useRef<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const dragSnapshotRef = useRef<Layer[] | null>(null);

  const selectedLayer = layers.find((layer) => layer.id === selectedId) ?? null;
  const backgroundLayerId = layers.find((layer) => layer.name === "Background")?.id ?? null;
  const previewVars: StyleVars = { "--og-aspect": `${designWidth} / ${designHeight}` };

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    props.onDraftChange?.({
      layers,
      selectedId,
      width: designWidth,
      height: designHeight,
    });
  }, [designHeight, designWidth, layers, selectedId, props.onDraftChange]);

  useEffect(() => {
    let active = true;
    void listTemplates<OgEditorDraft>("brand")
      .then((templates) => {
        if (active) setSavedTemplates(templates);
      })
      .catch(() => {
        // Saved templates are optional; the built-ins still work.
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const input = {
      title: props.title,
      description: props.description,
      siteLabel: props.siteLabel,
      imageUrl: props.imageUrl,
    };
    const jobs = [
      ...OG_TEMPLATES.map((template) => ({
        id: template.id,
        layers: template.create(input, designWidth, designHeight),
        width: designWidth,
        height: designHeight,
      })),
      ...savedTemplates.map((template) => ({
        id: template.id,
        layers: template.data.layers,
        width: template.data.width || designWidth,
        height: template.data.height || designHeight,
      })),
    ];
    void Promise.all(
      jobs.map(async (job) => {
        const dataUrl = await renderOgLayers(job.layers, job.width, job.height);
        return [job.id, dataUrl] as const;
      }),
    ).then((entries) => {
      if (active) setTemplatePreviews(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [
    designHeight,
    designWidth,
    props.description,
    props.imageUrl,
    props.siteLabel,
    props.title,
    savedTemplates,
  ]);

  useEffect(() => {
    if (showTemplates && focusTemplateInput) {
      templateInputRef.current?.focus();
      setFocusTemplateInput(false);
    }
  }, [focusTemplateInput, showTemplates]);

  useEffect(() => {
    const element = previewRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const next = element.clientWidth / designWidth;
      if (Number.isFinite(next) && next > 0) setScale(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [designWidth]);

  const pushHistory = useCallback(() => {
    setHistory((current) => [...current.slice(-49), layers]);
    setFuture([]);
  }, [layers]);

  const updateLayer = useCallback(
    (id: string, patch: LayerPatch, recordHistory = true) => {
      if (recordHistory) pushHistory();
      setLayers((current) =>
        current.map((layer) => (layer.id === id ? ({ ...layer, ...patch } as Layer) : layer)),
      );
    },
    [pushHistory],
  );

  const addLayer = useCallback(
    (layer: Layer) => {
      pushHistory();
      setLayers((current) => [...current, layer]);
      setSelectedId(layer.id);
    },
    [pushHistory],
  );

  const undo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setFuture((current) => [layers, ...current].slice(0, 50));
    setLayers(previous);
    setHistory((current) => current.slice(0, -1));
    if (!previous.some((layer) => layer.id === selectedId)) setSelectedId(null);
  }, [history, layers, selectedId]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setHistory((current) => [...current, layers].slice(-50));
    setLayers(next);
    setFuture((current) => current.slice(1));
    if (!next.some((layer) => layer.id === selectedId)) setSelectedId(null);
  }, [future, layers, selectedId]);

  const addTextLayer = useCallback(
    (variant: "title" | "subtext") => {
      const isTitle = variant === "title";
      addLayer({
        id: makeLayerId(),
        kind: "text",
        name: isTitle ? "Headline" : "Subtext",
        x: Math.round(designWidth * 0.08),
        y: Math.round(designHeight * (isTitle ? 0.45 : 0.78)),
        width: Math.round(designWidth * 0.72),
        height: Math.round(designHeight * (isTitle ? 0.28 : 0.12)),
        text: isTitle ? "New headline" : "Supporting text",
        fontSize: Math.round(designWidth * (isTitle ? 0.056 : 0.024)),
        fontWeight: isTitle ? 700 : 400,
        lineHeight: isTitle ? 1.1 : 1.3,
        color: isTitle ? "#f3f1e9" : "#b8bdb2",
        align: "left",
      });
    },
    [addLayer, designHeight, designWidth],
  );

  const addShapeLayer = useCallback(
    (kind: "rect" | "ellipse") => {
      const width = Math.round(designWidth * 0.24);
      const height = Math.round(designHeight * 0.32);
      addLayer({
        id: makeLayerId(),
        kind,
        name: kind === "rect" ? "Rectangle" : "Ellipse",
        x: Math.round((designWidth - width) / 2),
        y: Math.round((designHeight - height) / 2),
        width,
        height,
        fill: kind === "rect" ? ACCENT_FILL : SOFT_FILL,
        radius: kind === "rect" ? Math.round(designWidth * 0.012) : 0,
      });
    },
    [addLayer, designHeight, designWidth],
  );

  const applyFormText = useCallback(() => {
    pushHistory();
    setLayers((current) =>
      current.map((layer) => {
        if (layer.kind !== "text") return layer;
        if (layer.name === "Site label") {
          return { ...layer, text: props.siteLabel?.trim() || "PROJECT" };
        }
        if (layer.name === "Headline") {
          return { ...layer, text: props.title?.trim() || "Your headline" };
        }
        if (layer.name === "Description") {
          return { ...layer, text: props.description?.trim() || "" };
        }
        return layer;
      }),
    );
  }, [props.description, props.siteLabel, props.title, pushHistory]);

  const addImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) return;
      setError("");
      try {
        const src = await readFileAsDataUrl(file);
        const targetId = fileTargetRef.current;
        fileTargetRef.current = null;
        if (targetId) {
          const target = layers.find((layer) => layer.id === targetId);
          if (target?.kind === "rect" || target?.kind === "ellipse") {
            updateLayer(targetId, { fillImage: src });
          } else {
            updateLayer(targetId, { src });
          }
          return;
        }
        let width = Math.round(designWidth * 0.3);
        let height = Math.round(designHeight * 0.4);
        try {
          const image = await loadImage(src);
          if (image.naturalWidth > 0 && image.naturalHeight > 0) {
            width = Math.round(designWidth * 0.3);
            height = Math.max(1, Math.round(width * (image.naturalHeight / image.naturalWidth)));
          }
        } catch {
          // Keep a sensible default size when the browser cannot decode the file.
        }
        addLayer({
          id: makeLayerId(),
          kind: "image",
          name: "Image",
          x: Math.round((designWidth - width) / 2),
          y: Math.round((designHeight - height) / 2),
          width,
          height,
          src,
        });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "The image could not be added.");
      }
    },
    [addLayer, designHeight, designWidth, layers, updateLayer],
  );

  // On desktop, images come through the shared picker so the project's saved
  // assets are one click away; the browser build keeps the plain file dialog.
  const openFilePicker = useCallback(
    (targetId: string | null) => {
      fileTargetRef.current = targetId;
      if (!hasNativeBackend()) {
        fileRef.current?.click();
        return;
      }
      void pickProjectFiles({
        title: targetId ? "Choose a background image" : "Add an image",
        accept: "images",
        multiple: false,
      }).then((files) => {
        const file = files?.[0];
        if (file) void addImageFile(file);
        else fileTargetRef.current = null;
      });
    },
    [addImageFile],
  );

  const handleFile = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      input.value = "";
      if (file) void addImageFile(file);
    },
    [addImageFile],
  );

  const handleLayerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>, layer: Layer) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      setSelectedId(layer.id);
      dragSnapshotRef.current = layers;
      dragRef.current = {
        id: layer.id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: layer.x,
        originY: layer.y,
        originWidth: layer.width,
        originHeight: layer.height,
        mode: "move",
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [layers],
  );

  const handleLayerPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.mode !== "move") return;
      const ratio = Number.isFinite(scale) && scale > 0 ? scale : 1;
      updateLayer(
        drag.id,
        {
          x: Math.round(drag.originX + (event.clientX - drag.startX) / ratio),
          y: Math.round(drag.originY + (event.clientY - drag.startY) / ratio),
        },
        false,
      );
    },
    [scale, updateLayer],
  );

  const handleLayerPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.mode !== "move") return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const snapshot = dragSnapshotRef.current;
      dragSnapshotRef.current = null;
      dragRef.current = null;
      if (!snapshot) return;
      const changed = layers.some((layer, index) => {
        const before = snapshot[index];
        return !before || before.x !== layer.x || before.y !== layer.y;
      });
      if (changed) {
        setHistory((current) => [...current.slice(-49), snapshot]);
        setFuture([]);
      }
    },
    [layers],
  );

  const handleResizePointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      layer: Layer,
      corner: NonNullable<DragState["corner"]>,
    ) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      setSelectedId(layer.id);
      dragSnapshotRef.current = layers;
      dragRef.current = {
        id: layer.id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: layer.x,
        originY: layer.y,
        originWidth: layer.width,
        originHeight: layer.height,
        mode: "resize",
        corner,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [layers],
  );

  const handleResizePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.mode !== "resize" || !drag.corner) {
        return;
      }
      const ratio = Number.isFinite(scale) && scale > 0 ? scale : 1;
      const deltaX = (event.clientX - drag.startX) / ratio;
      const deltaY = (event.clientY - drag.startY) / ratio;
      let width =
        drag.corner === "nw" || drag.corner === "sw"
          ? drag.originWidth - deltaX
          : drag.originWidth + deltaX;
      let height =
        drag.corner === "nw" || drag.corner === "ne"
          ? drag.originHeight - deltaY
          : drag.originHeight + deltaY;
      width = Math.max(20, Math.round(width));
      height = Math.max(20, Math.round(height));
      if (event.shiftKey && drag.originHeight > 0) {
        height = Math.max(20, Math.round((width / drag.originWidth) * drag.originHeight));
      }
      const x =
        drag.corner === "nw" || drag.corner === "sw"
          ? drag.originX + (drag.originWidth - width)
          : drag.originX;
      const y =
        drag.corner === "nw" || drag.corner === "ne"
          ? drag.originY + (drag.originHeight - height)
          : drag.originY;
      updateLayer(drag.id, { x: Math.round(x), y: Math.round(y), width, height }, false);
    },
    [scale, updateLayer],
  );

  const handleResizePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.mode !== "resize") return;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const snapshot = dragSnapshotRef.current;
      dragSnapshotRef.current = null;
      dragRef.current = null;
      if (!snapshot) return;
      const changed = layers.some((layer, index) => {
        const before = snapshot[index];
        return (
          !before ||
          before.x !== layer.x ||
          before.y !== layer.y ||
          before.width !== layer.width ||
          before.height !== layer.height
        );
      });
      if (changed) {
        setHistory((current) => [...current.slice(-49), snapshot]);
        setFuture([]);
      }
    },
    [layers],
  );

  const handleLayerKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>, layer: Layer) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setSelectedId(layer.id);
        return;
      }
      const step = event.shiftKey ? 10 : 1;
      let deltaX = 0;
      let deltaY = 0;
      if (event.key === "ArrowLeft") deltaX = -step;
      else if (event.key === "ArrowRight") deltaX = step;
      else if (event.key === "ArrowUp") deltaY = -step;
      else if (event.key === "ArrowDown") deltaY = step;
      if (deltaX === 0 && deltaY === 0) return;
      event.preventDefault();
      setSelectedId(layer.id);
      updateLayer(layer.id, { x: layer.x + deltaX, y: layer.y + deltaY });
    },
    [updateLayer],
  );

  const chooseTemplate = useCallback(
    (template: OgTemplate) => {
      pushHistory();
      setLayers(
        template.create(
          {
            title: props.title,
            description: props.description,
            siteLabel: props.siteLabel,
            imageUrl: props.imageUrl,
          },
          designWidth,
          designHeight,
        ),
      );
      setSelectedId(null);
      setShowTemplates(false);
    },
    [
      designHeight,
      designWidth,
      props.description,
      props.imageUrl,
      props.siteLabel,
      props.title,
      pushHistory,
    ],
  );

  const clearDesign = useCallback(() => {
    pushHistory();
    setLayers([]);
    setSelectedId(null);
  }, [pushHistory]);

  const applyTemplateDraft = useCallback(
    (draft: OgEditorDraft) => {
      pushHistory();
      setLayers(draft.layers);
      setSelectedId(draft.selectedId ?? null);
      setShowTemplates(false);
    },
    [pushHistory],
  );

  const saveAsTemplate = useCallback(async () => {
    const name = templateName.trim();
    if (!name) return;
    try {
      const record = await saveTemplate<OgEditorDraft>({
        tool: "brand",
        name,
        description: `${designWidth} × ${designHeight} · ${layers.length} layers`,
        data: { layers, selectedId, width: designWidth, height: designHeight },
      });
      setSavedTemplates((current) => [record, ...current]);
      setTemplateName("");
      setTemplateError("");
    } catch {
      setTemplateError("Could not save that template.");
    }
  }, [designHeight, designWidth, layers, selectedId, templateName]);

  const removeTemplate = useCallback(async (id: string) => {
    await deleteTemplate(id);
    setSavedTemplates((current) => current.filter((template) => template.id !== id));
  }, []);

  const moveSelected = useCallback(
    (offset: number) => {
      if (!selectedId) return;
      pushHistory();
      setLayers((current) => {
        const from = current.findIndex((layer) => layer.id === selectedId);
        const to = from + offset;
        if (from < 0 || to < 0 || to >= current.length) return current;
        const reordered = [...current];
        [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
        return reordered;
      });
    },
    [pushHistory, selectedId],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    pushHistory();
    setLayers((current) => current.filter((layer) => layer.id !== selectedId));
    setSelectedId(null);
  }, [pushHistory, selectedId]);

  const copyAgentBrief = useCallback(async () => {
    const brief = describeOgDesign(layers, designWidth, designHeight);
    if (!(await copyText(brief))) {
      setError("Clipboard access was blocked.");
      return;
    }
    setCopiedBrief(true);
    window.setTimeout(() => setCopiedBrief(false), 2000);
  }, [designHeight, designWidth, layers]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target;
      const typing =
        target instanceof HTMLElement &&
        // Sliders, colour pickers and toggles keep focus after use but take
        // no text, so undo/redo must still reach the editor from them.
        target.closest(
          "input:not([type='range']):not([type='color']):not([type='checkbox']):not([type='radio']):not([type='button']), textarea, select, [contenteditable='true']",
        ) !== null;
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && event.key.toLowerCase() === "z" && !typing) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (modifier && event.key.toLowerCase() === "y" && !typing) {
        event.preventDefault();
        redo();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if ((event.key !== "Delete" && event.key !== "Backspace") || !selectedId || typing) return;
      event.preventDefault();
      deleteSelected();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [deleteSelected, onClose, redo, selectedId, undo]);

  const exportPng = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const dataUrl = await renderOgLayers(layers, designWidth, designHeight);
      if (!dataUrl) throw new Error("Canvas is not available in this browser.");
      onExport({
        dataUrl,
        width: designWidth,
        height: designHeight,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The image could not be exported.");
    } finally {
      setBusy(false);
    }
  }, [designHeight, designWidth, layers, onExport]);

  return createPortal(
    <div
      className="og-editor-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="og-editor-dialog" role="dialog" aria-modal="true" aria-labelledby={headingId}>
        <header className="og-editor-header">
          <div className="og-editor-heading">
            <span>Brand assets</span>
            <strong id={headingId}>Visual OG editor</strong>
          </div>
          <div className="og-editor-header-actions">
            <span className="og-editor-dimensions" aria-label="Canvas dimensions">
              {designWidth} × {designHeight}
            </span>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => void copyAgentBrief()}
              title="Copy a text brief of this design for an agent"
            >
              <Copy size={13} aria-hidden="true" />
              {copiedBrief ? "Copied for agent" : "Copy for agent"}
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={clearDesign}
              aria-label="Reset OG design"
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset
            </button>
            <button
              type="button"
              className="og-editor-button primary"
              onClick={() => void exportPng()}
              disabled={busy}
              aria-label="Export PNG"
            >
              <Download size={13} aria-hidden="true" />
              {busy ? "Exporting…" : "Export PNG"}
            </button>
            <button
              ref={closeRef}
              type="button"
              className="og-editor-icon-button"
              onClick={onClose}
              aria-label="Close visual editor"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="og-editor-body">
          <div className="og-editor-toolbar" role="toolbar" aria-label="Add layer">
            <button
              type="button"
              className="og-editor-button"
              onClick={() => addTextLayer("title")}
            >
              <Type size={13} aria-hidden="true" /> Text
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => addTextLayer("subtext")}
            >
              <AlignLeft size={13} aria-hidden="true" /> Subtext
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => addShapeLayer("rect")}
              aria-label="Add rectangle"
            >
              <Square size={13} aria-hidden="true" /> Rectangle
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => addShapeLayer("ellipse")}
              aria-label="Add ellipse"
            >
              <Circle size={13} aria-hidden="true" /> Ellipse
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => openFilePicker(null)}
              aria-label="Add image"
            >
              <ImagePlus size={13} aria-hidden="true" /> Image
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => backgroundLayerId && openFilePicker(backgroundLayerId)}
              disabled={!backgroundLayerId}
              aria-label="Set background image"
            >
              <ImagePlus size={13} aria-hidden="true" /> BG image
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={clearDesign}
              aria-label="Clear design"
              title="Clear every layer and start over"
            >
              <Trash2 size={13} aria-hidden="true" /> Clear
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => {
                setShowTemplates(true);
                setFocusTemplateInput(true);
              }}
              aria-label="Save current design as template"
            >
              <BookmarkPlus size={13} aria-hidden="true" /> Save as template
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={() => setShowTemplates(true)}
              aria-label="Choose a template"
            >
              <LayoutTemplate size={13} aria-hidden="true" /> Templates
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={undo}
              disabled={history.length === 0}
              aria-label="Undo"
            >
              <Undo2 size={13} aria-hidden="true" /> Undo
            </button>
            <button
              type="button"
              className="og-editor-button"
              onClick={redo}
              disabled={future.length === 0}
              aria-label="Redo"
            >
              <Redo2 size={13} aria-hidden="true" /> Redo
            </button>
            <span className="og-editor-toolbar-hint">
              Ctrl+Z to undo · drag layers to move · drag corners to resize
            </span>
          </div>

          {showTemplates ? (
            <div className="og-editor-templates">
              <div className="og-editor-templates-head">
                <div>
                  <strong>Start with a template</strong>
                  <span>Pick a layout, then adjust anything in the editor.</span>
                </div>
                <div className="og-editor-template-save">
                  <input
                    ref={templateInputRef}
                    aria-label="Template name"
                    value={templateName}
                    placeholder="Save current design as…"
                    onChange={(event) => setTemplateName(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void saveAsTemplate();
                    }}
                  />
                  <button
                    type="button"
                    className="og-editor-button"
                    disabled={!templateName.trim()}
                    onClick={() => void saveAsTemplate()}
                  >
                    Save template
                  </button>
                  <button
                    type="button"
                    className="og-editor-button"
                    onClick={() => setShowTemplates(false)}
                  >
                    Keep current design
                  </button>
                </div>
              </div>
              {templateError ? <p className="og-editor-template-error">{templateError}</p> : null}
              <div className="og-editor-template-grid">
                {OG_TEMPLATES.map((template) => (
                  <button
                    className="og-editor-template-card"
                    type="button"
                    key={template.id}
                    onClick={() => chooseTemplate(template)}
                  >
                    <span className="og-editor-template-preview">
                      {templatePreviews[template.id] ? (
                        <img src={templatePreviews[template.id]} alt="" />
                      ) : null}
                    </span>
                    <strong>{template.name}</strong>
                    <span>{template.description}</span>
                  </button>
                ))}
              </div>
              {savedTemplates.length > 0 ? (
                <section className="og-editor-template-section">
                  <h3 className="og-editor-panel-title">Your templates</h3>
                  <div className="og-editor-template-grid">
                    {savedTemplates.map((template) => (
                      <div className="og-editor-template-card" key={template.id}>
                        <button
                          type="button"
                          className="og-editor-template-use"
                          onClick={() => applyTemplateDraft(template.data)}
                        >
                          <span className="og-editor-template-preview">
                            {templatePreviews[template.id] ? (
                              <img src={templatePreviews[template.id]} alt="" />
                            ) : null}
                          </span>
                          <strong>{template.name}</strong>
                          <span>{template.description}</span>
                        </button>
                        <button
                          type="button"
                          className="og-editor-template-delete"
                          aria-label={`Delete template ${template.name}`}
                          onClick={() => void removeTemplate(template.id)}
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          <div
            className="og-editor-stage"
            role="presentation"
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) setSelectedId(null);
            }}
          >
            <div
              ref={previewRef}
              className="og-editor-preview"
              role="presentation"
              style={previewVars}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) setSelectedId(null);
              }}
            >
              {layers.map((layer) => (
                <div
                  key={layer.id}
                  ref={(node) => {
                    if (!node) return;
                    for (const [property, value] of Object.entries(layerVars(layer, scale))) {
                      node.style.setProperty(property, String(value));
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${layer.name} layer`}
                  aria-pressed={selectedId === layer.id}
                  className={`og-editor-layer og-editor-layer--${layer.kind}${
                    layer.name === "Background" ? " og-editor-layer--background" : ""
                  }${selectedId === layer.id ? " selected" : ""}`}
                  onPointerDown={(event) => handleLayerPointerDown(event, layer)}
                  onPointerMove={handleLayerPointerMove}
                  onPointerUp={handleLayerPointerUp}
                  onPointerCancel={handleLayerPointerUp}
                  onKeyDown={(event) => handleLayerKeyDown(event, layer)}
                >
                  {layer.kind === "text" ? layer.text : null}
                  {layer.kind === "image" ? <img src={layer.src} alt="" draggable={false} /> : null}
                  {selectedId === layer.id
                    ? (["nw", "ne", "sw", "se"] as const).map((corner) => (
                        <button
                          key={corner}
                          type="button"
                          className={`og-editor-handle og-editor-handle--${corner}`}
                          aria-label={`Resize ${layer.name} from ${corner}`}
                          onPointerDown={(event) => handleResizePointerDown(event, layer, corner)}
                          onPointerMove={handleResizePointerMove}
                          onPointerUp={handleResizePointerUp}
                          onPointerCancel={handleResizePointerUp}
                        />
                      ))
                    : null}
                </div>
              ))}
            </div>
          </div>

          <aside className="og-editor-inspector" aria-label="Layer inspector">
            {selectedLayer ? (
              <>
                <section className="og-editor-panel">
                  <h3 className="og-editor-panel-title">Layer</h3>
                  <div className="og-editor-selected-line">
                    <span className="og-editor-badge">{selectedLayer.kind}</span>
                    <strong>{selectedLayer.name}</strong>
                  </div>
                </section>

                {selectedLayer.kind === "text" ? (
                  <section className="og-editor-panel">
                    <h3 className="og-editor-panel-title">Text</h3>
                    <label className="og-editor-field-stack">
                      <span>Content</span>
                      <textarea
                        value={selectedLayer.text}
                        onChange={(event) =>
                          updateLayer(selectedLayer.id, { text: event.target.value })
                        }
                        rows={3}
                        spellCheck={false}
                        aria-label="Text content"
                      />
                    </label>
                    <div className="og-editor-grid">
                      <NumberField
                        label="Font size"
                        value={selectedLayer.fontSize}
                        min={1}
                        onChange={(fontSize) => updateLayer(selectedLayer.id, { fontSize })}
                      />
                      <label className="og-editor-field-stack">
                        <span>Weight</span>
                        <Select
                          value={selectedLayer.fontWeight}
                          options={[400, 500, 600, 700, 800].map((weight) => ({
                            value: String(weight),
                            label: String(weight),
                          }))}
                          onChange={(event) =>
                            updateLayer(selectedLayer.id, {
                              fontWeight: Number(event.target.value),
                            })
                          }
                          aria-label="Font weight"
                        />
                      </label>
                      <NumberField
                        label="Line height"
                        value={selectedLayer.lineHeight}
                        min={0.5}
                        step={0.05}
                        onChange={(lineHeight) => updateLayer(selectedLayer.id, { lineHeight })}
                      />
                      <label className="og-editor-field-stack">
                        <span>Align</span>
                        <Select
                          value={selectedLayer.align}
                          options={[
                            { value: "left", label: "Left" },
                            { value: "center", label: "Center" },
                            { value: "right", label: "Right" },
                          ]}
                          onChange={(event) =>
                            updateLayer(selectedLayer.id, {
                              align: event.target.value as TextAlign,
                            })
                          }
                          aria-label="Text alignment"
                        />
                      </label>
                    </div>
                    <ColorControl
                      label="Color"
                      value={selectedLayer.color}
                      onChange={(color) => updateLayer(selectedLayer.id, { color })}
                    />
                  </section>
                ) : null}

                {(selectedLayer.kind === "rect" || selectedLayer.kind === "ellipse") && (
                  <section className="og-editor-panel">
                    <h3 className="og-editor-panel-title">Shape</h3>
                    <ColorControl
                      label="Fill"
                      value={selectedLayer.fill}
                      onChange={(fill) => updateLayer(selectedLayer.id, { fill })}
                    />
                    <label className="og-editor-gradient-toggle">
                      <Checkbox
                        checked={Boolean(selectedLayer.fillGradient)}
                        onChange={(event) =>
                          updateLayer(selectedLayer.id, {
                            fillGradient: event.currentTarget.checked
                              ? { start: selectedLayer.fill, end: "#ffffff", angle: 135 }
                              : null,
                          })
                        }
                      />
                      <span>Use gradient</span>
                    </label>
                    {selectedLayer.fillGradient ? (
                      <>
                        <div className="og-editor-gradient-presets" aria-label="Gradient presets">
                          {GRADIENT_PRESETS.map((preset) => {
                            const presetStyle: StyleVars = {
                              "--og-preset-image": `linear-gradient(${preset.angle}deg, ${preset.start}, ${preset.end})`,
                            };
                            return (
                              <button
                                key={`${preset.start}-${preset.end}`}
                                type="button"
                                className="og-editor-gradient-preset"
                                style={presetStyle}
                                aria-label={`Gradient ${preset.start} to ${preset.end}`}
                                onClick={() =>
                                  updateLayer(selectedLayer.id, {
                                    fillGradient: {
                                      ...selectedLayer.fillGradient!,
                                      start: preset.start,
                                      end: preset.end,
                                      angle: preset.angle,
                                      middle: null,
                                    },
                                  })
                                }
                              />
                            );
                          })}
                        </div>
                        <div className="og-editor-directions" aria-label="Gradient direction">
                          {GRADIENT_DIRECTIONS.map((direction) => (
                            <button
                              key={direction.angle}
                              type="button"
                              className={`og-editor-direction${
                                selectedLayer.fillGradient!.angle === direction.angle
                                  ? " selected"
                                  : ""
                              }`}
                              aria-label={direction.label}
                              title={direction.label}
                              onClick={() =>
                                updateLayer(selectedLayer.id, {
                                  fillGradient: {
                                    ...selectedLayer.fillGradient!,
                                    angle: direction.angle,
                                  },
                                })
                              }
                            >
                              {direction.glyph}
                            </button>
                          ))}
                        </div>
                        <ColorControl
                          label="Gradient start"
                          value={selectedLayer.fillGradient.start}
                          onChange={(start) =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: { ...selectedLayer.fillGradient!, start },
                            })
                          }
                        />
                        <RangeField
                          label="Start position"
                          value={selectedLayer.fillGradient.startPosition ?? 0}
                          onChange={(startPosition) =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: { ...selectedLayer.fillGradient!, startPosition },
                            })
                          }
                        />
                        <ColorControl
                          label="Gradient end"
                          value={selectedLayer.fillGradient.end}
                          onChange={(end) =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: { ...selectedLayer.fillGradient!, end },
                            })
                          }
                        />
                        <RangeField
                          label="End position"
                          value={selectedLayer.fillGradient.endPosition ?? 100}
                          onChange={(endPosition) =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: { ...selectedLayer.fillGradient!, endPosition },
                            })
                          }
                        />
                        <button
                          type="button"
                          className="og-editor-button"
                          onClick={() =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: {
                                ...selectedLayer.fillGradient!,
                                middle: selectedLayer.fillGradient!.middle
                                  ? null
                                  : { color: ACCENT_FILL, position: 50 },
                              },
                            })
                          }
                        >
                          {selectedLayer.fillGradient.middle
                            ? "Remove middle stop"
                            : "Add middle stop"}
                        </button>
                        {selectedLayer.fillGradient.middle ? (
                          <>
                            <ColorControl
                              label="Middle color"
                              value={selectedLayer.fillGradient.middle.color}
                              onChange={(color) =>
                                updateLayer(selectedLayer.id, {
                                  fillGradient: {
                                    ...selectedLayer.fillGradient!,
                                    middle: { ...selectedLayer.fillGradient!.middle!, color },
                                  },
                                })
                              }
                            />
                            <RangeField
                              label="Middle position"
                              value={selectedLayer.fillGradient.middle.position}
                              onChange={(position) =>
                                updateLayer(selectedLayer.id, {
                                  fillGradient: {
                                    ...selectedLayer.fillGradient!,
                                    middle: { ...selectedLayer.fillGradient!.middle!, position },
                                  },
                                })
                              }
                            />
                          </>
                        ) : null}
                        <NumberField
                          label="Angle"
                          value={selectedLayer.fillGradient.angle}
                          min={0}
                          max={360}
                          onChange={(angle) =>
                            updateLayer(selectedLayer.id, {
                              fillGradient: { ...selectedLayer.fillGradient!, angle },
                            })
                          }
                        />
                      </>
                    ) : null}
                    <div className="og-editor-actions">
                      <button
                        type="button"
                        className="og-editor-button"
                        onClick={() => openFilePicker(selectedLayer.id)}
                      >
                        <ImagePlus size={13} aria-hidden="true" />
                        {selectedLayer.fillImage ? "Replace image" : "Set image"}
                      </button>
                      {selectedLayer.fillImage ? (
                        <button
                          type="button"
                          className="og-editor-button"
                          onClick={() => updateLayer(selectedLayer.id, { fillImage: "" })}
                        >
                          Remove image
                        </button>
                      ) : null}
                    </div>
                    {selectedLayer.kind === "rect" ? (
                      <NumberField
                        label="Radius"
                        value={selectedLayer.radius}
                        min={0}
                        onChange={(radius) => updateLayer(selectedLayer.id, { radius })}
                      />
                    ) : null}
                  </section>
                )}

                {selectedLayer.kind === "image" ? (
                  <section className="og-editor-panel">
                    <h3 className="og-editor-panel-title">Image</h3>
                    <button
                      type="button"
                      className="og-editor-button"
                      onClick={() => openFilePicker(selectedLayer.id)}
                    >
                      <ImagePlus size={13} aria-hidden="true" /> Replace image
                    </button>
                  </section>
                ) : null}

                <section className="og-editor-panel">
                  <h3 className="og-editor-panel-title">Position &amp; size</h3>
                  <div className="og-editor-grid">
                    <NumberField
                      label="X"
                      value={selectedLayer.x}
                      onChange={(x) => updateLayer(selectedLayer.id, { x })}
                    />
                    <NumberField
                      label="Y"
                      value={selectedLayer.y}
                      onChange={(y) => updateLayer(selectedLayer.id, { y })}
                    />
                    <NumberField
                      label="Width"
                      value={selectedLayer.width}
                      min={1}
                      onChange={(width) => updateLayer(selectedLayer.id, { width })}
                    />
                    <NumberField
                      label="Height"
                      value={selectedLayer.height}
                      min={1}
                      onChange={(height) => updateLayer(selectedLayer.id, { height })}
                    />
                  </div>
                </section>

                <section className="og-editor-panel">
                  <h3 className="og-editor-panel-title">Arrange</h3>
                  <div className="og-editor-actions">
                    <button
                      type="button"
                      className="og-editor-button"
                      onClick={() => moveSelected(1)}
                      aria-label="Bring layer forward"
                    >
                      <ArrowUp size={13} aria-hidden="true" /> Forward
                    </button>
                    <button
                      type="button"
                      className="og-editor-button"
                      onClick={() => moveSelected(-1)}
                      aria-label="Send layer backward"
                    >
                      <ArrowDown size={13} aria-hidden="true" /> Backward
                    </button>
                    <button
                      type="button"
                      className="og-editor-button danger"
                      onClick={deleteSelected}
                    >
                      <Trash2 size={13} aria-hidden="true" /> Delete
                    </button>
                  </div>
                </section>
              </>
            ) : (
              <div className="og-editor-empty">Select a layer to edit it.</div>
            )}

            <section className="og-editor-panel">
              <h3 className="og-editor-panel-title">Layers</h3>
              <div className="og-editor-layer-list">
                {layers.map((layer, index) => (
                  <button
                    key={layer.id}
                    type="button"
                    className={`og-editor-layer-item${selectedId === layer.id ? " selected" : ""}`}
                    aria-pressed={selectedId === layer.id}
                    onClick={() => setSelectedId(layer.id)}
                  >
                    <span>
                      {index + 1}. {layer.name}
                    </span>
                    <span className="og-editor-badge">{layer.kind}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="og-editor-panel og-editor-reset-panel">
              <h3 className="og-editor-panel-title">Sync with form</h3>
              <p className="og-editor-reset-copy">
                Overwrites the site label, headline and description on the canvas with the text from
                the form. Other text layers are left alone. Undo brings back the old text.
              </p>
              <button
                type="button"
                className="og-editor-button danger"
                onClick={applyFormText}
                title="Overwrite canvas text with the text currently in the form"
              >
                <RotateCcw size={13} aria-hidden="true" /> Reset text to form values
              </button>
            </section>
          </aside>
        </div>

        <footer className="og-editor-footer">
          <span>
            {error ? (
              <span className="og-editor-error" role="alert">
                {error}
              </span>
            ) : (
              "Delete removes the selected layer · Drag to move · Drag corners to resize · Shift keeps ratio"
            )}
          </span>
          <span>{layers.length} layers</span>
        </footer>

        <input
          ref={fileRef}
          className="og-editor-file-input"
          type="file"
          accept="image/*"
          onChange={handleFile}
          aria-label="Choose an image file"
          tabIndex={-1}
        />
      </div>
    </div>,
    document.body,
  );
}
