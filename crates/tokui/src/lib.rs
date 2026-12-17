//! ● tok-ui — safe Rust wrapper over the tokui C ABI.
//!
//! The library itself is written in Tok (`tokui.tok`); this
//! crate builds its `--lib` object with tokc at build time
//! (see `build.rs`: needs a tok-lang checkout via `TOK_LANG`
//! or as a sibling) and wraps it with no `unsafe` in the
//! public API.
//!
//! Model (inherited from the C ABI): one current component /
//! draw list at a time, single-threaded. [`Tokui`] holds a
//! process-wide lock for its whole lifetime, so a second
//! live instance fails with [`Error::Busy`] instead of
//! corrupting shared state. Errors are values, never aborts.
//! Outputs are copied out of the shared 8 MiB buffer.
//!
//! ```
//! let mut ui = tokui::Tokui::new().unwrap();
//! ui.compile("window \"hi\" { label \"hello\" }", "hi.tui", 320, 200).unwrap();
//! assert!(ui.nodes() > 0);
//! ui.paint();
//! assert!(ui.ppm().starts_with(b"P6"));
//! ```

use std::fmt;
use std::sync::{Mutex, MutexGuard};

mod ffi {
    #![allow(non_camel_case_types)]
    pub type I64 = i64;
    extern "C" {
        pub fn tokui_init() -> I64;
        pub fn tokui_version() -> I64;
        pub fn tokui_version_addr() -> I64;
        pub fn tokui_version_len() -> I64;
        pub fn tokui_compile(
            src: *const u8, src_len: I64,
            label: *const u8, label_len: I64,
            w: I64, h: I64,
        ) -> I64;
        pub fn tokui_scene_json() -> I64;
        pub fn tokui_draw_json() -> I64;
        pub fn tokui_draw_bin() -> I64;
        pub fn tokui_html() -> I64;
        pub fn tokui_canvas() -> I64;
        pub fn tokui_parse_tdl(data: *const u8, len: I64) -> I64;
        pub fn tokui_paint() -> I64;
        pub fn tokui_ppm() -> I64;
        pub fn tokui_rgba_rows(y0: I64, rows: I64) -> I64;
        pub fn tokui_out_addr() -> I64;
        pub fn tokui_error_addr() -> I64;
        pub fn tokui_error_len() -> I64;
        pub fn tokui_error_line() -> I64;
        pub fn tokui_nodes() -> I64;
        pub fn tokui_scene_ops() -> I64;
        pub fn tokui_draw_ops() -> I64;
        pub fn tokui_viewport_w() -> I64;
        pub fn tokui_viewport_h() -> I64;
        pub fn tokui_tdl_version() -> I64;
        pub fn tokui_arena_used() -> I64;
        pub fn tokui_comp_begin(w: I64, h: I64) -> I64;
        pub fn tokui_comp_region(x: I64, y: I64, w: I64, h: I64) -> I64;
        pub fn tokui_comp_layer(
            label: *const u8, label_len: I64,
            data: *const u8, len: I64,
        ) -> I64;
        pub fn tokui_comp_rect(
            kind: I64, col: I64, alpha: I64, radius: I64, width: I64,
        ) -> I64;
        pub fn tokui_comp_finish() -> I64;
        pub fn tokui_comp_out_len() -> I64;
        pub fn tokui_comp_error_addr() -> I64;
        pub fn tokui_comp_error_len() -> I64;
        pub fn tokui_comp_error_label_addr() -> I64;
        pub fn tokui_comp_error_label_len() -> I64;
    }
}

static LOCK: Mutex<()> = Mutex::new(());

/// Library version string, e.g. `"0.3.0"`.
pub fn version() -> String {
    // SAFETY: static string in the library object, never freed.
    unsafe {
        let addr = ffi::tokui_version_addr() as *const u8;
        let len = ffi::tokui_version_len() as usize;
        String::from_utf8_lossy(std::slice::from_raw_parts(addr, len))
            .into_owned()
    }
}

/// Packed version: major*10000 + minor*100 + patch.
pub fn version_packed() -> i64 {
    unsafe { ffi::tokui_version() }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// Another `Tokui` instance is alive (single-threaded lib).
    Busy,
    /// Compile failed: status 1 parse/image (line valid),
    /// 2 layout/lower, 3 bad viewport.
    Compile { status: i64, line: i64, message: String },
    /// `.tdl` parse failed.
    ParseTdl { message: String },
    /// Composite failed; `label` names the offending layer.
    Composite { message: String, label: String },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Busy => write!(f, "tokui: another instance is alive"),
            Error::Compile { line, message, .. } if *line > 0 => {
                write!(f, "tokui: line {line}: {message}")
            }
            Error::Compile { message, .. } => write!(f, "tokui: {message}"),
            Error::ParseTdl { message } => write!(f, "tokui: {message}"),
            Error::Composite { message, label } => {
                write!(f, "tokui composite ({label}): {message}")
            }
        }
    }
}
impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// One tokui session. Holds the process-wide library lock;
/// drop it before creating another.
pub struct Tokui {
    _guard: MutexGuard<'static, ()>,
}

fn out_bytes(len: i64) -> Vec<u8> {
    if len <= 0 {
        return Vec::new();
    }
    // SAFETY: out buffer holds `len` valid bytes until the
    // next output call; we copy before returning.
    unsafe {
        let addr = ffi::tokui_out_addr() as *const u8;
        std::slice::from_raw_parts(addr, len as usize).to_vec()
    }
}

fn err_string(addr: i64, len: i64) -> String {
    if len <= 0 {
        return String::new();
    }
    unsafe {
        String::from_utf8_lossy(std::slice::from_raw_parts(
            addr as *const u8,
            len as usize,
        ))
        .into_owned()
    }
}

impl Tokui {
    pub fn new() -> Result<Self> {
        let guard = LOCK.try_lock().map_err(|_| Error::Busy)?;
        unsafe { ffi::tokui_init() };
        Ok(Tokui { _guard: guard })
    }

    /// Compile `.tui` source at viewport `w`×`h`. `label`
    /// names the source; image paths resolve relative to it.
    pub fn compile(
        &mut self,
        src: &str,
        label: &str,
        w: i64,
        h: i64,
    ) -> Result<()> {
        let st = unsafe {
            ffi::tokui_compile(
                src.as_ptr(), src.len() as i64,
                label.as_ptr(), label.len() as i64,
                w, h,
            )
        };
        if st == 0 {
            Ok(())
        } else {
            Err(Error::Compile {
                status: st,
                line: unsafe { ffi::tokui_error_line() },
                message: err_string(
                    unsafe { ffi::tokui_error_addr() },
                    unsafe { ffi::tokui_error_len() },
                ),
            })
        }
    }

    pub fn scene_json(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_scene_json() })
    }
    pub fn draw_json(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_draw_json() })
    }
    /// Binary draw list (`.tdl`, v2; v1 still parses).
    pub fn draw_bin(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_draw_bin() })
    }
    pub fn html(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_html() })
    }
    pub fn canvas(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_canvas() })
    }

    /// Load a `.tdl` as the current draw list.
    pub fn parse_tdl(&mut self, data: &[u8]) -> Result<()> {
        let ok = unsafe {
            ffi::tokui_parse_tdl(data.as_ptr(), data.len() as i64)
        };
        if ok == 1 {
            Ok(())
        } else {
            Err(Error::ParseTdl {
                message: err_string(
                    unsafe { ffi::tokui_error_addr() },
                    unsafe { ffi::tokui_error_len() },
                ),
            })
        }
    }

    /// Rasterise the current draw list into the framebuffer.
    pub fn paint(&mut self) {
        unsafe { ffi::tokui_paint() };
    }
    /// PPM bytes of the painted frame (call after `paint`).
    pub fn ppm(&mut self) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_ppm() })
    }
    /// RGBA8 rows `y0..y0+rows` of the painted frame,
    /// clamped; stream a full frame as row chunks.
    pub fn rgba_rows(&mut self, y0: i64, rows: i64) -> Vec<u8> {
        out_bytes(unsafe { ffi::tokui_rgba_rows(y0, rows) })
    }

    pub fn nodes(&self) -> i64 { unsafe { ffi::tokui_nodes() } }
    pub fn scene_ops(&self) -> i64 { unsafe { ffi::tokui_scene_ops() } }
    pub fn draw_ops(&self) -> i64 { unsafe { ffi::tokui_draw_ops() } }
    pub fn viewport(&self) -> (i64, i64) {
        unsafe { (ffi::tokui_viewport_w(), ffi::tokui_viewport_h()) }
    }
    pub fn tdl_version(&self) -> i64 {
        unsafe { ffi::tokui_tdl_version() }
    }
    /// Arena bytes in use inside the library object; steady
    /// rendering does not grow it.
    pub fn arena_used(&self) -> i64 {
        unsafe { ffi::tokui_arena_used() }
    }

    /// Start an in-memory composite at `w`×`h`.
    pub fn composite(&mut self, w: i64, h: i64) -> Result<Composite<'_>> {
        let ok = unsafe { ffi::tokui_comp_begin(w, h) };
        if ok == 1 {
            Ok(Composite { _ui: self })
        } else {
            Err(self.comp_error())
        }
    }

    fn comp_error(&self) -> Error {
        Error::Composite {
            message: err_string(
                unsafe { ffi::tokui_comp_error_addr() },
                unsafe { ffi::tokui_comp_error_len() },
            ),
            label: err_string(
                unsafe { ffi::tokui_comp_error_label_addr() },
                unsafe { ffi::tokui_comp_error_label_len() },
            ),
        }
    }
}

/// Composite builder: items in paint order. `region` sets
/// the pending x/y/w/h for the next layer/rect. `finish`
/// validates everything before emitting and returns the
/// merged `.tdl`; the merged list becomes current, so
/// `paint`/`draw_json` work on it afterwards.
pub struct Composite<'a> {
    _ui: &'a mut Tokui,
}

impl Composite<'_> {
    pub fn region(&mut self, x: i64, y: i64, w: i64, h: i64) -> &mut Self {
        unsafe { ffi::tokui_comp_region(x, y, w, h) };
        self
    }
    /// Add a `.tdl` layer at the pending region. Bytes are
    /// copied into staging; the caller's buffer is reusable.
    pub fn layer(&mut self, label: &str, tdl: &[u8]) -> Result<&mut Self> {
        let ok = unsafe {
            ffi::tokui_comp_layer(
                label.as_ptr(), label.len() as i64,
                tdl.as_ptr(), tdl.len() as i64,
            )
        };
        if ok == 1 { Ok(self) } else { Err(self._ui.comp_error()) }
    }
    /// Fill rect (kind 1) / ring (kind 2), `col` = 0xRRGGBB.
    pub fn rect(
        &mut self, kind: i64, col: i64, alpha: i64,
        radius: i64, width: i64,
    ) -> Result<&mut Self> {
        let ok = unsafe {
            ffi::tokui_comp_rect(kind, col, alpha, radius, width)
        };
        if ok == 1 { Ok(self) } else { Err(self._ui.comp_error()) }
    }
    pub fn finish(self) -> Result<Vec<u8>> {
        let ok = unsafe { ffi::tokui_comp_finish() };
        if ok == 1 {
            Ok(out_bytes(unsafe { ffi::tokui_comp_out_len() }))
        } else {
            Err(self._ui.comp_error())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // One test fn: the library is single-instance by design.
    #[test]
    fn compile_paint_composite() {
        assert_eq!(version(), "0.3.0");
        assert_eq!(version_packed(), 300);
        let mut ui = Tokui::new().unwrap();
        assert!(matches!(Tokui::new(), Err(Error::Busy)));
        ui.compile(
            "window \"hi\" { col { label \"hello\" button \"Go\" primary } }",
            "hi.tui", 320, 200,
        )
        .unwrap();
        assert!(ui.nodes() > 0 && ui.draw_ops() > 0);
        let tdl = ui.draw_bin();
        assert!(!tdl.is_empty());
        ui.paint();
        assert!(ui.ppm().starts_with(b"P6"));
        assert_eq!(ui.rgba_rows(0, 2).len(), 320 * 2 * 4);
        // error is a value with a line number
        let e = ui.compile("window {", "bad.tui", 320, 200).unwrap_err();
        assert!(matches!(e, Error::Compile { .. }));
        // composite the good list back in
        ui.compile("window \"a\" { label \"x\" }", "a.tui", 200, 120)
            .unwrap();
        let layer = ui.draw_bin();
        let mut comp = ui.composite(400, 300).unwrap();
        comp.region(10, 10, 200, 120);
        comp.layer("a", &layer).unwrap();
        comp.region(0, 0, 400, 300);
        comp.rect(2, 0xCF7DFF, 255, 8, 2).unwrap();
        let merged = comp.finish().unwrap();
        assert!(!merged.is_empty());
        ui.parse_tdl(&merged).unwrap();
        ui.paint();
        assert!(ui.ppm().starts_with(b"P6"));
    }
}
