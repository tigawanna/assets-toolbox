package app

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/ai"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/desktopentry"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/keybindings"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/singleinstance"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/socialinspect"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/updater"
)

// Config carries what only package main can provide: the embedded
// frontend, the icon, and the version stamped in at link time.
type Config struct {
	Assets  fs.FS
	Icon    []byte
	Version string
}

// Run wires the native services and starts either a headless MCP server or the
// Wails window.
func Run(cfg Config) {
	buildinfo.Version = cfg.Version

	logger := newAppLogger()
	defer logger.Close()
	logger.Slog().Info("starting Assets Toolbox", "version", buildinfo.Version, "logFile", logger.String())

	frontend, err := fs.Sub(cfg.Assets, "frontend/build")
	if err != nil {
		log.Fatal(err)
	}

	app := NewApp()
	app.setLogger(logger.Slog())
	socialHandler := socialinspect.NewHandler(http.DefaultClient)
	apiRoutes := map[string]http.Handler{
		// The frontend bridge uses this to tell a real Wails host apart from the
		// browser preview (where /__desktop is answered by Vite's SPA fallback).
		"/__desktop": http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = w.Write([]byte("wails"))
		}),
		"/mcp":             app.mcpHandler(),
		"/api/mcp/log":     app.mcpLogHandler(),
		"/api/workspace":   app.workspace.Handler(),
		"/api/inspect":     socialHandler,
		"/api/asset":       socialHandler,
		"/api/projects":    app.projects.Handler(),
		"/api/files/roots": app.filesHandler(),
		"/api/files/list":  app.filesHandler(),
		"/api/files/read":  app.filesHandler(),
		"/api/templates":   app.templates.Handler(),
		"/api/settings":    app.settings.Handler(),
	}

	// Headless mode is for MCP contract tests and agents that cannot open a
	// WebKit window. Native dialogs are unavailable; project assets are the
	// only supported generation inputs. Keep these paths ahead of
	// application.New so no GUI runtime is started.
	if addr := os.Getenv("ASSETS_TOOLBOX_MCP_HTTP"); addr != "" {
		log.Fatal(http.ListenAndServe(addr, projects.ModuleMiddleware(apiRoutes, http.NotFoundHandler())))
	}

	if os.Getenv("ASSETS_TOOLBOX_MCP_STDIO") != "" {
		handler := app.mcpHandler()
		scanner := bufio.NewScanner(os.Stdin)
		scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
		for scanner.Scan() {
			line := bytes.TrimSpace(scanner.Bytes())
			if len(line) == 0 {
				continue
			}
			request := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewReader(line))
			request.Header.Set("Content-Type", "application/json")
			recorder := httptest.NewRecorder()
			handler.ServeHTTP(recorder, request)
			fmt.Fprintln(os.Stdout, recorder.Body.String())
		}
		if err := scanner.Err(); err != nil {
			log.Fatalf("mcp stdio: read stdin: %v", err)
		}
		return
	}

	// AI Generate is only served to the app's own window, never by the headless
	// server above: its proxy spends the user's API credit.
	aiHandler := ai.NewService(ai.NewKeyStore(ai.DefaultKeysFallbackPath()), logger.Slog()).Handler()

	wailsApp := application.New(application.Options{
		Name:   buildinfo.Name,
		Icon:   cfg.Icon,
		Logger: logger.Slog(),
		Mac:    application.MacOptions{ApplicationShouldTerminateAfterLastWindowClosed: true},
		Linux:  application.LinuxOptions{ApplicationID: "com.tigawanna.assets-toolbox"},
		// Hands Ctrl+Z / Ctrl+Shift+Z back to the page on Linux (see keybindings.go).
		KeyBindings: keybindings.UndoRedo(runtime.GOOS),
		Services: []application.Service{
			application.NewService(app),
		},
		Assets: application.AssetOptions{
			Handler: newSPAHandler(frontend),
			Middleware: func(next http.Handler) http.Handler {
				return ai.WithRoutes(aiHandler, projects.ModuleMiddleware(apiRoutes, next))
			},
		},
		// v3 asks "should quit?"; the v2 OnBeforeClose callback answered
		// "should veto close?", hence the inversion.
		ShouldQuit: func() bool { return !app.beforeClose(context.Background()) },
		OnShutdown: func() {
			app.shutdown()
			logger.Slog().Info("shutting down")
		},
		PostShutdown:   func() { logger.Slog().Info("process exited") },
		SingleInstance: singleinstance.Lock(logger.Slog()),
	})
	app.bindRuntime(wailsApp)
	desktopentry.Install(logger.Slog(), cfg.Icon)
	if err := updater.Init(wailsApp, logger.Slog()); err != nil {
		logger.Slog().Error("updater unavailable", "error", err)
	}

	mainWindow := wailsApp.Window.NewWithOptions(application.WebviewWindowOptions{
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
			Icon: cfg.Icon,
			// Match the old WebKitGTK 4.1 policy (never use the GPU).
			WebviewGpuPolicy: application.WebviewGpuPolicyNever,
		},
	})

	mainWindow.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
		x, y := 0, 0
		if target := event.Context().DropTargetDetails(); target != nil {
			x, y = target.X, target.Y
		}
		wailsApp.Event.Emit(filesDroppedEvent, readDroppedFiles(event.Context().DroppedFiles(), x, y))
	})

	updater.CheckOnLaunch(wailsApp, logger.Slog())
	if err := wailsApp.Run(); err != nil {
		log.Fatal(err)
	}
}
