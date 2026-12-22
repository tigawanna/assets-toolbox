package svgraster

import (
	"context"
	"image/color"
	"testing"
)

const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10" fill="#ff0000"/></svg>`

func TestRenderContainKeepsAspect(t *testing.T) {
	img, err := RenderContain(context.Background(), []byte(square), 100)
	if err != nil {
		t.Fatal(err)
	}
	if b := img.Bounds(); b.Dx() != 100 || b.Dy() != 50 {
		t.Fatalf("got %v, want 100x50", b)
	}
	r, g, b, a := img.At(50, 25).RGBA()
	if got := (color.RGBA64{uint16(r), uint16(g), uint16(b), uint16(a)}); got.R != 0xffff || got.G != 0 || got.A != 0xffff {
		t.Fatalf("centre pixel %+v, want opaque red", got)
	}
}

func TestRenderContainTall(t *testing.T) {
	tall := `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="40"><circle cx="5" cy="20" r="5"/></svg>`
	img, err := RenderContain(context.Background(), []byte(tall), 64)
	if err != nil {
		t.Fatal(err)
	}
	if b := img.Bounds(); b.Dx() != 16 || b.Dy() != 64 {
		t.Fatalf("got %v, want 16x64", b)
	}
}

func TestInvalidSVG(t *testing.T) {
	if _, err := RenderContain(context.Background(), []byte("<not svg"), 32); err == nil {
		t.Fatal("expected an error for invalid SVG")
	}
}

func TestSize(t *testing.T) {
	w, h, err := Size(context.Background(), []byte(square))
	if err != nil || w != 20 || h != 10 {
		t.Fatalf("Size = %v,%v,%v", w, h, err)
	}
}
