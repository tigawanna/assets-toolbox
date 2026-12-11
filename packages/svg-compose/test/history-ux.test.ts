import { afterEach, describe, expect, it } from "vite-plus/test";

import { Stage } from "../src/canvas/stage";
import { HistoryStack } from "../src/history/stack";
import { historyIntent, isTextEntry } from "../src/lib/hotkeys";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="4" y="4" width="56" height="56" fill="#e2e8f0"/>
  <circle cx="32" cy="32" r="12" fill="#0f172a"/>
</svg>`;

const stages: Stage[] = [];
afterEach(() => {
  while (stages.length) stages.pop()?.destroy();
});

const makeStage = () => {
  const container = document.createElement("div");
  document.body.append(container);
  const stage = new Stage(container);
  stages.push(stage);
  return stage;
};

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("HistoryStack coalescing", () => {
  const harness = () => {
    let doc = "0";
    let clock = 0;
    const stack = new HistoryStack(
      () => doc,
      (next) => {
        doc = next;
      },
      80,
      1000,
      () => clock,
    );
    return {
      stack,
      read: () => doc,
      edit: (next: string, coalesce?: string) => {
        stack.checkpoint(coalesce);
        doc = next;
      },
      tick: (ms: number) => (clock += ms),
    };
  };

  it("merges a rapid run of same-key edits into one undo step", () => {
    const { stack, read, edit, tick } = harness();
    for (let i = 1; i <= 20; i += 1) {
      edit(String(i), "fill:a");
      tick(30);
    }
    expect(stack.undo()).toBe(true);
    expect(read()).toBe("0");
    expect(stack.canUndo).toBe(false);
    expect(stack.redo()).toBe(true);
    expect(read()).toBe("20");
  });

  it("starts a new step after a pause, a different key, or an undo", () => {
    const { stack, read, edit, tick } = harness();
    edit("a", "fill:x");
    tick(1500);
    edit("b", "fill:x");
    edit("c", "stroke:x");
    stack.undo();
    edit("d", "stroke:x");
    expect(read()).toBe("d");
    stack.undo();
    expect(read()).toBe("b");
    stack.undo();
    expect(read()).toBe("a");
    stack.undo();
    expect(read()).toBe("0");
  });

  it("skips entries recorded for edits that changed nothing", () => {
    const { stack, read, edit } = harness();
    edit("1");
    stack.checkpoint(); // e.g. clicking the swatch that is already active
    expect(stack.undo()).toBe(true);
    expect(read()).toBe("0");
    expect(stack.undo()).toBe(false);
  });
});

describe("Stage undo", () => {
  it("undoes a whole colour-picker drag in one step", () => {
    const stage = makeStage();
    stage.importSvg(SVG, "icon");
    const before = stage.snapshot().svg;
    for (const fill of ["#111111", "#222222", "#333333", "#444444"]) {
      stage.setStyle({ fill }, { coalesce: true });
    }
    expect(stage.undo()).toBe(true);
    expect(stage.snapshot().svg).toBe(before);
  });

  it("keeps the selection across undo and redo", () => {
    const stage = makeStage();
    const group = stage.importSvg(SVG, "icon");
    stage.setStyle({ stroke: "#ff0000" });
    expect(stage.selectedIds).toEqual([group.id]);
    stage.undo();
    expect(stage.selectedIds).toEqual([group.id]);
    stage.redo();
    expect(stage.selectedIds).toEqual([group.id]);
  });
});

describe("switching between icons", () => {
  const twoIcons = () => {
    const stage = makeStage();
    const first = stage.importSvg(SVG, "first");
    const second = stage.importSvg(SVG, "second");
    return { stage, first, second };
  };

  it("leaves an entered group when clicking a neighbouring icon", () => {
    const { stage, first, second } = twoIcons();
    stage.enterGroup(first.id);
    expect(stage.enteredGroupId).toBe(first.id);

    const target = second.querySelector("circle")!;
    target.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true, button: 0, clientX: 5, clientY: 5 }),
    );
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, clientX: 5, clientY: 5 }));

    expect(stage.enteredGroupId).toBeNull();
    expect(stage.selectedIds).toEqual([second.id]);
  });

  it("stays inside the group when clicking one of its own children", () => {
    const { stage, first } = twoIcons();
    stage.enterGroup(first.id);
    const circle = first.querySelector("circle")!;
    circle.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));

    expect(stage.enteredGroupId).toBe(first.id);
    expect(stage.selectedIds).toEqual([circle.id]);
  });

  it("moves the editing scope when a layer is picked from the panel", () => {
    const { stage, first, second } = twoIcons();
    stage.enterGroup(first.id);
    const circle = second.querySelector("circle")!;
    stage.selectInScope(circle.id);
    expect(stage.enteredGroupId).toBe(second.id);
    stage.selectInScope(first.id);
    expect(stage.enteredGroupId).toBeNull();
    expect(stage.selectedIds).toEqual([first.id]);
  });
});

describe("hotkeys", () => {
  it("maps undo and redo chords, including non-Latin layouts", () => {
    expect(historyIntent(key({ key: "z", ctrlKey: true }))).toBe("undo");
    expect(historyIntent(key({ key: "Z", ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(historyIntent(key({ key: "y", metaKey: true }))).toBe("redo");
    expect(historyIntent(key({ key: "я", code: "KeyZ", ctrlKey: true }))).toBe("undo");
    expect(historyIntent(key({ key: "z" }))).toBeNull();
    expect(historyIntent(key({ key: "z", ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("treats sliders and colour pickers as non-typing targets", () => {
    const make = (type: string) => Object.assign(document.createElement("input"), { type });
    expect(isTextEntry(make("number"))).toBe(true);
    expect(isTextEntry(document.createElement("textarea"))).toBe(true);
    expect(isTextEntry(make("range"))).toBe(false);
    expect(isTextEntry(make("color"))).toBe(false);
    expect(isTextEntry(document.createElement("button"))).toBe(false);
  });
});

describe("entering an imported icon", () => {
  it("selects the first drawable child, not <defs> or <title>", () => {
    const stage = makeStage();
    const group = stage.importSvg(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><title>Icon</title><rect width="10" height="10"/></svg>`,
      "icon",
    );
    stage.enterGroup(group.id);
    const selected = stage.selectedElements()[0];
    expect(selected?.tagName.toLowerCase()).toBe("rect");
  });

  it("double-clicking a neighbour while inside a group moves straight into it", () => {
    const stage = makeStage();
    const first = stage.importSvg(SVG, "first");
    const second = stage.importSvg(SVG, "second");
    stage.enterGroup(first.id);
    const target = second.querySelector("rect")!;
    for (let i = 0; i < 2; i += 1) {
      target.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    }
    target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(stage.enteredGroupId).toBe(second.id);
  });
});
