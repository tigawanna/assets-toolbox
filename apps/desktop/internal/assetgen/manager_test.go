package assetgen

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testLogo = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50">
  <rect x="0" y="0" width="100" height="50" rx="8" fill="#e01b24"/>
</svg>`

// TestAdaptiveForegroundTrimsMargins checks that the adaptive layer sizes the
// drawn shape, not the SVG's viewBox: a logo drawn edge to edge and the same
// logo with wide empty margins come out the same size.
func TestAdaptiveForegroundTrimsMargins(t *testing.T) {
	padded := `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -75 300 200">
  <rect x="0" y="0" width="100" height="50" rx="8" fill="#e01b24"/>
</svg>`
	ctx := context.Background()
	measure := func(svg string) image.Rectangle {
		img, err := (&logo{svg: []byte(svg)}).plateMark(ctx, expoIconSize, AdaptiveSafeSize, color.Transparent, true)
		if err != nil {
			t.Fatal(err)
		}
		return opaqueBounds(img)
	}
	tight, loose := measure(testLogo), measure(padded)
	if tight.Dx() < AdaptiveSafeSize-2 || tight.Dx() > AdaptiveSafeSize {
		t.Fatalf("tight logo art is %dpx wide, want %d", tight.Dx(), AdaptiveSafeSize)
	}
	if abs(loose.Dx()-tight.Dx()) > 2 || abs(loose.Dy()-tight.Dy()) > 2 {
		t.Fatalf("padded logo art %v, edge-to-edge logo art %v: margins should be trimmed", loose, tight)
	}
	// Every corner of the art stays inside Android's 66dp-of-108dp safe circle.
	radius := float64(expoIconSize) * 66 / 108 / 2
	for _, p := range []image.Point{tight.Min, tight.Max} {
		dx, dy := float64(p.X-expoIconSize/2), float64(p.Y-expoIconSize/2)
		if dx*dx+dy*dy > radius*radius {
			t.Fatalf("art corner %v is outside the safe zone", p)
		}
	}
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func writeInput(t *testing.T, name string, content []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, content, 0600); err != nil {
		t.Fatal(err)
	}
	return path
}

func jobRootsWithPrefix(t *testing.T, prefix string) []string {
	t.Helper()
	matches, err := filepath.Glob(filepath.Join(os.TempDir(), "assetgen-"+prefix+"-*"))
	if err != nil {
		t.Fatal(err)
	}
	return matches
}

func decodePNG(t *testing.T, path string) image.Image {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("%s: %v", filepath.Base(path), err)
	}
	return img
}

func rgbaAt(img image.Image, x, y int) color.NRGBA {
	return color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
}

func pngFixture(t *testing.T, width, height int, fill color.Color) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			img.Set(x, y, fill)
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestExpoGeneration(t *testing.T) {
	input := writeInput(t, "logo.svg", []byte(testLogo))
	m := NewManager()
	defer m.Close()

	result, err := m.Start(context.Background(), Request{
		Tool:       "expo",
		JobID:      "expo-job",
		InputPaths: map[string]string{"icon": input},
		Expo:       ExpoOptions{BrandColor: "#3d3846", WriteConfig: true},
		OutDir:     "assets/images",
	})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]int{
		"icon.png": 1024, "play-store-icon.png": 512, "adaptive-icon.png": 1024, "android-icon-background.png": 1024,
		"android-icon-monochrome.png": 1024, "splash-icon.png": 1024,
		"favicon.png": 48, "notification-icon.png": 96,
	}
	if len(result.Artifacts) != len(want) {
		t.Fatalf("artifacts = %d, want %d: %+v", len(result.Artifacts), len(want), result.Artifacts)
	}
	byName := map[string]Artifact{}
	for _, artifact := range result.Artifacts {
		size, ok := want[artifact.Name]
		if !ok {
			t.Fatalf("unexpected artifact %q", artifact.Name)
		}
		if artifact.Width != size || artifact.Height != size {
			t.Fatalf("%s: %dx%d, want %d", artifact.Name, artifact.Width, artifact.Height, size)
		}
		img := decodePNG(t, artifact.Path)
		if b := img.Bounds(); b.Dx() != size || b.Dy() != size {
			t.Fatalf("%s decodes as %v", artifact.Name, b)
		}
		path, err := m.ArtifactPath("expo-job", artifact.Name)
		if err != nil || path != artifact.Path {
			t.Fatalf("ArtifactPath(%s) = %q, %v", artifact.Name, path, err)
		}
		byName[artifact.Name] = artifact
	}

	brand := color.NRGBA{0x3d, 0x38, 0x46, 0xff}
	red := color.NRGBA{0xe0, 0x1b, 0x24, 0xff}
	icon := decodePNG(t, byName["icon.png"].Path)
	if got := rgbaAt(icon, 2, 2); got != brand {
		t.Fatalf("icon corner = %v, want brand colour", got)
	}
	if got := rgbaAt(icon, 512, 512); got != red {
		t.Fatalf("icon centre = %v, want the logo", got)
	}
	adaptive := decodePNG(t, byName["adaptive-icon.png"].Path)
	if got := rgbaAt(adaptive, 2, 2); got.A != 0 {
		t.Fatalf("adaptive foreground corner should be transparent, got %v", got)
	}
	// The default 432px foreground keeps a 2:1 logo at 432x216, centred.
	if got := rgbaAt(adaptive, 512, 512-100); got != red {
		t.Fatalf("adaptive logo top edge = %v", got)
	}
	if got := rgbaAt(adaptive, 512, 512-115); got.A != 0 {
		t.Fatalf("adaptive logo should be letterboxed, got %v", got)
	}
	mono := decodePNG(t, byName["android-icon-monochrome.png"].Path)
	if got := rgbaAt(mono, 512, 512); got != (color.NRGBA{255, 255, 255, 255}) {
		t.Fatalf("monochrome centre = %v, want white", got)
	}
	if got := rgbaAt(mono, 2, 2); got.A != 0 {
		t.Fatalf("monochrome corner = %v, want transparent", got)
	}

	if result.ConfigPath == "" {
		t.Fatal("expected a config path")
	}
	written, err := os.ReadFile(result.ConfigPath)
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]any
	if err := json.Unmarshal(written, &config); err != nil {
		t.Fatal(err)
	}
	expo := config["expo"].(map[string]any)
	if expo["icon"] != "./assets/images/icon.png" {
		t.Fatalf("config icon = %v", expo["icon"])
	}
	plugin := expo["plugins"].([]any)[0].([]any)
	if plugin[0] != "expo-splash-screen" || plugin[1].(map[string]any)["imageWidth"] != float64(200) {
		t.Fatalf("splash plugin = %v", plugin)
	}
	if !strings.Contains(result.AgentPrompt, "./assets/images/expo-assets.config.json") {
		t.Fatalf("agent prompt = %q", result.AgentPrompt)
	}
	if result.Config["expo"] == nil {
		t.Fatal("result config is missing")
	}

	root, err := m.JobRoot("expo-job")
	if err != nil {
		t.Fatal(err)
	}
	m.Discard("expo-job")
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatalf("staging should be removed after Discard: %v", err)
	}
	if _, err := m.JobRoot("expo-job"); !errors.Is(err, ErrUnknownJob) {
		t.Fatalf("expected ErrUnknownJob, got %v", err)
	}
}

func TestExpoOptionalIconsAndPNGSource(t *testing.T) {
	source := pngFixture(t, 200, 100, color.NRGBA{0, 128, 255, 255})
	input := writeInput(t, "logo.png", source)
	dark := writeInput(t, "dark.png", source)
	tinted := writeInput(t, "tinted.svg", []byte(testLogo))
	m := NewManager()
	defer m.Close()

	result, err := m.Start(context.Background(), Request{
		Tool:       "expo",
		InputPaths: map[string]string{"icon": input, "darkIcon": dark, "tintedIcon": tinted},
		Expo:       ExpoOptions{NoMonochrome: true},
	})
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	for _, artifact := range result.Artifacts {
		names[artifact.Name] = true
	}
	if names["android-icon-monochrome.png"] {
		t.Fatal("monochrome icon should be skipped")
	}
	if !names["splash-icon-dark.png"] || !names["ios-tinted.png"] {
		t.Fatalf("missing optional icons: %v", names)
	}
	if result.ConfigPath != "" {
		t.Fatal("config should not be written unless requested")
	}
}

func TestBrandGeneration(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	og := pngFixture(t, 1200, 630, color.NRGBA{20, 30, 40, 255})
	m := NewManager()
	defer m.Close()

	result, err := m.Start(context.Background(), Request{
		Tool:       "brand",
		JobID:      "brand-job",
		InputPaths: map[string]string{"icon": input},
		Brand: BrandOptions{
			Plate:    "#0f100f",
			CopySvg:  true,
			OgImage:  og,
			Manifest: &ManifestOptions{Name: "Fixture <Brand>"},
		},
		OutDir: "out",
	})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string][2]int{
		"favicon-32x32.png": {32, 32}, "favicon-96x96.png": {96, 96},
		"apple-touch-icon.png": {180, 180}, "web-app-manifest-192x192.png": {192, 192},
		"web-app-manifest-512x512.png": {512, 512}, "favicon.ico": {48, 48},
		"favicon.svg": {0, 0}, "og.png": {1200, 630}, "site.webmanifest": {0, 0},
	}
	if len(result.Artifacts) != len(want) {
		t.Fatalf("artifacts = %d, want %d", len(result.Artifacts), len(want))
	}
	for _, artifact := range result.Artifacts {
		size, ok := want[artifact.Name]
		if !ok {
			t.Fatalf("unexpected artifact %q", artifact.Name)
		}
		if artifact.Width != size[0] || artifact.Height != size[1] {
			t.Fatalf("%s: %dx%d, want %v", artifact.Name, artifact.Width, artifact.Height, size)
		}
		data, err := os.ReadFile(artifact.Path)
		if err != nil || int64(len(data)) != artifact.Bytes {
			t.Fatalf("%s: %v, %d bytes vs %d", artifact.Name, err, len(data), artifact.Bytes)
		}
		switch artifact.Name {
		case "og.png":
			if !bytes.Equal(data, og) {
				t.Fatal("og.png must be the webview-rendered card, unchanged")
			}
		case "favicon.ico":
			assertICO(t, data, []int{16, 32, 48})
		case "apple-touch-icon.png":
			img := decodePNG(t, artifact.Path)
			if got := rgbaAt(img, 1, 1); got != (color.NRGBA{0x0f, 0x10, 0x0f, 0xff}) {
				t.Fatalf("apple-touch-icon plate = %v", got)
			}
		}
	}
	manifest, err := os.ReadFile(result.ConfigPath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(manifest, []byte(`"name": "Fixture <Brand>"`)) || !bytes.Contains(manifest, []byte(`"short_name": "Fixture <Brand>"`)) {
		t.Fatalf("manifest = %s", manifest)
	}
	if result.Config["theme_color"] != "#0f100f" {
		t.Fatalf("manifest config = %v", result.Config)
	}
	if !strings.Contains(result.AgentPrompt, `href="./out/site.webmanifest"`) {
		t.Fatalf("agent prompt = %q", result.AgentPrompt)
	}
}

func assertICO(t *testing.T, data []byte, sizes []int) {
	t.Helper()
	if len(data) < 6 || binary.LittleEndian.Uint16(data[2:]) != 1 || int(binary.LittleEndian.Uint16(data[4:])) != len(sizes) {
		t.Fatalf("bad ICO header: % x", data[:min(len(data), 6)])
	}
	for i, size := range sizes {
		entry := data[6+16*i:]
		if int(entry[0]) != size || int(entry[1]) != size {
			t.Fatalf("ICO entry %d is %dx%d, want %d", i, entry[0], entry[1], size)
		}
		length := binary.LittleEndian.Uint32(entry[8:])
		offset := binary.LittleEndian.Uint32(entry[12:])
		img, err := png.Decode(bytes.NewReader(data[offset : offset+length]))
		if err != nil || img.Bounds().Dx() != size {
			t.Fatalf("ICO entry %d: %v", i, err)
		}
	}
}

func TestBrandRejectsBadSocialCard(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	m := NewManager()
	defer m.Close()
	for name, og := range map[string][]byte{
		"not png":   []byte("definitely not a png"),
		"too small": pngFixture(t, 32, 32, color.White),
	} {
		_, err := m.Start(context.Background(), Request{
			Tool:       "brand",
			InputPaths: map[string]string{"icon": input},
			Brand:      BrandOptions{OgImage: og},
		})
		if err == nil || !strings.Contains(err.Error(), "social card") {
			t.Fatalf("%s: expected a social card error, got %v", name, err)
		}
	}
}

func TestOptionValidation(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	cases := []struct {
		name string
		req  Request
		want string
	}{
		{"bad brand colour", Request{Tool: "expo", Expo: ExpoOptions{BrandColor: "blue"}}, "brandColor"},
		{"huge foreground", Request{Tool: "expo", Expo: ExpoOptions{ForegroundSize: 2000}}, "must not exceed"},
		{"bad plate", Request{Tool: "brand", Brand: BrandOptions{Plate: "#12"}}, "plate"},
		{"bad display", Request{Tool: "brand", Brand: BrandOptions{Manifest: &ManifestOptions{Display: "kiosk"}}}, "display"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := NewManager()
			defer m.Close()
			tc.req.InputPaths = map[string]string{"icon": input}
			_, err := m.Start(context.Background(), tc.req)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected error containing %q, got %v", tc.want, err)
			}
		})
	}
}

func TestRequestValidation(t *testing.T) {
	cases := []struct {
		name string
		req  Request
		want string
	}{
		{"unsupported tool", Request{Tool: "nextjs"}, "unsupported"},
		{"uppercase expo", Request{Tool: "EXPO"}, "unsupported"},
		{"mixed case brand", Request{Tool: "Brand"}, "unsupported"},
		{"unsafe job id", Request{Tool: "expo", JobID: "../bad"}, "unsafe job id"},
		{"unsafe role", Request{Tool: "expo", InputPaths: map[string]string{"../icon": "x"}}, "unsafe input role"},
		{"absolute outDir", Request{Tool: "expo", OutDir: "/tmp/out"}, "relative"},
		{"traversal outDir", Request{Tool: "expo", OutDir: "../out"}, "unsafe segment"},
		{"backslash outDir", Request{Tool: "expo", OutDir: "..\\out"}, "illegal character"},
		{"brand traversal outDir", Request{Tool: "brand", OutDir: "../out"}, "unsafe segment"},
		{"brand absolute outDir", Request{Tool: "brand", OutDir: "/tmp/out"}, "relative"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := NewManager()
			defer m.Close()
			_, err := m.Start(context.Background(), tc.req)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected error containing %q, got %v", tc.want, err)
			}
		})
	}
}

func TestInputValidation(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"oversize", func() string {
			path := filepath.Join(t.TempDir(), "big.png")
			file, err := os.Create(path)
			if err != nil {
				t.Fatal(err)
			}
			if err := file.Truncate(maxInputBytes + 1); err != nil {
				t.Fatal(err)
			}
			_ = file.Close()
			return path
		}(), "exceeds 8 MiB"},
		{"directory", t.TempDir(), "not a regular file"},
		{"unsafe extension", writeInput(t, "icon.bad!", []byte("x")), "unsafe extension"},
		{"not an image", writeInput(t, "icon.png", []byte("hello")), "not an SVG or PNG"},
		{"broken svg", writeInput(t, "icon.svg", []byte("<svg <<<")), "invalid SVG"},
		{"symlink", func() string {
			dir := t.TempDir()
			target := filepath.Join(dir, "target.svg")
			if err := os.WriteFile(target, []byte(testLogo), 0600); err != nil {
				t.Fatal(err)
			}
			link := filepath.Join(dir, "link.svg")
			if err := os.Symlink(target, link); err != nil {
				t.Skipf("symlinks unavailable: %v", err)
			}
			return link
		}(), "symlinks are not allowed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			jobID := "bad-input-" + strings.ReplaceAll(tc.name, " ", "-")
			m := NewManager()
			defer m.Close()
			_, err := m.Start(context.Background(), Request{
				Tool:       "expo",
				JobID:      jobID,
				InputPaths: map[string]string{"icon": tc.input},
			})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected error containing %q, got %v", tc.want, err)
			}
			if roots := jobRootsWithPrefix(t, jobID); len(roots) != 0 {
				t.Fatalf("staging left behind: %v", roots)
			}
		})
	}
}

func TestCanceledContext(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	m := NewManager()
	defer m.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err := m.Start(ctx, Request{
		Tool:       "expo",
		JobID:      "cancel-job",
		InputPaths: map[string]string{"icon": input},
	})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected cancellation error, got %v", err)
	}
	if roots := jobRootsWithPrefix(t, "cancel-job"); len(roots) != 0 {
		t.Fatalf("staging left behind: %v", roots)
	}
	if m.Cancel("cancel-job") {
		t.Fatal("Cancel should return false once the job is gone")
	}
}

func TestConcurrentJobsAndDuplicateID(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	m := NewManager()
	defer m.Close()

	type outcome struct {
		result Result
		err    error
	}
	outputs := make(chan outcome, 2)
	for _, jobID := range []string{"concurrent-a", "concurrent-b"} {
		go func() {
			result, err := m.Start(context.Background(), Request{
				Tool:       "brand",
				JobID:      jobID,
				InputPaths: map[string]string{"icon": input},
			})
			outputs <- outcome{result: result, err: err}
		}()
	}
	roots := make(map[string]bool)
	for range 2 {
		out := <-outputs
		if out.err != nil {
			t.Fatalf("concurrent job failed: %v", out.err)
		}
		root, err := m.JobRoot(out.result.JobID)
		if err != nil || roots[root] {
			t.Fatalf("missing or duplicate root for %s: %q, %v", out.result.JobID, root, err)
		}
		roots[root] = true
	}

	_, err := m.Start(context.Background(), Request{
		Tool:       "brand",
		JobID:      "concurrent-a",
		InputPaths: map[string]string{"icon": input},
	})
	if err == nil || !strings.Contains(err.Error(), "already registered") {
		t.Fatalf("expected duplicate id error, got %v", err)
	}
}

func TestCloseRejectsNewWork(t *testing.T) {
	input := writeInput(t, "icon.svg", []byte(testLogo))
	m := NewManager()

	result, err := m.Start(context.Background(), Request{
		Tool:       "brand",
		JobID:      "close-job",
		InputPaths: map[string]string{"icon": input},
	})
	if err != nil {
		t.Fatal(err)
	}
	root, err := m.JobRoot("close-job")
	if err != nil {
		t.Fatal(err)
	}
	m.Close()
	m.Close() // idempotent
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatalf("Close should remove staging: %v", err)
	}
	if _, err := os.Stat(result.Artifacts[0].Path); !os.IsNotExist(err) {
		t.Fatalf("artifacts should be gone after Close: %v", err)
	}
	if _, err := m.Start(context.Background(), Request{Tool: "expo"}); !errors.Is(err, ErrManagerClosed) {
		t.Fatalf("expected ErrManagerClosed, got %v", err)
	}
}
