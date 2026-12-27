package settings

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

const settingsAPIPrefix = "/api/settings"

// settingsDocument holds app-wide preferences. The Go layer treats individual
// settings as opaque JSON values; the frontend owns their shape and migrates
// the old localStorage keys into this file on first run.
type settingsDocument struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Values        map[string]json.RawMessage `json:"values"`
}

type Store struct {
	mu   sync.Mutex
	path string
}

func DefaultPath() string {
	return filepath.Join(fsutil.DataRoot(), "settings.json")
}

func NewStore(path string) *Store {
	return &Store{path: path}
}

func (s *Store) Handler() http.Handler {
	return s
}

func (s *Store) Ensure() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.path == "" {
		return fsutil.ErrDataUnavailable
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

func (s *Store) loadLocked() (settingsDocument, error) {
	if s.path == "" {
		return settingsDocument{}, fsutil.ErrDataUnavailable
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

func (s *Store) saveLocked(document settingsDocument) error {
	if document.SchemaVersion == 0 {
		document.SchemaVersion = 1
	}
	if document.Values == nil {
		document.Values = map[string]json.RawMessage{}
	}
	return fsutil.AtomicWriteJSONMode(s.path, document, 0o644)
}

func (s *Store) patch(values map[string]json.RawMessage) (settingsDocument, error) {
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

// Bool reads one true/false setting, or fallback when it is not set.
func (s *Store) Bool(key string, fallback bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	document, err := s.loadLocked()
	if err != nil {
		return fallback
	}
	value, isSet := document.Values[key]
	var on bool
	if !isSet || json.Unmarshal(value, &on) != nil {
		return fallback
	}
	return on
}

func writeSettingsError(w http.ResponseWriter, status int, message string) {
	httpx.WriteJSON(w, status, map[string]string{"error": message})
}

func (s *Store) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if httpx.UnsafeRequestPath(r) || r.URL.Path != settingsAPIPrefix {
		writeSettingsError(w, http.StatusNotFound, "Not found")
		return
	}
	switch r.Method {
	case http.MethodGet:
		document, err := s.loadLocked()
		if err != nil {
			httpx.WriteError(w, http.StatusInternalServerError, err.Error())
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"schemaVersion": document.SchemaVersion,
			"settings":      document.Values,
		})
	case http.MethodPatch:
		var payload struct {
			Values map[string]json.RawMessage `json:"values"`
		}
		if err := httpx.DecodeBody(r.Body, httpx.MaxJSONBody, &payload); err != nil {
			writeSettingsError(w, http.StatusBadRequest, err.Error())
			return
		}
		document, err := s.patch(payload.Values)
		if err != nil {
			writeSettingsError(w, http.StatusBadRequest, err.Error())
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"schemaVersion": document.SchemaVersion,
			"settings":      document.Values,
		})
	default:
		httpx.WriteMethodError(w, "GET, PATCH")
	}
}
