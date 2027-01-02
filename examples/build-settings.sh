#!/bin/sh
# Build the native settings app: a real Tok program
# (examples/settings.tok, using tokui.tok in-process)
# plus the thin Wayland host shim, which also answers
# the configuration-path/read/write and system
# appearance queries. No browser, no HTML.
#
# Prerequisites (Debian): python3, clang, pkg-config,
# libwayland-dev, libxkbcommon-dev, wayland-protocols,
# libwayland-bin, and a tok-lang checkout beside tok-ui
# (or TOK_LANG=/path/to/tok-lang).
set -eu
cd "$(dirname "$0")/.."
TOK_LANG=${TOK_LANG:-../tok-lang}
if [ ! -f "$TOK_LANG/tokc.py" ]; then
  echo "build-settings: tok-lang not found; set TOK_LANG" >&2
  exit 1
fi
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
# Tok app -> assembly (extern fn present: C entry + libc).
python3 "$TOK_LANG/tokc.py" examples/settings.tok \
  --target x86_64 -o "$TMPD/settings"
# Wayland protocol glue for the existing host.
wayland-scanner client-header \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-client-protocol.h"
wayland-scanner private-code \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-protocol.c"
clang -O2 -I"$TMPD" -Ihosts \
  "$TMPD/settings.s" \
  examples/settings_host.c \
  hosts/linux_wayland.c \
  "$TMPD/xdg-shell-protocol.c" \
  $(pkg-config --cflags --libs wayland-client \
    wayland-cursor xkbcommon) -lm \
  -o settings
echo "built ./settings"
echo "run:      ./settings"
echo "selftest: ./settings --selftest"
echo "show:     ./settings --show"
