package projects

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

// The desktop store deliberately uses the same table and column names as the
// npx Screenshot Studio store (packages/screenshot-studio/src/server/schema.ts),
// so an npx process can open <project>/.assets-toolbox/studio.sqlite directly
// and continue where the desktop app left off. Extra tables are additive and
// invisible to the standalone code.

const (
	// Studio snapshots can legitimately carry image data URLs, so its body cap
	// is larger than the generic 1 MiB document cap.
	maxStudioJSONBody     = 16 << 20
	studioDBName          = "studio.sqlite"
	studioSnapshotHold    = 50  // keep full snapshots on the newest N events
	studioKeyframeEvery   = 200 // full checkpoint every N events
	studioDefaultEventMax = 1000
)

type studioEvent struct {
	ID     string  `json:"id"`
	Seq    int64   `json:"seq"`
	TS     string  `json:"ts"`
	Kind   string  `json:"kind"`
	Label  string  `json:"label"`
	NodeID string  `json:"nodeId"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Detail string  `json:"detail"`
}

type studioState struct {
	Board     json.RawMessage `json:"board"`
	Nodes     json.RawMessage `json:"nodes"`
	Assets    json.RawMessage `json:"assets"`
	Events    []studioEvent   `json:"events"`
	UpdatedAt string          `json:"updatedAt,omitempty"`
}

type studioStore struct {
	db    *sql.DB
	scope projectScope
	path  string
}

func studioDBPath(scope projectScope) string {
	return filepath.Join(scope.Root, studioDBName)
}

func openStudioStore(scope projectScope) (*studioStore, error) {
	if scope.Root == "" {
		return nil, fsutil.ErrDataUnavailable
	}
	path := studioDBPath(scope)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	// One writer at a time is enough for the UI plus MCP; WAL keeps readers
	// (including a separately launched npx Studio) from blocking.
	for _, pragma := range []string{
		"PRAGMA journal_mode = WAL",
		"PRAGMA busy_timeout = 5000",
		"PRAGMA foreign_keys = ON",
	} {
		if _, err := db.Exec(pragma); err != nil {
			_ = db.Close()
			return nil, err
		}
	}
	store := &studioStore{db: db, scope: scope, path: path}
	if err := store.ensureSchema(context.Background()); err != nil {
		_ = db.Close()
		return nil, err
	}
	return store, nil
}

func (s *studioStore) close() error {
	return s.db.Close()
}

func (s *studioStore) ensureSchema(ctx context.Context) error {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS boards (
			id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT 'Untitled',
			store TEXT NOT NULL, preset_id TEXT NOT NULL, slice_count INTEGER NOT NULL,
			background TEXT NOT NULL, collections TEXT)`,
		`CREATE TABLE IF NOT EXISTS nodes (id TEXT PRIMARY KEY, body TEXT NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, data TEXT NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS edit_log (
			id TEXT PRIMARY KEY, seq INTEGER NOT NULL, ts TEXT NOT NULL, kind TEXT NOT NULL,
			label TEXT NOT NULL, node_id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL,
			detail TEXT NOT NULL)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS edit_log_seq_idx ON edit_log(seq)`,
		`CREATE INDEX IF NOT EXISTS edit_log_kind_ts_idx ON edit_log(kind, ts)`,
		`CREATE TABLE IF NOT EXISTS studio_state (
			id TEXT PRIMARY KEY, board TEXT NOT NULL, nodes TEXT NOT NULL,
			assets TEXT NOT NULL, updated_at TEXT NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS studio_keyframes (
			seq INTEGER PRIMARY KEY, detail TEXT NOT NULL, created_at TEXT NOT NULL)`,
	}
	for _, statement := range statements {
		if _, err := s.db.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	return nil
}

func (s *studioStore) latestSeq(ctx context.Context) (int64, error) {
	var seq sql.NullInt64
	err := s.db.QueryRowContext(ctx, `SELECT MAX(seq) FROM edit_log`).Scan(&seq)
	if err != nil {
		return 0, err
	}
	if !seq.Valid {
		return 0, nil
	}
	return seq.Int64, nil
}

func scanEvent(rows *sql.Rows) (studioEvent, error) {
	var event studioEvent
	if err := rows.Scan(&event.ID, &event.Seq, &event.TS, &event.Kind, &event.Label,
		&event.NodeID, &event.X, &event.Y, &event.Detail); err != nil {
		return studioEvent{}, err
	}
	return event, nil
}

func (s *studioStore) listEvents(ctx context.Context, after int64, limit int) ([]studioEvent, error) {
	if limit <= 0 || limit > studioDefaultEventMax*10 {
		limit = studioDefaultEventMax
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, seq, ts, kind, label, node_id, x, y, detail FROM edit_log
		 WHERE seq > ? ORDER BY seq ASC LIMIT ?`, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []studioEvent{}
	for rows.Next() {
		event, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	return events, rows.Err()
}

// latestEvents returns the newest events in ascending seq order, so the editor
// sees the recent history it can actually undo.
func (s *studioStore) latestEvents(ctx context.Context, limit int) ([]studioEvent, error) {
	if limit <= 0 || limit > studioDefaultEventMax*10 {
		limit = studioDefaultEventMax
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, seq, ts, kind, label, node_id, x, y, detail FROM edit_log
		 ORDER BY seq DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []studioEvent{}
	for rows.Next() {
		event, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		events = append(events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	for left, right := 0, len(events)-1; left < right; left, right = left+1, right-1 {
		events[left], events[right] = events[right], events[left]
	}
	return events, nil
}

func (s *studioStore) loadState(ctx context.Context, eventLimit int) (studioState, error) {
	var state studioState
	var board, nodes, assets, updated string
	err := s.db.QueryRowContext(ctx,
		`SELECT board, nodes, assets, updated_at FROM studio_state WHERE id = 'studio'`).
		Scan(&board, &nodes, &assets, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return studioState{}, nil
	}
	if err != nil {
		return studioState{}, err
	}
	state.Board = json.RawMessage(board)
	state.Nodes = json.RawMessage(nodes)
	state.Assets = json.RawMessage(assets)
	state.UpdatedAt = updated
	state.Events, err = s.latestEvents(ctx, eventLimit)
	if err != nil {
		return studioState{}, err
	}
	if err := s.hydrateAssets(ctx, &state); err != nil {
		return studioState{}, err
	}
	return state, nil
}

// externalizeAssets moves inline data URLs out of the snapshot into the
// project's readable asset files (assets/screenshot-studio/canvas/) and
// replaces them with a relative link. Older snapshots point at
// assets/blobs/<xx>/<hash>; hydrateAssets reads either. This keeps the SQLite file small and git-friendly; the JSON handed to
// the editor is hydrated again on read.
func (s *studioStore) externalizeAssets(ctx context.Context, state *studioState) error {
	var assets []map[string]any
	if err := json.Unmarshal(state.Assets, &assets); err != nil {
		return fmt.Errorf("decode studio assets: %w", err)
	}
	for _, asset := range assets {
		data, ok := asset["data"].(string)
		if !ok || !strings.HasPrefix(data, "data:") {
			continue
		}
		comma := strings.IndexByte(data, ',')
		if comma < 0 {
			continue
		}
		contents, err := base64.StdEncoding.DecodeString(data[comma+1:])
		if err != nil {
			continue
		}
		name, _ := asset["name"].(string)
		mime, _ := asset["mime"].(string)
		if mime == "" {
			mime = strings.TrimSuffix(strings.TrimPrefix(data[:comma], "data:"), ";base64")
		}
		placed, err := placeAssetFile(s.scope, studioCanvasFolder, name, mime, contents)
		if err != nil {
			return err
		}
		asset["data"] = placed
	}
	encoded, err := json.Marshal(assets)
	if err != nil {
		return err
	}
	state.Assets = encoded
	return nil
}

func (s *studioStore) hydrateAssets(ctx context.Context, state *studioState) error {
	var assets []map[string]any
	if err := json.Unmarshal(state.Assets, &assets); err != nil {
		return fmt.Errorf("decode studio assets: %w", err)
	}
	changed := false
	for _, asset := range assets {
		data, ok := asset["data"].(string)
		if !ok || strings.HasPrefix(data, "data:") {
			continue
		}
		clean := filepath.Clean(filepath.FromSlash(data))
		if filepath.IsAbs(clean) || strings.HasPrefix(clean, "..") {
			continue
		}
		contents, err := os.ReadFile(filepath.Join(s.scope.Root, clean))
		if err != nil {
			continue
		}
		mime, _ := asset["mime"].(string)
		if mime == "" {
			mime = "image/png"
		}
		asset["data"] = "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(contents)
		changed = true
	}
	if !changed {
		return nil
	}
	encoded, err := json.Marshal(assets)
	if err != nil {
		return err
	}
	state.Assets = encoded
	return nil
}
