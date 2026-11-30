import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  ScrollText,
  Search,
  X,
} from "lucide-react";

import { ProjectIdChip } from "../components/ProjectIdChip";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { copyText } from "../lib/dev-error-report";
import { listLogs, logFolder, readLog, recentLogs, type LogFile } from "../lib/logs";
import { isProjectId } from "../lib/projects/types";
import "./logs.css";

const SIDEBAR_KEY = "assets-toolbox-log-sidebar";

function readSidebarPreference(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== "collapsed";
  } catch {
    return true;
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const ERROR_LINE = /\bERROR\b/;

function LogsView({ back, projectId }: { back: ReactNode; projectId?: string }) {
  const [folder, setFolder] = useState("");
  const [files, setFiles] = useState<LogFile[]>([]);
  const [selected, setSelected] = useState("");
  const [contents, setContents] = useState("");
  const [revision, setRevision] = useState(0);
  const [copied, setCopied] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPreference);
  const [query, setQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    const [nextFolder, nextFiles] = await Promise.all([logFolder(), listLogs()]);
    setFolder(nextFolder);
    setFiles(nextFiles);
    setSelected((current) => {
      if (current && nextFiles.some((file) => file.name === current)) return current;
      return nextFiles[0]?.name ?? "";
    });
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (!selected) {
      setContents("");
      return () => {
        active = false;
      };
    }
    void readLog(selected).then((text) => {
      if (active) setContents(text);
    });
    return () => {
      active = false;
    };
  }, [selected, revision]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  function toggleSidebar(): void {
    setSidebarOpen((open) => {
      const next = !open;
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "expanded" : "collapsed");
      } catch {
        // The in-memory preference still works when storage is unavailable.
      }
      return next;
    });
  }

  async function copyRecent(): Promise<void> {
    const text = await recentLogs();
    if (!text.trim()) return;
    if (await copyText(text)) {
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    }
  }

  const { visible, errorCount, lineCount } = useMemo(() => {
    const lines = contents.split("\n");
    const errors = lines.filter((line) => ERROR_LINE.test(line)).length;
    const needle = query.trim().toLowerCase();
    const matched = lines.filter(
      (line) =>
        (!errorsOnly || ERROR_LINE.test(line)) &&
        (needle === "" || line.toLowerCase().includes(needle)),
    );
    return { visible: matched.join("\n"), errorCount: errors, lineCount: matched.length };
  }, [contents, errorsOnly, query]);

  return (
    <section className="logs-page">
      <ToolHeader
        icon={<ScrollText size={17} strokeWidth={1.8} aria-hidden="true" />}
        title="Logs"
        description="diagnostics · stored on this device"
        actions={
          <>
            {back}
            {projectId !== undefined && isProjectId(projectId) ? (
              <ProjectIdChip projectId={projectId} compact />
            ) : null}
          </>
        }
      />

      <div className="logs-toolbar">
        <button
          type="button"
          className="logs-tool"
          aria-label={sidebarOpen ? "Hide log file list" : "Show log file list"}
          title={sidebarOpen ? "Hide file list" : "Show file list"}
          aria-pressed={sidebarOpen}
          onClick={toggleSidebar}
        >
          {sidebarOpen ? (
            <PanelLeftClose size={14} aria-hidden="true" />
          ) : (
            <PanelLeftOpen size={14} aria-hidden="true" />
          )}
        </button>

        <code className="logs-folder" title={folder}>
          {folder || "Log folder unavailable in browser preview"}
        </code>

        <label className="logs-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter log lines"
            placeholder="Filter lines"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button type="button" aria-label="Clear line filter" onClick={() => setQuery("")}>
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </label>

        <button
          type="button"
          className={`logs-tool${errorsOnly ? " active" : ""}`}
          aria-pressed={errorsOnly}
          title="Show only lines logged at ERROR level"
          onClick={() => setErrorsOnly((value) => !value)}
        >
          <AlertTriangle size={13} aria-hidden="true" />
          Errors
          {errorCount > 0 ? <span className="logs-error-count">{errorCount}</span> : null}
        </button>

        <button type="button" className="logs-tool" onClick={() => void refresh()}>
          <RotateCcw size={13} aria-hidden="true" />
          Refresh
        </button>
        <button type="button" className="logs-tool logs-copy" onClick={() => void copyRecent()}>
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          {copied ? "Copied" : "Copy last hour"}
        </button>
      </div>

      <div className="logs-workspace" data-sidebar-collapsed={!sidebarOpen}>
        {sidebarOpen ? (
          <aside className="logs-sidebar" aria-label="Log files">
            <div className="logs-sidebar-head">
              <span>Files</span>
              <span className="logs-file-count">{files.length}</span>
              <button
                type="button"
                aria-label="Hide file list"
                title="Hide file list"
                onClick={toggleSidebar}
              >
                <PanelLeftClose size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="logs-list">
              {files.length === 0 ? (
                <p className="logs-empty">No log files yet.</p>
              ) : (
                files.map((file) => (
                  <button
                    key={file.name}
                    type="button"
                    className={`logs-file${selected === file.name ? " selected" : ""}`}
                    aria-current={selected === file.name ? "true" : undefined}
                    onClick={() => setSelected(file.name)}
                  >
                    <FileText size={13} aria-hidden="true" />
                    <span className="logs-file-name">{file.name}</span>
                    <span className="logs-file-size">{formatSize(file.size)}</span>
                  </button>
                ))
              )}
            </div>
          </aside>
        ) : null}

        <div className="logs-viewer">
          <div className="logs-viewer-head">
            <strong>{selected || "No log file open"}</strong>
            <span>
              {visible ? `${lineCount} ${lineCount === 1 ? "line" : "lines"}` : "empty"}
              {errorCount > 0 ? ` · ${errorCount} errors` : ""}
            </span>
          </div>
          <pre className="logs-view" tabIndex={0}>
            {visible ||
              (query || errorsOnly
                ? "No lines match this filter."
                : "Select a log file to read it.")}
          </pre>
        </div>
      </div>
    </section>
  );
}

/** Global log viewer, reached from the sidebar or from Settings. */
export function LogsPage() {
  const navigate = useNavigate();
  return (
    <LogsView
      back={
        <ToolHeaderButton onClick={() => void navigate({ to: "/" })}>
          <ArrowLeft size={13} aria-hidden="true" />
          Projects
        </ToolHeaderButton>
      }
    />
  );
}

/** Same viewer, reached from inside a project so its tool links stay nearby. */
export function ProjectLogsPage() {
  const { projectId } = useParams({ from: "/projects/$projectId/logs" });
  const navigate = useNavigate();
  const valid = isProjectId(projectId);
  return (
    <LogsView
      projectId={valid ? projectId : undefined}
      back={
        <ToolHeaderButton
          onClick={() => {
            if (valid) void navigate({ to: "/projects/$projectId", params: { projectId } });
            else void navigate({ to: "/" });
          }}
        >
          <ArrowLeft size={13} aria-hidden="true" />
          {valid ? "Project" : "Projects"}
        </ToolHeaderButton>
      }
    />
  );
}
