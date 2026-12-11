//go:build !linux || dev

package main

import "log/slog"

// Desktop integration only applies to release builds on Linux; dev builds run
// from temporary paths that must not become the menu entry.
func installDesktopIntegration(*slog.Logger) {}
