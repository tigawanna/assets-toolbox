package telemetry

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"time"
)

// Crash detection without a crash handler: while the app runs it keeps a
// small "running" marker file next to telemetry.db, rewritten once a minute
// with the time and what the app was doing. A clean Stop deletes it. If the
// next launch finds the marker, the app never reached Stop (a crash, a kill,
// a power cut), so Start records an "exit" spike at the last heartbeat with
// the activities from then: roughly when it died and what it was doing.

// heartbeat is the marker file's content.
type heartbeat struct {
	At         int64    `json:"at"`         // Unix ms of the last write
	StartedAt  int64    `json:"startedAt"`  // when this run began
	Activities []string `json:"activities"` // open or recent work at At
	RSSBytes   uint64   `json:"rssBytes"`   // memory at At
	CPUPercent float64  `json:"cpuPercent"` // CPU at At
}

func (m *Monitor) markerPath() string {
	if m.opts.DBPath == "" {
		return ""
	}
	return m.opts.DBPath + ".running"
}

// checkUncleanExit turns a marker left by the previous run into a spike.
func (m *Monitor) checkUncleanExit(ctx context.Context) {
	path := m.markerPath()
	if path == "" {
		return
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) || err != nil {
		return
	}
	var last heartbeat
	if json.Unmarshal(data, &last) != nil || last.At == 0 {
		return
	}
	m.addSpike(ctx, Spike{
		At:         last.At,
		EndedAt:    last.At,
		Kind:       "exit", // the app stopped without shutting down
		PeakCPU:    last.CPUPercent,
		PeakRSS:    last.RSSBytes,
		Activities: last.Activities,
	})
}

// writeHeartbeat refreshes the marker. Errors only cost crash detection.
func (m *Monitor) writeHeartbeat(startedAt time.Time, sample *Sample) {
	path := m.markerPath()
	if path == "" {
		return
	}
	beat := heartbeat{At: time.Now().UnixMilli(), StartedAt: startedAt.UnixMilli(), Activities: []string{}}
	if sample != nil {
		beat.Activities = sample.Activities
		beat.RSSBytes = sample.RSSBytes
		beat.CPUPercent = sample.CPUPercent
	}
	data, err := json.Marshal(beat)
	if err != nil {
		return
	}
	_ = os.WriteFile(path, data, 0o600)
}

// clearHeartbeat removes the marker on a clean shutdown.
func (m *Monitor) clearHeartbeat() {
	if path := m.markerPath(); path != "" {
		_ = os.Remove(path)
	}
}
