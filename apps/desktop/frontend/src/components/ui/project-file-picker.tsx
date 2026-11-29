import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, FileCode2, Folder, Image as ImageIcon, X } from "lucide-react";

import type { FileEntry, FileRoot, PickFilesOptions } from "../../lib/project-files";
import { listFiles, listRoots, readFile } from "../../lib/project-files";

import "./project-file-picker.css";

export function ProjectFilePicker({
  options,
  onCancel,
  onPick,
}: {
  options: PickFilesOptions;
  onCancel: () => void;
  onPick: (files: { name: string; mime: string; dataUrl: string }[]) => void;
}) {
  const [roots, setRoots] = useState<FileRoot[]>([]);
  const [rootId, setRootId] = useState("");
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    void listRoots()
      .then((list) => {
        if (!current) return;
        setRoots(list);
        setRootId(
          (existing) =>
            existing || list.find((root) => root.id === "project")?.id || list[0]?.id || "",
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
    if (!rootId) return;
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
  }, [rootId, path]);

  const accepts = useMemo(() => {
    const accept = options.accept ?? "images";
    return (entry: FileEntry) =>
      entry.type === "dir" || (accept === "svg" ? entry.name.toLowerCase().endsWith(".svg") : true);
  }, [options.accept]);

  const visible = entries.filter(accepts);
  const chosen = visible.filter((entry) => selected.has(entry.path) && entry.type === "file");
  const multiple = options.multiple !== false;

  function openEntry(entry: FileEntry) {
    if (entry.type === "dir") {
      setSelected(new Set());
      setPath(entry.path);
      return;
    }
    setSelected((currentSet) => {
      const next = new Set(currentSet);
      if (next.has(entry.path)) next.delete(entry.path);
      else {
        if (!multiple) next.clear();
        next.add(entry.path);
      }
      return next;
    });
  }

  const segments = path ? path.split("/") : [];

  async function importSelected() {
    if (!chosen.length) return;
    setBusy(true);
    setError("");
    try {
      const files = await Promise.all(chosen.map((entry) => readFile(rootId, entry.path)));
      onPick(files);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the selected files");
      setBusy(false);
    }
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
              {root.id === "project" ? <Folder size={13} /> : <ImageIcon size={13} />}
              {root.label}
            </button>
          ))}
          {roots.length === 0 && !error && <span className="pfp-empty">No folders available</span>}
        </div>

        <div className="pfp-path">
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
          {!busy && visible.length === 0 && <p className="pfp-empty">No images here</p>}
          {!busy &&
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
