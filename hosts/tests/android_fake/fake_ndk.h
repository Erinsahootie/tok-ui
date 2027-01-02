/* Fake-NDK test controls: construct windows/queues, inject
 * input, inspect results. Sandbox harness only. */
#ifndef FAKE_NDK_H
#define FAKE_NDK_H
#include <stdint.h>
#include <android/native_activity.h>
#include <android/native_window.h>
#include <android/input.h>

ANativeWindow *fake_window_new(int w, int h, int stride_extra,
                               int format);
const uint8_t *fake_window_bits(ANativeWindow *);
int fake_window_stride(ANativeWindow *);
int fake_window_posted(ANativeWindow *);
int fake_window_refs(ANativeWindow *);

AInputQueue *fake_queue_new(void);
void fake_push_key(AInputQueue *, int action, int code, int meta);
void fake_push_touch(AInputQueue *, int masked_action, int index,
                     int count, const int *ids, const float *xs,
                     const float *ys, int tool);
void fake_push_scroll(AInputQueue *, float x, float y,
                      float hscroll, float vscroll);
void fake_set_density(int dpi);
extern int fake_finish_count;
extern int fake_keyboard_shown; /* -1 unknown, 0 hidden, 1 shown */
extern int fake_window_format;
extern uint32_t fake_window_flags;
#endif
