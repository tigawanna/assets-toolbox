package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/zalando/go-keyring"
)

// noisyPNG makes a PNG that barely compresses, so the tests can build big
// bodies from small dimensions. opaque=false gives every pixel partial alpha.
func noisyPNG(t *testing.T, side int, opaque bool) []byte {
	t.Helper()
	random := rand.New(rand.NewPCG(1, 2))
	img := image.NewNRGBA(image.Rect(0, 0, side, side))
	for y := range side {
		for x := range side {
			alpha := uint8(255)
			if !opaque {
				alpha = uint8(64 + random.IntN(128))
			}
			img.SetNRGBA(x, y, color.NRGBA{uint8(random.IntN(256)), uint8(random.IntN(256)), uint8(random.IntN(256)), alpha})
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func geminiBody(t *testing.T, images ...[]byte) []byte {
	t.Helper()
	input := []any{map[string]any{"type": "text", "text": "a rocket <icon> & more"}}
	for _, raw := range images {
		input = append(input, map[string]any{
			"type": "image", "mime_type": "image/png", "data": base64.StdEncoding.EncodeToString(raw),
		})
	}
	body, err := json.Marshal(map[string]any{"model": "gemini-nano-banana-3", "input": input, "seed": 12345678901234})
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func TestShrinkAIRequestLeavesSmallBodiesAlone(t *testing.T) {
	body := geminiBody(t, noisyPNG(t, 32, true))
	out, images, err := shrinkAIRequest(body, len(body))
	if err != nil || images != 0 || !bytes.Equal(out, body) {
		t.Fatalf("small body changed: images=%d err=%v", images, err)
	}
}

func TestShrinkAIRequestCompressesGeminiInlineImages(t *testing.T) {
	body := geminiBody(t, noisyPNG(t, 900, true), noisyPNG(t, 900, true))
	limit := len(body) / 4
	out, images, err := shrinkAIRequest(body, limit)
	if err != nil {
		t.Fatal(err)
	}
	if images != 2 || len(out) > limit {
		t.Fatalf("images=%d size=%d limit=%d", images, len(out), limit)
	}
	var parsed struct {
		Model string `json:"model"`
		Seed  json.Number
		Input []struct {
			Type, Text, Data string
			Mime             string `json:"mime_type"`
		} `json:"input"`
	}
	decoder := json.NewDecoder(bytes.NewReader(out))
	decoder.UseNumber()
	if err := decoder.Decode(&parsed); err != nil {
		t.Fatal(err)
	}
	if parsed.Model != "gemini-nano-banana-3" || parsed.Seed.String() != "12345678901234" ||
		parsed.Input[0].Text != "a rocket <icon> & more" {
		t.Fatalf("other fields changed: %+v", parsed)
	}
	for _, part := range parsed.Input[1:] {
		raw, _ := base64.StdEncoding.DecodeString(part.Data)
		_, format, err := image.DecodeConfig(bytes.NewReader(raw))
		if err != nil || part.Mime != "image/jpeg" || format != "jpeg" {
			t.Fatalf("opaque image should become JPEG: mime=%s format=%s err=%v", part.Mime, format, err)
		}
	}
}

func TestShrinkAIRequestKeepsTransparencyInDataURLs(t *testing.T) {
	url := "data:image/png;base64," + base64.StdEncoding.EncodeToString(noisyPNG(t, 1200, false))
	body, _ := json.Marshal(map[string]any{"messages": []any{map[string]any{
		"role": "user",
		"content": []any{
			map[string]any{"type": "text", "text": "match this style"},
			map[string]any{"type": "image_url", "image_url": map[string]any{"url": url}},
		},
	}}})
	limit := len(body) / 3
	out, images, err := shrinkAIRequest(body, limit)
	if err != nil || images != 1 || len(out) > limit {
		t.Fatalf("images=%d size=%d limit=%d err=%v", images, len(out), limit, err)
	}
	var parsed struct {
		Messages []struct {
			Content []struct {
				ImageURL struct{ URL string } `json:"image_url"`
			}
		}
	}
	if err := json.Unmarshal(out, &parsed); err != nil {
		t.Fatal(err)
	}
	got := parsed.Messages[0].Content[1].ImageURL.URL
	if !strings.HasPrefix(got, "data:image/png;base64,") {
		t.Fatalf("transparent image should stay PNG: %.40s", got)
	}
	raw, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(got, "data:image/png;base64,"))
	config, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || config.Width >= 1200 {
		t.Fatalf("expected a downscaled PNG, got %dx%d (%v)", config.Width, config.Height, err)
	}
}

func TestShrinkAIRequestGivesUpWhenNothingCanShrink(t *testing.T) {
	body, _ := json.Marshal(map[string]any{"input": strings.Repeat("words ", 2000)})
	if _, _, err := shrinkAIRequest(body, 100); !errors.Is(err, errAIRequestTooLarge) {
		t.Fatalf("err = %v", err)
	}
}

func TestAIProxyCompressesOversizedRequests(t *testing.T) {
	keyring.MockInit()
	var seenBody []byte
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusOK)
	}))
	defer upstream.Close()
	service, _ := newTestAIService(t, upstream)
	if err := service.keys.set("gemini", "real-key"); err != nil {
		t.Fatal(err)
	}

	// About 22 MB of PNG noise: over the upstream cap, so it must be shrunk.
	body := string(geminiBody(t, noisyPNG(t, 2400, true), noisyPNG(t, 2400, true)))
	if len(body) <= maxAIRequestBody {
		t.Fatalf("test body is only %d bytes", len(body))
	}
	header := http.Header{"Content-Type": {"application/json"}}
	got := aiRequest(t, service.handler(), http.MethodPost, aiProxyPrefix+"gemini/v1beta/interactions", body, header)
	if got.Code != http.StatusOK {
		t.Fatalf("proxied: %d %s", got.Code, got.Body)
	}
	if len(seenBody) == 0 || len(seenBody) > maxAIRequestBody {
		t.Fatalf("upstream got %d bytes", len(seenBody))
	}
}
