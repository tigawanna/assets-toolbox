# Assets Toolbox desktop app

A Wails + Go desktop application with a React 19 and TanStack Router frontend.
The previous SvelteKit implementation has been removed; this React frontend is
the only desktop host.

## Requirements

- Go 1.26+
- Node.js 22.17+
- pnpm 10.27+
- Wails v3.0.0 (CLI: `wails3`)
- Linux: GTK 3, WebKitGTK 4.1, libsoup 3, and pkg-config

## Develop

From the repository root:

```bash
vp install
pnpm run desktop:dev
```

For browser-only UI work:

```bash
pnpm --filter @assets-toolbox/desktop dev
```

`pnpm run desktop:dev` also starts the headless Social Inspect API used by Vite's
`/api` proxy. Set `SOCIAL_INSPECT_DEV_API=0` to skip it.

The frontend uses one React root and one TanStack Router instance. Browser history
is used for shell and Screenshot Studio board routes; the Go asset server returns
`index.html` for client-side routes while missing assets still return 404.

## Build and test

```bash
pnpm run desktop:build
pnpm --filter @assets-toolbox/desktop test
pnpm --filter @assets-toolbox/desktop typecheck
(cd apps/desktop && go test -tags gtk3 ./...)
```

The executable is written to `apps/desktop/build/bin/assets-toolbox`.

## Releases

`.github/workflows/desktop-release.yml` builds a Linux amd64 binary, a Windows
amd64 `.exe`, and a universal macOS `.app` zip on native runners, then publishes
them with `SHA256SUMS` to a GitHub release. Push a `v*` tag or run the workflow
manually with a tag name to publish. End-user setup instructions are in
[`docs/install.md`](../../docs/install.md).

### Auto updates

Production builds register the Wails v3 updater against the same repository's
GitHub Releases. `SHA256SUMS` is used as the checksum asset, so each downloaded
artifact is digest-checked before the atomic swap. Each release publishes exactly
one swappable asset per platform: `assets-toolbox-linux-amd64`,
`assets-toolbox-windows-amd64.exe` and `assets-toolbox-darwin-universal.zip`.
The internal version is
injected from the release tag (`v0.2.0` → `0.2.0`) by the
build scripts; dev builds skip update checks entirely.

No GitHub token is needed for a public repository (the unauthenticated API rate
limit is ample for a six-hour poll). Only published, non-prerelease tags are
offered. A silent check runs on launch (it only opens the updater window when an
actual update exists), followed by a check every six hours. The staged update
lives beside the running binary — so installs under `/usr/bin` usually need
root; prefer a user-writable location such as `~/.local/bin`.

Digest-only verification authenticates against GitHub's TLS plus the checksum
file. For cryptographically signed payloads, generate a keypair with
`wails3 updater genkey`, publish `wails3 updater sign` output alongside each
release asset, add a provider that populates `Release.Verification.Signature`,
and embed the `.pub` key via `go:embed` in `Config.PublicKey`.

## Package integration

The desktop does not copy package applications or translate them into another
framework. Shared screens are imported from real package exports:

- `@tigawanna/svg-compose/ui`
- `@tigawanna/screenshot-studio/ui` and `@tigawanna/screenshot-studio/core`
- `@tigawanna/social-inspect/ui`

Each shared screen receives its capabilities from a desktop-owned adapter. No
UI entry imports Wails, a Vite middleware, a server function, or a hardcoded
HTTP path:

- SVG Compose uses Wails workspace methods in the native app and keeps the
  same-origin HTTP workspace API for browser preview.
- Screenshot Studio uses a desktop-owned IndexedDB adapter and a per-mounted
  collection/mutation runtime; Studio server functions stay in the standalone
  host.
- Social Inspect uses Go-backed `/api/inspect` and `/api/asset` through an
  injected capability object.

Brand Assets and Expo Assets still import browser-safe constants/types from
their packages while the interactive UI remains desktop-owned. Cabra Sound uses
the canonical Web Audio engine with a native React interface. Expo and Brand
generation run natively in Go (SVG sources are rasterized by resvg compiled to
WebAssembly and hosted by wazero, so no Node runtime is needed); the social card
is drawn in the webview's OG editor and handed to Go as a PNG. Go stages inputs
and writes exports directly into the open project's folder. Every save or export
(compose, Studio, Expo, brand) reports the resulting path in an in-app toast with
an "Open folder" action; source images still use a native picker. Native open
dialogs remember their last folder in `assets-toolbox/dialogs.json`. Brand Assets
also includes a visual OG card editor for placing text, shapes, and images before exporting a PNG.

## Routes

- `/` — package library
- `/packages/:slug` — package details or integration placeholder
- `/packages/svg-compose` — SVG editor
- `/packages/screenshot-studio` — Studio board list
- `/packages/screenshot-studio/board/:projectId` — Studio editor
- `/packages/social-inspect` — social metadata inspector
- `/packages/brand-assets` — favicon, OG card, and manifest generator
- `/packages/expo-assets` — Expo asset generator
- `/packages/cabra-sound` — sound browser and exporter
- `/whats-new` — in-app release notes and update information
- `/settings` — appearance preferences

## Settings

The `/settings` page controls the shell's appearance: theme (`Light`, `Dark`,
`Pitch black`, or `System`, which follows the OS live), **Scale everything**
(root `zoom`, applied through `--ui-scale`), **Scale text only** (a `--text-scale`
multiplier used by every font-size declaration), and a **Colors** section for the
primary accent (presets plus custom), background, and text color. The two scales
are independent and combine multiplicatively. The accent is written to `--accent`
and picked up by the shell and the embedded tool stylesheets, which derive their
highlight and focus tokens from it. Custom background and text colors set
`--canvas` and `--text` plus `data-custom-bg` / `data-custom-text` attributes;
the remaining palette is derived from them only while those preferences exist,
so default themes stay as authored. **Reset to system defaults** clears every
preference. The sidebar theme button cycles light → dark → pitch black → light.

Preferences are saved in local storage and applied by the pre-hydration script in
`frontend/index.html`, so they take effect before React mounts. Keep the storage
keys, defaults and clamping in that script in sync with `src/lib/theme.ts`.

## App icon

The source artwork is `appicon.svg`. It is copied to
`frontend/public/app-icon.svg` for the UI (sidebar brand mark and favicon), and
`build/appicon.png` is the 512×512 raster embedded by `main.go` for the app icon,
Linux window icon and macOS About box; the macOS release bundle also copies it
into `Contents/Resources`. Keep the PNG in sync when the SVG changes.

Wails v3 generates TypeScript bindings from the Go services. `desktop:dev` and
`desktop:build` regenerate `frontend/bindings` automatically; run
`wails3 generate bindings -ts -i` manually after changing a bound Go method.

## Persistence

Settings, templates and tool documents are plain JSON; image payloads are
SHA-256 content-addressed blobs; **Screenshot Studio uses an embedded SQLite
event store**. Two scopes:

**Global**, created on first launch at `<user config dir>/assets-toolbox/`
(`$XDG_CONFIG_HOME` override via `ASSETS_TOOLBOX_DATA`):

- `settings.json` — appearance and shell preferences (localStorage stays as the
  pre-hydration mirror)
- `templates/index.json` — global brand, Studio and asset templates, shared by
  every project
- `projects.json` — project registry, folder paths and the active project
- `dialogs.json`, `mcp/calls.jsonl`, and the legacy `svg-compose/workspace.json`

**Project-scoped**, inside the user's own project folder:
`<project folder>/.assets-toolbox/` holds `project.json`,
`documents/<tool>.json`, `assets/index.json` and
`assets/blobs/<hash[:2]>/<sha256>`. Opening a project folder checks only that
folder's own `.assets-toolbox`; a toolbox in a nested directory is ignored.
Deleting a project forgets it without touching the user's files; the explicit
"delete toolbox data" action removes only `.assets-toolbox`. Files use `0644`
and contain no absolute paths, so commits and clones carry the assets. Older
app-managed projects offer a "Move to folder" action that copies and verifies
their data before removing the old copy.

### Studio event store

`<project folder>/.assets-toolbox/studio.sqlite` holds the Studio board, nodes,
assets and an indexed `edit_log` using the **same table names as the npx
Screenshot Studio store**, so the two can share one file. `project.json` lists it
under `databases.studio`. To open the desktop board with the npx tool, point it at
the same folder:

```bash
SCREENSHOT_STUDIO_DATA=/path/to/project/.assets-toolbox npx @tigawanna/screenshot-studio
```

The desktop app appends event rows instead of rewriting a whole document, keeps a
materialized `studio_state` row for reads, writes a full keyframe every 200 events
and strips snapshots older than the newest 50 events in the same transaction.
Compaction never loads the event log into memory. Inline image data URLs are
externalized to `assets/blobs/<aa>/<sha256>` and referenced by relative link; the
editor and the npx-facing `assets` table still see data URLs.

The app never writes a `.gitignore` for you. `studio.sqlite` and its WAL/SHM
sidecars live alongside the other plain project files, so you decide what to
commit or ignore yourself.

The Go close-time flush handshake still waits for active editors to acknowledge
durable writes before quitting. SVG Compose keeps its localStorage backup.
