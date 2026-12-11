package main

import (
	"strings"
	"testing"
)

func TestUndoRedoKeyBindingsOnlyOnLinux(t *testing.T) {
	for _, goos := range []string{"darwin", "windows"} {
		if bindings := undoRedoKeyBindings(goos); bindings != nil {
			t.Errorf("%s: want no bindings, got %d", goos, len(bindings))
		}
	}
	bindings := undoRedoKeyBindings("linux")
	for _, accelerator := range []string{"Ctrl+Z", "Ctrl+Shift+Z"} {
		if bindings[accelerator] == nil {
			t.Errorf("linux: missing binding for %s", accelerator)
		}
	}
}

func TestReplayHistoryKeyJS(t *testing.T) {
	undo := replayHistoryKeyJS(false)
	for _, want := range []string{`key: "z"`, "shiftKey: false", `execCommand("undo")`, "cancelable: true"} {
		if !strings.Contains(undo, want) {
			t.Errorf("undo script missing %q:\n%s", want, undo)
		}
	}
	redo := replayHistoryKeyJS(true)
	for _, want := range []string{`key: "Z"`, "shiftKey: true", `execCommand("redo")`} {
		if !strings.Contains(redo, want) {
			t.Errorf("redo script missing %q:\n%s", want, redo)
		}
	}
}
