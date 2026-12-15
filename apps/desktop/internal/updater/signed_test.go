package updater

import (
	"context"
	"crypto"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha512"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

type fakeProvider struct{ release *updater.Release }

func (f fakeProvider) Name() string { return "fake" }
func (f fakeProvider) Check(context.Context, updater.CheckRequest) (*updater.Release, error) {
	return f.release, nil
}
func (f fakeProvider) Download(context.Context, *updater.Release, io.Writer, func(int64, int64)) error {
	return nil
}

func signedRelease(t *testing.T, sig string, status int) (*signedReleaseProvider, *updater.Release) {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/download/v1/app.sig" {
			http.NotFound(w, r)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(sig))
	}))
	t.Cleanup(server.Close)
	release := &updater.Release{
		Version:      "9.9.9",
		Metadata:     map[string]any{"github.asset.url": server.URL + "/download/v1/app"},
		Verification: &updater.Verification{DigestAlgo: "sha256", Digest: []byte{1, 2, 3}},
	}
	return newSignedReleaseProvider(fakeProvider{release: release}), release
}

func TestSignedReleaseProviderAttachesEd25519phSignature(t *testing.T) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	artifact := []byte("release bytes")
	digest := sha512.Sum512(artifact)
	signature, err := private.Sign(nil, digest[:], &ed25519.Options{Hash: crypto.SHA512})
	if err != nil {
		t.Fatal(err)
	}

	provider, _ := signedRelease(t, base64.StdEncoding.EncodeToString(signature)+"\n", http.StatusOK)
	release, err := provider.Check(context.Background(), updater.CheckRequest{})
	if err != nil {
		t.Fatal(err)
	}
	v := release.Verification
	if v.SignatureAlgo != "ed25519ph" || v.DigestAlgo != "sha512" || len(v.Digest) != 0 {
		t.Fatalf("verification = %+v; want ed25519ph with no sha256 digest", v)
	}
	// Same check the Wails updater runs on the streamed SHA-512.
	if err := ed25519.VerifyWithOptions(public, digest[:], v.Signature, &ed25519.Options{Hash: crypto.SHA512}); err != nil {
		t.Fatalf("signature does not verify: %v", err)
	}
}

func TestSignedReleaseProviderFailsClosed(t *testing.T) {
	for name, tc := range map[string]struct {
		sig    string
		status int
		want   string
	}{
		"unsigned release": {"", http.StatusNotFound, "not signed"},
		"garbage":          {"not base64!", http.StatusOK, "malformed"},
		"short signature":  {base64.StdEncoding.EncodeToString([]byte("short")), http.StatusOK, "malformed"},
	} {
		t.Run(name, func(t *testing.T) {
			provider, _ := signedRelease(t, tc.sig, tc.status)
			_, err := provider.Check(context.Background(), updater.CheckRequest{})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want %q", err, tc.want)
			}
		})
	}
}

func TestUpdaterPublicKeyParses(t *testing.T) {
	key, err := updaterPublicKey()
	if err != nil {
		t.Fatal(err)
	}
	if key != nil && len(key) != ed25519.PublicKeySize {
		t.Fatalf("key length %d", len(key))
	}
}
