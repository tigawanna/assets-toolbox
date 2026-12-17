package telemetry

import (
	"context"
	"database/sql"
	// A blank import (`_`) runs a package's init without using its names.
	// Here `embed` must be imported for the //go:embed line below to work.
	_ "embed"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	// Blank import: registers the "sqlite" driver with database/sql, the
	// same pure-Go driver the Studio store uses.
	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaSQL string

// db is telemetry.db. Every method takes a context so a slow disk can't hold
// up shutdown forever.
type db struct {
	pool *sql.DB
}

func openDB(path string) (*db, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("telemetry: create dir: %w", err)
	}
	// _pragma in the DSN runs on every new connection of the pool: wait up to
	// 5 s for a lock instead of failing at once, and use WAL so a reader never
	// blocks the sampler's writes.
	pool, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, fmt.Errorf("telemetry: open %s: %w", path, err)
	}
	// Writes come from one goroutine at a time and reads are small, so two
	// connections are plenty.
	pool.SetMaxOpenConns(2)
	for _, statement := range strings.Split(schemaSQL, ";\n") {
		if strings.TrimSpace(stripComments(statement)) == "" {
			continue
		}
		if _, err := pool.Exec(statement); err != nil {
			_ = pool.Close()
			// %w wraps err, so callers can still errors.Is / errors.As it.
			return nil, fmt.Errorf("telemetry: schema: %w", err)
		}
	}
	return &db{pool: pool}, nil
}

func stripComments(statement string) string {
	var kept []string
	for _, line := range strings.Split(statement, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(line), "--") {
			kept = append(kept, line)
		}
	}
	return strings.Join(kept, "\n")
}

func (d *db) close() error { return d.pool.Close() }

func (d *db) saveMinute(ctx context.Context, m MinuteStats) error {
	_, err := d.pool.ExecContext(ctx, `INSERT OR REPLACE INTO perf_minutes
(minute, samples, cpu_median, cpu_p95, cpu_max, rss_median, rss_max) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		m.Minute, m.Samples, m.CPUMedian, m.CPUP95, m.CPUMax, m.RSSMedian, m.RSSMax)
	return err
}

func (d *db) minutesSince(ctx context.Context, since time.Time) ([]MinuteStats, error) {
	rows, err := d.pool.QueryContext(ctx, `SELECT minute, samples, cpu_median, cpu_p95, cpu_max, rss_median, rss_max
FROM perf_minutes WHERE minute >= ? ORDER BY minute`, since.UnixMilli())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []MinuteStats{}
	for rows.Next() {
		var m MinuteStats
		if err := rows.Scan(&m.Minute, &m.Samples, &m.CPUMedian, &m.CPUP95, &m.CPUMax, &m.RSSMedian, &m.RSSMax); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

func (d *db) saveSpike(ctx context.Context, s Spike) (int64, error) {
	names, err := json.Marshal(s.Activities)
	if err != nil {
		return 0, err
	}
	result, err := d.pool.ExecContext(ctx, `INSERT INTO perf_spikes
(at, ended_at, kind, peak_cpu, peak_rss, baseline_cpu, baseline_rss, activities) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		s.At, s.EndedAt, s.Kind, s.PeakCPU, s.PeakRSS, s.BaselineCPU, s.BaselineRSS, string(names))
	if err != nil {
		return 0, err
	}
	return result.LastInsertId()
}

func (d *db) spikes(ctx context.Context, limit int) ([]Spike, error) {
	rows, err := d.pool.QueryContext(ctx, `SELECT id, at, ended_at, kind, peak_cpu, peak_rss, baseline_cpu, baseline_rss, activities
FROM perf_spikes ORDER BY at DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Spike{}
	for rows.Next() {
		var s Spike
		var names string
		if err := rows.Scan(&s.ID, &s.At, &s.EndedAt, &s.Kind, &s.PeakCPU, &s.PeakRSS, &s.BaselineCPU, &s.BaselineRSS, &names); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(names), &s.Activities); err != nil {
			s.Activities = nil
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// prune deletes everything older than cutoff, in one transaction.
func (d *db) prune(ctx context.Context, cutoff time.Time) error {
	ms := cutoff.UnixMilli()
	tx, err := d.pool.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	// Rollback after a successful Commit is a no-op, so deferring it covers
	// every early return without a second code path.
	defer tx.Rollback()
	for _, statement := range []string{
		`DELETE FROM perf_minutes WHERE minute < ?`,
		`DELETE FROM perf_spikes WHERE at < ?`,
	} {
		if _, err := tx.ExecContext(ctx, statement, ms); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// clearPerf deletes the performance history.
func (d *db) clearPerf(ctx context.Context) error {
	if _, err := d.pool.ExecContext(ctx, `DELETE FROM perf_minutes`); err != nil {
		return err
	}
	_, err := d.pool.ExecContext(ctx, `DELETE FROM perf_spikes`)
	return err
}
