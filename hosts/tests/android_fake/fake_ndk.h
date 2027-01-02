/* Fake-NDK test controls: construct windows/queues, inject
 * input, inspect results. Sandbox harness only. */
#ifndef FAKE_NDK_H
#define FAKE_NDK_H
#include <stdint.h>
#include <android/native_activity.h>
#include <android/native_window.h>
#include <android/input.h>

/* fake_window_new: platform test double for fake_window_new. */
ANativeWindow *fake_window_new(int w, int h, int stride_extra,
                               int format);
/* fake_window_bits: platform test double for fake_window_bits. */
const uint8_t *fake_window_bits(ANativeWindow *);
/* fake_window_stride: platform test double for fake_window_stride. */
int fake_window_stride(ANativeWindow *);
/* fake_window_posted: platform test double for fake_window_posted. */
int fake_window_posted(ANativeWindow *);
/* fake_window_refs: platform test double for fake_window_refs. */
int fake_window_refs(ANativeWindow *);

/* fake_queue_new: platform test double for fake_queue_new. */
AInputQueue *fake_queue_new(void);
/* fake_push_key: platform test double for fake_push_key. */
void fake_push_key(AInputQueue *, int action, int code, int meta);
/* fake_push_touch: platform test double for fake_push_touch. */
void fake_push_touch(AInputQueue *, int masked_action, int index,
                     int count, const int *ids, const float *xs,
                     const float *ys, int tool);
/* fake_push_scroll: platform test double for fake_push_scroll. */
void fake_push_scroll(AInputQueue *, float x, float y,
                      float hscroll, float vscroll);
/* fake_set_density: platform test double for fake_set_density. */
void fake_set_density(int dpi);
extern int fake_finish_count;
extern int fake_keyboard_shown; /* -1 unknown, 0 hidden, 1 shown */
extern int fake_window_format;
extern uint32_t fake_window_flags;
#endif
