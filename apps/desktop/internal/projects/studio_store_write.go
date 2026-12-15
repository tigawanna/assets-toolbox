package projects

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects/studiodb/studiogen"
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
func (s *studioStore) syncStandaloneTables(ctx context.Context, q *studiogen.Queries, state studioState) error {
	for _, clear := range []func(context.Context) error{q.ClearBoards, q.ClearNodes, q.ClearAssets} {
		if err := clear(ctx); err != nil {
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
		if err := q.InsertBoard(ctx, studiogen.InsertBoardParams{
			ID: id, Name: name, Store: store, PresetID: presetID, SliceCount: int64(sliceCount),
			Background: background, Collections: sql.NullString{String: string(collections), Valid: true},
		}); err != nil {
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
			if err := q.InsertNode(ctx, studiogen.InsertNodeParams{ID: id, Body: string(body)}); err != nil {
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
			if err := q.InsertAsset(ctx, studiogen.InsertAssetParams{ID: id, Name: name, Mime: mime, Data: data}); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *studioStore) writeStateTx(ctx context.Context, q *studiogen.Queries, state studioState) error {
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
	return q.UpsertState(ctx, studiogen.UpsertStateParams{
		Board: string(board), Nodes: string(nodes), Assets: string(assets), UpdatedAt: fsutil.Stamp(),
	})
}

// compact drops full snapshots from old events and writes a keyframe when the
// log has grown far enough. Everything happens in the caller's transaction.
func (s *studioStore) compact(ctx context.Context, q *studiogen.Queries, latestSeq int64) (bool, error) {
	changed := false
	lastKeyframe, err := q.LastKeyframeSeq(ctx)
	if err != nil {
		return false, err
	}
	if latestSeq-lastKeyframe >= studioKeyframeEvery {
		row, err := q.GetState(ctx)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return false, err
		}
		if err == nil {
			detail, err := json.Marshal(map[string]any{
				"board": json.RawMessage(row.Board), "nodes": json.RawMessage(row.Nodes),
				"assets": json.RawMessage(row.Assets),
			})
			if err != nil {
				return false, err
			}
			if err := q.PutKeyframe(ctx, studiogen.PutKeyframeParams{
				Seq: latestSeq, Detail: string(detail), CreatedAt: fsutil.Stamp(),
			}); err != nil {
				return false, err
			}
			changed = true
		}
	}

	snapshots, err := q.SnapshotEventsUpTo(ctx, latestSeq-studioSnapshotHold)
	if err != nil {
		return false, err
	}
	for _, snapshot := range snapshots {
		var detail map[string]json.RawMessage
		if err := json.Unmarshal([]byte(snapshot.Detail), &detail); err != nil {
			continue
		}
		delete(detail, "board")
		delete(detail, "nodes")
		encoded, err := json.Marshal(detail)
		if err != nil {
			continue
		}
		if err := q.SetEventDetail(ctx, studiogen.SetEventDetailParams{Detail: string(encoded), ID: snapshot.ID}); err != nil {
			return false, err
		}
		changed = true
	}
	return changed, nil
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
	q := s.q.WithTx(tx)

	latest, err := q.LatestSeq(ctx)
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
		if err := q.InsertEvent(ctx, studiogen.InsertEventParams{
			ID: event.ID, Seq: event.Seq, Ts: event.TS, Kind: event.Kind, Label: event.Label,
			NodeID: event.NodeID, X: event.X, Y: event.Y, Detail: event.Detail,
		}); err != nil {
			return 0, false, err
		}
		latest = event.Seq
	}
	if err := s.writeStateTx(ctx, q, payload.State); err != nil {
		return 0, false, err
	}
	standalone := payload.State
	if err := s.hydrateAssets(ctx, &standalone); err != nil {
		return 0, false, err
	}
	if err := s.syncStandaloneTables(ctx, q, standalone); err != nil {
		return 0, false, err
	}
	compacted, err := s.compact(ctx, q, latest)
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
	q := s.q.WithTx(tx)
	if err := s.writeStateTx(ctx, q, state); err != nil {
		return err
	}
	standalone := state
	if err := s.hydrateAssets(ctx, &standalone); err != nil {
		return err
	}
	if err := s.syncStandaloneTables(ctx, q, standalone); err != nil {
		return err
	}
	return tx.Commit()
}

// importLegacy seeds the DB from an existing documents/studio.json once.
func (s *studioStore) importLegacy(ctx context.Context, state studioState) (bool, error) {
	count, err := s.q.CountState(ctx)
	if err != nil {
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

// compactNow compacts up to the newest event in a transaction of its own.
func (s *studioStore) compactNow(ctx context.Context) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback() }()
	q := s.q.WithTx(tx)
	latest, err := q.LatestSeq(ctx)
	if err != nil {
		return false, err
	}
	compacted, err := s.compact(ctx, q, latest)
	if err != nil {
		return false, err
	}
	return compacted, tx.Commit()
}
