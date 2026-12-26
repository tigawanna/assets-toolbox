//go:build linux && cgo && gtk3

package pinchzoom

/*
#cgo linux pkg-config: gtk+-3.0 webkit2gtk-4.1
#cgo linux LDFLAGS: -lm
#include "pinchzoom_gtk3.h"
*/
import "C"

import (
	"log/slog"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Install redirects pinches in window to its page. The native window must exist.
func Install(window application.Window, log *slog.Logger) {
	installed := application.InvokeSyncWithResult(func() bool {
		native := window.NativeWindow()
		return native != nil && C.pinchzoom_install((*C.GtkWidget)(native)) != 0
	})
	if !installed {
		log.Warn("pinch zoom not redirected; a pinch will magnify the whole page")
	}
}
