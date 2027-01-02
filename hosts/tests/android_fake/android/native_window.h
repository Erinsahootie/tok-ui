/* FAKE android/native_window.h -- sandbox harness only. */
#ifndef FAKE_NATIVE_WINDOW_H
#define FAKE_NATIVE_WINDOW_H
#include <stdint.h>
struct ANativeWindow;
typedef struct ANativeWindow ANativeWindow;
enum {
  WINDOW_FORMAT_RGBA_8888 = 1,
  WINDOW_FORMAT_RGBX_8888 = 2,
  WINDOW_FORMAT_RGB_565 = 4
};
typedef struct ANativeWindow_Buffer {
  int32_t width, height, stride, format;
  void *bits;
  uint32_t reserved[6];
} ANativeWindow_Buffer;
/* ANativeWindow_acquire: platform test double for
 * ANativeWindow_acquire. */
void ANativeWindow_acquire(ANativeWindow *);
/* ANativeWindow_release: platform test double for
 * ANativeWindow_release. */
void ANativeWindow_release(ANativeWindow *);
/* ANativeWindow_getWidth: platform test double for
 * ANativeWindow_getWidth. */
int32_t ANativeWindow_getWidth(ANativeWindow *);
/* ANativeWindow_getHeight: platform test double for
 * ANativeWindow_getHeight. */
int32_t ANativeWindow_getHeight(ANativeWindow *);
/* ANativeWindow_setBuffersGeometry: platform test double for
 * ANativeWindow_setBuffersGeometry. */
int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *, int32_t,
                                         int32_t, int32_t);
/* ANativeWindow_lock: platform test double for ANativeWindow_lock. */
int32_t ANativeWindow_lock(ANativeWindow *, ANativeWindow_Buffer *,
                           void *);
/* ANativeWindow_unlockAndPost: platform test double for
 * ANativeWindow_unlockAndPost. */
int32_t ANativeWindow_unlockAndPost(ANativeWindow *);
#endif
