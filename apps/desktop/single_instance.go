//go:build !dev

package main

import "github.com/wailsapp/wails/v2/pkg/options"

// Production builds keep one window per machine. In dev builds the lock is
// disabled (see single_instance_dev.go) so a leftover app process from an
// earlier `wails dev` run cannot silently block the next launch.
func singleInstanceLock() *options.SingleInstanceLock {
	return &options.SingleInstanceLock{UniqueId: "com.tigawanna.assets-toolbox"}
}
