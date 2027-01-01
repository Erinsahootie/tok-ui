# tokui-wgpu (Rust crate)

GPU painter for tok-ui draw lists (`.tdl` v1/v2) via wgpu:
one instanced-quad pipeline, fragment-shader SDF coverage
matching the Tok CPU rasterizer's formula. Colours are
supplied by the caller using the project palette; this crate
paints operations only and does not select colours.
Version 0.99.99. Licence: GPL-3.0-or-later.

```rust
let draw = tokui_wgpu::parse_tdl(&tdl_bytes)?;
match tokui_wgpu::Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
    Ok(gpu) => { let rgba = gpu.render_rgba(&draw)?; }
    Err(e) => { /* diagnostic already printed; CPU fallback */ }
}
```

Hardware-acceleration policy: the selected adapter is logged
by name and backend. If no adapter is available, an explicit
diagnostic is written to stderr, `PaintError::NoAdapter` is
returned, and the host falls back to the CPU rasterizer
(`crates/tokui`). Software rendering must not be selected
silently.

Features include a content-hash texture cache across `prepare`
(`cache_stats()` / `clear_texture_cache()`) and
`paint_dirty` dirty-rect repaint of a retained frame.

Scope, limitations, and target-device validation status are
documented in `../../docs/wgpu-painter.md`.
Requires Rust 1.92+ (wgpu 28). Target-device validation command:
`cargo run --offline --example paint_tdl -- ../../demo.tdl out.ppm`
