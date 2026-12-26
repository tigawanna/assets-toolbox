# Changelog

All notable changes to Assets Toolbox are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Desktop releases are published from `v*` tags on GitHub. The in-app **What's new** page
shows the released entries below, so an update can explain itself without opening a browser.

## [Unreleased]

## [0.2.15] - 2026-12-26

### Fixed

- **Update checks work when GitHub refuses them.** GitHub allows 60 checks an hour per internet
  address, often shared with other people, and the app then said "403 Forbidden" and stayed on the
  old version. It now reads the public release feed instead.
- **Updates download on slow connections.** The download was cut off after 30 seconds; it now has
  15 minutes.

## [0.2.14] - 2026-12-26

### Fixed

- **Agents can send screenshots over MCP.** Requests over 1 MB were cut off, so `studio.put_board`
  could not save a board with a few real screenshots, and `assets.add` failed far below its own
  16 MB limit. MCP requests can now be 64 MB, and a larger one gets a clear error.
- **Screenshot Studio exports PNGs without an alpha channel** when nothing in them is see-through.
  Google Play asks for that in a feature graphic, and every export had one.
- **Pinching in Screenshot Studio zooms the board** on Linux. It used to magnify the whole window,
  toolbars and all.

## [0.2.11] - 2026-12-22

### Added

- **Brand Assets usage notes.** Generating brand assets now also writes a `README.md` beside
  them (in `.assets-toolbox/assets/brand-assets/`) with exact placement notes for Next.js
  (App and Pages Router), TanStack Start, Vite/SPAs and plain HTML. `Save all` saves the
  notes alongside the files, and the agent handoff prompt points to them.

### Changed

- **Save all writes the files, not a ZIP.** In Expo Assets and Brand Assets, Save all now puts
  every generated file (plus the config or usage notes) straight into the project folder, each
  with its own card in the asset library, instead of bundling them into `expo-assets.zip` or
  `brand-assets.zip`. Outside a project it asks for a folder.

### Fixed

- **Expo Assets and Brand Assets work in installed builds.** Generation failed outside a
  development checkout with `worker: stat …/sidecar/src/worker.mjs: no such file or directory`,
  because release packages never shipped the Node worker it ran on. Both generators now run
  natively inside the app, with no Node.js install required: SVG logos are rendered by resvg,
  and the social card is drawn by the visual editor and saved as-is.

## [0.2.8] - 2026-12-15

### Added

- **Web Store Shots.** A new tool for Chrome Web Store listing images. Crop an existing
  screenshot to the 1280 × 800 or 640 × 400 listing ratio without letterboxing, or compose a new
  image from scratch with a browser window, headline, supporting line, logo and colours. Build up
  to five screenshot scenes and export them as a set, plus the 440 × 280 small promo tile and
  1400 × 560 marquee tile. Every export is rendered at the exact upload size.

### Changed

- In Web Store Shots' compose mode you can drag the headline, brand, supporting line and browser
  window on the preview (or nudge them with the arrow keys), with positions kept per scene.
- The project file picker is now a thumbnail grid with sorting by newest, name or size - and
  Web Store Shots offers it next to the system file dialog.

## [0.2.7] - 2026-12-12

### Added

- **Reference images in AI Generate.** Attach up to 6 images to guide the result: use the add
  button, paste them, or drop them onto the page. Large images are compressed automatically so
  the request fits within the provider's limits.

### Changed

- AI Generate has a new layout: a single prompt box with example ideas, a model chip that opens
  the provider, model and API-key settings, and a strip of the images generated in this project.

## [0.2.6] - 2026-12-12

### Added

- **Tabs.** Every page you open gets an editor-style tab, so you can keep several tools and
  projects open side by side and jump between them. Tabs come back when you relaunch the app.
  Right-click a tab to close others, close to the right or pin it; pinned tabs stay at the front.
- A menu bar (File, Edit, View, Go, Help) in the title bar, and a status bar showing the current
  project, with one click to open its folder or copy the agent prompt.
- New keyboard shortcuts: Ctrl+W closes a tab, Ctrl+Shift+T reopens the last one, Ctrl+Tab and
  Ctrl+PgDn/PgUp move between tabs, Alt+1–7 open a tool, Alt+←/→ go back and forward,
  Ctrl+Shift+O opens the project overview and Ctrl+, opens Settings. Press ? to see them all.
- Edit → Undo, Cut, Copy, Paste and Select all work inside Icon Compose, Screenshot Studio and the
  social-card editor as well as in text fields.
- Regenerate one section of Brand Assets at a time (Icons, Social card or Web manifest) without
  touching the others, and remove single files from the board.
- Project assets: a checkbox on each group heading (Brand Assets, Expo Assets, …) selects every
  asset in that group at once, ready for Actions → Delete or Copy.

### Changed

- Brand Assets keeps what you generate. The files are stored in the project library as soon as
  they are made and stay on the board when you come back, along with the agent hand-off prompt,
  until you remove them, regenerate them or press Reset (Reset clears the board; the files stay
  in the project library).
- The agent hand-off prompt now names where each file actually lives in the project
  (`.assets-toolbox/assets/brand-assets/…`) and lists the `<head>` tags to add for the files
  you have, including the social card's `og:image` tags.
- Development: the desktop dev server port can be changed with `WAILS_VITE_PORT` (default 6174).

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

[Unreleased]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.11...HEAD
[0.2.15]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.14...v0.2.15
[0.2.14]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.13...v0.2.14
[0.2.11]: https://github.com/tigawanna/assets-toolbox/compare/v0.2.10...v0.2.11
[0.2.2]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.2.2
[0.2.0]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.2.0
[0.1.2]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.2
[0.1.1]: https://github.com/tigawanna/assets-toolbox/releases/tag/v0.1.1
