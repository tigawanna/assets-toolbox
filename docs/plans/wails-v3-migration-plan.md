# Wails v2 → v3 migration plan

Status: **implementation in progress — core migration done, final validation pending** (2026-11-29). Target: `github.com/wailsapp/wails/v3 v3.0.0`.

Why: v3 ships the built-in `app.Updater` (GitHub Releases provider, signed payloads). v2 has no
built-in updater, so this migration is the prerequisite for the auto-update work. v3.0.0 is the
stable desktop release (Windows/macOS/Linux); mobile stays out of scope.

### Progress

Done: dependency swap; Go runtime migration (`main.go`, `app.go`, `assetgen.go`, both
`single_instance*.go`); v3 bindings generated and committed; `@wailsio/runtime` dependency and
Vite plugin; transitional `window.go` / `window.runtime` bridge installed only inside Wails;
direct binding imports updated (`getSystemInfo` waits for the bridge probe); `wails.json` removed;
`build/config.yml` + `Taskfile.yml` added;
scripts, Turbo config and release workflow switched to `wails3` and the `gtk3` tag; macOS
universal bundle script added. `go test -tags gtk3 ./...` and desktop `tsc --noEmit` pass.

Verified: `go test -tags gtk3 ./...`, desktop `tsc --noEmit`, desktop Vitest (91 tests), targeted
`vp check` on changed files, and a `wails3 build` smoke build using the staged WebKitGTK sysroot.

Pending: a repo-wide `vp check` (currently blocked by pre-existing formatting issues in unrelated
files) and the signed-payload upgrade described in Phase 5. Manual desktop smoke test passed
(user clicked through the dev build after the dev asset-proxy fix).

## Scope / constraints

- Existing uncommitted user work (`AppShell.tsx`, `HelpPage.tsx`, `router.tsx`, `apps/site/*`,
  `github.ts`, `FeedbackPage.tsx`) must not be touched.
- Keep the current behaviour: SPA asset server + `/api/*` routes, close-time flush handshake,
  native dialogs/clipboard, MCP event bridge, headless MCP HTTP/STDIO modes, single-instance lock
  in production only, WebKitGTK 4.1 on Linux.
- Keep shared packages (`packages/svg-compose`, `packages/screenshot-studio`) browser-agnostic:
  they may only see `window.go` / `window.runtime` shaped adapters, never Wails imports.
- No new remote dependencies beyond the pinned Wails v3 module and `@wailsio/runtime@3.0.0`.

## Phase 0 — Document + dependency (this phase)

- [x] Inventory v2 usage: 5 Go files import Wails v2; only `main.go` calls `wails.Run`.
- [x] Write this plan.
- [x] `apps/desktop/go.mod`: replaced `wails/v2 v2.17.1` with `wails/v3 v3.0.0`, ran `go mod tidy`.

## Phase 1 — Go runtime migration

| v2                                                  | v3                                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wails.Run(&options.App{...})`                      | `application.New(application.Options{...})` + `app.Window.NewWithOptions(...)` + `app.Run()`                                                            |
| `Bind: []interface{}{app}`                          | `Services: []application.Service{application.NewService(app)}`                                                                                          |
| `App.ctx` + `startup(ctx)`                          | `*application.App` injected in `NewApp(app)`; event listeners registered once                                                                           |
| `OnShutdown`                                        | `Options.OnShutdown func()`                                                                                                                             |
| `OnBeforeClose(ctx) bool`                           | `Options.ShouldQuit func() bool`                                                                                                                        |
| `runtime.EventsEmit(ctx, name, args...)`            | `app.Event.Emit(name, args...)` (multi-arg becomes `[]any` in `event.data`)                                                                             |
| `runtime.EventsOn(ctx, name, func(...interface{}))` | `app.Event.On(name, func(*application.CustomEvent)) func()`                                                                                             |
| `runtime.Quit(ctx)`                                 | `app.Quit()`                                                                                                                                            |
| `runtime.OpenDirectoryDialog`                       | `app.Dialog.OpenFileWithOptions(&application.OpenFileDialogOptions{CanChooseDirectories: true, CanChooseFiles: false, ...}).PromptForSingleSelection()` |
| `runtime.OpenFileDialog` + `FileFilter`             | `app.Dialog.OpenFileWithOptions(...).AddFilter(...).PromptForSingleSelection()`                                                                         |
| `runtime.SaveFileDialog`                            | `app.Dialog.SaveFileWithOptions(...).PromptForSingleSelection()`                                                                                        |
| `runtime.ClipboardSetText`                          | `app.Clipboard.SetText`                                                                                                                                 |
| `assetserver.Options{Assets, Handler, Middleware}`  | `application.AssetOptions{Handler, Middleware}` (same shape)                                                                                            |
| `linux.Options{Icon, WebviewGpuPolicy}`             | `WebviewWindowOptions.Linux = application.LinuxWindow{Icon, WebviewGpuPolicy}`; `Options.Linux.ApplicationID` for GTK app id                            |
| `mac.Options{About}`                                | `Options.Icon` (v3 default About box uses it)                                                                                                           |
| `SingleInstanceLock *options.SingleInstanceLock`    | `Options.SingleInstance *application.SingleInstanceOptions`                                                                                             |
| Linux build tag `webkit2_41`                        | `gtk3` (v3 default is GTK4/WebKitGTK 6.0; `gtk3` keeps WebKitGTK 4.1 and the existing sysroot/packaging)                                                |

Preserve test seams: keep `App.quit` / `App.emit` function fields, now bound to `app.Quit` /
`app.Event.Emit`. `acknowledgeFlush` and `flushID` keep accepting `...interface{}` so the existing
Go tests stay green; only the event-adapter layer converts to/from `*application.CustomEvent`.

Files: `main.go`, `app.go`, `assetgen.go`, `single_instance.go`, `single_instance_dev.go`.

## Phase 2 — Frontend bridge

v3 has no `window.runtime` / `window.go`; bindings are generated into `frontend/bindings` and call
`@wailsio/runtime` by numeric method ID. To avoid a big-bang rewrite of every host adapter and
shared-package bridge, install one transitional compatibility layer at startup:

- `apps/desktop/frontend/src/lib/v3-bridge.ts` (new, import-order-first in the app entry):
  - wraps `Events.On` / `Events.Emit` into the v2-shaped `window.runtime.EventsOn/EventsEmit`:
    `data.length === 1 ? data[0] : data` on emit; spread array data into callback args on receive;
  - proxies generated `App` bindings onto `window.go.main.App` so existing adapters and
    `packages/svg-compose/src/host/legacy-bridges.ts` keep working unchanged in desktop and browser.
- Add `@wailsio/runtime@3.0.0` to `apps/desktop/frontend/package.json`; add the Vite plugin
  `wails("./bindings")` to `apps/desktop/frontend/vite.config.ts`.
- Replace the two direct imports from `../lib/wailsjs/go/main/App` with generated binding imports
  (`ToastViewport.tsx`, `ProjectHome.tsx`) — these are user-owned files? No: only `AppShell.tsx`,
  `HelpPage.tsx`, `router.tsx` are dirty; these two are clean and safe to edit.
- Generate bindings with `wails3 generate bindings -ts -i`; commit generated output (or keep it
  generated at build time by the Taskfile — see Phase 3).
- Regenerate/verify frontend unit tests that stub `window.runtime` / `window.go`: the stubs stay
  valid because the compat layer keeps the same shapes.
- Remove the stale `frontend/src/lib/wailsjs/**` ignore rules once the v2 runtime directory is gone.

Compat layer is deliberately isolated; follow-up can replace adapters with direct
`@wailsio/runtime` imports one host at a time (see `docs/plans/shared-ui-feasibility*.md`).

## Phase 3 — Tooling / build / CI

- v3 CLI is `wails3` (already installed locally as v3.0.0); `wails3 build`/`dev` delegate to
  `Taskfile.yml`.
- Add `apps/desktop/build/config.yml` (v3 schema) with `info` matching current app metadata and
  `dev_mode.executes` that (1) builds with `-tags gtk3`, (2) runs the existing workspace frontend
  watcher + `social-inspect-api`, (3) runs the app.
- Add minimal root `apps/desktop/Taskfile.yml` with `build`, `run`, `dev`, `package` tasks that
  reuse existing scripts rather than copying the whole generated template. Keep output at
  `build/bin/<name>` with release-friendly names.
- `scripts/desktop.mjs`: invoke `wails3` (keep WebKitGTK sysroot staging, allowlist, watchers).
- `apps/desktop/turbo.json` / root `package.json`: `-tags gtk3` instead of `webkit2_41`, `wails3 build`.
- `.github/workflows/desktop-release.yml`: `go install github.com/wailsapp/wails/v3/cmd/wails@v3.0.0`
  (verify CLI path), `wails3 build GOOS=...` or direct `go build -tags gtk3,...` with the same
  artifact names; GTK 4.1 sysroot deps unchanged.
- Delete `apps/desktop/wails.json` (v2-only config) after config.yml lands.
- Update `apps/desktop/README.md`.

## Phase 4 — Verification

- `go test -tags gtk3 ./...` and `go test -tags gtk3,dev ./...` from `apps/desktop` (sysroot via
  `scripts/wails-sysroot.mjs`).
- `vp check` / `vp test` at repo root (per AGENTS.md).
- Frontend typecheck; confirm both browser preview and desktop dev still fire flush/active/MCP events.
- Manual smoke: open/choose folder/save dialogs, close flush handshake, headless MCP HTTP + STDIO.
- Production `wails3 build` on Linux with `-tags gtk3`; Windows/macOS CI builds.

## Phase 5 — Updater

Implemented: `updater.go` (`!dev`) registers `app.Updater` with the GitHub Releases provider,
`ChecksumAsset: "SHA256SUMS"`, a custom asset matcher that selects the raw Linux binary, Windows
`.exe` or macOS universal `.app` zip (never the multi-entry Linux tarball), and a 6-hour check
interval plus a silent check on launch that only opens the window when an upgrade exists.
`updater_dev.go` makes dev builds a no-op. `appVersion` is injected with
`-X main.appVersion=<tag without v>` in `Taskfile.yml` and `package-macos.mjs`; headless modes
return before updater init.

Signature verification (implemented): `updater_signed.go` wraps the GitHub provider, fetches
`<asset>.sig` (base64 Ed25519ph over the asset's SHA-512) and sets `Config.PublicKey` from the
embedded `updater-public-key.txt`, so unsigned or tampered releases are rejected. The release job
signs artifacts with `go run ./cmd/release-sign sign` using the `UPDATER_SIGNING_KEY` secret and
fails if the secret is missing. Versions up to 0.2.3 have no key and ignore `.sig` assets, so they
keep updating on the SHA256SUMS digest. To rotate the key, run `release-sign keygen`, commit the new
public key and update the secret; installed copies only trust releases signed with the key they
were built with, so ship one release signed with the old key that contains the new public key.

Release artifacts were simplified to the swappable assets only: the Linux `.deb` and
multi-entry `.tar.gz` (and `scripts/package-linux.mjs`) were removed from the release pipeline;
[`docs/install.md`](../install.md) documents manual installation per platform.

## Decision log

- **Compat layer over big-bang frontend rewrite**: keeps browser-preview fallbacks and shared
  packages working; one place to remove later. The bridge installs itself only after a local
  `/__desktop` probe served by the Go asset middleware, so browser previews never see `window.go`
  or `window.runtime`.
- **Keep GTK 3 / WebKitGTK 4.1 (`gtk3` tag)**: matches the staged sysroot and the documented system
  dependencies; avoids adding GTK4/WebKitGTK 6.0 build deps during migration.
- **Dev asset passthrough**: when `FRONTEND_DEVSERVER_URL` is set, `newSPAHandler` delegates every
  request to v3's Vite proxy; serving the stale embedded `index.html` in dev produced a blank
  WebView because its bundled `/assets/*.js` files do not exist on the dev server.
- **No generated template build system**: existing pnpm/Turbo scripts stay the source of truth;
  Taskfile is a thin adapter for the v3 CLI.
