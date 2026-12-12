import { useEffect, useRef, useState, type ComponentType } from "react";
import {
  Braces,
  CircleHelp,
  File,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  MessageSquareText,
  Pin,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { ContextMenu } from "radix-ui";

import { describeTab, type TabIcon } from "../../lib/tab-labels";
import type { ShellTab } from "../../lib/tabs";
import { PackageIcon } from "../PackageIcon";

const SHELL_ICONS: Record<
  Extract<TabIcon, { kind: "shell" }>["name"],
  ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>
> = {
  projects: LayoutGrid,
  project: FolderOpen,
  settings: SlidersHorizontal,
  logs: ScrollText,
  storage: HardDrive,
  help: CircleHelp,
  mcp: Braces,
  news: Sparkles,
  feedback: MessageSquareText,
  page: File,
};

function TabGlyph({ icon }: { icon: TabIcon }) {
  if (icon.kind === "package") return <PackageIcon name={icon.name} size={14} />;
  const Icon = SHELL_ICONS[icon.name];
  return <Icon size={14} strokeWidth={1.8} aria-hidden={true} />;
}

export interface TabStripProps {
  tabs: ShellTab[];
  activeId: string | null;
  projectNames: ReadonlyMap<string, string>;
  onActivate: (tab: ShellTab) => void;
  onClose: (tab: ShellTab) => void;
  onCloseOthers: (tab: ShellTab) => void;
  onCloseToRight: (tab: ShellTab) => void;
  onCloseAll: () => void;
  onTogglePin: (tab: ShellTab) => void;
  onMove: (tab: ShellTab, toIndex: number) => void;
  onCopyAgentPrompt: (projectId: string) => void;
}

export function TabStrip({
  tabs,
  activeId,
  projectNames,
  onActivate,
  onClose,
  onCloseOthers,
  onCloseToRight,
  onCloseAll,
  onTogglePin,
  onMove,
  onCopyAgentPrompt,
}: TabStripProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const descriptions = tabs.map((tab) => describeTab(tab.path, projectNames));
  // Name the project on each tab only once tabs from more than one are open.
  const multiProject = new Set(descriptions.map((item) => item.projectId).filter(Boolean)).size > 1;

  // Keep the active tab in view when it changes (keyboard switching, reopen).
  useEffect(() => {
    const active = stripRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeId]);

  return (
    <div
      ref={stripRef}
      className="tabstrip"
      role="tablist"
      aria-label="Open tabs"
      onWheel={(event) => {
        // Vertical wheel scrolls the strip sideways, as in editors.
        if (event.deltaY !== 0 && stripRef.current) stripRef.current.scrollLeft += event.deltaY;
      }}
    >
      {tabs.map((tab, index) => {
        const description = descriptions[index]!;
        const active = tab.id === activeId;
        const projectName = description.projectId
          ? projectNames.get(description.projectId)
          : undefined;
        const showProject =
          multiProject && projectName && description.title !== projectName ? projectName : null;
        const tooltip = [description.title, projectName, tab.path].filter(Boolean).join(" — ");
        return (
          <ContextMenu.Root key={tab.id}>
            <ContextMenu.Trigger asChild>
              <div
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                className={`tab${active ? " active" : ""}${tab.pinned ? " pinned" : ""}${dragId === tab.id ? " dragging" : ""}`}
                title={tooltip}
                draggable
                onDragStart={(event) => {
                  setDragId(tab.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-assets-toolbox-tab", tab.id);
                }}
                onDragEnd={() => setDragId(null)}
                onDragOver={(event) => {
                  if (dragId) event.preventDefault();
                }}
                onDrop={(event) => {
                  if (!dragId || dragId === tab.id) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const dragged = tabs.find((item) => item.id === dragId);
                  if (dragged) onMove(dragged, index);
                  setDragId(null);
                }}
                onMouseDown={(event) => {
                  // Stop middle-click autoscroll so it can close the tab.
                  if (event.button === 1) event.preventDefault();
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    onClose(tab);
                  }
                }}
                onClick={() => onActivate(tab)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onActivate(tab);
                  } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                    event.preventDefault();
                    const step = event.key === "ArrowRight" ? 1 : -1;
                    const next = tabs[(index + step + tabs.length) % tabs.length];
                    if (next) onActivate(next);
                  } else if (event.key === "Delete") {
                    event.preventDefault();
                    onClose(tab);
                  }
                }}
              >
                <span className="tab-icon">
                  <TabGlyph icon={description.icon} />
                </span>
                <span className="tab-title">{description.title}</span>
                {showProject ? <span className="tab-project">{showProject}</span> : null}
                {tab.pinned ? (
                  <button
                    type="button"
                    className="tab-action tab-pin"
                    aria-label={`Unpin ${description.title}`}
                    title="Unpin"
                    tabIndex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onTogglePin(tab);
                    }}
                  >
                    <Pin size={12} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="tab-action tab-close"
                    aria-label={`Close ${description.title}`}
                    title="Close (Ctrl+W)"
                    tabIndex={-1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onClose(tab);
                    }}
                  >
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
            </ContextMenu.Trigger>
            <ContextMenu.Portal>
              <ContextMenu.Content className="menu-content">
                <ContextMenu.Item className="menu-item" onSelect={() => onClose(tab)}>
                  <span className="menu-item-label">Close</span>
                  <span className="menu-item-shortcut">Ctrl+W</span>
                </ContextMenu.Item>
                <ContextMenu.Item className="menu-item" onSelect={() => onCloseOthers(tab)}>
                  <span className="menu-item-label">Close others</span>
                </ContextMenu.Item>
                <ContextMenu.Item
                  className="menu-item"
                  disabled={index === tabs.length - 1}
                  onSelect={() => onCloseToRight(tab)}
                >
                  <span className="menu-item-label">Close to the right</span>
                </ContextMenu.Item>
                <ContextMenu.Item className="menu-item" onSelect={onCloseAll}>
                  <span className="menu-item-label">Close all unpinned</span>
                </ContextMenu.Item>
                <ContextMenu.Separator className="menu-separator" />
                <ContextMenu.Item className="menu-item" onSelect={() => onTogglePin(tab)}>
                  <span className="menu-item-label">{tab.pinned ? "Unpin" : "Pin"}</span>
                </ContextMenu.Item>
                {description.projectId ? (
                  <ContextMenu.Item
                    className="menu-item"
                    onSelect={() => onCopyAgentPrompt(description.projectId!)}
                  >
                    <span className="menu-item-label">Copy prompt for agent</span>
                  </ContextMenu.Item>
                ) : null}
              </ContextMenu.Content>
            </ContextMenu.Portal>
          </ContextMenu.Root>
        );
      })}
      <div
        className="tabstrip-fill"
        onDragOver={(event) => {
          if (dragId) event.preventDefault();
        }}
        onDrop={(event) => {
          const dragged = tabs.find((item) => item.id === dragId);
          if (!dragged) return;
          event.preventDefault();
          onMove(dragged, tabs.length - 1);
          setDragId(null);
        }}
      />
    </div>
  );
}
