import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vite-plus/test";

const html = readFileSync(
  resolve(process.cwd(), "../internal/updater/updater-window.html"),
  "utf8",
);

type Handler = (event: { data?: unknown }) => void;

let handlers: Map<string, Handler>;
let emitted: string[];
let invoked: string[];

const controller = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
const body = html.split("<body>")[1]?.split("</body>")[0] ?? "";

function mount(): void {
  document.body.innerHTML = body;
  handlers = new Map<string, Handler>();
  emitted = [];
  invoked = [];

  const fakeWindow = {
    wails: {
      Events: {
        On: (name: string, callback: Handler) => {
          handlers.set(name, callback);
          return () => undefined;
        },
        Emit: (name: string) => {
          emitted.push(name);
          return Promise.resolve(true);
        },
      },
    },
    _wails: { invoke: (name: string) => invoked.push(name) },
  };

  // The template ships as an inline script with no module boundary; execute
  // it directly against a stubbed Wails runtime to exercise the real code.
  // oxlint-disable-next-line no-implied-eval
  new Function("window", "document", controller)(fakeWindow, document);
}

function fire(name: string, data?: unknown): void {
  handlers.get(name)?.({ data });
}

function click(id: string): void {
  const button = document.getElementById(id) as HTMLButtonElement | null;
  if (!button) throw new Error(`missing button #${id}`);
  button.click();
}

describe("updater window", () => {
  beforeEach(() => mount());

  it("announces runtime readiness and subscribes to updater events", () => {
    expect(invoked).toContain("wails:runtime:ready");
    expect(emitted).toContain("wails:updater:window:ready");
    expect(handlers.has("wails:updater:error")).toBe(true);
    expect(handlers.has("wails:updater:update-available")).toBe(true);
  });

  it("shows a playful, reassuring error with the failure detail", () => {
    fire("wails:updater:error", { stage: "check", message: "GitHub said nope" });

    expect(document.getElementById("root")?.getAttribute("data-state")).toBe("error");
    expect(document.getElementById("title")?.textContent).toBe("Something went sideways.");
    expect(document.getElementById("error-text")?.textContent).toContain("GitHub said nope");
    expect(document.querySelector(".up__mascot")).not.toBeNull();
    expect(document.querySelector(".up__reassure")?.textContent).toContain(
      "still exactly as it was",
    );
  });

  it("lets users retry or dismiss the error", () => {
    fire("wails:updater:error", { stage: "download", message: "network went sideways" });

    click("btn-retry");
    click("btn-cancel");
    expect(emitted).toContain("wails:updater:user:install");
    expect(emitted).toContain("wails:updater:user:cancel");
  });

  it("never lets a late lower-rank event hide an error", () => {
    fire("wails:updater:error", { message: "bad" });
    fire("wails:updater:no-update");

    expect(document.getElementById("root")?.getAttribute("data-state")).toBe("error");
    expect(document.getElementById("title")?.textContent).toBe("Something went sideways.");
  });

  it("shows the version and install action when an update is available", () => {
    fire("wails:updater:meta", { currentVersion: "0.2.1" });
    fire("wails:updater:update-available", {
      version: "0.2.2",
      artifact: { size: 1024 },
      notes: "**Shiny new things**",
    });

    expect(document.getElementById("root")?.getAttribute("data-state")).toBe("available");
    expect(document.getElementById("subtitle")?.textContent).toContain("0.2.2");
    click("btn-install");
    expect(emitted).toContain("wails:updater:user:install");
  });

  it("shows the release card, highlights and compare link for an available update", () => {
    fire("wails:updater:meta", { currentVersion: "0.2.6" });
    fire("wails:updater:update-available", {
      version: "0.2.7",
      channel: "stable",
      notes: "## Highlights\n- Faster thumbnail caching\n- Fixed drag-and-drop paths",
      artifact: {
        size: 19.3 * 1024 * 1024,
        platform: "linux",
        arch: "amd64",
        filename: "a.tar.gz",
      },
      verification: { digestAlgo: "sha256", signatureAlgo: "ed25519ph" },
    });

    expect(document.getElementById("window-title")?.textContent).toBe("Assets Toolbox: Update");
    expect(document.getElementById("subtitle")?.textContent).toBe("v0.2.6 → v0.2.7");
    expect(document.getElementById("size")?.textContent).toBe("19.3 MB");
    expect(document.getElementById("integrity-text")?.textContent).toBe("Ed25519 · SHA-256");
    expect(document.getElementById("platform")?.textContent).toBe("linux · amd64");
    const notes = [...document.querySelectorAll("#notes li")].map((li) => li.textContent);
    expect(notes).toEqual(["Highlights", "Faster thumbnail caching", "Fixed drag-and-drop paths"]);
    expect(document.getElementById("compare-link")?.getAttribute("href")).toBe(
      "https://github.com/tigawanna/assets-toolbox/compare/v0.2.6...v0.2.7",
    );
  });

  it("escapes release notes instead of rendering them as HTML", () => {
    fire("wails:updater:update-available", {
      version: "1.0.0",
      notes: "- <img src=x onerror=alert(1)>",
    });

    expect(document.querySelector("#notes img")).toBeNull();
    expect(document.querySelector("#notes li")?.textContent).toContain("<img");
  });

  it("tracks download progress and marks the package verified when ready", () => {
    fire("wails:updater:update-available", {
      version: "0.2.7",
      verification: { digestAlgo: "sha256" },
    });
    fire("wails:updater:download-started");
    fire("wails:updater:download-progress", { written: 512, total: 1024, rate: 256 });

    expect(document.getElementById("root")?.getAttribute("data-state")).toBe("downloading");
    expect(document.getElementById("progress-percent")?.textContent).toBe("50%");
    expect(document.getElementById("bar")?.getAttribute("aria-valuenow")).toBe("50");
    expect(document.getElementById("progress-eta")?.textContent).toBe("~2s left");

    fire("wails:updater:update-ready");
    expect(document.getElementById("integrity")?.className).toContain("badge--ok");
    expect(document.getElementById("integrity-text")?.textContent).toBe("SHA-256 verified");
    click("btn-restart");
    expect(emitted).toContain("wails:updater:user:restart");
  });

  it("closes from the custom title bar", () => {
    click("btn-close");
    expect(emitted).toContain("wails:updater:user:cancel");
  });
});
