import { defineConfig } from "vite-plus";
import { svelte } from "@sveltejs/vite-plugin-svelte";

// GitHub Pages serves project sites from /<repo>/; local dev stays at /.
const base = process.env.GITHUB_PAGES === "true" ? "/assets-toolbox/" : "/";

export default defineConfig({
  base,
  plugins: [svelte()],
  build: {
    outDir: "dist",
    assetsDir: "assets",
  },
});
