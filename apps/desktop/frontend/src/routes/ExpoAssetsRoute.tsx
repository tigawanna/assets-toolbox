import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Download,
  FileArchive,
  FolderOpen,
  LoaderCircle,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
import { EXPO_ASSET_DEFAULTS } from "@assets/expo-assets/types";

import { PreviewGalleryDialog, type PreviewGalleryItem } from "../components/PreviewGalleryDialog";
import { ColorField } from "../components/ColorField";
import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { Checkbox } from "../components/ui/checkbox";
import { selectProjectImage, selectWebImage } from "../lib/asset-input";
import { copyText } from "../lib/dev-error-report";
import { saveProjectExport } from "../lib/exports";
import { trimTransparent } from "../lib/trim-image";
import { getProjectClient } from "../lib/projects/client";
import { mergeDocumentDefaults, useProject, useProjectDocument } from "../lib/projects/context";
import type { AssetId } from "../lib/projects/types";
import {
  getAssetApp,
  hasAssetGeneration,
  type AssetInput,
  type ExpoGenerateRequest,
} from "../lib/asset-generation";
import { dataUrlToBytes, downloadBlob } from "../lib/files";
import "./../modules/expo-assets/expo-assets.css";

/** A generated file kept in the project library; Go writes the same shape. */
interface ExpoGeneratedFile {
  name: string;
  assetId: string;
  bytes: number;
  width?: number;
  height?: number;
  generatedAt: string;
}

const CONFIG_FILE = "expo-assets.config.json";

/** Files are regenerated in place, so the asset id alone can point at an old preview. */
const previewKey = (file: ExpoGeneratedFile) => `${file.assetId}@${file.generatedAt}`;

const fileMime = (name: string) => (name.endsWith(".png") ? "image/png" : "application/json");

type SourceRole = "icon" | "darkIcon" | "tintedIcon";

const SOURCES: Array<{ role: SourceRole; label: string; hint: string; optional: boolean }> = [
  { role: "icon", label: "Primary logo", hint: "Transparent SVG or PNG", optional: false },
  { role: "darkIcon", label: "Dark splash logo", hint: "Optional variant", optional: true },
  { role: "tintedIcon", label: "Tinted logo", hint: "Optional grayscale variant", optional: true },
];

function sourceActionLabel(selected: boolean, optional: boolean): string {
  if (selected) return "Change";
  return optional ? "Optional" : "Choose";
}

interface ExpoDocumentData {
  brandColor: string;
  splashBackground: string;
  imageWidth: number;
  foregroundSize: number;
  splashLogoSize: number;
  noMonochrome: boolean;
  writeConfig: boolean;
  outDir: string;
  sourceAssetIds: Record<string, string>;
  generated: ExpoGeneratedFile[];
  agentPrompt: string;
}

const EXPO_DOCUMENT_DEFAULTS: ExpoDocumentData = {
  brandColor: EXPO_ASSET_DEFAULTS.brandColor,
  splashBackground: EXPO_ASSET_DEFAULTS.splashBackground,
  imageWidth: EXPO_ASSET_DEFAULTS.imageWidth,
  foregroundSize: EXPO_ASSET_DEFAULTS.foregroundSize,
  splashLogoSize: EXPO_ASSET_DEFAULTS.splashLogoSize,
  noMonochrome: false,
  writeConfig: true,
  outDir: EXPO_ASSET_DEFAULTS.outDir,
  sourceAssetIds: {},
  generated: [],
  agentPrompt: "",
};

/** Foreground sizes saved before the art was trimmed and 432 became the default. */
const LEGACY_FOREGROUND_DEFAULT = 660;

/**
 * Width of the trimmed art as a share of what a launcher shows. The adaptive
 * layer is 108dp and launchers display its middle 72dp, so a 1024px layer
 * shows its middle 683px.
 */
function launcherArtPercent(foregroundSize: number): number {
  const value =
    Number.isFinite(foregroundSize) && foregroundSize > 0
      ? foregroundSize
      : EXPO_ASSET_DEFAULTS.foregroundSize;
  return Math.min(100, (value / ((1024 * 72) / 108)) * 100);
}

function splashPreviewSize(logoSize: number): number {
  const value =
    Number.isFinite(logoSize) && logoSize > 0 ? logoSize : EXPO_ASSET_DEFAULTS.splashLogoSize;
  return Math.round(Math.min(180, Math.max(36, (value / EXPO_ASSET_DEFAULTS.splashLogoSize) * 92)));
}

export function ExpoAssetsRoute() {
  const [sources, setSources] = useState<Record<SourceRole, AssetInput | null>>({
    icon: null,
    darkIcon: null,
    tintedIcon: null,
  });
  const [brandColor, setBrandColor] = useState<string>(EXPO_ASSET_DEFAULTS.brandColor);
  const [splashBackground, setSplashBackground] = useState<string>(
    EXPO_ASSET_DEFAULTS.splashBackground,
  );
  const [imageWidth, setImageWidth] = useState<number>(EXPO_ASSET_DEFAULTS.imageWidth);
  const [foregroundSize, setForegroundSize] = useState<number>(EXPO_ASSET_DEFAULTS.foregroundSize);
  const [splashLogoSize, setSplashLogoSize] = useState<number>(EXPO_ASSET_DEFAULTS.splashLogoSize);
  const [noMonochrome, setNoMonochrome] = useState(false);
  const [writeConfig, setWriteConfig] = useState(true);
  const [outDir, setOutDir] = useState<string>(EXPO_ASSET_DEFAULTS.outDir);
  const [generated, setGenerated] = useState<ExpoGeneratedFile[]>([]);
  const [agentPrompt, setAgentPrompt] = useState("");
  /** Keyed by previewKey(). */
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [sourcePreviews, setSourcePreviews] = useState<Record<string, string>>({});
  // The source logo without its transparent margins: what the adaptive
  // foreground is sized from.
  const [trimmedIcon, setTrimmedIcon] = useState<string | null>(null);
  useEffect(() => {
    const source = sourcePreviews.icon;
    setTrimmedIcon(null);
    if (!source) return;
    let cancelled = false;
    void trimTransparent(source).then((trimmed) => {
      if (!cancelled) setTrimmedIcon(trimmed);
    });
    return () => {
      cancelled = true;
    };
  }, [sourcePreviews.icon]);
  const [sourceAssetIds, setSourceAssetIds] = useState<Partial<Record<SourceRole, AssetId>>>({});
  const { projectId } = useProject();
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const {
    data: expoDocument,
    update: updateExpoDocument,
    ready: expoReady,
    revision: expoRevision,
  } = useProjectDocument<ExpoDocumentData>("expo", EXPO_DOCUMENT_DEFAULTS);
  /** The document revision the fields below were last copied from; 0 before loading. */
  const [hydrated, setHydrated] = useState(0);

  useEffect(() => {
    if (!expoReady || hydrated === expoRevision) return;
    setHydrated(expoRevision);
    const nested = (expoDocument as unknown as { form?: Partial<ExpoDocumentData> }).form;
    const form = mergeDocumentDefaults(EXPO_DOCUMENT_DEFAULTS, nested, expoDocument);
    setBrandColor(form.brandColor);
    setSplashBackground(form.splashBackground);
    setImageWidth(form.imageWidth);
    // 660 was the old default, sized for the SVG's whole canvas; with margins
    // trimmed it fills the launcher icon edge to edge.
    setForegroundSize(
      form.foregroundSize === LEGACY_FOREGROUND_DEFAULT
        ? EXPO_ASSET_DEFAULTS.foregroundSize
        : form.foregroundSize,
    );
    setSplashLogoSize(form.splashLogoSize);
    setNoMonochrome(form.noMonochrome);
    setWriteConfig(form.writeConfig);
    setOutDir(form.outDir);
    setGenerated(Array.isArray(form.generated) ? form.generated : []);
    setAgentPrompt(form.agentPrompt);

    const saved = { ...expoDocument.sourceAssetIds, ...form.sourceAssetIds };
    const restored: Partial<Record<SourceRole, AssetId>> = {};
    for (const role of ["icon", "darkIcon", "tintedIcon"] as const) {
      if (saved[role]) restored[role] = saved[role] as AssetId;
    }
    setSourceAssetIds(restored);
    void getProjectClient()
      .listAssets(projectId)
      .then(async (list) => {
        const nextSources: Record<SourceRole, AssetInput | null> = {
          icon: null,
          darkIcon: null,
          tintedIcon: null,
        };
        const nextPreviews: Record<string, string> = {};
        for (const role of ["icon", "darkIcon", "tintedIcon"] as const) {
          const id = restored[role];
          if (!id) continue;
          const asset = list.find((item) => item.id === id);
          if (!asset) continue;
          const base64 = await getProjectClient().getAssetBlob(projectId, asset.id);
          nextSources[role] = {
            handle: `project:${asset.id}`,
            name: asset.name,
            size: asset.bytes,
            mimeType: asset.mime,
          };
          nextPreviews[role] = `data:${asset.mime};base64,${base64}`;
        }
        setSources(nextSources);
        setSourcePreviews(nextPreviews);
      })
      .catch(() => {
        // Missing source assets leave the pickers empty.
      });
  }, [expoDocument, expoReady, expoRevision, hydrated, projectId]);

  useEffect(() => {
    // While a newer document waits to be copied in, these fields are out of date.
    if (!hydrated || hydrated !== expoRevision) return;
    updateExpoDocument((current) => ({
      ...current,
      brandColor,
      splashBackground,
      imageWidth,
      foregroundSize,
      splashLogoSize,
      noMonochrome,
      writeConfig,
      outDir,
      sourceAssetIds: sourceAssetIds as Record<string, string>,
      generated,
      agentPrompt,
    }));
  }, [
    agentPrompt,
    expoRevision,
    generated,
    hydrated,
    brandColor,
    foregroundSize,
    imageWidth,
    noMonochrome,
    outDir,
    splashBackground,
    splashLogoSize,
    updateExpoDocument,
    writeConfig,
    sourceAssetIds,
  ]);

  const native = hasAssetGeneration();
  const galleryItems: PreviewGalleryItem[] = generated.flatMap((file) => {
    const src = previews[previewKey(file)];
    return src?.startsWith("data:") ? [{ title: file.name, src }] : [];
  });
  const configText =
    previews[generated.filter((file) => file.name === CONFIG_FILE).map(previewKey)[0] ?? ""];

  const previewsRef = useRef(previews);
  previewsRef.current = previews;
  useEffect(() => {
    let active = true;
    for (const file of generated) {
      if (previewsRef.current[previewKey(file)] !== undefined) continue;
      void getProjectClient()
        .getAssetBlob(projectId, file.assetId as AssetId)
        .then((base64) => {
          if (!active) return;
          const preview = file.name.endsWith(".png")
            ? `data:image/png;base64,${base64}`
            : new TextDecoder().decode(dataUrlToBytes(`data:application/json;base64,${base64}`));
          setPreviews((current) => ({ ...current, [previewKey(file)]: preview }));
        })
        .catch(() => {
          // Deleted from the library since: the row stays, without a picture.
        });
    }
    return () => {
      active = false;
    };
  }, [generated, projectId]);

  useEffect(() => {
    if (copied === "") return;
    const timer = window.setTimeout(() => setCopied(""), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const chooseSource = useCallback(
    async (role: SourceRole) => {
      setError("");
      const app = getAssetApp();
      if (!app) {
        try {
          const selection = await selectWebImage();
          if (!selection) return;
          setSources((current) => ({ ...current, [role]: selection.input }));
          setSourcePreviews((current) => ({ ...current, [role]: selection.preview }));
          const asset = await getProjectClient().addAsset(projectId, {
            name: selection.input.name,
            mime: selection.input.mimeType,
            base64: selection.preview.split(",").at(-1) ?? "",
          });
          setSourceAssetIds((current) => ({ ...current, [role]: asset.id as AssetId }));
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not preview that image.");
        }
        return;
      }
      try {
        const selected = await app.SelectAssetImage(role);
        setSources((current) => ({ ...current, [role]: selected }));
        const encoded = await app.GetAssetInputPreview(selected.handle);
        setSourcePreviews((current) => ({
          ...current,
          [role]: `data:${selected.mimeType || "image/png"};base64,${encoded}`,
        }));
        const asset = await getProjectClient().addAsset(projectId, {
          name: selected.name,
          mime: selected.mimeType || "image/png",
          base64: encoded,
        });
        setSourceAssetIds((current) => ({ ...current, [role]: asset.id as AssetId }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not select an image.");
      }
    },
    [projectId],
  );

  const pickFromFolder = useCallback(
    async (role: SourceRole) => {
      setError("");
      try {
        const selection = await selectProjectImage(projectId, role);
        if (!selection) return;
        setSources((current) => ({ ...current, [role]: selection.input }));
        setSourcePreviews((current) => ({ ...current, [role]: selection.preview }));
        setSourceAssetIds((current) => ({ ...current, [role]: selection.assetId }));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not import that image.");
      }
    },
    [projectId],
  );

  const generate = useCallback(async () => {
    const app = getAssetApp();
    if (!app || !sources.icon) return;
    setBusy(true);
    setError("");
    setCopied("");

    const handles: Partial<Record<SourceRole, string>> = {};
    if (app.StageProjectAsset) {
      try {
        for (const role of ["icon", "darkIcon", "tintedIcon"] as const) {
          const id = sourceAssetIds[role];
          if (id) handles[role] = (await app.StageProjectAsset(projectId, id, role)).handle;
        }
      } catch {
        setError("Could not restore the selected source assets.");
        setBusy(false);
        return;
      }
    }

    const request: ExpoGenerateRequest = {
      icon: handles.icon ?? sources.icon.handle,
      darkIcon: handles.darkIcon ?? sources.darkIcon?.handle,
      tintedIcon: handles.tintedIcon ?? sources.tintedIcon?.handle,
      brandColor,
      splashBackground,
      imageWidth: Number(imageWidth),
      foregroundSize: Number(foregroundSize),
      splashLogoSize: Number(splashLogoSize),
      noMonochrome,
      writeConfig,
      outDir,
    };

    try {
      const job = await app.GenerateExpoAssets(request);
      try {
        // Kept in the project library, so the set is still here on the next visit.
        const generatedAt = new Date().toISOString();
        const files: ExpoGeneratedFile[] = [];
        for (const artifact of job.artifacts) {
          const asset = await getProjectClient().addAsset(projectId, {
            name: artifact.name,
            mime: fileMime(artifact.name),
            base64: await app.GetAssetArtifact(job.jobId, artifact.name),
            kind: "generated",
            origin: { tool: "expo" },
            replace: true,
            width: artifact.width,
            height: artifact.height,
          });
          files.push({
            name: artifact.name,
            assetId: asset.id,
            bytes: asset.bytes,
            width: artifact.width,
            height: artifact.height,
            generatedAt,
          });
        }
        if (job.configPath) {
          const config = new TextEncoder().encode(JSON.stringify(job.config, null, 2));
          const asset = await getProjectClient().addAsset(projectId, {
            name: CONFIG_FILE,
            mime: fileMime(CONFIG_FILE),
            base64: btoa(Array.from(config, (byte) => String.fromCharCode(byte)).join("")),
            kind: "generated",
            origin: { tool: "expo" },
            replace: true,
          });
          files.push({ name: CONFIG_FILE, assetId: asset.id, bytes: asset.bytes, generatedAt });
        }
        setGenerated(files);
        setAgentPrompt(job.agentPrompt);
      } finally {
        void app.DiscardAssetJob(job.jobId);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate Expo assets.");
    } finally {
      setBusy(false);
    }
  }, [
    brandColor,
    foregroundSize,
    imageWidth,
    noMonochrome,
    outDir,
    sources,
    splashBackground,
    splashLogoSize,
    writeConfig,
    sourceAssetIds,
    projectId,
  ]);

  const saveFile = useCallback(
    async (file: ExpoGeneratedFile) => {
      const base64 = await getProjectClient().getAssetBlob(projectId, file.assetId as AssetId);
      const dataUrl = `data:${fileMime(file.name)};base64,${base64}`;
      const saved = await saveProjectExport(projectId, "expo", file.name, dataUrl, "Asset saved");
      if (!saved) downloadBlob(new Blob([dataUrlToBytes(dataUrl) as BlobPart]), file.name);
    },
    [projectId],
  );

  const saveFiles = useCallback(
    async (files: ExpoGeneratedFile[]) => {
      try {
        for (const file of files) await saveFile(file);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save the asset.");
      }
    },
    [saveFile],
  );

  const copy = useCallback(async (text: string, label: string) => {
    if (await copyText(text)) setCopied(label);
    else setError("Clipboard access was blocked.");
  }, []);

  const resetDefaults = useCallback(() => {
    setBrandColor(EXPO_DOCUMENT_DEFAULTS.brandColor);
    setSplashBackground(EXPO_DOCUMENT_DEFAULTS.splashBackground);
    setImageWidth(EXPO_DOCUMENT_DEFAULTS.imageWidth);
    setForegroundSize(EXPO_DOCUMENT_DEFAULTS.foregroundSize);
    setSplashLogoSize(EXPO_DOCUMENT_DEFAULTS.splashLogoSize);
    setNoMonochrome(EXPO_DOCUMENT_DEFAULTS.noMonochrome);
    setWriteConfig(EXPO_DOCUMENT_DEFAULTS.writeConfig);
    setOutDir(EXPO_DOCUMENT_DEFAULTS.outDir);
    setSources({ icon: null, darkIcon: null, tintedIcon: null });
    setSourcePreviews({});
    setSourceAssetIds({});
    setGenerated([]);
    setAgentPrompt("");
    setPreviews({});
    setError("");
    updateExpoDocument({ ...EXPO_DOCUMENT_DEFAULTS, sourceAssetIds: {} });
  }, [updateExpoDocument]);

  return (
    <section className="expo-page">
      <ToolHeader
        icon={<PackageIcon name="device" size={17} />}
        title="Expo Assets"
        meta={native ? "native generator ready" : "browser preview"}
        actions={
          <>
            {generated.length > 0 ? (
              <ToolHeaderButton onClick={() => void saveFiles(generated)}>
                <FileArchive size={13} aria-hidden="true" />
                Save all
              </ToolHeaderButton>
            ) : null}
            <ToolHeaderButton onClick={resetDefaults} title="Reset all fields to defaults">
              <RotateCcw size={13} aria-hidden="true" />
              Reset
            </ToolHeaderButton>
            <ToolHeaderButton
              variant="primary"
              data-tour="generate"
              disabled={!native || busy || !sources.icon}
              onClick={() => void generate()}
            >
              {busy ? <LoaderCircle className="expo-spin" size={13} /> : <Download size={13} />}
              Generate
            </ToolHeaderButton>
          </>
        }
      />

      <div
        className={
          sourcePreviews.icon || generated.length > 0
            ? "expo-layout"
            : "expo-layout expo-layout-form-only"
        }
      >
        <div className="expo-column">
          <div className="expo-panel">
            <h2>Source artwork</h2>
            <div className="expo-sources">
              {SOURCES.map((source) => {
                const selected = sources[source.role];
                return (
                  <div className="expo-source" key={source.role}>
                    <div className="expo-source-main">
                      {sourcePreviews[source.role] ? (
                        <span className="expo-source-preview">
                          <img src={sourcePreviews[source.role]} alt="" />
                        </span>
                      ) : (
                        <span className="expo-source-placeholder" aria-hidden="true">
                          <FolderOpen size={16} />
                        </span>
                      )}
                      <div className="expo-source-copy">
                        <strong>{source.label}</strong>
                        <span>
                          {selected
                            ? `${selected.name} · ${Math.round(selected.size / 1024)} KB`
                            : source.hint}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-tour={source.optional ? "optional-logos" : "change-source"}
                      onClick={() => void chooseSource(source.role)}
                    >
                      {selected ? <Check size={14} /> : <FolderOpen size={14} />}
                      {sourceActionLabel(Boolean(selected), source.optional)}
                    </button>
                    <button
                      type="button"
                      title="Choose from your project's saved assets or folders"
                      aria-label={`Choose ${source.label} from your project`}
                      onClick={() => void pickFromFolder(source.role)}
                    >
                      <FolderOpen size={14} />
                      Project
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="expo-panel">
            <h2>Colors</h2>
            <div className="expo-field-grid">
              <ColorField label="Brand color" value={brandColor} onChange={setBrandColor} />
              <ColorField
                label="Splash background"
                value={splashBackground}
                onChange={setSplashBackground}
              />
            </div>
            <label className="expo-inline-field">
              <span>Output folder</span>
              <input value={outDir} onChange={(event) => setOutDir(event.target.value)} />
            </label>
          </div>

          <div className="expo-panel">
            <h2>Sizing</h2>
            <div className="expo-field-grid">
              <label>
                <span>Splash image width</span>
                <input
                  type="number"
                  min={1}
                  value={imageWidth}
                  onChange={(event) => setImageWidth(Number(event.target.value))}
                />
              </label>
              <label>
                <span>Adaptive foreground</span>
                <input
                  type="number"
                  min={1}
                  value={foregroundSize}
                  onChange={(event) => setForegroundSize(Number(event.target.value))}
                />
              </label>
              <label>
                <span>Splash logo size</span>
                <input
                  type="number"
                  min={1}
                  value={splashLogoSize}
                  onChange={(event) => setSplashLogoSize(Number(event.target.value))}
                />
              </label>
            </div>
            <div className="expo-options">
              <label>
                <Checkbox
                  checked={noMonochrome}
                  onChange={(event) => setNoMonochrome(event.target.checked)}
                />
                Skip monochrome icon
              </label>
              <label>
                <Checkbox
                  checked={writeConfig}
                  onChange={(event) => setWriteConfig(event.target.checked)}
                />
                Write config fragment
              </label>
            </div>
          </div>

          <div className="expo-panel">
            <h2>Output files</h2>
            <ul className="expo-output-list">
              {[
                ["icon.png", "1024×1024"],
                ["play-store-icon.png", "512×512"],
                ["adaptive-icon.png", "1024×1024"],
                ["android-icon-background.png", "1024×1024"],
                ...(noMonochrome ? [] : [["android-icon-monochrome.png", "1024×1024"]]),
                ["splash-icon.png", "1024×1024"],
                ["favicon.png", "48×48"],
                ["notification-icon.png", "96×96"],
                ...(writeConfig ? [["expo-assets.config.json", "config"]] : []),
              ].map(([name, size]) => (
                <li key={name}>
                  <span>{name}</span>
                  <span>{size}</span>
                </li>
              ))}
            </ul>
          </div>

          {error ? (
            <p className="expo-error">
              <TriangleAlert size={14} />
              {error}
            </p>
          ) : null}
        </div>

        <div className="expo-column">
          {sourcePreviews.icon ? (
            <div className="expo-panel expo-preview-panel">
              <h2>Preview</h2>
              <div className="expo-preview-grid">
                <article className="expo-preview-card">
                  <span className="expo-preview-label">Android launcher icon</span>
                  <div className="expo-icon-preview" style={{ backgroundColor: brandColor }}>
                    <img
                      src={trimmedIcon ?? sourcePreviews.icon}
                      alt="Android launcher icon preview"
                      style={{
                        width: `${launcherArtPercent(foregroundSize)}%`,
                        height: `${launcherArtPercent(foregroundSize)}%`,
                      }}
                    />
                    <span className="expo-icon-safe-zone" aria-hidden="true" />
                  </div>
                  <span className="expo-preview-meta">
                    {foregroundSize}px art · dashed circle is the safe zone · {brandColor}
                  </span>
                </article>
                <article className="expo-preview-card">
                  <span className="expo-preview-label">Splash screen</span>
                  <div className="expo-phone-preview" style={{ backgroundColor: splashBackground }}>
                    <span className="expo-phone-notch" aria-hidden="true" />
                    <img
                      src={sourcePreviews.icon}
                      alt="Splash screen preview"
                      style={{ width: splashPreviewSize(splashLogoSize) }}
                    />
                  </div>
                  <span className="expo-preview-meta">
                    {splashBackground} · {splashLogoSize}px logo
                  </span>
                </article>
              </div>
            </div>
          ) : null}

          {generated.length > 0 ? (
            <div className="expo-panel expo-results">
              <div className="expo-results-head">
                <h2>Generated assets</h2>
                <button type="button" onClick={() => void saveFiles(generated)}>
                  <FileArchive size={14} />
                  Save all
                </button>
              </div>
              <>
                <div className="expo-score">
                  <strong>{generated.length}</strong>
                  <span>files · {configText ? "config ready" : "no config"}</span>
                </div>
                <div className="expo-asset-list">
                  {generated.map((artifact) => {
                    const galleryPosition = galleryItems.findIndex(
                      (item) => item.title === artifact.name,
                    );
                    const preview = previews[previewKey(artifact)];
                    return (
                      <article className="expo-asset-row" key={artifact.name}>
                        <button
                          type="button"
                          className="expo-asset-preview"
                          aria-label={`Preview ${artifact.name}`}
                          disabled={!preview?.startsWith("data:")}
                          onClick={() => {
                            setGalleryIndex(Math.max(0, galleryPosition));
                            setGalleryOpen(true);
                          }}
                        >
                          {preview?.startsWith("data:") ? (
                            <img src={preview} alt="" />
                          ) : (
                            <span>{artifact.name.split(".").at(-1)?.toUpperCase()}</span>
                          )}
                        </button>
                        <div className="expo-asset-meta">
                          <strong>{artifact.name}</strong>
                          <span>
                            {artifact.width ? `${artifact.width}×${artifact.height} · ` : ""}
                            {Math.round(artifact.bytes / 1024)} KB
                          </span>
                        </div>
                        <button
                          className="expo-asset-save"
                          type="button"
                          onClick={() => void saveFiles([artifact])}
                        >
                          <Download size={13} />
                          Save
                        </button>
                      </article>
                    );
                  })}
                </div>
                {agentPrompt ? (
                  <div className="expo-agent">
                    <div>
                      <h3>Agent handoff</h3>
                      <button type="button" onClick={() => void copy(agentPrompt, "prompt")}>
                        {copied === "prompt" ? "Copied" : "Copy prompt"}
                      </button>
                    </div>
                    <p>{agentPrompt}</p>
                  </div>
                ) : null}
                {configText ? (
                  <button
                    className="expo-copy-config"
                    type="button"
                    onClick={() => void copy(configText, "config")}
                  >
                    {copied === "config" ? "Config copied" : "Copy app.json config"}
                  </button>
                ) : null}
              </>
            </div>
          ) : null}
        </div>
      </div>
      {galleryOpen ? (
        <PreviewGalleryDialog
          items={galleryItems}
          index={galleryIndex}
          onIndexChange={setGalleryIndex}
          onClose={() => setGalleryOpen(false)}
        />
      ) : null}
    </section>
  );
}
