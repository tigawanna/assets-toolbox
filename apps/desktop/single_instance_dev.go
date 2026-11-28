//go:build dev

package main

import "github.com/wailsapp/wails/v2/pkg/options"

// Wails dev builds are tagged `dev`. Skipping the single-instance lock avoids
// an orphaned binary from a previous dev run taking the D-Bus name and making
// the fresh instance exit before a window ever opens.
func singleInstanceLock() *options.SingleInstanceLock {
	return nil
}
