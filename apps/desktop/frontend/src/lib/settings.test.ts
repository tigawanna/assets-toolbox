import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  applyGlobalSettings,
  loadGlobalSettings,
  SETTINGS_APPLIED_EVENT,
} from "./settings";

beforeEach(() => {
  (window as Window & { go?: unknown }).go = { main: { App: {} } };
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as Window & { go?: unknown }).go;
  localStorage.clear();
});

describe("global settings client", () => {
  it("loads stored values from the JSON file", async () => {
    const values = { "assets-toolbox-theme": "dark", "assets-toolbox-ui-scale": 1.2 };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ schemaVersion: 1, settings: values }),
      }),
    );

    expect(await loadGlobalSettings()).toEqual(values);
  });

  it("replays values into the localStorage mirror without re-syncing them", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const listener = vi.fn();
    window.addEventListener(SETTINGS_APPLIED_EVENT, listener);

    const applied = applyGlobalSettings({
      "assets-toolbox-theme": "dark",
      "assets-toolbox-sidebar": "collapsed",
      "assets-toolbox-ui-scale": 1.2,
      "unknown-key": "ignored",
    });

    expect(localStorage.getItem("assets-toolbox-theme")).toBe("dark");
    expect(localStorage.getItem("assets-toolbox-sidebar")).toBe("collapsed");
    expect(localStorage.getItem("assets-toolbox-ui-scale")).toBe("1.2");
    expect(localStorage.getItem("unknown-key")).toBeNull();
    expect(applied).toEqual({ appearance: true, customThemes: false, sidebar: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    window.removeEventListener(SETTINGS_APPLIED_EVENT, listener);
  });
});
