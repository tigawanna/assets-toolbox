package app

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

// agentCall runs one nested MCP tool and returns its result.
func agentCall(t *testing.T, a *App, tool string, args map[string]any) map[string]any {
	t.Helper()
	body, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": "assets_toolbox", "arguments": map[string]any{
			"op": "call", "confirm": true, "tool": tool, "args": args,
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	_, response := mcpCall(t, a.mcpHandler(), string(body))
	return mcpText(t, response)
}

// quietProject is a project with Follow agent off, so nothing waits.
func quietProject(t *testing.T) (*App, string) {
	t.Helper()
	agent, _, projectID, _ := followPair(t, "false")
	return agent, projectID
}

const onePixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="

func addPixel(t *testing.T, a *App, projectID string) string {
	t.Helper()
	added := agentCall(t, a, "assets.add", map[string]any{
		"projectId": projectID, "name": "logo.png", "mime": "image/png", "base64": onePixel,
	})
	return added["asset"].(map[string]any)["id"].(string)
}

func TestPatchKeepsOtherFields(t *testing.T) {
	a, projectID := quietProject(t)
	agentCall(t, a, "documents.put", map[string]any{
		"projectId": projectID, "tool": "web-store", "data": map[string]any{"brandName": "Old", "website": "a.example"},
	})
	agentCall(t, a, "documents.patch", map[string]any{
		"projectId": projectID, "tool": "web-store", "fields": map[string]any{"brandName": "New"},
	})
	data, _, err := a.readDocument(projectID, "web-store")
	if err != nil || data["brandName"] != "New" || data["website"] != "a.example" {
		t.Fatalf("%v, %v", data, err)
	}
	if refused := agentCall(t, a, "documents.patch", map[string]any{
		"projectId": projectID, "tool": "compose", "fields": map[string]any{"svg": "<g/>"},
	}); refused["error"] == nil {
		t.Fatal("compose was patched without its checks")
	}
}

func TestOGCardRoundTrip(t *testing.T) {
	a, projectID := quietProject(t)
	agentCall(t, a, "documents.put", map[string]any{
		"projectId": projectID, "tool": "brand", "data": map[string]any{"plate": "#3b2418", "ogAssetId": "a_old"},
	})
	assetID := addPixel(t, a, projectID)
	card := agentCall(t, a, "og.put", map[string]any{
		"projectId": projectID, "title": "Hello", "layers": []any{
			map[string]any{"kind": "rect", "x": 0, "y": 0, "width": 1200, "height": 630, "fill": "#5a0f1c"},
			map[string]any{"kind": "text", "x": 80, "y": 80, "width": 900, "height": 200, "text": "Hello"},
			map[string]any{"id": "mark", "kind": "image", "x": 80, "y": 300, "width": 100, "height": 100, "src": "asset:" + assetID},
		},
	})
	if card["error"] != nil {
		t.Fatal(card["error"])
	}
	picture := card["layers"].([]any)[2].(map[string]any)
	if picture["src"] != "embedded:mark" {
		t.Fatalf("the picture came back as %v", picture["src"])
	}
	// Sending the card back as read keeps its picture.
	again := agentCall(t, a, "og.put", map[string]any{"projectId": projectID, "layers": card["layers"]})
	if again["error"] != nil {
		t.Fatal(again["error"])
	}
	data, _, _ := a.readDocument(projectID, "brand")
	source := savedOGLayers(data)[2].(map[string]any)["src"].(string)
	if source != "data:image/png;base64,"+onePixel {
		t.Fatalf("the picture was lost: %.40s", source)
	}
	if data["plate"] != "#3b2418" || data["ogTitle"] != "Hello" || data["ogAssetId"] != "" {
		t.Fatalf("other fields: %v %v %v", data["plate"], data["ogTitle"], data["ogAssetId"])
	}
}

func TestOGCardRefusesLayersTheEditorCannotDraw(t *testing.T) {
	a, projectID := quietProject(t)
	box := func(extra map[string]any) map[string]any {
		layer := map[string]any{"kind": "rect", "x": 0, "y": 0, "width": 10, "height": 10}
		for key, value := range extra {
			layer[key] = value
		}
		return layer
	}
	for name, layer := range map[string]any{
		"kind":     box(map[string]any{"kind": "star"}),
		"colour":   box(map[string]any{"fill": "red"}),
		"size":     box(map[string]any{"width": 0}),
		"gradient": box(map[string]any{"fillGradient": map[string]any{"start": "#000000"}}),
		"no text":  box(map[string]any{"kind": "text"}),
		"web url":  box(map[string]any{"kind": "image", "src": "https://example.com/a.png"}),
	} {
		if result := agentCall(t, a, "og.put", map[string]any{"projectId": projectID, "layers": []any{layer}}); result["error"] == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestBrandTemplateOnlyChangesTheCard(t *testing.T) {
	a, projectID := quietProject(t)
	agentCall(t, a, "documents.put", map[string]any{
		"projectId": projectID, "tool": "brand", "data": map[string]any{"name": "Kept"},
	})
	saved := agentCall(t, a, "templates.save", map[string]any{"tool": "brand", "name": "Mine", "data": map[string]any{
		"width": 1000, "height": 500, "layers": []any{map[string]any{"id": "a", "kind": "rect"}},
	}})
	id := saved["template"].(map[string]any)["id"]
	if applied := agentCall(t, a, "templates.apply", map[string]any{
		"tool": "brand", "templateId": id, "projectId": projectID,
	}); applied["error"] != nil {
		t.Fatal(applied["error"])
	}
	data, _, _ := a.readDocument(projectID, "brand")
	if data["name"] != "Kept" || len(savedOGLayers(data)) != 1 || optInt(data, "ogWidth") != 1000 {
		t.Fatalf("brand document: %v", data)
	}
}

func TestComposePut(t *testing.T) {
	a, projectID := quietProject(t)
	put := func(svg, mode string) map[string]any {
		return agentCall(t, a, "compose.put", map[string]any{"projectId": projectID, "svg": svg, "mode": mode, "name": `A "mark"`})
	}
	first := put(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" fill="#5a0f1c"/></svg>`, "replace")
	svg, _ := first["svg"].(string)
	for _, want := range []string{`scale(10.000000)`, `data-name="A &#34;mark&#34;"`, `fill="none"><circle`} {
		if !strings.Contains(svg, want) {
			t.Fatalf("missing %s in %s", want, svg)
		}
	}
	second := put(`<rect width="5" height="5"/>`, "add")
	if second["svg"] != svg+`<rect width="5" height="5"/>` {
		t.Fatalf("add gave %v", second["svg"])
	}
	for name, bad := range map[string]string{
		"script":  `<svg><script>alert(1)</script></svg>`,
		"handler": `<g onclick="x()"><rect/></g>`,
		"link":    `<image href="https://example.com/a.png"/>`,
		"broken":  `<svg><g></svg>`,
		"empty":   `<svg viewBox="0 0 1 1"></svg>`,
	} {
		if result := put(bad, "replace"); result["error"] == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestAgentMakesASound(t *testing.T) {
	a, projectID := quietProject(t)
	args := map[string]any{"projectId": projectID, "name": "chime", "voices": []any{
		map[string]any{"wave": "sine", "from": 880, "to": 1320, "ms": 180},
	}}
	first := agentCall(t, a, "sound.create", args)
	second := agentCall(t, a, "sound.create", args)
	if first["error"] != nil || second["error"] != nil {
		t.Fatal(first["error"], second["error"])
	}
	if first["asset"].(map[string]any)["id"] != second["asset"].(map[string]any)["id"] {
		t.Fatal("saving the same sound again made a second file")
	}
	found := agentCall(t, a, "sound.search", map[string]any{"query": "bubble"})
	if len(found["sounds"].([]any)) == 0 {
		t.Fatal("no bubble sounds found")
	}
}

func TestAWriteBasedOnAnOldVersionIsRefused(t *testing.T) {
	a, projectID := quietProject(t)
	url := documentURL(projectID, "web-store")
	write := func(name, base string) error {
		_, err := a.projectsCallFrom(http.MethodPut, url, map[string]any{"data": map[string]any{"brandName": name}}, base)
		return err
	}
	if err := write("first", ""); err != nil {
		t.Fatal(err)
	}
	_, version, _ := a.readDocument(projectID, "web-store")
	time.Sleep(3 * time.Millisecond) // versions are timestamps in milliseconds
	if err := write("second", version); err != nil {
		t.Fatal(err)
	}
	if err := write("stale", version); err == nil {
		t.Fatal("a write based on an old version went through")
	}
}

func TestFollowOpensThePageBeingEdited(t *testing.T) {
	agent, window, projectID, opened := followPair(t, "true")
	startFollower(t, window)
	agentCall(t, agent, "compose.put", map[string]any{"projectId": projectID, "svg": `<rect width="5" height="5"/>`})
	if opened.Load() != 1 || !window.projects.PageOpen(projectID, "compose") {
		t.Fatalf("compose was not opened (opened %d)", opened.Load())
	}
	agentCall(t, agent, "documents.patch", map[string]any{
		"projectId": projectID, "tool": "web-store", "fields": map[string]any{"brandName": "Live"},
	})
	if opened.Load() != 2 || !window.projects.PageOpen(projectID, "web-store") {
		t.Fatalf("web-store was not opened (opened %d)", opened.Load())
	}
}

func TestOGCardWarnsAboutTextThatDoesNotFit(t *testing.T) {
	text := func(words string, height float64) []any {
		return []any{map[string]any{
			"kind": "text", "name": "Headline", "text": words,
			"width": 700.0, "height": height, "fontSize": 84.0, "lineHeight": 1.2,
		}}
	}
	if got := clippedText(text("Drawn by an agent", 120)); len(got) != 1 {
		t.Fatalf("a headline that wraps out of its box was not reported: %v", got)
	}
	if got := clippedText(text("Drawn by an agent", 210)); len(got) != 0 {
		t.Fatalf("a headline that fits was reported: %v", got)
	}
}

func TestSceneEditsSwitchWebStoreToTheirMode(t *testing.T) {
	a, projectID := quietProject(t)
	patch := func(fields map[string]any) any {
		result := agentCall(t, a, "documents.patch", map[string]any{
			"projectId": projectID, "tool": "web-store", "fields": fields,
		})
		return result["data"].(map[string]any)["mode"]
	}
	if mode := patch(map[string]any{"scenes": []any{}}); mode != "compose" {
		t.Fatalf("mode after a scene edit: %v", mode)
	}
	if mode := patch(map[string]any{"crop": map[string]any{"zoom": 1}}); mode != "crop" {
		t.Fatalf("mode after a crop edit: %v", mode)
	}
	if mode := patch(map[string]any{"scenes": []any{}, "mode": "crop"}); mode != "crop" {
		t.Fatalf("the mode the agent asked for was ignored: %v", mode)
	}
}

func TestExpoGenerateKeepsTheConfig(t *testing.T) {
	a, projectID := quietProject(t)
	result := agentCall(t, a, "expo.generate", map[string]any{
		"projectId": projectID, "iconAssetId": addPixel(t, a, projectID),
	})
	if result["error"] != nil {
		t.Fatal(result["error"])
	}
	data, _, _ := a.readDocument(projectID, "expo")
	files := data["generated"].([]any)
	if last := files[len(files)-1].(map[string]any); last["name"] != "expo-assets.config.json" {
		t.Fatalf("the config fragment is missing: %v", last)
	}
}

func TestAnOlderPictureIsNotTheCurrentCard(t *testing.T) {
	data := map[string]any{}
	setOGDraft(data, []any{})
	data["ogAssetId"] = "a_1"
	if ogImageIsCurrent(data) {
		t.Fatal("a picture of an earlier design counted as current")
	}
	data["ogAssetVersion"] = data["ogDraft"].(map[string]any)["version"]
	if !ogImageIsCurrent(data) {
		t.Fatal("the picture of this design was refused")
	}
	old := map[string]any{"ogDraft": map[string]any{"layers": []any{}}, "ogAssetId": "a_1"}
	if !ogImageIsCurrent(old) {
		t.Fatal("a card saved by an earlier version was refused")
	}
}
