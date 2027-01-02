#!/bin/sh
# Build the native clubhouse client: a real Tok program
# (examples/clubhouse.tok, using tokui.tok in-process)
# plus the thin Wayland host shim, which also owns the
# clubhouse HTTP JSON request seam. No browser, no HTML.
#
# Configuration at run time: TOK_CLUBHOUSE_URL (server
# origin) and TOK_CLUBHOUSE_TOKEN (bearer token) from
# the environment, or url=/token= lines in
# ~/.config/tok-ui/clubhouse.conf (chmod 600 when it
# holds a token). The token stays inside the host shim:
# it is never compiled in, displayed, or logged. With
# no token or server configured the application shows a
# labelled offline demo fixture and sending is disabled.
# http:// servers work with the built-in client;
# https:// servers need libcurl development files at
# build time (detected below) and are otherwise
# reported as unsupported, with the demo fixture shown.
#
# Prerequisites (Debian): python3, clang, pkg-config,
# libwayland-dev, libxkbcommon-dev, wayland-protocols,
# libwayland-bin, and a tok-lang checkout beside tok-ui
# (or TOK_LANG=/path/to/tok-lang). Optional:
# libcurl4-openssl-dev for https servers.
set -eu
cd "$(dirname "$0")/.."
TOK_LANG=${TOK_LANG:-../tok-lang}
if [ ! -f "$TOK_LANG/tokc.py" ]; then
  echo "build-clubhouse: tok-lang not found; set TOK_LANG" >&2
  exit 1
fi
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
# Tok app -> assembly (extern fn present: C entry + libc).
python3 "$TOK_LANG/tokc.py" examples/clubhouse.tok \
  --target x86_64 -o "$TMPD/clubhouse"
# Wayland protocol glue for the existing host.
wayland-scanner client-header \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-client-protocol.h"
wayland-scanner private-code \
  /usr/share/wayland-protocols/stable/xdg-shell/xdg-shell.xml \
  "$TMPD/xdg-shell-protocol.c"
CURL_CFLAGS=""
CURL_LIBS=""
if pkg-config --exists libcurl 2>/dev/null; then
  CURL_CFLAGS="-DCB_HAVE_CURL $(pkg-config --cflags libcurl)"
  CURL_LIBS=$(pkg-config --libs libcurl)
  echo "libcurl found: https clubhouse servers enabled"
else
  echo "libcurl not found: https clubhouse servers" \
    "unsupported, http servers and the offline demo" \
    "fixture still work"
fi
clang -O2 -I"$TMPD" -Ihosts $CURL_CFLAGS \
  "$TMPD/clubhouse.s" \
  examples/clubhouse_host.c \
  hosts/linux_wayland.c \
  "$TMPD/xdg-shell-protocol.c" \
  $(pkg-config --cflags --libs wayland-client \
    wayland-cursor xkbcommon) $CURL_LIBS -lm \
  -o clubhouse
echo "built ./clubhouse"
echo "run:      ./clubhouse"
echo "selftest: ./clubhouse --selftest"
echo "show:     ./clubhouse --show"
echo "offline:  ./clubhouse --offline"
