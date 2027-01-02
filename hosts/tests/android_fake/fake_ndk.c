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
/* fake_set_density: sets the fake display density. */
void fake_set_density(int dpi) { g_density = dpi; }

/* __android_log_print: platform test double for __android_log_print. */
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
/* ANativeActivity_setWindowFormat: platform test double for
 * ANativeActivity_setWindowFormat. */
void ANativeActivity_setWindowFormat(ANativeActivity *a, int32_t f) {
  (void)a; fake_window_format = f;
}
/* ANativeActivity_setWindowFlags: platform test double for
 * ANativeActivity_setWindowFlags. */
void ANativeActivity_setWindowFlags(ANativeActivity *a,
                                    uint32_t add,
                                    uint32_t remove) {
  (void)a;
  fake_window_flags = (fake_window_flags | add) & ~remove;
}
/* ANativeActivity_showSoftInput: platform test double for
 * ANativeActivity_showSoftInput. */
void ANativeActivity_showSoftInput(ANativeActivity *a, uint32_t f) {
  (void)a; (void)f; fake_keyboard_shown = 1;
}
/* ANativeActivity_hideSoftInput: platform test double for
 * ANativeActivity_hideSoftInput. */
void ANativeActivity_hideSoftInput(ANativeActivity *a, uint32_t f) {
  (void)a; (void)f; fake_keyboard_shown = 0;
}

/* ---- configuration ---- */
struct AConfiguration { int32_t density; };
/* AConfiguration_new: platform test double for AConfiguration_new. */
AConfiguration *AConfiguration_new(void) {
  return (AConfiguration *)calloc(1, sizeof(AConfiguration));
}
/* AConfiguration_delete: platform test double for
 * AConfiguration_delete. */
void AConfiguration_delete(AConfiguration *c) { free(c); }
/* AConfiguration_fromAssetManager: platform test double for
 * AConfiguration_fromAssetManager. */
void AConfiguration_fromAssetManager(AConfiguration *c,
                                    struct AAssetManager *am) {
  (void)am; c->density = g_density;
}
/* AConfiguration_getDensity: platform test double for
 * AConfiguration_getDensity. */
int32_t AConfiguration_getDensity(AConfiguration *c) {
  return c->density;
}

/* ---- window ---- */
struct ANativeWindow {
  int w, h, stride, format, refs, posted;
  uint8_t *bits;
};
/* fake_window_new: platform test double for fake_window_new. */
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
/* fake_window_bits: platform test double for fake_window_bits. */
const uint8_t *fake_window_bits(ANativeWindow *w) { return w->bits; }
/* fake_window_stride: platform test double for fake_window_stride. */
int fake_window_stride(ANativeWindow *w) { return w->stride; }
/* fake_window_posted: platform test double for fake_window_posted. */
int fake_window_posted(ANativeWindow *w) { return w->posted; }
/* fake_window_refs: platform test double for fake_window_refs. */
int fake_window_refs(ANativeWindow *w) { return w->refs; }
/* ANativeWindow_acquire: platform test double for
 * ANativeWindow_acquire. */
void ANativeWindow_acquire(ANativeWindow *w) { w->refs++; }
/* ANativeWindow_release: platform test double for
 * ANativeWindow_release. */
void ANativeWindow_release(ANativeWindow *w) { w->refs--; }
/* ANativeWindow_getWidth: platform test double for
 * ANativeWindow_getWidth. */
int32_t ANativeWindow_getWidth(ANativeWindow *w) { return w->w; }
/* ANativeWindow_getHeight: platform test double for
 * ANativeWindow_getHeight. */
int32_t ANativeWindow_getHeight(ANativeWindow *w) { return w->h; }
/* ANativeWindow_setBuffersGeometry: platform test double for
 * ANativeWindow_setBuffersGeometry. */
int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *w, int32_t width,
                                         int32_t height, int32_t format) {
  (void)width; (void)height;
  /* Real surface would switch format; the fake keeps the
   * format it was created with so the 565 path is testable. */
  (void)format; (void)w;
  return 0;
}
/* ANativeWindow_lock: platform test double for ANativeWindow_lock. */
int32_t ANativeWindow_lock(ANativeWindow *w,
                           ANativeWindow_Buffer *buf, void *dirty) {
  (void)dirty;
  buf->width = w->w; buf->height = w->h;
  buf->stride = w->stride; buf->format = w->format;
  buf->bits = w->bits;
  return 0;
}
/* ANativeWindow_unlockAndPost: platform test double for
 * ANativeWindow_unlockAndPost. */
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
/* ALooper_prepare: platform test double for ALooper_prepare. */
ALooper *ALooper_prepare(int opts) {
  (void)opts;
  if (!g_tls_looper)
    g_tls_looper = (ALooper *)calloc(1, sizeof(ALooper));
  return g_tls_looper;
}
/* ALooper_addFd: platform test double for ALooper_addFd. */
int ALooper_addFd(ALooper *l, int fd, int ident, int events,
                  ALooper_callbackFunc cb, void *data) {
  (void)events; (void)cb; (void)data;
  if (l->n >= 16) return -1;
  l->fds[l->n].fd = fd; l->fds[l->n].ident = ident; l->n++;
  return 1;
}
/* ALooper_removeFd: platform test double for ALooper_removeFd. */
int ALooper_removeFd(ALooper *l, int fd) {
  for (int i = 0; i < l->n; i++) {
    if (l->fds[i].fd == fd) {
      l->fds[i] = l->fds[--l->n];
      return 1;
    }
  }
  return 0;
}
/* ALooper_pollOnce: platform test double for ALooper_pollOnce. */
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
/* ALooper_wake: platform test double for ALooper_wake. */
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
/* fake_queue_new: platform test double for fake_queue_new. */
AInputQueue *fake_queue_new(void) {
  AInputQueue *q = (AInputQueue *)calloc(1, sizeof *q);
  int fds[2];
  if (pipe2(fds, O_NONBLOCK | O_CLOEXEC) != 0) return NULL;
  q->pipe_r = fds[0]; q->pipe_w = fds[1];
  return q;
}
/* push: pushes an event onto the fake input queue. */
static void push(AInputQueue *q, AInputEvent *ev) {
  q->events[q->tail++ % 64] = ev;
  char b = 1;
  ssize_t n = write(q->pipe_w, &b, 1);
  (void)n;
}
/* fake_push_key: platform test double for fake_push_key. */
void fake_push_key(AInputQueue *q, int action, int code, int meta) {
  AInputEvent *ev = (AInputEvent *)calloc(1, sizeof *ev);
  ev->type = AINPUT_EVENT_TYPE_KEY;
  ev->action = action; ev->code = code; ev->meta = meta;
  push(q, ev);
}
/* fake_push_touch: platform test double for fake_push_touch. */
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
/* fake_push_scroll: platform test double for fake_push_scroll. */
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
/* AInputEvent_getType: platform test double for AInputEvent_getType. */
int32_t AInputEvent_getType(const AInputEvent *ev) { return ev->type; }
/* AKeyEvent_getAction: platform test double for AKeyEvent_getAction. */
int32_t AKeyEvent_getAction(const AInputEvent *ev) { return ev->action; }
/* AKeyEvent_getKeyCode: platform test double for AKeyEvent_getKeyCode. */
int32_t AKeyEvent_getKeyCode(const AInputEvent *ev) { return ev->code; }
/* AKeyEvent_getMetaState: platform test double for
 * AKeyEvent_getMetaState. */
int32_t AKeyEvent_getMetaState(const AInputEvent *ev) { return ev->meta; }
/* AMotionEvent_getAction: platform test double for
 * AMotionEvent_getAction. */
int32_t AMotionEvent_getAction(const AInputEvent *ev) { return ev->action; }
/* AMotionEvent_getPointerCount: platform test double for
 * AMotionEvent_getPointerCount. */
size_t AMotionEvent_getPointerCount(const AInputEvent *ev) {
  return (size_t)ev->count;
}
/* AMotionEvent_getPointerId: platform test double for
 * AMotionEvent_getPointerId. */
int32_t AMotionEvent_getPointerId(const AInputEvent *ev, size_t i) {
  return ev->ids[i];
}
/* AMotionEvent_getToolType: platform test double for
 * AMotionEvent_getToolType. */
int32_t AMotionEvent_getToolType(const AInputEvent *ev, size_t i) {
  (void)i; return ev->tool;
}
/* AMotionEvent_getX: platform test double for AMotionEvent_getX. */
float AMotionEvent_getX(const AInputEvent *ev, size_t i) {
  return ev->xs[i];
}
/* AMotionEvent_getY: platform test double for AMotionEvent_getY. */
float AMotionEvent_getY(const AInputEvent *ev, size_t i) {
  return ev->ys[i];
}
/* AMotionEvent_getAxisValue: platform test double for
 * AMotionEvent_getAxisValue. */
float AMotionEvent_getAxisValue(const AInputEvent *ev, int32_t axis,
                                size_t i) {
  (void)i;
  return axis == AMOTION_EVENT_AXIS_HSCROLL ? ev->hscroll
                                            : ev->vscroll;
}
/* AMotionEvent_getButtonState: platform test double for
 * AMotionEvent_getButtonState. */
int32_t AMotionEvent_getButtonState(const AInputEvent *ev) {
  return ev->buttons;
}
/* AInputQueue_getEvent: platform test double for AInputQueue_getEvent. */
int32_t AInputQueue_getEvent(AInputQueue *q, AInputEvent **out) {
  if (q->head == q->tail) return -1;
  *out = q->events[q->head++ % 64];
  char b;
  ssize_t n = read(q->pipe_r, &b, 1);
  (void)n;
  return 0;
}
/* AInputQueue_preDispatchEvent: platform test double for
 * AInputQueue_preDispatchEvent. */
int32_t AInputQueue_preDispatchEvent(AInputQueue *q, AInputEvent *ev) {
  (void)q; (void)ev; return 0;
}
/* AInputQueue_finishEvent: platform test double for
 * AInputQueue_finishEvent. */
void AInputQueue_finishEvent(AInputQueue *q, AInputEvent *ev,
                             int handled) {
  (void)q; (void)handled; free(ev);
}
/* AInputQueue_attachLooper: platform test double for
 * AInputQueue_attachLooper. */
void AInputQueue_attachLooper(AInputQueue *q, ALooper *looper,
                              int ident, ALooper_callbackFunc cb,
                              void *data) {
  q->looper = looper;
  ALooper_addFd(looper, q->pipe_r, ident, ALOOPER_EVENT_INPUT,
                cb, data);
}
/* AInputQueue_detachLooper: platform test double for
 * AInputQueue_detachLooper. */
void AInputQueue_detachLooper(AInputQueue *q) {
  if (q->looper) ALooper_removeFd(q->looper, q->pipe_r);
  q->looper = NULL;
}
