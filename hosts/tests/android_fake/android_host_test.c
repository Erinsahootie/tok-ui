/* Drives android_ndk.c against the fake NDK: lifecycle,
 * resize+scale, RGBA blit with padded stride, multi-touch,
 * hardware key+text, scroll, clipboard-without-VM, quit via
 * BACK and via destroy, and lifecycle-after-quit not hanging.
 * Modes: (none)=back-quit, destroy, rgb565.
 * This proves host logic in the sandbox; it is NOT a device
 * or real-NDK proof. */
#define _GNU_SOURCE
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <android/keycodes.h>
#include "fake_ndk.h"
#include "../../tokui_host.h"

static int passed, failed;
#define CHECK(cond) do { \
  if (cond) passed++; \
  else { failed++; printf("FAIL %s:%d %s\n", __FILE__, __LINE__, \
                          #cond); } \
} while (0)

static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static TokuiHostEvent events[128];
static int event_count;
static int render_count, render_w, render_h, render_stride;
static volatile int entry_done, entry_rc;
static ANativeWindow *g_test_window;
/* has_posted: reports whether a frame has been posted. */
static int has_posted(void) {
  return g_test_window && fake_window_posted(g_test_window) >= 1;
}

/* app_render: host seam: renders the current frame into the host pixel
 * buffer. */
/* UI: host seam — window events and frame rendering. */
static int app_render(void *user, uint8_t *rgba, int w, int h,
                      int stride) {
  (void)user;
  pthread_mutex_lock(&lock);
  render_count++; render_w = w; render_h = h;
  render_stride = stride;
  pthread_mutex_unlock(&lock);
  for (int y = 0; y < h; y++)
    for (int x = 0; x < w; x++) {
      uint8_t *p = rgba + (size_t)y * stride + (size_t)x * 4;
      p[0] = (uint8_t)x; p[1] = (uint8_t)y;
      p[2] = 0xAB; p[3] = 0xFF;
    }
  return 0;
}

/* app_event: test application event callback. */
/* UI: host seam — window events and frame rendering. */
static int app_event(void *user, const TokuiHostEvent *ev) {
  (void)user;
  pthread_mutex_lock(&lock);
  if (event_count < 128) events[event_count++] = *ev;
  pthread_mutex_unlock(&lock);
  if (ev->type == TOKUI_EV_KEY_DOWN && ev->key == TOKUI_KEY_ESCAPE)
    tokui_host_quit();
  return 1;
}

/* tokui_android_entry: test application entry point. */
int tokui_android_entry(void) {
  TokuiHostApp app;
  app.user = NULL; app.render = app_render; app.event = app_event;
  entry_rc = tokui_host_run("fake", 720, 480, &app);
  entry_done = 1;
  return entry_rc;
}

/* wait_until: waits until a condition holds or a timeout passes. */
static int wait_until(int (*pred)(void), const char *what) {
  for (int i = 0; i < 500; i++) {
    if (pred()) return 1;
    usleep(10000);
  }
  printf("TIMEOUT waiting for %s\n", what);
  return 0;
}
/* has_render: reports whether a render was requested. */
/* UI: host seam — window events and frame rendering. */
static int has_render(void) {
  pthread_mutex_lock(&lock);
  int n = render_count;
  pthread_mutex_unlock(&lock);
  return n >= 1;
}
/* has_text: reports whether text input arrived. */
static int has_text(void) {
  pthread_mutex_lock(&lock);
  int found = 0;
  for (int i = 0; i < event_count; i++)
    if (events[i].type == TOKUI_EV_TEXT) found = 1;
  pthread_mutex_unlock(&lock);
  return found;
}
/* is_done: returns the is done. */
static int is_done(void) { return entry_done; }
/* has_focus: reports whether focus arrived. */
static int has_focus(void) {
  pthread_mutex_lock(&lock);
  int found = 0;
  for (int i = 0; i < event_count; i++)
    if (events[i].type == TOKUI_EV_FOCUS) found = 1;
  pthread_mutex_unlock(&lock);
  return found;
}
/* find_event: finds a recorded event by type. */
/* UI: host seam — window events and frame rendering. */
static const TokuiHostEvent *find_event(TokuiHostEventType t, int nth) {
  for (int i = 0; i < event_count; i++)
    if (events[i].type == t && nth-- == 0) return &events[i];
  return NULL;
}

/* main: program entry point. */
int main(int argc, char **argv) {
  const char *mode = argc > 1 ? argv[1] : "back";
  int rgb565 = strcmp(mode, "rgb565") == 0;
  int destroy = strcmp(mode, "destroy") == 0 || rgb565;

  ANativeActivity activity;
  memset(&activity, 0, sizeof activity);
  activity.assetManager = (struct AAssetManager *)(uintptr_t)1;
  activity.vm = NULL; /* clipboard must fail cleanly */
  ANativeActivity_onCreate(&activity, NULL, 0);
  CHECK(activity.callbacks != NULL);
  CHECK(fake_window_format == WINDOW_FORMAT_RGBA_8888);

  int w = rgb565 ? 64 : 800, h = rgb565 ? 32 : 480;
  ANativeWindow *window = fake_window_new(
      w, h, 16, rgb565 ? WINDOW_FORMAT_RGB_565
                       : WINDOW_FORMAT_RGBA_8888);
  g_test_window = window;
  AInputQueue *queue = fake_queue_new();
  activity.callbacks->onNativeWindowCreated(&activity, window);
  activity.callbacks->onInputQueueCreated(&activity, queue);
  activity.callbacks->onWindowFocusChanged(&activity, 1);

  CHECK(wait_until(has_render, "first render"));
  pthread_mutex_lock(&lock);
  const TokuiHostEvent *resize = find_event(TOKUI_EV_RESIZE, 0);
  CHECK(resize && resize->w == w && resize->h == h);
  CHECK(resize && resize->scale == 2.0); /* 320dpi / 160 */
  pthread_mutex_unlock(&lock);
  CHECK(wait_until(has_focus, "focus event"));
  pthread_mutex_lock(&lock);
  CHECK(render_w == w && render_h == h);
  CHECK(render_stride == (rgb565 ? w * 4 : (w + 16) * 4));
  pthread_mutex_unlock(&lock);
  CHECK(wait_until(has_posted, "first post"));
  const uint8_t *bits = fake_window_bits(window);
  int stride = fake_window_stride(window);
  if (rgb565) {
    /* Pixel (10,20): r=10,g=20,b=0xAB -> 565. */
    uint16_t px;
    memcpy(&px, bits + (size_t)20 * stride * 2 + 10 * 2, 2);
    CHECK(px == (uint16_t)(((10 >> 3) << 11) | ((20 >> 2) << 5) |
                           (0xAB >> 3)));
  } else {
    const uint8_t *p = bits + (size_t)20 * stride * 4 + 10 * 4;
    CHECK(p[0] == 10 && p[1] == 20 && p[2] == 0xAB && p[3] == 0xFF);
    /* Stride padding past w must be untouched (0xEE fill). */
    const uint8_t *pad = bits + (size_t)20 * stride * 4 + w * 4;
    CHECK(pad[0] == 0xEE && pad[3] == 0xEE);
  }

  /* Multi-touch: down id7, second finger id9, move both,
   * lift id7. Then mouse scroll and a shifted hardware key. */
  { int ids[] = {7}; float xs[] = {100}, ys[] = {50};
    fake_push_touch(queue, AMOTION_EVENT_ACTION_DOWN, 0, 1,
                    ids, xs, ys, AMOTION_EVENT_TOOL_TYPE_FINGER); }
  { int ids[] = {7, 9}; float xs[] = {100, 200}, ys[] = {50, 60};
    fake_push_touch(queue, AMOTION_EVENT_ACTION_POINTER_DOWN, 1, 2,
                    ids, xs, ys, AMOTION_EVENT_TOOL_TYPE_FINGER); }
  { int ids[] = {7, 9}; float xs[] = {110, 210}, ys[] = {55, 65};
    fake_push_touch(queue, AMOTION_EVENT_ACTION_MOVE, 0, 2,
                    ids, xs, ys, AMOTION_EVENT_TOOL_TYPE_FINGER); }
  { int ids[] = {7, 9}; float xs[] = {110, 210}, ys[] = {55, 65};
    fake_push_touch(queue, AMOTION_EVENT_ACTION_POINTER_UP, 0, 2,
                    ids, xs, ys, AMOTION_EVENT_TOOL_TYPE_FINGER); }
  fake_push_scroll(queue, 300, 200, 0.0f, 1.0f);
  fake_push_key(queue, AKEY_EVENT_ACTION_DOWN, AKEYCODE_A,
                AMETA_SHIFT_ON | AMETA_SHIFT_LEFT_ON);
  fake_push_key(queue, AKEY_EVENT_ACTION_UP, AKEYCODE_A, 0);

  CHECK(wait_until(has_text, "text event"));
  usleep(100000); /* let the key-up land too */
  pthread_mutex_lock(&lock);
  const TokuiHostEvent *td0 = find_event(TOKUI_EV_TOUCH_DOWN, 0);
  const TokuiHostEvent *td1 = find_event(TOKUI_EV_TOUCH_DOWN, 1);
  CHECK(td0 && td0->touch_id == 7 && td0->x == 100 && td0->y == 50);
  CHECK(td1 && td1->touch_id == 9 && td1->x == 200);
  const TokuiHostEvent *tm1 = find_event(TOKUI_EV_TOUCH_MOVE, 1);
  CHECK(tm1 && tm1->touch_id == 9 && tm1->x == 210 && tm1->y == 65);
  const TokuiHostEvent *tu = find_event(TOKUI_EV_TOUCH_UP, 0);
  CHECK(tu && tu->touch_id == 7);
  const TokuiHostEvent *scroll = find_event(TOKUI_EV_SCROLL, 0);
  CHECK(scroll && scroll->dy == 40 && scroll->dx == 0);
  const TokuiHostEvent *kd = find_event(TOKUI_EV_KEY_DOWN, 0);
  CHECK(kd && kd->key == TOKUI_KEY_A &&
        (kd->mods & TOKUI_MOD_SHIFT));
  const TokuiHostEvent *text = find_event(TOKUI_EV_TEXT, 0);
  CHECK(text && text->ch == 'A');
  CHECK(find_event(TOKUI_EV_KEY_UP, 0) != NULL);
  pthread_mutex_unlock(&lock);

  /* Clipboard without a VM: clean -1, never a crash. */
  char buf[16];
  CHECK(tokui_host_clipboard_get(buf, sizeof buf) == -1);
  CHECK(tokui_host_clipboard_set("hi", 2) == -1);
  tokui_host_set_cursor(TOKUI_CURSOR_TEXT);
  tokui_host_android_show_keyboard(1);
  CHECK(fake_keyboard_shown == 1);
  tokui_host_android_show_keyboard(0);
  CHECK(fake_keyboard_shown == 0);

  /* Contract v2: capabilities, single output,
   * placement, immersive fullscreen flag, dialog
   * honestly unsupported. */
  CHECK(tokui_host_capabilities() ==
        (TOKUI_HOST_CAP_FULLSCREEN |
         TOKUI_HOST_CAP_OUTPUTS |
         TOKUI_HOST_CAP_PLACEMENT));
  CHECK(tokui_host_output_count() == 1);
  {
    TokuiHostOutput out;
    CHECK(tokui_host_output_get(0, &out) == TOKUI_HOST_OK);
    CHECK(out.id == 0 && out.primary && out.current);
    CHECK(out.scale == 2.0);
    CHECK(out.w == w / 2 && out.h == h / 2);
    CHECK(tokui_host_output_get(1, &out) ==
          TOKUI_HOST_INVALID);
    TokuiHostPlacement place;
    CHECK(tokui_host_window_placement(&place) ==
          TOKUI_HOST_OK);
    CHECK(place.output_id == 0 && place.has_position);
    CHECK(place.w == w / 2 && !place.fullscreen);
  }
  CHECK(tokui_host_fullscreen_set(1, -1) == TOKUI_HOST_OK);
  CHECK(tokui_host_fullscreen_state() ==
        TOKUI_FS_FULLSCREEN);
  CHECK(tokui_host_fullscreen_output() == 0);
  CHECK((fake_window_flags & AWINDOW_FLAG_FULLSCREEN) != 0);
  CHECK(tokui_host_fullscreen_set(1, 3) ==
        TOKUI_HOST_INVALID);
  CHECK(tokui_host_fullscreen_set(0, -1) == TOKUI_HOST_OK);
  CHECK(tokui_host_fullscreen_state() == TOKUI_FS_WINDOWED);
  CHECK((fake_window_flags & AWINDOW_FLAG_FULLSCREEN) == 0);
  {
    TokuiHostFileDialogRequest req;
    memset(&req, 0, sizeof req);
    req.kind = TOKUI_DIALOG_OPEN;
    int req_id = -1;
    CHECK(tokui_host_file_dialog(&req, &req_id) ==
          TOKUI_HOST_UNSUPPORTED);
    req.filters = "Bad|png";
    CHECK(tokui_host_file_dialog(&req, &req_id) ==
          TOKUI_HOST_INVALID);
    CHECK(tokui_host_file_dialog_result_code() ==
          TOKUI_HOST_NOT_READY);
  }

  if (destroy) {
    activity.callbacks->onDestroy(&activity);
    CHECK(wait_until(is_done, "entry exit after destroy"));
    CHECK(entry_rc == 0);
    CHECK(fake_finish_count == 0); /* already destroying */
    pthread_mutex_lock(&lock);
    CHECK(find_event(TOKUI_EV_QUIT, 0) != NULL);
    pthread_mutex_unlock(&lock);
  } else {
    fake_push_key(queue, AKEY_EVENT_ACTION_DOWN, AKEYCODE_BACK, 0);
    CHECK(wait_until(is_done, "entry exit after BACK"));
    CHECK(entry_rc == 0);
    CHECK(fake_finish_count == 1); /* host finishes activity */
    pthread_mutex_lock(&lock);
    const TokuiHostEvent *esc = find_event(TOKUI_EV_KEY_DOWN, 1);
    CHECK(esc && esc->key == TOKUI_KEY_ESCAPE);
    pthread_mutex_unlock(&lock);
    /* Lifecycle after quit must not hang the UI thread
     * (regression: destroy-after-quit deadlock). If this
     * hangs, the test times out externally. */
    activity.callbacks->onNativeWindowDestroyed(&activity, window);
    activity.callbacks->onInputQueueDestroyed(&activity, queue);
    activity.callbacks->onDestroy(&activity);
    CHECK(1); /* reached: no hang */
  }
  printf("android host (%s): %d passed, %d failed\n", mode,
         passed, failed);
  return failed ? 1 : 0;
}
