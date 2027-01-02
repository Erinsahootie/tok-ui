#!/bin/sh
# Build the native file manager: a real Tok program
# (examples/file-manager.tok, using tokui.tok in-process)
# plus the thin Wayland host shim, which performs the
# filesystem operations. No browser, no HTML.
# SPDX-License-Identifier: GPL-3.0-or-later
#
# Prerequisites (Debian): python3, clang, pkg-config,
# libwayland-dev, libxkbcommon-dev, wayland-protocols,
# libwayland-bin, and a tok-lang checkout beside tok-ui
# (or TOK_LANG=/path/to/tok-lang).
set -eu
cd "$(dirname "$0")/.."
TOK_LANG=${TOK_LANG:-../tok-lang}
if [ ! -f "$TOK_LANG/tokc.py" ]; then
  echo "build-file-manager: tok-lang not found; set TOK_LANG" >&2
  exit 1
fi
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
# Tok app -> assembly (extern fn present: C entry + libc).
# --arena-mib 128: the tokui pools alone use most of the
# default 64 MiB arena; the file manager needs headroom.
python3 "$TOK_LANG/tokc.py" examples/file-manager.tok \
  --target x86_64 --arena-mib 128 -o "$TMPD/file-manager"
# Wayland protocol glue for the existing host.
wayland-scanner client-header \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-client-protocol.h"
wayland-scanner private-code \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-protocol.c"
clang -O2 -I"$TMPD" -Ihosts \
  "$TMPD/file-manager.s" \
  examples/file_manager_host.c \
  hosts/linux_wayland.c \
  "$TMPD/xdg-shell-protocol.c" \
  $(pkg-config --cflags --libs wayland-client \
    wayland-cursor xkbcommon) -lm \
  -o file-manager
echo "built ./file-manager"
echo "run:      ./file-manager"
echo "selftest: ./file-manager --selftest"
echo "list:     ./file-manager --list"
