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
