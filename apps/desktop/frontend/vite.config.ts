import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import wails from "@wailsio/runtime/plugins/vite";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";

const socialApiTarget =
  process.env.SOCIAL_INSPECT_API_URL ??
  `http://${process.env.SOCIAL_INSPECT_API_ADDR ?? "127.0.0.1:4332"}`;

// `wails3 dev` exports WAILS_VITE_PORT (from -port or the environment) and
// points the webview at it; 6175 is used when Vite runs on its own. It is this
// app's own port, separate from the Wails defaults (9245 in v3, 34115 in v2).
const devPort = Number(process.env.WAILS_VITE_PORT) || 6175;

export default defineConfig({
  plugins: [react(), tailwindcss(), wails("./bindings")],
  resolve: {
    dedupe: ["react", "react-dom", "@tanstack/db", "@tanstack/react-db"],
    alias: [
      {
        // jsdom resolves Konva's Node entry, which needs the native `canvas` package.
        find: /^konva$/,
        replacement: fileURLToPath(
          new URL(
            "../../../packages/screenshot-studio/node_modules/konva/lib/index.js",
            import.meta.url,
          ),
        ),
      },
      {
        find: "@tigawanna/cabra-sound",
        replacement: fileURLToPath(
          new URL("../../../packages/cabra-sound/src/index.ts", import.meta.url),
        ),
      },
      {
        find: "@assets/brand-assets",
        replacement: fileURLToPath(new URL("../../../packages/brand-assets/src/", import.meta.url)),
      },
      {
        find: "@assets/expo-assets",
        replacement: fileURLToPath(new URL("../../../packages/expo-assets/src/", import.meta.url)),
      },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: devPort,
    strictPort: true,
    allowedHosts: ["wails.localhost"],
    proxy: {
      "/api": {
        target: socialApiTarget,
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    proxy: {
      "/api": {
        target: socialApiTarget,
        changeOrigin: false,
      },
    },
  },
  optimizeDeps: {
    include: [
      "@tanstack/react-router > @tanstack/react-store",
      "@tanstack/react-router > @tanstack/react-store > use-sync-external-store/shim/with-selector",
    ],
  },
  build: {
    outDir: "build",
    emptyOutDir: true,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    alias: [
      {
        find: /^react-konva$/,
        replacement: fileURLToPath(new URL("./src/test/react-konva-stub.tsx", import.meta.url)),
      },
    ],
    server: {
      deps: {
        inline: ["react-konva"],
      },
    },
  },
});
