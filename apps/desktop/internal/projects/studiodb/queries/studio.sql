-- name: LatestSeq :one
SELECT CAST(COALESCE(MAX(seq), 0) AS INTEGER) FROM edit_log;

-- name: ListEventsAfter :many
SELECT id, seq, ts, kind, label, node_id, x, y, detail
FROM edit_log
WHERE seq > ?
ORDER BY seq ASC
LIMIT ?;

-- name: ListLatestEvents :many
-- Newest first; the store reverses them into ascending order.
SELECT id, seq, ts, kind, label, node_id, x, y, detail
FROM edit_log
ORDER BY seq DESC
LIMIT ?;

-- name: InsertEvent :exec
INSERT INTO edit_log (id, seq, ts, kind, label, node_id, x, y, detail)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: GetState :one
SELECT board, nodes, assets, updated_at FROM studio_state WHERE id = 'studio';

-- name: CountState :one
SELECT COUNT(*) FROM studio_state;

-- name: UpsertState :exec
INSERT INTO studio_state (id, board, nodes, assets, updated_at)
VALUES ('studio', ?, ?, ?, ?)
ON CONFLICT (id) DO UPDATE SET
    board = excluded.board,
    nodes = excluded.nodes,
    assets = excluded.assets,
    updated_at = excluded.updated_at;

-- name: ClearBoards :exec
DELETE FROM boards;

-- name: ClearNodes :exec
DELETE FROM nodes;

-- name: ClearAssets :exec
DELETE FROM assets;

-- name: InsertBoard :exec
INSERT INTO boards (id, name, store, preset_id, slice_count, background, collections)
VALUES (?, ?, ?, ?, ?, ?, ?);

-- name: InsertNode :exec
INSERT INTO nodes (id, body) VALUES (?, ?);

-- name: InsertAsset :exec
INSERT INTO assets (id, name, mime, data) VALUES (?, ?, ?, ?);

-- name: LastKeyframeSeq :one
SELECT CAST(COALESCE(MAX(seq), 0) AS INTEGER) FROM studio_keyframes;

-- name: PutKeyframe :exec
INSERT OR REPLACE INTO studio_keyframes (seq, detail, created_at) VALUES (?, ?, ?);

-- name: SnapshotEventsUpTo :many
-- Events whose detail still carries a full board snapshot.
SELECT id, detail FROM edit_log WHERE seq <= ? AND instr(detail, '"board"') > 0;

-- name: SetEventDetail :exec
UPDATE edit_log SET detail = ? WHERE id = ?;

-- name: CountReferences :one
-- How many stored snapshots or events still mention a pattern (a blob hash).
SELECT
    (SELECT COUNT(*) FROM studio_state
      WHERE studio_state.assets LIKE sqlc.arg(pattern)
         OR studio_state.board LIKE sqlc.arg(pattern)
         OR studio_state.nodes LIKE sqlc.arg(pattern))
  + (SELECT COUNT(*) FROM edit_log WHERE edit_log.detail LIKE sqlc.arg(pattern));
