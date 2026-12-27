package app

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"log"
	"log/slog"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/assetgen"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/directories"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/settings"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/templates"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/workspace"
)

// SystemInfo is the small native bridge used by the desktop shell.
// The catalog itself stays in TypeScript so package UI can be mounted without
// changing the Go API.
type SystemInfo struct {
	AppName   string `json:"appName"`
	Version   string `json:"version"`
	OS        string `json:"os"`
	Arch      string `json:"arch"`
	GoVersion string `json:"goVersion"`
	Desktop   bool   `json:"desktop"`
}

// App owns the desktop lifecycle and native services. It is registered as a
// Wails v3 service; runtime access is injected via bindRuntime so tests can
// construct it without starting a WebView.
type App struct {
	// Wails runtime, injected by bindRuntime. Both stay nil in tests and in
	// the headless MCP modes, which never start a window.
	app *application.App
	ctx context.Context // the Wails app context; used for emits outside a request

	// On-disk stores, each also served over HTTP by main.
	workspace *workspace.Store // SVG Compose workspace document (workspace.json)
	projects  *projects.Store  // projects, their assets, documents and Studio databases
	templates *templates.Store // global templates shared across projects
	settings  *settings.Store  // app-wide settings (settings.json)

	// Close handshake: before quitting, every frontend module with unsaved
	// work is asked to flush and must acknowledge. closeMu guards these fields.
	closeMu       sync.Mutex
	activeModules map[string]bool         // modules that announced "<module>:active" and need a flush before quit
	closing       bool                    // a close cycle is in progress; repeat close requests are vetoed
	quitApproved  bool                    // set once flushing timed out, so the next close quits immediately
	flushRequests map[string]flushRequest // pending flush per module for the current close cycle
	flushSequence uint64                  // last flush request id; ids let late acks from old cycles be ignored
	closeSequence uint64                  // bumped per close cycle (and on cancel) so a stale cycle cannot quit the app
	flushTimeout  time.Duration           // how long to wait for flush acks before quitting anyway

	// Runtime hooks, swapped for no-ops until bindRuntime so tests can record them.
	quit         func(context.Context)                         // quits the app
	emit         func(context.Context, string, ...interface{}) // emits an event to the frontend
	eventCleanup []func()                                      // unsubscribes the listeners bindRuntime added; run on shutdown

	// "Follow agent"; see follow.go.
	followTiming        followTiming // how long each step waits
	followNoWindowUntil atomic.Int64 // Unix nanoseconds; edits skip the wait until then

	// Asset generation.
	assetManager  *assetgen.Manager  // generates Expo and brand asset sets natively
	directories   *directories.Store // last folder used by the open/save dialogs, remembered across launches
	assetInputsMu sync.Mutex         // guards assetInputs
	assetInputs   map[string]string  // opaque handle -> file path of a chosen input image; the WebView only ever sees the handle

	// MCP.
	mcpBridgeMu       sync.Mutex                      // guards mcpBridgeRequests
	mcpBridgeRequests map[string]chan mcpBridgeResult // in-flight "mcp:request" calls to the frontend, by request id, awaiting "mcp:response"
	mcpBridgeSeq      uint64                          // last bridge request id (atomic)
	quietCalls        atomic.Int32                    // running calls whose agent asked not to open pages, see follow.go
	liveMCPURL        atomic.Value                    // string; where agents reach the running app, see live_mcp.go
	mcpLogMu          sync.Mutex                      // guards mcpLog
	mcpLog            []mcpLogEntry                   // recent MCP tool calls (capped at mcpLogLimit), persisted and shown in the MCP page

	logger *slog.Logger // daily-file logger; nil in tests, which fall back to the std log package
}

// setLogger attaches the daily-file logger. It is injected after NewApp so
// tests can construct an App without touching the user's config directory.
func (a *App) setLogger(logger *slog.Logger) {
	a.logger = logger
}

const (
	// studioChangedEvent tells an open Studio board to load what an agent, or
	// any other process, just wrote to it.
	studioChangedEvent  = "studio:changed"
	studioWatchInterval = 400 * time.Millisecond
	// documentChangedEvent is the same for every other tool page.
	documentChangedEvent = "document:changed"
)

type mcpBridgeResult struct {
	result any
	err    error
}

type flushRequest struct {
	id  uint64
	ack chan bool
}

// New creates the desktop application.
func New() *App {
	return &App{
		workspace:         workspace.NewStore(workspace.DefaultPath()),
		projects:          projects.NewStore(fsutil.DataRoot()),
		templates:         templates.NewStore(templates.DefaultPath()),
		settings:          settings.NewStore(settings.DefaultPath()),
		activeModules:     make(map[string]bool),
		flushRequests:     make(map[string]flushRequest),
		quit:              func(context.Context) {},
		emit:              func(context.Context, string, ...interface{}) {},
		flushTimeout:      3 * time.Second,
		followTiming:      defaultFollowTiming,
		assetManager:      newAssetManager(),
		directories:       directories.NewStore(directories.DefaultPath()),
		assetInputs:       make(map[string]string),
		mcpBridgeRequests: make(map[string]chan mcpBridgeResult),
		mcpLog:            loadMCPLog(),
	}
}

// bindRuntime injects the Wails v3 application and registers the event
// listeners that used to live in the v2 OnStartup callback. The variadic
// adapter keeps the rest of the service (and its tests) on the same
// ...interface{} shapes that v2's runtime used.
func (a *App) bindRuntime(app *application.App) {
	a.app = app
	a.ctx = app.Context()
	a.quit = func(context.Context) { app.Quit() }
	a.emit = func(_ context.Context, name string, data ...interface{}) {
		app.Event.Emit(name, data...)
	}

	// The global data folder exists as soon as the app launches, not on the
	// first write. See docs/plans/folder-scoped-project-storage-plan.md.
	if a.templates != nil {
		_ = a.templates.Ensure()
	}
	if a.settings != nil {
		_ = a.settings.Ensure()
	}

	ctx := a.ctx
	for _, module := range []string{"workspace", "studio", "projects", "mcp"} {
		module := module
		a.eventCleanup = append(a.eventCleanup,
			app.Event.On(module+":active", func(_ *application.CustomEvent) {
				a.closeMu.Lock()
				a.activeModules[module] = true
				restartClose := a.closing
				a.closeMu.Unlock()
				if restartClose {
					a.startCloseCycle(ctx)
				}
			}),
			app.Event.On(module+":inactive", func(_ *application.CustomEvent) {
				a.closeMu.Lock()
				delete(a.activeModules, module)
				a.closeMu.Unlock()
			}),
			app.Event.On(module+":flushed", func(event *application.CustomEvent) {
				a.acknowledgeFlush(module, eventArgs(event)...)
			}),
		)
	}
	watchCtx, stopWatch := context.WithCancel(ctx)
	a.eventCleanup = append(a.eventCleanup,
		app.Event.On("studio:watch", func(event *application.CustomEvent) {
			a.projects.WatchStudio(firstString(eventArgs(event)))
		}),
		app.Event.On("studio:unwatch", func(event *application.CustomEvent) {
			a.projects.UnwatchStudio(firstString(eventArgs(event)))
		}),
		app.Event.On("document:watch", func(event *application.CustomEvent) {
			projectID, page, _ := strings.Cut(firstString(eventArgs(event)), "/")
			a.projects.WatchDocument(projectID, page)
		}),
		app.Event.On("document:unwatch", func(event *application.CustomEvent) {
			projectID, page, _ := strings.Cut(firstString(eventArgs(event)), "/")
			a.projects.UnwatchDocument(projectID, page)
		}),
		stopWatch,
	)
	go newFollower(a).run(watchCtx)
	go a.projects.RunStudioWatch(watchCtx, studioWatchInterval, func(change projects.StudioChange) {
		a.emit(ctx, studioChangedEvent, change)
	})
	go a.projects.RunDocumentWatch(watchCtx, studioWatchInterval, func(change projects.DocumentChange) {
		a.emit(ctx, documentChangedEvent, change)
	})
	go a.projects.RunLibraryWatch(watchCtx, studioWatchInterval, func(projectID string) {
		a.emit(ctx, "assets:changed", projectID)
	})
	a.eventCleanup = append(a.eventCleanup,
		app.Event.On("mcp:response", func(event *application.CustomEvent) {
			data := eventArgs(event)
			if len(data) < 2 {
				return
			}
			id, ok := data[0].(string)
			if !ok {
				return
			}
			a.mcpBridgeMu.Lock()
			channel := a.mcpBridgeRequests[id]
			delete(a.mcpBridgeRequests, id)
			a.mcpBridgeMu.Unlock()
			if channel == nil {
				return
			}
			var bridgeErr error
			if len(data) > 2 {
				if message, ok := data[2].(string); ok && message != "" {
					bridgeErr = fmt.Errorf("%s", message)
				}
			}
			channel <- mcpBridgeResult{result: data[1], err: bridgeErr}
		}),
	)
}

// firstString returns an event's first argument, or "" if it is not a string.
func firstString(args []interface{}) string {
	if len(args) == 0 {
		return ""
	}
	value, _ := args[0].(string)
	return value
}

// eventArgs restores v2's variadic event payloads from a v3 CustomEvent.
// v3 packs multiple Emit arguments into a single []any in Data.
func eventArgs(event *application.CustomEvent) []interface{} {
	switch data := event.Data.(type) {
	case nil:
		return nil
	case []any:
		return data
	default:
		return []interface{}{data}
	}
}

// mcpBridge asks the window to run a tool on the board it has open and waits
// for the response event; see live_mcp.go.
func (a *App) mcpBridge(tool string, args map[string]any, timeout time.Duration) (any, error) {
	if a.emit == nil {
		return nil, fmt.Errorf("frontend bridge is unavailable")
	}
	id := strconv.FormatUint(atomic.AddUint64(&a.mcpBridgeSeq, 1), 10)
	channel := make(chan mcpBridgeResult, 1)
	a.mcpBridgeMu.Lock()
	a.mcpBridgeRequests[id] = channel
	a.mcpBridgeMu.Unlock()
	defer func() {
		a.mcpBridgeMu.Lock()
		delete(a.mcpBridgeRequests, id)
		a.mcpBridgeMu.Unlock()
	}()
	a.emit(a.ctx, "mcp:request", id, tool, args)
	select {
	case response := <-channel:
		return response.result, response.err
	case <-time.After(timeout):
		return nil, fmt.Errorf("the app window did not answer %s in time", tool)
	}
}

func (a *App) shutdown() {
	if a.assetManager != nil {
		a.assetManager.Close()
	}
	for _, cleanup := range a.eventCleanup {
		cleanup()
	}
	a.eventCleanup = nil
}

func (a *App) acknowledgeFlush(module string, data ...interface{}) bool {
	a.closeMu.Lock()
	defer a.closeMu.Unlock()
	request, ok := a.flushRequests[module]
	if !ok {
		return false
	}
	if len(data) < 2 {
		return false
	}
	id, ok := flushID(data[1])
	if !ok || id != request.id {
		return false
	}
	succeeded := true
	if value, ok := data[0].(bool); ok {
		succeeded = value
	}

	request.ack <- succeeded
	delete(a.flushRequests, module)
	if !succeeded {
		// Keep the window open so the user can retry after resolving the save error.
		a.closing = false
		a.closeSequence++
		a.cancelFlushRequestsLocked()
	}
	return succeeded
}

func (a *App) cancelFlushRequestsLocked() {
	for _, request := range a.flushRequests {
		close(request.ack)
	}
	a.flushRequests = make(map[string]flushRequest)
}

func flushID(value interface{}) (uint64, bool) {
	switch id := value.(type) {
	case float64:
		return uint64(id), id >= 0 && id == math.Trunc(id)
	case uint64:
		return id, true
	case int:
		return uint64(id), id >= 0
	default:
		return 0, false
	}
}

func (a *App) beforeClose(ctx context.Context) bool {
	a.closeMu.Lock()
	if a.quitApproved || len(a.activeModules) == 0 {
		a.closeMu.Unlock()
		return false
	}
	if a.closing {
		a.closeMu.Unlock()
		return true
	}
	a.closing = true
	a.closeMu.Unlock()

	a.startCloseCycle(ctx)
	return true
}

// startCloseCycle flushes every module active at the time of the close. If a
// module becomes active mid-close, the cycle restarts so its unsaved work is
// included before the app exits.
func (a *App) startCloseCycle(ctx context.Context) {
	a.closeMu.Lock()
	a.closing = true
	a.closeSequence++
	closeSequence := a.closeSequence
	requests := make(map[string]flushRequest, len(a.activeModules))
	for module := range a.activeModules {
		a.flushSequence++
		requests[module] = flushRequest{id: a.flushSequence, ack: make(chan bool, 1)}
	}
	a.cancelFlushRequestsLocked()
	a.flushRequests = make(map[string]flushRequest, len(requests))
	for module, request := range requests {
		a.flushRequests[module] = request
	}
	a.closeMu.Unlock()

	for module, request := range requests {
		a.emit(ctx, module+":flush", request.id)
	}
	go a.finishClose(ctx, closeSequence, requests)
}

func (a *App) finishClose(ctx context.Context, closeSequence uint64, requests map[string]flushRequest) {
	results := make(chan bool, len(requests))
	for _, request := range requests {
		go func(request flushRequest) {
			results <- <-request.ack
		}(request)
	}

	timer := time.NewTimer(a.flushTimeout)
	defer timer.Stop()
	for range requests {
		select {
		case succeeded := <-results:
			if !succeeded {
				return
			}
		case <-timer.C:
			a.closeMu.Lock()
			if a.closeSequence == closeSequence {
				a.cancelFlushRequestsLocked()
				a.closing = false
				a.quitApproved = true
				a.closeMu.Unlock()
				for module := range requests {
					a.emit(ctx, module+":flush-timeout", closeSequence)
				}
				// A stalled frontend must not leave a hidden process holding the
				// single-instance lock after the user asked the app to close.
				if a.logger != nil {
					a.logger.Warn("flush timed out; quitting anyway", "modules", len(requests))
				} else {
					log.Printf("flush timed out; quitting anyway (%d modules)", len(requests))
				}
				a.quit(ctx)
				return
			}
			a.closeMu.Unlock()
			return
		}
	}

	a.closeMu.Lock()
	if a.closeSequence != closeSequence {
		a.closeMu.Unlock()
		return
	}
	a.quitApproved = true
	a.closeMu.Unlock()
	a.quit(ctx)
}

// GetSystemInfo lets the UI distinguish a native launch from a browser preview.
func (a *App) GetSystemInfo() SystemInfo {
	return SystemInfo{
		AppName:   buildinfo.Name,
		Version:   buildinfo.Version,
		OS:        runtime.GOOS,
		Arch:      runtime.GOARCH,
		GoVersion: runtime.Version(),
		Desktop:   true,
	}
}

const assetDialogKeyProject = "project"

// OpenProjectFolder reveals a project's directory in the user's default file
// manager: xdg-open on Linux, open on macOS and Explorer on Windows. The path
// must already be a registered, canonical project directory.
func (a *App) OpenProjectFolder(path string) error {
	// "Saved" notifications pass the saved file; open the folder holding it.
	if info, err := os.Stat(path); err == nil && !info.IsDir() {
		path = filepath.Dir(path)
	}
	parent, err := projects.CanonicalPath(path)
	if err != nil {
		return err
	}
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.Command("explorer.exe", parent)
	case "darwin":
		command = exec.Command("open", parent)
	default:
		command = exec.Command("xdg-open", parent)
	}
	return command.Start()
}

// ChooseProjectDirectory opens a native folder picker for project-scoped
// storage. The WebView only receives the chosen path; Go does all discovery
// and writes, and never chooses a path on the WebView's behalf. Callers pass a
// title so the dialog explains why it is asking for a folder.
func (a *App) ChooseProjectDirectory(title string) (string, error) {
	if title == "" {
		title = "Open a project folder"
	}
	selected, err := a.app.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:                title,
		Directory:            directories.Existing(a.directories.Get(assetDialogKeyProject)),
		CanChooseDirectories: true,
		CanChooseFiles:       false,
	}).PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	if selected == "" {
		return "", nil // cancelled
	}
	info, err := os.Stat(selected)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", fmt.Errorf("choose a directory")
	}
	a.rememberAssetDialogDirectory(assetDialogKeyProject, selected)
	return selected, nil
}

// WorkspaceID identifies the native data directory for browser fallback keys.
func (a *App) WorkspaceID() string {
	return workspaceIdentity(a.workspace.Path)
}

func workspaceIdentity(path string) string {
	if path == "" {
		return ""
	}
	if absolute, err := filepath.Abs(path); err == nil {
		path = absolute
	}
	sum := sha256.Sum256([]byte(filepath.Clean(path)))
	return hex.EncodeToString(sum[:8])
}

// LoadWorkspace and SaveWorkspace keep persistence available while Wails is
// serving the React SPA from an external development server.
func (a *App) LoadWorkspace() (*workspace.Document, error) {
	return a.workspace.Load()
}

func (a *App) SaveWorkspace(document workspace.Document) (workspace.Document, error) {
	return a.workspace.Save(document)
}

// SPAHandler serves the React SPA fallback for client-side routes such as
// /packages/svg-compose while delegating real files to Wails' asset server.
// Requests for missing assets still return a real 404.
func SPAHandler(frontend fs.FS) http.Handler {
	files := application.AssetFileServerFS(frontend)
	// In dev builds AssetFileServerFS is a reverse proxy to the Vite server.
	// It must serve index.html too: the embedded copy is stale and points at
	// bundled assets that the dev server does not have.
	if os.Getenv("FRONTEND_DEVSERVER_URL") != "" {
		return files
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", http.MethodGet)
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
			return
		}

		if path.Ext(r.URL.Path) != "" {
			files.ServeHTTP(w, r)
			return
		}

		index, err := fs.ReadFile(frontend, "index.html")
		if err != nil {
			http.Error(w, fmt.Sprintf("frontend unavailable: %v", err), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
	})
}
