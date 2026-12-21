#!/bin/sh
# Build the tok-ui component runtime: Tok host (embedding tok-js)
# + tokui library object (../tokui_lib.tok, --lib, own arena)
# + C host shim. Needs sibling checkouts: ../tok-lang, ../../tok-js
# (override with TOK_LANG / TOK_JS).
set -eu
cd "$(dirname "$0")"
TOK_LANG=${TOK_LANG:-../../tok-lang}
TOK_JS=${TOK_JS:-../../tok-js}
# 512 MiB arena: tok-js pools outgrew the 64 MiB default
# (2026-12-16: runtime trapped "arena exhausted" before
# first frame). BSS only.
python3 "$TOK_LANG/tokc.py" runtime.tok --target x86_64 \
    --arena-mib 512 -o /tmp/tok-ui-runtime
python3 "$TOK_LANG/tokc.py" ../tokui_lib.tok --target x86_64 --lib -o /tmp/tok-ui-tokui-lib
# Both objects define tok_init (the host program's and the
# --lib object's global initialisers); rename the library's
# so both run -- its exports auto-call the renamed init.
sed -i 's/tok_init/tokui_tok_init/g' /tmp/tok-ui-tokui-lib.s
clang /tmp/tok-ui-runtime.s /tmp/tok-ui-tokui-lib.s host_shim.c -lm -o runtime
echo "built runtime/runtime"
