package telemetry

import (
	"slices"
	"sync"
	"time"
)

// Activities answer "what was the app doing?" when a sample spikes. Any part
// of the app marks the work it starts (an indexing batch, a sync, an export
// run in the page) with Begin, and the sampler reads the open ones, plus the
// ones that ended a moment ago, at every tick.

// recentWindow is how long an ended activity still counts as "just happened":
// CPU use is measured over the last tick, so work that ended a second before
// the sample may well have caused it.
const recentWindow = 10 * time.Second

// maxRecent bounds the ended list, so a burst of tiny activities can't grow it.
const maxRecent = 32

type activity struct {
	id    int64
	name  string
	start time.Time
	end   time.Time // zero value (time.Time{}) while it is still open
}

// tracker holds the open and recently ended activities.
//
// mu guards every field below it. Each method locks, copies or edits a slice,
// and unlocks: nothing waits (on I/O, a channel or a callback) while holding
// it, so a Begin on the indexer's goroutine and a snapshot on the sampler's
// goroutine can never block each other for more than a few instructions.
type tracker struct {
	mu     sync.Mutex
	nextID int64
	open   []activity
	ended  []activity
}

// activities is the package-level tracker. A global is fine here: there is
// one app process, and it lets any package call telemetry.Begin without a
// handle being passed down to it.
var activities = &tracker{}

// Begin marks the start of name and returns the function that ends it.
// Typical use, with `defer` so the end runs however the function returns:
//
//	defer telemetry.Begin("embeddings: index batch")()
func Begin(name string) func() {
	id := activities.begin(name, time.Now())
	// A closure: the returned func "closes over" id and keeps it after Begin
	// returns, so the caller never sees the id.
	return func() { activities.finish(id, time.Now()) }
}

func (t *tracker) begin(name string, now time.Time) int64 {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.nextID++
	t.open = append(t.open, activity{id: t.nextID, name: name, start: now})
	return t.nextID
}

func (t *tracker) finish(id int64, now time.Time) {
	t.mu.Lock()
	defer t.mu.Unlock()
	index := slices.IndexFunc(t.open, func(a activity) bool { return a.id == id })
	if index < 0 {
		return // already ended: ending twice is harmless
	}
	done := t.open[index]
	done.end = now
	t.open = slices.Delete(t.open, index, index+1)
	t.ended = append(t.ended, done)
	if len(t.ended) > maxRecent {
		t.ended = t.ended[len(t.ended)-maxRecent:]
	}
}

// names returns the open activities, then those that ended within
// recentWindow of now, each name once. It returns a new slice, so the caller
// can keep it after the lock is released.
func (t *tracker) names(now time.Time) []string {
	t.mu.Lock()
	defer t.mu.Unlock()
	out := make([]string, 0, len(t.open)+len(t.ended))
	for _, a := range t.open {
		out = appendOnce(out, a.name)
	}
	for _, a := range t.ended {
		if now.Sub(a.end) <= recentWindow {
			out = appendOnce(out, a.name)
		}
	}
	return out
}

func appendOnce(list []string, name string) []string {
	if slices.Contains(list, name) {
		return list
	}
	return append(list, name)
}
