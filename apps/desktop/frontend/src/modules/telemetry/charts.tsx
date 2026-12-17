/* Dependency-free SVG charts for the Performance settings: lines over time
   and a bar histogram, coloured from the app's theme variables. */
import type { CSSProperties } from "react";

/** tone picks a colour class from performance.css. */
type Series = {
  values: number[];
  tone: "accent" | "muted" | "bright";
  area?: boolean;
  dashed?: boolean;
};

const WIDTH = 600;
const HEIGHT = 120;

export function TimeChart({
  series,
  label,
  format,
}: {
  series: Series[];
  label: string;
  format: (value: number) => string;
}) {
  const count = Math.max(0, ...series.map((s) => s.values.length));
  const top = Math.max(1, ...series.flatMap((s) => s.values));
  if (count < 2) return <p className="perf-muted">Not enough data yet.</p>;
  const x = (index: number) => (index / (count - 1)) * WIDTH;
  const y = (value: number) => HEIGHT - (value / top) * (HEIGHT - 4) - 2;
  const points = (values: number[]) => values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <figure className="perf-chart" aria-label={label}>
      <figcaption>
        <span>{label}</span>
        <span>max {format(top)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img">
        {series.map((s) => (
          <g key={s.tone + String(s.dashed)} className={`perf-tone-${s.tone}`}>
            {s.area ? (
              <polygon
                points={`0,${HEIGHT} ${points(s.values)} ${x(s.values.length - 1)},${HEIGHT}`}
                fill="currentColor"
                opacity={0.18}
              />
            ) : null}
            <polyline
              points={points(s.values)}
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              strokeDasharray={s.dashed ? "4 3" : undefined}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        ))}
      </svg>
    </figure>
  );
}

export function BarChart({
  bars,
  label,
}: {
  bars: { label: string; value: number }[];
  label: string;
}) {
  const top = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <figure className="perf-chart" aria-label={label}>
      <figcaption>
        <span>{label}</span>
      </figcaption>
      <div className="perf-bars">
        {bars.map((bar) => (
          <div key={bar.label} className="perf-bar" title={`${bar.label}: ${bar.value}`}>
            <span
              className="perf-bar-fill"
              style={{ "--bar-height": `${(bar.value / top) * 100}%` } as CSSProperties}
            />
            <small>{bar.label}</small>
          </div>
        ))}
      </div>
    </figure>
  );
}
