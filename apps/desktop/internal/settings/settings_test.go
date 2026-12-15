package settings

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func newTestSettingsHandler(t *testing.T) (*Store, http.Handler) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	store := NewStore(DefaultPath())
	if store.path == "" {
		t.Fatal("settings path is unavailable")
	}
	return store, store.Handler()
}

func serveSettings(t *testing.T, handler http.Handler, method, body string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, "/api/settings", strings.NewReader(body))
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func TestSettingsPatchPersistsAndMerges(t *testing.T) {
	store, handler := newTestSettingsHandler(t)
	if err := store.Ensure(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(store.path); err != nil {
		t.Fatalf("ensure did not create the settings file: %v", err)
	}

	recorder := serveSettings(t, handler, http.MethodGet, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var initial struct {
		SchemaVersion int                        `json:"schemaVersion"`
		Settings      map[string]json.RawMessage `json:"settings"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &initial); err != nil {
		t.Fatal(err)
	}
	if initial.SchemaVersion != 1 || len(initial.Settings) != 0 {
		t.Fatalf("initial settings = %+v", initial)
	}

	recorder = serveSettings(t, handler, http.MethodPatch,
		`{"values":{"assets-toolbox-theme":"dark","assets-toolbox-ui-scale":1.2}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)
	recorder = serveSettings(t, handler, http.MethodPatch,
		`{"values":{"assets-toolbox-sidebar":"collapsed"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)

	recorder = serveSettings(t, handler, http.MethodGet, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var final struct {
		Settings map[string]json.RawMessage `json:"settings"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &final); err != nil {
		t.Fatal(err)
	}
	if len(final.Settings) != 3 {
		t.Fatalf("settings = %+v", final.Settings)
	}
	if string(final.Settings["assets-toolbox-theme"]) != `"dark"` ||
		string(final.Settings["assets-toolbox-sidebar"]) != `"collapsed"` {
		t.Fatalf("settings = %+v", final.Settings)
	}

	data, err := os.ReadFile(store.path)
	if err != nil {
		t.Fatal(err)
	}
	var onDisk settingsDocument
	if err := json.Unmarshal(data, &onDisk); err != nil {
		t.Fatal(err)
	}
	if len(onDisk.Values) != 3 || onDisk.SchemaVersion != 1 {
		t.Fatalf("on-disk settings = %+v", onDisk)
	}
}

func TestSettingsRejectsInvalidPatch(t *testing.T) {
	_, handler := newTestSettingsHandler(t)
	for name, body := range map[string]string{
		"bad json":      `{"values":`,
		"invalid value": `{"values":{"bad": nope}}`,
	} {
		t.Run(name, func(t *testing.T) {
			recorder := serveSettings(t, handler, http.MethodPatch, body)
			requireProjectsStatus(t, recorder, http.StatusBadRequest)
		})
	}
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
