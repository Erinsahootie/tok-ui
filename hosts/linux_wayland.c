/* tok-ui Linux host (Wayland + wl_shm). Stage 1 reference host,
 * generalised from gist-browser's wayland_shm_shim.c (proven on
 * Joel's Debian 13 KDE box): same shm present path and xkb
 * input, but speaking the tokui_host contract instead of
 * gist's Tok event codes, and without gist's tokui-window
 * control hit zones (a generic host lets the compositor/app
 * own decorations; drag/resize via xdg_toplevel on titlebar
 * band is kept as an app opt-in by painting its own titlebar).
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
 *     $(pkg-config --cflags --libs wayland-client xkbcommon) -lm
 * tokui_lib.s: tokc tokui_lib.tok --lib --target x86_64
 *
 * Stage-1 limits, honestly: clipboard returns -1 (wl_data_device
 * selection protocol not wired yet), cursor is a no-op (needs a
 * cursor theme surface), scale fixed 1.0 (wl_output scale not
 * tracked), no key repeat (compositor repeat_info ignored).
 */
#define _GNU_SOURCE
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/mman.h>
#include <wayland-client.h>
#include <xkbcommon/xkbcommon.h>
#include "xdg-shell-client-protocol.h"
#include "tokui_host.h"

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
static int win_w = 720, win_h = 480;
static int configured, maximized, quit_flag, dirty = 1;
static struct xkb_context *xkb_ctx;
static struct xkb_keymap *xkb_keymap;
static struct xkb_state *xkb_state;
static int ptr_x, ptr_y;

static void send_event(TokuiHostEvent *ev) {
  ev->scale = 1.0;
  if (g_app && g_app->event(g_app->user, ev)) dirty = 1;
}

static void recreate_shm_buffer(int w, int h) {
  if (shm_buffer) { wl_buffer_destroy(shm_buffer); shm_buffer = NULL; }
  if (shm_pixels) { munmap(shm_pixels, shm_size); shm_pixels = NULL; }
  shm_size = (size_t)w * 4 * (size_t)h;
  int fd = memfd_create("tokui-host-shm", MFD_CLOEXEC);
  if (fd < 0) return;
  if (ftruncate(fd, (off_t)shm_size) != 0) { close(fd); return; }
  shm_pixels = mmap(NULL, shm_size, PROT_READ | PROT_WRITE,
                    MAP_SHARED, fd, 0);
  struct wl_shm_pool *pool =
      wl_shm_create_pool(shm, fd, (int32_t)shm_size);
  shm_buffer = wl_shm_pool_create_buffer(
      pool, 0, w, h, w * 4, WL_SHM_FORMAT_ARGB8888);
  wl_shm_pool_destroy(pool);
  close(fd);
}

static void present(void) {
  if (!shm_pixels || !shm_buffer || !g_app) return;
  uint8_t *rgba = malloc((size_t)win_w * win_h * 4);
  if (!rgba) return;
  if (g_app->render(g_app->user, rgba, win_w, win_h, win_w * 4) == 0) {
    for (long i = 0; i < (long)win_w * win_h; i++) {
      uint32_t r = rgba[i * 4], g = rgba[i * 4 + 1];
      uint32_t b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
      shm_pixels[i] = (a << 24) | (r << 16) | (g << 8) | b;
    }
    wl_surface_attach(surface, shm_buffer, 0, 0);
    wl_surface_damage_buffer(surface, 0, 0, win_w, win_h);
    wl_surface_commit(surface);
    wl_display_flush(display);
  }
  free(rgba);
  dirty = 0;
}

static void wm_ping(void *d, struct xdg_wm_base *wm, uint32_t s) {
  (void)d; xdg_wm_base_pong(wm, s);
}
static const struct xdg_wm_base_listener wm_listener = {
  .ping = wm_ping
};

static void xs_configure(void *d, struct xdg_surface *xs,
                         uint32_t serial) {
  (void)d;
  xdg_surface_ack_configure(xs, serial);
  if (!shm_buffer) recreate_shm_buffer(win_w, win_h);
  configured = 1;
  dirty = 1;
}
static const struct xdg_surface_listener xs_listener = {
  .configure = xs_configure
};

static void tl_configure(void *d, struct xdg_toplevel *tl,
                         int32_t w, int32_t h,
                         struct wl_array *states) {
  (void)d; (void)tl;
  maximized = 0;
  uint32_t *st;
  wl_array_for_each(st, states)
    if (*st == XDG_TOPLEVEL_STATE_MAXIMIZED) maximized = 1;
  if (w > 0 && h > 0 && (w != win_w || h != win_h)) {
    win_w = w; win_h = h;
    recreate_shm_buffer(win_w, win_h);
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_RESIZE; ev.w = w; ev.h = h;
    send_event(&ev);
    dirty = 1;
  }
}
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

static void ptr_enter(void *d, struct wl_pointer *p, uint32_t s,
                      struct wl_surface *sf, wl_fixed_t x,
                      wl_fixed_t y) {
  (void)d; (void)p; (void)s; (void)sf;
  ptr_x = wl_fixed_to_int(x); ptr_y = wl_fixed_to_int(y);
}
static void ptr_leave(void *d, struct wl_pointer *p, uint32_t s,
                      struct wl_surface *sf) {
  (void)d; (void)p; (void)s; (void)sf;
}
static void ptr_motion(void *d, struct wl_pointer *p, uint32_t t,
                       wl_fixed_t x, wl_fixed_t y) {
  (void)d; (void)p; (void)t;
  ptr_x = wl_fixed_to_int(x); ptr_y = wl_fixed_to_int(y);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_POINTER_MOVE; ev.x = ptr_x; ev.y = ptr_y;
  send_event(&ev);
}
static void ptr_button(void *d, struct wl_pointer *p, uint32_t s,
                       uint32_t t, uint32_t btn, uint32_t state) {
  (void)d; (void)p; (void)t;
  int button = btn == 0x110 ? 0 : btn == 0x111 ? 1 :
               btn == 0x112 ? 2 : -1;
  if (button < 0) return;
  if (state == WL_POINTER_BUTTON_STATE_PRESSED && button == 0 &&
      ptr_y < 40 && xdg_toplevel && seat && !maximized) {
    /* App-painted titlebar band: drag. Apps that paint their
     * own controls in the band must hit-test before this --
     * stage 2 makes the band height app-configurable. */
    xdg_toplevel_move(xdg_toplevel, seat, s);
    return;
  }
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = state == WL_POINTER_BUTTON_STATE_PRESSED
                ? TOKUI_EV_POINTER_DOWN : TOKUI_EV_POINTER_UP;
  ev.button = button; ev.x = ptr_x; ev.y = ptr_y;
  send_event(&ev);
}
static void ptr_axis(void *d, struct wl_pointer *p, uint32_t t,
                     uint32_t axis, wl_fixed_t val) {
  (void)d; (void)p; (void)t;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_SCROLL; ev.x = ptr_x; ev.y = ptr_y;
  if (axis == WL_POINTER_AXIS_VERTICAL_SCROLL)
    ev.dy = wl_fixed_to_int(val);
  else if (axis == WL_POINTER_AXIS_HORIZONTAL_SCROLL)
    ev.dx = wl_fixed_to_int(val);
  else return;
  send_event(&ev);
}
static void ptr_frame(void *d, struct wl_pointer *p) {
  (void)d; (void)p;
}
static void ptr_axis_source(void *d, struct wl_pointer *p,
                            uint32_t s) { (void)d; (void)p; (void)s; }
static void ptr_axis_stop(void *d, struct wl_pointer *p,
                          uint32_t t, uint32_t a) {
  (void)d; (void)p; (void)t; (void)a;
}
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

static void kbd_keymap(void *d, struct wl_keyboard *k,
                       uint32_t fmt, int32_t fd, uint32_t size) {
  (void)d; (void)k; (void)fmt;
  char *map = mmap(NULL, size, PROT_READ, MAP_PRIVATE, fd, 0);
  if (xkb_keymap) xkb_keymap_unref(xkb_keymap);
  if (xkb_state) xkb_state_unref(xkb_state);
  xkb_keymap = xkb_keymap_new_from_string(
      xkb_ctx, map, XKB_KEYMAP_FORMAT_TEXT_V1,
      XKB_KEYMAP_COMPILE_NO_FLAGS);
  xkb_state = xkb_state_new(xkb_keymap);
  munmap(map, size);
  close(fd);
}
static void kbd_enter(void *d, struct wl_keyboard *k, uint32_t s,
                      struct wl_surface *sf, struct wl_array *keys) {
  (void)d; (void)k; (void)s; (void)sf; (void)keys;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS; ev.focused = 1;
  send_event(&ev);
}
static void kbd_leave(void *d, struct wl_keyboard *k, uint32_t s,
                      struct wl_surface *sf) {
  (void)d; (void)k; (void)s; (void)sf;
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_FOCUS; ev.focused = 0;
  send_event(&ev);
}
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
static void kbd_key(void *d, struct wl_keyboard *k, uint32_t s,
                    uint32_t t, uint32_t key, uint32_t state) {
  (void)d; (void)k; (void)s; (void)t;
  if (!xkb_state) return;
  xkb_keycode_t kc = key + 8;
  xkb_keysym_t sym = xkb_state_key_get_one_sym(xkb_state, kc);
  uint32_t utf32 = xkb_state_key_get_utf32(xkb_state, kc);
  TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
  ev.type = state == WL_KEYBOARD_KEY_STATE_PRESSED
                ? TOKUI_EV_KEY_DOWN : TOKUI_EV_KEY_UP;
  ev.key = tokui_key_from_xkb_keysym(sym);
  ev.mods = mods_now();
  send_event(&ev);
  if (state == WL_KEYBOARD_KEY_STATE_PRESSED && utf32 >= 32 &&
      utf32 != 127 && !(ev.mods & (TOKUI_MOD_CTRL | TOKUI_MOD_SUPER))) {
    TokuiHostEvent tev; memset(&tev, 0, sizeof tev);
    tev.type = TOKUI_EV_TEXT; tev.ch = utf32; tev.mods = ev.mods;
    send_event(&tev);
  }
}
static void kbd_modifiers(void *d, struct wl_keyboard *k,
                          uint32_t s, uint32_t dep, uint32_t lat,
                          uint32_t lock, uint32_t grp) {
  (void)d; (void)k; (void)s;
  if (xkb_state)
    xkb_state_update_mask(xkb_state, dep, lat, lock, 0, 0, grp);
}
static void kbd_repeat(void *d, struct wl_keyboard *k,
                       int32_t rate, int32_t delay) {
  (void)d; (void)k; (void)rate; (void)delay;
}
static const struct wl_keyboard_listener kbd_listener = {
  .keymap = kbd_keymap, .enter = kbd_enter, .leave = kbd_leave,
  .key = kbd_key, .modifiers = kbd_modifiers,
  .repeat_info = kbd_repeat
};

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
}
static void seat_name(void *d, struct wl_seat *s,
                      const char *name) {
  (void)d; (void)s; (void)name;
}
static const struct wl_seat_listener seat_listener = {
  .capabilities = seat_caps, .name = seat_name
};

static void registry_global(void *d, struct wl_registry *reg,
                            uint32_t id, const char *iface,
                            uint32_t ver) {
  (void)d; (void)ver;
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
  }
}
static void registry_remove(void *d, struct wl_registry *reg,
                            uint32_t id) {
  (void)d; (void)reg; (void)id;
}
static const struct wl_registry_listener reg_listener = {
  .global = registry_global, .global_remove = registry_remove
};

int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  g_app = app; win_w = w; win_h = h;
  quit_flag = 0; configured = 0; dirty = 1;
  xkb_ctx = xkb_context_new(XKB_CONTEXT_NO_FLAGS);
  display = wl_display_connect(NULL);
  if (!display) return 1;
  struct wl_registry *reg = wl_display_get_registry(display);
  wl_registry_add_listener(reg, &reg_listener, NULL);
  wl_display_roundtrip(display);
  if (!compositor || !shm || !wm_base) return 1;
  surface = wl_compositor_create_surface(compositor);
  xdg_surface = xdg_wm_base_get_xdg_surface(wm_base, surface);
  xdg_surface_add_listener(xdg_surface, &xs_listener, NULL);
  xdg_toplevel = xdg_surface_get_toplevel(xdg_surface);
  xdg_toplevel_add_listener(xdg_toplevel, &tl_listener, NULL);
  xdg_toplevel_set_title(xdg_toplevel, title);
  xdg_toplevel_set_app_id(xdg_toplevel, "tok-ui.host-demo");
  wl_surface_commit(surface);
  while (!configured && wl_display_dispatch(display) >= 0) {}
  while (!quit_flag) {
    if (dirty) present();
    if (wl_display_dispatch(display) < 0) break;
  }
  wl_display_disconnect(display);
  display = NULL;
  return 0;
}

void tokui_host_quit(void) { quit_flag = 1; }
void tokui_host_set_cursor(TokuiHostCursor cursor) {
  (void)cursor; /* stage 2: cursor theme surface */
}
long tokui_host_clipboard_get(char *buf, long cap) {
  (void)buf; (void)cap;
  return -1; /* stage 2: wl_data_device selection */
}
int tokui_host_clipboard_set(const char *utf8, long len) {
  (void)utf8; (void)len;
  return -1;
}
