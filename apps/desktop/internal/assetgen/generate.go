package assetgen

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"os"
	"path"
	"path/filepath"
	"strings"
)

const (
	maxDimension   = 4096
	minOgDimension = 64
	expoIconSize   = 1024
)

// AdaptiveSafeSize is the default longest side of the adaptive foreground art
// on the 1024px layer: the largest square whose corners stay inside Android's
// 66dp safe-zone circle on the 108dp layer (1024 × 66/108 ÷ √2 ≈ 432).
const AdaptiveSafeSize = 432

// ExpoOptions mirrors the options of @tigawanna/expo-assets. Zero values take
// the package defaults.
type ExpoOptions struct {
	BrandColor       string `json:"brandColor,omitempty"`
	SplashBackground string `json:"splashBackground,omitempty"`
	ImageWidth       int    `json:"imageWidth,omitempty"`
	ForegroundSize   int    `json:"foregroundSize,omitempty"`
	SplashLogoSize   int    `json:"splashLogoSize,omitempty"`
	NoMonochrome     bool   `json:"noMonochrome,omitempty"`
	WriteConfig      bool   `json:"writeConfig,omitempty"`
}

var expoDefaults = ExpoOptions{
	BrandColor:       "#0f100f",
	SplashBackground: "#ffffff",
	ImageWidth:       200,
	ForegroundSize:   AdaptiveSafeSize,
	SplashLogoSize:   620,
}

// BrandOptions mirrors @tigawanna/brand-assets. The social card is designed and
// rendered in the webview; OgImage carries that finished PNG.
type BrandOptions struct {
	Plate    string           `json:"plate,omitempty"`
	CopySvg  bool             `json:"copySvg,omitempty"`
	OgImage  []byte           `json:"-"`
	Manifest *ManifestOptions `json:"manifest,omitempty"`
}

// ManifestOptions are the site.webmanifest fields.
type ManifestOptions struct {
	Name            string `json:"name,omitempty"`
	ShortName       string `json:"shortName,omitempty"`
	ThemeColor      string `json:"themeColor,omitempty"`
	BackgroundColor string `json:"backgroundColor,omitempty"`
	StartUrl        string `json:"startUrl,omitempty"`
	Display         string `json:"display,omitempty"`
}

var manifestDisplays = map[string]bool{"standalone": true, "fullscreen": true, "minimal-ui": true, "browser": true}

// imageWithBounds is any rendered image.
type imageWithBounds = image.Image

// generated is the outcome of one generator run, with paths relative to the
// job root.
type generated struct {
	artifacts   []Artifact
	config      map[string]any
	configPath  string
	agentPrompt string
}

// writer writes files under root/outDir and records them as artifacts.
type writer struct {
	root      string
	outDir    string
	artifacts []Artifact
}

func (w *writer) write(name string, data []byte, width, height int) (string, error) {
	if !safeArtifactNameRE.MatchString(name) {
		return "", fmt.Errorf("invalid artifact name %q", name)
	}
	if int64(len(data)) > maxArtifactBytes {
		return "", fmt.Errorf("artifact %q exceeds %d MiB", name, maxArtifactBytes>>20)
	}
	relative := filepath.Join(w.outDir, name)
	if err := os.WriteFile(filepath.Join(w.root, relative), data, 0600); err != nil {
		return "", err
	}
	w.artifacts = append(w.artifacts, Artifact{
		Name:   name,
		Path:   filepath.Join(w.root, relative),
		Bytes:  int64(len(data)),
		Width:  width,
		Height: height,
	})
	return relative, nil
}

// projectPath renders "./<outDir>/<name>" the way the Node packages did, for
// config snippets and prompts that are pasted into the user's project.
func projectPath(outDir, name string) string {
	dir := strings.Trim(filepath.ToSlash(outDir), "/")
	if dir == "" || dir == "." {
		return "./" + name
	}
	return "./" + path.Join(dir, name)
}

func marshalJSON(value any) ([]byte, error) {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func checkDimension(label string, value, minimum int) error {
	if value < minimum || value > maxDimension {
		return fmt.Errorf("%s must be an integer between %d and %d", label, minimum, maxDimension)
	}
	return nil
}

func (o ExpoOptions) withDefaults() (ExpoOptions, error) {
	if o.BrandColor == "" {
		o.BrandColor = expoDefaults.BrandColor
	}
	if o.SplashBackground == "" {
		o.SplashBackground = expoDefaults.SplashBackground
	}
	if o.ImageWidth == 0 {
		o.ImageWidth = expoDefaults.ImageWidth
	}
	if o.ForegroundSize == 0 {
		o.ForegroundSize = expoDefaults.ForegroundSize
	}
	if o.SplashLogoSize == 0 {
		o.SplashLogoSize = expoDefaults.SplashLogoSize
	}
	o.BrandColor = strings.TrimSpace(o.BrandColor)
	o.SplashBackground = strings.TrimSpace(o.SplashBackground)
	for label, value := range map[string]string{"brandColor": o.BrandColor, "splashBackground": o.SplashBackground} {
		if _, err := parseHexColor(value); err != nil {
			return o, fmt.Errorf("%s must be a 3- or 6-digit hex color", label)
		}
	}
	if err := checkDimension("imageWidth", o.ImageWidth, 1); err != nil {
		return o, err
	}
	if err := checkDimension("foregroundSize", o.ForegroundSize, 1); err != nil {
		return o, err
	}
	if err := checkDimension("splashLogoSize", o.SplashLogoSize, 1); err != nil {
		return o, err
	}
	if o.ForegroundSize > expoIconSize || o.SplashLogoSize > expoIconSize {
		return o, fmt.Errorf("logo sizes must not exceed the %dpx icon", expoIconSize)
	}
	return o, nil
}

type expoConfig struct {
	Expo struct {
		Icon    string `json:"icon"`
		Android struct {
			AdaptiveIcon struct {
				ForegroundImage string `json:"foregroundImage"`
				BackgroundImage string `json:"backgroundImage"`
				MonochromeImage string `json:"monochromeImage"`
			} `json:"adaptiveIcon"`
		} `json:"android"`
		Web struct {
			Favicon string `json:"favicon"`
		} `json:"web"`
		Plugins []any `json:"plugins"`
	} `json:"expo"`
}

type splashPlugin struct {
	Image           string `json:"image"`
	BackgroundColor string `json:"backgroundColor"`
	ImageWidth      int    `json:"imageWidth"`
}

// generateExpo ports @tigawanna/expo-assets' generateExpoAssets.
func generateExpo(ctx context.Context, root, outDir string, inputs map[string]string, raw ExpoOptions) (generated, error) {
	options, err := raw.withDefaults()
	if err != nil {
		return generated{}, err
	}
	brand, _ := parseHexColor(options.BrandColor)
	transparent := color.RGBA{}

	iconPath, ok := inputs["icon"]
	if !ok {
		return generated{}, errors.New("an icon input is required")
	}
	icon, err := loadLogo(filepath.Join(root, iconPath))
	if err != nil {
		return generated{}, err
	}
	var dark, tinted *logo
	if p, ok := inputs["darkIcon"]; ok {
		if dark, err = loadLogo(filepath.Join(root, p)); err != nil {
			return generated{}, err
		}
	}
	if p, ok := inputs["tintedIcon"]; ok {
		if tinted, err = loadLogo(filepath.Join(root, p)); err != nil {
			return generated{}, err
		}
	}

	out := &writer{root: root, outDir: outDir}
	emit := func(name string, render func() (imageWithBounds, error)) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		img, err := render()
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		data, err := encodePNG(img)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		b := img.Bounds()
		_, err = out.write(name, data, b.Dx(), b.Dy())
		return err
	}
	const iconLogoSize = 696 // Math.round(1024 * 0.68), as in expo-assets
	const playIconSize, playIconLogoSize = 512, 348

	steps := []struct {
		name   string
		skip   bool
		render func() (imageWithBounds, error)
	}{
		// App icon: opaque brand background, logo centred. iOS masks the corners.
		{"icon.png", false, func() (imageWithBounds, error) {
			return icon.plate(ctx, expoIconSize, iconLogoSize, brand)
		}},
		// Google Play listing icon: the same picture at the only size Play
		// Console takes. Play rounds the corners itself.
		{"play-store-icon.png", false, func() (imageWithBounds, error) {
			return icon.plate(ctx, playIconSize, playIconLogoSize, brand)
		}},
		// Android adaptive layers. The launcher shows only the middle 72 of the
		// layer's 108dp and masks that to a circle or squircle, so the visible
		// art (margins trimmed) is sized here, not the source's canvas.
		{"adaptive-icon.png", false, func() (imageWithBounds, error) {
			return icon.plateMark(ctx, expoIconSize, options.ForegroundSize, transparent, true)
		}},
		{"android-icon-background.png", false, func() (imageWithBounds, error) {
			return solid(expoIconSize, brand), nil
		}},
		{"android-icon-monochrome.png", options.NoMonochrome, func() (imageWithBounds, error) {
			return icon.silhouette(ctx, expoIconSize, options.ForegroundSize, true)
		}},
		// Splash icon: transparent, imageWidth in the config sets its on-screen size.
		{"splash-icon.png", false, func() (imageWithBounds, error) {
			return icon.plate(ctx, expoIconSize, options.SplashLogoSize, transparent)
		}},
		{"splash-icon-dark.png", dark == nil, func() (imageWithBounds, error) {
			return dark.plate(ctx, expoIconSize, options.SplashLogoSize, transparent)
		}},
		// Web favicon and the small white Android notification icon.
		{"favicon.png", false, func() (imageWithBounds, error) {
			return icon.plate(ctx, 48, 40, brand)
		}},
		{"notification-icon.png", false, func() (imageWithBounds, error) {
			return icon.silhouette(ctx, 96, 72, false)
		}},
		{"ios-tinted.png", tinted == nil, func() (imageWithBounds, error) {
			return tinted.plate(ctx, expoIconSize, iconLogoSize, brand)
		}},
	}
	for _, step := range steps {
		if step.skip {
			continue
		}
		if err := emit(step.name, step.render); err != nil {
			return generated{}, err
		}
	}

	var config expoConfig
	config.Expo.Icon = projectPath(outDir, "icon.png")
	config.Expo.Android.AdaptiveIcon.ForegroundImage = projectPath(outDir, "adaptive-icon.png")
	config.Expo.Android.AdaptiveIcon.BackgroundImage = projectPath(outDir, "android-icon-background.png")
	config.Expo.Android.AdaptiveIcon.MonochromeImage = projectPath(outDir, "android-icon-monochrome.png")
	config.Expo.Web.Favicon = projectPath(outDir, "favicon.png")
	config.Expo.Plugins = []any{[]any{"expo-splash-screen", splashPlugin{
		Image:           projectPath(outDir, "splash-icon.png"),
		BackgroundColor: options.SplashBackground,
		ImageWidth:      options.ImageWidth,
	}}}
	configJSON, err := marshalJSON(config)
	if err != nil {
		return generated{}, err
	}
	var configMap map[string]any
	if err := json.Unmarshal(configJSON, &configMap); err != nil {
		return generated{}, err
	}

	const configName = "expo-assets.config.json"
	result := generated{
		config: configMap,
		agentPrompt: "Merge the fragment in " + projectPath(outDir, configName) + " into app.json: " +
			"set expo.icon, expo.android.adaptiveIcon.*, expo.web.favicon, " +
			"and add the expo-splash-screen plugin with the generated splash icon, " +
			"backgroundColor and imageWidth. Do not overwrite unrelated app.json keys.",
	}
	if options.WriteConfig {
		relative := filepath.Join(outDir, configName)
		if err := os.WriteFile(filepath.Join(root, relative), configJSON, 0600); err != nil {
			return generated{}, err
		}
		result.configPath = relative
	}
	result.artifacts = out.artifacts
	return result, nil
}

// Favicon set, matching @tigawanna/brand-assets' defaultIconSizes.
var (
	icoSizes         = []int{16, 32, 48}
	transparentIcons = []struct {
		name string
		size int
	}{{"favicon-32x32.png", 32}, {"favicon-96x96.png", 96}}
	platedIcons = []struct {
		name          string
		size, padding int
	}{
		{"apple-touch-icon.png", 180, 18},
		{"web-app-manifest-192x192.png", 192, 22},
		{"web-app-manifest-512x512.png", 512, 58},
	}
)

// generateBrand ports @tigawanna/brand-assets' generateBrandAssets. The OG
// image arrives pre-rendered from the webview.
func generateBrand(ctx context.Context, root, outDir string, inputs map[string]string, options BrandOptions) (generated, error) {
	plateHex := options.Plate
	if plateHex == "" {
		plateHex = "#0f100f"
	}
	plate, err := parseHexColor(plateHex)
	if err != nil {
		return generated{}, errors.New("plate must be a 3- or 6-digit hex color")
	}
	var ogWidth, ogHeight int
	if options.OgImage != nil {
		if ogWidth, ogHeight, err = pngSize(options.OgImage); err != nil {
			return generated{}, fmt.Errorf("social card: %w", err)
		}
		if checkDimension("social card width", ogWidth, minOgDimension) != nil ||
			checkDimension("social card height", ogHeight, minOgDimension) != nil {
			return generated{}, fmt.Errorf("social card must be between %d and %d pixels per side", minOgDimension, maxDimension)
		}
	}
	if m := options.Manifest; m != nil && m.Display != "" && !manifestDisplays[m.Display] {
		return generated{}, errors.New("manifest display must be one of standalone, fullscreen, minimal-ui, browser")
	}

	iconPath, ok := inputs["icon"]
	if !ok {
		return generated{}, errors.New("an icon input is required")
	}
	icon, err := loadLogo(filepath.Join(root, iconPath))
	if err != nil {
		return generated{}, err
	}
	out := &writer{root: root, outDir: outDir}
	writeImage := func(name string, img imageWithBounds) error {
		data, err := encodePNG(img)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		b := img.Bounds()
		_, err = out.write(name, data, b.Dx(), b.Dy())
		return err
	}

	for _, entry := range transparentIcons {
		img, err := icon.contain(ctx, entry.size)
		if err != nil {
			return generated{}, fmt.Errorf("%s: %w", entry.name, err)
		}
		if err := writeImage(entry.name, img); err != nil {
			return generated{}, err
		}
	}
	for _, entry := range platedIcons {
		img, err := icon.plate(ctx, entry.size, entry.size-entry.padding*2, plate)
		if err != nil {
			return generated{}, fmt.Errorf("%s: %w", entry.name, err)
		}
		if err := writeImage(entry.name, img); err != nil {
			return generated{}, err
		}
	}
	icoImages := make([][]byte, 0, len(icoSizes))
	for _, size := range icoSizes {
		img, err := icon.contain(ctx, size)
		if err != nil {
			return generated{}, fmt.Errorf("favicon.ico: %w", err)
		}
		data, err := encodePNG(img)
		if err != nil {
			return generated{}, err
		}
		icoImages = append(icoImages, data)
	}
	ico, err := encodeICO(icoImages, icoSizes)
	if err != nil {
		return generated{}, err
	}
	largest := icoSizes[len(icoSizes)-1]
	if _, err := out.write("favicon.ico", ico, largest, largest); err != nil {
		return generated{}, err
	}
	if options.CopySvg && icon.svg != nil {
		if _, err := out.write("favicon.svg", icon.svg, 0, 0); err != nil {
			return generated{}, err
		}
	}
	if options.OgImage != nil {
		if _, err := out.write("og.png", options.OgImage, ogWidth, ogHeight); err != nil {
			return generated{}, err
		}
	}

	result := generated{}
	if m := options.Manifest; m != nil {
		manifestJSON, manifestMap, err := buildManifest(*m)
		if err != nil {
			return generated{}, err
		}
		relative, err := out.write("site.webmanifest", manifestJSON, 0, 0)
		if err != nil {
			return generated{}, err
		}
		result.config = manifestMap
		result.configPath = relative
	}
	result.artifacts = out.artifacts
	result.agentPrompt = brandAgentPrompt(outDir, options.Manifest != nil)
	return result, nil
}

func buildManifest(options ManifestOptions) ([]byte, map[string]any, error) {
	name := options.Name
	if name == "" {
		name = "App"
	}
	theme := options.ThemeColor
	if theme == "" {
		theme = "#0f100f"
	}
	shortName, startURL, display, background := options.ShortName, options.StartUrl, options.Display, options.BackgroundColor
	if shortName == "" {
		shortName = name
	}
	if startURL == "" {
		startURL = "/"
	}
	if display == "" {
		display = "standalone"
	}
	if background == "" {
		background = theme
	}
	type manifestIcon struct {
		Src     string `json:"src"`
		Sizes   string `json:"sizes"`
		Type    string `json:"type"`
		Purpose string `json:"purpose"`
	}
	manifest := struct {
		Name            string         `json:"name"`
		ShortName       string         `json:"short_name"`
		StartURL        string         `json:"start_url"`
		Display         string         `json:"display"`
		BackgroundColor string         `json:"background_color"`
		ThemeColor      string         `json:"theme_color"`
		Icons           []manifestIcon `json:"icons"`
	}{
		Name: name, ShortName: shortName, StartURL: startURL, Display: display,
		BackgroundColor: background, ThemeColor: theme,
		Icons: []manifestIcon{
			{"web-app-manifest-192x192.png", "192x192", "image/png", "maskable"},
			{"web-app-manifest-512x512.png", "512x512", "image/png", "maskable"},
		},
	}
	data, err := marshalJSON(manifest)
	if err != nil {
		return nil, nil, err
	}
	var asMap map[string]any
	if err := json.Unmarshal(data, &asMap); err != nil {
		return nil, nil, err
	}
	return data, asMap, nil
}

func brandAgentPrompt(outDir string, hasManifest bool) string {
	prefix := strings.TrimSuffix(projectPath(outDir, "x"), "/x")
	links := []string{
		`<link rel="icon" href="` + prefix + `/favicon.ico">`,
		`<link rel="apple-touch-icon" href="` + prefix + `/apple-touch-icon.png">`,
	}
	if hasManifest {
		links = append(links, `<link rel="manifest" href="`+prefix+`/site.webmanifest">`)
	}
	return "Copy the generated files from " + prefix + " into your project's public directory, " +
		"then add " + strings.Join(links, " and ") + " to your HTML <head>."
}
