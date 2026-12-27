import type { ReactNode } from "react";
import { Check, ChevronRight, PanelLeft } from "lucide-react";
import { Menubar } from "radix-ui";

import type { ToolPackage } from "../../lib/catalog";
import { runEditCommand, type EditCommand } from "../../lib/edit-commands";

export interface ShellCommands {
  open: (path: string) => void;
  newProject: () => void;
  closeActiveTab: () => void;
  closeOtherTabs: () => void;
  closeAllTabs: () => void;
  reopenClosedTab: () => void;
  togglePinActive: () => void;
  nextTab: () => void;
  previousTab: () => void;
  back: () => void;
  forward: () => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;
  toggleFollowAgent: () => void;
  showShortcuts: () => void;
  replayTour: () => void;
  copyAgentPrompt: () => void;
  reload: () => void;
  quit: () => void;
}

export interface TitleBarProps {
  commands: ShellCommands;
  projectId: string | null;
  projectName?: string;
  tools: readonly ToolPackage[];
  toolSlug: (toolId: string) => string;
  sidebarCollapsed: boolean;
  activePinned: boolean;
  hasTabs: boolean;
  canQuit: boolean;
  followingAgent: boolean;
  themeLabel: string;
  unseenChangelog: boolean;
  version?: string;
}

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl+";

function Item({
  children,
  shortcut,
  onSelect,
  disabled,
}: {
  children: ReactNode;
  shortcut?: string;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return (
    <Menubar.Item className="menu-item" onSelect={onSelect} disabled={disabled}>
      <span className="menu-item-label">{children}</span>
      {shortcut ? <span className="menu-item-shortcut">{shortcut}</span> : null}
    </Menubar.Item>
  );
}

function Menu({ label, children, badge }: { label: string; children: ReactNode; badge?: boolean }) {
  return (
    <Menubar.Menu>
      <Menubar.Trigger className="menu-trigger">
        {label}
        {badge ? <span className="menu-trigger-badge" aria-label="New" /> : null}
      </Menubar.Trigger>
      <Menubar.Portal>
        <Menubar.Content
          className="menu-content"
          align="start"
          sideOffset={2}
          // Keep focus where the user was working, so Edit commands reach it.
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          {children}
        </Menubar.Content>
      </Menubar.Portal>
    </Menubar.Menu>
  );
}

const Separator = () => <Menubar.Separator className="menu-separator" />;

export function TitleBar({
  commands,
  projectId,
  projectName,
  tools,
  toolSlug,
  sidebarCollapsed,
  activePinned,
  hasTabs,
  canQuit,
  followingAgent,
  themeLabel,
  unseenChangelog,
  version,
}: TitleBarProps) {
  const edit = (command: EditCommand) => () => runEditCommand(command);
  const projectBase = projectId ? `/projects/${projectId}` : null;

  return (
    <header className="titlebar">
      <span className="titlebar-icon" role="img" aria-label="Assets Toolbox" />
      <Menubar.Root className="menubar" aria-label="Application menu">
        <Menu label="File">
          <Item onSelect={commands.newProject}>New or open project…</Item>
          <Item
            disabled={!projectBase}
            onSelect={() => projectBase && commands.open(projectBase)}
            shortcut={`${MOD}Shift+O`}
          >
            Project overview
          </Item>
          <Item disabled={!projectId} onSelect={commands.copyAgentPrompt}>
            Copy prompt for agent
          </Item>
          <Separator />
          <Item disabled={!hasTabs} onSelect={commands.closeActiveTab} shortcut={`${MOD}W`}>
            Close tab
          </Item>
          <Item disabled={!hasTabs} onSelect={commands.closeOtherTabs}>
            Close other tabs
          </Item>
          <Item disabled={!hasTabs} onSelect={commands.closeAllTabs}>
            Close all unpinned tabs
          </Item>
          <Item onSelect={commands.reopenClosedTab} shortcut={`${MOD}Shift+T`}>
            Reopen closed tab
          </Item>
          <Item disabled={!hasTabs} onSelect={commands.togglePinActive}>
            {activePinned ? "Unpin tab" : "Pin tab"}
          </Item>
          <Separator />
          <Item
            onSelect={() => commands.open(projectBase ? `${projectBase}/settings` : "/settings")}
            shortcut={`${MOD},`}
          >
            Settings
          </Item>
          {canQuit ? (
            <>
              <Separator />
              <Item onSelect={commands.quit} shortcut={`${MOD}Q`}>
                Quit
              </Item>
            </>
          ) : null}
        </Menu>

        <Menu label="Edit">
          <Item onSelect={edit("undo")} shortcut={`${MOD}Z`}>
            Undo
          </Item>
          <Item onSelect={edit("redo")} shortcut={`${MOD}Shift+Z`}>
            Redo
          </Item>
          <Separator />
          <Item onSelect={edit("cut")} shortcut={`${MOD}X`}>
            Cut
          </Item>
          <Item onSelect={edit("copy")} shortcut={`${MOD}C`}>
            Copy
          </Item>
          <Item onSelect={edit("paste")} shortcut={`${MOD}V`}>
            Paste
          </Item>
          <Separator />
          <Item onSelect={edit("selectAll")} shortcut={`${MOD}A`}>
            Select all
          </Item>
        </Menu>

        <Menu label="View">
          <Item onSelect={commands.toggleSidebar} shortcut={`${MOD}B`}>
            {sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          </Item>
          <Item onSelect={commands.toggleTheme}>Switch to {themeLabel} theme</Item>
          <Menubar.CheckboxItem
            className="menu-item"
            checked={followingAgent}
            onCheckedChange={commands.toggleFollowAgent}
          >
            <span className="menu-item-label">Follow agent edits</span>
            <Menubar.ItemIndicator className="menu-item-shortcut">
              <Check size={13} aria-hidden="true" />
            </Menubar.ItemIndicator>
          </Menubar.CheckboxItem>
          <Separator />
          <Item onSelect={() => commands.open(projectBase ? `${projectBase}/logs` : "/logs")}>
            Logs
          </Item>
          <Item onSelect={() => commands.open(projectBase ? `${projectBase}/storage` : "/storage")}>
            Storage
          </Item>
          <Item onSelect={() => commands.open("/mcp")}>MCP server</Item>
          <Separator />
          <Item onSelect={commands.reload} shortcut={`${MOD}R`}>
            Reload window
          </Item>
        </Menu>

        <Menu label="Go">
          <Item onSelect={() => commands.open("/")}>All projects</Item>
          <Item disabled={!projectBase} onSelect={() => projectBase && commands.open(projectBase)}>
            {projectName ? `${projectName} overview` : "Project overview"}
          </Item>
          <Menubar.Sub>
            <Menubar.SubTrigger className="menu-item" disabled={!projectBase}>
              <span className="menu-item-label">Open tool</span>
              <ChevronRight size={13} aria-hidden="true" />
            </Menubar.SubTrigger>
            <Menubar.Portal>
              <Menubar.SubContent className="menu-content" sideOffset={4} alignOffset={-5}>
                {tools.map((tool, index) => (
                  <Item
                    key={tool.id}
                    onSelect={() =>
                      projectBase && commands.open(`${projectBase}/${toolSlug(tool.id)}`)
                    }
                    shortcut={`Alt+${index + 1}`}
                  >
                    {tool.shortName}
                  </Item>
                ))}
              </Menubar.SubContent>
            </Menubar.Portal>
          </Menubar.Sub>
          <Separator />
          <Item disabled={!hasTabs} onSelect={commands.nextTab} shortcut={`${MOD}Tab`}>
            Next tab
          </Item>
          <Item disabled={!hasTabs} onSelect={commands.previousTab} shortcut={`${MOD}Shift+Tab`}>
            Previous tab
          </Item>
          <Separator />
          <Item onSelect={commands.back} shortcut={MAC ? "⌘[" : "Alt+←"}>
            Back
          </Item>
          <Item onSelect={commands.forward} shortcut={MAC ? "⌘]" : "Alt+→"}>
            Forward
          </Item>
        </Menu>

        <Menu label="Help" badge={unseenChangelog}>
          <Item onSelect={() => commands.open("/help")}>Guides</Item>
          <Item onSelect={commands.showShortcuts} shortcut="?">
            Keyboard shortcuts
          </Item>
          <Item onSelect={commands.replayTour}>Replay intro tour</Item>
          <Separator />
          <Item onSelect={() => commands.open("/whats-new")}>
            What&apos;s new{unseenChangelog ? " •" : ""}
          </Item>
          <Item onSelect={() => commands.open("/feedback")}>Send feedback</Item>
          {version ? (
            <>
              <Separator />
              <Menubar.Label className="menu-label">Assets Toolbox v{version}</Menubar.Label>
            </>
          ) : null}
        </Menu>
      </Menubar.Root>

      <div className="titlebar-actions">
        <button
          type="button"
          className="titlebar-button"
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-pressed={!sidebarCollapsed}
          title={`${sidebarCollapsed ? "Expand" : "Collapse"} sidebar (${MOD}B)`}
          onClick={commands.toggleSidebar}
        >
          <PanelLeft size={15} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
