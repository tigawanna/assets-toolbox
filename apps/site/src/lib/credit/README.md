# Vendored credit badge

Built output copied from `/home/dennis/Desktop/code/fullstack/tigawanna/packages/credit`
(`@tigawanna/credit` 0.1.3). The published npm 0.1.3 tarball only ships the React
component and CSS. The custom-element exports and the Svelte adapter exist only
in the local build, so these files are vendored to keep the site self-contained
and buildable in CI without a machine-specific path dependency.

- `element.mjs`, `html.mjs`, `upgrade-*.mjs`: shared core (needs `@stylexjs/stylex`)
- `styles.css`: published StyleX atomics plus the dark-mode bridge
- `TigawannaCredit.svelte`: Svelte 5 adapter, with its two imports rewritten to
  the local files above

To update: rebuild the source package, copy `dist/*` here, re-copy the Svelte
adapter, reapply the relative imports, and drop the React `index` build.
