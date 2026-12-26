package releases

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"
)

// NewClient returns an HTTP client for GitHub's releases API that keeps working
// when the API refuses. Without a token the API answers 60 requests an hour per
// IP address, and everyone behind the same router or mobile carrier shares them.
// The release feed and the download links on github.com have no such limit, so
// on a 403 or 429 the client builds the API's answer from those instead.
//
// timeout covers a whole request, download included. A server that does not
// start answering is given up on after 20 seconds whatever the timeout.
func NewClient(timeout time.Duration) *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.ResponseHeaderTimeout = 20 * time.Second
	return &http.Client{Timeout: timeout, Transport: feedFallback{transport}}
}

type feedFallback struct{ next http.RoundTripper }

func (t feedFallback) RoundTrip(request *http.Request) (*http.Response, error) {
	response, err := t.next.RoundTrip(request)
	if err != nil || request.Method != http.MethodGet || request.URL.Host != "api.github.com" ||
		(response.StatusCode != http.StatusForbidden && response.StatusCode != http.StatusTooManyRequests) {
		return response, err
	}
	repository, endpoint, ok := strings.Cut(strings.TrimPrefix(request.URL.Path, "/repos/"), "/releases")
	if !ok || (endpoint != "" && endpoint != "/latest") {
		return response, nil
	}
	list, err := t.releases(request.Context(), "https://github.com/"+repository+"/releases")
	if err != nil || len(list) == 0 {
		return response, nil // the API's own refusal says more than ours would
	}
	var answer any = list
	if endpoint == "/latest" {
		latest := newestStable(list)
		if latest == nil {
			return response, nil
		}
		answer = latest
	}
	body, err := json.Marshal(answer)
	if err != nil {
		return response, nil
	}
	response.Body.Close()
	return &http.Response{
		Status: "200 OK", StatusCode: http.StatusOK,
		Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1,
		Header:        http.Header{"Content-Type": {"application/json"}},
		Body:          io.NopCloser(bytes.NewReader(body)),
		ContentLength: int64(len(body)),
		Request:       request,
	}, nil
}

func newestStable(list []githubRelease) *githubRelease {
	var newest *githubRelease
	for i := range list {
		if !list[i].Prerelease && (newest == nil || CompareVersions(list[i].TagName, newest.TagName) > 0) {
			newest = &list[i]
		}
	}
	return newest
}

// releases reads the feed at page+".atom" (the last ten). The feed also lists
// tags that were never released, and names no files. Each release publishes
// SHA256SUMS, which settles both: no file, no release, and its lines name the
// downloads.
func (t feedFallback) releases(ctx context.Context, page string) ([]githubRelease, error) {
	body, err := t.get(ctx, page+".atom")
	if err != nil {
		return nil, err
	}
	var feed struct {
		Entries []struct {
			Title   string    `xml:"title"`
			Updated time.Time `xml:"updated"`
			Link    struct {
				Href string `xml:"href,attr"`
			} `xml:"link"`
		} `xml:"entry"`
	}
	if err := xml.Unmarshal(body, &feed); err != nil {
		return nil, err
	}
	found := make([]githubRelease, len(feed.Entries))
	failed := make([]error, len(feed.Entries))
	var wait sync.WaitGroup
	for i, entry := range feed.Entries {
		wait.Go(func() {
			tag := path.Base(entry.Link.Href)
			files := page + "/download/" + tag + "/"
			sums, err := t.get(ctx, files+"SHA256SUMS")
			if err != nil {
				if !errors.Is(err, errNotFound) {
					failed[i] = err
				}
				return
			}
			release := githubRelease{
				TagName: tag, Name: entry.Title, HTMLURL: entry.Link.Href, PublishedAt: entry.Updated,
				Prerelease: strings.Contains(tag, "-"), // as desktop-release.yml decides it
			}
			release.addAsset("SHA256SUMS", files)
			for lines := bufio.NewScanner(bytes.NewReader(sums)); lines.Scan(); {
				if fields := strings.Fields(lines.Text()); len(fields) == 2 {
					release.addAsset(strings.TrimPrefix(fields[1], "*"), files)
				}
			}
			found[i] = release
		})
	}
	wait.Wait()
	// A release we failed to read could be the newest one. Saying "up to date"
	// would be wrong, so give up instead.
	if err := errors.Join(failed...); err != nil {
		return nil, err
	}
	var out []githubRelease
	for _, release := range found {
		if release.TagName != "" {
			out = append(out, release)
		}
	}
	return out, nil
}

var errNotFound = errors.New("releases: not found")

func (t feedFallback) get(ctx context.Context, url string) ([]byte, error) {
	body, err := get(ctx, &http.Client{Transport: t.next}, url)
	if err != nil {
		return nil, err
	}
	defer body.Close()
	return io.ReadAll(io.LimitReader(body, 4<<20))
}
