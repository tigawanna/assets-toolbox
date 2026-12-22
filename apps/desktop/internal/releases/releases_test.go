package releases

import "testing"

func TestCompareVersions(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"0.2.10", "0.2.9", 1},
		{"v1.0.0", "1.0.0", 0},
		{"0.2", "0.2.1", -1},
		{"1.0.0-rc1", "1.0.0", 0},
	}
	for _, c := range cases {
		if got := CompareVersions(c.a, c.b); got != c.want {
			t.Errorf("CompareVersions(%q, %q) = %d, want %d", c.a, c.b, got, c.want)
		}
	}
}

func TestSummariseListsOlderReleasesAndTheUpdate(t *testing.T) {
	var list []Release
	for _, v := range []string{"0.3.0", "0.2.5", "0.2.4", "0.2.3", "0.2.2", "0.2.1", "0.2.0", "0.1.0"} {
		list = append(list, Release{Version: v})
	}
	latest, update, previous := summarise("0.2.4", false, list)
	if latest.Version != "0.3.0" || !update {
		t.Fatalf("latest %v update %v, want 0.3.0 and an update", latest.Version, update)
	}
	if len(previous) != PreviousCount || previous[0].Version != "0.2.3" {
		t.Fatalf("previous = %v, want 5 releases from 0.2.3 down", previous)
	}
	if _, update, _ := summarise("0.3.0", false, list); update {
		t.Fatal("the newest version should not offer an update")
	}
	if _, update, _ := summarise("0.0.0", true, list); update {
		t.Fatal("a dev build should not offer an update")
	}
}

func TestAssetMatcher(t *testing.T) {
	names := []string{"SHA256SUMS", "assets-toolbox-linux-amd64", "assets-toolbox-windows-amd64.exe", "assets-toolbox-darwin-universal.zip"}
	if i := AssetMatcher("assets-toolbox", "windows", "amd64")(names); i != 2 {
		t.Fatalf("windows matched %d", i)
	}
	if i := AssetMatcher("assets-toolbox", "darwin", "arm64")(names); i != 3 {
		t.Fatalf("darwin matched %d", i)
	}
	if i := AssetMatcher("assets-toolbox", "linux", "arm64")(names); i != -1 {
		t.Fatalf("linux arm64 matched %d", i)
	}
}
