// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
  COPY_COMMIT_DELAY,
  useCopyDraft,
  type CopyPatchHandler,
} from "../src/hooks/use-copy-draft";
import type { StudioNode } from "../src/lib/studio";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type CopyApi = ReturnType<typeof useCopyDraft>;

function textNode(text: string): StudioNode {
  return {
    id: "copy",
    name: "Headline",
    type: "text",
    text,
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    rotation: 0,
    opacity: 1,
    locked: false,
    hidden: false,
    fontSize: 72,
    fontWeight: 600,
    align: "left",
    color: "#ffffff",
  };
}

function Harness({
  node,
  onPatch,
  api,
}: {
  node: StudioNode | null;
  onPatch: CopyPatchHandler;
  api: { current: CopyApi | null };
}) {
  const copy = useCopyDraft(node, onPatch);
  api.current = copy;
  return (
    <textarea
      value={copy.draft}
      onChange={(event) => copy.onChange(event.target.value)}
      onFocus={copy.onFocus}
      onBlur={copy.onBlur}
    />
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("useCopyDraft", () => {
  it("keeps deleted text deleted when a late snapshot carries an older value", () => {
    const onPatch = vi.fn();
    const api: { current: CopyApi | null } = { current: null };
    const render = (text: string) =>
      act(() => root.render(<Harness node={textNode(text)} onPatch={onPatch} api={api} />));

    render("A feature that sells");
    act(() => {
      api.current?.onFocus();
      for (const value of ["A feature that sel", "A feature that se", "A feature that s", ""]) {
        api.current?.onChange(value);
      }
    });

    expect(api.current?.draft).toBe("");
    expect(container.querySelector("textarea")?.value).toBe("");

    // A commit that was already in flight merges its older snapshot back in.
    render("A feature that se");
    expect(container.querySelector("textarea")?.value).toBe("");

    act(() => {
      vi.advanceTimersByTime(COPY_COMMIT_DELAY);
    });
    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("copy", { text: "" }, "Edit copy");
  });

  it("commits on blur and adopts later external changes", () => {
    const onPatch = vi.fn();
    const api: { current: CopyApi | null } = { current: null };
    const render = (text: string) =>
      act(() => root.render(<Harness node={textNode(text)} onPatch={onPatch} api={api} />));

    render("old");
    act(() => {
      api.current?.onFocus();
      api.current?.onChange("new");
      api.current?.onBlur();
    });

    expect(onPatch).toHaveBeenCalledTimes(1);
    expect(onPatch).toHaveBeenCalledWith("copy", { text: "new" }, "Edit copy");
    act(() => {
      vi.advanceTimersByTime(COPY_COMMIT_DELAY);
    });
    expect(onPatch).toHaveBeenCalledTimes(1);

    render("new");
    expect(api.current?.draft).toBe("new");
    render("from history");
    expect(api.current?.draft).toBe("from history");
    expect(container.querySelector("textarea")?.value).toBe("from history");
  });

  it("commits the pending draft when the selected node changes", () => {
    const onPatch = vi.fn();
    const api: { current: CopyApi | null } = { current: null };
    act(() => root.render(<Harness node={textNode("first")} onPatch={onPatch} api={api} />));
    act(() => api.current?.onChange("edited"));

    const second = textNode("second");
    second.id = "copy-2";
    act(() => root.render(<Harness node={second} onPatch={onPatch} api={api} />));

    expect(onPatch).toHaveBeenCalledWith("copy", { text: "edited" }, "Edit copy");
    expect(api.current?.draft).toBe("second");
  });
});
