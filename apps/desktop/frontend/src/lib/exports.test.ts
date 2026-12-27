import { describe, expect, it, vi } from "vite-plus/test";

import { bytesDataUrl, saveProjectExport, saveProjectExports, textDataUrl } from "./exports";
import { subscribeToToasts } from "./toast";

describe("export data URLs", () => {
  it("encodes text and bytes", () => {
    expect(textDataUrl("image/svg+xml", "<svg />")).toBe("data:image/svg+xml;base64,PHN2ZyAvPg==");
    expect(bytesDataUrl("application/zip", new Uint8Array([0, 1, 2]))).toBe(
      "data:application/zip;base64,AAEC",
    );
  });
});

describe("saveProjectExport", () => {
  it("writes through the native binding and reports the saved path", async () => {
    const save = vi.fn().mockResolvedValue("/work/app/compose.svg");
    (window as Window & { go?: unknown }).go = {
      main: { App: { SaveProjectExport: save } },
    };
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);
    try {
      const dataURL = textDataUrl("image/svg+xml", "<svg />");
      const path = await saveProjectExport(
        "p_c8e9b143c416",
        "compose",
        "compose.svg",
        dataURL,
        "SVG saved",
      );

      expect(path).toBe("/work/app/compose.svg");
      expect(save).toHaveBeenCalledWith("p_c8e9b143c416", "compose", "compose.svg", dataURL);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ title: "SVG saved", path: "/work/app/compose.svg" }),
      );
    } finally {
      unsubscribe();
      delete (window as Window & { go?: unknown }).go;
    }
  });

  it("falls back to browser downloads when there is no native binding", async () => {
    delete (window as Window & { go?: unknown }).go;
    await expect(
      saveProjectExport("p_c8e9b143c416", "studio", "a.png", "AAAA"),
    ).resolves.toBeNull();
  });
});

describe("saveProjectExports", () => {
  it("writes each file separately and reports their folder once", async () => {
    const save = vi.fn((_project: string, _tool: string, name: string) =>
      Promise.resolve(`/work/app/${name}`),
    );
    (window as Window & { go?: unknown }).go = {
      main: { App: { SaveProjectExport: save } },
    };
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);
    try {
      const folder = await saveProjectExports(
        "p_c8e9b143c416",
        "studio",
        [
          { name: "board-01.png", dataUrl: "data:image/png;base64,AAAA" },
          { name: "board-02.png", dataUrl: "data:image/png;base64,BBBB" },
        ],
        "Screenshots saved",
      );

      expect(folder).toBe("/work/app");
      expect(save.mock.calls.map((call) => call[2])).toEqual(["board-01.png", "board-02.png"]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Screenshots saved", path: "/work/app" }),
      );
    } finally {
      unsubscribe();
      delete (window as Window & { go?: unknown }).go;
    }
  });

  it("falls back to browser downloads when there is no native binding", async () => {
    delete (window as Window & { go?: unknown }).go;
    await expect(
      saveProjectExports("p_c8e9b143c416", "studio", [{ name: "a.png", dataUrl: "AAAA" }]),
    ).resolves.toBeNull();
  });
});
