//! Target-device wgpu validation harness.
//!
//! Renders synthetic known scenes on the adapter wgpu
//! selects and checks pixels, so a run on the reference
//! system (Intel HD 4600) proves more than "a frame
//! appeared": identity paint, 2x scale + origin composite,
//! clip, glyph atlas blit, image blit, and a timed run of
//! repeated full-size renders. Every check prints one
//! plain `GPU-VALIDATE PASS/FAIL` line; the final line is
//! the shared verdict (`COMPLETED SUCCESS!!!` /
//! `COMPLETELY FAILED!!!`) and the exit code matches it.
//!
//! A software adapter (llvmpipe, SwiftShader, WARP) or no
//! adapter is a failure, never a pass: hardware GPU
//! rendering is required on the reference system and
//! software rendering is only an explicitly logged
//! fallback. `TOKUI_GPU_ALLOW_SOFTWARE=1` downgrades that
//! one check to a labelled warning for development
//! machines; the output says so and must not be recorded
//! as target-device validation.
//!
//! Run: cargo run --offline --example gpu_validate
use std::process::ExitCode;
use std::time::Instant;
use tokui_wgpu::{DrawList, Gpu, Image, Op, Transform};

// Builds a draw operation of the given kind.
fn op(kind: u8) -> Op {
    Op { kind, alpha: 255, auxalpha: 255, ..Default::default() }
}

// Appends a filled-rectangle draw operation.
// UI: painted window and dock elements.
fn fill(x: i16, y: i16, w: i16, h: i16, col: [u8; 3]) -> Op {
    let mut o = op(2);
    o.x = x; o.y = y; o.w = w; o.h = h; o.col = col;
    o
}

// Builds a draw list from operations for validation.
fn scene(ops: Vec<Op>) -> DrawList {
    DrawList {
        viewport: (64, 48),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops,
    }
}

// Reports whether a pixel is near an expected colour.
fn near(px: &[u8], w: usize, x: usize, y: usize, want: [u8; 3]) -> bool {
    let at = (y * w + x) * 4;
    (0..3).all(|c| (px[at + c] as i32 - want[c] as i32).abs() <= 1)
        && px[at + 3] == 255
}

struct Checks { passed: u32, failed: u32 }
impl Checks {
    // Records one validation check result.
    fn check(&mut self, name: &str, ok: bool, detail: String) {
        if ok { self.passed += 1; } else { self.failed += 1; }
        println!("GPU-VALIDATE {} {name}: {detail}",
                 if ok { "PASS" } else { "FAIL" });
    }
}

// Program entry point.
fn main() -> ExitCode {
    let mut c = Checks { passed: 0, failed: 0 };
    let gpu = match Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
        Ok(g) => g,
        Err(e) => {
            println!("GPU-VALIDATE FAIL adapter: {e}");
            println!("COMPLETELY FAILED!!!");
            return ExitCode::from(2);
        }
    };
    println!("GPU-VALIDATE INFO adapter: {} ({:?})",
             gpu.adapter_name, gpu.backend);
    let lower = gpu.adapter_name.to_lowercase();
    let software = ["llvmpipe", "swiftshader", "warp", "software"]
        .iter().any(|s| lower.contains(s));
    let allow_software =
        std::env::var("TOKUI_GPU_ALLOW_SOFTWARE").as_deref() == Ok("1");
    if software && !allow_software {
        c.check("adapter-is-hardware", false,
                format!("{} is a software adapter; not hardware proof",
                        gpu.adapter_name));
        println!("COMPLETELY FAILED!!!");
        return ExitCode::from(1);
    }
    c.check("adapter-is-hardware", true,
            if software {
                format!("{} is software; allowed only by \
                         TOKUI_GPU_ALLOW_SOFTWARE=1, NOT \
                         target-device validation",
                        gpu.adapter_name)
            } else {
                format!("{} ({:?})", gpu.adapter_name, gpu.backend)
            });

    // Identity: fill + circle centres.
    let violet = [0x8F, 0x00, 0xFF];
    let turq = [0x40, 0xE0, 0xD0];
    let mut dot = op(6);
    dot.x = 32; dot.y = 24; dot.r = 6; dot.col = turq;
    let draw = scene(vec![fill(0, 0, 64, 48, violet), dot]);
    match gpu.render_rgba(&draw) {
        Ok(px) => {
            c.check("identity-fill", near(&px, 64, 2, 2, violet),
                    "corner pixel is the fill colour".into());
            c.check("identity-circle", near(&px, 64, 32, 24, turq),
                    "circle centre pixel is the circle colour".into());
        }
        Err(e) => c.check("identity-render", false, format!("{e}")),
    }

    // Scale 2x + origin: page lands at (4,4), chrome layer
    // composites over its top without clearing.
    let page = scene(vec![fill(0, 0, 64, 48, violet)]);
    let chrome = scene(vec![fill(0, 0, 64, 10, turq)]);
    let t = Transform::new((4.0, 4.0), 2.0).unwrap();
    match gpu.render_layers((136, 104), &[(&page, t), (&chrome, t)]) {
        Ok(px) => {
            c.check("scaled-composite-chrome",
                    near(&px, 136, 10, 10, turq),
                    "chrome bar covers the scaled page top".into());
            c.check("scaled-composite-page",
                    near(&px, 136, 10, 60, violet),
                    "scaled page visible below the chrome".into());
            c.check("scaled-origin-empty",
                    px[3] == 0,
                    "origin margin stays transparent".into());
        }
        Err(e) => c.check("scaled-composite", false, format!("{e}")),
    }

    // Clip: a fill clipped to the left half must not paint
    // the right half. clip_push carries x/y/w/h (kind 0).
    let mut clip = op(0);
    clip.x = 0; clip.y = 0; clip.w = 32; clip.h = 48;
    let clipped = scene(vec![clip, fill(0, 0, 64, 48, turq), op(1)]);
    match gpu.render_rgba(&clipped) {
        Ok(px) => {
            c.check("clip-inside", near(&px, 64, 8, 24, turq),
                    "inside the clip paints".into());
            c.check("clip-outside", px[(24 * 64 + 56) * 4 + 3] == 0,
                    "outside the clip stays transparent".into());
        }
        Err(e) => c.check("clip-render", false, format!("{e}")),
    }

    // Glyph atlas blit: opaque atlas texels tint fully.
    let mut glyph = op(4);
    glyph.x = 8; glyph.y = 8; glyph.w = 4; glyph.h = 4;
    glyph.col = turq;
    let mut glyph_scene = scene(vec![glyph]);
    glyph_scene.atlas_w = 4;
    glyph_scene.atlas_h = 4;
    glyph_scene.atlas = vec![255; 16];
    match gpu.render_rgba(&glyph_scene) {
        Ok(px) => c.check("glyph-blit", near(&px, 64, 9, 9, turq),
                          "atlas glyph tints to its colour".into()),
        Err(e) => c.check("glyph-render", false, format!("{e}")),
    }

    // Image blit: 2x1 red/green image, nearest.
    let mut blit = op(8);
    blit.x = 4; blit.y = 4; blit.w = 2; blit.h = 1;
    blit.sw = 2; blit.sh = 1; blit.filter = 0;
    let mut image_scene = scene(vec![blit]);
    image_scene.images = vec![Image {
        w: 2, h: 1,
        rgba: vec![255, 0, 0, 255, 0, 255, 0, 255],
    }];
    match gpu.render_rgba(&image_scene) {
        Ok(px) => {
            c.check("image-blit-left", near(&px, 64, 4, 4, [255, 0, 0]),
                    "left image texel is red".into());
            c.check("image-blit-right", near(&px, 64, 5, 4, [0, 255, 0]),
                    "right image texel is green".into());
        }
        Err(e) => c.check("image-render", false, format!("{e}")),
    }

    // Timed repeated renders at demo size: catches device
    // loss / stalls and gives a rough frame cost. This is
    // offscreen render + readback, not a display frame
    // rate; the number is labelled as such.
    let mut big_ops = vec![fill(0, 0, 960, 640, violet)];
    for i in 0..200i16 {
        big_ops.push(fill((i % 20) * 48, (i / 20) * 64, 40, 56, turq));
    }
    let mut big = scene(big_ops);
    big.viewport = (960, 640);
    let frames = 30;
    let start = Instant::now();
    let mut timed_ok = true;
    for _ in 0..frames {
        if gpu.render_rgba(&big).is_err() { timed_ok = false; break; }
    }
    let elapsed = start.elapsed();
    c.check("timed-renders", timed_ok,
            format!("{frames} offscreen 960x640 renders + readback \
                     in {:.1} ms ({:.2} ms/frame, not a display \
                     frame rate)",
                    elapsed.as_secs_f64() * 1000.0,
                    elapsed.as_secs_f64() * 1000.0 / frames as f64));

    println!("GPU-VALIDATE INFO {} passed, {} failed",
             c.passed, c.failed);
    if c.failed == 0 {
        println!("COMPLETED SUCCESS!!!");
        ExitCode::SUCCESS
    } else {
        println!("COMPLETELY FAILED!!!");
        ExitCode::from(1)
    }
}
