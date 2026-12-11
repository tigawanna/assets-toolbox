package main

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/zalando/go-keyring"
)

// newTestAIService points both providers at one fake upstream.
func newTestAIService(t *testing.T, upstream *httptest.Server) (*aiService, string) {
	t.Helper()
	fallback := filepath.Join(t.TempDir(), "ai-keys.json")
	service := newAIService(newAIKeyStore(fallback), nil)
	for name, provider := range service.providers {
		provider.baseURL = upstream.URL + "/" + name
		service.providers[name] = provider
	}
	service.client = upstream.Client()
	return service, fallback
}

func aiRequest(t *testing.T, handler http.Handler, method, path, body string, header http.Header) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	for name, values := range header {
		for _, value := range values {
			request.Header.Add(name, value)
		}
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func TestAIKeysSaveCheckAndRemove(t *testing.T) {
	keyring.MockInit()
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "Bearer good" || r.Header.Get("x-goog-api-key") == "good" {
			_, _ = w.Write([]byte(`{}`))
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
	}))
	defer upstream.Close()
	service, _ := newTestAIService(t, upstream)
	handler := service.handler()

	if got := aiRequest(t, handler, http.MethodPut, aiKeysPath, `{"provider":"openrouter","key":"bad"}`, nil); got.Code != http.StatusBadRequest {
		t.Fatalf("rejected key saved: %d %s", got.Code, got.Body)
	}
	if got := aiRequest(t, handler, http.MethodPut, aiKeysPath, `{"provider":"openrouter","key":" good "}`, nil); got.Code != http.StatusOK {
		t.Fatalf("save: %d %s", got.Code, got.Body)
	}
	listed := aiRequest(t, handler, http.MethodGet, aiKeysPath, "", nil).Body.String()
	if !strings.Contains(listed, `"openrouter":true`) || !strings.Contains(listed, `"gemini":false`) {
		t.Fatalf("list = %s", listed)
	}
	if strings.Contains(listed, "good") {
		t.Fatalf("key leaked in list: %s", listed)
	}
	if got := aiRequest(t, handler, http.MethodDelete, aiKeysPath+"?provider=openrouter", "", nil); got.Code != http.StatusOK {
		t.Fatalf("delete: %d", got.Code)
	}
	if listed := aiRequest(t, handler, http.MethodGet, aiKeysPath, "", nil).Body.String(); !strings.Contains(listed, `"openrouter":false`) {
		t.Fatalf("after delete = %s", listed)
	}
	if got := aiRequest(t, handler, http.MethodPut, aiKeysPath, `{"provider":"other","key":"good"}`, nil); got.Code != http.StatusBadRequest {
		t.Fatalf("unknown provider: %d", got.Code)
	}
}

func TestAIKeyStoreFallsBackToPrivateFile(t *testing.T) {
	keyring.MockInitWithError(errors.New("no keychain"))
	defer keyring.MockInit()
	path := filepath.Join(t.TempDir(), "data", "ai-keys.json")
	store := newAIKeyStore(path)
	if err := store.set("gemini", "secret"); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("mode = %v", info.Mode().Perm())
	}
	if key, _ := store.get("gemini"); key != "secret" {
		t.Fatalf("get = %q", key)
	}
	if err := store.clear("gemini"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("empty key file not removed: %v", err)
	}
}

func TestAIProxyInjectsKeyAndRefusesOtherRoutes(t *testing.T) {
	keyring.MockInit()
	var seen *http.Request
	var seenBody string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = r
		body, _ := io.ReadAll(r.Body)
		seenBody = string(body)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"images":[]}`))
	}))
	defer upstream.Close()
	service, _ := newTestAIService(t, upstream)
	handler := service.handler()

	// No key yet: refused before anything is sent upstream.
	if got := aiRequest(t, handler, http.MethodPost, aiProxyPrefix+"gemini/v1beta/interactions", `{}`, nil); got.Code != http.StatusUnauthorized || seen != nil {
		t.Fatalf("without key: %d (upstream hit: %v)", got.Code, seen != nil)
	}
	if err := service.keys.set("gemini", "real-key"); err != nil {
		t.Fatal(err)
	}
	header := http.Header{"Content-Type": {"application/json"}, "X-Goog-Api-Key": {"PLACEHOLDER"}, "Cookie": {"a=b"}}
	got := aiRequest(t, handler, http.MethodPost, aiProxyPrefix+"gemini/v1beta/interactions", `{"input":"cat"}`, header)
	if got.Code != http.StatusCreated || got.Body.String() != `{"images":[]}` {
		t.Fatalf("proxied: %d %s", got.Code, got.Body)
	}
	if seen.URL.Path != "/gemini/v1beta/interactions" || seenBody != `{"input":"cat"}` {
		t.Fatalf("upstream saw %s %q", seen.URL.Path, seenBody)
	}
	if seen.Header.Get("x-goog-api-key") != "real-key" || seen.Header.Get("Cookie") != "" {
		t.Fatalf("upstream headers = %v", seen.Header)
	}

	for _, route := range []struct{ method, path string }{
		{http.MethodGet, aiProxyPrefix + "gemini/v1beta/interactions"},
		{http.MethodPost, aiProxyPrefix + "gemini/v1beta/files"},
		{http.MethodPost, aiProxyPrefix + "evil/chat/completions"},
		{http.MethodPost, aiProxyPrefix + "openrouter/chat/completions/../../x"},
	} {
		seen = nil
		if got := aiRequest(t, handler, route.method, route.path, `{}`, nil); got.Code != http.StatusNotFound || seen != nil {
			t.Fatalf("%s %s: %d (upstream hit: %v)", route.method, route.path, got.Code, seen != nil)
		}
	}
}

func TestWithAIRoutesOnlyTakesAIPaths(t *testing.T) {
	ai := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) })
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	handler := withAIRoutes(ai, next)
	if got := aiRequest(t, handler, http.MethodGet, "/api/ai/keys", "", nil); got.Code != http.StatusTeapot {
		t.Fatalf("ai path: %d", got.Code)
	}
	if got := aiRequest(t, handler, http.MethodGet, "/api/aix", "", nil); got.Code != http.StatusNoContent {
		t.Fatalf("other path: %d", got.Code)
	}
}
