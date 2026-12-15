package desktopentry

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/buildinfo"
)

// Linux desktop integration for the standalone binary.
//
// The dock links a running window to its launcher by app ID: on Wayland the
// .desktop file name must equal the GTK application ID, and on X11
// StartupWMClass must match the binary name. A binary downloaded straight
// from the releases page has no launcher at all, so the app writes its own on
// startup. scripts/install.sh writes the same entry, so that a fresh install
// shows up in the menu before the first launch; keep the two in step.
const (
	linuxAppID        = "com.tigawanna.assets-toolbox"
	linuxIconName     = "assets-toolbox"
	legacyDesktopName = "assets-toolbox.desktop"
)

// Paths owned by a package manager: their launcher is the package's job, and
// a user-level copy would shadow it.
var packagedPrefixes = []string{"/usr/", "/opt/", "/snap/", "/nix/", "/app/"}

type desktopEntryPaths struct {
	desktopFile string
	legacyFile  string
	iconFile    string
}

func desktopEntryPathsFor(dataHome string) desktopEntryPaths {
	applications := filepath.Join(dataHome, "applications")
	return desktopEntryPaths{
		desktopFile: filepath.Join(applications, linuxAppID+".desktop"),
		legacyFile:  filepath.Join(applications, legacyDesktopName),
		iconFile:    filepath.Join(dataHome, "icons", "hicolor", "512x512", "apps", linuxIconName+".png"),
	}
}

func isPackagedExecutable(exe string) bool {
	for _, prefix := range packagedPrefixes {
		if strings.HasPrefix(exe, prefix) {
			return true
		}
	}
	return false
}

// desktopExecArg quotes a path for a .desktop Exec key when it needs it.
func desktopExecArg(path string) string {
	if !strings.ContainsAny(path, " \t\"'\\`$;&|<>()*?#~=%") {
		return path
	}
	escaped := strings.NewReplacer(`\`, `\\\\`, `"`, `\"`, "`", "\\`", `$`, `\$`, `%`, `%%`).Replace(path)
	return `"` + escaped + `"`
}

func desktopEntryContent(exe string) string {
	return fmt.Sprintf(`[Desktop Entry]
Type=Application
Name=%s
Comment=Generate brand, social preview, Expo and store-listing assets
Exec=%s
Icon=%s
Terminal=false
Categories=Graphics;Utility;
StartupWMClass=assets-toolbox
StartupNotify=true
`, buildinfo.Name, desktopExecArg(exe), linuxIconName)
}

// writeIfChanged writes data to path unless it already holds exactly that.
func writeIfChanged(path string, data []byte, mode fs.FileMode) (bool, error) {
	if current, err := os.ReadFile(path); err == nil && bytes.Equal(current, data) {
		return false, nil
	} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return false, err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, mode); err != nil {
		return false, err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return false, err
	}
	return true, nil
}

// ensureDesktopEntry installs or refreshes the user-level launcher and icon
// for exe under dataHome (normally ~/.local/share). It reports whether
// anything on disk changed.
func ensureDesktopEntry(dataHome, exe string, icon []byte) (bool, error) {
	if dataHome == "" || exe == "" || isPackagedExecutable(exe) {
		return false, nil
	}
	paths := desktopEntryPathsFor(dataHome)
	changed := false

	if len(icon) > 0 {
		wrote, err := writeIfChanged(paths.iconFile, icon, 0o644)
		if err != nil {
			return changed, fmt.Errorf("write icon: %w", err)
		}
		changed = changed || wrote
	}

	wrote, err := writeIfChanged(paths.desktopFile, []byte(desktopEntryContent(exe)), 0o644)
	if err != nil {
		return changed, fmt.Errorf("write launcher: %w", err)
	}
	changed = changed || wrote

	// Older installers wrote the launcher under a name the dock cannot match.
	// Remove it only when it points at this binary, so a hand-made entry for
	// some other copy is left alone.
	if legacy, err := os.ReadFile(paths.legacyFile); err == nil &&
		strings.Contains(string(legacy), "\nExec="+exe+"\n") {
		if err := os.Remove(paths.legacyFile); err == nil {
			changed = true
		}
	}
	return changed, nil
}
