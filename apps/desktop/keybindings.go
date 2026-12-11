package main

import (
	"fmt"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// On Linux, Wails consumes Ctrl+Z and Ctrl+Shift+Z in its GTK key handler, so
// the page never receives them. Without a binding it falls back to
// document.execCommand('undo'), which only undoes typing in text fields: the
// editors' own undo (Icon Compose, the OG editor, Screenshot Studio) never runs.
//
// These bindings hand the shortcut back to the page as a keydown on the focused
// element. When no page handler claims it (preventDefault), the native text
// undo runs as before, so plain text fields keep working.
//
// Other platforms deliver the real keydown to the page; binding there would
// undo twice.
func undoRedoKeyBindings(goos string) map[string]func(window application.Window) {
	if goos != "linux" {
		return nil
	}
	return map[string]func(window application.Window){
		"Ctrl+Z":       func(window application.Window) { window.ExecJS(replayHistoryKeyJS(false)) },
		"Ctrl+Shift+Z": func(window application.Window) { window.ExecJS(replayHistoryKeyJS(true)) },
	}
}

func replayHistoryKeyJS(redo bool) string {
	key, command := "z", "undo"
	if redo {
		key, command = "Z", "redo"
	}
	return fmt.Sprintf(`(() => {
  const target = document.activeElement || document.body;
  const event = new KeyboardEvent("keydown", {
    key: %q, code: "KeyZ", ctrlKey: true, shiftKey: %t,
    bubbles: true, cancelable: true, composed: true,
  });
  if (target.dispatchEvent(event)) document.execCommand(%q);
})();`, key, redo, command)
}
