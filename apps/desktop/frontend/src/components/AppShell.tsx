import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FolderOpen, LayoutGrid, List, SlidersHorizontal } from "lucide-react";
import { Link, useBlocker, useLocation, useNavigate, useRouter } from "@tanstack/react-router";

import { findPackage, toolPackages } from "../lib/catalog";
import { hasUnseenChangelog, markChangelogSeen } from "../lib/changelog";
import { useDesktopFlush, useFlushRegistry } from "../lib/flush";
import {
  isFollowingAgent,
  openPagesForAgent,
  setFollowingAgent,
  useFollowingAgent,
} from "../lib/follow-agent";
import { copyText } from "../lib/dev-error-report";
import { trackEditFocus } from "../lib/edit-commands";
import { getActiveProjectId, getProjectClient, setActiveProjectId } from "../lib/projects/client";
import { isProjectId, type ProjectSummary } from "../lib/projects/types";
import { scheduleSettingsSync, SETTINGS_APPLIED_EVENT } from "../lib/settings";
import { describeTab, TOOL_PACKAGE_BY_SLUG } from "../lib/tab-labels";
import {
  activeTab,
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  closeTabsToRight,
  cycleTab,
  getTabsState,
  moveTab,
  openPath,
  popClosed,
  tabKey,
  togglePin,
  updateTabs,
  useTabsState,
  type ShellTab,
  type TabsState,
} from "../lib/tabs";
import { hasSeenTour } from "../lib/tour";
import { registerMcpBridge } from "../lib/mcp";
import { bridgeDesktopFlush, setDesktopModuleActive } from "../lib/desktop";
import { formatPlatform, getSystemInfo, type NativeSystemInfo } from "../lib/native";
import { wailsBridgeReady } from "../lib/v3-bridge";
import { notify } from "../lib/toast";
import { THEME_LABELS, nextTheme, toggleTheme, useTheme } from "../lib/theme";
import { PackageIcon } from "./PackageIcon";
import { agentProjectPrompt } from "./ProjectIdChip";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { IntroTour } from "./IntroTour";
import { ProjectSwitcher } from "./ProjectSwitcher";
import { ShellLink } from "./ShellLink";
import { KeepAliveTabs } from "./shell/KeepAliveTabs";
import { StatusBar } from "./shell/StatusBar";
import { TabStrip } from "./shell/TabStrip";
import { TitleBar, type ShellCommands } from "./shell/TitleBar";
import { projectToolSlug } from "../pages/ProjectHome";
import "./shell/shell-chrome.css";

function readSidebarPreference(): boolean {
  try {
    return localStorage.getItem("assets-toolbox-sidebar") === "collapsed";
  } catch {
    return false;
  }
}

/** Project id from a /projects/$projectId/... location, if any. */
function projectIdFromPath(pathname: string): string | null {
  const parts = pathname.split("/").filter(Boolean);
  return parts[0] === "projects" && parts[1] && isProjectId(parts[1]) ? parts[1] : null;
}

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const router = useRouter();
  const theme = useTheme();
  const tabsState = useTabsState();
  const upcomingTheme = nextTheme(theme);
  const followingAgent = useFollowingAgent();
  const [systemInfo, setSystemInfo] = useState<NativeSystemInfo | null>(null);
  const [desktopHost, setDesktopHost] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarPreference);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(() => !hasSeenTour());
  const [isMobile, setIsMobile] = useState(() => window.matchMedia("(max-width: 900px)").matches);
  const [changelogUnseen, setChangelogUnseen] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [promptCopied, setPromptCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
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

  useEffect(() => trackEditFocus(".titlebar, .menu-content"), []);

  useEffect(() => {
    let active = true;
    void wailsBridgeReady.then((ready) => {
      if (active) setDesktopHost(ready);
    });
    return () => {
      active = false;
    };
  }, []);

  const href = location.pathname + (location.searchStr ?? "");
  const pathParts = location.pathname.split("/").filter(Boolean);
  const currentSlug = pathParts[0] === "projects" ? (pathParts[2] ?? "") : (pathParts[1] ?? "");
  const currentPackage = findPackage(TOOL_PACKAGE_BY_SLUG[currentSlug] ?? currentSlug);
  // Only real tool workspaces use the edge-to-edge editor layout. A help guide
  // such as /help/compose shares the slug but must keep normal page padding and
  // scrolling.
  const editorRoute =
    (pathParts[0] === "projects" && (currentSlug === "compose" || currentSlug === "studio")) ||
    location.pathname.startsWith("/packages/svg-compose") ||
    location.pathname.startsWith("/packages/screenshot-studio");

  // The project in the address wins, so switching to a tab from another
  // project also switches the sidebar to that project.
  const routeProjectId = projectIdFromPath(location.pathname);
  const projectId = routeProjectId ?? getActiveProjectId();
  useEffect(() => {
    if (routeProjectId && isProjectId(routeProjectId) && getActiveProjectId() !== routeProjectId) {
      setActiveProjectId(routeProjectId);
    }
  }, [routeProjectId]);

  // Names for tab labels; refreshed on navigation so renames and new projects show up.
  useEffect(() => {
    let current = true;
    void getProjectClient()
      .listProjects()
      .then((list) => {
        if (current) setProjects(list);
      })
      .catch(() => {
        // Tabs fall back to generic labels when the list is unavailable.
      });
    return () => {
      current = false;
    };
  }, [location.pathname]);

  const projectNames = useMemo(
    () => new Map(projects.map((project) => [project.id as string, project.name])),
    [projects],
  );
  const activeProject = projects.find((project) => project.id === projectId);

  const platform = systemInfo ? formatPlatform(systemInfo) : "Connecting";
  let backendLabel = "Connecting to Go";
  if (systemInfo) backendLabel = systemInfo.desktop ? "Go backend connected" : "Browser preview";

  // --- Tabs -------------------------------------------------------------
  // Every location the app shows gets a tab. On launch the window opens at
  // "/", so jump back to the tab that was active last time instead.
  const restoredRef = useRef(false);
  const restoringRef = useRef<string | null>(null);
  useEffect(() => {
    if (!restoredRef.current) {
      restoredRef.current = true;
      const previous = activeTab(getTabsState());
      if (location.pathname === "/" && previous && tabKey(previous.path) !== "/") {
        restoringRef.current = previous.path;
        void navigate({ href: previous.path, replace: true });
        return;
      }
    }
    // Don't record the launch "/" while the restore navigation is in flight.
    if (restoringRef.current && location.pathname === "/") return;
    restoringRef.current = null;
    updateTabs((state) => openPath(state, href));
  }, [href, location.pathname, navigate]);

  const goTo = useCallback((path: string) => void navigate({ href: path }), [navigate]);

  useEffect(
    () =>
      openPagesForAgent((path, page) => {
        goTo(path);
        notify({
          title: `An agent is editing ${findPackage(TOOL_PACKAGE_BY_SLUG[page] ?? "")?.name ?? "this page"}`,
          detail: "Follow agent opened it so you can watch.",
          action: { label: "Turn off", run: () => setFollowingAgent(false) },
        });
      }),
    [goTo],
  );

  /**
   * Applies a tab change. When it closes the visible tab, navigate first and
   * only drop the tab once the route actually changed, so a blocked
   * navigation (unsaved work that failed to flush) never loses the tab.
   */
  const applyTabChange = useCallback(
    async (transform: (state: TabsState) => TabsState) => {
      const before = getTabsState();
      const after = transform(before);
      const current = activeTab(before);
      if (!current || after.tabs.some((tab) => tab.id === current.id)) {
        updateTabs(after);
        return;
      }
      const target = activeTab(after)?.path ?? "/";
      const targetKey = tabKey(target);
      const removed = new Set(
        before.tabs
          .filter((tab) => !after.tabs.some((kept) => kept.id === tab.id))
          .filter((tab) => tabKey(tab.path) !== targetKey)
          .map((tab) => tab.id),
      );
      await navigate({ href: target });
      if (tabKey(router.state.location.pathname) === tabKey(current.path)) return;
      updateTabs((state) => {
        let next = state;
        for (const id of removed) next = closeTab(next, id);
        return next;
      });
    },
    [navigate, router],
  );

  const activateTab = useCallback((tab: ShellTab) => goTo(tab.path), [goTo]);

  const copyAgentPrompt = useCallback(
    (id?: string) => {
      const target = id ?? projectId;
      if (!target || !isProjectId(target)) return;
      const tool = id && id !== projectId ? undefined : currentSlug;
      const path = projects.find((project) => project.id === target)?.path;
      void copyText(
        agentProjectPrompt(target, TOOL_PACKAGE_BY_SLUG[tool ?? ""] ? tool : undefined, path),
      ).then((ok) => {
        if (!ok) return;
        setPromptCopied(true);
        if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
        copiedTimer.current = window.setTimeout(() => setPromptCopied(false), 2200);
      });
    },
    [currentSlug, projectId, projects],
  );

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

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

  const commands = useMemo<ShellCommands>(() => {
    const withActive = (action: (tab: ShellTab) => void) => () => {
      const tab = activeTab(getTabsState());
      if (tab) action(tab);
    };
    return {
      open: goTo,
      newProject: () => goTo("/"),
      closeActiveTab: withActive((tab) => void applyTabChange((s) => closeTab(s, tab.id))),
      closeOtherTabs: withActive((tab) => void applyTabChange((s) => closeOtherTabs(s, tab.id))),
      closeAllTabs: () => void applyTabChange(closeAllTabs),
      reopenClosedTab: () => {
        const { state, path } = popClosed(getTabsState());
        updateTabs(state);
        if (path) goTo(path);
      },
      togglePinActive: withActive((tab) => updateTabs((s) => togglePin(s, tab.id))),
      nextTab: () => {
        const tab = cycleTab(getTabsState(), 1);
        if (tab) goTo(tab.path);
      },
      previousTab: () => {
        const tab = cycleTab(getTabsState(), -1);
        if (tab) goTo(tab.path);
      },
      back: () => router.history.back(),
      forward: () => router.history.forward(),
      toggleSidebar,
      toggleTheme,
      toggleFollowAgent: () => setFollowingAgent(!isFollowingAgent()),
      showShortcuts: () => setShortcutsOpen(true),
      replayTour: () => setTourOpen(true),
      copyAgentPrompt: () => copyAgentPrompt(),
      reload: () => {
        void flushAll().then(() => window.location.reload());
      },
      quit: () => {
        void import("@wailsio/runtime").then(({ Application }) => Application.Quit());
      },
    };
  }, [applyTabChange, copyAgentPrompt, flushAll, goTo, router, toggleSidebar]);

  // Editor-style shortcuts. These work while typing too, as in editors.
  useEffect(() => {
    const mac = /Mac|iPhone|iPad/.test(navigator.platform);
    function handleKeydown(event: KeyboardEvent) {
      if (event.repeat && event.key !== "Tab" && !event.key.startsWith("Page")) return;
      const mod = mac ? event.metaKey : event.ctrlKey;
      const key = event.key.toLowerCase();
      let action: (() => void) | null = null;

      if (mod && !event.altKey) {
        if (key === "w" && !event.shiftKey) action = commands.closeActiveTab;
        else if (key === "f4" && !mac) action = commands.closeActiveTab;
        else if (key === "t" && event.shiftKey) action = commands.reopenClosedTab;
        else if (key === "tab") action = event.shiftKey ? commands.previousTab : commands.nextTab;
        else if (key === "pagedown" && !event.shiftKey) action = commands.nextTab;
        else if (key === "pageup" && !event.shiftKey) action = commands.previousTab;
        else if (key === "b" && !event.shiftKey) action = commands.toggleSidebar;
        else if (key === "," && !event.shiftKey) {
          action = () => commands.open(projectId ? `/projects/${projectId}/settings` : "/settings");
        } else if (key === "o" && event.shiftKey && projectId) {
          action = () => commands.open(`/projects/${projectId}`);
        } else if (key === "r" && !event.shiftKey) action = commands.reload;
        else if (key === "q" && !event.shiftKey && desktopHost) action = commands.quit;
        else if (mac && key === "[") action = commands.back;
        else if (mac && key === "]") action = commands.forward;
      } else if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (event.key === "ArrowLeft") action = commands.back;
        else if (event.key === "ArrowRight") action = commands.forward;
        else if (projectId && /^Digit[1-9]$/.test(event.code)) {
          const tool = toolPackages[Number(event.code.slice(5)) - 1];
          if (tool) {
            action = () => commands.open(`/projects/${projectId}/${projectToolSlug(tool.id)}`);
          }
        }
      }

      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    }
    window.addEventListener("keydown", handleKeydown, true);
    return () => window.removeEventListener("keydown", handleKeydown, true);
  }, [commands, desktopHost, projectId]);

  // --- System info, changelog, blocker ------------------------------------
  const onWhatsNew = location.pathname === "/whats-new";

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

  // --- Narrow-window drawer ------------------------------------------------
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

  const currentLabel = currentPackage?.name ?? describeTab(href, projectNames).title;
  useEffect(() => {
    document.title = `${currentLabel} · Assets Toolbox`;
  }, [currentLabel]);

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

  const current = activeTab(tabsState);
  const openTabKeys = useMemo(
    () => new Set(tabsState.tabs.map((tab) => tabKey(tab.path))),
    [tabsState.tabs],
  );
  const onSettings = location.pathname === "/settings" || location.pathname.endsWith("/settings");

  return (
    <div
      className={`app-shell${sidebarCollapsed ? " collapsed" : ""}${editorRoute ? " editor-route" : ""}`}
    >
      <TitleBar
        commands={commands}
        projectId={projectId}
        projectName={activeProject?.name}
        tools={toolPackages}
        toolSlug={projectToolSlug}
        sidebarCollapsed={sidebarCollapsed}
        activePinned={Boolean(current?.pinned)}
        hasTabs={tabsState.tabs.length > 0}
        canQuit={desktopHost}
        followingAgent={followingAgent}
        themeLabel={THEME_LABELS[upcomingTheme]}
        unseenChangelog={changelogUnseen}
        version={systemInfo?.version}
      />

      <div className="app-body">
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
          <ProjectSwitcher collapsed={sidebarCollapsed} activeProjectId={projectId} />

          <nav className="sidebar-nav">
            <div className="nav-section">
              <span className="nav-label">Projects</span>
              <ShellLink
                to="/"
                className="nav-link"
                aria-label="All projects"
                title="All projects"
                aria-current={location.pathname === "/" ? "page" : undefined}
              >
                <LayoutGrid size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>All projects</span>
              </ShellLink>
              {projectId ? (
                <Link
                  to="/projects/$projectId"
                  params={{ projectId }}
                  className="nav-link"
                  activeOptions={{ exact: true }}
                  aria-label="Project overview"
                  title="Project overview — tools and assets"
                  aria-current={location.pathname === `/projects/${projectId}` ? "page" : undefined}
                >
                  <FolderOpen size={17} strokeWidth={1.8} aria-hidden="true" />
                  <span>Project overview</span>
                </Link>
              ) : null}
            </div>

            {projectId ? (
              <div className="nav-section">
                <span className="nav-label">Tools</span>
                {toolPackages.map((tool) => {
                  const active =
                    routeProjectId === projectId && currentSlug === projectToolSlug(tool.id);
                  return (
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
                  );
                })}
              </div>
            ) : null}
          </nav>

          <div className="sidebar-footer">
            {projectId ? (
              <Link
                to="/projects/$projectId/settings"
                params={{ projectId }}
                className="nav-link"
                aria-label="Settings"
                title="Settings (Ctrl+,)"
                aria-current={onSettings ? "page" : undefined}
              >
                <SlidersHorizontal size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>Settings</span>
              </Link>
            ) : (
              <ShellLink
                to="/settings"
                className="nav-link"
                aria-label="Settings"
                title="Settings (Ctrl+,)"
                aria-current={onSettings ? "page" : undefined}
              >
                <SlidersHorizontal size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>Settings</span>
              </ShellLink>
            )}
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

          <TabStrip
            tabs={tabsState.tabs}
            activeId={tabsState.activeId}
            projectNames={projectNames}
            onActivate={activateTab}
            onClose={(tab) => void applyTabChange((s) => closeTab(s, tab.id))}
            onCloseOthers={(tab) => void applyTabChange((s) => closeOtherTabs(s, tab.id))}
            onCloseToRight={(tab) => void applyTabChange((s) => closeTabsToRight(s, tab.id))}
            onCloseAll={() => void applyTabChange(closeAllTabs)}
            onTogglePin={(tab) => updateTabs((s) => togglePin(s, tab.id))}
            onMove={(tab, index) => updateTabs((s) => moveTab(s, tab.id, index))}
            onCopyAgentPrompt={copyAgentPrompt}
          />

          <main className="main-scroll">
            <div className="page-content">
              <KeepAliveTabs openKeys={openTabKeys}>{children}</KeepAliveTabs>
            </div>
          </main>
        </section>
      </div>

      <StatusBar
        backendLabel={backendLabel}
        connected={Boolean(systemInfo?.desktop)}
        platform={platform}
        version={systemInfo?.version}
        projectName={activeProject?.name}
        projectPath={activeProject?.path}
        copied={promptCopied}
        followingAgent={followingAgent}
        onToggleFollowAgent={desktopHost ? () => setFollowingAgent(!followingAgent) : undefined}
        onCopyAgentPrompt={projectId ? () => copyAgentPrompt() : undefined}
        onOpenProject={projectId ? () => goTo(`/projects/${projectId}`) : undefined}
      />

      {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}
      {tourOpen ? <IntroTour onClose={() => setTourOpen(false)} /> : null}
    </div>
  );
}
