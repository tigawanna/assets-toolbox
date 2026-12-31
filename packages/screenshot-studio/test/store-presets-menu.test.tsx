// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { AddStripsMenu, StripSizeMenu } from "../src/components/store-presets-menu";
import { findPreset } from "../src/lib/presets";
import { StudioPortalProvider } from "../src/ui/portal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let host: HTMLDivElement;
let root: Root;

const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(async () => find(id)!.click());

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("AddStripsMenu", () => {
  it("opens one store at a time and adds what was ticked in all of them on Enter", async () => {
    const onAdd = vi.fn();
    await act(async () =>
      root.render(
        <StudioPortalProvider embedded={false}>
          <AddStripsMenu onAdd={onAdd} onOpenUrl={() => {}} />
        </StudioPortalProvider>,
      ),
    );
    await click("add-strips");
    expect(find("preset-phone-portrait")).toBeNull();
    await click("store-play");
    expect(find("preset-wear")).toBeNull();
    await click("more-play");
    expect(find("preset-wear")).not.toBeNull();
    await click("preset-phone-portrait");
    await click("store-app-store");
    expect(find("preset-phone-portrait")).toBeNull();
    await click("preset-ipad-13");
    await act(async () => {
      find("preset-ipad-13")!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      );
    });
    expect(onAdd).toHaveBeenCalledExactlyOnceWith([
      { store: "play", presetId: "phone-portrait" },
      { store: "app-store", presetId: "ipad-13" },
    ]);
    expect(find("store-play")).toBeNull();
  });

  it("asks for a missing size through the host's browser", async () => {
    const onOpenUrl = vi.fn();
    await act(async () =>
      root.render(
        <StudioPortalProvider embedded={false}>
          <AddStripsMenu onAdd={() => {}} onOpenUrl={onOpenUrl} />
        </StudioPortalProvider>,
      ),
    );
    await click("add-strips");
    await click("request-preset");
    expect(onOpenUrl.mock.calls[0]![0]).toContain("/assets-toolbox/issues/new?title=Store+preset");
  });
});

describe("StripSizeMenu", () => {
  it("starts at the strip's own store, even for a less common size", async () => {
    const onPick = vi.fn();
    await act(async () =>
      root.render(
        <StudioPortalProvider embedded={false}>
          <StripSizeMenu
            current={findPreset("play", "wear")!}
            onPick={onPick}
            onOpenUrl={() => {}}
          />
        </StudioPortalProvider>,
      ),
    );
    await click("strip-size");
    expect(find("size-wear")!.getAttribute("aria-pressed")).toBe("true");
    await click("size-chromebook");
    expect(onPick).toHaveBeenCalledExactlyOnceWith(findPreset("play", "chromebook"));
  });
});
