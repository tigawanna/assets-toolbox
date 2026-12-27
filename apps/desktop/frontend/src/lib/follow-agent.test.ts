// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("./v3-bridge", () => ({ wailsBridgeReady: Promise.resolve(true) }));

import {
  isFollowingAgent,
  loadFollowingAgent,
  openPagesForAgent,
  setFollowingAgent,
} from "./follow-agent";

let listeners: Map<string, (...data: unknown[]) => void>;

beforeEach(() => {
  localStorage.clear();
  listeners = new Map();
  vi.stubGlobal("runtime", {
    EventsOn: (name: string, callback: (...data: unknown[]) => void) => {
      listeners.set(name, callback);
      return () => listeners.delete(name);
    },
    EventsEmit: vi.fn(),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as Window & { go?: unknown }).go;
});

describe("follow agent", () => {
  it("is on until turned off, and saves a real boolean for Go to read", async () => {
    vi.useFakeTimers();
    (window as Window & { go?: unknown }).go = { main: { App: {} } };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => "{}" });
    vi.stubGlobal("fetch", fetchMock);
    expect(isFollowingAgent()).toBe(true);

    setFollowingAgent(false);
    expect(isFollowingAgent()).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1].body as string);
    expect(body.values["assets-toolbox-follow-agent"]).toBe(false);
  });

  it("shows the saved setting after launch", async () => {
    (window as Window & { go?: unknown }).go = { main: { App: {} } };
    const settings = { "assets-toolbox-follow-agent": false };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ schemaVersion: 1, settings }),
      }),
    );
    await loadFollowingAgent();
    expect(isFollowingAgent()).toBe(false);
  });

  it("opens the page an agent is about to edit", async () => {
    const open = vi.fn();
    const stop = openPagesForAgent(open);
    await Promise.resolve();
    await Promise.resolve();
    listeners.get("agent:edit")?.({ projectId: "p_1234567890ab", page: "og" });
    listeners.get("agent:edit")?.({ projectId: "../settings", page: "og" });
    listeners.get("agent:edit")?.({ projectId: "p_1234567890ab", page: "../../settings" });
    expect(open.mock.calls).toEqual([["/projects/p_1234567890ab/og", "og"]]);
    stop();
    expect(listeners.has("agent:edit")).toBe(false);
  });
});
