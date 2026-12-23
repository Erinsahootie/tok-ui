# ● tokui-wgpu (Rust crate)

GPU painter for tok-ui draw lists (`.tdl` v1/v2) via wgpu:
one instanced-quad pipeline, fragment-shader SDF coverage
matching the Tok CPU rasterizer's formula. Identity colours
are Erin's Bright & Cool set; this crate only paints ops, it
does not choose colours. Version 0.99.99, MIT.

```rust
let draw = tokui_wgpu::parse_tdl(&tdl_bytes)?;
match tokui_wgpu::Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
    Ok(gpu) => { let rgba = gpu.render_rgba(&draw)?; }
    Err(e) => { /* loud log already printed; CPU fallback */ }
}
```

Erin's hardware-GPU rule: the adapter is logged by name +
backend; no adapter is a loud stderr line plus
`PaintError::NoAdapter`, and the host falls back to the CPU
rasterizer (`crates/tokui`). Never silent software paint.

Round 9: content-hash texture cache across `prepare`
(`cache_stats()` / `clear_texture_cache()`) and
`paint_dirty` dirty-rect repaint of a retained frame.

Scope, limits, on-box proof owed: `../../docs/wgpu-painter.md`.
Needs Rust 1.92+ (wgpu 28). On-box proof:
`cargo run --offline --example paint_tdl -- ../../demo.tdl out.ppm`
