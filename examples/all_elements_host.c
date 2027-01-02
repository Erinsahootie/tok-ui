/* Native host shim for examples/all-elements.tok.
 *
 * The application logic is the Tok program; this shim owns
 * only the window, through the existing Wayland host
 * (hosts/linux_wayland.c, tokui_host_run). It forwards
 * host events into the Tok exports ae_app_event and frame
 * requests into ae_app_render. No browser, no HTML.
 *
 * Tok slices cross as (ptr, len); scalar args are i64.
 */
#include <stdint.h>
#include <string.h>
#include "../hosts/tokui_host.h"

/* Tok exports (examples/all-elements.tok). */
extern long ae_app_render(long w, long h, long rgba,
                          long stride);
extern long ae_app_event(long type, long x, long y,
                         long a, long b);
extern long ae_app_resize(long w, long h);

static int ae_render(void *user, uint8_t *rgba, int w,
                     int h, int stride) {
  (void)user;
  return (int)ae_app_render(w, h, (long)(uintptr_t)rgba,
                            stride);
}

static int ae_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  if (ev->type == TOKUI_EV_RESIZE)
    return (int)ae_app_resize(ev->w, ev->h);
  long a = ev->button + ev->mods * 256L +
           (long)ev->key * 65536L;
  long b = ev->type == TOKUI_EV_SCROLL ? ev->dy
           : ev->type == TOKUI_EV_TEXT ? (long)ev->ch
                                       : 0;
  return (int)ae_app_event(ev->type, ev->x, ev->y, a, b);
}

/* Called from Tok main. Title crosses as a slice. */
long ae_host_run(const char *title, long title_len,
                 long w, long h) {
  char buf[128];
  long n = title_len < (long)sizeof buf - 1
               ? title_len
               : (long)sizeof buf - 1;
  memcpy(buf, title, (size_t)n);
  buf[n] = '\0';
  TokuiHostApp app;
  app.user = 0;
  app.render = ae_render;
  app.event = ae_event;
  return tokui_host_run(buf, (int)w, (int)h, &app);
}

long ae_host_quit(void) {
  tokui_host_quit();
  return 0;
}

long ae_host_minimize(void) {
  return tokui_host_minimize();
}

long ae_host_maximize_toggle(void) {
  return tokui_host_maximize_toggle();
}

/* Row copy for the Tok renderer: dst is a raw host
 * buffer address, src crosses as a slice. */
long ae_memcpy(long dst, const uint8_t *src, long len) {
  memcpy((void *)(uintptr_t)dst, src, (size_t)len);
  return len;
}
