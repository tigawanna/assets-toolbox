// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { CollapsibleSection, Panel } from "../src/components/panels/panel";
import { forgetPanelStates } from "../src/lib/panel-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;

/** Starts the app again: a new page, with only what was saved. */
function start(points = 3): HTMLElement {
  if (root !== undefined) act(() => root!.unmount());
  forgetPanelStates();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() =>
    root!.render(
      <Panel title="Properties">
        <CollapsibleSection title={`Points (${points})`} panelId="Points">
          body
        </CollapsibleSection>
      </Panel>,
    ),
  );
  return host;
}
const buttons = (host: HTMLElement) =>
  [...host.querySelectorAll("button")].map((button) => button.getAttribute("aria-expanded"));

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

it("starts open, then stays the way the user left it", () => {
  let host = start();
  expect(buttons(host)).toEqual(["true", "true"]);
  act(() => host.querySelectorAll("button")[1]!.click());
  host = start(4); // the count in its title does not matter
  expect(buttons(host)).toEqual(["true", "false"]);
  act(() => host.querySelectorAll("button")[1]!.click());
  expect(buttons(start())).toEqual(["true", "true"]);
});

it("starts open when the saved state is damaged", () => {
  localStorage.setItem("screenshot-studio-panels", '{"panel:Properties":"no"');
  expect(buttons(start())).toEqual(["true", "true"]);
});
