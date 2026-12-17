import { describe, expect, it } from "vite-plus/test";
import { appendSample, cpuHistogram, formatBytes, formatPercent, typicalCpu } from "./format";
import type { MinuteStats, Sample } from "./telemetry";

const minute = (cpuMedian: number) => ({ cpuMedian }) as MinuteStats;

describe("telemetry format", () => {
  it("keeps only the last 300 samples", () => {
    let samples: Sample[] = [];
    for (let i = 0; i < 305; i++) samples = appendSample({ samples, sample: { at: i } as Sample });
    expect(samples).toHaveLength(300);
    expect(samples[0]?.at).toBe(5);
  });

  it("bins minutes by median CPU and finds the typical one", () => {
    const minutes = [minute(1), minute(3), minute(3), minute(50)];
    const bins = cpuHistogram({ minutes });
    expect(bins.find((bin) => bin.from === 2)?.minutes).toBe(2);
    expect(typicalCpu({ minutes })).toBe(3);
  });

  it("formats bytes and percentages", () => {
    expect(formatBytes({ bytes: 512 * 1024 * 1024 })).toBe("512 MB");
    expect(formatPercent({ value: 4.25 })).toBe("4.3%");
    expect(formatPercent({ value: 42.4 })).toBe("42%");
  });
});
