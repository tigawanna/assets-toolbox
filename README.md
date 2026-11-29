# assets-toolbox

<p align="center">
  <img src="./assets/banner.svg" alt="assets-toolbox — every tool your product's assets need" width="720" />
</p>

Tools for most of a product’s asset needs: React on the web, React Native, React on the server, then Google Play and App Store listing screenshots.

| Package                                                                                                                                     | What it does                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`@tigawanna/brand-assets`](./packages/brand-assets)                                                                                        | Favicon set plus an OG image from one SVG icon. Optional custom React OG component.                                                                                                                                      |
| [`@tigawanna/social-inspect`](./packages/social-inspect)                                                                                    | Local inspector for any URL: OG tags, favicons, social cards, scored issues, copyable fixes.                                                                                                                             |
| [`@tigawanna/expo-assets`](./packages/expo-assets)                                                                                          | Expo app icon, Android adaptive/monochrome icons, splash, web favicon, notification icon, and an `app.json` fragment from one logo.                                                                                      |
| <img src="./packages/screenshot-studio/assets/icon.svg" alt="" width="20" /> [`@tigawanna/screenshot-studio`](./packages/screenshot-studio) | **MCP (experimental).** Local canvas for Google Play and App Store listing screenshots. Boards are SQLite files; clone scene strips per store and export PNGs. Needs **Node.js with `node:sqlite`** (Node 22.12+).       |
| [`@tigawanna/svg-compose`](./packages/svg-compose)                                                                                          | Local SVG compositor. Import SVG files, flatten them into individually editable shapes, group/ungroup, draw basic shapes, then export SVG or PNG.                                                                        |
| [`@tigawanna/cabra-sound`](./packages/cabra-sound)                                                                                          | Web Audio sound engine: 182 procedurally generated UI sounds, persistent volume/mute, offline waveforms and WAV export. Includes a self-contained demo sound board, launchable with `npx @tigawanna/cabra-sound studio`. |

> `@tigawanna/cabra-sound` sound designs are based on [Bencho](https://github.com/cabralorenzo/bencho/tree/main/sounds) by cabralorenzo.

> [!WARNING]
> **The MCP endpoint in `screenshot-studio` is experimental and not production ready.** Tool names and schemas may change, there is no authentication, and CORS is open. Keep it bound to `127.0.0.1` and treat boards as disposable. See the [MCP guide](./packages/screenshot-studio/docs/mcp.md).

## Commands

```bash
pnpm install
pnpm build
pnpm test
pnpm check-types
pnpm lint
pnpm format
pnpm check-exports
pnpm quality
```

```bash
pnpm --filter @tigawanna/brand-assets build
pnpm --filter @tigawanna/social-inspect dev
pnpm --filter @tigawanna/expo-assets build
pnpm --filter @tigawanna/screenshot-studio dev
pnpm --filter @tigawanna/svg-compose dev
```

## Desktop app

`apps/desktop` is a Wails + Go application with a React 19 and TanStack Router
frontend. All six workspace tools—SVG Compose, Social Inspect, Brand Assets,
Expo Assets, Screenshot Studio, and Cabra Sound—are working desktop routes.
The shell keeps the original light/dark theme and card design, uses one React
root, and imports shared screens from browser-safe package UI exports instead of
maintaining Svelte translations or copied package UIs. The previous Svelte
implementation was removed so there is only one desktop host to maintain.

```bash
pnpm run desktop:dev
pnpm run desktop:build

# Browser-only frontend work
pnpm --filter @assets-toolbox/desktop dev

# Rebuild shared tool UI in watch mode when working outside `pnpm dev`
pnpm run dev:ui
```

`pnpm dev` runs the shared UI watch tasks alongside the standalone applications. `pnpm run desktop:dev` builds and watches the shared UI for the Wails host automatically.

The executable is written to `apps/desktop/build/bin/assets-toolbox`. The generic
`pnpm build`, `pnpm dev`, and `pnpm test` scripts exclude the native desktop target
so web-only environments do not need Go, GTK, or WebKitGTK. Turborepo discovers the
Go module through `go.work`; the explicit desktop commands build the React frontend
and native binary in one task graph:

```bash
pnpm exec turbo run build --filter=desktop
pnpm exec turbo run test --filter=desktop
pnpm exec turbo run lint --filter=desktop
```

See [`apps/desktop/README.md`](./apps/desktop/README.md) for prerequisites,
architecture, and the package integration workflow. For end-user setup on
Linux, macOS and Windows, see [`docs/install.md`](./docs/install.md).

### Desktop release

[`.github/workflows/desktop-release.yml`](./.github/workflows/desktop-release.yml)
builds Linux, Windows, and macOS binaries and publishes a GitHub release. It
runs when a tag matching `v*` is pushed, or when you start it by hand with a
`tag` input. A tag that contains a hyphen (for example `v0.2.0-beta.1`) is
published as a prerelease.

The version in the root `package.json` is the desktop release version. `pnpm desktop:release`
tags `v<version>` and pushes that tag when it is ahead of the latest `v*` tag,
which starts the workflow. Pass `major`, `minor`, or `patch` to bump the version
first; commit and push that change, then run the command again so the tag points
at the commit that contains it.

Release notes live in [`CHANGELOG.md`](./CHANGELOG.md) and are shown to users on
the in-app **What's new** page (`src/lib/changelog.ts`). Add the release there
before tagging so an automatic update can explain what changed.

```bash
pnpm desktop:release minor
git add package.json && git commit -m "Bump desktop release to the next minor."
git push origin main
pnpm desktop:release

# Or dispatch without pushing a new tag
gh workflow run "Desktop release" --ref main -f tag=v0.2.0
```

Git has no post-push hook, so run `pnpm desktop:release` after the push. If the
committed version already has a tag, the command does nothing. The publish step
uses the `tag` input when the workflow is dispatched, and the pushed tag name
otherwise.

## Install

**Linux (amd64) / macOS (universal):**

```bash
curl -fsSL https://raw.githubusercontent.com/tigawanna/assets-toolbox/main/scripts/install.sh | sh
```

**Windows (amd64, PowerShell):**

```powershell
irm https://raw.githubusercontent.com/tigawanna/assets-toolbox/main/scripts/install.ps1 | iex
```

Both installers download the latest release, verify its `SHA256SUMS` checksum,
and install into a user-writable location (`~/.local/bin` on Linux,
`~/Applications` on macOS, `%LOCALAPPDATA%\AssetsToolbox` on Windows). Add
`~/.local/bin` to your `PATH` if the Linux script asks you to. Pin a version with
`sh -s -- v0.2.0` instead of `sh`.

Linux needs the WebKitGTK 4.1 runtime first (Debian 12 / Ubuntu 23.04 / Zorin 18):

```bash
sudo apt install -y libgtk-3-0 libwebkit2gtk-4.1-0 \
  libjavascriptcoregtk-4.1-0 libsoup-3.0-0 libayatana-appindicator3-1
```

Windows needs the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
if it isn't already installed. macOS is unsigned: on first launch use
**Right-click → Open → Open**.

Production builds check for updates on launch (silently, opening the window only
when an update exists) and every six hours. Choose **Install**, then
**Restart & Apply**. Manual download and checksum steps are in
[`docs/install.md`](./docs/install.md).

## Logs

The app writes structured logs (startup, version, Wails system messages, update
checks and shutdown) to a dated file in your user config directory:

- Linux: `~/.config/assets-toolbox/logs/`
- macOS: `~/Library/Application Support/assets-toolbox/logs/`
- Windows: `%AppData%\assets-toolbox\logs\`

The newest seven daily files are kept. The active path is printed at startup.

## Website

`apps/site` is the Svelte + TypeScript landing page, hosted at
<https://tigawanna.github.io/assets-toolbox/>. It imports the desktop app icon from
this repo and shows real screenshots from `apps/site/public/screenshots`.

```bash
pnpm --filter @assets-toolbox/site dev      # http://127.0.0.1:5173
pnpm --filter @assets-toolbox/site check    # svelte-check
pnpm --filter @assets-toolbox/site build
```

To deploy, set **Settings → Pages → Source: GitHub Actions**. The
[`pages.yml`](./.github/workflows/pages.yml) workflow builds and publishes on
pushes to `main`, and can also be started by hand. Set `GITHUB_PAGES=true` when
building locally if you want the same `/assets-toolbox/` base path used on Pages.

## Quick use

```bash
npx @tigawanna/brand-assets --icon ./public/logo.svg --out ./public \
  --title "My site" --component ./src/og/OgImage.tsx

npx @tigawanna/social-inspect https://example.com

npx @tigawanna/expo-assets --icon ./logo.svg --out ./assets/images \
  --brand-color '#0f100f' --splash-bg '#ffffff' --image-width 200

pnpm --filter @tigawanna/screenshot-studio dev
# http://127.0.0.1:4320  ·  MCP http://127.0.0.1:4320/mcp
npx @tigawanna/screenshot-studio
```

Screenshot studio boards default to `.screenshot-studio/projects/`. See the [package README](./packages/screenshot-studio/README.md).

`svg-compose` is a client-only app at http://127.0.0.1:4330 — import SVGs by file picker or drag/drop, and see the [package README](./packages/svg-compose/README.md) for the flatten/detach workflow and shortcuts.

## Usage guides

Each package ships its own detailed guide in the npm tarball:

- [brand-assets](./packages/brand-assets/docs/usage.md) — CLI flags, custom OG component contract, programmatic API
- [expo-assets](./packages/expo-assets/docs/usage.md) — CLI flags, merging the `app.json` fragment, source image prep
- [social-inspect](./packages/social-inspect/docs/usage.md) — CLI, programmatic API, local vs remote URLs, SSRF guard
- [screenshot-studio](./packages/screenshot-studio/docs/usage.md) — editor workflow, board files, export, live updates
- [screenshot-studio MCP](./packages/screenshot-studio/docs/mcp.md) — experimental agent endpoint, tools, and limitations

Release notes live in each package's `CHANGELOG.md`.

## Publishing

`@tigawanna/brand-assets`, `@tigawanna/cabra-sound`, `@tigawanna/expo-assets`, `@tigawanna/social-inspect`, and `@tigawanna/screenshot-studio` are public scoped packages (`publishConfig.access: "public"`). Their tarballs include the built `dist`/`.output`, `docs/`, `LICENSE`, and `CHANGELOG.md`. `svg-compose` is `private: true` and remains a local-only app.

From a clean checkout:

```bash
pnpm install
pnpm build
pnpm check-types
pnpm check-exports
pnpm test

pnpm --filter @tigawanna/brand-assets publish
pnpm --filter @tigawanna/expo-assets publish
pnpm --filter @tigawanna/social-inspect publish
pnpm --filter @tigawanna/screenshot-studio publish
```

`prepublishOnly` rebuilds and re-checks exports before each of the library packages is published. Bump versions with `pnpm --filter <package> release` (where available) before publishing.
