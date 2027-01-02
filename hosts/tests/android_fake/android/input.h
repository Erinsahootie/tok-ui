/* FAKE android/input.h -- sandbox harness only. Constant
 * values are the real AINPUT/AMOTION values. */
#ifndef FAKE_INPUT_H
#define FAKE_INPUT_H
#include <stddef.h>
#include <stdint.h>
struct AInputEvent;
typedef struct AInputEvent AInputEvent;
struct AInputQueue;
typedef struct AInputQueue AInputQueue;
#include <android/looper.h>
enum { AINPUT_EVENT_TYPE_KEY = 1, AINPUT_EVENT_TYPE_MOTION = 2 };
enum {
  AMOTION_EVENT_ACTION_DOWN = 0, AMOTION_EVENT_ACTION_UP = 1,
  AMOTION_EVENT_ACTION_MOVE = 2, AMOTION_EVENT_ACTION_CANCEL = 3,
  AMOTION_EVENT_ACTION_OUTSIDE = 4,
  AMOTION_EVENT_ACTION_POINTER_DOWN = 5,
  AMOTION_EVENT_ACTION_POINTER_UP = 6,
  AMOTION_EVENT_ACTION_HOVER_MOVE = 7,
  AMOTION_EVENT_ACTION_SCROLL = 8,
  AMOTION_EVENT_ACTION_MASK = 0xff,
  AMOTION_EVENT_ACTION_POINTER_INDEX_MASK = 0xff00,
  AMOTION_EVENT_ACTION_POINTER_INDEX_SHIFT = 8
};
enum {
  AMOTION_EVENT_TOOL_TYPE_UNKNOWN = 0,
  AMOTION_EVENT_TOOL_TYPE_FINGER = 1,
  AMOTION_EVENT_TOOL_TYPE_STYLUS = 2,
  AMOTION_EVENT_TOOL_TYPE_MOUSE = 3,
  AMOTION_EVENT_TOOL_TYPE_ERASER = 4
};
enum {
  AMOTION_EVENT_AXIS_X = 0, AMOTION_EVENT_AXIS_Y = 1,
  AMOTION_EVENT_AXIS_VSCROLL = 9, AMOTION_EVENT_AXIS_HSCROLL = 10
};
enum {
  AMOTION_EVENT_BUTTON_PRIMARY = 1 << 0,
  AMOTION_EVENT_BUTTON_SECONDARY = 1 << 1,
  AMOTION_EVENT_BUTTON_TERTIARY = 1 << 2
};
/* AInputEvent_getType: platform test double for AInputEvent_getType. */
int32_t AInputEvent_getType(const AInputEvent *);
/* AKeyEvent_getAction: platform test double for AKeyEvent_getAction. */
int32_t AKeyEvent_getAction(const AInputEvent *);
/* AKeyEvent_getKeyCode: platform test double for AKeyEvent_getKeyCode. */
int32_t AKeyEvent_getKeyCode(const AInputEvent *);
/* AKeyEvent_getMetaState: platform test double for
 * AKeyEvent_getMetaState. */
int32_t AKeyEvent_getMetaState(const AInputEvent *);
/* AMotionEvent_getAction: platform test double for
 * AMotionEvent_getAction. */
int32_t AMotionEvent_getAction(const AInputEvent *);
/* AMotionEvent_getPointerCount: platform test double for
 * AMotionEvent_getPointerCount. */
size_t AMotionEvent_getPointerCount(const AInputEvent *);
/* AMotionEvent_getPointerId: platform test double for
 * AMotionEvent_getPointerId. */
int32_t AMotionEvent_getPointerId(const AInputEvent *, size_t);
/* AMotionEvent_getToolType: platform test double for
 * AMotionEvent_getToolType. */
int32_t AMotionEvent_getToolType(const AInputEvent *, size_t);
/* AMotionEvent_getX: platform test double for AMotionEvent_getX. */
float AMotionEvent_getX(const AInputEvent *, size_t);
/* AMotionEvent_getY: platform test double for AMotionEvent_getY. */
float AMotionEvent_getY(const AInputEvent *, size_t);
/* AMotionEvent_getAxisValue: platform test double for
 * AMotionEvent_getAxisValue. */
float AMotionEvent_getAxisValue(const AInputEvent *, int32_t, size_t);
/* AMotionEvent_getButtonState: platform test double for
 * AMotionEvent_getButtonState. */
int32_t AMotionEvent_getButtonState(const AInputEvent *);
/* AInputQueue_getEvent: platform test double for AInputQueue_getEvent. */
int32_t AInputQueue_getEvent(AInputQueue *, AInputEvent **);
/* AInputQueue_preDispatchEvent: platform test double for
 * AInputQueue_preDispatchEvent. */
int32_t AInputQueue_preDispatchEvent(AInputQueue *, AInputEvent *);
/* AInputQueue_finishEvent: platform test double for
 * AInputQueue_finishEvent. */
void AInputQueue_finishEvent(AInputQueue *, AInputEvent *, int);
/* AInputQueue_attachLooper: platform test double for
 * AInputQueue_attachLooper. */
void AInputQueue_attachLooper(AInputQueue *, ALooper *, int,
                              ALooper_callbackFunc, void *);
/* AInputQueue_detachLooper: platform test double for
 * AInputQueue_detachLooper. */
void AInputQueue_detachLooper(AInputQueue *);
#endif
