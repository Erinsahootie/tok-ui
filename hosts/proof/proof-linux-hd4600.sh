#!/bin/sh
# tok-ui real-host proof: Linux + Intel HD 4600 (Joel's box).
# Proves the wgpu painter runs on the real HD 4600, not a
# software adapter. Erin's rule: hardware GPU everywhere;
# software only as an honest, loudly logged fallback --
# so NO ADAPTER, llvmpipe or SwiftShader is a FAILED
# proof here, never a pass. Run from anywhere:
#   sh hosts/proof/proof-linux-hd4600.sh
#   TOKUI_PROOF_QUICK=1 sh hosts/proof/proof-linux-hd4600.sh
#     (skip cargo test, paint proof only)
#   TOKUI_PROOF_ANY_GPU=1 ... (accept any non-software GPU;
#     default requires the HD 4600 by name)
# Evidence to keep: this whole output (adapter line) +
# a photo of out.ppm beside demo.png. See CHECKLISTS.md.
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF linux-hd4600: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
echo "PROOF linux-hd4600: $(uname -srm 2>/dev/null || echo unknown)"
command -v cargo >/dev/null 2>&1 || PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null 2>&1 || fail "cargo not found (install Rust first)"
ls /dev/dri/card* >/dev/null 2>&1 || echo "PROOF linux-hd4600: note: no /dev/dri/card* visible"
if command -v glxinfo >/dev/null 2>&1; then
  glxinfo -B 2>/dev/null | grep -i "renderer\|vendor" || true
fi
# Draw list input: reuse demo.tdl, else build CLI + emit it.
if [ ! -f demo.tdl ]; then
  [ -x ./tokui ] || bash build.sh cli || fail "tokui CLI build failed"
  ./tokui demo.tui --drawbin demo.tdl --w 960 --h 640 \
    || fail "demo.tdl emit failed"
fi
OUT="${TOKUI_PROOF_OUT:-/tmp/tokui-proof-hd4600.ppm}"
LOG=$(mktemp)
echo "PROOF linux-hd4600: painting demo.tdl via wgpu -> $OUT"
(cd crates/tokui-wgpu && cargo run --offline --example \
  paint_tdl -- ../../demo.tdl "$OUT") >"$LOG" 2>&1
rc=$?
cat "$LOG"
[ "$rc" -eq 0 ] || fail "paint_tdl exited $rc (no adapter = loud CPU fallback, not a GPU proof)"
grep -q "GPU painter:" "$LOG" || fail "no adapter line in output"
if grep -qi "NO ADAPTER\|llvmpipe\|swiftshader\|software" "$LOG"; then
  fail "software/no adapter named in log -- not hardware proof"
fi
if [ "${TOKUI_PROOF_ANY_GPU:-0}" != "1" ]; then
  grep -qi "HD Graphics 4600\|HD 4600" "$LOG" \
    || fail "adapter line does not name the HD 4600 (set TOKUI_PROOF_ANY_GPU=1 for another real GPU)"
fi
[ -s "$OUT" ] || fail "output ppm missing/empty: $OUT"
command -v sha256sum >/dev/null 2>&1 && sha256sum "$OUT"
if [ "${TOKUI_PROOF_QUICK:-0}" != "1" ]; then
  echo "PROOF linux-hd4600: cargo test (wgpu crate)"
  (cd crates/tokui-wgpu && cargo test --offline) \
    || fail "tokui-wgpu cargo test failed"
fi
rm -f "$LOG"
echo "PROOF linux-hd4600: adapter named above, ppm at $OUT"
echo "COMPLETED SUCCESS!!!"
