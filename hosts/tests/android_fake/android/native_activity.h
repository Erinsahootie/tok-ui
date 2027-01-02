/* FAKE android/native_activity.h -- sandbox harness only,
 * NOT the NDK. Field order/signatures mirror the real header
 * for what android_ndk.c touches. */
#ifndef FAKE_NATIVE_ACTIVITY_H
#define FAKE_NATIVE_ACTIVITY_H
#include <stddef.h>
#include <stdint.h>
#include <jni.h>
struct AAssetManager;
struct AInputQueue;
struct ANativeWindow;
struct ANativeActivity;
typedef struct ANativeActivityCallbacks {
  void (*onStart)(struct ANativeActivity *);
  void (*onResume)(struct ANativeActivity *);
  void *(*onSaveInstanceState)(struct ANativeActivity *, size_t *);
  void (*onPause)(struct ANativeActivity *);
  void (*onStop)(struct ANativeActivity *);
  void (*onDestroy)(struct ANativeActivity *);
  void (*onWindowFocusChanged)(struct ANativeActivity *, int);
  void (*onNativeWindowCreated)(struct ANativeActivity *,
                                struct ANativeWindow *);
  void (*onNativeWindowResized)(struct ANativeActivity *,
                                struct ANativeWindow *);
  void (*onNativeWindowRedrawNeeded)(struct ANativeActivity *,
                                     struct ANativeWindow *);
  void (*onNativeWindowDestroyed)(struct ANativeActivity *,
                                  struct ANativeWindow *);
  void (*onInputQueueCreated)(struct ANativeActivity *,
                              struct AInputQueue *);
  void (*onInputQueueDestroyed)(struct ANativeActivity *,
                                struct AInputQueue *);
  void (*onContentRectChanged)(struct ANativeActivity *, void *);
  void (*onConfigurationChanged)(struct ANativeActivity *);
  void (*onLowMemory)(struct ANativeActivity *);
} ANativeActivityCallbacks;
typedef struct ANativeActivity {
  ANativeActivityCallbacks *callbacks;
  JavaVM *vm;
  JNIEnv *env;
  jobject clazz;
  const char *internalDataPath;
  const char *externalDataPath;
  int32_t sdkVersion;
  void *instance;
  struct AAssetManager *assetManager;
  const char *obbPath;
} ANativeActivity;
enum {
  ANATIVEACTIVITY_SHOW_SOFT_INPUT_IMPLICIT = 0x0001,
  ANATIVEACTIVITY_SHOW_SOFT_INPUT_FORCED = 0x0002,
  ANATIVEACTIVITY_HIDE_SOFT_INPUT_IMPLICIT_ONLY = 0x0001,
  ANATIVEACTIVITY_HIDE_SOFT_INPUT_NOT_ALWAYS = 0x0002
};
/* ANativeActivity_onCreate: nativeActivity creation callback: starts
 * the host thread. */
void ANativeActivity_onCreate(ANativeActivity *, void *, size_t);
/* ANativeActivity_finish: platform test double for
 * ANativeActivity_finish. */
void ANativeActivity_finish(ANativeActivity *);
/* ANativeActivity_setWindowFormat: platform test double for
 * ANativeActivity_setWindowFormat. */
void ANativeActivity_setWindowFormat(ANativeActivity *, int32_t);
enum { AWINDOW_FLAG_FULLSCREEN = 0x00000400 };
/* ANativeActivity_setWindowFlags: platform test double for
 * ANativeActivity_setWindowFlags. */
void ANativeActivity_setWindowFlags(ANativeActivity *,
                                    uint32_t add,
                                    uint32_t remove);
/* ANativeActivity_showSoftInput: platform test double for
 * ANativeActivity_showSoftInput. */
void ANativeActivity_showSoftInput(ANativeActivity *, uint32_t);
/* ANativeActivity_hideSoftInput: platform test double for
 * ANativeActivity_hideSoftInput. */
void ANativeActivity_hideSoftInput(ANativeActivity *, uint32_t);
#endif
