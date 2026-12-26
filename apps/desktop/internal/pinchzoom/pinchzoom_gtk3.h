//go:build linux && cgo && gtk3

#ifndef ASSETS_TOOLBOX_PINCHZOOM_H
#define ASSETS_TOOLBOX_PINCHZOOM_H

#include <gtk/gtk.h>

// Returns FALSE when the window has no web view or WebKit's gesture is missing.
// Safe to call again for the same window. GTK main thread only.
gboolean pinchzoom_install(GtkWidget *window);

#endif
