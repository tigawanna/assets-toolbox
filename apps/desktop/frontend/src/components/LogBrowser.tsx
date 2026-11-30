import { useEffect, useState } from "react";
import { Check, Copy, FileText, RotateCcw } from "lucide-react";

import { copyText } from "../lib/dev-error-report";
import { listLogs, logFolder, readLog, recentLogs, type LogFile } from "../lib/logs";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LogBrowser() {
  const [folder, setFolder] = useState("");
  const [files, setFiles] = useState<LogFile[]>([]);
  const [selected, setSelected] = useState("");
  const [contents, setContents] = useState("");
  const [copied, setCopied] = useState(false);

  async function refresh(): Promise<void> {
    const [nextFolder, nextFiles] = await Promise.all([logFolder(), listLogs()]);
    setFolder(nextFolder);
    setFiles(nextFiles);
    if (!nextFiles.some((file) => file.name === selected)) {
      setSelected("");
      setContents("");
    }
  }

  useEffect(() => {
    void refresh();
    // Only load once on mount; the refresh button handles manual reloads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(name: string): Promise<void> {
    setSelected(name);
    setContents(await readLog(name));
  }

  async function copyRecent(): Promise<void> {
    const text = await recentLogs();
    if (!text.trim()) return;
    if (await copyText(text)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <section className="settings-card">
      <div className="settings-card-head">
        <p className="settings-eyebrow">Diagnostics</p>
        <h2>Logs</h2>
        <p>
          Daily logs are stored on this device. Browse them here or copy the last hour into a bug
          report.
        </p>
      </div>

      <div className="logs-body">
        <div className="logs-folder">
          <code>{folder || "Log folder unavailable in browser preview"}</code>
          <button type="button" className="logs-refresh" onClick={() => void refresh()}>
            <RotateCcw size={13} aria-hidden="true" /> Refresh
          </button>
        </div>

        <div className="logs-layout">
          <div className="logs-list" aria-label="Log files">
            {files.length === 0 ? (
              <p className="logs-empty">No log files yet.</p>
            ) : (
              files.map((file) => (
                <button
                  key={file.name}
                  type="button"
                  className={`logs-file${selected === file.name ? " selected" : ""}`}
                  onClick={() => void open(file.name)}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span className="logs-file-name">{file.name}</span>
                  <span className="logs-file-size">{formatSize(file.size)}</span>
                </button>
              ))
            )}
          </div>
          <pre className="logs-view">{contents || "Select a log file to read it."}</pre>
        </div>

        <div className="logs-actions">
          <button type="button" onClick={() => void copyRecent()}>
            {copied ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy logs from the last hour"}
          </button>
        </div>
      </div>
    </section>
  );
}
