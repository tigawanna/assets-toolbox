import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// GitHub Pages serves project sites from /<repo>/; local dev stays at /.
const base = process.env.GITHUB_PAGES === "true" ? "/assets-toolbox/" : "/";

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default {
  base,
  plugins: [svelte()],
  build: {
    outDir: "dist",
    assetsDir: "assets",
    // Static entry pages: the landing page plus the two legal documents.
    rollupOptions: {
      input: {
        main: page("./index.html"),
        privacy: page("./privacy/index.html"),
        terms: page("./terms/index.html"),
      },
    },
  },
};
