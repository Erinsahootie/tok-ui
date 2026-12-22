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
        pub fn tokui_set_time(ms: I64) -> I64;
        pub fn tokui_time() -> I64;
        pub fn tokui_paint() -> I64;
        pub fn tokui_ppm() -> I64;
        pub fn tokui_rgba_rows(y0: I64, rows: I64) -> I64;
        pub fn tokui_hit_test(x: I64, y: I64) -> I64;
        pub fn tokui_hit_id_addr() -> I64;
        pub fn tokui_hit_id_len() -> I64;
        pub fn tokui_hit_kind_addr() -> I64;
        pub fn tokui_hit_kind_len() -> I64;
        pub fn tokui_hit_node() -> I64;
        pub fn tokui_hit_control() -> I64;
        pub fn tokui_hit_x() -> I64;
        pub fn tokui_hit_y() -> I64;
        pub fn tokui_hit_w() -> I64;
        pub fn tokui_hit_h() -> I64;
        pub fn tokui_hit_depth() -> I64;
        pub fn tokui_focus_count() -> I64;
        pub fn tokui_focus_node(i: I64) -> I64;
        pub fn tokui_focus_id_addr(i: I64) -> I64;
        pub fn tokui_focus_id_len(i: I64) -> I64;
        pub fn tokui_scroll_max(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_scroll_y(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_scroll_content(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_scroll_to(id: *const u8, id_len: I64, y: I64) -> I64;
        pub fn tokui_scroll_by(id: *const u8, id_len: I64, delta: I64) -> I64;
        pub fn tokui_scroll_wheel(id: *const u8, id_len: I64, notches: I64) -> I64;
        pub fn tokui_scroll_page(id: *const u8, id_len: I64, dir: I64) -> I64;
        pub fn tokui_scroll_drag(id: *const u8, id_len: I64, dy: I64) -> I64;
        pub fn tokui_scroll_thumb_y(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_scroll_thumb_h(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_scroll_to_thumb(id: *const u8, id_len: I64, py: I64) -> I64;
        pub fn tokui_caret_set(id: *const u8, id_len: I64, caret: I64, sel0: I64, sel1: I64) -> I64;
        pub fn tokui_caret(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_sel_start(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_sel_end(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_caret_at(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        pub fn tokui_contextmenu_show(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        pub fn tokui_contextmenu_hide(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_contextmenu_open(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_hover_begin(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_hover_end(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_tooltip_visible(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_tree_toggle(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_tree_set(id: *const u8, id_len: I64, open: I64) -> I64;
        pub fn tokui_split_ratio(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_split_set(id: *const u8, id_len: I64, ratio: I64) -> I64;
        pub fn tokui_split_dir(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_split_handle(id: *const u8, id_len: I64) -> I64;
        pub fn tokui_table_sort(id: *const u8, id_len: I64, col: I64, desc: I64) -> I64;
        pub fn tokui_drag_begin(id: *const u8, id_len: I64, x: I64, y: I64) -> I64;
        pub fn tokui_drag_begin_at(x: I64, y: I64) -> I64;
        pub fn tokui_drag_move(x: I64, y: I64) -> I64;
        pub fn tokui_drag_drop() -> I64;
        pub fn tokui_drag_cancel() -> I64;
        pub fn tokui_drag_apply_reorder() -> I64;
        pub fn tokui_drag_active() -> I64;
        pub fn tokui_drag_source_id_addr() -> I64;
        pub fn tokui_drag_source_id_len() -> I64;
        pub fn tokui_drag_target_id_addr() -> I64;
        pub fn tokui_drag_target_id_len() -> I64;
        pub fn tokui_drag_type_addr() -> I64;
        pub fn tokui_drag_type_len() -> I64;
        pub fn tokui_drag_data_addr() -> I64;
        pub fn tokui_drag_data_len() -> I64;
        pub fn tokui_drag_insert_index() -> I64;
        pub fn tokui_drop_source_id_addr() -> I64;
        pub fn tokui_drop_source_id_len() -> I64;
        pub fn tokui_drop_target_id_addr() -> I64;
        pub fn tokui_drop_target_id_len() -> I64;
        pub fn tokui_drop_type_addr() -> I64;
        pub fn tokui_drop_type_len() -> I64;
        pub fn tokui_drop_data_addr() -> I64;
        pub fn tokui_drop_data_len() -> I64;
        pub fn tokui_focus_kind_addr(i: I64) -> I64;
        pub fn tokui_focus_kind_len(i: I64) -> I64;
        pub fn tokui_focus_next(cur: I64) -> I64;
        pub fn tokui_focus_prev(cur: I64) -> I64;
        pub fn tokui_focus_index_of_id(
            id: *const u8, id_len: I64,
        ) -> I64;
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

/// Library version string, e.g. `"0.7.0"`.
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

/// Window/dialog title control under the point, if any.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Control {
    None,
    Minimize,
    Maximize,
    Close,
}

/// What is under a point: the winning `id=` node (or a
/// window/dialog title control). See [`Tokui::hit_test`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hit {
    /// Node `id=` (empty only for a title control on a
    /// window/dialog with no id).
    pub id: String,
    /// Primitive kind name, e.g. `"button"`, `"window"`.
    pub kind: String,
    /// Node index in the compiled tree (root = 0).
    pub node: i64,
    pub control: Control,
    /// Winner box (the control hit box for a control hit).
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    /// Tree depth (root = 0).
    pub depth: i64,
}

/// One focusable node, in focus (source) order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FocusTarget {
    pub id: String,
    pub kind: String,
    pub node: i64,
}

/// A completed drag-and-drop (or the live session).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DragInfo {
    pub source: String,
    pub target: String,
    pub drag_type: String,
    pub data: String,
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

    /// Set the animation clock (host milliseconds, a pure
    /// function of time; default 0 = static). Compile once,
    /// then `set_time(ms)` per frame: spinner arcs
    /// (800ms/turn) and indeterminate-progress segments
    /// patch in place, no recompile. Same ms => same pixels.
    pub fn set_time(&mut self, ms: i64) {
        unsafe { ffi::tokui_set_time(ms) };
    }
    /// Current animation clock in milliseconds.
    pub fn time(&self) -> i64 {
        unsafe { ffi::tokui_time() }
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

    /// Hit-test the component from the last successful
    /// `compile`: the last candidate in paint order (parent
    /// before children, siblings in source order, so the
    /// deepest/topmost wins) among nodes with a non-empty
    /// `id=` whose box contains the point (half-open,
    /// rounded corners ignored) and which survive the
    /// effective clip (viewport + clipping ancestors:
    /// `scroll` always, other containers on content
    /// overflow). Nodes without `id=` never block.
    /// Window/dialog title controls are synthetic
    /// candidates. `None` is a miss, not an error; after
    /// `parse_tdl`/composite there is no node tree, so
    /// every point misses.
    pub fn hit_test(&mut self, x: i64, y: i64) -> Option<Hit> {
        if unsafe { ffi::tokui_hit_test(x, y) } != 1 {
            return None;
        }
        // SAFETY: id/kind slices are valid until the next
        // compile; copied out here before returning.
        let control = match unsafe { ffi::tokui_hit_control() } {
            1 => Control::Minimize,
            2 => Control::Maximize,
            3 => Control::Close,
            _ => Control::None,
        };
        Some(Hit {
            id: err_string(
                unsafe { ffi::tokui_hit_id_addr() },
                unsafe { ffi::tokui_hit_id_len() },
            ),
            kind: err_string(
                unsafe { ffi::tokui_hit_kind_addr() },
                unsafe { ffi::tokui_hit_kind_len() },
            ),
            node: unsafe { ffi::tokui_hit_node() },
            control,
            x: unsafe { ffi::tokui_hit_x() },
            y: unsafe { ffi::tokui_hit_y() },
            w: unsafe { ffi::tokui_hit_w() },
            h: unsafe { ffi::tokui_hit_h() },
            depth: unsafe { ffi::tokui_hit_depth() },
        })
    }

    /// Focusable nodes (button, input, toggle, slider, tab,
    /// item, checkbox, radio, select, textarea) with an
    /// `id=` and a visible box, in source order. The host
    /// owns the current-focus index; move it with
    /// [`Tokui::focus_next`] / [`Tokui::focus_prev`].
    pub fn focusables(&mut self) -> Vec<FocusTarget> {
        let n = unsafe { ffi::tokui_focus_count() };
        (0..n)
            .map(|i| FocusTarget {
                id: err_string(
                    unsafe { ffi::tokui_focus_id_addr(i) },
                    unsafe { ffi::tokui_focus_id_len(i) },
                ),
                kind: err_string(
                    unsafe { ffi::tokui_focus_kind_addr(i) },
                    unsafe { ffi::tokui_focus_kind_len(i) },
                ),
                node: unsafe { ffi::tokui_focus_node(i) },
            })
            .collect()
    }

    /// Next focus index after `cur`, wrapping last -> 0.
    /// `cur = -1` (nothing focused) enters at 0; no
    /// focusables -> -1.
    pub fn focus_next(&mut self, cur: i64) -> i64 {
        unsafe { ffi::tokui_focus_next(cur) }
    }

    /// Previous focus index before `cur`, wrapping 0 ->
    /// last. `cur = -1` enters at the last; no focusables
    /// -> -1.
    pub fn focus_prev(&mut self, cur: i64) -> i64 {
        unsafe { ffi::tokui_focus_prev(cur) }
    }

    /// Focus index of the focusable with this `id=`, or
    /// -1 (unknown, empty, disabled, or hidden at the
    /// compiled width).
    pub fn focus_index_of_id(&mut self, id: &str) -> i64 {
        unsafe {
            ffi::tokui_focus_index_of_id(
                id.as_ptr(), id.len() as i64,
            )
        }
    }

    /// Max scroll offset (px) of the scrollable node with
    /// this `id=` (`scroll`, `vlist`/`list virtual`, or
    /// `list` with `y=`); `None` if there is no such node
    /// in the last successful compile.
    pub fn scroll_max(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_max(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Current (clamped) scroll offset in px; see
    /// [`Tokui::scroll_max`].
    pub fn scroll_y(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_y(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Full content height in px (viewport + max offset
    /// when overflowing); see [`Tokui::scroll_max`].
    pub fn scroll_content(&mut self, id: &str) -> Option<i64> {
        let v = unsafe {
            ffi::tokui_scroll_content(id.as_ptr(), id.len() as i64)
        };
        if v < 0 { None } else { Some(v) }
    }
    /// Set the scroll offset (clamped to `[0, scroll_max]`)
    /// and re-run layout + scene + draw on the current
    /// tree, no re-parse. `false` if `id` names no
    /// scrollable node. The host owns wheel/touch input.
    pub fn scroll_to(&mut self, id: &str, y: i64) -> bool {
        (unsafe {
            ffi::tokui_scroll_to(id.as_ptr(), id.len() as i64, y)
        }) == 1
    }

    // ---- Round 3 host APIs ----
    // Unknown/wrong-kind id is `None`/`false`, never an
    // error; mutating calls re-layout the current tree.
    fn id_i64(&mut self, id: &str, f: unsafe extern "C" fn(*const u8, i64) -> i64) -> Option<i64> {
        let v = unsafe { f(id.as_ptr(), id.len() as i64) };
        if v < 0 { None } else { Some(v) }
    }
    /// Scroll by a raw delta; returns the new offset.
    pub fn scroll_by(&mut self, id: &str, delta: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_by(id.as_ptr(), id.len() as i64, delta) };
        if v < 0 { None } else { Some(v) }
    }
    /// Wheel notches (54px each); returns the new offset.
    pub fn scroll_wheel(&mut self, id: &str, notches: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_wheel(id.as_ptr(), id.len() as i64, notches) };
        if v < 0 { None } else { Some(v) }
    }
    /// One page (viewport less a line) in `dir`'s sign.
    pub fn scroll_page(&mut self, id: &str, dir: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_page(id.as_ptr(), id.len() as i64, dir) };
        if v < 0 { None } else { Some(v) }
    }
    /// Touch drag `dy` (content follows the finger).
    pub fn scroll_drag(&mut self, id: &str, dy: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_drag(id.as_ptr(), id.len() as i64, dy) };
        if v < 0 { None } else { Some(v) }
    }
    /// Painted scrollbar thumb y/h (`None`: no overflow).
    pub fn scroll_thumb(&mut self, id: &str) -> Option<(i64, i64)> {
        let y = self.id_i64(id, ffi::tokui_scroll_thumb_y)?;
        let h = self.id_i64(id, ffi::tokui_scroll_thumb_h)?;
        Some((y, h))
    }
    /// Map a pointer y on the scrollbar track to an offset.
    pub fn scroll_to_thumb(&mut self, id: &str, py: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_scroll_to_thumb(id.as_ptr(), id.len() as i64, py) };
        if v < 0 { None } else { Some(v) }
    }
    /// Set caret/selection on an input/textarea (clamped
    /// into `value=`; negative clears that part).
    pub fn caret_set(&mut self, id: &str, caret: i64, sel: Option<(i64, i64)>) -> bool {
        let (a, b) = sel.unwrap_or((-1, -1));
        (unsafe { ffi::tokui_caret_set(id.as_ptr(), id.len() as i64, caret, a, b) }) == 1
    }
    /// Current caret index, if one is set.
    pub fn caret(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_caret)
    }
    /// Current selection range, if one is set.
    pub fn selection(&mut self, id: &str) -> Option<(i64, i64)> {
        let a = self.id_i64(id, ffi::tokui_sel_start)?;
        let b = self.id_i64(id, ffi::tokui_sel_end)?;
        Some((a, b))
    }
    /// Click point -> text index in an input/textarea.
    pub fn caret_at(&mut self, id: &str, x: i64, y: i64) -> Option<i64> {
        let v = unsafe { ffi::tokui_caret_at(id.as_ptr(), id.len() as i64, x, y) };
        if v < 0 { None } else { Some(v) }
    }
    /// Show a `for=`-triggered context menu at a point.
    pub fn contextmenu_show(&mut self, id: &str, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_contextmenu_show(id.as_ptr(), id.len() as i64, x, y) }) == 1
    }
    pub fn contextmenu_hide(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_contextmenu_hide(id.as_ptr(), id.len() as i64) }) == 1
    }
    /// `Some(true/false)` open state; `None` if not a menu.
    pub fn contextmenu_open(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_contextmenu_open(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Stamp the hover clock for a `delay=` tooltip.
    pub fn hover_begin(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_hover_begin(id.as_ptr(), id.len() as i64) }) == 1
    }
    pub fn hover_end(&mut self, id: &str) -> bool {
        (unsafe { ffi::tokui_hover_end(id.as_ptr(), id.len() as i64) }) == 1
    }
    pub fn tooltip_visible(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_tooltip_visible(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Toggle a tnode; returns the new open state.
    pub fn tree_toggle(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_tree_toggle(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    pub fn tree_set(&mut self, id: &str, open: bool) -> bool {
        (unsafe { ffi::tokui_tree_set(id.as_ptr(), id.len() as i64, open as i64) }) == 1
    }
    /// Split ratio percent (5..=95).
    pub fn split_ratio(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_split_ratio)
    }
    pub fn split_set(&mut self, id: &str, ratio: i64) -> bool {
        (unsafe { ffi::tokui_split_set(id.as_ptr(), id.len() as i64, ratio) }) == 1
    }
    /// Split direction: `Some(false)` row, `Some(true)` col.
    pub fn split_is_col(&mut self, id: &str) -> Option<bool> {
        match unsafe { ffi::tokui_split_dir(id.as_ptr(), id.len() as i64) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    /// Handle coordinate along the split axis.
    pub fn split_handle(&mut self, id: &str) -> Option<i64> {
        self.id_i64(id, ffi::tokui_split_handle)
    }
    /// Stable table sort by column; head rows stay put.
    pub fn table_sort(&mut self, id: &str, col: i64, desc: bool) -> bool {
        (unsafe { ffi::tokui_table_sort(id.as_ptr(), id.len() as i64, col, desc as i64) }) == 1
    }

    /// Begin dragging a `draggable` node by id.
    pub fn drag_begin(&mut self, id: &str, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_drag_begin(id.as_ptr(), id.len() as i64, x, y) }) == 1
    }
    /// Begin dragging the topmost draggable under a point.
    pub fn drag_begin_at(&mut self, x: i64, y: i64) -> bool {
        (unsafe { ffi::tokui_drag_begin_at(x, y) }) == 1
    }
    /// Move the drag pointer: `Some(true)` over an
    /// accepting dropzone, `Some(false)` over none,
    /// `None` with no session.
    pub fn drag_move(&mut self, x: i64, y: i64) -> Option<bool> {
        match unsafe { ffi::tokui_drag_move(x, y) } {
            1 => Some(true),
            0 => Some(false),
            _ => None,
        }
    }
    pub fn drag_drop(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_drop() }) == 1
    }
    pub fn drag_cancel(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_cancel() }) == 1
    }
    /// Drop + move the source node in the tree (list
    /// reorder / append into a container dropzone).
    pub fn drag_apply_reorder(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_apply_reorder() }) == 1
    }
    pub fn drag_active(&mut self) -> bool {
        (unsafe { ffi::tokui_drag_active() }) == 1
    }
    pub fn drag_insert_index(&mut self) -> Option<i64> {
        let v = unsafe { ffi::tokui_drag_insert_index() };
        if v < 0 { None } else { Some(v) }
    }
    /// Live session source/target/type/data (empty target
    /// when not over an accepting dropzone).
    pub fn drag_info(&mut self) -> Option<DragInfo> {
        if !self.drag_active() { return None; }
        Some(DragInfo {
            source: err_string(unsafe { ffi::tokui_drag_source_id_addr() }, unsafe { ffi::tokui_drag_source_id_len() }),
            target: err_string(unsafe { ffi::tokui_drag_target_id_addr() }, unsafe { ffi::tokui_drag_target_id_len() }),
            drag_type: err_string(unsafe { ffi::tokui_drag_type_addr() }, unsafe { ffi::tokui_drag_type_len() }),
            data: err_string(unsafe { ffi::tokui_drag_data_addr() }, unsafe { ffi::tokui_drag_data_len() }),
        })
    }
    /// Last completed drop, until the next begin/compile.
    pub fn drop_info(&mut self) -> Option<DragInfo> {
        let source = err_string(unsafe { ffi::tokui_drop_source_id_addr() }, unsafe { ffi::tokui_drop_source_id_len() });
        if source.is_empty() { return None; }
        Some(DragInfo {
            source,
            target: err_string(unsafe { ffi::tokui_drop_target_id_addr() }, unsafe { ffi::tokui_drop_target_id_len() }),
            drag_type: err_string(unsafe { ffi::tokui_drop_type_addr() }, unsafe { ffi::tokui_drop_type_len() }),
            data: err_string(unsafe { ffi::tokui_drop_data_addr() }, unsafe { ffi::tokui_drop_data_len() }),
        })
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
        assert_eq!(version(), "0.7.0");
        assert_eq!(version_packed(), 700);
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
        // hit-testing + focus order on the compiled tree
        ui.compile(
            "window \"T\" id=win { col pad=0 gap=0 { \
             button \"Go\" id=go w=100 h=40 \
             input \"n\" id=name w=100 h=40 } }",
            "hit.tui", 320, 200,
        )
        .unwrap();
        let hit = ui.hit_test(300, 20).unwrap();
        assert_eq!(hit.control, Control::Close);
        assert_eq!((hit.id.as_str(), hit.kind.as_str()), ("win", "window"));
        assert_eq!(ui.hit_test(260, 20).unwrap().control,
                   Control::Minimize);
        assert_eq!(ui.hit_test(160, 20).unwrap().id, "win");
        let go = ui.hit_test(20, 70).unwrap();
        assert_eq!((go.id.as_str(), go.kind.as_str()), ("go", "button"));
        assert_eq!(go.control, Control::None);
        assert!(go.depth > 0 && go.w == 100 && go.h == 40);
        assert_eq!(ui.hit_test(20, 110).unwrap().id, "name");
        assert!(ui.hit_test(-1, 20).is_none());
        let foc: Vec<String> =
            ui.focusables().into_iter().map(|f| f.id).collect();
        assert_eq!(foc, ["go", "name"]);
        assert_eq!(ui.focus_next(-1), 0);
        assert_eq!(ui.focus_next(0), 1);
        assert_eq!(ui.focus_next(1), 0);
        assert_eq!(ui.focus_prev(-1), 1);
        assert_eq!(ui.focus_prev(0), 1);
        assert_eq!(ui.focus_prev(1), 0);
        assert_eq!(ui.focus_index_of_id("name"), 1);
        assert_eq!(ui.focus_index_of_id("nope"), -1);
        assert_eq!(ui.focus_index_of_id(""), -1);
        // a .tdl has no node tree: every point misses
        let tdl2 = ui.draw_bin();
        ui.parse_tdl(&tdl2).unwrap();
        assert!(ui.hit_test(20, 70).is_none());
        assert!(ui.focusables().is_empty());
        assert_eq!(ui.focus_next(-1), -1);
        assert_eq!(ui.focus_prev(-1), -1);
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
        comp.rect(2, 0x8F00FF, 255, 8, 2).unwrap();
        let merged = comp.finish().unwrap();
        assert!(!merged.is_empty());
        ui.parse_tdl(&merged).unwrap();
        ui.paint();
        assert!(ui.ppm().starts_with(b"P6"));
        // Round 3 host APIs
        ui.compile(
            "col pad=0 gap=0 { button \"File\" id=filebtn \
             contextmenu id=filemenu for=filebtn { \
             item \"Copy\" id=copy } \
             input value=\"hello world\" id=who \
             split ratio=30 id=sp { panel { label \"a\" } \
             panel { label \"b\" } } \
             scroll h=100 y=52 id=feed { col pad=0 gap=0 { \
             button \"r0\" h=26 button \"r1\" h=26 \
             button \"r2\" h=26 button \"r3\" h=26 \
             button \"r4\" h=26 button \"r5\" h=26 \
             button \"r6\" h=26 button \"r7\" h=26 } } \
             tree { tnode \"src\" id=src { \
             tnode \"main\" id=main } } \
             table id=tbl { row head { cell \"N\" } \
             row { cell \"b\" } row { cell \"a\" } } }",
            "r3.tui", 400, 700,
        )
        .unwrap();
        assert_eq!(ui.contextmenu_open("filemenu"), Some(false));
        assert!(ui.contextmenu_show("filemenu", 40, 60));
        assert_eq!(ui.contextmenu_open("filemenu"), Some(true));
        assert!(ui.contextmenu_hide("filemenu"));
        assert!(ui.caret_set("who", 5, Some((0, 5))));
        assert_eq!(ui.caret("who"), Some(5));
        assert_eq!(ui.selection("who"), Some((0, 5)));
        assert_eq!(ui.caret_at("who", 72, 54), Some(5));
        assert_eq!(ui.split_ratio("sp"), Some(30));
        assert_eq!(ui.split_is_col("sp"), Some(false));
        assert!(ui.split_set("sp", 50));
        assert_eq!(ui.split_handle("sp"), Some(196));
        assert_eq!(ui.scroll_wheel("feed", 1), Some(106));
        assert_eq!(ui.scroll_drag("feed", 54), Some(52));
        assert_eq!(ui.scroll_page("feed", 1), Some(108));
        assert_eq!(ui.scroll_thumb("feed").map(|t| t.1), Some(46));
        assert_eq!(ui.scroll_to_thumb("feed", 0), Some(0));
        assert_eq!(ui.tree_toggle("src"), Some(true));
        assert!(ui.tree_set("src", false));
        assert!(ui.table_sort("tbl", 0, false));
        assert_eq!(ui.tooltip_visible("who"), None);
        assert_eq!(ui.scroll_wheel("nope", 1), None);
        ui.compile("col { list id=l { item \"A\" id=a draggable dropzone drag-type=card drag-data=a1 item \"B\" id=b draggable dropzone drag-type=card } panel id=bin dropzone accept=card h=60 { label \"bin\" } }", "d.tui", 400, 300).unwrap();
        assert!(ui.drag_begin_at(20, 10));
        assert_eq!(ui.drag_move(20, 120), Some(true));
        assert_eq!(ui.drag_info().unwrap().target, "bin");
        assert!(ui.drag_drop());
        assert_eq!(ui.drop_info().unwrap().data, "a1");
    }
}
