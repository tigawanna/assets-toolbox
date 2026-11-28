import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import { createWorkspaceApi } from "./server/api.mjs";

const workspaceApi = createWorkspaceApi();

/** Live SVG DOM in the browser; workspace persistence is handled by Node. */
export default defineConfig({
  pack: {
    entry: {
      index: "src/ui/index.ts",
      styles: "src/ui/styles.css",
    },
    outDir: "dist/ui",
    format: ["esm"],
    dts: true,
    sourcemap: true,
    deps: {
      neverBundle: ["react", "react-dom", "react/jsx-runtime", "dompurify"],
    },
  },
  resolve: {
    // The standalone host consumes the canonical UI subpath without requiring a
    // prebuilt dist artifact. External consumers still resolve the package export.
    alias: [
      {
        find: /^@tigawanna\/svg-compose\/ui$/,
        replacement: fileURLToPath(new URL("./src/ui/index.ts", import.meta.url)),
      },
      {
        find: /^@tigawanna\/svg-compose\/ui\/styles\.css$/,
        replacement: fileURLToPath(new URL("./src/ui/styles.css", import.meta.url)),
      },
    ],
  },
  plugins: [
    react(),
    {
      name: "svg-compose-workspace-api",
      configureServer(server) {
        server.middlewares.use(workspaceApi);
      },
      configurePreviewServer(server) {
        server.middlewares.use(workspaceApi);
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 4330,
  },
  test: {
    environment: "jsdom",
    setupFiles: ["test/setup.ts"],
    include: ["test/**/*.test.ts"],
  },
});
