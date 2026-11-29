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

const (
	templatesAPIPrefix     = "/api/templates"
	templatesSchemaVersion = 1
	maxTemplatesJSONBody   = 8 << 20 // 8 MiB per template payload
)

var (
	errTemplateNotFound    = errors.New("Template not found")
	errTemplateTooLarge    = errors.New("Template data exceeds 8 MB")
	errInvalidTemplateTool = errors.New("tool must be brand or studio")
)

// TemplateRecord is a global template shared by every project in an install.
// Data is raw JSON so a tool's own representation round-trips untouched.
type TemplateRecord struct {
	ID          string          `json:"id"`
	Tool        string          `json:"tool"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Data        json.RawMessage `json:"data"`
	CreatedAt   string          `json:"createdAt"`
}

type templateIndex struct {
	SchemaVersion int              `json:"schemaVersion"`
	Templates     []TemplateRecord `json:"templates"`
}

type templateInput struct {
	Tool        string          `json:"tool"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Data        json.RawMessage `json:"data"`
}

// templatesStore keeps global templates in one JSON file. It replaces the
// old WebView-owned IndexedDB store so templates are visible to MCP without a
// bridge and sit alongside the rest of the app's global data.
type templatesStore struct {
	mu   sync.Mutex
	path string
}

func defaultTemplatesPath() string {
	return filepath.Join(defaultProjectsRoot(), "templates", "index.json")
}

func newTemplatesStore(path string) *templatesStore {
	return &templatesStore{path: path}
}

func (s *templatesStore) handler() http.Handler {
	return s
}

func (s *templatesStore) ensure() error {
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
	return s.saveLocked(templateIndex{
		SchemaVersion: templatesSchemaVersion,
		Templates:     []TemplateRecord{},
	})
}

func (s *templatesStore) loadLocked() (templateIndex, error) {
	if s.path == "" {
		return templateIndex{}, errProjectsUnavailable
	}
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return templateIndex{
			SchemaVersion: templatesSchemaVersion,
			Templates:     []TemplateRecord{},
		}, nil
	}
	if err != nil {
		return templateIndex{}, err
	}
	var index templateIndex
	if err := json.Unmarshal(data, &index); err != nil {
		return templateIndex{}, fmt.Errorf("decode templates: %w", err)
	}
	if index.SchemaVersion == 0 {
		index.SchemaVersion = templatesSchemaVersion
	}
	if index.Templates == nil {
		index.Templates = []TemplateRecord{}
	}
	return index, nil
}

func (s *templatesStore) saveLocked(index templateIndex) error {
	if index.SchemaVersion == 0 {
		index.SchemaVersion = templatesSchemaVersion
	}
	if index.Templates == nil {
		index.Templates = []TemplateRecord{}
	}
	return atomicProjectsWriteJSONMode(s.path, index, 0o644)
}

func validTemplateTool(tool string) bool {
	return tool == "brand" || tool == "studio" || tool == "asset"
}

func cleanTemplateName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	if name == "" || strings.ContainsAny(name, "\x00") {
		return "", false
	}
	return name, true
}

func (s *templatesStore) list(tool string) ([]TemplateRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadLocked()
	if err != nil {
		return nil, err
	}
	templates := make([]TemplateRecord, 0, len(index.Templates))
	for _, template := range index.Templates {
		if tool == "" || template.Tool == tool {
			templates = append(templates, template)
		}
	}
	return templates, nil
}

func (s *templatesStore) get(id string) (TemplateRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadLocked()
	if err != nil {
		return TemplateRecord{}, err
	}
	for _, template := range index.Templates {
		if template.ID == id {
			return template, nil
		}
	}
	return TemplateRecord{}, errTemplateNotFound
}

func (s *templatesStore) save(input templateInput) (TemplateRecord, error) {
	name, ok := cleanTemplateName(input.Name)
	if !ok {
		return TemplateRecord{}, errors.New("name is required")
	}
	if !validTemplateTool(input.Tool) {
		return TemplateRecord{}, errInvalidTemplateTool
	}
	if len(input.Data) == 0 || len(input.Data) > maxTemplatesJSONBody {
		return TemplateRecord{}, errTemplateTooLarge
	}
	if !json.Valid(input.Data) {
		return TemplateRecord{}, errors.New("template data must be JSON")
	}

	id, err := randomProjectsID("t_", 6)
	if err != nil {
		return TemplateRecord{}, err
	}
	record := TemplateRecord{
		ID:          id,
		Tool:        input.Tool,
		Name:        name,
		Description: input.Description,
		Data:        input.Data,
		CreatedAt:   projectsStamp(),
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadLocked()
	if err != nil {
		return TemplateRecord{}, err
	}
	index.Templates = append(index.Templates, record)
	if err := s.saveLocked(index); err != nil {
		return TemplateRecord{}, err
	}
	return record, nil
}

func (s *templatesStore) delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadLocked()
	if err != nil {
		return err
	}
	remaining := make([]TemplateRecord, 0, len(index.Templates))
	for _, template := range index.Templates {
		if template.ID != id {
			remaining = append(remaining, template)
		}
	}
	index.Templates = remaining
	return s.saveLocked(index)
}

func writeTemplatesError(w http.ResponseWriter, status int, message string) {
	writeProjectsJSON(w, status, map[string]string{"error": message})
}

func writeTemplatesStoreError(w http.ResponseWriter, err error) {
	if errors.Is(err, errTemplateNotFound) {
		writeTemplatesError(w, http.StatusNotFound, err.Error())
		return
	}
	writeTemplatesError(w, http.StatusInternalServerError, err.Error())
}

func (s *templatesStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if unsafeProjectsRequestPath(r) {
		writeTemplatesError(w, http.StatusBadRequest, "Invalid path")
		return
	}
	path := r.URL.Path
	if path != templatesAPIPrefix && !strings.HasPrefix(path, templatesAPIPrefix+"/") {
		writeTemplatesError(w, http.StatusNotFound, "Not found")
		return
	}
	rest := strings.TrimPrefix(path, templatesAPIPrefix)
	if rest == "" || rest == "/" {
		switch r.Method {
		case http.MethodGet:
			templates, err := s.list(r.URL.Query().Get("tool"))
			if err != nil {
				writeTemplatesStoreError(w, err)
				return
			}
			writeProjectsJSON(w, http.StatusOK, map[string]any{"templates": templates})
		case http.MethodPost:
			var input templateInput
			if err := decodeProjectsBody(r.Body, maxTemplatesJSONBody, &input); err != nil {
				status := http.StatusBadRequest
				if errors.Is(err, errProjectsBodyTooLarge) {
					status = http.StatusRequestEntityTooLarge
				}
				writeTemplatesError(w, status, err.Error())
				return
			}
			record, err := s.save(input)
			if err != nil {
				writeTemplatesError(w, http.StatusBadRequest, err.Error())
				return
			}
			writeProjectsJSON(w, http.StatusOK, map[string]any{"template": record})
		default:
			writeProjectsMethodError(w, "GET, POST")
		}
		return
	}

	segments := strings.Split(strings.TrimPrefix(rest, "/"), "/")
	if len(segments) != 1 || segments[0] == "" || r.Method != http.MethodDelete {
		writeProjectsMethodError(w, "DELETE")
		return
	}
	if err := s.delete(segments[0]); err != nil {
		writeTemplatesStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"ok": true})
}
