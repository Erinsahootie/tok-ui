#!/bin/sh
# tok-ui target-host validation: Linux/Wayland host
# (clipboard, cursor, integer output scale, key repeat).
# Builds hosts/proof/wayland_probe.c against
# hosts/linux_wayland.c -- no libtokui object needed --
# then runs it interactively in the current Wayland
# session. The probe logs plain PROBE PASS/FAIL/INFO
# lines; cursor shapes, pasting into another application,
# and scale sharpness are human observations recorded in
# CHECKLISTS.md. This script never passes on compile
# alone unless explicitly asked:
#   sh hosts/proof/proof-linux-wayland.sh
#   TOKUI_PROOF_COMPILE_ONLY=1 sh hosts/proof/proof-linux-wayland.sh
#     (build only, labelled compile-only; proves nothing
#     about the compositor)
# Prerequisites are checked first and named when missing;
# nothing is installed. Evidence to keep: this whole
# output, the probe lines, and the checklist answers.
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF linux-wayland: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
echo "PROOF linux-wayland: $(uname -srm 2>/dev/null || echo unknown)"
echo "PROOF linux-wayland: session=${XDG_SESSION_TYPE:-unset} display=${WAYLAND_DISPLAY:-unset} desktop=${XDG_CURRENT_DESKTOP:-unset}"

command -v cc >/dev/null 2>&1 || fail "cc not found (install a C compiler first)"
command -v pkg-config >/dev/null 2>&1 || fail "pkg-config not found"
for pkg in wayland-client wayland-cursor xkbcommon; do
  pkg-config --exists "$pkg" \
    || fail "pkg-config package $pkg missing (install its -dev package first)"
  echo "PROOF linux-wayland: $pkg $(pkg-config --modversion "$pkg")"
done
command -v wayland-scanner >/dev/null 2>&1 \
  || fail "wayland-scanner not found (install wayland-protocols / libwayland-bin first)"
XDG_XML=""
for cand in \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  /usr/local/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml; do
  if [ -f "$cand" ]; then XDG_XML="$cand"; break; fi
done
[ -n "$XDG_XML" ] \
  || fail "xdg-shell.xml not found (install wayland-protocols first)"
echo "PROOF linux-wayland: xdg-shell.xml at $XDG_XML"

OUT="${TOKUI_PROOF_OUT:-/tmp/tokui-proof-wayland}"
mkdir -p "$OUT" || fail "cannot create output dir $OUT"
wayland-scanner client-header "$XDG_XML" \
  "$OUT/xdg-shell-client-protocol.h" \
  || fail "wayland-scanner client-header failed"
wayland-scanner private-code "$XDG_XML" \
  "$OUT/xdg-shell-protocol.c" \
  || fail "wayland-scanner private-code failed"
echo "PROOF linux-wayland: building probe -> $OUT/wayland-probe"
# shellcheck disable=SC2046
cc -O2 -Wall -Wextra -I"$OUT" \
  hosts/proof/wayland_probe.c hosts/linux_wayland.c \
  "$OUT/xdg-shell-protocol.c" -o "$OUT/wayland-probe" \
  $(pkg-config --cflags --libs wayland-client \
    wayland-cursor xkbcommon) -lm \
  || fail "probe build failed (see compiler output above)"
echo "PROOF linux-wayland: probe built"

# Host contract tests (pure helpers: cursor names, MIME
# rank, scale clamp, repeat timing) run anywhere.
cc -O2 -Wall -Wextra hosts/tests/host_contract_test.c \
  -o "$OUT/host_contract_test" \
  || fail "host contract test build failed"
"$OUT/host_contract_test" || fail "host contract tests failed"

if [ "${TOKUI_PROOF_COMPILE_ONLY:-0}" = "1" ]; then
  echo "PROOF linux-wayland: COMPILE-ONLY run; no compositor was contacted and no Wayland behaviour is validated"
  echo "COMPLETED SUCCESS!!!"
  exit 0
fi

[ -n "${WAYLAND_DISPLAY:-}" ] \
  || fail "WAYLAND_DISPLAY is unset: run this inside a Wayland session, not X11/SSH/tty"
case "${XDG_SESSION_TYPE:-}" in
  ""|wayland) ;;
  *) echo "PROOF linux-wayland: note: XDG_SESSION_TYPE=${XDG_SESSION_TYPE}, continuing because WAYLAND_DISPLAY is set" ;;
esac

echo "PROOF linux-wayland: launching probe; in its window press, one at a time:"
echo "PROOF linux-wayland:   C = copy known string (then paste into another app / wl-paste)"
echo "PROOF linux-wayland:   V = read clipboard back and compare"
echo "PROOF linux-wayland:   1-6 = cursors arrow/text/pointer/resize-ns/resize-ew/wait (observe shape)"
echo "PROOF linux-wayland:   hold A about two seconds, release (repeat count is logged)"
echo "PROOF linux-wayland:   resize the window; move it between outputs if scales differ"
echo "PROOF linux-wayland:   Esc or Q = quit with summary"
"$OUT/wayland-probe"
rc=$?
[ "$rc" -eq 0 ] || fail "probe exited $rc (see PROBE FAIL lines above)"
echo "PROOF linux-wayland: probe exited cleanly; complete the Wayland section of CHECKLISTS.md with the lines above"
echo "COMPLETED SUCCESS!!!"
