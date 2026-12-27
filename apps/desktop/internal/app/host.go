package app

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The functions below are what package main needs to host an App. They are
// package functions rather than exported methods on purpose: Wails binds every
// exported method of a service to JavaScript, and none of these belong there.

// Handlers are the App's HTTP endpoints, mounted by main.
type Handlers struct {
	MCP       http.Handler
	MCPLog    http.Handler
	LiveMCP   http.Handler
	Workspace http.Handler
	Projects  http.Handler
	Files     http.Handler
	Templates http.Handler
	Settings  http.Handler
}

// NewHosted creates the App with the daily-file logger attached.
func NewHosted(logger *slog.Logger) *App {
	a := New()
	a.setLogger(logger)
	return a
}

// HandlersOf returns a's HTTP endpoints.
func HandlersOf(a *App) Handlers {
	return Handlers{
		MCP:       a.mcpHandler(),
		MCPLog:    a.mcpLogHandler(),
		LiveMCP:   a.liveMCPHandler(),
		Workspace: a.workspace.Handler(),
		Projects:  a.projects.Handler(),
		Files:     a.filesHandler(),
		Templates: a.templates.Handler(),
		Settings:  a.settings.Handler(),
	}
}

// BindRuntime injects the running Wails application into a.
func BindRuntime(a *App, wailsApp *application.App) { a.bindRuntime(wailsApp) }

// ServeLiveMCP lets agents on this computer drive the open window.
func ServeLiveMCP(a *App) error { return a.startLiveMCP() }

// BeforeClose reports whether closing should wait (the frontend still has
// unsaved work to flush).
func BeforeClose(a *App) bool { return a.beforeClose(context.Background()) }

// Shutdown releases a's resources.
func Shutdown(a *App) { a.shutdown() }
