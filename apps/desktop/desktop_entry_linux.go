//go:build linux && !dev

package main

import (
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
)

// installDesktopIntegration gives a standalone binary a menu entry and a dock
// icon. It never blocks startup and never fails it: integration is cosmetic.
// Set ASSETS_TOOLBOX_NO_DESKTOP_ENTRY=1 to opt out.
func installDesktopIntegration(logger *slog.Logger) {
	if os.Getenv("ASSETS_TOOLBOX_NO_DESKTOP_ENTRY") != "" {
		return
	}
	go func() {
		exe := os.Getenv("APPIMAGE") // the AppImage file, not its mount point
		if exe == "" {
			path, err := os.Executable()
			if err != nil {
				logger.Warn("desktop entry skipped", "error", err)
				return
			}
			if resolved, err := filepath.EvalSymlinks(path); err == nil {
				path = resolved
			}
			exe = path
		}

		dataHome := os.Getenv("XDG_DATA_HOME")
		if dataHome == "" {
			home, err := os.UserHomeDir()
			if err != nil {
				logger.Warn("desktop entry skipped", "error", err)
				return
			}
			dataHome = filepath.Join(home, ".local", "share")
		}

		changed, err := ensureDesktopEntry(dataHome, exe, appIcon)
		if err != nil {
			logger.Warn("desktop entry not updated", "error", err)
			return
		}
		if !changed {
			return
		}
		logger.Info("desktop entry installed", "exe", exe)
		// Best effort: most desktops notice the new files without these.
		if path, err := exec.LookPath("update-desktop-database"); err == nil {
			_ = exec.Command(path, "-q", filepath.Join(dataHome, "applications")).Run()
		}
		if path, err := exec.LookPath("gtk-update-icon-cache"); err == nil {
			_ = exec.Command(path, "-q", "-t", filepath.Join(dataHome, "icons", "hicolor")).Run()
		}
	}()
}
