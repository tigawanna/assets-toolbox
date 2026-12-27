import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

import { copyText } from "../lib/dev-error-report";
import type { ProjectId } from "../lib/projects/types";

import "./project-id-chip.css";

/** Text a user can paste straight into an agent chat. */
export function agentProjectPrompt(
  projectId: ProjectId,
  tool?: string,
  projectPath?: string,
): string {
  const target = tool ? `tool="${tool}"` : 'a tool from op=list (for example tool="studio")';
  const location = projectPath
    ? ` Its project folder is ${projectPath} (toolbox data in ${projectPath}/.assets-toolbox).`
    : "";
  const live =
    tool === undefined || tool === "studio"
      ? " For Screenshot Studio, if the assets-toolbox-live MCP server is connected, use its studio_* tools instead, so I can watch and step in. If I only ask for the finished files, pass quiet: true and export them."
      : "";
  return `Hi agent — this is project ${projectId} in Assets Toolbox.${location} Use the assets_toolbox MCP with op=call, ${target}, and projectId="${projectId}".${live} Help me make it pop.`;
}

type CopiedKind = "agent" | "id" | "";

export interface ProjectIdChipProps {
  projectId: ProjectId;
  /** MCP slug for the current workspace, e.g. "studio" or "compose". */
  tool?: string;
  /** Included in the agent prompt when this project is linked to a folder. */
  projectPath?: string;
  compact?: boolean;
}

export function ProjectIdChip({
  projectId,
  tool,
  projectPath,
  compact = false,
}: ProjectIdChipProps) {
  const [copied, setCopied] = useState<CopiedKind>("");
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function flash(kind: CopiedKind) {
    setCopied(kind);
    setFailed(false);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCopied("");
      timer.current = null;
    }, 2200);
  }

  async function copy(kind: Exclude<CopiedKind, "">) {
    const text = kind === "agent" ? agentProjectPrompt(projectId, tool, projectPath) : projectId;
    if (await copyText(text)) flash(kind);
    else {
      setCopied("");
      setFailed(true);
    }
  }

  function statusMessage(): string {
    if (failed) return "Copy failed — select the text";
    if (copied === "agent") return "Copied — paste this to your agent";
    if (copied === "id") return "Copied project ID";
    return "";
  }

  function buttonLabel(): string {
    if (compact) return "";
    return copied === "agent" ? "Copied for agent" : "Copy for agent";
  }

  return (
    <div className={`project-id-chip${compact ? " project-id-chip-compact" : ""}`}>
      {compact ? null : <code className="project-id-chip-value">{projectId}</code>}
      <button
        type="button"
        className="project-id-chip-copy"
        onClick={() => void copy("agent")}
        title={compact ? `Copy MCP prompt for ${projectId}` : "Copy a ready-to-paste agent prompt"}
        aria-label={compact ? "Copy project ID for agent" : "Copy project ID for agent"}
      >
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        {buttonLabel()}
      </button>
      {compact ? null : (
        <button type="button" className="project-id-chip-id" onClick={() => void copy("id")}>
          ID only
        </button>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {statusMessage()}
      </span>
    </div>
  );
}
