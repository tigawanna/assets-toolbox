package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// followPair returns the agent's MCP process and the window's process, sharing
// one data folder. setting is the saved choice ("" for a user who never chose);
// opened counts the pages the window opened.
func followPair(t *testing.T, setting string) (agent, window *App, projectID string, opened *atomic.Int32) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	agent, window = New(), New()
	timing := followTiming{answer: 600 * time.Millisecond, open: 2 * time.Second, settle: 10 * time.Millisecond, session: time.Minute}
	agent.followTiming, window.followTiming = timing, timing

	if setting != "" {
		request := httptest.NewRequest(http.MethodPatch, "/api/settings",
			strings.NewReader(`{"values":{"`+followSetting+`":`+setting+`}}`))
		recorder := httptest.NewRecorder()
		window.settings.Handler().ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("settings: %s", recorder.Body)
		}
	}
	created, err := agent.projectsCall(http.MethodPost, "/api/projects", map[string]any{"name": "Followed"})
	if err != nil {
		t.Fatal(err)
	}
	projectID = created.(map[string]any)["project"].(map[string]any)["id"].(string)

	opened = &atomic.Int32{}
	window.emit = func(_ context.Context, name string, data ...interface{}) {
		if name != agentEditEvent {
			return
		}
		opened.Add(1)
		// The frontend navigates, loads the board and starts watching it.
		time.AfterFunc(150*time.Millisecond, func() {
			edit := data[0].(map[string]any)
			if page := edit["page"].(string); page == "studio" {
				window.projects.WatchStudio(edit["projectId"].(string))
			} else {
				window.projects.WatchDocument(edit["projectId"].(string), page)
			}
		})
	}
	return agent, window, projectID, opened
}

func startFollower(t *testing.T, window *App) {
	t.Helper()
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { newFollower(window).run(ctx); close(done) }()
	t.Cleanup(func() { stop(); <-done })
}

func putBoard(t *testing.T, agent *App, projectID string) time.Duration {
	t.Helper()
	body, err := json.Marshal(map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": "assets_toolbox", "arguments": map[string]any{
			"op": "call", "confirm": true, "tool": "studio.put_board", "args": map[string]any{
				"projectId": projectID,
				"snapshot":  map[string]any{"board": map[string]any{"id": "board"}, "nodes": []any{}, "assets": []any{}},
			},
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	started := time.Now()
	_, response := mcpCall(t, agent.mcpHandler(), string(body))
	if failure := mcpText(t, response)["error"]; failure != nil {
		t.Fatalf("put_board failed: %v", failure)
	}
	return time.Since(started)
}

func TestFollowIsOnByDefault(t *testing.T) {
	agent, window, projectID, opened := followPair(t, "")
	startFollower(t, window)
	putBoard(t, agent, projectID)
	if opened.Load() != 1 {
		t.Fatal("the board was not opened for a user who never touched the setting")
	}
}

func TestFollowOpensTheBoardBeforeTheEdit(t *testing.T) {
	agent, window, projectID, opened := followPair(t, "true")
	startFollower(t, window)

	putBoard(t, agent, projectID)
	if opened.Load() != 1 || !window.projects.StudioOpen(projectID) {
		t.Fatalf("the edit did not wait for the board (opened %d)", opened.Load())
	}
	// The user leaves the board while the agent is still working.
	window.projects.UnwatchStudio(projectID)
	putBoard(t, agent, projectID)
	if opened.Load() != 1 {
		t.Fatal("a later edit in the same run pulled the user back")
	}
	if left, _ := os.ReadDir(followDir()); len(left) != 0 {
		t.Fatalf("handshake files left behind: %v", left)
	}
}

func TestFollowDoesNothingWhenOff(t *testing.T) {
	agent, window, projectID, opened := followPair(t, "false")
	startFollower(t, window)
	putBoard(t, agent, projectID)
	if opened.Load() != 0 {
		t.Fatal("the board was opened with follow mode off")
	}
}

func TestFollowDoesNotBlockAnEditWithoutAWindow(t *testing.T) {
	agent, _, projectID, _ := followPair(t, "true")
	if took := putBoard(t, agent, projectID); took > 2*time.Second {
		t.Fatalf("the edit waited %s for a window that is not running", took)
	}
	if took := putBoard(t, agent, projectID); took > 400*time.Millisecond {
		t.Fatalf("the next edit waited %s again", took)
	}
	if left, _ := os.ReadDir(followDir()); len(left) != 0 {
		t.Fatalf("handshake files left behind: %v", left)
	}
}
