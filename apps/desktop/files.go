package main

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// The in-app file browser is deliberately restricted to a small set of
// approved roots. Nothing outside them can be listed or read, so the WebView
// never gets arbitrary filesystem access.
const maxPickerFileBytes = 10 << 20

var pickerImageMimes = map[string]string{
	".svg":  "image/svg+xml",
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	".gif":  "image/gif",
	".avif": "image/avif",
	".ico":  "image/x-icon",
}

type fileRoot struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Path  string `json:"path"`
}

type fileEntry struct {
	Name string `json:"name"`
	Path string `json:"path"`
	Type string `json:"type"`
	Size int64  `json:"size,omitempty"`
	Mime string `json:"mime,omitempty"`
}

// fileRoots exposes the current project folder plus the conventional image
// folders. Non-existent folders are omitted so the picker never shows a dead
// shortcut.
func (a *App) fileRoots() []fileRoot {
	roots := make([]fileRoot, 0, 3)
	if id := a.projects.activeProjectID(); id != "" {
		if path, ok := a.projectPathForPicker(id); ok {
			roots = append(roots, fileRoot{ID: "project", Label: "Project folder", Path: path})
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		for _, candidate := range []struct{ id, label, name string }{
			{"pictures", "Pictures", "Pictures"},
			{"downloads", "Downloads", "Downloads"},
		} {
			path := filepath.Join(home, candidate.name)
			if info, err := os.Stat(path); err == nil && info.IsDir() {
				roots = append(roots, fileRoot{ID: candidate.id, Label: candidate.label, Path: path})
			}
		}
	}
	return roots
}

func (a *App) projectPathForPicker(id string) (string, bool) {
	a.projects.mu.Lock()
	defer a.projects.mu.Unlock()
	index, err := a.projects.loadIndexLocked()
	if err != nil {
		return "", false
	}
	for _, project := range index.Projects {
		if project.ID != id || project.Path == "" {
			continue
		}
		info, err := os.Stat(project.Path)
		return project.Path, err == nil && info.IsDir()
	}
	return "", false
}

func (a *App) resolveFileRoot(id string) (fileRoot, bool) {
	for _, root := range a.fileRoots() {
		if root.ID == id {
			return root, true
		}
	}
	return fileRoot{}, false
}

// safePickerPath resolves a slash-separated relative path inside a root and
// rejects absolute paths and any traversal above that root.
func safePickerPath(root, relative string) (string, error) {
	if relative == "" {
		return root, nil
	}
	if filepath.IsAbs(relative) || strings.ContainsRune(relative, '\x00') {
		return "", fmt.Errorf("invalid path")
	}
	full := filepath.Clean(filepath.Join(root, filepath.FromSlash(relative)))
	rel, err := filepath.Rel(root, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("path escapes the selected folder")
	}
	return full, nil
}

func (a *App) listPickerFiles(rootID, relative string) (string, []fileEntry, error) {
	root, ok := a.resolveFileRoot(rootID)
	if !ok {
		return "", nil, fmt.Errorf("unknown folder")
	}
	dir, err := safePickerPath(root.Path, relative)
	if err != nil {
		return "", nil, err
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return "", nil, fmt.Errorf("folder is unavailable")
	}
	items, err := os.ReadDir(dir)
	if err != nil {
		return "", nil, err
	}
	entries := make([]fileEntry, 0, len(items))
	for _, item := range items {
		name := item.Name()
		if strings.HasPrefix(name, ".") {
			continue
		}
		path := name
		if relative != "" {
			path = strings.TrimSuffix(relative, "/") + "/" + name
		}
		if item.IsDir() {
			entries = append(entries, fileEntry{Name: name, Path: path, Type: "dir"})
			continue
		}
		mime, supported := pickerImageMimes[strings.ToLower(filepath.Ext(name))]
		if !supported {
			continue
		}
		info, err := item.Info()
		if err != nil || info.Size() > maxPickerFileBytes {
			continue
		}
		entries = append(entries, fileEntry{Name: name, Path: path, Type: "file", Size: info.Size(), Mime: mime})
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Type != entries[j].Type {
			return entries[i].Type == "dir"
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
	return relative, entries, nil
}

func (a *App) readPickerFile(rootID, relative string) (map[string]any, error) {
	root, ok := a.resolveFileRoot(rootID)
	if !ok {
		return nil, fmt.Errorf("unknown folder")
	}
	path, err := safePickerPath(root.Path, relative)
	if err != nil {
		return nil, err
	}
	return readImageFile(path)
}

// readImageFile loads one supported image as a data URL, enforcing the same
// type and size limits for picker reads and native drops.
func readImageFile(path string) (map[string]any, error) {
	mime, supported := pickerImageMimes[strings.ToLower(filepath.Ext(path))]
	if !supported {
		return nil, fmt.Errorf("unsupported file type")
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() {
		return nil, fmt.Errorf("file is unavailable")
	}
	if info.Size() > maxPickerFileBytes {
		return nil, fmt.Errorf("file is too large (10 MB limit)")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"name":    filepath.Base(path),
		"mime":    mime,
		"dataURL": "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data),
	}, nil
}

// maxDroppedFiles caps one native drop so a dropped folder selection cannot
// push hundreds of megabytes of base64 through the event bridge.
const maxDroppedFiles = 20

// filesDroppedEvent carries native drops to the frontend drop bridge.
const filesDroppedEvent = "files:dropped"

// readDroppedFiles turns paths from a native OS drop into the payload the
// frontend re-dispatches as an HTML drop event. Only the exact paths the user
// dropped are read, so no general path-reading endpoint is exposed.
func readDroppedFiles(paths []string, x, y int) map[string]any {
	files := []map[string]any{}
	skipped := []string{}
	for _, path := range paths {
		if len(files) >= maxDroppedFiles {
			skipped = append(skipped, filepath.Base(path))
			continue
		}
		file, err := readImageFile(path)
		if err != nil {
			skipped = append(skipped, filepath.Base(path))
			continue
		}
		files = append(files, file)
	}
	return map[string]any{"x": x, "y": y, "files": files, "skipped": skipped}
}

func (a *App) filesHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.Header().Set("Allow", http.MethodGet)
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
			return
		}
		switch r.URL.Path {
		case "/api/files/roots":
			writeWorkspaceJSON(w, http.StatusOK, map[string]any{"roots": a.fileRoots()})
		case "/api/files/list":
			path, entries, err := a.listPickerFiles(r.URL.Query().Get("root"), r.URL.Query().Get("path"))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			writeWorkspaceJSON(w, http.StatusOK, map[string]any{"path": path, "entries": entries})
		case "/api/files/read":
			file, err := a.readPickerFile(r.URL.Query().Get("root"), r.URL.Query().Get("path"))
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			writeWorkspaceJSON(w, http.StatusOK, file)
		default:
			http.NotFound(w, r)
		}
	})
}
