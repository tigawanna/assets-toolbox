// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import App from "../src/App";
import { Stage } from "../src/canvas/stage";
import type { SvgComposeCapabilities } from "../src/lib/capabilities";

const SVG_FILE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
  '<g data-name="Art"><rect id="box" x="2" y="2" width="20" height="20"/></g></svg>';

const DOCUMENT = {
  id: "local",
  name: "Untitled",
  svg: '<g id="art" data-name="Art"><rect id="box" x="2" y="2" width="20" height="20"/></g>',
  viewport: { zoom: 1, tx: 0, ty: 0 },
  updatedAt: new Date().toISOString(),
};

const roots: Array<{ root: Root; host: HTMLElement }> = [];
const originalElementFromPoint = document.elementFromPoint?.bind(document);

afterEach(async () => {
  for (const { root, host } of roots.splice(0)) {
    await act(async () => root.unmount());
    host.remove();
  }
  document.elementFromPoint = originalElementFromPoint as typeof document.elementFromPoint;
  vi.restoreAllMocks();
});

const capabilities = (): SvgComposeCapabilities => ({
  workspace: {
    id: vi.fn(async () => "local"),
    load: vi.fn(async () => null),
    save: vi.fn(async (document) => ({
      ...document,
      id: "local",
      updatedAt: new Date().toISOString(),
    })),
  },
  backup: { load: vi.fn(() => DOCUMENT), save: vi.fn(() => DOCUMENT) },
  lifecycle: {},
});

async function renderApp() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  roots.push({ root, host });
  await act(async () => {
    root.render(createElement(App, { capabilities: capabilities(), embedded: true }));
  });
  await vi.waitFor(() => expect(host.querySelector('[data-name="Art"]')).toBeTruthy());
  return host;
}

function contextMenuButton(host: HTMLElement, label: string): HTMLButtonElement {
  const menu = host.querySelector(".node-context-menu");
  const button = Array.from(menu?.querySelectorAll("button") ?? []).find((item) =>
    item.textContent?.includes(label),
  );
  if (!button) throw new Error(`Context menu item not found: ${label}`);
  return button as HTMLButtonElement;
}

async function rightClick(host: HTMLElement, target: Element) {
  document.elementFromPoint = () => target;
  const canvas = host.querySelector(".canvas-area");
  await act(async () => {
    canvas?.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 90 }),
    );
  });
}

async function choose(host: HTMLElement, label: string) {
  const button = contextMenuButton(host, label);
  await act(async () => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("Stage context-menu helpers", () => {
  it("picks the document item under the pointer and ignores empty canvas", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const stage = new Stage(container);
    stage.importSvg(SVG_FILE, "art");

    const group = stage.docGroup.firstElementChild;
    const rect = stage.docGroup.querySelector("#box");
    expect(group?.id).toBeTruthy();

    document.elementFromPoint = () => rect;
    expect(stage.pickAt(10, 10)).toBe(group?.id ?? null);
    document.elementFromPoint = () => null;
    expect(stage.pickAt(10, 10)).toBeNull();

    container.remove();
    stage.destroy();
  });

  it("locks an item without hiding it from the context menu", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const stage = new Stage(container);
    stage.importSvg(SVG_FILE, "art");
    const id = stage.docGroup.firstElementChild?.id ?? "";
    stage.select(id);
    stage.toggleLock(id);

    expect(stage.getTree()[0]?.locked).toBe(true);
    expect(stage.selectedIds).toEqual([]);
    document.elementFromPoint = () => stage.docGroup.querySelector("#box");
    expect(stage.pickAt(10, 10)).toBe(id);

    stage.toggleLock(id);
    expect(stage.getTree()[0]?.locked).toBe(false);
    stage.undo();
    expect(stage.getTree()[0]?.locked).toBe(true);

    container.remove();
    stage.destroy();
  });
});

describe("Icon Compose canvas context menu", () => {
  it("offers the node actions and applies them to the right-clicked item", async () => {
    const host = await renderApp();
    await rightClick(host, host.querySelector("#box")!);

    const menu = host.querySelector(".node-context-menu");
    expect(menu).toBeTruthy();
    for (const label of ["Duplicate", "Lock", "Hide", "Bring to front", "Send to back", "Delete"]) {
      expect(contextMenuButton(host, label).disabled).toBe(false);
    }

    await choose(host, "Lock");
    expect(host.querySelector('[data-name="Art"]')?.getAttribute("data-locked")).toBe("true");
    expect(host.querySelector(".node-context-menu")).toBeNull();

    await rightClick(host, host.querySelector("#box")!);
    expect(contextMenuButton(host, "Unlock").disabled).toBe(false);
    expect(contextMenuButton(host, "Duplicate").disabled).toBe(true);
    await choose(host, "Unlock");
    expect(host.querySelector('[data-name="Art"]')?.hasAttribute("data-locked")).toBe(false);

    await rightClick(host, host.querySelector("#box")!);
    await choose(host, "Duplicate");
    expect(host.querySelectorAll('[data-name="Art"]')).toHaveLength(2);

    const first = host.querySelector('[data-name="Art"]');
    await rightClick(host, first!.querySelector("#box") ?? first!);
    await choose(host, "Delete");
    expect(host.querySelectorAll('[data-name="Art"]')).toHaveLength(1);
  });

  it("closes on Escape and on empty-canvas right-click", async () => {
    const host = await renderApp();
    await rightClick(host, host.querySelector("#box")!);
    expect(host.querySelector(".node-context-menu")).toBeTruthy();

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(host.querySelector(".node-context-menu")).toBeNull();

    await rightClick(host, host.querySelector(".canvas-area")!);
    expect(host.querySelector(".node-context-menu")).toBeNull();
  });
});
