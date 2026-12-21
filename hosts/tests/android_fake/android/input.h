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
int32_t AInputEvent_getType(const AInputEvent *);
int32_t AKeyEvent_getAction(const AInputEvent *);
int32_t AKeyEvent_getKeyCode(const AInputEvent *);
int32_t AKeyEvent_getMetaState(const AInputEvent *);
int32_t AMotionEvent_getAction(const AInputEvent *);
size_t AMotionEvent_getPointerCount(const AInputEvent *);
int32_t AMotionEvent_getPointerId(const AInputEvent *, size_t);
int32_t AMotionEvent_getToolType(const AInputEvent *, size_t);
float AMotionEvent_getX(const AInputEvent *, size_t);
float AMotionEvent_getY(const AInputEvent *, size_t);
float AMotionEvent_getAxisValue(const AInputEvent *, int32_t, size_t);
int32_t AMotionEvent_getButtonState(const AInputEvent *);
int32_t AInputQueue_getEvent(AInputQueue *, AInputEvent **);
int32_t AInputQueue_preDispatchEvent(AInputQueue *, AInputEvent *);
void AInputQueue_finishEvent(AInputQueue *, AInputEvent *, int);
void AInputQueue_attachLooper(AInputQueue *, ALooper *, int,
                              ALooper_callbackFunc, void *);
void AInputQueue_detachLooper(AInputQueue *);
#endif
