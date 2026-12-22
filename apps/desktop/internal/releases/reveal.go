package releases

import (
	"os/exec"
	"path/filepath"
	"runtime"
)

// RevealInFileManager opens the folder holding path in the system file
// manager (Explorer selects the file itself).
func RevealInFileManager(path string) error {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		command = exec.Command("explorer.exe", "/select,", path)
	case "darwin":
		command = exec.Command("open", "-R", path)
	default:
		command = exec.Command("xdg-open", filepath.Dir(path))
	}
	return command.Start()
}
