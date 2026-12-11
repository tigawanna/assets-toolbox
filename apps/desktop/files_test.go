package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func newTestFileApp(t *testing.T) (*App, string) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	home := t.TempDir()
	t.Setenv("HOME", home)
	for _, dir := range []string{"Pictures", "Downloads"} {
		if err := os.MkdirAll(filepath.Join(home, dir), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	return NewApp(), home
}

func TestFileRootsIncludeConventionalFolders(t *testing.T) {
	app, _ := newTestFileApp(t)
	roots := app.fileRoots()
	if len(roots) != 2 || roots[0].ID != "pictures" || roots[1].ID != "downloads" {
		t.Fatalf("roots = %+v, want pictures then downloads", roots)
	}
	if !filepath.IsAbs(roots[0].Path) {
		t.Fatalf("root path is not absolute: %q", roots[0].Path)
	}
}

func TestSafePickerPathRejectsTraversal(t *testing.T) {
	root := t.TempDir()
	for _, candidate := range []string{"../secret.png", "/etc/passwd", "nested/../../secret.png"} {
		if _, err := safePickerPath(root, candidate); err == nil {
			t.Fatalf("safePickerPath(%q) unexpectedly succeeded", candidate)
		}
	}
	full, err := safePickerPath(root, "nested/logo.png")
	if err != nil || full != filepath.Join(root, "nested", "logo.png") {
		t.Fatalf("safePickerPath = %q, %v", full, err)
	}
}

func TestFilesHandlerListsAndReadsImages(t *testing.T) {
	app, home := newTestFileApp(t)
	pictures := filepath.Join(home, "Pictures")
	if err := os.MkdirAll(filepath.Join(pictures, "exports"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pictures, "logo.png"), []byte("png-bytes"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(pictures, "notes.txt"), []byte("skip"), 0o644); err != nil {
		t.Fatal(err)
	}

	handler := app.filesHandler()
	list := httptest.NewRecorder()
	handler.ServeHTTP(list, httptest.NewRequest(http.MethodGet, "/api/files/list?root=pictures", nil))
	if list.Code != http.StatusOK {
		t.Fatalf("list status = %d: %s", list.Code, list.Body.String())
	}
	var result struct {
		Entries []fileEntry `json:"entries"`
	}
	if err := json.Unmarshal(list.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if len(result.Entries) != 2 || result.Entries[0].Type != "dir" || result.Entries[1].Name != "logo.png" {
		t.Fatalf("entries = %+v, want exports dir then logo.png", result.Entries)
	}

	read := httptest.NewRecorder()
	handler.ServeHTTP(read, httptest.NewRequest(http.MethodGet, "/api/files/read?root=pictures&path=logo.png", nil))
	if read.Code != http.StatusOK {
		t.Fatalf("read status = %d: %s", read.Code, read.Body.String())
	}
	var file struct {
		Mime    string `json:"mime"`
		DataURL string `json:"dataURL"`
	}
	if err := json.Unmarshal(read.Body.Bytes(), &file); err != nil {
		t.Fatal(err)
	}
	if file.Mime != "image/png" || !strings.HasPrefix(file.DataURL, "data:image/png;base64,") {
		t.Fatalf("file = %+v", file)
	}

	escape := httptest.NewRecorder()
	handler.ServeHTTP(escape, httptest.NewRequest(http.MethodGet, "/api/files/read?root=pictures&path=../notes.txt", nil))
	if escape.Code != http.StatusBadRequest {
		t.Fatalf("escape status = %d, want 400", escape.Code)
	}
}

func TestMCPFilesListDefaultsToPictures(t *testing.T) {
	app, home := newTestFileApp(t)
	if err := os.WriteFile(filepath.Join(home, "Pictures", "shot.png"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	result, err := app.mcpCatalog()["files.list"].Run(map[string]any{})
	if err != nil {
		t.Fatal(err)
	}
	value, ok := result.(map[string]any)
	if !ok || value["root"] != "pictures" {
		t.Fatalf("files.list = %+v", result)
	}
	entries, ok := value["entries"].([]fileEntry)
	if !ok || len(entries) != 1 || entries[0].Name != "shot.png" {
		t.Fatalf("entries = %+v", value["entries"])
	}
}

func TestReadDroppedFilesKeepsImagesAndSkipsTheRest(t *testing.T) {
	dir := t.TempDir()
	svg := filepath.Join(dir, "logo.svg")
	text := filepath.Join(dir, "notes.txt")
	if err := os.WriteFile(svg, []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(text, []byte("hi"), 0o644); err != nil {
		t.Fatal(err)
	}

	payload := readDroppedFiles([]string{svg, text, filepath.Join(dir, "missing.png")}, 12, 34)

	files := payload["files"].([]map[string]any)
	if len(files) != 1 || files[0]["name"] != "logo.svg" || files[0]["mime"] != "image/svg+xml" {
		t.Fatalf("files = %#v", files)
	}
	if !strings.HasPrefix(files[0]["dataURL"].(string), "data:image/svg+xml;base64,") {
		t.Fatalf("dataURL = %v", files[0]["dataURL"])
	}
	skipped := payload["skipped"].([]string)
	if len(skipped) != 2 || payload["x"] != 12 || payload["y"] != 34 {
		t.Fatalf("payload = %#v", payload)
	}
}

func TestReadDroppedFilesCapsCount(t *testing.T) {
	dir := t.TempDir()
	paths := []string{}
	for i := 0; i < maxDroppedFiles+3; i++ {
		path := filepath.Join(dir, fmt.Sprintf("icon-%d.svg", i))
		if err := os.WriteFile(path, []byte("<svg/>"), 0o644); err != nil {
			t.Fatal(err)
		}
		paths = append(paths, path)
	}
	payload := readDroppedFiles(paths, 0, 0)
	if got := len(payload["files"].([]map[string]any)); got != maxDroppedFiles {
		t.Fatalf("kept %d files", got)
	}
	if got := len(payload["skipped"].([]string)); got != 3 {
		t.Fatalf("skipped %d files", got)
	}
}
