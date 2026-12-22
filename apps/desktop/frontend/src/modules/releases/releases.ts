/* The page's side of Go's releases service (internal/releases): the running
   version, the newest release and the five before this one. One shared store,
   read with useSyncExternalStore, so the status bar and Settings agree without
   a query library (same pattern as telemetry.ts). */
import { useEffect, useSyncExternalStore } from "react";
import type {
  Release,
  VersionInfo,
} from "../../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/releases/models";
import * as Releases from "../../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/releases/releasesservice";

export type { Release, VersionInfo };

let info: VersionInfo | null = null;
let loading = false;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};

function store(next: VersionInfo) {
  info = { ...next, previous: next.previous ?? [] };
  notify();
}

/** Asks Go once; Go itself caches GitHub's answer for an hour. */
function load() {
  if (info || loading) return;
  loading = true;
  void Releases.Info()
    .then(store)
    .catch(() => {})
    .finally(() => {
      loading = false;
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVersionInfo(): VersionInfo | null {
  useEffect(load, []);
  return useSyncExternalStore(subscribe, () => info);
}

/** "Check for updates": asks GitHub now. */
export async function refreshVersions() {
  store(await Releases.Refresh());
}

/** Opens the built-in updater window (release builds only). */
export const installUpdate = () => Releases.InstallUpdate();

/** Saves one version's build in Downloads; resolves to its path. */
export const downloadVersion = (version: string) => Releases.DownloadVersion(version);

export const revealDownload = (path: string) => Releases.RevealDownload(path);
