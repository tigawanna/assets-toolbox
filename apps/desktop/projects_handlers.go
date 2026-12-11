package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// HTTP handlers for the project collection, single projects, documents and assets.

func (s *projectsStore) handleProjectsCollection(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		defer s.mu.Unlock()
		index, err := s.loadIndexLocked()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		// Counts are a cache in projects.json. Recompute them here so tools that
		// save through their own document collections are reflected on the root
		// page without waiting for write-side bookkeeping.
		summaries := make([]ProjectSummary, 0, len(index.Projects))
		for _, cached := range index.Projects {
			manifest, err := s.loadManifestLocked(cached.ID)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			if manifest == nil {
				if cached.Path != "" {
					missing := cached
					missing.Missing = true
					summaries = append(summaries, missing)
				}
				continue
			}
			summary, err := s.summarizeLocked(*manifest)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			if summary.Path != "" {
				if _, err := os.Stat(summary.Path); err != nil {
					summary.Missing = true
				}
			}
			summaries = append(summaries, summary)
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"projects": summaries})
	case http.MethodPost:
		s.mu.Lock()
		defer s.mu.Unlock()
		var payload struct {
			Name string `json:"name"`
		}
		if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
			writeProjectsError(w, http.StatusBadRequest, err.Error())
			return
		}
		name, ok := cleanProjectsName(payload.Name)
		if !ok {
			writeProjectsError(w, http.StatusBadRequest, "name is required")
			return
		}

		projectID, err := randomProjectsID("p_", 6)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		stamp := projectsStamp()
		manifest := ProjectManifest{
			ID:            projectID,
			Name:          name,
			CreatedAt:     stamp,
			UpdatedAt:     stamp,
			SchemaVersion: projectsSchemaVersion,
			Settings:      ProjectSettings{DefaultOutDir: ""},
			Databases:     map[string]string{"studio": studioDBName},
		}
		scope := s.scopePath(projectID)
		if err := os.MkdirAll(scope.documentsDir(), 0o755); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := os.MkdirAll(scope.assetsDir(), 0o755); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.saveManifestInScope(scope, manifest); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.saveAssetIndexInScope(scope, AssetIndex{}); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		summary := ProjectSummary{ID: projectID, Name: name, UpdatedAt: stamp, Counts: ProjectCounts{}}
		if err := s.saveSummaryLocked(summary); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"project": summary})
	default:
		writeProjectsMethodError(w, "GET, POST")
	}
}

func (s *projectsStore) handleProject(w http.ResponseWriter, r *http.Request, projectID string) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"project": manifest})
	case http.MethodPatch:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		var payload projectPatchRequest
		if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
			writeProjectsError(w, http.StatusBadRequest, err.Error())
			return
		}
		if payload.Name != nil {
			name, ok := cleanProjectsName(*payload.Name)
			if !ok {
				writeProjectsError(w, http.StatusBadRequest, "name must not be empty")
				return
			}
			manifest.Name = name
		}
		if payload.Settings != nil {
			if payload.Settings.DefaultOutDir != nil {
				if strings.ContainsRune(*payload.Settings.DefaultOutDir, '\x00') {
					writeProjectsError(w, http.StatusBadRequest, "invalid defaultOutDir")
					return
				}
				manifest.Settings.DefaultOutDir = *payload.Settings.DefaultOutDir
			}
			if payload.Settings.Theme != nil {
				theme := *payload.Settings.Theme
				if theme != "" && theme != "light" && theme != "dark" {
					writeProjectsError(w, http.StatusBadRequest, "theme must be light, dark or empty")
					return
				}
				manifest.Settings.Theme = theme
			}
		}
		manifest.UpdatedAt = projectsStamp()
		if err := s.saveManifestLocked(*manifest); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		summary, err := s.summarizeLocked(*manifest)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.saveSummaryLocked(summary); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"project": summary})
	case http.MethodDelete:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		index, err := s.loadIndexLocked()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		registered := false
		for _, summary := range index.Projects {
			if summary.ID == projectID {
				registered = true
				break
			}
		}
		// A folder-backed project whose directory has moved can still be
		// forgotten from the registry even though its manifest is unreachable.
		if manifest == nil && !registered {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		scope, scopeErr := s.scopeLocked(projectID)
		if scopeErr != nil {
			scope = projectScope{Root: filepath.Join(s.root, "projects", projectID)}
		}
		// Folder-backed projects are inside the user's own directory, so the
		// default is to forget them without deleting any files. Opting into
		// deleteData removes only <project folder>/.assets-toolbox, never the
		// parent project folder.
		if !scope.FolderBacked || r.URL.Query().Get("deleteData") == "true" {
			if err := os.RemoveAll(scope.Root); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		projects := make([]ProjectSummary, 0, len(index.Projects))
		for _, project := range index.Projects {
			if project.ID != projectID {
				projects = append(projects, project)
			}
		}
		index.Projects = projects
		if index.ActiveProjectID == projectID {
			index.ActiveProjectID = ""
		}
		if err := s.saveIndexLocked(index); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		writeProjectsMethodError(w, "GET, PATCH, DELETE")
	}
}

func (s *projectsStore) handleProjectDocument(w http.ResponseWriter, r *http.Request, projectID, tool string) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		document, err := s.loadDocumentLocked(projectID, tool)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"document": document})
	case http.MethodPut:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		var payload map[string]json.RawMessage
		if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
			writeProjectsError(w, http.StatusBadRequest, err.Error())
			return
		}
		rawData, ok := payload["data"]
		if !ok {
			writeProjectsError(w, http.StatusBadRequest, "data is required")
			return
		}
		document := ModuleRecord{
			ProjectID: projectID,
			Tool:      tool,
			Data:      rawData,
			UpdatedAt: projectsStamp(),
		}
		if err := atomicProjectsWriteJSON(s.documentPath(projectID, tool), document); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		// Studio has a SQLite event store; keep the compatibility document and
		// the store in sync when an older client writes through this endpoint.
		if tool == "studio" {
			state, err := studioStateFromDocument(rawData)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			store, err := s.openStudioFor(projectID)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			err = store.putState(context.Background(), state)
			_ = store.close()
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		if err := s.touchProjectLocked(projectID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"document": document})
	default:
		writeProjectsMethodError(w, "GET, PUT")
	}
}

func (s *projectsStore) handleProjectAssets(w http.ResponseWriter, r *http.Request, projectID string) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		if err := s.migrateLegacyAssetsLocked(projectID); err != nil {
			// The old layout keeps working; the move is retried next session.
			fmt.Fprintf(os.Stderr, "assets-toolbox: asset layout migration: %v\n", err)
		}
		index, err := s.loadAssetIndexLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"assets": index.Assets})
	case http.MethodPost:
		s.mu.Lock()
		defer s.mu.Unlock()
		manifest, err := s.loadManifestLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if manifest == nil {
			writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
			return
		}
		var payload addAssetRequest
		if err := decodeProjectsBody(r.Body, maxProjectsAssetBody, &payload); err != nil {
			status := http.StatusBadRequest
			if errors.Is(err, errProjectsBodyTooLarge) {
				status = http.StatusRequestEntityTooLarge
			}
			writeProjectsError(w, status, err.Error())
			return
		}
		name, ok := cleanProjectsName(payload.Name)
		if !ok {
			writeProjectsError(w, http.StatusBadRequest, "name is required")
			return
		}
		contents, err := base64.StdEncoding.Strict().DecodeString(payload.Base64)
		if err != nil {
			writeProjectsError(w, http.StatusBadRequest, "invalid base64 data")
			return
		}
		if len(contents) > maxProjectsAssetBytes {
			writeProjectsError(w, http.StatusRequestEntityTooLarge, errProjectsAssetTooLarge.Error())
			return
		}

		kind := payload.Kind
		if kind == "" {
			kind = "source"
		}
		mime := payload.Mime
		if mime == "" {
			mime = "application/octet-stream"
		}
		if payload.Origin != nil {
			if payload.Origin.Tool != "" && !validProjectsTool(payload.Origin.Tool) {
				writeProjectsError(w, http.StatusBadRequest, "invalid origin tool")
				return
			}
			if payload.Origin.DerivedFrom != "" && !validAssetID(payload.Origin.DerivedFrom) {
				writeProjectsError(w, http.StatusBadRequest, "invalid origin derivedFrom")
				return
			}
		}
		tags := payload.Tags
		if tags == nil {
			tags = []string{}
		}
		refs := payload.Refs
		if refs == nil {
			refs = []ModuleRef{}
		}
		sum := sha256.Sum256(contents)
		hash := hex.EncodeToString(sum[:])

		index, err := s.loadAssetIndexLocked(projectID)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		used := make(map[string]bool, len(index.Assets))
		for _, existing := range index.Assets {
			used[existing.ID] = true
		}
		assetID, err := newUnusedAssetID(used)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		scope := s.scopePath(projectID)
		placed, err := placeAssetFile(scope, assetFolderFor(payload.Origin), name, mime, contents)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}

		record := AssetRecord{
			ID:        assetID,
			ProjectID: projectID,
			Name:      name,
			Mime:      mime,
			Bytes:     int64(len(contents)),
			Width:     payload.Width,
			Height:    payload.Height,
			Hash:      hash,
			Path:      placed,
			Kind:      kind,
			Origin:    payload.Origin,
			Tags:      tags,
			Refs:      refs,
			CreatedAt: projectsStamp(),
		}
		index.Assets = append(index.Assets, record)
		if err := s.saveAssetIndexLocked(projectID, index); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.touchProjectLocked(projectID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"asset": record})
	default:
		writeProjectsMethodError(w, "GET, POST")
	}
}
