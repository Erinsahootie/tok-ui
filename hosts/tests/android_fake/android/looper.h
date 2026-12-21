/* FAKE android/looper.h -- sandbox harness only. */
#ifndef FAKE_LOOPER_H
#define FAKE_LOOPER_H
struct ALooper;
typedef struct ALooper ALooper;
enum {
  ALOOPER_PREPARE_ALLOW_NON_CALLBACKS = 1 << 0,
  ALOOPER_EVENT_INPUT = 1 << 0
};
typedef int (*ALooper_callbackFunc)(int, int, void *);
ALooper *ALooper_prepare(int);
int ALooper_addFd(ALooper *, int, int, int, ALooper_callbackFunc,
                  void *);
int ALooper_removeFd(ALooper *, int);
int ALooper_pollOnce(int, int *, int *, void **);
void ALooper_wake(ALooper *);
#endif
