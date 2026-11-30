package main

import (
	"fmt"
	"io"
	"log"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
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

var logFileNamePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}\.log$`)

func defaultLogDir() string {
	configDir, err := os.UserConfigDir()
	if err != nil || configDir == "" {
		return ""
	}
	return filepath.Join(configDir, "assets-toolbox", "logs")
}

// LogFolder is the directory where daily log files are written.
func (a *App) LogFolder() string {
	return defaultLogDir()
}

// LogFile describes one dated log file for the settings browser.
type LogFile struct {
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	Modified string `json:"modified"`
}

// ListLogFiles returns the available daily logs, newest first.
func (a *App) ListLogFiles() []LogFile {
	dir := defaultLogDir()
	if dir == "" {
		return []LogFile{}
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return []LogFile{}
	}
	result := make([]LogFile, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !logFileNamePattern.MatchString(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			continue
		}
		result = append(result, LogFile{
			Name:     entry.Name(),
			Size:     info.Size(),
			Modified: info.ModTime().UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Name > result[j].Name })
	return result
}

// ReadLogFile returns (the tail of) a dated log file for inspection in settings.
func (a *App) ReadLogFile(name string) (string, error) {
	if !logFileNamePattern.MatchString(name) {
		return "", fmt.Errorf("invalid log file name")
	}
	dir := defaultLogDir()
	if dir == "" {
		return "", fmt.Errorf("log directory unavailable")
	}
	return readLogTail(filepath.Join(dir, name), 2<<20)
}

// FrontendError is a structured error captured in the WebView. Mirroring these
// into the daily file means a crash that only happens in the UI still shows up
// beside the Go and Wails diagnostics in the same log viewer.
type FrontendError struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
	Stack   string `json:"stack,omitempty"`
	Source  string `json:"source,omitempty"`
	URL     string `json:"url,omitempty"`
}

const maxFrontendErrorField = 8 << 10

func clipLogField(value string) string {
	if len(value) > maxFrontendErrorField {
		return value[:maxFrontendErrorField] + "…"
	}
	return value
}

// ReportFrontendError is called fire-and-forget from the WebView's global error
// handlers. It writes a structured error to the same daily file as everything
// else, so "Copy logs from the last hour" includes UI failures in bug reports.
func (a *App) ReportFrontendError(entry FrontendError) {
	if a.logger == nil {
		return
	}
	a.logger.Error("frontend error",
		"kind", clipLogField(entry.Kind),
		"message", clipLogField(entry.Message),
		"stack", clipLogField(entry.Stack),
		"source", clipLogField(entry.Source),
		"url", clipLogField(entry.URL),
	)
}

// RecentLogs returns log lines from the last hour, for attaching to bug reports.
func (a *App) RecentLogs() (string, error) {
	dir := defaultLogDir()
	if dir == "" {
		return "", fmt.Errorf("log directory unavailable")
	}
	files := a.ListLogFiles()
	if len(files) == 0 {
		return "", nil
	}
	// An hour can straddle midnight, so include the two newest daily files.
	if len(files) > 2 {
		files = files[:2]
	}
	cutoff := time.Now().Add(-time.Hour)
	var lines []string
	for _, file := range files {
		contents, err := readLogTail(filepath.Join(dir, file.Name), 2<<20)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(contents, "\n") {
			if line == "" {
				continue
			}
			fields := strings.Fields(line)
			if len(fields) > 0 && strings.HasPrefix(fields[0], "time=") {
				stamp, err := time.Parse(time.RFC3339, strings.TrimPrefix(fields[0], "time="))
				if err == nil && stamp.Before(cutoff) {
					continue
				}
			}
			lines = append(lines, line)
		}
	}
	return strings.Join(lines, "\n"), nil
}

func readLogTail(path string, maxBytes int64) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer func() { _ = file.Close() }()

	info, err := file.Stat()
	if err != nil {
		return "", err
	}
	if info.Size() > maxBytes {
		if _, err := file.Seek(info.Size()-maxBytes, io.SeekStart); err != nil {
			return "", err
		}
	}
	contents, err := io.ReadAll(io.LimitReader(file, maxBytes))
	if err != nil {
		return "", err
	}
	return string(contents), nil
}
