-- telemetry.db: the app's own health data. It is a separate file from the
-- library (local.db) because it is about this install, not the user's
-- data: it survives sign-out and a library reset, and never syncs.
-- Runs on every open, so each statement must be safe to repeat.

-- One row per minute of samples (see MinuteStats in stats.go).
CREATE TABLE IF NOT EXISTS perf_minutes (
  minute     INTEGER PRIMARY KEY NOT NULL, -- Unix ms at the minute's start
  samples    INTEGER NOT NULL,
  cpu_median REAL NOT NULL,
  cpu_p95    REAL NOT NULL,
  cpu_max    REAL NOT NULL,
  rss_median INTEGER NOT NULL,
  rss_max    INTEGER NOT NULL
);

-- CPU or memory jumps and what was running at the time.
CREATE TABLE IF NOT EXISTS perf_spikes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  at           INTEGER NOT NULL,
  ended_at     INTEGER NOT NULL,
  kind         TEXT NOT NULL,
  peak_cpu     REAL NOT NULL,
  peak_rss     INTEGER NOT NULL,
  baseline_cpu REAL NOT NULL,
  baseline_rss INTEGER NOT NULL,
  activities   TEXT NOT NULL -- JSON array of names
);
CREATE INDEX IF NOT EXISTS perf_spikes_at ON perf_spikes (at);
