// Package telemetry measures the desktop app's own health: CPU and memory of
// the Go process and its WebView, spikes with what was running at the time,
// and unclean exits (crash.go). Nothing leaves the machine; data lives in
// telemetry.db under the OS state directory.
package telemetry

import (
	"context"
	"log/slog"
	"sync"
	"time"
)

// Options configure a Monitor.
type Options struct {
	DBPath       string // telemetry.db
	SettingsPath string // telemetry.json
	Log          *slog.Logger
	Interval     time.Duration // 0: every 2 s
	// OnSample and OnSpike are called from the sampler goroutine, outside
	// any lock, so they may emit Wails events (which can block briefly).
	OnSample func(Sample)
	OnSpike  func(Spike)
}

const (
	recentLimit   = 300  // 10 minutes of samples at 2 s, for the live chart
	sessionMins   = 1440 // a day of minutes kept in memory
	sessionSpikes = 200
	pruneEvery    = time.Hour
)

// Monitor samples the app and keeps the results.
//
// mu guards settings, recent, minutes, spikes and store. Every holder copies
// or appends and lets go; database I/O, callbacks and event emits all happen
// after unlocking. If the sampler held mu while writing to SQLite, a page
// asking for History during a slow write would freeze its Wails call (and
// the UI thread waiting on it) for as long as the disk took.
type Monitor struct {
	opts Options

	mu       sync.Mutex
	settings Settings
	recent   []Sample
	minutes  []MinuteStats
	spikes   []Spike
	store    *db // nil when telemetry.db could not be opened

	// cancel stops the sampler; wg counts it (one goroutine) so Stop can
	// wait for it to return before closing the database under it.
	cancel context.CancelFunc
	wg     sync.WaitGroup
}

// NewMonitor reads the settings. Nothing runs until Start.
func NewMonitor(opts Options) *Monitor {
	if opts.Interval <= 0 {
		opts.Interval = 2 * time.Second
	}
	if opts.Log == nil {
		opts.Log = slog.Default()
	}
	return &Monitor{opts: opts, settings: loadSettings(opts.SettingsPath)}
}

// Start opens telemetry.db and launches the sampler goroutine.
func (m *Monitor) Start() {
	store, err := openDB(m.opts.DBPath)
	if err != nil {
		// Live numbers still work without the file; only history is lost.
		m.opts.Log.Warn("telemetry history unavailable", "error", err)
	}
	m.mu.Lock()
	m.store = store
	m.mu.Unlock()

	ctx, cancel := context.WithCancel(context.Background())
	m.cancel = cancel
	// Before the first heartbeat overwrites it: did the last run crash?
	m.checkUncleanExit(ctx)
	m.writeHeartbeat(time.Now(), nil)
	// Add(1) before `go`: if Stop ran between the two, Wait must already
	// see a count of 1, or it would return while the goroutine starts up.
	m.wg.Add(1)
	go func() {
		defer m.wg.Done()
		m.run(ctx)
	}()
}

// Stop ends the sampler, waits for it, then closes the database.
func (m *Monitor) Stop() {
	if m.cancel == nil {
		return
	}
	m.cancel()
	m.wg.Wait() // the goroutine may be mid-write; let it finish first
	m.mu.Lock()
	store := m.store
	m.store = nil
	m.mu.Unlock()
	if store != nil {
		_ = store.close()
	}
	m.clearHeartbeat() // reaching here is a clean exit
}

// run is the sampler goroutine. ctx.Done() is its only way out; Stop
// cancels it.
func (m *Monitor) run(ctx context.Context) {
	reader, err := newProcessReader()
	if err != nil {
		m.opts.Log.Warn("telemetry sampler unavailable", "error", err)
		return
	}
	m.prune(ctx)
	ticker := time.NewTicker(m.opts.Interval)
	defer ticker.Stop()
	var detector spikeDetector
	var minute time.Time
	var bucket []Sample
	lastPrune := time.Now()
	startedAt := time.Now()
	paused := false

	for {
		// select waits on several channels at once and takes whichever is
		// ready first: a cancelled context or the next tick.
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			if !m.Settings().Monitor {
				// Off: skip the process reads entirely. The ticker keeps
				// running so turning the monitor back on needs no restart;
				// waking every 2 s to check one bool costs nothing measurable.
				paused = true
				continue
			}
			if paused {
				// Back on. Percent(0) reports CPU since its previous call,
				// which was before the pause, so this first reading would
				// average over the whole time off. Take it to reset the
				// baseline, and start a fresh minute and spike window.
				paused = false
				reader.read()
				detector = spikeDetector{}
				bucket, minute = bucket[:0], time.Time{}
				continue
			}
			sample := toSample(now, reader.read(), activities.names(now))
			start := now.Truncate(time.Minute)
			if !minute.IsZero() && start.After(minute) && len(bucket) > 0 {
				m.writeHeartbeat(startedAt, &sample)
				m.addMinute(ctx, summarise(minute, bucket))
				bucket = bucket[:0]
			}
			minute = start
			bucket = append(bucket, sample)
			m.addSample(sample)
			if spike := detector.observe(sample); spike != nil {
				m.addSpike(ctx, *spike)
			}
			if now.Sub(lastPrune) >= pruneEvery {
				m.prune(ctx)
				lastPrune = now
			}
		}
	}
}

func toSample(now time.Time, r reading, names []string) Sample {
	return Sample{
		At:                now.UnixMilli(),
		CPUPercent:        r.appCPU + r.webviewCPU,
		AppCPUPercent:     r.appCPU,
		WebviewCPUPercent: r.webviewCPU,
		RSSBytes:          r.rssBytes,
		GoHeapBytes:       r.goHeapBytes,
		Processes:         r.processes,
		Activities:        names,
	}
}
