import {
  ListLogFiles,
  LogFolder,
  ReadLogFile,
  RecentLogs,
} from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/app";
import type { LogFile } from "../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/app/models";

import { wailsBridgeReady } from "./v3-bridge";

export type { LogFile };

// Bindings only work inside the Wails host. Browser previews get empty values.
async function native<T>(call: () => Promise<T>, fallback: T): Promise<T> {
  if (!(await wailsBridgeReady)) return fallback;
  try {
    return await call();
  } catch {
    return fallback;
  }
}

export function listLogs(): Promise<LogFile[]> {
  return native(async () => (await ListLogFiles()) ?? [], []);
}

export function logFolder(): Promise<string> {
  return native(() => LogFolder(), "");
}

export function readLog(name: string): Promise<string> {
  return native(() => ReadLogFile(name), "");
}

export function recentLogs(): Promise<string> {
  return native(() => RecentLogs(), "");
}
