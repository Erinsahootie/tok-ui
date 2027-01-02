//! Paint a .tdl on the GPU and write a PPM, for on-box
//! proof against the CPU rasterizer's output:
//!   cargo run --offline --example paint_tdl -- demo.tdl out.ppm
//!   ... -- demo.tdl out.ppm 2 10 10   (scale, origin x/y:
//!   HiDPI/composite proof, target sized to fit)
//! The adapter is named on stderr; with no adapter this
//! exits 2 after the loud fallback line (host then paints
//! on CPU via the tokui crate — never silent software).
use std::process::ExitCode;

// Program entry point.
fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 && args.len() != 6 {
        eprintln!("usage: paint_tdl IN.tdl OUT.ppm [SCALE OX OY]");
        return ExitCode::from(2);
    }
    let (scale, ox, oy) = if args.len() == 6 {
        let parse = |i: usize| args[i].parse::<f32>().unwrap_or(f32::NAN);
        (parse(3), parse(4), parse(5))
    } else {
        (1.0, 0.0, 0.0)
    };
    let transform = match tokui_wgpu::Transform::new((ox, oy), scale) {
        Ok(t) => t,
        Err(e) => {
            eprintln!("paint_tdl: {e}");
            return ExitCode::from(2);
        }
    };
    let data = match std::fs::read(&args[1]) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("paint_tdl: {}: {e}", args[1]);
            return ExitCode::from(2);
        }
    };
    let draw = match tokui_wgpu::parse_tdl(&data) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("paint_tdl: {e}");
            return ExitCode::from(1);
        }
    };
    let gpu = match tokui_wgpu::Gpu::new_blocking(wgpu::TextureFormat::Rgba8Unorm) {
        Ok(g) => g,
        Err(e) => {
            eprintln!("paint_tdl: {e}");
            return ExitCode::from(2);
        }
    };
    let target = transform.target_size(draw.viewport);
    let rgba = match gpu.render_rgba_at(&draw, target, transform) {
        Ok(px) => px,
        Err(e) => {
            eprintln!("paint_tdl: {e}");
            return ExitCode::from(1);
        }
    };
    let (w, h) = target;
    let mut ppm = format!("P6\n{w} {h}\n255\n").into_bytes();
    for px in rgba.chunks_exact(4) {
        ppm.extend_from_slice(&px[0..3]);
    }
    match std::fs::write(&args[2], ppm) {
        Ok(()) => {
            eprintln!(
                "paint_tdl: {}x{} via {} ({:?}) -> {}",
                w, h, gpu.adapter_name, gpu.backend, args[2]
            );
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("paint_tdl: {}: {e}", args[2]);
            ExitCode::from(2)
        }
    }
}
