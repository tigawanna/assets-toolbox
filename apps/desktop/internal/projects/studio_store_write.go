package projects

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

type studioAppendRequest struct {
	Events []studioEvent `json:"events"`
	State  studioState   `json:"state"`
}

func randomStudioEventID() (string, error) {
	return fsutil.RandomID("e_", 8)
}

// syncStandaloneTables keeps the npx-compatible boards/nodes/assets tables in
// step with the materialized state, so a standalone Studio can open this DB.
func (s *studioStore) syncStandaloneTables(ctx context.Context, tx *sql.Tx, state studioState) error {
	for _, table := range []string{"boards", "nodes", "assets"} {
		if _, err := tx.ExecContext(ctx, "DELETE FROM "+table); err != nil {
			return err
		}
	}

	var board map[string]any
	if err := json.Unmarshal(state.Board, &board); err == nil {
		name, _ := board["name"].(string)
		store, _ := board["store"].(string)
		presetID, _ := board["presetId"].(string)
		sliceCount, _ := board["sliceCount"].(float64)
		background, _ := board["background"].(string)
		collections, _ := json.Marshal(board["collections"])
		id, _ := board["id"].(string)
		if id == "" {
			id = "board"
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO boards (id, name, store, preset_id, slice_count, background, collections)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			id, name, store, presetID, int(sliceCount), background, string(collections)); err != nil {
			return err
		}
	}

	var nodes []map[string]any
	if err := json.Unmarshal(state.Nodes, &nodes); err == nil {
		for _, node := range nodes {
			body, err := json.Marshal(node)
			if err != nil {
				return err
			}
			id, _ := node["id"].(string)
			if id == "" {
				continue
			}
			if _, err := tx.ExecContext(ctx, `INSERT INTO nodes (id, body) VALUES (?, ?)`, id, string(body)); err != nil {
				return err
			}
		}
	}

	var assets []map[string]any
	if err := json.Unmarshal(state.Assets, &assets); err == nil {
		for _, asset := range assets {
			id, _ := asset["id"].(string)
			name, _ := asset["name"].(string)
			mime, _ := asset["mime"].(string)
			data, _ := asset["data"].(string)
			if id == "" {
				continue
			}
			if _, err := tx.ExecContext(ctx,
				`INSERT INTO assets (id, name, mime, data) VALUES (?, ?, ?, ?)`, id, name, mime, data); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *studioStore) writeStateTx(ctx context.Context, tx *sql.Tx, state studioState) error {
	board, err := json.Marshal(state.Board)
	if err != nil {
		return err
	}
	nodes, err := json.Marshal(state.Nodes)
	if err != nil {
		return err
	}
	assets, err := json.Marshal(state.Assets)
	if err != nil {
		return err
	}
	stamp := fsutil.Stamp()
	_, err = tx.ExecContext(ctx,
		`INSERT INTO studio_state (id, board, nodes, assets, updated_at) VALUES ('studio', ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET board = excluded.board, nodes = excluded.nodes,
		 assets = excluded.assets, updated_at = excluded.updated_at`,
		string(board), string(nodes), string(assets), stamp)
	return err
}

// compact drops full snapshots from old events and writes a keyframe when the
// log has grown far enough. Everything happens in the caller's transaction.
func (s *studioStore) compact(ctx context.Context, tx *sql.Tx, latestSeq int64) (bool, error) {
	changed := false
	var lastKeyframe int64
	if err := tx.QueryRowContext(ctx, `SELECT COALESCE(MAX(seq), 0) FROM studio_keyframes`).Scan(&lastKeyframe); err != nil {
		return false, err
	}
	if latestSeq-lastKeyframe >= studioKeyframeEvery {
		var board, nodes, assets string
		err := tx.QueryRowContext(ctx,
			`SELECT board, nodes, assets FROM studio_state WHERE id = 'studio'`).
			Scan(&board, &nodes, &assets)
		if err != nil && err != sql.ErrNoRows {
			return false, err
		}
		if err == nil {
			detail, err := json.Marshal(map[string]any{
				"board": json.RawMessage(board), "nodes": json.RawMessage(nodes),
				"assets": json.RawMessage(assets),
			})
			if err != nil {
				return false, err
			}
			if _, err := tx.ExecContext(ctx,
				`INSERT OR REPLACE INTO studio_keyframes (seq, detail, created_at) VALUES (?, ?, ?)`,
				latestSeq, string(detail), fsutil.Stamp()); err != nil {
				return false, err
			}
			changed = true
		}
	}

	cutoff := latestSeq - studioSnapshotHold
	rows, err := tx.QueryContext(ctx,
		`SELECT id, detail FROM edit_log WHERE seq <= ? AND instr(detail, '"board"') > 0`, cutoff)
	if err != nil {
		return false, err
	}
	type update struct{ id, detail string }
	updates := []update{}
	for rows.Next() {
		var id, raw string
		if err := rows.Scan(&id, &raw); err != nil {
			_ = rows.Close()
			return false, err
		}
		var detail map[string]json.RawMessage
		if err := json.Unmarshal([]byte(raw), &detail); err != nil {
			continue
		}
		delete(detail, "board")
		delete(detail, "nodes")
		encoded, err := json.Marshal(detail)
		if err != nil {
			continue
		}
		updates = append(updates, update{id: id, detail: string(encoded)})
	}
	if err := rows.Close(); err != nil {
		return false, err
	}
	for _, item := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE edit_log SET detail = ? WHERE id = ?`, item.detail, item.id); err != nil {
			return false, err
		}
		changed = true
	}
	return changed, rows.Err()
}

func (s *studioStore) append(ctx context.Context, payload studioAppendRequest) (int64, bool, error) {
	if err := s.externalizeAssets(ctx, &payload.State); err != nil {
		return 0, false, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, false, err
	}
	defer func() { _ = tx.Rollback() }()

	latest, err := s.latestSeq(ctx)
	if err != nil {
		return 0, false, err
	}
	for _, event := range payload.Events {
		if event.ID == "" {
			event.ID, err = randomStudioEventID()
			if err != nil {
				return 0, false, err
			}
		}
		if event.TS == "" {
			event.TS = fsutil.Stamp()
		}
		if event.Detail == "" {
			event.Detail = "{}"
		}
		if event.Seq <= latest {
			continue // idempotent replay after a retry
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO edit_log (id, seq, ts, kind, label, node_id, x, y, detail)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			event.ID, event.Seq, event.TS, event.Kind, event.Label,
			event.NodeID, event.X, event.Y, event.Detail); err != nil {
			return 0, false, err
		}
		latest = event.Seq
	}
	if err := s.writeStateTx(ctx, tx, payload.State); err != nil {
		return 0, false, err
	}
	standalone := payload.State
	if err := s.hydrateAssets(ctx, &standalone); err != nil {
		return 0, false, err
	}
	if err := s.syncStandaloneTables(ctx, tx, standalone); err != nil {
		return 0, false, err
	}
	compacted, err := s.compact(ctx, tx, latest)
	if err != nil {
		return 0, false, err
	}
	if err := tx.Commit(); err != nil {
		return 0, false, err
	}
	return latest, compacted, nil
}

func (s *studioStore) putState(ctx context.Context, state studioState) error {
	if err := s.externalizeAssets(ctx, &state); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := s.writeStateTx(ctx, tx, state); err != nil {
		return err
	}
	standalone := state
	if err := s.hydrateAssets(ctx, &standalone); err != nil {
		return err
	}
	if err := s.syncStandaloneTables(ctx, tx, standalone); err != nil {
		return err
	}
	return tx.Commit()
}

// importLegacy seeds the DB from an existing documents/studio.json once.
func (s *studioStore) importLegacy(ctx context.Context, state studioState) (bool, error) {
	var count int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM studio_state`).Scan(&count); err != nil {
		return false, err
	}
	if count > 0 {
		return false, nil
	}
	if _, _, err := s.append(ctx, studioAppendRequest{Events: state.Events, State: state}); err != nil {
		return false, err
	}
	return true, nil
}
