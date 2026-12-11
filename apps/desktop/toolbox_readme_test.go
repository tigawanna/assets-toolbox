package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestToolboxReadmeIsWrittenOnceAndNeverOverwritten(t *testing.T) {
	scope := projectScope{Root: t.TempDir(), FolderBacked: true}
	if err := ensureToolboxReadme(scope); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(scope.Root, toolboxReadmeName)
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), toolboxHomepage) {
		t.Errorf("README does not link the download page:\n%s", data)
	}

	if err := os.WriteFile(path, []byte("hand edited"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := ensureToolboxReadme(scope); err != nil {
		t.Fatal(err)
	}
	if data, _ := os.ReadFile(path); string(data) != "hand edited" {
		t.Errorf("README was overwritten: %q", data)
	}
}

func TestToolboxReadmeSkipsAppManagedProjects(t *testing.T) {
	scope := projectScope{Root: t.TempDir(), FolderBacked: false}
	if err := ensureToolboxReadme(scope); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(scope.Root, toolboxReadmeName)); !os.IsNotExist(err) {
		t.Errorf("app-managed project got a README (err=%v)", err)
	}
}

func TestSavedManifestNamesTheApp(t *testing.T) {
	scope := projectScope{Root: t.TempDir(), FolderBacked: true}
	store := &projectsStore{root: t.TempDir()}
	if err := store.saveManifestInScope(scope, ProjectManifest{ID: "p_abc123", Name: "Demo"}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(scope.manifestPath())
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(data), `{"createdWith":"Assets Toolbox","homepage":"`+toolboxHomepage+`"`) {
		t.Errorf("app and homepage should lead project.json:\n%s", data)
	}
	var manifest ProjectManifest
	if err := json.Unmarshal(data, &manifest); err != nil || manifest.Name != "Demo" {
		t.Errorf("manifest did not round-trip: %+v err=%v", manifest, err)
	}
}
