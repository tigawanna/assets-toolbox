import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";

import { OgVisualEditor, renderOgLayers, type OgEditorDraft } from "../components/OgVisualEditor";
import { PackageIcon } from "../components/PackageIcon";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { saveProjectExport } from "../lib/exports";
import { getProjectClient } from "../lib/projects/client";
import { mergeDocumentDefaults, useProject, useProjectDocument } from "../lib/projects/context";
import type { AssetId } from "../lib/projects/types";
import { downloadBlob, dataUrlToBytes } from "../lib/files";
import { BRAND_DEFAULTS, type BrandDocumentData } from "../modules/brand-assets/document";

/** Wait for a pause in editing before drawing and storing the PNG. */
const RENDER_DELAY_MS = 700;
const CARD_FILE = "og-custom.png";

/**
 * The social card editor. The design lives in the Brand Assets document, and
 * its PNG is saved to Brand Assets by itself after each change, whether you
 * or an agent made it.
 */
export function OgImagesRoute() {
  const navigate = useNavigate();
  const { project, projectId } = useProject();
  const {
    data: saved,
    update,
    ready,
    revision,
  } = useProjectDocument<BrandDocumentData>("brand", BRAND_DEFAULTS, "og");
  // Older documents keep the settings under "form".
  const nested = (saved as unknown as { form?: Partial<BrandDocumentData> }).form;
  const brand = mergeDocumentDefaults(BRAND_DEFAULTS, nested, saved);
  const [mark, setMark] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);

  // Returning to this tab loads the document again. Keep the editor mounted
  // meanwhile, so its undo history survives.
  const opened = useRef(false);
  if (ready) opened.current = true;

  const sourceAssetId = brand.sourceAssetId;
  useEffect(() => {
    let active = true;
    setMark("");
    if (!sourceAssetId) return;
    void (async () => {
      const assets = await getProjectClient().listAssets(projectId);
      const asset = assets.find((item) => item.id === sourceAssetId);
      if (!asset) return;
      const base64 = await getProjectClient().getAssetBlob(projectId, sourceAssetId as AssetId);
      if (active) setMark(`data:${asset.mime};base64,${base64}`);
    })().catch(() => {
      // Without the mark, templates simply leave its place empty.
    });
    return () => {
      active = false;
    };
  }, [projectId, sourceAssetId]);

  const saveDraft = useCallback(
    (draft: OgEditorDraft) => {
      update((current) => ({
        ...current,
        ogDraft: { ...draft, version: crypto.randomUUID() },
        ogAssetId: "",
        ogEnabled: true,
      }));
    },
    [update],
  );

  // An empty ogAssetId means the current design has no PNG yet. Agents clear it
  // too (see setOGDraft in internal/app/mcp_tools.go). The version catches a
  // design that changed while the PNG of the one before was being saved.
  const draft = brand.ogDraft;
  const needsImage =
    ready &&
    draft !== null &&
    draft.layers.length > 0 &&
    (!brand.ogAssetId || brand.ogAssetVersion !== draft.version);
  useEffect(() => {
    if (!needsImage || !draft) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        const image = await renderOgLayers(draft.layers, draft.width, draft.height);
        if (!active || !image) return;
        const asset = await getProjectClient().addAsset(projectId, {
          name: CARD_FILE,
          mime: "image/png",
          base64: image.split(",").at(-1) ?? "",
          kind: "generated",
          origin: { tool: "brand" },
          replace: true,
          width: draft.width,
          height: draft.height,
        });
        if (!active) return;
        setSaveFailed(false);
        update((current) => ({
          ...current,
          ogAssetId: asset.id,
          ogAssetVersion: draft.version,
        }));
      })().catch(() => {
        if (active) setSaveFailed(true);
      });
    }, RENDER_DELAY_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft, needsImage, projectId, update]);

  const exportCard = useCallback(
    async (dataUrl: string) => {
      const stored = await saveProjectExport(projectId, "brand", "og.png", dataUrl, "Card saved");
      if (!stored) downloadBlob(new Blob([dataUrlToBytes(dataUrl) as BlobPart]), "og.png");
    },
    [projectId],
  );

  const openBrandAssets = () =>
    void navigate({ to: "/projects/$projectId/$tool", params: { projectId, tool: "brand" } });

  if (!opened.current) {
    return <ToolHeader icon={<PackageIcon name="card" size={17} />} title="OG Images" meta="" />;
  }

  let status = "Automatic layout";
  if (saveFailed) status = "Could not save to Brand Assets";
  else if (needsImage) status = "Saving…";
  else if (draft && draft.layers.length > 0) status = "Saved to Brand Assets";

  const title = brand.ogTitle || (brand.initialized ? "" : (project?.name ?? ""));
  const text = (field: "ogTitle" | "ogDescription" | "ogSiteLabel") => ({
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      update((current) => ({ ...current, [field]: value }));
    },
  });
  const size = (field: "ogWidth" | "ogHeight") => ({
    type: "number",
    min: 200,
    max: 4096,
    // Uncontrolled, so a half-typed size does not resize the card.
    defaultValue: brand[field],
    onBlur: (event: { target: { value: string } }) => {
      const value = Math.min(4096, Math.max(200, Math.round(Number(event.target.value) || 0)));
      update((current) => ({ ...current, [field]: value }));
    },
  });

  return (
    <OgVisualEditor
      title={title}
      description={brand.ogDescription}
      siteLabel={brand.ogSiteLabel}
      imageUrl={mark || undefined}
      width={Number(brand.ogWidth)}
      height={Number(brand.ogHeight)}
      draft={draft}
      revision={revision}
      onDraftChange={saveDraft}
      onExport={(design) => void exportCard(design.dataUrl)}
      status={status}
      actions={
        <ToolHeaderButton onClick={openBrandAssets} title="Use this card in the brand kit">
          <PackageIcon name="swatchbook" size={13} />
          Brand Assets
        </ToolHeaderButton>
      }
      details={
        <>
          <label className="og-editor-field-stack">
            <span>Title</span>
            <input type="text" value={title} {...text("ogTitle")} />
          </label>
          <label className="og-editor-field-stack">
            <span>Description</span>
            <textarea value={brand.ogDescription} {...text("ogDescription")} />
          </label>
          <label className="og-editor-field-stack">
            <span>Site label</span>
            <input type="text" value={brand.ogSiteLabel} {...text("ogSiteLabel")} />
          </label>
          <div className="og-details-row">
            <label className="og-editor-field-stack">
              <span>Width</span>
              <input key={brand.ogWidth} {...size("ogWidth")} />
            </label>
            <label className="og-editor-field-stack">
              <span>Height</span>
              <input key={brand.ogHeight} {...size("ogHeight")} />
            </label>
          </div>
        </>
      }
    />
  );
}
