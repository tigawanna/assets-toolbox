package telemetry

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestSummariseMinute(t *testing.T) {
	samples := []Sample{
		{CPUPercent: 1, RSSBytes: 100},
		{CPUPercent: 3, RSSBytes: 300},
		{CPUPercent: 2, RSSBytes: 200},
		{CPUPercent: 50, RSSBytes: 900},
	}
	stats := summarise(time.UnixMilli(60_000), samples)
	if stats.Samples != 4 || stats.CPUMax != 50 || stats.RSSMax != 900 {
		t.Fatalf("unexpected stats %+v", stats)
	}
	if stats.CPUMedian != 2 {
		t.Fatalf("median = %v, want 2", stats.CPUMedian)
	}
	if stats.Minute != 60_000 {
		t.Fatalf("minute = %d", stats.Minute)
	}
}

func TestSpikeDetectorRecordsActivitiesAndCloses(t *testing.T) {
	var d spikeDetector
	at := int64(0)
	feed := func(cpu float64, names ...string) *Spike {
		at += 2000
		return d.observe(Sample{At: at, CPUPercent: cpu, RSSBytes: 300 << 20, Activities: names})
	}
	for range minBaseline {
		if spike := feed(5); spike != nil {
			t.Fatal("calm samples must not spike")
		}
	}
	feed(60, "embeddings: index batch")
	feed(80, "embeddings: index batch", "page: export")
	for range quietToClose - 1 {
		if spike := feed(5); spike != nil {
			t.Fatal("closed too early")
		}
	}
	spike := feed(5)
	if spike == nil {
		t.Fatal("spike should close after calm samples")
	}
	if spike.Kind != "cpu" || spike.PeakCPU != 80 || spike.BaselineCPU != 5 {
		t.Fatalf("unexpected spike %+v", spike)
	}
	want := []string{"embeddings: index batch", "page: export"}
	if !slices.Equal(spike.Activities, want) {
		t.Fatalf("activities = %v, want %v", spike.Activities, want)
	}
}

func TestSpikeDetectorIgnoresSteadyLoad(t *testing.T) {
	var d spikeDetector
	for i := range 200 {
		if spike := d.observe(Sample{At: int64(i), CPUPercent: 40, RSSBytes: 1 << 30}); spike != nil || d.current != nil {
			t.Fatalf("steady 40%% load counted as a spike at sample %d", i)
		}
	}
}

func TestSpikeDetectorMemory(t *testing.T) {
	var d spikeDetector
	for i := range minBaseline {
		d.observe(Sample{At: int64(i), CPUPercent: 2, RSSBytes: 300 << 20})
	}
	d.observe(Sample{At: 100, CPUPercent: 2, RSSBytes: 900 << 20})
	if d.current == nil || d.current.Kind != "memory" {
		t.Fatalf("expected an open memory spike, got %+v", d.current)
	}
}

func TestActivityNamesIncludeRecentlyEnded(t *testing.T) {
	tr := &tracker{}
	now := time.Now()
	open := tr.begin("sync", now)
	done := tr.begin("index", now)
	tr.finish(done, now)
	tr.finish(done, now) // twice is harmless
	if got := tr.names(now.Add(time.Second)); !slices.Equal(got, []string{"sync", "index"}) {
		t.Fatalf("names = %v", got)
	}
	if got := tr.names(now.Add(recentWindow + time.Second)); !slices.Equal(got, []string{"sync"}) {
		t.Fatalf("after the window, names = %v", got)
	}
	tr.finish(open, now)
}

func TestDBRoundTrip(t *testing.T) {
	ctx := context.Background()
	store, err := openDB(filepath.Join(t.TempDir(), "telemetry.db"))
	if err != nil {
		t.Fatal(err)
	}
	// defer runs when the test function returns, in last-in-first-out order.
	defer store.close()

	now := time.Now()
	if err := store.saveMinute(ctx, MinuteStats{Minute: now.UnixMilli(), Samples: 30, CPUMedian: 4}); err != nil {
		t.Fatal(err)
	}
	minutes, err := store.minutesSince(ctx, now.Add(-time.Hour))
	if err != nil || len(minutes) != 1 || minutes[0].CPUMedian != 4 {
		t.Fatalf("minutes = %+v, err %v", minutes, err)
	}

	if _, err := store.saveSpike(ctx, Spike{At: now.UnixMilli(), Kind: "cpu", Activities: []string{"sync"}}); err != nil {
		t.Fatal(err)
	}
	spikes, err := store.spikes(ctx, 10)
	if err != nil || len(spikes) != 1 || !slices.Equal(spikes[0].Activities, []string{"sync"}) {
		t.Fatalf("spikes = %+v, err %v", spikes, err)
	}

	if err := store.prune(ctx, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if minutes, _ := store.minutesSince(ctx, time.UnixMilli(0)); len(minutes) != 0 {
		t.Fatalf("prune left %d minutes", len(minutes))
	}
}

func TestMonitorSamplesAndKeepsSessionHistoryWhenNotSaving(t *testing.T) {
	dir := t.TempDir()
	m := NewMonitor(Options{
		DBPath:       filepath.Join(dir, "telemetry.db"),
		SettingsPath: filepath.Join(dir, "telemetry.json"),
		Interval:     20 * time.Millisecond,
	})
	if _, err := m.SetSettings(Settings{Monitor: true, KeepHistory: false, RetentionDays: 7}); err != nil {
		t.Fatal(err)
	}
	m.Start()
	deadline := time.Now().Add(2 * time.Second)
	for len(m.Recent()) < 3 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	m.Stop()
	if len(m.Recent()) < 3 {
		t.Fatal("sampler produced no samples")
	}
}

func TestMonitorOffSamplesNothingAndResumes(t *testing.T) {
	dir := t.TempDir()
	m := NewMonitor(Options{
		DBPath:       filepath.Join(dir, "telemetry.db"),
		SettingsPath: filepath.Join(dir, "telemetry.json"),
		Interval:     20 * time.Millisecond,
	})
	off := DefaultSettings()
	off.Monitor = false
	if _, err := m.SetSettings(off); err != nil {
		t.Fatal(err)
	}
	m.Start()
	defer m.Stop()
	time.Sleep(200 * time.Millisecond)
	if n := len(m.Recent()); n != 0 {
		t.Fatalf("%d samples while the monitor is off", n)
	}

	if _, err := m.SetSettings(DefaultSettings()); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for len(m.Recent()) < 2 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if len(m.Recent()) < 2 {
		t.Fatal("the monitor did not resume sampling")
	}
}

func TestSettingsFromBeforeTheMonitorSwitchKeepItOn(t *testing.T) {
	path := filepath.Join(t.TempDir(), "telemetry.json")
	if err := os.WriteFile(path, []byte(`{"keepHistory":false,"retentionDays":7}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := loadSettings(path); !got.Monitor || got.KeepHistory {
		t.Fatalf("loadSettings = %+v, want monitor on and the saved keepHistory", got)
	}
}

func TestUncleanExitIsRecordedOnTheNextStart(t *testing.T) {
	dir := t.TempDir()
	opts := Options{
		DBPath:       filepath.Join(dir, "telemetry.db"),
		SettingsPath: filepath.Join(dir, "telemetry.json"),
		Interval:     time.Hour, // no sampling needed
	}
	// A run that "crashed": its marker is still there.
	crashed := NewMonitor(opts)
	crashed.writeHeartbeat(time.Now(), &Sample{Activities: []string{"sync: now"}, RSSBytes: 42})

	next := NewMonitor(opts)
	next.Start()
	spikes, err := next.Spikes(context.Background(), 10)
	if err != nil {
		t.Fatal(err)
	}
	next.Stop()
	if len(spikes) != 1 || spikes[0].Kind != "exit" || spikes[0].Activities[0] != "sync: now" {
		t.Fatalf("spikes = %+v, want one exit spike with the last activity", spikes)
	}
	if _, err := os.Stat(opts.DBPath + ".running"); !os.IsNotExist(err) {
		t.Fatal("a clean Stop must remove the running marker")
	}

	// A clean run leaves nothing to report next time.
	again := NewMonitor(opts)
	again.Start()
	later, _ := again.Spikes(context.Background(), 10)
	n := len(later) - len(spikes)
	again.Stop()
	if n != 0 {
		t.Fatalf("%d spikes after a clean exit, want 0", n)
	}
}
