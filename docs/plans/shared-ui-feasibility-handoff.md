# Handoff: shared UI feasibility

You are inspecting this repo and writing a plan. Do not implement the migration. The deliverable is one markdown plan with a feasibility verdict, ordered steps, and a verification check for every step.

Write the plan to `docs/plans/shared-ui-feasibility.md`.

## Goal

The desktop app and the standalone packages currently share screens by aliasing package source into the desktop Vite build, then detecting the host at runtime (`window.go` for Wails, `fetch("/api/...")` for the Node app). That works and is hard to follow.

The target is: core screens live in one UI library. Editing that library updates every host. A screen declares the capabilities it needs (load, save, subscribe to updates, flush before close). The host that mounts the screen passes those capabilities in. The screen does not look at `window.go` or assume a Node route exists.

File-system routing for `apps/desktop/frontend` is a secondary question. Recommend it only if it is a small, safe move. Leave the hand-written router if the redirect and project-scoping logic would get worse.

## What to inspect

Map every place a host mounts a package screen, and every place a screen reaches outside itself for data.

Desktop mounts today:

- `apps/desktop/frontend/src/routes/SvgComposeRoute.tsx` mounts `packages/svg-compose/src/App.tsx`. Persistence chooses Wails or `fetch` inside `packages/svg-compose/src/lib/persistence.ts`. Wails event bridge is `packages/svg-compose/src/lib/desktop.ts`. Go methods are `LoadWorkspace`, `SaveWorkspace`, and `WorkspaceID` in `apps/desktop/app.go`.
- `apps/desktop/frontend/src/routes/ScreenshotStudioRoutes.tsx` mounts `ProjectHome` and `Studio` from `packages/screenshot-studio`. Desktop Vite aliases `@/server/fns` to `packages/screenshot-studio/src/desktop/browser-fns.ts` and `@/` to that package's `src/`. See `apps/desktop/frontend/vite.config.ts`.
- `apps/desktop/frontend/src/routes/SocialInspectRoute.tsx` mounts `InspectorPage` from `packages/social-inspect`. `@inspect/` and `@assets/social-inspect` are aliases in the same Vite config. The desktop route owns the URL search param and the project document.
- `apps/desktop/frontend/src/routes/BrandAssetsRoute.tsx` and `ExpoAssetsRoute.tsx` mostly own their UI and import types from the packages.
- `apps/desktop/frontend/src/routes/CabraSoundRoute.tsx` and `SvgComposeRoute.tsx` are thin wrappers.

Also check `apps/desktop-svelte/frontend/src/lib/modules/screenshot-studio/`. It looks like a copied studio, not an import. Call that out if a second copy would still drift after a shared library.

Router today is code-based, not file-based: `apps/desktop/frontend/src/router.tsx` builds `routeTree` with `createRoute`, lazy pages, and `redirectToProjectTool`. Tests: `apps/desktop/frontend/src/router.test.ts`, `apps/desktop/frontend/src/lib/legacy-route.ts`.

State today:

- Zustand is not a dependency. Do not assume it is already wired. Count `useState` in the package screens and in the desktop routes, and say which clusters are real shared state versus local widget state.
- `@tanstack/db` and `@tanstack/react-db` are already dependencies of `packages/screenshot-studio`. Collections live in `packages/screenshot-studio/src/lib/studio-collections.ts` as module-level `localOnlyCollectionOptions` collections. `studio.tsx` reads them with `useLiveQuery`. Judge whether those collections can be created by the host and passed in, instead of being singletons inside the UI module.

## Decisions the plan must make

1. **Library shape.** One shared UI package versus a `ui` entry inside each existing package. Prefer the option that lets desktop and the standalone Node app import the same components without copying source and without a Vite alias that rewrites `@/server/fns`. Say what happens to CSS (`embedded.css` and package-global styles).

2. **Capability injection.** For each tool (svg-compose, screenshot-studio, social-inspect, and any other shared screen), list the functions and subscriptions the screen needs. Group them into a small context or props object. Show one concrete sketch for svg-compose: the standalone `main.tsx` passes `fetch` implementations, the desktop route passes Wails implementations. The screen file must not mention `window.go`.

3. **Zustand versus TanStack DB versus leaving `useState`.** Recommend per tool, not one store for the whole app.
   - Use component `useState` for control state that no host and no sibling needs.
   - Use a Zustand store created by the host and passed through context when many components in one screen read and write the same client state, and the host must reset or seed that store. The pattern to evaluate is `createStore` plus a context provider, so two mounted studios do not share one module singleton.
   - Use TanStack DB when the screen's data is rows or documents with queries and mutations the host should define (what `studio-collections.ts` is reaching for). The host creates the collection and the mutations; the screen only reads and calls the mutations it was given. Note that the current collections are process-wide singletons, which fights "pass the store in from the provider."
   - Say what a migration would delete. Do not propose Zustand and TanStack DB for the same state.

4. **File routes.** Try a file-route layout mentally against `router.tsx`: project-scoped tools, legacy redirects, lazy route components, shell via `shellComponent`. If file routes absorb the redirects and the tests in `router.test.ts` still express the same URLs, include it as a later step. If the code router is the clearer place for those redirects, say to keep it and stop.

5. **What not to move.** Go app, Node workspace API (`packages/svg-compose/server`), and TanStack Start server functions stay in the hosts. The UI library must not depend on Wails, on Vite middleware, or on a specific HTTP path.

## Plan format

`docs/plans/shared-ui-feasibility.md` must contain:

- A short verdict: do this, do a thinner version, or do not. Name the first tool to migrate and why it is the smallest proof.
- A table of tools, where the UI lives now, where the backend lives now, and the capability list.
- Ordered steps. Each step is one host or one tool, small enough to land alone. Suggested order, if inspection agrees: svg-compose capability injection without a new package, then extract that UI, then screenshot-studio (aliases plus TanStack DB singletons), then social-inspect, then brand-assets and expo-assets only if their UI is actually shared. File routes last and optional.
- For each step: files to add or change, behavior that must stay the same, and a verification. Verifications are commands or manual checks that already fit this repo (`vp test`, route tests, opening the standalone package and the desktop shell and saving a document in both).
- Risks: duplicate studio under `apps/desktop-svelte`, CSS leaking across tools, two hosts importing different builds of the same component, TanStack DB collections staying module singletons, Zustand being introduced for state that is fine as `useState`.

## Constraints

- Inspect the code before writing the plan. Open the files named above and any sibling you need. Do not invent packages or dependencies that are not in the repo.
- Do not edit application source. The only new file is the plan markdown.
- Keep the plan specific enough that an implementer can start at step 1 without another architecture pass.
