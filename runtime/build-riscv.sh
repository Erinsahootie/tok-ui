#!/bin/sh
# Build the tok-ui component runtime for riscv64-linux
# (rustos guest): static musl binary, tok-js interpreter only
# (the JIT emits x86-64; host_shim.c rt_jit_supported() is 0
# off x86-64 and runtime.tok disables the JIT before jsInit).
#
# Needs sibling checkouts: ../../tok-lang, ../../tok-js
# (override TOK_LANG / TOK_JS) and a RISC-V musl cross
# compiler. On the reference machine's box that is
#   /opt/riscv64-linux-musl-cross/bin/riscv64-linux-musl-gcc
# (override RISCV_CC). If the gcc driver cannot run but its
# sysroot is present (sandbox: musl.cc host binaries are
# 32-bit and die on seccomp), set RISCV_SYSROOT to the
# toolchain's riscv64-linux-musl directory and this script
# links with clang+ld.lld against that sysroot instead.
set -eu
cd "$(dirname "$0")"
TOK_LANG=${TOK_LANG:-../../tok-lang}
TOK_JS=${TOK_JS:-../../tok-js}
OUT=${OUT:-tok-ui-runtime}
WORK=${WORK:-/tmp/tok-ui-runtime-riscv}
mkdir -p "$WORK"

# Host program (runtime.tok + embedded tok-js), C entry main
# because extern fn is present; 512 MiB arena (tok-js pools).
python3 "$TOK_LANG/tokc.py" runtime.tok --target riscv64-linux \
    --arena-mib 512 -o "$WORK/runtime"
# tokui library object (--lib, own arena), same target.
python3 "$TOK_LANG/tokc.py" ../tokui_lib.tok \
    --target riscv64-linux --lib -o "$WORK/tokui-lib"
# Both objects define tok_init; rename the library's so both
# global initialisers run (see build.sh).
sed -i 's/tok_init/tokui_tok_init/g' "$WORK/tokui-lib.s"

if [ -n "${RISCV_SYSROOT:-}" ]; then
    # clang + ld.lld against a musl sysroot (no gcc driver).
    GCCLIB=$(echo "$RISCV_SYSROOT"/../lib/gcc/riscv64-linux-musl/*)
    clang --target=riscv64-unknown-linux-musl \
        --sysroot="$RISCV_SYSROOT" -B"$GCCLIB" -L"$GCCLIB" \
        -march=rv64imfd -mabi=lp64d -O2 -static -fuse-ld=lld \
        "$WORK/runtime.s" "$WORK/tokui-lib.s" host_shim.c \
        -lm -o "$OUT"
else
    RISCV_CC=${RISCV_CC:-/opt/riscv64-linux-musl-cross/bin/riscv64-linux-musl-gcc}
    if [ ! -x "$RISCV_CC" ]; then
        RISCV_CC=$(command -v riscv64-linux-musl-gcc || true)
    fi
    if [ -z "$RISCV_CC" ] || [ ! -x "$RISCV_CC" ]; then
        echo "build-riscv: no riscv64-linux-musl-gcc found" >&2
        echo "  set RISCV_CC, or RISCV_SYSROOT for clang+lld" >&2
        exit 1
    fi
    "$RISCV_CC" -march=rv64imfd -mabi=lp64d -O2 -static \
        "$WORK/runtime.s" "$WORK/tokui-lib.s" host_shim.c \
        -lm -o "$OUT"
fi
echo "built $OUT ($(wc -c < "$OUT") bytes, riscv64-linux static)"
