package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/png"
	"path/filepath"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/assetgen"
)

// onePixelPNG is a valid 1x1 PNG, too small for a social card.
const onePixelPNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="

func socialCardPNG(t *testing.T) string {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 1200, 630))
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(out.Bytes())
}

func TestBrandGenerationUsesWebviewSocialCard(t *testing.T) {
	app := New()
	defer app.assetManager.Close()
	app.assetInputs["brand-icon"] = "../../../../packages/brand-assets/test/fixtures/icon.svg"

	if _, err := app.GenerateBrandAssets(BrandGenerateRequest{Icon: "brand-icon", OgEnabled: true}); err == nil {
		t.Fatal("expected an error when the social card image is missing")
	}
	if _, err := app.GenerateBrandAssets(BrandGenerateRequest{
		Icon: "brand-icon", OgEnabled: true, OgImage: onePixelPNG,
	}); err == nil {
		t.Fatal("expected a 1x1 social card to be rejected")
	}

	result, err := app.GenerateBrandAssets(BrandGenerateRequest{
		Icon: "brand-icon", OgEnabled: true, OgTitle: "Card", OgImage: socialCardPNG(t),
	})
	if err != nil {
		t.Fatal(err)
	}
	var og *assetgen.Artifact
	for i := range result.Artifacts {
		if result.Artifacts[i].Name == "og.png" {
			og = &result.Artifacts[i]
		}
	}
	if og == nil || og.Width != 1200 || og.Height != 630 {
		t.Fatalf("og.png artifact = %+v", og)
	}
	if err := app.ReplaceAssetArtifact(result.JobID, "og.png", onePixelPNG); err != nil {
		t.Fatal(err)
	}
	encoded, err := app.GetAssetArtifact(result.JobID, "og.png")
	if err != nil || encoded != onePixelPNG {
		t.Fatalf("the generated og.png was not replaced: %v", err)
	}
}

func TestGetAssetInputPreview(t *testing.T) {
	app := New()
	defer app.assetManager.Close()
	app.assetInputs["preview-handle"] = "../../../../packages/expo-assets/test/fixtures/logo.svg"

	encoded, err := app.GetAssetInputPreview("preview-handle")
	if err != nil {
		t.Fatal(err)
	}
	contents, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	if len(contents) == 0 {
		t.Fatal("expected a non-empty preview")
	}
}

func TestBrandGenerationFixture(t *testing.T) {
	manager := assetgen.NewManager()
	defer manager.Close()

	result, err := manager.Start(context.Background(), assetgen.Request{
		Tool:       "brand",
		InputPaths: map[string]string{"icon": "../../../../packages/brand-assets/test/fixtures/icon.svg"},
		Brand: assetgen.BrandOptions{
			Plate:    "#0f100f",
			CopySvg:  true,
			Manifest: &assetgen.ManifestOptions{Name: "Fixture Brand"},
		},
		OutDir: "out",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Artifacts) != 8 {
		t.Fatalf("artifacts = %d, want 8", len(result.Artifacts))
	}
	if result.ConfigPath == "" || result.AgentPrompt == "" {
		t.Fatal("expected a manifest path and agent prompt")
	}
}

func TestExpoGenerationFixture(t *testing.T) {
	app := New()
	defer app.assetManager.Close()
	app.assetInputs["expo-icon"] = "../../../../packages/expo-assets/test/fixtures/logo.svg"

	result, err := app.GenerateExpoAssets(ExpoGenerateRequest{
		Icon: "expo-icon", BrandColor: "#3d3846", WriteConfig: true, OutDir: "assets/images",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Artifacts) != 7 {
		t.Fatalf("artifacts = %d, want 7", len(result.Artifacts))
	}
	if result.ConfigPath == "" || result.AgentPrompt == "" {
		t.Fatal("expected a config path and agent prompt")
	}
	for _, artifact := range result.Artifacts {
		path, err := app.assetManager.ArtifactPath(result.JobID, artifact.Name)
		if err != nil {
			t.Fatalf("artifact %s: %v", artifact.Name, err)
		}
		if filepath.Base(path) != artifact.Name {
			t.Fatalf("artifact name mismatch: %s", path)
		}
	}
}
