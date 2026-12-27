import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Copy,
  Eclipse,
  Ellipsis,
  FolderOpen,
  Moon,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from "lucide-react";

import { agentProjectPrompt } from "../components/ProjectIdChip";
import { onAssetsChanged } from "../lib/desktop";
import { copyText } from "../lib/dev-error-report";
import { clearComposeWorkspaceBackup } from "../lib/svg-compose-capabilities";
import {
  getActiveProjectId,
  getProjectClient,
  hasNativeBackend,
  setActiveProjectId,
} from "../lib/projects/client";
import { projectNameFromFolder } from "../lib/projects/folder-name";
import {
  ChooseProjectDirectory,
  OpenProjectFolder,
} from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app";
import { THEME_LABELS, nextTheme, toggleTheme, useTheme } from "../lib/theme";
import type { ProjectId, ProjectSummary } from "../lib/projects/types";
import "./projects.css";

const THEME_ICONS = { light: Sun, dark: Moon, black: Eclipse };

export function ProjectHome() {
  const navigate = useNavigate();
  const theme = useTheme();
  const upcomingTheme = nextTheme(theme);
  const UpcomingThemeIcon = THEME_ICONS[upcomingTheme];
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [choosingFolder, setChoosingFolder] = useState(false);
  const [newProjectFolder, setNewProjectFolder] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<ProjectId | null>(null);
  const activeId = getActiveProjectId();

  useEffect(() => {
    if (!menuId) return;
    function onPointerDown(event: PointerEvent) {
      if ((event.target as HTMLElement).closest("[data-project-menu]")) return;
      setMenuId(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuId(null);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const client = getProjectClient();
      let list = await client.listProjects();
      if (list.length === 0) {
        let bootstrapped = false;
        try {
          bootstrapped = localStorage.getItem("assets-toolbox-projects-bootstrapped") === "1";
          localStorage.setItem("assets-toolbox-projects-bootstrapped", "1");
        } catch {
          // The marker is only a cross-tab guard.
        }
        if (!bootstrapped) {
          const created = await client.createProject("My Project");
          setActiveProjectId(created.id);
          list = [created];
        }
      }
      setProjects(list);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => onAssetsChanged(() => void load()), [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle
      ? projects.filter((project) => project.name.toLowerCase().includes(needle))
      : projects;
    return [...list].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }, [projects, query]);

  const open = useCallback(
    (project: ProjectSummary) => {
      setActiveProjectId(project.id);
      void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
    },
    [navigate],
  );

  const closeCreate = useCallback(() => {
    setCreating(false);
    setNewProjectFolder(null);
    setName("");
  }, []);

  // New projects are linked to a folder before they are saved, so their data
  // lives inside the user's own project directory from the start.
  const startCreate = useCallback(async () => {
    setError("");
    if (!hasNativeBackend()) {
      setNewProjectFolder(null);
      setCreating(true);
      return;
    }
    setChoosingFolder(true);
    try {
      const path = await ChooseProjectDirectory("Select a folder for your new project");
      if (!path) return;
      const info = await getProjectClient().discoverProject(path);
      if (info.registered) {
        setError("That folder is already linked to a project. Use “Open project folder” instead.");
        return;
      }
      if (info.exists) {
        const confirmed = window.confirm(
          `A toolbox already exists in ${path}. Open it instead of creating a new project?`,
        );
        if (!confirmed) return;
        const existing = await getProjectClient().openProjectPath(path, false);
        setActiveProjectId(existing.id);
        await load();
        void navigate({ to: "/projects/$projectId", params: { projectId: existing.id } });
        return;
      }
      setNewProjectFolder(path);
      setName(projectNameFromFolder(path));
      setCreating(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not choose that folder.");
    } finally {
      setChoosingFolder(false);
    }
  }, [load, navigate]);

  const create = useCallback(async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const client = getProjectClient();
      let created: ProjectSummary;
      if (newProjectFolder) {
        const folderProject = await client.openProjectPath(newProjectFolder, true);
        created = await client.renameProject(folderProject.id, trimmed);
      } else {
        created = await client.createProject(trimmed);
      }
      closeCreate();
      setActiveProjectId(created.id);
      await load();
      void navigate({ to: "/projects/$projectId", params: { projectId: created.id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the project.");
    }
  }, [closeCreate, load, name, navigate, newProjectFolder]);

  const openFolder = useCallback(async () => {
    setError("");
    setOpening(true);
    try {
      const client = getProjectClient();
      const path = await ChooseProjectDirectory("Open a project folder");
      if (!path) return;
      const info = await client.discoverProject(path);
      if (!info.registered) {
        const message = info.exists
          ? `Open the existing toolbox in ${path}?`
          : `No toolbox found in ${path}. Create a .assets-toolbox folder here?`;
        if (!window.confirm(message)) return;
      }
      const project = await client.openProjectPath(path, !info.exists);
      setActiveProjectId(project.id);
      await load();
      void navigate({ to: "/projects/$projectId", params: { projectId: project.id } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open that folder.");
    } finally {
      setOpening(false);
    }
  }, [load, navigate]);

  const relink = useCallback(
    async (project: ProjectSummary) => {
      setError("");
      try {
        const path = await ChooseProjectDirectory("Select the folder with the project's toolbox");
        if (!path) return;
        const info = await getProjectClient().discoverProject(path);
        if (!info.exists) {
          setError("That folder has no .assets-toolbox to relink to.");
          return;
        }
        await getProjectClient().openProjectPath(path, false);
        // The old entry only referenced a missing folder; forgetting it never
        // deletes files.
        await getProjectClient().deleteProject(project.id);
        await load();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not relink that folder.");
      }
    },
    [load],
  );

  const moveToFolder = useCallback(
    async (project: ProjectSummary) => {
      setError("");
      try {
        const path = await ChooseProjectDirectory("Select the destination folder for this project");
        if (!path) return;
        const confirmed = window.confirm(
          `Move this project's toolbox data into ${path}/.assets-toolbox? Other files in that folder are left alone.`,
        );
        if (!confirmed) return;
        const moved = await getProjectClient().moveProjectToFolder(project.id, path);
        setActiveProjectId(moved.id);
        await load();
        void navigate({ to: "/projects/$projectId", params: { projectId: moved.id } });
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not move that project.");
      }
    },
    [load, navigate],
  );

  const revealFolder = useCallback(async (project: ProjectSummary) => {
    if (!project.path) return;
    try {
      await OpenProjectFolder(project.path);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open that folder.");
    }
  }, []);

  const remove = useCallback(
    async (project: ProjectSummary) => {
      try {
        await getProjectClient().deleteProject(project.id);
        clearComposeWorkspaceBackup(project.id);
        if (getActiveProjectId() === project.id) setActiveProjectId(null);
        await load();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not delete the project.");
      }
    },
    [load],
  );

  function renderProjects() {
    if (loading) return <p className="launch-empty">Loading projects…</p>;
    if (visible.length === 0) {
      return <p className="launch-empty">No projects match “{query}”.</p>;
    }
    return visible.map((project) => {
      const items: Array<{ label: string; icon: ReactNode; action: () => void; danger?: boolean }> =
        [];
      if (project.path && hasNativeBackend()) {
        items.push({
          label: "Open folder",
          icon: <FolderOpen size={12} aria-hidden="true" />,
          action: () => void revealFolder(project),
        });
      }
      items.push({
        label: "Copy project ID",
        icon: <Copy size={12} aria-hidden="true" />,
        action: () => void copyText(agentProjectPrompt(project.id, undefined, project.path)),
      });
      if (project.missing) {
        items.push({
          label: "Relink folder",
          icon: <FolderOpen size={12} aria-hidden="true" />,
          action: () => void relink(project),
        });
      }
      if (!project.path && hasNativeBackend()) {
        items.push({
          label: "Move to folder",
          icon: <FolderOpen size={12} aria-hidden="true" />,
          action: () => void moveToFolder(project),
        });
      }
      items.push({
        label: "Delete project",
        icon: <Trash2 size={12} aria-hidden="true" />,
        action: () => void remove(project),
        danger: true,
      });

      return (
        <div
          role="button"
          tabIndex={0}
          className="launch-project-row"
          key={project.id}
          onClick={() => open(project)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              open(project);
            }
          }}
        >
          <span className="launch-project-avatar" aria-hidden="true">
            {project.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="launch-project-copy">
            <strong>{project.name}</strong>
            <span>
              {project.counts.assets} assets · {project.counts.tools} tools ·{" "}
              {new Date(project.updatedAt).toLocaleDateString()}
            </span>
            {project.path ? (
              <span className="launch-project-path" title={project.path}>
                {project.path}
              </span>
            ) : null}
            {project.missing ? (
              <span className="launch-project-missing">Folder missing</span>
            ) : null}
          </span>
          {activeId === project.id ? <span className="launch-project-active">ACTIVE</span> : null}
          <span className="launch-project-menu" data-project-menu>
            <span
              className="launch-project-menu-trigger"
              role="button"
              tabIndex={0}
              aria-haspopup="menu"
              aria-expanded={menuId === project.id}
              aria-label={`Actions for ${project.name}`}
              title="Project actions"
              onClick={(event) => {
                event.stopPropagation();
                setMenuId((current) => (current === project.id ? null : project.id));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  event.stopPropagation();
                  setMenuId((current) => (current === project.id ? null : project.id));
                }
              }}
            >
              <Ellipsis size={14} aria-hidden="true" />
            </span>
            {menuId === project.id ? (
              <div className="project-assets-actions-menu" role="menu">
                {items.map((item) => (
                  <button
                    type="button"
                    role="menuitem"
                    key={item.label}
                    className={item.danger ? "project-assets-actions-danger" : undefined}
                    onClick={(event) => {
                      event.stopPropagation();
                      setMenuId(null);
                      item.action();
                    }}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
          </span>
        </div>
      );
    });
  }

  return (
    <div className="launch-page">
      <header className="launch-top">
        <div className="launch-brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="launch-brand-copy">
            <strong>Assets Toolbox</strong>
            <small>Local project workspace</small>
          </span>
        </div>
        <div className="launch-top-actions">
          <label className="launch-search">
            <Search size={14} aria-hidden="true" />
            <span className="launch-sr-only">Search projects</span>
            <input
              value={query}
              placeholder="Search projects"
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
          <button
            type="button"
            className="launch-action"
            title="Choose a folder for your new project. Its assets will be saved in a .assets-toolbox folder inside it."
            disabled={choosingFolder}
            onClick={() => void startCreate()}
          >
            <Plus size={14} aria-hidden="true" />
            {choosingFolder ? "Choose a folder…" : "New Project"}
          </button>
          {hasNativeBackend() ? (
            <button
              type="button"
              className="launch-action"
              title="Choose the folder that holds a project's .assets-toolbox"
              disabled={opening}
              onClick={() => void openFolder()}
            >
              <FolderOpen size={14} aria-hidden="true" />
              {opening ? "Opening…" : "Open project folder"}
            </button>
          ) : null}
          <button
            type="button"
            className="launch-action"
            aria-label="Settings"
            title="Appearance settings"
            onClick={() => void navigate({ to: "/settings" })}
          >
            <SlidersHorizontal size={14} aria-hidden="true" />
            <span className="launch-settings-label">Settings</span>
          </button>
          <button
            type="button"
            className="launch-icon-action"
            aria-label={`Switch to ${THEME_LABELS[upcomingTheme]} theme`}
            title={`${THEME_LABELS[upcomingTheme]} mode`}
            onClick={toggleTheme}
          >
            <UpcomingThemeIcon size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className="launch-body">
        <div className="launch-list-head">
          <span>Projects</span>
          <span>{projects.length} total</span>
        </div>

        {error ? <p className="launch-error">{error}</p> : null}

        <div className="launch-project-list">{renderProjects()}</div>
      </main>

      {creating ? (
        <div className="launch-dialog-backdrop" onClick={closeCreate}>
          <div
            className="launch-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="New project"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="launch-dialog-head">
              <strong>New project</strong>
              <button
                type="button"
                className="launch-icon-action"
                aria-label="Close"
                onClick={closeCreate}
              >
                <X size={15} />
              </button>
            </div>
            {newProjectFolder ? (
              <p className="launch-dialog-folder" title={newProjectFolder}>
                Stored in {newProjectFolder}/.assets-toolbox
              </p>
            ) : null}
            <input
              autoFocus
              aria-label="Project name"
              value={name}
              placeholder="Project name"
              // The name is prefilled from the folder; selecting it lets a
              // different name be typed straight over it.
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => setName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void create();
                if (event.key === "Escape") closeCreate();
              }}
            />
            <div className="launch-dialog-actions">
              <button type="button" className="launch-action" onClick={closeCreate}>
                Cancel
              </button>
              <button
                type="button"
                className="launch-action launch-action-primary"
                disabled={!name.trim()}
                onClick={() => void create()}
              >
                Create
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const PROJECT_TOOL_ROUTE: Record<string, string> = {
  "svg-compose": "compose",
  "screenshot-studio": "studio",
  "web-store": "web-store",
  "cabra-sound": "sound",
  "expo-assets": "expo",
  "brand-assets": "brand",
  "og-images": "og",
  "social-inspect": "inspect",
  "ai-generate": "ai",
};

export function projectToolSlug(toolId: string): string {
  return PROJECT_TOOL_ROUTE[toolId] ?? toolId;
}
