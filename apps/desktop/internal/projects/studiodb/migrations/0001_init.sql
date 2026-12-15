-- Screenshot Studio's per-project database (<project>/.assets-toolbox/studio.sqlite).
--
-- The boards, nodes, assets and edit_log tables share their names and columns
-- with the npx Screenshot Studio store (packages/screenshot-studio/src/server/schema.ts),
-- so an npx process can open the same file and continue where the desktop app
-- left off. studio_state and studio_keyframes are desktop-only and additive.
--
-- IF NOT EXISTS stays on every statement: files written by npx Studio or by
-- desktop builds from before goose already hold these tables, and this first
-- migration must adopt them rather than fail.

-- +goose Up
CREATE TABLE IF NOT EXISTS boards (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL DEFAULT 'Untitled',
    store       TEXT NOT NULL,
    preset_id   TEXT NOT NULL,
    slice_count INTEGER NOT NULL,
    background  TEXT NOT NULL,
    collections TEXT
);

CREATE TABLE IF NOT EXISTS nodes (
    id   TEXT PRIMARY KEY,
    body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
    id   TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mime TEXT NOT NULL,
    data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS edit_log (
    id      TEXT PRIMARY KEY,
    seq     INTEGER NOT NULL,
    ts      TEXT NOT NULL,
    kind    TEXT NOT NULL,
    label   TEXT NOT NULL,
    node_id TEXT NOT NULL,
    x       REAL NOT NULL,
    y       REAL NOT NULL,
    detail  TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS edit_log_seq_idx ON edit_log (seq);
CREATE INDEX IF NOT EXISTS edit_log_kind_ts_idx ON edit_log (kind, ts);

CREATE TABLE IF NOT EXISTS studio_state (
    id         TEXT PRIMARY KEY,
    board      TEXT NOT NULL,
    nodes      TEXT NOT NULL,
    assets     TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS studio_keyframes (
    seq        INTEGER PRIMARY KEY,
    detail     TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- +goose Down
-- Shared with npx Studio: never drop its tables on a downgrade.
SELECT 1;
