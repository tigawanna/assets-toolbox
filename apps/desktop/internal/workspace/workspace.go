package workspace

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

const maxWorkspaceBody = 8 << 20

var errWorkspaceBodyTooLarge = errors.New("Request body exceeds 8 MB")

type WorkspaceViewport struct {
	Zoom float64 `json:"zoom"`
	Tx   float64 `json:"tx"`
	Ty   float64 `json:"ty"`
}

type Document struct {
	ID        string            `json:"id"`
	Name      string            `json:"name"`
	SVG       string            `json:"svg"`
	Viewport  WorkspaceViewport `json:"viewport"`
	UpdatedAt string            `json:"updatedAt"`
}

type Store struct {
	mu   sync.Mutex
	Path string
}

func DefaultPath() string {
	dataDir := os.Getenv("SVG_COMPOSE_DATA")
	if dataDir == "" {
		configDir, err := os.UserConfigDir()
		if err != nil {
			return ""
		}
		dataDir = filepath.Join(configDir, "assets-toolbox", "svg-compose")
	}
	return filepath.Join(dataDir, "workspace.json")
}

func NewStore(path string) *Store {
	return &Store{Path: path}
}

func (s *Store) Load() (*Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.Path == "" {
		return nil, errors.New("workspace data directory is unavailable")
	}

	data, err := os.ReadFile(s.Path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	var document Document
	if err := json.Unmarshal(data, &document); err != nil {
		return nil, fmt.Errorf("decode workspace: %w", err)
	}
	return &document, nil
}

func (s *Store) Save(document Document) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.Path == "" {
		return Document{}, errors.New("workspace data directory is unavailable")
	}
	if len(document.SVG) > maxWorkspaceBody {
		return Document{}, errors.New("Document is too large to save (8 MB limit)")
	}

	document.ID = "draft"
	document.Name = strings.TrimSpace(document.Name)
	if document.Name == "" {
		document.Name = "Untitled"
	}
	document.UpdatedAt = time.Now().UTC().Format("2006-01-02T15:04:05.000Z")

	data, err := json.Marshal(document)
	if err != nil {
		return Document{}, err
	}
	data = append(data, '\n')

	if err := os.MkdirAll(filepath.Dir(s.Path), 0o755); err != nil {
		return Document{}, err
	}
	temporary, err := os.CreateTemp(filepath.Dir(s.Path), ".workspace-*.json")
	if err != nil {
		return Document{}, err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)

	if err := temporary.Chmod(0o600); err != nil {
		temporary.Close()
		return Document{}, err
	}
	if _, err := temporary.Write(data); err != nil {
		temporary.Close()
		return Document{}, err
	}
	if err := temporary.Sync(); err != nil {
		temporary.Close()
		return Document{}, err
	}
	if err := temporary.Close(); err != nil {
		return Document{}, err
	}
	if err := os.Rename(temporaryPath, s.Path); err != nil {
		return Document{}, err
	}
	if directory, err := os.Open(filepath.Dir(s.Path)); err == nil {
		_ = directory.Sync()
		_ = directory.Close()
	}
	return document, nil
}

func decodeWorkspaceDocument(body io.Reader) (Document, error) {
	data, err := io.ReadAll(io.LimitReader(body, maxWorkspaceBody+1))
	if err != nil {
		return Document{}, errors.New("Invalid JSON")
	}
	if len(data) > maxWorkspaceBody {
		return Document{}, errWorkspaceBodyTooLarge
	}

	var payload map[string]json.RawMessage
	if err := json.Unmarshal(data, &payload); err != nil {
		return Document{}, errors.New("Invalid JSON")
	}

	rawDocument, wrapped := payload["document"]
	if !wrapped {
		rawDocument, err = json.Marshal(payload)
		if err != nil {
			return Document{}, errors.New("Invalid JSON")
		}
	}

	var fields map[string]json.RawMessage
	if err := json.Unmarshal(rawDocument, &fields); err != nil {
		return Document{}, errors.New("Invalid JSON")
	}
	rawSVG, ok := fields["svg"]
	if !ok {
		return Document{}, errors.New("svg must be a string")
	}
	var svg string
	if err := json.Unmarshal(rawSVG, &svg); err != nil {
		return Document{}, errors.New("svg must be a string")
	}

	var name string
	if rawName, ok := fields["name"]; ok {
		_ = json.Unmarshal(rawName, &name)
	}

	return Document{
		Name:     name,
		SVG:      svg,
		Viewport: decodeWorkspaceViewport(fields["viewport"]),
	}, nil
}

func decodeWorkspaceViewport(raw json.RawMessage) WorkspaceViewport {
	fallback := WorkspaceViewport{Zoom: 1}
	var values map[string]any
	if len(raw) == 0 || json.Unmarshal(raw, &values) != nil {
		return fallback
	}
	zoom, zoomOK := workspaceNumber(values["zoom"])
	tx, txOK := workspaceNumber(values["tx"])
	ty, tyOK := workspaceNumber(values["ty"])
	if !zoomOK || !txOK || !tyOK {
		return fallback
	}
	return WorkspaceViewport{Zoom: zoom, Tx: tx, Ty: ty}
}

func workspaceNumber(value any) (float64, bool) {
	switch number := value.(type) {
	case float64:
		return number, !math.IsInf(number, 0) && !math.IsNaN(number)
	case string:
		parsed, err := strconv.ParseFloat(strings.TrimSpace(number), 64)
		return parsed, err == nil && !math.IsInf(parsed, 0) && !math.IsNaN(parsed)
	case bool:
		if number {
			return 1, true
		}
		return 0, true
	default:
		return 0, false
	}
}

func (s *Store) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			document, err := s.Load()
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"document": document})
		case http.MethodPut, http.MethodPost:
			document, err := decodeWorkspaceDocument(r.Body)
			if err != nil {
				status := http.StatusBadRequest
				switch {
				case errors.Is(err, errWorkspaceBodyTooLarge):
					status = http.StatusRequestEntityTooLarge
				case err.Error() == "svg must be a string":
					status = http.StatusInternalServerError
				}
				http.Error(w, err.Error(), status)
				return
			}
			saved, err := s.Save(document)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			httpx.WriteJSON(w, http.StatusOK, map[string]any{"document": saved})
		default:
			w.Header().Set("Allow", "GET, PUT, POST")
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
		}
	})
}
