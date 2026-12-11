import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, FileCode2, Folder, Image as ImageIcon, Library, X } from "lucide-react";

import type { FileEntry, FileRoot, PickedFile, PickFilesOptions } from "../../lib/project-files";
import { listFiles, listRoots, readFile } from "../../lib/project-files";
import { getActiveProjectId, getProjectClient } from "../../lib/projects/client";
import type { AssetRecord } from "../../lib/projects/types";
import {
  acceptsLibraryAsset,
  LIBRARY_ROOT_ID,
  libraryAssetSource,
  sortLibraryAssets,
} from "./project-file-picker-library";

import "./project-file-picker.css";

export function ProjectFilePicker({
  options,
  onCancel,
  onPick,
}: {
  options: PickFilesOptions;
  onCancel: () => void;
  onPick: (files: PickedFile[]) => void;
}) {
  const [roots, setRoots] = useState<FileRoot[]>([]);
  const [rootId, setRootId] = useState("");
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Assets saved in the open project come first: they are what most imports want.
  const [projectId] = useState(() =>
    options.includeProjectAssets === false ? null : getActiveProjectId(),
  );
  const [libraryAssets, setLibraryAssets] = useState<AssetRecord[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const inLibrary = rootId === LIBRARY_ROOT_ID;

  useEffect(() => {
    let current = true;
    void listRoots()
      .then((folders) => {
        if (!current) return;
        const list: FileRoot[] = projectId
          ? [
              { id: LIBRARY_ROOT_ID, label: "Project assets", path: "Saved in this project" },
              ...folders,
            ]
          : folders;
        setRoots(list);
        setRootId(
          (existing) =>
            existing ||
            list.find((root) => root.id === LIBRARY_ROOT_ID || root.id === "project")?.id ||
            list[0]?.id ||
            "",
        );
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load folders");
      });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!inLibrary || !projectId) return;
    let current = true;
    setBusy(true);
    setError("");
    const client = getProjectClient();
    void client
      .listAssets(projectId)
      .then(async (all) => {
        const assets = sortLibraryAssets(
          all.filter((asset) => acceptsLibraryAsset(asset, options.accept)),
        );
        if (!current) return;
        setLibraryAssets(assets);
        setBusy(false);
        // Thumbnails double as the import payload, so a pick needs no refetch.
        for (const asset of assets) {
          const base64 = await client.getAssetBlob(projectId, asset.id).catch(() => "");
          if (!current) return;
          if (base64) {
            setThumbs((existing) => ({
              ...existing,
              [asset.id]: `data:${asset.mime};base64,${base64}`,
            }));
          }
        }
      })
      .catch((cause: unknown) => {
        if (!current) return;
        setError(cause instanceof Error ? cause.message : "Could not load project assets");
        setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [inLibrary, projectId, options.accept]);

  useEffect(() => {
    if (!rootId || inLibrary) return;
    let current = true;
    setBusy(true);
    setError("");
    void listFiles(rootId, path)
      .then((result) => {
        if (!current) return;
        setEntries(result.entries);
      })
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not list files");
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [rootId, path, inLibrary]);

  const accepts = useMemo(() => {
    const accept = options.accept ?? "images";
    return (entry: FileEntry) =>
      entry.type === "dir" || (accept === "svg" ? entry.name.toLowerCase().endsWith(".svg") : true);
  }, [options.accept]);

  const visible = entries.filter(accepts);
  const chosen = inLibrary
    ? libraryAssets.filter((asset) => selected.has(asset.id))
    : visible.filter((entry) => selected.has(entry.path) && entry.type === "file");
  const multiple = options.multiple !== false;

  function toggle(key: string) {
    setSelected((currentSet) => {
      const next = new Set(currentSet);
      if (next.has(key)) next.delete(key);
      else {
        if (!multiple) next.clear();
        next.add(key);
      }
      return next;
    });
  }

  function openEntry(entry: FileEntry) {
    if (entry.type === "dir") {
      setSelected(new Set());
      setPath(entry.path);
      return;
    }
    toggle(entry.path);
  }

  const segments = path ? path.split("/") : [];

  async function importSelected() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      const files = inLibrary
        ? await Promise.all(libraryAssets.filter((asset) => selected.has(asset.id)).map(pickAsset))
        : await Promise.all(
            entries
              .filter((entry) => selected.has(entry.path) && entry.type === "file")
              .map((entry) => readFile(rootId, entry.path)),
          );
      onPick(files);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the selected files");
      setBusy(false);
    }
  }

  async function pickAsset(asset: AssetRecord): Promise<PickedFile> {
    let dataURL = thumbs[asset.id];
    if (!dataURL && projectId) {
      const base64 = await getProjectClient().getAssetBlob(projectId, asset.id);
      dataURL = `data:${asset.mime};base64,${base64}`;
    }
    if (!dataURL) throw new Error(`Could not read ${asset.name}`);
    return { name: asset.name, mime: asset.mime, dataURL };
  }

  return (
    <div className="pfp-backdrop" onMouseDown={onCancel}>
      <div
        aria-label={options.title ?? "Import from a folder"}
        className="pfp-dialog"
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="pfp-header">
          <strong>{options.title ?? "Import from a folder"}</strong>
          <button aria-label="Close" className="pfp-close" onClick={onCancel} title="Close">
            <X size={15} />
          </button>
        </div>

        <div className="pfp-roots">
          {roots.map((root) => (
            <button
              className={root.id === rootId ? "active" : ""}
              key={root.id}
              onClick={() => {
                setRootId(root.id);
                setPath("");
                setSelected(new Set());
              }}
              title={root.path}
            >
              <RootIcon id={root.id} />
              {root.label}
            </button>
          ))}
          {roots.length === 0 && !error && <span className="pfp-empty">No folders available</span>}
        </div>

        <div className="pfp-path" hidden={inLibrary}>
          <button
            disabled={!path}
            onClick={() => setPath(segments.slice(0, -1).join("/"))}
            title="Go up"
          >
            <ArrowLeft size={13} />
          </button>
          <span>{roots.find((root) => root.id === rootId)?.label ?? "Folder"}</span>
          {segments.map((segment, index) => (
            <span key={`${segment}-${index}`}>
              <span className="pfp-sep">/</span>
              <button onClick={() => setPath(segments.slice(0, index + 1).join("/"))}>
                {segment}
              </button>
            </span>
          ))}
        </div>

        <div className="pfp-list">
          {busy && <p className="pfp-empty">Loading…</p>}
          {!busy && inLibrary && libraryAssets.length === 0 && (
            <p className="pfp-empty">
              No saved {options.accept === "svg" ? "SVGs" : "images"} in this project yet. Pick one
              from a folder tab above.
            </p>
          )}
          {!busy &&
            inLibrary &&
            libraryAssets.map((asset) => (
              <button
                className={`pfp-entry pfp-asset${selected.has(asset.id) ? " selected" : ""}`}
                key={asset.id}
                onClick={() => toggle(asset.id)}
                title={asset.name}
              >
                <span className="pfp-thumb" aria-hidden="true">
                  {thumbs[asset.id] ? <img alt="" src={thumbs[asset.id]} /> : null}
                </span>
                <span className="pfp-name">{asset.name}</span>
                <span className="pfp-meta">{libraryAssetSource(asset)}</span>
                {selected.has(asset.id) && <Check size={14} />}
              </button>
            ))}
          {!busy && !inLibrary && visible.length === 0 && (
            <p className="pfp-empty">No images here</p>
          )}
          {!busy &&
            !inLibrary &&
            visible.map((entry) => (
              <button
                className={`pfp-entry${selected.has(entry.path) ? " selected" : ""}`}
                key={entry.path}
                onClick={() => openEntry(entry)}
              >
                {entry.type === "dir" ? <Folder size={15} /> : <FileCode2 size={15} />}
                <span className="pfp-name">{entry.name}</span>
                {entry.type === "file" && selected.has(entry.path) && <Check size={14} />}
              </button>
            ))}
        </div>

        {error && <p className="pfp-error">{error}</p>}

        <div className="pfp-footer">
          <span>
            {chosen.length
              ? `${chosen.length} file${chosen.length === 1 ? "" : "s"} selected`
              : "Select one or more images"}
          </span>
          <div className="pfp-actions">
            <button onClick={onCancel}>Cancel</button>
            <button
              className="pfp-import"
              disabled={!chosen.length || busy}
              onClick={importSelected}
            >
              Import{chosen.length ? ` ${chosen.length}` : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RootIcon({ id }: { id: string }) {
  if (id === LIBRARY_ROOT_ID) return <Library size={13} />;
  if (id === "project") return <Folder size={13} />;
  return <ImageIcon size={13} />;
}
