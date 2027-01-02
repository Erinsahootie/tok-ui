#!/bin/sh
# tok-ui target-host validation: Linux + Intel HD 4600
# (reference system). Proves the wgpu painter runs on the
# physical HD 4600, not a software adapter: hardware GPU
# rendering is required on the reference system, and
# software rendering is only an explicitly logged
# fallback, so NO ADAPTER, llvmpipe or SwiftShader is a
# failed validation here, never a pass.
#
# Steps, in order: (1) gpu_validate synthetic-scene checks
# (adapter, identity, scale/composite, clip, glyph, image,
# timed renders), (2) paint demo.tdl on the GPU and diff
# it pixel-by-pixel against the CPU reference painter
# (hosts/proof/ppm_diff.py), (3) scaled/offset paint with
# dimension check, (4) wgpu crate tests.
#   sh hosts/proof/proof-linux-hd4600.sh
#   TOKUI_PROOF_QUICK=1 sh hosts/proof/proof-linux-hd4600.sh
#     (skip cargo test)
#   TOKUI_PROOF_ANY_GPU=1 ... (accept any non-software GPU;
#     default requires the HD 4600 by name)
# Evidence to keep: this whole output (adapter line,
# GPU-VALIDATE lines, PPM-DIFF line) plus the captured
# image. See CHECKLISTS.md. In an environment without a
# GPU this script is expected to fail with the explicit
# fallback diagnostic; that is not a defect.
set -u
cd "$(dirname "$0")/../.." || exit 1
fail() { echo "PROOF linux-hd4600: $1"; echo "COMPLETELY FAILED!!!"; exit 1; }
echo "PROOF linux-hd4600: $(uname -srm 2>/dev/null || echo unknown)"
command -v cargo >/dev/null 2>&1 || PATH="$HOME/.cargo/bin:$PATH"
command -v cargo >/dev/null 2>&1 || fail "cargo not found (install Rust first)"
command -v python3 >/dev/null 2>&1 || fail "python3 not found (needed for ppm_diff.py)"
ls /dev/dri/card* >/dev/null 2>&1 || echo "PROOF linux-hd4600: note: no /dev/dri/card* visible"
if command -v glxinfo >/dev/null 2>&1; then
  glxinfo -B 2>/dev/null | grep -i "renderer\|vendor" || true
fi

OUTDIR="${TOKUI_PROOF_OUTDIR:-/tmp/tokui-proof-hd4600}"
case "$OUTDIR" in /*) ;; *) OUTDIR="$(pwd)/$OUTDIR" ;; esac
mkdir -p "$OUTDIR" || fail "cannot create output dir $OUTDIR"
OUT="${TOKUI_PROOF_OUT:-$OUTDIR/gpu.ppm}"
CPU_PPM="$OUTDIR/cpu.ppm"
SCALED_PPM="$OUTDIR/gpu-scaled.ppm"
LOG=$(mktemp)

# Step 1: synthetic-scene validation harness.
echo "PROOF linux-hd4600: step 1/4 gpu_validate harness"
(cd crates/tokui-wgpu && cargo run --offline --example \
  gpu_validate) >"$LOG" 2>&1
rc=$?
cat "$LOG"
[ "$rc" -eq 0 ] || fail "gpu_validate exited $rc (no/software adapter = loud fallback, not a GPU proof)"
grep -q "GPU-VALIDATE PASS adapter-is-hardware" "$LOG" \
  || fail "gpu_validate did not confirm a hardware adapter"
if grep -qi "NO ADAPTER\|llvmpipe\|swiftshader" "$LOG"; then
  fail "software/no adapter named in log -- not hardware proof"
fi
if [ "${TOKUI_PROOF_ANY_GPU:-0}" != "1" ]; then
  grep -qi "HD Graphics 4600\|HD 4600" "$LOG" \
    || fail "adapter line does not name the HD 4600 (set TOKUI_PROOF_ANY_GPU=1 for another real GPU)"
fi

# Draw list + CPU reference: regenerate both from demo.tui
# so the diff compares the same scene at the same size.
if [ ! -x ./tokui ]; then
  bash build.sh cli || fail "tokui CLI build failed"
fi
./tokui demo.tui --drawbin "$OUTDIR/demo.tdl" \
  --ppm "$CPU_PPM" --w 960 --h 640 \
  || fail "CPU reference emit failed"

# Step 2: GPU paint + pixel diff against the CPU painter.
echo "PROOF linux-hd4600: step 2/4 painting demo.tdl via wgpu -> $OUT"
(cd crates/tokui-wgpu && cargo run --offline --example \
  paint_tdl -- "$OUTDIR/demo.tdl" "$OUT") >"$LOG" 2>&1
rc=$?
cat "$LOG"
[ "$rc" -eq 0 ] || fail "paint_tdl exited $rc"
grep -q "GPU painter:" "$LOG" || fail "no adapter line in output"
if grep -qi "NO ADAPTER\|llvmpipe\|swiftshader\|software" "$LOG"; then
  fail "software/no adapter named in log -- not hardware proof"
fi
[ -s "$OUT" ] || fail "output ppm missing/empty: $OUT"
command -v sha256sum >/dev/null 2>&1 && sha256sum "$OUT" "$CPU_PPM"
python3 hosts/proof/ppm_diff.py "$OUT" "$CPU_PPM" \
  || fail "GPU paint differs from CPU reference beyond the AA budget (see PPM-DIFF line above)"

# Step 3: scaled/offset paint (2x at origin 10,10 into a
# 1930x1290 target for the 960x640 demo viewport).
echo "PROOF linux-hd4600: step 3/4 scaled paint -> $SCALED_PPM"
(cd crates/tokui-wgpu && cargo run --offline --example \
  paint_tdl -- "$OUTDIR/demo.tdl" "$SCALED_PPM" 2 10 10) \
  >"$LOG" 2>&1
rc=$?
cat "$LOG"
[ "$rc" -eq 0 ] || fail "scaled paint_tdl exited $rc"
grep -q "1930x1290" "$LOG" \
  || fail "scaled paint did not report 1930x1290 target"
[ -s "$SCALED_PPM" ] || fail "scaled ppm missing/empty: $SCALED_PPM"

# Step 4: crate tests (adapter tests render for real here).
if [ "${TOKUI_PROOF_QUICK:-0}" != "1" ]; then
  echo "PROOF linux-hd4600: step 4/4 cargo test (wgpu crate)"
  (cd crates/tokui-wgpu && cargo test --offline) \
    || fail "tokui-wgpu cargo test failed"
else
  echo "PROOF linux-hd4600: step 4/4 skipped (TOKUI_PROOF_QUICK=1)"
fi
rm -f "$LOG"
echo "PROOF linux-hd4600: adapter named above; images in $OUTDIR (gpu.ppm, cpu.ppm, gpu-scaled.ppm)"
echo "COMPLETED SUCCESS!!!"
