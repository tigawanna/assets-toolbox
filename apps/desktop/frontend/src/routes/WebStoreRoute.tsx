import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Crop,
  Download,
  Files,
  FolderOpen,
  ImagePlus,
  LayoutTemplate,
  Library,
  LoaderCircle,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

import { ColorField } from "../components/ColorField";
import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { Checkbox } from "../components/ui/checkbox";
import { selectNativeImage, selectProjectImage } from "../lib/asset-input";
import { saveProjectExport, saveProjectExports } from "../lib/exports";
import { getProjectClient } from "../lib/projects/client";
import { useProject, useProjectDocument } from "../lib/projects/context";
import type { AssetId } from "../lib/projects/types";
import { downloadBlob } from "../lib/files";
import { WebStorePreview } from "../modules/web-store/WebStorePreview";
import {
  clampCropTransform,
  createWebStoreDocument,
  DEFAULT_CROP,
  defaultSceneLayout,
  isSceneLayoutEmpty,
  newSceneId,
  normalizeDocument,
  referencedAssetIds,
  SCENE_ELEMENT_LABELS,
  SCENE_ELEMENTS,
  WEB_STORE_DEFAULTS,
  type CropTransform,
  type WebStoreDocument,
  type WebStoreMode,
  type WebStoreScene,
} from "../modules/web-store/model";
import {
  getWebStoreAsset,
  maxScenesFor,
  WEB_STORE_ASSETS,
  type WebStoreAssetId,
} from "../modules/web-store/presets";
import {
  dataUrlBytes,
  loadImageElement,
  renderCompositionCanvas,
  renderCropCanvas,
} from "../modules/web-store/render";
import "../modules/web-store/web-store.css";

type Busy = "import" | "export" | null;
type ImageTarget = "crop" | "scene" | "logo";

interface AssetMeta {
  name: string;
  mime: string;
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback;
}

function assetTitle(assetId: WebStoreAssetId): string {
  if (assetId === "small-promo") return "Small promo tile";
  if (assetId === "marquee") return "Marquee promo tile";
  return "Screenshot";
}

export function WebStoreRoute() {
  const { projectId } = useProject();
  const {
    data: savedWorkspace,
    update: updateWorkspaceDocument,
    ready,
    revision,
  } = useProjectDocument<WebStoreDocument>("web-store", WEB_STORE_DEFAULTS);
  const [workspace, setWorkspace] = useState<WebStoreDocument>(WEB_STORE_DEFAULTS);
  /** The document revision `workspace` was last copied from; 0 before loading. */
  const [hydrated, setHydrated] = useState(0);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState("");
  const [imageVersion, setImageVersion] = useState(0);

  const imagesRef = useRef(new Map<string, HTMLImageElement>());
  const assetMetaRef = useRef(new Map<string, AssetMeta>());
  const pendingImages = useRef(new Map<string, Promise<HTMLImageElement | null>>());

  const images = useMemo(() => new Map(imagesRef.current), [imageVersion]);
  const assetMeta = useMemo(() => new Map(assetMetaRef.current), [imageVersion]);

  useEffect(() => {
    if (!ready || hydrated === revision) return;
    setWorkspace(normalizeDocument(savedWorkspace));
    setHydrated(revision);
  }, [hydrated, ready, revision, savedWorkspace]);

  useEffect(() => {
    // While a newer document waits to be copied in, `workspace` is out of date.
    if (!hydrated || hydrated !== revision) return;
    updateWorkspaceDocument(workspace);
  }, [hydrated, revision, updateWorkspaceDocument, workspace]);

  const loadAssetImage = useCallback(
    async (assetId: string | undefined) => {
      if (!assetId) return null;
      const cached = imagesRef.current.get(assetId);
      if (cached) return cached;
      const pending = pendingImages.current.get(assetId);
      if (pending) return pending;

      const task = (async () => {
        try {
          let meta = assetMetaRef.current.get(assetId);
          if (!meta) {
            const assets = await getProjectClient().listAssets(projectId);
            for (const asset of assets) {
              assetMetaRef.current.set(asset.id, { name: asset.name, mime: asset.mime });
            }
            meta = assetMetaRef.current.get(assetId);
          }
          if (!meta || !meta.mime.startsWith("image/")) return null;
          const base64 = await getProjectClient().getAssetBlob(projectId, assetId as AssetId);
          const image = await loadImageElement(`data:${meta.mime};base64,${base64}`);
          imagesRef.current.set(assetId, image);
          setImageVersion((version) => version + 1);
          return image;
        } catch {
          return null;
        } finally {
          pendingImages.current.delete(assetId);
        }
      })();

      pendingImages.current.set(assetId, task);
      return task;
    },
    [projectId],
  );

  useEffect(() => {
    if (!hydrated) return;
    for (const assetId of referencedAssetIds(workspace)) {
      void loadAssetImage(assetId);
    }
  }, [hydrated, loadAssetImage, workspace]);

  const spec = getWebStoreAsset(workspace.assetId);
  const activeIndex = Math.min(
    Math.max(0, Math.trunc(workspace.activeScene)),
    Math.max(0, workspace.scenes.length - 1),
  );
  const scene = workspace.scenes[activeIndex] ?? workspace.scenes[0]!;
  const cropImage = images.get(workspace.cropSourceAssetId) ?? null;
  const screenshot = images.get(scene.screenshotAssetId) ?? null;
  const logo = images.get(workspace.logoAssetId) ?? null;
  const maxScenes = maxScenesFor(spec);
  const canAddScene = spec.kind === "screenshot" && workspace.scenes.length < maxScenes;
  const canSaveAll =
    workspace.mode === "compose" && spec.kind === "screenshot" && workspace.scenes.length > 1;
  const canExport = workspace.mode === "compose" || Boolean(cropImage);
  const cropMeta = assetMeta.get(workspace.cropSourceAssetId);
  const screenshotMeta = assetMeta.get(scene.screenshotAssetId);
  const logoMeta = assetMeta.get(workspace.logoAssetId);

  const compositionOptions = useMemo(
    () => ({
      brandName: workspace.brandName,
      website: workspace.website,
      showBrowserChrome: workspace.showBrowserChrome,
    }),
    [workspace.brandName, workspace.showBrowserChrome, workspace.website],
  );

  function patchWorkspace(updater: (current: WebStoreDocument) => WebStoreDocument): void {
    setWorkspace(updater);
  }

  function patchScene(patch: Partial<WebStoreScene>): void {
    patchWorkspace((current) => {
      const index = Math.min(
        Math.max(0, Math.trunc(current.activeScene)),
        Math.max(0, current.scenes.length - 1),
      );
      return {
        ...current,
        scenes: current.scenes.map((item, itemIndex) =>
          itemIndex === index ? { ...item, ...patch } : item,
        ),
      };
    });
  }

  function setMode(mode: WebStoreMode): void {
    setError("");
    patchWorkspace((current) => ({ ...current, mode }));
  }

  function selectSize(assetId: WebStoreAssetId): void {
    const nextSpec = getWebStoreAsset(assetId);
    patchWorkspace((current) => ({
      ...current,
      assetId,
      activeScene:
        nextSpec.kind === "promo"
          ? 0
          : Math.min(Math.max(0, current.activeScene), nextSpec.maxCount - 1),
    }));
  }

  function selectScene(index: number): void {
    patchWorkspace((current) => ({ ...current, activeScene: index }));
  }

  function addScene(): void {
    patchWorkspace((current) => {
      const currentSpec = getWebStoreAsset(current.assetId);
      if (current.scenes.length >= maxScenesFor(currentSpec)) return current;
      const index = Math.min(
        Math.max(0, Math.trunc(current.activeScene)),
        current.scenes.length - 1,
      );
      const base = current.scenes[index] ?? current.scenes[0];
      if (!base) return current;
      return {
        ...current,
        scenes: [...current.scenes, { ...base, id: newSceneId() }],
        activeScene: current.scenes.length,
      };
    });
  }

  function removeScene(): void {
    patchWorkspace((current) => {
      if (current.scenes.length <= 1) return current;
      const index = Math.min(
        Math.max(0, Math.trunc(current.activeScene)),
        current.scenes.length - 1,
      );
      const scenes = current.scenes.filter((_, itemIndex) => itemIndex !== index);
      return {
        ...current,
        scenes,
        activeScene: Math.min(index, scenes.length - 1),
      };
    });
  }

  function setCrop(crop: CropTransform): void {
    patchWorkspace((current) => ({ ...current, crop: clampCropTransform(crop) }));
  }

  async function chooseImage(
    target: ImageTarget,
    source: "system" | "project" = "system",
  ): Promise<void> {
    setError("");
    setBusy("import");
    try {
      let role = `scene-${activeIndex + 1}`;
      if (target === "crop") role = "crop-source";
      else if (target === "logo") role = "logo";
      const selection =
        source === "project"
          ? await selectProjectImage(projectId, role)
          : await selectNativeImage(projectId, role);
      if (!selection) return;

      assetMetaRef.current.set(selection.assetId, {
        name: selection.input.name,
        mime: selection.input.mimeType || "image/png",
      });
      const image = await loadImageElement(selection.preview);
      imagesRef.current.set(selection.assetId, image);
      setImageVersion((version) => version + 1);

      if (target === "crop") {
        patchWorkspace((current) => ({
          ...current,
          mode: "crop",
          cropSourceAssetId: selection.assetId,
          crop: { ...DEFAULT_CROP },
        }));
      } else if (target === "logo") {
        patchWorkspace((current) => ({ ...current, logoAssetId: selection.assetId }));
      } else {
        patchScene({ screenshotAssetId: selection.assetId });
      }
    } catch (cause) {
      setError(errorMessage(cause, "Could not import that image."));
    } finally {
      setBusy(null);
    }
  }

  function clearCropSource(): void {
    patchWorkspace((current) => ({
      ...current,
      cropSourceAssetId: "",
      crop: { ...DEFAULT_CROP },
    }));
  }

  function clearSceneScreenshot(): void {
    patchScene({ screenshotAssetId: "" });
  }

  function clearLogo(): void {
    patchWorkspace((current) => ({ ...current, logoAssetId: "" }));
  }

  function resetWorkspace(): void {
    if (
      !window.confirm(
        "Reset the Web Store workspace? This clears the current settings but leaves imported files in the project library.",
      )
    ) {
      return;
    }
    setError("");
    setWorkspace(createWebStoreDocument());
  }

  function exportName(index: number): string {
    const suffix =
      workspace.mode === "compose" && spec.kind === "screenshot" && workspace.scenes.length > 1
        ? `-${index + 1}`
        : "";
    return `${spec.fileName}${suffix}.png`;
  }

  function renderSceneCanvas(index: number): HTMLCanvasElement {
    if (workspace.mode === "crop") {
      if (!cropImage) throw new Error("Choose a screenshot to crop first.");
      return renderCropCanvas(spec, cropImage, workspace.crop);
    }
    const targetScene = workspace.scenes[index] ?? scene;
    const targetScreenshot = images.get(targetScene.screenshotAssetId) ?? null;
    return renderCompositionCanvas(
      spec,
      targetScene,
      {
        brandName: workspace.brandName,
        website: workspace.website,
        showBrowserChrome: workspace.showBrowserChrome,
      },
      { screenshot: targetScreenshot, logo },
    );
  }

  async function saveCanvas(canvas: HTMLCanvasElement, name: string): Promise<void> {
    const dataUrl = canvas.toDataURL("image/png");
    const saved = await saveProjectExport(
      projectId,
      "web-store",
      name,
      dataUrl,
      "Screenshot saved",
    );
    if (!saved) {
      downloadBlob(new Blob([dataUrlBytes(dataUrl) as BlobPart], { type: "image/png" }), name);
    }
  }

  async function exportCurrent(): Promise<void> {
    setBusy("export");
    setError("");
    try {
      await saveCanvas(renderSceneCanvas(activeIndex), exportName(activeIndex));
    } catch (cause) {
      setError(errorMessage(cause, "Could not export this image."));
    } finally {
      setBusy(null);
    }
  }

  async function exportAll(): Promise<void> {
    setBusy("export");
    setError("");
    try {
      const files = workspace.scenes.map((_, index) => ({
        name: exportName(index),
        dataUrl: renderSceneCanvas(index).toDataURL("image/png"),
      }));
      const saved = await saveProjectExports(projectId, "web-store", files, "Screenshots saved");
      if (saved) return;
      for (const file of files) {
        downloadBlob(
          new Blob([dataUrlBytes(file.dataUrl) as BlobPart], { type: "image/png" }),
          file.name,
        );
      }
    } catch (cause) {
      setError(errorMessage(cause, "Could not export the screenshot set."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="web-store-page">
      <ToolHeader
        icon={<PackageIcon name="monitor" size={17} />}
        title="Web Store Shots"
        description="crop · compose · Chrome Web Store sizes"
        actions={
          <>
            {canSaveAll ? (
              <ToolHeaderButton disabled={busy !== null} onClick={() => void exportAll()}>
                <Files size={13} aria-hidden="true" />
                Save set
              </ToolHeaderButton>
            ) : null}
            <ToolHeaderButton onClick={resetWorkspace} title="Reset the workspace">
              <RotateCcw size={13} aria-hidden="true" />
              Reset
            </ToolHeaderButton>
            <ToolHeaderButton
              variant="primary"
              data-tour="web-store-export"
              disabled={!canExport || busy !== null}
              onClick={() => void exportCurrent()}
            >
              {busy === "export" ? (
                <LoaderCircle className="web-store-spin" size={13} />
              ) : (
                <Download size={13} />
              )}
              Save PNG
            </ToolHeaderButton>
          </>
        }
      />

      <div className="web-store-modebar">
        <div
          className="web-store-mode-tabs"
          role="tablist"
          aria-label="Web Store editing mode"
          data-tour="web-store-mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={workspace.mode === "crop"}
            className={workspace.mode === "crop" ? "is-active" : undefined}
            onClick={() => setMode("crop")}
          >
            <Crop size={14} aria-hidden="true" />
            Crop a screenshot
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspace.mode === "compose"}
            className={workspace.mode === "compose" ? "is-active" : undefined}
            onClick={() => setMode("compose")}
          >
            <LayoutTemplate size={14} aria-hidden="true" />
            Build from scratch
          </button>
        </div>
        <p>
          {workspace.mode === "crop"
            ? "Fit an existing capture to a listing ratio without letterboxing."
            : "Make a listing image with your own copy, colours and browser window."}
        </p>
      </div>

      <div className="web-store-size-grid" data-tour="web-store-size">
        {WEB_STORE_ASSETS.map((asset) => (
          <button
            type="button"
            key={asset.id}
            className={
              asset.id === workspace.assetId ? "web-store-size is-active" : "web-store-size"
            }
            aria-pressed={asset.id === workspace.assetId}
            onClick={() => selectSize(asset.id)}
          >
            <span className="web-store-size-copy">
              <strong>{assetTitle(asset.id)}</strong>
              <span>{asset.shortLabel}</span>
            </span>
            <span className="web-store-size-meta">
              {asset.kind === "screenshot" ? "up to 5" : "single image"}
            </span>
          </button>
        ))}
      </div>

      {error ? (
        <p className="web-store-error" role="alert">
          <X size={14} aria-hidden="true" />
          {error}
        </p>
      ) : null}

      <div className="web-store-workbench">
        <div className="web-store-preview-column">
          <WebStorePreview
            key={scene.id}
            mode={workspace.mode}
            spec={spec}
            crop={workspace.crop}
            cropImage={cropImage}
            scene={scene}
            options={compositionOptions}
            images={{ screenshot, logo }}
            onCropChange={setCrop}
            onLayoutChange={(layout) => patchScene({ layout })}
          />
          <div className="web-store-spec-strip">
            <span>
              <strong>{spec.width}</strong> × <strong>{spec.height}</strong> px
            </span>
            <span>{spec.hint}</span>
          </div>
        </div>

        <div className="web-store-controls">
          {workspace.mode === "crop" ? (
            <>
              <section className="web-store-panel" data-tour="web-store-source">
                <div className="web-store-panel-head">
                  <h2>Source screenshot</h2>
                  <span>one image</span>
                </div>
                <div className="web-store-source-row">
                  <span className="web-store-thumb">
                    {cropImage ? <img src={cropImage.src} alt="" /> : <ImagePlus size={18} />}
                  </span>
                  <span className="web-store-source-copy">
                    <strong>{cropMeta?.name ?? "No screenshot chosen"}</strong>
                    <span>
                      {cropImage
                        ? `${cropImage.naturalWidth || cropImage.width} × ${
                            cropImage.naturalHeight || cropImage.height
                          } px`
                        : "PNG, JPG or WebP from your computer"}
                    </span>
                  </span>
                  <span className="web-store-source-actions">
                    <button
                      type="button"
                      className="web-store-button"
                      disabled={busy !== null}
                      onClick={() => void chooseImage("crop")}
                    >
                      {busy === "import" ? (
                        <LoaderCircle className="web-store-spin" size={13} />
                      ) : (
                        <FolderOpen size={13} />
                      )}
                      {cropImage ? "Change" : "Choose"}
                    </button>
                    <button
                      type="button"
                      className="web-store-button is-quiet"
                      disabled={busy !== null}
                      title="Choose from this project's saved assets or folders"
                      onClick={() => void chooseImage("crop", "project")}
                    >
                      <Library size={13} />
                      Project
                    </button>
                  </span>
                </div>

                <label className="web-store-range">
                  <span>
                    Crop zoom <output>{Math.round(workspace.crop.zoom * 100)}%</output>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.01}
                    value={workspace.crop.zoom}
                    disabled={!cropImage}
                    onChange={(event) =>
                      setCrop({
                        ...workspace.crop,
                        zoom: Number(event.currentTarget.value),
                      })
                    }
                  />
                </label>

                <div className="web-store-button-row">
                  <button
                    type="button"
                    className="web-store-button"
                    disabled={!cropImage}
                    onClick={() => setCrop({ ...DEFAULT_CROP })}
                  >
                    <RotateCcw size={13} />
                    Centre and fit
                  </button>
                  {cropImage ? (
                    <button
                      type="button"
                      className="web-store-button is-quiet"
                      onClick={clearCropSource}
                    >
                      <Trash2 size={13} />
                      Remove
                    </button>
                  ) : null}
                </div>
              </section>

              <section className="web-store-panel">
                <div className="web-store-panel-head">
                  <h2>Crop window</h2>
                  <span>{spec.shortLabel}</span>
                </div>
                <p className="web-store-help">
                  The frame is always filled. At 100% the image covers the listing size; zoom in,
                  then drag the preview to choose which part stays visible.
                </p>
                <div className="web-store-stat-row">
                  <span>
                    Source
                    <strong>
                      {cropImage
                        ? `${cropImage.naturalWidth || cropImage.width} × ${
                            cropImage.naturalHeight || cropImage.height
                          }`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Export
                    <strong>
                      {spec.width} × {spec.height}
                    </strong>
                  </span>
                </div>
              </section>
            </>
          ) : (
            <>
              {spec.kind === "screenshot" ? (
                <section className="web-store-panel" data-tour="web-store-scenes">
                  <div className="web-store-panel-head">
                    <h2>Scenes</h2>
                    <span>
                      {workspace.scenes.length} of {maxScenes}
                    </span>
                  </div>
                  <div className="web-store-scenes">
                    {workspace.scenes.map((item, index) => (
                      <button
                        type="button"
                        key={item.id}
                        className={
                          index === activeIndex ? "web-store-scene is-active" : "web-store-scene"
                        }
                        aria-pressed={index === activeIndex}
                        onClick={() => selectScene(index)}
                      >
                        <span>{String(index + 1).padStart(2, "0")}</span>
                        <small>{item.headline.split("\n")[0] || "Untitled scene"}</small>
                      </button>
                    ))}
                    {canAddScene ? (
                      <button type="button" className="web-store-scene is-add" onClick={addScene}>
                        <Plus size={14} />
                        <small>Add scene</small>
                      </button>
                    ) : null}
                  </div>
                  {workspace.scenes.length > 1 ? (
                    <button type="button" className="web-store-text-button" onClick={removeScene}>
                      <Trash2 size={12} />
                      Remove scene {activeIndex + 1}
                    </button>
                  ) : null}
                </section>
              ) : null}

              <section className="web-store-panel">
                <div className="web-store-panel-head">
                  <h2>Scene {activeIndex + 1}</h2>
                  <span>{spec.kind === "screenshot" ? "listing image" : "promo tile"}</span>
                </div>
                <div className="web-store-source-row">
                  <span className="web-store-thumb">
                    {screenshot ? <img src={screenshot.src} alt="" /> : <ImagePlus size={18} />}
                  </span>
                  <span className="web-store-source-copy">
                    <strong>{screenshotMeta?.name ?? "No app screenshot"}</strong>
                    <span>
                      {screenshot
                        ? `${screenshot.naturalWidth || screenshot.width} × ${
                            screenshot.naturalHeight || screenshot.height
                          } px`
                        : "Placed inside the browser window"}
                    </span>
                  </span>
                  <span className="web-store-source-actions">
                    <button
                      type="button"
                      className="web-store-button"
                      disabled={busy !== null}
                      onClick={() => void chooseImage("scene")}
                    >
                      {busy === "import" ? (
                        <LoaderCircle className="web-store-spin" size={13} />
                      ) : (
                        <FolderOpen size={13} />
                      )}
                      {screenshot ? "Change" : "Choose"}
                    </button>
                    <button
                      type="button"
                      className="web-store-button is-quiet"
                      disabled={busy !== null}
                      title="Choose from this project's saved assets or folders"
                      onClick={() => void chooseImage("scene", "project")}
                    >
                      <Library size={13} />
                      Project
                    </button>
                  </span>
                </div>
                {screenshot ? (
                  <button
                    type="button"
                    className="web-store-text-button"
                    onClick={clearSceneScreenshot}
                  >
                    <Trash2 size={12} />
                    Remove screenshot
                  </button>
                ) : null}
              </section>

              <section className="web-store-panel" data-tour="web-store-copy">
                <div className="web-store-panel-head">
                  <h2>Copy</h2>
                  <span>the story</span>
                </div>
                <label className="web-store-field">
                  <span>Headline</span>
                  <textarea
                    rows={3}
                    value={scene.headline}
                    placeholder="A short, specific promise"
                    onChange={(event) => patchScene({ headline: event.currentTarget.value })}
                  />
                </label>
                <label className="web-store-field">
                  <span>Supporting line</span>
                  <textarea
                    rows={2}
                    value={scene.subtext}
                    placeholder="One sentence that backs it up"
                    onChange={(event) => patchScene({ subtext: event.currentTarget.value })}
                  />
                </label>
              </section>

              <section className="web-store-panel">
                <div className="web-store-panel-head">
                  <h2>Brand</h2>
                  <span>identity</span>
                </div>
                <div className="web-store-field-grid">
                  <label className="web-store-field">
                    <span>App / brand name</span>
                    <input
                      value={workspace.brandName}
                      onChange={(event) =>
                        patchWorkspace((current) => ({
                          ...current,
                          brandName: event.currentTarget.value,
                        }))
                      }
                    />
                  </label>
                  <label className="web-store-field">
                    <span>Website</span>
                    <input
                      value={workspace.website}
                      onChange={(event) =>
                        patchWorkspace((current) => ({
                          ...current,
                          website: event.currentTarget.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <div className="web-store-source-row">
                  <span className="web-store-thumb is-logo">
                    {logo ? (
                      <img src={logo.src} alt="" />
                    ) : (
                      <PackageIcon name="monitor" size={18} />
                    )}
                  </span>
                  <span className="web-store-source-copy">
                    <strong>{logoMeta?.name ?? "No logo image"}</strong>
                    <span>
                      {logo ? "Used as the app mark" : "Optional — the brand initial is used"}
                    </span>
                  </span>
                  <span className="web-store-source-actions">
                    <button
                      type="button"
                      className="web-store-button"
                      disabled={busy !== null}
                      onClick={() => void chooseImage("logo")}
                    >
                      <FolderOpen size={13} />
                      {logo ? "Change" : "Choose"}
                    </button>
                    <button
                      type="button"
                      className="web-store-button is-quiet"
                      disabled={busy !== null}
                      title="Choose from this project's saved assets or folders"
                      onClick={() => void chooseImage("logo", "project")}
                    >
                      <Library size={13} />
                      Project
                    </button>
                  </span>
                </div>
                {logo ? (
                  <button type="button" className="web-store-text-button" onClick={clearLogo}>
                    <Trash2 size={12} />
                    Remove logo
                  </button>
                ) : null}
              </section>

              <section className="web-store-panel">
                <div className="web-store-panel-head">
                  <h2>Colours</h2>
                  <span>scene {activeIndex + 1}</span>
                </div>
                <div className="web-store-color-grid">
                  <ColorField
                    label="Background"
                    value={scene.background}
                    onChange={(background) => patchScene({ background })}
                  />
                  <ColorField
                    label="Gradient end"
                    value={scene.backgroundEnd}
                    onChange={(backgroundEnd) => patchScene({ backgroundEnd })}
                  />
                  <ColorField
                    label="Accent"
                    value={scene.accent}
                    onChange={(accent) => patchScene({ accent })}
                  />
                  <ColorField
                    label="Text"
                    value={scene.textColor}
                    onChange={(textColor) => patchScene({ textColor })}
                  />
                </div>
                <label className="web-store-toggle">
                  <Checkbox
                    checked={workspace.showBrowserChrome}
                    onChange={(event) =>
                      patchWorkspace((current) => ({
                        ...current,
                        showBrowserChrome: event.currentTarget.checked,
                      }))
                    }
                  />
                  <span>
                    <strong>Browser window frame</strong>
                    <small>Chrome-style bar, traffic lights and address label.</small>
                  </span>
                </label>
              </section>

              <section className="web-store-panel" data-tour="web-store-layout">
                <div className="web-store-panel-head">
                  <h2>Layout</h2>
                  <span>drag on the preview</span>
                </div>
                <p className="web-store-help">
                  Click an element on the preview, then drag it - or use the arrow keys - to move
                  it. Positions are kept per scene and scale with every listing size.
                </p>
                <div className="web-store-layout-chips">
                  {SCENE_ELEMENTS.map((element) => {
                    const offset = scene.layout[element];
                    const moved = offset.x !== 0 || offset.y !== 0;
                    return (
                      <span
                        key={element}
                        className={
                          moved ? "web-store-layout-chip is-moved" : "web-store-layout-chip"
                        }
                      >
                        {SCENE_ELEMENT_LABELS[element]}
                        {moved ? (
                          <small>
                            {Math.round(offset.x * 100)}% · {Math.round(offset.y * 100)}%
                          </small>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
                <div className="web-store-button-row">
                  <button
                    type="button"
                    className="web-store-button"
                    disabled={isSceneLayoutEmpty(scene.layout)}
                    onClick={() => patchScene({ layout: defaultSceneLayout() })}
                  >
                    <RotateCcw size={13} />
                    Reset positions
                  </button>
                </div>
              </section>

              <section className="web-store-panel is-footer">
                <div>
                  <h2>Ready to upload</h2>
                  <p>
                    {spec.kind === "screenshot"
                      ? "Use Save PNG for the current scene, or Save set for every scene as its own PNG."
                      : "Export the exact promo tile size from the header."}
                  </p>
                </div>
                <button type="button" className="web-store-button" onClick={resetWorkspace}>
                  <RotateCcw size={13} />
                  Start over
                </button>
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
