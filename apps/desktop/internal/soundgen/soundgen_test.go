package soundgen

import (
	"bytes"
	"encoding/binary"
	"testing"
)

func TestRenderWritesAPlayableWav(t *testing.T) {
	voices := []Voice{
		{Wave: "sine", From: 880, To: 440, Ms: 200, Gain: 1},
		{Wave: "noise", At: 50, Ms: 100, Gain: 1, Lowpass: 2000},
		{Wave: "square", From: 200, Ms: 200, Gain: 1},
	}
	wav, ms, err := Render(voices)
	if err != nil {
		t.Fatal(err)
	}
	if ms != 200 || string(wav[:4]) != "RIFF" || string(wav[8:12]) != "WAVE" {
		t.Fatalf("ms %d, header %q", ms, wav[:12])
	}
	if got := binary.LittleEndian.Uint32(wav[40:44]); int(got) != len(wav)-44 || got != 44100/5*2 {
		t.Fatalf("data size %d for a %d byte file", got, len(wav))
	}
	loudest := 0
	for i := 44; i < len(wav); i += 2 {
		sample := int(int16(binary.LittleEndian.Uint16(wav[i:])))
		loudest = max(loudest, sample, -sample)
	}
	if loudest < 20000 || loudest > 29500 {
		t.Fatalf("loudest sample is %d", loudest)
	}
	again, _, _ := Render(voices)
	if !bytes.Equal(wav, again) {
		t.Fatal("the same description gave a different file")
	}
}

func TestRenderRefusesBadVoices(t *testing.T) {
	for name, voices := range map[string][]Voice{
		"none":     nil,
		"wave":     {{Wave: "wobble", From: 440, Ms: 10}},
		"length":   {{From: 440}},
		"too long": {{From: 440, Ms: 20000}},
		"pitch":    {{Ms: 100}},
		"gain":     {{From: 440, Ms: 100, Gain: 4}},
	} {
		if _, _, err := Render(voices); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestCatalogLists(t *testing.T) {
	sounds, err := Catalog()
	if err != nil || len(sounds) < 50 {
		t.Fatalf("%d sounds, %v", len(sounds), err)
	}
}
