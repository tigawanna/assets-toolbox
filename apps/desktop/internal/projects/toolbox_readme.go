package projects

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/tigawanna/assets-toolbox/apps/desktop/internal/fsutil"
)

const toolboxReadmeName = "README.md"

// toolboxReadme explains a .assets-toolbox folder to someone who finds it in
// a repository without knowing the app. Code hosts and file browsers show it
// when the folder is opened.
const toolboxReadme = `# Assets Toolbox project

This folder holds an [Assets Toolbox](` + toolboxHomepage + `) project: the
editable source for this project's icons, social cards, app-store screenshots
and other generated assets.

To open or change these files, download Assets Toolbox from
` + toolboxHomepage + ` and use **Open project folder** on the folder that
contains this ` + "`.assets-toolbox`" + ` directory.

- The files here are written by the app. Editing them by hand can break the project.
- They are safe to commit, so everyone who clones the repository gets the same project.
`

// ensureToolboxReadme writes README.md into a folder-backed toolbox unless one
// is already there, so a hand-edited copy is never overwritten.
func ensureToolboxReadme(scope projectScope) error {
	if !scope.FolderBacked {
		return nil
	}
	path := filepath.Join(scope.Root, toolboxReadmeName)
	if _, err := os.Stat(path); err == nil {
		return nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return fsutil.AtomicWriteMode(path, []byte(toolboxReadme), projectsFileMode(scope))
}
