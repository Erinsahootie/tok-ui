#!/bin/sh
# tok-ui real-host proof: Android (NDK + device).
# Compile-proves the NativeActivity host with a real NDK
# (the sandbox fake-NDK harness is logic proof only).
# Device proof is honestly BLOCKED until Tok can emit an
# aarch64 object for the demo .so (no aarch64-linux target
# yet) or a host app supplies render/event: this script
# says so and fails, unless TOKUI_PROOF_COMPILE_ONLY=1
# accepts the NDK compile proof alone, labelled as such.
#   ANDROID_NDK_HOME=/path/to/ndk sh hosts/proof/proof-android.sh
# Evidence: whole output + adb device line; later, photo
# of the demo on device (touch, rotation, clipboard).
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF android: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
echo "PROOF android: $(uname -srm 2>/dev/null || echo unknown)"
NDK="${ANDROID_NDK_HOME:-${ANDROID_NDK_ROOT:-}}"
[ -n "$NDK" ] && [ -f "$NDK/build/cmake/android.toolchain.cmake" ] \
  || fail "real NDK not found (set ANDROID_NDK_HOME); fake-NDK harness is not this proof"
command -v cmake >/dev/null 2>&1 || fail "cmake not found"
OUT="${TOKUI_PROOF_OUT:-/tmp/tokui-proof-android}"
cmake -S hosts/android -B "$OUT" \
  -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24 \
  || fail "NDK cmake configure failed"
cmake --build "$OUT" || fail "NDK host build failed"
echo "PROOF android: host library built with real NDK"
if command -v adb >/dev/null 2>&1; then
  adb devices || true
else
  echo "PROOF android: adb not found (device proof needs it)"
fi
if [ -n "${TOKUI_LIB_OBJ:-}" ]; then
  echo "PROOF android: TOKUI_LIB_OBJ set -- rebuild demo .so + package APK, then adb install (see CHECKLISTS.md)"
else
  echo "PROOF android: BLOCKED for device demo: no aarch64 libtokui object (Tok aarch64-linux target does not exist yet)"
  [ "${TOKUI_PROOF_COMPILE_ONLY:-0}" = "1" ] \
    || fail "compile proof done, device proof blocked (set TOKUI_PROOF_COMPILE_ONLY=1 to accept compile-only)"
  echo "PROOF android: compile-only proof accepted by env flag"
fi
echo "COMPLETED SUCCESS!!!"
