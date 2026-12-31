package app

import (
	"encoding/json"
	"fmt"
	"math"
	"net"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

// The live MCP server runs inside the open app, on this computer only. Its
// studio_* tools run in the window, through the same functions a click on the
// board uses, so each edit shows on screen as it happens and shares the user's
// undo history. The headless server (internal/headless) writes files from a
// second process instead, and the window only finds out afterwards.

const (
	// LiveMCPPort is fixed so an agent is set up once.
	LiveMCPPort = 4787
	// liveMCPPortEnv moves the server, for example to run two copies of the app.
	liveMCPPortEnv = "ASSETS_TOOLBOX_LIVE_PORT"
	// liveToolTimeout covers opening the project's board before the first edit.
	liveToolTimeout = 40 * time.Second
	// liveExportTimeout covers drawing every slice of a large board at full size.
	liveExportTimeout = 3 * time.Minute
	// liveStepTimeout is added for each step of a studio_group, which is animated.
	liveStepTimeout = 3 * time.Second
	// A group must stay within the history that keeps full snapshots, or it could
	// not be undone (studioSnapshotHold in internal/projects). A step makes up to 2 entries.
	liveGroupLimit = 20
	// liveWindowTimeout covers a call made while the app is still starting: the
	// port answers well before the page has loaded.
	liveWindowTimeout = 30 * time.Second

	liveMCPInstructions = `These tools drive the Assets Toolbox window the user is looking at. Every studio_* edit appears on their Screenshot Studio board as you make it.
- Decide first how the user wants to work. If they want to watch, are refining a design with you, or did not say: work live, which is the default. The board opens and every edit is animated. If they only want finished files, or say they are busy or away: pass quiet: true on every edit. The board is not opened or animated, and it is faster. Do not ask which one; follow what they say, and switch when they do.
- This is shared work. The user may step in at any moment and move, rewrite or delete things. Keep what they did and continue from there.
- Start with studio_look. It returns the open board, what the user has selected ("this one"), and a ref for each strip and layer.
- For store screenshots, call studio_sizes first and add one strip per size with studio_add_strip, so every image already has the pixels the store asks for. A strip's "problem" says when the store would turn it down.
- Work in small steps, in the order a designer would. Use studio_group for changes that belong together, such as one slide: they still play one by one, and the user can undo them at once. Never rebuild the board with studio.put_board, which replaces everything at once and hides your work.
- Users paste refs such as screenshot-studio/p_123/layer/text-1. Pass them as they are.
- Every layer and strip has a version. Send back the one you last saw when you change or delete it. If the user changed it since, the edit is refused and you get its current state: respect what they did.
- Check your work with studio_picture before you finish, and fix text that is clipped, overlapping or hard to read.
- x and y are pixels from the top left of the layer's strip. Slices count from 1, as on the board.
- When working live, let the user approve before studio_export. When working quietly, export once it looks right and say where the files are.
- Call studio_finish with one sentence when you are done, so the user knows.
- assets_toolbox reaches every other tool (icons, social cards, sounds, project files).`
)

// Versions of the protocol this server can speak; the newest is the fallback.
var liveMCPVersions = []string{"2025-06-18", "2025-03-26", mcpProtocolVersion}

type liveTool struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

func described(schema map[string]any, text string) map[string]any {
	schema["description"] = text
	return schema
}

func numProp(text string) map[string]any {
	return map[string]any{"type": "number", "description": text}
}

func choiceProp(text string, choices ...string) map[string]any {
	return map[string]any{"type": "string", "enum": choices, "description": text}
}

func countProp(text string, low, high float64) map[string]any {
	return map[string]any{"type": "integer", "minimum": low, "maximum": high, "description": text}
}

// layerProps are the settings of a layer, shared by adding and editing one.
func layerProps(extra map[string]any) map[string]any {
	props := map[string]any{
		"name": described(strProp(), "Name in the Layers panel"),
		"x":    numProp("Pixels from the left of the strip"), "y": numProp("Pixels from the top of the strip"),
		"width": numProp("Pixels. A device keeps its proportions"), "height": numProp("Pixels. A device keeps its proportions"),
		"rotation": numProp("Degrees"),
		"opacity":  map[string]any{"type": "number", "minimum": 0.0, "maximum": 1.0},
		"locked":   boolProp(), "hidden": boolProp(),
		"text":     described(strProp(), "Text layers"),
		"fontSize": numProp("Text layers"), "fontWeight": numProp("Text layers. 600 and up is bold"),
		"align":       choiceProp("Text layers", "left", "center", "right"),
		"color":       described(strProp(), "Text layers: #rrggbb. Devices: black, white or silver"),
		"device":      described(strProp(), "Device layers: phone-punch, phone-flat, tablet, iphone…; an unknown name returns the full list"),
		"screenColor": described(strProp(), "Device layers: #rrggbb behind the screenshot"),
		"image":       described(strProp(), "Image id from studio_add_image or studio_look. Fills a device's screen or a shape"),
		"shape":       choiceProp("Shape layers", "rect", "rounded", "pill", "ellipse", "triangle", "star"),
		"fill":        described(strProp(), "Shape layers: #rrggbb"),
		"radius":      numProp("Shape layers: corner radius"),
		"stroke":      described(strProp(), "Line layers: #rrggbb"),
		"strokeWidth": numProp("Line layers"),
		"smooth":      described(boolProp(), "Line layers: curve through the points"),
		"points": map[string]any{
			"type": "array", "description": "Line layers: points from the layer's own top left",
			"items": objectSchema(map[string]any{"x": numProp(""), "y": numProp("")}, "x", "y"),
		},
	}
	for key, value := range extra {
		props[key] = value
	}
	return props
}

func liveTools() []liveTool {
	project := func() map[string]any {
		return described(strProp(), "Project id. Leave out for the board on screen")
	}
	strip := func(text string) map[string]any { return described(strProp(), text) }
	layerRef := func() map[string]any { return described(strProp(), "Layer ref or id") }
	version := func() map[string]any {
		return described(strProp(), "The version you last saw of it. Needed, except in a studio_group step on something that group made")
	}
	tools := []liveTool{
		{"studio_look", "See the board: strips, layers, images and what the user has selected. Pass a ref to see one thing.",
			objectSchema(map[string]any{"projectId": project(), "ref": described(strProp(), "A ref the user copied")})},
		{"studio_add_layer", "Add one layer to a slice, already styled and placed.",
			objectSchema(layerProps(map[string]any{
				"projectId": project(),
				"kind":      choiceProp("What to add", "headline", "subtext", "device", "shape", "image", "line"),
				"strip":     strip("Strip ref or id. Leave out for the selected or first strip"),
				"slice":     countProp("Slice to place it on, from 1", 1, 10),
			}), "kind")},
		{"studio_edit_layer", "Change one layer: move, resize, restyle or rewrite it. Send only what changes.",
			objectSchema(layerProps(map[string]any{"projectId": project(), "ref": layerRef(), "version": version()}), "ref")},
		{"studio_delete_layer", "Delete one layer. The user can undo it.",
			objectSchema(map[string]any{"projectId": project(), "ref": layerRef(), "version": version()}, "ref")},
		{"studio_duplicate_layer", "Copy one layer, onto the next slice when it fits.",
			objectSchema(map[string]any{"projectId": project(), "ref": layerRef()}, "ref")},
		{"studio_order_layers", "Restack layers. List every layer, front first.",
			objectSchema(map[string]any{
				"projectId": project(), "refs": arrayProp(),
				"version": described(strProp(), "orderVersion from studio_look"),
			}, "refs")},
		{"studio_add_strip", "Add an empty strip in the exact size a store asks for. Its slices are the images to upload, so fill them edge to edge. On a board nobody has used yet it replaces the starting strip.",
			objectSchema(map[string]any{
				"projectId": project(),
				"store":     choiceProp("Listing the strip is for", "play", "app-store"),
				"size":      described(strProp(), "Size id from studio_sizes, for example phone-portrait or iphone-6-9"),
				"slices":    countProp("Number of slices. Leave out for the usual number", 1, 10),
				"name":      described(strProp(), "Leave out to name it after its size"),
			}, "store", "size")},
		{"studio_edit_strip", "Change a strip: name, slices, size, position or background. With slice, the background covers that slice only.",
			objectSchema(map[string]any{
				"projectId": project(), "strip": strip("Strip ref or id. Leave out for the selected or first strip"),
				"version": version(), "name": strProp(), "slices": countProp("Number of slices", 1, 10),
				"store": choiceProp("Listing the strip is for", "play", "app-store"),
				"size":  described(strProp(), "Size id from studio_sizes, for example phone-portrait or iphone-6-9"),
				"x":     numProp("Position on the board"), "y": numProp("Position on the board"),
				"background":      described(strProp(), "#rrggbb"),
				"backgroundImage": described(strProp(), "Image id"),
				"slice":           countProp("Slice the background applies to, from 1", 1, 10),
			})},
		{"studio_copy_strip", "Copy a strip with its layers, optionally adapted to another store or size.",
			objectSchema(map[string]any{
				"projectId": project(), "strip": strip("Strip ref or id"),
				"store":  choiceProp("Adapt the copy to this store", "play", "app-store"),
				"format": choiceProp("Google Play size. Use instead of store", "tablet", "chromebook"),
			}, "strip")},
		{"studio_delete_strip", "Delete a strip and its layers. The user can undo it.",
			objectSchema(map[string]any{"projectId": project(), "strip": strip("Strip ref or id"), "version": version()}, "strip")},
		{"studio_add_image", "Bring a picture onto the board and get its image id. Use an asset from the project library, or a file in the project, Pictures or Downloads folder.",
			objectSchema(map[string]any{
				"projectId": project(),
				"assetId":   described(strProp(), "Id from assets.list"),
				"root":      choiceProp("Folder the path is in", "project", "pictures", "downloads"),
				"path":      described(strProp(), "File path inside root"),
			})},
		{"studio_finish", "Tell the user you are done, in one sentence.",
			objectSchema(map[string]any{
				"summary":   strProp(),
				"projectId": described(strProp(), "Accepted like in the other tools, but not needed"),
			}, "summary")},
	}

	// Everything so far that edits the board can also be a step of a group.
	steps := []string{}
	for _, tool := range tools {
		if tool.Name != "studio_look" && tool.Name != "studio_finish" {
			steps = append(steps, tool.Name)
			tool.InputSchema["properties"].(map[string]any)["quiet"] = described(boolProp(), quietHelp)
		}
	}
	return append(tools,
		liveTool{"studio_sizes", "List the sizes each store takes: exact pixels, and the fewest and most images. Read it before planning screenshots for a store.",
			objectSchema(map[string]any{})},
		liveTool{"studio_picture", "See what slices look like, drawn as they will export. Pass a layer ref for its slices, a slice number, or neither for the whole strip.",
			objectSchema(map[string]any{
				"projectId": project(), "ref": described(strProp(), "Layer, slice or strip ref"),
				"strip": strip("Strip ref or id. Leave out for the selected or first strip"),
				"slice": countProp("Only this slice, from 1", 1, 10),
			})},
		liveTool{exportTool, "Save the finished PNGs to the project's export folder, one file per slice. Returns the folder and file names.",
			objectSchema(map[string]any{
				"projectId": project(), "strip": strip("Only this strip. Leave out for all of them"),
			})},
		liveTool{groupTool, fmt.Sprintf("Make up to %d changes that belong together, such as building one slide. They play one after another on the board, the user undoes them in one go, and if one fails none are kept.", liveGroupLimit),
			objectSchema(map[string]any{
				"projectId": project(),
				"label":     described(strProp(), "A few words for the status bar, such as Building slide 2"),
				"picture":   described(boolProp(), "Also return a picture of the slices it changed"),
				"quiet":     described(boolProp(), quietHelp+" Set it here, not on the steps"),
				"steps": map[string]any{
					"type": "array", "description": "In order. In ref, refs, strip, image or backgroundImage, \"$1\" means what step 1 made",
					"items": objectSchema(map[string]any{
						"tool": choiceProp("Tool to run", steps...),
						"args": map[string]any{"type": "object", "description": "Its arguments"},
					}, "tool"),
				},
			}, "steps")},
	)
}

const (
	groupTool  = "studio_group"
	exportTool = "studio_export"
)

// checkGroup holds every step to its own tool's schema, so a slip in the last
// step is found before the first one is on the board.
func checkGroup(args map[string]any) error {
	steps, _ := args["steps"].([]any)
	if len(steps) == 0 || len(steps) > liveGroupLimit {
		return fmt.Errorf("steps must have 1 to %d entries", liveGroupLimit)
	}
	for index, item := range steps {
		step, _ := item.(map[string]any)
		name, _ := step["tool"].(string)
		stepArgs, ok := step["args"].(map[string]any)
		if !ok {
			stepArgs = map[string]any{}
		}
		if err := checkArgs(findLiveTool(name).InputSchema, stepArgs, ""); err != nil {
			return fmt.Errorf("step %d (%s): %w", index+1, name, err)
		}
	}
	return nil
}

func findLiveTool(name string) *liveTool {
	for _, tool := range liveTools() {
		if tool.Name == name {
			return &tool
		}
	}
	return nil
}

// checkArgs holds a call to its tool's schema, so the window only ever sees
// well-formed arguments and an agent learns exactly what to correct.
func checkArgs(schema map[string]any, value any, at string) error {
	name := at
	if name == "" {
		name = "arguments"
	}
	if choices, ok := schema["enum"].([]string); ok {
		text, _ := value.(string)
		if !slices.Contains(choices, text) {
			return fmt.Errorf("%s must be one of %s", name, strings.Join(choices, ", "))
		}
	}
	switch schema["type"] {
	case "string":
		if _, ok := value.(string); !ok {
			return fmt.Errorf("%s must be text", name)
		}
	case "boolean":
		if _, ok := value.(bool); !ok {
			return fmt.Errorf("%s must be true or false", name)
		}
	case "number", "integer":
		number, ok := value.(float64)
		if !ok {
			return fmt.Errorf("%s must be a number", name)
		}
		if schema["type"] == "integer" && number != math.Trunc(number) {
			return fmt.Errorf("%s must be a whole number", name)
		}
		if low, ok := schema["minimum"].(float64); ok && number < low {
			return fmt.Errorf("%s must be at least %v", name, low)
		}
		if high, ok := schema["maximum"].(float64); ok && number > high {
			return fmt.Errorf("%s must be at most %v", name, high)
		}
	case "array":
		list, ok := value.([]any)
		if !ok {
			return fmt.Errorf("%s must be a list", name)
		}
		items, _ := schema["items"].(map[string]any)
		for index, item := range list {
			if err := checkArgs(items, item, fmt.Sprintf("%s[%d]", name, index)); err != nil {
				return err
			}
		}
	case "object":
		fields, ok := value.(map[string]any)
		if !ok {
			return fmt.Errorf("%s must be an object", name)
		}
		properties, listed := schema["properties"].(map[string]any)
		required, _ := schema["required"].([]string)
		for _, key := range required {
			if _, ok := fields[key]; !ok {
				return fmt.Errorf("%s is required", strings.TrimPrefix(at+"."+key, "."))
			}
		}
		if !listed { // any fields; checkGroup holds them to a tool's schema
			return nil
		}
		for key, field := range fields {
			path := strings.TrimPrefix(at+"."+key, ".")
			property, known := properties[key].(map[string]any)
			if !known {
				return fmt.Errorf("unknown argument %s", path)
			}
			if err := checkArgs(property, field, path); err != nil {
				return err
			}
		}
	}
	return nil
}

// waitForWindow returns once the page listens for "mcp:request". An event sent
// before that reaches nobody, and the caller would wait for an answer in vain.
func (a *App) waitForWindow(timeout time.Duration) error {
	deadline := time.Now().Add(timeout)
	for {
		a.closeMu.Lock()
		ready := a.activeModules["mcp"]
		a.closeMu.Unlock()
		if ready {
			return nil
		}
		if time.Now().After(deadline) {
			return fmt.Errorf("the app is still starting; try again in a moment")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// callLiveTool runs one studio_* tool in the window and waits for its result.
func (a *App) callLiveTool(tool *liveTool, args map[string]any) map[string]any {
	if args == nil {
		args = map[string]any{}
	}
	entry := mcpLogEntry{At: time.Now().UTC().Format(time.RFC3339), Op: "call", Tool: tool.Name, Args: args}
	err := checkArgs(tool.InputSchema, args, "")
	timeout := liveToolTimeout
	if err == nil && tool.Name == groupTool {
		err = checkGroup(args)
		steps, _ := args["steps"].([]any)
		timeout += time.Duration(len(steps)) * liveStepTimeout
	}
	if tool.Name == exportTool {
		timeout = liveExportTimeout
	}
	var result any
	if err == nil {
		err = a.waitForWindow(liveWindowTimeout)
	}
	if err == nil {
		result, err = a.mcpBridge(tool.Name, args, timeout)
	}
	entry.OK = err == nil
	if err != nil {
		entry.Error = err.Error()
	}
	a.recordMCPCall(entry)
	if err != nil {
		return mcpToolResult(map[string]any{"error": err.Error()}, true)
	}
	return withPicture(result)
}

// withPicture sends the "picture" of a result as an image the agent can see.
func withPicture(result any) map[string]any {
	fields, _ := result.(map[string]any)
	picture, _ := fields["picture"].(map[string]any)
	data, _ := picture["data"].(string)
	mime, _ := picture["mime"].(string)
	if data == "" || mime == "" {
		return mcpToolResult(result, false)
	}
	delete(fields, "picture")
	sent := mcpToolResult(fields, false)
	sent["content"] = append(sent["content"].([]any),
		map[string]any{"type": "image", "data": data, "mimeType": mime})
	return sent
}

func liveMCPVersion(params json.RawMessage) string {
	var asked struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	_ = json.Unmarshal(params, &asked)
	if slices.Contains(liveMCPVersions, asked.ProtocolVersion) {
		return asked.ProtocolVersion
	}
	return liveMCPVersions[0]
}

// localAgentsOnly refuses web pages. Browsers always send an Origin on a POST
// and agents do not, so no site the user visits can drive the app.
func localAgentsOnly(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != "" {
			httpx.WriteError(w, http.StatusForbidden, "Web pages may not use this server")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// startLiveMCP opens the live server and returns once agents can connect.
func (a *App) startLiveMCP() error {
	port := LiveMCPPort
	if value := os.Getenv(liveMCPPortEnv); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil || parsed < 0 || parsed > 65535 {
			return fmt.Errorf("%s must be a port number, not %q", liveMCPPortEnv, value)
		}
		port = parsed
	}
	listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
	if err != nil { // taken, usually by another copy of this app
		if listener, err = net.Listen("tcp", "127.0.0.1:0"); err != nil {
			return err
		}
	}
	mux := http.NewServeMux()
	mux.Handle("/mcp", localAgentsOnly(a.mcpHandlerFor(true)))
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	a.liveMCPURL.Store("http://" + listener.Addr().String() + "/mcp")
	a.eventCleanup = append(a.eventCleanup, func() { _ = server.Close() })
	go func() { _ = server.Serve(listener) }()
	return nil
}

// liveMCPHandler tells the MCP page where agents connect; "" when headless.
func (a *App) liveMCPHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			httpx.WriteMethodError(w, http.MethodGet)
			return
		}
		url, _ := a.liveMCPURL.Load().(string)
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"url": url, "tools": liveTools()})
	})
}
