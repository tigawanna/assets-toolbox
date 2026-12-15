//go:build dev

package updater

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Dev builds must never check GitHub for updates: they run at a fixed local
// version and would otherwise prompt to "upgrade" to a release build.
func Init(_ *application.App, _ *slog.Logger) error {
	return nil
}

func CheckOnLaunch(_ *application.App, _ *slog.Logger) {}
