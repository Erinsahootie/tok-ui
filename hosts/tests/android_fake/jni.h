/* FAKE jni.h for the sandbox harness -- NOT the real JNI
 * header. Signatures mirror the real C JNI interface for the
 * functions android_ndk.c uses, so the clipboard code is
 * type-checked here; it is not proof against a real VM. */
#ifndef FAKE_JNI_H
#define FAKE_JNI_H
#include <stdint.h>
typedef int32_t jint;
typedef int64_t jlong;
typedef uint16_t jchar;
typedef jint jsize;
typedef uint8_t jboolean;
struct _jobject;
typedef struct _jobject *jobject;
typedef jobject jclass;
typedef jobject jstring;
struct _jmethodID;
typedef struct _jmethodID *jmethodID;
#define JNI_OK 0
#define JNI_EDETACHED (-2)
#define JNI_VERSION_1_6 0x00010006

typedef const struct JNINativeInterface_ *JNIEnv;
struct JNINativeInterface_ {
  jclass (*FindClass)(JNIEnv *, const char *);
  jmethodID (*GetMethodID)(JNIEnv *, jclass, const char *,
                           const char *);
  jmethodID (*GetStaticMethodID)(JNIEnv *, jclass, const char *,
                                 const char *);
  jobject (*CallObjectMethod)(JNIEnv *, jobject, jmethodID, ...);
  jobject (*CallStaticObjectMethod)(JNIEnv *, jclass, jmethodID,
                                    ...);
  jint (*CallIntMethod)(JNIEnv *, jobject, jmethodID, ...);
  void (*CallVoidMethod)(JNIEnv *, jobject, jmethodID, ...);
  jstring (*NewStringUTF)(JNIEnv *, const char *);
  jstring (*NewString)(JNIEnv *, const jchar *, jsize);
  jsize (*GetStringLength)(JNIEnv *, jstring);
  const jchar *(*GetStringChars)(JNIEnv *, jstring, jboolean *);
  void (*ReleaseStringChars)(JNIEnv *, jstring, const jchar *);
  void (*DeleteLocalRef)(JNIEnv *, jobject);
  jboolean (*ExceptionCheck)(JNIEnv *);
  void (*ExceptionClear)(JNIEnv *);
};

typedef const struct JNIInvokeInterface_ *JavaVM;
struct JNIInvokeInterface_ {
  jint (*GetEnv)(JavaVM *, void **, jint);
  jint (*AttachCurrentThread)(JavaVM *, JNIEnv **, void *);
  jint (*DetachCurrentThread)(JavaVM *);
};
#endif
