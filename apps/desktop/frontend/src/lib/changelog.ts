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
