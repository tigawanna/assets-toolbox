// Package windowstate reopens the main window the way it was last left: its
// size, and whether it was maximised or full screen. The position is left to
// the system, since Wayland does not let an app choose it.
package windowstate

import (
	"encoding/json"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

const (
	// maxSide rejects a damaged file rather than opening an unusable window.
	maxSide = 16384
	// settle waits out a drag of the window's edge, and lets the system report
	// "maximised" before the new size is taken for the user's own.
	settle = 400 * time.Millisecond
)

// State is the window as it was last seen. Width and Height are its size when
// neither maximised nor full screen, so leaving either returns to that size.
type State struct {
	Width      int  `json:"width"`
	Height     int  `json:"height"`
	Maximised  bool `json:"maximised"`
	Fullscreen bool `json:"fullscreen"`
}

// DefaultPath is not part of settings.json, which the page rewrites on its own.
func DefaultPath() string {
	return filepath.Join(fsutil.DataRoot(), "window.json")
}

// Restore puts the saved state into the options of a window about to open.
// Without a usable file the options stay as they are.
func Restore(path string, options *application.WebviewWindowOptions) {
	var saved State
	data, err := os.ReadFile(path)
	if err != nil || json.Unmarshal(data, &saved) != nil {
		return
	}
	if saved.Width >= options.MinWidth && saved.Height >= options.MinHeight &&
		saved.Width <= maxSide && saved.Height <= maxSide {
		options.Width, options.Height = saved.Width, saved.Height
	}
	switch {
	case saved.Fullscreen:
		options.StartState = application.WindowStateFullscreen
	case saved.Maximised:
		options.StartState = application.WindowStateMaximised
	}
}

type window interface {
	IsMinimised() bool
	IsMaximised() bool
	IsFullscreen() bool
	Size() (int, int)
}

// observe returns the state to save, or false when the window tells nothing.
func observe(previous State, w window) (State, bool) {
	width, height := w.Size()
	if width <= 0 || height <= 0 || w.IsMinimised() { // closing, or out of sight
		return previous, false
	}
	next := previous
	next.Maximised, next.Fullscreen = w.IsMaximised(), w.IsFullscreen()
	if !next.Maximised && !next.Fullscreen {
		next.Width, next.Height = width, height
	}
	return next, next != previous
}

// openedLarge is a window that started maximised or full screen. GTK does not
// know its normal size then and keeps it large the first time it is left.
type openedLarge struct{ waiting bool }

// shrunk reports, once, that such a window now needs its saved size back.
func (o *openedLarge) shrunk(previous, next State) bool {
	was := previous.Maximised || previous.Fullscreen
	is := next.Maximised || next.Fullscreen
	if !o.waiting || !was || is {
		return false
	}
	o.waiting = false
	return true
}

// Remember saves the window's state whenever it changes. It does not wait for
// the app to close, so a crash or a development rebuild loses nothing.
func Remember(w *application.WebviewWindow, path string, start application.WebviewWindowOptions, log *slog.Logger) {
	var mu sync.Mutex
	var timer *time.Timer
	last := State{
		Width: start.Width, Height: start.Height,
		Maximised:  start.StartState == application.WindowStateMaximised,
		Fullscreen: start.StartState == application.WindowStateFullscreen,
	}
	opened := &openedLarge{waiting: last.Maximised || last.Fullscreen}

	save := func() {
		mu.Lock()
		defer mu.Unlock()
		next, changed := observe(last, w)
		if !changed {
			return
		}
		if opened.shrunk(last, next) {
			next.Width, next.Height = last.Width, last.Height
			w.SetSize(next.Width, next.Height)
		}
		if err := fsutil.AtomicWriteJSONMode(path, next, 0o644); err != nil {
			log.Warn("could not save the window state", "error", err)
			return
		}
		last = next
	}
	changed := func(*application.WindowEvent) {
		mu.Lock()
		defer mu.Unlock()
		if timer != nil {
			timer.Stop()
		}
		timer = time.AfterFunc(settle, save)
	}
	for _, event := range []events.WindowEventType{
		events.Common.WindowDidResize,
		events.Common.WindowMaximise, events.Common.WindowUnMaximise,
		events.Common.WindowFullscreen, events.Common.WindowUnFullscreen,
	} {
		w.OnWindowEvent(event, changed)
	}
}
