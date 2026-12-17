package telemetry

import (
	"os"
	"runtime"
	"runtime/metrics"

	"github.com/shirou/gopsutil/v4/process"
)

// processReader measures this app's CPU and memory: the Go process itself
// plus every process it started. On Linux, WebKitGTK runs the page in child
// processes (WebKitWebProcess, WebKitNetworkProcess), so the chat, the
// TanStack DB queries and rendering show up there, not in our own PID. On
// macOS WKWebView's processes belong to launchd instead, so only the Go
// process is counted there.
//
// Only the sampler goroutine calls it, so it needs no mutex.
type processReader struct {
	self *process.Process
	// known keeps one *process.Process per PID between ticks. gopsutil's
	// Percent(0) reports CPU used *since the previous call on the same
	// value*, so a fresh value each tick would always read 0.
	known map[int32]*process.Process
	cores float64
}

// reading is one measurement. CPU is a percentage of the whole machine
// (every core busy = 100), which is what a user expects to see; top and
// gopsutil count each core as 100 instead.
type reading struct {
	appCPU      float64
	webviewCPU  float64
	rssBytes    uint64 // PSS on Linux, RSS elsewhere (memory_linux.go)
	goHeapBytes uint64
	processes   int
}

func newProcessReader() (*processReader, error) {
	self, err := process.NewProcess(int32(os.Getpid()))
	if err != nil {
		return nil, err
	}
	return &processReader{
		self:  self,
		known: map[int32]*process.Process{},
		cores: float64(runtime.NumCPU()),
	}, nil
}

func (r *processReader) read() reading {
	var out reading
	children := descendants(r.self)
	alive := make(map[int32]*process.Process, len(children)+1)

	all := append([]*process.Process{r.self}, children...)
	for i, p := range all {
		// The "comma ok" lookup: ok says whether the key was in the map, so a
		// process seen for the first time keeps the new value.
		if seen, ok := r.known[p.Pid]; ok {
			p = seen
		}
		alive[p.Pid] = p
		cpu, err := p.Percent(0)
		if err != nil {
			continue // the process exited between listing and reading it
		}
		if i == 0 {
			out.appCPU = cpu / r.cores
		} else {
			out.webviewCPU += cpu / r.cores
		}
		if mem, ok := memoryBytes(p); ok {
			out.rssBytes += mem
		}
	}
	// Replacing the map drops processes that exited, so it never grows.
	r.known = alive
	out.processes = len(alive)
	out.goHeapBytes = goHeapBytes()
	return out
}

// rssBytes is resident memory, the fallback where PSS can't be read.
func rssBytes(p *process.Process) (uint64, bool) {
	mem, err := p.MemoryInfo()
	if err != nil {
		return 0, false
	}
	return mem.RSS, true
}

// descendants lists the process's children, their children, and so on.
func descendants(root *process.Process) []*process.Process {
	var out []*process.Process
	queue := []*process.Process{root}
	for len(queue) > 0 {
		next := queue[0]
		queue = queue[1:]
		kids, err := next.Children()
		if err != nil {
			continue // gopsutil returns an error for "no children"
		}
		out = append(out, kids...)
		queue = append(queue, kids...)
	}
	return out
}

// goHeapBytes reads the Go heap through runtime/metrics, which, unlike
// runtime.ReadMemStats, does not stop the world to answer.
func goHeapBytes() uint64 {
	samples := []metrics.Sample{{Name: "/memory/classes/heap/objects:bytes"}}
	metrics.Read(samples)
	if samples[0].Value.Kind() != metrics.KindUint64 {
		return 0
	}
	return samples[0].Value.Uint64()
}
