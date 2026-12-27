// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import App from "../src/App";
import type { SvgComposeCapabilities } from "../src/lib/capabilities";
import type { WorkspaceDocument, WorkspaceInput } from "../src/lib/workspace";

const PROJECT_ID = "p_a1b2c3d4e5f6";
const local: WorkspaceDocument = {
  id: "local",
  name: "Untitled",
  svg: '<rect width="10" height="10"/>',
  viewport: { zoom: 1, tx: 0, ty: 0 },
  updatedAt: new Date().toISOString(),
};

const roots: Array<{ root: Root; host: HTMLElement }> = [];

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  vi.restoreAllMocks();
});

describe("App project scoping", () => {
  it("passes the project id through workspace resolution, load and save", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const id = vi.fn(async (projectId?: string) => projectId ?? "");
    const load = vi.fn(async () => null);
    const save = vi.fn(async (document: WorkspaceInput, workspaceId?: string) => ({
      ...document,
      id: workspaceId ?? "",
      updatedAt: new Date().toISOString(),
    }));
    // A local-only document makes App push the restored drawing back up.
    const backupLoad = vi.fn(() => local);
    const backupSave = vi.fn(
      (_document: WorkspaceInput, _options?: { workspaceId?: string; updatedAt?: string }) => local,
    );
    const capabilities: SvgComposeCapabilities = {
      workspace: { id, load, save },
      backup: { load: backupLoad, save: backupSave },
      lifecycle: {},
    };

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push({ root, host });
    await act(async () => {
      root.render(createElement(App, { capabilities, projectId: PROJECT_ID, embedded: true }));
    });

    await vi.waitFor(() => {
      expect(save).toHaveBeenCalled();
    });
    expect(id).toHaveBeenCalledWith(PROJECT_ID);
    expect(load).toHaveBeenCalledWith(PROJECT_ID);
    expect(backupLoad).toHaveBeenCalledWith(PROJECT_ID);
    expect(save.mock.calls[0]?.[1]).toBe(PROJECT_ID);
    expect(backupSave.mock.calls.at(-1)?.[1]).toMatchObject({ workspaceId: PROJECT_ID });
  });

  it("shows a drawing an agent saved, and undo brings the old one back", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let stored: WorkspaceDocument = { ...local, id: PROJECT_ID };
    let changed = () => {};
    const stop = vi.fn();
    const save = vi.fn(async (document: WorkspaceInput) => ({
      ...document,
      id: PROJECT_ID,
      updatedAt: new Date().toISOString(),
    }));
    const capabilities: SvgComposeCapabilities = {
      workspace: {
        id: async () => PROJECT_ID,
        load: async () => stored,
        save,
        subscribe: (_id, onChange) => {
          changed = onChange;
          return stop;
        },
      },
      backup: { load: () => null, save: () => null },
      lifecycle: {},
    };
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    roots.push({ root, host });
    await act(async () => {
      root.render(createElement(App, { capabilities, projectId: PROJECT_ID, embedded: true }));
    });
    await vi.waitFor(() => expect(host.querySelector("rect[width='10']")).toBeTruthy());

    stored = {
      ...stored,
      svg: '<circle r="7" fill="#5a0f1c"/>',
      updatedAt: "2099-01-01T00:00:00.000Z",
    };
    await act(async () => changed());
    await vi.waitFor(() => expect(host.querySelector("circle[r='7']")).toBeTruthy());
    expect(host.querySelector("rect[width='10']")).toBeNull();
    // Showing it is not an edit: nothing is written back over the agent's work.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(save).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });
    expect(host.querySelector("rect[width='10']")).toBeTruthy();

    await act(async () => root.unmount());
    expect(stop).toHaveBeenCalled();
  });
});
