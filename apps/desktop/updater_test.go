//go:build !dev

package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

func TestMatchReleaseAsset(t *testing.T) {
	assets := []github.ReleaseAsset{
		{Name: "SHA256SUMS"},
		{Name: "assets-toolbox_0.2.0_amd64.deb"},
		{Name: "assets-toolbox-linux-amd64"},
		{Name: "assets-toolbox-linux-amd64.tar.gz"},
		{Name: "assets-toolbox-windows-amd64-installer.exe"},
		{Name: "assets-toolbox-windows-amd64.exe"},
		{Name: "assets-toolbox-darwin-universal.zip"},
	}

	cases := []struct {
		name string
		req  updater.CheckRequest
		want string
	}{
		{"linux amd64", updater.CheckRequest{Platform: "linux", Arch: "amd64"}, "assets-toolbox-linux-amd64"},
		{"windows amd64", updater.CheckRequest{Platform: "windows", Arch: "amd64"}, "assets-toolbox-windows-amd64.exe"},
		{"darwin amd64", updater.CheckRequest{Platform: "darwin", Arch: "amd64"}, "assets-toolbox-darwin-universal.zip"},
		{"darwin arm64", updater.CheckRequest{Platform: "darwin", Arch: "arm64"}, "assets-toolbox-darwin-universal.zip"},
		{"unsupported arch", updater.CheckRequest{Platform: "linux", Arch: "arm64"}, ""},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			index := matchReleaseAsset(tc.req, assets)
			if tc.want == "" {
				if index != -1 {
					t.Fatalf("matched %q, want no match", assets[index].Name)
				}
				return
			}
			if index < 0 {
				t.Fatalf("no match, want %q", tc.want)
			}
			if got := assets[index].Name; got != tc.want {
				t.Fatalf("matched %q, want %q", got, tc.want)
			}
		})
	}
}
