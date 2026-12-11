import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Braces,
  CircleHelp,
  Eclipse,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  List,
  MessageSquareText,
  Moon,
  PanelLeft,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "lucide-react";
import { Link, useBlocker, useLocation } from "@tanstack/react-router";

import { findPackage, toolPackages } from "../lib/catalog";
import { hasUnseenChangelog, markChangelogSeen } from "../lib/changelog";
import { useDesktopFlush, useFlushRegistry } from "../lib/flush";
import { getActiveProjectId, getProjectClient } from "../lib/projects/client";
import { scheduleSettingsSync, SETTINGS_APPLIED_EVENT } from "../lib/settings";
import { hasSeenTour } from "../lib/tour";
import { registerMcpBridge } from "../lib/mcp";
import { bridgeDesktopFlush, setDesktopModuleActive } from "../lib/desktop";
import { formatPlatform, getSystemInfo, type NativeSystemInfo } from "../lib/native";
import { THEME_LABELS, nextTheme, toggleTheme, useTheme } from "../lib/theme";
import { PackageIcon } from "./PackageIcon";
import { ProjectIdChip } from "./ProjectIdChip";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { IntroTour } from "./IntroTour";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { ShellLink } from "./ShellLink";
import { projectToolSlug } from "../pages/ProjectHome";

function readSidebarPreference(): boolean {
  try {
    return localStorage.getItem("assets-toolbox-sidebar") === "collapsed";
  } catch {
    return false;
  }
}

const THEME_ICONS = { light: Sun, dark: Moon, black: Eclipse };

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const theme = useTheme();
  const upcomingTheme = nextTheme(theme);
  const UpcomingThemeIcon = THEME_ICONS[upcomingTheme];
  const [systemInfo, setSystemInfo] = useState<NativeSystemInfo | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarPreference);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => !hasSeenTour());
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const [changelogUnseen, setChangelogUnseen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { flushAll } = useFlushRegistry();
  const mcpFlush = useCallback(async () => true, []);
  useDesktopFlush("mcp", mcpFlush);

  useEffect(() => {
    const unregister = registerMcpBridge();
    const unsubscribeFlush = bridgeDesktopFlush("mcp", mcpFlush);
    setDesktopModuleActive("mcp", true);
    return () => {
      unregister();
      unsubscribeFlush?.();
      setDesktopModuleActive("mcp", false);
    };
  }, [mcpFlush]);

  const pathParts = location.pathname.split("/").filter(Boolean);
  const currentSlug = pathParts[0] === "projects" ? (pathParts[2] ?? "") : (pathParts[1] ?? "");
  const toolPackagesBySlug: Record<string, string> = {
    compose: "svg-compose",
    studio: "screenshot-studio",
    sound: "cabra-sound",
    expo: "expo-assets",
    brand: "brand-assets",
    inspect: "social-inspect",
    ai: "ai-generate",
  };
  const currentPackage = findPackage(toolPackagesBySlug[currentSlug] ?? currentSlug);
  const onSettings = location.pathname === "/settings" || location.pathname.endsWith("/settings");
  const onLogs = location.pathname === "/logs" || location.pathname.endsWith("/logs");
  const onStorage = location.pathname === "/storage" || location.pathname.endsWith("/storage");
  const onWhatsNew = location.pathname === "/whats-new";
  let currentLabel = currentPackage?.name ?? (pathParts[0] === "projects" ? "Project" : "Projects");
  if (onSettings) currentLabel = "Settings";
  else if (onLogs) currentLabel = "Logs";
  else if (onStorage) currentLabel = "Storage";
  else if (onWhatsNew) currentLabel = "What's new";
  // Only real tool workspaces use the edge-to-edge editor layout. A help guide
  // such as /help/compose shares the slug but must keep normal page padding and
  // scrolling.
  const editorRoute =
    (pathParts[0] === "projects" && (currentSlug === "compose" || currentSlug === "studio")) ||
    location.pathname.startsWith("/packages/svg-compose") ||
    location.pathname.startsWith("/packages/screenshot-studio");
  const projectId = getActiveProjectId();
  const [projectPath, setProjectPath] = useState<string | undefined>(undefined);

  useEffect(() => {
    let current = true;
    if (!projectId) {
      setProjectPath(undefined);
      return () => {
        current = false;
      };
    }
    void getProjectClient()
      .listProjects()
      .then((list) => {
        if (current) setProjectPath(list.find((project) => project.id === projectId)?.path);
      })
      .catch(() => {
        // The chip still works with the id alone when the list is unavailable.
      });
    return () => {
      current = false;
    };
  }, [projectId]);
  // Keep the project's tool links reachable when jumping out to a system screen.
  const inProject =
    projectId !== null && (pathParts[0] === "projects" || onSettings || onLogs || onStorage);
  const platform = systemInfo ? formatPlatform(systemInfo) : "Connecting";
  let backendLabel = "Connecting to Go";
  if (systemInfo) backendLabel = systemInfo.desktop ? "Go backend connected" : "Browser preview";

  useEffect(() => {
    let active = true;
    void getSystemInfo()
      .then((info) => {
        if (active) setSystemInfo(info);
      })
      .catch(() => {
        if (active) setSystemInfo(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setChangelogUnseen(hasUnseenChangelog(systemInfo?.version ?? ""));
  }, [systemInfo?.version]);

  useEffect(() => {
    if (!onWhatsNew || !systemInfo?.version) return;
    markChangelogSeen(systemInfo.version);
    setChangelogUnseen(false);
  }, [onWhatsNew, systemInfo?.version]);

  useBlocker({
    shouldBlockFn: async ({ current, next }) => {
      if (current.pathname === next.pathname) return false;
      return !(await flushAll());
    },
    enableBeforeUnload: false,
  });

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!isMobile) setNavOpen(false);
  }, [isMobile]);

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const sidebar = sidebarRef.current;
    const focusable = sidebar?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
    const first = focusable?.[0];
    const last = focusable?.[focusable.length - 1];
    first?.focus();

    function handleDrawerKeydown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setNavOpen(false);
        return;
      }
      if (event.key !== "Tab" || !first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDrawerKeydown);
    return () => {
      document.removeEventListener("keydown", handleDrawerKeydown);
      menuButtonRef.current?.focus();
    };
  }, [navOpen]);

  useEffect(() => {
    document.title = `${currentLabel} · Assets Toolbox`;
  }, [currentLabel]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("assets-toolbox-sidebar", next ? "collapsed" : "expanded");
      } catch {
        // The in-memory preference still works when storage is unavailable.
      }
      scheduleSettingsSync();
      return next;
    });
  }, []);

  useEffect(() => {
    const reload = () => setSidebarCollapsed(readSidebarPreference());
    window.addEventListener(SETTINGS_APPLIED_EVENT, reload);
    return () => window.removeEventListener(SETTINGS_APPLIED_EVENT, reload);
  }, []);

  useEffect(() => {
    const replay = () => setTourOpen(true);
    window.addEventListener("assets-toolbox:replay-tour", replay);
    return () => window.removeEventListener("assets-toolbox:replay-tour", replay);
  }, []);

  useEffect(() => {
    function handleShortcutKey(event: KeyboardEvent) {
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const target = event.target;
        const typing =
          target instanceof Element &&
          target.closest("input, textarea, select, [contenteditable='true']");
        if (typing) return;
        event.preventDefault();
        setShortcutsOpen((open) => !open);
        return;
      }
      if (event.key === "Escape" && shortcutsOpen) setShortcutsOpen(false);
    }
    window.addEventListener("keydown", handleShortcutKey);
    return () => window.removeEventListener("keydown", handleShortcutKey);
  }, [shortcutsOpen]);

  useEffect(() => {
    function handleKeydown(event: KeyboardEvent) {
      if (event.repeat || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "b") {
        return;
      }
      event.preventDefault();
      toggleSidebar();
    }
    window.addEventListener("keydown", handleKeydown);
    return () => window.removeEventListener("keydown", handleKeydown);
  }, [toggleSidebar]);

  if (location.pathname === "/") {
    return (
      <div className="launch-shell">
        <main className="launch-main">
          <div className="page-content">{children}</div>
        </main>
        {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}
        {tourOpen ? <IntroTour onClose={() => setTourOpen(false)} /> : null}
      </div>
    );
  }

  return (
    <div
      className={`app-shell${sidebarCollapsed ? " collapsed" : ""}${editorRoute ? " editor-route" : ""}`}
    >
      {navOpen ? (
        <button
          type="button"
          className="nav-scrim"
          aria-label="Close navigation"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <aside
        ref={sidebarRef}
        className={`sidebar${navOpen ? " open" : ""}${sidebarCollapsed ? " collapsed" : ""}`}
        aria-label="Workspace navigation"
        aria-hidden={isMobile && !navOpen ? true : undefined}
        inert={isMobile && !navOpen}
        onClickCapture={(event) => {
          if (navOpen && (event.target as Element).closest("a[href]")) setNavOpen(false);
        }}
      >
        <ShellLink to="/" className="brand" aria-label="Assets Toolbox home">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-copy">
            <strong>Assets Toolbox</strong>
            <small>Desktop workspace</small>
          </span>
        </ShellLink>

        <ProjectSwitcher collapsed={sidebarCollapsed} />
        {projectId ? (
          <ProjectIdChip
            projectId={projectId}
            tool={toolPackagesBySlug[currentSlug] ? currentSlug : undefined}
            projectPath={projectPath}
            compact={sidebarCollapsed}
          />
        ) : null}

        <nav className="sidebar-nav">
          <div className="nav-section">
            <span className="nav-label">Projects</span>
            <ShellLink
              to="/"
              className="nav-link"
              aria-label="Projects"
              title="Projects"
              aria-current={location.pathname === "/" ? "page" : undefined}
            >
              <LayoutGrid size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>Projects</span>
              <span className="nav-count">{toolPackages.length}</span>
            </ShellLink>
            {inProject && projectId ? (
              <Link
                to="/projects/$projectId"
                params={{ projectId }}
                className="nav-link"
                aria-label="Project overview"
                title="Project overview — tools and assets"
                aria-current={location.pathname === `/projects/${projectId}` ? "page" : undefined}
              >
                <FolderOpen size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>Project overview</span>
              </Link>
            ) : null}
          </div>

          {inProject ? (
            <div className="nav-section">
              <span className="nav-label">Tools</span>
              {toolPackages.map((tool) => {
                const active = currentSlug === projectToolSlug(tool.id);
                return projectId ? (
                  <Link
                    key={tool.id}
                    to="/projects/$projectId/$tool"
                    params={{ projectId, tool: projectToolSlug(tool.id) }}
                    className="nav-link"
                    aria-label={tool.shortName}
                    title={tool.shortName}
                    aria-current={active ? "page" : undefined}
                  >
                    <PackageIcon name={tool.icon} size={17} />
                    <span>{tool.shortName}</span>
                  </Link>
                ) : (
                  <ShellLink
                    key={tool.id}
                    to="/"
                    className="nav-link"
                    aria-label={tool.shortName}
                    title={tool.shortName}
                  >
                    <PackageIcon name={tool.icon} size={17} />
                    <span>{tool.shortName}</span>
                  </ShellLink>
                );
              })}
            </div>
          ) : null}

          <div className="nav-section">
            <span className="nav-label">Developer</span>
            <ShellLink
              to="/mcp"
              className="nav-link"
              aria-label="MCP"
              title="MCP"
              aria-current={location.pathname === "/mcp" ? "page" : undefined}
            >
              <Braces size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>MCP</span>
            </ShellLink>
            <ShellLink
              to="/help"
              className="nav-link"
              aria-label="Help"
              title="Help"
              aria-current={location.pathname === "/help" ? "page" : undefined}
            >
              <CircleHelp size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>Help</span>
            </ShellLink>
            <ShellLink
              to="/whats-new"
              className="nav-link"
              aria-label="What's new"
              title="Release notes and updates"
              aria-current={onWhatsNew ? "page" : undefined}
            >
              <Sparkles size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>What&apos;s new</span>
              {changelogUnseen ? (
                <span className="nav-badge" role="img" aria-label="Unread release notes" />
              ) : null}
            </ShellLink>
            <ShellLink
              to="/feedback"
              className="nav-link"
              aria-label="Feedback"
              title="Feedback"
              aria-current={location.pathname === "/feedback" ? "page" : undefined}
            >
              <MessageSquareText size={17} strokeWidth={1.8} aria-hidden="true" />
              <span>Feedback</span>
            </ShellLink>
            {inProject && projectId ? (
              <>
                <Link
                  to="/projects/$projectId/logs"
                  params={{ projectId }}
                  className="nav-link"
                  aria-label="Logs"
                  title="Daily logs and captured errors"
                  aria-current={onLogs ? "page" : undefined}
                >
                  <ScrollText size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Logs</span>
                </Link>
                <Link
                  to="/projects/$projectId/storage"
                  params={{ projectId }}
                  className="nav-link"
                  aria-label="Storage"
                  title="Where files are saved"
                  aria-current={onStorage ? "page" : undefined}
                >
                  <HardDrive size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Storage</span>
                </Link>
                <Link
                  to="/projects/$projectId/settings"
                  params={{ projectId }}
                  className="nav-link"
                  aria-label="Settings"
                  title="Settings"
                  aria-current={onSettings ? "page" : undefined}
                >
                  <SlidersHorizontal size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Settings</span>
                </Link>
              </>
            ) : (
              <>
                <Link
                  to="/logs"
                  className="nav-link"
                  aria-label="Logs"
                  title="Daily logs and captured errors"
                  aria-current={onLogs ? "page" : undefined}
                >
                  <ScrollText size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Logs</span>
                </Link>
                <Link
                  to="/storage"
                  className="nav-link"
                  aria-label="Storage"
                  title="Where files are saved"
                  aria-current={onStorage ? "page" : undefined}
                >
                  <HardDrive size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Storage</span>
                </Link>
                <ShellLink
                  to="/settings"
                  className="nav-link"
                  aria-label="Settings"
                  title="Settings"
                  aria-current={onSettings ? "page" : undefined}
                >
                  <SlidersHorizontal size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Settings</span>
                </ShellLink>
              </>
            )}
          </div>
        </nav>

        <div className="sidebar-footer">
          <div className="backend-status">
            <div className="backend-line">
              <span>{backendLabel}</span>
            </div>
            <div className="backend-meta">
              <span>{platform}</span>
              <span>v{systemInfo?.version ?? "0.1.0"}</span>
            </div>
          </div>

          <div className="sidebar-controls">
            <button
              type="button"
              className="sidebar-control theme-control"
              aria-label={`Switch to ${THEME_LABELS[upcomingTheme]} theme`}
              title={`Switch to ${THEME_LABELS[upcomingTheme]} theme`}
              onClick={toggleTheme}
            >
              <UpcomingThemeIcon size={17} aria-hidden="true" />
              <span>{THEME_LABELS[upcomingTheme]} mode</span>
            </button>
            <button
              type="button"
              className="sidebar-control collapse-control"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar (Ctrl+B)`}
              aria-expanded={!sidebarCollapsed}
              onClick={toggleSidebar}
            >
              <PanelLeft size={18} aria-hidden="true" />
              <span>{sidebarCollapsed ? "Expand" : "Collapse"}</span>
            </button>
          </div>
        </div>
      </aside>

      <section className="workspace">
        <button
          ref={menuButtonRef}
          type="button"
          className="icon-button menu-button shell-menu-button"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((open) => !open)}
        >
          <List size={18} aria-hidden="true" />
        </button>

        <main className="main-scroll">
          <div className="page-content">{children}</div>
        </main>
      </section>
      {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}
      {tourOpen ? <IntroTour onClose={() => setTourOpen(false)} /> : null}
    </div>
  );
}
