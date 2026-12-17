package telemetry

import (
	"context"
	"slices"
	"time"
)

// The sampler's writes and the page's reads. Each locks mu only to touch the
// in-memory slices or copy the settings and store pointer, then does any
// database work unlocked (see the Monitor doc comment for why).

func (m *Monitor) addSample(sample Sample) {
	m.mu.Lock()
	m.recent = append(m.recent, sample)
	if len(m.recent) > recentLimit {
		m.recent = m.recent[len(m.recent)-recentLimit:]
	}
	m.mu.Unlock()
	if m.opts.OnSample != nil {
		m.opts.OnSample(sample)
	}
}

func (m *Monitor) addMinute(ctx context.Context, stats MinuteStats) {
	m.mu.Lock()
	m.minutes = append(m.minutes, stats)
	if len(m.minutes) > sessionMins {
		m.minutes = m.minutes[len(m.minutes)-sessionMins:]
	}
	keep, store := m.settings.KeepHistory, m.store
	m.mu.Unlock()
	if keep && store != nil {
		if err := store.saveMinute(ctx, stats); err != nil {
			m.opts.Log.Warn("telemetry: save minute", "error", err)
		}
	}
}

func (m *Monitor) addSpike(ctx context.Context, spike Spike) {
	m.mu.Lock()
	keep, store := m.settings.KeepHistory, m.store
	m.mu.Unlock()
	if keep && store != nil {
		id, err := store.saveSpike(ctx, spike)
		if err != nil {
			m.opts.Log.Warn("telemetry: save spike", "error", err)
		}
		spike.ID = id
	}
	m.opts.Log.Info("performance spike", "kind", spike.Kind, "peakCpu", spike.PeakCPU,
		"peakRss", spike.PeakRSS, "activities", spike.Activities)
	m.mu.Lock()
	m.spikes = append(m.spikes, spike)
	if len(m.spikes) > sessionSpikes {
		m.spikes = m.spikes[len(m.spikes)-sessionSpikes:]
	}
	m.mu.Unlock()
	if m.opts.OnSpike != nil {
		m.opts.OnSpike(spike)
	}
}

func (m *Monitor) prune(ctx context.Context) {
	m.mu.Lock()
	days, store := m.settings.RetentionDays, m.store
	m.mu.Unlock()
	cutoff := time.Now().AddDate(0, 0, -days)
	if store != nil {
		if err := store.prune(ctx, cutoff); err != nil {
			m.opts.Log.Warn("telemetry: prune", "error", err)
		}
	}
}

// Recent returns the samples of the last 10 minutes, oldest first.
func (m *Monitor) Recent() []Sample {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.recent) // a copy: the sampler keeps appending to ours
}

// History returns per-minute stats for the last `hours`: saved ones when
// history is kept, else this session's.
func (m *Monitor) History(ctx context.Context, hours int) ([]MinuteStats, error) {
	since := time.Now().Add(-time.Duration(max(hours, 1)) * time.Hour)
	m.mu.Lock()
	keep, store := m.settings.KeepHistory, m.store
	session := slices.Clone(m.minutes)
	m.mu.Unlock()
	if keep && store != nil {
		return store.minutesSince(ctx, since)
	}
	out := []MinuteStats{}
	for _, stats := range session {
		if stats.Minute >= since.UnixMilli() {
			out = append(out, stats)
		}
	}
	return out, nil
}

// Spikes returns the latest spikes, newest first.
func (m *Monitor) Spikes(ctx context.Context, limit int) ([]Spike, error) {
	limit = min(max(limit, 1), 500)
	m.mu.Lock()
	keep, store := m.settings.KeepHistory, m.store
	session := slices.Clone(m.spikes)
	m.mu.Unlock()
	if keep && store != nil {
		return store.spikes(ctx, limit)
	}
	slices.Reverse(session)
	return session[:min(limit, len(session))], nil
}

// Settings returns the current settings.
func (m *Monitor) Settings() Settings {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.settings
}

// SetSettings saves new settings; they apply from the next tick.
func (m *Monitor) SetSettings(settings Settings) (Settings, error) {
	settings = settings.normalise()
	if err := saveSettings(m.opts.SettingsPath, settings); err != nil {
		return m.Settings(), err
	}
	m.mu.Lock()
	m.settings = settings
	if !settings.Monitor {
		// Drop the live window so the chart doesn't show stale numbers as
		// if they were current when the monitor comes back.
		m.recent = nil
	}
	m.mu.Unlock()
	return settings, nil
}

// ClearHistory deletes saved and in-memory performance history.
func (m *Monitor) ClearHistory(ctx context.Context) error {
	m.mu.Lock()
	m.minutes, m.spikes = nil, nil
	store := m.store
	m.mu.Unlock()
	if store == nil {
		return nil
	}
	return store.clearPerf(ctx)
}
