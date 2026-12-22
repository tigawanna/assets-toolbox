---
name: app-promo-video
description: >-
  Make a short promotional motion-graphics video (MP4) for a web app from its
  real running UI, with Remotion. Boots the app locally on demo data, captures
  dark-mode screenshots with Playwright, builds animated scenes that trace one
  real record through the product, renders and checks frames. Use when asked
  for a promo, launch, README, or product video / motion graphic of an app in
  this repo. Not for screen recordings of a live walkthrough, and not for
  editing an existing video project unless it is a Remotion one made this way.
---

# App promo video

A 40 to 60 second, 1920×1080, 30 fps, silent video that sells one app by showing
its real data moving through its real screens. Two cuts made this way:
Last Mile Workflow (`promo/` in that repo, seeded Supabase + Next.js) and
CraVfted (`marketing/remotion-promo/`, local-first app on the Firebase Auth
Emulator).

The official Remotion skills carry the API rules. Install them once if missing:

```bash
npx -y skills add remotion-dev/skills --skill remotion-best-practices --skill remotion-create --skill remotion-render -g -y
```

## 1. Learn the product before writing a frame

Read the README, `AGENTS.md`/`CLAUDE.md`, the plan or docs index, and any older
promo notes. Write down, in your own notes, only what is true:

- the problem in the user's words (the "before" the README describes),
- the one workflow the app exists for, as 3 to 5 steps,
- the stack names the README states,
- the command that runs it locally.

Every on-screen claim must trace to one of those. No invented metrics, users,
testimonials, prices or features. If the repo has an anti-slop or copy skill,
load it before writing captions.

When the user narrates the story for you, check each step against the code before
animating it, not against their description: grep for the feature, the setting,
the message template. A step the app does not do yet is either built first (with
the user's go-ahead or as plainly implied) or left out, and named in the report.
The same goes for wording: if a message appears on screen, show the text the app
actually sends, captured from the database or the outbound log.

Brand assets may live outside `public/` (for example an `.assets-toolbox/` export
or files at the repo root). Install the real logo, favicons and OG image in the
app first, then recapture: every screenshot shows the sidebar logo.

Pull brand tokens from the code, not from taste: the dark theme's CSS variables
(`globals.css` / `styles.css`, often `oklch(...)`, which Remotion's Chrome renders
as is), the app fonts (use `@remotion/google-fonts/<Font>` when they are Google
fonts), and the logo (the sidebar's icon or `public/logo.svg`; copy SVG paths
inline).

## 2. Run the app on demo data, never on real accounts

- Start it the way the README says. Run long-lived servers in the background
  and stop only the ones you started.
- Sign in only with seeded demo accounts on localhost, or skip sign-in when the
  app has a guest or local-first mode. If the app's env points at a live auth
  provider, use its emulator (the E2E config usually shows how) or stay signed
  out. Never type a real person's password or an API key.
- If screens need data, use the project's seed, or create it through the app's
  own import path with a clearly fictional record. Never capture the owner's
  real name, email or résumé; older marketing captures often contain them.
- Read the E2E config (`playwright.config.ts` `webServer`, test helpers) before
  inventing a setup: it already knows how to boot the app against emulators or
  throwaway databases, which test-id attribute the app uses
  (`selectors.setTestIdAttribute("data-test")`), and how to sign up and verify
  a test user.
- Guest or signed-out modes often show screens but refuse to create data. If a
  create button needs a user, sign up a throwaway account on the emulator
  rather than stopping at empty states.
- When a banner or nag covers the screen (unverified email, waitlist, trial),
  put the account in the state a real user would be in (verify the address,
  set the claim on the emulator account) instead of hiding the element. Only
  dev-only overlays (devtools buttons, fps counters) get hidden, from an init
  script.
- Drive the app's own import or create flow with the fictional record, so
  later steps (review dialogs, diffs, PDF) show real behaviour. Read the code
  that decides when a dialog appears; a second import that differs only
  slightly may be what triggers the review step.
- If the app also ships a desktop shell (Wails, Tauri, Electron), look for a
  browser preview of its frontend (CraVfted: `pnpm desktop:ui`, seeded
  in-memory data) and capture it there; hide preview-only labels.
- Look around in the built-in browser first to learn which screens carry the
  story. Apps that keep data in OPFS or IndexedDB may hang in the pane's
  browser; use headless Chromium then. Capture with a script so every shot has
  the same size and theme.

## 3. Capture screenshots

Copy [references/capture.mjs.txt](references/capture.mjs.txt) to the scratchpad as `capture.mjs`,
install
`playwright-core` beside it, point `executablePath` at a cached Chromium
(`~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`), and edit the shot
list. Defaults: viewport 1440×900, `deviceScaleFactor: 2`, `colorScheme: "dark"`,
mouse parked in a corner, 2 to 3 s settle per page, every scroll container reset
to the top before the shot. In a local-first app keep one page and context for
the whole session (data lives in that browser profile), and after a full
`goto` wait for the app shell, not a fixed delay, because the local database
reopens behind a splash screen. Capture dialogs and menus open (review dialog,
command palette) as well as list pages. Commit the capture script and the
fictional record next to the video so the shots can be refreshed. Tile the results
with ffmpeg `xstack` and read the sheet before choosing scenes.

## 4. Scaffold Remotion outside the workspace

```bash
npx -y create-video@latest --yes --blank --no-tailwind <folder>
cd <folder> && npx remotion add @remotion/transitions @remotion/google-fonts
```

Put `<folder>` where the repo keeps marketing material (`promo/`,
`marketing/<name>/`). Keep it a standalone npm project, not a pnpm workspace
member, so the app's install, `dev` and builds ignore it. Copy screenshots to
`<folder>/public/screens/`. Delete the scaffold's `Composition.tsx`.

Layout is in [references/structure.md](references/structure.md). The `.txt`
files in `references/` are code templates: copy one in and drop the `.txt`.

- `theme.ts`: tokens, fonts, easings ([theme.ts.txt](references/theme.ts.txt)).
- `components.tsx`: Background, Caption, BrowserFrame, KeyCap, Pill, SampleNote
  ([components.tsx.txt](references/components.tsx.txt)).
- `zoom.tsx`: ScreenshotZoom, Ring, Cursor, TopScrim
  ([zoom.tsx.txt](references/zoom.tsx.txt)).
- `data.ts`: sample values copied from the seed or the import file.
- `scenes/*.tsx`: one component per scene.
- `Promo.tsx`: `TransitionSeries` plus `sceneSeconds`.
- `Root.tsx`: one `Composition`; duration = sum of scenes − transitions × overlap.

## 5. Storyboard

| Scene          | Seconds | What moves                                                        |
| -------------- | ------- | ----------------------------------------------------------------- |
| Hook           | 4–5     | The "before": the mess the README describes, as objects piling up |
| Title          | 3       | Logo springs in, name wipes on, one-line promise                  |
| Workflow steps | 7–9 ea. | One real record traced through 3 or 4 steps, each its own scene   |
| Screens        | 8–9     | 3D carousel of real screenshots, one caption each                 |
| End card       | 5       | Logo, stack chips, public URL if the app is hosted                |

Trace one record across the workflow scenes (the same code, name, amount or
job title), so the viewer follows a thing, not a feature list. Build each step
from real values as a graphic (fields lifting out of a message, lines matching
two lists, placeholders flipping into values, a diff being accepted). Use a real
screenshot where the UI itself is the point, zoomed onto the part that matters
with a ring or key press on the real control. Never draw a fake app screen.

Scene recipes with code are in [references/scene-patterns.md](references/scene-patterns.md).

## 6. Motion and type rules

- All motion from `useCurrentFrame()` + `interpolate(..., clamp)` or `spring()`.
  No CSS transitions or animations.
- Entrances ease out with `Easing.bezier(0.16, 1, 0.3, 1)`; springs with
  `damping` 14–18. Stagger 2 frames per word, 3–20 frames per item.
- Headlines 64–88 px, supporting text 32–44 px, nothing under 20 px. Keep 120 px
  side margins and about 90 px top and bottom.
- One focal point per scene. Captions sit where the screenshot is quiet; when a
  zoomed screenshot fills the frame, put the caption at the top over a gradient
  scrim and the zoom target below it.
- Use `translate`, `scale`, `rotate` style properties. 3D `rotate: "y 16deg"`
  needs a parent with `perspective`. A card flip is `rotate: "x 90deg"`.
- Transitions: `slide({ direction: "from-right" })` with
  `springTiming({ config: { damping: 200 }, durationInFrames: 16 })` between
  workflow steps, `fade()` into and out of the title and end card.
- Label demo values: a small mono "Sample data from the demo seed" in a corner.

## 7. Check, render, check again

1. `npx tsc --noEmit` in the video folder.
2. Render stills mid-scene and read them as one sheet:
   `npx remotion render Promo out/frames --frames=110,330,560,860 --image-format=png --is-production=false`,
   then ffmpeg `xstack` into one PNG. Look for text over busy UI, wrapped
   values, clipped cards, and empty halves of the frame.
3. Full render: `npx remotion render Promo out/<name>.mp4 --is-production=false`.
4. Tile 9 frames from the MP4 (including transition frames) with
   `ffmpeg -vf "select='eq(n\,24)+...',scale=640:-1,tile=3x3"` and read it.
5. Run the repo's own lint and format gates. A folder inside the repo is
   usually linted by the root config: fix what it reports (nested ternaries,
   formatting, file-length limits, named-parameter rules) instead of excluding
   the folder. Delete shared components the cut does not use.
6. Replace the scaffold README with how to preview, render, and where each
   scene lives. `out/` stays gitignored.

Start Remotion Studio (`npx remotion studio --no-open --port <free port>`) in the
background and open `/Promo` in the browser pane so the user can scrub it.
Send the MP4 to the user. Say it has no audio; music needs a track they have
rights to, dropped in `public/` and added with one `<Audio>`.
