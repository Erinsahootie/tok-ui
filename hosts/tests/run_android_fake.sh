#!/bin/sh
# Compile android_ndk.c against the fake NDK in android_fake/
# and drive it. Sandbox proof of host logic only -- NOT a
# real NDK compile or device run. See hosts/README.md.
set -e
cd "$(dirname "$0")"
OUT="${TMPDIR:-/tmp}/tokui_android_host_test"
cc -O1 -g -Wall -Wextra -D__ANDROID__ -D__ANDROID_API__=26 \
  -Iandroid_fake -I.. \
  android_fake/fake_ndk.c android_fake/android_host_test.c \
  ../android_ndk.c -o "$OUT" -pthread
timeout 10 "$OUT" back
timeout 10 "$OUT" destroy
timeout 10 "$OUT" rgb565
