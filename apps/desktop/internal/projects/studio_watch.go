package projects

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"os"
	"time"
)

// Agents usually reach a board through a second process (the stdio or HTTP MCP
// server), which writes studio.sqlite directly. An event emitted there never
// reaches this process's window, so open boards are watched on disk instead:
// that catches every writer, whichever process it lives in.

// StudioEditorHeader marks writes made by the board editor itself. It already
// shows what it wrote, so those writes are not reported back to it.
const StudioEditorHeader = "X-Studio-Editor"

// StudioChange tells an open board that its stored state moved on without it.
type StudioChange struct {
	ProjectID string `json:"projectId"`
	UpdatedAt string `json:"updatedAt"`
}

type studioWatch struct {
	boards   int    // open boards showing this project
	files    string // size and mtime of the DB files at the last look
	revision string // last state the open boards are known to have
}

// WatchStudio starts reporting outside changes to a project's board. The first
// look after the first watch always reports, which covers a write that landed
// between the board loading and this call.
func (s *Store) WatchStudio(projectID string) {
	if !validProjectID(projectID) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.studioWatches == nil {
		s.studioWatches = make(map[string]*studioWatch)
	}
	watch := s.studioWatches[projectID]
	if watch == nil {
		watch = &studioWatch{}
		s.studioWatches[projectID] = watch
	}
	watch.boards++
}

// UnwatchStudio undoes one WatchStudio call.
func (s *Store) UnwatchStudio(projectID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	watch := s.studioWatches[projectID]
	if watch == nil {
		return
	}
	watch.boards--
	if watch.boards <= 0 {
		delete(s.studioWatches, projectID)
	}
}

// StudioOpen reports whether a project's board is loaded and on screen. Boards
// in background tabs stop watching, so they do not count.
func (s *Store) StudioOpen(projectID string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.studioWatches[projectID] != nil
}

// RunStudioWatch calls onChange for every outside change to a watched board
// until ctx ends. onChange runs without the store lock held.
func (s *Store) RunStudioWatch(ctx context.Context, interval time.Duration, onChange func(StudioChange)) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for _, change := range s.studioChanges() {
				onChange(change)
			}
		}
	}
}

func (s *Store) studioChanges() []StudioChange {
	s.mu.Lock()
	defer s.mu.Unlock()
	var changes []StudioChange
	for projectID, watch := range s.studioWatches {
		scope, err := s.scopeLocked(projectID)
		if err != nil {
			continue // folder missing for now, for example an unplugged drive
		}
		path := studioDBPath(scope)
		// Stat first: an idle board costs no database work.
		files := studioFilesStamp(path)
		if files == "" || files == watch.files {
			continue
		}
		revision, err := readStudioRevision(path)
		if err != nil {
			continue // busy or half-created; watch.files is unchanged, so retry
		}
		watch.files = files
		if revision == "" || revision == watch.revision {
			continue
		}
		watch.revision = revision
		changes = append(changes, StudioChange{ProjectID: projectID, UpdatedAt: revision})
	}
	return changes
}

// studioFilesStamp changes whenever the database or its write-ahead log does.
// It is empty when there is no database yet.
func studioFilesStamp(path string) string {
	info, err := os.Stat(path)
	if err != nil {
		return ""
	}
	stamp := fmt.Sprintf("%d:%d", info.Size(), info.ModTime().UnixNano())
	if wal, err := os.Stat(path + "-wal"); err == nil {
		stamp += fmt.Sprintf("|%d:%d", wal.Size(), wal.ModTime().UnixNano())
	}
	return stamp
}

func readStudioRevision(path string) (string, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return "", err
	}
	defer db.Close()
	return studioRevision(context.Background(), db)
}

func studioRevision(ctx context.Context, db *sql.DB) (string, error) {
	var updated string
	err := db.QueryRowContext(ctx, `SELECT updated_at FROM studio_state WHERE id = 'studio'`).Scan(&updated)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return updated, err
}

// noteStudioWriteLocked records a write by the board editor as already seen.
// Call it with s.mu held, before the watcher can look at the new state.
func (s *Store) noteStudioWriteLocked(r *http.Request, projectID string, store *studioStore) {
	watch := s.studioWatches[projectID]
	if watch == nil || r.Header.Get(StudioEditorHeader) == "" {
		return
	}
	if revision, err := studioRevision(r.Context(), store.db); err == nil {
		watch.revision = revision
	}
}
