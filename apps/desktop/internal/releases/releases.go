// Package releases tells the app which version it is running, whether a newer
// one is out, and which earlier ones it could go back to. It reads GitHub
// Releases directly (no token: the repository is public) and downloads an
// earlier build into the Downloads folder for the user to install by hand.
//
// Installing updates in place is the Wails updater's job (internal/updater);
// this package only reads and downloads.
package releases

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

// PreviousCount is how many earlier releases Settings → About lists.
const PreviousCount = 5

// Release is one published build.
type Release struct {
	Version     string `json:"version"` // without the tag prefix: "0.2.5"
	Name        string `json:"name"`
	Notes       string `json:"notes"`
	PublishedAt int64  `json:"publishedAt"` // Unix ms
	PageURL     string `json:"pageUrl"`     // the release page on GitHub
	// AssetName is this platform's download ("" when the release has none).
	AssetName string `json:"assetName"`
	AssetSize int64  `json:"assetSize"`
	// Lower-case fields are unexported: Go keeps them out of JSON and out of
	// the generated TypeScript type, which is what we want for raw URLs.
	assetURL string
	sumsURL  string // the release's SHA256SUMS file, when it has one
}

// githubRelease is the part of the GitHub API's release object we read. The
// struct tags map its snake_case JSON keys onto Go field names.
type githubRelease struct {
	TagName     string        `json:"tag_name"`
	Name        string        `json:"name"`
	Body        string        `json:"body"`
	HTMLURL     string        `json:"html_url"`
	Draft       bool          `json:"draft"`
	Prerelease  bool          `json:"prerelease"`
	PublishedAt time.Time     `json:"published_at"`
	Assets      []githubAsset `json:"assets"`
}

type githubAsset struct {
	Name string `json:"name"`
	Size int64  `json:"size"` // 0 when read from the feed (see feed.go)
	URL  string `json:"browser_download_url"`
}

func (r *githubRelease) addAsset(name, base string) {
	r.Assets = append(r.Assets, githubAsset{Name: name, URL: base + name})
}

// fetch lists the repository's published releases, newest version first.
// Drafts, pre-releases and tags of other apps in the same repository (no
// TagPrefix) are left out.
func fetch(ctx context.Context, client *http.Client, opts Options) ([]Release, []githubRelease, error) {
	url := fmt.Sprintf("https://api.github.com/repos/%s/releases?per_page=40", opts.Repository)
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, nil, err
	}
	request.Header.Set("Accept", "application/vnd.github+json")
	response, err := client.Do(request)
	if err != nil {
		return nil, nil, err
	}
	// defer closes the body however this function returns.
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, nil, fmt.Errorf("releases: GitHub answered %s", response.Status)
	}
	var raw []githubRelease
	if err := json.NewDecoder(response.Body).Decode(&raw); err != nil {
		return nil, nil, err
	}
	var out []Release
	for _, r := range raw {
		if r.Draft || r.Prerelease || !strings.HasPrefix(r.TagName, opts.TagPrefix) {
			continue
		}
		release := Release{
			Version:     strings.TrimPrefix(r.TagName, opts.TagPrefix),
			Name:        r.Name,
			Notes:       r.Body,
			PublishedAt: r.PublishedAt.UnixMilli(),
			PageURL:     r.HTMLURL,
		}
		names := make([]string, len(r.Assets))
		for i, asset := range r.Assets {
			names[i] = asset.Name
			if asset.Name == "SHA256SUMS" {
				release.sumsURL = asset.URL
			}
		}
		if index := opts.MatchAsset(names); index >= 0 {
			release.AssetName = r.Assets[index].Name
			release.AssetSize = r.Assets[index].Size
			release.assetURL = r.Assets[index].URL
		}
		out = append(out, release)
	}
	// slices.SortFunc sorts in place with a comparison func: negative puts a
	// first. Comparing b with a gives newest first.
	slices.SortFunc(out, func(a, b Release) int { return CompareVersions(b.Version, a.Version) })
	return out, raw, nil
}

// CompareVersions compares two dotted versions ("0.2.10" > "0.2.9"),
// ignoring a leading "v" and any "-suffix". It returns -1, 0 or 1.
func CompareVersions(a, b string) int {
	pa, pb := versionParts(a), versionParts(b)
	for i := range max(len(pa), len(pb)) {
		var x, y int
		if i < len(pa) {
			x = pa[i]
		}
		if i < len(pb) {
			y = pb[i]
		}
		if x != y {
			if x < y {
				return -1
			}
			return 1
		}
	}
	return 0
}

func versionParts(version string) []int {
	version = strings.TrimPrefix(strings.TrimSpace(version), "v")
	version, _, _ = strings.Cut(version, "-")
	fields := strings.Split(version, ".")
	parts := make([]int, len(fields))
	for i, field := range fields {
		parts[i], _ = strconv.Atoi(field)
	}
	return parts
}

// AssetMatcher builds a MatchAsset func for the usual naming: a single binary
// "<prefix>-<os>-<arch>" (".exe" on Windows) and, on macOS, a universal .zip.
func AssetMatcher(prefix, goos, goarch string) func(names []string) int {
	exact := strings.ToLower(prefix + "-" + goos + "-" + goarch)
	return func(names []string) int {
		for i, name := range names {
			lower := strings.ToLower(name)
			if lower == exact || lower == exact+".exe" {
				return i
			}
		}
		if goos == "darwin" {
			for i, name := range names {
				lower := strings.ToLower(name)
				if strings.HasPrefix(lower, strings.ToLower(prefix)+"-darwin") && strings.HasSuffix(lower, "universal.zip") {
					return i
				}
			}
		}
		return -1
	}
}
