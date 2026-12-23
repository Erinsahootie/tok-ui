# wgpu painter — scope (Rounds 6-9+12+22, 0.13.0+; tok-ui 0.99.99)

Status: **subset built** in `crates/tokui-wgpu` (separate crate,
not a feature of `crates/tokui`, so the safe Rust wrapper and
its build stay exactly as they were). Sandbox proof is
compile + unit tests + WGSL validation + the no-adapter
fallback path; there is no GPU in the sandbox, so on-box
(Joel's box, Intel HD 4600) render proof is still owed — see
"Proof owed" below. Nothing here is pushed.

## Why

Erin's rule (2026-12-18): hardware GPU everywhere on Joel's
box; software only as an honest, loudly logged fallback when
no GPU adapter exists, never forced/silent. The Tok CPU
rasterizer is the reference painter; a GPU host paints the
same draw list (SPEC "Draw list"). This crate is that host
painter for Rust hosts (Pluto chrome, rustos shell later).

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
  composite shell layers with `clear=false`). Bad scale/
  origin/target is a typed error, never approximated.
- Target format should be `Rgba8Unorm` (or another non-sRGB
  unorm) so byte colours match the CPU rasterizer; painting
  into an sRGB view will colour-convert and will not match.
- Adapter selection logs the adapter by name + backend +
  device type to stderr, e.g.
  `[tok-ui] GPU painter: Intel(R) HD Graphics 4600 (Gl, IntegratedGpu)`.
  No adapter / device failure is a loud stderr line plus a
  typed error; the host then falls back to the CPU painter
  (`tokui` crate `paint` / `tu_paint`). The crate never
  silently paints on CPU itself, and never pretends a
  software adapter is hardware: the log line names whatever
  adapter wgpu picked (llvmpipe would say so).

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
  corners via the rect SDF. Round 22: bilinear textures
  carry a CPU-generated mip chain (box 2x2 premultiplied,
  floor-halving; `mip_chain` is public + headless-tested)
  and the shader samples with derivatives so downscales
  area-average like the CPU painter; nearest binds a
  base-level-only view with lod clamp 0 (pixel-art exact
  at any scale), the glyph atlas stays single-level.
  Cache accounting includes mip bytes. Mip sampling is
  the standard approximation of the CPU exact fractional
  footprint (odd dims fold; crop-edge mip texels may
  include just-outside-crop pixels).
- clip_push/pop: resolved on CPU to an effective clip per
  op; consecutive ops batch by (clip, texture), clip becomes
  the scissor rect. Unknown op kinds are skipped (CPU rule).
- Blending is premultiplied source-over
  (`One, OneMinusSrcAlpha`), the GPU form of the CPU
  formula. Edge pixels may differ by ±1 from the integer
  CPU math; geometry/colours/glyphs are the same ops.
  Pixel-identity is claimed only for the CPU rasterizer.

## Subset limits (honest partials)

- Uniform scale only (0.05..16); no rotation/non-uniform.
- Round 9: atlas/image textures are content-hash cached
  across `prepare()` (LRU 64 / 32 MiB, `cache_stats()`);
  `paint_dirty` repaints dirty rects of a host-retained
  frame. Round 12: `diff_dirty(old, new)` computes
  those rects automatically (clip/atlas/image aware,
  disjoint, identical frames empty, dust collapses to
  full); host still owns frame retention.
- No surface/window management (host owns winit/whatever),
  no text shaping (glyphs arrive as atlas blits, as always).
- wgpu 28 (MSRV: wgpu 28 needs Rust 1.92). Default features
  include Vulkan + GLES; HD 4600 will likely land on GLES
  (its Vulkan is partial) — the log line will say which.
- One painter = one device/queue; not `Sync` across hosts.

## Proof owed (on Joel's box)

Round 18 prep: `hosts/proof/proof-linux-hd4600.sh`
runs steps 1-2 below and fails loudly on a
software/no adapter (adapter must name the HD 4600);
checklist in `hosts/proof/CHECKLISTS.md`.

1. `cargo test --offline` in `crates/tokui-wgpu` — the
   adapter test renders a known frame and checks pixels
   when an adapter exists (in the sandbox it asserts the
   loud no-adapter error instead).
2. `cargo run --offline --example paint_tdl -- demo.tdl
   out.ppm` and eyeball vs the CPU `demo.png`; check the
   stderr adapter line names the HD 4600 + backend.
   Scaled/offset form: `... -- demo.tdl out2.ppm 2 10 10`.
3. Pluto/rustos host integration is a separate lane item;
   this crate does not touch Pluto.

## Next queue after this subset

- On-box proof + Pluto host integration; CPU painter
  region-repaint entry point to match `paint_dirty`.
- sRGB surface handling decision with Pluto (match CPU
  bytes vs correct colour management — Erin's call).
- OS clipboard/IME ownership remains host-side by design.
  (JPEG decode landed Round 11; overscroll Round 8.)
