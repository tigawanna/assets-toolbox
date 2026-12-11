package main

import (
	"crypto/sha256"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
)

// Opening, discovering, moving and copying project folders on disk.

// handleProjectOpen records which project the UI is using so MCP's status and
// the "this project" copy affordance agree with the frontend's active project.
func (s *projectsStore) handleProjectOpen(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPost {
		writeProjectsError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return
	}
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
	index, err := s.loadIndexLocked()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	index.ActiveProjectID = projectID
	for i := range index.Projects {
		if index.Projects[i].ID == projectID {
			index.Projects[i].LastOpenedAt = projectsStamp()
			break
		}
	}
	if err := s.saveIndexLocked(index); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"projectID": projectID})
}

type projectDiscovery struct {
	Exists     bool            `json:"exists"`
	Registered bool            `json:"registered"`
	Name       string          `json:"name"`
	Project    *ProjectSummary `json:"project,omitempty"`
}

type openProjectPathRequest struct {
	Path   string `json:"path"`
	Create bool   `json:"create"`
}

func (s *projectsStore) summaryForPathLocked(path string) *ProjectSummary {
	index, err := s.loadIndexLocked()
	if err != nil {
		return nil
	}
	for _, summary := range index.Projects {
		if summary.Path == path {
			found := summary
			return &found
		}
	}
	return nil
}

func (s *projectsStore) projectIDRegisteredElsewhereLocked(projectID, path string) bool {
	index, err := s.loadIndexLocked()
	if err != nil {
		return false
	}
	for _, summary := range index.Projects {
		if summary.ID == projectID && summary.Path != path {
			return true
		}
	}
	return false
}

func (s *projectsStore) activateProjectLocked(projectID string) error {
	index, err := s.loadIndexLocked()
	if err != nil {
		return err
	}
	index.ActiveProjectID = projectID
	for i := range index.Projects {
		if index.Projects[i].ID == projectID {
			index.Projects[i].LastOpenedAt = projectsStamp()
		}
	}
	return s.saveIndexLocked(index)
}

func (s *projectsStore) nameForFolder(parent string) string {
	if name, ok := cleanProjectsName(filepath.Base(parent)); ok {
		return name
	}
	return "Project"
}

// handleProjectsDiscover is read-only: the UI uses it to decide whether to
// open an existing toolbox, adopt an unregistered one, or create a new one.
func (s *projectsStore) handleProjectsDiscover(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeProjectsMethodError(w, http.MethodPost)
		return
	}
	var payload struct {
		Path string `json:"path"`
	}
	if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	parent, err := canonicalProjectsPath(payload.Path)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	root, err := safeToolboxRoot(parent)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if registered := s.summaryForPathLocked(parent); registered != nil {
		writeProjectsJSON(w, http.StatusOK, projectDiscovery{
			Exists: true, Registered: true, Name: registered.Name, Project: registered,
		})
		return
	}
	manifest, err := s.loadManifestInScope(projectScope{Root: root, FolderBacked: true})
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if manifest != nil {
		name := s.nameForFolder(parent)
		if cleaned, ok := cleanProjectsName(manifest.Name); ok {
			name = cleaned
		}
		writeProjectsJSON(w, http.StatusOK, projectDiscovery{Exists: true, Name: name})
		return
	}
	writeProjectsJSON(w, http.StatusOK, projectDiscovery{Exists: false, Name: s.nameForFolder(parent)})
}

// handleOpenProjectPath registers (or creates) a toolbox at a user-chosen
// directory and makes it the active project.
func (s *projectsStore) handleOpenProjectPath(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeProjectsMethodError(w, http.MethodPost)
		return
	}
	var payload openProjectPathRequest
	if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	parent, err := canonicalProjectsPath(payload.Path)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	root, err := safeToolboxRoot(parent)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	scope := projectScope{Root: root, FolderBacked: true}

	s.mu.Lock()
	defer s.mu.Unlock()
	if registered := s.summaryForPathLocked(parent); registered != nil {
		if err := s.activateProjectLocked(registered.ID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{"project": registered, "created": false})
		return
	}

	manifest, err := s.loadManifestInScope(scope)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	created := manifest == nil
	if created {
		if !payload.Create {
			writeProjectsError(w, http.StatusNotFound, "No toolbox in this folder")
			return
		}
		projectID, err := randomProjectsID("p_", 6)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		stamp := projectsStamp()
		manifest = &ProjectManifest{
			ID: projectID, Name: s.nameForFolder(parent), CreatedAt: stamp,
			UpdatedAt: stamp, SchemaVersion: projectsSchemaVersion,
			Settings:  ProjectSettings{DefaultOutDir: ""},
			Databases: map[string]string{"studio": studioDBName},
		}
		if err := os.MkdirAll(scope.documentsDir(), 0o755); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := os.MkdirAll(scope.assetsDir(), 0o755); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.saveManifestInScope(scope, *manifest); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.saveAssetIndexInScope(scope, AssetIndex{}); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
	} else {
		if !validProjectID(manifest.ID) {
			writeProjectsError(w, http.StatusBadRequest, "Invalid project manifest in this folder")
			return
		}
		if s.projectIDRegisteredElsewhereLocked(manifest.ID, parent) {
			// A clone carries the original id; give this installation its own so
			// id-based routes stay unambiguous. This is the only manifest edit.
			projectID, err := randomProjectsID("p_", 6)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			manifest.ID = projectID
			if err := s.saveManifestInScope(scope, *manifest); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
	}

	// Cosmetic: a missing README must never stop a project from opening.
	_ = ensureToolboxReadme(scope)

	summary, err := s.summarizeInScope(scope, *manifest)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	summary.Path = parent
	if err := s.saveSummaryLocked(summary); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if err := s.activateProjectLocked(summary.ID); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"project": summary, "created": created})
}

func copyProjectsTree(source, target string) error {
	return filepath.WalkDir(source, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relative, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		destination := filepath.Join(target, relative)
		if entry.IsDir() {
			return os.MkdirAll(destination, 0o755)
		}
		if !entry.Type().IsRegular() {
			return fmt.Errorf("cannot migrate special file %s", path)
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if err := os.MkdirAll(filepath.Dir(destination), 0o755); err != nil {
			return err
		}
		in, err := os.Open(path)
		if err != nil {
			return err
		}
		defer in.Close()
		out, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, info.Mode().Perm())
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, in); err != nil {
			_ = out.Close()
			return err
		}
		return out.Close()
	})
}

func verifyProjectsTreeCopy(source, target string) error {
	return filepath.WalkDir(source, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		relative, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		original, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		copied, err := os.ReadFile(filepath.Join(target, relative))
		if err != nil {
			return err
		}
		if sha256.Sum256(original) != sha256.Sum256(copied) {
			return fmt.Errorf("verification failed for %s", relative)
		}
		return nil
	})
}

// handleMoveProjectToFolder copies an app-managed project into a user-chosen
// project directory. Copy-then-verify-then-delete keeps both copies if anything
// fails, and only the toolbox directory is ever removed.
func (s *projectsStore) handleMoveProjectToFolder(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPost {
		writeProjectsMethodError(w, http.MethodPost)
		return
	}
	var payload struct {
		Path string `json:"path"`
	}
	if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	parent, err := canonicalProjectsPath(payload.Path)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	targetRoot, err := safeToolboxRoot(parent)
	if err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	sourceScope, err := s.scopeLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if sourceScope.FolderBacked {
		writeProjectsError(w, http.StatusBadRequest, "Project is already folder-backed")
		return
	}
	if existing, err := s.loadManifestInScope(projectScope{Root: targetRoot, FolderBacked: true}); err != nil {
		writeProjectsStoreError(w, err)
		return
	} else if existing != nil {
		writeProjectsError(w, http.StatusConflict, "That folder already has a project toolbox")
		return
	}
	manifest, err := s.loadManifestInScope(sourceScope)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if manifest == nil {
		writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	index, err := s.loadIndexLocked()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	var summary ProjectSummary
	found := false
	for i := range index.Projects {
		if index.Projects[i].ID == projectID {
			index.Projects[i].Path = parent
			index.Projects[i].Missing = false
			summary = index.Projects[i]
			found = true
			break
		}
	}
	if !found {
		writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	if err := os.MkdirAll(targetRoot, 0o755); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if err := copyProjectsTree(sourceScope.Root, targetRoot); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if err := verifyProjectsTreeCopy(sourceScope.Root, targetRoot); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	_ = ensureToolboxReadme(projectScope{Root: targetRoot, FolderBacked: true})
	if err := s.saveIndexLocked(index); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if err := os.RemoveAll(sourceScope.Root); err != nil {
		writeProjectsError(w, http.StatusInternalServerError,
			"Data was copied and verified, but the old copy could not be removed: "+err.Error())
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"project": summary})
}
