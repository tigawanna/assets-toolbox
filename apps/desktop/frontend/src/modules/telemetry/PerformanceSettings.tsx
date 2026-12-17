/* Settings → Performance: live CPU and memory, per-minute history with a CPU
   histogram, spikes and unclean exits, and the switches that control what is
   measured and kept. Everything stays on this device. */
import { useState } from "react";
import { Checkbox } from "../../components/ui/checkbox";
import { BarChart, TimeChart } from "./charts";
import { cpuHistogram, formatBytes, formatPercent, typicalCpu } from "./format";
import {
  clearTelemetryHistory,
  saveTelemetrySettings,
  useHistory,
  useRecentSamples,
  useSpikes,
  useTelemetrySettings,
  type Spike,
  type TelemetrySettings,
} from "./telemetry";
import "./performance.css";

const RANGES = [
  { hours: 1, label: "Last hour" },
  { hours: 24, label: "Last 24 hours" },
  { hours: 24 * 7, label: "Last 7 days" },
];

export function PerformanceSettings() {
  return (
    <div className="perf-grid" id="performance">
      <LiveCard />
      <HistoryCard />
      <SpikesCard />
      <DataCard />
    </div>
  );
}

function Card({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="settings-card">
      <div className="settings-card-head">
        <p className="settings-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {children}
    </section>
  );
}

function LiveCard() {
  const samples = useRecentSamples();
  const settings = useTelemetrySettings();
  const latest = samples.at(-1);
  return (
    <Card
      eyebrow="Performance"
      title="Live"
      description="This app's share of your CPU (all cores = 100%) and its memory, sampled every 2 seconds."
    >
      {latest ? (
        <dl className="perf-stats">
          <Stat label="CPU" value={formatPercent({ value: latest.cpuPercent })} />
          <Stat label="Memory" value={formatBytes({ bytes: latest.rssBytes })} />
          <Stat label="Go heap" value={formatBytes({ bytes: latest.goHeapBytes })} />
          <Stat label="Processes" value={String(latest.processes)} />
        </dl>
      ) : (
        <p className="perf-muted">
          {settings?.monitor === false
            ? "The performance monitor is off. Turn it on under Performance data."
            : "Waiting for the first sample…"}
        </p>
      )}
      {latest?.activities?.length ? (
        <p className="perf-muted">Running: {latest.activities.join(", ")}</p>
      ) : null}
      <TimeChart
        label="CPU · app (solid) and page (dashed)"
        format={(value) => formatPercent({ value })}
        series={[
          { values: samples.map((s) => s.appCpuPercent), tone: "accent", area: true },
          {
            values: samples.map((s) => s.webviewCpuPercent),
            tone: "muted",
            dashed: true,
          },
        ]}
      />
      <TimeChart
        label="Memory"
        format={(bytes) => formatBytes({ bytes })}
        series={[{ values: samples.map((s) => s.rssBytes), tone: "bright" }]}
      />
    </Card>
  );
}

function HistoryCard() {
  const [hours, setHours] = useState(24);
  const minutes = useHistory({ hours });
  const peakMemory = Math.max(0, ...minutes.map((m) => m.rssMax));
  return (
    <Card
      eyebrow="Performance"
      title="History"
      description="Per-minute summaries. Turn saving off under Performance data to keep only this session."
    >
      <div className="perf-row">
        <span>
          Typical CPU {formatPercent({ value: typicalCpu({ minutes }) })} · peak memory{" "}
          {formatBytes({ bytes: peakMemory })} · {minutes.length} minutes
        </span>
        <select
          className="perf-select"
          value={hours}
          onChange={(event) => setHours(Number(event.target.value))}
        >
          {RANGES.map((range) => (
            <option key={range.hours} value={range.hours}>
              {range.label}
            </option>
          ))}
        </select>
      </div>
      <TimeChart
        label="CPU per minute · median (solid) and p95 (dashed)"
        format={(value) => formatPercent({ value })}
        series={[
          { values: minutes.map((m) => m.cpuMedian), tone: "accent", area: true },
          { values: minutes.map((m) => m.cpuP95), tone: "muted", dashed: true },
        ]}
      />
      <BarChart
        label="Minutes by median CPU"
        bars={cpuHistogram({ minutes }).map((bin) => ({ label: bin.label, value: bin.minutes }))}
      />
    </Card>
  );
}

function spikeHeadline({ spike }: { spike: Spike }) {
  if (spike.kind === "exit") {
    return `Closed without shutting down (crash or killed) · last seen at ${formatPercent({ value: spike.peakCpu })} CPU, ${formatBytes({ bytes: spike.peakRss })}`;
  }
  if (spike.kind === "cpu")
    return `CPU ${formatPercent({ value: spike.peakCpu })} (usual ${formatPercent({ value: spike.baselineCpu })})`;
  return `Memory ${formatBytes({ bytes: spike.peakRss })} (usual ${formatBytes({ bytes: spike.baselineRss })})`;
}

function SpikesCard() {
  const spikes = useSpikes();
  return (
    <Card
      eyebrow="Performance"
      title="Spikes"
      description="Moments CPU or memory jumped well above the last few minutes' median, times the app closed without shutting down, and what it was doing."
    >
      {spikes.length === 0 ? (
        <p className="perf-muted">No spikes recorded.</p>
      ) : (
        <ul className="perf-spikes">
          {spikes.map((spike) => (
            <li key={`${spike.at}-${spike.kind}`}>
              <div className="perf-row">
                <strong>{spikeHeadline({ spike })}</strong>
                <span className="perf-muted">{new Date(spike.at).toLocaleString()}</span>
              </div>
              <span className="perf-muted">
                {spike.activities?.length
                  ? spike.activities.join(", ")
                  : "Nothing marked as running"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DataCard() {
  const settings = useTelemetrySettings();
  const [error, setError] = useState<string | null>(null);
  if (!settings) return null;
  const update = (patch: Partial<TelemetrySettings>) => {
    saveTelemetrySettings({ next: { ...settings, ...patch } }).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : "Could not save"),
    );
  };
  return (
    <Card
      eyebrow="Performance"
      title="Performance data"
      description="Saved on this device only, in the app's data folder. Nothing is sent anywhere."
    >
      <label className="perf-toggle">
        <Checkbox
          checked={settings.monitor}
          onChange={(event) => update({ monitor: event.target.checked })}
          data-test="perf-monitor"
        />
        <span>
          <strong>Performance monitor</strong>
          <small>
            Measures this app's CPU and memory every 2 seconds. Off: nothing is measured or
            recorded, and the status bar readout hides.
          </small>
        </span>
      </label>
      <label className="perf-toggle">
        <Checkbox
          checked={settings.keepHistory}
          disabled={!settings.monitor}
          onChange={(event) => update({ keepHistory: event.target.checked })}
        />
        <span>
          <strong>Save performance history</strong>
          <small>
            Off: the live view and this session's history only, gone when the app closes.
          </small>
        </span>
      </label>
      <div className="perf-row">
        <span>Keep for</span>
        <select
          className="perf-select"
          value={settings.retentionDays}
          onChange={(event) => update({ retentionDays: Number(event.target.value) })}
        >
          {[1, 7, 14, 30].map((days) => (
            <option key={days} value={days}>
              {days === 1 ? "1 day" : `${days} days`}
            </option>
          ))}
        </select>
      </div>
      <div>
        <button
          type="button"
          className="settings-step perf-clear"
          onClick={() => void clearTelemetryHistory()}
        >
          Clear performance history
        </button>
      </div>
      {error ? (
        <p className="perf-muted" role="alert">
          {error}
        </p>
      ) : null}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
