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

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects/studiodb"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/projects/studiodb/studiogen"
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
	q     *studiogen.Queries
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
	db, err := studiodb.Open(context.Background(), path)
	if err != nil {
		return nil, err
	}
	return &studioStore{db: db, q: studiogen.New(db), scope: scope, path: path}, nil
}

func (s *studioStore) close() error {
	return s.db.Close()
}

func eventFromRow(row studiogen.EditLog) studioEvent {
	return studioEvent{
		ID: row.ID, Seq: row.Seq, TS: row.Ts, Kind: row.Kind, Label: row.Label,
		NodeID: row.NodeID, X: row.X, Y: row.Y, Detail: row.Detail,
	}
}

func eventsFromRows(rows []studiogen.EditLog) []studioEvent {
	events := make([]studioEvent, 0, len(rows))
	for _, row := range rows {
		events = append(events, eventFromRow(row))
	}
	return events
}

func clampEventLimit(limit int) int64 {
	if limit <= 0 || limit > studioDefaultEventMax*10 {
		return studioDefaultEventMax
	}
	return int64(limit)
}

func (s *studioStore) listEvents(ctx context.Context, after int64, limit int) ([]studioEvent, error) {
	rows, err := s.q.ListEventsAfter(ctx, studiogen.ListEventsAfterParams{Seq: after, Limit: clampEventLimit(limit)})
	if err != nil {
		return nil, err
	}
	return eventsFromRows(rows), nil
}

// latestEvents returns the newest events in ascending seq order, so the editor
// sees the recent history it can actually undo.
func (s *studioStore) latestEvents(ctx context.Context, limit int) ([]studioEvent, error) {
	rows, err := s.q.ListLatestEvents(ctx, clampEventLimit(limit))
	if err != nil {
		return nil, err
	}
	events := eventsFromRows(rows)
	for left, right := 0, len(events)-1; left < right; left, right = left+1, right-1 {
		events[left], events[right] = events[right], events[left]
	}
	return events, nil
}

func (s *studioStore) loadState(ctx context.Context, eventLimit int) (studioState, error) {
	var state studioState
	row, err := s.q.GetState(ctx)
	if errors.Is(err, sql.ErrNoRows) {
		return studioState{}, nil
	}
	if err != nil {
		return studioState{}, err
	}
	state.Board = json.RawMessage(row.Board)
	state.Nodes = json.RawMessage(row.Nodes)
	state.Assets = json.RawMessage(row.Assets)
	state.UpdatedAt = row.UpdatedAt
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
