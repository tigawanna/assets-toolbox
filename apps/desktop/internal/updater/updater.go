//go:build !dev

package updater

import (
	"context"
	_ "embed"
	"log/slog"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/releases"
)

const updaterRepository = "tigawanna/assets-toolbox"

//go:embed updater-window.html
var updaterWindowHTML string

// Init wires the built-in v3 updater to GitHub Releases. With a key in
// updater-public-key.txt every release must carry Ed25519ph signatures (see
// signedReleaseProvider); without one it falls back to the SHA256SUMS digest.
func Init(app *application.App, logger *slog.Logger) error {
	githubProvider, err := github.New(github.Config{
		Repository:    updaterRepository,
		ChecksumAsset: "SHA256SUMS",
		AssetMatcher:  matchReleaseAsset,
		// The default client allows 30 seconds for the whole download, too
		// little for 24 MB on a slow connection.
		HTTPClient: releases.NewClient(15 * time.Minute),
	})
	if err != nil {
		return err
	}
	publicKey, err := updaterPublicKey()
	if err != nil {
		return err
	}
	var provider updater.Provider = githubProvider
	if publicKey != nil {
		provider = newSignedReleaseProvider(githubProvider)
	} else {
		logger.Warn("updater has no public key; releases are only digest-checked")
	}
	logger.Info("updater configured", "repository", updaterRepository, "version", buildinfo.Version, "signed", publicKey != nil)
	return app.Updater.Init(updater.Config{
		CurrentVersion: buildinfo.Version,
		Providers:      []updater.Provider{provider},
		PublicKey:      publicKey,
		CheckInterval:  6 * time.Hour,
		Window: &updater.BuiltinWindow{
			HTML: updaterWindowHTML,
			// The page draws its own draggable title bar and close button, and
			// lays out in two columns at this size (see updater-window.html).
			Options: updater.WindowOptions{
				Title:     "Assets Toolbox — Update",
				Width:     720,
				Height:    500,
				Frameless: true,
			},
		},
	})
}

// CheckOnLaunch performs one silent check shortly after startup.
// Check alone emits no window, so an up-to-date launch stays quiet; the
// built-in UI is opened only when a newer release is actually available.
func CheckOnLaunch(app *application.App, logger *slog.Logger) {
	go func() {
		time.Sleep(2 * time.Second)
		ctx := context.Background()
		release, err := app.Updater.Check(ctx)
		if err != nil {
			logger.Warn("update check failed", "error", err)
			return
		}
		if release == nil {
			logger.Info("no update available", "version", buildinfo.Version)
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

// Installer returns a func that hands the newest release to the built-in
// updater window, for the status bar's update chip and Settings → Version.
func Installer(app *application.App) func(ctx context.Context) error {
	return func(ctx context.Context) error { return app.Updater.CheckAndInstall(ctx) }
}

// DevBuild is false in builds that can update themselves (see updater_dev.go).
const DevBuild = false
