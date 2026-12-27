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
    version: "0.3.0",
    date: "2026-12-27",
    headline: "Design together with your agent",
    groups: [
      {
        title: "Working with agents",
        items: [
          "Watch an agent work on the Screenshot Studio board you have open: the canvas moves to each layer, marks it and glides it into place. Connect it from the MCP page.",
          "Say you want to watch and it works on screen. Say you only need the files and it works in the background, then exports them.",
          "Step in at any time. An agent cannot overwrite a layer you just changed, and undo takes back a whole group of its edits.",
          "Right-click a layer, slice or strip and choose Copy ID for agent to point an agent at exactly that one.",
          "Agents can look at a picture of the result, so they can catch clipped or overlapping text themselves.",
          "Follow agent opens the page an agent is about to edit, in every tool. Turn it off in the View menu or the status bar.",
          "Agents can also lay out social cards, draw in Icon Compose and make sounds.",
        ],
      },
      {
        title: "Added",
        items: [
          "The window reopens as you left it: same size, and maximised or full screen if it was.",
          "Sidebars you close in Screenshot Studio and Icon Compose stay closed.",
          "OG Images has its own page and six new templates. Cards save as you work.",
          "Clone a phone strip for tablet or Chromebook in Screenshot Studio.",
          "Expo Assets makes the 512 × 512 icon Google Play asks for.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Exports are plain files in the project folder, never a ZIP.",
          "Tablet sizes in Screenshot Studio are 1440 × 2560 and 2560 × 1440, which Google Play accepts.",
        ],
      },
      {
        title: "Fixed",
        items: [
          "Undo no longer wipes a board an agent replaced.",
          "Every open page shows an agent's edits as they happen, without a reload, and keeps your own unsaved changes.",
          "Pages with embedded pictures over 1 MB save again.",
          "Expo Assets keeps the files it generated when you leave the page.",
          "A Screenshot Studio board opens again after switching tabs, and one that cannot be opened no longer blocks the app.",
          "Shift + scroll moves the canvas sideways, and the Clone menu is no longer cut off.",
        ],
      },
    ],
  },
  {
    version: "0.2.15",
    date: "2026-12-26",
    headline: "Updates that get through",
    groups: [
      {
        title: "Fixed",
        items: [
          "Update checks work when GitHub refuses them with a 403 error.",
          "Updates download on slow connections: they now have 15 minutes instead of 30 seconds.",
        ],
      },
    ],
  },
  {
    version: "0.2.14",
    date: "2026-12-26",
    headline: "Bigger agent requests, cleaner PNGs",
    groups: [
      {
        title: "Fixed",
        items: [
          "Agents can send boards with real screenshots over MCP, up to 64 MB a request.",
          "Screenshot Studio exports PNGs without an alpha channel when nothing in them is see-through.",
          "Pinching in Screenshot Studio zooms the board on Linux, not the whole window.",
        ],
      },
    ],
  },
  {
    version: "0.2.11",
    date: "2026-12-22",
    headline: "Expo and Brand Assets in every install",
    groups: [
      {
        title: "Added",
        items: [
          "Brand Assets writes a README beside the files, with where to put them in Next.js, TanStack Start, Vite and plain HTML.",
        ],
      },
      {
        title: "Changed",
        items: [
          "Save all in Expo Assets and Brand Assets writes the files into the project folder, not a ZIP.",
        ],
      },
      {
        title: "Fixed",
        items: ["Expo Assets and Brand Assets work in installed builds, with no Node.js needed."],
      },
    ],
  },
  {
    version: "0.2.8",
    date: "2026-12-15",
    headline: "Chrome Web Store images",
    groups: [
      {
        title: "Added",
        items: [
          "Web Store Shots: crop or compose listing screenshots and promo tiles at the exact Chrome Web Store sizes.",
        ],
      },
      {
        title: "Changed",
        items: ["The project file picker is a thumbnail grid that sorts by newest, name or size."],
      },
    ],
  },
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
