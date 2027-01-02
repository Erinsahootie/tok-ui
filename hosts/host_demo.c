/* tok-ui host demo: one .tui app through every platform host.
 *
 * The same binary source links against exactly one host
 * (linux_wayland.c / windows_win32.c / macos_cocoa.m /
 * android_ndk.c / ios_uikit.m) plus
 * libtokui. It compiles the embedded component at the current
 * window size, paints RGBA via tokui_rgba_rows, counts clicks
 * and typed characters, and re-renders -- proving resize,
 * pointer, key/text and repaint through the host contract.
 * Esc or window close quits; Ctrl+C copies a greeting to the
 * clipboard where the host supports it. Contract v2:
 * F11 toggles fullscreen, Ctrl+O opens the native file
 * dialog; fullscreen/output/dialog events log to stderr
 * and the label (unsupported hosts say so plainly).
 *
 * Build (Linux): see hosts/README.md.
 */
#include <stdio.h>
#include <string.h>
#ifdef __APPLE__
#include <TargetConditionals.h>
#endif
#include "tokui_host.h"
#include "../tokui.h"

typedef struct {
  int w, h;
  long clicks;
  long chars;
  char last[64];
} Demo;

/* demo_render: demo render callback: paints the demo frame. */
/* UI: host seam — window events and frame rendering. */
static int demo_render(void *user, uint8_t *rgba, int w, int h,
                       int stride) {
  Demo *d = (Demo *)user;
  char src[1024];
  int cw = w < 16 ? 16 : (w > 1920 ? 1920 : w);
  int ch = h < 16 ? 16 : (h > 1200 ? 1200 : h);
  int n = snprintf(src, sizeof src,
    "window \"tok-ui host demo\" {\n"
    "  col gap=3 pad=4 grow=1 {\n"
    "    heading \"● tok-ui everywhere\"\n"
    "    label \"same .tui, native host window\"\n"
    "    label \"clicks %ld   typed %ld   last %s\"\n"
    "    button \"Primary\" primary id=go\n"
#if defined(__APPLE__) && TARGET_OS_IOS
    "    label \"swipe up to leave - Ctrl+C copies\" dim\n"
#else
    "    label \"Esc quits - Ctrl+C copies\" dim\n"
#endif
    "  }\n"
    "}\n", d->clicks, d->chars, d->last[0] ? d->last : "-");
  if (n < 0) return 1;
  if (tokui_compile(src, n, "host_demo.tui", 13, cw, ch) != 0) {
    fprintf(stderr, "tokui compile error line %lld: %.*s\n",
            (long long)tokui_error_line(),
            (int)tokui_error_len(),
            (const char *)(uintptr_t)tokui_error_addr());
    return 1;
  }
  tokui_paint();
  for (int y = 0; y < ch; y += 64) {
    int rows = ch - y < 64 ? ch - y : 64;
    long bytes = (long)tokui_rgba_rows(y, rows);
    const uint8_t *src_rows =
        (const uint8_t *)(uintptr_t)tokui_out_addr();
    int got = (int)(bytes / (cw * 4));
    for (int r = 0; r < got; r++)
      memcpy(rgba + (size_t)(y + r) * stride,
             src_rows + (size_t)r * cw * 4, (size_t)cw * 4);
  }
  /* Letterbox area past tokui caps: surface/base #23232C. */
  for (int y = 0; y < h; y++) {
    uint8_t *row = rgba + (size_t)y * stride;
    int x0 = y < ch ? cw : 0;
    for (int x = x0; x < w; x++) {
      row[x * 4 + 0] = 0x2E; row[x * 4 + 1] = 0x2E;
      row[x * 4 + 2] = 0x2E; row[x * 4 + 3] = 0xFF;
    }
  }
  return 0;
}

/* demo_event: demo event callback: handles host events for the demo. */
/* UI: host seam — window events and frame rendering. */
static int demo_event(void *user, const TokuiHostEvent *ev) {
  Demo *d = (Demo *)user;
  switch (ev->type) {
    case TOKUI_EV_RESIZE:
      d->w = ev->w; d->h = ev->h;
      snprintf(d->last, sizeof d->last, "resize %dx%d", ev->w, ev->h);
      return 1;
    case TOKUI_EV_POINTER_DOWN:
    case TOKUI_EV_TOUCH_DOWN:
      d->clicks++;
      snprintf(d->last, sizeof d->last, "click %d,%d", ev->x, ev->y);
      tokui_host_set_cursor(TOKUI_CURSOR_POINTER);
      return 1;
    case TOKUI_EV_TEXT:
      d->chars++;
      snprintf(d->last, sizeof d->last, "typed U+%04X", ev->ch);
      return 1;
    case TOKUI_EV_KEY_DOWN:
      if (ev->key == TOKUI_KEY_ESCAPE) { tokui_host_quit(); return 0; }
      if (ev->key == TOKUI_KEY_F11) {
        int on = tokui_host_fullscreen_state() !=
                 TOKUI_FS_FULLSCREEN;
        int rc = tokui_host_fullscreen_set(on, -1);
        snprintf(d->last, sizeof d->last,
                 "fullscreen rc=%d", rc);
        fprintf(stderr, "demo fullscreen request on=%d "
                        "rc=%d caps=%d\n",
                on, rc, tokui_host_capabilities());
        return 1;
      }
      if (ev->key == TOKUI_KEY_O && (ev->mods & TOKUI_MOD_CTRL)) {
        TokuiHostFileDialogRequest req;
        memset(&req, 0, sizeof req);
        req.kind = TOKUI_DIALOG_OPEN;
        req.multiple = 1;
        req.title = "Open";
        req.filters = "Images|*.png;*.jpg|Text|*.txt|"
                      "All files|*";
        int id = 0;
        int rc = tokui_host_file_dialog(&req, &id);
        snprintf(d->last, sizeof d->last,
                 "dialog rc=%d id=%d", rc, id);
        fprintf(stderr, "demo dialog request rc=%d "
                        "id=%d\n", rc, id);
        return 1;
      }
      if (ev->key == TOKUI_KEY_C && (ev->mods & TOKUI_MOD_CTRL)) {
        const char *msg = "hello from tok-ui";
        if (tokui_host_clipboard_set(msg, (long)strlen(msg)) == 0)
          snprintf(d->last, sizeof d->last, "copied");
        else
          snprintf(d->last, sizeof d->last, "clipboard n/a");
        return 1;
      }
      snprintf(d->last, sizeof d->last, "key %d", (int)ev->key);
      return 1;
    case TOKUI_EV_FULLSCREEN:
      snprintf(d->last, sizeof d->last, "fullscreen %d",
               ev->fullscreen_state);
      fprintf(stderr, "demo fullscreen state=%d "
                      "output=%d\n",
              ev->fullscreen_state, ev->output_id);
      return 1;
    case TOKUI_EV_OUTPUTS: {
      int n = tokui_host_output_count();
      snprintf(d->last, sizeof d->last, "outputs %d", n);
      fprintf(stderr, "demo outputs=%d current=%d\n",
              n, ev->output_id);
      for (int i = 0; i < n; i++) {
        TokuiHostOutput out;
        if (tokui_host_output_get(i, &out) == 0)
          fprintf(stderr,
                  "demo output id=%d %d,%d %dx%d "
                  "scale=%.2f primary=%d current=%d "
                  "name=%s\n",
                  out.id, out.x, out.y, out.w, out.h,
                  out.scale, out.primary, out.current,
                  out.name);
      }
      TokuiHostPlacement place;
      if (tokui_host_window_placement(&place) == 0)
        fprintf(stderr,
                "demo placement %d,%d %dx%d pos=%d "
                "output=%d scale=%.2f fs=%d\n",
                place.x, place.y, place.w, place.h,
                place.has_position, place.output_id,
                place.scale, place.fullscreen);
      return 1;
    }
    case TOKUI_EV_FILE_DIALOG: {
      int n = tokui_host_file_dialog_result_count();
      snprintf(d->last, sizeof d->last, "dialog %d/%d",
               ev->dialog_result, n);
      fprintf(stderr, "demo dialog id=%d result=%d "
                      "paths=%d\n",
              ev->dialog_request_id, ev->dialog_result, n);
      for (int i = 0; i < n; i++) {
        char path[1024];
        long need = tokui_host_file_dialog_result_path(
            i, path, sizeof path - 1);
        if (need >= 0) {
          path[need < (long)sizeof path - 1
                   ? need
                   : (long)sizeof path - 1] = '\0';
          fprintf(stderr, "demo dialog path %s\n", path);
        }
      }
      return 1;
    }
    default:
      return 0;
  }
}

/* demo_main: runs the host demo application. */
static int demo_main(void) {
  /* Static, not stack: the iOS host's tokui_host_run returns
   * immediately (UIKit owns the loop), so app/user must
   * outlive this call. Harmless on blocking hosts. */
  static Demo d;
  static TokuiHostApp app;
  memset(&d, 0, sizeof d);
  d.w = 720; d.h = 480;
  tokui_init();
  app.user = &d;
  app.render = demo_render;
  app.event = demo_event;
  return tokui_host_run("tok-ui host demo", d.w, d.h, &app);
}

#ifdef __ANDROID__
/* NativeActivity entry: android_ndk.c calls this on the host
 * thread; tokui_host_run blocks until BACK/quit/destroy.
 * Title/size are advisory on Android (surface decides). */
int tokui_android_entry(void) { return demo_main(); }
#elif defined(__APPLE__) && TARGET_OS_IOS
/* UIKit entry: ios_uikit.m provides main() and calls this
 * from the app delegate; tokui_host_run registers the app
 * and returns (UIKit owns the loop). Title/size are advisory
 * on iOS (screen decides). */
int tokui_ios_entry(void) { return demo_main(); }
#else
/* main: program entry point. */
int main(void) { return demo_main(); }
#endif
