package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

// JSON response and request helpers shared by the projects handlers.

// ---------- HTTP helpers ----------

func writeProjectsJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
}

func writeProjectsError(w http.ResponseWriter, status int, message string) {
	writeProjectsJSON(w, status, map[string]string{"error": message})
}

func writeProjectsMethodError(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	writeProjectsError(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func decodeProjectsBody(body io.Reader, limit int, target any) error {
	data, err := io.ReadAll(io.LimitReader(body, int64(limit)+1))
	if err != nil {
		return errors.New("Invalid JSON")
	}
	if len(data) > limit {
		return errProjectsBodyTooLarge
	}
	if err := json.Unmarshal(data, target); err != nil {
		return errors.New("Invalid JSON")
	}
	return nil
}

func writeProjectsStoreError(w http.ResponseWriter, err error) {
	if errors.Is(err, errProjectNotFound) || errors.Is(err, errAssetNotFound) {
		writeProjectsError(w, http.StatusNotFound, err.Error())
		return
	}
	writeProjectsError(w, http.StatusInternalServerError, err.Error())
}
