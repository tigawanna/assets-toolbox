//go:build !linux

package telemetry

import "github.com/shirou/gopsutil/v4/process"

// memoryBytes is resident memory (RSS) where the OS offers no cheap
// proportional figure. Only the Go process is counted on macOS (see
// processReader), so there is little shared memory to count twice.
func memoryBytes(p *process.Process) (uint64, bool) {
	return rssBytes(p)
}
