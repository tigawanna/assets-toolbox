//go:build !dev

package main

import (
	"io"
	"log/slog"
	"testing"
)

func TestSingleInstanceOptionsFocusExistingWindow(t *testing.T) {
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	options := singleInstanceLock(logger)
	if options == nil {
		t.Fatal("single instance options missing")
	}
	if options.UniqueID != singleInstanceID {
		t.Fatalf("UniqueID = %q", options.UniqueID)
	}
	if options.OnSecondInstanceLaunch == nil {
		t.Fatal("second launch must restore the existing window instead of exiting silently")
	}
}
