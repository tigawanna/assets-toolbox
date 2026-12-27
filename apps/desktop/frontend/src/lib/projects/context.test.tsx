// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { DesktopFlushProvider } from "../flush";
import { DocumentConflictError } from "./client";
import type { ModuleRecord } from "./types";

type Fields = { title: string; plate: string };
const PROJECT = "p_a1b2c3d4e5f6" as const;

const storage = vi.hoisted(() => ({
  record: { data: {}, updatedAt: "" } as { data: unknown; updatedAt: string },
  saves: [] as unknown[],
  version: 0,
}));

vi.mock("./client", async (original) => ({
  ...(await original<typeof import("./client")>()),
  getProjectClient: () => ({
    listProjects: async () => [],
    getDocument: async () => structuredClone(storage.record) as ModuleRecord,
    saveDocument: async (_id: string, _tool: string, data: unknown, options: { base?: string }) => {
      if (options.base && options.base !== storage.record.updatedAt) {
        throw new DocumentConflictError("moved on");
      }
      storage.saves.push(data);
      return write(data);
    },
  }),
}));

import { ProjectProvider, useProjectDocument } from "./context";

function write(data: unknown) {
  storage.version += 1;
  storage.record = { data: structuredClone(data), updatedAt: `v${storage.version}` };
  return storage.record;
}

let listeners: Map<string, (...data: unknown[]) => void>;
let page: ReturnType<typeof useProjectDocument<Fields>>;
let root: Root;

function Page() {
  page = useProjectDocument<Fields>("brand", { title: "", plate: "" });
  return null;
}

const outsideEdit = async (data: Fields) => {
  write(data);
  await act(async () => {
    listeners.get("document:changed")?.({ projectId: PROJECT, page: "brand" });
    await vi.advanceTimersByTimeAsync(0);
  });
};

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  listeners = new Map();
  vi.stubGlobal("runtime", {
    EventsOn: (name: string, callback: (...data: unknown[]) => void) => {
      listeners.set(name, callback);
      return () => listeners.delete(name);
    },
    EventsEmit: vi.fn(),
  });
  storage.saves = [];
  write({ title: "Saved", plate: "#000000" });
  root = createRoot(document.createElement("div"));
  await act(async () => {
    root.render(
      <DesktopFlushProvider>
        <ProjectProvider projectId={PROJECT}>
          <Page />
        </ProjectProvider>
      </DesktopFlushProvider>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows an agent's edit without writing it back", async () => {
  const before = page.revision;
  await outsideEdit({ title: "Agent", plate: "#5a0f1c" });
  expect(page.data).toEqual({ title: "Agent", plate: "#5a0f1c" });
  expect(page.revision).toBe(before + 1);
  await act(async () => {
    page.update({ plate: "#5a0f1c", title: "Agent" });
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(storage.saves).toEqual([]);
});

it("keeps what you typed when an agent changes something else", async () => {
  act(() => page.update((current) => ({ ...current, title: "Typed" })));
  await outsideEdit({ title: "Saved", plate: "#5a0f1c" });
  expect(page.data).toEqual({ title: "Typed", plate: "#5a0f1c" });
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(storage.record.data).toEqual({ title: "Typed", plate: "#5a0f1c" });
});

it("merges instead of overwriting when the save comes before the event", async () => {
  act(() => page.update((current) => ({ ...current, title: "Typed" })));
  write({ title: "Saved", plate: "#5a0f1c" });
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(storage.record.data).toEqual({ title: "Typed", plate: "#5a0f1c" });
  expect(page.data).toEqual({ title: "Typed", plate: "#5a0f1c" });
});
