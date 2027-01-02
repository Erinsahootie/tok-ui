/* tok-ui Wayland host probe: interactive target-device
 * validation for hosts/linux_wayland.c without needing a
 * libtokui object. Paints a plain pattern (no text: the
 * terminal output is the evidence) and logs one plain line
 * per observation. Run via proof-linux-wayland.sh, or:
 *   cc -O2 wayland_probe.c ../linux_wayland.c \
 *     xdg-shell-protocol.c -o /tmp/wayland-probe \
 *     $(pkg-config --cflags --libs wayland-client \
 *       wayland-cursor xkbcommon) -lm
 *
 * Keys (window focused):
 *   C        copy the known string to the clipboard
 *            (then paste into another application, or run
 *            wl-paste in a terminal, and compare)
 *   V        read the clipboard back and compare with the
 *            known string (copy from another application
 *            first to validate the inbound direction)
 *   1..6     set cursor arrow/text/pointer/resize-ns/
 *            resize-ew/wait (move the pointer over the
 *            window and observe each shape)
 *   hold A   key repeat: TEXT events keep arriving while
 *            held and stop on release (count is logged)
 *   Esc / Q  quit and print the summary verdict lines
 * Resize and output-scale changes are logged as they
 * arrive (RESIZE device px + scale). A line beginning
 * "PROBE PASS" is a machine-checked result; cursor shape
 * and visual scale sharpness still need a human observer,
 * recorded in CHECKLISTS.md. This program claims nothing
 * by itself: it only reports what the host delivered.
 */
#include <stdio.h>
#include <string.h>
#include "../tokui_host.h"

static const char known[] = "tok-ui wayland clipboard proof";
static long text_events, key_downs, repeats_held;
static int holding_a;
static int copy_ok, paste_match, paste_seen, resize_seen;
static double last_scale;

/* probe_render: renders the probe. */
/* UI: host seam — window events and frame rendering. */
static int probe_render(void *user, uint8_t *rgba, int w, int h,
                        int stride) {
  (void)user;
  for (int y = 0; y < h; y++) {
    uint8_t *row = rgba + (size_t)y * stride;
    for (int x = 0; x < w; x++) {
      /* 32px checkerboard: blur at scale > 1 is visible. */
      int cell = ((x / 32) + (y / 32)) & 1;
      row[x * 4 + 0] = cell ? 0x2E : 0xE8;
      row[x * 4 + 1] = cell ? 0x2E : 0xE8;
      row[x * 4 + 2] = cell ? 0x3C : 0xF0;
      row[x * 4 + 3] = 0xFF;
    }
  }
  return 0;
}

/* probe_copy: probe: copies text to the clipboard. */
static void probe_copy(void) {
  long len = (long)strlen(known);
  if (tokui_host_clipboard_set(known, len) == 0) {
    copy_ok = 1;
    printf("PROBE PASS clipboard-set: \"%s\" offered; "
           "paste into another application to confirm\n",
           known);
  } else {
    printf("PROBE FAIL clipboard-set: host returned -1 "
           "(no data device, or no input serial yet)\n");
  }
  fflush(stdout);
}

/* probe_paste: probe: reads text from the clipboard. */
static void probe_paste(void) {
  char buf[512];
  long n = tokui_host_clipboard_get(buf, (long)sizeof buf - 1);
  if (n < 0) {
    printf("PROBE FAIL clipboard-get: host returned -1 "
           "(no text selection offered)\n");
    fflush(stdout);
    return;
  }
  long shown = n < (long)sizeof buf - 1 ? n
                                        : (long)sizeof buf - 1;
  buf[shown] = '\0';
  paste_seen = 1;
  if (n == (long)strlen(known) &&
      memcmp(buf, known, (size_t)n) == 0) {
    paste_match = 1;
    printf("PROBE PASS clipboard-get: %ld bytes, matches "
           "the known string\n", n);
  } else {
    printf("PROBE INFO clipboard-get: %ld bytes: \"%s\" "
           "(differs from the known string; expected if "
           "copied from another application)\n", n, buf);
  }
  fflush(stdout);
}

static const char *cursor_names[] = {
  "arrow", "text", "pointer", "resize-ns", "resize-ew", "wait"
};

/* probe_event: probe event callback: records host events. */
/* UI: host seam — window events and frame rendering. */
static int probe_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  switch (ev->type) {
    case TOKUI_EV_RESIZE:
      resize_seen = 1;
      last_scale = ev->scale;
      printf("PROBE INFO resize: %dx%d device px, scale %.2f\n",
             ev->w, ev->h, ev->scale);
      fflush(stdout);
      return 1;
    case TOKUI_EV_FOCUS:
      printf("PROBE INFO focus: %s\n",
             ev->focused ? "gained" : "lost");
      fflush(stdout);
      return 0;
    case TOKUI_EV_POINTER_DOWN:
      printf("PROBE INFO pointer-down: %d,%d device px "
             "button %d\n", ev->x, ev->y, ev->button);
      fflush(stdout);
      return 0;
    case TOKUI_EV_TEXT:
      text_events++;
      if (holding_a && (ev->ch == 'a' || ev->ch == 'A'))
        repeats_held++;
      return 0;
    case TOKUI_EV_KEY_DOWN:
      key_downs++;
      if (ev->key == TOKUI_KEY_A) holding_a = 1;
      if (ev->key == TOKUI_KEY_ESCAPE || ev->key == TOKUI_KEY_Q) {
        tokui_host_quit();
        return 0;
      }
      if (ev->key == TOKUI_KEY_C) probe_copy();
      else if (ev->key == TOKUI_KEY_V) probe_paste();
      else if (ev->key >= TOKUI_KEY_1 && ev->key <= TOKUI_KEY_6) {
        int idx = (int)ev->key - (int)TOKUI_KEY_1;
        tokui_host_set_cursor((TokuiHostCursor)idx);
        printf("PROBE INFO cursor: %s requested; observe "
               "the pointer shape over the window\n",
               cursor_names[idx]);
        fflush(stdout);
      }
      return 0;
    case TOKUI_EV_KEY_UP:
      if (ev->key == TOKUI_KEY_A && holding_a) {
        holding_a = 0;
        printf("PROBE %s key-repeat: %ld TEXT events while "
               "A was held (more than 1 means repeat "
               "fired; compare with hold duration)\n",
               repeats_held > 1 ? "PASS" : "INFO",
               repeats_held);
        repeats_held = 0;
        fflush(stdout);
      }
      return 0;
    default:
      return 0;
  }
}

/* main: program entry point. */
int main(void) {
  static TokuiHostApp app;
  app.user = NULL;
  app.render = probe_render;
  app.event = probe_event;
  printf("PROBE INFO wayland-probe starting; keys: C copy, "
         "V paste-read, 1-6 cursors, hold A repeat, "
         "Esc/Q quit\n");
  fflush(stdout);
  int rc = tokui_host_run("tok-ui wayland probe", 720, 480, &app);
  if (rc != 0) {
    printf("PROBE FAIL host-run: tokui_host_run returned %d "
           "(no Wayland display, or missing globals)\n", rc);
    printf("COMPLETELY FAILED!!!\n");
    return 1;
  }
  printf("PROBE INFO summary: resize-seen=%d last-scale=%.2f "
         "copy-ok=%d paste-seen=%d paste-match=%d "
         "key-downs=%ld text-events=%ld\n",
         resize_seen, last_scale, copy_ok, paste_seen,
         paste_match, key_downs, text_events);
  printf("PROBE INFO machine checks above; cursor shapes, "
         "external paste, and scale sharpness are human "
         "checklist items (CHECKLISTS.md)\n");
  fflush(stdout);
  return 0;
}
