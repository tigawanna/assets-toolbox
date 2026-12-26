//go:build linux && cgo && gtk3

#include "pinchzoom_gtk3.h"

#include <math.h>
#include <webkit2/webkit2.h>

#define INSTALLED_KEY "assets-toolbox-pinchzoom"

typedef struct {
    WebKitWebView *view;
    double last_scale;
} Pinch;

static void find_web_view(GtkWidget *widget, gpointer data) {
    GtkWidget **found = data;
    if (*found != NULL) return;
    if (WEBKIT_IS_WEB_VIEW(widget)) {
        *found = widget;
    } else if (GTK_IS_CONTAINER(widget)) {
        gtk_container_forall(GTK_CONTAINER(widget), find_web_view, data);
    }
}

static void on_begin(GtkGesture *gesture, GdkEventSequence *sequence, gpointer data) {
    ((Pinch *)data)->last_scale = 1.0;
}

static void on_scale_changed(GtkGestureZoom *zoom, double scale, gpointer data) {
    Pinch *pinch = data;
    GtkGesture *gesture = GTK_GESTURE(zoom);
    gtk_gesture_set_state(gesture, GTK_EVENT_SEQUENCE_CLAIMED);

    double x, y;
    if (scale <= 0 || scale == pinch->last_scale) return;
    if (!gtk_gesture_get_bounding_box_center(gesture, &x, &y)) return;

    // Chromium's mapping: exp(-deltaY / 100) is the change in scale.
    double delta = -100.0 * log(scale / pinch->last_scale);
    pinch->last_scale = scale;
    double level = webkit_web_view_get_zoom_level(pinch->view);

    // printf would write a decimal comma in some locales.
    char xs[G_ASCII_DTOSTR_BUF_SIZE], ys[G_ASCII_DTOSTR_BUF_SIZE], ds[G_ASCII_DTOSTR_BUF_SIZE];
    g_ascii_dtostr(xs, sizeof xs, x / level);
    g_ascii_dtostr(ys, sizeof ys, y / level);
    g_ascii_dtostr(ds, sizeof ds, delta);
    char *script = g_strdup_printf(
        "((x, y, deltaY) => {"
        "  document.elementFromPoint(x, y)?.dispatchEvent(new WheelEvent('wheel', {"
        "    clientX: x, clientY: y, deltaY, ctrlKey: true,"
        "    bubbles: true, cancelable: true, composed: true, view: window,"
        "  }));"
        "})(%s, %s, %s);",
        xs, ys, ds);
    webkit_web_view_evaluate_javascript(pinch->view, script, -1, NULL, NULL, NULL, NULL, NULL);
    g_free(script);
}

static void drop_handlers(gpointer gesture, const char *signal) {
    g_signal_handlers_disconnect_matched(gesture, G_SIGNAL_MATCH_ID,
                                         g_signal_lookup(signal, GTK_TYPE_GESTURE_ZOOM),
                                         0, NULL, NULL, NULL);
}

gboolean pinchzoom_install(GtkWidget *window) {
    GtkWidget *view = NULL;
    find_web_view(window, &view);
    if (view == NULL) return FALSE;
    if (g_object_get_data(G_OBJECT(view), INSTALLED_KEY) != NULL) return TRUE;

    // WebKit keeps its gesture under this private name, and has no public
    // setting to turn page magnification off.
    gpointer gesture = g_object_get_data(G_OBJECT(view), "wk-view-zoom-gesture");
    if (gesture == NULL || !GTK_IS_GESTURE_ZOOM(gesture)) return FALSE;

    Pinch *pinch = g_new0(Pinch, 1);
    pinch->view = WEBKIT_WEB_VIEW(view);
    pinch->last_scale = 1.0;
    g_object_set_data_full(G_OBJECT(view), INSTALLED_KEY, pinch, g_free);

    drop_handlers(gesture, "begin");
    drop_handlers(gesture, "scale-changed");
    g_signal_connect(gesture, "begin", G_CALLBACK(on_begin), pinch);
    g_signal_connect(gesture, "scale-changed", G_CALLBACK(on_scale_changed), pinch);
    return TRUE;
}
