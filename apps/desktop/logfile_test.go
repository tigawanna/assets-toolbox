package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestAppLoggerWritesToConfigDir(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", root)

	logger := newAppLogger()
	if logger.path == "" {
		t.Fatal("expected a log file path")
	}
	defer logger.Close()

	logger.Slog().Info("test event")
	if _, err := os.Stat(logger.path); err != nil {
		t.Fatalf("log file missing: %v", err)
	}
	contents, err := os.ReadFile(logger.path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(contents), "test event") {
		t.Fatalf("log file does not contain event: %s", contents)
	}
	if got := filepath.Dir(logger.path); got != filepath.Join(root, "assets-toolbox", "logs") {
		t.Fatalf("log dir = %q", got)
	}
}

func TestLogBindings(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", root)
	logger := newAppLogger()
	defer logger.Close()
	app := NewApp()

	logger.Slog().Info("recent event")
	files := app.ListLogFiles()
	if len(files) != 1 {
		t.Fatalf("files = %d, want 1", len(files))
	}
	if files[0].Name != filepath.Base(logger.path) {
		t.Fatalf("file name = %q", files[0].Name)
	}

	recent, err := app.RecentLogs()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(recent, "recent event") {
		t.Fatalf("recent logs missing event: %q", recent)
	}

	contents, err := app.ReadLogFile(files[0].Name)
	if err != nil || !strings.Contains(contents, "recent event") {
		t.Fatalf("ReadLogFile = %q, %v", contents, err)
	}
	if _, err := app.ReadLogFile("../secrets.txt"); err == nil {
		t.Fatal("path traversal was accepted")
	}
}

func TestReportFrontendErrorWritesToDailyLog(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", root)
	logger := newAppLogger()
	defer logger.Close()
	app := NewApp()
	app.setLogger(logger.Slog())

	app.ReportFrontendError(FrontendError{
		Kind:    "unhandledrejection",
		Message: "render exploded",
		Stack:   "TypeError: boom\n  at Render",
		URL:     "http://localhost:6174/projects/demo",
	})

	contents, err := os.ReadFile(logger.path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(contents)
	for _, want := range []string{"level=ERROR", "frontend error", "render exploded", "unhandledrejection"} {
		if !strings.Contains(text, want) {
			t.Fatalf("daily log missing %q: %s", want, text)
		}
	}

	recent, err := app.RecentLogs()
	if err != nil || !strings.Contains(recent, "render exploded") {
		t.Fatalf("recent logs missing frontend error: %q, %v", recent, err)
	}
}

func TestReportFrontendErrorClipsLongFields(t *testing.T) {
	root := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", root)
	logger := newAppLogger()
	defer logger.Close()
	app := NewApp()
	app.setLogger(logger.Slog())

	app.ReportFrontendError(FrontendError{
		Kind:    "error",
		Message: strings.Repeat("x", maxFrontendErrorField*2),
	})

	contents, err := os.ReadFile(logger.path)
	if err != nil {
		t.Fatal(err)
	}
	if len(contents) > maxFrontendErrorField*2 {
		t.Fatalf("log grew beyond the clipped field size: %d bytes", len(contents))
	}
	if !strings.Contains(string(contents), "…") {
		t.Fatalf("long message was not truncated: %s", contents)
	}
}

func TestPruneOldLogsKeepsNewestSeven(t *testing.T) {
	dir := t.TempDir()
	for i := 1; i <= 9; i++ {
		name := "2026-11-" + string(rune('0'+i)) + ".log"
		if err := os.WriteFile(filepath.Join(dir, name), []byte(name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("keep"), 0o600); err != nil {
		t.Fatal(err)
	}

	pruneOldLogs(dir)
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 8 { // 7 logs + notes.txt
		t.Fatalf("entries = %d, want 8", len(entries))
	}
	if _, err := os.Stat(filepath.Join(dir, "notes.txt")); err != nil {
		t.Fatal("non-log file was removed")
	}
}
