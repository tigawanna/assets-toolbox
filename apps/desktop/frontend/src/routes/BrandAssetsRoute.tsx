import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  Download,
  FileArchive,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import { defaultIconSizes } from "@assets/brand-assets/types";

import { AssetPreviewDialog } from "../components/AssetPreviewDialog";
import { ColorField } from "../components/ColorField";
import { createOgLayers } from "../components/og-editor/templates";
import type { OgDesignResult } from "../components/og-editor/types";
import { renderOgLayers } from "../components/og-editor/render";
import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { Checkbox } from "../components/ui/checkbox";
import { Select } from "../components/ui/select";
import { selectProjectImage, selectWebImage } from "../lib/asset-input";
import { bytesDataUrl, getExportApp, saveProjectExport } from "../lib/exports";
import { notifySaved } from "../lib/toast";
import { getProjectClient } from "../lib/projects/client";
import { mergeDocumentDefaults, useProject, useProjectDocument } from "../lib/projects/context";
import type { AssetId, ProjectId } from "../lib/projects/types";
import {
  getAssetApp,
  hasAssetGeneration,
  type AssetInput,
  type BrandGenerateRequest,
} from "../lib/asset-generation";
import { dataUrlToBytes, downloadBlob } from "../lib/files";
import {
  BRAND_ASSET_GROUPS,
  BRAND_GROUP_LABELS,
  BRAND_INSTRUCTIONS_FILE,
  brandAssetGroup,
  brandAssetMime,
  buildBrandAgentPrompt,
  buildBrandInstructions,
  mergeGeneratedFiles,
  sortGeneratedFiles,
  type BrandAssetGroup,
  type BrandGeneratedFile,
} from "../modules/brand-assets/generated-set";
import { BRAND_DEFAULTS, type BrandDocumentData } from "../modules/brand-assets/document";
import { syncBrandInstructions } from "../modules/brand-assets/instructions";
import "./../modules/brand-assets/brand-assets.css";

/** Agents regenerate files in place, so the asset id alone can point at an old preview. */
function previewKey(file: BrandGeneratedFile): string {
  return `${file.assetId}@${file.generatedAt}`;
}

/** A preview for one generated file: a data URL for images, text otherwise. */
function filePreview(name: string, base64: string): string {
  const mime = brandAssetMime(name);
  if (mime.startsWith("image/")) return `data:${mime};base64,${base64}`;
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
}

async function removeLibraryAsset(projectId: ProjectId, assetId: string): Promise<void> {
  try {
    await getProjectClient().deleteAsset(projectId, assetId as AssetId);
  } catch {
    // Already deleted from the Projects tab: nothing left to remove.
  }
}

const ICON_SUMMARY = Object.entries({
  ...defaultIconSizes.transparent,
  ...Object.fromEntries(
    Object.entries(defaultIconSizes.plated).map(([name, [size]]) => [name, size]),
  ),
})
  .map(([name, size]) => `${name.replace(".png", "")} · ${size}px`)
  .join("  ·  ");

export function BrandAssetsRoute() {
  const { project, projectId } = useProject();
  const navigate = useNavigate();
  const [icon, setIcon] = useState<AssetInput | null>(null);
  const [sourceAssetId, setSourceAssetId] = useState<AssetId | null>(null);
  const [plate, setPlate] = useState("#0f100f");
  const [copySvg, setCopySvg] = useState(false);
  const [ogEnabled, setOgEnabled] = useState(true);
  const [ogTitle, setOgTitle] = useState("");
  const [ogDescription, setOgDescription] = useState("");
  const [ogSiteLabel, setOgSiteLabel] = useState("");
  const [ogDesign, setOgDesign] = useState<OgDesignResult | null>(null);
  const [ogAssetId, setOgAssetId] = useState<string>("");
  const [ogPreview, setOgPreview] = useState("");
  const [ogWidth, setOgWidth] = useState(1200);
  const [ogHeight, setOgHeight] = useState(630);
  const [manifestEnabled, setManifestEnabled] = useState(true);
  const [name, setName] = useState("App");
  const [shortName, setShortName] = useState("");
  const [themeColor, setThemeColor] = useState("#0f100f");
  const [backgroundColor, setBackgroundColor] = useState("#0f100f");
  const [startUrl, setStartUrl] = useState("/");
  const [display, setDisplay] = useState("standalone");
  const [outDir, setOutDir] = useState("out");
  const [generated, setGenerated] = useState<BrandGeneratedFile[]>([]);
  /** Previews keyed by previewKey(). */
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [sourcePreview, setSourcePreview] = useState("");
  const [expanded, setExpanded] = useState<{ title: string; src: string } | null>(null);
  const [busy, setBusy] = useState<"all" | BrandAssetGroup | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const {
    data: brandDocument,
    update: updateBrandDocument,
    ready: brandReady,
    revision: brandRevision,
  } = useProjectDocument<BrandDocumentData>("brand", BRAND_DEFAULTS);
  /** The document revision the fields below were last copied from; 0 before loading. */
  const [hydrated, setHydrated] = useState(0);

  useEffect(() => {
    if (!brandReady || hydrated === brandRevision) return;
    setHydrated(brandRevision);
    const nested = (brandDocument as unknown as { form?: Partial<BrandDocumentData> }).form;
    const form = mergeDocumentDefaults(BRAND_DEFAULTS, nested, brandDocument);
    setPlate(form.plate);
    setCopySvg(form.copySvg);
    setOgEnabled(form.ogEnabled);
    setOgTitle(form.ogTitle);
    setOgDescription(form.ogDescription);
    setOgSiteLabel(form.ogSiteLabel);
    setOgWidth(form.ogWidth);
    setOgHeight(form.ogHeight);
    setManifestEnabled(form.manifestEnabled);
    setName(form.name);
    setShortName(form.shortName);
    setThemeColor(form.themeColor);
    setBackgroundColor(form.backgroundColor);
    setStartUrl(form.startUrl);
    setDisplay(form.display);
    setOutDir(form.outDir);

    // Generated files stay on the board until removed, regenerated or reset.
    // Drop any that were deleted from the Projects tab since the last visit and
    // pick up each file's current location in the project.
    const savedGenerated = Array.isArray(form.generated) ? form.generated : [];
    setGenerated(savedGenerated);
    if (savedGenerated.length > 0) {
      void getProjectClient()
        .listAssets(projectId)
        .then((list) => {
          const live = new Map(list.map((asset) => [asset.id as string, asset]));
          const next = savedGenerated
            .filter((file) => live.has(file.assetId))
            .map((file) => ({ ...file, path: live.get(file.assetId)?.path ?? file.path }));
          setGenerated(next);
          // Projects generated before the notes existed get the README on visit.
          void syncBrandInstructions(projectId, next, {
            folderBacked: Boolean(project?.path),
          });
        })
        .catch(() => {
          // Keep the saved list; previews simply fail for missing files.
        });
    }

    const savedOG = form.ogAssetId || brandDocument.ogAssetId;
    setOgAssetId(savedOG ?? "");
    if (savedOG) {
      void getProjectClient()
        .getAssetBlob(projectId, savedOG as AssetId)
        .then((base64) =>
          setOgDesign({
            dataUrl: `data:image/png;base64,${base64}`,
            width: form.ogWidth,
            height: form.ogHeight,
          }),
        )
        .catch(() => setOgDesign(null));
    } else {
      setOgDesign(null);
    }

    const savedSource = form.sourceAssetId || brandDocument.sourceAssetId;
    setSourceAssetId(savedSource ? (savedSource as AssetId) : null);
    if (savedSource) {
      void getProjectClient()
        .listAssets(projectId)
        .then(async (list) => {
          const asset = list.find((item) => item.id === savedSource);
          if (!asset) return;
          const base64 = await getProjectClient().getAssetBlob(projectId, asset.id);
          setSourcePreview(`data:${asset.mime};base64,${base64}`);
          setIcon({
            handle: `project:${asset.id}`,
            name: asset.name,
            size: asset.bytes,
            mimeType: asset.mime,
          });
        })
        .catch(() => {
          // A deleted source simply leaves the picker empty.
        });
    } else {
      setSourcePreview("");
      setIcon(null);
    }
    if (!brandDocument.initialized && !nested && project?.name) {
      setOgTitle(project.name);
      setName(project.name);
    }
  }, [brandDocument, brandReady, brandRevision, hydrated, project?.name, project?.path, projectId]);

  useEffect(() => {
    // While a newer document waits to be copied in, these fields are out of date.
    if (!hydrated || hydrated !== brandRevision) return;
    updateBrandDocument((current) => ({
      ...current,
      plate,
      copySvg,
      ogEnabled,
      ogTitle,
      ogDescription,
      ogSiteLabel,
      ogWidth,
      ogHeight,
      manifestEnabled,
      name,
      shortName,
      themeColor,
      backgroundColor,
      startUrl,
      display,
      outDir,
      ogAssetId: ogAssetId ?? "",
      sourceAssetId: sourceAssetId ?? "",
      generated,
      initialized: true,
    }));
  }, [
    hydrated,
    brandRevision,
    generated,
    backgroundColor,
    copySvg,
    display,
    manifestEnabled,
    name,
    ogDescription,
    ogEnabled,
    ogHeight,
    ogSiteLabel,
    ogTitle,
    ogWidth,
    outDir,
    plate,
    shortName,
    startUrl,
    themeColor,
    updateBrandDocument,
    sourceAssetId,
    ogAssetId,
  ]);

  /** Render the social card in the webview: the saved draft, or the default layout. */
  const renderOgCard = useCallback(() => {
    const width = Number(ogWidth);
    const height = Number(ogHeight);
    const layers =
      brandDocument.ogDraft?.layers ??
      createOgLayers(
        {
          title: ogTitle,
          description: ogDescription,
          siteLabel: ogSiteLabel,
          imageUrl: sourcePreview || undefined,
        },
        width,
        height,
      );
    return renderOgLayers(layers, width, height);
  }, [
    brandDocument.ogDraft,
    ogDescription,
    ogHeight,
    ogSiteLabel,
    ogTitle,
    ogWidth,
    sourcePreview,
  ]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void renderOgCard()
        .then((dataUrl) => {
          if (active) setOgPreview(dataUrl);
        })
        .catch(() => {
          // A preview failure does not prevent editing or generating.
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [renderOgCard]);

  const native = hasAssetGeneration();

  const generatedRef = useRef(generated);
  generatedRef.current = generated;
  const previewsRef = useRef(previews);
  previewsRef.current = previews;

  // Load previews for kept files from the project library.
  useEffect(() => {
    const missing = generated.filter((file) => previewsRef.current[previewKey(file)] === undefined);
    if (missing.length === 0) return;
    let active = true;
    void Promise.all(
      missing.map(async (file) => {
        try {
          const base64 = await getProjectClient().getAssetBlob(projectId, file.assetId as AssetId);
          if (!active) return;
          setPreviews((current) => ({
            ...current,
            [previewKey(file)]: filePreview(file.name, base64),
          }));
        } catch {
          // Previews are best-effort; the file list still shows the entry.
        }
      }),
    );
    return () => {
      active = false;
    };
  }, [generated, projectId]);

  const agentPrompt = useMemo(
    () => buildBrandAgentPrompt(generated, { folderBacked: Boolean(project?.path) }),
    [generated, project?.path],
  );
  const instructions = useMemo(
    () => buildBrandInstructions(generated, { folderBacked: Boolean(project?.path) }),
    [generated, project?.path],
  );
  const manifestFile = generated.find((file) => file.group === "manifest");

  /** Keep the README beside the files in step with the kept set. */
  const writeInstructions = useCallback(
    (files: BrandGeneratedFile[]) => {
      void syncBrandInstructions(projectId, files, {
        folderBacked: Boolean(project?.path),
      });
    },
    [projectId, project?.path],
  );

  useEffect(() => {
    if (copied === "") return;
    const timer = window.setTimeout(() => setCopied(""), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const chooseIcon = useCallback(async () => {
    setError("");
    const app = getAssetApp();
    if (!app) {
      try {
        const selection = await selectWebImage();
        if (!selection) return;
        setIcon(selection.input);
        setSourcePreview(selection.preview);
        const asset = await getProjectClient().addAsset(projectId, {
          name: selection.input.name,
          mime: selection.input.mimeType,
          base64: selection.preview.split(",").at(-1) ?? "",
        });
        setSourceAssetId(asset.id);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not preview that image.");
      }
      return;
    }
    try {
      const selected = await app.SelectAssetImage("icon");
      setIcon(selected);
      const encoded = await app.GetAssetInputPreview(selected.handle);
      setSourcePreview(`data:${selected.mimeType || "image/png"};base64,${encoded}`);
      const asset = await getProjectClient().addAsset(projectId, {
        name: selected.name,
        mime: selected.mimeType || "image/png",
        base64: encoded,
      });
      setSourceAssetId(asset.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not select an icon.");
    }
  }, [projectId]);

  const pickFromFolder = useCallback(async () => {
    setError("");
    try {
      const selection = await selectProjectImage(projectId, "icon");
      if (!selection) return;
      setIcon(selection.input);
      setSourcePreview(selection.preview);
      setSourceAssetId(selection.assetId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import that image.");
    }
  }, [projectId]);

  /**
   * Generate the whole set ("all": icons plus every enabled section) or one
   * group. Only files of the regenerated groups are replaced; everything else
   * already on the board stays. Each file is stored in the project library so
   * the board can restore it on the next visit.
   */
  const generate = useCallback(
    async (scope: "all" | BrandAssetGroup) => {
      const app = getAssetApp();
      if (!app || !icon) return;
      const groups = new Set<BrandAssetGroup>(
        scope === "all"
          ? BRAND_ASSET_GROUPS.filter(
              (group) =>
                group === "icons" ||
                (group === "og" && ogEnabled) ||
                (group === "manifest" && manifestEnabled),
            )
          : [scope],
      );
      setBusy(scope);
      setError("");
      setCopied("");

      let iconHandle = icon.handle;
      if (sourceAssetId && app.StageProjectAsset) {
        try {
          const staged = await app.StageProjectAsset(projectId, sourceAssetId, "icon");
          iconHandle = staged.handle;
        } catch {
          setError("Could not restore the selected source asset.");
          setBusy(null);
          return;
        }
      }

      let ogImage: string | undefined;
      if (groups.has("og")) {
        try {
          ogImage = ogDesign?.dataUrl ?? (await renderOgCard());
        } catch {
          setError("Could not render the social card.");
          setBusy(null);
          return;
        }
      }

      const request: BrandGenerateRequest = {
        icon: iconHandle,
        plate,
        copySvg,
        ogEnabled: groups.has("og"),
        ogImage,
        ogTitle,
        ogDescription,
        ogSiteLabel,
        ogWidth: Number(ogWidth),
        ogHeight: Number(ogHeight),
        manifestEnabled: groups.has("manifest"),
        name,
        shortName,
        themeColor,
        backgroundColor,
        startUrl,
        display,
        outDir,
      };

      const kept = generatedRef.current;
      const removed = new Set<string>();
      const fresh: BrandGeneratedFile[] = [];
      const freshPreviews: Record<string, string> = {};
      let jobId = "";
      try {
        const job = await app.GenerateBrandAssets(request);
        jobId = job.jobId;
        const generatedAt = new Date().toISOString();
        for (const artifact of job.artifacts) {
          const group = brandAssetGroup(artifact.name);
          if (!groups.has(group)) continue;
          const base64 = await app.GetAssetArtifact(jobId, artifact.name);
          // Free the readable file name before storing its replacement, so the
          // library keeps favicon.ico instead of piling up favicon-1.ico.
          const previous = kept.find((file) => file.name === artifact.name);
          if (previous) {
            await removeLibraryAsset(projectId, previous.assetId);
            removed.add(previous.assetId);
          }
          const record = await getProjectClient().addAsset(projectId, {
            name: artifact.name,
            mime: brandAssetMime(artifact.name),
            base64,
            kind: "generated",
            origin: { tool: "brand" },
          });
          const isOg = group === "og";
          const stored: BrandGeneratedFile = {
            name: artifact.name,
            assetId: record.id,
            group,
            bytes: record.bytes,
            path: record.path,
            width: isOg ? artifact.width : undefined,
            height: isOg ? artifact.height : undefined,
            generatedAt,
          };
          fresh.push(stored);
          freshPreviews[previewKey(stored)] = filePreview(artifact.name, base64);
        }
        const { next, superseded } = mergeGeneratedFiles(kept, fresh, groups);
        for (const file of superseded) {
          if (!removed.has(file.assetId)) await removeLibraryAsset(projectId, file.assetId);
        }
        setPreviews((current) => ({ ...current, ...freshPreviews }));
        setGenerated(next);
        writeInstructions(next);
      } catch (cause) {
        // Keep whatever was stored before the failure so the board matches the library.
        if (fresh.length > 0 || removed.size > 0) {
          const freshNames = new Set(fresh.map((file) => file.name));
          setPreviews((current) => ({ ...current, ...freshPreviews }));
          const next = sortGeneratedFiles([
            ...kept.filter((file) => !removed.has(file.assetId) && !freshNames.has(file.name)),
            ...fresh,
          ]);
          setGenerated(next);
          writeInstructions(next);
        }
        setError(cause instanceof Error ? cause.message : "Could not generate brand assets.");
      } finally {
        if (jobId) void app.DiscardAssetJob(jobId);
        setBusy(null);
      }
    },
    [
      backgroundColor,
      copySvg,
      display,
      icon,
      manifestEnabled,
      name,
      ogDesign,
      renderOgCard,
      ogDescription,
      ogEnabled,
      ogHeight,
      ogSiteLabel,
      ogTitle,
      ogWidth,
      outDir,
      plate,
      shortName,
      startUrl,
      themeColor,
      sourceAssetId,
      projectId,
      writeInstructions,
    ],
  );

  const fileDataUrl = useCallback(
    async (file: BrandGeneratedFile) => {
      const base64 = await getProjectClient().getAssetBlob(projectId, file.assetId as AssetId);
      return `data:${brandAssetMime(file.name)};base64,${base64}`;
    },
    [projectId],
  );

  const saveOne = useCallback(
    async (file: BrandGeneratedFile) => {
      try {
        const dataUrl = await fileDataUrl(file);
        const saved = await saveProjectExport(
          projectId,
          "brand",
          file.name,
          dataUrl,
          "Asset saved",
        );
        if (!saved) downloadBlob(new Blob([dataUrlToBytes(dataUrl) as BlobPart]), file.name);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not save the asset.");
      }
    },
    [fileDataUrl, projectId],
  );

  const saveAll = useCallback(async () => {
    try {
      const notes = buildBrandInstructions(generatedRef.current, {
        folderBacked: Boolean(project?.path),
      });
      const files = await Promise.all(
        generatedRef.current.map(async (file) => ({
          name: file.name,
          data: dataUrlToBytes(await fileDataUrl(file)),
        })),
      );
      // Ship the placement notes with the files so an exported set explains itself.
      const entries = notes
        ? [{ name: BRAND_INSTRUCTIONS_FILE, data: new TextEncoder().encode(notes) }, ...files]
        : files;
      const exporter = getExportApp();
      if (exporter?.SaveProjectExport && projectId) {
        let lastPath = "";
        for (const entry of entries) {
          lastPath = await exporter.SaveProjectExport(
            projectId,
            "brand",
            entry.name,
            bytesDataUrl(brandAssetMime(entry.name), entry.data),
          );
        }
        if (lastPath) notifySaved(lastPath, "Brand assets saved");
        return;
      }
      for (const entry of entries) {
        downloadBlob(
          new Blob([entry.data as BlobPart], { type: brandAssetMime(entry.name) }),
          entry.name,
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the brand set.");
    }
  }, [fileDataUrl, project?.path, projectId]);

  const removeFile = useCallback(
    (file: BrandGeneratedFile) => {
      const next = generatedRef.current.filter((item) => item.assetId !== file.assetId);
      setGenerated(next);
      writeInstructions(next);
      void removeLibraryAsset(projectId, file.assetId);
    },
    [projectId, writeInstructions],
  );

  const copyText = useCallback(async (text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setError("Clipboard access was blocked.");
    }
  }, []);

  const openOgImages = useCallback(() => {
    void navigate({ to: "/projects/$projectId/$tool", params: { projectId, tool: "og" } });
  }, [navigate, projectId]);

  const downloadOgDesign = useCallback(() => {
    if (!ogDesign) return;
    const link = document.createElement("a");
    link.href = ogDesign.dataUrl;
    link.download = "og.png";
    document.body.append(link);
    link.click();
    link.remove();
  }, [ogDesign]);

  const resetDefaults = useCallback(() => {
    setPlate(BRAND_DEFAULTS.plate);
    setCopySvg(BRAND_DEFAULTS.copySvg);
    setOgEnabled(BRAND_DEFAULTS.ogEnabled);
    setOgTitle(BRAND_DEFAULTS.ogTitle);
    setOgDescription(BRAND_DEFAULTS.ogDescription);
    setOgSiteLabel(BRAND_DEFAULTS.ogSiteLabel);
    setOgWidth(BRAND_DEFAULTS.ogWidth);
    setOgHeight(BRAND_DEFAULTS.ogHeight);
    setManifestEnabled(BRAND_DEFAULTS.manifestEnabled);
    setName(BRAND_DEFAULTS.name);
    setShortName(BRAND_DEFAULTS.shortName);
    setThemeColor(BRAND_DEFAULTS.themeColor);
    setBackgroundColor(BRAND_DEFAULTS.backgroundColor);
    setStartUrl(BRAND_DEFAULTS.startUrl);
    setDisplay(BRAND_DEFAULTS.display);
    setOutDir(BRAND_DEFAULTS.outDir);
    setIcon(null);
    setSourceAssetId(null);
    setSourcePreview("");
    setOgDesign(null);
    setOgAssetId("");
    // Reset clears the board; the files themselves stay in the project library.
    setGenerated([]);
    setPreviews({});
    setError("");
    updateBrandDocument({
      ...BRAND_DEFAULTS,
      ogDraft: null,
      ogAssetId: "",
      sourceAssetId: "",
      generated: [],
      initialized: true,
    });
  }, [updateBrandDocument]);

  return (
    <section className="brand-page">
      <ToolHeader
        icon={<PackageIcon name="swatchbook" size={17} />}
        title="Brand Assets"
        meta={native ? "native generator ready" : "browser preview"}
        actions={
          <>
            {generated.length > 0 ? (
              <ToolHeaderButton onClick={() => void saveAll()}>
                <FileArchive size={13} aria-hidden="true" />
                Save all
              </ToolHeaderButton>
            ) : null}
            <ToolHeaderButton
              onClick={resetDefaults}
              title="Reset all fields and clear the generated files from this board (they stay in the project library)"
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset
            </ToolHeaderButton>
            <ToolHeaderButton
              variant="primary"
              data-tour="generate"
              title={
                generated.length > 0
                  ? "Regenerate icons and every enabled section"
                  : "Generate icons and every enabled section"
              }
              disabled={!native || busy !== null || !icon || (ogEnabled && !ogTitle)}
              onClick={() => void generate("all")}
            >
              {busy === "all" ? (
                <LoaderCircle className="brand-spin" size={13} />
              ) : (
                <Download size={13} />
              )}
              {generated.length > 0 ? "Regenerate all" : "Generate"}
            </ToolHeaderButton>
          </>
        }
      />

      <div
        className={generated.length > 0 ? "brand-layout" : "brand-layout brand-layout-form-only"}
      >
        <div className="brand-column">
          <div className="brand-card">
            <h2>Source mark</h2>
            <div className="brand-source">
              <div className="brand-source-main">
                {sourcePreview ? (
                  <button
                    type="button"
                    className="brand-source-preview"
                    aria-label={`Enlarge ${icon?.name ?? "source image"}`}
                    onClick={() =>
                      setExpanded({ title: icon?.name ?? "Source image", src: sourcePreview })
                    }
                  >
                    <img src={sourcePreview} alt="" />
                  </button>
                ) : (
                  <span className="brand-source-placeholder" aria-hidden="true">
                    <FolderOpen size={16} />
                  </span>
                )}
                <span>
                  {icon
                    ? `${icon.name} · ${Math.round(icon.size / 1024)} KB`
                    : "Transparent SVG or PNG"}
                </span>
              </div>
              <button type="button" data-tour="choose-source" onClick={() => void chooseIcon()}>
                {icon ? <Check size={14} /> : <FolderOpen size={14} />}
                {icon ? "Change" : "Choose"}
              </button>
              <button
                type="button"
                onClick={() => void pickFromFolder()}
                title="Choose from your project's saved assets or folders"
              >
                <FolderOpen size={14} />
                Project
              </button>
            </div>
            {sourcePreview ? (
              <div className="brand-mark-preview">
                <span className="brand-preview-label">Selected mark</span>
                <button
                  type="button"
                  className="brand-mark-preview-box"
                  aria-label={`Enlarge ${icon?.name ?? "source image"}`}
                  onClick={() =>
                    setExpanded({ title: icon?.name ?? "Source image", src: sourcePreview })
                  }
                >
                  <img src={sourcePreview} alt="Selected source mark" />
                </button>
                <span className="brand-preview-meta">
                  {icon?.name ?? "Source image"} · click to enlarge
                </span>
              </div>
            ) : null}
            <p className="brand-summary">{ICON_SUMMARY}</p>
          </div>

          <div className="brand-card">
            <h2>Icons and plate</h2>
            <ColorField label="Plate color" value={plate} onChange={setPlate} />
            <label className="brand-check">
              <Checkbox checked={copySvg} onChange={(event) => setCopySvg(event.target.checked)} />
              Copy source as favicon.svg
            </label>
            <label className="brand-field">
              <span>Output folder</span>
              <input value={outDir} onChange={(event) => setOutDir(event.target.value)} />
            </label>
          </div>

          <div className="brand-card">
            <div className="brand-section-head">
              <h2>Social card</h2>
              <label className="brand-switch">
                <Checkbox
                  checked={ogEnabled}
                  onChange={(event) => setOgEnabled(event.target.checked)}
                />
                Enable
              </label>
            </div>
            <fieldset disabled={!ogEnabled}>
              <label className="brand-field">
                <span>Title</span>
                <input value={ogTitle} onChange={(event) => setOgTitle(event.target.value)} />
              </label>
              <label className="brand-field">
                <span>Description</span>
                <input
                  value={ogDescription}
                  onChange={(event) => setOgDescription(event.target.value)}
                />
              </label>
              <label className="brand-field">
                <span>Site label</span>
                <input
                  value={ogSiteLabel}
                  onChange={(event) => setOgSiteLabel(event.target.value)}
                />
              </label>
              <div className="brand-field-row">
                <label className="brand-field">
                  <span>Width</span>
                  <input
                    type="number"
                    value={ogWidth}
                    onChange={(event) => setOgWidth(Number(event.target.value))}
                  />
                </label>
                <label className="brand-field">
                  <span>Height</span>
                  <input
                    type="number"
                    value={ogHeight}
                    onChange={(event) => setOgHeight(Number(event.target.value))}
                  />
                </label>
              </div>
              <div className="brand-custom-og">
                <div className="brand-og-actions">
                  <button type="button" data-tour="open-og-editor" onClick={openOgImages}>
                    Open visual editor
                  </button>
                  {ogDesign ? (
                    <button type="button" onClick={downloadOgDesign}>
                      Download PNG
                    </button>
                  ) : null}
                  {ogDesign || brandDocument.ogDraft ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOgDesign(null);
                        setOgAssetId("");
                        updateBrandDocument((current) => ({
                          ...current,
                          ogDraft: null,
                          ogAssetId: "",
                        }));
                      }}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="brand-og-preview"
                  onClick={openOgImages}
                  aria-label="Customize social card"
                >
                  {ogPreview ? (
                    <img src={ogPreview} alt="Social card preview" />
                  ) : (
                    <span className="brand-og-preview-placeholder">
                      Preparing social card preview…
                    </span>
                  )}
                  <span className="brand-og-preview-label">Click to customize</span>
                </button>
              </div>
            </fieldset>
          </div>

          <div className="brand-card">
            <div className="brand-section-head">
              <h2>Web manifest</h2>
              <label className="brand-switch">
                <Checkbox
                  checked={manifestEnabled}
                  onChange={(event) => setManifestEnabled(event.target.checked)}
                />
                Enable
              </label>
            </div>
            <fieldset disabled={!manifestEnabled}>
              <div className="brand-field-row">
                <label className="brand-field">
                  <span>Name</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <label className="brand-field">
                  <span>Short name</span>
                  <input value={shortName} onChange={(event) => setShortName(event.target.value)} />
                </label>
              </div>
              <div className="brand-field-row">
                <ColorField label="Theme" value={themeColor} onChange={setThemeColor} />
                <ColorField
                  label="Background"
                  value={backgroundColor}
                  onChange={setBackgroundColor}
                />
              </div>
              <div className="brand-field-row">
                <label className="brand-field">
                  <span>Start URL</span>
                  <input value={startUrl} onChange={(event) => setStartUrl(event.target.value)} />
                </label>
                <label className="brand-field">
                  <span>Display</span>
                  <Select
                    value={display}
                    data-tour="card-layout"
                    options={[
                      { value: "standalone", label: "standalone" },
                      { value: "fullscreen", label: "fullscreen" },
                      { value: "minimal-ui", label: "minimal-ui" },
                      { value: "browser", label: "browser" },
                    ]}
                    onChange={(event) => setDisplay(event.target.value)}
                  />
                </label>
              </div>
            </fieldset>
          </div>

          {error ? (
            <p className="brand-error">
              <TriangleAlert size={14} />
              {error}
            </p>
          ) : null}
        </div>

        {generated.length > 0 ? (
          <div className="brand-column">
            <div className="brand-card brand-results">
              <div className="brand-results-head">
                <h2>Generated assets</h2>
                <button type="button" onClick={() => void saveAll()}>
                  <FileArchive size={14} />
                  Save all
                </button>
              </div>
              <div className="brand-score">
                <strong>{generated.length}</strong>
                <span>files kept in this project · regenerate a section to replace only it</span>
              </div>
              {BRAND_ASSET_GROUPS.map((group) => {
                const files = generated.filter((file) => file.group === group);
                const enabled =
                  group === "icons" ||
                  (group === "og" && ogEnabled) ||
                  (group === "manifest" && manifestEnabled);
                if (files.length === 0 && !enabled) return null;
                const blocked =
                  !native || busy !== null || !icon || !enabled || (group === "og" && !ogTitle);
                return (
                  <section className="brand-group" key={group}>
                    <div className="brand-group-head">
                      <h3>{BRAND_GROUP_LABELS[group]}</h3>
                      <button
                        type="button"
                        disabled={blocked}
                        title={
                          enabled
                            ? `Regenerate only the ${BRAND_GROUP_LABELS[group].toLowerCase()} files`
                            : `Enable ${BRAND_GROUP_LABELS[group]} to regenerate it`
                        }
                        onClick={() => void generate(group)}
                      >
                        {busy === group ? (
                          <LoaderCircle className="brand-spin" size={13} />
                        ) : (
                          <RefreshCw size={13} />
                        )}
                        {files.length > 0 ? "Regenerate" : "Generate"}
                      </button>
                    </div>
                    {files.length === 0 ? (
                      <p className="brand-group-empty">Not generated yet.</p>
                    ) : (
                      <div className="brand-artifact-list">
                        {files.map((file) => {
                          const preview = previews[previewKey(file)];
                          return (
                            <article className="brand-artifact" key={file.assetId}>
                              {preview?.startsWith("data:") ? (
                                <button
                                  type="button"
                                  className="brand-artifact-preview"
                                  aria-label={`Enlarge ${file.name}`}
                                  onClick={() => setExpanded({ title: file.name, src: preview })}
                                >
                                  <img src={preview} alt="" />
                                </button>
                              ) : (
                                <div className="brand-artifact-preview">
                                  <span>{file.name.split(".").at(-1)?.toUpperCase()}</span>
                                </div>
                              )}
                              <div className="brand-artifact-meta">
                                <strong>{file.name}</strong>
                                <span>{Math.max(1, Math.round(file.bytes / 1024))} KB</span>
                              </div>
                              <button
                                className="brand-artifact-save"
                                type="button"
                                title="Save a copy into the project folder"
                                onClick={() => void saveOne(file)}
                              >
                                <Download size={13} />
                                Save
                              </button>
                              <button
                                className="brand-artifact-remove"
                                type="button"
                                title="Remove from this board and the project library"
                                aria-label={`Remove ${file.name}`}
                                onClick={() => removeFile(file)}
                              >
                                <X size={13} />
                              </button>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
              {manifestFile && previews[previewKey(manifestFile)] ? (
                <pre className="brand-config">{previews[previewKey(manifestFile)]}</pre>
              ) : null}
              {agentPrompt ? (
                <div className="brand-agent">
                  <div>
                    <h3>Agent handoff</h3>
                    <button type="button" onClick={() => void copyText(agentPrompt, "prompt")}>
                      {copied === "prompt" ? "Copied" : "Copy prompt"}
                    </button>
                  </div>
                  <p>{agentPrompt}</p>
                </div>
              ) : null}
              {instructions ? (
                <div className="brand-notes">
                  <div>
                    <h3>{BRAND_INSTRUCTIONS_FILE}</h3>
                    <button type="button" onClick={() => void copyText(instructions, "notes")}>
                      {copied === "notes" ? "Copied" : "Copy notes"}
                    </button>
                  </div>
                  <p>
                    Saved next to the files in the brand-assets folder. Point an agent at that
                    folder and it can follow these notes to place them in Next.js, TanStack Start, a
                    SPA or plain HTML. <code>Save all</code> includes it in the archive too.
                  </p>
                  <details>
                    <summary>Preview placement notes</summary>
                    <pre>{instructions}</pre>
                  </details>
                </div>
              ) : null}
              {manifestFile && previews[previewKey(manifestFile)] ? (
                <button
                  className="brand-copy-config"
                  type="button"
                  onClick={() => void copyText(previews[previewKey(manifestFile)], "config")}
                >
                  {copied === "config" ? "Manifest copied" : "Copy web manifest"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      <AssetPreviewDialog
        title={expanded?.title ?? ""}
        src={expanded?.src}
        onClose={() => setExpanded(null)}
      />
    </section>
  );
}
