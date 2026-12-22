//go:build dev

package updater

import (
	"context"
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Dev builds must never check GitHub for updates: they run at a fixed local
// version and would otherwise prompt to "upgrade" to a release build.
func Init(_ *application.App, _ *slog.Logger) error {
	return nil
}

func CheckOnLaunch(_ *application.App, _ *slog.Logger) {}

// Installer is nil in dev builds, so the page offers downloads instead of an
// in-place update it could not perform.
func Installer(_ *application.App) func(ctx context.Context) error { return nil }

// DevBuild is true here: the version is a placeholder, not a release.
const DevBuild = true
