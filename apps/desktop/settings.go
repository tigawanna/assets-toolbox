package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const settingsAPIPrefix = "/api/settings"

// settingsDocument holds app-wide preferences. The Go layer treats individual
// settings as opaque JSON values; the frontend owns their shape and migrates
// the old localStorage keys into this file on first run.
type settingsDocument struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Values        map[string]json.RawMessage `json:"values"`
}

type settingsStore struct {
	mu   sync.Mutex
	path string
}

func defaultSettingsPath() string {
	return filepath.Join(defaultProjectsRoot(), "settings.json")
}

func newSettingsStore(path string) *settingsStore {
	return &settingsStore{path: path}
}

func (s *settingsStore) handler() http.Handler {
	return s
}

func (s *settingsStore) ensure() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.path == "" {
		return errProjectsUnavailable
	}
	if _, err := os.Stat(s.path); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return s.saveLocked(settingsDocument{
		SchemaVersion: 1,
		Values:        map[string]json.RawMessage{},
	})
}

func (s *settingsStore) loadLocked() (settingsDocument, error) {
	if s.path == "" {
		return settingsDocument{}, errProjectsUnavailable
	}
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return settingsDocument{SchemaVersion: 1, Values: map[string]json.RawMessage{}}, nil
	}
	if err != nil {
		return settingsDocument{}, err
	}
	var document settingsDocument
	if err := json.Unmarshal(data, &document); err != nil {
		return settingsDocument{}, fmt.Errorf("decode settings: %w", err)
	}
	if document.SchemaVersion == 0 {
		document.SchemaVersion = 1
	}
	if document.Values == nil {
		document.Values = map[string]json.RawMessage{}
	}
	return document, nil
}

func (s *settingsStore) saveLocked(document settingsDocument) error {
	if document.SchemaVersion == 0 {
		document.SchemaVersion = 1
	}
	if document.Values == nil {
		document.Values = map[string]json.RawMessage{}
	}
	return atomicProjectsWriteJSONMode(s.path, document, 0o644)
}

func (s *settingsStore) patch(values map[string]json.RawMessage) (settingsDocument, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	document, err := s.loadLocked()
	if err != nil {
		return settingsDocument{}, err
	}
	for key, value := range values {
		if key == "" || strings.ContainsAny(key, "\x00") || !json.Valid(value) {
			return settingsDocument{}, errors.New("invalid setting")
		}
		document.Values[key] = value
	}
	if err := s.saveLocked(document); err != nil {
		return settingsDocument{}, err
	}
	return document, nil
}

func writeSettingsError(w http.ResponseWriter, status int, message string) {
	writeProjectsJSON(w, status, map[string]string{"error": message})
}

func (s *settingsStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if unsafeProjectsRequestPath(r) || r.URL.Path != settingsAPIPrefix {
		writeSettingsError(w, http.StatusNotFound, "Not found")
		return
	}
	switch r.Method {
	case http.MethodGet:
		document, err := s.loadLocked()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{
			"schemaVersion": document.SchemaVersion,
			"settings":      document.Values,
		})
	case http.MethodPatch:
		var payload struct {
			Values map[string]json.RawMessage `json:"values"`
		}
		if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
			writeSettingsError(w, http.StatusBadRequest, err.Error())
			return
		}
		document, err := s.patch(payload.Values)
		if err != nil {
			writeSettingsError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{
			"schemaVersion": document.SchemaVersion,
			"settings":      document.Values,
		})
	default:
		writeProjectsMethodError(w, "GET, PATCH")
	}
}
