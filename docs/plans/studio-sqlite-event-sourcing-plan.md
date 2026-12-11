# Studio SQLite event-sourcing plan

Status: **implemented** (desktop pilot). Verified with `go test ./...`, frontend `typecheck`/`test`, and a `CGO_ENABLED=0 GOOS=windows` build.

Implementation notes: one DB per tool at `<project>/.assets-toolbox/studio.sqlite`,
using the npx schema verbatim (plus additive `studio_state` and `studio_keyframes`
tables). `project.json` advertises it via `databases.studio`; the npx tool opens it
with `SCREENSHOT_STUDIO_DATA=<project>/.assets-toolbox`. Compaction keeps full
snapshots on the newest 50 events and a keyframe every 200, done in SQL inside the
append transaction. Assets are externalized into `assets/blobs/<aa>/<sha256>` in the
desktop state row; the npx-facing `assets` table keeps data URLs for compatibility.
MCP studio tools now call the Go store directly instead of the WebView bridge.

## Why this plan exists

`studio.json` files grow with the event log because every event's `detail` embeds a full
board + nodes snapshot. A 320-event file is already ~757 KB; ~50,000 events would be
~118 MB. Every edit would parse, mutate and rewrite that whole document, and the
project document API caps bodies at 1 MiB. Compaction by loading and squashing the
whole log in memory has no memory guarantees.

The goal is a real event store: append rows, query windows, and compact with SQL
transactions. The app owns the reader/writer, so an opaque `.sqlite` file is fine —
users open it through the tool, and a local-only `.gitignore` can keep it out of git
while the content-addressed asset blobs stay shareable.

## What exists today

- **Standalone/npx Studio already uses SQLite** with `node:sqlite`:
  `packages/screenshot-studio/src/server/connection.ts:2` opens `DatabaseSync`, wraps it
  in Drizzle (`connection.ts:5-6`), sets WAL (`connection.ts:35`), one DB per board
  (`connection.ts:20-28`). Schema at `server/schema.ts:1-35`: `boards`, `nodes`, `assets`,
  `edit_log(id, seq, ts, kind, label, node_id, x, y, detail)`. No indexes, no keyframes.
  `restoreToSeq` (`server/mutations.ts:559-577`) deletes events after a target — the
  only existing compaction-like behaviour.
- **Desktop Studio does not.** `studioBackendFor` (`apps/desktop/frontend/src/lib/studio/browser-fns.ts:92-94`)
  routes `p_*` projects through `GET/PUT /api/projects/:id/documents/studio`; Go writes
  `documents/studio.json` atomically (`apps/desktop/projects.go:1539-1599`). `commit()`
  (`browser-fns.ts:301-338`) loads the whole snapshot, backfills the previous event with
  a full snapshot (`:291-299`), mutates, stamps the new event with another full snapshot
  (`:329-334`), then rewrites the whole file (`:335`). `renameBoard` rewrites the board
  name inside **every** event snapshot (`:857-871`) — O(n) work at 50k events.
  MCP studio tools reach this through the WebView bridge (`mcp_catalog.go:400-433`,
  `app.go:160-184`, `frontend/src/lib/mcp.ts:12-27`).
- **Go has no SQLite driver** (`apps/desktop/go.mod:1-8`). Wails already needs CGO on
  Linux/macOS, but the Windows CI job provisions no C compiler and macOS cross-builds
  `darwin/universal` (`desktop-release.yml:115,156`). `modernc.org/sqlite` (pure Go) is
  therefore the safe driver; `mattn/go-sqlite3` would add CGO risk to those jobs.

## Target design

### 1. Storage

Per desktop root project: `<project folder>/.assets-toolbox/studio.sqlite`, using the
existing scope resolver in `projects.go`. Schema mirrors the standalone one and adds
what it lacks:

```sql
state(id TEXT PRIMARY KEY, board TEXT, nodes TEXT, assets TEXT, updated_at TEXT);
events(id TEXT PRIMARY KEY, seq INTEGER UNIQUE NOT NULL, ts TEXT, kind TEXT,
       label TEXT, node_id TEXT, x REAL, y REAL, patch TEXT,
       snapshot TEXT NULL, is_keyframe INTEGER NOT NULL DEFAULT 0);
CREATE INDEX events_seq_idx ON events(seq);
CREATE INDEX events_kind_ts_idx ON events(kind, ts);
```

- `state` is the materialized current snapshot: reads never replay history.
- `patch` holds the delta/metadata only. `snapshot` is populated **only on keyframes**.
- WAL + `busy_timeout` for GUI + headless MCP access.
- `library_assets` stays as content-addressed files in `assets/blobs/<aa>/<sha256>`;
  the DB holds relative references, never absolute paths.

### 2. API (the "PUT and it knows what to do" layer)

Under `/api/projects/:id/studio/`:

| Endpoint                       | Behaviour                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /state`                   | Return the materialized `state` row + bounded event window (default last 50).                                                                       |
| `POST /events`                 | Insert a batch of deltas in one transaction; replay only new events over current state; upsert `state`; write a keyframe every N events (e.g. 200). |
| `POST /compact`                | Pick the newest keyframe, squash everything older into it, `DELETE FROM events WHERE seq <= ?` in the same transaction, `VACUUM` optional/offline.  |
| `GET /events?after=&limit=`    | Indexed window for history UI / undo. Never loads the full log.                                                                                     |
| `POST /restore` / `POST /undo` | Server-side: rebuild from nearest keyframe + replay to target seq; truncate later events (matching `restoreToSeq` semantics).                       |
| `PUT /state`                   | Whole-state replacement for templates/MCP `templates.apply` and `studio.put_board`.                                                                 |

The existing `GET/PUT /api/projects/:id/documents/studio` remains as a compatibility
materialization only until `documents.get/put`, MCP and templates are moved over. Then
`documents/studio.json` is removed and `studio` is dropped from the tools whitelist.

### 3. Compaction without big objects

- Keyframes are cheap: one full snapshot per N events, not per event.
- Compaction is `SELECT` newest keyframe + `DELETE WHERE seq <= keyframe.seq` inside one
  transaction — no 50k-object array in Go or JS.
- Rebuild after crash/corruption: load latest keyframe, stream replay of newer events
  with a SQL cursor, bounded by keyframe frequency.
- Undo/restore uses the same replay path, so undo cost is bounded too.

### 4. Frontend refactor

- In `browser-fns.ts`, replace `readProject`/`writeProject` for the document backend
  with new API calls; make `commit()` append one delta instead of rewriting the document.
- Keep the `StudioSnapshot` / `StudioHostApi` contract
  (`packages/screenshot-studio/src/ui/capabilities.tsx:169-207`) unchanged so canvas,
  history drawer and export keep working.
- Add async replay on load; populate a client-side data-URL cache so the synchronous
  `assetUrl` (`studio.ts:190-193`) and the five consumers keep their current shape.
- Change the consumers that currently require a snapshot on _every_ event:
  `restoreToSeq` / `restoreSnapshot`, `undoLast` / `undoEvent`,
  `ensurePreviousSnapshot` / `ensureLastSnapshot`, history-drawer restorability
  (`history-drawer.tsx:46-77`), and delete the desktop rename rewrite
  (`browser-fns.ts:857-871`) — rename becomes a single `boards.name` update, as in the
  standalone server (`server/projects.ts:95-105`).
- Route MCP studio tools to the Go store directly instead of the 3-second WebView bridge.

### 5. Asset externalization (second step)

`AssetRow.data` currently holds a `data:` URL (`studio.ts:44-49`), validated by
`browser-fns.ts:469`. Replace with a relative locator, e.g.
`{ id, name, mime, hash, blob: "assets/blobs/<aa>/<sha256>" }`, keep node references
by id, and resolve lazily through the project asset API (`getAssetBlob`, `assets.ts:80-85`)
into a cached data URL. Existing inline URLs migrate on import. Affected: `assetUrl`,
`use-image.ts`, `export-slices.tsx:19-35`, fill picker, `addAsset`, and Go's
`documentReferencesAssetLocked` (`projects.go:737-758`), which must query SQLite once
Studio leaves `documents/studio.json`.

### 6. Git / local-only story

- `studio.sqlite` (and WAL/SHM sidecars) listed in a generated
  `.assets-toolbox/.gitignore` so it stays local by default.
- Asset blobs and all other project JSON remain git-tracked and diffable.
- Add an explicit "export Studio snapshot as JSON" action for handing a board to a
  teammate or committing a reviewable checkpoint.

## Scope of the pilot

Desktop root projects (`p_*`) only. Leave legacy IndexedDB boards, other tools'
`documents/*.json`, and the standalone `src/server/*` implementation untouched. Mirror
the standalone schema in Go rather than sharing code across the process boundary;
add a schema-parity test.

## Verification

- Port the semantics covered by `browser-fns.test.ts:43-145` and `test/db.test.ts:138-169`.
- New Go tests: append → state update, keyframe creation, compaction deletes only old
  rows, restore/undo to seq, indexed window queries, 50k-event synthetic load with
  bounded memory, import of an existing `studio.json`, WAL reopen after crash.
- Frontend: append replaces document PUT; rename no longer rewrites history; blob
  references resolve; history/export still work.
- CI: Linux/Windows/macOS desktop builds with `modernc.org/sqlite` and no new CGO flags.

## Risks

- The event consumer refactor (§4) is the bulk of the work; a 1:1 port that keeps a
  full snapshot on every event would be easy but would not fix growth.
- `getAssetBlob` returns base64, not a path, so the resolver must hide the backend
  difference between native and browser clients.
- Capped history/retention may still be worth adding: if 50k events are not needed for
  undo, prune them after compaction rather than replaying them forever.
