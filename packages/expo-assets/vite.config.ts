import tsdownConfig from "./tsdown.config.js";

import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: tsdownConfig,
  // Each test renders the whole asset set at full size, which is slow on a busy machine.
  test: { testTimeout: 30_000 },
});
