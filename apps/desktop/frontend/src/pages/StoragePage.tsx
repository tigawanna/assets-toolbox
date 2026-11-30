import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowRight,
  ClipboardCheck,
  Database,
  FolderOpen,
  GitBranch,
  HardDrive,
  ScrollText,
  ShieldCheck,
} from "lucide-react";

import { ProjectIdChip } from "../components/ProjectIdChip";
import { ToolHeader, ToolHeaderButton } from "../components/ToolHeader";
import { logFolder } from "../lib/logs";
import { isProjectId } from "../lib/projects/types";
import "./storage.css";

function LogsLink({ projectId, children }: { projectId?: string; children: ReactNode }) {
  if (projectId !== undefined && isProjectId(projectId)) {
    return (
      <Link to="/projects/$projectId/logs" params={{ projectId }} className="storage-inline-link">
        {children}
        <ArrowRight size={13} aria-hidden="true" />
      </Link>
    );
  }
  return (
    <Link to="/logs" className="storage-inline-link">
      {children}
      <ArrowRight size={13} aria-hidden="true" />
    </Link>
  );
}

function StorageView({ back, projectId }: { back: ReactNode; projectId?: string }) {
  const [logsPath, setLogsPath] = useState("");

  useEffect(() => {
    let active = true;
    void logFolder().then((path) => {
      if (active) setLogsPath(path);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="storage-page">
      <ToolHeader
        icon={<HardDrive size={17} strokeWidth={1.8} aria-hidden="true" />}
        title="Storage"
        description="files · where everything lives"
        actions={
          <>
            {back}
            {projectId !== undefined && isProjectId(projectId) ? (
              <ProjectIdChip projectId={projectId} compact />
            ) : null}
          </>
        }
      />

      <div className="storage-intro">
        <p className="storage-eyebrow">On this device</p>
        <h2>Everything stays on your machine</h2>
        <p>
          Assets Toolbox reads and writes plain files in two places: one folder for your global
          preferences, and one folder per project for its assets. Nothing is uploaded, and no
          account is required.
        </p>
      </div>

      <div className="storage-section">
        <div className="storage-section-head">
          <p className="storage-eyebrow">Locations</p>
          <h3>Where to look</h3>
          <p>Three folders cover everything the app keeps.</p>
        </div>
        <div className="storage-locations">
          <article className="storage-location">
            <span className="storage-location-icon" aria-hidden="true">
              <Database size={18} strokeWidth={1.8} />
            </span>
            <h4>Global preferences</h4>
            <p>
              Appearance, themes, the project registry and tool defaults live in a JSON folder next
              to the app&apos;s other settings. Changing a theme here applies everywhere.
            </p>
          </article>
          <article className="storage-location">
            <span className="storage-location-icon" aria-hidden="true">
              <FolderOpen size={18} strokeWidth={1.8} />
            </span>
            <h4>Project assets</h4>
            <p>
              Each project keeps its own <code>.assets-toolbox</code> folder inside the project
              directory. It holds JSON manifests and generated images, so it travels with the
              project.
            </p>
          </article>
          <article className="storage-location">
            <span className="storage-location-icon" aria-hidden="true">
              <ScrollText size={18} strokeWidth={1.8} />
            </span>
            <h4>Daily logs</h4>
            <p>
              Diagnostics, Go events and UI errors are written to a rolling set of daily files under
              your config directory. Browse them or copy the last hour into a bug report.
            </p>
            <code className="storage-path" title={logsPath}>
              {logsPath || "Log folder unavailable in browser preview"}
            </code>
            <LogsLink projectId={projectId}>Open the log viewer</LogsLink>
          </article>
        </div>
      </div>

      <div className="storage-section">
        <div className="storage-section-head">
          <p className="storage-eyebrow">Backups</p>
          <h3>Keep a copy, your way</h3>
          <p>The files are yours to move, version or archive.</p>
        </div>
        <div className="storage-backup-grid">
          <article className="storage-tip">
            <GitBranch size={16} aria-hidden="true" />
            <h4>Commit assets to git</h4>
            <p>
              Project folders are plain JSON and images. Add the <code>.assets-toolbox</code>{" "}
              directory to a commit and the project stays reproducible on any machine.
            </p>
          </article>
          <article className="storage-tip">
            <ClipboardCheck size={16} aria-hidden="true" />
            <h4>Copy a folder</h4>
            <p>
              For a one-off backup, copy the project folder alongside your source files. There is no
              hidden database to export and nothing to sign in to.
            </p>
          </article>
          <article className="storage-tip">
            <ShieldCheck size={16} aria-hidden="true" />
            <h4>Share a bug report</h4>
            <p>
              Logs stay local until you choose to share them. The log viewer can copy the last hour,
              including captured errors, straight to your clipboard.
            </p>
            <LogsLink projectId={projectId}>Copy recent logs</LogsLink>
          </article>
        </div>
      </div>
    </section>
  );
}

/** Global storage overview, reached from the sidebar or from Settings. */
export function StoragePage() {
  const navigate = useNavigate();
  return (
    <StorageView
      back={
        <ToolHeaderButton onClick={() => void navigate({ to: "/" })}>
          <ArrowLeft size={13} aria-hidden="true" />
          Projects
        </ToolHeaderButton>
      }
    />
  );
}

/** Storage overview inside a project, so its tool links stay in the sidebar. */
export function ProjectStoragePage() {
  const { projectId } = useParams({ from: "/projects/$projectId/storage" });
  const navigate = useNavigate();
  const valid = isProjectId(projectId);
  return (
    <StorageView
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
