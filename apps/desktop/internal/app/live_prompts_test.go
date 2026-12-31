package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestLivePromptsStartEitherWayOfWorking(t *testing.T) {
	_, url, _ := liveApp(t, mcpBridgeResult{result: "ok"})
	_, list := livePost(t, url, "", `{"jsonrpc":"2.0","id":1,"method":"prompts/list"}`)
	prompts := list["result"].(map[string]any)["prompts"].([]any)
	if len(prompts) != 2 {
		t.Fatalf("prompts = %v", prompts)
	}
	_, got := livePost(t, url, "",
		`{"jsonrpc":"2.0","id":1,"method":"prompts/get","params":{"name":"quiet","arguments":{"task":"three slides"}}}`)
	text := string(mustJSON(got["result"]))
	if !strings.Contains(text, "quiet: true") || !strings.Contains(text, "The task: three slides") {
		t.Fatalf("prompt = %s", text)
	}
	_, unknown := livePost(t, url, "", `{"jsonrpc":"2.0","id":1,"method":"prompts/get","params":{"name":"nope"}}`)
	if unknown["error"] == nil {
		t.Fatalf("an unknown prompt was answered: %v", unknown)
	}
}

func TestEveryLiveEditCanBeQuiet(t *testing.T) {
	for _, tool := range liveTools() {
		_, quiet := tool.InputSchema["properties"].(map[string]any)["quiet"]
		edits := !strings.Contains("studio_look studio_sizes studio_picture studio_export studio_finish", tool.Name)
		if quiet != edits {
			t.Errorf("%s: quiet = %v, want %v", tool.Name, quiet, edits)
		}
	}
}

func TestQuietCallsDoNotOpenAPage(t *testing.T) {
	agent, window, projectID, opened := followPair(t, "true")
	startFollower(t, window)
	add := func(quiet bool) {
		params, _ := json.Marshal(map[string]any{"name": "assets_toolbox", "arguments": map[string]any{
			"op": "call", "tool": "studio.put_board", "confirm": true, "quiet": quiet,
			"args": map[string]any{
				"projectId": projectID,
				"snapshot":  map[string]any{"board": map[string]any{"id": "board"}, "nodes": []any{}, "assets": []any{}},
			},
		}})
		result, rpcErr := agent.callMCPTool(params, false)
		if rpcErr != nil || result.(map[string]any)["isError"] == true {
			t.Fatalf("%v %v", rpcErr, result)
		}
	}
	add(true)
	if opened.Load() != 0 {
		t.Fatal("a quiet edit opened its page")
	}
	add(false)
	if opened.Load() != 1 {
		t.Fatal("the next edit did not open its page")
	}
}
