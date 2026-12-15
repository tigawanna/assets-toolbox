package directories

import (
	"path/filepath"
	"testing"
)

func TestDirectoryStoreRemembersLastFolders(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "dialogs.json")
	store := NewStore(path)

	if err := store.Set(KeyOpen, "/tmp/projects/assets"); err != nil {
		t.Fatal(err)
	}
	if err := store.Set(KeySave, "/tmp/exports"); err != nil {
		t.Fatal(err)
	}

	reloaded := NewStore(path)
	if got := reloaded.Get(KeyOpen); got != "/tmp/projects/assets" {
		t.Fatalf("open directory = %q", got)
	}
	if got := reloaded.Get(KeySave); got != "/tmp/exports" {
		t.Fatalf("save directory = %q", got)
	}
}

func TestExistingDirectoryRejectsMissingFolders(t *testing.T) {
	if got := Existing(filepath.Join(t.TempDir(), "missing")); got != "" {
		t.Fatalf("missing directory returned %q", got)
	}
	directory := t.TempDir()
	if got := Existing(directory); got != directory {
		t.Fatalf("directory = %q, want %q", got, directory)
	}
}
