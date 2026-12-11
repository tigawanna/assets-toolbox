# Changelog

All notable changes to Assets Toolbox are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Desktop releases are published from `v*` tags on GitHub. The in-app **What's new** page
shows the released entries below, so an update can explain itself without opening a browser.

## [Unreleased]

## [0.2.5] - 2026-12-11

### Changed

- Saved assets are now easy to find in the project folder: `.assets-toolbox/assets/` has one
  folder per tool (`brand-assets/`, `icon-compose/`, `ai-generate/`, …, plus `imported/` for
  files you added yourself), and each file keeps the name its tool gave it, such as
  `favicon-32x32.png`. A different file with the same name gets `-1`, `-2`, and so on.
  Existing projects move to the new layout the first time their assets are listed.

### Added

- The project assets preview has a Delete button (and the Delete key), with a confirmation step.
- The Brand Assets social-card editor can place an image from the project's assets.

## [0.2.4] - 2026-12-11

### Added

- **AI Generate** tool: create assets with Gemini or OpenRouter and send the result straight into Icon Compose.
- Dropping image files onto the desktop app imports them; unsupported files are skipped.
- On Linux the app installs its own menu entry and icon on first launch, so a binary downloaded
  from the releases page works without the install script.
- New Project fills in the project name from the chosen folder's name.
- Project folders explain themselves: `.assets-toolbox/` gets a README linking to the download
  page, and `project.json` names the app and its homepage.
- Every import window opens on a **Project assets** tab: pick anything saved in the project (with
  thumbnails, newest first) straight into Icon Compose, Screenshot Studio, Expo Assets or Brand
  Assets. Import buttons now say "Import from project", and Icon Compose lists it first.

### Fixed

- Icon Compose: Ctrl+Z / Ctrl+Y now work right after using a colour picker, slider or number field
  in the inspector, and a whole slider or colour drag undoes in one step.
- Icon Compose: undo keeps the current selection, and no longer records steps that change nothing.
- Icon Compose: after double-clicking into an icon, clicking or double-clicking a neighbouring icon
  switches to it instead of staying stuck until Escape. Entering an imported icon now selects its
  first visible shape, so the resize handles show.
- Brand Assets social-card editor: undo/redo work after using its sliders and colour pickers.
- Linux: the dock shows the app icon instead of a generic one.
- Linux: Ctrl+Z and Ctrl+Shift+Z reach the editors. Wails intercepted them and only undid typing
  in text fields, so Icon Compose, the social-card editor and Screenshot Studio never saw them.
- Icon Compose: the tool buttons respond to clicks again. A hidden Import SVG control covered the
  whole tool panel and caught every click.
- "Open folder" on a Saved notification opens the folder holding the saved file instead of failing
  with "Could not open this folder."

## [0.2.2] - 2026-11-30

### Added

- Static **Privacy Policy** and **Terms of Service** pages on the website, linked from the footer.
  They document that the tools collect no data, need no account and keep assets on your device.
- In-app **What's new** page with an unread badge after an update, plus links to GitHub Releases.
- Right-click context menu on the Icon Compose canvas: Duplicate, Lock/Unlock, Hide/Show,
  Bring to front, Send to back and Delete. Locked items stay out of the selection until unlocked.
- Dedicated **Logs** and **Storage** screens. The log viewer gives most of the window to log text,
  with a collapsible file list, line filtering and an errors-only view.
- WebView errors (uncaught exceptions, rejected promises and render-boundary failures) are written
  to the daily log file, so bug reports copied from the viewer include UI failures.

### Changed

- Settings no longer squeezes logging and storage into cards; it links to their own screens.
- The native folder picker now explains why it is open: New Project asks for "Select a folder for
  your new project", and the button tooltip spells out that assets land in `.assets-toolbox`.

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

[Unreleased]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.2.2
[0.2.0]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.2.0
[0.1.2]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.2
[0.1.1]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.1
