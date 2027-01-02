# wgpu painter — scope (0.13.0 and later; tok-ui 0.99.99)

Status: **subset implemented** in `crates/tokui-wgpu`
(separate crate, not a feature of `crates/tokui`, so the
safe Rust wrapper and its build remain unchanged).
Isolated test validation covers compilation, unit tests,
WGSL validation, and the no-adapter fallback path. No GPU
is available in the test environment, so target-device
(Intel HD 4600) rendering validation remains pending;
see "Target-device validation" below. The subset is not
yet integrated into a production host.

## Why

Design requirement: hardware GPU rendering is preferred
on the target device. Software rendering is permitted
only as an explicitly logged fallback when no GPU adapter
exists, and must not be forced or silent. The Tok CPU
rasterizer is the reference painter; a GPU host paints the
same draw list (SPEC "Draw list"). This crate is that host
painter for Rust hosts (Pluto chrome and a future
rustos shell).

## Contract

- Input is the binary draw list (`.tdl` v1/v2) exactly as
  `tu_draw_bin()` / `tokui --drawbin` emit it. The crate
  parses it itself (same caps/rejections as `parse_tdl` in
  tokui.tok: viewport, atlas, image count/size, op count,
  image filter byte) — no JSON, no scene, no layout.
- Output is a `wgpu::TextureView` the host owns (surface or
  offscreen). `paint` is viewport-sized identity;
  `paint_at(prep, view, target, Transform, clear)` adds
  uniform scale + origin into any target (HiDPI,
  composite shell layers with `clear=false`). Invalid scale/
  origin/target is a typed error, never approximated.
- Target format should be `Rgba8Unorm` (or another non-sRGB
  unorm) so byte colours match the CPU rasterizer; painting
  into an sRGB view will colour-convert and will not match.
- Adapter selection logs the adapter by name + backend +
  device type to stderr, e.g.
  `[tok-ui] GPU painter: Intel(R) HD Graphics 4600 (Gl, IntegratedGpu)`.
  No adapter or device failure produces an explicit
  stderr message and a
  typed error; the host then falls back to the CPU painter
  (`tokui` crate `paint` / `tu_paint`). The crate never
  renders silently on CPU itself, and does not misrepresent
  a software adapter as hardware: the log line identifies
  the adapter selected by wgpu (for example, llvmpipe).

## How it paints (one pipeline, instanced quads)

Every draw op lowers to one instanced quad (border_rect
lowers to two: inner fill, then border ring — the CPU
order). The fragment shader implements the same coverage
formula as the reference rasterizer,
`coverage = clamp(0.5 - d, 0, 1)` with `d` the signed
distance in px at the pixel centre:

- fill_rect / border ring: rounded-rect SDF (ring =
  outer coverage − inner coverage), quad = exact rect
  (CPU paints no fringe outside the rect).
- fill_circle / ring / line: circle / annulus / capsule
  SDF, quad padded 1px+ for the AA fringe (CPU bounds).
  Ring partial wedge (spinner missing quadrant, legacy
  partial=1 and 1000+start_deg) matches `ring_draw`.
- glyph_blit: R8 atlas texture, nearest, tint × atlas alpha.
- image_blit: RGBA texture uploaded **premultiplied**, so
  GPU bilinear matches the CPU premultiplied blend (no
  transparent-RGB bleed); UV clamped to the src-rect texel
  centres so a cover crop never samples outside its crop;
  nearest/bilinear sampler per op filter byte; rounded
  corners via the rect SDF. Bilinear textures
  carry a CPU-generated mip chain (box 2x2 premultiplied,
  floor-halving; `mip_chain` is public + headless-tested)
  and the shader samples with derivatives so downscales
  area-average like the CPU painter; nearest binds a
  base-level-only view with lod clamp 0 (pixel-art exact
  at any scale), the glyph atlas stays single-level.
  Cache accounting includes mip bytes. Mip sampling is
  the standard approximation of the CPU exact fractional
  footprint (odd dimensions fold; crop-edge mip texels may
  include just-outside-crop pixels).
- clip_push/pop: resolved on CPU to an effective clip per
  op; consecutive ops batch by (clip, texture), clip becomes
  the scissor rect. Unknown op kinds are skipped (CPU rule).
- Blending is premultiplied source-over
  (`One, OneMinusSrcAlpha`), the GPU form of the CPU
  formula. Edge pixels may differ by ±1 from the integer
  CPU arithmetic; geometry/colours/glyphs are the same ops.
  Pixel identity is guaranteed only for the CPU rasterizer.

Effects lowering: opacity is already represented in
per-operation alpha, including `image_blit` alpha. A scene
shadow lowers before the draw list to expanding alpha
`fill_rect` operations. A scene gradient lowers before the
draw list to colour-lerped alpha `fill_rect` strips, with a
transparent-fill border ring where required. The wgpu
painter therefore needs no new op kind, shader branch or
instance field for opacity, shadow or gradient. This is a
lowering contract only; target-device rendering validation
remains pending as described below.

## Known limitations

- Uniform scale only (0.05..16); no rotation/non-uniform.
- Atlas/image textures are content-hash cached
  across `prepare()` (LRU 64 / 32 MiB, `cache_stats()`);
  `paint_dirty` repaints dirty rects of a host-retained
  frame. `diff_dirty(old, new)` computes
  those rects automatically (clip/atlas/image aware,
  disjoint, identical frames empty, small dirty regions collapse to
  a full repaint); the host retains responsibility for frame
  retention.
- No surface/window management (the host owns winit or
  an equivalent), and no text shaping (glyphs arrive as
  atlas blits).
- wgpu 28 (MSRV: wgpu 28 requires Rust 1.92). Default features
  include Vulkan and GLES. HD 4600 is expected to use
  GLES because its Vulkan support is partial; the log line
  identifies the selected backend.
- Each painter instance is bound to one device/queue and
  is not `Sync` across hosts.

## Target-device validation

Validation preparation: `hosts/proof/proof-linux-hd4600.sh`
runs steps 1-4 below in order and fails explicitly if the
adapter is software-based or unavailable (the adapter
must identify the HD 4600); checklist in
`hosts/proof/CHECKLISTS.md`. In an environment without a
GPU the harness is expected to fail with the explicit
fallback diagnostic; that result validates nothing about
the target device.

1. `cargo run --offline --example gpu_validate` in
   `crates/tokui-wgpu` — synthetic-scene checks (hardware
   adapter, identity, scale/composite, clip, glyph,
   image, timed offscreen renders), one plain
   `GPU-VALIDATE PASS/FAIL` line each. A software adapter
   fails unless `TOKUI_GPU_ALLOW_SOFTWARE=1` is set for a
   development machine, which is labelled in the output
   and is not target-device validation.
2. The script paints `demo.tdl` on the GPU
   (`paint_tdl`) and diffs it against the CPU reference
   painter's image for the same scene with
   `hosts/proof/ppm_diff.py` (AA tolerance 1 per channel,
   1% of pixels beyond it), replacing an eyeball-only
   comparison with recorded numbers.
3. Scaled/offset paint (`paint_tdl -- demo.tdl out2.ppm
   2 10 10`, target 1930x1290 for the demo viewport) and
   `cargo test --offline` — the adapter tests render known
   frames and check pixels when an adapter exists (in the
   isolated test environment they assert the explicit
   no-adapter error instead).
4. Pluto/rustos host integration is a separate task;
   this crate does not modify Pluto.

## Subsequent work

- Target-device validation and Pluto host integration;
  CPU painter
  region-repaint entry point to match `paint_dirty`.
- sRGB surface handling decision with Pluto (matching
  CPU bytes versus correct colour management), subject to
  maintainer approval.
- OS clipboard/IME ownership remains host-side by design.
  (JPEG decoding and overscroll support are implemented.)
