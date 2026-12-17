package app

import (
	"archive/zip"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"mime"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/assetgen"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/directories"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/telemetry"
)

const maxAssetInputBytes = 8 << 20

// AssetInput describes a user-selected source image without exposing a writable path.
type AssetInput struct {
	Handle   string `json:"handle"`
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	MimeType string `json:"mimeType"`
}

// ExpoGenerateRequest holds browser-safe generation options. Inputs are handles
// returned by SelectAssetImage, not filesystem paths.
type ExpoGenerateRequest struct {
	Icon             string `json:"icon"`
	DarkIcon         string `json:"darkIcon,omitempty"`
	TintedIcon       string `json:"tintedIcon,omitempty"`
	BrandColor       string `json:"brandColor,omitempty"`
	SplashBackground string `json:"splashBackground,omitempty"`
	ImageWidth       int    `json:"imageWidth,omitempty"`
	ForegroundSize   int    `json:"foregroundSize,omitempty"`
	SplashLogoSize   int    `json:"splashLogoSize,omitempty"`
	NoMonochrome     bool   `json:"noMonochrome,omitempty"`
	WriteConfig      bool   `json:"writeConfig,omitempty"`
	OutDir           string `json:"outDir,omitempty"`
}

// BrandGenerateRequest holds browser-safe options for the Brand Assets generator.
type BrandGenerateRequest struct {
	Icon              string `json:"icon"`
	Plate             string `json:"plate,omitempty"`
	CopySvg           bool   `json:"copySvg,omitempty"`
	OgEnabled         bool   `json:"ogEnabled,omitempty"`
	OgTitle           string `json:"ogTitle,omitempty"`
	OgDescription     string `json:"ogDescription,omitempty"`
	OgSiteLabel       string `json:"ogSiteLabel,omitempty"`
	OgComponentSource string `json:"ogComponentSource,omitempty"`
	OgExportName      string `json:"ogExportName,omitempty"`
	OgWidth           int    `json:"ogWidth,omitempty"`
	OgHeight          int    `json:"ogHeight,omitempty"`
	ManifestEnabled   bool   `json:"manifestEnabled,omitempty"`
	Name              string `json:"name,omitempty"`
	ShortName         string `json:"shortName,omitempty"`
	ThemeColor        string `json:"themeColor,omitempty"`
	BackgroundColor   string `json:"backgroundColor,omitempty"`
	StartUrl          string `json:"startUrl,omitempty"`
	Display           string `json:"display,omitempty"`
	OutDir            string `json:"outDir,omitempty"`
}

func newAssetManager() *assetgen.Manager {
	return assetgen.NewManager(resolveAssetWorkerPath())
}

func resolveAssetWorkerPath() string {
	if override := os.Getenv("ASSETS_TOOLBOX_WORKER"); override != "" {
		return override
	}
	if cwd, err := os.Getwd(); err == nil {
		directory := cwd
		for range 6 {
			candidate := filepath.Join(directory, "sidecar", "src", "worker.mjs")
			if _, err := os.Stat(candidate); err == nil {
				return candidate
			}
			parent := filepath.Dir(directory)
			if parent == directory {
				break
			}
			directory = parent
		}
	}
	if executable, err := os.Executable(); err == nil {
		directory := filepath.Dir(executable)
		for range 4 {
			candidate := filepath.Join(directory, "sidecar", "src", "worker.mjs")
			if _, err := os.Stat(candidate); err == nil {
				return candidate
			}
			parent := filepath.Dir(directory)
			if parent == directory {
				break
			}
			directory = parent
		}
	}
	return filepath.Join("sidecar", "src", "worker.mjs")
}

func (a *App) rememberAssetDialogDirectory(key, selectedPath string) {
	if a.directories == nil {
		return
	}
	_ = a.directories.Set(key, filepath.Dir(selectedPath))
}

const maxOgComponentBytes = 256 << 10

func writeOgComponentSource(source string) (string, func(), error) {
	if len(source) > maxOgComponentBytes {
		return "", nil, fmt.Errorf("the custom OG template must be under %d KB", maxOgComponentBytes>>10)
	}
	file, err := os.CreateTemp("", "assets-toolbox-og-*.tsx")
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { _ = os.Remove(file.Name()) }
	if _, err := file.WriteString(source); err != nil {
		_ = file.Close()
		cleanup()
		return "", nil, err
	}
	if err := file.Close(); err != nil {
		cleanup()
		return "", nil, err
	}
	return file.Name(), cleanup, nil
}

func newAssetHandle() (string, error) {
	bytes := make([]byte, 12)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}

// iconImageRoles are the roles consumed by the asset generators, which only
// accept SVG or PNG artwork.
func isIconImageRole(role string) bool {
	switch role {
	case "icon", "darkIcon", "tintedIcon":
		return true
	}
	return false
}

// previewableImageExtensions can be shown in the webview and stored in the
// project library. Icon roles are still limited to SVG/PNG.
var previewableImageExtensions = map[string]bool{
	".png": true, ".jpg": true, ".jpeg": true, ".webp": true,
	".svg": true, ".gif": true, ".avif": true, ".ico": true,
}

// SelectAssetImage opens a native file dialog and registers a handle for the
// selected source image. The WebView never chooses an arbitrary filesystem path.
func (a *App) SelectAssetImage(role string) (AssetInput, error) {
	role = strings.TrimSpace(role)
	if role == "" {
		return AssetInput{}, errors.New("an image role is required")
	}
	iconRole := isIconImageRole(role)

	filter := application.FileFilter{
		DisplayName: "Image",
		Pattern:     "*.png;*.jpg;*.jpeg;*.webp;*.svg;*.gif;*.avif;*.ico",
	}
	if iconRole {
		filter = application.FileFilter{DisplayName: "SVG or PNG", Pattern: "*.svg;*.png"}
	}

	selected, err := a.app.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:          "Choose a source image",
		Directory:      directories.Existing(a.directories.Get(directories.KeyOpen)),
		CanChooseFiles: true,
		Filters:        []application.FileFilter{filter},
	}).PromptForSingleSelection()
	if err != nil {
		return AssetInput{}, err
	}
	if selected == "" {
		return AssetInput{}, errors.New("no image selected")
	}

	info, err := os.Lstat(selected)
	if err != nil {
		return AssetInput{}, err
	}
	if !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > maxAssetInputBytes {
		return AssetInput{}, errors.New("the selected image must be a regular file under 8 MiB")
	}
	extension := strings.ToLower(filepath.Ext(selected))
	if iconRole {
		if extension != ".svg" && extension != ".png" {
			return AssetInput{}, errors.New("choose an SVG or PNG image")
		}
	} else if !previewableImageExtensions[extension] {
		return AssetInput{}, errors.New("choose an image file")
	}

	handle, err := newAssetHandle()
	if err != nil {
		return AssetInput{}, err
	}
	a.assetInputsMu.Lock()
	a.assetInputs[handle] = selected
	a.assetInputsMu.Unlock()
	a.rememberAssetDialogDirectory(directories.KeyOpen, selected)

	return AssetInput{
		Handle:   handle,
		Name:     filepath.Base(selected),
		Size:     info.Size(),
		MimeType: mime.TypeByExtension(extension),
	}, nil
}

func (a *App) resolveAssetInput(handle string) (string, error) {
	a.assetInputsMu.Lock()
	defer a.assetInputsMu.Unlock()
	selected, ok := a.assetInputs[handle]
	if !ok {
		return "", errors.New("the selected image is no longer available")
	}
	return selected, nil
}

// GetAssetInputPreview returns a base64 preview for a previously selected source image.
func (a *App) GetAssetInputPreview(handle string) (string, error) {
	selected, err := a.resolveAssetInput(handle)
	if err != nil {
		return "", err
	}
	contents, err := os.ReadFile(selected)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(contents), nil
}

// GenerateExpoAssets runs the canonical Expo generator in an isolated job.
func (a *App) GenerateExpoAssets(request ExpoGenerateRequest) (assetgen.Result, error) {
	defer telemetry.Begin("generate: expo assets")()
	if request.Icon == "" {
		return assetgen.Result{}, errors.New("choose a primary icon")
	}
	inputs := map[string]string{}
	for role, handle := range map[string]string{
		"icon":       request.Icon,
		"darkIcon":   request.DarkIcon,
		"tintedIcon": request.TintedIcon,
	} {
		if handle == "" {
			continue
		}
		selected, err := a.resolveAssetInput(handle)
		if err != nil {
			return assetgen.Result{}, err
		}
		inputs[role] = selected
	}

	options := map[string]any{"writeConfig": request.WriteConfig}
	if request.BrandColor != "" {
		options["brandColor"] = request.BrandColor
	}
	if request.SplashBackground != "" {
		options["splashBackground"] = request.SplashBackground
	}
	if request.ImageWidth > 0 {
		options["imageWidth"] = request.ImageWidth
	}
	if request.ForegroundSize > 0 {
		options["foregroundSize"] = request.ForegroundSize
	}
	if request.SplashLogoSize > 0 {
		options["splashLogoSize"] = request.SplashLogoSize
	}
	if request.NoMonochrome {
		options["noMonochrome"] = true
	}

	outDir := request.OutDir
	if outDir == "" {
		outDir = "out"
	}
	return a.assetManager.Start(a.ctx, assetgen.Request{
		Tool:       "expo",
		InputPaths: inputs,
		Options:    options,
		OutDir:     outDir,
	})
}

// GenerateBrandAssets runs the canonical icon/OG/manifest generators in an isolated job.
func (a *App) GenerateBrandAssets(request BrandGenerateRequest) (assetgen.Result, error) {
	defer telemetry.Begin("generate: brand assets")()
	if request.Icon == "" {
		return assetgen.Result{}, errors.New("choose a brand icon")
	}
	selected, err := a.resolveAssetInput(request.Icon)
	if err != nil {
		return assetgen.Result{}, err
	}

	inputPaths := map[string]string{"icon": selected}
	if request.OgEnabled && strings.TrimSpace(request.OgComponentSource) != "" {
		componentPath, cleanup, err := writeOgComponentSource(request.OgComponentSource)
		if err != nil {
			return assetgen.Result{}, err
		}
		defer cleanup()
		inputPaths["ogComponent"] = componentPath
	}

	options := map[string]any{
		"copySvg":  request.CopySvg,
		"og":       map[string]any{"enabled": request.OgEnabled},
		"manifest": map[string]any{"enabled": request.ManifestEnabled},
	}
	if request.Plate != "" {
		options["plate"] = request.Plate
	}
	if request.OgEnabled {
		if request.OgTitle == "" {
			return assetgen.Result{}, errors.New("add a title for the social card")
		}
		og := options["og"].(map[string]any)
		og["title"] = request.OgTitle
		if request.OgDescription != "" {
			og["description"] = request.OgDescription
		}
		if request.OgSiteLabel != "" {
			og["siteLabel"] = request.OgSiteLabel
		}
		if request.OgExportName != "" {
			og["exportName"] = request.OgExportName
		}
		if request.OgWidth > 0 {
			og["width"] = request.OgWidth
		}
		if request.OgHeight > 0 {
			og["height"] = request.OgHeight
		}
	}
	if request.ManifestEnabled {
		manifest := options["manifest"].(map[string]any)
		if request.Name != "" {
			manifest["name"] = request.Name
		}
		if request.ShortName != "" {
			manifest["shortName"] = request.ShortName
		}
		if request.ThemeColor != "" {
			manifest["themeColor"] = request.ThemeColor
		}
		if request.BackgroundColor != "" {
			manifest["backgroundColor"] = request.BackgroundColor
		}
		if request.StartUrl != "" {
			manifest["startUrl"] = request.StartUrl
		}
		if request.Display != "" {
			manifest["display"] = request.Display
		}
	}

	outDir := request.OutDir
	if outDir == "" {
		outDir = "out"
	}
	return a.assetManager.Start(a.ctx, assetgen.Request{
		Tool:       "brand",
		InputPaths: inputPaths,
		Options:    options,
		OutDir:     outDir,
	})
}

// GetAssetArtifact returns a base64 preview for one generated file.
func (a *App) GetAssetArtifact(jobID, name string) (string, error) {
	filePath, err := a.assetManager.ArtifactPath(jobID, name)
	if err != nil {
		return "", err
	}
	contents, err := os.ReadFile(filePath)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(contents), nil
}

// ReplaceAssetArtifact overwrites a validated generated artifact with a
// user-designed PNG before it is previewed or saved.
func (a *App) ReplaceAssetArtifact(jobID, name, base64Data string) error {
	filePath, err := a.assetManager.ArtifactPath(jobID, name)
	if err != nil {
		return err
	}
	contents, err := base64.StdEncoding.DecodeString(base64Data)
	if err != nil {
		return err
	}
	if len(contents) == 0 || len(contents) > 16<<20 {
		return errors.New("the replacement image must be between 1 byte and 16 MiB")
	}
	return os.WriteFile(filePath, contents, 0o644)
}

// SaveAssetArtifact writes one artifact to a user-chosen destination.
func (a *App) SaveAssetArtifact(jobID, name string) (string, error) {
	filePath, err := a.assetManager.ArtifactPath(jobID, name)
	if err != nil {
		return "", err
	}
	destination, err := a.app.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:     "Save asset",
		Directory: directories.Existing(a.directories.Get(directories.KeySave)),
		Filename:  name,
	}).PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	if destination == "" {
		return "", nil
	}
	contents, err := os.ReadFile(filePath)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(destination, contents, 0o644); err != nil {
		return "", err
	}
	a.rememberAssetDialogDirectory(directories.KeySave, destination)
	return destination, nil
}

// SaveAssetSet writes every generated artifact into one ZIP archive.
func (a *App) SaveAssetSet(jobID, suggestedName string) (string, error) {
	root, err := a.assetManager.JobRoot(jobID)
	if err != nil {
		return "", err
	}
	if suggestedName == "" {
		suggestedName = "expo-assets.zip"
	}
	destination, err := a.app.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		Title:     "Save asset set",
		Directory: directories.Existing(a.directories.Get(directories.KeySave)),
		Filename:  suggestedName,
		Filters: []application.FileFilter{
			{DisplayName: "ZIP archive", Pattern: "*.zip"},
		},
	}).PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	if destination == "" {
		return "", nil
	}

	if err := writeAssetSetZip(root, destination); err != nil {
		return "", err
	}
	a.rememberAssetDialogDirectory(directories.KeySave, destination)
	return destination, nil
}

// writeAssetSetZip packs all generated files of a job, excluding the staged
// inputs, into one archive at destination.
func writeAssetSetZip(root, destination string) error {
	file, err := os.Create(destination)
	if err != nil {
		return err
	}
	archive := zip.NewWriter(file)
	err = filepath.WalkDir(root, func(itemPath string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		relative, err := filepath.Rel(root, itemPath)
		if err != nil {
			return err
		}
		if strings.HasPrefix(relative, "inputs"+string(filepath.Separator)) {
			return nil
		}
		writer, err := archive.Create(filepath.ToSlash(relative))
		if err != nil {
			return err
		}
		contents, err := os.ReadFile(itemPath)
		if err != nil {
			return err
		}
		_, err = writer.Write(contents)
		return err
	})
	if err == nil {
		err = archive.Close()
	}
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	return err
}

// SaveAssetArtifactToProject writes one generated file into the current
// project's folder instead of opening a native save dialog.
func (a *App) SaveAssetArtifactToProject(jobID, projectID, tool, name string) (string, error) {
	filePath, err := a.assetManager.ArtifactPath(jobID, name)
	if err != nil {
		return "", err
	}
	filename, err := safeExportName(name)
	if err != nil {
		return "", err
	}
	contents, err := os.ReadFile(filePath)
	if err != nil {
		return "", err
	}
	directory, err := a.projectExportDir(projectID)
	if err != nil {
		return "", err
	}
	destination, err := writeProjectExport(directory, filename, contents)
	if err != nil {
		return "", err
	}
	a.registerProjectExport(projectID, filename, tool, "generated", contents)
	return destination, nil
}

// SaveAssetSetToProject writes the generated set as a ZIP into the current
// project's folder instead of opening a native save dialog.
func (a *App) SaveAssetSetToProject(jobID, projectID, tool, suggestedName string) (string, error) {
	root, err := a.assetManager.JobRoot(jobID)
	if err != nil {
		return "", err
	}
	filename, err := safeExportName(suggestedName)
	if err != nil {
		return "", err
	}
	if !strings.HasSuffix(strings.ToLower(filename), ".zip") {
		filename += ".zip"
	}
	directory, err := a.projectExportDir(projectID)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(directory, 0o755); err != nil {
		return "", err
	}
	destination := filepath.Join(directory, filename)
	if err := writeAssetSetZip(root, destination); err != nil {
		return "", err
	}
	contents, err := os.ReadFile(destination)
	if err != nil {
		return "", err
	}
	a.registerProjectExport(projectID, filename, tool, "export", contents)
	return destination, nil
}

// CopyAssetText copies a generated config or prompt to the native clipboard.
func (a *App) CopyAssetText(jobID, name string) error {
	if name == "__agentPrompt__" {
		return errors.New("agent prompt is returned with the generation result")
	}
	filePath, err := a.assetManager.ArtifactPath(jobID, name)
	if err != nil {
		return err
	}
	contents, err := os.ReadFile(filePath)
	if err != nil {
		return err
	}
	if !a.app.Clipboard.SetText(string(contents)) {
		return errors.New("clipboard unavailable")
	}
	return nil
}

func (a *App) CancelAssetGeneration(jobID string) bool {
	return a.assetManager.Cancel(jobID)
}

func (a *App) DiscardAssetJob(jobID string) {
	a.assetManager.Discard(jobID)
}
