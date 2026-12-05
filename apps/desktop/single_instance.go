//go:build !dev

package main

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const singleInstanceID = "com.tigawanna.assets-toolbox"

// Production builds keep one window per machine. In dev builds the lock is
// disabled (see single_instance_dev.go) so a leftover app process from an
// earlier dev run cannot silently block the next launch.
func singleInstanceLock(logger *slog.Logger) *application.SingleInstanceOptions {
	return &application.SingleInstanceOptions{
		UniqueID: singleInstanceID,
		// Without a callback, a second launch exits silently, which looks like
		// "double-click does nothing". Bring the existing window forward and
		// leave a trace in the log so the situation is diagnosable.
		OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
			logger.Info("second launch detected; focusing existing window",
				"args", data.Args, "workingDir", data.WorkingDir)
			if current := application.Get().Window.Current(); current != nil {
				current.Show().Focus()
			}
		},
	}
}
