#!/bin/sh
# tok-ui real-host proof: iPhone/iPadOS (Xcode SDK).
# Compile-proves the UIKit host against the real SDK
# (iphoneos arm64 + simulator; the sandbox stub-header
# harness is syntax proof only). Signed device proof
# needs a signing team + bundle id and an arm64 libtokui
# object (Tok has no arm64-ios target yet): this script
# says so and fails, unless TOKUI_PROOF_COMPILE_ONLY=1
# accepts the SDK compile proof alone, labelled as such.
#   sh hosts/proof/proof-ios.sh
# Evidence: whole output; later, photo on device
# (touch, rotation, safe area, both keyboards, clipboard).
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF ios: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
[ "$(uname -s)" = "Darwin" ] || fail "not macOS (uname=$(uname -s)); iOS proof needs a Mac with Xcode"
command -v xcrun >/dev/null 2>&1 || fail "xcrun not found (install Xcode)"
echo "PROOF ios: $(xcodebuild -version 2>/dev/null | head -n 1 || echo Xcode unknown)"
OUT="${TOKUI_PROOF_OUT:-/tmp/tokui-proof-ios}"
mkdir -p "$OUT" || fail "cannot create $OUT"
xcrun --sdk iphoneos clang -arch arm64 -O2 -Wall -Wextra \
  -fobjc-arc -c hosts/ios_uikit.m -o "$OUT/ios_uikit_device.o" \
  || fail "UIKit host compile failed (iphoneos arm64)"
xcrun --sdk iphoneos clang -arch arm64 -O2 -Wall -Wextra \
  -c hosts/host_demo.c -o "$OUT/host_demo_device.o" \
  || fail "host demo compile failed (iphoneos arm64)"
xcrun --sdk iphonesimulator clang -arch arm64 -O2 \
  -Wall -Wextra -fobjc-arc -c hosts/ios_uikit.m \
  -o "$OUT/ios_uikit_sim.o" \
  || fail "UIKit host compile failed (simulator)"
echo "PROOF ios: host compiles against real SDK (device + simulator)"
echo "PROOF ios: BLOCKED for signed device demo: needs signing team + bundle id, and an arm64 libtokui object (Tok arm64-ios target does not exist yet)"
[ "${TOKUI_PROOF_COMPILE_ONLY:-0}" = "1" ] \
  || fail "compile proof done, device proof blocked (set TOKUI_PROOF_COMPILE_ONLY=1 to accept compile-only)"
echo "PROOF ios: compile-only proof accepted by env flag"
echo "COMPLETED SUCCESS!!!"
