import { createRoot } from "react-dom/client";

import { ProjectFilePicker } from "../components/ui/project-file-picker";

import { hasNativeBackend } from "./projects/client";

export type FileRoot = { id: string; label: string; path: string };
export type FileEntry = {
  name: string;
  path: string;
  type: "dir" | "file";
  size?: number;
  mime?: string;
  /** Milliseconds since the epoch, from the Go fileEntry JSON. */
  modified?: number;
};
// Matches the Go JSON key in readImageFile (files.go).
export type PickedFile = { name: string; mime: string; dataURL: string };
export type PickFilesOptions = {
  title?: string;
  accept?: "images" | "svg";
  multiple?: boolean;
  /** Offer the open project's saved assets as the first source (default true). */
  includeProjectAssets?: boolean;
};

const IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/avif,image/x-icon";

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`File browser failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function listRoots(): Promise<FileRoot[]> {
  const body = await getJson<{ roots: FileRoot[] }>("/api/files/roots");
  return body.roots;
}

export async function listFiles(
  root: string,
  path: string,
): Promise<{ path: string; entries: FileEntry[] }> {
  const query = new URLSearchParams({ root, path });
  return getJson(`/api/files/list?${query}`);
}

export async function readFile(
  root: string,
  path: string,
  options: { thumb?: boolean } = {},
): Promise<PickedFile> {
  const query = new URLSearchParams({ root, path });
  if (options.thumb) query.set("thumb", "1");
  return getJson(`/api/files/read?${query}`);
}

export function toFiles(picked: PickedFile[]): File[] {
  return picked.map((file) => {
    const base64 = file.dataURL.slice(file.dataURL.indexOf(",") + 1);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new File([bytes], file.name, { type: file.mime });
  });
}

// Browsers cannot enumerate Pictures/Downloads without a user-granted handle.
// Offer both as starting points, with a plain file input where the directory
// API is unavailable (Firefox, WebKit).
function chooseWebRoot(): Promise<"pictures" | "downloads" | "files" | null> {
  return new Promise((resolve) => {
    const backdrop = document.createElement("div");
    backdrop.className = "pfp-backdrop";
    const dialog = document.createElement("div");
    dialog.className = "pfp-dialog pfp-web-choice";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-label", "Choose a starting folder");
    const heading = document.createElement("strong");
    heading.textContent = "Choose a starting folder";
    const hint = document.createElement("p");
    hint.className = "pfp-empty";
    hint.textContent = "Browse a folder or pick files directly.";
    const actions = document.createElement("div");
    actions.className = "pfp-web-actions";
    dialog.append(heading, hint, actions);
    backdrop.append(dialog);
    document.body.append(backdrop);
    const finish = (choice: "pictures" | "downloads" | "files" | null) => {
      backdrop.remove();
      resolve(choice);
    };
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop) finish(null);
    });
    for (const [label, value] of [
      ["Pictures", "pictures"],
      ["Downloads", "downloads"],
      ["Choose files…", "files"],
    ] as const) {
      const button = document.createElement("button");
      button.textContent = label;
      button.className = value === "pictures" ? "pfp-import" : "";
      button.addEventListener("click", () => finish(value));
      actions.append(button);
    }
  });
}

function matchesAccept(name: string, accept: "images" | "svg" = "images") {
  return accept === "svg"
    ? name.toLowerCase().endsWith(".svg")
    : /\.(png|jpe?g|webp|svg|gif|avif|ico)$/i.test(name);
}

function pickWithInput(options: PickFilesOptions): Promise<File[] | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = options.multiple !== false;
    input.accept = options.accept === "svg" ? ".svg,image/svg+xml" : IMAGE_ACCEPT;
    input.addEventListener("change", () => {
      const files = Array.from(input.files ?? []).filter((file) =>
        matchesAccept(file.name, options.accept),
      );
      resolve(files.length ? files : null);
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

async function pickWebFiles(options: PickFilesOptions): Promise<File[] | null> {
  const choice = await chooseWebRoot();
  if (!choice) return null;
  if (choice === "files") return pickWithInput(options);

  type DirectoryHandle = {
    values(): AsyncIterable<{
      kind: string;
      name: string;
      getFile(): Promise<File>;
      values(): AsyncIterable<unknown>;
    }>;
  };
  const windowWithPicker = window as Window & {
    showDirectoryPicker?: (options: { startIn: string }) => Promise<DirectoryHandle>;
  };
  if (typeof windowWithPicker.showDirectoryPicker !== "function") return pickWithInput(options);

  try {
    const handle = await windowWithPicker.showDirectoryPicker({ startIn: choice });
    const files: File[] = [];
    const walk = async (directory: DirectoryHandle, depth: number) => {
      if (depth > 3) return;
      for await (const entry of directory.values()) {
        if (entry.kind === "directory") {
          await walk(entry as DirectoryHandle, depth + 1);
        } else if (matchesAccept(entry.name, options.accept)) {
          files.push(await entry.getFile());
        }
        if (files.length >= 50) return;
      }
    };
    await walk(handle, 0);
    return files.length ? files : null;
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") return null;
    return pickWithInput(options);
  }
}

/** Open the in-app browser on desktop; use a folder/file picker on the web. */
export function pickProjectFiles(options: PickFilesOptions = {}): Promise<File[] | null> {
  if (!hasNativeBackend()) return pickWebFiles(options);
  return new Promise((resolve) => {
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const close = (files: File[] | null) => {
      root.unmount();
      host.remove();
      resolve(files);
    };
    root.render(
      <ProjectFilePicker
        options={options}
        onCancel={() => close(null)}
        onPick={(picked) => close(toFiles(picked))}
      />,
    );
  });
}
