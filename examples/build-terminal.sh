#!/bin/sh
# Build the native terminal (stage 4, tabbed): a real
# Tok program
# (examples/terminal.tok, using tokui.tok in-process)
# plus the thin Wayland host shim, which also owns the
# shell sessions (pseudo-terminal via forkpty when
# available, plain pipes otherwise, labelled in the
# window), clipboard, bell, link opening, the
# preferences file, and the optional assistant
# endpoint request. See docs/terminal.md.
# No browser, no HTML.
#
# The assistant is local-first: with no configuration it
# uses deterministic local heuristics and sends nothing
# anywhere. Setting TOK_UI_AI_URL (and optionally
# TOK_UI_AI_KEY, a bearer key read from the environment
# only) enables an endpoint that is contacted only when
# the user explicitly asks the assistant for help.
# http:// endpoints work with the built-in client;
# https:// endpoints need libcurl development files at
# build time (detected below) and are otherwise reported
# as unsupported, with local heuristics used instead.
# Suggestions never run automatically: they open a
# confirmation dialog showing the exact command.
#
# Prerequisites (Debian): python3, clang, pkg-config,
# libwayland-dev, libxkbcommon-dev, wayland-protocols,
# libwayland-bin, and a tok-lang checkout beside tok-ui
# (or TOK_LANG=/path/to/tok-lang). Optional:
# libcurl4-openssl-dev for https assistant endpoints.
set -eu
cd "$(dirname "$0")/.."
TOK_LANG=${TOK_LANG:-../tok-lang}
if [ ! -f "$TOK_LANG/tokc.py" ]; then
  echo "build-terminal: tok-lang not found; set TOK_LANG" >&2
  exit 1
fi
TMPD=$(mktemp -d)
trap 'rm -rf "$TMPD"' EXIT
# Tok app -> assembly (extern fn present: C entry + libc).
# --arena-mib 96: the tokui pools alone use most of the
# default 64 MiB arena; eight tab scrollbacks need the
# headroom (80 MiB passes the self-test; 96 leaves margin).
python3 "$TOK_LANG/tokc.py" examples/terminal.tok \
  --target x86_64 --arena-mib 96 -o "$TMPD/terminal"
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
  CURL_CFLAGS="-DTM_HAVE_CURL $(pkg-config --cflags libcurl)"
  CURL_LIBS=$(pkg-config --libs libcurl)
  echo "libcurl found: https assistant endpoints enabled"
else
  echo "libcurl not found: https assistant endpoints" \
    "unsupported, local heuristics and http endpoints" \
    "still work"
fi
clang -O2 -I"$TMPD" -Ihosts $CURL_CFLAGS \
  "$TMPD/terminal.s" \
  examples/terminal_host.c \
  hosts/linux_wayland.c \
  "$TMPD/xdg-shell-protocol.c" \
  $(pkg-config --cflags --libs wayland-client \
    wayland-cursor xkbcommon) $CURL_LIBS -lm -lutil \
  -o terminal
echo "built ./terminal"
echo "run:      ./terminal"
echo "selftest: ./terminal --selftest"
echo "show:     ./terminal --show"
echo "draft:    ./terminal --draft \"list files\""
