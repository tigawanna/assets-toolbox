# Changelog

All notable changes to `@tigawanna/screenshot-studio` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

### Added

- **Add strips** adds empty strips in the exact sizes Google Play and the App Store take, several at a time. Each preset
  also knows how many images the store takes, and strips outside that range say so.
- `list_sizes` and `add_collection` MCP tools.
- A Mac size for the App Store.

- **Clone for tablet** and **Clone for Chromebook** copy a strip into those Google Play sizes. Text and pictures keep
  their proportions, and device frames become tablets or laptops. `clone_collection` takes `format` for the same.
- A portrait tablet frame.

### Changed

- Exported files start with the store and device, such as `android-play-store-phone-my-app-01.png`.
- **Breaking for hosts:** `StudioHostApi.stripsSlices` needs `addCollections`. `openUrl` is new and optional. `./core` no
  longer exports `STORE_SLICE_LIMIT`; each preset has its own `min` and `max`.
- The tablet sizes are now 1440×2560 and 2560×1440, because Play only takes 9:16 and 16:9. Strips made in the old
  10:16 sizes stay as they are, and picking the new size is up to you.
- Export saves each slice as its own PNG instead of packing them into a ZIP.
- **Breaking for hosts:** `StudioHostApi.export.saveZip` is now `saveFiles(files, projectId)`. `./core` no longer
  exports `zipStore`, and `uniqueZipNames` is now `uniqueFileNames`.

### Fixed

- Shift + scroll moves the board sideways.

## [0.1.0] - 2026-11-24

### Added

- First public release.
- Local TanStack Start canvas for Google Play and App Store listing screenshots, started with `npx @tigawanna/screenshot-studio`.
- Boards as SQLite files, scene strips (five-up phone rows) with per-store cloning, device/text layers, fills, and PNG export of every strip.
- `screenshot-studio` CLI with `--port`, `--host`, and `--no-open`; `SCREENSHOT_STUDIO_DATA` overrides the data folder.
- **Experimental** Streamable HTTP MCP endpoint at `/mcp` for listing boards and mutating strips from an agent. It is not production ready — see [docs/mcp.md](./docs/mcp.md) for status and setup.

### Notes

- Requires Node.js 22.12+ for `node:sqlite` (still an experimental Node feature).
