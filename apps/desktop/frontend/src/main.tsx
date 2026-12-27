import { wailsBridgeReady } from "./lib/v3-bridge";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";

import "@tigawanna/screenshot-studio/ui/styles.css";
import "@tigawanna/social-inspect/ui/styles.css";
import "@tigawanna/svg-compose/ui/styles.css";
import "./app.css";
import "./shell.css";
import "./cards.css";
import "./pages.css";
import { ToastViewport } from "./components/ToastViewport";
import { reloadCustomThemesFromStorage } from "./lib/custom-themes";
import { installFrontendErrorLogging } from "./lib/error-logging";
import { installFileDropBridge } from "./lib/file-drop-bridge";
import { DesktopFlushProvider } from "./lib/flush";
import { loadFollowingAgent } from "./lib/follow-agent";
import { applyGlobalSettings, loadGlobalSettings } from "./lib/settings";
import { reloadAppearanceFromStorage } from "./lib/theme";
import { router } from "./router";

installFrontendErrorLogging();

// The JSON settings file is the source of truth after the first run. Replay
// it into the localStorage mirror before the app starts using preferences.
void loadGlobalSettings().then((values) => {
  if (!values) return;
  const applied = applyGlobalSettings(values);
  if (applied.appearance) reloadAppearanceFromStorage();
  if (applied.customThemes) reloadCustomThemesFromStorage();
});

void loadFollowingAgent();

// Native OS drops are consumed by Wails (EnableFileDrop) and replayed as DOM
// drop events by the bridge. The guard below stays as a second line of defence
// against WebKit navigating to a dropped file if the native layer misses one.
installFileDropBridge();
for (const type of ["dragenter", "dragover", "drop"]) {
  window.addEventListener(
    type,
    (event) => {
      if (event instanceof DragEvent) event.preventDefault();
    },
    true,
  );
}

// Dev-only element picker: hover to highlight, click to copy a unique selector.
// Hotkeys: Ctrl/Cmd+Shift+E (pick one), Ctrl/Cmd+Shift+L (multi-select), Esc to exit.
// import.meta.env.DEV is false in production builds, so Vite drops this block.
if (import.meta.env.DEV) {
  void import("@tigawanna/picker/dev").then(({ installPickerHotkeys }) => {
    installPickerHotkeys();
  });
}

// Components subscribe to Go events as they mount, and a subscription made
// before the bridge is up is silently lost, so the bridge comes first.
void wailsBridgeReady.then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <DesktopFlushProvider>
        <RouterProvider router={router} />
        <ToastViewport />
      </DesktopFlushProvider>
    </StrictMode>,
  );
});
