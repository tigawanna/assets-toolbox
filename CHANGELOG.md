# Changelog

All notable changes to Assets Toolbox are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Desktop releases are published from `v*` tags on GitHub. The in-app **What's new** page
shows the released entries below, so an update can explain itself without opening a browser.

## [Unreleased]

### Added

- In-app **What's new** page with an unread badge after an update, plus links to GitHub Releases.
- Right-click context menu on the Icon Compose canvas: Duplicate, Lock/Unlock, Hide/Show,
  Bring to front, Send to back and Delete. Locked items stay out of the selection until unlocked.

### Fixed

- Expo Assets source artwork rows no longer blow up when a logo is selected; labels and buttons
  stay readable in narrow windows.
- Save, download and export icons now share one downward-arrow-into-a-tray glyph; Icon Compose's
  Import control uses the upward arrow instead.

## [0.2.0] - 2026-11-30

### Added

- **Automatic updates** from GitHub Releases: a silent check on launch and a six-hour poll,
  checksum verification, staged replacement and an Install / Restart & Apply flow.
- Feedback page with bug, idea and docs links that prefill GitHub issues with app version,
  platform and Go version.
- Release install instructions and swappable per-platform release assets.

### Changed

- Desktop shell migrated to Wails v3, including the new runtime bindings and updater.
- GitHub Actions updated to Node 24-compatible major versions.

## [0.1.2] - 2026-11-29

### Added

- Project-folder import browser, shadcn-styled selects and broader desktop polish.
- A Svelte marketing site with tool, showcase, desktop, workflow and GitHub sections.

### Changed

- Dependency updates, including `image-size` and Echo security patches.

## [0.1.1] - 2026-11-29

### Added

- First desktop release with local projects, six asset tools, MCP support, appearance settings
  and named custom themes.
- Copyable development error reports with stack traces.

[Unreleased]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.2.0
[0.1.2]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.2
[0.1.1]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.1
