/* tok-ui Linux host (Wayland + wl_shm).
 *
 * Stage 2: clipboard (wl_data_device selection, UTF-8 text),
 * named cursors (wayland-cursor theme surface), integer
 * output scaling (wl_output scale + surface enter/leave,
 * wl_surface_set_buffer_scale; frame buffer and RESIZE are
 * device px, pointer events are device px, scroll stays
 * logical points per tokui_host.h), and key repeat
 * (wl_keyboard repeat_info + timerfd; only keys the keymap
 * marks repeatable, stopped on release or focus loss).
 *
 * Known limits, stated plainly: fractional scaling
 * (wp_fractional_scale_v1 + viewporter) is not implemented,
 * so a 150% output is reported at its integer wl_output
 * scale; drag-and-drop offers are ignored (selection only);
 * clipboard is text only, matching the host contract.
 * Target-device validation of all of the above is pending:
 * hosts/proof/proof-linux-wayland.sh + CHECKLISTS.md.
 *
 * Build:
 *   wayland-scanner client-header \
 *     /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
 *     xdg-shell-client-protocol.h
 *   wayland-scanner private-code \
 *     /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
 *     xdg-shell-protocol.c
 *   cc -O2 host_demo.c linux_wayland.c xdg-shell-protocol.c \
 *     tokui_lib.s -o tokui-demo \
 *     $(pkg-config --cflags --libs wayland-client \
 *       wayland-cursor xkbcommon) -lm
 * tokui_lib.s: tokc tokui_lib.tok --lib --target x86_64
 * (hosts/proof/wayland_probe.c needs no libtokui object.)
 */
#define _GNU_SOURCE
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <time.h>
#include <sys/mman.h>
#include <sys/timerfd.h>
#include <wayland-client.h>
#include <wayland-cursor.h>
#include <xkbcommon/xkbcommon.h>
#include "xdg-shell-client-protocol.h"
#include "tokui_host.h"
#include "host_v2_common.h"

static TokuiHostApp *g_app;
static struct wl_display *display;
static struct wl_compositor *compositor;
static struct wl_shm *shm;
static struct xdg_wm_base *wm_base;
static struct wl_seat *seat;
static struct wl_pointer *pointer;
static struct wl_keyboard *keyboard;
static struct wl_surface *surface;
static struct xdg_surface *xdg_surface;
static struct xdg_toplevel *xdg_toplevel;
static struct wl_buffer *shm_buffer;
static uint32_t *shm_pixels;
static size_t shm_size;
static int win_w = 720, win_h = 480; /* logical points */
static int configured, maximized, quit_flag, dirty = 1;
static struct xkb_context *xkb_ctx;
static struct xkb_keymap *xkb_keymap;
static struct xkb_state *xkb_state;
static int ptr_x, ptr_y; /* logical points */
static uint32_t last_serial; /* last input serial, for
                                clipboard set + set_cursor */

/* ---- output scale ---- */
struct Output {
  struct wl_output *output;
  uint32_t registry_id;
  int scale;
  int entered;
  int x, y;          /* geometry, logical points */
  int mode_w, mode_h; /* current mode, device px */
  int transform;
  char name[64];
  struct Output *next;
};
static struct Output *outputs;
static int cur_scale = 1;

/* dev_w: returns the device-pixel window width. */
static int dev_w(void) { return tokui_scaled_size(win_w, cur_scale); }
/* dev_h: returns the device-pixel window height. */
static int dev_h(void) { return tokui_scaled_size(win_h, cur_scale); }

/* send_event: sends one host event to the application. */
/* UI: host seam — window events and frame rendering. */
static int send_event(TokuiHostEvent *ev) {
  ev->scale = (double)cur_scale;
  int r = g_app ? g_app->event(g_app->user, ev) : 0;
  /* 1 = repaint; 2 = start window move (no repaint:
   * painting the whole window before the compositor
   * grab is what made drags catch slowly). */
  if (r == 1) dirty = 1;
  return r;
}
/* send_resize: sends a resize event with the current size and scale. */
static void send_resize(void) {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_RESIZE; ev.w = dev_w(); ev.h = dev_h();
  send_event(&ev);
  dirty = 1;
}

/* Contract v2: the entered output with the largest
 * scale is the window's output (matching update_scale);
 * NULL before any enter. */
static struct Output *current_output(void) {
  struct Output *best = NULL;
  for (struct Output *o = outputs; o; o = o->next)
    if (o->entered && (!best || o->scale > best->scale))
      best = o;
  return best;
}
/* send_fullscreen_event: sends a full-screen state change event. */
/* UI: host seam — window events and frame rendering. */
static void send_fullscreen_event(void) {
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FULLSCREEN;
  ev.fullscreen_state = tokui_host_fullscreen_state();
  ev.output_id = tokui_host_fullscreen_output();
  send_event(&ev);
}
/* send_outputs_event: sends an outputs-changed event. */
/* UI: host seam — window events and frame rendering. */
static void send_outputs_event(void) {
  if (!g_app || !configured) return;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_OUTPUTS;
  struct Output *cur = current_output();
  ev.output_id = cur ? (int)cur->registry_id : -1;
  send_event(&ev);
}

/* recreate_shm_buffer: recreates the shared-memory frame buffer at the
 * current size. */
static void recreate_shm_buffer(void) {
  int w = dev_w(), h = dev_h();
  if (shm_buffer) { wl_buffer_destroy(shm_buffer); shm_buffer = NULL; }
  if (shm_pixels) { munmap(shm_pixels, shm_size); shm_pixels = NULL; }
  shm_size = (size_t)w * 4 * (size_t)h;
  int fd = memfd_create("tokui-host-shm", MFD_CLOEXEC);
  if (fd < 0) return;
  if (ftruncate(fd, (off_t)shm_size) != 0) { close(fd); return; }
  shm_pixels = mmap(NULL, shm_size, PROT_READ | PROT_WRITE,
                    MAP_SHARED, fd, 0);
  if (shm_pixels == MAP_FAILED) { shm_pixels = NULL; close(fd); return; }
  struct wl_shm_pool *pool =
      wl_shm_create_pool(shm, fd, (int32_t)shm_size);
  shm_buffer = wl_shm_pool_create_buffer(
      pool, 0, w, h, w * 4, WL_SHM_FORMAT_ARGB8888);
  wl_shm_pool_destroy(pool);
  close(fd);
  if (surface) wl_surface_set_buffer_scale(surface, cur_scale);
}

/* present: presents the current frame to the surface. */
static void present(void) {
  int w = dev_w(), h = dev_h();
  if (!shm_pixels || !shm_buffer || !g_app) return;
  uint8_t *rgba = malloc((size_t)w * h * 4);
  if (!rgba) return;
  if (g_app->render(g_app->user, rgba, w, h, w * 4) == 0) {
    for (long i = 0; i < (long)w * h; i++) {
      uint32_t r = rgba[i * 4], g = rgba[i * 4 + 1];
      uint32_t b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
      shm_pixels[i] = (a << 24) | (r << 16) | (g << 8) | b;
    }
    wl_surface_attach(surface, shm_buffer, 0, 0);
    wl_surface_damage_buffer(surface, 0, 0, w, h);
    wl_surface_commit(surface);
    wl_display_flush(display);
  }
  free(rgba);
  dirty = 0;
}

/* ---- cursor ---- */
static struct wl_cursor_theme *cursor_theme;
static int cursor_theme_scale;
static struct wl_surface *cursor_surface;
static TokuiHostCursor cur_cursor = TOKUI_CURSOR_ARROW;
static int pointer_entered;
static uint32_t pointer_enter_serial;

/* apply_cursor: applies the current named cursor to the pointer. */
static void apply_cursor(void) {
  if (!pointer || !pointer_entered || !compositor || !shm) return;
  if (!cursor_surface)
    cursor_surface = wl_compositor_create_surface(compositor);
  if (!cursor_theme || cursor_theme_scale != cur_scale) {
    if (cursor_theme) wl_cursor_theme_destroy(cursor_theme);
    const char *theme = getenv("XCURSOR_THEME");
    int size = 24;
    const char *env_size = getenv("XCURSOR_SIZE");
    if (env_size && atoi(env_size) > 0) size = atoi(env_size);
    cursor_theme = wl_cursor_theme_load(
        theme, size * cur_scale, shm);
    cursor_theme_scale = cur_scale;
  }
  struct wl_cursor *cursor = NULL;
  if (cursor_theme) {
    for (int i = 0; ; i++) {
      const char *name = tokui_cursor_wayland_name(cur_cursor, i);
      if (!name) break;
      cursor = wl_cursor_theme_get_cursor(cursor_theme, name);
      if (cursor && cursor->image_count > 0) break;
      cursor = NULL;
    }
  }
  if (!cursor) {
    /* No theme image: hide rather than show a wrong cursor;
     * the app asked for a named cursor and none exists. */
    wl_pointer_set_cursor(pointer, pointer_enter_serial,
                          NULL, 0, 0);
    return;
  }
  struct wl_cursor_image *img = cursor->images[0];
  struct wl_buffer *buf = wl_cursor_image_get_buffer(img);
  wl_surface_set_buffer_scale(cursor_surface, cur_scale);
  wl_surface_attach(cursor_surface, buf, 0, 0);
  wl_surface_damage_buffer(cursor_surface, 0, 0,
                           (int)img->width, (int)img->height);
  wl_surface_commit(cursor_surface);
  wl_pointer_set_cursor(pointer, pointer_enter_serial,
                        cursor_surface,
                        (int)img->hotspot_x / cur_scale,
                        (int)img->hotspot_y / cur_scale);
}

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_set_cursor(TokuiHostCursor cursor) {
  cur_cursor = cursor;
  apply_cursor();
}

/* ---- clipboard (selection only, UTF-8 text) ---- */
static struct wl_data_device_manager *dd_manager;
static struct wl_data_device *data_device;
static struct wl_data_source *sel_source; /* ours, if set */
static char *sel_text;                    /* owned copy */
static long sel_len;

struct Offer {
  struct wl_data_offer *offer;
  char *best_mime; /* lowest tokui_clipboard_mime_rank */
  int best_rank;
};
static struct Offer *pending_offer; /* newest data_offer */
static struct Offer *sel_offer;     /* current selection */

/* offer_free: frees a clipboard offer and its MIME type. */
static void offer_free(struct Offer *o) {
  if (!o) return;
  if (o->offer) wl_data_offer_destroy(o->offer);
  free(o->best_mime);
  free(o);
}
/* offer_mime: wayland clipboard callback: mime notification. */
/* UI: host input event for the window. */
static void offer_mime(void *d, struct wl_data_offer *offer,
                       const char *mime) {
  struct Offer *o = d;
  (void)offer;
  int rank = tokui_clipboard_mime_rank(mime);
  if (rank >= 0 && (o->best_rank < 0 || rank < o->best_rank)) {
    free(o->best_mime);
    o->best_mime = strdup(mime);
    o->best_rank = rank;
  }
}
/* offer_source_actions: wayland clipboard callback: source actions
 * notification. */
/* UI: host input event for the window. */
static void offer_source_actions(void *d, struct wl_data_offer *o,
                                 uint32_t a) {
  (void)d; (void)o; (void)a;
}
/* offer_action: wayland clipboard callback: action notification. */
/* UI: host input event for the window. */
static void offer_action(void *d, struct wl_data_offer *o,
                         uint32_t a) {
  (void)d; (void)o; (void)a;
}
static const struct wl_data_offer_listener offer_listener = {
  .offer = offer_mime,
  .source_actions = offer_source_actions,
  .action = offer_action
};

/* source_target: wayland clipboard callback: target notification. */
/* UI: host input event for the window. */
static void source_target(void *d, struct wl_data_source *s,
                          const char *mime) {
  (void)d; (void)s; (void)mime;
}
/* source_send: wayland clipboard callback: send notification. */
/* UI: host input event for the window. */
static void source_send(void *d, struct wl_data_source *s,
                        const char *mime, int32_t fd) {
  (void)d; (void)s;
  if (tokui_clipboard_mime_rank(mime) >= 0 && sel_text) {
    long off = 0;
    while (off < sel_len) {
      ssize_t n = write(fd, sel_text + off,
                        (size_t)(sel_len - off));
      if (n <= 0) break;
      off += n;
    }
  }
  close(fd);
}
/* source_cancelled: wayland clipboard callback: cancelled
 * notification. */
/* UI: host input event for the window. */
static void source_cancelled(void *d, struct wl_data_source *s) {
  (void)d;
  if (s == sel_source) {
    sel_source = NULL;
    free(sel_text); sel_text = NULL; sel_len = 0;
  }
  wl_data_source_destroy(s);
}
/* source_dnd_drop: wayland clipboard callback: dnd drop notification. */
/* UI: host input event for the window. */
static void source_dnd_drop(void *d, struct wl_data_source *s) {
  (void)d; (void)s;
}
/* source_dnd_finished: wayland clipboard callback: dnd finished
 * notification. */
/* UI: host input event for the window. */
static void source_dnd_finished(void *d, struct wl_data_source *s) {
  (void)d; (void)s;
}
/* source_action: wayland clipboard callback: action notification. */
/* UI: host input event for the window. */
static void source_action(void *d, struct wl_data_source *s,
                          uint32_t a) {
  (void)d; (void)s; (void)a;
}
static const struct wl_data_source_listener source_listener = {
  .target = source_target,
  .send = source_send,
  .cancelled = source_cancelled,
  .dnd_drop_performed = source_dnd_drop,
  .dnd_finished = source_dnd_finished,
  .action = source_action
};

/* dd_data_offer: wayland clipboard callback: data offer notification. */
/* UI: host input event for the window. */
static void dd_data_offer(void *d, struct wl_data_device *dd,
                          struct wl_data_offer *offer) {
  (void)d; (void)dd;
  struct Offer *o = calloc(1, sizeof *o);
  if (!o) { wl_data_offer_destroy(offer); return; }
  o->offer = offer;
  o->best_rank = -1;
  wl_data_offer_add_listener(offer, &offer_listener, o);
  if (pending_offer && pending_offer != sel_offer)
    offer_free(pending_offer); /* superseded / DnD offer */
  pending_offer = o;
}
/* dd_enter: wayland clipboard callback: enter notification. */
/* UI: host input event for the window. */
static void dd_enter(void *d, struct wl_data_device *dd,
                     uint32_t s, struct wl_surface *sf,
                     wl_fixed_t x, wl_fixed_t y,
                     struct wl_data_offer *offer) {
  (void)d; (void)dd; (void)s; (void)sf; (void)x; (void)y;
  (void)offer; /* drag-and-drop not implemented */
}
/* dd_leave: wayland clipboard callback: leave notification. */
/* UI: host input event for the window. */
static void dd_leave(void *d, struct wl_data_device *dd) {
  (void)d; (void)dd;
}
/* dd_motion: wayland clipboard callback: motion notification. */
/* UI: host input event for the window. */
static void dd_motion(void *d, struct wl_data_device *dd,
                      uint32_t t, wl_fixed_t x, wl_fixed_t y) {
  (void)d; (void)dd; (void)t; (void)x; (void)y;
}
/* dd_drop: wayland clipboard callback: drop notification. */
/* UI: host input event for the window. */
static void dd_drop(void *d, struct wl_data_device *dd) {
  (void)d; (void)dd;
}
/* dd_selection: wayland clipboard callback: selection notification. */
/* UI: host input event for the window. */
static void dd_selection(void *d, struct wl_data_device *dd,
                         struct wl_data_offer *offer) {
  (void)d; (void)dd;
  if (sel_offer && sel_offer->offer != offer) {
    if (pending_offer == sel_offer) pending_offer = NULL;
    offer_free(sel_offer);
    sel_offer = NULL;
  }
  if (!offer) return; /* selection cleared / ours taken */
  if (pending_offer && pending_offer->offer == offer)
    sel_offer = pending_offer;
  else {
    /* Offer we did not track (should not happen): wrap it
     * so get() can still try the preferred MIME blind. */
    struct Offer *o = calloc(1, sizeof *o);
    if (!o) return;
    o->offer = offer;
    o->best_mime = strdup("text/plain;charset=utf-8");
    o->best_rank = 0;
    sel_offer = o;
    pending_offer = o;
  }
}
static const struct wl_data_device_listener dd_listener = {
  .data_offer = dd_data_offer,
  .enter = dd_enter,
  .leave = dd_leave,
  .motion = dd_motion,
  .drop = dd_drop,
  .selection = dd_selection
};

/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len) {
  if (!dd_manager || !data_device || !utf8 || len < 0)
    return -1;
  if (!last_serial) return -1; /* compositor needs an input
                                  serial to accept selection */
  char *copy = malloc((size_t)len + 1);
  if (!copy) return -1;
  memcpy(copy, utf8, (size_t)len);
  copy[len] = '\0';
  struct wl_data_source *src =
      wl_data_device_manager_create_data_source(dd_manager);
  if (!src) { free(copy); return -1; }
  wl_data_source_add_listener(src, &source_listener, NULL);
  wl_data_source_offer(src, "text/plain;charset=utf-8");
  wl_data_source_offer(src, "UTF8_STRING");
  wl_data_source_offer(src, "text/plain");
  /* Replace the owned copy before set_selection so a send
   * racing the old source still serves current text. The
   * old source is destroyed by the compositor via
   * cancelled when the new selection lands. */
  free(sel_text);
  sel_text = copy;
  sel_len = len;
  sel_source = src;
  wl_data_device_set_selection(data_device, src, last_serial);
  wl_display_flush(display);
  return 0;
}

/* tokui_host_clipboard_get: reads the host clipboard text into a
 * buffer. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tokui_host_clipboard_get(char *buf, long cap) {
  if (sel_source && sel_text) { /* our own selection */
    long n = sel_len < cap ? sel_len : cap;
    if (buf && n > 0) memcpy(buf, sel_text, (size_t)n);
    return sel_len;
  }
  if (!sel_offer || !sel_offer->best_mime) return -1;
  int fds[2];
  if (pipe2(fds, O_CLOEXEC) != 0) return -1;
  wl_data_offer_receive(sel_offer->offer,
                        sel_offer->best_mime, fds[1]);
  close(fds[1]);
  wl_display_flush(display);
  /* Read to EOF with a bounded wait. The owner is another
   * client writing independently; events queue meanwhile
   * and are dispatched by the main loop after we return.
   * Cap the transfer so a hostile owner cannot grow it
   * without bound (contract callers cope with -1). */
  const long limit = 16L * 1024 * 1024;
  char *data = NULL;
  long len = 0, room = 0;
  int failed = 0;
  for (;;) {
    struct pollfd pfd = { .fd = fds[0], .events = POLLIN };
    int pr = poll(&pfd, 1, 1000);
    if (pr < 0 && errno == EINTR) continue;
    if (pr == 0) { failed = 1; break; } /* owner never wrote */
    if (pr < 0) { failed = 1; break; }
    if (len == room) {
      room = room ? room * 2 : 4096;
      if (room > limit + 1) { failed = 1; break; }
      char *grown = realloc(data, (size_t)room);
      if (!grown) { failed = 1; break; }
      data = grown;
    }
    ssize_t n = read(fds[0], data + len, (size_t)(room - len));
    if (n < 0) { failed = 1; break; }
    if (n == 0) break; /* EOF */
    len += n;
    if (len > limit) { failed = 1; break; }
  }
  close(fds[0]);
  if (failed) { free(data); return -1; }
  /* Some owners NUL-terminate text/plain; the contract is
   * bytes with no NUL added, so drop one trailing NUL. */
  if (len > 0 && data[len - 1] == '\0') len--;
  long n = len < cap ? len : cap;
  if (buf && n > 0) memcpy(buf, data, (size_t)n);
  free(data);
  return len;
}

/* ---- key repeat ---- */
static int repeat_rate, repeat_delay; /* from repeat_info */
static int repeat_fd = -1;            /* timerfd */
static uint32_t repeat_keycode;       /* xkb keycode, 0 = none */

/* repeat_stop: stops key repeat. */
static void repeat_stop(void) {
  repeat_keycode = 0;
  if (repeat_fd >= 0) {
    struct itimerspec disarm = { {0, 0}, {0, 0} };
    timerfd_settime(repeat_fd, 0, &disarm, NULL);
  }
}
/* repeat_arm: arms key repeat for a keycode. */
static void repeat_arm(uint32_t keycode) {
  int interval = tokui_repeat_interval_ms(repeat_rate);
  int delay = tokui_repeat_delay_ms(repeat_rate, repeat_delay);
  if (!interval || repeat_fd < 0) { repeat_stop(); return; }
  if (xkb_keymap && !xkb_keymap_key_repeats(xkb_keymap, keycode)) {
    repeat_stop();
    return;
  }
  repeat_keycode = keycode;
  struct itimerspec ts;
  ts.it_value.tv_sec = delay / 1000;
  ts.it_value.tv_nsec = (long)(delay % 1000) * 1000000L;
  if (ts.it_value.tv_sec == 0 && ts.it_value.tv_nsec == 0)
    ts.it_value.tv_nsec = 1000000L;
  ts.it_interval.tv_sec = interval / 1000;
  ts.it_interval.tv_nsec = (long)(interval % 1000) * 1000000L;
  timerfd_settime(repeat_fd, 0, &ts, NULL);
}

/* mods_now: returns the current modifier-key mask. */
static int mods_now(void) {
  int m = 0;
  if (!xkb_state) return 0;
  if (xkb_state_mod_name_is_active(xkb_state, XKB_MOD_NAME_SHIFT,
      XKB_STATE_MODS_EFFECTIVE) > 0) m |= TOKUI_MOD_SHIFT;
  if (xkb_state_mod_name_is_active(xkb_state, XKB_MOD_NAME_CTRL,
      XKB_STATE_MODS_EFFECTIVE) > 0) m |= TOKUI_MOD_CTRL;
  if (xkb_state_mod_name_is_active(xkb_state, XKB_MOD_NAME_ALT,
      XKB_STATE_MODS_EFFECTIVE) > 0) m |= TOKUI_MOD_ALT;
  if (xkb_state_mod_name_is_active(xkb_state, XKB_MOD_NAME_LOGO,
      XKB_STATE_MODS_EFFECTIVE) > 0) m |= TOKUI_MOD_SUPER;
  return m;
}

/* One key press (real or repeat): KEY_DOWN, then TEXT for
 * printable codepoints without Ctrl/Super, as before. */
static void deliver_key_down(uint32_t keycode) {
  if (!xkb_state) return;
  xkb_keysym_t sym = xkb_state_key_get_one_sym(xkb_state, keycode);
  uint32_t utf32 = xkb_state_key_get_utf32(xkb_state, keycode);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_KEY_DOWN;
  ev.key = tokui_key_from_xkb_keysym(sym);
  ev.mods = mods_now();
  send_event(&ev);
  if (utf32 >= 32 && utf32 != 127 &&
      !(ev.mods & (TOKUI_MOD_CTRL | TOKUI_MOD_SUPER))) {
    TokuiHostEvent tev; memset(&tev, 0, sizeof tev);
    tev.type = TOKUI_EV_TEXT; tev.ch = utf32; tev.mods = ev.mods;
    send_event(&tev);
  }
}
/* repeat_fire: fires one key-repeat event. */
static void repeat_fire(void) {
  uint64_t expirations = 0;
  ssize_t n = read(repeat_fd, &expirations, sizeof expirations);
  if (n != (ssize_t)sizeof expirations || !repeat_keycode) return;
  if (expirations > 8) expirations = 8; /* stalled loop: do
                                           not burst text */
  for (uint64_t i = 0; i < expirations; i++)
    deliver_key_down(repeat_keycode);
}

/* ---- xdg-shell ---- */
static void wm_ping(void *d, struct xdg_wm_base *wm, uint32_t s) {
  (void)d; xdg_wm_base_pong(wm, s);
}
static const struct xdg_wm_base_listener wm_listener = {
  .ping = wm_ping
};

/* xs_configure: wayland callback: configure notification. */
/* UI: host input event for the window. */
static void xs_configure(void *d, struct xdg_surface *xs,
                         uint32_t serial) {
  (void)d;
  xdg_surface_ack_configure(xs, serial);
  if (!shm_buffer) recreate_shm_buffer();
  configured = 1;
  dirty = 1;
}
static const struct xdg_surface_listener xs_listener = {
  .configure = xs_configure
};

/* tl_configure: wayland callback: configure notification. */
/* UI: host input event for the window. */
static void tl_configure(void *d, struct xdg_toplevel *tl,
                         int32_t w, int32_t h,
                         struct wl_array *states) {
  (void)d; (void)tl;
  maximized = 0;
  int fullscreen = 0;
  uint32_t *st;
  wl_array_for_each(st, states) {
    if (*st == XDG_TOPLEVEL_STATE_MAXIMIZED) maximized = 1;
    if (*st == XDG_TOPLEVEL_STATE_FULLSCREEN)
      fullscreen = 1;
  }
  /* The configure state array is the compositor's
   * confirmation (or refusal / user exit): it replaces
   * any pending request state. */
  {
    struct Output *cur = current_output();
    if (tokui_v2_fs_set(
            fullscreen ? TOKUI_FS_FULLSCREEN
                       : TOKUI_FS_WINDOWED,
            fullscreen && cur ? (int)cur->registry_id
                              : -1))
      send_fullscreen_event();
  }
  if (w > 0 && h > 0 && (w != win_w || h != win_h)) {
    win_w = w; win_h = h; /* logical points */
    recreate_shm_buffer();
    send_resize();
  }
}
/* tl_close: wayland callback: close notification. */
/* UI: host input event for the window. */
static void tl_close(void *d, struct xdg_toplevel *tl) {
  (void)d; (void)tl;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_QUIT;
  send_event(&ev);
  quit_flag = 1;
}
static const struct xdg_toplevel_listener tl_listener = {
  .configure = tl_configure, .close = tl_close
};

/* Scale = max scale of outputs the surface is entered on;
 * before any enter, keep the current scale (1 at start). */
static void update_scale(void) {
  int best = 0;
  for (struct Output *o = outputs; o; o = o->next)
    if (o->entered && o->scale > best) best = o->scale;
  if (!best) return;
  best = tokui_clamp_scale(best);
  if (best == cur_scale) return;
  cur_scale = best;
  recreate_shm_buffer();
  send_resize();
  apply_cursor(); /* theme size follows scale */
}
/* surf_enter: wayland callback: enter notification. */
/* UI: host input event for the window. */
static void surf_enter(void *d, struct wl_surface *sf,
                       struct wl_output *output) {
  (void)d; (void)sf;
  for (struct Output *o = outputs; o; o = o->next)
    if (o->output == output) o->entered = 1;
  update_scale();
}
/* surf_leave: wayland callback: leave notification. */
/* UI: host input event for the window. */
static void surf_leave(void *d, struct wl_surface *sf,
                       struct wl_output *output) {
  (void)d; (void)sf;
  for (struct Output *o = outputs; o; o = o->next)
    if (o->output == output) o->entered = 0;
  update_scale();
}
static const struct wl_surface_listener surface_listener = {
  .enter = surf_enter, .leave = surf_leave
};

/* output_geometry: wayland callback: geometry notification. */
static void output_geometry(void *d, struct wl_output *o,
                            int32_t x, int32_t y, int32_t pw,
                            int32_t ph, int32_t sub,
                            const char *make, const char *model,
                            int32_t transform) {
  struct Output *out = d;
  (void)o; (void)pw; (void)ph; (void)sub;
  (void)make; (void)model;
  out->x = x; out->y = y; out->transform = transform;
}
/* output_mode: wayland callback: mode notification. */
static void output_mode(void *d, struct wl_output *o,
                        uint32_t flags, int32_t w, int32_t h,
                        int32_t refresh) {
  struct Output *out = d;
  (void)o; (void)refresh;
  if (flags & WL_OUTPUT_MODE_CURRENT) {
    out->mode_w = w; out->mode_h = h;
  }
}
/* output_done: wayland callback: done notification. */
static void output_done(void *d, struct wl_output *o) {
  (void)d; (void)o;
  update_scale();
  send_outputs_event();
}
/* output_name: wayland callback: name notification. */
static void output_name(void *d, struct wl_output *o,
                        const char *name) {
  struct Output *out = d;
  (void)o;
  if (!name) name = "";
  size_t n = strlen(name);
  if (n >= sizeof out->name) n = sizeof out->name - 1;
  memcpy(out->name, name, n);
  out->name[n] = '\0';
}
/* output_description: wayland callback: description notification. */
static void output_description(void *d,
                               struct wl_output *o,
                               const char *description) {
  (void)d; (void)o; (void)description;
}
/* output_scale: wayland callback: scale notification. */
static void output_scale(void *d, struct wl_output *o,
                         int32_t factor) {
  struct Output *out = d;
  (void)o;
  out->scale = tokui_clamp_scale((int)factor);
  update_scale();
}
static const struct wl_output_listener output_listener = {
  .geometry = output_geometry,
  .mode = output_mode,
  .done = output_done,
  .scale = output_scale,
  .name = output_name,
  .description = output_description
};

/* ---- pointer ---- */
/* Motion coalescing: a fast pointer floods motion
 * events; processing every one (hover hit-test plus
 * repaint) delays the button press behind them, so a
 * titlebar drag catches late. Keep only the latest
 * position and deliver it once per dispatch batch. */
static int motion_pending;
static void flush_motion(void) {
  if (!motion_pending) return;
  motion_pending = 0;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_MOVE;
  ev.x = ptr_x * cur_scale; ev.y = ptr_y * cur_scale;
  send_event(&ev);
}
static void ptr_enter(void *d, struct wl_pointer *p, uint32_t s,
                      struct wl_surface *sf, wl_fixed_t x,
                      wl_fixed_t y) {
  (void)d; (void)p; (void)sf;
  ptr_x = wl_fixed_to_int(x); ptr_y = wl_fixed_to_int(y);
  pointer_entered = 1;
  pointer_enter_serial = s;
  last_serial = s;
  apply_cursor();
}
/* ptr_leave: wayland callback: leave notification. */
/* UI: host input event for the window. */
static void ptr_leave(void *d, struct wl_pointer *p, uint32_t s,
                      struct wl_surface *sf) {
  (void)d; (void)p; (void)s; (void)sf;
  pointer_entered = 0;
}
/* ptr_motion: wayland callback: motion notification. */
/* UI: host input event for the window. */
static void ptr_motion(void *d, struct wl_pointer *p, uint32_t t,
                       wl_fixed_t x, wl_fixed_t y) {
  (void)d; (void)p; (void)t;
  ptr_x = wl_fixed_to_int(x); ptr_y = wl_fixed_to_int(y);
  motion_pending = 1;
}
/* ptr_button: wayland callback: button notification. */
/* UI: host input event for the window. */
static void ptr_button(void *d, struct wl_pointer *p, uint32_t s,
                       uint32_t t, uint32_t btn, uint32_t state) {
  (void)d; (void)p; (void)t;
  last_serial = s;
  int button = btn == 0x110 ? 0 : btn == 0x111 ? 1 :
               btn == 0x112 ? 2 : -1;
  if (button < 0) return;
  motion_pending = 0;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = state == WL_POINTER_BUTTON_STATE_PRESSED
                ? TOKUI_EV_POINTER_DOWN : TOKUI_EV_POINTER_UP;
  ev.button = button;
  ev.x = ptr_x * cur_scale; ev.y = ptr_y * cur_scale;
  int r = send_event(&ev);
  /* App returns 2 for a press on empty titlebar (not a
   * tab/control/app icon): start the compositor move.
   * Tabs and controls in the band get their clicks. */
  if (r == 2 && state == WL_POINTER_BUTTON_STATE_PRESSED &&
      button == 0 && ptr_y < 40 && xdg_toplevel && seat &&
      !maximized) {
    xdg_toplevel_move(xdg_toplevel, seat, s);
    /* Flush now: the grab must reach the compositor
     * before any repaint, or the window lags the
     * pointer and then jumps to catch up. */
    wl_display_flush(display);
  }
}
static double axis_acc_x, axis_acc_y;
/* ptr_axis: wayland callback: axis notification. */
/* UI: host input event for the window. */
static void ptr_axis(void *d, struct wl_pointer *p, uint32_t t,
                     uint32_t axis, wl_fixed_t val) {
  (void)d; (void)p; (void)t;
  /* Wayland axis values are continuous: a wheel notch is
   * ~10 units, trackpads send small fractions. Scale to
   * pixels (54px per notch) and accumulate the fraction
   * so small trackpad deltas are never truncated away. */
  double px = wl_fixed_to_double(val) * 5.4;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_SCROLL;
  ev.x = ptr_x * cur_scale; ev.y = ptr_y * cur_scale;
  if (axis == WL_POINTER_AXIS_VERTICAL_SCROLL) {
    axis_acc_y += px;
    ev.dy = (int)axis_acc_y;
    axis_acc_y -= ev.dy;
    if (ev.dy == 0) return;
  } else if (axis == WL_POINTER_AXIS_HORIZONTAL_SCROLL) {
    axis_acc_x += px;
    ev.dx = (int)axis_acc_x;
    axis_acc_x -= ev.dx;
    if (ev.dx == 0) return;
  } else return;
  send_event(&ev);
}
/* ptr_frame: wayland callback: frame notification. */
/* UI: host input event for the window. */
static void ptr_frame(void *d, struct wl_pointer *p) {
  (void)d; (void)p;
}
/* ptr_axis_source: wayland callback: axis source notification. */
/* UI: host input event for the window. */
static void ptr_axis_source(void *d, struct wl_pointer *p,
                            uint32_t s) { (void)d; (void)p; (void)s; }
/* ptr_axis_stop: wayland callback: axis stop notification. */
/* UI: host input event for the window. */
static void ptr_axis_stop(void *d, struct wl_pointer *p,
                          uint32_t t, uint32_t a) {
  (void)d; (void)p; (void)t; (void)a;
}
/* ptr_axis_discrete: wayland callback: axis discrete notification. */
/* UI: host input event for the window. */
static void ptr_axis_discrete(void *d, struct wl_pointer *p,
                              uint32_t a, int32_t v) {
  (void)d; (void)p; (void)a; (void)v;
}
static const struct wl_pointer_listener ptr_listener = {
  .enter = ptr_enter, .leave = ptr_leave, .motion = ptr_motion,
  .button = ptr_button, .axis = ptr_axis, .frame = ptr_frame,
  .axis_source = ptr_axis_source, .axis_stop = ptr_axis_stop,
  .axis_discrete = ptr_axis_discrete
};

/* ---- keyboard ---- */
static void kbd_keymap(void *d, struct wl_keyboard *k,
                       uint32_t fmt, int32_t fd, uint32_t size) {
  (void)d; (void)k; (void)fmt;
  char *map = mmap(NULL, size, PROT_READ, MAP_PRIVATE, fd, 0);
  if (map == MAP_FAILED) { close(fd); return; }
  if (xkb_keymap) xkb_keymap_unref(xkb_keymap);
  if (xkb_state) xkb_state_unref(xkb_state);
  xkb_keymap = xkb_keymap_new_from_string(
      xkb_ctx, map, XKB_KEYMAP_FORMAT_TEXT_V1,
      XKB_KEYMAP_COMPILE_NO_FLAGS);
  xkb_state = xkb_keymap ? xkb_state_new(xkb_keymap) : NULL;
  munmap(map, size);
  close(fd);
}
/* kbd_enter: wayland callback: enter notification. */
/* UI: host input event for the window. */
static void kbd_enter(void *d, struct wl_keyboard *k, uint32_t s,
                      struct wl_surface *sf, struct wl_array *keys) {
  (void)d; (void)k; (void)sf; (void)keys;
  last_serial = s;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS; ev.focused = 1;
  send_event(&ev);
}
/* kbd_leave: wayland callback: leave notification. */
/* UI: host input event for the window. */
static void kbd_leave(void *d, struct wl_keyboard *k, uint32_t s,
                      struct wl_surface *sf) {
  (void)d; (void)k; (void)s; (void)sf;
  repeat_stop();
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS; ev.focused = 0;
  send_event(&ev);
}
/* kbd_key: wayland callback: key notification. */
/* UI: host input event for the window. */
static void kbd_key(void *d, struct wl_keyboard *k, uint32_t s,
                    uint32_t t, uint32_t key, uint32_t state) {
  (void)d; (void)k; (void)t;
  last_serial = s;
  if (!xkb_state) return;
  xkb_keycode_t kc = key + 8;
  if (state == WL_KEYBOARD_KEY_STATE_PRESSED) {
    deliver_key_down(kc);
    repeat_arm(kc);
  } else {
    if (repeat_keycode == kc) repeat_stop();
    xkb_keysym_t sym = xkb_state_key_get_one_sym(xkb_state, kc);
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_KEY_UP;
    ev.key = tokui_key_from_xkb_keysym(sym);
    ev.mods = mods_now();
    send_event(&ev);
  }
}
/* kbd_modifiers: wayland callback: modifiers notification. */
/* UI: host input event for the window. */
static void kbd_modifiers(void *d, struct wl_keyboard *k,
                          uint32_t s, uint32_t dep, uint32_t lat,
                          uint32_t lock, uint32_t grp) {
  (void)d; (void)k; (void)s;
  if (xkb_state)
    xkb_state_update_mask(xkb_state, dep, lat, lock, 0, 0, grp);
}
/* kbd_repeat: wayland callback: repeat notification. */
/* UI: host input event for the window. */
static void kbd_repeat(void *d, struct wl_keyboard *k,
                       int32_t rate, int32_t delay) {
  (void)d; (void)k;
  repeat_rate = (int)rate;
  repeat_delay = (int)delay;
  if (rate <= 0) repeat_stop();
}
static const struct wl_keyboard_listener kbd_listener = {
  .keymap = kbd_keymap, .enter = kbd_enter, .leave = kbd_leave,
  .key = kbd_key, .modifiers = kbd_modifiers,
  .repeat_info = kbd_repeat
};

/* seat_caps: wayland callback: caps notification. */
/* UI: host input event for the window. */
static void seat_caps(void *d, struct wl_seat *s, uint32_t caps) {
  (void)d;
  seat = s;
  if ((caps & WL_SEAT_CAPABILITY_POINTER) && !pointer) {
    pointer = wl_seat_get_pointer(s);
    wl_pointer_add_listener(pointer, &ptr_listener, NULL);
  }
  if ((caps & WL_SEAT_CAPABILITY_KEYBOARD) && !keyboard) {
    keyboard = wl_seat_get_keyboard(s);
    wl_keyboard_add_listener(keyboard, &kbd_listener, NULL);
  }
  if (dd_manager && !data_device) {
    data_device =
        wl_data_device_manager_get_data_device(dd_manager, s);
    wl_data_device_add_listener(data_device, &dd_listener, NULL);
  }
}
/* seat_name: wayland callback: name notification. */
/* UI: host input event for the window. */
static void seat_name(void *d, struct wl_seat *s,
                      const char *name) {
  (void)d; (void)s; (void)name;
}
static const struct wl_seat_listener seat_listener = {
  .capabilities = seat_caps, .name = seat_name
};

/* registry_global: wayland callback: global notification. */
static void registry_global(void *d, struct wl_registry *reg,
                            uint32_t id, const char *iface,
                            uint32_t ver) {
  (void)d;
  if (strcmp(iface, wl_compositor_interface.name) == 0)
    compositor = wl_registry_bind(reg, id,
                                  &wl_compositor_interface, 4);
  else if (strcmp(iface, wl_shm_interface.name) == 0)
    shm = wl_registry_bind(reg, id, &wl_shm_interface, 1);
  else if (strcmp(iface, xdg_wm_base_interface.name) == 0) {
    wm_base = wl_registry_bind(reg, id, &xdg_wm_base_interface, 1);
    xdg_wm_base_add_listener(wm_base, &wm_listener, NULL);
  } else if (strcmp(iface, wl_seat_interface.name) == 0) {
    seat = wl_registry_bind(reg, id, &wl_seat_interface, 5);
    wl_seat_add_listener(seat, &seat_listener, NULL);
  } else if (strcmp(iface, wl_output_interface.name) == 0) {
    struct Output *out = calloc(1, sizeof *out);
    if (!out) return;
    out->scale = 1;
    out->registry_id = id;
    out->output = wl_registry_bind(
        reg, id, &wl_output_interface, ver < 4 ? ver : 4);
    wl_output_add_listener(out->output, &output_listener, out);
    out->next = outputs;
    outputs = out;
  } else if (strcmp(iface,
                    wl_data_device_manager_interface.name) == 0) {
    dd_manager = wl_registry_bind(
        reg, id, &wl_data_device_manager_interface,
        ver < 3 ? ver : 3);
    if (seat && !data_device) {
      data_device =
          wl_data_device_manager_get_data_device(dd_manager, seat);
      wl_data_device_add_listener(data_device, &dd_listener, NULL);
    }
  }
}
/* registry_remove: wayland callback: remove notification. */
static void registry_remove(void *d, struct wl_registry *reg,
                            uint32_t id) {
  (void)d; (void)reg;
  struct Output **link = &outputs;
  while (*link) {
    if ((*link)->registry_id == id) {
      struct Output *gone = *link;
      *link = gone->next;
      wl_output_destroy(gone->output);
      free(gone);
      update_scale();
      send_outputs_event();
      return;
    }
    link = &(*link)->next;
  }
}
static const struct wl_registry_listener reg_listener = {
  .global = registry_global, .global_remove = registry_remove
};

/* tokui_host_run: runs the host window and event loop for an
 * application. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  g_app = app; win_w = w; win_h = h;
  quit_flag = 0; configured = 0; dirty = 1;
  cur_scale = 1; last_serial = 0; pointer_entered = 0;
  repeat_rate = 0; repeat_delay = 0; repeat_keycode = 0;
  xkb_ctx = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  repeat_fd = timerfd_create(CLOCK_MONOTONIC,
                             TFD_NONBLOCK | TFD_CLOEXEC);
  display = wl_display_connect(NULL);
  if (!display) return 1;
  struct wl_registry *reg = wl_display_get_registry(display);
  wl_registry_add_listener(reg, &reg_listener, NULL);
  wl_display_roundtrip(display);
  wl_display_roundtrip(display); /* output scale + seat caps */
  if (!compositor || !shm || !wm_base) return 1;
  surface = wl_compositor_create_surface(compositor);
  wl_surface_add_listener(surface, &surface_listener, NULL);
  xdg_surface = xdg_wm_base_get_xdg_surface(wm_base, surface);
  xdg_surface_add_listener(xdg_surface, &xs_listener, NULL);
  xdg_toplevel = xdg_surface_get_toplevel(xdg_surface);
  xdg_toplevel_add_listener(xdg_toplevel, &tl_listener, NULL);
  xdg_toplevel_set_title(xdg_toplevel, title);
  xdg_toplevel_set_app_id(xdg_toplevel, "tok-ui.host-demo");
  wl_surface_commit(surface);
  int display_fd = wl_display_get_fd(display);
  while (!quit_flag) {
    if (configured && dirty) present();
    while (wl_display_prepare_read(display) != 0) {
      if (wl_display_dispatch_pending(display) < 0) {
        quit_flag = 1;
        break;
      }
    }
    if (quit_flag) break;
    wl_display_flush(display);
    struct pollfd pfds[2];
    pfds[0].fd = display_fd; pfds[0].events = POLLIN;
    pfds[0].revents = 0;
    pfds[1].fd = repeat_fd; pfds[1].events = POLLIN;
    pfds[1].revents = 0;
    int nfds = repeat_fd >= 0 ? 2 : 1;
    int pr = poll(pfds, nfds, -1);
    if (pr < 0 && errno == EINTR) {
      wl_display_cancel_read(display);
      continue;
    }
    if (pr < 0) {
      wl_display_cancel_read(display);
      break;
    }
    if (repeat_fd >= 0 && (pfds[1].revents & POLLIN))
      repeat_fire();
    if (pfds[0].revents & POLLIN) {
      if (wl_display_read_events(display) < 0) break;
    } else {
      wl_display_cancel_read(display);
    }
    if (wl_display_dispatch_pending(display) < 0) break;
    flush_motion();
  }
  repeat_stop();
  if (repeat_fd >= 0) close(repeat_fd);
  repeat_fd = -1;
  wl_display_disconnect(display);
  display = NULL;
  return 0;
}

/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void) { quit_flag = 1; }

/* tokui_host_minimize: minimises the host window. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_minimize(void) {
  if (!xdg_toplevel || !display)
    return TOKUI_HOST_NOT_READY;
  xdg_toplevel_set_minimized(xdg_toplevel);
  wl_display_flush(display);
  return TOKUI_HOST_OK;
}

/* tokui_host_maximize_toggle: toggles the host window between
 * maximised and restored. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_maximize_toggle(void) {
  if (!xdg_toplevel || !display)
    return TOKUI_HOST_NOT_READY;
  if (maximized)
    xdg_toplevel_unset_maximized(xdg_toplevel);
  else
    xdg_toplevel_set_maximized(xdg_toplevel);
  wl_display_flush(display);
  return TOKUI_HOST_OK;
}
/* tokui_host_window_op: performs a host window operation. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_op(int op) {
  if (op == 2 && xdg_toplevel && seat && !maximized) {
    xdg_toplevel_move(xdg_toplevel, seat, last_serial);
    if (display) wl_display_flush(display);
    return 0;
  }
  /* Focus and stacking are compositor-owned on Wayland;
   * there is no client request to raise/lower/focus
   * itself, so report unsupported honestly. */
  return -1;
}

/* ---- host contract v2 ----
 * Fullscreen via xdg_toplevel set/unset_fullscreen,
 * confirmed by the configure state array. Outputs from
 * wl_output geometry/mode/scale/name (logical bounds =
 * current mode, transform-applied, divided by the
 * integer scale; fractional scaling remains the known
 * limit above). Wayland exposes no primary output and
 * no window position: primary stays 0 and placement
 * has_position stays 0 rather than inventing either.
 * There is no native file-dialog protocol in Wayland
 * core or xdg-shell; the portal (xdg-desktop-portal
 * over D-Bus) is not implemented in this host, so the
 * dialog returns the plain unsupported code. */
int tokui_host_capabilities(void) {
  return TOKUI_HOST_CAP_FULLSCREEN |
         TOKUI_HOST_CAP_OUTPUTS |
         TOKUI_HOST_CAP_PLACEMENT;
}

/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id) {
  if (!xdg_toplevel || !display)
    return TOKUI_HOST_NOT_READY;
  struct Output *target = NULL;
  if (output_id >= 0) {
    for (struct Output *o = outputs; o; o = o->next)
      if ((int)o->registry_id == output_id) target = o;
    if (!target) return TOKUI_HOST_INVALID;
  }
  int state = tokui_host_fullscreen_state();
  if (on && state == TOKUI_FS_FULLSCREEN &&
      (output_id < 0 ||
       output_id == tokui_host_fullscreen_output()))
    return TOKUI_HOST_OK;
  if (!on && state == TOKUI_FS_WINDOWED)
    return TOKUI_HOST_OK;
  if (on)
    xdg_toplevel_set_fullscreen(
        xdg_toplevel, target ? target->output : NULL);
  else
    xdg_toplevel_unset_fullscreen(xdg_toplevel);
  wl_display_flush(display);
  int pending = tokui_host_fullscreen_pending_state(
      state, on ? 1 : 0);
  struct Output *cur = target ? target : current_output();
  if (tokui_v2_fs_set(
          pending,
          on && cur ? (int)cur->registry_id : -1))
    send_fullscreen_event();
  return TOKUI_HOST_OK;
}

/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void) {
  int n = 0;
  for (struct Output *o = outputs; o; o = o->next) n++;
  return n;
}

/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index,
                          TokuiHostOutput *out) {
  if (!out || index < 0) return TOKUI_HOST_INVALID;
  struct Output *o = outputs;
  while (o && index > 0) { o = o->next; index--; }
  if (!o) return TOKUI_HOST_INVALID;
  memset(out, 0, sizeof *out);
  out->id = (int)o->registry_id;
  out->x = o->x;
  out->y = o->y;
  int mw = o->mode_w, mh = o->mode_h;
  if (o->transform % 2 != 0) { int t = mw; mw = mh; mh = t; }
  out->w = tokui_host_logical_size(mw, o->scale * 1000);
  out->h = tokui_host_logical_size(mh, o->scale * 1000);
  out->work_x = out->x;
  out->work_y = out->y;
  out->work_w = out->w;
  out->work_h = out->h;
  out->scale = (double)o->scale;
  out->primary = 0; /* not exposed by Wayland */
  out->current = o->entered ? 1 : 0;
  memcpy(out->name, o->name, sizeof out->name);
  return TOKUI_HOST_OK;
}

/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out) {
  if (!out) return TOKUI_HOST_INVALID;
  if (!display) return TOKUI_HOST_NOT_READY;
  memset(out, 0, sizeof *out);
  out->x = 0;
  out->y = 0;
  out->has_position = 0; /* compositor owns position */
  out->w = win_w;
  out->h = win_h;
  struct Output *cur = current_output();
  out->output_id = cur ? (int)cur->registry_id : -1;
  out->scale = (double)cur_scale;
  out->fullscreen =
      tokui_host_fullscreen_state() ==
              TOKUI_FS_FULLSCREEN
          ? 1 : 0;
  return TOKUI_HOST_OK;
}

/* tokui_host_file_dialog: requests a native host file dialog. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_file_dialog(
    const TokuiHostFileDialogRequest *req,
    int *request_id_out) {
  int rc = tokui_host_dialog_validate(req);
  if (rc != TOKUI_HOST_OK) return rc;
  if (request_id_out) *request_id_out = 0;
  return TOKUI_HOST_UNSUPPORTED; /* no portal yet */
}
