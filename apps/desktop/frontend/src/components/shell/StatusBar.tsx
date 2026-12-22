import { Check, Copy, FolderOpen } from "lucide-react";
import { VersionStatusItem } from "../../modules/releases/VersionStatusItem";
import { PerfStatusItem } from "../../modules/telemetry/PerfStatusItem";

export interface StatusBarProps {
  backendLabel: string;
  connected: boolean;
  platform: string;
  version?: string;
  projectName?: string;
  projectPath?: string;
  copied: boolean;
  onCopyAgentPrompt?: () => void;
  onOpenProject?: () => void;
}

/** Slim editor-style footer: project on the left, runtime facts on the right. */
export function StatusBar({
  backendLabel,
  connected,
  platform,
  version,
  projectName,
  projectPath,
  copied,
  onCopyAgentPrompt,
  onOpenProject,
}: StatusBarProps) {
  return (
    <footer className="statusbar" aria-label="Status">
      <div className="statusbar-group">
        {projectName && onOpenProject ? (
          <button
            type="button"
            className="statusbar-item"
            title={projectPath ? `Open project overview — ${projectPath}` : "Open project overview"}
            onClick={onOpenProject}
          >
            <FolderOpen size={12} aria-hidden="true" />
            <span>{projectName}</span>
          </button>
        ) : (
          <span className="statusbar-item muted">No project open</span>
        )}
        {onCopyAgentPrompt ? (
          <button
            type="button"
            className="statusbar-item"
            title="Copy a prompt that tells your coding agent where this project's assets are"
            onClick={onCopyAgentPrompt}
          >
            {copied ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy for agent"}</span>
          </button>
        ) : null}
      </div>
      <div className="statusbar-group">
        <PerfStatusItem />
        <span className="statusbar-item muted" title={backendLabel}>
          <span className={`statusbar-dot${connected ? " ok" : ""}`} aria-hidden="true" />
          <span>{backendLabel}</span>
        </span>
        {platform !== backendLabel ? (
          <span className="statusbar-item muted">{platform}</span>
        ) : null}
        <VersionStatusItem fallback={version} />
      </div>
    </footer>
  );
}
