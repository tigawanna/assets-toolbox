package app

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// liveApp is a running live server whose window answers every tool with answer.
func liveApp(t *testing.T, answer mcpBridgeResult) (app *App, url string, asked *[]string) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	t.Setenv(liveMCPPortEnv, "0")
	app = New()
	app.activeModules["mcp"] = true
	asked = &[]string{}
	app.emit = func(_ context.Context, name string, data ...interface{}) {
		if name != "mcp:request" {
			return
		}
		*asked = append(*asked, data[1].(string))
		app.mcpBridgeMu.Lock()
		channel := app.mcpBridgeRequests[data[0].(string)]
		app.mcpBridgeMu.Unlock()
		channel <- answer
	}
	if err := app.startLiveMCP(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(app.shutdown)
	return app, app.liveMCPURL.Load().(string), asked
}

func livePost(t *testing.T, url, origin, body string) (int, map[string]any) {
	t.Helper()
	request, err := http.NewRequest(http.MethodPost, url, bytes.NewBufferString(body))
	if err != nil {
		t.Fatal(err)
	}
	if origin != "" {
		request.Header.Set("Origin", origin)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, _ := io.ReadAll(response.Body)
	var decoded map[string]any
	_ = json.Unmarshal(data, &decoded)
	return response.StatusCode, decoded
}

func liveCall(name, arguments string) string {
	return `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"` + name + `","arguments":` + arguments + `}}`
}

func TestLiveCallMadeDuringStartupWaitsForTheWindow(t *testing.T) {
	app, url, asked := liveApp(t, mcpBridgeResult{result: "ok"})
	app.closeMu.Lock()
	delete(app.activeModules, "mcp")
	app.closeMu.Unlock()
	const wait = 200 * time.Millisecond
	time.AfterFunc(wait, func() {
		app.closeMu.Lock()
		app.activeModules["mcp"] = true
		app.closeMu.Unlock()
	})
	started := time.Now()
	_, response := livePost(t, url, "", liveCall("studio_look", `{}`))
	if response["result"].(map[string]any)["isError"] == true || len(*asked) != 1 {
		t.Fatalf("the call was not answered: %v", response)
	}
	if time.Since(started) < wait {
		t.Fatal("the request was sent before the window was listening")
	}
	if err := New().waitForWindow(0); err == nil {
		t.Fatal("a window that never opens must be reported")
	}
}

func TestLiveMCPOffersItsToolsAndTheGateway(t *testing.T) {
	app, url, _ := liveApp(t, mcpBridgeResult{})
	_, response := livePost(t, url, "", `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}`)
	result := response["result"].(map[string]any)
	if result["protocolVersion"] != "2025-03-26" || !strings.Contains(result["instructions"].(string), "studio_look") {
		t.Fatalf("unexpected initialize result: %v", result)
	}
	_, response = livePost(t, url, "", `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if data, _ := json.Marshal(response); bytes.Contains(data, []byte("null")) {
		t.Fatalf("the tool list has a null, which strict clients refuse: %s", data)
	}
	names := []string{}
	for _, tool := range response["result"].(map[string]any)["tools"].([]any) {
		names = append(names, tool.(map[string]any)["name"].(string))
	}
	if len(names) != len(liveTools())+1 || names[len(names)-1] != "assets_toolbox" {
		t.Fatalf("unexpected tools: %v", names)
	}
	// The headless server has no window, so it must not offer them.
	_, response = mcpCall(t, app.mcpHandler(), liveCall("studio_look", `{}`))
	if response["error"] == nil {
		t.Fatal("the headless server ran a live tool")
	}
}

func TestLiveMCPRefusesWebPages(t *testing.T) {
	_, url, asked := liveApp(t, mcpBridgeResult{})
	status, _ := livePost(t, url, "https://example.com", liveCall("studio_look", `{}`))
	if status != http.StatusForbidden || len(*asked) != 0 {
		t.Fatalf("status %d, window asked for %v", status, *asked)
	}
}

func TestLiveMCPRunsToolsInTheWindow(t *testing.T) {
	_, url, asked := liveApp(t, mcpBridgeResult{result: map[string]any{"layer": "text-1"}})
	_, response := livePost(t, url, "", liveCall("studio_edit_layer", `{"ref":"text-1","x":40}`))
	if mcpText(t, response)["layer"] != "text-1" || len(*asked) != 1 {
		t.Fatalf("unexpected response %v after %v", response, *asked)
	}
}

func TestLiveMCPExplainsBadArguments(t *testing.T) {
	_, url, asked := liveApp(t, mcpBridgeResult{})
	for arguments, want := range map[string]string{
		`{}`:                             "ref is required",
		`{"ref":"a","x":"40"}`:           "x must be a number",
		`{"ref":"a","colour":"red"}`:     "unknown argument colour",
		`{"ref":"a","align":"middle"}`:   "align must be one of left, center, right",
		`{"ref":"a","opacity":3}`:        "opacity must be at most 1",
		`{"ref":"a","points":[{"x":1}]}`: "points[0].y is required",
	} {
		_, response := livePost(t, url, "", liveCall("studio_edit_layer", arguments))
		if got := mcpText(t, response)["error"]; got != want {
			t.Errorf("%s: got %v, want %q", arguments, got, want)
		}
	}
	if len(*asked) != 0 {
		t.Fatalf("bad arguments reached the window: %v", *asked)
	}
}

func TestMCPLogLeavesOutLargeValues(t *testing.T) {
	short := shortenLogArgs(map[string]any{
		"op":   "call",
		"args": map[string]any{"projectId": "p_1", "snapshot": map[string]any{"data": strings.Repeat("a", 5000)}},
	})
	nested := short["args"].(map[string]any)
	if nested["projectId"] != "p_1" || nested["snapshot"] != "(5 KB left out)" {
		t.Fatalf("unexpected log arguments: %v", nested)
	}
}

func TestLiveGroupIsCheckedStepByStepBeforeItRuns(t *testing.T) {
	_, url, asked := liveApp(t, mcpBridgeResult{result: map[string]any{"steps": []any{}}})
	failed := func(steps, want string) {
		t.Helper()
		_, response := livePost(t, url, "", liveCall("studio_group", `{"steps":`+steps+`}`))
		result := response["result"].(map[string]any)
		text := result["content"].([]any)[0].(map[string]any)["text"].(string)
		if result["isError"] != true || !strings.Contains(text, want) {
			t.Fatalf("steps %s: got %s, want %q", steps, text, want)
		}
	}
	good := `{"tool":"studio_add_layer","args":{"kind":"headline"}}`
	failed(`[]`, "1 to 20")
	failed(`[`+strings.Repeat(good+",", liveGroupLimit)+good+`]`, "1 to 20")
	failed(`[`+good+`,{"tool":"studio_edit_layer","args":{"ref":"$1","sizzle":1}}]`, "step 2 (studio_edit_layer): unknown argument sizzle")
	failed(`[{"tool":"studio_group"}]`, "must be one of")
	if len(*asked) != 0 {
		t.Fatalf("a bad group reached the board: %v", *asked)
	}
	_, response := livePost(t, url, "", liveCall("studio_group", `{"steps":[`+good+`,{"tool":"studio_edit_layer","args":{"ref":"$1","y":5}}]}`))
	if response["result"].(map[string]any)["isError"] != false || len(*asked) != 1 {
		t.Fatalf("a good group did not run: %v", response)
	}
}

func TestLivePictureIsSentAsAnImage(t *testing.T) {
	_, url, _ := liveApp(t, mcpBridgeResult{result: map[string]any{
		"slices": "1", "picture": map[string]any{"mime": "image/jpeg", "data": "AAAA"},
	}})
	_, response := livePost(t, url, "", liveCall("studio_picture", `{"slice":1}`))
	content := response["result"].(map[string]any)["content"].([]any)
	if len(content) != 2 {
		t.Fatalf("unexpected content: %v", content)
	}
	text, image := content[0].(map[string]any)["text"].(string), content[1].(map[string]any)
	if text != `{"slices":"1"}` || image["type"] != "image" || image["mimeType"] != "image/jpeg" || image["data"] != "AAAA" {
		t.Fatalf("unexpected content: %v", content)
	}
}
