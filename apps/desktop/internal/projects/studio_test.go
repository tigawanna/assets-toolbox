package projects

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

func studioTestState(eventCount int) studioState {
	detail, _ := json.Marshal(map[string]any{
		"patch": map[string]any{"text": "hello"},
		"board": map[string]any{"id": "board", "name": "Untitled", "sliceCount": 1},
		"nodes": []any{map[string]any{"id": "shape-1", "type": "shape"}},
	})
	events := make([]studioEvent, 0, eventCount)
	for i := 1; i <= eventCount; i++ {
		events = append(events, studioEvent{
			ID: fmt.Sprintf("e_%016d", i), Seq: int64(i), Kind: "edit", Label: "Edit copy",
			Detail: string(detail),
		})
	}
	dataURL := "data:image/svg+xml;base64," + base64.StdEncoding.EncodeToString([]byte("<svg/>"))
	assets, _ := json.Marshal([]map[string]any{{
		"id": "asset-1", "name": "icon.svg", "mime": "image/svg+xml", "data": dataURL,
	}})
	return studioState{
		Board:  json.RawMessage(`{"id":"board","name":"Untitled","store":"play","presetId":"phone-portrait","sliceCount":1,"background":"#fff","collections":[]}`),
		Nodes:  json.RawMessage(`[{"id":"shape-1","type":"shape"}]`),
		Assets: assets,
		Events: events,
	}
}

func TestStudioSQLiteAppendStateAndAssets(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Studio DB")

	state := studioTestState(3)
	body, err := json.Marshal(studioAppendRequest{Events: state.Events, State: state})
	if err != nil {
		t.Fatal(err)
	}
	recorder := serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/studio", string(body))
	requireProjectsStatus(t, recorder, http.StatusOK)

	scope, err := store.scopeLocked(project.ID)
	if err != nil {
		t.Fatal(err)
	}
	dbPath := filepath.Join(scope.Root, studioDBName)
	if _, err := os.Stat(dbPath); err != nil {
		t.Fatalf("studio DB was not created: %v", err)
	}
	if _, err := os.Stat(filepath.Join(scope.Root, ".gitignore")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("opening a studio board must not create a .gitignore (err %v)", err)
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects/"+project.ID+"/studio", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var loaded struct {
		State studioState `json:"state"`
		DB    string      `json:"db"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &loaded); err != nil {
		t.Fatal(err)
	}
	if loaded.DB != studioDBName || len(loaded.State.Events) != 3 {
		t.Fatalf("loaded state = %+v, db = %q", loaded.State, loaded.DB)
	}
	// The npx Studio reads event.detail with JSON.parse, so it must stay a
	// JSON object string rather than a double-encoded JSON string.
	var detail map[string]json.RawMessage
	if err := json.Unmarshal([]byte(loaded.State.Events[0].Detail), &detail); err != nil {
		t.Fatalf("event detail is not parseable by the npx tool: %v", err)
	}
	if detail["board"] == nil || detail["nodes"] == nil {
		t.Fatalf("event detail has no snapshot: %s", loaded.State.Events[0].Detail)
	}
	var assets []map[string]any
	if err := json.Unmarshal(loaded.State.Assets, &assets); err != nil {
		t.Fatal(err)
	}
	if len(assets) != 1 || !strings.HasPrefix(fmt.Sprint(assets[0]["data"]), "data:image/svg+xml") {
		t.Fatalf("assets were not hydrated: %+v", assets)
	}
	// On disk the asset is a relative blob link, not an inline data URL.
	db, err := openStudioStore(scope)
	if err != nil {
		t.Fatal(err)
	}
	defer db.close()
	var link string
	if err := db.db.QueryRow(`SELECT data FROM assets WHERE id = 'asset-1'`).Scan(&link); err != nil {
		t.Fatal(err)
	}
	// The npx-compatible table keeps data URLs; the desktop state row keeps
	// the relative blob link.
	if !strings.HasPrefix(link, "data:image/svg+xml") {
		t.Fatalf("npx assets table data = %q", link)
	}
	var storedState string
	if err := db.db.QueryRow(`SELECT assets FROM studio_state WHERE id = 'studio'`).Scan(&storedState); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(storedState, "assets/screenshot-studio/canvas/icon.svg") || strings.Contains(storedState, "data:image") {
		t.Fatalf("studio_state assets = %q", storedState)
	}
	var boards, nodes int
	if err := db.db.QueryRow(`SELECT COUNT(*) FROM boards`).Scan(&boards); err != nil {
		t.Fatal(err)
	}
	if err := db.db.QueryRow(`SELECT COUNT(*) FROM nodes`).Scan(&nodes); err != nil {
		t.Fatal(err)
	}
	if boards != 1 || nodes != 1 {
		t.Fatalf("standalone tables: boards=%d nodes=%d", boards, nodes)
	}
}

func TestStudioKeyframesAndCompaction(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Long history")
	state := studioTestState(studioKeyframeEvery + 5)
	body, _ := json.Marshal(studioAppendRequest{Events: state.Events, State: state})
	recorder := serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/studio", string(body))
	requireProjectsStatus(t, recorder, http.StatusOK)

	recorder = serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/studio/compact", "")
	requireProjectsStatus(t, recorder, http.StatusOK)

	store, err := openStudioStore(nilScopeForTest(project.ID, handler))
	if err != nil {
		t.Fatal(err)
	}
	defer store.close()
	var keyframes int
	if err := store.db.QueryRow(`SELECT COUNT(*) FROM studio_keyframes`).Scan(&keyframes); err != nil {
		t.Fatal(err)
	}
	if keyframes == 0 {
		t.Fatal("no keyframe was written for a long event log")
	}
	var withSnapshot int
	if err := store.db.QueryRow(
		`SELECT COUNT(*) FROM edit_log WHERE instr(detail, '"board"') > 0`).Scan(&withSnapshot); err != nil {
		t.Fatal(err)
	}
	if withSnapshot > studioSnapshotHold+1 {
		t.Fatalf("old snapshots were not compacted: %d", withSnapshot)
	}
	var total int
	if err := store.db.QueryRow(`SELECT COUNT(*) FROM edit_log`).Scan(&total); err != nil {
		t.Fatal(err)
	}
	if total != studioKeyframeEvery+5 {
		t.Fatalf("compaction deleted event rows: %d", total)
	}
	latest, err := store.latestEvents(context.Background(), 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(latest) != 10 || latest[0].Seq != int64(total-9) || latest[9].Seq != int64(total) {
		t.Fatalf("latest events = %+v", latest)
	}
}

func TestStudioImportsLegacyDocument(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Legacy studio")
	state := studioTestState(4)
	body, _ := json.Marshal(map[string]any{"data": state})
	recorder := serveProjects(t, handler, http.MethodPut,
		"/api/projects/"+project.ID+"/documents/studio", string(body))
	requireProjectsStatus(t, recorder, http.StatusOK)

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects/"+project.ID+"/studio", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var loaded struct {
		State studioState `json:"state"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &loaded); err != nil {
		t.Fatal(err)
	}
	if loaded.State.Board == nil || len(loaded.State.Events) != 4 {
		t.Fatalf("legacy studio was not imported: %+v", loaded.State)
	}
}

// nilScopeForTest derives a scope through the store held by the handler's app.
// Tests use the same temp root as newTestProjectsHandler.
func nilScopeForTest(projectID string, handler http.Handler) projectScope {
	store := NewStore(fsutil.DataRoot())
	return store.scopePath(projectID)
}

func TestStudioOfARemovedProjectIsNotFound(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	recorder := serveProjects(t, handler, http.MethodGet, "/api/projects/p_000000000000/studio", "")
	requireProjectsStatus(t, recorder, http.StatusNotFound)
	if !strings.Contains(recorder.Body.String(), errProjectNotFound.Error()) {
		t.Fatalf("unhelpful error: %s", recorder.Body.String())
	}
}
