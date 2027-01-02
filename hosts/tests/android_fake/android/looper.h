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
/* ALooper_prepare: platform test double for ALooper_prepare. */
ALooper *ALooper_prepare(int);
/* ALooper_addFd: platform test double for ALooper_addFd. */
int ALooper_addFd(ALooper *, int, int, int, ALooper_callbackFunc,
                  void *);
/* ALooper_removeFd: platform test double for ALooper_removeFd. */
int ALooper_removeFd(ALooper *, int);
/* ALooper_pollOnce: platform test double for ALooper_pollOnce. */
int ALooper_pollOnce(int, int *, int *, void **);
/* ALooper_wake: platform test double for ALooper_wake. */
void ALooper_wake(ALooper *);
#endif
