package app

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/assetgen"
)

// The generators below read the page's saved settings first, so an agent only
// sends what it wants to change, and write their results back in the shape the
// page lists them.

// mcpForm resolves one setting: what the agent sent, else what the page saved.
type mcpForm struct{ args, saved map[string]any }

func (f mcpForm) value(key string) any {
	if value, given := f.args[key]; given {
		return value
	}
	return f.saved[key]
}

func (f mcpForm) text(key string) string {
	value, _ := f.value(key).(string)
	return value
}

func (f mcpForm) flag(key string) bool {
	value, _ := f.value(key).(bool)
	return value
}

// flagOr is flag for settings the page switches on by itself.
func (f mcpForm) flagOr(key string, fallback bool) bool {
	if value, set := f.value(key).(bool); set {
		return value
	}
	return fallback
}

func (f mcpForm) number(key string) int {
	value, _ := f.value(key).(float64)
	return int(value)
}

// savedForm flattens documents written by older versions, which kept the
// settings under "form".
func savedForm(data map[string]any) map[string]any {
	form := map[string]any{}
	if nested, ok := data["form"].(map[string]any); ok {
		for key, value := range nested {
			form[key] = value
		}
	}
	for key, value := range data {
		form[key] = value
	}
	return form
}

// saveGenerated records settings and files in the tool's document.
func (a *App) saveGenerated(projectID, tool string, settings map[string]any, merge func(data map[string]any)) (map[string]any, error) {
	return a.changeDocument(projectID, tool, func(data map[string]any) error {
		for key, value := range savedForm(data) {
			data[key] = value
		}
		delete(data, "form")
		for key, value := range settings {
			data[key] = value
		}
		merge(data)
		return nil
	})
}

func brandFileGroup(name string) string {
	switch {
	case strings.HasSuffix(strings.ToLower(name), ".webmanifest"):
		return "manifest"
	case strings.EqualFold(name, "og.png"):
		return "og"
	default:
		return "icons"
	}
}

// mergeBrandFiles replaces the regenerated groups and keeps the other files.
func mergeBrandFiles(kept any, fresh []mcpStoredFile) []any {
	groups := map[string]bool{}
	for _, file := range fresh {
		groups[file.Group] = true
	}
	files := []any{}
	list, _ := kept.([]any)
	for _, item := range list {
		if file, ok := item.(map[string]any); ok && !groups[optString(file, "group")] {
			files = append(files, file)
		}
	}
	for _, file := range fresh {
		files = append(files, file)
	}
	return files
}

func (a *App) generatorTools() []mcpToolEntry {
	return []mcpToolEntry{
		{
			ID: "expo.generate", Summary: "Generate an Expo asset set from project assets. Settings you leave out use the ones saved on the Expo Assets page.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "iconAssetId": strProp(), "darkIconAssetId": strProp(),
				"tintedIconAssetId": strProp(), "brandColor": strProp(), "splashBackground": strProp(),
				"imageWidth": intProp(), "foregroundSize": intProp(), "splashLogoSize": intProp(),
				"noMonochrome": boolProp(), "writeConfig": boolProp(), "outDir": strProp(),
			}, "projectId"),
			Run: a.generateExpoForAgent,
		},
		{
			ID: "brand.generate", Summary: "Generate a brand asset set from a project asset. Settings you leave out use the ones saved on the Brand Assets page; the social card comes from og.put.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "assetId": strProp(), "plate": strProp(), "copySvg": boolProp(),
				"ogEnabled": boolProp(), "ogTitle": strProp(), "ogDescription": strProp(), "ogSiteLabel": strProp(),
				"manifestEnabled": boolProp(), "name": strProp(), "shortName": strProp(), "themeColor": strProp(),
				"backgroundColor": strProp(), "startUrl": strProp(), "display": strProp(), "outDir": strProp(),
			}, "projectId"),
			Run: a.generateBrandForAgent,
		},
	}
}

func (a *App) generateExpoForAgent(args map[string]any) (any, error) {
	projectID, err := mcpString(args, "projectId")
	if err != nil {
		return nil, err
	}
	data, _, err := a.readDocument(projectID, "expo")
	if err != nil {
		return nil, err
	}
	form := mcpForm{args: args, saved: savedForm(data)}
	savedSources, _ := form.saved["sourceAssetIds"].(map[string]any)
	source := func(argument, role string) string {
		if value, given := args[argument]; given {
			id, _ := value.(string)
			return id
		}
		return optString(savedSources, role)
	}
	iconID := source("iconAssetId", "icon")
	if iconID == "" {
		return nil, errors.New("iconAssetId is required: no logo has been chosen on the Expo Assets page yet")
	}
	darkID, tintedID := source("darkIconAssetId", "darkIcon"), source("tintedIconAssetId", "tintedIcon")
	icon, err := a.stageMCPAsset(projectID, iconID, "icon")
	if err != nil {
		return nil, err
	}
	request := ExpoGenerateRequest{
		Icon: icon.Handle, BrandColor: form.text("brandColor"), SplashBackground: form.text("splashBackground"),
		ImageWidth: form.number("imageWidth"), ForegroundSize: form.number("foregroundSize"),
		SplashLogoSize: form.number("splashLogoSize"), NoMonochrome: form.flag("noMonochrome"),
		WriteConfig: form.flagOr("writeConfig", true), OutDir: form.text("outDir"),
	}
	if darkID != "" {
		input, err := a.stageMCPAsset(projectID, darkID, "darkIcon")
		if err != nil {
			return nil, err
		}
		request.DarkIcon = input.Handle
	}
	if tintedID != "" {
		input, err := a.stageMCPAsset(projectID, tintedID, "tintedIcon")
		if err != nil {
			return nil, err
		}
		request.TintedIcon = input.Handle
	}
	a.showPageBeforeEdit(projectID, "expo")
	result, err := a.GenerateExpoAssets(request)
	if err != nil {
		return nil, err
	}
	files, err := a.commitMCPArtifacts(projectID, result.JobID, "expo", iconID, result.Artifacts)
	if err != nil {
		return nil, err
	}
	if result.ConfigPath != "" {
		// Not one of the job's artifacts, but part of the set the page shows.
		config, err := json.MarshalIndent(result.Config, "", "  ")
		if err != nil {
			return nil, err
		}
		file, err := a.storeGeneratedFile(projectID, "expo", iconID, assetgen.Artifact{
			Name: "expo-assets.config.json", Bytes: int64(len(config)),
		}, base64.StdEncoding.EncodeToString(config))
		if err != nil {
			return nil, err
		}
		files = append(files, file)
	}
	settings := changedSettings(args, "brandColor", "splashBackground", "imageWidth", "foregroundSize",
		"splashLogoSize", "noMonochrome", "writeConfig", "outDir")
	document, err := a.saveGenerated(projectID, "expo", settings, func(data map[string]any) {
		data["sourceAssetIds"] = map[string]any{"icon": iconID, "darkIcon": darkID, "tintedIcon": tintedID}
		data["generated"] = files
		data["agentPrompt"] = result.AgentPrompt
		data["outputAssetIds"] = storedFileIDs(files)
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"result": result, "document": document}, nil
}

func (a *App) generateBrandForAgent(args map[string]any) (any, error) {
	projectID, err := mcpString(args, "projectId")
	if err != nil {
		return nil, err
	}
	data, _, err := a.readDocument(projectID, "brand")
	if err != nil {
		return nil, err
	}
	form := mcpForm{args: args, saved: savedForm(data)}
	assetID := form.text("assetId")
	if assetID == "" {
		assetID = form.text("sourceAssetId")
	}
	if assetID == "" {
		return nil, errors.New("assetId is required: no logo has been chosen on the Brand Assets page yet")
	}
	icon, err := a.stageMCPAsset(projectID, assetID, "icon")
	if err != nil {
		return nil, err
	}
	request := BrandGenerateRequest{
		Icon: icon.Handle, Plate: form.text("plate"), CopySvg: form.flag("copySvg"),
		OgTitle: form.text("ogTitle"), OgDescription: form.text("ogDescription"),
		OgSiteLabel: form.text("ogSiteLabel"), OgWidth: form.number("ogWidth"), OgHeight: form.number("ogHeight"),
		Name: form.text("name"), ShortName: form.text("shortName"),
		ManifestEnabled: form.flagOr("manifestEnabled", form.text("name") != ""), ThemeColor: form.text("themeColor"),
		BackgroundColor: form.text("backgroundColor"), StartUrl: form.text("startUrl"),
		Display: form.text("display"), OutDir: form.text("outDir"),
	}
	_, ogAsked := args["ogEnabled"]
	request.OgEnabled = optBool(args, "ogEnabled")
	if !ogAsked {
		// A card is included when there is one, or when the agent named its text.
		request.OgEnabled = optString(args, "ogTitle") != "" ||
			(form.flagOr("ogEnabled", true) && savedOGLayers(data) != nil)
	}
	if request.OgEnabled {
		request.OgImage = a.newOGImage(projectID)
		if request.OgImage == "" {
			return nil, errors.New("this project has no saved social card. Design one with og.put while Assets Toolbox " +
				"is open (the window saves the PNG), or call brand.generate with ogEnabled false")
		}
	}
	a.showPageBeforeEdit(projectID, "brand")
	result, err := a.GenerateBrandAssets(request)
	if err != nil {
		return nil, err
	}
	files, err := a.commitMCPArtifacts(projectID, result.JobID, "brand", assetID, result.Artifacts)
	if err != nil {
		return nil, err
	}
	for index := range files {
		files[index].Group = brandFileGroup(files[index].Name)
	}
	settings := changedSettings(args, "plate", "copySvg", "ogEnabled", "ogTitle", "ogDescription", "ogSiteLabel",
		"manifestEnabled", "name", "shortName", "themeColor", "backgroundColor", "startUrl", "display", "outDir")
	document, err := a.saveGenerated(projectID, "brand", settings, func(data map[string]any) {
		data["sourceAssetId"] = assetID
		data["generated"] = mergeBrandFiles(data["generated"], files)
		data["outputAssetIds"] = storedFileIDs(files)
		data["initialized"] = true
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"result": result, "document": document}, nil
}

func changedSettings(args map[string]any, keys ...string) map[string]any {
	changed := map[string]any{}
	for _, key := range keys {
		if value, given := args[key]; given {
			changed[key] = value
		}
	}
	return changed
}
