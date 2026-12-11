# Folder-scoped project storage plan

Status: **implemented** (all four phases). Verified with `go test ./...`, frontend `typecheck`/`test` (84 tests), and regenerated Wails bindings.

Progress:

- [x] Phase 1 — folder-backed projects (Go scope resolver, `discover`/`open-path`, native folder picker, UI, tests).
- [x] Phase 2 — global templates on disk, IndexedDB migration, direct MCP access, asset "Save as global template".
- [x] Phase 3 — global `settings.json`, localStorage migration with pre-hydration mirror.
- [x] Phase 4 — legacy "Move to folder" migration, README/help/docs, final verification.

## Context and goal

Today the desktop app stores almost everything in one user-wide folder and projects are opaque IDs. The desired model is:

1. A **global app folder**, created on first run, holding app-wide settings, global templates, and app-managed data. This is the "global settings for the project" layer.
2. **Project data inside the user's own project directory**: when you open a project folder (e.g. `~/work/sync`), the app looks for (or creates) a hidden `.assets-toolbox/` subfolder there and puts the project's documents and generated assets inside it.
3. **Root-only discovery**: opening a folder checks only that folder's own `.assets-toolbox/`. A toolbox in a nested directory is not discovered; to use it you open the app on that nested directory.
4. **Portability**: the data in `.assets-toolbox/` is plain JSON + content-addressed blobs, so cloning a project with git brings its assets with it, and opening the clone in the app discovers them immediately.
5. **Promotion to global**: an asset or tool state can be saved as a global template, stored in the global folder. Packaging/uploading/repository creation is explicitly **out of scope** — we only make the files easy for the user to copy, commit, or back up themselves.

---

## Part 1 — How data is saved today (inventory)

**This is not Electron and there is no `electron-store`.** The app is a Wails v2 app: Go backend (`apps/desktop/*.go`) + WebView frontend. There are three different persistence layers, and scope is currently mixed across them.

### 1.1 Global, on disk (Go)

All paths derive from `os.UserConfigDir()` (`~/.config` on Linux, `~/Library/Application Support` on macOS, `%AppData%` on Windows), via `defaultProjectsRoot()` in `apps/desktop/projects.go:163-172`. Environment override: `ASSETS_TOOLBOX_DATA`. The folder is created lazily on first write, not at install time.

| File                                                   | Purpose                                                                                                                   | Code                           |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `<config>/assets-toolbox/projects.json`                | `ProjectIndex`: all projects, counts, `activeProjectId`. This is the only project registry.                               | `projects.go:80-84, 365-394`   |
| `<config>/assets-toolbox/projects/<p_id>/project.json` | Per-project manifest (name, timestamps, schema, `DefaultOutDir`/`Theme`).                                                 | `projects.go:65-78, 396-416`   |
| `.../documents/<tool>.json`                            | One JSON document per tool (`compose`, `brand`, `expo`, `studio`, `sound`, `inspect`). Raw JSON, round-tripped untouched. | `projects.go:86-93, 449-462`   |
| `.../assets/index.json`                                | Asset records + links (metadata).                                                                                         | `projects.go:121-124, 418-447` |
| `.../assets/blobs/<hash[:2]>/<sha256>`                 | Content-addressed binary blobs, deduplicated per project.                                                                 | `projects.go:301-303`          |
| `<config>/assets-toolbox/dialogs.json`                 | Last folder used by native open/save dialogs (`{"open": ..., "save": ...}`). Global, not per project.                     | `directories.go:11-29`         |
| `<config>/assets-toolbox/mcp/calls.jsonl`              | Append-only MCP call log, capped at 200 entries.                                                                          | `mcp.go:20-34`                 |
| `<config>/assets-toolbox/svg-compose/workspace.json`   | Legacy global Compose draft; now only a migration shim, not a live store.                                                 | `workspace.go:22-51`           |

Writes are atomic in the Go stores (temp file → `chmod 0600` → `fsync` → rename → directory sync): `atomicProjectsWrite` at `projects.go:309-353`, similar logic in `directories.go:57-99`.

**Critical detail:** all project data above lives in `<config>/assets-toolbox/projects/`, _not_ in the user's project directory. `ProjectSummary.Path` exists (`projects.go:56`) but is never written on create (`projects.go:804`) — it is only copied forward by `summarizeLocked` (`projects.go:499-508`). So there is currently no association between an app project and a folder on disk.

### 1.2 Global, in the WebView

- **Global templates** are in IndexedDB database `assets-toolbox-templates` (store `templates`, keyPath `id`), shared by every project in an install: `apps/desktop/frontend/src/lib/templates/client.ts:3-55`. Types are `TemplateRecord<T>{id, tool, name, description, data, createdAt}` (`lib/templates/types.ts`). Wrapper for Studio: `lib/studio-templates.ts:63-93`. MCP `templates.*` tools reach them indirectly through the `mcp:request`/`mcp:response` Wails event bridge (`app.go:120-170`, `lib/mcp.ts:14-67`, `mcp_catalog.go:434-514`).
- **UI preferences** live in `localStorage`: theme/appearance keys (`lib/theme.ts:57-65`), custom themes (`lib/custom-themes.ts:7-43`), sidebar (`components/AppShell.tsx:33,175`), intro and per-tool tours (`lib/tour.ts`, `lib/tool-tours.ts`), active project id (`lib/projects/client.ts:34-52`), sound favorites (`modules/cabra-sound/SoundBoard.tsx:40`). `index.html` applies theme before hydration to avoid a flash.
- **Browser fallback project store**: `IndexedDB assets-toolbox-projects` with `projects`, `documents`, `assets`, `blobs` object stores (`lib/projects/browser-client.ts:15-436`). Selected only when no native backend is present (`hasNativeBackend()` in `lib/projects/client.ts:54-66`).

### 1.3 "Open project" today

There is **no directory picker for projects**. `OpenDirectory`/`ChooseDirectory` do not exist in the codebase. "Open project" means choosing an opaque `p_<12 hex>` id:

- `ProjectSwitcher.tsx:37-55` — a `<Select>` of project names; writes localStorage `assets-toolbox-project` and calls `openProject(id)`.
- `ProjectHome.tsx:68-74` / `ProjectDashboard.tsx` — row click sets active id and navigates.
- `ProjectToolRoute.tsx:39-47` — sets active id on route entry.
- Native: `POST /api/projects/:id/open` → `handleProjectOpen` (`projects.go:690-725`) sets `ActiveProjectID` and `LastOpenedAt` in global `projects.json`.

The only native dialogs are `App.SelectAssetImage` (`assetgen.go:147-195`, `runtime.OpenFileDialog`) and `App.SaveAssetArtifact`/`SaveAssetSet` (`assetgen.go:387-480`, `runtime.SaveFileDialog`). Their folders are remembered in `dialogs.json` and used only as the _default directory for the next dialog_.

---

## Part 2 — Target model

### 2.1 Two scopes

```
<user config dir>/assets-toolbox/            GLOBAL (per install, every project sees it)
├── settings.json                           NEW: app-wide settings
├── templates/
│   └── index.json                          NEW: global templates (moved off IndexedDB)
├── projects.json                           kept: registry of known project roots + active id
├── dialogs.json                            kept: last dialog folders (add "project" key)
├── mcp/calls.jsonl                         kept
├── svg-compose/workspace.json              legacy migration shim, untouched
└── projects/<legacy-id>/                   legacy app-managed projects, read-only behavior
    └── ... (existing layout)

<user's own project root>/                  PROJECT-SCOPED (e.g. ~/work/sync or ~/work/Tigaan)
├── (the user's normal source code/files)   never touched by the app
└── .assets-toolbox/                        NEW: the project's toolbox
    ├── project.json                        manifest; the "snippet" that enables discovery
    ├── documents/<tool>.json               compose/brand/expo/studio/sound/inspect
    └── assets/
        ├── index.json                      asset metadata, refs, derived-from links
        └── blobs/<hash[:2]>/<sha256>       content-addressed binary assets
```

Rules that follow from this:

- The same on-disk layout as today is reused inside `.assets-toolbox/`; only the _root_ changes. All existing document/asset code keeps working with a path resolver instead of a hardcoded root.
- **No absolute paths are written inside `.assets-toolbox/`.** `project.json` holds only the id/name/timestamps/schema. The global `projects.json` maps id ↔ absolute folder path. This is what makes a git clone portable.
- Files are plain JSON with stable ordering and a trailing newline. New files use mode `0644` (not `0600`) so git users can commit them without permission churn; legacy files keep their current mode. Blobs stay content-addressed and deduplicated.
- Optional later: a `README.md` inside `.assets-toolbox/` explaining what it is. Not required for the first cut.

### 2.2 Scope resolution in Go (the core refactor)

`projectsStore` currently hardcodes `projectDir(id) = <root>/projects/<id>` (`projects.go:277-303`). Replace that with an explicit scope type and resolver:

```go
type projectScope struct {
    Root         string // absolute path of the toolbox directory
    Manifest     string
    DocumentsDir string
    AssetsDir    string
    AssetIndex   string
    BlobPath(hash string) string
    FolderBacked bool   // true => inside user's project; false => legacy <config>/projects/<id>
}

func (s *projectsStore) scopeLocked(id string) (projectScope, error)
```

- `scopeLocked` reads the project's summary from `projects.json`; if `Path` is set, use `<Path>/.assets-toolbox`, otherwise fall back to the legacy `<root>/projects/<id>` path.
- Convert the path helpers, `countToolsLocked`, `documentReferencesAssetLocked`, `summarizeLocked`, `touchProjectLocked`, and every `/api/projects/:id/*` handler to take a `projectScope`. The atomic-write helpers already accept arbitrary paths, so they need no change beyond the mode adjustment for new projects.
- Keep the existing HTTP API shape (`GET/POST /api/projects`, `/api/projects/:id/documents/:tool`, `/api/projects/:id/assets...`) unchanged. Tool code, MCP, and autosave need zero changes.

---

## Part 3 — Phases

### Phase 1 — Folder-backed projects

**Go**

1. Add `App.ChooseProjectDirectory() (string, error)` bound via `main.go` (`Bind: []interface{}{app}`). It wraps `wailsruntime.OpenDirectoryDialog(a.ctx, wailsruntime.OpenDialogOptions{Title: "Open a project folder", DefaultDirectory: existingDirectory(...)})`, using the same pattern as `SelectAssetImage` (`assetgen.go:154-160`). Remember the folder in `dialogs.json` under a new `"project"` key (`directories.go:11-12`). Regenerate the Wails bindings in `frontend/src/lib/wailsjs/go/main/App.{js,d.ts}`.
2. Add two endpoints on the projects store (registered in `main.go:39-46` through the existing prefix middleware, `projects.go:196-211`):
   - `POST /api/projects/discover` — body `{"path": "..."}` → `{"exists": bool, "name": "...", "project": ProjectSummary|null}`. **Read-only.** Canonicalizes the path (`Abs` + `EvalSymlinks` + `Clean`), requires an existing directory, checks only `<path>/.assets-toolbox/project.json`, and never walks subdirectories.
   - `POST /api/projects/open-path` — body `{"path": "...", "create": bool}` → `{"project": ProjectSummary, "created": bool}`. Creates `.assets-toolbox/` with the same initial files as the current POST handler (`projects.go:788-805`, name defaults to `filepath.Base(path)`), registers/opens it, and sets `Path` on the summary.
3. Reuse the existing ID format `p_<12 hex>` (`projects.go:36, 355-361`). On discovery, if the manifest's ID is already registered at a _different_ path (e.g. a git clone of someone else's project), mint a fresh ID and rewrite that copy's `project.json` — a one-line diff in the clone — so ID-based routes stay unambiguous. Tell the user in the UI that this copy got a new local ID.
4. Implemented: if a registered path no longer exists, the project stays in the list flagged `missing` and offers a "Relink folder" action. Relinking adopts the existing toolbox at the new path and forgets the stale entry (default delete never removes files).
5. `handleProjectOpen` (`projects.go:690-725`) gains a path-backed variant; `PATCH` name writes the manifest at the scope path. `DELETE` forgets the project without touching the user's folder; `DELETE /api/projects/:id?deleteData=true` removes only `.assets-toolbox` after explicit confirmation.

**Frontend**

6. `ProjectClient` (`lib/projects/client.ts:15-32`) gains `openProjectPath(path, create)` and `discoverProject(path)`; implement in `native-client.ts` (HTTP) and a clearly unsupported/no-op variant in `browser-client.ts`.
7. `ProjectHome.tsx`: add an "Open project folder" button beside "New project" (`ProjectHome.tsx:76-89, 171+`). Flow: `ChooseProjectDirectory()` → `discoverProject(path)` → if a toolbox exists, confirm "Open `name`?" and call `openProjectPath(path, false)`; if not, confirm "Create a toolbox in `path`?" and call `openProjectPath(path, true)`. Show inline errors (permission denied, path missing, malformed `project.json`). Hide the button when `!hasNativeBackend()`.
8. Show the folder path in project rows and the dashboard, and badge folder-backed vs legacy/local projects. `ProjectSwitcher.tsx` can show the path in `title`.
9. Keep the active-id/localStorage flow exactly as it is (`ProjectHome.tsx:68-74`, `ProjectToolRoute.tsx:39-47`); only the way the project is registered changes.

**Acceptance**

- Choose `~/work/sync` → `.assets-toolbox/` is created there; generating assets and drawing Compose/Studio state writes only inside that folder.
- Reopen the same folder → same project, assets and tool state intact.
- Choose a folder whose toolbox is only in a subdirectory → treated as empty (no recursive scan).
- `git clone` a project containing `.assets-toolbox/` → "Open project folder" discovers its assets immediately.

### Phase 2 — Global templates on disk

1. Implemented in `apps/desktop/templates.go`: `templatesStore` under `<config>/assets-toolbox/templates/index.json` with `TemplateRecord[]` (same shape as `lib/templates/types.ts`), atomic writes via the existing helper. Endpoints `GET /api/templates?tool=`, `POST /api/templates`, `DELETE /api/templates/:id`, mounted in `main.go` next to `/api/projects`. A single template's `data` is capped at 8 MiB with a clear error. The tool field accepts `brand`, `studio`, and `asset` (asset templates hold `{asset, base64}` snippets).
2. `apps/desktop/frontend/src/lib/templates/client.ts`: switch from IndexedDB to the HTTP API, keeping the exported `listTemplates`/`saveTemplate`/`deleteTemplate` signatures so all callers stay unchanged. One-time migration on first run: read all IndexedDB records, POST them, set `assets-toolbox-templates-migrated` in localStorage. Leave the old database in place (do not delete user data).
3. Simplify MCP `templates.list/save/apply/delete` (`mcp_catalog.go:434-514`) to call `templatesStore` directly instead of going through the WebView bridge; `lib/mcp.ts` can drop those ops. `templates.apply` keeps its current behavior of copying a template into the active project document (`PUT .../documents/brand` or studio board).
4. Add a "Save as global template" action to the asset library (`components/AssetLibrary.tsx`) and keep the existing editor "Save template" buttons: both now persist to the global folder. The saved record includes a small JSON snippet describing the asset so it can be re-applied later.

### Phase 3 — Global settings file

1. Implemented in `apps/desktop/settings.go`: `GET /api/settings`, `PATCH /api/settings` persisting `<config>/assets-toolbox/settings.json` as `{"schemaVersion":1,"values":{...}}` — the Go layer treats individual values as opaque JSON and the frontend owns their shape, e.g.:

   ```json
   {
     "schemaVersion": 1,
     "appearance": { "theme": "dark", "uiScale": 1, "textScale": 1, "accent": "..." },
     "shell": { "sidebarCollapsed": false },
     "customThemes": []
   }
   ```

2. Migrate the appearance keys from `lib/theme.ts:57-65`, `lib/custom-themes.ts`, and the sidebar key from `AppShell.tsx:33,175` on first run. Keep the `localStorage` mirror used by `index.html` for pre-hydration theming, but make the JSON file the source of truth. Leave one-shot tour flags in `localStorage` (onboarding state, not a user setting).
3. `ProjectSettings.DefaultOutDir`/`Theme` (`projects.go:75-78`) stay in `project.json` as optional per-project overrides; they are not wired into the UI yet. `/settings` and `/projects/:id/settings` remain the same global settings UI (see `SettingsPage.tsx:181, 663-693`).
4. Create the global root, `templates/` and `settings.json` at startup (`NewApp`/`startup` in `app.go:79-119`) so the folder exists immediately after install rather than on first write.

### Phase 4 — Legacy migration, safety, and docs

1. Implemented: `POST /api/projects/:id/move-to-folder` with a "Move to folder" action on legacy projects. Choose a directory → copy `<config>/projects/<id>/` to `<dir>/.assets-toolbox/` → verify every file's SHA-256 → set `Path` on the index entry → remove the old copy only after verification. On any failure both copies remain and the error is reported.
2. Update help content (`lib/help-content.ts`, currently says templates are "stored globally, not just in this project") and `README.md` data-location section (`README.md:80-82`) to describe the two scopes. Add a short user-facing note in the help/settings UI: ".assets-toolbox is plain JSON — commit it to git, copy the folder to Drive, or back it up however you like. The app does not upload anything."
3. Tests (see below) and final `vp check` / `vp test`.

---

## Part 4 — Safety rules ("respect the borders")

These are hard constraints, not nice-to-haves:

1. **Never write outside the folder the user chose.** The toolbox directory is always a direct child of that folder. Reject a `.assets-toolbox` symlink that resolves outside the chosen root (use `EvalSymlinks` and verify containment). Existing ID/path validation (`projects.go:215-269`) stays in place.
2. **No recursive discovery.** Only `<chosen>/.assets-toolbox/project.json` is read.
3. **Deleting a project never deletes the user's directory.** `DELETE /api/projects/:id` currently calls `os.RemoveAll(projectDir)` (`projects.go:815-926`); for folder-backed projects the default action becomes "Remove from app" (drop the index entry only). A separate, explicitly confirmed "Delete toolbox data" removes only `.assets-toolbox/`, never its parent.
4. **No absolute paths in tracked files** inside `.assets-toolbox/`, so a clone on another machine works.
5. **No network/cloud calls.** No repository creation, no upload, no sync engine. The user decides how to move or version the folder.
6. **No silent data loss on migration.** Copy-then-verify-then-delete; preserve legacy projects that were not moved.

---

## Part 5 — Testing and acceptance

**Go (`apps/desktop/projects_test.go`, `templates_test.go`, `settings_test.go`)**

- Discover an empty folder → toolbox created with manifest/documents/assets layout; name from directory name.
- Discover a folder with an existing `.assets-toolbox/project.json` → adopts it, counts assets/tools from disk; no rewriting except the duplicate-ID case.
- Toolbox only in a nested folder → not discovered.
- Same folder opened twice → same project id; missing folder → clear error and "unavailable" entry.
- Clone case: same manifest ID at two paths → second gets a new id and its manifest is updated.
- Delete → user's source files intact; toolbox only removed with explicit confirmation.
- Legacy `<config>/projects/<id>` project still loads and writes through the scope resolver.
- Templates save/list/delete round-trip; settings GET/PATCH round-trip; atomic writes leave no temp files.

**Frontend (vitest, existing test setup)**

- Open-folder flow with mocked `ChooseProjectDirectory` + fetch: exists / not-exists / cancelled / error states.
- Templates client migration from a mocked IndexedDB, then HTTP calls.
- Settings UI updates persist and rehydrate.

**Manual**

- Create project "Tigaan" in one folder and "sync" in another; switch between them, generate an asset, confirm files land in the right `.assets-toolbox/`.
- Clone a project with assets, open the clone folder, assets appear.
- Promote an asset to a global template, switch projects, template is still available; template JSON is visible in the global folder.

---

## Part 6 — Open questions / explicitly deferred

- **Global settings scope** — this plan puts appearance/shell settings in `settings.json` and leaves tour flags local. Confirm if you want _every_ localStorage key migrated.
- **Toolbox folder name** — `.assets-toolbox` is assumed (hidden, git-trackable). Easy to change before implementation.
- Deferred: packing/exporting a template bundle into a zip or repo, cloud sync, automatic backup, and per-project UI overrides for theme/output directory.
