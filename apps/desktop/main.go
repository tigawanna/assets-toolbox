package main

import (
	"embed"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/app"
)

//go:embed all:frontend/build
var assets embed.FS

// Wails builds the platform app icons from build/appicon.png. Keep it in sync
// with appicon.svg (512x512 PNG, rendered from that source artwork).
//
//go:embed build/appicon.png
var appIcon []byte

// appVersion is overridden at build time with -X main.appVersion=<release tag without v>.
var appVersion = "0.1.0"

func main() {
	app.Run(app.Config{Assets: assets, Icon: appIcon, Version: appVersion})
}
