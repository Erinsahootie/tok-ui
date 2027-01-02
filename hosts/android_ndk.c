/* tok-ui Android host (NDK NativeActivity). Stage 1.
 *
 * Pure C, no Java/Kotlin in the app: ANativeActivity_onCreate
 * spawns the host thread, which calls the app's
 * tokui_android_entry(); the entry builds its TokuiHostApp
 * and calls tokui_host_run(), blocking until quit/destroy.
 * The entry must call tokui_host_run promptly -- lifecycle
 * callbacks (window/input-queue created or destroyed, destroy)
 * wait for the host thread to apply them, the same handshake
 * android_native_app_glue uses, so a window/queue is never
 * touched after its destroyed callback returns.
 *
 * Blit: ANativeWindow RGBA_8888, app renders straight into
 * the locked buffer (stride honoured); RGB_565 surfaces get
 * a converting temp frame. Resize reports device px plus
 * density scale (dpi/160). Input: multi-touch (ids kept),
 * mouse/stylus via tool type (mouse = pointer events, wheel
 * = scroll), hardware keys (AKEYCODE_* -> TOKUI_KEY_*,
 * BACK = ESCAPE) with TEXT synthesised for printable keys.
 *
 * Honest partials, stage 1:
 * - Soft-keyboard committed text does NOT arrive: the NDK
 *   exposes no unicode char for key events and NativeActivity
 *   has no InputConnection. tokui_host_android_show_keyboard
 *   shows the IME, but its text needs a Java InputConnection
 *   shim (stage 2). Hardware keyboards type fine.
 * - Clipboard goes through JNI to ClipboardManager (no NDK
 *   clipboard API exists); returns -1 if the VM/activity is
 *   unavailable. Cursor is a no-op (touch first; PointerIcon
 *   via JNI is stage 2).
 * - Proof status: host logic runs in the sandbox against a
 *   fake-NDK harness (hosts/tests/android_fake/, NOT the real
 *   NDK). This file has not yet been compiled with a real NDK
 *   or run on a device -- see hosts/README.md.
 *
 * Build: see hosts/android/CMakeLists.txt. The demo also
 * needs a libtokui object for aarch64 Android, which Tok
 * cannot emit yet (no aarch64-linux target); any C app
 * implementing render/event links today.
 */
#define _GNU_SOURCE
#include <android/native_activity.h>
#include <android/native_window.h>
#include <android/asset_manager.h>
#include <android/configuration.h>
#include <android/input.h>
#include <android/keycodes.h>
#include <android/looper.h>
#include <android/log.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include "tokui_host.h"
#include "host_v2_common.h"

#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, "tokui", __VA_ARGS__)
#define IDENT_WAKE 1
#define IDENT_INPUT 2

static ANativeActivity *g_activity;

/* Pending lifecycle state: written by UI-thread callbacks,
 * applied by the host thread. g_cond acks applied changes. */
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t g_cond = PTHREAD_COND_INITIALIZER;
static ANativeWindow *g_pend_window; /* ref owned by pending */
static int g_pend_window_owned; /* pend ref not yet applied */
static int g_host_running;
static int g_window_dirty;
static AInputQueue *g_pend_queue;
static int g_queue_dirty;
static int g_pend_focus, g_focus_dirty;
static int g_config_dirty, g_redraw_dirty;
static int g_pend_destroy;
static unsigned g_post_seq, g_ack_seq;

static int g_wake_r = -1, g_wake_w = -1;

/* Host-thread state. */
static TokuiHostApp *g_app;
static ANativeWindow *g_window;
static AInputQueue *g_queue;
static ALooper *g_looper;
static int g_w, g_h;
static double g_scale = 1.0;
static int g_dirty = 1;
static volatile int g_quit;
static int g_destroying;
static TokuiHostCursor g_cursor = TOKUI_CURSOR_ARROW;
static int32_t g_prev_buttons;

/* wake_host: wakes the host thread. */
static void wake_host(void) {
  if (g_wake_w >= 0) {
    char b = 1;
    ssize_t n = write(g_wake_w, &b, 1);
    (void)n; /* EAGAIN = already awake, fine */
  }
}

/* Post a lifecycle change and wait until the host thread has
 * applied it (glue-style handshake). Caller holds no lock;
 * fields are set by the caller under g_lock before calling
 * with the sequence it bumped. */
static void post_and_wait(unsigned seq) {
  wake_host();
  pthread_mutex_lock(&g_lock);
  if (!g_host_running) {
    /* Entry has not reached (or has left) tokui_host_run:
     * pending state is stored for it / nobody touches the
     * window any more, so acking here cannot race the host.
     * Without this, destroy-after-quit would hang the UI
     * thread forever. */
    if (seq > g_ack_seq) g_ack_seq = seq;
    pthread_mutex_unlock(&g_lock);
    return;
  }
  while (g_ack_seq < seq)
    pthread_cond_wait(&g_cond, &g_lock);
  pthread_mutex_unlock(&g_lock);
}

/* bump_seq_locked: bumps the posted-frame sequence number under the
 * lock. */
static unsigned bump_seq_locked(void) { return ++g_post_seq; }

/* send_event: sends one host event to the application. */
/* UI: host seam — window events and frame rendering. */
static void send_event(TokuiHostEvent *ev) {
  if (g_app && g_app->event(g_app->user, ev)) g_dirty = 1;
}

/* read_scale: reads the display density scale. */
static double read_scale(void) {
  if (!g_activity || !g_activity->assetManager) return 1.0;
  AConfiguration *cfg = AConfiguration_new();
  if (!cfg) return 1.0;
  AConfiguration_fromAssetManager(cfg, g_activity->assetManager);
  int32_t dpi = AConfiguration_getDensity(cfg);
  AConfiguration_delete(cfg);
  if (dpi <= 0 || dpi == 0xFFFF) return 1.0; /* DEFAULT/NONE */
  return dpi / 160.0;
}

/* maybe_resize: reports a resize to the application when the size
 * changed. */
static void maybe_resize(int force) {
  if (!g_window) return;
  int w = ANativeWindow_getWidth(g_window);
  int h = ANativeWindow_getHeight(g_window);
  if (w <= 0 || h <= 0) return;
  if (!force && w == g_w && h == g_h) return;
  double scale = read_scale();
  g_w = w; g_h = h; g_scale = scale;
  TokuiHostEvent ev;
  memset(&ev, 0, sizeof ev);
  ev.type = TOKUI_EV_RESIZE; ev.w = w; ev.h = h; ev.scale = scale;
  send_event(&ev);
  g_dirty = 1;
}

/* Apply pending lifecycle state on the host thread. */
static void apply_pending(void) {
  ANativeWindow *win = NULL;
  AInputQueue *queue = NULL;
  int win_dirty, queue_dirty, focus_dirty, focus;
  int config_dirty, redraw_dirty, destroy;
  unsigned seq;
  pthread_mutex_lock(&g_lock);
  win = g_pend_window; win_dirty = g_window_dirty;
  queue = g_pend_queue; queue_dirty = g_queue_dirty;
  focus = g_pend_focus; focus_dirty = g_focus_dirty;
  config_dirty = g_config_dirty; redraw_dirty = g_redraw_dirty;
  destroy = g_pend_destroy;
  if (win_dirty) g_pend_window_owned = 0;
  g_window_dirty = g_queue_dirty = g_focus_dirty = 0;
  g_config_dirty = g_redraw_dirty = 0;
  seq = g_post_seq;
  pthread_mutex_unlock(&g_lock);

  if (queue_dirty && queue != g_queue) {
    if (g_queue) AInputQueue_detachLooper(g_queue);
    g_queue = queue;
    if (g_queue && g_looper)
      AInputQueue_attachLooper(g_queue, g_looper, IDENT_INPUT,
                               NULL, NULL);
  }
  if (win_dirty && win != g_window) {
    if (g_window) ANativeWindow_release(g_window);
    g_window = win; /* pending ref transfers */
    if (g_window) {
      ANativeWindow_setBuffersGeometry(g_window, 0, 0,
                                       WINDOW_FORMAT_RGBA_8888);
      g_w = g_h = 0; /* force a RESIZE for the new surface */
      maybe_resize(1);
    }
  } else if (win_dirty && win && win == g_window) {
    /* Created again for the same window: drop the extra ref. */
    ANativeWindow_release(win);
    maybe_resize(0);
  }
  if (config_dirty || redraw_dirty) {
    maybe_resize(config_dirty);
    g_dirty = 1;
  }
  if (focus_dirty) {
    TokuiHostEvent ev;
    memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_FOCUS; ev.focused = focus; ev.scale = g_scale;
    send_event(&ev);
  }
  if (destroy && !g_destroying) {
    g_destroying = 1;
    TokuiHostEvent ev;
    memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_QUIT; ev.scale = g_scale;
    send_event(&ev);
    g_quit = 1;
  }
  pthread_mutex_lock(&g_lock);
  if (seq > g_ack_seq) g_ack_seq = seq;
  pthread_cond_broadcast(&g_cond);
  pthread_mutex_unlock(&g_lock);
}

/* blit: blits the application frame to the native window. */
static void blit(void) {
  if (!g_window || !g_app) return;
  maybe_resize(0);
  ANativeWindow_Buffer buf;
  memset(&buf, 0, sizeof buf);
  if (ANativeWindow_lock(g_window, &buf, NULL) != 0) return;
  int w = buf.width, h = buf.height;
  if (w > 0 && h > 0 && buf.bits) {
    if (buf.format == WINDOW_FORMAT_RGBA_8888 ||
        buf.format == WINDOW_FORMAT_RGBX_8888) {
      g_app->render(g_app->user, (uint8_t *)buf.bits, w, h,
                    buf.stride * 4);
    } else {
      /* Unexpected format (565 etc): render to a temp frame
       * and convert, rather than painting garbage. */
      uint8_t *frame = (uint8_t *)malloc((size_t)w * h * 4);
      if (frame &&
          g_app->render(g_app->user, frame, w, h, w * 4) == 0) {
        if (buf.format == WINDOW_FORMAT_RGB_565) {
          for (int y = 0; y < h; y++) {
            uint16_t *dst = (uint16_t *)((uint8_t *)buf.bits +
                                         (size_t)y * buf.stride * 2);
            const uint8_t *src = frame + (size_t)y * w * 4;
            for (int x = 0; x < w; x++)
              dst[x] = (uint16_t)(((src[x * 4] >> 3) << 11) |
                                  ((src[x * 4 + 1] >> 2) << 5) |
                                  (src[x * 4 + 2] >> 3));
          }
        } else {
          LOGI("unsupported window format %d, frame dropped",
               buf.format);
        }
      }
      free(frame);
    }
  }
  ANativeWindow_unlockAndPost(g_window);
  g_dirty = 0;
}

/* ---- input ---- */

static int dispatch_key(AInputEvent *ev) {
  int32_t action = AKeyEvent_getAction(ev);
  int32_t code = AKeyEvent_getKeyCode(ev);
  int mods = tokui_mods_from_android_meta(
      (int)AKeyEvent_getMetaState(ev));
  TokuiHostEvent out;
  memset(&out, 0, sizeof out);
  out.scale = g_scale;
  out.key = tokui_key_from_android_keycode((int)code);
  out.mods = mods;
  if (action == AKEY_EVENT_ACTION_DOWN) {
    out.type = TOKUI_EV_KEY_DOWN;
    if (out.key != TOKUI_KEY_NONE) send_event(&out);
    uint32_t ch = tokui_text_from_android_keycode((int)code, mods);
    if (ch) {
      memset(&out, 0, sizeof out);
      out.type = TOKUI_EV_TEXT; out.ch = ch; out.mods = mods;
      out.scale = g_scale;
      send_event(&out);
    }
    return 1;
  }
  if (action == AKEY_EVENT_ACTION_UP) {
    out.type = TOKUI_EV_KEY_UP;
    if (out.key != TOKUI_KEY_NONE) send_event(&out);
    return 1;
  }
  return 0; /* MULTIPLE: IME batches, stage 2 */
}

/* dispatch_motion: dispatches a motion input event to the application. */
static int dispatch_motion(AInputEvent *ev) {
  int32_t action = AMotionEvent_getAction(ev);
  int32_t masked = action & AMOTION_EVENT_ACTION_MASK;
  int index = (action & AMOTION_EVENT_ACTION_POINTER_INDEX_MASK) >>
              AMOTION_EVENT_ACTION_POINTER_INDEX_SHIFT;
  size_t count = AMotionEvent_getPointerCount(ev);
  if (count == 0) return 0;
  if (index < 0 || (size_t)index >= count) index = 0;
  int is_mouse = AMotionEvent_getToolType(ev, (size_t)index) ==
                 AMOTION_EVENT_TOOL_TYPE_MOUSE;

  TokuiHostEvent out;
  memset(&out, 0, sizeof out);
  out.scale = g_scale;

  if (masked == AMOTION_EVENT_ACTION_SCROLL) {
    out.type = TOKUI_EV_SCROLL;
    out.x = (int)AMotionEvent_getX(ev, 0);
    out.y = (int)AMotionEvent_getY(ev, 0);
    /* One wheel notch = 1.0 axis unit; 40 logical points. */
    out.dx = (int)(AMotionEvent_getAxisValue(
                       ev, AMOTION_EVENT_AXIS_HSCROLL, 0) * 40.0f);
    out.dy = (int)(AMotionEvent_getAxisValue(
                       ev, AMOTION_EVENT_AXIS_VSCROLL, 0) * 40.0f);
    send_event(&out);
    return 1;
  }
  if (masked == AMOTION_EVENT_ACTION_HOVER_MOVE) {
    out.type = TOKUI_EV_POINTER_MOVE;
    out.x = (int)AMotionEvent_getX(ev, 0);
    out.y = (int)AMotionEvent_getY(ev, 0);
    send_event(&out);
    return 1;
  }
  if (masked == AMOTION_EVENT_ACTION_MOVE) {
    for (size_t i = 0; i < count; i++) {
      memset(&out, 0, sizeof out);
      out.scale = g_scale;
      out.type = is_mouse ? TOKUI_EV_POINTER_MOVE
                          : TOKUI_EV_TOUCH_MOVE;
      out.x = (int)AMotionEvent_getX(ev, i);
      out.y = (int)AMotionEvent_getY(ev, i);
      out.touch_id = AMotionEvent_getPointerId(ev, i);
      send_event(&out);
    }
    return 1;
  }
  if (masked == AMOTION_EVENT_ACTION_DOWN ||
      masked == AMOTION_EVENT_ACTION_POINTER_DOWN ||
      masked == AMOTION_EVENT_ACTION_UP ||
      masked == AMOTION_EVENT_ACTION_POINTER_UP ||
      masked == AMOTION_EVENT_ACTION_CANCEL) {
    int down = masked == AMOTION_EVENT_ACTION_DOWN ||
               masked == AMOTION_EVENT_ACTION_POINTER_DOWN;
    size_t first = masked == AMOTION_EVENT_ACTION_CANCEL ? 0
                                                         : (size_t)index;
    size_t last = masked == AMOTION_EVENT_ACTION_CANCEL
                      ? count : (size_t)index + 1;
    for (size_t i = first; i < last; i++) {
      memset(&out, 0, sizeof out);
      out.scale = g_scale;
      out.type = is_mouse
                     ? (down ? TOKUI_EV_POINTER_DOWN
                             : TOKUI_EV_POINTER_UP)
                     : (down ? TOKUI_EV_TOUCH_DOWN
                             : TOKUI_EV_TOUCH_UP);
      out.x = (int)AMotionEvent_getX(ev, i);
      out.y = (int)AMotionEvent_getY(ev, i);
      out.touch_id = AMotionEvent_getPointerId(ev, i);
      if (is_mouse) {
#if defined(__ANDROID_API__) && __ANDROID_API__ >= 23
        int32_t buttons = AMotionEvent_getButtonState(ev);
        int32_t changed = buttons ^ g_prev_buttons;
        out.button = (changed & AMOTION_EVENT_BUTTON_SECONDARY) ? 1
                     : (changed & AMOTION_EVENT_BUTTON_TERTIARY) ? 2
                                                                  : 0;
        g_prev_buttons = buttons;
#else
        out.button = 0;
#endif
      }
      send_event(&out);
    }
    return 1;
  }
  return 0;
}

/* drain_input: drains pending input events to the application. */
static void drain_input(void) {
  if (!g_queue) return;
  AInputEvent *ev = NULL;
  while (AInputQueue_getEvent(g_queue, &ev) >= 0) {
    if (AInputQueue_preDispatchEvent(g_queue, ev)) continue;
    int handled = 0;
    int32_t type = AInputEvent_getType(ev);
    if (type == AINPUT_EVENT_TYPE_KEY) handled = dispatch_key(ev);
    else if (type == AINPUT_EVENT_TYPE_MOTION)
      handled = dispatch_motion(ev);
    AInputQueue_finishEvent(g_queue, ev, handled);
    if (g_quit) break;
  }
}

/* ---- contract entry points ---- */

int tokui_host_run(const char *title, int w, int h,
                   TokuiHostApp *app) {
  (void)title; (void)w; (void)h; /* surface decides; see header */
  if (!g_activity || !app || !app->render || !app->event)
    return 1;
  g_app = app;
  g_quit = 0;
  g_destroying = 0;
  g_dirty = 1;

  int fds[2];
  if (pipe2(fds, O_NONBLOCK | O_CLOEXEC) != 0) return 1;
  g_wake_r = fds[0]; g_wake_w = fds[1];
  g_looper = ALooper_prepare(ALOOPER_PREPARE_ALLOW_NON_CALLBACKS);
  if (!g_looper) return 1;
  ALooper_addFd(g_looper, g_wake_r, IDENT_WAKE,
                ALOOPER_EVENT_INPUT, NULL, NULL);
  pthread_mutex_lock(&g_lock);
  g_pend_destroy = 0;
  g_host_running = 1;
  pthread_mutex_unlock(&g_lock);

  apply_pending(); /* window/queue may predate the entry */
  if (g_dirty) blit();

  while (!g_quit) {
    int ident = ALooper_pollOnce(-1, NULL, NULL, NULL);
    if (ident == IDENT_WAKE) {
      char drain[64];
      while (read(g_wake_r, drain, sizeof drain) > 0) { }
      apply_pending();
    } else if (ident == IDENT_INPUT) {
      drain_input();
    }
    /* Lifecycle posts also need applying even if input woke
     * us first; apply_pending is cheap when nothing pends. */
    apply_pending();
    if (g_dirty && !g_quit) blit();
  }

  apply_pending(); /* ack anything posted as we quit */
  pthread_mutex_lock(&g_lock);
  g_host_running = 0;
  g_ack_seq = g_post_seq;
  pthread_cond_broadcast(&g_cond);
  pthread_mutex_unlock(&g_lock);
  if (!g_destroying && g_activity)
    ANativeActivity_finish(g_activity);
  if (g_queue) { AInputQueue_detachLooper(g_queue); g_queue = NULL; }
  if (g_window) { ANativeWindow_release(g_window); g_window = NULL; }
  ALooper_removeFd(g_looper, g_wake_r);
  close(g_wake_r); close(g_wake_w);
  g_wake_r = g_wake_w = -1;
  g_looper = NULL;
  g_app = NULL;
  return 0;
}

/* tokui_host_quit: asks the host event loop to quit. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_quit(void) {
  g_quit = 1;
  wake_host();
}

/* tokui_host_set_cursor: sets the named host cursor. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_set_cursor(TokuiHostCursor cursor) {
  g_cursor = cursor; /* touch first; PointerIcon is stage 2 */
  (void)g_cursor;
}

/* tokui_host_android_show_keyboard: shows or hides the Android soft
 * keyboard. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
void tokui_host_android_show_keyboard(int show) {
  if (!g_activity) return;
  if (show)
    ANativeActivity_showSoftInput(
        g_activity, ANATIVEACTIVITY_SHOW_SOFT_INPUT_IMPLICIT);
  else
    ANativeActivity_hideSoftInput(
        g_activity, ANATIVEACTIVITY_HIDE_SOFT_INPUT_IMPLICIT_ONLY);
}

/* ---- clipboard via JNI (ClipboardManager) ---- */

static JNIEnv *jni_env(int *attached) {
  *attached = 0;
  if (!g_activity || !g_activity->vm) return NULL;
  JNIEnv *env = NULL;
  JavaVM *vm = g_activity->vm;
  jint rc = (*vm)->GetEnv(vm, (void **)&env, JNI_VERSION_1_6);
  if (rc == JNI_EDETACHED) {
    if ((*vm)->AttachCurrentThread(vm, &env, NULL) != JNI_OK)
      return NULL;
    *attached = 1;
  } else if (rc != JNI_OK) {
    return NULL;
  }
  return env;
}

/* jni_detach: detaches the thread from the JVM when it attached. */
static void jni_detach(int attached) {
  if (attached && g_activity && g_activity->vm)
    (*g_activity->vm)->DetachCurrentThread(g_activity->vm);
}

/* jni_failed: reports whether a JNI call failed with an exception. */
static int jni_failed(JNIEnv *env) {
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    return 1;
  }
  return 0;
}

/* activity.getSystemService("clipboard") or NULL. */
static jobject clipboard_manager(JNIEnv *env) {
  jclass ctx = (*env)->FindClass(env, "android/content/Context");
  if (!ctx || jni_failed(env)) return NULL;
  jmethodID get_service = (*env)->GetMethodID(
      env, ctx, "getSystemService",
      "(Ljava/lang/String;)Ljava/lang/Object;");
  if (!get_service || jni_failed(env)) return NULL;
  jstring name = (*env)->NewStringUTF(env, "clipboard");
  if (!name) return NULL;
  jobject cm = (*env)->CallObjectMethod(env, g_activity->clazz,
                                        get_service, name);
  (*env)->DeleteLocalRef(env, name);
  (*env)->DeleteLocalRef(env, ctx);
  if (jni_failed(env)) return NULL;
  return cm;
}

/* tokui_host_clipboard_get: reads the host clipboard text into a
 * buffer. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
long tokui_host_clipboard_get(char *buf, long cap) {
  int attached;
  JNIEnv *env = jni_env(&attached);
  if (!env) return -1;
  long need = -1;
  jobject cm = clipboard_manager(env);
  jclass cm_cls = cm ? (*env)->FindClass(
                            env, "android/content/ClipboardManager")
                      : NULL;
  jmethodID get_clip = cm_cls
      ? (*env)->GetMethodID(env, cm_cls, "getPrimaryClip",
                            "()Landroid/content/ClipData;")
      : NULL;
  jobject clip = get_clip
      ? (*env)->CallObjectMethod(env, cm, get_clip) : NULL;
  if (clip && !jni_failed(env)) {
    jclass clip_cls = (*env)->FindClass(env, "android/content/ClipData");
    jmethodID count_m = clip_cls
        ? (*env)->GetMethodID(env, clip_cls, "getItemCount", "()I")
        : NULL;
    jmethodID item_m = clip_cls
        ? (*env)->GetMethodID(env, clip_cls, "getItemAt",
                              "(I)Landroid/content/ClipData$Item;")
        : NULL;
    if (count_m && item_m &&
        (*env)->CallIntMethod(env, clip, count_m) > 0) {
      jobject item = (*env)->CallObjectMethod(env, clip, item_m, 0);
      jclass item_cls = item ? (*env)->FindClass(
                                   env, "android/content/ClipData$Item")
                             : NULL;
      jmethodID coerce = item_cls
          ? (*env)->GetMethodID(
                env, item_cls, "coerceToText",
                "(Landroid/content/Context;)Ljava/lang/CharSequence;")
          : NULL;
      jobject text = coerce ? (*env)->CallObjectMethod(
                                  env, item, coerce, g_activity->clazz)
                            : NULL;
      if (text && !jni_failed(env)) {
        jclass seq_cls = (*env)->FindClass(env, "java/lang/CharSequence");
        jmethodID to_string = seq_cls
            ? (*env)->GetMethodID(env, seq_cls, "toString",
                                  "()Ljava/lang/String;")
            : NULL;
        jstring str = to_string
            ? (jstring)(*env)->CallObjectMethod(env, text, to_string)
            : NULL;
        if (str && !jni_failed(env)) {
          jsize units = (*env)->GetStringLength(env, str);
          const jchar *chars = (*env)->GetStringChars(env, str, NULL);
          if (chars) {
            need = tokui_utf8_from_utf16(
                (const uint16_t *)chars, units, buf, cap);
            (*env)->ReleaseStringChars(env, str, chars);
          }
        }
      }
    }
  }
  jni_failed(env); /* clear anything left */
  jni_detach(attached);
  return need;
}

/* tokui_host_clipboard_set: sets the host clipboard text. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_clipboard_set(const char *utf8, long len) {
  if (!utf8 || len < 0) return -1;
  long units = tokui_utf16_from_utf8(utf8, len, NULL, 0);
  if (units < 0) return -1;
  uint16_t *wide = (uint16_t *)malloc(
      (size_t)(units > 0 ? units : 1) * sizeof(uint16_t));
  if (!wide) return -1;
  tokui_utf16_from_utf8(utf8, len, wide, units);

  int attached;
  JNIEnv *env = jni_env(&attached);
  if (!env) { free(wide); return -1; }
  int rc = -1;
  jobject cm = clipboard_manager(env);
  jstring text = (*env)->NewString(env, (const jchar *)wide,
                                   (jsize)units);
  jclass clip_cls = (*env)->FindClass(env, "android/content/ClipData");
  jmethodID plain = clip_cls
      ? (*env)->GetStaticMethodID(
            env, clip_cls, "newPlainText",
            "(Ljava/lang/CharSequence;Ljava/lang/CharSequence;)"
            "Landroid/content/ClipData;")
      : NULL;
  jstring label = (*env)->NewStringUTF(env, "tok-ui");
  jobject clip = (plain && text && label)
      ? (*env)->CallStaticObjectMethod(env, clip_cls, plain,
                                       label, text)
      : NULL;
  jclass cm_cls = cm ? (*env)->FindClass(
                            env, "android/content/ClipboardManager")
                      : NULL;
  jmethodID set_clip = cm_cls
      ? (*env)->GetMethodID(env, cm_cls, "setPrimaryClip",
                            "(Landroid/content/ClipData;)V")
      : NULL;
  if (cm && clip && set_clip && !jni_failed(env)) {
    (*env)->CallVoidMethod(env, cm, set_clip, clip);
    if (!jni_failed(env)) rc = 0;
  }
  jni_failed(env);
  jni_detach(attached);
  free(wide);
  return rc;
}

/* ---- NativeActivity lifecycle (UI thread) ---- */

static void on_destroy(ANativeActivity *activity) {
  (void)activity;
  pthread_mutex_lock(&g_lock);
  g_pend_destroy = 1;
  unsigned seq = bump_seq_locked();
  pthread_mutex_unlock(&g_lock);
  post_and_wait(seq);
}

/* on_resume: platform lifecycle callback: resume notification. */
static void on_resume(ANativeActivity *activity) {
  (void)activity;
  pthread_mutex_lock(&g_lock);
  g_redraw_dirty = 1;
  pthread_mutex_unlock(&g_lock);
  wake_host();
}

/* on_window_focus: platform lifecycle callback: window focus
 * notification. */
static void on_window_focus(ANativeActivity *activity, int focused) {
  (void)activity;
  pthread_mutex_lock(&g_lock);
  g_pend_focus = focused;
  g_focus_dirty = 1;
  pthread_mutex_unlock(&g_lock);
  wake_host();
}

/* on_window_created: platform lifecycle callback: window created
 * notification. */
static void on_window_created(ANativeActivity *activity,
                              ANativeWindow *window) {
  (void)activity;
  ANativeWindow_acquire(window);
  pthread_mutex_lock(&g_lock);
  if (g_pend_window && g_pend_window_owned &&
      g_pend_window != window)
    ANativeWindow_release(g_pend_window); /* superseded */
  g_pend_window = window;
  g_pend_window_owned = 1;
  g_window_dirty = 1;
  unsigned seq = bump_seq_locked();
  pthread_mutex_unlock(&g_lock);
  post_and_wait(seq);
}

/* on_window_resized: platform lifecycle callback: window resized
 * notification. */
static void on_window_resized(ANativeActivity *activity,
                              ANativeWindow *window) {
  (void)activity; (void)window;
  pthread_mutex_lock(&g_lock);
  g_redraw_dirty = 1;
  pthread_mutex_unlock(&g_lock);
  wake_host();
}

/* on_native_window_destroyed: platform lifecycle callback: native
 * window destroyed notification. */
static void on_native_window_destroyed(ANativeActivity *activity,
                                       ANativeWindow *window) {
  (void)activity; (void)window;
  pthread_mutex_lock(&g_lock);
  if (g_pend_window && g_pend_window_owned)
    ANativeWindow_release(g_pend_window); /* never applied */
  g_pend_window = NULL;
  g_pend_window_owned = 0;
  g_window_dirty = 1;
  unsigned seq = bump_seq_locked();
  pthread_mutex_unlock(&g_lock);
  post_and_wait(seq);
}

/* on_input_queue_created: platform lifecycle callback: input queue
 * created notification. */
static void on_input_queue_created(ANativeActivity *activity,
                                   AInputQueue *queue) {
  (void)activity;
  pthread_mutex_lock(&g_lock);
  g_pend_queue = queue;
  g_queue_dirty = 1;
  unsigned seq = bump_seq_locked();
  pthread_mutex_unlock(&g_lock);
  post_and_wait(seq);
}

/* on_input_queue_destroyed: platform lifecycle callback: input queue
 * destroyed notification. */
static void on_input_queue_destroyed(ANativeActivity *activity,
                                     AInputQueue *queue) {
  (void)activity; (void)queue;
  pthread_mutex_lock(&g_lock);
  g_pend_queue = NULL;
  g_queue_dirty = 1;
  unsigned seq = bump_seq_locked();
  pthread_mutex_unlock(&g_lock);
  post_and_wait(seq);
}

/* on_configuration_changed: platform lifecycle callback: configuration
 * changed notification. */
static void on_configuration_changed(ANativeActivity *activity) {
  (void)activity;
  pthread_mutex_lock(&g_lock);
  g_config_dirty = 1;
  pthread_mutex_unlock(&g_lock);
  wake_host();
}

/* entry_thread: host thread entry: runs the application entry point. */
static void *entry_thread(void *unused) {
  (void)unused;
  int rc = tokui_android_entry();
  LOGI("tokui_android_entry returned %d", rc);
  return NULL;
}

/* ANativeActivity_onCreate: nativeActivity creation callback: starts
 * the host thread. */
void ANativeActivity_onCreate(ANativeActivity *activity,
                              void *saved_state,
                              size_t saved_state_size) {
  (void)saved_state; (void)saved_state_size;
  static ANativeActivityCallbacks callbacks;
  memset(&callbacks, 0, sizeof callbacks);
  callbacks.onDestroy = on_destroy;
  callbacks.onResume = on_resume;
  callbacks.onWindowFocusChanged = on_window_focus;
  callbacks.onNativeWindowCreated = on_window_created;
  callbacks.onNativeWindowResized = on_window_resized;
  callbacks.onNativeWindowRedrawNeeded = on_window_resized;
  callbacks.onNativeWindowDestroyed = on_native_window_destroyed;
  callbacks.onInputQueueCreated = on_input_queue_created;
  callbacks.onInputQueueDestroyed = on_input_queue_destroyed;
  callbacks.onConfigurationChanged = on_configuration_changed;
  activity->callbacks = &callbacks;
  g_activity = activity;
  ANativeActivity_setWindowFormat(activity, WINDOW_FORMAT_RGBA_8888);

  pthread_t thread;
  if (pthread_create(&thread, NULL, entry_thread, NULL) == 0)
    pthread_detach(thread);
  else
    LOGI("failed to spawn host thread");
}

/* ---- host contract v2 ----
 * The activity surface is already the whole display;
 * fullscreen here is the immersive window flag
 * (ANativeActivity_setWindowFlags with
 * AWINDOW_FLAG_FULLSCREEN, hiding the status bar),
 * applied synchronously with no confirmation callback
 * in the NDK, so the state confirms on request.
 * Outputs: the single activity display (bounds are the
 * surface in logical points at the density scale;
 * external displays are not exposed to NativeActivity
 * in stage 1). The native file dialog is the Storage
 * Access Framework, which needs an activity-result
 * round trip a pure-C NativeActivity cannot receive
 * (no onActivityResult callback in the NDK); it
 * returns the plain unsupported code until the Java
 * shim planned for soft-keyboard text exists. */
int tokui_host_capabilities(void) {
  return TOKUI_HOST_CAP_FULLSCREEN |
         TOKUI_HOST_CAP_OUTPUTS |
         TOKUI_HOST_CAP_PLACEMENT;
}

/* tokui_host_fullscreen_set: requests host full-screen on an output. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_fullscreen_set(int on, int output_id) {
  if (!g_activity) return TOKUI_HOST_NOT_READY;
  if (output_id < -1 || output_id > 0)
    return TOKUI_HOST_INVALID;
  ANativeActivity_setWindowFlags(
      g_activity, on ? AWINDOW_FLAG_FULLSCREEN : 0,
      on ? 0 : AWINDOW_FLAG_FULLSCREEN);
  if (tokui_v2_fs_set(on ? TOKUI_FS_FULLSCREEN
                         : TOKUI_FS_WINDOWED,
                      on ? 0 : -1)) {
    TokuiHostEvent ev; memset(&ev, 0, sizeof ev);
    ev.type = TOKUI_EV_FULLSCREEN;
    ev.fullscreen_state = tokui_host_fullscreen_state();
    ev.output_id = tokui_host_fullscreen_output();
    ev.scale = g_scale;
    send_event(&ev);
  }
  return TOKUI_HOST_OK;
}

/* tokui_host_output_count: returns how many host outputs there are. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_count(void) {
  return g_window ? 1 : 0;
}
/* tokui_host_output_get: reads one host output description. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_output_get(int index,
                          TokuiHostOutput *out) {
  if (!out || index != 0) return TOKUI_HOST_INVALID;
  if (!g_window) return TOKUI_HOST_NOT_READY;
  memset(out, 0, sizeof *out);
  out->id = 0;
  int scale_milli = (int)(g_scale * 1000.0 + 0.5);
  out->w = tokui_host_logical_size(g_w, scale_milli);
  out->h = tokui_host_logical_size(g_h, scale_milli);
  out->work_w = out->w;
  out->work_h = out->h;
  out->scale = g_scale;
  out->primary = 1;
  out->current = 1;
  memcpy(out->name, "display", 8);
  return TOKUI_HOST_OK;
}
/* tokui_host_window_placement: reads the host window placement. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_placement(TokuiHostPlacement *out) {
  if (!out) return TOKUI_HOST_INVALID;
  if (!g_window) return TOKUI_HOST_NOT_READY;
  memset(out, 0, sizeof *out);
  int scale_milli = (int)(g_scale * 1000.0 + 0.5);
  out->w = tokui_host_logical_size(g_w, scale_milli);
  out->h = tokui_host_logical_size(g_h, scale_milli);
  out->has_position = 1; /* surface origin */
  out->output_id = 0;
  out->scale = g_scale;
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
  return TOKUI_HOST_UNSUPPORTED; /* SAF needs Java shim */
}

/* Window controls: not wired on this host yet. */
int tokui_host_minimize(void) { return -1; }
/* tokui_host_maximize_toggle: toggles the host window between
 * maximised and restored. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_maximize_toggle(void) { return -1; }
/* tokui_host_window_op: performs a host window operation. */
/* UI: host seam — window, clipboard, cursor, and dialog services. */
int tokui_host_window_op(int op) { (void)op; return -1; }
