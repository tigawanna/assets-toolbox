package projects

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

const (
	projectsAPIPrefix     = "/api/projects"
	projectsSchemaVersion = 1
	MaxAssetBytes         = 16 << 20                     // 16 MiB decoded asset
	maxProjectsAssetBody  = (MaxAssetBytes/3+1)*4 + 4096 // base64 upload allowance

	// toolboxDirName is the hidden directory the app creates inside a user's
	// own project folder. It is the only place a folder-backed project writes.
	toolboxDirName = ".assets-toolbox"
)

var (
	errProjectsAssetTooLarge = errors.New("Asset exceeds 16 MB")
	errProjectNotFound       = errors.New("Project not found")
	errAssetNotFound         = errors.New("Asset not found")

	projectIDPattern = regexp.MustCompile(`^p_[0-9a-f]{12}$`)
	assetIDPattern   = regexp.MustCompile(`^a_[0-9a-f]{16}$`)
	sha256Pattern    = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

var projectsToolIDs = map[string]bool{
	"compose":   true,
	"brand":     true,
	"expo":      true,
	"studio":    true,
	"web-store": true,
	"sound":     true,
	"inspect":   true,
	"ai":        true,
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

// Where someone who finds a project folder can get the app that opens it.
const (
	toolboxAppName  = "Assets Toolbox"
	toolboxHomepage = "https://tigawanna.github.io/assets-toolbox/"
)

// ProjectManifest is the full per-project record stored in project.json.
type ProjectManifest struct {
	// CreatedWith and Homepage come first so anyone opening project.json by
	// hand sees which app it belongs to. They are set on every save.
	CreatedWith   string          `json:"createdWith,omitempty"`
	Homepage      string          `json:"homepage,omitempty"`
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
	ID        string `json:"id"`
	ProjectID string `json:"projectId"`
	Name      string `json:"name"`
	Mime      string `json:"mime"`
	Bytes     int64  `json:"bytes"`
	Width     int    `json:"width,omitempty"`
	Height    int    `json:"height,omitempty"`
	Hash      string `json:"hash"`
	// Path is the file under the toolbox root (assets/<tool>/<name>.<ext>).
	// Empty for assets saved before the readable layout; see asset_files.go.
	Path      string       `json:"path,omitempty"`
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
	// Replace overwrites an existing asset with the same name and origin tool
	// instead of adding a new one, so re-saving an icon you are still working
	// on keeps one file holding the latest version (undo in the editor is the
	// way back to an older one).
	Replace bool `json:"replace,omitempty"`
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

// Store owns all global project persistence. One mutex covers the
// index, manifests, documents, asset indexes and blob files because a single
// API request can touch several of them at once.
type Store struct {
	mu   sync.Mutex
	root string
	// Projects whose assets were moved to the readable layout this session.
	assetLayoutDone map[string]bool
	// Boards open in the window, by project ID; see studio_watch.go.
	studioWatches map[string]*studioWatch
	// Other tool pages open in the window; see document_watch.go.
	documentWatches map[pageKey]*documentWatch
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

func NewStore(root string) *Store {
	return &Store{root: root}
}

// CanonicalPath resolves a user-supplied project directory to a clean
// absolute path. Symlinks are resolved so the same folder always maps to one
// project registration, and only directories are accepted.
func CanonicalPath(candidate string) (string, error) {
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
func (s *Store) scopeLocked(projectID string) (projectScope, error) {
	if !validProjectID(projectID) {
		return projectScope{}, errProjectNotFound
	}
	if s.root == "" {
		return projectScope{}, fsutil.ErrDataUnavailable
	}
	index, err := s.loadIndexLocked()
	if err != nil {
		return projectScope{}, err
	}
	for _, summary := range index.Projects {
		if summary.ID != projectID || summary.Path == "" {
			continue
		}
		parent, err := CanonicalPath(summary.Path)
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
func (s *Store) scopePath(projectID string) projectScope {
	if scope, err := s.scopeLocked(projectID); err == nil {
		return scope
	}
	return projectScope{Root: filepath.Join(s.root, "projects", projectID)}
}

func newProjectsHandler(store *Store) http.Handler {
	return store
}

func (s *Store) ActiveProjectID() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadIndexLocked()
	if err != nil {
		return ""
	}
	return index.ActiveProjectID
}

func (s *Store) Handler() http.Handler {
	return newProjectsHandler(s)
}

// ModuleMiddleware extends the exact-path module middleware with
// the /api/projects prefix. Existing routes keep their exact-match behavior.
func ModuleMiddleware(routes map[string]http.Handler, next http.Handler) http.Handler {
	base := httpx.ModuleMiddleware(routes, next)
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

// ---------- routing ----------

func (s *Store) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if httpx.UnsafeRequestPath(r) {
		httpx.WriteError(w, http.StatusBadRequest, "Invalid path")
		return
	}
	if r.URL.Path != projectsAPIPrefix && !strings.HasPrefix(r.URL.Path, projectsAPIPrefix+"/") {
		httpx.WriteError(w, http.StatusNotFound, "Not found")
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, projectsAPIPrefix)
	if rest == "" {
		s.handleProjectsCollection(w, r)
		return
	}
	segments := strings.Split(strings.TrimPrefix(rest, "/"), "/")
	if len(segments) == 0 || segments[0] == "" {
		httpx.WriteError(w, http.StatusNotFound, "Not found")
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
		httpx.WriteError(w, http.StatusNotFound, errProjectNotFound.Error())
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
			httpx.WriteError(w, http.StatusNotFound, "Not found")
		}
	case 3:
		switch segments[1] {
		case "documents":
			if !validProjectsTool(segments[2]) {
				httpx.WriteError(w, http.StatusNotFound, "Unknown tool")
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
				httpx.WriteError(w, http.StatusNotFound, "Not found")
			}
		case "assets":
			if segments[2] == "move" {
				s.handleAssetMove(w, r, projectID)
				return
			}
			if !validAssetID(segments[2]) {
				httpx.WriteError(w, http.StatusNotFound, errAssetNotFound.Error())
				return
			}
			s.handleProjectAsset(w, r, projectID, segments[2])
		default:
			httpx.WriteError(w, http.StatusNotFound, "Not found")
		}
	case 4:
		if segments[1] == "assets" && segments[3] == "blob" {
			if !validAssetID(segments[2]) {
				httpx.WriteError(w, http.StatusNotFound, errAssetNotFound.Error())
				return
			}
			s.handleAssetBlob(w, r, projectID, segments[2])
			return
		}
		httpx.WriteError(w, http.StatusNotFound, "Not found")
	default:
		httpx.WriteError(w, http.StatusNotFound, "Not found")
	}
}

// ExportDir resolves the user-visible folder that receives generated exports.
// Folder-backed projects write to the user's own project directory; legacy
// app-managed projects use an exports folder inside their scope.
func (s *Store) ExportDir(projectID string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	scope, err := s.scopeLocked(projectID)
	if err != nil {
		return "", err
	}
	if scope.FolderBacked {
		return filepath.Dir(scope.Root), nil
	}
	return filepath.Join(scope.Root, "exports"), nil
}

// FolderPath returns the folder of a folder-backed project and whether it
// still exists as a directory.
func (s *Store) FolderPath(id string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	index, err := s.loadIndexLocked()
	if err != nil {
		return "", false
	}
	for _, project := range index.Projects {
		if project.ID != id || project.Path == "" {
			continue
		}
		info, err := os.Stat(project.Path)
		return project.Path, err == nil && info.IsDir()
	}
	return "", false
}
