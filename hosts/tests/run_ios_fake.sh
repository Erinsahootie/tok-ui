#!/bin/sh
# Syntax/type-check ios_uikit.m + the host_demo.c iOS seam
# against the stub UIKit headers in ios_fake/. Sandbox proof
# that the code is well-formed Objective-C against the API
# shapes it uses -- NOT an Xcode/SDK compile, signing, or
# device/simulator run. See hosts/README.md.
set -e
cd "$(dirname "$0")"
CLANG="${CLANG:-clang}"
# -D__APPLE__ selects the iOS seam in tokui_host.h/host_demo.c;
# ios_fake/TargetConditionals.h pins TARGET_OS_IOS=1.
# -fobjc-runtime=ios-13.0: ARC needs a non-legacy runtime
# even for syntax-only; no code is generated or linked.
"$CLANG" -x objective-c -fsyntax-only -fobjc-arc -fobjc-runtime=ios-13.0 \
  -Wall -Wextra -D__APPLE__ \
  -Iios_fake -I.. \
  ../ios_uikit.m
"$CLANG" -fsyntax-only -Wall -Wextra -D__APPLE__ \
  -Iios_fake -I.. -I../.. \
  ../host_demo.c
echo "ios fake-header syntax check: OK (stub headers, not the iOS SDK)"
