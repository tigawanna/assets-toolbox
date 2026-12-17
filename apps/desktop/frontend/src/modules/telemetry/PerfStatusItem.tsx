/* Status bar readout of the app's own CPU and memory, from the 2 s samples Go
   pushes. Clicking opens Settings → Performance. Hidden while the monitor is
   off or before the first sample. */
import { Link } from "@tanstack/react-router";
import { Activity } from "lucide-react";
import { formatBytes, formatPercent } from "./format";
import { useRecentSamples, useTelemetrySettings } from "./telemetry";
import "./performance.css";

export function PerfStatusItem() {
  const samples = useRecentSamples();
  const settings = useTelemetrySettings();
  const latest = samples.at(-1);
  if (!latest || settings?.monitor === false) return null;
  const busy = latest.activities ?? [];
  const title = [
    `App ${formatPercent({ value: latest.appCpuPercent })} · page ${formatPercent({ value: latest.webviewCpuPercent })} of all cores`,
    `Memory ${formatBytes({ bytes: latest.rssBytes })} across ${latest.processes} processes`,
    busy.length > 0 ? `Running: ${busy.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <Link
      to="/settings"
      hash="performance"
      className="statusbar-item"
      title={title}
      data-test="status-perf"
    >
      <Activity size={12} aria-hidden="true" />
      <span className="perf-numeric">
        {formatPercent({ value: latest.cpuPercent })} · {formatBytes({ bytes: latest.rssBytes })}
      </span>
    </Link>
  );
}
