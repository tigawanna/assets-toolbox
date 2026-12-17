package telemetry

import (
	"context"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Wails events. main.go registers their payload types so the generated
// bindings give the page typed events.
const (
	SampleEvent = "telemetry:sample" // every tick: the status bar and live chart
	SpikeEvent  = "telemetry:spike"  // when a spike ends
)

// Service is the page's handle on telemetry. Wails binds every exported
// method of a registered service to a generated TypeScript function, so this
// wrapper decides what the page may do; the Monitor's Start and Stop stay
// Go-only.
type Service struct {
	monitor *Monitor
}

// NewService wraps a monitor for application.NewService.
func NewService(monitor *Monitor) *Service { return &Service{monitor: monitor} }

// ServiceStartup is a Wails lifecycle hook: start sampling once the app runs.
func (s *Service) ServiceStartup(_ context.Context, _ application.ServiceOptions) error {
	s.monitor.Start()
	return nil
}

// ServiceShutdown is the Wails hook for app exit: stop the sampler and close
// telemetry.db.
func (s *Service) ServiceShutdown() error {
	s.monitor.Stop()
	return nil
}

// Recent returns the last 10 minutes of samples, for the live chart's first
// paint; telemetry:sample events keep it current after that.
func (s *Service) Recent() []Sample { return s.monitor.Recent() }

// History returns per-minute stats for the last `hours`.
func (s *Service) History(hours int) ([]MinuteStats, error) {
	return s.monitor.History(context.Background(), hours)
}

// Spikes returns the latest spikes, newest first.
func (s *Service) Spikes(limit int) ([]Spike, error) {
	return s.monitor.Spikes(context.Background(), limit)
}

// Settings returns the Performance page's settings.
func (s *Service) Settings() Settings { return s.monitor.Settings() }

// SetSettings saves them and returns what was stored.
func (s *Service) SetSettings(settings Settings) (Settings, error) {
	return s.monitor.SetSettings(settings)
}

// ClearHistory deletes the performance history.
func (s *Service) ClearHistory() error { return s.monitor.ClearHistory(context.Background()) }

// BeginActivity marks page work (an import, an export, a generation) so a spike can
// name it. Returns an id for EndActivity. The page can't hold a Go closure,
// so it gets the tracker's id instead of Begin's end func.
func (s *Service) BeginActivity(name string) int64 {
	return activities.begin("page: "+name, time.Now())
}

// EndActivity ends what BeginActivity started. Unknown ids are ignored.
func (s *Service) EndActivity(id int64) { activities.finish(id, time.Now()) }
