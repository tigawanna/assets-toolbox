import { ReportFrontendError } from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app";

import { wailsBridgeReady } from "./v3-bridge";

/**
 * WebView errors are mirrored into the Go daily log file. The router's error
 * boundary shows a friendly page, but without this bridge a render crash (or a
 * rejected promise) would leave no trace in the logs a bug report copies.
 */

export type FrontendErrorKind = "error" | "unhandledrejection" | "boundary";

interface ErrorInput {
  kind: FrontendErrorKind;
  message: string;
  stack?: string;
  source?: string;
}

const MAX_FIELD = 8 * 1024;
const DEDUPE_MS = 2000;
const recent = new Map<string, number>();

function clip(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.length > MAX_FIELD ? `${value.slice(0, MAX_FIELD)}…` : value;
}

function describe(value: unknown): string {
  if (value instanceof Error) return value.message;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Report an error to the native log. Safe to call in a browser preview. */
export function reportFrontendError(input: ErrorInput): void {
  const message = clip(input.message) || "Unknown error";
  const key = `${input.kind}:${message}`;
  const now = Date.now();
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_MS) return;
  recent.set(key, now);
  if (recent.size > 100) recent.clear();

  void Promise.resolve(wailsBridgeReady)
    .then((ready) => {
      if (!ready) return;
      return ReportFrontendError({
        kind: input.kind,
        message,
        stack: clip(input.stack) ?? "",
        source: clip(input.source) ?? "",
        url: window.location.href,
      });
    })
    .catch(() => {
      // Logging must never become a second failure. The console still has it.
    });
}

let installed = false;

/** Install global listeners once, before React renders. */
export function installFrontendErrorLogging(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (event: ErrorEvent) => {
    const error = event.error;
    reportFrontendError({
      kind: "error",
      message: error instanceof Error ? error.message : describe(event.message),
      stack: error instanceof Error ? error.stack : undefined,
      source: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
    });
  });

  window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    reportFrontendError({
      kind: "unhandledrejection",
      message: describe(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });
}
