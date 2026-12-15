/**
 * Transitional Wails v3 compatibility layer.
 *
 * v3 removed the global `window.runtime` / `window.go` objects. Most host
 * adapters in this repo (and the shared UI packages) deliberately depend only
 * on those shapes so they still work in the browser preview and in tests.
 * This module recreates them on top of `@wailsio/runtime` and the generated
 * bindings, but only when running inside a real Wails desktop host.
 *
 * Remove this file once every adapter imports `@wailsio/runtime` directly.
 */
import { Browser, Clipboard, Events } from "@wailsio/runtime";

import * as desktopApp from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app";

type Callback = (...args: unknown[]) => void;

type LegacyRuntime = {
  EventsOn: (name: string, callback: Callback) => () => void;
  EventsEmit: (name: string, ...data: unknown[]) => void;
  BrowserOpenURL: (url: string) => void;
  ClipboardSetText: (text: string) => Promise<boolean>;
};

type LegacyWindow = Window & {
  runtime?: LegacyRuntime;
  go?: { main?: { App?: Record<string, unknown> } };
};

function argsFromEvent(event: { data?: unknown }): unknown[] {
  const data = event?.data;
  if (Array.isArray(data)) return data;
  if (data === null || data === undefined) return [];
  return [data];
}

// The desktop asset server answers /__desktop with "wails"; the browser
// preview's SPA fallback returns index.html. Waiting for this probe means we
// never install native shims in the browser, where they would shadow the HTTP
// fallbacks used by the shared packages.
async function isDesktopHost(): Promise<boolean> {
  try {
    const response = await fetch("/__desktop", { cache: "no-store" });
    return response.ok && (await response.text()).trim() === "wails";
  } catch {
    return false;
  }
}

export const wailsBridgeReady: Promise<boolean> = isDesktopHost().then((isDesktop) => {
  if (!isDesktop) return false;
  const target = window as LegacyWindow;

  const runtime: LegacyRuntime = {
    EventsOn(name, callback) {
      return Events.On(name, (event) => {
        callback(...argsFromEvent(event));
      });
    },
    EventsEmit(name, ...data) {
      // v3 Emit takes a single data value; multiple values travel as an array
      // and are unpacked again by argsFromEvent on the Go side.
      void Events.Emit(name, data.length === 1 ? data[0] : data);
    },
    BrowserOpenURL(url) {
      void Browser.OpenURL(url);
    },
    ClipboardSetText(text) {
      return Clipboard.SetText(text).then(
        () => true,
        () => false,
      );
    },
  };

  if (!target.runtime) target.runtime = runtime;

  const app: Record<string, unknown> = { ...desktopApp };
  if (!target.go) target.go = {};
  if (!target.go.main) target.go.main = {};
  if (!target.go.main.App) target.go.main.App = app;
  return true;
});
