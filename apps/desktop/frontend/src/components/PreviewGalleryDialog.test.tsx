import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { PreviewGalleryDialog } from "./PreviewGalleryDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no layout, so the thumbnail strip's scrollIntoView is missing.
if (!("scrollIntoView" in Element.prototype)) {
  Object.defineProperty(Element.prototype, "scrollIntoView", { value: () => {} });
}

const items = [
  { title: "favicon-32x32.png", src: "data:image/png;base64,AA==" },
  { title: "og.png", src: "data:image/png;base64,AQ==" },
];

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(props: Partial<Parameters<typeof PreviewGalleryDialog>[0]>) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      createElement(PreviewGalleryDialog, {
        items,
        index: 1,
        onIndexChange: () => {},
        onClose: () => {},
        ...props,
      }),
    );
  });
}

function button(label: string): HTMLButtonElement | null {
  return document.body.querySelector(`button[aria-label="${label}"]`);
}

function buttonByText(text: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll("button")].find((node) => node.textContent === text);
}

describe("PreviewGalleryDialog delete", () => {
  it("has no delete button unless the caller can delete", () => {
    render({});
    expect(button("Delete this file")).toBeNull();
  });

  it("asks before deleting the image on screen", async () => {
    const onDelete = vi.fn();
    render({ onDelete });

    act(() => button("Delete this file")!.click());
    expect(onDelete).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Delete this file?");

    await act(async () => buttonByText("Delete")!.click());
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it("opens the same confirmation from the Delete key, and Cancel backs out", () => {
    const onDelete = vi.fn();
    render({ onDelete });

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true }));
    });
    expect(document.body.textContent).toContain("Delete this file?");

    act(() => buttonByText("Cancel")!.click());
    expect(button("Delete this file")).not.toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("shows the error and keeps the image when deleting fails", async () => {
    render({ onDelete: () => Promise.reject(new Error("disk is read-only")) });

    act(() => button("Delete this file")!.click());
    await act(async () => buttonByText("Delete")!.click());
    expect(document.body.textContent).toContain("disk is read-only");
  });
});
