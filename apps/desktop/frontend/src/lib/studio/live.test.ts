// @vitest-environment jsdom

import { defaultBoard, type StudioSnapshot } from "@tigawanna/screenshot-studio/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { subscribeToStudio } from "./live";

const PROJECT_ID = "p_1234567890ab";

function snapshot(name: string): StudioSnapshot {
  return { board: defaultBoard(name), nodes: [], events: [], assets: [] };
}

let listeners: Map<string, (...data: unknown[]) => void>;
let EventsEmit: ReturnType<typeof vi.fn>;

beforeEach(() => {
  listeners = new Map();
  EventsEmit = vi.fn();
  vi.stubGlobal("runtime", {
    EventsOn: (name: string, callback: (...data: unknown[]) => void) => {
      listeners.set(name, callback);
      return () => listeners.delete(name);
    },
    EventsEmit,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const change = (projectId = PROJECT_ID) => listeners.get("studio:changed")?.({ projectId });

describe("subscribeToStudio", () => {
  it("watches the board and loads it when Go reports a change", async () => {
    const load = vi.fn(async () => snapshot("From the agent"));
    const onChange = vi.fn();
    const stop = subscribeToStudio(PROJECT_ID, load, onChange);
    expect(EventsEmit).toHaveBeenCalledWith("studio:watch", PROJECT_ID);

    change("p_000000000000");
    expect(load).not.toHaveBeenCalled();

    change();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.calls[0]?.[0].board.name).toBe("From the agent");

    stop();
    expect(EventsEmit).toHaveBeenLastCalledWith("studio:unwatch", PROJECT_ID);
    expect(listeners.has("studio:changed")).toBe(false);
  });

  it("ends a burst of changes on the last state", async () => {
    let release = () => {};
    const load = vi
      .fn<() => Promise<StudioSnapshot>>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (release = () => resolve(snapshot("First")))),
      )
      .mockResolvedValue(snapshot("Last"));
    const onChange = vi.fn();
    subscribeToStudio(PROJECT_ID, load, onChange);
    change();
    change();
    change();
    release();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(load).toHaveBeenCalledTimes(2);
    expect(onChange.mock.calls[1]?.[0].board.name).toBe("Last");
  });

  it("retries a failed load", async () => {
    vi.useFakeTimers();
    const load = vi
      .fn<() => Promise<StudioSnapshot>>()
      .mockRejectedValueOnce(new Error("busy"))
      .mockResolvedValue(snapshot("Recovered"));
    const onChange = vi.fn();
    subscribeToStudio(PROJECT_ID, load, onChange);
    change();
    await vi.advanceTimersByTimeAsync(1100);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("does nothing in the browser preview", () => {
    vi.stubGlobal("runtime", undefined);
    const stop = subscribeToStudio(PROJECT_ID, vi.fn(), vi.fn());
    expect(() => stop()).not.toThrow();
  });
});
