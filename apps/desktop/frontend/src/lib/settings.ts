import { hasNativeBackend } from "./projects/client";

// Global preferences live in <user config>/assets-toolbox/settings.json.
// localStorage remains the fast, pre-hydration mirror used by index.html; the
// JSON file is the source of truth on subsequent launches.

const API = "/api/settings";
export const SETTINGS_APPLIED_EVENT = "assets-toolbox-settings-applied";

const STORAGE_KEYS = [
  "assets-toolbox-theme",
  "assets-toolbox-active-theme",
  "assets-toolbox-ui-scale",
  "assets-toolbox-text-scale",
  "assets-toolbox-accent",
  "assets-toolbox-primary",
  "assets-toolbox-background",
  "assets-toolbox-text",
  "assets-toolbox-custom-themes",
  "assets-toolbox-sidebar",
  "assets-toolbox-follow-agent",
] as const;

interface SettingsPayload {
  schemaVersion: number;
  settings: Record<string, unknown>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const body = await response.text();
  if (!response.ok) throw new Error(`Settings API error (${response.status})`);
  return body ? (JSON.parse(body) as T) : ({} as T);
}

/** True while we are replaying stored values into localStorage, so the
 *  mirror writes do not immediately PATCH the same values back. */
let applying = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function markSettingsApplying(action: () => void): void {
  applying = true;
  try {
    action();
  } finally {
    applying = false;
  }
}

function encode(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function pushSettings(): Promise<void> {
  if (!hasNativeBackend() || applying || typeof localStorage === "undefined") return;
  const values: Record<string, unknown> = {};
  for (const key of STORAGE_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) values[key] = encode(raw);
    } catch {
      // Ignore unreadable keys.
    }
  }
  try {
    await request(API, { method: "PATCH", body: JSON.stringify({ values }) });
  } catch {
    // Preferences still work locally; retry on the next change.
  }
}

export function scheduleSettingsSync(): void {
  if (!hasNativeBackend() || applying) return;
  if (syncTimer !== null) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void pushSettings();
  }, 400);
}

/** Loads global settings, seeding the file from localStorage on first run. */
export async function loadGlobalSettings(): Promise<Record<string, unknown> | null> {
  if (!hasNativeBackend()) return null;
  try {
    const payload = await request<SettingsPayload>(API);
    const values = payload.settings ?? {};
    if (Object.keys(values).length === 0) {
      await pushSettings();
      return null;
    }
    return values;
  } catch {
    return null;
  }
}

export interface AppliedSettings {
  appearance: boolean;
  customThemes: boolean;
  sidebar: boolean;
}

/** Writes stored values into the localStorage mirror, then tells the UI to
 *  re-read it. Changing preferences afterwards continues to sync to the file. */
export function applyGlobalSettings(values: Record<string, unknown>): AppliedSettings {
  const applied: AppliedSettings = { appearance: false, customThemes: false, sidebar: false };
  markSettingsApplying(() => {
    for (const [key, value] of Object.entries(values)) {
      if (!(STORAGE_KEYS as readonly string[]).includes(key)) continue;
      const raw = typeof value === "string" ? value : JSON.stringify(value);
      try {
        localStorage.setItem(key, raw);
      } catch {
        continue;
      }
      if (key === "assets-toolbox-custom-themes") applied.customThemes = true;
      else if (key === "assets-toolbox-sidebar") applied.sidebar = true;
      else if (key !== "assets-toolbox-follow-agent") applied.appearance = true;
    }
  });
  window.dispatchEvent(new Event(SETTINGS_APPLIED_EVENT));
  return applied;
}
