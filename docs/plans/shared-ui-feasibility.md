# Shared UI feasibility and migration plan

## Verdict

**Do a thinner version now:** give each genuinely shared tool a browser-safe `./ui` entry in its existing package, inject host capabilities into the screens, and remove the desktop source/server-function aliases. Do **not** create a new cross-tool UI package in this migration.

This preserves the important part of the target—one canonical screen implementation, imported as a package by both hosts—without moving host-only work into a library. A single new package is not a small safe move here:

- Only SVG Compose, Screenshot Studio, and Social Inspect have a screen used by both active hosts.
- Brand Assets and Expo Assets have desktop-only UI; Cabra Sound has different standalone and desktop UIs.
- The existing tool packages are independently publishable. In particular, Social Inspect's published CLI starts Vite against package source at runtime, so moving its UI to a private monorepo-only package would break packed installations unless its packaging model changed too.
- There is no second consumer yet for a cross-tool primitive package.

**First tool: SVG Compose.** It has the narrowest boundary—workspace identity, load/save, local backup, hide/unload flush, and native close acknowledgement—and no router, server-function, or collection singleton to untangle. It is the smallest credible proof of capability injection.

The end state for each migrated tool is:

```text
standalone host adapter -> tool package ./ui screen
desktop host adapter    -> same tool package ./ui screen
```

The screen knows what capabilities it needs, not whether the host is Wails, TanStack Start, or a Node HTTP server.

---

## Current-state map

### Hosts and mount points

| Tool              | Standalone mount                                                                                                      | Active desktop mount                                                                                                                | Other copy                                           | Actually shared?                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| SVG Compose       | `packages/svg-compose/src/main.tsx` mounts `App`                                                                      | `apps/desktop/frontend/src/routes/SvgComposeRoute.tsx` mounts the same source through `@assets/svg-compose/App`                     | Archived Svelte copy removed                         | Yes                                              |
| Screenshot Studio | `packages/screenshot-studio/src/routes/index.tsx` mounts `ProjectHome`; `routes/board.$projectId.tsx` mounts `Studio` | `routes/ScreenshotStudioRoutes.tsx` mounts both; `routes/ProjectToolRoute.tsx` mounts `Studio` for the canonical project tool route | Archived Svelte copy removed; canonical package only | Yes                                              |
| Social Inspect    | `packages/social-inspect/app/src/routes/index.tsx` mounts `InspectorPage`                                             | `apps/desktop/frontend/src/routes/SocialInspectRoute.tsx` mounts the same source                                                    | No duplicate                                         | Yes                                              |
| Brand Assets      | No interactive standalone host                                                                                        | `routes/BrandAssetsRoute.tsx` plus `components/OgVisualEditor.tsx`                                                                  | None                                                 | No; package supplies Node generators/defaults    |
| Expo Assets       | No interactive standalone host                                                                                        | `routes/ExpoAssetsRoute.tsx`                                                                                                        | None                                                 | No; package is a Node/Sharp generator            |
| Cabra Sound       | `packages/cabra-sound/demo/sound-board.html` is a separate vanilla-DOM demo                                           | `modules/cabra-sound/SoundBoard.tsx` uses the package audio engine                                                                  | Archived Svelte copy removed                         | No shared React screen; engine is already shared |

The desktop `/packages/*` routes redirect in `beforeLoad` to `/projects/$activeProject/$tool`. Their declared package components do not normally render. The real desktop mounts are the project-scoped routes above.

### Tool/backend/capability table

| Tool              | UI lives now                                                                                               | Backend lives now                                                                                                                                                              | Capabilities the screen needs                                                                                                                                                                                                     | Migration decision                                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| SVG Compose       | `packages/svg-compose/src/App.tsx`, `canvas/`, `components/`, `doc/`, `tools/`                             | Node: `packages/svg-compose/server/api.mjs` and SQLite storage. Desktop: `apps/desktop/app.go` `WorkspaceID`, `LoadWorkspace`, `SaveWorkspace`; JSON storage in `workspace.go` | `workspaceId`, `load`, `save`, local backup load/save, flush on hide/unload, subscribe to close flush, acknowledge close flush, `onReady(flush)` for shell navigation                                                             | Migrate first; keep `Stage` and `useState`; add a package UI export after injection       |
| Screenshot Studio | `packages/screenshot-studio/src/components/studio.tsx`, `project-home.tsx`, panels, canvas, UI primitives  | Standalone: `src/server/fns.ts`, SQLite, `routes/api/live.ts`. Desktop: `src/desktop/browser-fns.ts` and IndexedDB `project-db.ts`                                             | Board list/create/clone/delete/focus/settings; document load/patch/rename/replace; node and asset mutations; strip/slice mutations; undo/restore; update subscription; flush; navigation callbacks; theme/settings/template slots | Migrate after SVG; host-created per-instance collections and mutation runtime; no Zustand |
| Social Inspect    | `packages/social-inspect/app/src/components/InspectorPage.tsx`, previews, gallery, helpers, `embedded.css` | Standalone: `app/src/routes/api/inspect.ts` and `api/asset.ts`. Desktop: Go `internal/socialinspect` behind same-origin `/api`                                                 | `inspect(url, signal)`, asset URL/proxy resolution, `initialUrl`, `onUrlChange`; no document save, update subscription, or close flush in the screen                                                                              | Migrate; keep URL/project persistence in host adapters; keep `useState`                   |
| Brand Assets      | Desktop route and OG editor                                                                                | Node package through `apps/desktop/sidecar`; Go `assetgen.go`; project asset store                                                                                             | Project document/asset storage, image selection/preview, generation, artifact save/replace/stage/copy, template persistence                                                                                                       | Do not extract; only one UI consumer and heavily native-host-coupled                      |
| Expo Assets       | Desktop route                                                                                              | Node package through sidecar; Go asset-generation bridge; project asset store                                                                                                  | Same classes of native generation/artifact capabilities as Brand Assets                                                                                                                                                           | Do not extract                                                                            |
| Cabra Sound       | Desktop React `SoundBoard`; separate package demo                                                          | Browser Web Audio engine; no server backend                                                                                                                                    | Audio-engine lifecycle, favorites persistence, download/ZIP, shell header/confirmation slots                                                                                                                                      | Do not extract current React UI; share the engine only                                    |

### Places screens currently reach outside themselves

- **SVG Compose**
  - `src/lib/persistence.ts` reads `window.go.main.App` and otherwise calls `fetch("/api/workspace")`.
  - `src/lib/desktop.ts` reads `window.runtime`, `WorkspaceID`, and Wails flush events.
  - `src/App.tsx` calls the desktop bridge and `navigator.sendBeacon("/api/workspace")`.
  - Browser DOM, file import/export, clipboard, canvas, and download APIs are legitimate UI concerns and should remain in the screen.
- **Screenshot Studio**
  - `components/studio.tsx`, `project-home.tsx`, and `settings-drawer.tsx` import `@/server/fns`.
  - Desktop Vite rewrites that exact import to the IndexedDB browser adapter, then rewrites broad `@/` imports to package source.
  - `studio.tsx` imports TanStack Router, creates `EventSource("/api/live?...")`, and imports the package Wails runtime bridge.
  - `src/lib/studio-collections.ts` exports four process-wide collections and one module-wide mutation queue.
  - Theme handling reads host/global preferences. Templates are a desktop slot, but desktop template code also opens Studio IndexedDB directly.
- **Social Inspect**
  - `InspectorPage.tsx` calls `/api/inspect`; `inspector-utils.ts` constructs `/api/asset` URLs.
  - URL persistence is already correctly separated: standalone router search versus desktop project document plus router search.
- **Desktop-only tools**
  - Brand/Expo routes use project context, the project asset client, Wails generation methods, browser previews, and native job state.
  - Cabra's React screen uses project favorites plus the audio engine's external store; these are not shared-screen state.

---

## State findings and recommendation

Counts below are static hook call sites, excluding import specifiers. They are not runtime instance counts.

| Area                                   | `useState` calls | What the state really is                                                                                | Recommendation                                                                                             |
| -------------------------------------- | ---------------: | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| SVG Compose package                    |               18 | 8 Stage-derived projections, 1 shared tool mode, 2 save/status values, 7 local/transient values         | Keep `Stage` plus `useState`. No Zustand or TanStack DB. `Stage` remains the document source of truth.     |
| Screenshot Studio package              |               42 | 11 sibling-shared screen values, 3 resource/host values, 25 mounted local values, 3 unused local values | Keep screen/control state in `useState`; use TanStack DB only for board/node/event/asset rows. No Zustand. |
| Social Inspect package                 |               10 | URL draft, report cache, request/error/clipboard/tab/gallery state                                      | Keep `useState`. Durable URL remains host-owned.                                                           |
| SVG/Screenshot/Social desktop adapters |                0 | Adapter callbacks and lifecycle registration                                                            | No store needed.                                                                                           |
| `ProjectToolRoute.tsx`                 |                1 | Template reload counter                                                                                 | Keep local.                                                                                                |
| Brand Assets route                     |               29 | Project-document mirrors, restored asset/job state, local editor/dialog/feedback state                  | Keep project context plus `useState`; no extraction/store.                                                 |
| Expo Assets route                      |               19 | Project-document mirrors, source/job state, gallery/feedback state                                      | Keep project context plus `useState`; no extraction/store.                                                 |
| Cabra Sound React module               |                6 | Search/selection/status/export state; engine preferences already use `useSyncExternalStore`             | Keep current split; do not add Zustand.                                                                    |

Zustand is not currently a dependency, and this inspection found no state cluster that justifies introducing it. If a future screen genuinely needs host seeding/resetting of complex client state, evaluate a per-instance `createStore` plus context provider then—not now, and not for the same rows managed by TanStack DB.

### State ownership guardrails

These rules are part of the migration contract, not optional cleanup:

1. **One source of truth per datum.** Do not mirror a Stage snapshot, project document, or TanStack DB row into a second writable `useState` copy. Derive it, subscribe to it, or keep only an explicitly temporary editing draft with defined synchronization.
2. **Hosts own durable state and I/O.** Project documents, native storage, IndexedDB, SQLite, HTTP, SSE, and Wails events sit behind host capabilities. Screens never import those implementations.
3. **Interaction state stays local.** Open/closed panels, hover, focus, popovers, gallery selection, drag state, and form drafts belong in the component that owns the interaction unless a sibling genuinely consumes them.
4. **Cross-region screen state belongs to one screen runtime.** Studio selection, hydration, busy/error state, and mutation status may be shared by its panels/canvas through the per-instance provider. They must not become app-global state.
5. **Rows/documents use the existing query model.** Studio board/node/event/asset data uses per-instance TanStack DB collections. Reads go through `useLiveQuery`; writes go through named mutation commands. Components do not call collection internals or server functions directly.
6. **Imperative editor state stays in its controller.** Compose's `Stage` owns document, selection, viewport, tools, and history. React receives projections through `Stage.subscribe()` and sends commands back to the Stage.
7. **No mutable module singletons.** Immutable metadata/constants are fine. Collections, queues, tool instances, event buses, controllers, and flush functions must be created per mounted screen/runtime.
8. **Make async lifecycles explicit.** Every loading/mutation path needs cancellation or generation checks, stale-result rejection, serialized writes where required, and cleanup on project change/unmount.
9. **Reset and dispose at the boundary.** Changing projects or hosts creates a new scoped runtime, clears the previous projection, aborts subscriptions, and unregisters flush callbacks. Never reuse a singleton by resetting it in an effect.
10. **Do not add a second state system for the same data.** No Zustand plus TanStack DB for Studio rows; no Zustand plus Stage for Compose documents; no global store for Social Inspect's request cache.

Target data flow:

```text
Studio:    UI command -> runtime mutation -> host capability -> persistence
                                      \-> scoped collections -> useLiveQuery -> UI

Compose:   UI command -> Stage -> Stage.subscribe projections -> React
           host capability <-> App autosave/flush orchestration

Social:    host URL props <-> InspectorPage local request/view state
           InspectorPage -> inspect/assetUrl capabilities -> host API
```

Required regression tests are: two Studio instances remain isolated; project changes cannot apply stale snapshots; flush waits for pending mutations; Compose capability identity does not recreate the Stage; and no UI entry imports a host backend. These checks are what prevent the extraction from turning into a shared mutable-state dumping ground.

Two existing singleton hazards matter independently of Zustand:

1. Studio's four collections and global queue must become per-instance.
2. SVG Compose's `TOOLS` array contains stateful tool instances. It is safe only for one mounted editor. Before claiming multiple simultaneous Compose editors are supported, replace it with a per-Stage tool set and test isolation.

---

## Architecture decisions

### 1. Library shape: per-tool `./ui` entries

Use the existing packages as both application hosts and UI libraries.

| Package                        | New public UI surface                                                                                                      |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `@tigawanna/svg-compose`       | `./ui` for `App`/types; `./ui/styles.css` for the scoped embedded skin                                                     |
| `@tigawanna/screenshot-studio` | `./ui` for screens/provider/factories/public types; `./core` for pure model helpers needed by host code; `./ui/styles.css` |
| `@tigawanna/social-inspect`    | `./ui` for `InspectorPage` and neutral report types; `./ui/styles.css`                                                     |

Implementation rules:

- Build real `dist` artifacts and declarations with Vite+ pack/library support. Do not export raw `src` as the production API.
- Keep standalone-only host files out of the UI entry graph: server functions, Node APIs, Vite middleware, Wails runtime code, and host fetch adapters.
- Add a UI build/watch task and wire it into the root development workflow so editing a package screen updates both running hosts. A one-time prebuild is not sufficient.
- Preserve lazy loading with per-tool entry points; do not force every desktop tool into one bundle.
- Keep existing dependency versions. Externalize React/React DOM from packed UI, dedupe React and TanStack DB in host resolution, and verify with `pnpm why`. Do not add Zustand.
- Update package `files`, exports, and CSS side-effect declarations. Screenshot Studio currently publishes `.output` but not `dist`; its manifest must include the new library output.
- Add/retain `check-exports` using the already-declared `@arethetypeswrong/cli` where applicable.

### 2. Capability injection

Use props for a single screen and a small context/provider for Studio's shared runtime. Capability objects must be stable across renders; changing object identity must not recreate a Stage, collection set, or mutation queue.

#### SVG Compose contract sketch

The screen should receive a package-owned port with existing data shapes:

```ts
export type SvgComposeCapabilities = {
  workspace: {
    id(): Promise<string>;
    load(): Promise<WorkspaceDocument | null>;
    save(document: WorkspaceInput): Promise<WorkspaceDocument>;
  };
  backup: {
    load(workspaceId?: string): WorkspaceDocument | null;
    save(
      document: WorkspaceInput,
      options?: { workspaceId?: string; updatedAt?: string },
    ): WorkspaceDocument | null;
  };
  lifecycle: {
    flushOnHide?(document: WorkspaceInput): void;
    subscribeToFlush?(callback: (requestId?: unknown) => void): (() => void) | undefined;
    acknowledgeFlush?(succeeded: boolean, requestId?: unknown): void;
  };
};
```

`AppProps` adds `capabilities: SvgComposeCapabilities` and keeps `embedded`, `onReady`, and `onHome`.

The standalone `main.tsx` composes fetch/localStorage capabilities:

```tsx
const capabilities: SvgComposeCapabilities = {
  workspace: {
    id: async () => "",
    load: () => fetchWorkspace("/api/workspace"),
    save: (document) => saveWorkspaceFetch("/api/workspace", document),
  },
  backup: {
    load: loadLocalWorkspace,
    save: saveLocalWorkspace,
  },
  lifecycle: {
    flushOnHide: (document) => {
      saveLocalWorkspace(document);
      navigator.sendBeacon(
        "/api/workspace",
        new Blob([JSON.stringify(document)], { type: "application/json" }),
      );
    },
  },
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App capabilities={capabilities} />
  </StrictMode>,
);
```

The desktop route composes Wails capabilities in a desktop-owned adapter:

```tsx
const capabilities: SvgComposeCapabilities = {
  workspace: {
    id: () => window.go.main.App.WorkspaceID(),
    load: () => window.go.main.App.LoadWorkspace(),
    save: (document) =>
      window.go.main.App.SaveWorkspace({ ...document, id: "draft", updatedAt: "" }),
  },
  backup: {
    load: loadLocalWorkspace,
    save: saveLocalWorkspace,
  },
  lifecycle: {
    subscribeToFlush: (callback) => window.runtime.EventsOn("workspace:flush", callback),
    acknowledgeFlush: (succeeded, requestId) =>
      window.runtime.EventsEmit("workspace:flushed", succeeded, requestId),
  },
};
```

Only host adapter files may mention `window.go`, `window.runtime`, Wails event names, or `/api/workspace`. `App.tsx` and the packed UI graph must not. There is no Compose document-update subscription to inject; `Stage.subscribe()` is internal editor state.

#### Screenshot Studio contract

Group the current 27 server functions into a plain capability API rather than exposing TanStack's `{ data }` calling convention to screens:

- **Boards/settings:** `listBoards`, `createBoard`, `cloneBoard`, `deleteBoard`, `focusBoard`, `loadSettings`.
- **Document:** `loadStudio`, `patchBoard`, `renameBoard`, and desktop-only `replaceSnapshot` backed by `putStudio`.
- **Nodes/assets:** `addDevice`, `addDevicePair`, `addText`, `addShape`, `addOverlay`, `addLine`, `patchNode`, `removeNode`, `addAsset`, `cloneSelectedNode`, `reorderStack`.
- **Strips/slices:** `applyStore`, `cloneCollection`, `removeCollection`, `cloneSlices`, `deleteSlices`.
- **History:** `undoEvent`, `restoreHistory`.
- **Subscription:** `subscribe(projectId, onChange): () => void`; standalone owns SSE, desktop supplies a no-op.
- **Lifecycle/navigation:** `onReady(flush)`, host-owned native active/flush events, required `onHome`/`onOpenBoard`, theme/settings slots, and the existing template panel slot.

Normalize the existing `renameBoard` mismatch in adapters: desktop returns a snapshot; standalone returns a summary and must reload. Screens should not contain the current cast/fallback branch.

The host creates one runtime per mounted Studio:

```tsx
const instanceId = useId();
const collections = useMemo(
  () => createStudioCollections(`desktop:${projectId}:${instanceId}`),
  [projectId, instanceId],
);
const mutations = useMemo(
  () => createStudioMutations({ collections, api: desktopStudioApi }),
  [collections],
);

return (
  <StudioRuntimeProvider value={{ collections, mutations, subscribe: noSubscribe }}>
    <Studio projectId={projectId} embedded onHome={goHome} onReady={registerFlush} />
  </StudioRuntimeProvider>
);
```

`createStudioCollections` returns `board`, `nodes`, `events`, `assets`, scoped IDs, a per-instance queue, and snapshot/optimistic helpers. `createStudioMutations` owns serialization, pending-operation tracking, flush, failure state, project-generation checks, hydration, and merge/apply behavior currently spread across `StudioShell`. The screen keeps `useLiveQuery` and visual state but calls semantic mutations it was given.

#### Social Inspect contract

Replace `apiBase` and hardcoded paths with:

```ts
export type InspectorCapabilities = {
  inspect(url: string, signal: AbortSignal): Promise<InspectReport>;
  assetUrl(url: string): string;
};
```

The standalone adapter implements these with TanStack Start routes; the desktop adapter implements them with the Go-backed same-origin API. `initialUrl`, `onUrlChange`, and `embedded` remain host-facing props. The screen retains browser concerns such as aborting requests, clipboard, keyboard focus, and gallery portals.

### 3. CSS ownership

- **SVG Compose:** export the root-scoped `embedded.css`; keep `styles.css` as standalone document/chrome styling. Apply `.svg-compose-root` in both modes so the same component CSS is scoped. Never import the standalone global stylesheet into the desktop shell.
- **Screenshot Studio:** split standalone document/global CSS from shared component CSS. Ship one compiled `./ui/styles.css`; both hosts import that artifact. Do not make the desktop scan package source with `@source`, and do not ship a second Tailwind runtime/preflight that restyles unrelated desktop pages. Studio sheets and the asset lightbox portal to `document.body`, so provide a portal container or explicitly wrap portal content in the Studio theme class before scoping tokens.
- **Social Inspect:** export the shared `embedded.css`; keep fonts/document chrome in standalone host CSS. Replace the hardcoded 44px embedded command-bar offset with a host-set CSS custom property.
- Keep CSS exports marked as side effects. Use each tool's root class and token namespace; verify non-tool desktop pages are unchanged after every CSS cutover.

### 4. File routing

**Keep `apps/desktop/frontend/src/router.tsx` as the code router. Do not migrate to file routes in this project.**

The router centralizes active-project redirects, package-to-tool translation, lazy adapters, legacy hash conversion, shell/error/not-found boundaries, preloading, and scroll restoration. File routes would still need the same redirect policy and dynamic project dispatcher. They would also require relocating the existing adapter files out of `src/routes`, adding generator/code-splitting infrastructure, and protecting against the desktop's misleading `@/` alias, which currently points into Screenshot Studio.

`router.test.ts` only checks route matching; it does not execute redirects or navigation. Add navigation-level coverage for redirects and search behavior as hardening, but do not tie that work to a file-route migration.

### 5. What stays in hosts

Do not move:

- `apps/desktop/app.go`, `workspace.go`, `assetgen.go`, MCP/close handling, or any Go implementation.
- `packages/svg-compose/server/` and its Node workspace API/storage.
- `packages/screenshot-studio/src/server/`, TanStack Start server functions/routes, SSE endpoints, or SQLite connection code.
- `packages/social-inspect/app/src/routes/api/` or the Node inspection implementation.
- Desktop project context/documents, router adapters, native lifecycle registry, IndexedDB host adapter, sidecar, and shell chrome.

The UI packages may contain pure document types/helpers shared with hosts. They must not import host backends.

### 6. Expected deletion targets

After the replacement paths are verified, remove:

- `packages/svg-compose/src/lib/desktop.ts` and the native/HTTP detection branches in `src/lib/persistence.ts`.
- Inline Wails/beacon/API-path logic from `packages/svg-compose/src/App.tsx`.
- `packages/screenshot-studio/src/desktop/runtime.ts`.
- Studio's exported singleton collections and module-wide collection queue.
- The global `FIT_CAMERA_EVENT` bus.
- Desktop `@/server/fns`, broad Studio `@/`, and migrated tool source aliases from Vite/TypeScript config.
- The archived Svelte desktop tree, removed in the completed prerequisite below.

Do not delete or migrate the Go methods, Node workspace API, Studio server functions/SQLite, Social Inspect API handlers, or persisted user data as part of this UI refactor.

---

## Completed prerequisite — remove the archived Svelte desktop

**Status: complete.** The owner confirmed the archived implementation should be deleted immediately so it cannot mislead future agents into treating it as a third supported host.

**Files removed or changed**

- Deleted `apps/desktop-svelte/` in full, including its copied Compose/Studio/Sound modules, routes, adapters, dependencies, and tests.
- Ported the archived Studio snapshot/queue regression cases into `packages/screenshot-studio/test/studio-collections.test.ts` before deletion.
- Removed archive-specific entries from `.gitignore` and root `vite.config.ts`.
- Updated `README.md` and `apps/desktop/README.md` to identify the React desktop as the only host.

**Behavior that must stay the same**

The active React desktop, standalone packages, Wails configuration, workspace membership, routes, and persisted data are unaffected. The deleted app was already outside the pnpm workspace and unused by the active build.

**Verification**

```bash
test ! -d apps/desktop-svelte
pnpm --filter @tigawanna/screenshot-studio exec vp test run test/studio-collections.test.ts
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
```

After deletion, the full Screenshot Studio suite passed (66 tests), the desktop suite passed (44 tests), both packages typechecked, and repository lint/format checks passed. Do not reintroduce an archived copy or describe it as a supported host in future plans.

---

## Ordered implementation steps

Each remaining step should land independently with both active hosts working.

### Step 1 — Inject SVG Compose capabilities without a new package

**Files to add/change**

- Add `packages/svg-compose/src/lib/capabilities.ts`.
- Add `packages/svg-compose/src/host/node-capabilities.ts` for fetch, localStorage, and beacon behavior.
- Split neutral validation/conflict helpers from host detection in `src/lib/persistence.ts`.
- Change `src/App.tsx` to accept capabilities and call them instead of host globals.
- Change `src/main.tsx` to pass the standalone adapter.
- Add `apps/desktop/frontend/src/lib/svg-compose-capabilities.ts`.
- Change `apps/desktop/frontend/src/routes/SvgComposeRoute.tsx` to pass the desktop adapter.
- Delete `packages/svg-compose/src/lib/desktop.ts` after its behavior moves to adapters.
- Update persistence/desktop tests and add capability/lifecycle tests. Use existing React DOM/jsdom; no new test dependency is required.

**Behavior that must stay the same**

- 900 ms autosave, serialized saves, stale-revision protection, local backup, server timestamp mirroring, and newest-copy restoration.
- Document plus viewport persistence; selection/tool/overlay/undo history remain transient.
- Edits made during hydration are not overwritten; a newer local copy is re-uploaded.
- `onReady(flush)` still supports shell navigation, and native close still echoes request IDs.
- Embedded header, theme tokens, keyboard behavior, import/export, and save labels remain unchanged.

Resolve two lifecycle ambiguities with tests before cutover: flush must not acknowledge success before hydration/pending work is accounted for, and the team must explicitly decide whether local-backup-only success may allow native close. Keep those decisions separate from the mechanical adapter move.

**Verification**

```bash
pnpm --filter @tigawanna/svg-compose test
pnpm --filter @tigawanna/svg-compose typecheck
pnpm --filter @tigawanna/svg-compose build
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
```

Also verify:

- `rg -n 'window\.go|window\.runtime|/api/workspace|workspace:flush' packages/svg-compose/src/App.tsx` returns no host coupling.
- Standalone: edit, wait for autosave, reload, and confirm SVG plus viewport restore.
- Desktop: edit, navigate away and back, close/reopen, and confirm the native workspace restores. Exercise save failure and local-backup status.

### Step 2 — Formalize the SVG Compose `./ui` package export

**Files to add/change**

- Add `packages/svg-compose/src/ui/index.ts` exporting the screen and public capability/document types.
- Add UI pack/library configuration and `build:ui`/`dev:ui` scripts in `package.json`/Vite config.
- Add `./ui` and `./ui/styles.css` exports; retain `dist` in published files.
- Change standalone and desktop imports to `@tigawanna/svg-compose/ui`.
- Change desktop CSS import to the exported stylesheet.
- Remove `@assets/svg-compose` from desktop Vite and TypeScript aliases.
- Make the Compose root class unconditional and keep standalone-only CSS in `main.tsx`.
- Add export checks and a boundary test proving the UI entry does not pull in `src/host` or `server`.

**Behavior that must stay the same**

Everything in Step 1, plus standalone/embedded visual parity and lazy desktop loading. Do not consolidate the two skins beyond making the shared root class consistent.

**Verification**

```bash
pnpm --filter @tigawanna/svg-compose build:ui
pnpm --filter @tigawanna/svg-compose check-exports
pnpm --filter @tigawanna/svg-compose test
pnpm --filter @assets-toolbox/desktop typecheck
pnpm --filter @assets-toolbox/desktop build
pnpm why react dompurify
```

Run both hosts through the root development/watch workflow and confirm a UI source edit hot-updates both. Re-run the Step 1 manual save/restore checks.

### Step 3 — Inject Screenshot Studio capabilities and host navigation/lifecycle

**Files to add/change**

- Add `packages/screenshot-studio/src/ui/capabilities.tsx` with the grouped API, subscription, and provider types.
- Add a standalone host adapter wrapping `src/server/fns.ts` and `/api/live`.
- Change `components/studio.tsx`, `project-home.tsx`, and `settings-drawer.tsx` to consume injected capabilities.
- Make `onHome` and `onOpenBoard` required host callbacks; remove router imports and fallback `<Link>` behavior from screens.
- Move Studio native active/flush subscription and acknowledgement into the desktop adapter using `apps/desktop/frontend/src/lib/desktop.ts`; delete `src/desktop/runtime.ts`.
- Change standalone routes and desktop `ScreenshotStudioRoutes.tsx`/`ProjectToolRoute.tsx` to provide capabilities and callbacks.
- Normalize `renameBoard` in both adapters and remove the screen's cast/fallback branch.
- Remove the exact `@/server/fns` rewrite from desktop Vite/TypeScript config once no screen imports it.

**Behavior that must stay the same**

- Board list/create/clone/delete/focus, settings, editing, optimistic updates, undo/restore, export, templates, and reload.
- Standalone SSE updates; desktop's current no-live-subscription behavior.
- Desktop flush-before-navigation and native close handshake.
- Embedded/standalone navigation and header differences.

**Verification**

```bash
pnpm --filter @tigawanna/screenshot-studio test
pnpm --filter @tigawanna/screenshot-studio typecheck
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
```

Static checks:

```bash
rg -n '@/server/fns|@tanstack/react-router|@/desktop/runtime|new EventSource' \
  packages/screenshot-studio/src/components
```

Expect no matches. Manually create/rename/clone/edit/undo/export a board in both hosts, verify two standalone tabs update through SSE, and verify desktop navigation/close flushing.

### Step 4 — Replace Studio singleton collections with a per-instance runtime

**Files to add/change**

- Replace `src/lib/studio-collections.ts` singleton exports with `createStudioCollections(scopeId)`.
- Give every collection ID and mutation queue an instance scope.
- Add `src/ui/collections.ts`, `mutations.ts`, and `provider.tsx`.
- Move hydration, apply/merge, mutation serialization, pending operations, failure state, project-generation checks, and flush into the runtime created by the host.
- Change `StudioShell` to read the provided collections with `useLiveQuery` and call provided semantic mutations.
- Create the runtime in the standalone board route and both desktop Studio mount paths.
- Replace global `FIT_CAMERA_EVENT` with a scoped runtime command/callback.
- Add two-instance isolation tests, building on the snapshot/queue regression cases already ported into the canonical collection suite.

**Behavior that must stay the same**

- Snapshot hydration, optimistic node/board updates, event ordering/counts, error reporting, mutation serialization, stale-project protection, and flush results.
- One Studio's load/clear/mutation must never alter another Studio's rows or queue.

**Verification**

```bash
pnpm --filter @tigawanna/screenshot-studio test
pnpm --filter @tigawanna/screenshot-studio typecheck
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
```

Require a test that mounts two runtimes with different scopes, loads different snapshots, mutates one, and proves the other is unchanged. Manually repeat Step 3's board operations and desktop flush checks.

### Step 5 — Formalize Studio `./ui`/`./core` exports and remove desktop source aliases

**Files to add/change**

- Add `src/ui/index.ts` and `src/core/index.ts`; keep server functions, Start routes, Nitro, and host adapters outside both entry graphs.
- Add a library build alongside the existing Start app build, including `build:ui`/`dev:ui`, declarations, and export checks.
- Add `./ui`, `./core`, and `./ui/styles.css` exports; include `dist` in package files.
- Split standalone global CSS from shared Studio CSS and ship a compiled Studio stylesheet. Add a portal container/theme wrapper for body-mounted sheets and previews.
- Change standalone and desktop imports to package subpaths.
- Move `src/desktop/browser-fns.ts` and `project-db.ts` into `apps/desktop/frontend/src/lib/studio/`; update `lib/mcp.ts` and template code to use host/core imports.
- Change desktop template saving to accept the current Studio snapshot instead of reopening IndexedDB directly.
- Remove `@assets/screenshot-studio`, broad `@/`, and remaining Studio source aliases from desktop Vite/TypeScript config.
- Replace `apps/desktop/frontend/src/styles/studio.css` source import/`@source` with the exported stylesheet.

**Behavior that must stay the same**

Everything in Steps 3–4. Non-Studio desktop pages must remain visually unchanged. Light, dark, pitch-black, and custom themes must still work, including body-portaled content.

**Verification**

```bash
pnpm --filter @tigawanna/screenshot-studio build:ui
pnpm --filter @tigawanna/screenshot-studio build
pnpm --filter @tigawanna/screenshot-studio check-exports
pnpm --filter @tigawanna/screenshot-studio test
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
pnpm --filter @assets-toolbox/desktop build
pnpm why react @tanstack/db @tanstack/react-db
```

Static checks:

```bash
rg -n '@/server/fns|@/desktop/runtime|new EventSource|window\.runtime' \
  packages/screenshot-studio/src/ui

rg -n 'export const (boardCollection|nodesCollection|eventsCollection|assetsCollection)' \
  packages/screenshot-studio/src
```

Both should return no matches. Run both hosts and verify editing the UI entry updates both through the watch workflow. Check sheets/lightboxes, templates, all desktop themes, and unrelated desktop pages.

### Step 6 — Formalize Social Inspect `./ui` and inject its API capabilities

**Files to add/change**

- Add `InspectorCapabilities` and change `InspectorPage.tsx` to call `inspect`/`assetUrl` instead of constructing API paths.
- Add standalone and desktop fetch adapters. Keep standalone URL search and desktop project-document persistence in their routes.
- Add `app/src/ui/index.ts` and include it in the existing pack entries.
- Add `./ui` and `./ui/styles.css` exports; correct CSS side-effect metadata.
- Change standalone and desktop imports/CSS imports to package subpaths.
- Remove `@assets/social-inspect` and `@inspect` desktop aliases after the packed UI contains the pure helpers/types it needs.
- Parameterize the embedded command-bar header offset.
- Add request abortion/race, clipboard-failure, and capability-contract tests using existing tooling.

**Behavior that must stay the same**

- Initial inspection, request cancellation, error/loading states, previews, assets, meta/fixes/checks tabs, clipboard actions, `/` focus shortcut, and gallery keyboard/portal behavior.
- Standalone `?url=` synchronization and desktop project-document/URL synchronization.
- Go and TypeScript backends remain unchanged.

**Verification**

```bash
pnpm --filter @tigawanna/social-inspect test
pnpm --filter @tigawanna/social-inspect typecheck
pnpm --filter @tigawanna/social-inspect build
pnpm --filter @tigawanna/social-inspect check-exports
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
(cd apps/desktop && go test ./...)
```

Static check:

```bash
rg -n '/api/inspect|/api/asset|window\.go|window\.runtime' \
  packages/social-inspect/app/src/ui
```

Expect no matches. Inspect the same local and remote URLs in both hosts, reload/restore the URL, test a failed request and clipboard denial, and verify embedded positioning under the desktop header.

### Step 7 — File routes: optional later work, recommended no-op

**Files to add/change:** none in this migration. Keep `router.tsx`, `router.test.ts`, and `lib/legacy-route.ts`.

**Behavior that must stay the same**

All existing URLs, active-project redirects, legacy hash conversion, lazy loading, shell blocking/flush, search handling, and styled not-found behavior.

**Verification**

```bash
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
```

Add navigation-level tests for active/no-active-project redirects, unknown package slugs, board-ID handling, query behavior, `replayTour=1` cleanup, and legacy hash replacement. Only revisit file routes if the route surface grows substantially or the compatibility redirects are retired.

---

## Risks and mitigations

| Risk                                                   | Mitigation                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A removed Svelte copy gets reintroduced                | The archive is deleted; keep one React host and port useful tests before any future cleanup.                                                           |
| CSS leaks across tools                                 | One exported stylesheet per tool, root/token scoping, no standalone global CSS in desktop, portal theme handling, and visual checks of non-tool pages. |
| Hosts resolve different React/TanStack DB builds       | Real workspace exports, externalized React, host dedupe, exact existing versions, `pnpm why`, and two-instance tests.                                  |
| Studio collections remain module singletons            | Scoped IDs/queues, host-created runtime, no exported singleton collections, isolation test.                                                            |
| Zustand is added for state that is fine in `useState`  | No Zustand in this plan; use it only after a future demonstrated need for host-seeded client state.                                                    |
| Capability object identity recreates editors/runtimes  | Stable adapters and memoized per-instance providers; tests that rerender without resetting state.                                                      |
| Studio server/browser API mismatch leaks into UI       | Normalize in adapters, especially `renameBoard`; screens receive one contract.                                                                         |
| SVG stateful `TOOLS` singleton breaks multiple editors | Do not claim multi-editor support until tools are per-Stage and isolation is tested.                                                                   |
| Native close acknowledges before work is durable       | Test hydration/flush ordering and explicitly define backup-only failure semantics before cutover.                                                      |
| Social Inspect's runtime CLI packaging breaks          | Keep its UI export inside the existing package; do not move it to a private cross-tool package.                                                        |
| Package UI builds stale during development             | Add watch tasks and root workflow wiring; verify live edits in both hosts.                                                                             |
| Desktop `@/` alias makes routing/imports misleading    | Remove Studio's broad aliases by Step 5; keep the code router.                                                                                         |

---

## Repository-wide acceptance

After all selected steps:

```bash
pnpm --filter @tigawanna/svg-compose test
pnpm --filter @tigawanna/svg-compose typecheck
pnpm --filter @tigawanna/svg-compose build:ui
pnpm --filter @tigawanna/svg-compose check-exports

pnpm --filter @tigawanna/screenshot-studio test
pnpm --filter @tigawanna/screenshot-studio typecheck
pnpm --filter @tigawanna/screenshot-studio build:ui
pnpm --filter @tigawanna/screenshot-studio build
pnpm --filter @tigawanna/screenshot-studio check-exports

pnpm --filter @tigawanna/social-inspect test
pnpm --filter @tigawanna/social-inspect typecheck
pnpm --filter @tigawanna/social-inspect build
pnpm --filter @tigawanna/social-inspect check-exports

pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
pnpm --filter @assets-toolbox/desktop build
(cd apps/desktop && go test ./...)
test ! -d apps/desktop-svelte

pnpm lint
pnpm exec vp fmt --check .
pnpm check-types
pnpm test
pnpm why react @tanstack/db @tanstack/react-db
```

The root test script excludes the desktop, so the explicit desktop test/typecheck commands are required. Finish with `pnpm run desktop:build` and a native smoke test when the desktop environment is available.

Manual acceptance matrix:

1. SVG Compose saves/restores in standalone and desktop, including viewport, local fallback, navigation flush, and native close.
2. Screenshot Studio creates/edits/undoes/exports in both hosts; standalone SSE updates a second tab; desktop templates and native flush work.
3. Two Studio instances do not share collections, queues, camera commands, or errors.
4. Social Inspect inspects in both hosts and preserves URL behavior in router search/project documents.
5. Desktop themes, text scaling, sheets, galleries, and tool headers render correctly; unrelated pages are unchanged.
6. No packed UI entry imports Wails, Vite middleware, Node APIs, TanStack Start server functions, or host-specific HTTP paths.

The architecture inspection was read-only. The archived Svelte tree was then removed with owner approval and its useful collection tests were ported. Screenshot Studio tests (66), desktop tests (44), both package typechecks, and repository lint/format checks passed after deletion. Full application builds and the remaining migration verification gates have not been run yet.
