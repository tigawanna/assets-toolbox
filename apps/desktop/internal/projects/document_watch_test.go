package projects

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestDocumentWatchReportsOnlyOutsideWrites(t *testing.T) {
	window, handler := newTestProjectsHandler(t)
	agent := NewStore(window.root) // stands in for the stdio MCP process
	projectID := createTestProject(t, handler, "Watched").ID
	put := func(store *Store, editor, name string) {
		t.Helper()
		time.Sleep(3 * time.Millisecond) // versions are timestamps in milliseconds
		request := httptest.NewRequest(http.MethodPut, "/api/projects/"+projectID+"/documents/brand",
			strings.NewReader(`{"data":{"name":"`+name+`"}}`))
		request.Header.Set(DocumentEditorHeader, editor)
		recorder := httptest.NewRecorder()
		store.Handler().ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("put: %d %s", recorder.Code, recorder.Body)
		}
	}
	pages := func() string {
		names := []string{}
		for _, change := range window.documentChanges() {
			names = append(names, change.Page)
		}
		return strings.Join(names, ",")
	}

	window.WatchDocument(projectID, "brand")
	if got := pages(); got != "" {
		t.Fatalf("reported %q with nothing saved", got)
	}
	put(agent, "", "agent")
	if got := pages(); got != "brand" {
		t.Fatalf("an agent's write reported %q", got)
	}
	if got := pages(); got != "" {
		t.Fatalf("reported %q twice", got)
	}
	put(window, "brand", "typed")
	if got := pages(); got != "" {
		t.Fatalf("the page's own write reported %q", got)
	}
	// OG Images edits the same document, so Brand Assets must hear about it.
	put(window, "og", "card")
	if got := pages(); got != "brand" {
		t.Fatalf("a write from OG Images reported %q", got)
	}

	window.WatchDocument(projectID, "og")
	if got := pages(); got != "og" || !window.PageOpen(projectID, "og") {
		t.Fatalf("a newly opened page reported %q", got)
	}
	window.UnwatchDocument(projectID, "og")
	put(agent, "", "again")
	if got := pages(); got != "brand" || window.PageOpen(projectID, "og") {
		t.Fatalf("after closing OG Images: %q", got)
	}
}
