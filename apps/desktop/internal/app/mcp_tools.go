package app

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/soundgen"
)

// Tools that let an agent edit a page the way a person does: read it, change
// part of it, and leave the rest alone.

var errDocumentMovedOn = errors.New("the document changed while it was being edited; read it again and retry")

func documentURL(projectID, tool string) string {
	return "/api/projects/" + projectID + "/documents/" + tool
}

// readDocument returns a tool document's fields (empty if nothing is saved yet)
// and the version to pass back when writing.
func (a *App) readDocument(projectID, tool string) (map[string]any, string, error) {
	result, err := a.projectsCall(http.MethodGet, documentURL(projectID, tool), nil)
	if err != nil {
		return nil, "", err
	}
	payload, _ := result.(map[string]any)
	record, _ := payload["document"].(map[string]any)
	data, _ := record["data"].(map[string]any)
	if data == nil {
		data = map[string]any{}
	}
	version, _ := record["updatedAt"].(string)
	return data, version, nil
}

// changeDocument applies change to the latest saved fields. The window may save
// at the same moment, so it starts over when the document moved on.
func (a *App) changeDocument(projectID, tool string, change func(data map[string]any) error) (map[string]any, error) {
	for attempt := 0; ; attempt++ {
		data, version, err := a.readDocument(projectID, tool)
		if err != nil {
			return nil, err
		}
		if err := change(data); err != nil {
			return nil, err
		}
		_, err = a.projectsCallFrom(http.MethodPut, documentURL(projectID, tool), map[string]any{"data": data}, version)
		if err == nil {
			return data, nil
		}
		if !errors.Is(err, errDocumentMovedOn) || attempt == 4 {
			return nil, err
		}
	}
}

// documentShapes tells agents what each tool stores. Keep in step with the
// tools' own types in frontend/src.
var documentShapes = map[string]string{
	"brand": `Fields: plate, themeColor, backgroundColor (#rrggbb); copySvg, ogEnabled, manifestEnabled (bool); ogTitle, ogDescription, ogSiteLabel, name, shortName, startUrl, display, outDir (string); ogWidth, ogHeight (px); sourceAssetId (asset id of the logo). Edit the social card with og.get and og.put. Create the files with brand.generate.`,
	"expo":  `Fields: brandColor, splashBackground (#rrggbb); imageWidth, foregroundSize, splashLogoSize (px on a 1024 canvas); noMonochrome, writeConfig (bool); outDir (string); sourceAssetIds {icon, darkIcon, tintedIcon} (asset ids). Create the files with expo.generate.`,
	"web-store": `Fields: mode "compose" or "crop"; assetId "screenshot-1280", "screenshot-640", "small-promo" or "marquee" (output size); brandName, website (string); showBrowserChrome (bool); logoAssetId (asset id); activeScene (index of the scene on screen).
scenes: up to 5 of {id, headline (\n breaks the line), subtext, screenshotAssetId, background, backgroundEnd (gradient), accent, textColor (#rrggbb), layout}. layout moves elements from their automatic place: {brand, headline, subtext, card} each {x, y} as fractions of the image from -1 to 1. Keep each scene's id when editing it.
Crop mode: cropSourceAssetId and crop {zoom from 1, x and y from -1 to 1}.`,
	"compose": `Use compose.get and compose.put. The document itself is {name, svg, viewport {zoom, tx, ty}}, where svg is the drawing's markup without an outer <svg> element.`,
	"sound":   `Fields: favorites (list of sound names; find them with sound.search). Make a new sound with sound.create.`,
	"inspect": `Fields: url (string), the page to inspect.`,
	"studio":  `Use studio.get_board and studio.put_board.`,
}

var layerSchema = map[string]any{
	"type": "array",
	"description": "Layers from back to front. Every layer: kind (text, rect, ellipse or image), name, x, y, width, height in pixels, and an optional id. " +
		"text: text, fontSize, fontWeight, lineHeight, color, align (left, center, right). " +
		"rect and ellipse: fill, radius, optional fillGradient {start, end, angle, middle {color, position}}, optional fillImage. " +
		"image: src. Colours are #rrggbb. Image sources are asset:<asset id>, embedded:<layer id> (keep the picture that layer already has) or a data:image URL.",
	"items": map[string]any{"type": "object"},
}

func (a *App) pageTools() []mcpToolEntry {
	return []mcpToolEntry{
		{
			ID: "documents.shape", Summary: "Describe the fields a tool document accepts (brand, expo, web-store, compose, sound, inspect). Read this before documents.patch.",
			InputSchema: objectSchema(map[string]any{"tool": strProp()}, "tool"),
			Run: func(args map[string]any) (any, error) {
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				shape, ok := documentShapes[tool]
				if !ok {
					return nil, fmt.Errorf("no document shape for %q", tool)
				}
				return map[string]any{"tool": tool, "shape": shape}, nil
			},
		},
		{
			ID: "documents.patch", Summary: "Change some fields of a tool document and leave the others as they are (brand, expo, web-store, sound, inspect). An open page updates live.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "tool": strProp(),
				"fields": map[string]any{"type": "object", "description": "Top-level fields to replace. See documents.shape."},
			}, "projectId", "tool", "fields"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				tool, err := mcpString(args, "tool")
				if err != nil {
					return nil, err
				}
				fields, ok := args["fields"].(map[string]any)
				if !ok || len(fields) == 0 {
					return nil, errors.New("fields must be an object with at least one field")
				}
				if tool == "compose" || tool == "studio" {
					return nil, fmt.Errorf("use the %s tools instead: %s", tool, documentShapes[tool])
				}
				a.showPageBeforeEdit(projectID, tool)
				data, err := a.changeDocument(projectID, tool, func(data map[string]any) error {
					for key, value := range fields {
						data[key] = value
					}
					if tool == "web-store" {
						showEditedMode(data, fields)
					}
					return nil
				})
				if err != nil {
					return nil, err
				}
				return map[string]any{"data": data}, nil
			},
		},
		{
			ID: "og.get", Summary: "Read the project's social card (Open Graph image) design: its text, size and layers.",
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				data, _, err := a.readDocument(projectID, "brand")
				if err != nil {
					return nil, err
				}
				return describeOGCard(data), nil
			},
		},
		{
			ID: "og.put", Summary: "Design the project's social card. Opens OG Images and updates it live; the finished PNG is saved to Brand Assets. Send every layer: the list replaces the current one.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "layers": layerSchema, "width": intProp(), "height": intProp(),
				"title": strProp(), "description": strProp(), "siteLabel": strProp(),
			}, "projectId", "layers"),
			Run: a.putOGCard,
		},
		{
			ID: "compose.get", Summary: "Read the Icon Compose drawing as SVG markup.",
			InputSchema: objectSchema(map[string]any{"projectId": strProp()}, "projectId"),
			Run: func(args map[string]any) (any, error) {
				projectID, err := mcpString(args, "projectId")
				if err != nil {
					return nil, err
				}
				data, version, err := a.readDocument(projectID, "compose")
				if err != nil {
					return nil, err
				}
				return map[string]any{"svg": optString(data, "svg"), "updatedAt": version}, nil
			},
		},
		{
			ID: "compose.put", Summary: "Draw in Icon Compose. Send a complete <svg> with a viewBox to place new artwork, or the markup from compose.get after editing it. Every shape stays editable, and an open canvas updates live with undo.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "svg": strProp(),
				"name": map[string]any{"type": "string", "description": "Layer name for a complete <svg>"},
				"mode": map[string]any{"type": "string", "enum": []string{"replace", "add"}, "description": "replace the drawing (default) or add to it"},
			}, "projectId", "svg"),
			Run: a.putComposeDrawing,
		},
		{
			ID: "sound.search", Summary: "Find built-in Cabra Sound names, to use with sound.favorites.set.",
			InputSchema: objectSchema(map[string]any{"query": strProp()}),
			Run: func(args map[string]any) (any, error) {
				sounds, err := soundgen.Catalog()
				if err != nil {
					return nil, err
				}
				query := strings.ToLower(strings.TrimSpace(optString(args, "query")))
				matches := []soundgen.Sound{}
				for _, sound := range sounds {
					if strings.Contains(strings.ToLower(sound.Name), query) {
						matches = append(matches, sound)
					}
				}
				return map[string]any{"sounds": matches}, nil
			},
		},
		{
			ID: "sound.create", Summary: "Make a new sound from oscillators and noise, and save it as a WAV in the project library. Saving the same name again replaces it.", Mutating: true,
			InputSchema: objectSchema(map[string]any{
				"projectId": strProp(), "name": strProp(),
				"voices": map[string]any{
					"type": "array", "items": map[string]any{"type": "object"},
					"description": "Voices mixed together, each {wave: sine|triangle|square|sawtooth|noise, from, to (Hz; the pitch glides), at, ms, attack (milliseconds), gain (0 to 1), lowpass (Hz, optional)}. 10 seconds at most.",
				},
			}, "projectId", "name", "voices"),
			Run: a.createSound,
		},
	}
}

var hexColour = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// ogCardSize returns the saved card size, or the usual 1200 × 630.
func ogCardSize(data map[string]any) (int, int) {
	width, height := optInt(data, "ogWidth"), optInt(data, "ogHeight")
	if width <= 0 {
		width = 1200
	}
	if height <= 0 {
		height = 630
	}
	return width, height
}

func savedOGLayers(data map[string]any) []any {
	draft, _ := data["ogDraft"].(map[string]any)
	layers, _ := draft["layers"].([]any)
	return layers
}

// describeOGCard swaps pictures for short references. They can be megabytes,
// and og.put accepts the reference back.
func describeOGCard(data map[string]any) map[string]any {
	layers := []any{}
	for _, item := range savedOGLayers(data) {
		saved, ok := item.(map[string]any)
		if !ok {
			continue
		}
		layer := make(map[string]any, len(saved))
		for key, value := range saved {
			if text, isText := value.(string); isText && strings.HasPrefix(text, "data:") {
				value = "embedded:" + optString(saved, "id")
			}
			layer[key] = value
		}
		layers = append(layers, layer)
	}
	width, height := ogCardSize(data)
	return map[string]any{
		"width": width, "height": height, "layers": layers,
		"title": optString(data, "ogTitle"), "description": optString(data, "ogDescription"),
		"siteLabel": optString(data, "ogSiteLabel"), "savedImageAssetId": optString(data, "ogAssetId"),
	}
}

func (a *App) putOGCard(args map[string]any) (any, error) {
	projectID, err := mcpString(args, "projectId")
	if err != nil {
		return nil, err
	}
	raw, ok := args["layers"].([]any)
	if !ok || len(raw) == 0 {
		return nil, errors.New("layers must be a list with at least one layer")
	}
	data, _, err := a.readDocument(projectID, "brand")
	if err != nil {
		return nil, err
	}
	layers, err := a.ogLayers(projectID, raw, savedOGLayers(data))
	if err != nil {
		return nil, err
	}
	for _, key := range []string{"width", "height"} {
		if value, given := args[key]; given {
			if size, _ := value.(float64); size < 200 || size > 4096 {
				return nil, fmt.Errorf("%s must be between 200 and 4096", key)
			}
		}
	}
	a.showPageBeforeEdit(projectID, "og")
	data, err = a.changeDocument(projectID, "brand", func(data map[string]any) error {
		for key, field := range map[string]string{
			"title": "ogTitle", "description": "ogDescription", "siteLabel": "ogSiteLabel",
			"width": "ogWidth", "height": "ogHeight",
		} {
			if value, given := args[key]; given {
				data[field] = value
			}
		}
		setOGDraft(data, layers)
		return nil
	})
	if err != nil {
		return nil, err
	}
	card := describeOGCard(data)
	if warnings := clippedText(layers); len(warnings) > 0 {
		card["warnings"] = warnings
	}
	return card, nil
}

// clippedText names the text layers whose words probably do not fit their box,
// since the card hides what sticks out. Widths are estimated.
func clippedText(layers []any) []string {
	var warnings []string
	for _, item := range layers {
		layer, _ := item.(map[string]any)
		if optString(layer, "kind") != "text" {
			continue
		}
		size, _ := layer["fontSize"].(float64)
		spacing, _ := layer["lineHeight"].(float64)
		width, _ := layer["width"].(float64)
		height, _ := layer["height"].(float64)
		if size <= 0 {
			continue
		}
		perLine := max(1, int(width/(size*0.52)))
		lines := 0
		for paragraph := range strings.SplitSeq(optString(layer, "text"), "\n") {
			lines++
			used := 0
			for _, word := range strings.Fields(paragraph) {
				length := len([]rune(word))
				if used > 0 && used+1+length > perLine {
					lines++
					used = length
					continue
				}
				if used > 0 {
					used++
				}
				used += length
			}
		}
		if needed := float64(lines) * size * spacing; needed > height+1 {
			warnings = append(warnings, fmt.Sprintf(
				"%q needs about %d lines (%.0f px) but its box is %.0f px high, so text is cut off",
				optString(layer, "name"), lines, needed, height))
		}
	}
	return warnings
}

// showEditedMode switches Web Store Shots to the mode that shows the change,
// unless the agent chose one.
func showEditedMode(data, fields map[string]any) {
	if _, given := fields["mode"]; given {
		return
	}
	for key, mode := range map[string]string{
		"crop": "crop", "cropSourceAssetId": "crop", "scenes": "compose", "activeScene": "compose",
	} {
		if _, given := fields[key]; given {
			data["mode"] = mode
			if mode == "compose" {
				return
			}
		}
	}
}

// setOGDraft stores new layers. The saved PNG no longer matches them, so it is
// dropped; the OG Images page renders and saves the new one.
func setOGDraft(data map[string]any, layers []any) {
	width, height := ogCardSize(data)
	data["ogDraft"] = map[string]any{
		"layers": layers, "selectedId": nil, "width": width, "height": height,
		"version": strconv.FormatInt(time.Now().UnixNano(), 36),
	}
	data["ogEnabled"] = true
	data["ogAssetId"] = ""
}

// ogLayers checks an agent's layers and fills in what the editor needs.
func (a *App) ogLayers(projectID string, raw, saved []any) ([]any, error) {
	if len(raw) > 300 {
		return nil, errors.New("a card can have at most 300 layers")
	}
	savedByID := map[string]map[string]any{}
	for _, item := range saved {
		if layer, ok := item.(map[string]any); ok {
			savedByID[optString(layer, "id")] = layer
		}
	}
	used := map[string]bool{}
	layers := make([]any, 0, len(raw))
	for index, item := range raw {
		fail := func(format string, values ...any) error {
			return fmt.Errorf("layers[%d]: %s", index, fmt.Sprintf(format, values...))
		}
		layer, ok := item.(map[string]any)
		if !ok {
			return nil, fail("must be an object")
		}
		next := make(map[string]any, len(layer)+4)
		for key, value := range layer {
			next[key] = value
		}
		for _, key := range []string{"x", "y", "width", "height"} {
			value, isNumber := layer[key].(float64)
			if !isNumber {
				return nil, fail("%s must be a number", key)
			}
			if (key == "width" || key == "height") && value <= 0 {
				return nil, fail("%s must be above 0", key)
			}
		}
		id := optString(layer, "id")
		if id == "" || used[id] {
			var err error
			if id, err = fsutil.RandomID("og-", 6); err != nil {
				return nil, err
			}
		}
		used[id] = true
		next["id"] = id
		kind := optString(layer, "kind")
		if strings.TrimSpace(optString(layer, "name")) == "" {
			next["name"] = kind
		}
		number := func(key string, fallback float64) error {
			value, given := layer[key]
			if !given || value == nil {
				next[key] = fallback
				return nil
			}
			if parsed, isNumber := value.(float64); !isNumber || parsed < 0 {
				return fail("%s must be a number of 0 or more", key)
			}
			return nil
		}
		colour := func(owner map[string]any, key, fallback string) error {
			value, given := owner[key]
			if !given && fallback != "" {
				next[key] = fallback
				return nil
			}
			if text, _ := value.(string); !hexColour.MatchString(text) {
				return fail("%s must be a #rrggbb colour", key)
			}
			return nil
		}
		picture := func(key string) error {
			source, err := a.ogPicture(projectID, optString(layer, key), key, savedByID)
			if err != nil {
				return fail("%s: %v", key, err)
			}
			next[key] = source
			return nil
		}
		var problems []error
		switch kind {
		case "text":
			if _, isText := layer["text"].(string); !isText {
				return nil, fail("text is required")
			}
			switch align := optString(layer, "align"); align {
			case "":
				next["align"] = "left"
			case "left", "center", "right":
			default:
				return nil, fail("align must be left, center or right")
			}
			problems = append(problems, number("fontSize", 32), number("fontWeight", 600),
				number("lineHeight", 1.2), colour(layer, "color", "#ffffff"))
		case "rect", "ellipse":
			problems = append(problems, number("radius", 0), colour(layer, "fill", "#b65e37"))
			if gradient, given := layer["fillGradient"]; given && gradient != nil {
				stops, isObject := gradient.(map[string]any)
				if !isObject {
					return nil, fail("fillGradient must be an object")
				}
				if _, isNumber := stops["angle"].(float64); !isNumber {
					return nil, fail("fillGradient.angle must be a number of degrees")
				}
				problems = append(problems, colour(stops, "start", ""), colour(stops, "end", ""))
				if middle, given := stops["middle"]; given && middle != nil {
					stop, _ := middle.(map[string]any)
					if _, isNumber := stop["position"].(float64); !isNumber {
						return nil, fail("fillGradient.middle needs a color and a position from 0 to 100")
					}
					problems = append(problems, colour(stop, "color", ""))
				}
			}
			if optString(layer, "fillImage") != "" {
				problems = append(problems, picture("fillImage"))
			}
		case "image":
			problems = append(problems, picture("src"))
		default:
			return nil, fail("kind must be text, rect, ellipse or image")
		}
		if err := errors.Join(problems...); err != nil {
			return nil, err
		}
		layers = append(layers, next)
	}
	return layers, nil
}

// ogPicture turns a picture reference into the data URL the editor stores.
func (a *App) ogPicture(projectID, source, key string, saved map[string]map[string]any) (string, error) {
	if strings.HasPrefix(source, "data:image/") {
		return source, nil
	}
	if id, ok := strings.CutPrefix(source, "embedded:"); ok {
		if kept := optString(saved[id], key); kept != "" {
			return kept, nil
		}
		return "", fmt.Errorf("layer %q has no picture to keep", id)
	}
	id, ok := strings.CutPrefix(source, "asset:")
	if !ok {
		return "", errors.New("use asset:<asset id>, embedded:<layer id> or a data:image URL")
	}
	asset, err := a.projectAsset(projectID, id)
	if err != nil {
		return "", err
	}
	mime := optString(asset, "mime")
	if !strings.HasPrefix(mime, "image/") {
		return "", fmt.Errorf("asset %s is not an image", id)
	}
	blob, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID+"/assets/"+id+"/blob", nil)
	if err != nil {
		return "", err
	}
	payload, _ := blob.(map[string]any)
	return "data:" + mime + ";base64," + optString(payload, "base64"), nil
}

func (a *App) projectAsset(projectID, assetID string) (map[string]any, error) {
	listing, err := a.projectsCall(http.MethodGet, "/api/projects/"+projectID+"/assets", nil)
	if err != nil {
		return nil, err
	}
	payload, _ := listing.(map[string]any)
	assets, _ := payload["assets"].([]any)
	for _, item := range assets {
		if asset, _ := item.(map[string]any); asset != nil && asset["id"] == assetID {
			return asset, nil
		}
	}
	return nil, errors.New("asset not found in project")
}

// newOGImage waits a moment for the OG Images page to save the PNG of a card an
// agent has just designed, so og.put can be followed by brand.generate.
func (a *App) newOGImage(projectID string) string {
	for deadline := time.Now().Add(a.followTiming.open); ; time.Sleep(followPoll) {
		data, _, err := a.readDocument(projectID, "brand")
		if err == nil && ogImageIsCurrent(data) {
			if image := a.savedOGImage(projectID); image != "" {
				return image
			}
		}
		waiting := err == nil && savedOGLayers(data) != nil && a.followEnabled() &&
			time.Now().UnixNano() >= a.followNoWindowUntil.Load()
		if !waiting || time.Now().After(deadline) {
			return ""
		}
	}
}

func (a *App) putComposeDrawing(args map[string]any) (any, error) {
	projectID, err := mcpString(args, "projectId")
	if err != nil {
		return nil, err
	}
	source, err := mcpString(args, "svg")
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(optString(args, "name"))
	if name == "" {
		name = "Artwork"
	}
	markup, err := composeMarkup(source, name)
	if err != nil {
		return nil, err
	}
	mode := optString(args, "mode")
	if mode != "" && mode != "replace" && mode != "add" {
		return nil, errors.New("mode must be replace or add")
	}
	a.showPageBeforeEdit(projectID, "compose")
	data, err := a.changeDocument(projectID, "compose", func(data map[string]any) error {
		if mode == "add" {
			data["svg"] = optString(data, "svg") + markup
		} else {
			data["svg"] = markup
		}
		if optString(data, "name") == "" {
			data["name"] = "Untitled"
		}
		if _, saved := data["viewport"].(map[string]any); !saved {
			data["viewport"] = map[string]any{"zoom": 1, "tx": 0, "ty": 0}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"svg": data["svg"]}, nil
}

// svgForbidden are elements the editor's own import also removes.
var svgForbidden = map[string]bool{
	"script": true, "foreignobject": true, "style": true, "iframe": true, "object": true, "embed": true,
}

// composeMarkup checks SVG from an agent and returns what the canvas stores. A
// complete <svg> is placed like an import: its viewBox scaled to 240 units at
// (40, 40), which keeps the artwork's own coordinates inside the group.
func composeMarkup(source, name string) (string, error) {
	decoder := xml.NewDecoder(strings.NewReader(source))
	decoder.Strict = false
	decoder.Entity = xml.HTMLEntity
	var open []xml.Name // elements not closed yet
	roots, drawn := 0, false
	var root xml.StartElement
	var bodyStart, bodyEnd int64
	for {
		before := decoder.InputOffset()
		token, err := decoder.RawToken() // Token would quietly repair bad nesting
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return "", fmt.Errorf("svg is not valid markup: %w", err)
		}
		switch element := token.(type) {
		case xml.StartElement:
			tag := strings.ToLower(element.Name.Local)
			if svgForbidden[tag] {
				return "", fmt.Errorf("<%s> is not allowed; set styles as attributes", element.Name.Local)
			}
			for _, attribute := range element.Attr {
				key := strings.ToLower(attribute.Name.Local)
				if strings.HasPrefix(key, "on") {
					return "", fmt.Errorf("the %s attribute is not allowed", attribute.Name.Local)
				}
				if key == "href" && !strings.HasPrefix(attribute.Value, "#") &&
					!strings.HasPrefix(attribute.Value, "data:image/") {
					return "", errors.New("href may only point to an id in the drawing or an embedded image")
				}
			}
			if len(open) == 0 {
				roots++
				if roots == 1 {
					root, bodyStart = element.Copy(), decoder.InputOffset()
				}
			}
			drawn = drawn || tag != "svg"
			open = append(open, element.Name)
		case xml.EndElement:
			if len(open) == 0 || open[len(open)-1] != element.Name {
				return "", fmt.Errorf("svg has a </%s> that does not match the element it closes", element.Name.Local)
			}
			open = open[:len(open)-1]
			if len(open) == 0 && roots == 1 {
				bodyEnd = before
			}
		case xml.Directive:
			if len(open) > 0 {
				return "", errors.New("svg may not contain declarations")
			}
		}
	}
	if len(open) != 0 {
		return "", errors.New("svg has an element that is never closed")
	}
	if !drawn {
		return "", errors.New("svg has nothing to draw")
	}
	if !strings.EqualFold(root.Name.Local, "svg") {
		return strings.TrimSpace(source), nil
	}
	if roots != 1 {
		return "", errors.New("send one <svg> element at a time")
	}
	x, y, width, height := svgBox(root)
	scale := 240 / max(width, height, 1)
	id, err := fsutil.RandomID("import-", 6)
	if err != nil {
		return "", err
	}
	var label bytes.Buffer
	if err := xml.EscapeText(&label, []byte(name)); err != nil {
		return "", err
	}
	// Presentation set on <svg> itself, such as fill="none", still applies.
	inherited := ""
	for _, attribute := range root.Attr {
		switch attribute.Name.Local {
		case "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "color":
			var value bytes.Buffer
			_ = xml.EscapeText(&value, []byte(attribute.Value))
			inherited += fmt.Sprintf(` %s="%s"`, attribute.Name.Local, value.String())
		}
	}
	format := func(value float64) string { return strconv.FormatFloat(value, 'f', -1, 64) }
	return fmt.Sprintf(`<g data-name="%s" id="%s" transform="translate(40 40) scale(%s) translate(%s %s)"%s>%s</g>`,
		label.String(), id, strconv.FormatFloat(scale, 'f', 6, 64), format(-x), format(-y), inherited,
		strings.TrimSpace(source[bodyStart:bodyEnd])), nil
}

func svgBox(root xml.StartElement) (x, y, width, height float64) {
	width, height = 100, 100
	for _, attribute := range root.Attr {
		size, err := strconv.ParseFloat(strings.TrimSuffix(attribute.Value, "px"), 64)
		if err != nil || size <= 0 {
			continue
		}
		switch attribute.Name.Local {
		case "width":
			width = size
		case "height":
			height = size
		}
	}
	for _, attribute := range root.Attr {
		if attribute.Name.Local != "viewBox" {
			continue
		}
		var box [4]float64
		parts := strings.FieldsFunc(attribute.Value, func(r rune) bool { return r == ' ' || r == ',' })
		if len(parts) != 4 {
			break
		}
		for index, part := range parts {
			value, err := strconv.ParseFloat(part, 64)
			if err != nil {
				return
			}
			box[index] = value
		}
		if box[2] > 0 && box[3] > 0 {
			return box[0], box[1], box[2], box[3]
		}
	}
	return
}

func (a *App) createSound(args map[string]any) (any, error) {
	projectID, err := mcpString(args, "projectId")
	if err != nil {
		return nil, err
	}
	name, err := mcpString(args, "name")
	if err != nil {
		return nil, err
	}
	encoded, err := json.Marshal(args["voices"])
	if err != nil {
		return nil, err
	}
	var voices []soundgen.Voice
	if err := json.Unmarshal(encoded, &voices); err != nil {
		return nil, fmt.Errorf("voices: %w", err)
	}
	wav, milliseconds, err := soundgen.Render(voices)
	if err != nil {
		return nil, err
	}
	if !strings.HasSuffix(strings.ToLower(name), ".wav") {
		name += ".wav"
	}
	a.showPageBeforeEdit(projectID, "sound")
	stored, err := a.projectsCall(http.MethodPost, "/api/projects/"+projectID+"/assets", map[string]any{
		"name": name, "mime": "audio/wav", "base64": base64.StdEncoding.EncodeToString(wav),
		"kind": "generated", "origin": projects.AssetOrigin{Tool: "sound"}, "replace": true,
	})
	if err != nil {
		return nil, err
	}
	payload, _ := stored.(map[string]any)
	return map[string]any{"asset": payload["asset"], "ms": milliseconds}, nil
}

// ogImageIsCurrent reports whether the saved PNG shows the saved design. The
// design may have changed while the PNG of the one before was being stored.
func ogImageIsCurrent(data map[string]any) bool {
	draft, _ := data["ogDraft"].(map[string]any)
	return draft == nil || optString(draft, "version") == optString(data, "ogAssetVersion")
}
