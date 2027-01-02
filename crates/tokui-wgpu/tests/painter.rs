use tokui_wgpu::{inst, lower, parse_tdl, DrawList, Gpu, Image, Op, PaintError, Tex};

// Builds a draw operation of the given kind.
fn op(kind: u8) -> Op {
    Op {
        kind,
        alpha: 255,
        auxalpha: 255,
        ..Default::default()
    }
}

// Builds a binary draw list for a test.
fn tdl(version: u8, ops: &[[u8; 32]], atlas: (u16, u16), images: &[(u16, u16, Vec<u8>)]) -> Vec<u8> {
    let mut d = Vec::new();
    d.extend_from_slice(b"TDL");
    d.push(version);
    d.extend_from_slice(&64u16.to_le_bytes()); // vw
    d.extend_from_slice(&48u16.to_le_bytes()); // vh
    d.extend_from_slice(&atlas.0.to_le_bytes());
    d.extend_from_slice(&atlas.1.to_le_bytes());
    d.extend_from_slice(&(ops.len() as u32).to_le_bytes());
    if version == 2 {
        d.extend_from_slice(&(images.len() as u16).to_le_bytes());
        d.extend_from_slice(&0u16.to_le_bytes());
    }
    d.extend(std::iter::repeat(200u8).take(atlas.0 as usize * atlas.1 as usize));
    if version == 2 {
        for (w, h, rgba) in images {
            d.extend_from_slice(&w.to_le_bytes());
            d.extend_from_slice(&h.to_le_bytes());
            d.extend_from_slice(rgba);
        }
    }
    for o in ops {
        d.extend_from_slice(o);
    }
    d
}

// Builds one raw 32-byte draw-list record for a test.
fn raw_op(kind: u8, x: i16, y: i16, w: i16, h: i16) -> [u8; 32] {
    let mut o = [0u8; 32];
    o[0] = kind;
    o[1] = 255;
    o[4..6].copy_from_slice(&x.to_le_bytes());
    o[6..8].copy_from_slice(&y.to_le_bytes());
    o[8..10].copy_from_slice(&w.to_le_bytes());
    o[10..12].copy_from_slice(&h.to_le_bytes());
    o[12] = 0x8F; // violet-ish
    o[14] = 0xFF;
    o[24] = 255;
    o
}

#[test]
// Test: parses both draw-list versions.
fn parse_v2_and_v1() {
    let img = vec![255u8, 0, 0, 255, 0, 255, 0, 128];
    let mut im = raw_op(8, 0, 0, 2, 1);
    im[18..20].copy_from_slice(&0i16.to_le_bytes()); // aux img 0
    im[25..27].copy_from_slice(&2u16.to_le_bytes()); // sw
    im[27..29].copy_from_slice(&1u16.to_le_bytes()); // sh
    im[29] = 1; // bilinear
    let d = tdl(2, &[raw_op(2, 1, 2, 30, 10), im], (4, 4), &[(2, 1, img)]);
    let draw = parse_tdl(&d).unwrap();
    assert_eq!(draw.viewport, (64, 48));
    assert_eq!(draw.atlas.len(), 16);
    assert_eq!(draw.images.len(), 1);
    assert_eq!(draw.ops.len(), 2);
    assert_eq!(draw.ops[1].filter, 1);
    assert_eq!(draw.ops[1].sw, 2);

    // v1: no images, reserved bytes zeroed
    let d = tdl(1, &[raw_op(2, 0, 0, 10, 10)], (0, 0), &[]);
    let draw = parse_tdl(&d).unwrap();
    assert!(draw.images.is_empty());
    assert_eq!(draw.ops[0].filter, 0);
}

#[test]
// Test: parse rejections mirror the Tok implementation.
fn parse_rejections_mirror_tok() {
    assert_eq!(
        parse_tdl(b"nope"),
        Err(PaintError::BadDrawList(
            "not a tok-ui draw list (bad magic)"
        ))
    );
    let mut d = tdl(2, &[raw_op(2, 0, 0, 10, 10)], (0, 0), &[]);
    d[3] = 9;
    assert_eq!(
        parse_tdl(&d),
        Err(PaintError::BadDrawList("unsupported draw list version"))
    );
    let d = tdl(2, &[raw_op(2, 0, 0, 10, 10)], (0, 0), &[]);
    assert_eq!(
        parse_tdl(&d[..d.len() - 5]),
        Err(PaintError::BadDrawList("truncated draw list"))
    );
    let mut im = raw_op(8, 0, 0, 2, 1);
    im[29] = 7;
    let d = tdl(2, &[im], (0, 0), &[]);
    assert_eq!(
        parse_tdl(&d),
        Err(PaintError::BadDrawList(
            "draw list image scale out of range"
        ))
    );
}

#[test]
// Test: lowering handles clip, border, and batching.
fn lower_clip_border_and_batches() {
    let mut border = op(3);
    border.x = 10;
    border.y = 10;
    border.w = 40;
    border.h = 20;
    border.r = 6;
    border.aux = 2; // width
    border.col = [1, 2, 3];
    border.auxcol = [4, 5, 6];
    let mut clip = op(0);
    clip.x = 5;
    clip.y = 5;
    clip.w = 20;
    clip.h = 20;
    let mut fill = op(2);
    fill.w = 64;
    fill.h = 48;
    let draw = DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops: vec![fill, clip, border, op(1), op(1), op(99), fill],
    };
    let (insts, batches) = lower(&draw);
    // fill, border fill+ring, fill; unknown skipped,
    // second clip_pop on empty stack ignored
    assert_eq!(insts.len(), 4);
    assert_eq!(insts[1][8], inst::FILL_RECT);
    assert_eq!(&insts[1][0..4], &[12.0, 12.0, 36.0, 16.0]);
    assert_eq!(insts[2][8], inst::BORDER_RING);
    assert_eq!(insts[2][9], 6.0); // corner r
    assert_eq!(insts[2][10], 2.0); // width
    assert_eq!(batches.len(), 3);
    assert_eq!(batches[0].clip, (0, 0, 64, 48));
    assert_eq!(batches[1].clip, (5, 5, 20, 20));
    assert_eq!(batches[1].range, 1..3);
    assert_eq!(batches[2].clip, (0, 0, 64, 48));
    assert!(batches.iter().all(|b| b.tex == Tex::Atlas));
}

#[test]
// Test: lowering handles ring, line, and image operations.
fn lower_ring_line_image() {
    let mut ring = op(7);
    ring.x = 32;
    ring.y = 24;
    ring.r = 10;
    ring.aux = 3;
    ring.ax = 1090; // spinner start 90deg
    let mut line = op(5);
    line.x = 1;
    line.y = 2;
    line.w = 30;
    line.h = 2;
    line.aux = 2;
    let mut image = op(8);
    image.x = 0;
    image.y = 0;
    image.w = 20;
    image.h = 10;
    image.aux = 0;
    image.ax = 1;
    image.sw = 99; // clamped to image
    image.sh = 1;
    image.filter = 1;
    let draw = DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![Image {
            w: 4,
            h: 2,
            rgba: vec![0; 32],
        }],
        ops: vec![ring, line, image],
    };
    let (insts, batches) = lower(&draw);
    assert_eq!(insts.len(), 3);
    assert_eq!(insts[0][8], inst::RING);
    assert_eq!(insts[0][10], 1090.0);
    assert_eq!(&insts[0][4..8], &[32.5, 24.5, 10.0, 3.0]);
    assert_eq!(insts[1][8], inst::LINE);
    assert_eq!(&insts[1][4..8], &[1.5, 2.5, 30.5, 2.5]);
    assert_eq!(insts[2][8], inst::IMAGE);
    assert_eq!(insts[2][6], 3.0); // sw clamped 4-1
    assert_eq!(batches.len(), 2);
    assert_eq!(batches[1].tex, Tex::Image(0, true));
}

#[test]
// Test: the shader validates with Naga.
fn shader_validates_with_naga() {
    let module = naga::front::wgsl::parse_str(tokui_wgpu::SHADER)
        .expect("WGSL parses");
    let mut validator = naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::all(),
    );
    validator
        .validate(&module)
        .expect("WGSL validates");
}

/// On a machine with a GPU (the reference system) this renders a known
/// frame and checks pixels. In the sandbox (no adapter) it
/// asserts the loud-fallback error instead — either way the
/// host contract is proven, never a silent software paint.
#[test]
fn gpu_render_or_loud_fallback() {
    match Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
        Err(PaintError::NoAdapter(msg)) => {
            eprintln!("no adapter in this environment: {msg}");
        }
        Err(e) => panic!("unexpected error: {e}"),
        Ok(gpu) => {
            eprintln!("adapter: {} ({:?})", gpu.adapter_name, gpu.backend);
            let mut fill = op(2);
            fill.w = 64;
            fill.h = 48;
            fill.col = [0x8F, 0x00, 0xFF]; // Violet
            let mut dot = op(6);
            dot.x = 32;
            dot.y = 24;
            dot.r = 6;
            dot.col = [0x40, 0xE0, 0xD0]; // Turquoise
            let draw = DrawList {
                viewport: (64, 48),
                atlas_w: 0,
                atlas_h: 0,
                atlas: vec![],
                images: vec![],
                ops: vec![fill, dot],
            };
            let px = gpu.render_rgba(&draw).unwrap();
            assert_eq!(px.len(), 64 * 48 * 4);
            let at = |x: usize, y: usize| &px[(y * 64 + x) * 4..(y * 64 + x) * 4 + 4];
            assert_eq!(at(2, 2), &[0x8F, 0x00, 0xFF, 255]);
            assert_eq!(at(32, 24), &[0x40, 0xE0, 0xD0, 255]);
        }
    }
}

#[test]
// Test: transform validation and clipping.
fn transform_validation_and_clip() {
    use tokui_wgpu::{transform_clip, Transform};
    assert_eq!(Transform::IDENTITY.target_size((64, 48)), (64, 48));
    let t2 = Transform::new((10.0, 5.0), 2.0).unwrap();
    assert_eq!(t2.target_size((64, 48)), (138, 101));
    // fractional scale/origin: ceil the far edge
    let tf = Transform::new((0.5, 0.5), 1.5).unwrap();
    assert_eq!(tf.target_size((10, 10)), (16, 16));
    assert!(Transform::new((0.0, 0.0), 0.0).is_err());
    assert!(Transform::new((0.0, 0.0), -1.0).is_err());
    assert!(Transform::new((0.0, 0.0), f32::NAN).is_err());
    assert!(Transform::new((f32::INFINITY, 0.0), 1.0).is_err());
    assert!(Transform::new((0.0, 0.0), 100.0).is_err());
    // identity clip passes through
    assert_eq!(
        transform_clip((5, 5, 20, 20), Transform::IDENTITY, (64, 48)),
        Some((5, 5, 20, 20))
    );
    // scale+origin
    assert_eq!(
        transform_clip((5, 5, 20, 20), t2, (200, 200)),
        Some((20, 15, 40, 40))
    );
    // fractional: floor near, ceil far (never shave)
    assert_eq!(
        transform_clip((0, 0, 10, 10), tf, (100, 100)),
        Some((0, 0, 16, 16))
    );
    // partly off-target clamps; wholly off is None
    let off = Transform::new((-30.0, 0.0), 1.0).unwrap();
    assert_eq!(
        transform_clip((0, 0, 64, 48), off, (64, 48)),
        Some((0, 0, 34, 48))
    );
    let gone = Transform::new((-100.0, 0.0), 1.0).unwrap();
    assert_eq!(transform_clip((0, 0, 64, 48), gone, (64, 48)), None);
    assert_eq!(
        transform_clip((0, 0, 64, 48), Transform::IDENTITY, (0, 48)),
        None
    );
}

/// Scaled + composited render on a real adapter; loud
/// fallback asserted where there is none (sandbox).
#[test]
fn gpu_scale_and_composite_or_loud_fallback() {
    use tokui_wgpu::Transform;
    match Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
        Err(PaintError::NoAdapter(msg)) => {
            eprintln!("no adapter in this environment: {msg}");
        }
        Err(e) => panic!("unexpected error: {e}"),
        Ok(gpu) => {
            let mut fill = op(2);
            fill.w = 64;
            fill.h = 48;
            fill.col = [0x8F, 0x00, 0xFF]; // Violet page
            let page = DrawList {
                viewport: (64, 48),
                atlas_w: 0,
                atlas_h: 0,
                atlas: vec![],
                images: vec![],
                ops: vec![fill],
            };
            let mut bar = op(2);
            bar.w = 64;
            bar.h = 10;
            bar.col = [0x40, 0xE0, 0xD0]; // Turquoise chrome
            let chrome = DrawList {
                viewport: (64, 48),
                atlas_w: 0,
                atlas_h: 0,
                atlas: vec![],
                images: vec![],
                ops: vec![bar],
            };
            // page at 2x offset (4,4) into 136x104, chrome
            // composited over its top (clear=false path)
            let px = gpu
                .render_layers(
                    (136, 104),
                    &[
                        (&page, Transform::new((4.0, 4.0), 2.0).unwrap()),
                        (&chrome, Transform::new((4.0, 4.0), 2.0).unwrap()),
                    ],
                )
                .unwrap();
            let at = |x: usize, y: usize| &px[(y * 136 + x) * 4..(y * 136 + x) * 4 + 4];
            assert_eq!(at(0, 0), &[0, 0, 0, 0]); // outside page
            assert_eq!(at(10, 10), &[0x40, 0xE0, 0xD0, 255]); // chrome
            assert_eq!(at(10, 60), &[0x8F, 0x00, 0xFF, 255]); // page
            // bad transform is an error, never approximated
            assert!(gpu
                .render_rgba_at(
                    &page,
                    (64, 48),
                    Transform { origin: (0.0, 0.0), scale: 0.0 },
                )
                .is_err());
        }
    }
}

#[test]
// Test: dirty-region coalescing and repaint planning.
fn dirty_coalesce_and_plan() {
    use tokui_wgpu::{coalesce_dirty, plan_dirty, DirtyRect, Transform};
    let r = |x, y, w, h| DirtyRect::new(x, y, w, h).unwrap();
    // contained drops; exact-cover neighbours merge
    assert_eq!(
        coalesce_dirty(&[r(0, 0, 64, 10), r(4, 2, 8, 4), r(0, 10, 64, 6)]).unwrap(),
        vec![r(0, 0, 64, 16)]
    );
    assert_eq!(
        coalesce_dirty(&[r(0, 0, 10, 10), r(10, 0, 10, 10)]).unwrap(),
        vec![r(0, 0, 20, 10)]
    );
    // disjoint stay disjoint; empty is fine
    assert_eq!(coalesce_dirty(&[]).unwrap().len(), 0);
    assert_eq!(
        coalesce_dirty(&[r(0, 0, 10, 10), r(20, 20, 5, 5)]).unwrap().len(),
        2
    );
    // overlapping (not exact-cover) and bad sizes: errors
    assert!(coalesce_dirty(&[r(0, 0, 20, 20), r(10, 10, 20, 20)]).is_err());
    assert!(DirtyRect::new(0, 0, 0, 10).is_err());
    assert!(DirtyRect::new(0, 0, 10, -1).is_err());

    // plan: batches outside dirty skip, scissor = clip n dirty
    let mut fill = op(2);
    fill.w = 64;
    fill.h = 48;
    let mut clip = op(0);
    clip.x = 0;
    clip.y = 40;
    clip.w = 64;
    clip.h = 8;
    let mut strip = op(2);
    strip.y = 40;
    strip.w = 64;
    strip.h = 8;
    let draw = DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops: vec![fill, clip, strip],
    };
    let (_, batches) = lower(&draw);
    assert_eq!(batches.len(), 2);
    // dirty only the bottom strip: both batches intersect
    // it (full-frame fill under it + the strip itself)
    let plan = plan_dirty(&batches, &[r(0, 40, 64, 8)],
                          Transform::IDENTITY, (64, 48)).unwrap();
    assert_eq!(plan.len(), 2);
    assert_eq!(plan[0].scissor, (0, 40, 64, 8));
    assert_eq!(plan[1].batch, 1);
    // dirty the top only: strip batch skipped entirely
    let plan = plan_dirty(&batches, &[r(0, 0, 64, 10)],
                          Transform::IDENTITY, (64, 48)).unwrap();
    assert_eq!(plan.len(), 1);
    assert_eq!(plan[0].scissor, (0, 0, 64, 10));
    // scaled plan transforms the scissor; off-target dirty
    // plans nothing; bad target/transform are errors
    let t2 = Transform::new((4.0, 4.0), 2.0).unwrap();
    let plan = plan_dirty(&batches, &[r(0, 40, 64, 8)], t2, (200, 200)).unwrap();
    assert_eq!(plan[0].scissor, (4, 84, 128, 16));
    assert!(plan_dirty(&batches, &[r(500, 500, 10, 10)],
                       Transform::IDENTITY, (64, 48)).unwrap().is_empty());
    assert!(plan_dirty(&batches, &[r(0, 0, 10, 10)],
                       Transform::IDENTITY, (0, 48)).is_err());
}

#[test]
// Test: texture-cache keys and LRU eviction.
fn tex_cache_key_and_lru() {
    use tokui_wgpu::{tex_key, TexCache, TEX_CACHE_MAX_BYTES};
    let a = tex_key(2, 1, 1, &[255, 0, 0, 255, 0, 255, 0, 128]);
    let same = tex_key(2, 1, 1, &[255, 0, 0, 255, 0, 255, 0, 128]);
    let changed = tex_key(2, 1, 1, &[255, 0, 0, 255, 0, 255, 0, 129]);
    let atlas = tex_key(2, 1, 0, &[255, 0, 0, 255, 0, 255, 0, 128]);
    assert_eq!(a, same);
    assert_ne!(a, changed); // changed pixels never hit stale
    assert_ne!(a, atlas); // format tag separates namespaces

    let mut c = TexCache::new();
    assert!(!c.lookup(&a));
    assert!(c.insert(a, 8).is_empty());
    assert!(c.lookup(&a));
    let st = c.stats();
    assert_eq!((st.hits, st.misses, st.entries, st.bytes), (1, 1, 1, 8));
    // oversize texture is never cached
    let big = tex_key(1, 1, 1, &[1, 2, 3, 4]);
    assert!(c.insert(big, TEX_CACHE_MAX_BYTES + 1).is_empty());
    assert!(!c.lookup(&big));
    // LRU: fill past the entry cap, oldest evicts first,
    // a touched entry survives
    let mut c = TexCache::new();
    let keys: Vec<_> = (0..64u8).map(|i| tex_key(1, 1, 1, &[i, 0, 0, 255])).collect();
    for k in &keys {
        c.insert(*k, 4);
    }
    assert!(c.lookup(&keys[0])); // touch oldest
    let extra = tex_key(1, 1, 1, &[200, 0, 0, 255]);
    let evicted = c.insert(extra, 4);
    assert_eq!(evicted, vec![keys[1]]);
    assert_eq!(c.stats().evictions, 1);
    assert!(c.lookup(&keys[0]));
    c.clear();
    assert_eq!(c.stats().entries, 0);
}

/// Dirty repaint + texture cache on a real adapter; loud
/// fallback asserted where there is none (sandbox).
#[test]
fn gpu_dirty_and_cache_or_loud_fallback() {
    use tokui_wgpu::{DirtyRect, Transform};
    match Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
        Err(PaintError::NoAdapter(msg)) => {
            eprintln!("no adapter in this environment: {msg}");
        }
        Err(e) => panic!("unexpected error: {e}"),
        Ok(gpu) => {
            let frame = |strip: [u8; 3]| {
                let mut fill = op(2);
                fill.w = 64;
                fill.h = 48;
                fill.col = [0x8F, 0x00, 0xFF]; // Violet
                let mut bar = op(2);
                bar.y = 40;
                bar.w = 64;
                bar.h = 8;
                bar.col = strip;
                DrawList {
                    viewport: (64, 48),
                    atlas_w: 4,
                    atlas_h: 4,
                    atlas: vec![200; 16],
                    images: vec![Image { w: 1, h: 1, rgba: vec![9, 9, 9, 255] }],
                    ops: vec![fill, bar],
                }
            };
            let tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("dirty test"),
                size: wgpu::Extent3d { width: 64, height: 48, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            let prep1 = gpu.prepare(&frame([0x40, 0xE0, 0xD0]));
            gpu.paint(&prep1, &view);
            let s1 = gpu.cache_stats();
            assert_eq!(s1.misses, 2); // atlas + image uploaded
            // re-prepare unchanged textures: all hits
            let prep2 = gpu.prepare(&frame([0xFF, 0x2E, 0x88]));
            let s2 = gpu.cache_stats();
            assert_eq!(s2.hits, s1.hits + 2);
            assert_eq!(s2.misses, s1.misses);
            // dirty-repaint only the strip of the retained frame
            let draws = gpu.paint_dirty(
                &prep2, &view, (64, 48), Transform::IDENTITY,
                &[DirtyRect::new(0, 40, 64, 8).unwrap()],
            ).unwrap();
            assert!(draws >= 1);
            // empty dirty is a no-op; overlapping is an error
            assert_eq!(gpu.paint_dirty(&prep2, &view, (64, 48),
                Transform::IDENTITY, &[]).unwrap(), 0);
            assert!(gpu.paint_dirty(&prep2, &view, (64, 48),
                Transform::IDENTITY,
                &[DirtyRect::new(0, 0, 20, 20).unwrap(),
                  DirtyRect::new(10, 10, 20, 20).unwrap()]).is_err());
            // read back: strip repainted, rest retained
            let padded = 256u32;
            let buf = gpu.device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("dirty readback"),
                size: (padded * 48) as u64,
                usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let mut enc = gpu.device.create_command_encoder(
                &wgpu::CommandEncoderDescriptor { label: None });
            enc.copy_texture_to_buffer(
                wgpu::TexelCopyTextureInfo {
                    texture: &tex, mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                wgpu::TexelCopyBufferInfo {
                    buffer: &buf,
                    layout: wgpu::TexelCopyBufferLayout {
                        offset: 0, bytes_per_row: Some(padded),
                        rows_per_image: Some(48),
                    },
                },
                wgpu::Extent3d { width: 64, height: 48, depth_or_array_layers: 1 },
            );
            gpu.queue.submit([enc.finish()]);
            let slice = buf.slice(..);
            let (tx, rx) = std::sync::mpsc::channel();
            slice.map_async(wgpu::MapMode::Read, move |r| { let _ = tx.send(r); });
            let _ = gpu.device.poll(wgpu::PollType::wait_indefinitely());
            rx.recv().unwrap().unwrap();
            let data = slice.get_mapped_range();
            let at = |x: usize, y: usize| {
                &data[y * padded as usize + x * 4..y * padded as usize + x * 4 + 4]
            };
            assert_eq!(at(2, 2), &[0x8F, 0x00, 0xFF, 255]); // retained
            assert_eq!(at(2, 44), &[0xFF, 0x2E, 0x88, 255]); // repainted
        }
    }
}

#[test]
// Test: automatic dirty tracking from frame diffs.
fn diff_dirty_auto_tracking() {
    use tokui_wgpu::{coalesce_dirty, diff_dirty, op_bounds, DirtyRect};
    let fill = |x: i16, y: i16, w: i16, h: i16, col: [u8; 3]| {
        let mut o = op(2);
        o.x = x;
        o.y = y;
        o.w = w;
        o.h = h;
        o.col = col;
        o
    };
    let frame = |ops: Vec<Op>| DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops,
    };
    let violet = [0x8F, 0x00, 0xFF];
    let turq = [0x40, 0xE0, 0xD0];
    let base = frame(vec![
        fill(0, 0, 64, 48, violet),
        fill(0, 40, 64, 8, turq),
    ]);
    // identical frames: empty diff, nothing to repaint
    let d = diff_dirty(&base, &base.clone());
    assert!(d.rects.is_empty() && !d.full && d.changed_ops == 0);
    // strip colour change: one rect over the strip (+AA pad,
    // clamped to viewport), background untouched
    let mut next = base.clone();
    next.ops[1].col = [0xFF, 0x2E, 0x88];
    let d = diff_dirty(&base, &next);
    assert_eq!(d.changed_ops, 1);
    assert_eq!(d.rects, vec![DirtyRect::new(0, 39, 64, 9).unwrap()]);
    assert!(!d.full);
    // moved rect dirties old and new homes, disjoint output
    let a = frame(vec![fill(4, 4, 10, 10, violet)]);
    let b = frame(vec![fill(40, 30, 10, 10, violet)]);
    let d = diff_dirty(&a, &b);
    assert_eq!(d.rects.len(), 2);
    assert!(coalesce_dirty(&d.rects).is_ok());
    // insertion in the middle: prefix/suffix trim keeps the
    // unchanged head/tail clean
    let a = frame(vec![
        fill(0, 0, 64, 10, violet),
        fill(0, 38, 64, 10, turq),
    ]);
    let mut ops = a.ops.clone();
    ops.insert(1, fill(10, 20, 8, 8, turq));
    let d = diff_dirty(&a, &frame(ops));
    assert_eq!(d.changed_ops, 1);
    assert_eq!(d.rects, vec![DirtyRect::new(9, 19, 10, 10).unwrap()]);
    // removal dirties the removed op's old bounds
    let d = diff_dirty(&frame(vec![
        fill(0, 0, 64, 10, violet),
        fill(10, 20, 8, 8, turq),
    ]), &a);
    assert!(d.rects.iter().any(|r| r.y <= 20 && r.y + r.h >= 28));
    // clip shrink: same fill op, smaller clip -> dirty is
    // the union of old/new effective bounds
    let clipped = |cw: i16| {
        let mut clip = op(0);
        clip.w = cw;
        clip.h = 48;
        frame(vec![clip, fill(0, 0, 64, 48, violet), op(1)])
    };
    let d = diff_dirty(&clipped(64), &clipped(20));
    assert_eq!(d.rects, vec![DirtyRect::new(0, 0, 64, 48).unwrap()]);
    assert!(d.full || d.dirty_area == 64 * 48);
    // transparent-only change paints nothing
    let mut ghost = fill(4, 4, 10, 10, violet);
    ghost.alpha = 0;
    let mut ghost2 = ghost;
    ghost2.col = turq;
    assert!(diff_dirty(&frame(vec![ghost]), &frame(vec![ghost2]))
        .rects
        .is_empty());
    // viewport change: full repaint of the new viewport
    let mut big = base.clone();
    big.viewport = (128, 96);
    let d = diff_dirty(&base, &big);
    assert!(d.full);
    assert_eq!(d.rects, vec![DirtyRect::new(0, 0, 128, 96).unwrap()]);
    // scattered dust past the cap collapses to full
    let many = |col: [u8; 3]| DrawList {
        viewport: (256, 192),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops: (0..80).map(|i| {
            fill((i % 10) * 24, (i / 10) * 24, 2, 2, col)
        }).collect(),
    };
    let d = diff_dirty(&many(violet), &many(turq));
    assert!(d.full && d.rects.len() == 1);
    // op_bounds geometry: line endpoints, circle centre
    let mut line = op(5);
    line.x = 30;
    line.y = 2;
    line.w = 1;
    line.h = 2;
    line.aux = 2;
    let b = op_bounds(&line).unwrap();
    assert!(b.x <= 1 && b.x + b.w >= 31 && b.h >= 5);
    let mut dot = op(6);
    dot.x = 32;
    dot.y = 24;
    dot.r = 6;
    assert_eq!(op_bounds(&dot),
               Some(DirtyRect::new(25, 17, 15, 15).unwrap()));
    assert_eq!(op_bounds(&op(0)), None);
    assert_eq!(op_bounds(&op(99)), None);
}

#[test]
// Test: dirty tracking keeps texture identity.
fn diff_dirty_texture_identity() {
    use tokui_wgpu::diff_dirty;
    // same glyph op, changed atlas bytes -> glyph dirty
    let mut glyph = op(4);
    glyph.x = 8;
    glyph.y = 8;
    glyph.w = 6;
    glyph.h = 10;
    let with_atlas = |byte: u8| DrawList {
        viewport: (64, 48),
        atlas_w: 4,
        atlas_h: 4,
        atlas: vec![byte; 16],
        images: vec![],
        ops: vec![glyph],
    };
    assert!(diff_dirty(&with_atlas(200), &with_atlas(200))
        .rects
        .is_empty());
    let d = diff_dirty(&with_atlas(200), &with_atlas(201));
    assert_eq!(d.rects.len(), 1);
    assert!(d.rects[0].x <= 8 && d.rects[0].y <= 8);
    // same blit op, changed image pixels -> blit dirty;
    // an unrelated second image changing does not dirty it
    let mut blit = op(8);
    blit.x = 4;
    blit.y = 4;
    blit.w = 20;
    blit.h = 10;
    blit.aux = 0;
    blit.sw = 2;
    blit.sh = 1;
    blit.filter = 1;
    let with_images = |a: u8, b: u8| DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![
            Image { w: 2, h: 1, rgba: vec![a; 8] },
            Image { w: 2, h: 1, rgba: vec![b; 8] },
        ],
        ops: vec![blit],
    };
    assert!(diff_dirty(&with_images(9, 1), &with_images(9, 2))
        .rects
        .is_empty());
    assert_eq!(diff_dirty(&with_images(9, 1), &with_images(10, 1))
        .rects
        .len(), 1);
}

#[test]
// Test: mip-chain downscaling averages pixels.
fn mip_chain_downscale_averages() {
    use tokui_wgpu::{mip_chain, mip_chain_bytes, mip_levels};
    // 4x4 checkerboard -> 2x2 -> 1x1, all mid grey:
    // the GPU twin of the CPU area average (Round 22)
    let mut rgba = Vec::new();
    for y in 0..4 {
        for x in 0..4 {
            let v = if (x + y) % 2 == 0 { 0 } else { 255 };
            rgba.extend_from_slice(&[v, v, v, 255]);
        }
    }
    let chain = mip_chain(4, 4, &rgba);
    assert_eq!(chain.len(), 3);
    assert_eq!((chain[1].0, chain[1].1), (2, 2));
    assert!(chain[1].2.iter().all(|&b| b == 128 || b == 255));
    assert_eq!(&chain[2].2, &[128, 128, 128, 255]);
    assert_eq!(mip_levels(4, 4), 3);
    assert_eq!(mip_levels(1, 1), 1);
    assert_eq!(mip_levels(96, 64), 7);
    assert_eq!(mip_chain_bytes(4, 4), 64 + 16 + 4);
    // odd dims floor-halve to 1x1, never zero
    let chain = mip_chain(5, 3, &vec![200u8; 5 * 3 * 4]);
    let dims: Vec<(u32, u32)> =
        chain.iter().map(|l| (l.0, l.1)).collect();
    assert_eq!(dims, vec![(5, 3), (2, 1), (1, 1)]);
    assert!(chain[2].2.iter().all(|&b| b == 200));
    // premultiplied: transparent red (0,0,0,0 after
    // premultiply) + opaque blue averages to half-alpha
    // blue, no red bleed
    let px = [0, 0, 0, 0, 0, 0, 255, 255,
              0, 0, 255, 255, 0, 0, 0, 0];
    let chain = mip_chain(2, 2, &px);
    assert_eq!(&chain[1].2, &[0, 0, 128, 128]);
}
