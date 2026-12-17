package projects

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReplaceAssetKeepsOneFileWithTheLatestBytes(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Icons")
	origin := `,"origin":{"tool":"compose"},"replace":true`

	first := addTestAsset(t, handler, project.ID, "cat.svg", []byte("<svg>v1</svg>"), origin)
	second := addTestAsset(t, handler, project.ID, "cat.svg", []byte("<svg>v2</svg>"), origin)
	if second.ID != first.ID || second.Path != first.Path {
		t.Fatalf("replace made a new asset: %+v then %+v", first, second)
	}
	assets := listTestAssets(t, handler, project.ID)
	if len(assets) != 1 {
		t.Fatalf("%d assets, want 1", len(assets))
	}
	file := filepath.Join(store.scopePath(project.ID).Root, filepath.FromSlash(second.Path))
	if data, err := os.ReadFile(file); err != nil || string(data) != "<svg>v2</svg>" {
		t.Fatalf("file holds %q, %v", data, err)
	}

	// Without replace, a changed file is still added alongside (other tools).
	addTestAsset(t, handler, project.ID, "cat.svg", []byte("<svg>v3</svg>"), `,"origin":{"tool":"compose"}`)
	if n := len(listTestAssets(t, handler, project.ID)); n != 2 {
		t.Fatalf("%d assets without replace, want 2", n)
	}
}
