package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/zalando/go-keyring"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/httpx"
)

// AI Generate keeps provider keys out of the WebView. The page runs TanStack AI
// adapters with a placeholder key and a base URL under /api/ai/proxy/<provider>;
// this file stores the real keys and forwards those requests with the key added.

const (
	aiKeysPath        = "/api/ai/keys"
	aiProxyPrefix     = "/api/ai/proxy/"
	aiKeyringService  = "assets-toolbox-ai"
	maxAIKeyLength    = 512
	maxAIUploadBody   = 200 << 20 // what the page may send: reference images before compression
	maxAIRequestBody  = 20 << 20  // what goes upstream; Gemini caps inline requests at 20 MB
	maxAIResponseBody = 40 << 20  // a 4K PNG plus an SVG, base64-encoded in JSON
	aiProxyTimeout    = 3 * time.Minute
)

// aiProvider describes one upstream API and the only routes the proxy forwards.
type aiProvider struct {
	baseURL string
	// routes maps "METHOD path" (relative to baseURL) to true.
	routes map[string]bool
	// testPath is a cheap authenticated GET used to check a key before saving it.
	testPath string
	setKey   func(h http.Header, key string)
}

func defaultAIProviders() map[string]aiProvider {
	return map[string]aiProvider{
		"openrouter": {
			baseURL: "https://openrouter.ai/api/v1",
			routes: map[string]bool{
				"POST /chat/completions": true,
				"GET /key":               true,
				"GET /credits":           true,
			},
			testPath: "/key",
			setKey: func(h http.Header, key string) {
				h.Set("Authorization", "Bearer "+key)
				h.Set("X-Title", buildinfo.Name)
				h.Set("HTTP-Referer", "https://github.com/tigawanna/assets-toolbox")
			},
		},
		"gemini": {
			baseURL: "https://generativelanguage.googleapis.com",
			routes: map[string]bool{
				"POST /v1beta/interactions": true,
				"GET /v1beta/models":        true,
			},
			testPath: "/v1beta/models?pageSize=1",
			setKey: func(h http.Header, key string) {
				h.Set("x-goog-api-key", key)
			},
		},
	}
}

// aiKeyStore keeps one key per provider in the OS keychain, falling back to a
// 0600 JSON file when no keychain service is available (headless Linux, CI).
type aiKeyStore struct {
	mu           sync.Mutex
	fallbackPath string
}

func NewKeyStore(fallbackPath string) *aiKeyStore {
	return &aiKeyStore{fallbackPath: fallbackPath}
}

func DefaultKeysFallbackPath() string {
	return filepath.Join(fsutil.DataRoot(), "ai-keys.json")
}

func (s *aiKeyStore) get(provider string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key, err := keyring.Get(aiKeyringService, provider)
	if err == nil && key != "" {
		return key, nil
	}
	keys, fileErr := s.readFallbackLocked()
	if fileErr != nil {
		return "", fileErr
	}
	return keys[provider], nil
}

func (s *aiKeyStore) set(provider, key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := keyring.Set(aiKeyringService, provider, key); err == nil {
		// Drop any older copy in the file so there is one source of truth.
		return s.updateFallbackLocked(provider, "")
	}
	return s.updateFallbackLocked(provider, key)
}

func (s *aiKeyStore) clear(provider string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	// The keychain may be unavailable or hold nothing; the file is cleared either way.
	_ = keyring.Delete(aiKeyringService, provider)
	return s.updateFallbackLocked(provider, "")
}

func (s *aiKeyStore) readFallbackLocked() (map[string]string, error) {
	keys := map[string]string{}
	data, err := os.ReadFile(s.fallbackPath)
	if errors.Is(err, os.ErrNotExist) {
		return keys, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, &keys); err != nil {
		return nil, fmt.Errorf("read AI key file: %w", err)
	}
	return keys, nil
}

func (s *aiKeyStore) updateFallbackLocked(provider, key string) error {
	keys, err := s.readFallbackLocked()
	if err != nil {
		return err
	}
	if key == "" {
		if _, ok := keys[provider]; !ok {
			return nil
		}
		delete(keys, provider)
	} else {
		keys[provider] = key
	}
	if len(keys) == 0 {
		if err := os.Remove(s.fallbackPath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	data, err := json.Marshal(keys)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.fallbackPath), 0o700); err != nil {
		return err
	}
	tmp := s.fallbackPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.fallbackPath)
}

type aiService struct {
	keys      *aiKeyStore
	providers map[string]aiProvider
	client    *http.Client
	logger    *slog.Logger
}

func NewService(keys *aiKeyStore, logger *slog.Logger) *aiService {
	if logger == nil {
		logger = slog.Default()
	}
	return &aiService{
		keys:      keys,
		providers: defaultAIProviders(),
		client:    &http.Client{Timeout: aiProxyTimeout},
		logger:    logger,
	}
}

func (s *aiService) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if httpx.UnsafeRequestPath(r) {
			writeAIError(w, http.StatusNotFound, "Not found")
			return
		}
		switch {
		case r.URL.Path == aiKeysPath:
			s.serveKeys(w, r)
		case strings.HasPrefix(r.URL.Path, aiProxyPrefix):
			s.serveProxy(w, r)
		default:
			writeAIError(w, http.StatusNotFound, "Not found")
		}
	})
}

// WithRoutes sends every /api/ai/ request to the AI handler.
func WithRoutes(ai http.Handler, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/ai/") {
			ai.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func writeAIError(w http.ResponseWriter, status int, message string) {
	httpx.WriteJSON(w, status, map[string]any{"error": map[string]any{"message": message, "code": status}})
}

// serveKeys: GET lists which providers have a key (never the key itself),
// PUT {provider, key} checks the key upstream and saves it, DELETE ?provider= removes it.
func (s *aiService) serveKeys(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		saved := map[string]bool{}
		for name := range s.providers {
			key, err := s.keys.get(name)
			if err != nil {
				writeAIError(w, http.StatusInternalServerError, "Could not read saved keys")
				return
			}
			saved[name] = key != ""
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"providers": saved})
	case http.MethodPut:
		var payload struct {
			Provider string `json:"provider"`
			Key      string `json:"key"`
		}
		if err := httpx.DecodeBody(r.Body, 4<<10, &payload); err != nil {
			writeAIError(w, http.StatusBadRequest, err.Error())
			return
		}
		provider, ok := s.providers[payload.Provider]
		if !ok {
			writeAIError(w, http.StatusBadRequest, "Unknown provider")
			return
		}
		key := strings.TrimSpace(payload.Key)
		if key == "" || len(key) > maxAIKeyLength || strings.ContainsAny(key, " \t\r\n") {
			writeAIError(w, http.StatusBadRequest, "That does not look like an API key")
			return
		}
		if status, message := s.checkKey(r.Context(), provider, key); status != http.StatusOK {
			writeAIError(w, status, message)
			return
		}
		if err := s.keys.set(payload.Provider, key); err != nil {
			s.logger.Error("ai key save failed", "provider", payload.Provider, "error", err)
			writeAIError(w, http.StatusInternalServerError, "Could not save the key")
			return
		}
		s.logger.Info("ai key saved", "provider", payload.Provider)
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
	case http.MethodDelete:
		name := r.URL.Query().Get("provider")
		if _, ok := s.providers[name]; !ok {
			writeAIError(w, http.StatusBadRequest, "Unknown provider")
			return
		}
		if err := s.keys.clear(name); err != nil {
			writeAIError(w, http.StatusInternalServerError, "Could not remove the key")
			return
		}
		s.logger.Info("ai key removed", "provider", name)
		httpx.WriteJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		w.Header().Set("Allow", "GET, PUT, DELETE")
		writeAIError(w, http.StatusMethodNotAllowed, "Method not allowed")
	}
}

// checkKey makes one cheap authenticated call. It returns 200 when the key works.
func (s *aiService) checkKey(ctx context.Context, provider aiProvider, key string) (int, string) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, provider.baseURL+provider.testPath, nil)
	if err != nil {
		return http.StatusInternalServerError, "Could not check the key"
	}
	provider.setKey(req.Header, key)
	resp, err := s.client.Do(req)
	if err != nil {
		return http.StatusBadGateway, "Could not reach the provider to check the key"
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
	switch {
	case resp.StatusCode >= 200 && resp.StatusCode < 300:
		return http.StatusOK, ""
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden ||
		resp.StatusCode == http.StatusBadRequest:
		return http.StatusBadRequest, "The provider rejected that key"
	default:
		return http.StatusBadGateway, fmt.Sprintf("The provider answered %d while checking the key", resp.StatusCode)
	}
}

func (s *aiService) serveProxy(w http.ResponseWriter, r *http.Request) {
	rest := strings.TrimPrefix(r.URL.Path, aiProxyPrefix)
	name, path, _ := strings.Cut(rest, "/")
	provider, ok := s.providers[name]
	path = "/" + path
	if !ok || !provider.routes[r.Method+" "+path] {
		writeAIError(w, http.StatusNotFound, "That AI route is not available")
		return
	}
	key, err := s.keys.get(name)
	if err != nil {
		writeAIError(w, http.StatusInternalServerError, "Could not read the saved key")
		return
	}
	if key == "" {
		writeAIError(w, http.StatusUnauthorized, "No API key saved for this provider")
		return
	}

	target := provider.baseURL + path
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	ctx, cancel := context.WithTimeout(r.Context(), aiProxyTimeout)
	defer cancel()
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAIUploadBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeAIError(w, http.StatusRequestEntityTooLarge, "Reference images are too large. Attach fewer or smaller images.")
			return
		}
		writeAIError(w, http.StatusBadRequest, "Could not read the request")
		return
	}
	if len(body) > maxAIRequestBody {
		before := len(body)
		shrunk, images, shrinkErr := shrinkAIRequest(body, maxAIRequestBody)
		if shrinkErr != nil {
			s.logger.Warn("ai proxy request too large", "provider", name, "bytes", before, "error", shrinkErr)
			writeAIError(w, http.StatusRequestEntityTooLarge,
				"Reference images are too large to send, even after compressing them. Attach fewer or smaller images.")
			return
		}
		body = shrunk
		s.logger.Info("ai proxy compressed reference images",
			"provider", name, "images", images, "before", before, "after", len(body))
	}
	upstream, err := http.NewRequestWithContext(ctx, r.Method, target, bytes.NewReader(body))
	if err != nil {
		writeAIError(w, http.StatusBadRequest, "Bad request")
		return
	}
	// Forward only content headers: never the page's placeholder credentials.
	for _, header := range []string{"Content-Type", "Accept"} {
		if value := r.Header.Get(header); value != "" {
			upstream.Header.Set(header, value)
		}
	}
	provider.setKey(upstream.Header, key)

	started := time.Now()
	resp, err := s.client.Do(upstream)
	if err != nil {
		s.logger.Warn("ai proxy request failed", "provider", name, "path", path, "error", err)
		writeAIError(w, http.StatusBadGateway, "Could not reach the AI provider")
		return
	}
	defer resp.Body.Close()
	if contentType := resp.Header.Get("Content-Type"); contentType != "" {
		w.Header().Set("Content-Type", contentType)
	}
	w.WriteHeader(resp.StatusCode)
	written, copyErr := io.Copy(w, io.LimitReader(resp.Body, maxAIResponseBody))
	s.logger.Info("ai proxy",
		"provider", name, "path", path, "status", resp.StatusCode,
		"durationMs", time.Since(started).Milliseconds(), "bytes", written)
	if copyErr != nil {
		s.logger.Warn("ai proxy response copy failed", "provider", name, "error", copyErr)
	}
}
