/* Pure helpers over telemetry samples and minutes: the rolling window, the
   CPU histogram and display formatting. */
import type { MinuteStats, Sample } from "./telemetry";

/** Matches recentLimit in internal/telemetry/monitor.go: 10 minutes at 2 s. */
export const RECENT_LIMIT = 300;

export function appendSample({ samples, sample }: { samples: Sample[]; sample: Sample }) {
  const next = [...samples, sample];
  return next.length > RECENT_LIMIT ? next.slice(next.length - RECENT_LIMIT) : next;
}

export type HistogramBin = { label: string; from: number; to: number; minutes: number };

const CPU_EDGES = [0, 2, 5, 10, 20, 40, 60, 80, 100];

/** How many minutes had their median CPU in each band. */
export function cpuHistogram({ minutes }: { minutes: MinuteStats[] }): HistogramBin[] {
  const bins = CPU_EDGES.slice(0, -1).map((from, index) => {
    const to = CPU_EDGES[index + 1] ?? 100;
    return { label: `${from}–${to}%`, from, to, minutes: 0 };
  });
  for (const minute of minutes) {
    const bin = bins.find((b) => minute.cpuMedian < b.to) ?? bins[bins.length - 1];
    if (bin) bin.minutes += 1;
  }
  return bins;
}

/** Median of the minute medians, the "typical" figure the page leads with. */
export function typicalCpu({ minutes }: { minutes: MinuteStats[] }) {
  if (minutes.length === 0) return 0;
  const sorted = minutes.map((m) => m.cpuMedian).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

export function formatBytes({ bytes }: { bytes: number }) {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}

export function formatPercent({ value }: { value: number }) {
  return value < 10 ? `${value.toFixed(1)}%` : `${Math.round(value)}%`;
}
