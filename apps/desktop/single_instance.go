//go:build !dev

package main

import "github.com/wailsapp/wails/v3/pkg/application"

// Production builds keep one window per machine. In dev builds the lock is
// disabled (see single_instance_dev.go) so a leftover app process from an
// earlier dev run cannot silently block the next launch.
func singleInstanceLock() *application.SingleInstanceOptions {
	return &application.SingleInstanceOptions{UniqueID: "com.tigawanna.assets-toolbox"}
}
