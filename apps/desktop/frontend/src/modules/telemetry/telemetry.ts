/* The page's side of Go's performance monitor (internal/telemetry): typed
   calls, and one shared store of live samples fed by the telemetry:sample
   event, read with useSyncExternalStore so the status bar and Settings show
   the same numbers without a query library. */
import { Events } from "@wailsio/runtime";
import { useEffect, useState, useSyncExternalStore } from "react";
import { TelemetrySample, TelemetrySpike } from "../../../bindings/events";
import type {
  MinuteStats,
  Sample,
  Settings,
  Spike,
} from "../../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/telemetry/models";
import * as Telemetry from "../../../bindings/github.com/tigawanna/assets-toolbox/apps/desktop/internal/telemetry/service";
import { appendSample } from "./format";

export type { MinuteStats, Sample, Settings as TelemetrySettings, Spike };

let samples: Sample[] = [];
let settings: Settings | null = null;
let spikeVersion = 0;
const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
let started = false;

/** Start listening to Go once; later calls are no-ops. */
function start() {
  if (started) return;
  started = true;
  void Telemetry.Recent()
    .then((recent) => {
      samples = recent ?? [];
      notify();
    })
    .catch(() => {});
  void Telemetry.Settings()
    .then((loaded) => {
      settings = loaded;
      notify();
    })
    .catch(() => {});
  Events.On(TelemetrySample, (event: { data: Sample }) => {
    samples = appendSample({ samples, sample: event.data });
    notify();
  });
  Events.On(TelemetrySpike, () => {
    spikeVersion += 1;
    notify();
  });
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The last 10 minutes of samples, oldest first. */
export const useRecentSamples = () => useSyncExternalStore(subscribe, () => samples);
/** Current settings; null until Go answers. */
export const useTelemetrySettings = () => useSyncExternalStore(subscribe, () => settings);
/** Bumps when a spike is recorded, so lists know to reload. */
const useSpikeVersion = () => useSyncExternalStore(subscribe, () => spikeVersion);

/** Save settings; turning the monitor off also clears the live window. */
export async function saveTelemetrySettings({ next }: { next: Settings }) {
  settings = await Telemetry.SetSettings(next);
  if (!settings.monitor) samples = [];
  notify();
}

export async function clearTelemetryHistory() {
  await Telemetry.ClearHistory();
  spikeVersion += 1;
  notify();
}

/** Per-minute stats for the last `hours`, reloaded every minute. */
export function useHistory({ hours }: { hours: number }) {
  const [minutes, setMinutes] = useState<MinuteStats[]>([]);
  const version = useSpikeVersion();
  useEffect(() => {
    let live = true;
    const load = () =>
      void Telemetry.History(hours)
        .then((rows) => live && setMinutes(rows ?? []))
        .catch(() => {});
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [hours, version]);
  return minutes;
}

/** Latest spikes (and unclean exits), newest first. */
export function useSpikes() {
  const [spikes, setSpikes] = useState<Spike[]>([]);
  const version = useSpikeVersion();
  useEffect(() => {
    let live = true;
    void Telemetry.Spikes(50)
      .then((rows) => live && setSpikes(rows ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [version]);
  return spikes;
}
