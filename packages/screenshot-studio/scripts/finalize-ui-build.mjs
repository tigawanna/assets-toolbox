import { existsSync, readdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const styleTypes = join(dist, "ui/styles.d.ts");
const styleTypesSource = "declare const stylesheet: string;\nexport default stylesheet;\n";

function declarations(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return declarations(path);
    return entry.name.endsWith(".d.ts") ? [path] : [];
  });
}

function finalize(file) {
  const source = readFileSync(file, "utf8");
  const next = source.replace(/(["'])((?:@\/|\.{1,2}\/)[^"']+)\1/g, (match, quote, specifier) => {
    const target = specifier.startsWith("@/")
      ? join(dist, specifier.slice(2))
      : resolve(dirname(file), specifier);
    let rewritten = relative(dirname(file), target).split(sep).join("/");
    if (!rewritten.startsWith(".")) rewritten = `./${rewritten}`;
    if (extname(rewritten) === "") rewritten += ".js";
    return `${quote}${rewritten}${quote}`;
  });
  if (next !== source) writeFileSync(file, next);
}

function finalizeStyles() {
  if (!existsSync(styleTypes) || readFileSync(styleTypes, "utf8") !== styleTypesSource) {
    writeFileSync(styleTypes, styleTypesSource);
  }
}

if (process.argv.includes("--watch")) {
  watch(dist, { recursive: true }, (_event, filename) => {
    if (!filename?.endsWith(".d.ts")) return;
    // A rebuild clears and rewrites dist; a file can disappear between the
    // watcher event and this read. Wait for the next event instead of dying.
    const file = join(dist, filename);
    if (!existsSync(file)) return;
    try {
      finalize(file);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  });
  finalizeStyles();
} else {
  for (const file of declarations(dist)) finalize(file);
  finalizeStyles();
}
