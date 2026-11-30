//go:build !dev

package main

import (
	"context"
	_ "embed"
	"log/slog"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

const updaterRepository = "tigawanna/assets-toolbox"

//go:embed updater-window.html
var updaterWindowHTML string

// initUpdater wires the built-in v3 updater to GitHub Releases. Releases ship
// SHA256SUMS, which the GitHub provider uses to digest-check the downloaded
// artifact. See docs/plans/wails-v3-migration-plan.md for the signed-payload
// upgrade path.
func initUpdater(app *application.App, logger *slog.Logger) error {
	provider, err := github.New(github.Config{
		Repository:    updaterRepository,
		ChecksumAsset: "SHA256SUMS",
		AssetMatcher:  matchReleaseAsset,
	})
	if err != nil {
		return err
	}
	logger.Info("updater configured", "repository", updaterRepository, "version", appVersion)
	return app.Updater.Init(updater.Config{
		CurrentVersion: appVersion,
		Providers:      []updater.Provider{provider},
		CheckInterval:  6 * time.Hour,
		Window: &updater.BuiltinWindow{
			HTML:    updaterWindowHTML,
			Options: updater.WindowOptions{Title: "Assets Toolbox — Update"},
		},
	})
}

// checkForUpdatesOnLaunch performs one silent check shortly after startup.
// Check alone emits no window, so an up-to-date launch stays quiet; the
// built-in UI is opened only when a newer release is actually available.
func checkForUpdatesOnLaunch(app *application.App, logger *slog.Logger) {
	go func() {
		time.Sleep(2 * time.Second)
		ctx := context.Background()
		release, err := app.Updater.Check(ctx)
		if err != nil {
			logger.Warn("update check failed", "error", err)
			return
		}
		if release == nil {
			logger.Info("no update available", "version", appVersion)
			return
		}
		logger.Info("update available", "version", release.Version)
		if err := app.Updater.CheckAndInstall(ctx); err != nil {
			logger.Error("update install failed", "error", err)
		}
	}()
}

// matchReleaseAsset only selects artifacts the updater can actually swap in:
// a single binary (Linux/Windows) or the macOS .app zip. The Linux .tar.gz and
// .deb are for first-time installation — the tarball has a top-level directory
// and cannot replace a single binary on disk.
func matchReleaseAsset(req updater.CheckRequest, assets []github.ReleaseAsset) int {
	platform := strings.ToLower(req.Platform)
	arch := strings.ToLower(req.Arch)
	exact := "assets-toolbox-" + platform + "-" + arch

	for i, asset := range assets {
		name := strings.ToLower(asset.Name)
		if name == exact || name == exact+".exe" {
			return i
		}
	}
	if platform == "darwin" {
		for i, asset := range assets {
			name := strings.ToLower(asset.Name)
			if strings.Contains(name, "darwin") && strings.Contains(name, "-universal.") && strings.HasSuffix(name, ".zip") {
				return i
			}
		}
	}
	return -1
}
