import { findPackage, type PackageIconName } from "./catalog";

/** MCP/project tool slugs used in URLs, mapped to catalog package ids. */
export const TOOL_PACKAGE_BY_SLUG: Record<string, string> = {
  compose: "svg-compose",
  studio: "screenshot-studio",
  "web-store": "web-store",
  sound: "cabra-sound",
  expo: "expo-assets",
  brand: "brand-assets",
  og: "og-images",
  inspect: "social-inspect",
  ai: "ai-generate",
};

export type TabIcon =
  | { kind: "package"; name: PackageIconName }
  | {
      kind: "shell";
      name:
        | "projects"
        | "project"
        | "settings"
        | "logs"
        | "storage"
        | "help"
        | "mcp"
        | "news"
        | "feedback"
        | "page";
    };

export interface TabDescription {
  title: string;
  icon: TabIcon;
  /** Set for locations inside a project. */
  projectId?: string;
}

const SYSTEM_PAGES: Record<string, { title: string; icon: TabIcon }> = {
  settings: { title: "Settings", icon: { kind: "shell", name: "settings" } },
  logs: { title: "Logs", icon: { kind: "shell", name: "logs" } },
  storage: { title: "Storage", icon: { kind: "shell", name: "storage" } },
  mcp: { title: "MCP", icon: { kind: "shell", name: "mcp" } },
  help: { title: "Help", icon: { kind: "shell", name: "help" } },
  "whats-new": { title: "What's new", icon: { kind: "shell", name: "news" } },
  feedback: { title: "Feedback", icon: { kind: "shell", name: "feedback" } },
};

/** Works out a tab's label and icon from its location. */
export function describeTab(
  path: string,
  projectNames: ReadonlyMap<string, string> = new Map(),
): TabDescription {
  const pathname = path.split(/[?#]/)[0] ?? "/";
  const parts = pathname.split("/").filter(Boolean).map(decodeURIComponent);

  if (parts.length === 0) return { title: "Projects", icon: { kind: "shell", name: "projects" } };

  if (parts[0] === "projects" && parts[1]) {
    const projectId = parts[1];
    const section = parts[2];
    if (!section) {
      return {
        title: projectNames.get(projectId) ?? "Project",
        icon: { kind: "shell", name: "project" },
        projectId,
      };
    }
    const system = SYSTEM_PAGES[section];
    if (system) return { ...system, projectId };
    const tool = findPackage(TOOL_PACKAGE_BY_SLUG[section] ?? section);
    if (tool)
      return { title: tool.shortName, icon: { kind: "package", name: tool.icon }, projectId };
    return { title: section, icon: { kind: "shell", name: "page" }, projectId };
  }

  if (parts[0] === "help" && parts[1]) {
    return {
      title: `Help: ${findPackage(TOOL_PACKAGE_BY_SLUG[parts[1]] ?? parts[1])?.shortName ?? parts[1]}`,
      icon: { kind: "shell", name: "help" },
    };
  }

  const system = SYSTEM_PAGES[parts[0]!];
  if (system) return system;
  return { title: parts.at(-1) ?? pathname, icon: { kind: "shell", name: "page" } };
}
