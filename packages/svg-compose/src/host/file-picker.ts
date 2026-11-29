/**
 * Web fallback for folder-based imports. Browsers cannot enumerate standard
 * folders without a user-granted handle, so offer Pictures and Downloads as
 * starting points and fall back to a plain file input when the directory API
 * is unavailable.
 */
export type PickWebFilesOptions = { accept?: "images" | "svg"; multiple?: boolean };

function chooseStart(): Promise<"pictures" | "downloads" | "files" | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.style.cssText =
      "align-items:center;background:rgba(0,0,0,.55);display:flex;inset:0;justify-content:center;position:fixed;z-index:200";
    const panel = document.createElement("div");
    panel.style.cssText =
      "background:#1d2434;border:1px solid #3b4356;border-radius:12px;color:#e7e9ee;display:flex;flex-direction:column;gap:10px;max-width:90vw;padding:18px;width:380px";
    const heading = document.createElement("strong");
    heading.textContent = "Choose a starting folder";
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
    panel.append(heading, actions);
    backdrop.append(panel);
    document.body.append(backdrop);
    const finish = (choice: "pictures" | "downloads" | "files" | null) => {
      backdrop.remove();
      resolve(choice);
    };
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(null);
    });
    for (const [label, value] of [
      ["Pictures", "pictures"],
      ["Downloads", "downloads"],
      ["Choose files…", "files"],
    ] as const) {
      const button = document.createElement("button");
      button.textContent = label;
      button.style.cssText =
        "background:#2c3446;border:1px solid #3b4356;border-radius:7px;color:inherit;cursor:pointer;font:inherit;padding:7px 11px";
      button.addEventListener("click", () => finish(value));
      actions.append(button);
    }
  });
}

function matches(name: string, accept: "images" | "svg") {
  return accept === "svg"
    ? name.toLowerCase().endsWith(".svg")
    : /\.(png|jpe?g|webp|svg|gif|avif|ico)$/i.test(name);
}

function pickWithInput(options: PickWebFilesOptions): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = options.multiple !== false;
    input.accept = options.accept === "svg" ? ".svg,image/svg+xml" : "image/*,.svg";
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []).filter((file) =>
        matches(file.name, options.accept ?? "images"),
      );
      resolve(files.length ? files : null);
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export async function pickWebFiles(options: PickWebFilesOptions = {}): Promise<File[] | null> {
  const start = await chooseStart();
  if (!start) return null;
  if (start === "files") return pickWithInput(options);

  type Handle = {
    values(): AsyncIterable<{
      kind: string;
      name: string;
      getFile(): Promise<File>;
      values(): AsyncIterable<unknown>;
    }>;
  };
  const browser = window as Window & {
    showDirectoryPicker?: (options: { startIn: string }) => Promise<Handle>;
  };
  if (typeof browser.showDirectoryPicker !== "function") return pickWithInput(options);

  try {
    const root = await browser.showDirectoryPicker({ startIn: start });
    const files: File[] = [];
    const walk = async (directory: Handle, depth: number) => {
      if (depth > 3) return;
      for await (const entry of directory.values()) {
        if (entry.kind === "directory") await walk(entry as Handle, depth + 1);
        else if (matches(entry.name, options.accept ?? "images")) files.push(await entry.getFile());
        if (files.length >= 50) return;
      }
    };
    await walk(root, 0);
    return files.length ? files : null;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") return null;
    return pickWithInput(options);
  }
}
