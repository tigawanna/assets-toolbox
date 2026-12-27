// Package soundgen turns a short description of a sound (oscillators, noise and
// envelopes) into a WAV file. It lets an agent make a new sound from numbers
// alone, without running any code it wrote.
package soundgen

import (
	"bytes"
	_ "embed"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/rand"
)

const (
	sampleRate = 44100
	maxSeconds = 10.0
	maxVoices  = 32
	peak       = 0.89 // loudest sample allowed, about -1 dBFS
)

// Voice is one oscillator or noise burst. Times are in milliseconds.
type Voice struct {
	Wave    string  `json:"wave"`    // sine, triangle, square, sawtooth or noise
	From    float64 `json:"from"`    // start frequency in Hz (not used by noise)
	To      float64 `json:"to"`      // end frequency; defaults to From
	At      float64 `json:"at"`      // when the voice starts
	Ms      float64 `json:"ms"`      // how long it lasts
	Attack  float64 `json:"attack"`  // fade in; defaults to 4
	Gain    float64 `json:"gain"`    // 0 to 1; defaults to 0.5
	Lowpass float64 `json:"lowpass"` // optional cut-off in Hz
}

// Sound is one entry of the built-in Cabra Sound library.
type Sound struct {
	Name    string `json:"name"`
	Ms      int    `json:"ms"`
	Wave    string `json:"wave"`
	PitchHz int    `json:"pitchHz"`
}

// catalog.json lists the sounds in packages/cabra-sound; a frontend test
// (lib/sound-catalog.test.ts) fails if the two drift apart.
//
//go:embed catalog.json
var catalogJSON []byte

// Catalog returns the built-in sounds.
func Catalog() ([]Sound, error) {
	var sounds []Sound
	err := json.Unmarshal(catalogJSON, &sounds)
	return sounds, err
}

func (v *Voice) check(index int) error {
	fail := func(message string) error { return fmt.Errorf("voices[%d]: %s", index, message) }
	switch v.Wave {
	case "":
		v.Wave = "sine"
	case "sine", "triangle", "square", "sawtooth", "noise":
	default:
		return fail("wave must be sine, triangle, square, sawtooth or noise")
	}
	if v.Ms <= 0 {
		return fail("ms must be above 0")
	}
	if v.At < 0 || v.At+v.Ms > maxSeconds*1000 {
		return fail("a sound can last at most 10 seconds")
	}
	if v.Wave != "noise" && (v.From < 20 || v.From > 20000) {
		return fail("from must be a frequency between 20 and 20000 Hz")
	}
	if v.To == 0 {
		v.To = v.From
	}
	if v.Wave != "noise" && (v.To < 20 || v.To > 20000) {
		return fail("to must be a frequency between 20 and 20000 Hz")
	}
	if v.Gain == 0 {
		v.Gain = 0.5
	}
	if v.Gain < 0 || v.Gain > 1 {
		return fail("gain must be between 0 and 1")
	}
	if v.Attack == 0 {
		v.Attack = 4
	}
	if v.Attack < 0 || v.Lowpass < 0 {
		return fail("attack and lowpass cannot be negative")
	}
	v.Attack = math.Min(v.Attack, v.Ms/2)
	return nil
}

func oscillate(wave string, phase float64) float64 {
	turn := phase - math.Floor(phase)
	switch wave {
	case "triangle":
		return 1 - 4*math.Abs(turn-0.5)
	case "square":
		if turn < 0.5 {
			return 0.7
		}
		return -0.7
	case "sawtooth":
		return 0.8 * (2*turn - 1)
	default:
		return math.Sin(2 * math.Pi * turn)
	}
}

// Render mixes the voices into a mono 16-bit WAV and returns its length in ms.
func Render(voices []Voice) ([]byte, int, error) {
	if len(voices) == 0 {
		return nil, 0, errors.New("voices must list at least one voice")
	}
	if len(voices) > maxVoices {
		return nil, 0, fmt.Errorf("a sound can have at most %d voices", maxVoices)
	}
	voices = append([]Voice(nil), voices...)
	end := 0.0
	for index := range voices {
		if err := voices[index].check(index); err != nil {
			return nil, 0, err
		}
		end = math.Max(end, voices[index].At+voices[index].Ms)
	}
	mix := make([]float64, int(math.Ceil(end/1000*sampleRate)))
	// A fixed seed: the same description always gives the same file.
	noise := rand.New(rand.NewSource(1))
	for _, voice := range voices {
		start := int(voice.At / 1000 * sampleRate)
		length := int(voice.Ms / 1000 * sampleRate)
		smooth := 1.0
		if voice.Lowpass > 0 {
			smooth = 1 - math.Exp(-2*math.Pi*voice.Lowpass/sampleRate)
		}
		phase, filtered := 0.0, 0.0
		for i := 0; i < length && start+i < len(mix); i++ {
			position := float64(i) / float64(length)
			var sample float64
			if voice.Wave == "noise" {
				sample = noise.Float64()*2 - 1
			} else {
				phase += voice.From * math.Pow(voice.To/voice.From, position) / sampleRate
				sample = oscillate(voice.Wave, phase)
			}
			filtered += smooth * (sample - filtered)
			ms := float64(i) / sampleRate * 1000
			level := math.Min(1, ms/voice.Attack)
			if ms > voice.Attack {
				// Natural decay that reaches exactly zero, so there is no click.
				rest := (ms - voice.Attack) / (voice.Ms - voice.Attack)
				level = (1 - rest) * math.Exp(-3*rest)
			}
			mix[start+i] += filtered * level * voice.Gain
		}
	}
	loudest := 0.0
	for _, sample := range mix {
		loudest = math.Max(loudest, math.Abs(sample))
	}
	scale := 1.0
	if loudest > peak {
		scale = peak / loudest
	}
	pcm := make([]int16, len(mix))
	for i, sample := range mix {
		pcm[i] = int16(math.Round(sample * scale * 32767))
	}
	return encodeWAV(pcm), int(math.Round(end)), nil
}

func encodeWAV(pcm []int16) []byte {
	var out bytes.Buffer
	size := uint32(len(pcm) * 2)
	write := func(value any) { _ = binary.Write(&out, binary.LittleEndian, value) }
	out.WriteString("RIFF")
	write(36 + size)
	out.WriteString("WAVEfmt ")
	write(uint32(16))
	write(uint16(1)) // PCM
	write(uint16(1)) // mono
	write(uint32(sampleRate))
	write(uint32(sampleRate * 2))
	write(uint16(2))
	write(uint16(16))
	out.WriteString("data")
	write(size)
	write(pcm)
	return out.Bytes()
}
