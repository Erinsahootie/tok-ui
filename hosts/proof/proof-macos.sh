#!/bin/sh
# tok-ui real-host proof: macOS (Intel or Apple Silicon).
# Compile-proves the Cocoa host + contract tests on a real
# Mac, and links/runs the demo when a tokui_lib object for
# this arch is present (../tokui_lib.s from tokc
# --target x86_64-macos / arm64-macos). arm64-macos Tok
# codegen is cross-built, never executed -- first Apple
# Silicon run is exactly what this script is for.
#   sh hosts/proof/proof-macos.sh
# Evidence: whole output + photo of the demo window.
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF macos: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
[ "$(uname -s)" = "Darwin" ] || fail "not macOS (uname=$(uname -s)); run on a Mac"
echo "PROOF macos: $(uname -srm) arch=$(uname -m)"
command -v clang >/dev/null 2>&1 || fail "clang not found (xcode-select --install)"
xcode-select -p >/dev/null 2>&1 || fail "Xcode command line tools not selected"
OUT="${TOKUI_PROOF_OUT:-/tmp/tokui-proof-macos}"
mkdir -p "$OUT" || fail "cannot create $OUT"
clang -O2 -Wall -Wextra hosts/tests/host_contract_test.c \
  -o "$OUT/host_contract_test" || fail "contract test compile failed"
"$OUT/host_contract_test" || fail "contract tests failed"
clang -O2 -Wall -Wextra -c hosts/macos_cocoa.m \
  -o "$OUT/macos_cocoa.o" || fail "Cocoa host compile failed"
clang -O2 -Wall -Wextra -c hosts/host_demo.c \
  -o "$OUT/host_demo.o" || fail "host demo compile failed"
echo "PROOF macos: host + contract compile OK"
if [ -f tokui_lib.s ]; then
  clang -O2 hosts/host_demo.c hosts/macos_cocoa.m tokui_lib.s \
    -framework Cocoa -o "$OUT/tokui-demo" \
    || fail "demo link failed"
  echo "PROOF macos: demo linked: $OUT/tokui-demo"
  echo "PROOF macos: run it, click/type, Esc quits; photo the window"
else
  echo "PROOF macos: no tokui_lib.s -- compile proof only."
  echo "PROOF macos: build one: tokc tokui_lib.tok --lib --target $(uname -m | sed 's/arm64/arm64-macos/;s/x86_64/x86_64-macos/')"
  [ "${TOKUI_PROOF_COMPILE_ONLY:-0}" = "1" ] \
    || fail "demo not linked (set TOKUI_PROOF_COMPILE_ONLY=1 to accept compile-only proof)"
fi
echo "COMPLETED SUCCESS!!!"
