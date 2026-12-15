package projects

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

func TestReadableAssetName(t *testing.T) {
	for _, tc := range []struct{ name, mime, want string }{
		{"favicon-32x32.png", "image/png", "favicon-32x32.png"},
		{"Apple Touch Icon.png", "image/png", "Apple-Touch-Icon.png"},
		{"logo", "image/svg+xml", "logo.svg"},
		{"photo.jpeg", "image/jpeg", "photo.jpeg"},
		{"wrong.png", "image/svg+xml", "wrong.svg"},
		{"v1.2", "image/png", "v1.2.png"},
		{"../../etc/passwd", "image/png", "passwd.png"},
		{"   ", "image/png", "asset.png"},
		{"notes.txt", "application/octet-stream", "notes.txt"},
	} {
		if got := readableAssetName(tc.name, tc.mime); got != tc.want {
			t.Errorf("readableAssetName(%q, %q) = %q, want %q", tc.name, tc.mime, got, tc.want)
		}
	}
}

func TestPlaceAssetFileGroupsByToolAndSuffixesClashes(t *testing.T) {
	scope := projectScope{Root: t.TempDir(), FolderBacked: true}
	folder := assetFolderFor(&AssetOrigin{Tool: "brand"})
	first, err := placeAssetFile(scope, folder, "favicon-32x32.png", "image/png", []byte("a"))
	if err != nil || first != "assets/brand-assets/favicon-32x32.png" {
		t.Fatalf("first = %q, %v", first, err)
	}
	again, _ := placeAssetFile(scope, folder, "favicon-32x32.png", "image/png", []byte("a"))
	clash, _ := placeAssetFile(scope, folder, "favicon-32x32.png", "image/png", []byte("b"))
	if again != first || clash != "assets/brand-assets/favicon-32x32-1.png" {
		t.Fatalf("again = %q, clash = %q", again, clash)
	}
	if got := assetFolderFor(nil); got != importedAssetFolder {
		t.Fatalf("no origin folder = %q", got)
	}
}

func TestAssetFilePathRejectsEscapes(t *testing.T) {
	scope := projectScope{Root: t.TempDir()}
	for _, bad := range []string{"../outside.png", "/etc/passwd", "assets/../../x", "documents/compose.json"} {
		if _, err := assetFilePath(scope, AssetRecord{Path: bad}); err == nil {
			t.Errorf("path %q should be rejected", bad)
		}
	}
}

func legacyBlob(t *testing.T, scope projectScope, contents []byte) string {
	t.Helper()
	sum := sha256.Sum256(contents)
	hash := hex.EncodeToString(sum[:])
	if err := fsutil.AtomicWriteMode(scope.blobPath(hash), contents, 0o644); err != nil {
		t.Fatal(err)
	}
	return hash
}

func TestMigrateLegacyAssetsMovesBlobsIntoToolFolders(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Legacy")
	scope := store.scopePath(project.ID)
	iconHash := legacyBlob(t, scope, []byte("<svg/>"))
	ogHash := legacyBlob(t, scope, []byte("png bytes"))
	index := AssetIndex{Assets: []AssetRecord{
		{ID: "a_icon0001", ProjectID: project.ID, Name: "compose.svg", Mime: "image/svg+xml",
			Hash: iconHash, Kind: "export", Origin: &AssetOrigin{Tool: "compose"}, Tags: []string{}, Refs: []ModuleRef{}},
		{ID: "a_ogimg001", ProjectID: project.ID, Name: "og-image.png", Mime: "image/png",
			Hash: ogHash, Kind: "source", Tags: []string{}, Refs: []ModuleRef{}},
	}}
	if err := store.saveAssetIndexInScope(scope, index); err != nil {
		t.Fatal(err)
	}

	assets := listTestAssets(t, handler, project.ID) // listing runs the migration
	paths := map[string]string{}
	for _, asset := range assets {
		paths[asset.Name] = asset.Path
	}
	if paths["compose.svg"] != "assets/icon-compose/compose.svg" || paths["og-image.png"] != "assets/imported/og-image.png" {
		t.Fatalf("migrated paths = %v", paths)
	}
	for _, rel := range paths {
		if _, err := os.Stat(filepath.Join(scope.Root, filepath.FromSlash(rel))); err != nil {
			t.Fatalf("migrated file missing: %v", err)
		}
	}
	if _, err := os.Stat(scope.blobsDir()); !os.IsNotExist(err) {
		t.Fatalf("unused legacy blobs folder should be gone (err=%v)", err)
	}

	data, err := os.ReadFile(scope.assetsIndexPath())
	if err != nil {
		t.Fatal(err)
	}
	var saved AssetIndex
	if err := json.Unmarshal(data, &saved); err != nil || saved.Assets[0].Path == "" {
		t.Fatalf("index.json was not updated: %s", data)
	}
}

func TestLegacyBlobsUsedByScreenshotStudioAreKept(t *testing.T) {
	scope := projectScope{Root: t.TempDir(), FolderBacked: true}
	hash := legacyBlob(t, scope, []byte("board image"))
	store, err := openStudioStore(scope)
	if err != nil {
		t.Fatal(err)
	}
	assets := `[{"id":"asset-1","name":"shot.png","mime":"image/png","data":"assets/blobs/` + hash[:2] + "/" + hash + `"}]`
	if _, err := store.db.ExecContext(context.Background(),
		`INSERT INTO studio_state (id, board, nodes, assets, updated_at) VALUES ('studio', '{}', '[]', ?, '')`,
		assets); err != nil {
		t.Fatal(err)
	}
	_ = store.close()

	collectLegacyBlobs(scope, AssetIndex{})
	if _, err := os.Stat(scope.blobPath(hash)); err != nil {
		t.Fatalf("a blob Screenshot Studio still uses was deleted: %v", err)
	}
}
