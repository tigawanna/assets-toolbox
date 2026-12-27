package projects

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func putStudioState(t *testing.T, handler http.Handler, projectID string, fromEditor bool) {
	t.Helper()
	time.Sleep(5 * time.Millisecond) // revisions are millisecond timestamps
	body, err := json.Marshal(map[string]any{"state": studioTestState(0)})
	if err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPut,
		"/api/projects/"+projectID+"/studio/state", strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	if fromEditor {
		request.Header.Set(StudioEditorHeader, "1")
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	requireProjectsStatus(t, recorder, http.StatusOK)
}

func TestStudioWatchReportsWritesFromAnotherProcess(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Watched")
	putStudioState(t, handler, project.ID, false)

	if changes := store.studioChanges(); len(changes) != 0 {
		t.Fatalf("nothing is watched yet, got %v", changes)
	}
	store.WatchStudio(project.ID)
	if changes := store.studioChanges(); len(changes) != 1 {
		t.Fatalf("the first look must report, got %v", changes)
	}
	if changes := store.studioChanges(); len(changes) != 0 {
		t.Fatalf("an idle board must stay quiet, got %v", changes)
	}

	// A separate Store on the same data stands in for the stdio MCP process.
	agent := NewStore(store.root).Handler()
	putStudioState(t, agent, project.ID, false)
	changes := store.studioChanges()
	if len(changes) != 1 || changes[0].ProjectID != project.ID || changes[0].UpdatedAt == "" {
		t.Fatalf("the agent's write was not reported: %v", changes)
	}
	if changes := store.studioChanges(); len(changes) != 0 {
		t.Fatalf("one write must report once, got %v", changes)
	}
}

func TestStudioWatchIgnoresTheEditorsOwnWrites(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Editor")
	putStudioState(t, handler, project.ID, false)
	store.WatchStudio(project.ID)
	store.studioChanges()

	putStudioState(t, handler, project.ID, true)
	if changes := store.studioChanges(); len(changes) != 0 {
		t.Fatalf("the editor's own write came back: %v", changes)
	}
	// MCP calls served inside the window's process carry no editor header.
	putStudioState(t, handler, project.ID, false)
	if changes := store.studioChanges(); len(changes) != 1 {
		t.Fatalf("an in-process MCP write was not reported: %v", changes)
	}
}

func TestStudioWatchStopsWithTheLastBoard(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Two tabs")
	putStudioState(t, handler, project.ID, false)
	store.WatchStudio(project.ID)
	store.WatchStudio(project.ID)
	store.studioChanges()

	store.UnwatchStudio(project.ID)
	putStudioState(t, handler, project.ID, false)
	if changes := store.studioChanges(); len(changes) != 1 {
		t.Fatalf("the second board is still open, got %v", changes)
	}
	store.UnwatchStudio(project.ID)
	putStudioState(t, handler, project.ID, false)
	if changes := store.studioChanges(); len(changes) != 0 {
		t.Fatalf("no board is open, got %v", changes)
	}
}
