package app

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects"
)

// Projects API helpers for app tests; the projects package keeps its own copies.

func newTestProjectsHandler(t *testing.T) (*projects.Store, http.Handler) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	if fsutil.DataRoot() == "" {
		t.Fatal("projects root is unavailable")
	}
	store := projects.NewStore(fsutil.DataRoot())
	return store, store.Handler()
}

func serveProjects(t *testing.T, handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func requireProjectsStatus(t *testing.T, recorder *httptest.ResponseRecorder, want int) {
	t.Helper()
	if recorder.Code != want {
		t.Fatalf("status = %d, want %d; body = %s", recorder.Code, want, recorder.Body.String())
	}
	if contentType := recorder.Header().Get("Content-Type"); !strings.HasPrefix(contentType, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", contentType)
	}
}

func createTestProject(t *testing.T, handler http.Handler, name string) projects.ProjectSummary {
	t.Helper()
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects", fmt.Sprintf(`{"name":%q}`, name))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Project projects.ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	return response.Project
}

func listTestAssets(t *testing.T, handler http.Handler, projectID string) []projects.AssetRecord {
	t.Helper()
	recorder := serveProjects(t, handler, http.MethodGet, "/api/projects/"+projectID+"/assets", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Assets []projects.AssetRecord `json:"assets"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	return response.Assets
}
