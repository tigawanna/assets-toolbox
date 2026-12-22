package app

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
)

func openFolderTestProject(t *testing.T, handler http.Handler) (projects.ProjectSummary, string) {
	t.Helper()
	directory, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q,"create":true}`, directory))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Project projects.ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	return response.Project, directory
}

func TestSaveProjectExportWritesIntoProjectFolder(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project, directory := openFolderTestProject(t, handler)
	app := &App{projects: store}

	encoded := base64.StdEncoding.EncodeToString([]byte("<svg />"))
	destination, err := app.SaveProjectExport(
		project.ID,
		"compose",
		"compose.svg",
		"data:image/svg+xml;base64,"+encoded,
	)
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(directory, "compose.svg"); destination != want {
		t.Fatalf("destination = %q, want %q", destination, want)
	}
	contents, err := os.ReadFile(destination)
	if err != nil {
		t.Fatal(err)
	}
	if string(contents) != "<svg />" {
		t.Fatalf("contents = %q", contents)
	}
	if _, err := os.Stat(filepath.Join(directory, ".assets-toolbox", ".gitignore")); !os.IsNotExist(err) {
		t.Fatalf("export must not create a .gitignore (err %v)", err)
	}
}

func TestSaveProjectExportKeepsFilenameInsideProjectFolder(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project, directory := openFolderTestProject(t, handler)
	app := &App{projects: store}

	destination, err := app.SaveProjectExport(
		project.ID,
		"compose",
		"../outside.svg",
		base64.StdEncoding.EncodeToString([]byte("png")),
	)
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(directory, "outside.svg"); destination != want {
		t.Fatalf("destination = %q, want %q", destination, want)
	}
}

func TestSaveProjectExportUsesExportsFolderForLegacyProjects(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Legacy")
	app := &App{projects: store}

	destination, err := app.SaveProjectExport(
		project.ID,
		"studio",
		"board.zip",
		base64.StdEncoding.EncodeToString([]byte("zip")),
	)
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(fsutil.DataRoot(), "projects", project.ID, "exports", "board.zip"); destination != want {
		t.Fatalf("destination = %q, want %q", destination, want)
	}
}

func TestSaveProjectExportRegistersProjectAsset(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project, _ := openFolderTestProject(t, handler)
	var emitted []string
	app := &App{
		projects: store,
		emit: func(_ context.Context, name string, _ ...interface{}) {
			emitted = append(emitted, name)
		},
	}

	_, err := app.SaveProjectExport(
		project.ID,
		"brand",
		"brand-assets.zip",
		base64.StdEncoding.EncodeToString([]byte("zip bytes")),
	)
	if err != nil {
		t.Fatal(err)
	}
	// Saving the same export again must not duplicate the library entry.
	if _, err := app.SaveProjectExport(
		project.ID,
		"brand",
		"brand-assets.zip",
		base64.StdEncoding.EncodeToString([]byte("zip bytes")),
	); err != nil {
		t.Fatal(err)
	}

	assets := listTestAssets(t, handler, project.ID)
	if len(assets) != 1 {
		t.Fatalf("assets = %d, want 1", len(assets))
	}
	asset := assets[0]
	if asset.Name != "brand-assets.zip" || asset.Kind != "export" || asset.Mime != "application/zip" {
		t.Fatalf("asset = %+v", asset)
	}
	if asset.Origin == nil || asset.Origin.Tool != "brand" {
		t.Fatalf("origin = %+v", asset.Origin)
	}
	recorder := serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var listing struct {
		Projects []projects.ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &listing); err != nil {
		t.Fatal(err)
	}
	if len(listing.Projects) != 1 || listing.Projects[0].Counts.Assets != 1 {
		t.Fatalf("projects = %+v", listing.Projects)
	}
	if len(emitted) != 1 || emitted[0] != "assets:changed" {
		t.Fatalf("emitted = %v", emitted)
	}
}

func TestSaveProjectExportRejectsInvalidData(t *testing.T) {
	store, _ := newTestProjectsHandler(t)
	app := &App{projects: store}

	if _, err := app.SaveProjectExport("p_c8e9b143c416", "compose", "asset.png", "not base64!"); err == nil {
		t.Fatal("expected invalid base64 to fail")
	}
	if _, err := app.SaveProjectExport("p_c8e9b143c416", "compose", "../", "AAAA"); err == nil {
		t.Fatal("expected an empty filename to fail")
	}
}

func TestAssetSetFilesSkipsInputsAndFlattens(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "inputs"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "inputs", "icon.png"), []byte("source"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "assets", "images"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "assets", "images", "app-192.png"), []byte("generated"), 0o644); err != nil {
		t.Fatal(err)
	}
	files, err := assetSetFiles(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 1 || files[0].name != "app-192.png" || string(files[0].contents) != "generated" {
		t.Fatalf("files = %+v", files)
	}
	if _, err := assetSetFiles(t.TempDir()); err == nil {
		t.Fatal("expected an error for a job without files")
	}
}

func TestSaveAssetSetToProjectWritesIndividualFiles(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project, directory := openFolderTestProject(t, handler)
	app := New()
	defer app.assetManager.Close()
	app.projects = store
	app.assetInputs["expo-icon"] = "../../../../packages/expo-assets/test/fixtures/logo.svg"

	result, err := app.GenerateExpoAssets(ExpoGenerateRequest{Icon: "expo-icon", WriteConfig: true})
	if err != nil {
		t.Fatal(err)
	}
	folder, err := app.SaveAssetSetToProject(result.JobID, project.ID, "expo")
	if err != nil {
		t.Fatal(err)
	}
	if folder != directory {
		t.Fatalf("folder = %q, want %q", folder, directory)
	}
	for _, name := range []string{"icon.png", "favicon.png", "expo-assets.config.json"} {
		if _, err := os.Stat(filepath.Join(folder, name)); err != nil {
			t.Fatalf("%s was not saved: %v", name, err)
		}
	}
	if matches, _ := filepath.Glob(filepath.Join(folder, "*.zip")); len(matches) != 0 {
		t.Fatalf("no archive should be written, found %v", matches)
	}
	if assets := listTestAssets(t, handler, project.ID); len(assets) != len(result.Artifacts)+1 {
		t.Fatalf("library has %d assets, want %d", len(assets), len(result.Artifacts)+1)
	}
}
