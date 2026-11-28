import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const tsc = join(dirname(require.resolve("typescript/package.json")), "bin/tsc");
const children = [];
let declarationsStarted = false;
let startupOutput = "";

function startDeclarations() {
  if (declarationsStarted) return;
  declarationsStarted = true;
  children.push(
    spawn(process.execPath, [tsc, "-p", "tsconfig.build.json", "--watch"], { stdio: "inherit" }),
    spawn(process.execPath, ["scripts/finalize-ui-build.mjs", "--watch"], { stdio: "inherit" }),
  );
}

const vite = spawn("vp", ["build", "--config", "vite.ui.config.ts", "--watch"], {
  stdio: ["inherit", "pipe", "inherit"],
});
children.push(vite);
vite.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  startupOutput = `${startupOutput}${chunk}`.slice(-4096);
  if (startupOutput.includes("built")) startDeclarations();
});

function stop(signal) {
  for (const child of children) child.kill(signal);
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

vite.on("exit", (code) => {
  if (code !== null && code !== 0) process.exitCode = code;
});
