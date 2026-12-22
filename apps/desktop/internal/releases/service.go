package releases

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"time"
)

// Options configure a Service. main.go fills them in.
type Options struct {
	Repository     string // "owner/name"
	TagPrefix      string // "desktop-v", or "v"
	CurrentVersion string
	// DevBuild marks a local build whose version is not a real release (one
	// left at 0.0.0 counts as dev without it), so no update is offered.
	DevBuild bool
	// MatchAsset picks this platform's download from a release's asset names
	// (-1: none). AssetMatcher builds the usual one.
	MatchAsset func(names []string) int
	// DownloadDir is where earlier versions are saved (a folder per version
	// is made inside it).
	DownloadDir string
	// Reveal opens the file manager on a path.
	Reveal func(path string) error
	// InstallUpdate, when set, hands the newest release to the in-place
	// updater (the Wails updater's window). Nil: the app has no updater, so
	// the page offers the download instead.
	InstallUpdate func(ctx context.Context) error
}

// VersionInfo is what the status bar and Settings → About show.
type VersionInfo struct {
	Current string `json:"current"`
	// DevBuild: a local build (version 0.0.0) that no release is "newer" than
	// in any useful sense, so no update is offered.
	DevBuild        bool      `json:"devBuild"`
	Latest          *Release  `json:"latest,omitempty"`
	UpdateAvailable bool      `json:"updateAvailable"`
	CanSelfUpdate   bool      `json:"canSelfUpdate"`
	Previous        []Release `json:"previous"`
	CheckedAt       int64     `json:"checkedAt"` // Unix ms, 0: never
	Error           string    `json:"error,omitempty"`
}

// refreshEvery is how stale the cached answer may get before Info asks
// GitHub again. Unauthenticated API calls are limited to 60 an hour.
const refreshEvery = time.Hour

// ReleasesService is the page's handle on versions. Wails binds every
// exported method of a registered service to a generated TypeScript function.
type ReleasesService struct {
	opts   Options
	client *http.Client

	// mu guards info and releases. It is held to copy or replace them, not
	// across the network call, so a slow GitHub never blocks Info for others.
	mu       sync.Mutex
	info     VersionInfo
	releases []Release
	// refreshing makes concurrent Info calls share one request.
	refreshing bool
}

// NewReleasesService builds the service. Nothing is fetched until asked.
func NewReleasesService(opts Options) *ReleasesService {
	return &ReleasesService{
		opts:   opts,
		client: &http.Client{Timeout: 20 * time.Second},
		info: VersionInfo{
			Current:       opts.CurrentVersion,
			DevBuild:      opts.DevBuild || opts.CurrentVersion == "" || opts.CurrentVersion == "0.0.0",
			CanSelfUpdate: opts.InstallUpdate != nil,
			Previous:      []Release{},
		},
	}
}

// Info returns the cached answer, refreshing it first when it is over an
// hour old. The status bar calls this on start, so the first call waits for
// GitHub (at most the client timeout).
func (s *ReleasesService) Info() VersionInfo {
	s.mu.Lock()
	fresh := s.info.CheckedAt > 0 && time.Since(time.UnixMilli(s.info.CheckedAt)) < refreshEvery
	info := s.info
	s.mu.Unlock()
	if fresh {
		return info
	}
	refreshed, _ := s.Refresh()
	return refreshed
}

// Refresh asks GitHub now (Settings → About's "Check for updates").
func (s *ReleasesService) Refresh() (VersionInfo, error) {
	s.mu.Lock()
	if s.refreshing {
		info := s.info
		s.mu.Unlock()
		return info, nil
	}
	s.refreshing = true
	s.mu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	list, _, err := fetch(ctx, s.client, s.opts)

	s.mu.Lock()
	defer s.mu.Unlock()
	s.refreshing = false
	s.info.CheckedAt = time.Now().UnixMilli()
	if err != nil {
		s.info.Error = err.Error()
		return s.info, err
	}
	s.info.Error = ""
	s.releases = list
	s.info.Latest, s.info.UpdateAvailable, s.info.Previous = summarise(s.opts.CurrentVersion, s.info.DevBuild, list)
	return s.info, nil
}

// summarise picks the newest release, whether it is newer than current, and
// up to PreviousCount releases older than current.
func summarise(current string, devBuild bool, list []Release) (*Release, bool, []Release) {
	previous := []Release{}
	if len(list) == 0 {
		return nil, false, previous
	}
	latest := list[0] // list is newest first
	for _, release := range list {
		if len(previous) == PreviousCount {
			break
		}
		if devBuild || CompareVersions(release.Version, current) < 0 {
			previous = append(previous, release)
		}
	}
	return &latest, !devBuild && CompareVersions(latest.Version, current) > 0, previous
}

// SetInstaller wires the in-place updater after the Wails app exists (the
// service is registered before it). A package-level function, not a method:
// Wails binds every exported method of a service to the page, and this one
// must stay Go-only.
func SetInstaller(s *ReleasesService, install func(ctx context.Context) error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.opts.InstallUpdate = install
	s.info.CanSelfUpdate = install != nil
}

// InstallUpdate opens the in-place updater for the newest release. It
// returns an error when this app has none (the page offers the download).
func (s *ReleasesService) InstallUpdate() error {
	s.mu.Lock()
	install := s.opts.InstallUpdate
	s.mu.Unlock()
	if install == nil {
		return errors.New("releases: this app cannot update itself; download the new version instead")
	}
	return install(context.Background())
}

// DownloadVersion saves one release's build for this platform into the
// Downloads folder and returns the file's path. The page then offers to show
// it in the file manager; installing it is up to the user.
func (s *ReleasesService) DownloadVersion(version string) (string, error) {
	s.mu.Lock()
	var release *Release
	for i := range s.releases {
		if s.releases[i].Version == version {
			release = &s.releases[i]
		}
	}
	s.mu.Unlock()
	if release == nil {
		return "", errors.New("releases: unknown version " + version + "; check for updates first")
	}
	if release.assetURL == "" {
		return "", errors.New("releases: version " + version + " has no build for this computer")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	// http.DefaultClient has no overall timeout (s.client's 20 s would cut a
	// large download short); ctx bounds it instead.
	return download(ctx, http.DefaultClient, s.opts, *release)
}

// RevealDownload shows a downloaded file in the file manager.
func (s *ReleasesService) RevealDownload(path string) error {
	if s.opts.Reveal == nil {
		return errors.New("releases: no file manager")
	}
	return s.opts.Reveal(path)
}
