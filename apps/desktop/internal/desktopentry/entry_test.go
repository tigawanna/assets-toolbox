package desktopentry

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEnsureDesktopEntryInstallsLauncherAndIcon(t *testing.T) {
	dataHome := t.TempDir()
	exe := "/home/user/.local/bin/assets-toolbox"
	icon := []byte("png-bytes")

	changed, err := ensureDesktopEntry(dataHome, exe, icon)
	if err != nil || !changed {
		t.Fatalf("first run: changed=%v err=%v", changed, err)
	}
	paths := desktopEntryPathsFor(dataHome)

	entry, err := os.ReadFile(paths.desktopFile)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(paths.desktopFile) != linuxAppID+".desktop" {
		t.Fatalf("launcher must be named after the app ID, got %s", paths.desktopFile)
	}
	for _, line := range []string{"Exec=" + exe, "Icon=" + linuxIconName, "StartupWMClass=assets-toolbox"} {
		if !strings.Contains(string(entry), "\n"+line+"\n") {
			t.Errorf("launcher missing %q:\n%s", line, entry)
		}
	}
	if got, _ := os.ReadFile(paths.iconFile); string(got) != string(icon) {
		t.Errorf("icon = %q", got)
	}

	changed, err = ensureDesktopEntry(dataHome, exe, icon)
	if err != nil || changed {
		t.Fatalf("second run should be a no-op: changed=%v err=%v", changed, err)
	}
}

func TestEnsureDesktopEntryFollowsAMovedBinary(t *testing.T) {
	dataHome := t.TempDir()
	if _, err := ensureDesktopEntry(dataHome, "/home/user/old/assets-toolbox", nil); err != nil {
		t.Fatal(err)
	}
	changed, err := ensureDesktopEntry(dataHome, "/home/user/new/assets-toolbox", nil)
	if err != nil || !changed {
		t.Fatalf("changed=%v err=%v", changed, err)
	}
	entry, _ := os.ReadFile(desktopEntryPathsFor(dataHome).desktopFile)
	if !strings.Contains(string(entry), "\nExec=/home/user/new/assets-toolbox\n") {
		t.Errorf("launcher not updated:\n%s", entry)
	}
}

func TestEnsureDesktopEntrySkipsPackagedInstalls(t *testing.T) {
	dataHome := t.TempDir()
	changed, err := ensureDesktopEntry(dataHome, "/usr/bin/assets-toolbox", []byte("png"))
	if err != nil || changed {
		t.Fatalf("changed=%v err=%v", changed, err)
	}
	if _, err := os.Stat(desktopEntryPathsFor(dataHome).desktopFile); !os.IsNotExist(err) {
		t.Errorf("packaged install must not get a user launcher (err=%v)", err)
	}
}

func TestEnsureDesktopEntryRemovesOnlyItsOwnLegacyLauncher(t *testing.T) {
	exe := "/home/user/.local/bin/assets-toolbox"
	for _, tc := range []struct {
		name       string
		legacyExec string
		wantKept   bool
	}{
		{"same binary", exe, false},
		{"other copy", "/home/user/other/assets-toolbox", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dataHome := t.TempDir()
			paths := desktopEntryPathsFor(dataHome)
			if err := os.MkdirAll(filepath.Dir(paths.legacyFile), 0o755); err != nil {
				t.Fatal(err)
			}
			legacy := "[Desktop Entry]\nExec=" + tc.legacyExec + "\nIcon=applications-graphics\n"
			if err := os.WriteFile(paths.legacyFile, []byte(legacy), 0o644); err != nil {
				t.Fatal(err)
			}
			if _, err := ensureDesktopEntry(dataHome, exe, nil); err != nil {
				t.Fatal(err)
			}
			_, err := os.Stat(paths.legacyFile)
			if kept := err == nil; kept != tc.wantKept {
				t.Errorf("legacy launcher kept=%v, want %v", kept, tc.wantKept)
			}
		})
	}
}

func TestDesktopExecArgQuotesSpecialPaths(t *testing.T) {
	if got := desktopExecArg("/home/a/bin/app"); got != "/home/a/bin/app" {
		t.Errorf("plain path quoted: %s", got)
	}
	if got := desktopExecArg("/home/a b/app"); got != `"/home/a b/app"` {
		t.Errorf("spaced path = %s", got)
	}
}
