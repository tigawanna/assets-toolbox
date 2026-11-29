import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite-plus";

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const runtimeDependencies = [
  "react",
  "react-dom",
  "@tanstack/db",
  "@tanstack/react-db",
  "@tanstack/react-hotkeys",
  "radix-ui",
  "lucide-react",
  "konva",
  "react-konva",
  "react-zoom-pan-pinch",
  "class-variance-authority",
  "clsx",
  "tailwind-merge",
];

/** Library-only build: no Start, Nitro, server functions, or desktop adapters. */
export default defineConfig({
  resolve: {
    alias: { "@": source("./src") },
    tsconfigPaths: true,
  },
  plugins: [tailwindcss(), viteReact()],
  publicDir: false,
  build: {
    outDir: "dist",
    // Watching rebuilds must not clear dist while the desktop dev server may
    // be importing these modules; a missing chunk gets an HTML fallback and
    // looks like a MIME-type error in the browser.
    emptyOutDir: !process.argv.includes("--watch"),
    target: "es2022",
    minify: false,
    cssCodeSplit: true,
    lib: {
      entry: {
        "ui/index": source("./src/ui/index.ts"),
        "core/index": source("./src/core/index.ts"),
        "ui/styles": source("./src/ui/styles.css"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
      cssFileName: "ui/styles",
    },
    rollupOptions: {
      external: runtimeDependencies.map(
        (dependency) => new RegExp(`^${dependency.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:/|$)`),
      ),
      output: {
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: (assetInfo) =>
          assetInfo.name?.endsWith(".css") ? "ui/styles.css" : "assets/[name]-[hash][extname]",
      },
    },
  },
});
