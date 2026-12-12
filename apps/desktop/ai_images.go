package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	_ "image/gif" // decode GIF references
	"image/jpeg"
	"image/png"
	"strings"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // decode WebP references
)

// AI Generate prompts can carry reference images, base64-encoded inside the
// JSON body. Providers cap inline requests (Gemini at 20 MB), so when a body is
// over the limit the proxy shrinks those images before forwarding it:
// downscale, re-encode (JPEG when opaque, PNG when transparent), and repeat at
// smaller sizes until the body fits.

// errAIRequestTooLarge means the body still exceeded the limit after every
// compression step (or held nothing that could be compressed).
var errAIRequestTooLarge = errors.New("request too large after compressing images")

// aiImageSides are the longest-side caps tried in order, largest first.
var aiImageSides = []int{2048, 1536, 1024, 768, 512}

const (
	aiJPEGQuality = 85
	// Refuse to decode anything bigger than this: a crafted PNG header can
	// claim dimensions that would need gigabytes of memory.
	maxAIImagePixels = 80_000_000
)

// aiImageRef is one image found in the request, with a way to write it back.
type aiImageRef struct {
	mime   string
	data   []byte
	decode image.Image
	set    func(mime, base64Data string)
}

// shrinkAIRequest returns body unchanged when it fits in limit. Otherwise it
// compresses the images inside it and returns the smaller body, or
// errAIRequestTooLarge when that is still not enough.
func shrinkAIRequest(body []byte, limit int) ([]byte, int, error) {
	if len(body) <= limit {
		return body, 0, nil
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.UseNumber() // keep numbers exactly as the page sent them
	var root any
	if err := decoder.Decode(&root); err != nil {
		return nil, 0, errAIRequestTooLarge
	}

	var refs []*aiImageRef
	collectAIImages(root, &refs)
	usable := refs[:0]
	for _, ref := range refs {
		if img, ok := decodeAIImage(ref.data); ok {
			ref.decode = img
			usable = append(usable, ref)
		}
	}
	if len(usable) == 0 {
		return nil, 0, errAIRequestTooLarge
	}

	for _, side := range aiImageSides {
		for _, ref := range usable {
			mime, encoded, err := encodeAIImage(ref.decode, side)
			if err != nil {
				return nil, 0, err
			}
			// Never swap an image for a bigger one.
			if len(encoded) < len(ref.data) {
				ref.set(mime, base64.StdEncoding.EncodeToString(encoded))
			} else {
				ref.set(ref.mime, base64.StdEncoding.EncodeToString(ref.data))
			}
		}
		out, err := marshalAIJSON(root)
		if err != nil {
			return nil, 0, err
		}
		if len(out) <= limit {
			return out, len(usable), nil
		}
	}
	return nil, 0, errAIRequestTooLarge
}

// collectAIImages walks decoded JSON for the two shapes the adapters send:
//   - Gemini interactions: {"type":"image","data":"<base64>","mime_type":"image/png"}
//   - OpenRouter chat:     "data:image/png;base64,<base64>" (image_url.url)
func collectAIImages(node any, refs *[]*aiImageRef) {
	switch value := node.(type) {
	case map[string]any:
		if ref := inlineAIImage(value); ref != nil {
			*refs = append(*refs, ref)
		}
		for key, child := range value {
			if text, ok := child.(string); ok {
				if ref := dataURLAIImage(text, func(next string) { value[key] = next }); ref != nil {
					*refs = append(*refs, ref)
				}
				continue
			}
			collectAIImages(child, refs)
		}
	case []any:
		for index, child := range value {
			if text, ok := child.(string); ok {
				if ref := dataURLAIImage(text, func(next string) { value[index] = next }); ref != nil {
					*refs = append(*refs, ref)
				}
				continue
			}
			collectAIImages(child, refs)
		}
	}
}

func inlineAIImage(object map[string]any) *aiImageRef {
	data, ok := object["data"].(string)
	if !ok {
		return nil
	}
	mimeKey := "mime_type"
	mime, _ := object[mimeKey].(string)
	if mime == "" {
		mimeKey = "mimeType"
		mime, _ = object[mimeKey].(string)
	}
	if !strings.HasPrefix(mime, "image/") {
		return nil
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return nil
	}
	return &aiImageRef{mime: mime, data: raw, set: func(next, encoded string) {
		object[mimeKey] = next
		object["data"] = encoded
	}}
}

func dataURLAIImage(text string, write func(string)) *aiImageRef {
	if !strings.HasPrefix(text, "data:image/") {
		return nil
	}
	header, payload, ok := strings.Cut(text, ",")
	if !ok || !strings.HasSuffix(header, ";base64") {
		return nil
	}
	raw, err := base64.StdEncoding.DecodeString(payload)
	if err != nil {
		return nil
	}
	mime := strings.TrimSuffix(strings.TrimPrefix(header, "data:"), ";base64")
	return &aiImageRef{mime: mime, data: raw, set: func(next, encoded string) {
		write("data:" + next + ";base64," + encoded)
	}}
}

func decodeAIImage(raw []byte) (image.Image, bool) {
	config, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || config.Width <= 0 || config.Height <= 0 ||
		config.Width*config.Height > maxAIImagePixels {
		return nil, false
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, false
	}
	return img, true
}

// encodeAIImage scales img down so its longest side is at most maxSide, then
// encodes it: JPEG when fully opaque, PNG when it has transparency (icons and
// logos usually do, and JPEG would flatten them onto black).
func encodeAIImage(img image.Image, maxSide int) (string, []byte, error) {
	bounds := img.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	if longest := max(width, height); longest > maxSide {
		width = max(1, width*maxSide/longest)
		height = max(1, height*maxSide/longest)
	}
	scaled := image.NewNRGBA(image.Rect(0, 0, width, height))
	draw.CatmullRom.Scale(scaled, scaled.Bounds(), img, bounds, draw.Src, nil)

	var out bytes.Buffer
	if scaled.Opaque() {
		if err := jpeg.Encode(&out, scaled, &jpeg.Options{Quality: aiJPEGQuality}); err != nil {
			return "", nil, err
		}
		return "image/jpeg", out.Bytes(), nil
	}
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(&out, scaled); err != nil {
		return "", nil, err
	}
	return "image/png", out.Bytes(), nil
}

func marshalAIJSON(value any) ([]byte, error) {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return bytes.TrimRight(out.Bytes(), "\n"), nil
}
