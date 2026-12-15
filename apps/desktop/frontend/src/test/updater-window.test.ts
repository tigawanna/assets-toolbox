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
});
