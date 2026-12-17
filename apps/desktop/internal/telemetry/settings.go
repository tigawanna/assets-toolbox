package telemetry

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

// Settings are the user's choices on Settings → Performance.
type Settings struct {
	// Monitor turns the CPU and memory sampler on. Off, nothing is sampled
	// (no process reads every 2 s), the status bar readout hides, and no
	// minutes or spikes are recorded.
	Monitor bool `json:"monitor"`
	// KeepHistory saves per-minute stats and spikes to telemetry.db. Off,
	// they live in memory only, for as long as the app stays open.
	KeepHistory bool `json:"keepHistory"`
	// RetentionDays is how long saved history is kept.
	RetentionDays int `json:"retentionDays"`
}

// DefaultSettings: monitor and history on, kept for a week (owner call,
// 2026-12-17). loadSettings decodes the file over these defaults, so a file
// saved before a field existed keeps that field's default (Monitor stays on).
func DefaultSettings() Settings {
	return Settings{Monitor: true, KeepHistory: true, RetentionDays: 7}
}

// normalise clamps values a hand-edited file could get wrong.
func (s Settings) normalise() Settings {
	s.RetentionDays = min(max(s.RetentionDays, 1), 90)
	return s
}

func loadSettings(path string) Settings {
	data, err := os.ReadFile(path)
	if err != nil {
		return DefaultSettings()
	}
	settings := DefaultSettings()
	if err := json.Unmarshal(data, &settings); err != nil {
		return DefaultSettings()
	}
	return settings.normalise()
}

func saveSettings(path string, settings Settings) error {
	if path == "" {
		return errors.New("telemetry: no settings path")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return err
	}
	// Write a temp file and rename it over the old one: a rename is atomic,
	// so a crash mid-write never leaves a half-written settings file.
	temp := path + ".tmp"
	if err := os.WriteFile(temp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(temp, path)
}
