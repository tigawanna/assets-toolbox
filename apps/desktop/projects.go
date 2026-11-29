package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	projectsAPIPrefix     = "/api/projects"
	projectsSchemaVersion = 1
	maxProjectsJSONBody   = 1 << 20                              // 1 MiB
	maxProjectsAssetBytes = 16 << 20                             // 16 MiB decoded asset
	maxProjectsAssetBody  = (maxProjectsAssetBytes/3+1)*4 + 4096 // base64 upload allowance

	// toolboxDirName is the hidden directory the app creates inside a user's
	// own project folder. It is the only place a folder-backed project writes.
	toolboxDirName = ".assets-toolbox"
)

var (
	errProjectsBodyTooLarge  = errors.New("Request body exceeds 1 MB")
	errProjectsAssetTooLarge = errors.New("Asset exceeds 16 MB")
	errProjectNotFound       = errors.New("Project not found")
	errAssetNotFound         = errors.New("Asset not found")
	errProjectsUnavailable   = errors.New("projects data directory is unavailable")

	projectIDPattern = regexp.MustCompile(`^p_[0-9a-f]{12}$`)
	assetIDPattern   = regexp.MustCompile(`^a_[0-9a-f]{16}$`)
	sha256Pattern    = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

var projectsToolIDs = map[string]bool{
	"compose": true,
	"brand":   true,
	"expo":    true,
	"studio":  true,
	"sound":   true,
	"inspect": true,
}

// ProjectSummary is the lightweight entry stored in projects.json.
type ProjectSummary struct {
	ID           string        `json:"id"`
	Name         string        `json:"name"`
	UpdatedAt    string        `json:"updatedAt"`
	LastOpenedAt string        `json:"lastOpenedAt,omitempty"`
	Path         string        `json:"path,omitempty"`
	Missing      bool          `json:"missing,omitempty"`
	Counts       ProjectCounts `json:"counts"`
}

type ProjectCounts struct {
	Assets int `json:"assets"`
	Tools  int `json:"tools"`
}

// ProjectManifest is the full per-project record stored in project.json.
type ProjectManifest struct {
	ID            string          `json:"id"`
	Name          string          `json:"name"`
	CreatedAt     string          `json:"createdAt"`
	UpdatedAt     string          `json:"updatedAt"`
	SchemaVersion int             `json:"schemaVersion"`
	Settings      ProjectSettings `json:"settings"`
	// Databases maps a tool slug to its SQLite file relative to the toolbox.
	// It lets the npx tools discover and open the same database by path.
	Databases map[string]string `json:"databases,omitempty"`
}

type ProjectSettings struct {
	DefaultOutDir string `json:"defaultOutDir"`
	Theme         string `json:"theme,omitempty"`
}

type ProjectIndex struct {
	SchemaVersion   int              `json:"schemaVersion"`
	Projects        []ProjectSummary `json:"projects"`
	ActiveProjectID string           `json:"activeProjectId"`
}

// ModuleRecord is a tool document. Data is kept as raw JSON so a tool's
// payload round-trips without being reshaped by the native layer.
type ModuleRecord struct {
	ProjectID string          `json:"projectId"`
	Tool      string          `json:"tool"`
	Data      json.RawMessage `json:"data"`
	UpdatedAt string          `json:"updatedAt"`
}

type AssetOrigin struct {
	Tool        string `json:"tool"`
	DerivedFrom string `json:"derivedFrom,omitempty"`
}

type ModuleRef struct {
	Tool  string `json:"tool"`
	Field string `json:"field"`
}

type AssetRecord struct {
	ID        string       `json:"id"`
	ProjectID string       `json:"projectId"`
	Name      string       `json:"name"`
	Mime      string       `json:"mime"`
	Bytes     int64        `json:"bytes"`
	Width     int          `json:"width,omitempty"`
	Height    int          `json:"height,omitempty"`
	Hash      string       `json:"hash"`
	Kind      string       `json:"kind"`
	Origin    *AssetOrigin `json:"origin,omitempty"`
	Tags      []string     `json:"tags"`
	Refs      []ModuleRef  `json:"refs"`
	CreatedAt string       `json:"createdAt"`
}

type AssetIndex struct {
	Assets []AssetRecord     `json:"assets"`
	Links  []json.RawMessage `json:"links"`
}

type addAssetRequest struct {
	Name   string       `json:"name"`
	Mime   string       `json:"mime"`
	Base64 string       `json:"base64"`
	Kind   string       `json:"kind,omitempty"`
	Origin *AssetOrigin `json:"origin,omitempty"`
	Tags   []string     `json:"tags,omitempty"`
	Refs   []ModuleRef  `json:"refs,omitempty"`
	Width  int          `json:"width,omitempty"`
	Height int          `json:"height,omitempty"`
}

type assetMoveRequest struct {
	AssetIDs        []string `json:"assetIds"`
	TargetProjectID string   `json:"targetProjectId"`
	Mode            string   `json:"mode"`
	IncludeDerived  bool     `json:"includeDerived"`
}

type projectSettingsPatch struct {
	DefaultOutDir *string `json:"defaultOutDir"`
	Theme         *string `json:"theme"`
}

type projectPatchRequest struct {
	Name     *string               `json:"name"`
	Settings *projectSettingsPatch `json:"settings"`
}

// projectsStore owns all global project persistence. One mutex covers the
// index, manifests, documents, asset indexes and blob files because a single
// API request can touch several of them at once.
type projectsStore struct {
	mu   sync.Mutex
	root string
}

// projectScope describes where one project's files actually live. A
// folder-backed project lives in <user project dir>/.assets-toolbox; a legacy
// project stays in the app-managed <config>/assets-toolbox/projects/<id>.
// Absolute paths are never written inside the toolbox itself, so a git clone
// of a project stays portable.
type projectScope struct {
	Root         string
	FolderBacked bool
}

func (scope projectScope) manifestPath() string {
	return filepath.Join(scope.Root, "project.json")
}

func (scope projectScope) documentsDir() string {
	return filepath.Join(scope.Root, "documents")
}

func (scope projectScope) documentPath(tool string) string {
	return filepath.Join(scope.documentsDir(), tool+".json")
}

func (scope projectScope) assetsDir() string {
	return filepath.Join(scope.Root, "assets")
}

func (scope projectScope) assetsIndexPath() string {
	return filepath.Join(scope.assetsDir(), "index.json")
}

func (scope projectScope) blobsDir() string {
	return filepath.Join(scope.assetsDir(), "blobs")
}

func (scope projectScope) blobPath(hash string) string {
	if len(hash) < 2 {
		return ""
	}
	return filepath.Join(scope.blobsDir(), hash[:2], hash)
}

func projectsFileMode(scope projectScope) os.FileMode {
	if scope.FolderBacked {
		// Folder-backed files are meant to be committed/shared by git.
		return 0o644
	}
	return 0o600
}

func defaultProjectsRoot() string {
	if dataDir := os.Getenv("ASSETS_TOOLBOX_DATA"); dataDir != "" {
		return dataDir
	}
	configDir, err := os.UserConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(configDir, "assets-toolbox")
}

func newProjectsStore(root string) *projectsStore {
	return &projectsStore{root: root}
}

// canonicalProjectsPath resolves a user-supplied project directory to a clean
// absolute path. Symlinks are resolved so the same folder always maps to one
// project registration, and only directories are accepted.
func canonicalProjectsPath(candidate string) (string, error) {
	if strings.TrimSpace(candidate) == "" {
		return "", errors.New("path is required")
	}
	absolute, err := filepath.Abs(candidate)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(absolute)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", err
	}
	if !info.IsDir() {
		return "", errors.New("path is not a directory")
	}
	return filepath.Clean(resolved), nil
}

// safeToolboxRoot returns <parent>/.assets-toolbox and refuses to follow a
// symlink or a path that would place the toolbox outside the chosen folder.
func safeToolboxRoot(parent string) (string, error) {
	root := filepath.Join(parent, toolboxDirName)
	if info, err := os.Lstat(root); err == nil {
		if info.Mode()&os.ModeSymlink != 0 {
			return "", errors.New("the toolbox folder must not be a symbolic link")
		}
		if !info.IsDir() {
			return "", errors.New("the toolbox path is not a directory")
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}

	cleanParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(root)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
		resolved = root
	}
	relative, err := filepath.Rel(cleanParent, resolved)
	if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return "", errors.New("the toolbox folder must be inside the project folder")
	}
	return root, nil
}

// scopeLocked resolves a project id to its on-disk location. It must be called
// with s.mu held.
func (s *projectsStore) scopeLocked(projectID string) (projectScope, error) {
	if !validProjectID(projectID) {
		return projectScope{}, errProjectNotFound
	}
	if s.root == "" {
		return projectScope{}, errProjectsUnavailable
	}
	index, err := s.loadIndexLocked()
	if err != nil {
		return projectScope{}, err
	}
	for _, summary := range index.Projects {
		if summary.ID != projectID || summary.Path == "" {
			continue
		}
		parent, err := canonicalProjectsPath(summary.Path)
		if err != nil {
			return projectScope{}, err
		}
		root, err := safeToolboxRoot(parent)
		if err != nil {
			return projectScope{}, err
		}
		return projectScope{Root: root, FolderBacked: true}, nil
	}
	return projectScope{Root: filepath.Join(s.root, "projects", projectID)}, nil
}

// scopePath is the non-failing variant used by the existing id-based helpers.
// If a folder-backed project's directory is missing or invalid, writes fall
// back to the app-managed location instead of escaping the chosen folder.
func (s *projectsStore) scopePath(projectID string) projectScope {
	if scope, err := s.scopeLocked(projectID); err == nil {
		return scope
	}
	return projectScope{Root: filepath.Join(s.root, "projects", projectID)}
}

func newProjectsHandler(store *projectsStore) http.Handler {
	return store
}

func (s *projectsStore) activeProjectID() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadIndexLocked()
	if err != nil {
		return ""
	}
	return index.ActiveProjectID
}

func (s *projectsStore) handler() http.Handler {
	return newProjectsHandler(s)
}

// newProjectsModuleMiddleware extends the exact-path module middleware with
// the /api/projects prefix. Existing routes keep their exact-match behavior.
func newProjectsModuleMiddleware(routes map[string]http.Handler, next http.Handler) http.Handler {
	base := newModuleMiddleware(routes, next)
	projects := routes[projectsAPIPrefix]
	if projects == nil {
		return base
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == projectsAPIPrefix || strings.HasPrefix(r.URL.Path, projectsAPIPrefix+"/") {
			projects.ServeHTTP(w, r)
			return
		}
		base.ServeHTTP(w, r)
	})
}

// ---------- validation ----------

func validProjectID(id string) bool {
	return projectIDPattern.MatchString(id) && safeProjectsSegment(id)
}

func validAssetID(id string) bool {
	return assetIDPattern.MatchString(id) && safeProjectsSegment(id)
}

func validProjectsHash(hash string) bool {
	return sha256Pattern.MatchString(hash) && safeProjectsSegment(hash)
}

func validProjectsTool(tool string) bool {
	return projectsToolIDs[tool] && safeProjectsSegment(tool)
}

func safeProjectsSegment(segment string) bool {
	if segment == "" || segment == "." || segment == ".." {
		return false
	}
	if strings.ContainsAny(segment, "/\\\x00") || strings.Contains(segment, "..") {
		return false
	}
	if filepath.IsAbs(segment) || filepath.VolumeName(segment) != "" {
		return false
	}
	return filepath.Clean(segment) == segment
}

func cleanProjectsName(name string) (string, bool) {
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." || strings.ContainsAny(name, "/\\\x00") {
		return "", false
	}
	return name, true
}

func unsafeProjectsRequestPath(r *http.Request) bool {
	escaped := strings.ToLower(r.URL.EscapedPath())
	for _, fragment := range []string{"%2f", "%5c", "%00", "%2e%2e"} {
		if strings.Contains(escaped, fragment) {
			return true
		}
	}
	decoded := r.URL.Path
	if strings.ContainsAny(decoded, "\\\x00") {
		return true
	}
	for _, segment := range strings.Split(decoded, "/") {
		if segment == "." || segment == ".." {
			return true
		}
	}
	return false
}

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

// ---------- HTTP helpers ----------

func writeProjectsJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
}

func writeProjectsError(w http.ResponseWriter, status int, message string) {
	writeProjectsJSON(w, status, map[string]string{"error": message})
}

func writeProjectsMethodError(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	writeProjectsError(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func decodeProjectsBody(body io.Reader, limit int, target any) error {
	data, err := io.ReadAll(io.LimitReader(body, int64(limit)+1))
	if err != nil {
		return errors.New("Invalid JSON")
	}
	if len(data) > limit {
		return errProjectsBodyTooLarge
	}
	if err := json.Unmarshal(data, target); err != nil {
		return errors.New("Invalid JSON")
	}
	return nil
}

func writeProjectsStoreError(w http.ResponseWriter, err error) {
	if errors.Is(err, errProjectNotFound) || errors.Is(err, errAssetNotFound) {
		writeProjectsError(w, http.StatusNotFound, err.Error())
		return
	}
	writeProjectsError(w, http.StatusInternalServerError, err.Error())
}

// ---------- routing ----------

func (s *projectsStore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if unsafeProjectsRequestPath(r) {
		writeProjectsError(w, http.StatusBadRequest, "Invalid path")
		return
	}
	if r.URL.Path != projectsAPIPrefix && !strings.HasPrefix(r.URL.Path, projectsAPIPrefix+"/") {
		writeProjectsError(w, http.StatusNotFound, "Not found")
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, projectsAPIPrefix)
	if rest == "" {
		s.handleProjectsCollection(w, r)
		return
	}
	segments := strings.Split(strings.TrimPrefix(rest, "/"), "/")
	if len(segments) == 0 || segments[0] == "" {
		writeProjectsError(w, http.StatusNotFound, "Not found")
		return
	}
	if len(segments) == 1 {
		switch segments[0] {
		case "discover":
			s.handleProjectsDiscover(w, r)
			return
		case "open-path":
			s.handleOpenProjectPath(w, r)
			return
		}
	}
	projectID := segments[0]
	if !validProjectID(projectID) {
		writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}

	switch len(segments) {
	case 1:
		s.handleProject(w, r, projectID)
	case 2:
		switch segments[1] {
		case "assets":
			s.handleProjectAssets(w, r, projectID)
		case "open":
			s.handleProjectOpen(w, r, projectID)
		case "studio":
			s.handleStudioRoot(w, r, projectID)
		case "move-to-folder":
			s.handleMoveProjectToFolder(w, r, projectID)
		default:
			writeProjectsError(w, http.StatusNotFound, "Not found")
		}
	case 3:
		switch segments[1] {
		case "documents":
			if !validProjectsTool(segments[2]) {
				writeProjectsError(w, http.StatusNotFound, "Unknown tool")
				return
			}
			s.handleProjectDocument(w, r, projectID, segments[2])
		case "studio":
			switch segments[2] {
			case "events":
				s.handleStudioEvents(w, r, projectID)
			case "state":
				s.handleStudioState(w, r, projectID)
			case "compact":
				s.handleStudioCompact(w, r, projectID)
			default:
				writeProjectsError(w, http.StatusNotFound, "Not found")
			}
		case "assets":
			if segments[2] == "move" {
				s.handleAssetMove(w, r, projectID)
				return
			}
			if !validAssetID(segments[2]) {
				writeProjectsError(w, http.StatusNotFound, errAssetNotFound.Error())
				return
			}
			s.handleProjectAsset(w, r, projectID, segments[2])
		default:
			writeProjectsError(w, http.StatusNotFound, "Not found")
		}
	case 4:
		if segments[1] == "assets" && segments[3] == "blob" {
			if !validAssetID(segments[2]) {
				writeProjectsError(w, http.StatusNotFound, errAssetNotFound.Error())
				return
			}
			s.handleAssetBlob(w, r, projectID, segments[2])
			return
		}
		writeProjectsError(w, http.StatusNotFound, "Not found")
	default:
		writeProjectsError(w, http.StatusNotFound, "Not found")
	}
}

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
		if err := os.MkdirAll(scope.blobsDir(), 0o755); err != nil {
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
		if err := os.MkdirAll(scope.blobsDir(), 0o755); err != nil {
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
		blobPath := scope.blobPath(hash)
		if _, err := os.Stat(blobPath); errors.Is(err, os.ErrNotExist) {
			if err := s.writeBlob(scope, hash, contents); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		} else if err != nil {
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

func newUnusedAssetID(used map[string]bool) (string, error) {
	for range 16 {
		assetID, err := randomProjectsID("a_", 8)
		if err != nil {
			return "", err
		}
		if !used[assetID] {
			used[assetID] = true
			return assetID, nil
		}
	}
	return "", errors.New("could not generate an asset id")
}

func (s *projectsStore) handleAssetBlob(w http.ResponseWriter, r *http.Request, projectID, assetID string) {
	if r.Method != http.MethodGet {
		writeProjectsMethodError(w, http.MethodGet)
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
	index, err := s.loadAssetIndexLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	var record *AssetRecord
	for i := range index.Assets {
		if index.Assets[i].ID == assetID {
			record = &index.Assets[i]
			break
		}
	}
	if record == nil {
		writeProjectsError(w, http.StatusNotFound, errAssetNotFound.Error())
		return
	}
	if !validProjectsHash(record.Hash) {
		writeProjectsError(w, http.StatusInternalServerError, "invalid asset hash")
		return
	}
	contents, err := os.ReadFile(s.blobPath(projectID, record.Hash))
	if errors.Is(err, os.ErrNotExist) {
		writeProjectsError(w, http.StatusNotFound, "asset blob not found")
		return
	}
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"base64": base64.StdEncoding.EncodeToString(contents)})
}

func (s *projectsStore) handleProjectAsset(w http.ResponseWriter, r *http.Request, projectID, assetID string) {
	if r.Method != http.MethodDelete {
		writeProjectsMethodError(w, http.MethodDelete)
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
	index, err := s.loadAssetIndexLocked(projectID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	var hash string
	remaining := make([]AssetRecord, 0, len(index.Assets))
	for _, asset := range index.Assets {
		if asset.ID == assetID {
			hash = asset.Hash
			continue
		}
		remaining = append(remaining, asset)
	}
	if hash == "" {
		writeProjectsError(w, http.StatusNotFound, errAssetNotFound.Error())
		return
	}
	index.Assets = remaining
	if err := s.saveAssetIndexLocked(projectID, index); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if validProjectsHash(hash) && !indexHasHash(index, hash) {
		_ = os.Remove(s.blobPath(projectID, hash))
	}
	if err := s.touchProjectLocked(projectID); err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func indexHasHash(index AssetIndex, hash string) bool {
	for _, asset := range index.Assets {
		if asset.Hash == hash {
			return true
		}
	}
	return false
}

func (s *projectsStore) handleAssetMove(w http.ResponseWriter, r *http.Request, sourceID string) {
	if r.Method != http.MethodPost {
		writeProjectsMethodError(w, http.MethodPost)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	var payload assetMoveRequest
	if err := decodeProjectsBody(r.Body, maxProjectsJSONBody, &payload); err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
		return
	}
	if payload.Mode != "copy" && payload.Mode != "move" {
		writeProjectsError(w, http.StatusBadRequest, "mode must be copy or move")
		return
	}
	if !validProjectID(payload.TargetProjectID) {
		writeProjectsError(w, http.StatusBadRequest, "invalid targetProjectId")
		return
	}
	targetID := payload.TargetProjectID
	sourceManifest, err := s.loadManifestLocked(sourceID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if sourceManifest == nil {
		writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}
	targetManifest, err := s.loadManifestLocked(targetID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	if targetManifest == nil {
		writeProjectsError(w, http.StatusNotFound, errProjectNotFound.Error())
		return
	}

	sourceIndex, err := s.loadAssetIndexLocked(sourceID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	byID := make(map[string]AssetRecord, len(sourceIndex.Assets))
	for _, asset := range sourceIndex.Assets {
		byID[asset.ID] = asset
	}
	selected := make(map[string]bool, len(payload.AssetIDs))
	for _, assetID := range payload.AssetIDs {
		if !validAssetID(assetID) {
			writeProjectsError(w, http.StatusBadRequest, "invalid asset id")
			return
		}
		if _, ok := byID[assetID]; !ok {
			writeProjectsError(w, http.StatusNotFound, errAssetNotFound.Error())
			return
		}
		selected[assetID] = true
	}
	if payload.IncludeDerived {
		for changed := true; changed; {
			changed = false
			for _, asset := range sourceIndex.Assets {
				if asset.Origin == nil || asset.Origin.DerivedFrom == "" {
					continue
				}
				if selected[asset.Origin.DerivedFrom] && !selected[asset.ID] {
					selected[asset.ID] = true
					changed = true
				}
			}
		}
	}

	ordered := make([]AssetRecord, 0, len(selected))
	for _, asset := range sourceIndex.Assets {
		if selected[asset.ID] {
			ordered = append(ordered, asset)
		}
	}

	if payload.Mode == "move" {
		for _, asset := range ordered {
			referenced, err := s.documentReferencesAssetLocked(sourceID, asset.ID)
			if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			if referenced {
				writeProjectsError(w, http.StatusConflict, "asset is referenced by a tool document")
				return
			}
		}
	}

	targetIndex, err := s.loadAssetIndexLocked(targetID)
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	used := make(map[string]bool, len(targetIndex.Assets))
	for _, asset := range targetIndex.Assets {
		used[asset.ID] = true
	}
	idMap := make(map[string]string, len(ordered))
	created := make([]AssetRecord, 0, len(ordered))
	for _, asset := range ordered {
		if !validProjectsHash(asset.Hash) {
			writeProjectsStoreError(w, errors.New("invalid asset hash"))
			return
		}
		if sourceID != targetID {
			sourceScope := s.scopePath(sourceID)
			targetScope := s.scopePath(targetID)
			targetBlob := targetScope.blobPath(asset.Hash)
			if _, err := os.Stat(targetBlob); errors.Is(err, os.ErrNotExist) {
				contents, err := os.ReadFile(sourceScope.blobPath(asset.Hash))
				if err != nil {
					writeProjectsStoreError(w, err)
					return
				}
				if err := s.writeBlob(targetScope, asset.Hash, contents); err != nil {
					writeProjectsStoreError(w, err)
					return
				}
			} else if err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		assetID, err := newUnusedAssetID(used)
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}

		copyRecord := asset
		if asset.Origin != nil {
			origin := *asset.Origin
			copyRecord.Origin = &origin
		}
		copyRecord.Tags = append([]string(nil), asset.Tags...)
		copyRecord.Refs = append([]ModuleRef(nil), asset.Refs...)
		copyRecord.ID = assetID
		copyRecord.ProjectID = targetID
		idMap[asset.ID] = assetID
		created = append(created, copyRecord)
	}
	for i := range created {
		if created[i].Origin != nil && created[i].Origin.DerivedFrom != "" {
			if mapped, ok := idMap[created[i].Origin.DerivedFrom]; ok {
				created[i].Origin.DerivedFrom = mapped
			}
		}
	}

	remaining := make([]AssetRecord, 0, len(sourceIndex.Assets))
	for _, asset := range sourceIndex.Assets {
		if !selected[asset.ID] {
			remaining = append(remaining, asset)
		}
	}

	if sourceID == targetID {
		final := append(remaining, created...)
		sourceIndex.Assets = final
		if err := s.saveAssetIndexLocked(sourceID, sourceIndex); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.touchProjectLocked(sourceID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
	} else {
		if payload.Mode == "move" {
			sourceIndex.Assets = remaining
			if err := s.saveAssetIndexLocked(sourceID, sourceIndex); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
			for _, asset := range ordered {
				if !indexHasHash(sourceIndex, asset.Hash) && validProjectsHash(asset.Hash) {
					_ = os.Remove(s.blobPath(sourceID, asset.Hash))
				}
			}
			if err := s.touchProjectLocked(sourceID); err != nil {
				writeProjectsStoreError(w, err)
				return
			}
		}
		targetIndex.Assets = append(targetIndex.Assets, created...)
		if err := s.saveAssetIndexLocked(targetID, targetIndex); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		if err := s.touchProjectLocked(targetID); err != nil {
			writeProjectsStoreError(w, err)
			return
		}
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"assets": created})
}
