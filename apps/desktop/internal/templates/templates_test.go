package templates

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
)

var testTemplateIDPattern = regexp.MustCompile(`^t_[0-9a-f]{12}$`)

func newTestTemplatesHandler(t *testing.T) (*Store, http.Handler) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	store := NewStore(DefaultPath())
	if store.path == "" {
		t.Fatal("templates path is unavailable")
	}
	return store, store.Handler()
}

func serveTemplates(t *testing.T, handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func TestTemplatesSaveListDelete(t *testing.T) {
	store, handler := newTestTemplatesHandler(t)
	if err := store.Ensure(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(store.path); err != nil {
		t.Fatalf("ensure did not create the template file: %v", err)
	}

	recorder := serveTemplates(t, handler, http.MethodGet, "/api/templates", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"templates":[]}` {
		t.Fatalf("empty list = %s", body)
	}

	recorder = serveTemplates(t, handler, http.MethodPost, "/api/templates",
		`{"tool":"brand","name":"  Terracotta  ","description":"OG look","data":{"accent":"#dd8558"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var saved struct {
		Template TemplateRecord `json:"template"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if !testTemplateIDPattern.MatchString(saved.Template.ID) || saved.Template.Name != "Terracotta" {
		t.Fatalf("saved template = %+v", saved.Template)
	}
	if saved.Template.Description != "OG look" || saved.Template.CreatedAt == "" {
		t.Fatalf("saved template = %+v", saved.Template)
	}

	recorder = serveTemplates(t, handler, http.MethodGet, "/api/templates?tool=brand", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var listed struct {
		Templates []TemplateRecord `json:"templates"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	if len(listed.Templates) != 1 || listed.Templates[0].ID != saved.Template.ID {
		t.Fatalf("brand templates = %+v", listed.Templates)
	}

	recorder = serveTemplates(t, handler, http.MethodGet, "/api/templates?tool=studio", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"templates":[]}` {
		t.Fatalf("studio list = %s", body)
	}

	recorder = serveTemplates(t, handler, http.MethodDelete,
		"/api/templates/"+saved.Template.ID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	recorder = serveTemplates(t, handler, http.MethodGet, "/api/templates", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"templates":[]}` {
		t.Fatalf("list after delete = %s", body)
	}
}

func TestTemplatesValidation(t *testing.T) {
	_, handler := newTestTemplatesHandler(t)

	for name, body := range map[string]string{
		"unknown tool": `{"tool":"sound","name":"X","data":{}}`,
		"empty name":   `{"tool":"brand","name":"","data":{}}`,
		"bad json":     `{"tool":"brand","name":"X","data":`,
	} {
		t.Run(name, func(t *testing.T) {
			recorder := serveTemplates(t, handler, http.MethodPost, "/api/templates", body)
			requireProjectsStatus(t, recorder, http.StatusBadRequest)
		})
	}

	oversized := fmt.Sprintf(`{"tool":"brand","name":"X","data":{"blob":%q}}`,
		strings.Repeat("x", maxTemplatesJSONBody))
	recorder := serveTemplates(t, handler, http.MethodPost, "/api/templates", oversized)
	requireProjectsStatus(t, recorder, http.StatusRequestEntityTooLarge)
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
