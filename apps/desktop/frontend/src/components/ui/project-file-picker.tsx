import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Folder, Image as ImageIcon, Library, X } from "lucide-react";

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

type SortKey = "newest" | "name" | "size";

const SORT_OPTIONS: Array<{ value: SortKey; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
];

/** How many thumbnails load at once; each one decodes a file on the backend. */
const THUMB_CONCURRENCY = 4;

function thumbKey(rootId: string, path: string): string {
  return `${rootId}:${path}`;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Folders first, then files ordered by the chosen key. */
function compareEntries(sort: SortKey): (a: FileEntry, b: FileEntry) => number {
  if (sort === "name") {
    return (a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  }
  if (sort === "size") return (a, b) => (b.size ?? 0) - (a.size ?? 0);
  return (a, b) => (b.modified ?? 0) - (a.modified ?? 0);
}

function sortEntries(entries: FileEntry[], sort: SortKey): FileEntry[] {
  const folders = entries
    .filter((entry) => entry.type === "dir")
    .sort((a, b) => a.name.localeCompare(b.name));
  const files = entries.filter((entry) => entry.type !== "dir");
  return [...folders, ...files.sort(compareEntries(sort))];
}

function EntryArt({ entry, thumb }: { entry: FileEntry; thumb?: string }) {
  if (entry.type === "dir") return <Folder size={20} />;
  if (thumb) return <img alt="" src={thumb} />;
  return <ImageIcon size={18} />;
}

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
  const [sort, setSort] = useState<SortKey>("newest");
  // Assets saved in the open project come first: they are what most imports want.
  const [projectId] = useState(() =>
    options.includeProjectAssets === false ? null : getActiveProjectId(),
  );
  const [libraryAssets, setLibraryAssets] = useState<AssetRecord[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  // Folder thumbnails are display-only; the full file is read again on import.
  const [fileThumbs, setFileThumbs] = useState<Record<string, string>>({});
  const thumbRequests = useRef(new Map<string, Promise<string>>());
  const loadedThumbs = useRef(new Set<string>());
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

  const visible = useMemo(() => entries.filter(accepts), [entries, accepts]);
  const sorted = useMemo(() => sortEntries(visible, sort), [visible, sort]);

  useEffect(() => {
    if (inLibrary || !rootId) return;
    const pending = sorted.filter(
      (entry) => entry.type === "file" && !loadedThumbs.current.has(thumbKey(rootId, entry.path)),
    );
    if (!pending.length) return;
    let current = true;
    let next = 0;
    const worker = async () => {
      while (current) {
        const entry = pending[next];
        next += 1;
        if (!entry) return;
        const key = thumbKey(rootId, entry.path);
        let request = thumbRequests.current.get(key);
        if (!request) {
          request = readFile(rootId, entry.path, { thumb: true }).then((file) => file.dataURL);
          thumbRequests.current.set(key, request);
          request.catch(() => thumbRequests.current.delete(key));
        }
        try {
          const dataURL = await request;
          loadedThumbs.current.add(key);
          if (!current) return;
          setFileThumbs((existing) => (existing[key] ? existing : { ...existing, [key]: dataURL }));
        } catch {
          // The card keeps its placeholder icon.
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(THUMB_CONCURRENCY, pending.length) }, worker));
    return () => {
      current = false;
    };
  }, [inLibrary, rootId, sorted]);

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

        <div className="pfp-toolbar" hidden={inLibrary}>
          <span>
            {visible.length} image{visible.length === 1 ? "" : "s"}
          </span>
          <label>
            Sort
            <select
              aria-label="Sort files"
              value={sort}
              onChange={(event) => setSort(event.currentTarget.value as SortKey)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="pfp-list">
          {busy && <p className="pfp-empty">Loading…</p>}
          {!busy && inLibrary && libraryAssets.length === 0 && (
            <p className="pfp-empty">
              No saved {options.accept === "svg" ? "SVGs" : "images"} in this project yet. Pick one
              from a folder tab above.
            </p>
          )}
          {!busy && !inLibrary && visible.length === 0 && (
            <p className="pfp-empty">No images here</p>
          )}
          <div className="pfp-grid">
            {!busy &&
              inLibrary &&
              libraryAssets.map((asset) => (
                <button
                  className={`pfp-card${selected.has(asset.id) ? " selected" : ""}`}
                  key={asset.id}
                  onClick={() => toggle(asset.id)}
                  title={asset.name}
                >
                  <span className="pfp-card-art" aria-hidden="true">
                    {thumbs[asset.id] ? (
                      <img alt="" src={thumbs[asset.id]} />
                    ) : (
                      <ImageIcon size={18} />
                    )}
                  </span>
                  <span className="pfp-card-label">
                    <span className="pfp-card-name">{asset.name}</span>
                    <span className="pfp-card-meta">{libraryAssetSource(asset)}</span>
                  </span>
                  {selected.has(asset.id) && <Check className="pfp-card-check" size={13} />}
                </button>
              ))}
            {!busy &&
              !inLibrary &&
              sorted.map((entry) => {
                const key = thumbKey(rootId, entry.path);
                const isDir = entry.type === "dir";
                return (
                  <button
                    className={`pfp-card${isDir ? " is-dir" : ""}${
                      selected.has(entry.path) ? " selected" : ""
                    }`}
                    key={entry.path}
                    onClick={() => openEntry(entry)}
                    title={entry.name}
                  >
                    <span className="pfp-card-art" aria-hidden="true">
                      <EntryArt entry={entry} thumb={fileThumbs[key]} />
                    </span>
                    <span className="pfp-card-label">
                      <span className="pfp-card-name">{entry.name}</span>
                      {!isDir && entry.size ? (
                        <span className="pfp-card-meta">{formatSize(entry.size)}</span>
                      ) : null}
                    </span>
                    {!isDir && selected.has(entry.path) && (
                      <Check className="pfp-card-check" size={13} />
                    )}
                  </button>
                );
              })}
          </div>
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
