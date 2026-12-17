package telemetry

import (
	"bufio"
	"os"
	"strconv"
	"strings"

	"github.com/shirou/gopsutil/v4/process"
)

// memoryBytes is a process's proportional set size (PSS) on Linux: its own
// memory plus an even share of every page it shares with other processes.
// RSS counts shared pages in full for each process, so adding up the Go
// process and its WebKit children counted libLLVM, the WebKit libraries and
// the rest two or three times (778 MB shown for ~575 MB really used).
// PSS adds up correctly. smaps_rollup is the kernel's pre-summed version of
// smaps, so this is one small file read per process.
func memoryBytes(p *process.Process) (uint64, bool) {
	file, err := os.Open("/proc/" + strconv.Itoa(int(p.Pid)) + "/smaps_rollup")
	if err != nil {
		return rssBytes(p) // older kernels, or the process just exited
	}
	// defer runs when the function returns, whichever return it takes.
	defer file.Close()
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		// The line looks like "Pss:              114265 kB".
		rest, found := strings.CutPrefix(scanner.Text(), "Pss:")
		if !found {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) == 0 {
			break
		}
		kib, err := strconv.ParseUint(fields[0], 10, 64)
		if err != nil {
			break
		}
		return kib * 1024, true
	}
	return rssBytes(p)
}
