//go:build dev

package main

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Wails dev builds are tagged `dev`. Skipping the single-instance lock avoids
// an orphaned binary from a previous dev run taking the D-Bus name and making
// the fresh instance exit before a window ever opens.
func singleInstanceLock(_ *slog.Logger) *application.SingleInstanceOptions {
	return nil
}
