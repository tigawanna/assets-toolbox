package app

import (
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
	Icon          string `json:"icon"`
	Plate         string `json:"plate,omitempty"`
	CopySvg       bool   `json:"copySvg,omitempty"`
	OgEnabled     bool   `json:"ogEnabled,omitempty"`
	OgTitle       string `json:"ogTitle,omitempty"`
	OgDescription string `json:"ogDescription,omitempty"`
	OgSiteLabel   string `json:"ogSiteLabel,omitempty"`
	// OgImage is the social card PNG (base64) rendered by the webview's OG
	// editor. Required when OgEnabled is set.
	OgImage         string `json:"ogImage,omitempty"`
	OgWidth         int    `json:"ogWidth,omitempty"`
	OgHeight        int    `json:"ogHeight,omitempty"`
	ManifestEnabled bool   `json:"manifestEnabled,omitempty"`
	Name            string `json:"name,omitempty"`
	ShortName       string `json:"shortName,omitempty"`
	ThemeColor      string `json:"themeColor,omitempty"`
	BackgroundColor string `json:"backgroundColor,omitempty"`
	StartUrl        string `json:"startUrl,omitempty"`
	Display         string `json:"display,omitempty"`
	OutDir          string `json:"outDir,omitempty"`
}

func newAssetManager() *assetgen.Manager {
	return assetgen.NewManager()
}

func (a *App) rememberAssetDialogDirectory(key, selectedPath string) {
	if a.directories == nil {
		return
	}
	_ = a.directories.Set(key, filepath.Dir(selectedPath))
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

// GenerateExpoAssets generates the Expo asset set in an isolated job.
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

	outDir := request.OutDir
	if outDir == "" {
		outDir = "out"
	}
	return a.assetManager.Start(a.ctx, assetgen.Request{
		Tool:       "expo",
		InputPaths: inputs,
		Expo: assetgen.ExpoOptions{
			BrandColor:       request.BrandColor,
			SplashBackground: request.SplashBackground,
			ImageWidth:       request.ImageWidth,
			ForegroundSize:   request.ForegroundSize,
			SplashLogoSize:   request.SplashLogoSize,
			NoMonochrome:     request.NoMonochrome,
			WriteConfig:      request.WriteConfig,
		},
		OutDir: outDir,
	})
}

// GenerateBrandAssets generates favicons, the web manifest and the social card
// in an isolated job. The social card is rendered by the webview and passed in
// as OgImage; everything else is produced here.
func (a *App) GenerateBrandAssets(request BrandGenerateRequest) (assetgen.Result, error) {
	defer telemetry.Begin("generate: brand assets")()
	if request.Icon == "" {
		return assetgen.Result{}, errors.New("choose a brand icon")
	}
	selected, err := a.resolveAssetInput(request.Icon)
	if err != nil {
		return assetgen.Result{}, err
	}

	options := assetgen.BrandOptions{Plate: request.Plate, CopySvg: request.CopySvg}
	if request.OgEnabled {
		encoded := strings.TrimSpace(request.OgImage)
		if encoded == "" {
			return assetgen.Result{}, errors.New("design the social card before generating it")
		}
		if comma := strings.IndexByte(encoded, ','); strings.HasPrefix(encoded, "data:") && comma > 0 {
			encoded = encoded[comma+1:]
		}
		image, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil {
			return assetgen.Result{}, fmt.Errorf("social card image: %w", err)
		}
		if len(image) == 0 || len(image) > 16<<20 {
			return assetgen.Result{}, errors.New("the social card image must be between 1 byte and 16 MiB")
		}
		options.OgImage = image
	}
	if request.ManifestEnabled {
		options.Manifest = &assetgen.ManifestOptions{
			Name:            request.Name,
			ShortName:       request.ShortName,
			ThemeColor:      request.ThemeColor,
			BackgroundColor: request.BackgroundColor,
			StartUrl:        request.StartUrl,
			Display:         request.Display,
		}
	}

	outDir := request.OutDir
	if outDir == "" {
		outDir = "out"
	}
	return a.assetManager.Start(a.ctx, assetgen.Request{
		Tool:       "brand",
		InputPaths: map[string]string{"icon": selected},
		Brand:      options,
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

// SaveAssetSet writes every generated file of a job into a folder the user
// picks, as individual files.
func (a *App) SaveAssetSet(jobID string) (string, error) {
	root, err := a.assetManager.JobRoot(jobID)
	if err != nil {
		return "", err
	}
	files, err := assetSetFiles(root)
	if err != nil {
		return "", err
	}
	directory, err := a.app.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{
		Title:                "Save assets to folder",
		Directory:            directories.Existing(a.directories.Get(directories.KeySave)),
		CanChooseDirectories: true,
		CanChooseFiles:       false,
		CanCreateDirectories: true,
	}).PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	if directory == "" {
		return "", nil
	}
	for _, file := range files {
		if _, err := writeProjectExport(directory, file.name, file.contents); err != nil {
			return "", err
		}
	}
	if a.directories != nil {
		_ = a.directories.Set(directories.KeySave, directory)
	}
	return directory, nil
}

type assetSetFile struct {
	name     string
	contents []byte
}

// assetSetFiles collects every generated file of a job, excluding the staged
// inputs. Generators give each file a unique name, so the set is flattened.
func assetSetFiles(root string) ([]assetSetFile, error) {
	var files []assetSetFile
	seen := map[string]bool{}
	err := filepath.WalkDir(root, func(itemPath string, entry os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relative, err := filepath.Rel(root, itemPath)
		if err != nil {
			return err
		}
		if entry.IsDir() {
			if relative == "inputs" {
				return filepath.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		name := entry.Name()
		if seen[name] {
			return fmt.Errorf("two generated files are both named %q", name)
		}
		seen[name] = true
		contents, err := os.ReadFile(itemPath)
		if err != nil {
			return err
		}
		files = append(files, assetSetFile{name: name, contents: contents})
		return nil
	})
	if err != nil {
		return nil, err
	}
	if len(files) == 0 {
		return nil, errors.New("this job has no generated files")
	}
	return files, nil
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

// SaveAssetSetToProject writes every generated file of a job into the current
// project's export folder as individual files, each added to the project
// library. It returns that folder.
func (a *App) SaveAssetSetToProject(jobID, projectID, tool string) (string, error) {
	root, err := a.assetManager.JobRoot(jobID)
	if err != nil {
		return "", err
	}
	files, err := assetSetFiles(root)
	if err != nil {
		return "", err
	}
	directory, err := a.projectExportDir(projectID)
	if err != nil {
		return "", err
	}
	for _, file := range files {
		if _, err := writeProjectExport(directory, file.name, file.contents); err != nil {
			return "", err
		}
		a.registerProjectExport(projectID, file.name, tool, "generated", file.contents)
	}
	return directory, nil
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
