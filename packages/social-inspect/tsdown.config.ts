import { defineConfig } from "vite-plus/pack";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    cli: "src/cli.ts",
    ui: "app/src/ui/index.ts",
  },
  dts: true,
  deps: {
    neverBundle: ["react", "react-dom", "react/jsx-runtime"],
  },
});
