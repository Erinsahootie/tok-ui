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
void ANativeWindow_acquire(ANativeWindow *);
void ANativeWindow_release(ANativeWindow *);
int32_t ANativeWindow_getWidth(ANativeWindow *);
int32_t ANativeWindow_getHeight(ANativeWindow *);
int32_t ANativeWindow_setBuffersGeometry(ANativeWindow *, int32_t,
                                         int32_t, int32_t);
int32_t ANativeWindow_lock(ANativeWindow *, ANativeWindow_Buffer *,
                           void *);
int32_t ANativeWindow_unlockAndPost(ANativeWindow *);
#endif
