package telemetry

import (
	"slices"
	"time"
)

// Sample is one tick of the sampler, sent live to the frontend.
type Sample struct {
	At int64 `json:"at"` // Unix milliseconds
	// CPUPercent is the app's share of the whole machine (all cores = 100):
	// AppCPUPercent (the Go process) plus WebviewCPUPercent (the page).
	CPUPercent        float64  `json:"cpuPercent"`
	AppCPUPercent     float64  `json:"appCpuPercent"`
	WebviewCPUPercent float64  `json:"webviewCpuPercent"`
	RSSBytes          uint64   `json:"rssBytes"`    // memory of every process together: PSS on Linux (shared pages split fairly), RSS elsewhere; the name stays for stored history
	GoHeapBytes       uint64   `json:"goHeapBytes"` // live Go objects only
	Processes         int      `json:"processes"`
	Activities        []string `json:"activities"` // what was running, see activity.go
}

// MinuteStats summarises the samples of one minute. History keeps these, not
// every sample: 7 days of them is about 10 000 rows.
type MinuteStats struct {
	Minute    int64   `json:"minute"` // Unix milliseconds at the start of the minute
	Samples   int     `json:"samples"`
	CPUMedian float64 `json:"cpuMedian"`
	CPUP95    float64 `json:"cpuP95"`
	CPUMax    float64 `json:"cpuMax"`
	RSSMedian uint64  `json:"rssMedian"`
	RSSMax    uint64  `json:"rssMax"`
}

// Spike is a stretch where CPU or memory jumped well above its recent
// median, with everything that was running during it.
type Spike struct {
	ID          int64    `json:"id"`
	At          int64    `json:"at"`      // Unix ms, first spiking sample
	EndedAt     int64    `json:"endedAt"` // Unix ms, last spiking sample
	Kind        string   `json:"kind"`    // "cpu", "memory", or "exit" (the previous run ended without shutting down; see crash.go)
	PeakCPU     float64  `json:"peakCpu"`
	PeakRSS     uint64   `json:"peakRss"`
	BaselineCPU float64  `json:"baselineCpu"` // the median it was compared with
	BaselineRSS uint64   `json:"baselineRss"`
	Activities  []string `json:"activities"`
}

// percentile returns the p-th percentile (0–100) of values, by the
// nearest-rank method. values is sorted in place.
func percentile(values []float64, p float64) float64 {
	if len(values) == 0 {
		return 0
	}
	slices.Sort(values)
	rank := int(p / 100 * float64(len(values)-1))
	return values[rank]
}

func medianUint(values []uint64) uint64 {
	if len(values) == 0 {
		return 0
	}
	sorted := slices.Clone(values)
	slices.Sort(sorted)
	return sorted[len(sorted)/2]
}

// summarise turns one minute's samples into its MinuteStats.
func summarise(minute time.Time, samples []Sample) MinuteStats {
	cpu := make([]float64, len(samples))
	rss := make([]uint64, len(samples))
	stats := MinuteStats{Minute: minute.UnixMilli(), Samples: len(samples)}
	for i, s := range samples {
		cpu[i] = s.CPUPercent
		rss[i] = s.RSSBytes
		stats.CPUMax = max(stats.CPUMax, s.CPUPercent)
		stats.RSSMax = max(stats.RSSMax, s.RSSBytes)
	}
	stats.CPUMedian = percentile(cpu, 50)
	stats.CPUP95 = percentile(cpu, 95)
	stats.RSSMedian = medianUint(rss)
	return stats
}

// Spike rules. A spike needs both a floor and a jump over the median of the
// last few minutes, so a busy-but-steady app (indexing at 30 % for an hour)
// doesn't log a spike every tick, and a jump from 1 % to 3 % isn't one.
const (
	baselineSamples = 150             // 5 minutes at the 2 s tick
	minBaseline     = 15              // samples needed before judging
	cpuFloor        = 25.0            // % of the machine
	cpuJump         = 2.0             // × the median
	rssJump         = 1.5             // × the median
	rssMinJump      = 200 << 20       // and at least 200 MB more
	quietToClose    = 3               // calm samples in a row end a spike
	maxSpikeLength  = 2 * time.Minute // a longer one is cut and reopened
)

// spikeDetector watches the samples and returns a Spike once one has ended.
// Only the sampler goroutine uses it.
type spikeDetector struct {
	cpu     []float64 // calm samples only: a spike must not raise its own bar
	rss     []uint64
	current *Spike // nil while calm
	calm    int    // calm samples since the current spike's last spiking one
}

// observe feeds one sample in. It returns the spike that just closed, if any.
func (d *spikeDetector) observe(s Sample) *Spike {
	kind, cpuBase, rssBase := d.judge(s)
	if kind == "" {
		d.remember(s)
		if d.current == nil {
			return nil
		}
		d.calm++
		if d.calm >= quietToClose {
			return d.close()
		}
		return nil
	}
	d.calm = 0
	if d.current == nil {
		d.current = &Spike{At: s.At, Kind: kind, BaselineCPU: cpuBase, BaselineRSS: rssBase}
	}
	spike := d.current
	spike.EndedAt = s.At
	spike.PeakCPU = max(spike.PeakCPU, s.CPUPercent)
	spike.PeakRSS = max(spike.PeakRSS, s.RSSBytes)
	for _, name := range s.Activities {
		spike.Activities = appendOnce(spike.Activities, name)
	}
	if time.Duration(spike.EndedAt-spike.At)*time.Millisecond >= maxSpikeLength {
		return d.close()
	}
	return nil
}

// judge reports whether s spikes ("cpu", "memory" or ""), with the medians
// it compared against.
func (d *spikeDetector) judge(s Sample) (string, float64, uint64) {
	if len(d.cpu) < minBaseline {
		return "", 0, 0
	}
	cpuBase := percentile(slices.Clone(d.cpu), 50)
	rssBase := medianUint(d.rss)
	if s.CPUPercent >= cpuFloor && s.CPUPercent >= cpuJump*cpuBase {
		return "cpu", cpuBase, rssBase
	}
	if float64(s.RSSBytes) >= rssJump*float64(rssBase) && s.RSSBytes >= rssBase+rssMinJump {
		return "memory", cpuBase, rssBase
	}
	return "", cpuBase, rssBase
}

func (d *spikeDetector) remember(s Sample) {
	d.cpu = append(d.cpu, s.CPUPercent)
	d.rss = append(d.rss, s.RSSBytes)
	if len(d.cpu) > baselineSamples {
		d.cpu = d.cpu[1:]
		d.rss = d.rss[1:]
	}
}

func (d *spikeDetector) close() *Spike {
	done := d.current
	d.current = nil
	d.calm = 0
	return done
}
