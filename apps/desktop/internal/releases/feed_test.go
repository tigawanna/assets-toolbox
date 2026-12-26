package releases

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

const testFeed = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
<entry><updated>2026-12-27T00:00:00Z</updated><link href="https://github.com/o/r/releases/tag/v0.3.0-beta.1"/><title>Beta</title></entry>
<entry><updated>2026-12-26T00:00:00Z</updated><link href="https://github.com/o/r/releases/tag/v0.2.10"/><title>App v0.2.10</title></entry>
<entry><updated>2026-12-25T00:00:00Z</updated><link href="https://github.com/o/r/releases/tag/v0.2.9-tagonly"/><title>Never released</title></entry>
<entry><updated>2026-12-24T00:00:00Z</updated><link href="https://github.com/o/r/releases/tag/v0.2.9"/><title>App v0.2.9</title></entry>
</feed>`

// fakeGitHub answers each URL with "<status> <body>"; anything else is a 404.
type fakeGitHub map[string]string

func (f fakeGitHub) RoundTrip(request *http.Request) (*http.Response, error) {
	status, body := http.StatusNotFound, ""
	if answer, ok := f[request.URL.String()]; ok {
		code, rest, _ := strings.Cut(answer, " ")
		status, body = map[string]int{"200": 200, "403": 403, "500": 500}[code], rest
	}
	return &http.Response{
		StatusCode: status, Status: http.StatusText(status), Header: http.Header{},
		Body: io.NopCloser(strings.NewReader(body)), Request: request,
	}, nil
}

func rateLimitedGitHub() fakeGitHub {
	const download = "https://github.com/o/r/releases/download/"
	return fakeGitHub{
		"https://api.github.com/repos/o/r/releases?per_page=40": "403 limited",
		"https://github.com/o/r/releases.atom":                  "200 " + testFeed,
		download + "v0.3.0-beta.1/SHA256SUMS":                   "200 aa  app-linux-amd64\n",
		download + "v0.2.10/SHA256SUMS":                         "200 aa  app-linux-amd64\nbb  app-linux-amd64.sig\n",
		download + "v0.2.9/SHA256SUMS":                          "200 cc *app-linux-amd64\n",
	}
}

func fetchFrom(github fakeGitHub) ([]Release, error) {
	list, _, err := fetch(context.Background(), &http.Client{Transport: feedFallback{github}},
		Options{Repository: "o/r", TagPrefix: "v", MatchAsset: AssetMatcher("app", "linux", "amd64")})
	return list, err
}

func TestRateLimitedCheckReadsTheFeed(t *testing.T) {
	list, err := fetchFrom(rateLimitedGitHub())
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 || list[0].Version != "0.2.10" || list[1].Version != "0.2.9" {
		t.Fatalf("releases = %+v, want 0.2.10 then 0.2.9", list)
	}
	const base = "https://github.com/o/r/releases/download/v0.2.10/"
	if list[0].assetURL != base+"app-linux-amd64" || list[0].sumsURL != base+"SHA256SUMS" {
		t.Fatalf("downloads = %q, %q", list[0].assetURL, list[0].sumsURL)
	}
	if list[0].PublishedAt == 0 || list[0].Name != "App v0.2.10" {
		t.Fatalf("details missing: %+v", list[0])
	}
}

func TestRateLimitedCheckFailsWhenAReleaseCannotBeRead(t *testing.T) {
	github := rateLimitedGitHub()
	github["https://github.com/o/r/releases/download/v0.2.10/SHA256SUMS"] = "500 "
	if list, err := fetchFrom(github); err == nil {
		t.Fatalf("got %+v, want an error instead of a list missing the newest release", list)
	}
}

func TestFeedIsOnlyUsedWhenRefused(t *testing.T) {
	list, err := fetchFrom(fakeGitHub{
		"https://api.github.com/repos/o/r/releases?per_page=40": `200 [{"tag_name":"v1.0.0"}]`,
	})
	if err != nil || len(list) != 1 || list[0].Version != "1.0.0" {
		t.Fatalf("releases = %+v, %v", list, err)
	}
}
