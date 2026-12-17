package telemetry

import (
	"os"
	"testing"

	"github.com/shirou/gopsutil/v4/process"
)

func TestMemoryBytesIsPSSAndAtMostRSS(t *testing.T) {
	self, err := process.NewProcess(int32(os.Getpid()))
	if err != nil {
		t.Fatal(err)
	}
	pss, ok := memoryBytes(self)
	rss, _ := rssBytes(self)
	if !ok || pss == 0 {
		t.Fatalf("memoryBytes = %d, %v; want a reading", pss, ok)
	}
	// Shared pages are split in PSS, so it never exceeds RSS (allow a little
	// for memory growing between the two reads).
	if pss > rss+(4<<20) {
		t.Fatalf("pss %d > rss %d", pss, rss)
	}
}
