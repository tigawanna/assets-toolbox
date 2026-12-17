package app

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/telemetry"
)

const maxProjectExportBytes = 32 << 20

// projectExportDir resolves the user-visible folder that receives generated
// exports. Folder-backed projects write to the user's own project directory;
// legacy app-managed projects use an exports folder inside their scope.
func (a *App) projectExportDir(projectID string) (string, error) {
	if a.projects == nil {
		return "", fsutil.ErrDataUnavailable
	}
	return a.projects.ExportDir(projectID)
}

// safeExportName reduces a caller-supplied filename to a single path segment.
// Generated names come from the WebView, so never let them select a directory.
func safeExportName(name string) (string, error) {
	clean := filepath.Base(strings.TrimSpace(name))
	if clean == "" || clean == "." || clean == ".." || clean == string(filepath.Separator) {
		return "", errors.New("an export filename is required")
	}
	return clean, nil
}

func writeProjectExport(directory, name string, contents []byte) (string, error) {
	if err := os.MkdirAll(directory, 0o755); err != nil {
		return "", err
	}
	destination := filepath.Join(directory, name)
	if err := os.WriteFile(destination, contents, 0o644); err != nil {
		return "", err
	}
	return destination, nil
}

func exportMime(name string) string {
	detected := mime.TypeByExtension(strings.ToLower(filepath.Ext(name)))
	if detected == "" {
		return "application/octet-stream"
	}
	return detected
}

// registerProjectExport records a saved file in the project's asset library so
// it shows up in the Project assets UI. The asset API owns blobs, counts and
// deduplication, so use it instead of writing assets/index.json by hand.
// Indexing is best-effort: the file has already been written and the 16 MiB
// asset limit means an unusually large archive may only live on disk.
func (a *App) registerProjectExport(projectID, name, tool, kind string, contents []byte) {
	if a.projects == nil {
		return
	}
	if len(contents) > projects.MaxAssetBytes {
		fmt.Fprintf(os.Stderr, "assets-toolbox: export %q is too large to index\n", name)
		return
	}
	// Saving the same artifact again should not touch the library at all; a
	// changed one replaces its card (see "replace" below).
	sum := sha256.Sum256(contents)
	hash := hex.EncodeToString(sum[:])
	listed, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID+"/assets", nil)
	if err != nil {
		fmt.Fprintf(os.Stderr, "assets-toolbox: could not list project assets: %v\n", err)
		return
	}
	var existing struct {
		Assets []struct {
			Name   string                `json:"name"`
			Hash   string                `json:"hash"`
			Origin *projects.AssetOrigin `json:"origin"`
		} `json:"assets"`
	}
	encoded, err := json.Marshal(listed)
	if err != nil {
		return
	}
	if err := json.Unmarshal(encoded, &existing); err != nil {
		return
	}
	for _, asset := range existing.Assets {
		if asset.Name == name && asset.Hash == hash && asset.Origin != nil && asset.Origin.Tool == tool {
			return
		}
	}

	_, err = a.projectsCall(http.MethodPost, "/api/projects/"+projectID+"/assets", map[string]any{
		"name": name, "mime": exportMime(name),
		"base64": base64.StdEncoding.EncodeToString(contents),
		"kind":   kind, "origin": map[string]any{"tool": tool},
		// The file on disk was just overwritten by name, so the library card
		// follows it: one card per export name, holding the latest version.
		"replace": true,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "assets-toolbox: could not index export %q: %v\n", name, err)
		return
	}
	if a.emit != nil {
		a.emit(a.ctx, "assets:changed", projectID)
	}
}

// SaveProjectExport writes one browser-generated file (SVG, PNG or ZIP) into
// the current project's folder and returns its absolute path. The WebView only
// supplies a data URL; Go resolves and validates the destination.
func (a *App) SaveProjectExport(projectID, tool, name, dataURL string) (string, error) {
	defer telemetry.Begin("export: " + tool)()
	filename, err := safeExportName(name)
	if err != nil {
		return "", err
	}
	encoded := dataURL
	if comma := strings.IndexByte(encoded, ','); comma >= 0 {
		encoded = encoded[comma+1:]
	}
	contents, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", errors.New("the export data is not valid base64")
	}
	if len(contents) == 0 || len(contents) > maxProjectExportBytes {
		return "", fmt.Errorf("the export must be between 1 byte and %d MiB", maxProjectExportBytes>>20)
	}
	directory, err := a.projectExportDir(projectID)
	if err != nil {
		return "", err
	}
	destination, err := writeProjectExport(directory, filename, contents)
	if err != nil {
		return "", err
	}
	a.registerProjectExport(projectID, filename, tool, "export", contents)
	return destination, nil
}
