//go:build dev

package main

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Dev builds must never check GitHub for updates: they run at a fixed local
// version and would otherwise prompt to "upgrade" to a release build.
func initUpdater(_ *application.App, _ *slog.Logger) error {
	return nil
}

func checkForUpdatesOnLaunch(_ *application.App, _ *slog.Logger) {}
