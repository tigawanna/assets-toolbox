//go:build !(linux && cgo && gtk3)

package pinchzoom

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Install does nothing on this platform.
func Install(application.Window, *slog.Logger) {}
