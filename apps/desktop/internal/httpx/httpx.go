package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
)

const MaxJSONBody = 1 << 20 // 1 MiB

// MaxMCPBody caps one MCP request. Agents send images inside the JSON, as
// base64: assets.add takes files up to 16 MiB, and studio.put_board a whole
// board with its screenshots.
const MaxMCPBody = 64 << 20 // 64 MiB

var ErrBodyTooLarge = errors.New("Request body exceeds 1 MB")

func WriteJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(value)
}

func WriteError(w http.ResponseWriter, status int, message string) {
	WriteJSON(w, status, map[string]string{"error": message})
}

func WriteMethodError(w http.ResponseWriter, allow string) {
	w.Header().Set("Allow", allow)
	WriteError(w, http.StatusMethodNotAllowed, "Method not allowed")
}

func DecodeBody(body io.Reader, limit int, target any) error {
	data, err := io.ReadAll(io.LimitReader(body, int64(limit)+1))
	if err != nil {
		return errors.New("Invalid JSON")
	}
	if len(data) > limit {
		return ErrBodyTooLarge
	}
	if err := json.Unmarshal(data, target); err != nil {
		return errors.New("Invalid JSON")
	}
	return nil
}

func UnsafeRequestPath(r *http.Request) bool {
	escaped := strings.ToLower(r.URL.EscapedPath())
	for _, fragment := range []string{"%2f", "%5c", "%00", "%2e%2e"} {
		if strings.Contains(escaped, fragment) {
			return true
		}
	}
	decoded := r.URL.Path
	if strings.ContainsAny(decoded, "\\\x00") {
		return true
	}
	for _, segment := range strings.Split(decoded, "/") {
		if segment == "." || segment == ".." {
			return true
		}
	}
	return false
}

func ModuleMiddleware(routes map[string]http.Handler, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if handler, ok := routes[r.URL.Path]; ok {
			handler.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}
