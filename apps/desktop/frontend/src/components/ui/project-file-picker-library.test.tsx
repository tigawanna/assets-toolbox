import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import type { AssetRecord } from "../../lib/projects/types";
import {
  acceptsLibraryAsset,
  libraryAssetSource,
  sortLibraryAssets,
} from "./project-file-picker-library";

const asset = (overrides: Partial<AssetRecord>): AssetRecord =>
  ({
    id: "a_1",
    projectId: "p_demo01",
    name: "logo.png",
    mime: "image/png",
    bytes: 3,
    hash: "h",
    kind: "generated",
    tags: [],
    refs: [],
    createdAt: "2026-12-01T00:00:00Z",
    ...overrides,
  }) as AssetRecord;

const ASSETS = [
  asset({ id: "a_old" as AssetRecord["id"], name: "old.png", createdAt: "2026-12-01T00:00:00Z" }),
  asset({
    id: "a_svg" as AssetRecord["id"],
    name: "mark.svg",
    mime: "image/svg+xml",
    createdAt: "2026-12-10T00:00:00Z",
    origin: { tool: "ai" },
  }),
  asset({ id: "a_zip" as AssetRecord["id"], name: "export.zip", mime: "application/zip" }),
];

vi.mock("../../lib/projects/client", () => ({
  getActiveProjectId: () => "p_demo01",
  getProjectClient: () => ({
    listAssets: async () => ASSETS,
    getAssetBlob: async () => "PHN2Zy8+",
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("project assets source", () => {
  it("filters by what the tool accepts and lists newest first", () => {
    expect(
      ASSETS.filter((item) => acceptsLibraryAsset(item, "svg")).map((item) => item.name),
    ).toEqual(["mark.svg"]);
    expect(
      sortLibraryAssets(ASSETS.filter((item) => acceptsLibraryAsset(item, "images"))).map(
        (item) => item.name,
      ),
    ).toEqual(["mark.svg", "old.png"]);
  });

  it("labels an asset by the tool that made it", () => {
    expect(libraryAssetSource(ASSETS[1]!)).toBe("AI Generate");
    expect(libraryAssetSource(ASSETS[0]!)).toBe("Generated");
  });

  it("opens on the project's saved assets and imports the one picked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ roots: [{ id: "project", label: "Project folder", path: "/p" }] }),
      })),
    );
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onPick = vi.fn();
    await act(async () => {
      root.render(
        createElement((await import("./project-file-picker")).ProjectFilePicker, {
          options: { accept: "svg", multiple: false },
          onCancel: vi.fn(),
          onPick,
        }),
      );
    });

    const tabs = Array.from(host.querySelectorAll(".pfp-roots button"));
    expect(tabs[0]?.textContent).toContain("Project assets");
    expect(tabs[0]?.className).toContain("active");
    expect(host.textContent).toContain("mark.svg");
    expect(host.textContent).not.toContain("old.png");

    const entry = host.querySelector<HTMLButtonElement>(".pfp-asset");
    await act(async () => entry?.click());
    const importButton = Array.from(host.querySelectorAll("button")).find((button) =>
      button.textContent?.startsWith("Import"),
    );
    await act(async () => importButton?.click());

    expect(onPick).toHaveBeenCalledWith([
      { name: "mark.svg", mime: "image/svg+xml", dataURL: "data:image/svg+xml;base64,PHN2Zy8+" },
    ]);
    root.unmount();
  });
});
