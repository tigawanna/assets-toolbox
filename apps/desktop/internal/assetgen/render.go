package assetgen

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"golang.org/x/image/draw"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/svgraster"
)

// logo is a decoded source image: either SVG markup, rendered at each target
// size for crisp edges, or a raster image that is resampled.
type logo struct {
	svg    []byte
	raster image.Image
}

func loadLogo(path string) (*logo, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if bytes.HasPrefix(data, pngSignature) {
		img, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			return nil, fmt.Errorf("decode PNG %s: %w", filepath.Base(path), err)
		}
		bounds := img.Bounds()
		if bounds.Dx() < 1 || bounds.Dy() < 1 || bounds.Dx() > svgraster.MaxDimension || bounds.Dy() > svgraster.MaxDimension {
			return nil, fmt.Errorf("PNG %s has unsupported dimensions %dx%d", filepath.Base(path), bounds.Dx(), bounds.Dy())
		}
		return &logo{raster: img}, nil
	}
	if looksLikeSVG(data) {
		return &logo{svg: data}, nil
	}
	return nil, fmt.Errorf("%s is not an SVG or PNG image", filepath.Base(path))
}

var pngSignature = []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}

func looksLikeSVG(data []byte) bool {
	head := data
	if len(head) > 4096 {
		head = head[:4096]
	}
	return bytes.Contains(bytes.ToLower(head), []byte("<svg"))
}

// contain renders the logo to fit within size×size, preserving its aspect
// ratio, centred on a transparent square (sharp's `fit: "contain"`).
func (l *logo) contain(ctx context.Context, size int) (*image.RGBA, error) {
	square := image.NewRGBA(image.Rect(0, 0, size, size))
	var fitted image.Image
	if l.svg != nil {
		rendered, err := svgraster.RenderContain(ctx, l.svg, size)
		if err != nil {
			return nil, err
		}
		fitted = rendered
	} else {
		bounds := l.raster.Bounds()
		width, height := fitWithin(bounds.Dx(), bounds.Dy(), size)
		scaled := image.NewRGBA(image.Rect(0, 0, width, height))
		draw.CatmullRom.Scale(scaled, scaled.Bounds(), l.raster, bounds, draw.Src, nil)
		fitted = scaled
	}
	b := fitted.Bounds()
	offset := image.Pt((size-b.Dx())/2, (size-b.Dy())/2)
	draw.Draw(square, b.Sub(b.Min).Add(offset), fitted, b.Min, draw.Src)
	return square, nil
}

func fitWithin(width, height, size int) (int, int) {
	if width >= height {
		h := max(1, int(float64(height)*float64(size)/float64(width)+0.5))
		return size, h
	}
	w := max(1, int(float64(width)*float64(size)/float64(height)+0.5))
	return w, size
}

// art renders only the logo's visible pixels: transparent margins (an SVG
// viewBox that is wider than its drawing, or a padded PNG) are trimmed, and the
// remaining shape is scaled so its longer side is size, centred on a
// transparent size×size square. Android launchers crop and mask the adaptive
// layers, so their padding must come from the generator, not from the source.
func (l *logo) art(ctx context.Context, size int) (*image.RGBA, error) {
	var source image.Image
	if l.svg != nil {
		// Measure the drawing at a probe size, then render once more large
		// enough that the trimmed shape is at least size pixels across.
		const probeSize = 512
		probe, err := svgraster.RenderContain(ctx, l.svg, probeSize)
		if err != nil {
			return nil, err
		}
		bounds := opaqueBounds(probe)
		if bounds.Empty() {
			return l.contain(ctx, size)
		}
		longest := max(bounds.Dx(), bounds.Dy())
		renderSize := min(svgraster.MaxDimension, (size*probeSize+longest-1)/longest+2)
		source, err = svgraster.RenderContain(ctx, l.svg, renderSize)
		if err != nil {
			return nil, err
		}
	} else {
		source = l.raster
	}
	bounds := opaqueBounds(source)
	if bounds.Empty() {
		return l.contain(ctx, size)
	}
	width, height := fitWithin(bounds.Dx(), bounds.Dy(), size)
	square := image.NewRGBA(image.Rect(0, 0, size, size))
	offset := image.Pt((size-width)/2, (size-height)/2)
	target := image.Rect(0, 0, width, height).Add(offset)
	draw.CatmullRom.Scale(square, target, source, bounds, draw.Src, nil)
	return square, nil
}

// opaqueBounds is the smallest rectangle holding every non-transparent pixel.
func opaqueBounds(img image.Image) image.Rectangle {
	b := img.Bounds()
	minX, minY, maxX, maxY := b.Max.X, b.Max.Y, b.Min.X-1, b.Min.Y-1
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			if _, _, _, a := img.At(x, y).RGBA(); a == 0 {
				continue
			}
			minX, minY = min(minX, x), min(minY, y)
			maxX, maxY = max(maxX, x), max(maxY, y)
		}
	}
	if maxX < minX {
		return image.Rectangle{}
	}
	return image.Rect(minX, minY, maxX+1, maxY+1)
}

// mark is the logo scaled to logoSize: the whole source canvas (contain), or
// only its visible art when trim is set.
func (l *logo) mark(ctx context.Context, logoSize int, trim bool) (*image.RGBA, error) {
	if trim {
		return l.art(ctx, logoSize)
	}
	return l.contain(ctx, logoSize)
}

// plate fills a size×size square with background and centres the logo, scaled
// to logoSize, over it.
func (l *logo) plate(ctx context.Context, size, logoSize int, background color.Color) (*image.RGBA, error) {
	return l.plateMark(ctx, size, logoSize, background, false)
}

func (l *logo) plateMark(ctx context.Context, size, logoSize int, background color.Color, trim bool) (*image.RGBA, error) {
	canvas := solid(size, background)
	if logoSize < 1 {
		return canvas, nil
	}
	mark, err := l.mark(ctx, logoSize, trim)
	if err != nil {
		return nil, err
	}
	offset := (size - logoSize) / 2
	draw.Draw(canvas, mark.Bounds().Add(image.Pt(offset, offset)), mark, image.Point{}, draw.Over)
	return canvas, nil
}

// silhouette is a white shape cut from the logo's alpha channel: the Android
// themed icon and notification icon format.
func (l *logo) silhouette(ctx context.Context, size, logoSize int, trim bool) (*image.RGBA, error) {
	canvas := image.NewRGBA(image.Rect(0, 0, size, size))
	mark, err := l.mark(ctx, logoSize, trim)
	if err != nil {
		return nil, err
	}
	offset := (size - logoSize) / 2
	for y := 0; y < logoSize; y++ {
		for x := 0; x < logoSize; x++ {
			alpha := mark.RGBAAt(x, y).A
			if alpha == 0 {
				continue
			}
			// Premultiplied white at the logo's coverage.
			canvas.SetRGBA(x+offset, y+offset, color.RGBA{alpha, alpha, alpha, alpha})
		}
	}
	return canvas, nil
}

func solid(size int, fill color.Color) *image.RGBA {
	canvas := image.NewRGBA(image.Rect(0, 0, size, size))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(fill), image.Point{}, draw.Src)
	return canvas
}

func encodePNG(img image.Image) ([]byte, error) {
	var out bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(&out, img); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

var hexColorRE = regexp.MustCompile(`^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`)

// parseHexColor accepts #rgb or #rrggbb.
func parseHexColor(value string) (color.RGBA, error) {
	trimmed := strings.TrimSpace(value)
	match := hexColorRE.FindStringSubmatch(trimmed)
	if match == nil {
		return color.RGBA{}, fmt.Errorf("invalid hex color %q", value)
	}
	digits := match[1]
	if len(digits) == 3 {
		digits = string([]byte{digits[0], digits[0], digits[1], digits[1], digits[2], digits[2]})
	}
	parsed, err := strconv.ParseUint(digits, 16, 32)
	if err != nil {
		return color.RGBA{}, err
	}
	return color.RGBA{uint8(parsed >> 16), uint8(parsed >> 8), uint8(parsed), 0xff}, nil
}

// encodeICO packs PNG images into a .ico container. PNG-compressed entries are
// supported by every browser and by Windows Vista and later.
func encodeICO(images [][]byte, sizes []int) ([]byte, error) {
	if len(images) == 0 || len(images) != len(sizes) {
		return nil, errors.New("ico: images and sizes must match")
	}
	var out bytes.Buffer
	header := []uint16{0, 1, uint16(len(images))}
	if err := binary.Write(&out, binary.LittleEndian, header); err != nil {
		return nil, err
	}
	offset := 6 + 16*len(images)
	for i, data := range images {
		size := sizes[i]
		if size < 1 || size > 256 {
			return nil, fmt.Errorf("ico: size %d out of range", size)
		}
		dimension := byte(size)
		if size == 256 {
			dimension = 0
		}
		out.Write([]byte{dimension, dimension, 0, 0})
		_ = binary.Write(&out, binary.LittleEndian, uint16(1))  // colour planes
		_ = binary.Write(&out, binary.LittleEndian, uint16(32)) // bits per pixel
		_ = binary.Write(&out, binary.LittleEndian, uint32(len(data)))
		_ = binary.Write(&out, binary.LittleEndian, uint32(offset))
		offset += len(data)
	}
	for _, data := range images {
		out.Write(data)
	}
	return out.Bytes(), nil
}

// pngSize reads the dimensions from a PNG header without decoding pixels.
func pngSize(data []byte) (int, int, error) {
	if len(data) < 24 || !bytes.HasPrefix(data, pngSignature) || string(data[12:16]) != "IHDR" {
		return 0, 0, errors.New("not a PNG image")
	}
	width := int(binary.BigEndian.Uint32(data[16:20]))
	height := int(binary.BigEndian.Uint32(data[20:24]))
	if width < 1 || height < 1 {
		return 0, 0, errors.New("PNG has no dimensions")
	}
	return width, height, nil
}
