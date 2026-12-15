package updater

import (
	"context"
	_ "embed"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

// updaterPublicKeyText is the base64 Ed25519 public key release artifacts are
// signed with (see cmd/release-sign). An empty file keeps the updater in
// digest-only mode, which forks and local builds without a key rely on.
//
//go:embed updater-public-key.txt
var updaterPublicKeyText string

func updaterPublicKey() ([]byte, error) {
	text := strings.TrimSpace(updaterPublicKeyText)
	if text == "" {
		return nil, nil
	}
	key, err := base64.StdEncoding.DecodeString(text)
	if err != nil || len(key) != 32 {
		return nil, errors.New("updater-public-key.txt is not a base64 32-byte Ed25519 key")
	}
	return key, nil
}

// maxSignatureBytes bounds the .sig download; a base64 Ed25519 signature is 88 bytes.
const maxSignatureBytes = 1024

// signedReleaseProvider adds Ed25519ph signatures to the GitHub provider,
// which only knows about SHA256SUMS. Each release asset has a sibling
// "<asset>.sig" (base64 signature over the asset's SHA-512); the updater
// verifies it against the embedded public key and rejects unsigned releases.
//
// Older app versions use the plain GitHub provider; it never matches .sig
// assets, so publishing signatures does not affect them.
type signedReleaseProvider struct {
	inner  updater.Provider
	client *http.Client
}

func newSignedReleaseProvider(inner updater.Provider) *signedReleaseProvider {
	return &signedReleaseProvider{inner: inner, client: &http.Client{Timeout: 30 * time.Second}}
}

func (p *signedReleaseProvider) Name() string { return p.inner.Name() }

func (p *signedReleaseProvider) Check(ctx context.Context, req updater.CheckRequest) (*updater.Release, error) {
	release, err := p.inner.Check(ctx, req)
	if err != nil || release == nil {
		return release, err
	}
	assetURL, _ := release.Metadata["github.asset.url"].(string)
	if assetURL == "" {
		return nil, errors.New("signed updater: release has no asset URL")
	}
	signature, err := p.fetchSignature(ctx, assetURL+".sig")
	if err != nil {
		return nil, err
	}
	// Replace the SHA256SUMS digest: in ed25519ph mode the updater hashes the
	// download with SHA-512, so a SHA-256 digest would never match. The
	// signature already covers the bytes.
	release.Verification = &updater.Verification{
		DigestAlgo:    "sha512",
		SignatureAlgo: "ed25519ph",
		Signature:     signature,
	}
	return release, nil
}

func (p *signedReleaseProvider) fetchSignature(ctx context.Context, url string) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := p.client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("signed updater: fetch signature: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("signed updater: release is not signed (%s returned %d)", url, response.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, maxSignatureBytes))
	if err != nil {
		return nil, err
	}
	signature, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(body)))
	if err != nil || len(signature) != 64 {
		return nil, errors.New("signed updater: malformed signature file")
	}
	return signature, nil
}

func (p *signedReleaseProvider) Download(ctx context.Context, release *updater.Release, dst io.Writer, onProgress func(written, total int64)) error {
	return p.inner.Download(ctx, release, dst, onProgress)
}
