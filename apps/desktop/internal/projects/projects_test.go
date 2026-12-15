package projects

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

var (
	testProjectIDPattern = regexp.MustCompile(`^p_[0-9a-f]{12}$`)
	testAssetIDPattern   = regexp.MustCompile(`^a_[0-9a-f]{16}$`)
)

func newTestProjectsHandler(t *testing.T) (*Store, http.Handler) {
	t.Helper()
	t.Setenv("ASSETS_TOOLBOX_DATA", t.TempDir())
	store := NewStore(fsutil.DataRoot())
	if store.root == "" {
		t.Fatal("projects root is unavailable")
	}
	return store, store.Handler()
}

func serveProjects(t *testing.T, handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	var reader *strings.Reader
	if body != "" {
		reader = strings.NewReader(body)
	} else {
		reader = strings.NewReader("")
	}
	request := httptest.NewRequest(method, path, reader)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

func requireProjectsStatus(t *testing.T, recorder *httptest.ResponseRecorder, want int) {
	t.Helper()
	if recorder.Code != want {
		t.Fatalf("status = %d, want %d; body = %s", recorder.Code, want, recorder.Body.String())
	}
	if contentType := recorder.Header().Get("Content-Type"); !strings.HasPrefix(contentType, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", contentType)
	}
}

func createTestProject(t *testing.T, handler http.Handler, name string) ProjectSummary {
	t.Helper()
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects", fmt.Sprintf(`{"name":%q}`, name))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Project ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if !testProjectIDPattern.MatchString(response.Project.ID) {
		t.Fatalf("project id = %q", response.Project.ID)
	}
	return response.Project
}

func addTestAsset(t *testing.T, handler http.Handler, projectID, name string, contents []byte, extraFields string) AssetRecord {
	t.Helper()
	body := fmt.Sprintf(
		`{"name":%q,"mime":"image/png","base64":%q%s}`,
		name,
		base64.StdEncoding.EncodeToString(contents),
		extraFields,
	)
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/"+projectID+"/assets", body)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Asset AssetRecord `json:"asset"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if !testAssetIDPattern.MatchString(response.Asset.ID) {
		t.Fatalf("asset id = %q", response.Asset.ID)
	}
	return response.Asset
}

func listTestAssets(t *testing.T, handler http.Handler, projectID string) []AssetRecord {
	t.Helper()
	recorder := serveProjects(t, handler, http.MethodGet, "/api/projects/"+projectID+"/assets", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var response struct {
		Assets []AssetRecord `json:"assets"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	return response.Assets
}

func writeTestJSON(t *testing.T, path string, value any) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, append(data, '\n'), 0o644); err != nil {
		t.Fatal(err)
	}
}

func testProjectFolder(t *testing.T) string {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return root
}

func TestProjectsFolderBackedLifecycle(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	root := testProjectFolder(t)
	sentinel := filepath.Join(root, "README.md")
	if err := os.WriteFile(sentinel, []byte("user source files are untouched\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	pathBody := fmt.Sprintf(`{"path":%q}`, root)

	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/discover", pathBody)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var discovery projectDiscovery
	if err := json.Unmarshal(recorder.Body.Bytes(), &discovery); err != nil {
		t.Fatal(err)
	}
	if discovery.Exists || discovery.Registered || discovery.Name != filepath.Base(root) {
		t.Fatalf("discovery = %+v", discovery)
	}

	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path", pathBody)
	requireProjectsStatus(t, recorder, http.StatusNotFound)

	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q,"create":true}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var opened struct {
		Project ProjectSummary `json:"project"`
		Created bool           `json:"created"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &opened); err != nil {
		t.Fatal(err)
	}
	if !testProjectIDPattern.MatchString(opened.Project.ID) || !opened.Created {
		t.Fatalf("opened = %+v", opened)
	}
	if opened.Project.Path != root {
		t.Fatalf("project path = %q, want %q", opened.Project.Path, root)
	}
	toolbox := filepath.Join(root, toolboxDirName)
	for _, path := range []string{
		filepath.Join(toolbox, "project.json"),
		filepath.Join(toolbox, toolboxReadmeName),
		filepath.Join(toolbox, "documents"),
		filepath.Join(toolbox, "assets", "index.json"),
	} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("missing %s: %v", path, err)
		}
	}

	projectID := opened.Project.ID
	recorder = serveProjects(t, handler, http.MethodPut,
		"/api/projects/"+projectID+"/documents/compose", `{"data":{"icon":"x"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)
	asset := addTestAsset(t, handler, projectID, "icon.png", []byte("fake png"), "")
	if _, err := os.Stat(filepath.Join(toolbox, "documents", "compose.json")); err != nil {
		t.Fatal(err)
	}
	if asset.Path != "assets/imported/icon.png" {
		t.Fatalf("asset path = %q", asset.Path)
	}
	if _, err := os.Stat(filepath.Join(toolbox, filepath.FromSlash(asset.Path))); err != nil {
		t.Fatal(err)
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var listed struct {
		Projects []ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	if len(listed.Projects) != 1 || listed.Projects[0].Counts.Assets != 1 || listed.Projects[0].Counts.Tools != 1 {
		t.Fatalf("listed = %+v", listed.Projects)
	}

	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q,"create":true}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	if err := json.Unmarshal(recorder.Body.Bytes(), &opened); err != nil {
		t.Fatal(err)
	}
	if opened.Project.ID != projectID || opened.Created {
		t.Fatalf("reopen = %+v", opened)
	}

	// Deleting forgets the project but leaves the user's folder untouched.
	recorder = serveProjects(t, handler, http.MethodDelete, "/api/projects/"+projectID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if _, err := os.Stat(sentinel); err != nil {
		t.Fatalf("user file was deleted: %v", err)
	}
	if _, err := os.Stat(toolbox); err != nil {
		t.Fatalf("default delete removed the toolbox: %v", err)
	}
	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	recorder = serveProjects(t, handler, http.MethodDelete,
		"/api/projects/"+projectID+"?deleteData=true", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if _, err := os.Stat(toolbox); !os.IsNotExist(err) {
		t.Fatalf("explicit deleteData left the toolbox: %v", err)
	}
	if _, err := os.Stat(sentinel); err != nil {
		t.Fatalf("explicit delete removed a user file: %v", err)
	}
}

func TestProjectsFolderBackedAdoptAndClone(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	root := testProjectFolder(t)
	manifestID := "p_0123456789ab"
	hash := strings.Repeat("a", 64)
	toolbox := filepath.Join(root, toolboxDirName)
	writeTestJSON(t, filepath.Join(toolbox, "project.json"), ProjectManifest{
		ID: manifestID, Name: "Cloned project", SchemaVersion: 1,
		CreatedAt: "2026-01-01T00:00:00.000Z", UpdatedAt: "2026-01-01T00:00:00.000Z",
	})
	writeTestJSON(t, filepath.Join(toolbox, "documents", "compose.json"), ModuleRecord{
		ProjectID: manifestID, Tool: "compose", Data: json.RawMessage(`{"icon":"x"}`),
	})
	writeTestJSON(t, filepath.Join(toolbox, "assets", "index.json"), AssetIndex{
		Assets: []AssetRecord{{ID: "a_0123456789abcdef", ProjectID: manifestID, Name: "icon.png",
			Mime: "image/png", Bytes: 3, Hash: hash, Kind: "source", Tags: []string{}, Refs: []ModuleRef{}}},
		Links: []json.RawMessage{},
	})
	if err := os.MkdirAll(filepath.Join(toolbox, "assets", "blobs", hash[:2]), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(toolbox, "assets", "blobs", hash[:2], hash), []byte("abc"), 0o644); err != nil {
		t.Fatal(err)
	}

	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/discover",
		fmt.Sprintf(`{"path":%q}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var discovery projectDiscovery
	if err := json.Unmarshal(recorder.Body.Bytes(), &discovery); err != nil {
		t.Fatal(err)
	}
	if !discovery.Exists || discovery.Registered || discovery.Name != "Cloned project" {
		t.Fatalf("discovery = %+v", discovery)
	}

	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var opened struct {
		Project ProjectSummary `json:"project"`
		Created bool           `json:"created"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &opened); err != nil {
		t.Fatal(err)
	}
	if opened.Created || opened.Project.ID != manifestID {
		t.Fatalf("adopt = %+v", opened)
	}
	if opened.Project.Counts.Assets != 1 || opened.Project.Counts.Tools != 1 {
		t.Fatalf("counts = %+v", opened.Project.Counts)
	}
	if opened.Project.Path != root {
		t.Fatalf("path = %q, want %q", opened.Project.Path, root)
	}

	// A second checkout carrying the same manifest id gets its own local id.
	original := createTestProject(t, handler, "Original")
	cloneRoot := testProjectFolder(t)
	cloneToolbox := filepath.Join(cloneRoot, toolboxDirName)
	writeTestJSON(t, filepath.Join(cloneToolbox, "project.json"), ProjectManifest{
		ID: original.ID, Name: "Clone", SchemaVersion: 1,
	})
	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q}`, cloneRoot))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var cloned struct {
		Project ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &cloned); err != nil {
		t.Fatal(err)
	}
	if cloned.Project.ID == original.ID {
		t.Fatal("clone reused the original project id")
	}
	data, err := os.ReadFile(filepath.Join(cloneToolbox, "project.json"))
	if err != nil {
		t.Fatal(err)
	}
	var rewritten ProjectManifest
	if err := json.Unmarshal(data, &rewritten); err != nil {
		t.Fatal(err)
	}
	if rewritten.ID != cloned.Project.ID {
		t.Fatalf("rewritten manifest id = %q, want %q", rewritten.ID, cloned.Project.ID)
	}
}

func TestProjectsFolderBackedRootOnlyDiscovery(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	root := testProjectFolder(t)
	writeTestJSON(t, filepath.Join(root, "nested", toolboxDirName, "project.json"), ProjectManifest{
		ID: "p_abcdef123456", Name: "Nested", SchemaVersion: 1,
	})
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/discover",
		fmt.Sprintf(`{"path":%q}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var discovery projectDiscovery
	if err := json.Unmarshal(recorder.Body.Bytes(), &discovery); err != nil {
		t.Fatal(err)
	}
	if discovery.Exists {
		t.Fatalf("nested toolbox was discovered from the root: %+v", discovery)
	}
}

func TestProjectsFolderBackedMissingFolderCanRelink(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	root := testProjectFolder(t)
	recorder := serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q,"create":true}`, root))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var opened struct {
		Project ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &opened); err != nil {
		t.Fatal(err)
	}

	moved := root + "-moved"
	if err := os.Rename(root, moved); err != nil {
		t.Fatal(err)
	}
	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var listed struct {
		Projects []ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &listed); err != nil {
		t.Fatal(err)
	}
	if len(listed.Projects) != 1 || !listed.Projects[0].Missing {
		t.Fatalf("missing project = %+v", listed.Projects)
	}

	recorder = serveProjects(t, handler, http.MethodPost, "/api/projects/open-path",
		fmt.Sprintf(`{"path":%q}`, moved))
	requireProjectsStatus(t, recorder, http.StatusOK)
	recorder = serveProjects(t, handler, http.MethodDelete, "/api/projects/"+opened.Project.ID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var relinked struct {
		Projects []ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &relinked); err != nil {
		t.Fatal(err)
	}
	if len(relinked.Projects) != 1 || relinked.Projects[0].Missing || relinked.Projects[0].Path != moved {
		t.Fatalf("relinked project = %+v", relinked.Projects)
	}
}

func TestProjectsMoveLegacyToFolder(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Legacy")
	asset := addTestAsset(t, handler, project.ID, "icon.png", []byte("legacy png"), "")
	recorder := serveProjects(t, handler, http.MethodPut,
		"/api/projects/"+project.ID+"/documents/compose", `{"data":{"icon":"legacy"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)

	target := testProjectFolder(t)
	sentinel := filepath.Join(target, "source.txt")
	if err := os.WriteFile(sentinel, []byte("user file\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	recorder = serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/move-to-folder", fmt.Sprintf(`{"path":%q}`, target))
	requireProjectsStatus(t, recorder, http.StatusOK)
	var moved struct {
		Project ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &moved); err != nil {
		t.Fatal(err)
	}
	if moved.Project.Path != target {
		t.Fatalf("path = %q, want %q", moved.Project.Path, target)
	}
	toolbox := filepath.Join(target, toolboxDirName)
	for _, path := range []string{
		filepath.Join(toolbox, "project.json"),
		filepath.Join(toolbox, "documents", "compose.json"),
		filepath.Join(toolbox, "assets", "index.json"),
		filepath.Join(toolbox, filepath.FromSlash(asset.Path)),
		filepath.Join(toolbox, toolboxReadmeName),
	} {
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("missing migrated file %s: %v", path, err)
		}
	}
	if _, err := os.Stat(sentinel); err != nil {
		t.Fatalf("user file was deleted: %v", err)
	}
	if _, err := os.Stat(filepath.Join(store.root, "projects", project.ID)); !os.IsNotExist(err) {
		t.Fatalf("legacy copy still exists: %v", err)
	}

	recorder = serveProjects(t, handler, http.MethodGet,
		"/api/projects/"+project.ID+"/documents/compose", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var document struct {
		Document ModuleRecord `json:"document"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &document); err != nil {
		t.Fatal(err)
	}
	if string(document.Document.Data) != `{"icon":"legacy"}` {
		t.Fatalf("migrated document = %s", document.Document.Data)
	}

	recorder = serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/move-to-folder", fmt.Sprintf(`{"path":%q}`, target))
	requireProjectsStatus(t, recorder, http.StatusBadRequest)
}

func TestProjectsCreateListRenameDelete(t *testing.T) {
	store, handler := newTestProjectsHandler(t)

	recorder := serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"projects":[]}` {
		t.Fatalf("empty list = %s", body)
	}

	project := createTestProject(t, handler, "  Brand refresh  ")
	if project.Name != "Brand refresh" {
		t.Fatalf("name = %q", project.Name)
	}
	if project.Counts.Assets != 0 || project.Counts.Tools != 0 {
		t.Fatalf("counts = %+v", project.Counts)
	}
	if project.UpdatedAt == "" {
		t.Fatal("updatedAt is empty")
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects/"+project.ID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var detail struct {
		Project ProjectManifest `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.Project.ID != project.ID || detail.Project.SchemaVersion != 1 {
		t.Fatalf("manifest = %+v", detail.Project)
	}
	if detail.Project.CreatedAt == "" || detail.Project.UpdatedAt == "" {
		t.Fatalf("manifest timestamps = %+v", detail.Project)
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var list struct {
		Projects []ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Projects) != 1 || list.Projects[0].ID != project.ID {
		t.Fatalf("list = %+v", list.Projects)
	}

	recorder = serveProjects(t, handler, http.MethodPatch, "/api/projects/"+project.ID,
		`{"name":"Renamed","settings":{"defaultOutDir":"dist","theme":"dark"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var renamed struct {
		Project ProjectSummary `json:"project"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &renamed); err != nil {
		t.Fatal(err)
	}
	if renamed.Project.Name != "Renamed" {
		t.Fatalf("renamed = %+v", renamed.Project)
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects/"+project.ID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	detail = struct {
		Project ProjectManifest `json:"project"`
	}{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.Project.Name != "Renamed" || detail.Project.Settings.DefaultOutDir != "dist" || detail.Project.Settings.Theme != "dark" {
		t.Fatalf("updated manifest = %+v", detail.Project)
	}

	info, err := os.Stat(filepath.Join(store.root, "projects.json"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("projects.json mode = %o, want 600", info.Mode().Perm())
	}

	recorder = serveProjects(t, handler, http.MethodDelete, "/api/projects/"+project.ID, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"ok":true}` {
		t.Fatalf("delete body = %s", body)
	}
	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects/"+project.ID, "")
	requireProjectsStatus(t, recorder, http.StatusNotFound)
	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"projects":[]}` {
		t.Fatalf("list after delete = %s", body)
	}
}

func TestProjectsDocumentSaveAndLoad(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Documents")

	path := "/api/projects/" + project.ID + "/documents/compose"
	recorder := serveProjects(t, handler, http.MethodGet, path, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	if body := strings.TrimSpace(recorder.Body.String()); body != `{"document":null}` {
		t.Fatalf("empty document = %s", body)
	}

	recorder = serveProjects(t, handler, http.MethodPut, path, `{"data":{"shapes":[1,2],"title":"Draft"}}`)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var saved struct {
		Document ModuleRecord `json:"document"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &saved); err != nil {
		t.Fatal(err)
	}
	if saved.Document.ProjectID != project.ID || saved.Document.Tool != "compose" {
		t.Fatalf("document metadata = %+v", saved.Document)
	}
	if !strings.Contains(string(saved.Document.Data), `"shapes":[1,2]`) {
		t.Fatalf("document data = %s", saved.Document.Data)
	}
	if saved.Document.UpdatedAt == "" {
		t.Fatal("document updatedAt is empty")
	}

	recorder = serveProjects(t, handler, http.MethodGet, path, "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var loaded struct {
		Document ModuleRecord `json:"document"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &loaded); err != nil {
		t.Fatal(err)
	}
	if string(loaded.Document.Data) != string(saved.Document.Data) || loaded.Document.UpdatedAt != saved.Document.UpdatedAt {
		t.Fatalf("loaded document = %+v", loaded.Document)
	}

	recorder = serveProjects(t, handler, http.MethodGet, "/api/projects", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var list struct {
		Projects []ProjectSummary `json:"projects"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Projects) != 1 || list.Projects[0].Counts.Tools != 1 {
		t.Fatalf("tool count = %+v", list.Projects[0].Counts)
	}

	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPut, path, `{"other":1}`), http.StatusBadRequest)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPut, path, `{`), http.StatusBadRequest)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodDelete, path, ""), http.StatusMethodNotAllowed)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodGet,
		"/api/projects/"+project.ID+"/documents/unknown", ""), http.StatusNotFound)
}

func TestProjectsAssetAddBlobAndDedupe(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Assets")

	first := addTestAsset(t, handler, project.ID, "logo.png", []byte("hello"), "")
	if first.Bytes != 5 || first.Hash != "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824" {
		t.Fatalf("asset metadata = %+v", first)
	}
	if first.Kind != "source" || first.Tags == nil || first.Refs == nil {
		t.Fatalf("asset defaults = %+v", first)
	}
	second := addTestAsset(t, handler, project.ID, "logo-copy.png", []byte("hello"), "")
	if second.Hash != first.Hash || second.ID == first.ID {
		t.Fatalf("dedupe metadata = %+v / %+v", first, second)
	}

	// Files are readable and named after the asset; the same bytes under the
	// same name reuse one file, a different file with that name gets a suffix.
	if first.Path != "assets/imported/logo.png" || second.Path != "assets/imported/logo-copy.png" {
		t.Fatalf("paths = %q / %q", first.Path, second.Path)
	}
	projectRoot := filepath.Join(store.root, "projects", project.ID)
	info, err := os.Stat(filepath.Join(projectRoot, filepath.FromSlash(first.Path)))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("asset file mode = %o, want 600", info.Mode().Perm())
	}
	again := addTestAsset(t, handler, project.ID, "logo.png", []byte("hello"), "")
	if again.Path != first.Path {
		t.Fatalf("same bytes and name should reuse %q, got %q", first.Path, again.Path)
	}
	other := addTestAsset(t, handler, project.ID, "logo.png", []byte("other"), "")
	if other.Path != "assets/imported/logo-1.png" {
		t.Fatalf("a different logo.png should become logo-1.png, got %q", other.Path)
	}
	if _, err := os.Stat(filepath.Join(projectRoot, "assets", "blobs")); !os.IsNotExist(err) {
		t.Fatalf("new assets must not use the legacy blobs folder (err=%v)", err)
	}

	recorder := serveProjects(t, handler, http.MethodGet,
		"/api/projects/"+project.ID+"/assets/"+first.ID+"/blob", "")
	requireProjectsStatus(t, recorder, http.StatusOK)
	var blob struct {
		Base64 string `json:"base64"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &blob); err != nil {
		t.Fatal(err)
	}
	if blob.Base64 != base64.StdEncoding.EncodeToString([]byte("hello")) {
		t.Fatalf("blob base64 = %q", blob.Base64)
	}

	assets := listTestAssets(t, handler, project.ID)
	if len(assets) != 4 {
		t.Fatalf("assets = %+v", assets)
	}

	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/assets", `{"name":"bad","mime":"text/plain","base64":"!!!!"}`), http.StatusBadRequest)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost,
		"/api/projects/"+project.ID+"/assets", fmt.Sprintf(`{"name":"big","base64":%q}`,
			base64.StdEncoding.EncodeToString(make([]byte, MaxAssetBytes+1)))), http.StatusRequestEntityTooLarge)

	shared := filepath.Join(projectRoot, filepath.FromSlash(first.Path))
	deleteAsset := func(id string) {
		requireProjectsStatus(t, serveProjects(t, handler, http.MethodDelete,
			"/api/projects/"+project.ID+"/assets/"+id, ""), http.StatusOK)
	}
	deleteAsset(first.ID)
	if _, err := os.Stat(shared); err != nil {
		t.Fatalf("file shared with another record was removed too early: %v", err)
	}
	deleteAsset(again.ID)
	if _, err := os.Stat(shared); !os.IsNotExist(err) {
		t.Fatalf("orphaned file still exists: %v", err)
	}
	deleteAsset(second.ID)
	deleteAsset(other.ID)
	if assets := listTestAssets(t, handler, project.ID); len(assets) != 0 {
		t.Fatalf("assets after delete = %+v", assets)
	}
}

func TestProjectsMoveAndCopyWithDerivedAssets(t *testing.T) {
	store, handler := newTestProjectsHandler(t)
	source := createTestProject(t, handler, "Source")
	target := createTestProject(t, handler, "Target")

	root := addTestAsset(t, handler, source.ID, "root.svg", []byte("root"), "")
	derived := addTestAsset(t, handler, source.ID, "derived.png", []byte("derived"),
		fmt.Sprintf(`,"origin":{"tool":"expo","derivedFrom":%q}`, root.ID))
	addTestAsset(t, handler, source.ID, "grand.png", []byte("grand"),
		fmt.Sprintf(`,"origin":{"tool":"brand","derivedFrom":%q}`, derived.ID))
	loose := addTestAsset(t, handler, source.ID, "loose.png", []byte("loose"), "")

	movePath := "/api/projects/" + source.ID + "/assets/move"
	copyBody := fmt.Sprintf(
		`{"assetIds":[%q],"targetProjectId":%q,"mode":"copy","includeDerived":true}`,
		root.ID, target.ID,
	)
	recorder := serveProjects(t, handler, http.MethodPost, movePath, copyBody)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var copied struct {
		Assets []AssetRecord `json:"assets"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &copied); err != nil {
		t.Fatal(err)
	}
	if len(copied.Assets) != 3 {
		t.Fatalf("copied assets = %+v", copied.Assets)
	}
	byName := map[string]AssetRecord{}
	for _, asset := range copied.Assets {
		byName[asset.Name] = asset
		if asset.ProjectID != target.ID || !testAssetIDPattern.MatchString(asset.ID) {
			t.Fatalf("copied asset = %+v", asset)
		}
	}
	if byName["derived.png"].Origin == nil || byName["derived.png"].Origin.DerivedFrom != byName["root.svg"].ID {
		t.Fatalf("derived origin was not remapped: %+v", byName["derived.png"])
	}
	if byName["grand.png"].Origin == nil || byName["grand.png"].Origin.DerivedFrom != byName["derived.png"].ID {
		t.Fatalf("transitive derived origin was not remapped: %+v", byName["grand.png"])
	}
	if len(listTestAssets(t, handler, source.ID)) != 4 {
		t.Fatal("copy removed source assets")
	}
	for _, asset := range copied.Assets {
		file, err := assetFilePath(store.scopePath(target.ID), asset)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := os.Stat(file); err != nil {
			t.Fatalf("target file missing for %s: %v", asset.Name, err)
		}
	}

	// A document reference blocks a move but not a copy.
	docPath := "/api/projects/" + source.ID + "/documents/compose"
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPut, docPath,
		fmt.Sprintf(`{"data":{"asset":%q}}`, derived.ID)), http.StatusOK)
	blocked := fmt.Sprintf(
		`{"assetIds":[%q],"targetProjectId":%q,"mode":"move","includeDerived":false}`,
		derived.ID, target.ID,
	)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost, movePath, blocked), http.StatusConflict)
	allowed := fmt.Sprintf(
		`{"assetIds":[%q],"targetProjectId":%q,"mode":"copy","includeDerived":false}`,
		derived.ID, target.ID,
	)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost, movePath, allowed), http.StatusOK)

	moving := fmt.Sprintf(
		`{"assetIds":[%q],"targetProjectId":%q,"mode":"move","includeDerived":false}`,
		loose.ID, target.ID,
	)
	recorder = serveProjects(t, handler, http.MethodPost, movePath, moving)
	requireProjectsStatus(t, recorder, http.StatusOK)
	var moved struct {
		Assets []AssetRecord `json:"assets"`
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &moved); err != nil {
		t.Fatal(err)
	}
	if len(moved.Assets) != 1 || moved.Assets[0].Name != "loose.png" {
		t.Fatalf("moved assets = %+v", moved.Assets)
	}
	remaining := listTestAssets(t, handler, source.ID)
	if len(remaining) != 3 {
		t.Fatalf("source assets after move = %+v", remaining)
	}
	for _, asset := range remaining {
		if asset.ID == loose.ID {
			t.Fatal("moved asset still in source")
		}
	}
	if _, err := os.Stat(store.blobPath(source.ID, loose.Hash)); !os.IsNotExist(err) {
		t.Fatalf("orphaned source blob still exists: %v", err)
	}

	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost, movePath,
		`{"assetIds":[],"targetProjectId":"p_000000000000","mode":"copy"}`), http.StatusNotFound)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPost, movePath,
		fmt.Sprintf(`{"assetIds":[%q],"targetProjectId":%q,"mode":"bad"}`, root.ID, target.ID)), http.StatusBadRequest)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodGet, movePath, ""), http.StatusMethodNotAllowed)
}

func TestProjectsPathValidation(t *testing.T) {
	_, handler := newTestProjectsHandler(t)
	project := createTestProject(t, handler, "Valid")

	for _, path := range []string{
		"/api/projects/../projects.json",
		"/api/projects/%2e%2e%2fprojects.json",
		"/api/projects/p_123456789abc%5c..",
		"/api/projects/p_123456789abc%00",
		"/api/projects/" + project.ID + "/assets/..%2findex.json/blob",
		"/api/projects/" + project.ID + "/documents/..%2f..%2fproject.json",
	} {
		t.Run(path, func(t *testing.T) {
			requireProjectsStatus(t, serveProjects(t, handler, http.MethodGet, path, ""), http.StatusBadRequest)
		})
	}

	for _, path := range []string{
		"/api/projects/p_notavalidid",
		"/api/projects/p_000000000000",
		"/api/projects/" + project.ID + "/documents/unknown",
		"/api/projects/" + project.ID + "/assets/a_0000000000000000/blob",
	} {
		t.Run(path, func(t *testing.T) {
			requireProjectsStatus(t, serveProjects(t, handler, http.MethodGet, path, ""), http.StatusNotFound)
		})
	}

	requireProjectsStatus(t, serveProjects(t, handler, http.MethodDelete, "/api/projects", ""), http.StatusMethodNotAllowed)
	requireProjectsStatus(t, serveProjects(t, handler, http.MethodPut, "/api/projects", ""), http.StatusMethodNotAllowed)
}

func TestProjectsMiddlewareRoutesPrefixWithoutBreakingExactRoutes(t *testing.T) {
	_, projects := newTestProjectsHandler(t)
	nextCalled := false
	workspaceCalled := false
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		nextCalled = true
		w.WriteHeader(http.StatusTeapot)
	})
	workspace := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		workspaceCalled = true
		w.WriteHeader(http.StatusNoContent)
	})
	routes := map[string]http.Handler{
		"/api/workspace": workspace,
		"/api/projects":  projects,
	}
	handler := ModuleMiddleware(routes, next)

	project := createTestProject(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		handler.ServeHTTP(w, r)
	}), "Through middleware")
	if project.ID == "" {
		t.Fatal("project was not created through the middleware")
	}

	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/api/workspace", nil))
	if !workspaceCalled {
		t.Fatal("existing workspace route was not reached")
	}
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/packages/svg-compose", nil))
	if !nextCalled {
		t.Fatal("unrelated route did not fall through")
	}
}
