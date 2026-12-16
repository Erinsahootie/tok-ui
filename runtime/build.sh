#!/bin/sh
# Build the tok-ui component runtime: Tok host (embedding tok-js)
# + C host shim. Needs sibling checkouts: ../tok-lang, ../../tok-js
# (override with TOK_LANG / TOK_JS).
set -eu
cd "$(dirname "$0")"
TOK_LANG=${TOK_LANG:-../../tok-lang}
TOK_JS=${TOK_JS:-../../tok-js}
python3 "$TOK_LANG/tokc.py" runtime.tok --target x86_64 -o /tmp/tok-ui-runtime
clang /tmp/tok-ui-runtime.s host_shim.c -lm -o runtime
echo "built runtime/runtime"
