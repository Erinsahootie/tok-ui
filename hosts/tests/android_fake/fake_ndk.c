/* Fake NDK implementation for the sandbox harness. Models
 * just enough semantics to drive android_ndk.c for real:
 * looper = poll() over fds, input queue = pipe + event ring,
 * window = malloc'd surface with padded stride. NOT Android;
 * passing here proves host logic, not device behaviour. */
#define _GNU_SOURCE
#include <fcntl.h>
#include <poll.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <android/configuration.h>
#include <android/log.h>
#include <android/looper.h>
#include "fake_ndk.h"

int fake_finish_count;
int fake_keyboard_shown = -1;
int fake_window_format;
uint32_t fake_window_flags;
static int g_density = 320; /* xhdpi -> scale 2.0 */
void fake_set_density(int dpi) { g_density = dpi; }

int __android_log_print(int prio, const char *tag,
                        const char *fmt, ...) {
  (void)prio;
  fprintf(stderr, "[%s] ", tag);
  va_list ap; va_start(ap, fmt);
  int n = vfprintf(stderr, fmt, ap);
  va_end(ap);
  fputc('\n', stderr);
  return n;
}

/* ---- activity ---- */
void ANativeActivity_finish(ANativeActivity *a) {
  (void)a; fake_finish_count++;
}
void ANativeActivity_setWindowFormat(ANativeActivity *a, int32_t f) {
  (void)a; fake_window_format = f;
}
void ANativeActivity_setWindowFlags(ANativeActivity *a,
                                    uint32_t add,
                                    uint32_t remove) {
  (void)a;
  fake_window_flags = (fake_window_flags | add) & ~remove;
}
void ANativeActivity_showSoftInput(ANativeActivity *a, uint32_t f) {
  (void)a; (void)f; fake_keyboard_shown = 1;
}
void ANativeActivity_hideSoftInput(ANativeActivity *a, uint32_t f) {
  (void)a; (void)f; fake_keyboard_shown = 0;
}

/* ---- configuration ---- */
struct AConfiguration { int32_t density; };
AConfiguration *AConfiguration_new(void) {
  return (AConfiguration *)calloc(1, sizeof(AConfiguration));
}
void AConfiguration_delete(AConfiguration *c) { free(c); }
void AConfiguration_fromAssetManager(AConfiguration *c,
                                    struct AAssetManager *am) {
  (void)am; c->density = g_density;
}
int32_t AConfiguration_getDensity(AConfiguration *c) {
  return c->density;
}

/* ---- window ---- */
struct ANativeWindow {
  int w, h, stride, format, refs, posted;
  uint8_t *bits;
};
ANativeWindow *fake_window_new(int w, int h, int stride_extra,
                               int format) {
  ANativeWindow *win = (ANativeWindow *)calloc(1, sizeof *win);
  win->w = w; win->h = h; win->format = format;
  win->stride = w + stride_extra;
  win->refs = 1;
  int bpp = format == WINDOW_FORMAT_RGB_565 ? 2 : 4;
  win->bits = (uint8_t *)malloc((size_t)win->stride * h * bpp);
  memset(win->bits, 0xEE, (size_t)win->stride * h * bpp);
  return win;
}
const uint8_t *fake_window_bits(ANativeWindow *w) { return w->bits; }
int fake_window_stride(ANativeWindow *w) { return w->stride; }
int fake_window_posted(ANativeWindow *w) { return w->posted; }
int fake_window_refs(ANativeWindow *w) { return w->refs; }
void ANativeWindow_acquire(ANativeWindow *w) { w->refs++; }
void ANativeWindow_release(ANativeWindow *w) { w->refs--; }
int32_t ANativeWindow_getWidth(ANativeWindow *w) { return w->w; }
int32_t ANativeWindow_getHeight(ANativeWindow *w) { return w->h; }
int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *w, int32_t width,
                                         int32_t height, int32_t format) {
  (void)width; (void)height;
  /* Real surface would switch format; the fake keeps the
   * format it was created with so the 565 path is testable. */
  (void)format; (void)w;
  return 0;
}
int32_t ANativeWindow_lock(ANativeWindow *w,
                           ANativeWindow_Buffer *buf, void *dirty) {
  (void)dirty;
  buf->width = w->w; buf->height = w->h;
  buf->stride = w->stride; buf->format = w->format;
  buf->bits = w->bits;
  return 0;
}
int32_t ANativeWindow_unlockAndPost(ANativeWindow *w) {
  w->posted++;
  return 0;
}

/* ---- looper ---- */
struct ALooper {
  struct { int fd, ident; } fds[16];
  int n;
};
static __thread ALooper *g_tls_looper;
ALooper *ALooper_prepare(int opts) {
  (void)opts;
  if (!g_tls_looper)
    g_tls_looper = (ALooper *)calloc(1, sizeof(ALooper));
  return g_tls_looper;
}
int ALooper_addFd(ALooper *l, int fd, int ident, int events,
                  ALooper_callbackFunc cb, void *data) {
  (void)events; (void)cb; (void)data;
  if (l->n >= 16) return -1;
  l->fds[l->n].fd = fd; l->fds[l->n].ident = ident; l->n++;
  return 1;
}
int ALooper_removeFd(ALooper *l, int fd) {
  for (int i = 0; i < l->n; i++) {
    if (l->fds[i].fd == fd) {
      l->fds[i] = l->fds[--l->n];
      return 1;
    }
  }
  return 0;
}
int ALooper_pollOnce(int timeout_ms, int *out_fd, int *out_events,
                     void **out_data) {
  ALooper *l = g_tls_looper; /* real API: thread's looper */
  struct pollfd pfds[16];
  for (int i = 0; i < l->n; i++) {
    pfds[i].fd = l->fds[i].fd;
    pfds[i].events = POLLIN;
    pfds[i].revents = 0;
  }
  int rc = poll(pfds, (nfds_t)l->n, timeout_ms);
  if (rc <= 0) return -1;
  for (int i = 0; i < l->n; i++) {
    if (pfds[i].revents & POLLIN) {
      if (out_fd) *out_fd = pfds[i].fd;
      if (out_events) *out_events = ALOOPER_EVENT_INPUT;
      if (out_data) *out_data = NULL;
      return l->fds[i].ident;
    }
  }
  return -1;
}
void ALooper_wake(ALooper *l) { (void)l; }

/* ---- input ---- */
struct AInputEvent {
  int type, action, code, meta, count, tool, buttons;
  int ids[8];
  float xs[8], ys[8], hscroll, vscroll;
};
struct AInputQueue {
  int pipe_r, pipe_w;
  AInputEvent *events[64];
  int head, tail;
  ALooper *looper;
};
AInputQueue *fake_queue_new(void) {
  AInputQueue *q = (AInputQueue *)calloc(1, sizeof *q);
  int fds[2];
  if (pipe2(fds, O_NONBLOCK | O_CLOEXEC) != 0) return NULL;
  q->pipe_r = fds[0]; q->pipe_w = fds[1];
  return q;
}
static void push(AInputQueue *q, AInputEvent *ev) {
  q->events[q->tail++ % 64] = ev;
  char b = 1;
  ssize_t n = write(q->pipe_w, &b, 1);
  (void)n;
}
void fake_push_key(AInputQueue *q, int action, int code, int meta) {
  AInputEvent *ev = (AInputEvent *)calloc(1, sizeof *ev);
  ev->type = AINPUT_EVENT_TYPE_KEY;
  ev->action = action; ev->code = code; ev->meta = meta;
  push(q, ev);
}
void fake_push_touch(AInputQueue *q, int masked, int index, int count,
                     const int *ids, const float *xs,
                     const float *ys, int tool) {
  AInputEvent *ev = (AInputEvent *)calloc(1, sizeof *ev);
  ev->type = AINPUT_EVENT_TYPE_MOTION;
  ev->action = masked | (index << 8);
  ev->count = count; ev->tool = tool;
  for (int i = 0; i < count && i < 8; i++) {
    ev->ids[i] = ids[i]; ev->xs[i] = xs[i]; ev->ys[i] = ys[i];
  }
  push(q, ev);
}
void fake_push_scroll(AInputQueue *q, float x, float y,
                      float hscroll, float vscroll) {
  AInputEvent *ev = (AInputEvent *)calloc(1, sizeof *ev);
  ev->type = AINPUT_EVENT_TYPE_MOTION;
  ev->action = AMOTION_EVENT_ACTION_SCROLL;
  ev->count = 1; ev->tool = AMOTION_EVENT_TOOL_TYPE_MOUSE;
  ev->xs[0] = x; ev->ys[0] = y;
  ev->hscroll = hscroll; ev->vscroll = vscroll;
  push(q, ev);
}
int32_t AInputEvent_getType(const AInputEvent *ev) { return ev->type; }
int32_t AKeyEvent_getAction(const AInputEvent *ev) { return ev->action; }
int32_t AKeyEvent_getKeyCode(const AInputEvent *ev) { return ev->code; }
int32_t AKeyEvent_getMetaState(const AInputEvent *ev) { return ev->meta; }
int32_t AMotionEvent_getAction(const AInputEvent *ev) { return ev->action; }
size_t AMotionEvent_getPointerCount(const AInputEvent *ev) {
  return (size_t)ev->count;
}
int32_t AMotionEvent_getPointerId(const AInputEvent *ev, size_t i) {
  return ev->ids[i];
}
int32_t AMotionEvent_getToolType(const AInputEvent *ev, size_t i) {
  (void)i; return ev->tool;
}
float AMotionEvent_getX(const AInputEvent *ev, size_t i) {
  return ev->xs[i];
}
float AMotionEvent_getY(const AInputEvent *ev, size_t i) {
  return ev->ys[i];
}
float AMotionEvent_getAxisValue(const AInputEvent *ev, int32_t axis,
                                size_t i) {
  (void)i;
  return axis == AMOTION_EVENT_AXIS_HSCROLL ? ev->hscroll
                                            : ev->vscroll;
}
int32_t AMotionEvent_getButtonState(const AInputEvent *ev) {
  return ev->buttons;
}
int32_t AInputQueue_getEvent(AInputQueue *q, AInputEvent **out) {
  if (q->head == q->tail) return -1;
  *out = q->events[q->head++ % 64];
  char b;
  ssize_t n = read(q->pipe_r, &b, 1);
  (void)n;
  return 0;
}
int32_t AInputQueue_preDispatchEvent(AInputQueue *q, AInputEvent *ev) {
  (void)q; (void)ev; return 0;
}
void AInputQueue_finishEvent(AInputQueue *q, AInputEvent *ev,
                             int handled) {
  (void)q; (void)handled; free(ev);
}
void AInputQueue_attachLooper(AInputQueue *q, ALooper *looper,
                              int ident, ALooper_callbackFunc cb,
                              void *data) {
  q->looper = looper;
  ALooper_addFd(looper, q->pipe_r, ident, ALOOPER_EVENT_INPUT,
                cb, data);
}
void AInputQueue_detachLooper(AInputQueue *q) {
  if (q->looper) ALooper_removeFd(q->looper, q->pipe_r);
  q->looper = NULL;
}
