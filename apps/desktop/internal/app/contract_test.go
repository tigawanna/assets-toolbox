package app

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// The frontend talks to these endpoints and events through hand-written
// TypeScript types. This test records what Go actually sends into a fixture
// that frontend/src/lib/contracts.test.ts type-checks and decodes, so a key
// renamed on either side fails a test instead of failing at runtime (as the
// dataURL/dataUrl mismatch once did).
//
// Regenerate after an intentional change: UPDATE_CONTRACTS=1 go test -tags gtk3 -run Contract .
const filesContractPath = "../../frontend/src/test/contracts/files.json"

// stableModTimes pins file modification times: they change on every run, and
// the fixture must not.
func stableModTimes(body any) any {
	payload, ok := body.(map[string]any)
	if !ok {
		return body
	}
	entries, ok := payload["entries"].([]any)
	if !ok {
		return body
	}
	for _, entry := range entries {
		if item, ok := entry.(map[string]any); ok {
			if _, ok := item["modified"]; ok {
				item["modified"] = 0
			}
		}
	}
	return payload
}

func TestFilesContractMatchesFixture(t *testing.T) {
	app, home := newTestFileApp(t)
	svg := []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`)
	picture := filepath.Join(home, "Pictures", "logo.svg")
	if err := os.WriteFile(picture, svg, 0o644); err != nil {
		t.Fatal(err)
	}

	get := func(url string) any {
		t.Helper()
		recorder := httptest.NewRecorder()
		app.filesHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, url, nil))
		if recorder.Code != http.StatusOK {
			t.Fatalf("GET %s = %d: %s", url, recorder.Code, recorder.Body.String())
		}
		var body any
		if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}

	dropped, err := json.Marshal(ReadDroppedFiles([]string{picture, filepath.Join(home, "notes.txt")}, 12, 34))
	if err != nil {
		t.Fatal(err)
	}
	var droppedBody any
	if err := json.Unmarshal(dropped, &droppedBody); err != nil {
		t.Fatal(err)
	}

	contract := map[string]any{
		"roots":   get("/api/files/roots"),
		"list":    stableModTimes(get("/api/files/list?root=pictures&path=")),
		"read":    get("/api/files/read?root=pictures&path=logo.svg"),
		"dropped": map[string]any{"event": FilesDroppedEvent, "payload": droppedBody},
	}
	actual, err := json.MarshalIndent(contract, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	// Temp directories differ per run; keep the fixture stable.
	actual = bytes.ReplaceAll(actual, []byte(home), []byte("$HOME"))
	actual = append(actual, '\n')

	if os.Getenv("UPDATE_CONTRACTS") != "" {
		if err := os.MkdirAll(filepath.Dir(filesContractPath), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filesContractPath, actual, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	expected, err := os.ReadFile(filesContractPath)
	if err != nil {
		t.Fatalf("%v (run with UPDATE_CONTRACTS=1 to create it)", err)
	}
	// Compare values, not bytes: the repo formatter may re-wrap the fixture.
	var want, got any
	if err := json.Unmarshal(expected, &want); err != nil {
		t.Fatalf("fixture is not valid JSON: %v", err)
	}
	if err := json.Unmarshal(actual, &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(want, got) {
		t.Fatalf("files API contract changed; review the diff, update the TS types, then rerun with UPDATE_CONTRACTS=1\n--- want\n%s\n--- got\n%s", expected, actual)
	}
}
