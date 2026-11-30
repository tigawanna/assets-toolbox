import "./lib/v3-bridge";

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
import { DesktopFlushProvider } from "./lib/flush";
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

// WebKit navigates away from the app when a file is dropped on the page. Block
// that default everywhere; tool-specific dropzones still receive their events.
for (const type of ["dragenter", "dragover", "drop"]) {
  window.addEventListener(
    type,
    (event) => {
      if (event instanceof DragEvent) event.preventDefault();
    },
    true,
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DesktopFlushProvider>
      <RouterProvider router={router} />
      <ToastViewport />
    </DesktopFlushProvider>
  </StrictMode>,
);
