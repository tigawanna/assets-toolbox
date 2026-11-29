// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  CHANGELOG,
  hasUnseenChangelog,
  latestReleaseVersion,
  markChangelogSeen,
} from "./changelog";

beforeEach(() => {
  localStorage.clear();
});

describe("changelog", () => {
  it("exposes the newest shipped release", () => {
    expect(latestReleaseVersion()).toBe(CHANGELOG[0]?.version);
  });

  it("flags a release until the user opens What's new", () => {
    const version = latestReleaseVersion();
    expect(hasUnseenChangelog(version)).toBe(true);
    markChangelogSeen(version);
    expect(hasUnseenChangelog(version)).toBe(false);
  });

  it("does not badge versions that are not in the release notes", () => {
    expect(hasUnseenChangelog("")).toBe(false);
    expect(hasUnseenChangelog("0.1.0")).toBe(false);
  });
});
