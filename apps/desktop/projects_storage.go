package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// On-disk layout, atomic writes, and loading/saving of project manifests,
// asset indexes and tool documents.

// ---------- filesystem helpers ----------

func (s *projectsStore) indexPath() string {
	return filepath.Join(s.root, "projects.json")
}

func (s *projectsStore) manifestPath(projectID string) string {
	return s.scopePath(projectID).manifestPath()
}

func (s *projectsStore) documentsDir(projectID string) string {
	return s.scopePath(projectID).documentsDir()
}

func (s *projectsStore) documentPath(projectID, tool string) string {
	return s.scopePath(projectID).documentPath(tool)
}

func (s *projectsStore) assetsIndexPath(projectID string) string {
	return s.scopePath(projectID).assetsIndexPath()
}

func (s *projectsStore) blobPath(projectID, hash string) string {
	return s.scopePath(projectID).blobPath(hash)
}

func projectsStamp() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

func atomicProjectsWrite(path string, data []byte) error {
	return atomicProjectsWriteMode(path, data, 0o600)
}

func atomicProjectsWriteMode(path string, data []byte, mode os.FileMode) error {
	directory := filepath.Dir(path)
	if err := os.MkdirAll(directory, 0o755); err != nil {
		return err
	}
	temporary, err := os.CreateTemp(directory, ".projects-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)

	if err := temporary.Chmod(mode); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryPath, path); err != nil {
		return err
	}
	if handle, err := os.Open(directory); err == nil {
		_ = handle.Sync()
		_ = handle.Close()
	}
	return nil
}

func atomicProjectsWriteJSON(path string, value any) error {
	return atomicProjectsWriteJSONMode(path, value, 0o600)
}

func atomicProjectsWriteJSONMode(path string, value any, mode os.FileMode) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return atomicProjectsWriteMode(path, data, mode)
}

func randomProjectsID(prefix string, byteLength int) (string, error) {
	buffer := make([]byte, byteLength)
	if _, err := rand.Read(buffer); err != nil {
		return "", err
	}
	return prefix + hex.EncodeToString(buffer), nil
}

// ---------- loading / saving ----------

func (s *projectsStore) loadIndexLocked() (ProjectIndex, error) {
	if s.root == "" {
		return ProjectIndex{}, errProjectsUnavailable
	}
	data, err := os.ReadFile(s.indexPath())
	if errors.Is(err, os.ErrNotExist) {
		return ProjectIndex{
			SchemaVersion: projectsSchemaVersion,
			Projects:      []ProjectSummary{},
		}, nil
	}
	if err != nil {
		return ProjectIndex{}, err
	}
	var index ProjectIndex
	if err := json.Unmarshal(data, &index); err != nil {
		return ProjectIndex{}, fmt.Errorf("decode projects index: %w", err)
	}
	if index.SchemaVersion == 0 {
		index.SchemaVersion = projectsSchemaVersion
	}
	if index.Projects == nil {
		index.Projects = []ProjectSummary{}
	}
	return index, nil
}

func (s *projectsStore) saveIndexLocked(index ProjectIndex) error {
	return atomicProjectsWriteJSON(s.indexPath(), index)
}

func (s *projectsStore) loadManifestInScope(scope projectScope) (*ProjectManifest, error) {
	data, err := os.ReadFile(scope.manifestPath())
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var manifest ProjectManifest
	if err := json.Unmarshal(data, &manifest); err != nil {
		return nil, fmt.Errorf("decode project manifest: %w", err)
	}
	return &manifest, nil
}

func (s *projectsStore) saveManifestInScope(scope projectScope, manifest ProjectManifest) error {
	manifest.CreatedWith = toolboxAppName
	manifest.Homepage = toolboxHomepage
	return atomicProjectsWriteJSONMode(scope.manifestPath(), manifest, projectsFileMode(scope))
}

func (s *projectsStore) loadAssetIndexInScope(scope projectScope) (AssetIndex, error) {
	data, err := os.ReadFile(scope.assetsIndexPath())
	if errors.Is(err, os.ErrNotExist) {
		return AssetIndex{Assets: []AssetRecord{}, Links: []json.RawMessage{}}, nil
	}
	if err != nil {
		return AssetIndex{}, err
	}
	var index AssetIndex
	if err := json.Unmarshal(data, &index); err != nil {
		return AssetIndex{}, fmt.Errorf("decode asset index: %w", err)
	}
	if index.Assets == nil {
		index.Assets = []AssetRecord{}
	}
	if index.Links == nil {
		index.Links = []json.RawMessage{}
	}
	return index, nil
}

func (s *projectsStore) saveAssetIndexInScope(scope projectScope, index AssetIndex) error {
	if index.Assets == nil {
		index.Assets = []AssetRecord{}
	}
	if index.Links == nil {
		index.Links = []json.RawMessage{}
	}
	return atomicProjectsWriteJSONMode(scope.assetsIndexPath(), index, projectsFileMode(scope))
}

func (s *projectsStore) loadDocumentInScope(scope projectScope, tool string) (*ModuleRecord, error) {
	data, err := os.ReadFile(scope.documentPath(tool))
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var record ModuleRecord
	if err := json.Unmarshal(data, &record); err != nil {
		return nil, fmt.Errorf("decode tool document: %w", err)
	}
	return &record, nil
}

func (s *projectsStore) countToolsInScope(scope projectScope) (int, error) {
	entries, err := os.ReadDir(scope.documentsDir())
	if errors.Is(err, os.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	count := 0
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		if validProjectsTool(strings.TrimSuffix(entry.Name(), ".json")) {
			count++
		}
	}
	return count, nil
}

func (s *projectsStore) summarizeInScope(scope projectScope, manifest ProjectManifest) (ProjectSummary, error) {
	assets, err := s.loadAssetIndexInScope(scope)
	if err != nil {
		return ProjectSummary{}, err
	}
	tools, err := s.countToolsInScope(scope)
	if err != nil {
		return ProjectSummary{}, err
	}
	summary := ProjectSummary{
		ID:        manifest.ID,
		Name:      manifest.Name,
		UpdatedAt: manifest.UpdatedAt,
		Counts:    ProjectCounts{Assets: len(assets.Assets), Tools: tools},
	}
	index, err := s.loadIndexLocked()
	if err == nil {
		for _, existing := range index.Projects {
			if existing.ID == manifest.ID {
				summary.LastOpenedAt = existing.LastOpenedAt
				summary.Path = existing.Path
				break
			}
		}
	}
	return summary, nil
}

// The id-based helpers keep every existing handler working unchanged while
// routing reads and writes through the resolved scope.
func (s *projectsStore) loadManifestLocked(projectID string) (*ProjectManifest, error) {
	if !validProjectID(projectID) {
		return nil, errProjectNotFound
	}
	return s.loadManifestInScope(s.scopePath(projectID))
}

func (s *projectsStore) saveManifestLocked(manifest ProjectManifest) error {
	return s.saveManifestInScope(s.scopePath(manifest.ID), manifest)
}

func (s *projectsStore) loadAssetIndexLocked(projectID string) (AssetIndex, error) {
	return s.loadAssetIndexInScope(s.scopePath(projectID))
}

func (s *projectsStore) saveAssetIndexLocked(projectID string, index AssetIndex) error {
	return s.saveAssetIndexInScope(s.scopePath(projectID), index)
}

func (s *projectsStore) loadDocumentLocked(projectID, tool string) (*ModuleRecord, error) {
	return s.loadDocumentInScope(s.scopePath(projectID), tool)
}

func (s *projectsStore) countToolsLocked(projectID string) (int, error) {
	return s.countToolsInScope(s.scopePath(projectID))
}

func (s *projectsStore) summarizeLocked(manifest ProjectManifest) (ProjectSummary, error) {
	return s.summarizeInScope(s.scopePath(manifest.ID), manifest)
}

func (s *projectsStore) writeBlob(scope projectScope, hash string, contents []byte) error {
	return atomicProjectsWriteMode(scope.blobPath(hash), contents, projectsFileMode(scope))
}

func (s *projectsStore) saveSummaryLocked(summary ProjectSummary) error {
	index, err := s.loadIndexLocked()
	if err != nil {
		return err
	}
	replaced := false
	for i := range index.Projects {
		if index.Projects[i].ID == summary.ID {
			index.Projects[i] = summary
			replaced = true
			break
		}
	}
	if !replaced {
		index.Projects = append(index.Projects, summary)
	}
	return s.saveIndexLocked(index)
}

func (s *projectsStore) touchProjectLocked(projectID string) error {
	manifest, err := s.loadManifestLocked(projectID)
	if err != nil {
		return err
	}
	if manifest == nil {
		return errProjectNotFound
	}
	manifest.UpdatedAt = projectsStamp()
	if err := s.saveManifestLocked(*manifest); err != nil {
		return err
	}
	summary, err := s.summarizeLocked(*manifest)
	if err != nil {
		return err
	}
	return s.saveSummaryLocked(summary)
}

func (s *projectsStore) documentReferencesAssetLocked(projectID, assetID string) (bool, error) {
	entries, err := os.ReadDir(s.documentsDir(projectID))
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(s.documentsDir(projectID), entry.Name()))
		if err != nil {
			return false, err
		}
		if strings.Contains(string(data), assetID) {
			return true, nil
		}
	}
	return false, nil
}
