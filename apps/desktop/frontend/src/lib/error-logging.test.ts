import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  ready: true,
  calls: [] as Array<Record<string, string>>,
}));

vi.mock("../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app", () => ({
  ReportFrontendError: (entry: Record<string, string>) => {
    state.calls.push(entry);
    return Promise.resolve();
  },
}));

vi.mock("./v3-bridge", () => ({
  get wailsBridgeReady() {
    return Promise.resolve(state.ready);
  },
}));

import { installFrontendErrorLogging, reportFrontendError } from "./error-logging";

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  state.ready = true;
  state.calls.length = 0;
  vi.restoreAllMocks();
});

describe("frontend error logging", () => {
  it("forwards a structured error to the native daily log", async () => {
    reportFrontendError({
      kind: "boundary",
      message: "render failed",
      stack: "Error: render failed\n  at App",
      source: "component stack",
    });
    await flush();

    expect(state.calls).toHaveLength(1);
    expect(state.calls[0]).toMatchObject({
      kind: "boundary",
      message: "render failed",
      stack: "Error: render failed\n  at App",
      source: "component stack",
    });
  });

  it("does not call the binding in a browser preview", async () => {
    state.ready = false;
    reportFrontendError({ kind: "error", message: "preview only" });
    await flush();
    expect(state.calls).toHaveLength(0);
  });

  it("captures uncaught errors and unhandled rejections once listeners are installed", async () => {
    installFrontendErrorLogging();
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: new Error("boom"),
        filename: "app.js",
        lineno: 12,
        colno: 3,
      }),
    );
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", {
        promise: Promise.resolve(),
        reason: new Error("rejected"),
      }),
    );
    await flush();

    expect(state.calls.map((entry) => entry.kind)).toEqual(["error", "unhandledrejection"]);
    expect(state.calls[0]?.source).toBe("app.js:12:3");
    expect(state.calls[1]?.message).toBe("rejected");
  });

  it("deduplicates repeated errors from the same source", async () => {
    reportFrontendError({ kind: "error", message: "same failure" });
    reportFrontendError({ kind: "error", message: "same failure" });
    await flush();
    expect(state.calls).toHaveLength(1);
  });
});
