//go:build !dev

package main

import (
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

const updaterRepository = "tigawanna/assets-toolbox"

// initUpdater wires the built-in v3 updater to GitHub Releases. Releases ship
// SHA256SUMS, which the GitHub provider uses to digest-check the downloaded
// artifact. See docs/plans/wails-v3-migration-plan.md for the signed-payload
// upgrade path.
func initUpdater(app *application.App) error {
	provider, err := github.New(github.Config{
		Repository:    updaterRepository,
		ChecksumAsset: "SHA256SUMS",
		AssetMatcher:  matchReleaseAsset,
	})
	if err != nil {
		return err
	}
	return app.Updater.Init(updater.Config{
		CurrentVersion: appVersion,
		Providers:      []updater.Provider{provider},
		CheckInterval:  6 * time.Hour,
	})
}

// matchReleaseAsset extends the default matcher with our macOS universal zip,
// which has no architecture in its filename, and keeps installers/checksums out.
func matchReleaseAsset(req updater.CheckRequest, assets []github.ReleaseAsset) int {
	for i, asset := range assets {
		name := strings.ToLower(asset.Name)
		if !strings.Contains(name, strings.ToLower(req.Platform)) {
			continue
		}
		if strings.Contains(name, "-installer.") || strings.Contains(name, "_installer.") || name == "installer.exe" {
			continue
		}
		if strings.Contains(name, strings.ToLower(req.Arch)) {
			return i
		}
		if req.Platform == "darwin" && strings.Contains(name, "-universal.") {
			return i
		}
	}
	return -1
}
