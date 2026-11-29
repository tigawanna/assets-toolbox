# Desktop workspace cleanup plan

Status: **implemented** (all four phases; verified with `vp check`, frontend/Go tests, and a production desktop build).

## Why this plan exists

Screenshots from the running desktop app show five related problems:

1. Screenshot Studio has saved boards/slices, but there is no way to preview them.
2. The "final action" button is missing or visually weak in some workspaces.
3. The root page reports `0 assets · 0 tools` for a project that has real Studio work in it.
4. An icon drawn in one Icon Compose project reappears in a different project — tool state is not project-scoped.
5. There is no obvious way to hand a project ID to an AI agent using MCP.

Items 3 and 4 share one root cause: two of the tools still own their own stores instead of using the generic per-project document API. This is the unchecked Phase 3 work in `PROJECTS_PLAN.md:337-338`.

Assumptions for this plan:

- "Preview screenshot" means the slices rendered from the current Screenshot Studio board, shown through the existing desktop `PreviewGalleryDialog` carousel (zoom/pan, thumbnails, arrow keys). If the intent is instead a thumbnail of each _board_, swap the data source in Phase 1 but keep the same dialog.
- A "primary final action" means **exactly one filled `var(--accent)` action per workspace header**; everything else stays secondary/ghost/icon-only.

---

## Phase 1 — Preview screenshots in the existing carousel

### Data source

`packages/screenshot-studio/src/canvas/export-slices.tsx:272-290` already has `exportSnapshotSlices(snapshot)`, which renders each slice offscreen with Konva and returns `{ name, dataUrl }[]`. It is browser/DOM-only and must stay in a UI event handler (it calls `createRoot` on a detached node at `:232-270`). Do **not** expose it through MCP or a server function.

The live snapshot is already in the Studio shell (`packages/screenshot-studio/src/components/studio.tsx:141-149, 179-225`).

### Host/UI boundary (updated)

The gallery is now **shared** by both surfaces: `packages/screenshot-studio/src/ui/slice-preview.tsx` + `slice-preview.css`, exported as `StudioSlicePreview` from `@tigawanna/screenshot-studio/ui`. Studio renders it itself, so the npx/standalone board and the desktop shell get the same carousel, thumbnails, keyboard nav, zoom/pan, and the "all slices laid together" mode with an 8px store-style gutter. The older desktop-only `PreviewGalleryDialog` remains for project assets and Expo Assets previews.

### Changes

1. `packages/screenshot-studio/src/components/studio.tsx`
   - `StudioProps` (`:84-93`): add `onPreviewSlices?: (items: { title: string; src: string }[]) => void`.
   - Thread it into `StudioShell` (`:95-138`).
   - Add `previewCollection()` beside `exportCollection()` (`:786-798`): call `exportSnapshotSlices({ board, nodes, events, assets })`, map `{name, dataUrl}` → `{title: name, src: dataUrl}`, invoke the callback.
   - Add a header button next to Export (`:1100-1111`), e.g. `data-testid="preview-board"`. Render only when `onPreviewSlices` is supplied so the standalone TanStack Start host is unchanged.
   - Keep Export as the primary action and Preview as secondary.
2. `packages/screenshot-studio/src/ui/index.ts` — re-export the new prop type if callers need it (types are already exported from `:1-50`).
3. Both desktop mount points:
   - `apps/desktop/frontend/src/routes/ScreenshotStudioRoutes.tsx:47-52`
   - `apps/desktop/frontend/src/routes/ProjectToolRoute.tsx:98-140`
   - Hold `PreviewGalleryItem[]` + index state, pass `onPreviewSlices`, render `<PreviewGalleryDialog items={items} index={index} onIndexChange={setIndex} onClose={() => setItems([])} />`. Optionally use `actionLabel="Export"` + `onAction` following the navigate-to-tool pattern in `AssetLibrary.tsx:416-424`.

### Acceptance

- Board → **Preview** opens the same dialog used by project assets and Expo Assets.
- Multiple slices appear as thumbnails; arrows/Home/End/Esc, zoom, fit and backdrop click work.
- Preview reflects the _live_ board, not a stale persisted snapshot (this is why we call from Studio, not from a host-side `loadStudio`).
- Standalone Studio builds and shows no Preview button.

---

## Phase 2 — One primary final action per workspace

Rule: each workspace header has exactly one filled final action; every other header control is secondary, ghost or icon-only. Four idioms already resolve to `var(--accent)`, so this is mostly flipping variant props, not new CSS:

| Idiom                                                  | Definition                                                                                                                              |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ToolHeaderButton variant="primary"`                   | `components/ToolHeader.tsx:135-155`, `components/tool-header.css:103-114`                                                               |
| shadcn `Button variant="default"`                      | `packages/screenshot-studio/src/components/ui/button.tsx:7-37`, token mapping in `packages/screenshot-studio/src/ui/styles.css:139-170` |
| `data-svg-primary`                                     | `packages/svg-compose/src/embedded.css:129-140` (note: `.button.primary` at `:182-188` is only a 14% tint — do not switch to it)        |
| `.og-editor-button.primary` / `.launch-action-primary` | `modules/brand-assets/og-editor.css:699-709`, `pages/projects.css:598-608`                                                              |

### Changes

1. `packages/screenshot-studio/src/components/studio.tsx:1100-1111` — Export `variant="ghost"` → `variant="default"`, show the label in embedded mode (`{exportLabel}` instead of `{embedded ? null : exportLabel}`). This is the main complaint: Icon Compose has a filled Download, Studio has a bare icon.
2. `apps/desktop/frontend/src/routes/SocialInspectRoute.tsx:49-58` — add `variant="primary"` to the shell "Inspect URL" button; demote the duplicate in-form submit in embedded mode at `packages/social-inspect/app/src/components/InspectorPage.tsx:279-286` (use `inspect-btn-ghost`). Keep it filled in standalone where there is no shell header.
3. `apps/desktop/frontend/src/modules/cabra-sound/SoundBoard.tsx:437-456` — mark exactly one final action primary (Mix is the natural "make the WAVs" action). Keep the now-playing Download at `:507-515` secondary (`sound-board.css:99-129`).
4. Document the convention in the `ToolHeader` docblock (`components/ToolHeader.tsx:9-24`).

Already conforming, leave alone: Brand Assets (`BrandAssetsRoute.tsx:554-562`), Expo Assets (`ExpoAssetsRoute.tsx:417-425`), Asset Library "Add asset" (`AssetLibrary.tsx:265-268`), Icon Compose Download (`packages/svg-compose/src/App.tsx:649-660`), Studio home "New board" (`project-home.tsx:179-182`), OG editor, new project, help tool, templates.

### Acceptance

Screenshot each workspace in light and dark theme; exactly one filled header CTA per tool, no duplicate CTAs in the content area. `vp check` passes.

---

## Phase 3 — Project-scoped state and truthful root counts

### 3.1 Studio: persist through the project document API

Root cause: `apps/desktop/frontend/src/lib/studio/api.ts:17-22` (`loadStudio`, `putStudio`, `patchBoard`, …) routes to `lib/studio/browser-fns.ts`, which writes to its own IndexedDB `assets-toolbox-screenshot-studio` / `projects` keyed by project id (`lib/studio/project-db.ts:12-15, 86-136`). It never calls `PUT /api/projects/<id>/documents/studio`, so `countToolsLocked()` (`apps/desktop/projects.go:464-482`) finds no `documents/studio.json`.

Changes:

1. For `p_…` project ids, back `document.loadStudio` / `replaceSnapshot` with `getProjectClient().getDocument(projectId, "studio")` / `saveDocument(projectId, "studio", snapshot)`. Funnel `browser-fns.ts` commits (`:237-274`, `:377-387`) through the same client.
2. Keep IndexedDB only as a one-release migration source: import existing snapshots into `documents/studio.json`, then stop writing it.
3. Route Studio images through the shared asset library (`addAsset`, `assetIds` in the snapshot) instead of inline `data:` URLs (`browser-fns.ts:389-401`), so `assets/index.json` and the root asset count are real. Confirm document size limits first; if a snapshot with inline images exceeds them, do this as a follow-up rather than blocking Phase 3.
4. Test both the Tool route (`ProjectToolRoute.tsx:98-140`) and legacy studio board ids (standalone `projects/<uuid>.sqlite`, migrated in `browser-fns.ts:78-82, 111-172`) — legacy boards are invisible to `projects.json`; either import or label them clearly.

### 3.2 Compose: make the workspace ID the project ID

Root cause: no `projectId` reaches Compose. `SvgComposeRoute.tsx:26-35` renders `<SvgComposeApp embedded capabilities={svgComposeCapabilities} />`, and `packages/svg-compose/src/App.tsx:53-58` has no `projectId` prop. `host.workspace.id()` (`App.tsx:219-226`) returns `nativeWorkspace()?.WorkspaceID?.() ?? ""` (`svg-compose-capabilities.ts:56-62`), and `App.WorkspaceID` hashes one fixed `workspace.json` path (`apps/desktop/app.go:331-344`, `workspace.go:41-51`). Result: native file and localStorage key `svg-compose:workspace:v1:<hash>` (`packages/svg-compose/src/lib/workspace.ts:32-33`) are global; remounting on project switch just reloads the other project's icon. Empty id falls back to the bare global key `svg-compose:workspace:v1`.

Changes:

1. Add `projectId` to `AppProps` (`packages/svg-compose/src/App.tsx:53-58`); pass it from `SvgComposeRoute.tsx` (it is inside `ProjectTool` at `ProjectToolRoute.tsx:73-78`, where `projectId` is in scope).
2. Change `SvgComposeCapabilities` (`packages/svg-compose/src/lib/capabilities.ts:6-11`) so `id()` returns the project id and `load`/`save` accept it; implement via `getProjectClient().getDocument(projectId, "compose")` / `saveDocument(projectId, "compose", document)`.
3. Namespace the browser backup (`packages/svg-compose/src/lib/workspace.ts:32-33`) to `svg-compose:workspace:v1:<projectId>`; remove the empty-id global fallback after a one-time migration of the existing global key into a chosen project.
4. Keep `App.LoadWorkspace/SaveWorkspace` and `/api/workspace` (`main.go:42`, `workspace.go:227-260`) as migration shims only; stop flushing live edits there.
5. Make `DesktopFlushProvider` (`apps/desktop/frontend/src/lib/flush.tsx:20`) key modules as `${module}:${projectId}` so an outgoing project's pending save cannot be overwritten by an incoming registration.
6. On project delete (`ProjectHome.tsx:88-99`), remove that project's Compose backup key.

### 3.3 Fresh counts and active-project wiring

1. `apps/desktop/projects.go:688-698` — recompute summaries with `summarizeLocked` on GET instead of returning cached `index.Projects` (currently only `touchProjectLocked` at `:531-548` refreshes them).
2. `apps/desktop/frontend/src/lib/projects/browser-client.ts:216-246` — recompute `tools` from `documents`, **filtered by projectId**; current `getAllKeys()` at `:231` counts other projects' documents.
3. `ProjectIndex.ActiveProjectID` (`projects.go:83`) is never set; only cleared on delete (`:856-857`). Add `POST /api/projects/:id/open` to set it and update `lastOpenedAt`, called from `ProjectSwitcher.tsx:37-48` and `ProjectToolRoute.tsx:39-41`. This also fixes MCP `op=status` (`mcp.go:301-304`).

### Acceptance

- Root page and dashboard show `1 tool` for Studio and `1 tool` for Compose in their respective projects, and `1+ assets` where images were imported.
- Draw in project A → switch to B → empty canvas → switch back → icon restored. No leaks in either direction.
- Studio board saved in A is visible to MCP `studio.get_board` with `projectId` of A and absent for B.
- Deleting a project removes its documents, assets, and Compose backup key.

---

## Phase 4 — Copy project ID button ("make it pop")

### What to copy

Two payloads, one component:

- **ID only:** `p_a1b2c3d4e5f6` (format `^p_[0-9a-f]{12}$`, `projects.go:36`; generated at `:715`).
- **Agent prompt** (primary, so it is directly pasteable):

  > This is project `p_a1b2c3d4e5f6` in Assets Toolbox. Use the `assets_toolbox` MCP tool with `op=call`, `tool=studio` (Screenshot Studio's MCP slug is `studio`, **not** `screenshot-studio`), and pass `projectId`. Help me make it pop.

  Slug map: `ProjectHome.tsx:245-256` (`svg-compose→compose`, `social-inspect→inspect`, `expo-assets→expo`, `brand-assets→brand`, `cabra-sound→sound`, `screenshot-studio→studio`). Nested tool arguments are documented in `mcp_catalog.go:61-217, 406-432`; mutating calls need `confirm=true` (`mcp.go:310-314`).

### Reuse existing clipboard plumbing

`copyText()` in `apps/desktop/frontend/src/lib/dev-error-report.ts:148-187` already tries Wails `ClipboardSetText`, then `navigator.clipboard.writeText`, then a hidden textarea fallback. No new Go binding, permission or entitlement is needed. Keep the action on a real click for WebKit clipboard access. `McpPage.tsx:61-71, 167-198` and `ErrorPage.tsx:25-35` show the copy → check icon/label pattern; there is no toast system, so use inline `aria-live` feedback and reset after ~2s.

### UI

New `apps/desktop/frontend/src/components/ProjectIdChip.tsx`:

- Accent-outlined monospace chip: `p_a1b2c3d4e5f6` + `Copy` icon (lucide `Copy` → `Check`).
- Click copies the **agent prompt**; a small "ID only" control copies the raw id.
- Success label: "Copied — paste this to your agent"; failure: "Copy failed — select the text".
- Compact/icon-only variant for collapsed sidebar, with a `title`.

Placement ("make it pop"):

1. **Every workspace:** `AppShell.tsx:260`, immediately after `<ProjectSwitcher>` in the sidebar. The sidebar renders for all non-`/` routes (`AppShell.tsx:217-227`), including Studio whose header is package-owned — a ToolHeader-only button would be missed there. Style in `shell.css:79-129`.
2. **Project dashboard:** `ProjectDashboard.tsx:57-62`, add a `ToolHeaderButton variant="primary"` "Copy project ID" next to "Projects".
3. **Root project rows:** `ProjectHome.tsx:124-142`, small copy affordance beside delete; CSS in `pages/projects.css:660-742`.
4. **MCP page:** `McpPage.tsx` after Configuration (`:213`) before Available tools (`:215`) — "This project" panel with the id, copy buttons, and the exact agent sentence above. This is where users look when wiring up an agent.

Also fix the stale active-project indicator while here: the chip/switcher should use the same active id the MCP gateway sees (Phase 3.3).

### Acceptance

- Copy works in Wails and in browser preview; feedback is announced and resets.
- Clicking from any workspace (including Studio) copies a prompt containing the correct id and `tool=studio`.
- An agent given the copied text can call the MCP tool against that project without asking which slug to use.

---

## Recommended order and dependencies

1. **Phase 4 button** (small, independent, high visibility) — or Phase 2 if the visual complaint is the priority.
2. **Phase 1 preview** (uses the already-built carousel and slice exporter).
3. **Phase 3 scoping/counts** together: Studio document, Compose document, fresh counts, active project. Do not ship only half — counts will still look wrong.
4. **Phase 2 primary CTA** can land anywhere; verify at the end with all workspaces open.

## Cross-cutting verification

- `vp check` and the desktop frontend tests (`pnpm --filter @assets-toolbox/desktop test`).
- Go tests with both tag sets (`go test -tags webkit2_41 ./...` and `-tags webkit2_41,dev ./...`) using the WebKitGTK sysroot from `scripts/wails-sysroot.mjs`.
- Manual two-project smoke test in the Wails window: A/B/Back for Compose, Studio save + root count, preview carousel, copy button in Studio and Compose.

## Open questions

- Should Preview show only slices, or also board/scene thumbnails for boards with no slices yet?
- One-release migration policy: when do we delete the legacy Studio IndexedDB and global Compose workspace key?
- Document size: confirm the Go document API can hold a Studio snapshot with binary assets; if not, land asset externalisation first.
