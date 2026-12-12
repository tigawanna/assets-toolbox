import { describe, expect, it } from "vite-plus/test";

import { describeTab } from "./tab-labels";
import {
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  closeTabsToRight,
  cycleTab,
  emptyTabsState,
  moveTab,
  openPath,
  parseTabsState,
  popClosed,
  tabKey,
  togglePin,
  type TabsState,
} from "./tabs";

const A = "p_aaaaaaaaaaaaaaaaaaaaaa";
const B = "p_bbbbbbbbbbbbbbbbbbbbbb";

function open(...paths: string[]): TabsState {
  return paths.reduce(openPath, emptyTabsState);
}

const paths = (state: TabsState) => state.tabs.map((tab) => tab.path);
const activePath = (state: TabsState) => state.tabs.find((tab) => tab.id === state.activeId)?.path;

describe("tabs", () => {
  it("keys tabs by pathname, ignoring search and trailing slash", () => {
    expect(tabKey("/projects/x/compose?returnTo=y")).toBe("/projects/x/compose");
    expect(tabKey("/help/")).toBe("/help");
    expect(tabKey("/")).toBe("/");
  });

  it("activates an existing tab instead of opening a duplicate", () => {
    let state = open("/", `/projects/${A}/compose`, `/projects/${A}/brand`);
    state = openPath(state, `/projects/${A}/compose?replayTour=1`);
    expect(state.tabs).toHaveLength(3);
    expect(activePath(state)).toBe(`/projects/${A}/compose?replayTour=1`);
  });

  it("opens new tabs right after the active one", () => {
    let state = open("/", "/help", "/mcp");
    state = openPath(state, "/help");
    state = openPath(state, "/feedback");
    expect(paths(state)).toEqual(["/", "/help", "/feedback", "/mcp"]);
  });

  it("keeps tabs from several projects side by side", () => {
    const state = open(`/projects/${A}/compose`, `/projects/${B}/compose`);
    expect(paths(state)).toEqual([`/projects/${A}/compose`, `/projects/${B}/compose`]);
  });

  it("moves to the right neighbour when the active tab closes, else left", () => {
    let state = open("/a", "/b", "/c");
    state = openPath(state, "/b");
    expect(activePath(closeTab(state, state.activeId!))).toBe("/c");
    state = openPath(state, "/c");
    expect(activePath(closeTab(state, state.activeId!))).toBe("/b");
  });

  it("pins to the front and keeps pinned tabs through close others / close all", () => {
    let state = open("/a", "/b", "/c", "/d");
    const c = state.tabs[2]!.id;
    state = togglePin(state, c);
    expect(paths(state)).toEqual(["/c", "/a", "/b", "/d"]);
    expect(state.tabs[0]!.pinned).toBe(true);

    const b = state.tabs.find((tab) => tab.path === "/b")!.id;
    expect(paths(closeOtherTabs(state, b))).toEqual(["/c", "/b"]);
    expect(activePath(closeOtherTabs(state, b))).toBe("/b");

    const all = closeAllTabs(state);
    expect(paths(all)).toEqual(["/c"]);
    expect(activePath(all)).toBe("/c");
  });

  it("never opens a new tab in front of pinned tabs", () => {
    let state = open("/a", "/b");
    state = togglePin(state, state.tabs[1]!.id);
    state = openPath(state, "/a");
    state = openPath(state, "/z");
    expect(paths(state)).toEqual(["/b", "/a", "/z"]);
  });

  it("closes unpinned tabs to the right", () => {
    const state = open("/a", "/b", "/c", "/d");
    expect(paths(closeTabsToRight(state, state.tabs[1]!.id))).toEqual(["/a", "/b"]);
  });

  it("reorders within the tab's own group", () => {
    let state = open("/a", "/b", "/c");
    state = togglePin(state, state.tabs[0]!.id);
    const c = state.tabs[2]!.id;
    expect(paths(moveTab(state, c, 0))).toEqual(["/a", "/c", "/b"]);
    expect(paths(moveTab(state, state.tabs[0]!.id, 2))).toEqual(["/a", "/b", "/c"]);
  });

  it("cycles through tabs with wrap-around", () => {
    const state = open("/a", "/b", "/c");
    expect(cycleTab(state, 1)?.path).toBe("/a");
    expect(cycleTab(state, -1)?.path).toBe("/b");
  });

  it("reopens the most recently closed tab that is not already open", () => {
    let state = open("/a", "/b", "/c");
    state = closeTab(state, state.tabs[1]!.id);
    state = closeTab(state, state.tabs[1]!.id);
    state = openPath(state, "/c");
    const first = popClosed(state);
    expect(first.path).toBe("/b");
    expect(popClosed(first.state).path).toBeNull();
  });

  it("parses stored state defensively", () => {
    expect(parseTabsState("not json")).toEqual(emptyTabsState);
    const parsed = parseTabsState(
      JSON.stringify({
        tabs: [
          { id: "1", path: "/a", pinned: false },
          { id: "2", path: "/a?x=1", pinned: false },
          { id: "3", path: "/b", pinned: true },
          { id: "4", path: "relative", pinned: false },
          { nope: true },
        ],
        activeId: "missing",
        closed: ["/c", 4],
      }),
    );
    expect(parsed.tabs.map((tab) => tab.id)).toEqual(["3", "1"]);
    expect(parsed.activeId).toBe("3");
    expect(parsed.closed).toEqual(["/c"]);
  });
});

describe("describeTab", () => {
  const names = new Map([[A, "last-mile"]]);

  it("labels tools, project overviews and system pages", () => {
    expect(describeTab(`/projects/${A}/compose`, names)).toMatchObject({
      title: "Icon Compose",
      projectId: A,
    });
    expect(describeTab(`/projects/${A}`, names).title).toBe("last-mile");
    expect(describeTab(`/projects/${A}/settings`, names).title).toBe("Settings");
    expect(describeTab("/").title).toBe("Projects");
    expect(describeTab("/whats-new").title).toBe("What's new");
    expect(describeTab("/help/compose").title).toBe("Help: Icon Compose");
  });
});
