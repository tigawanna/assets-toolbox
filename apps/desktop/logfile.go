package main

import (
	"io"
	"log"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"time"
)

const maxLogFiles = 7

// appLogger mirrors Wails system logs and app-level events to a daily file in
// the user's config directory. The file is best-effort: if the directory is
// unwritable, logging continues on stdout only.
type appLogger struct {
	file *slog.Logger
	path string
	out  *os.File
}

func newAppLogger() *appLogger {
	// The STDIO MCP mode speaks JSON on stdout; never mix log lines into it.
	var console io.Writer = os.Stdout
	if os.Getenv("ASSETS_TOOLBOX_MCP_STDIO") != "" {
		console = io.Discard
	}
	stdout := slog.New(slog.NewTextHandler(console, &slog.HandlerOptions{Level: slog.LevelInfo}))
	logger := &appLogger{file: stdout}

	configDir, err := os.UserConfigDir()
	if err != nil || configDir == "" {
		log.Printf("file logging unavailable: %v", err)
		return logger
	}

	dir := filepath.Join(configDir, "assets-toolbox", "logs")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		log.Printf("file logging unavailable: %v", err)
		return logger
	}
	path := filepath.Join(dir, time.Now().Format("2006-01-02")+".log")
	out, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		log.Printf("file logging unavailable: %v", err)
		return logger
	}

	logger.path = path
	logger.out = out
	logger.file = slog.New(slog.NewTextHandler(io.MultiWriter(console, out), &slog.HandlerOptions{
		Level: slog.LevelInfo,
	}))
	pruneOldLogs(dir)
	return logger
}

func (l *appLogger) Close() {
	if l.out != nil {
		_ = l.out.Close()
		l.out = nil
	}
}

func (l *appLogger) Slog() *slog.Logger { return l.file }

func (l *appLogger) String() string {
	if l.path == "" {
		return "stdout only"
	}
	return l.path
}

// pruneOldLogs keeps only the newest daily files so logs cannot grow forever.
func pruneOldLogs(dir string) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() && filepath.Ext(entry.Name()) == ".log" {
			names = append(names, entry.Name())
		}
	}
	if len(names) <= maxLogFiles {
		return
	}
	sort.Strings(names)
	for _, name := range names[:len(names)-maxLogFiles] {
		_ = os.Remove(filepath.Join(dir, name))
	}
}
