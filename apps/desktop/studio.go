package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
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
func (s *projectsStore) openStudioFor(projectID string) (*studioStore, error) {
	scope, err := s.scopeLocked(projectID)
	if err != nil {
		return nil, err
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

func (s *projectsStore) handleStudioRoot(w http.ResponseWriter, r *http.Request, projectID string) {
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
		writeProjectsJSON(w, http.StatusOK, map[string]any{
			"state": state, "db": studioDBName,
		})
	case http.MethodPost:
		var payload studioAppendRequest
		if err := decodeProjectsBody(r.Body, maxStudioJSONBody, &payload); err != nil {
			writeProjectsError(w, http.StatusBadRequest, err.Error())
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
		_ = store.close()
		s.mu.Unlock()
		if err != nil {
			writeProjectsStoreError(w, err)
			return
		}
		writeProjectsJSON(w, http.StatusOK, map[string]any{
			"ok": true, "latestSeq": latest, "compacted": compacted,
		})
	default:
		writeProjectsMethodError(w, "GET, POST")
	}
}

func (s *projectsStore) handleStudioEvents(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodGet {
		writeProjectsMethodError(w, http.MethodGet)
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
	writeProjectsJSON(w, http.StatusOK, map[string]any{"events": events})
}

func (s *projectsStore) handleStudioState(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPut {
		writeProjectsMethodError(w, http.MethodPut)
		return
	}
	var payload struct {
		State         studioState `json:"state"`
		TruncateAfter *int64      `json:"truncateAfter,omitempty"`
	}
	if err := decodeProjectsBody(r.Body, maxStudioJSONBody, &payload); err != nil {
		writeProjectsError(w, http.StatusBadRequest, err.Error())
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
	_ = store.close()
	s.mu.Unlock()
	if err != nil {
		writeProjectsStoreError(w, err)
		return
	}
	writeProjectsJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *projectsStore) handleStudioCompact(w http.ResponseWriter, r *http.Request, projectID string) {
	if r.Method != http.MethodPost {
		writeProjectsMethodError(w, http.MethodPost)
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
	writeProjectsJSON(w, http.StatusOK, map[string]any{"ok": true, "compacted": compacted})
}
