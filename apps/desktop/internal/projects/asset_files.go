package projects

import (
	"bytes"
	"context"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

// Readable asset files.
//
// Library assets are stored as <toolbox>/assets/<tool-folder>/<name>.<ext>,
// e.g. assets/brand-assets/favicon-32x32.png, so a project folder can be
// browsed and previewed by hand. AssetRecord.Path holds that location relative
// to the toolbox root. Records written before this layout have no Path and
// still resolve to the content-addressed assets/blobs/<xx>/<hash> file until
// migrateLegacyAssetsLocked moves them.

// Folder names per tool, matching the app's sidebar.
var assetToolFolders = map[string]string{
	"compose":   "icon-compose",
	"brand":     "brand-assets",
	"expo":      "expo-assets",
	"studio":    "screenshot-studio",
	"web-store": "web-store",
	"sound":     "cabra-sound",
	"inspect":   "social-inspect",
	"ai":        "ai-generate",
}

// Assets with no tool of origin (imported by hand) share one folder.
const importedAssetFolder = "imported"

// Screenshot Studio's own canvas images, kept apart from its library exports
// so deleting a library entry can never remove an image a board still uses.
const studioCanvasFolder = "screenshot-studio/canvas"

var assetExtensions = map[string]string{
	"image/png":                ".png",
	"image/svg+xml":            ".svg",
	"image/jpeg":               ".jpg",
	"image/webp":               ".webp",
	"image/gif":                ".gif",
	"image/x-icon":             ".ico",
	"image/vnd.microsoft.icon": ".ico",
	"application/zip":          ".zip",
	"application/json":         ".json",
	"text/html":                ".html",
	"audio/wav":                ".wav",
	"audio/mpeg":               ".mp3",
}

var unsafeAssetNameRun = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func assetFolderFor(origin *AssetOrigin) string {
	if origin != nil {
		if folder, ok := assetToolFolders[origin.Tool]; ok {
			return folder
		}
	}
	return importedAssetFolder
}

// readableAssetName turns a display name into a safe file name that keeps the
// tool's own naming (favicon-32x32.png) and carries the extension for its type.
func readableAssetName(name, mime string) string {
	base := filepath.Base(strings.TrimSpace(strings.ReplaceAll(name, "\\", "/")))
	base = strings.Trim(unsafeAssetNameRun.ReplaceAllString(base, "-"), "-.")
	ext := strings.ToLower(filepath.Ext(base))
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	if want, ok := assetExtensions[mime]; ok {
		switch {
		case ext == want || (want == ".jpg" && ext == ".jpeg"):
			// Already right.
		case knownAssetExtension(ext):
			ext = want // a wrong type's extension: replace it
		default:
			stem, ext = base, want // no extension, or a dot inside the name
		}
	}
	stem = strings.Trim(stem, "-.")
	if stem == "" {
		stem = "asset"
	}
	if len(stem) > 80 {
		stem = stem[:80]
	}
	return stem + ext
}

func knownAssetExtension(ext string) bool {
	for _, known := range assetExtensions {
		if known == ext {
			return true
		}
	}
	return ext == ".jpeg"
}

// placeAssetFile stores contents under <toolbox>/assets/<folder>/ with a
// readable name and returns the path relative to the toolbox root. A file
// that already holds the same bytes under that name is reused, so saving the
// same output again never piles up copies; a different file with the name
// gets a -1, -2 … suffix.
func placeAssetFile(scope projectScope, folder, name, mime string, contents []byte) (string, error) {
	fileName := readableAssetName(name, mime)
	ext := filepath.Ext(fileName)
	stem := strings.TrimSuffix(fileName, ext)
	directory := filepath.Join(scope.assetsDir(), filepath.FromSlash(folder))
	for attempt := 0; attempt < 1000; attempt++ {
		candidate := fileName
		if attempt > 0 {
			candidate = stem + "-" + strconv.Itoa(attempt) + ext
		}
		full := filepath.Join(directory, candidate)
		existing, err := os.ReadFile(full)
		if errors.Is(err, fs.ErrNotExist) {
			if err := fsutil.AtomicWriteMode(full, contents, projectsFileMode(scope)); err != nil {
				return "", err
			}
			return assetRelPath(folder, candidate), nil
		}
		if err != nil {
			return "", err
		}
		if bytes.Equal(existing, contents) {
			return assetRelPath(folder, candidate), nil
		}
	}
	return "", errors.New("too many assets share this name")
}

func assetRelPath(folder, fileName string) string {
	return path.Join("assets", folder, fileName)
}

// assetFilePath resolves where a record's bytes live. Paths come from
// index.json, which travels with a cloned repository, so they must stay inside
// the toolbox's assets folder.
func assetFilePath(scope projectScope, record AssetRecord) (string, error) {
	if record.Path == "" {
		if !validProjectsHash(record.Hash) {
			return "", errors.New("invalid asset hash")
		}
		return scope.blobPath(record.Hash), nil
	}
	clean := path.Clean(record.Path)
	if path.IsAbs(clean) || !strings.HasPrefix(clean, "assets/") || strings.Contains(clean, "..") ||
		strings.ContainsAny(clean, "\\\x00") {
		return "", errors.New("invalid asset path")
	}
	return filepath.Join(scope.Root, filepath.FromSlash(clean)), nil
}

// removeAssetFileIfUnused deletes a removed record's file once no remaining
// record points at it.
func removeAssetFileIfUnused(scope projectScope, removed AssetRecord, remaining []AssetRecord) {
	for _, other := range remaining {
		if removed.Path != "" && other.Path == removed.Path {
			return
		}
		if removed.Path == "" && other.Path == "" && other.Hash == removed.Hash {
			return
		}
	}
	if removed.Path == "" && studioMayReference(scope, removed.Hash) {
		return
	}
	if file, err := assetFilePath(scope, removed); err == nil {
		_ = os.Remove(file)
	}
}

// migrateLegacyAssetsLocked moves content-addressed library blobs into the
// readable per-tool layout, then removes blobs nothing references any more.
// It runs once per project per app session; a failure leaves the old layout,
// which keeps working.
func (s *Store) migrateLegacyAssetsLocked(projectID string) error {
	if s.assetLayoutDone == nil {
		s.assetLayoutDone = map[string]bool{}
	}
	if s.assetLayoutDone[projectID] {
		return nil
	}
	scope := s.scopePath(projectID)
	index, err := s.loadAssetIndexInScope(scope)
	if err != nil {
		return err
	}
	changed := false
	for i := range index.Assets {
		record := &index.Assets[i]
		if record.Path != "" || !validProjectsHash(record.Hash) {
			continue
		}
		contents, err := os.ReadFile(scope.blobPath(record.Hash))
		if err != nil {
			continue // a missing blob stays as it was; reads report it
		}
		placed, err := placeAssetFile(scope, assetFolderFor(record.Origin), record.Name, record.Mime, contents)
		if err != nil {
			return err
		}
		record.Path = placed
		changed = true
	}
	if changed {
		if err := s.saveAssetIndexInScope(scope, index); err != nil {
			return err
		}
	}
	collectLegacyBlobs(scope, index)
	s.assetLayoutDone[projectID] = true
	return nil
}

// collectLegacyBlobs deletes old content-addressed blobs that neither a
// library record nor Screenshot Studio still uses, then empty directories.
func collectLegacyBlobs(scope projectScope, index AssetIndex) {
	stillLegacy := map[string]bool{}
	for _, record := range index.Assets {
		if record.Path == "" {
			stillLegacy[record.Hash] = true
		}
	}
	blobs := scope.blobsDir()
	shards, err := os.ReadDir(blobs)
	if err != nil {
		return
	}
	for _, shard := range shards {
		if !shard.IsDir() {
			continue
		}
		shardDir := filepath.Join(blobs, shard.Name())
		files, err := os.ReadDir(shardDir)
		if err != nil {
			continue
		}
		for _, file := range files {
			hash := file.Name()
			if file.IsDir() || !validProjectsHash(hash) || stillLegacy[hash] {
				continue
			}
			if studioMayReference(scope, hash) {
				continue
			}
			_ = os.Remove(filepath.Join(shardDir, hash))
		}
		_ = os.Remove(shardDir) // only succeeds when empty
	}
	_ = os.Remove(blobs)
}

// studioMayReference reports whether Screenshot Studio's database may still
// point at a legacy blob. Any doubt (an unreadable database) counts as yes, so
// a board image is never deleted by mistake.
func studioMayReference(scope projectScope, hash string) bool {
	if _, err := os.Stat(studioDBPath(scope)); errors.Is(err, fs.ErrNotExist) {
		return false
	}
	store, err := openStudioStore(scope)
	if err != nil {
		return true
	}
	defer store.close()
	pattern := "%" + hash + "%"
	var count int
	err = store.db.QueryRowContext(context.Background(),
		`SELECT
		   (SELECT COUNT(*) FROM studio_state
		     WHERE assets LIKE ?1 OR board LIKE ?1 OR nodes LIKE ?1)
		 + (SELECT COUNT(*) FROM edit_log WHERE detail LIKE ?1)`, pattern).Scan(&count)
	return err != nil || count > 0
}
