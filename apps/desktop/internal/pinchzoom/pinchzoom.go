// Package pinchzoom hands trackpad and touchscreen pinches to the page.
//
// WebKitGTK handles a pinch itself: it magnifies the whole page and never tells
// the page about it, so a canvas cannot zoom its own content. Install replaces
// that with what Chromium does, a wheel event with ctrlKey set at the point
// between the fingers. A canvas that zooms on Ctrl+wheel then zooms on a pinch,
// and everywhere else a pinch does nothing.
//
// Only the Linux GTK3 build needs this. Install does nothing on the others.
package pinchzoom
