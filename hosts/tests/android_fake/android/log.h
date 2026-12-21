/* FAKE android/log.h -- sandbox harness only. */
#ifndef FAKE_LOG_H
#define FAKE_LOG_H
enum { ANDROID_LOG_INFO = 4 };
int __android_log_print(int, const char *, const char *, ...);
#endif
