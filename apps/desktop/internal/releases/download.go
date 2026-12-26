package releases

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// download saves release's asset as DownloadDir/<version>/<asset>, checking
// it against the release's SHA256SUMS when there is one. It writes to a
// temporary file and renames it at the end, so a half-finished download never
// sits under the final name.
func download(ctx context.Context, client *http.Client, opts Options, release Release) (string, error) {
	dir := filepath.Join(opts.DownloadDir, release.Version)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	destination := filepath.Join(dir, release.AssetName)
	expected, err := expectedSum(ctx, client, release)
	if err != nil {
		return "", err
	}
	part, err := os.CreateTemp(dir, release.AssetName+".*.part")
	if err != nil {
		return "", err
	}
	// Removing the temporary file after the rename fails harmlessly, so this
	// deferred call only cleans up when something below went wrong.
	defer os.Remove(part.Name())

	body, err := get(ctx, client, release.assetURL)
	if err != nil {
		part.Close()
		return "", err
	}
	defer body.Close()
	hash := sha256.New()
	// io.MultiWriter writes every chunk to the file and the hash at once, so
	// the file is read only once.
	if _, err := io.Copy(io.MultiWriter(part, hash), body); err != nil {
		part.Close()
		return "", err
	}
	if err := part.Close(); err != nil {
		return "", err
	}
	if got := hex.EncodeToString(hash.Sum(nil)); expected != "" && got != expected {
		return "", fmt.Errorf("releases: %s does not match its published checksum", release.AssetName)
	}
	// A Linux binary must be executable to run; the zip and .exe need nothing.
	if runtime.GOOS != "windows" && !strings.HasSuffix(release.AssetName, ".zip") {
		if err := os.Chmod(part.Name(), 0o755); err != nil {
			return "", err
		}
	}
	if err := os.Rename(part.Name(), destination); err != nil {
		return "", err
	}
	return destination, nil
}

// expectedSum reads the asset's line from SHA256SUMS ("" when the release
// publishes none).
func expectedSum(ctx context.Context, client *http.Client, release Release) (string, error) {
	if release.sumsURL == "" {
		return "", nil
	}
	body, err := get(ctx, client, release.sumsURL)
	if err != nil {
		return "", err
	}
	defer body.Close()
	scanner := bufio.NewScanner(io.LimitReader(body, 1<<20))
	for scanner.Scan() {
		// Lines look like "<hex>  <name>" (sha256sum's format; "*" marks
		// binary mode on some tools).
		fields := strings.Fields(scanner.Text())
		if len(fields) == 2 && strings.TrimPrefix(fields[1], "*") == release.AssetName {
			return strings.ToLower(fields[0]), nil
		}
	}
	return "", scanner.Err()
}

func get(ctx context.Context, client *http.Client, url string) (io.ReadCloser, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		response.Body.Close()
		if response.StatusCode == http.StatusNotFound {
			return nil, fmt.Errorf("%w: %s", errNotFound, url)
		}
		return nil, fmt.Errorf("releases: download answered %s", response.Status)
	}
	return response.Body, nil
}
