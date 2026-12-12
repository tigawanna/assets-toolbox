/**
 * User-facing release notes. Kept in sync with the root CHANGELOG.md; the
 * desktop app reads this directly so "What's new" works without a network call.
 */

export type ChangelogGroup = {
  title: string;
  items: string[];
};

export type ChangelogRelease = {
  version: string;
  date: string;
  headline: string;
  groups: ChangelogGroup[];
};

export const CHANGELOG: ChangelogRelease[] = [
  {
    version: "0.2.7",
    date: "2026-12-12",
    headline: "Reference images in AI Generate",
    groups: [
      {
        title: "Added",
        items: [
          "Attach up to 6 reference images to an AI Generate prompt: add, paste or drop them. Large images are compressed automatically.",
        ],
      },
      {
        title: "Changed",
        items: [
          "A new AI Generate layout: one prompt box with example ideas, a model chip for provider, model and keys, and the images generated in this project.",
        ],
      },
    ],
  },
  {
    version: "0.2.6",
    date: "2026-12-12",
    headline: "Tabs, menus and Brand Assets that stay put",
    groups: [
      {
        title: "Added",
        items: [
          "Editor-style tabs: keep several tools and projects open and switch between them. Tabs come back on relaunch; right-click to pin or close others.",
          "A menu bar (File, Edit, View, Go, Help) and a status bar with the current project, its folder and the agent prompt.",
          "New shortcuts: Ctrl+W, Ctrl+Shift+T, Ctrl+Tab, Alt+1–7 for tools, Alt+←/→, Ctrl+Shift+O and Ctrl+,. Press ? to see them all.",
          "Edit menu Undo, Cut, Copy and Paste work inside Icon Compose, Screenshot Studio and the social-card editor.",
          "Regenerate one Brand Assets section (Icons, Social card or Web manifest) at a time, and remove single files from the board.",
          "Select a whole group of project assets at once with the checkbox on its heading.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Brand Assets keeps what you generate: files are saved to the project right away and stay on the board, with the agent prompt, when you come back.",
          "The agent hand-off prompt points at the real file paths in your project and lists the <head> tags to add, including og:image.",
        ],
      },
    ],
  },
  {
    version: "0.2.5",
    date: "2026-12-11",
    headline: "Saved assets you can find",
    groups: [
      {
        title: "Changed",
        items: [
          "Saved assets are grouped by tool in the project folder (brand-assets, icon-compose, ai-generate…) and keep readable names like favicon-32x32.png. Existing projects move over automatically.",
        ],
      },
      {
        title: "Added",
        items: [
          "Delete a file straight from the project assets preview, with a confirmation step.",
          "The social-card editor can place an image from your project's assets.",
        ],
      },
    ],
  },
  {
    version: "0.2.4",
    date: "2026-12-11",
    headline: "AI Generate, and undo you can rely on",
    groups: [
      {
        title: "Added",
        items: [
          "AI Generate tool: create assets with Gemini or OpenRouter and send them straight into Icon Compose.",
          "Dropping image files onto the app imports them; unsupported files are skipped.",
          "On Linux the app installs its own menu entry and icon, so a downloaded binary works without the install script.",
          "New Project fills in the project name from the folder you pick.",
          "Project folders include a README and a link to the app, so anyone who finds them knows what opens them.",
          "Import windows open on a Project assets tab, so anything saved in the project drops straight into the tool you're using.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Icon Compose: Ctrl+Z and Ctrl+Y work right after using the inspector, and a whole slider or colour drag undoes in one step.",
          "Icon Compose: undo keeps your selection and skips steps that changed nothing.",
          "Icon Compose: clicking or double-clicking a neighbouring icon switches to it instead of staying stuck until Escape.",
          "Brand Assets social-card editor: undo and redo work after using its sliders and colour pickers.",
          "Linux: the dock shows the app icon instead of a generic one.",
          "Linux: Ctrl+Z and Ctrl+Shift+Z now undo and redo in the editors, not just in text fields.",
          "Icon Compose: the tool buttons respond to clicks again.",
          "“Open folder” after saving opens the folder holding the file instead of showing an error.",
        ],
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-11-30",
    headline: "Updates that install themselves",
    groups: [
      {
        title: "Added",
        items: [
          "Automatic updates from GitHub Releases — a quiet check on launch and every six hours, with checksum verification before install.",
          "Feedback page with bug, idea and docs links that attach your version and platform to the GitHub issue.",
          "Release install instructions and one swappable asset per platform.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Desktop shell moved to Wails v3, including the new runtime bindings and updater.",
          "GitHub Actions updated to Node 24-compatible major versions.",
        ],
      },
    ],
  },
  {
    version: "0.1.2",
    date: "2026-11-29",
    headline: "Projects, polish and a new site",
    groups: [
      {
        title: "Added",
        items: [
          "Project-folder import browser, shadcn-styled selects and broader desktop polish.",
          "A marketing site covering the tools, desktop app and workflow.",
        ],
      },
      {
        title: "Changed",
        items: ["Dependency updates, including image-size and Echo security patches."],
      },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-11-29",
    headline: "The first desktop release",
    groups: [
      {
        title: "Added",
        items: [
          "Local projects with six asset tools, MCP support, appearance settings and named custom themes.",
          "Copyable development error reports with stack traces.",
        ],
      },
    ],
  },
];

const SEEN_KEY = "assets-toolbox-changelog-version";

export function latestReleaseVersion(): string {
  return CHANGELOG[0]?.version ?? "";
}

/** True only for a shipped version the user has not opened in "What's new" yet. */
export function hasUnseenChangelog(version: string): boolean {
  if (!version || !CHANGELOG.some((entry) => entry.version === version)) return false;
  try {
    return localStorage.getItem(SEEN_KEY) !== version;
  } catch {
    return false;
  }
}

export function markChangelogSeen(version: string): void {
  if (!version) return;
  try {
    localStorage.setItem(SEEN_KEY, version);
  } catch {
    // A blocked localStorage must never break navigation.
  }
}
