package main

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestOpenProjectFolderUsesDefaultFileManager(t *testing.T) {
	testOpenProjectFolder(t, func(dir string) string { return dir })
}

func TestOpenProjectFolderOpensTheFolderOfASavedFile(t *testing.T) {
	testOpenProjectFolder(t, func(dir string) string {
		file := filepath.Join(dir, "icon.svg")
		if err := os.WriteFile(file, []byte("<svg/>"), 0o644); err != nil {
			t.Fatal(err)
		}
		return file
	})
}

// testOpenProjectFolder stubs xdg-open and checks it receives the folder,
// whatever path (folder or file inside it) target derives from it.
func testOpenProjectFolder(t *testing.T, target func(dir string) string) {
	t.Helper()
	if runtime.GOOS != "linux" {
		t.Skip("this test stubs xdg-open")
	}
	projectDir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	binDir := t.TempDir()
	capture := filepath.Join(t.TempDir(), "opened.txt")
	script := fmt.Sprintf("#!/bin/sh\nprintf '%%s' \"$1\" > %q\n", capture)
	if err := os.WriteFile(filepath.Join(binDir, "xdg-open"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", binDir+string(os.PathListSeparator)+os.Getenv("PATH"))

	if err := (&App{}).OpenProjectFolder(target(projectDir)); err != nil {
		t.Fatal(err)
	}
	for range 100 {
		data, err := os.ReadFile(capture)
		if err == nil && string(data) == projectDir {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	data, err := os.ReadFile(capture)
	t.Fatalf("xdg-open received %q (err %v), want %q", data, err, projectDir)
}

func TestOpenProjectFolderRejectsMissingDirectory(t *testing.T) {
	if err := (&App{}).OpenProjectFolder(filepath.Join(t.TempDir(), "missing")); err == nil {
		t.Fatal("expected an error for a missing directory")
	}
}
