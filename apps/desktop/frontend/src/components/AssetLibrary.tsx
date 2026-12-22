import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  BookmarkPlus,
  ChevronDown,
  Copy,
  Ellipsis,
  FolderOpen,
  ImagePlus,
  Trash2,
} from "lucide-react";

import { pickProjectFiles } from "../lib/project-files";
import { useProjectAssets } from "../lib/projects/assets";
import { saveTemplate } from "../lib/templates/client";
import { getProjectClient } from "../lib/projects/client";
import { useProject } from "../lib/projects/context";
import type { AssetId, AssetRecord, ToolId } from "../lib/projects/types";
import { TOOL_IDS } from "../lib/projects/types";
import { decodeBase64Text, formatPreviewText, isTextAsset } from "../lib/text-preview";
import { PreviewGalleryDialog, type PreviewGalleryItem } from "./PreviewGalleryDialog";
import { TextPreviewDialog } from "./TextPreviewDialog";
import { ToolHeaderButton } from "./ToolHeader";
import { Checkbox } from "./ui/checkbox";

const TOOL_LABELS: Record<string, string> = {
  brand: "Brand Assets",
  expo: "Expo Assets",
  studio: "Screenshot Studio",
  "web-store": "Web Store Shots",
  compose: "Icon Compose",
  sound: "Cabra Sound",
  inspect: "Social Inspect",
  ai: "AI Generate",
  source: "Source artwork",
};

export function AssetLibrary() {
  const { assets, add, remove, removeMany, move, preview } = useProjectAssets();
  const { projectId } = useProject();
  const navigate = useNavigate();
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Record<string, { text: string; truncated: boolean }>>({});
  const [textViewerId, setTextViewerId] = useState<AssetId | null>(null);
  const [owners, setOwners] = useState<Partial<Record<AssetId, ToolId>>>({});
  const [sources, setSources] = useState<Partial<Record<AssetId, AssetId>>>({});
  const [selected, setSelected] = useState<AssetId[]>([]);
  const [error, setError] = useState("");
  const [galleryTool, setGalleryTool] = useState<string | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cardMenuId, setCardMenuId] = useState<AssetId | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!actionsOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (actionsRef.current?.contains(event.target as Node)) return;
      setActionsOpen(false);
      setConfirmDelete(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setActionsOpen(false);
      setConfirmDelete(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [actionsOpen]);

  useEffect(() => {
    if (!cardMenuId) return;
    function handlePointerDown(event: PointerEvent) {
      if ((event.target as HTMLElement).closest(".project-assets-card-controls")) return;
      setCardMenuId(null);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setCardMenuId(null);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
    };
  }, [cardMenuId]);

  useEffect(() => {
    let active = true;
    const client = getProjectClient();
    void Promise.all(
      TOOL_IDS.map(async (tool) => {
        try {
          const document = await client.getDocument<{
            outputAssetIds?: string[];
            assetIds?: string[];
            sourceAssetId?: string;
            sourceAssetIds?: Record<string, string>;
          }>(projectId, tool);
          const data = document?.data;
          const sourcesForTool =
            data?.sourceAssetId ??
            data?.sourceAssetIds?.icon ??
            Object.values(data?.sourceAssetIds ?? {})[0] ??
            "";
          return {
            tool,
            ids: data?.outputAssetIds ?? data?.assetIds ?? [],
            source: sourcesForTool,
          };
        } catch {
          return { tool, ids: [] as string[], source: "" };
        }
      }),
    ).then((documents) => {
      if (!active) return;
      const ownerMap: Partial<Record<AssetId, ToolId>> = {};
      const sourceMap: Partial<Record<AssetId, AssetId>> = {};
      for (const { tool, ids, source } of documents) {
        for (const id of ids) {
          ownerMap[id as AssetId] = tool;
          if (source) sourceMap[id as AssetId] = source as AssetId;
        }
      }
      setOwners(ownerMap);
      setSources(sourceMap);
    });
    return () => {
      active = false;
    };
  }, [assets, projectId]);

  useEffect(() => {
    let active = true;
    const next: Record<string, string> = {};
    const nextTexts: Record<string, { text: string; truncated: boolean }> = {};
    void Promise.all(
      assets.map(async (asset) => {
        const isImage = asset.mime.startsWith("image/");
        const isText = !isImage && isTextAsset(asset);
        if (!isImage && !isText) return;
        try {
          const dataUrl = await preview(asset);
          if (isImage) {
            next[asset.id] = dataUrl;
          } else {
            const decoded = decodeBase64Text(dataUrl.slice(dataUrl.indexOf(",") + 1));
            nextTexts[asset.id] = { ...decoded, text: formatPreviewText(asset, decoded.text) };
          }
        } catch {
          // A missing blob simply has no thumbnail.
        }
      }),
    ).then(() => {
      if (!active) return;
      setThumbs(next);
      setTexts(nextTexts);
    });
    return () => {
      active = false;
    };
  }, [assets, preview]);

  const assetById = useMemo(() => new Map(assets.map((asset) => [asset.id, asset])), [assets]);

  const groups = useMemo(() => {
    const result = new Map<string, AssetRecord[]>();
    for (const asset of assets) {
      const tool = asset.origin?.tool ?? owners[asset.id] ?? "source";
      if (!result.has(tool)) result.set(tool, []);
      result.get(tool)!.push(asset);
    }
    return [...result.entries()].sort(([left], [right]) => {
      if (left === "source") return 1;
      if (right === "source") return -1;
      return left.localeCompare(right);
    });
  }, [assets, owners]);

  const galleryAssets = galleryTool
    ? (groups.find(([tool]) => tool === galleryTool)?.[1] ?? [])
    : [];
  const galleryShown = galleryAssets.filter((asset) => thumbs[asset.id]);
  const galleryItems: PreviewGalleryItem[] = galleryShown.map((asset) => ({
    title: asset.name,
    src: thumbs[asset.id],
  }));

  const deleteFromGallery = async (index: number) => {
    const asset = galleryShown[index];
    if (!asset) return;
    await remove(asset.id);
    setSelected((current) => current.filter((id) => id !== asset.id));
    if (galleryShown.length <= 1) {
      setGalleryTool(null);
      return;
    }
    // Stay on the same slot so the next image slides in; step back from the end.
    setGalleryIndex(Math.min(index, galleryShown.length - 2));
  };

  const toggle = (id: AssetId) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  /** Select every asset in a group, or clear the group when it is all selected already. */
  const toggleGroup = (ids: AssetId[]) => {
    setSelected((current) => {
      const allSelected = ids.every((id) => current.includes(id));
      if (allSelected) return current.filter((id) => !ids.includes(id));
      return [...current, ...ids.filter((id) => !current.includes(id))];
    });
  };

  const closeActions = () => {
    setActionsOpen(false);
    setConfirmDelete(false);
  };

  const copyAssets = async (ids: AssetId[]) => {
    if (ids.length === 0) return;
    try {
      await move(ids, projectId, "copy");
      setSelected((current) => current.filter((id) => !ids.includes(id)));
      setError("");
      closeActions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy those assets.");
    }
  };

  const saveAsTemplate = async (ids: AssetId[]) => {
    if (ids.length !== 1) {
      setError("Select one asset to save as a global template.");
      return;
    }
    const asset = assets.find((item) => item.id === ids[0]);
    if (!asset) return;
    try {
      const base64 = await getProjectClient().getAssetBlob(projectId, asset.id);
      await saveTemplate({
        tool: "asset",
        name: asset.name,
        description: `${asset.mime} · ${asset.bytes} bytes`,
        data: { asset, base64 },
      });
      setError("");
      closeActions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save that asset as a template.");
    }
  };

  const runDelete = async () => {
    if (selected.length === 0) return;
    try {
      await removeMany(selected);
      setSelected([]);
      setError("");
      closeActions();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete those assets.");
    }
  };

  const galleryToolId = galleryTool && galleryTool !== "source" ? (galleryTool as ToolId) : null;

  return (
    <section className="project-assets">
      <div className="project-assets-head">
        <h2>Project assets</h2>
        <div className="project-assets-tools">
          <div className="project-assets-actions" ref={actionsRef}>
            <ToolHeaderButton
              aria-label="Asset actions"
              aria-expanded={actionsOpen}
              aria-haspopup="menu"
              disabled={selected.length === 0}
              onClick={() => {
                setConfirmDelete(false);
                setActionsOpen((open) => !open);
              }}
            >
              Actions
              <span className="project-assets-selected-count">{selected.length}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </ToolHeaderButton>
            {actionsOpen ? (
              <div
                className={`project-assets-actions-menu${confirmDelete ? " project-assets-actions-menu-confirm" : ""}`}
                role={confirmDelete ? "alertdialog" : "menu"}
                aria-labelledby={confirmDelete ? "project-assets-confirm-title" : undefined}
              >
                {confirmDelete ? (
                  <>
                    <p id="project-assets-confirm-title" className="project-assets-actions-confirm">
                      <Trash2 size={14} aria-hidden="true" />
                      Delete {selected.length} {selected.length === 1 ? "asset" : "assets"}?
                    </p>
                    <p className="project-assets-actions-confirm-note">
                      The {selected.length === 1 ? "file is" : "files are"} removed from this
                      project&apos;s library folder. This can&apos;t be undone.
                    </p>
                    <div className="project-assets-actions-row">
                      <button
                        type="button"
                        className="project-assets-confirm-cancel"
                        autoFocus
                        onClick={() => setConfirmDelete(false)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="project-assets-confirm-delete"
                        onClick={() => void runDelete()}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button type="button" role="menuitem" onClick={() => void copyAssets(selected)}>
                      <Copy size={12} aria-hidden="true" />
                      Copy
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void saveAsTemplate(selected)}
                    >
                      <BookmarkPlus size={12} aria-hidden="true" />
                      Save as global template
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="project-assets-actions-danger"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      Delete
                    </button>
                  </>
                )}
              </div>
            ) : null}
          </div>
          <ToolHeaderButton
            onClick={() => {
              void pickProjectFiles({
                title: "Add assets from a folder",
                multiple: true,
                includeProjectAssets: false,
              })
                .then(async (files) => {
                  for (const file of files ?? []) await add(file);
                })
                .catch((cause: unknown) => setError(String(cause)));
            }}
          >
            <FolderOpen size={13} />
            From folder
          </ToolHeaderButton>
          <ToolHeaderButton variant="primary" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={13} />
            Add asset
          </ToolHeaderButton>
          <input
            ref={fileRef}
            hidden
            type="file"
            accept="image/*,.svg"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void add(file).catch((cause: unknown) => setError(String(cause)));
              event.currentTarget.value = "";
            }}
          />
        </div>
      </div>

      <p className="project-assets-hint">
        These files are shared by every tool in this project. Select assets to copy or delete them
        with Actions, or add a new file to import it here.
      </p>

      {error ? <p className="project-assets-error">{error}</p> : null}

      {assets.length === 0 ? (
        <p className="project-assets-empty">
          No assets yet. Add an image to share it across tools.
        </p>
      ) : (
        groups.map(([tool, groupAssets]) => {
          const groupIds = groupAssets.map((asset) => asset.id);
          const selectedInGroup = groupIds.filter((id) => selected.includes(id)).length;
          const allSelected = selectedInGroup === groupIds.length;
          const label = TOOL_LABELS[tool] ?? tool;
          return (
            <section className="project-assets-group" key={tool}>
              <div className="project-assets-group-head">
                <label
                  className="project-assets-group-select"
                  title={allSelected ? `Deselect all ${label}` : `Select all ${label}`}
                >
                  <Checkbox
                    aria-label={allSelected ? `Deselect all ${label}` : `Select all ${label}`}
                    checked={allSelected}
                    ref={(input: HTMLInputElement | null) => {
                      if (input) input.indeterminate = selectedInGroup > 0 && !allSelected;
                    }}
                    onChange={() => toggleGroup(groupIds)}
                  />
                  <h3>{label}</h3>
                </label>
                <span className="project-assets-group-count">
                  {selectedInGroup > 0
                    ? `${selectedInGroup} of ${groupIds.length}`
                    : groupIds.length}
                </span>
              </div>
              <div className="project-assets-grid">
                {groupAssets.map((asset) => {
                  const previewable = groupAssets.filter((item) => thumbs[item.id]);
                  const position = previewable.findIndex((item) => item.id === asset.id);
                  const textPreview = texts[asset.id];
                  let previewContent = <span>{asset.mime.split("/").at(-1)?.slice(0, 4)}</span>;
                  if (thumbs[asset.id]) {
                    previewContent = <img src={thumbs[asset.id]} alt="" />;
                  } else if (textPreview) {
                    previewContent = (
                      <pre aria-hidden="true">{textPreview.text.slice(0, 1200)}</pre>
                    );
                  }
                  const sourceId = asset.origin?.derivedFrom ?? sources[asset.id];
                  const source = sourceId ? assetById.get(sourceId as AssetId) : undefined;
                  return (
                    <article
                      className={`project-assets-card${selected.includes(asset.id) ? " project-assets-card-selected" : ""}`}
                      key={asset.id}
                    >
                      <div className="project-assets-preview-wrap">
                        <button
                          type="button"
                          className={`project-assets-preview${textPreview ? " project-assets-preview-text" : ""}`}
                          aria-label={`Preview ${asset.name}`}
                          disabled={position < 0 && !textPreview}
                          onClick={() => {
                            if (textPreview) {
                              setTextViewerId(asset.id);
                              return;
                            }
                            setGalleryTool(tool);
                            setGalleryIndex(Math.max(0, position));
                          }}
                        >
                          {previewContent}
                        </button>
                        <div className="project-assets-card-controls">
                          <button
                            type="button"
                            aria-label={`Controls for ${asset.name}`}
                            aria-expanded={cardMenuId === asset.id}
                            onClick={() =>
                              setCardMenuId((current) => (current === asset.id ? null : asset.id))
                            }
                          >
                            <Ellipsis size={14} aria-hidden="true" />
                          </button>
                          {cardMenuId === asset.id ? (
                            <div className="project-assets-card-menu" role="menu">
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  toggle(asset.id);
                                  setCardMenuId(null);
                                }}
                              >
                                {selected.includes(asset.id) ? "Deselect" : "Select"}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  void copyAssets([asset.id]);
                                  setCardMenuId(null);
                                }}
                              >
                                <Copy size={12} aria-hidden="true" />
                                Copy
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="project-assets-actions-danger"
                                onClick={() => {
                                  void remove(asset.id).catch((cause: unknown) =>
                                    setError(String(cause)),
                                  );
                                  setCardMenuId(null);
                                }}
                              >
                                <Trash2 size={12} aria-hidden="true" />
                                Delete
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                      <div className="project-assets-card-meta">
                        <Checkbox
                          aria-label={`Select ${asset.name}`}
                          checked={selected.includes(asset.id)}
                          onChange={() => toggle(asset.id)}
                        />
                        <div className="project-assets-card-info">
                          <strong title={asset.name}>{asset.name}</strong>
                          <span>{Math.round(asset.bytes / 1024)} KB</span>
                          {sourceId ? (
                            <span
                              className={
                                source ? "project-assets-source" : "project-assets-source-missing"
                              }
                              title={source ? source.name : "Starting asset was deleted"}
                            >
                              {source ? `from ${source.name}` : "Source deleted"}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      {textViewerId && texts[textViewerId] ? (
        <TextPreviewDialog
          title={assetById.get(textViewerId)?.name ?? "Preview"}
          text={texts[textViewerId].text}
          truncated={texts[textViewerId].truncated}
          onClose={() => setTextViewerId(null)}
        />
      ) : null}

      {galleryTool ? (
        <PreviewGalleryDialog
          items={galleryItems}
          index={galleryIndex}
          onIndexChange={setGalleryIndex}
          onClose={() => setGalleryTool(null)}
          onDelete={deleteFromGallery}
          actionLabel={galleryToolId ? `Open in ${TOOL_LABELS[galleryToolId]}` : undefined}
          onAction={() => {
            if (galleryToolId) {
              void navigate({
                to: "/projects/$projectId/$tool",
                params: { projectId, tool: galleryToolId },
              });
            }
          }}
        />
      ) : null}
    </section>
  );
}
