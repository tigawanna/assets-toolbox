package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/ai"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/app"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/desktopentry"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/headless"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/keybindings"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/pinchzoom"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/releases"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/singleinstance"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/socialinspect"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/telemetry"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/updater"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/windowstate"
)

//go:embed all:frontend/build
var assets embed.FS

// Wails builds the platform app icons from build/appicon.png. Keep it in sync
// with appicon.svg (512x512 PNG, rendered from that source artwork).
//
//go:embed build/appicon.png
var appIcon []byte

func init() {
	// Typed events for the generated bindings (frontend/bindings/events).
	application.RegisterEvent[telemetry.Sample](telemetry.SampleEvent)
	application.RegisterEvent[telemetry.Spike](telemetry.SpikeEvent)
}

// appVersion is overridden at build time with -X main.appVersion=<release tag without v>.
var appVersion = "0.1.0"

func main() {
	buildinfo.Version = appVersion
	logger := app.NewLogger()
	defer logger.Close()
	logger.Slog().Info("starting Assets Toolbox", "version", appVersion, "logFile", logger.String())

	frontend, err := fs.Sub(assets, "frontend/build")
	if err != nil {
		log.Fatal(err)
	}

	desktop := app.NewHosted(logger.Slog())
	handlers := app.HandlersOf(desktop)
	socialHandler := socialinspect.NewHandler(http.DefaultClient)
	apiRoutes := map[string]http.Handler{
		// The frontend bridge uses this to tell a real Wails host apart from the
		// browser preview (where /__desktop is answered by Vite's SPA fallback).
		"/__desktop": http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = w.Write([]byte("wails"))
		}),
		"/mcp":             handlers.MCP,
		"/api/mcp/log":     handlers.MCPLog,
		"/api/mcp/live":    handlers.LiveMCP,
		"/api/workspace":   handlers.Workspace,
		"/api/inspect":     socialHandler,
		"/api/asset":       socialHandler,
		"/api/projects":    handlers.Projects,
		"/api/files/roots": handlers.Files,
		"/api/files/list":  handlers.Files,
		"/api/files/read":  handlers.Files,
		"/api/templates":   handlers.Templates,
		"/api/settings":    handlers.Settings,
	}

	// Headless modes serve MCP without a window. Keep them ahead of
	// application.New so no GUI runtime is started.
	if addr := os.Getenv("ASSETS_TOOLBOX_MCP_HTTP"); addr != "" {
		log.Fatal(headless.ServeHTTP(addr, projects.ModuleMiddleware(apiRoutes, http.NotFoundHandler())))
	}
	if os.Getenv("ASSETS_TOOLBOX_MCP_STDIO") != "" {
		if err := headless.ServeStdio(handlers.MCP, os.Stdin, os.Stdout); err != nil {
			log.Fatalf("mcp stdio: %v", err)
		}
		return
	}

	// AI Generate is only served to the app's own window, never by the headless
	// servers above: its proxy spends the user's API credit.
	aiHandler := ai.NewService(ai.NewKeyStore(ai.DefaultKeysFallbackPath()), logger.Slog()).Handler()

	// Performance monitor: CPU and memory of the app and its WebView every
	// 2 s, spikes with what was running, unclean exits. Settings → Performance.
	telemetryMonitor := telemetry.NewMonitor(telemetry.Options{
		DBPath:       filepath.Join(fsutil.DataRoot(), "telemetry.db"),
		SettingsPath: filepath.Join(fsutil.DataRoot(), "telemetry.json"),
		Log:          logger.Slog(),
		OnSample: func(sample telemetry.Sample) {
			if wails := application.Get(); wails != nil {
				wails.Event.Emit(telemetry.SampleEvent, sample)
			}
		},
		OnSpike: func(spike telemetry.Spike) {
			if wails := application.Get(); wails != nil {
				wails.Event.Emit(telemetry.SpikeEvent, spike)
			}
		},
	})

	// Versions for the status bar and Settings: the running one, the newest
	// on GitHub, and the five before this one (downloaded on request into
	// ~/Downloads/Assets Toolbox/<version>/).
	home, _ := os.UserHomeDir()
	releasesService := releases.NewReleasesService(releases.Options{
		Repository:     "tigawanna/assets-toolbox",
		TagPrefix:      "v",
		CurrentVersion: appVersion,
		DevBuild:       updater.DevBuild,
		MatchAsset:     releases.AssetMatcher("assets-toolbox", runtime.GOOS, runtime.GOARCH),
		DownloadDir:    filepath.Join(home, "Downloads", buildinfo.Name),
		Reveal:         releases.RevealInFileManager,
	})

	wailsApp := application.New(application.Options{
		Name:   buildinfo.Name,
		Icon:   appIcon,
		Logger: logger.Slog(),
		Mac:    application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		Linux:  application.LinuxOptions{ApplicationID: "com.tigawanna.assets-toolbox"},
		// Hands Ctrl+Z / Ctrl+Shift+Z back to the page on Linux (see internal/keybindings).
		KeyBindings: keybindings.UndoRedo(runtime.GOOS),
		Services: []application.Service{
			application.NewService(desktop),
			application.NewService(telemetry.NewService(telemetryMonitor)),
			application.NewService(releasesService),
		},
		Assets: application.AssetOptions{
			Handler: app.SPAHandler(frontend),
			Middleware: func(next http.Handler) http.Handler {
				return ai.WithRoutes(aiHandler, projects.ModuleMiddleware(apiRoutes, next))
			},
		},
		// v3 asks "should quit?"; the v2 OnBeforeClose callback answered
		// "should veto close?", hence the inversion.
		ShouldQuit: func() bool { return !app.BeforeClose(desktop) },
		OnShutdown: func() {
			app.Shutdown(desktop)
			logger.Slog().Info("shutting down")
		},
		PostShutdown:   func() { logger.Slog().Info("process exited") },
		SingleInstance: singleinstance.Lock(logger.Slog()),
	})
	app.BindRuntime(desktop, wailsApp)
	if err := app.ServeLiveMCP(desktop); err != nil {
		logger.Slog().Error("live MCP unavailable", "error", err)
	}
	desktopentry.Install(logger.Slog(), appIcon)
	if err := updater.Init(wailsApp, logger.Slog()); err != nil {
		logger.Slog().Error("updater unavailable", "error", err)
	} else {
		releases.SetInstaller(releasesService, updater.Installer(wailsApp))
	}

	windowOptions := application.WebviewWindowOptions{
		Title:            buildinfo.Name,
		Width:            1400,
		Height:           900,
		MinWidth:         1100,
		MinHeight:        720,
		BackgroundColour: application.NewRGBA(242, 240, 234, 1),
		URL:              "/",
		// Without this, Wails' GTK layer swallows every OS file drop (to stop
		// WebKit navigating to the file), so HTML dropzones never fire. With it,
		// drops arrive as paths on WindowFilesDropped and are forwarded below.
		EnableFileDrop: true,
		Linux: application.LinuxWindow{
			Icon: appIcon,
			// Match the old WebKitGTK 4.1 policy (never use the GPU).
			WebviewGpuPolicy: application.WebviewGpuPolicyNever,
		},
	}
	windowStatePath := windowstate.DefaultPath()
	windowstate.Restore(windowStatePath, &windowOptions)
	mainWindow := wailsApp.Window.NewWithOptions(windowOptions)
	windowstate.Remember(mainWindow, windowStatePath, windowOptions, logger.Slog())

	mainWindow.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
		x, y := 0, 0
		if target := event.Context().DropTargetDetails(); target != nil {
			x, y = target.X, target.Y
		}
		wailsApp.Event.Emit(app.FilesDroppedEvent, app.ReadDroppedFiles(event.Context().DroppedFiles(), x, y))
	})

	// A pinch zooms the canvas under the fingers, not the whole page (Linux).
	mainWindow.OnWindowEvent(events.Linux.WindowLoadFinished, func(*application.WindowEvent) {
		pinchzoom.Install(mainWindow, logger.Slog())
	})

	updater.CheckOnLaunch(wailsApp, logger.Slog())
	if err := wailsApp.Run(); err != nil {
		log.Fatal(err)
	}
}
