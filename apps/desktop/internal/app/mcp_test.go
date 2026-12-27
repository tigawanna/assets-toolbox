package app

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func mcpCall(t *testing.T, handler http.Handler, body string) (*httptest.ResponseRecorder, map[string]any) {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, "/mcp", bytes.NewBufferString(body))
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	var decoded map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &decoded); err != nil {
		t.Fatalf("invalid JSON-RPC response: %v (%s)", err, response.Body.String())
	}
	return response, decoded
}

func mcpText(t *testing.T, response map[string]any) map[string]any {
	t.Helper()
	result, ok := response["result"].(map[string]any)
	if !ok {
		t.Fatalf("missing result: %v", response)
	}
	content, ok := result["content"].([]any)
	if !ok || len(content) == 0 {
		t.Fatalf("missing content: %v", result)
	}
	item, _ := content[0].(map[string]any)
	var decoded map[string]any
	if err := json.Unmarshal([]byte(item["text"].(string)), &decoded); err != nil {
		t.Fatalf("invalid text content: %v", err)
	}
	return decoded
}

func TestMCPInitializeAndToolsList(t *testing.T) {
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	app := New()
	handler := app.mcpHandler()

	_, response := mcpCall(t, handler, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}`)
	if response["error"] != nil {
		t.Fatalf("initialize failed: %v", response)
	}
	result, _ := response["result"].(map[string]any)
	if result["protocolVersion"] != mcpProtocolVersion {
		t.Fatalf("unexpected protocol version: %v", result["protocolVersion"])
	}

	_, response = mcpCall(t, handler, `{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}`)
	result, _ = response["result"].(map[string]any)
	tools, _ := result["tools"].([]any)
	if len(tools) != 1 {
		t.Fatalf("expected one gateway tool, got %d", len(tools))
	}
	tool, _ := tools[0].(map[string]any)
	if tool["name"] != "assets_toolbox" {
		t.Fatalf("unexpected tool: %v", tool["name"])
	}
}

func TestMCPGatewayProjectAndAssetFlow(t *testing.T) {
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	app := New()
	handler := app.mcpHandler()

	call := func(op, tool string, args map[string]any, confirm bool) map[string]any {
		payload := map[string]any{"op": op}
		if tool != "" {
			payload["tool"] = tool
		}
		if args != nil {
			payload["args"] = args
		}
		if confirm {
			payload["confirm"] = true
		}
		body, err := json.Marshal(map[string]any{
			"jsonrpc": "2.0", "id": 1, "method": "tools/call",
			"params": map[string]any{"name": "assets_toolbox", "arguments": payload},
		})
		if err != nil {
			t.Fatal(err)
		}
		_, response := mcpCall(t, handler, string(body))
		if response["error"] != nil {
			t.Fatalf("gateway error: %v", response)
		}
		return mcpText(t, response)
	}

	listing := call("list", "", nil, false)
	tools, _ := listing["tools"].([]any)
	if len(tools) < 10 {
		t.Fatalf("catalog looks too small: %d", len(tools))
	}

	described := call("describe", "projects.create", nil, false)
	if described["id"] != "projects.create" {
		t.Fatalf("unexpected describe result: %v", described)
	}

	brandSchema := call("describe", "brand.generate", nil, false)
	schema, _ := brandSchema["inputSchema"].(map[string]any)
	properties, _ := schema["properties"].(map[string]any)
	for _, key := range []string{"ogEnabled", "ogTitle", "manifestEnabled"} {
		if _, ok := properties[key]; !ok {
			t.Fatalf("brand.generate schema is missing %s", key)
		}
	}

	blocked := call("call", "projects.create", map[string]any{"name": "Geo Kenya"}, false)
	if blocked["error"] == nil {
		t.Fatal("mutating tool should require confirm=true")
	}

	created := call("call", "projects.create", map[string]any{"name": "Geo Kenya"}, true)
	project, _ := created["project"].(map[string]any)
	projectID, _ := project["id"].(string)
	if projectID == "" {
		t.Fatalf("project was not created: %v", created)
	}

	added := call("call", "assets.add", map[string]any{
		"projectId": projectID, "name": "logo.png", "mime": "image/png", "base64": "aGVsbG8=",
	}, true)
	asset, _ := added["asset"].(map[string]any)
	assetID, _ := asset["id"].(string)
	if assetID == "" {
		t.Fatalf("asset was not added: %v", added)
	}

	assets := call("call", "assets.list", map[string]any{"projectId": projectID}, false)
	if len(assets) == 0 {
		t.Fatalf("asset list is empty: %v", assets)
	}

	status := call("status", "", nil, false)
	if status["backend"] != "wails" {
		t.Fatalf("unexpected status: %v", status)
	}
}

func TestMCPBridgeRoundTrip(t *testing.T) {
	app := New()
	app.emit = func(_ context.Context, name string, data ...interface{}) {
		if name != "mcp:request" {
			return
		}
		id, _ := data[0].(string)
		app.mcpBridgeMu.Lock()
		channel := app.mcpBridgeRequests[id]
		app.mcpBridgeMu.Unlock()
		if channel != nil {
			channel <- mcpBridgeResult{result: map[string]any{"ok": true}}
		}
	}
	result, err := app.mcpBridge("studio.get_board", map[string]any{"projectId": "p_test"}, 3*time.Second)
	if err != nil {
		t.Fatalf("bridge failed: %v", err)
	}
	payload, _ := result.(map[string]any)
	if payload["ok"] != true {
		t.Fatalf("unexpected bridge result: %v", payload)
	}
}

func TestMCPRejectsUnknownNestedTool(t *testing.T) {
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	app := New()
	handler := app.mcpHandler()
	body := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"assets_toolbox","arguments":{"op":"call","tool":"nope.nope","args":{}}}}`
	_, response := mcpCall(t, handler, body)
	if mcpText(t, response)["error"] == nil {
		t.Fatal("expected an error for an unknown nested tool")
	}
}

// A board with a few real screenshots is well over 1 MiB of JSON.
func TestMCPPutBoardWithScreenshots(t *testing.T) {
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	app := New()
	handler := app.mcpHandler()

	_, response := mcpCall(t, handler, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"assets_toolbox","arguments":{"op":"call","confirm":true,"tool":"projects.create","args":{"name":"Screens"}}}}`)
	project, _ := mcpText(t, response)["project"].(map[string]any)
	projectID, _ := project["id"].(string)
	if projectID == "" {
		t.Fatalf("no project: %v", response)
	}

	image := "data:image/png;base64," + base64.StdEncoding.EncodeToString(make([]byte, 2<<20))
	request, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": 2, "method": "tools/call",
		"params": map[string]any{"name": "assets_toolbox", "arguments": map[string]any{
			"op": "call", "confirm": true, "tool": "studio.put_board", "args": map[string]any{
				"projectId": projectID,
				"snapshot": map[string]any{
					"board": map[string]any{"id": "board", "name": "Screens"}, "nodes": []any{},
					"assets": []any{map[string]any{"id": "a", "name": "a.png", "mime": "image/png", "data": image}},
				},
			},
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, response = mcpCall(t, handler, string(request)); mcpText(t, response)["error"] != nil {
		t.Fatalf("put_board failed: %v", mcpText(t, response)["error"])
	}

	_, response = mcpCall(t, handler, `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"assets_toolbox","arguments":{"op":"call","tool":"studio.get_board","args":{"projectId":"`+projectID+`"}}}}`)
	snapshot, _ := mcpText(t, response)["snapshot"].(map[string]any)
	assets, _ := snapshot["assets"].([]any)
	if len(assets) != 1 {
		t.Fatalf("want one asset, got %v", snapshot["assets"])
	}
	if asset, _ := assets[0].(map[string]any); asset["data"] != image {
		t.Fatal("the screenshot came back different")
	}
}
