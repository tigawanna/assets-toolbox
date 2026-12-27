package projects

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

func studioStateFromDocument(data json.RawMessage) (studioState, error) {
	var state studioState
	if err := json.Unmarshal(data, &state); err != nil {
		return studioState{}, err
	}
	if state.Board == nil {
		state.Board = json.RawMessage(`{}`)
	}
	if state.Nodes == nil {
		state.Nodes = json.RawMessage(`[]`)
	}
	if state.Assets == nil {
		state.Assets = json.RawMessage(`[]`)
	}
	if state.Events == nil {
		state.Events = []studioEvent{}
	}
	return state, nil
}

// openStudioFor loads (and, on first use, migrates) a project's Studio DB.
func (s *Store) openStudioFor(projectID string) (*studioStore, error) {
	scope, err := s.scopeLocked(projectID)
	if err != nil {
		return nil, err
	}
	// A removed project resolves to a folder that is not there, for example when
	// the app restores an old tab. SQLite would only say "unable to open database file".
	if _, err := os.Stat(scope.Root); errors.Is(err, os.ErrNotExist) {
		return nil, errProjectNotFound
	}
	store, err := openStudioStore(scope)
	if err != nil {
		return nil, err
	}
	var count int
	if err := store.db.QueryRow(`SELECT COUNT(*) FROM studio_state`).Scan(&count); err != nil {
		_ = store.close()
		return nil, err
	}
	if count == 0 {
		record, err := s.loadDocumentLocked(projectID, "studio")
		if err != nil {
			_ = store.close()
			return nil, err
		}
		if record != nil && len(record.Data) > 0 {
			state, err := studioStateFromDocument(record.Data)
			if err != nil {
				_ = store.close()
				return nil, err
			}
			if _, err := store.importLegacy(context.Background(), state); err != nil {
				_ = store.close()
				return nil, err
			}
		}
	}
	return store, nil
}

func (s *Store) handleStudioRoot(w http.ResponseWriter, r *http.Request, projectID string) {
	switch r.Method {
	case http.MethodGet:
		s.mu.Lock()
		store, err := s.openStudioFor(projectID)
		if err != nil {
			s.mu.Unlock()
			writeProjectsStoreError(w, err)
			return
		}
		state, err := store.loadState(context.Background(), studioDefaultEventMax)
		_ = store.close()
		s.mu.Unlock()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"state": state, "db": studioDBName,
		})
	case http.MethodPost:
		var payload studioAppendRequest
		if err := httpx.DecodeBody(r.Body, maxStudioJSONBody, &payload); err != nil {
			httpx.WriteError(w, http.StatusBadRequest, err.Error())
			return
		}
		s.mu.Lock()
		store, err := s.openStudioFor(projectID)
		if err != nil {
			s.mu.Unlock()
			writeProjectsStoreError(w, err)
			return
		}
		latest, compacted, err := store.append(context.Background(), payload)
		if err == nil {
			s.noteStudioWriteLocked(r, projectID, store)
		}
		_ = store.close()
		s.mu.Unlock()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"ok": true, "latestSeq": latest, "compacted": compacted,
		})
	default:
		httpx.WriteMethodError(w, "GET, POST")
	}
}

func (s *Store) handleStudioEvents(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodGet {
		httpx.WriteMethodError(w, http.MethodGet)
		return
	}
	after, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	s.mu.Lock()
	store, err := s.openStudioFor(projectID)
	if err != nil {
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	events, err := store.listEvents(context.Background(), after, limit)
	_ = store.close()
	s.mu.Unlock()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *Store) handleStudioState(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPut {
		httpx.WriteMethodError(w, http.MethodPut)
		return
	}
	var payload struct {
		State         studioState `json:"state"`
		TruncateAfter *int64      `json:"truncateAfter,omitempty"`
	}
	if err := httpx.DecodeBody(r.Body, maxStudioJSONBody, &payload); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, err.Error())
		return
	}
	s.mu.Lock()
	store, err := s.openStudioFor(projectID)
	if err != nil {
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	if payload.TruncateAfter != nil {
		if _, err = store.db.ExecContext(context.Background(),
			`DELETE FROM edit_log WHERE seq > ?`, *payload.TruncateAfter); err != nil {
			_ = store.close()
			s.mu.Unlock()
			writeProjectsStoreError(w, err)
			return
		}
	}
	err = store.putState(context.Background(), payload.State)
	if err == nil {
		s.noteStudioWriteLocked(r, projectID, store)
	}
	_ = store.close()
	s.mu.Unlock()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Store) handleStudioCompact(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPost {
		httpx.WriteMethodError(w, http.MethodPost)
		return
	}
	s.mu.Lock()
	store, err := s.openStudioFor(projectID)
	if err != nil {
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	latest, err := store.latestSeq(context.Background())
	if err != nil {
		_ = store.close()
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	tx, err := store.db.Begin()
	if err != nil {
		_ = store.close()
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	compacted, err := store.compact(context.Background(), tx, latest)
	if err != nil {
		_ = tx.Rollback()
		_ = store.close()
		s.mu.Unlock()
		writeProjectsStoreError(w, err)
		return
	}
	err = tx.Commit()
	_ = store.close()
	s.mu.Unlock()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "compacted": compacted})
}
