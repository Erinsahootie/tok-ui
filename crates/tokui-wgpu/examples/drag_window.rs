//! tok-ui draggable window + real 3D, GPU-accelerated.
//!
//! A Bright & Cool desktop with one draggable window:
//! drag it by the titlebar, drag *inside* the viewport
//! to orbit a lit 3D scene (torus / cube / particles,
//! SHAPE button cycles), scroll to zoom. Window chrome,
//! buttons and the FPS readout are tok-ui draw-list ops
//! painted by the tokui-wgpu painter; the 3D scene is a
//! hand-written wgpu pipeline rendered into the window's
//! viewport rect (scissor + viewport) over the chrome.
//!
//! Run on the reference system:
//!   cd crates/tokui-wgpu
//!   cargo run --release --example drag_window
//! Headless logic proof (no window, no GPU):
//!   cargo run --example drag_window -- --selftest
//!
//! GPU honesty (hardware-GPU policy): the adapter is named on
//! stderr, in the OS titlebar and on-screen. No adapter
//! = loud message + exit 2, never silent software. A
//! CPU adapter (llvmpipe/SwiftShader/...) still runs but
//! is labelled SOFTWARE everywhere, loudly.

use std::sync::Arc;
use std::time::Instant;

use tokui_wgpu::{DrawList, Gpu, Op};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{Key, NamedKey};
use winit::window::{Window, WindowId};

// Bright & Cool (PLUTO-PALETTE.md / SPEC design tokens)
const VIOLET: [u8; 3] = [0x8F, 0x00, 0xFF];
const INDIGO_DEEP: [u8; 3] = [0x4B, 0x00, 0x82];
const TURQ: [u8; 3] = [0x40, 0xE0, 0xD0];
const BLUE: [u8; 3] = [0x03, 0x39, 0xF8]; // Vibrant Blue
const INDIGO: [u8; 3] = [0x3C, 0x40, 0xC6]; // Vibrant Indigo
const DEEP: [u8; 3] = [0x10, 0x10, 0x14];
const BASE: [u8; 3] = [0x23, 0x23, 0x2C];
const RAISED: [u8; 3] = [0x2E, 0x2E, 0x38];
const GREY: [u8; 3] = [0x73, 0x73, 0x82];
const DIM: [u8; 3] = [0xBE, 0xBE, 0xC9];
const WHITE: [u8; 3] = [0xFF, 0xFF, 0xFF];
const RED: [u8; 3] = [0xE5, 0x48, 0x4D];

const TITLE_H: f32 = 38.0;
const BOTTOM_H: f32 = 118.0; // buttons + status lines

#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}
impl Rect {
    // Reports whether a point lies inside the rectangle.
    fn contains(&self, x: f32, y: f32) -> bool {
        x >= self.x && x < self.x + self.w && y >= self.y && y < self.y + self.h
    }
    // Returns the centre point of the rectangle.
    fn centre(&self) -> (f32, f32) {
        (self.x + self.w / 2.0, self.y + self.h / 2.0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Shape {
    Torus,
    Cube,
    Particles,
}
impl Shape {
    // Returns the next shape in the cycle.
    fn next(self) -> Shape {
        match self {
            Shape::Torus => Shape::Cube,
            Shape::Cube => Shape::Particles,
            Shape::Particles => Shape::Torus,
        }
    }
    // Returns the display label.
    fn label(self) -> &'static str {
        match self {
            Shape::Torus => "TORUS",
            Shape::Cube => "CUBE",
            Shape::Particles => "PARTICLES",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Hit {
    Min,
    Max,
    Close,
    Reopen,
    Minus,
    Plus,
    ShapeBtn,
    SpinBtn,
    StressBtn,
    Title,
    Viewport,
    Desktop,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Drag {
    None,
    Window { dx: f32, dy: f32 },
    Orbit { lx: f32, ly: f32 },
}

/// Pure interaction state: no window, no GPU. The
/// --selftest drives exactly this, and the HTML preview
/// mirrors it function for function.
#[derive(Clone, Debug)]
struct State {
    win: Rect,
    saved: Rect, // pre-maximize rect
    minimized: bool,
    maximized: bool,
    hidden: bool, // closed: reopen button shows
    counter: i32,
    shape: Shape,
    spin: bool,
    stress: bool,
    yaw: f32,
    pitch: f32,
    zoom: f32,
    drag: Drag,
    pressed: Option<Hit>,
}

impl State {
    // Creates a new State.
    fn new(dw: f32, dh: f32) -> State {
        let w = (dw * 0.72).clamp(420.0, 860.0);
        let h = (dh * 0.78).clamp(360.0, 640.0);
        let win = Rect {
            x: (dw - w) / 2.0,
            y: ((dh - h) / 2.0).max(16.0),
            w,
            h,
        };
        State {
            win,
            saved: win,
            minimized: false,
            maximized: false,
            hidden: false,
            counter: 0,
            shape: Shape::Torus,
            spin: true,
            stress: false,
            yaw: 0.6,
            pitch: 0.45,
            zoom: 4.2,
            drag: Drag::None,
            pressed: None,
        }
    }

    // Returns the window body height below the title bar.
    // UI: window frame, title bar, and window controls.
    fn body_h(&self) -> f32 {
        if self.minimized {
            TITLE_H
        } else {
            self.win.h
        }
    }
    // Returns the window frame rectangle.
    // UI: window frame, title bar, and window controls.
    fn frame(&self) -> Rect {
        Rect { h: self.body_h(), ..self.win }
    }
    /// 3D viewport rect inside the window (None when
    /// minimized/hidden: nothing to render into).
    fn viewport(&self) -> Option<Rect> {
        if self.hidden || self.minimized {
            return None;
        }
        let v = Rect {
            x: self.win.x + 12.0,
            y: self.win.y + TITLE_H + 10.0,
            w: self.win.w - 24.0,
            h: self.win.h - TITLE_H - 10.0 - BOTTOM_H,
        };
        if v.w > 40.0 && v.h > 40.0 {
            Some(v)
        } else {
            None
        }
    }
    // Returns the rectangle of a window control.
    // UI: window frame, title bar, and window controls.
    fn control(&self, i: usize) -> Rect {
        // 0 minimize, 1 maximize, 2 close (right-aligned)
        Rect {
            x: self.win.x + self.win.w - 44.0 - (2 - i) as f32 * 42.0,
            y: self.win.y + 3.0,
            w: 36.0,
            h: TITLE_H - 6.0,
        }
    }
    // Returns the rectangle of the reopen button shown when closed.
    // UI: window frame, title bar, and window controls.
    fn reopen(&self, dh: f32) -> Rect {
        Rect { x: 18.0, y: dh - 58.0, w: 196.0, h: 40.0 }
    }
    // Returns the toolbar buttons with their hit targets and labels.
    fn buttons(&self) -> [(Hit, Rect, &'static str); 5] {
        let y = self.win.y + self.win.h - BOTTOM_H + 8.0;
        let x0 = self.win.x + 12.0;
        let gap = 8.0;
        let widths = [44.0, 44.0, 118.0, 104.0, 118.0];
        let hits = [
            Hit::Minus,
            Hit::Plus,
            Hit::ShapeBtn,
            Hit::SpinBtn,
            Hit::StressBtn,
        ];
        let labels = ["-", "+", "SHAPE", "SPIN", "STRESS"];
        let mut out = [(Hit::Desktop, Rect { x: 0.0, y: 0.0, w: 0.0, h: 0.0 }, ""); 5];
        let mut x = x0;
        for i in 0..5 {
            out[i] = (hits[i], Rect { x, y, w: widths[i], h: 36.0 }, labels[i]);
            x += widths[i] + gap;
        }
        out
    }

    // Hit-tests a point against the window, dock, and controls.
    // UI: window, dock, and control hit targets; pointer events.
    fn hit(&self, x: f32, y: f32, dh: f32) -> Hit {
        if self.hidden {
            return if self.reopen(dh).contains(x, y) {
                Hit::Reopen
            } else {
                Hit::Desktop
            };
        }
        for (i, h) in [Hit::Min, Hit::Max, Hit::Close].into_iter().enumerate() {
            if self.control(i).contains(x, y) {
                return h;
            }
        }
        if !self.minimized {
            for (h, r, _) in self.buttons() {
                if r.contains(x, y) {
                    return h;
                }
            }
            if let Some(v) = self.viewport() {
                if v.contains(x, y) {
                    return Hit::Viewport;
                }
            }
        }
        if y >= self.win.y && y < self.win.y + TITLE_H
            && x >= self.win.x && x < self.win.x + self.win.w
        {
            return Hit::Title;
        }
        Hit::Desktop
    }

    // Clamps the window inside the desktop bounds.
    // UI: window frame, title bar, and window controls.
    fn clamp_win(&mut self, dw: f32, dh: f32) {
        // titlebar always grabbable
        self.win.x = self.win.x.clamp(-self.win.w + 90.0, (dw - 90.0).max(0.0));
        self.win.y = self.win.y.clamp(0.0, (dh - TITLE_H).max(0.0));
    }

    // Toggles the window between maximised and restored.
    // UI: window frame, title bar, and window controls.
    fn toggle_max(&mut self, dw: f32, dh: f32) {
        if self.maximized {
            self.win = self.saved;
            self.maximized = false;
        } else {
            self.saved = self.win;
            self.win = Rect { x: 10.0, y: 10.0, w: dw - 20.0, h: dh - 20.0 };
            self.maximized = true;
            self.minimized = false;
        }
        self.clamp_win(dw, dh);
    }

    /// Returns true when the click did something.
    fn activate(&mut self, hit: Hit, dw: f32, dh: f32) -> bool {
        match hit {
            Hit::Min => {
                self.minimized = !self.minimized;
                true
            }
            Hit::Max => {
                self.toggle_max(dw, dh);
                true
            }
            Hit::Close => {
                self.hidden = true;
                true
            }
            Hit::Reopen => {
                self.hidden = false;
                true
            }
            Hit::Minus => {
                self.counter -= 1;
                true
            }
            Hit::Plus => {
                self.counter += 1;
                true
            }
            Hit::ShapeBtn => {
                self.shape = self.shape.next();
                true
            }
            Hit::SpinBtn => {
                self.spin = !self.spin;
                true
            }
            Hit::StressBtn => {
                self.stress = !self.stress;
                true
            }
            _ => false,
        }
    }

    // Handles a pointer press: drag, resize, or control activation.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_down(&mut self, x: f32, y: f32, dw: f32, dh: f32) {
        let hit = self.hit(x, y, dh);
        self.pressed = Some(hit);
        match hit {
            Hit::Title => {
                if !self.maximized {
                    self.drag = Drag::Window {
                        dx: x - self.win.x,
                        dy: y - self.win.y,
                    };
                }
            }
            Hit::Viewport => self.drag = Drag::Orbit { lx: x, ly: y },
            _ => {}
        }
        let _ = dw;
    }
    // Handles pointer movement during a drag or resize.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_move(&mut self, x: f32, y: f32, dw: f32, dh: f32) {
        match self.drag {
            Drag::Window { dx, dy } => {
                self.win.x = x - dx;
                self.win.y = y - dy;
                self.clamp_win(dw, dh);
            }
            Drag::Orbit { lx, ly } => {
                self.yaw += (x - lx) * 0.01;
                self.pitch = (self.pitch + (y - ly) * 0.01).clamp(-1.45, 1.45);
                self.drag = Drag::Orbit { lx: x, ly: y };
            }
            Drag::None => {}
        }
    }
    // Handles a pointer release, ending any drag or resize.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_up(&mut self, x: f32, y: f32, dw: f32, dh: f32) {
        let was_drag = self.drag;
        self.drag = Drag::None;
        // click = press+release on the same control, and
        // not the end of a window/orbit drag
        if was_drag == Drag::None {
            if let Some(p) = self.pressed {
                if self.hit(x, y, dh) == p {
                    self.activate(p, dw, dh);
                }
            }
        }
        self.pressed = None;
    }
    // Handles mouse-wheel scrolling over the window body.
    // UI: window, dock, and control hit targets; pointer events.
    fn wheel(&mut self, delta: f32) {
        self.zoom = (self.zoom - delta * 0.35).clamp(2.2, 8.0);
    }
}

// ---- draw-list op builders (kinds per lib.rs Op doc) ----

// Builds a draw operation of the given kind.
fn op(kind: u8, x: f32, y: f32, w: f32, h: f32, col: [u8; 3]) -> Op {
    Op {
        kind,
        alpha: 255,
        auxalpha: 255,
        x: x.round() as i16,
        y: y.round() as i16,
        w: w.round() as i16,
        h: h.round() as i16,
        col,
        auxcol: col,
        ..Default::default()
    }
}
// Appends a filled-rectangle draw operation.
// UI: painted window and dock elements.
fn fill(ops: &mut Vec<Op>, r: Rect, col: [u8; 3], alpha: u8, rad: u16) {
    let mut o = op(2, r.x, r.y, r.w, r.h, col);
    o.alpha = alpha;
    o.r = rad;
    ops.push(o);
}
// Appends a bordered-rectangle draw operation.
// UI: painted window and dock elements.
fn border(ops: &mut Vec<Op>, r: Rect, fillc: [u8; 3], ring: [u8; 3], width: i16, rad: u16) {
    let mut o = op(3, r.x, r.y, r.w, r.h, fillc);
    o.auxcol = ring;
    o.aux = width;
    o.r = rad;
    ops.push(o);
}
// Appends a circle draw operation.
// UI: painted window and dock elements.
fn circle(ops: &mut Vec<Op>, cx: f32, cy: f32, r: u16, col: [u8; 3], alpha: u8) {
    let mut o = op(6, cx, cy, 0.0, 0.0, col);
    o.r = r;
    o.alpha = alpha;
    ops.push(o);
}
// Appends a ring draw operation.
// UI: painted window and dock elements.
fn ring(ops: &mut Vec<Op>, cx: f32, cy: f32, r: u16, col: [u8; 3], width: i16) {
    let mut o = op(7, cx, cy, 0.0, 0.0, col);
    o.r = r;
    o.aux = width;
    ops.push(o);
}

/// Settled window controls:
/// minimize = horizontal solid blue rocket #3366FF,
/// maximize AND restore = double ring (blue front /
/// Violet back) orbiting like two planets (period 1.6s,
/// from frame time `t` seconds, matching wm-model.js
/// controlAnimation), close = red square disintegrating
/// (same pixel offsets as wm-model PIXEL_DELETE_B,
/// scaled x1.5 for these cells). Rocket-launch / pixel-dissolve
/// action animation is NOT wired here (no per-control
/// action clock in this demo) -- the JS model carries
/// those frames; this paints resting glyphs + orbit.
const ROCKET: [u8; 3] = [0x33, 0x66, 0xFF];
// Sets the window controls for the window.
fn window_controls(
    ops: &mut Vec<Op>,
    min_c: (f32, f32),
    max_c: (f32, f32),
    close_c: (f32, f32),
    maximized: bool,
    t: f32,
) {
    // rocket, nose right
    let (cx, cy) = min_c;
    for (dx, dy, w, h, rad) in [
        (-12.0, -10.0, 7.0, 5.0, 2u16), // top fin
        (-12.0, 5.0, 7.0, 5.0, 2),      // bottom fin
        (-14.0, -3.0, 4.0, 6.0, 1),     // tail
        (-10.0, -5.0, 16.0, 10.0, 5),   // body
        (6.0, -3.0, 4.0, 6.0, 1),       // nose
        (10.0, -2.0, 4.0, 4.0, 0),      // nose tip
    ] {
        fill(ops, Rect { x: cx + dx, y: cy + dy, w, h }, ROCKET, 255, rad);
    }
    circle(ops, cx + 3.0, cy, 2, INDIGO_DEEP, 255); // porthole
    // orbiting double-ring, maximize and restore alike
    let (cx, cy) = max_c;
    let _ = maximized;
    let ang = (135.0 + t / 1.6 * 360.0).to_radians();
    let (ox, oy) = (5.5 * ang.cos(), 5.5 * ang.sin());
    ring(ops, cx - ox, cy - oy, 8, VIOLET, 3); // back
    ring(ops, cx + ox, cy + oy, 8, ROCKET, 3); // front
    // square disintegrating
    let (cx, cy) = close_c;
    for (dx, dy) in [
        (-13.5, -13.5), (-7.5, -13.5), (-1.5, -13.5),
        (4.5, -13.5), (-13.5, -7.5), (-13.5, -1.5),
        (-13.5, 4.5), (-13.5, 10.5), (-7.5, 10.5),
        (10.5, -13.5), (10.5, -6.0), (1.5, 10.5),
        (9.0, 4.5), (15.0, 12.0), (16.5, -1.5),
    ] {
        fill(
            ops,
            Rect { x: cx + dx, y: cy + dy, w: 4.5, h: 4.5 },
            RED,
            255,
            0,
        );
    }
}

// Blends two colours by a fraction.
fn lerp_col(a: [u8; 3], b: [u8; 3], t: f32) -> [u8; 3] {
    let mut o = [0u8; 3];
    for i in 0..3 {
        o[i] = (a[i] as f32 + (b[i] as f32 - a[i] as f32) * t) as u8;
    }
    o
}

/// 3x5 pixel font, rows top..bottom, bit2 = left pixel.
/// Enough for labels/FPS/adapter on-screen without an
/// atlas (the HTML preview uses real text instead).
fn glyph(c: char) -> [u8; 5] {
    match c.to_ascii_uppercase() {
        'A' => [2, 5, 7, 5, 5],
        'B' => [6, 5, 6, 5, 6],
        'C' => [3, 4, 4, 4, 3],
        'D' => [6, 5, 5, 5, 6],
        'E' => [7, 4, 6, 4, 7],
        'F' => [7, 4, 6, 4, 4],
        'G' => [3, 4, 5, 5, 3],
        'H' => [5, 5, 7, 5, 5],
        'I' => [7, 2, 2, 2, 7],
        'J' => [1, 1, 1, 5, 2],
        'K' => [5, 5, 6, 5, 5],
        'L' => [4, 4, 4, 4, 7],
        'M' => [5, 7, 7, 5, 5],
        'N' => [5, 7, 7, 7, 5],
        'O' => [2, 5, 5, 5, 2],
        'P' => [6, 5, 6, 4, 4],
        'Q' => [2, 5, 5, 6, 3],
        'R' => [6, 5, 6, 5, 5],
        'S' => [3, 4, 2, 1, 6],
        'T' => [7, 2, 2, 2, 2],
        'U' => [5, 5, 5, 5, 7],
        'V' => [5, 5, 5, 5, 2],
        'W' => [5, 5, 7, 7, 5],
        'X' => [5, 5, 2, 5, 5],
        'Y' => [5, 5, 2, 2, 2],
        'Z' => [7, 1, 2, 4, 7],
        '0' => [7, 5, 5, 5, 7],
        '1' => [2, 6, 2, 2, 7],
        '2' => [6, 1, 2, 4, 7],
        '3' => [6, 1, 2, 1, 6],
        '4' => [5, 5, 7, 1, 1],
        '5' => [7, 4, 6, 1, 6],
        '6' => [3, 4, 6, 5, 2],
        '7' => [7, 1, 2, 2, 2],
        '8' => [2, 5, 2, 5, 2],
        '9' => [2, 5, 3, 1, 6],
        '-' => [0, 0, 7, 0, 0],
        '+' => [0, 2, 7, 2, 0],
        '.' => [0, 0, 0, 0, 2],
        ':' => [0, 2, 0, 2, 0],
        '/' => [1, 1, 2, 4, 4],
        '(' => [1, 2, 2, 2, 1],
        ')' => [4, 2, 2, 2, 4],
        '%' => [5, 1, 2, 4, 5],
        '!' => [2, 2, 2, 0, 2],
        _ => [0, 0, 0, 0, 0],
    }
}
// Returns the pixel width of a run of monospace cells at a scale.
// UI: painted window and dock elements.
fn text_w(s: &str, scale: f32) -> f32 {
    s.chars().count() as f32 * 4.0 * scale - scale
}
// Appends text draw operations.
// UI: painted window and dock elements.
fn text(ops: &mut Vec<Op>, x: f32, y: f32, s: &str, col: [u8; 3], scale: f32) {
    for (i, c) in s.chars().enumerate() {
        let g = glyph(c);
        for (row, bits) in g.iter().enumerate() {
            for col_i in 0..3 {
                if bits & (1 << (2 - col_i)) != 0 {
                    fill(
                        ops,
                        Rect {
                            x: x + (i * 4 + col_i) as f32 * scale,
                            y: y + row as f32 * scale,
                            w: scale,
                            h: scale,
                        },
                        col,
                        255,
                        0,
                    );
                }
            }
        }
    }
}

struct FrameInfo<'a> {
    fps: f32,
    ms: f32,
    adapter: &'a str,
    software: bool,
    quads: usize,
}

/// Whole desktop+window chrome as one draw list. The 3D
/// viewport is left as a deep well; the 3D pass draws
/// over it afterwards.
fn build_ops(st: &State, dw: f32, dh: f32, t: f32, info: &FrameInfo) -> DrawList {
    let mut ops: Vec<Op> = Vec::with_capacity(if st.stress { 4200 } else { 900 });
    // desktop: vertical gradient strips, indigo depth
    let strips = 28;
    for i in 0..strips {
        let f = i as f32 / (strips - 1) as f32;
        let col = if f < 0.55 {
            lerp_col(BASE, INDIGO_DEEP, f / 0.55)
        } else {
            lerp_col(INDIGO_DEEP, [0x0E, 0x7C, 0x72], (f - 0.55) / 0.45)
        };
        fill(
            &mut ops,
            Rect { x: 0.0, y: dh * i as f32 / strips as f32, w: dw, h: dh / strips as f32 + 1.0 },
            col,
            255,
            0,
        );
    }
    // drifting glow orbs + equalizer bars: motion you can
    // see even when the window is still
    for i in 0..7 {
        let fi = i as f32;
        let cx = dw * (0.12 + 0.13 * fi) + (t * 0.35 + fi * 1.7).sin() * 26.0;
        let cy = dh * 0.30 + (t * 0.5 + fi * 2.3).cos() * 34.0;
        circle(&mut ops, cx, cy, 46, if i % 2 == 0 { VIOLET } else { TURQ }, 34);
        circle(&mut ops, cx, cy, 5, TURQ, 200);
    }
    for i in 0..48 {
        let fi = i as f32;
        let h = 14.0 + 34.0 * (0.5 + 0.5 * (t * 2.6 + fi * 0.55).sin());
        let x = 16.0 + fi * ((dw - 32.0) / 48.0);
        fill(
            &mut ops,
            Rect { x, y: dh - 12.0 - h, w: 7.0, h },
            lerp_col(INDIGO, TURQ, fi / 47.0),
            150,
            3,
        );
    }
    if st.stress {
        // ~3000 extra animated quads: watch FPS hold
        for i in 0..3000u32 {
            let fi = i as f32;
            let x = ((i * 7919) % 997) as f32 / 997.0 * dw
                + (t * 1.8 + fi).sin() * 9.0;
            let y = ((i * 104729) % 991) as f32 / 991.0 * dh
                + (t * 2.2 + fi * 0.7).cos() * 9.0;
            let col = [VIOLET, TURQ, INDIGO, BLUE][(i % 4) as usize];
            fill(&mut ops, Rect { x, y, w: 7.0, h: 7.0 }, col, 170, 2);
        }
    }

    if st.hidden {
        let r = st.reopen(dh);
        border(&mut ops, r, INDIGO, TURQ, 2, 10);
        let label = "REOPEN WINDOW";
        text(
            &mut ops,
            r.x + (r.w - text_w(label, 2.0)) / 2.0,
            r.y + 15.0,
            label,
            WHITE,
            2.0,
        );
        text(&mut ops, 18.0, 18.0, "WINDOW CLOSED - REOPEN BELOW", DIM, 2.0);
        return DrawList {
            viewport: (dw as u32, dh as u32),
            atlas_w: 0,
            atlas_h: 0,
            atlas: vec![],
            images: vec![],
            ops,
        };
    }

    let f = st.frame();
    // shadow + body + titlebar
    fill(&mut ops, Rect { x: f.x + 8.0, y: f.y + 10.0, w: f.w, h: f.h }, DEEP, 130, 12);
    border(&mut ops, f, BASE, TURQ, 2, 12);
    fill(
        &mut ops,
        Rect { x: f.x + 2.0, y: f.y + 2.0, w: f.w - 4.0, h: TITLE_H - 2.0 },
        INDIGO_DEEP,
        255,
        10,
    );
    fill(
        &mut ops,
        Rect { x: f.x + 2.0, y: f.y + TITLE_H - 12.0, w: f.w - 4.0, h: 10.0 },
        INDIGO_DEEP,
        255,
        0,
    );
    text(&mut ops, f.x + 16.0, f.y + 13.0, "TOK-UI GPU 3D - DRAG ME", WHITE, 2.4);
    // Settled controls (2026-12-22 evening): rocket /
    // orbiting double-ring / square disintegrating.
    window_controls(
        &mut ops,
        st.control(0).centre(),
        st.control(1).centre(),
        st.control(2).centre(),
        st.maximized,
        t,
    );

    if !st.minimized {
        if let Some(v) = st.viewport() {
            border(&mut ops, v, DEEP, TURQ, 2, 8);
            text(&mut ops, v.x + 10.0, v.y + 8.0, "DRAG TO ORBIT - SCROLL ZOOMS", DIM, 1.6);
        }
        // buttons row + counter readout
        for (hit, r, label) in st.buttons() {
            let active = matches!(
                (hit, st.spin, st.stress),
                (Hit::SpinBtn, true, _) | (Hit::StressBtn, _, true)
            );
            let (fillc, ringc) = if active {
                (INDIGO, TURQ)
            } else if st.pressed == Some(hit) {
                (VIOLET, WHITE)
            } else {
                (RAISED, GREY)
            };
            border(&mut ops, r, fillc, ringc, 2, 8);
            text(
                &mut ops,
                r.x + (r.w - text_w(label, 2.2)) / 2.0,
                r.y + 13.0,
                label,
                WHITE,
                2.2,
            );
        }
        let count_label = format!("COUNT {}", st.counter);
        let cx = st.win.x + 12.0 + 44.0 + 8.0 + 44.0 + 8.0 + 118.0 + 8.0 + 104.0 + 8.0 + 118.0 + 16.0;
        if cx + text_w(&count_label, 2.2) < st.win.x + st.win.w - 8.0 {
            text(&mut ops, cx, st.win.y + st.win.h - BOTTOM_H + 21.0, &count_label, TURQ, 2.2);
        }
        // status: FPS/ms/shape + adapter, on-screen
        let sy = st.win.y + st.win.h - 62.0;
        let status = format!(
            "FPS {:.0}  {:.1}MS  {}  {} QUADS{}",
            info.fps,
            info.ms,
            st.shape.label(),
            info.quads,
            if st.stress { "  STRESS ON" } else { "" }
        );
        text(&mut ops, st.win.x + 14.0, sy, &status, WHITE, 2.0);
        // fps bar: 120fps = full width
        let bar_w = (st.win.w - 28.0).max(10.0);
        fill(&mut ops, Rect { x: st.win.x + 14.0, y: sy + 16.0, w: bar_w, h: 7.0 }, RAISED, 255, 3);
        fill(
            &mut ops,
            Rect {
                x: st.win.x + 14.0,
                y: sy + 16.0,
                w: bar_w * (info.fps / 120.0).clamp(0.0, 1.0),
                h: 7.0,
            },
            TURQ,
            255,
            3,
        );
        let mut adapter: String = info.adapter.chars().take(46).collect();
        if info.software {
            adapter = format!("SOFTWARE CPU - {adapter}");
        }
        text(
            &mut ops,
            st.win.x + 14.0,
            sy + 30.0,
            &adapter.to_uppercase(),
            if info.software { RED } else { DIM },
            1.7,
        );
    }
    DrawList {
        viewport: (dw as u32, dh as u32),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops,
    }
}

// ---- tiny mat4 (column-major, wgpu clip space) ----

type Mat4 = [f32; 16];
// Multiplies two 4x4 matrices.
fn mat_mul(a: &Mat4, b: &Mat4) -> Mat4 {
    let mut o = [0.0f32; 16];
    for c in 0..4 {
        for r in 0..4 {
            o[c * 4 + r] = (0..4).map(|k| a[k * 4 + r] * b[c * 4 + k]).sum();
        }
    }
    o
}
// Builds a perspective projection matrix.
fn perspective(fovy: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1.0 / (fovy / 2.0).tan();
    let mut m = [0.0f32; 16];
    m[0] = f / aspect;
    m[5] = f;
    m[10] = far / (near - far);
    m[11] = -1.0;
    m[14] = far * near / (near - far);
    m
}
// Builds a translation matrix.
fn translate(x: f32, y: f32, z: f32) -> Mat4 {
    let mut m = [0.0f32; 16];
    m[0] = 1.0;
    m[5] = 1.0;
    m[10] = 1.0;
    m[15] = 1.0;
    m[12] = x;
    m[13] = y;
    m[14] = z;
    m
}
// Builds a rotation matrix about the x axis.
fn rot_x(a: f32) -> Mat4 {
    let (s, c) = a.sin_cos();
    let mut m = translate(0.0, 0.0, 0.0);
    m[5] = c;
    m[6] = s;
    m[9] = -s;
    m[10] = c;
    m
}
// Builds a rotation matrix about the y axis.
fn rot_y(a: f32) -> Mat4 {
    let (s, c) = a.sin_cos();
    let mut m = translate(0.0, 0.0, 0.0);
    m[0] = c;
    m[2] = -s;
    m[8] = s;
    m[10] = c;
    m
}

// ---- 3D scene: own wgpu pipeline, lit mesh + particles ----

const SHADER_3D: &str = r#"
struct Uniforms {
  mvp: mat4x4<f32>,
  model: mat4x4<f32>,
  light_dir: vec4<f32>,
  cam_pos: vec4<f32>,
  right: vec4<f32>,
  up: vec4<f32>,
}
@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) normal: vec3<f32>,
  @location(1) color: vec3<f32>,
  @location(2) world: vec3<f32>,
}
@vertex
fn vs_mesh(@location(0) pos: vec3<f32>,
           @location(1) normal: vec3<f32>,
           @location(2) color: vec3<f32>) -> VsOut {
  var out: VsOut;
  out.pos = u.mvp * vec4<f32>(pos, 1.0);
  out.normal = (u.model * vec4<f32>(normal, 0.0)).xyz;
  out.color = color;
  out.world = (u.model * vec4<f32>(pos, 1.0)).xyz;
  return out;
}
@fragment
fn fs_mesh(in: VsOut) -> @location(0) vec4<f32> {
  let n = normalize(in.normal);
  let l = normalize(u.light_dir.xyz);
  let v = normalize(u.cam_pos.xyz - in.world);
  let diff = max(dot(n, l), 0.0);
  let spec = pow(max(dot(reflect(-l, n), v), 0.0), 48.0);
  let rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  let col = in.color * (0.22 + 0.95 * diff)
    + vec3<f32>(0.25, 0.9, 0.85) * rim * 0.55
    + vec3<f32>(1.0) * spec * 0.65;
  return vec4<f32>(col, 1.0);
}

struct POut {
  @builtin(position) pos: vec4<f32>,
  @location(0) color: vec3<f32>,
  @location(1) uv: vec2<f32>,
}
@vertex
fn vs_particle(@builtin(vertex_index) vi: u32,
               @location(0) offset: vec3<f32>,
               @location(1) color: vec3<f32>,
               @location(2) size: f32) -> POut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
    vec2<f32>(-1.0, 1.0), vec2<f32>(-1.0, 1.0),
    vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0));
  let c = corners[vi];
  var out: POut;
  out.pos = u.mvp * vec4<f32>(
    (u.model * vec4<f32>(offset, 1.0)).xyz, 1.0);
  // billboard in clip space around the projected centre
  out.pos = vec4<f32>(
    out.pos.xy + c * size * 2.2, out.pos.zw);
  out.color = color;
  out.uv = c;
  return out;
}
@fragment
fn fs_particle(in: POut) -> @location(0) vec4<f32> {
  let d = length(in.uv);
  let a = smoothstep(1.0, 0.15, d);
  return vec4<f32>(in.color * a, a);
}
"#;

// Converts an RGB byte colour to floats.
fn rgb(c: [u8; 3]) -> [f32; 3] {
    [c[0] as f32 / 255.0, c[1] as f32 / 255.0, c[2] as f32 / 255.0]
}
// Blends two float colours by a fraction.
fn mix3(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

/// Vertex: pos3 normal3 color3.
fn torus_mesh() -> (Vec<f32>, Vec<u32>) {
    let (big_r, small_r) = (1.05f32, 0.42f32);
    let (seg_u, seg_v) = (96usize, 48usize);
    let mut verts = Vec::new();
    for i in 0..=seg_u {
        let u = i as f32 / seg_u as f32 * std::f32::consts::TAU;
        for j in 0..=seg_v {
            let v = j as f32 / seg_v as f32 * std::f32::consts::TAU;
            let (su, cu) = u.sin_cos();
            let (sv, cv) = v.sin_cos();
            let ring_r = big_r + small_r * cv;
            let pos = [ring_r * cu, small_r * sv, ring_r * su];
            let n = [cv * cu, sv, cv * su];
            let t = 0.5 + 0.5 * (u * 3.0 + v).sin();
            let col = mix3(rgb(VIOLET), rgb(TURQ), t);
            verts.extend_from_slice(&pos);
            verts.extend_from_slice(&n);
            verts.extend_from_slice(&col);
        }
    }
    let mut idx = Vec::new();
    let stride = seg_v + 1;
    for i in 0..seg_u {
        for j in 0..seg_v {
            let a = (i * stride + j) as u32;
            let b = ((i + 1) * stride + j) as u32;
            idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
        }
    }
    (verts, idx)
}

// Builds the cube mesh vertices and indices.
fn cube_mesh() -> (Vec<f32>, Vec<u32>) {
    // 6 faces x 4 verts, per-face Bright & Cool colour
    let faces: [([f32; 3], [u8; 3]); 6] = [
        ([0.0, 0.0, 1.0], VIOLET),
        ([0.0, 0.0, -1.0], INDIGO),
        ([1.0, 0.0, 0.0], TURQ),
        ([-1.0, 0.0, 0.0], BLUE),
        ([0.0, 1.0, 0.0], [0x2E, 0xB8, 0xA8]),
        ([0.0, -1.0, 0.0], INDIGO_DEEP),
    ];
    let s = 0.92f32;
    let mut verts = Vec::new();
    let mut idx = Vec::new();
    for (fi, (n, col)) in faces.iter().enumerate() {
        let up = if n[1].abs() > 0.9 { [0.0, 0.0, 1.0] } else { [0.0, 1.0, 0.0] };
        let right = [
            up[1] * n[2] - up[2] * n[1],
            up[2] * n[0] - up[0] * n[2],
            up[0] * n[1] - up[1] * n[0],
        ];
        let up2 = [
            n[1] * right[2] - n[2] * right[1],
            n[2] * right[0] - n[0] * right[2],
            n[0] * right[1] - n[1] * right[0],
        ];
        for (a, b) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            for k in 0..3 {
                verts.push((n[k] + right[k] * a + up2[k] * b) * s);
            }
            verts.extend_from_slice(n);
            verts.extend_from_slice(&rgb(*col));
        }
        let base = (fi * 4) as u32;
        idx.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    (verts, idx)
}

/// Instance: offset3 color3 size1. Galaxy disc + shell.
fn particles() -> Vec<f32> {
    let mut out = Vec::new();
    let mut seed = 0x1234_5678u32;
    let mut rnd = move || {
        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;
        (seed % 10000) as f32 / 10000.0
    };
    for i in 0..6000 {
        let t = i as f32 / 6000.0;
        let ang = t * std::f32::consts::TAU * 14.0 + rnd() * 0.5;
        let rad = 0.25 + 1.45 * t.sqrt();
        let y = (rnd() - 0.5) * 0.34 * (1.6 - rad);
        let pos = [rad * ang.cos(), y, rad * ang.sin()];
        let col = mix3(rgb(VIOLET), rgb(TURQ), t);
        out.extend_from_slice(&pos);
        out.extend_from_slice(&col);
        out.push(0.010 + rnd() * 0.016);
    }
    out
}

struct Scene3d {
    mesh_pipeline: wgpu::RenderPipeline,
    particle_pipeline: wgpu::RenderPipeline,
    bind: wgpu::BindGroup,
    uniform: wgpu::Buffer,
    torus_v: wgpu::Buffer,
    torus_i: wgpu::Buffer,
    torus_n: u32,
    cube_v: wgpu::Buffer,
    cube_i: wgpu::Buffer,
    cube_n: u32,
    particle_buf: wgpu::Buffer,
    particle_n: u32,
    depth: Option<(u32, u32, wgpu::TextureView)>,
}

// Creates a GPU buffer holding float data.
fn buf(device: &wgpu::Device, data: &[f32], usage: wgpu::BufferUsages) -> wgpu::Buffer {
    let bytes: Vec<u8> = data.iter().flat_map(|f| f.to_le_bytes()).collect();
    let b = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("drag_window 3d"),
        size: bytes.len() as u64,
        usage: usage | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    b
}
// Writes float data into an existing GPU buffer.
fn buf_write(queue: &wgpu::Queue, b: &wgpu::Buffer, data: &[f32]) {
    let bytes: Vec<u8> = data.iter().flat_map(|f| f.to_le_bytes()).collect();
    queue.write_buffer(b, 0, &bytes);
}
// Creates a GPU index buffer.
fn ibuf(device: &wgpu::Device, queue: &wgpu::Queue, data: &[u32]) -> wgpu::Buffer {
    let bytes: Vec<u8> = data.iter().flat_map(|f| f.to_le_bytes()).collect();
    let b = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("drag_window 3d idx"),
        size: bytes.len() as u64,
        usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    queue.write_buffer(&b, 0, &bytes);
    b
}

impl Scene3d {
    // Creates a new Scene3d.
    fn new(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat) -> Scene3d {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("drag_window 3d"),
            source: wgpu::ShaderSource::Wgsl(SHADER_3D.into()),
        });
        let bind_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("drag_window 3d"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("drag_window 3d"),
            bind_group_layouts: &[&bind_layout],
            immediate_size: 0,
        });
        // uniform: mvp + model + 4 vec4 = 192 bytes
        let uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("drag_window 3d uniform"),
            size: 192,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("drag_window 3d"),
            layout: &bind_layout,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: uniform.as_entire_binding(),
            }],
        });
        let depth_state = |write: bool| {
            Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth24Plus,
                depth_write_enabled: write,
                depth_compare: wgpu::CompareFunction::Less,
                stencil: Default::default(),
                bias: Default::default(),
            })
        };
        let mesh_attrs = [
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 24, shader_location: 2 },
        ];
        let mesh_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("drag_window mesh"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_mesh"),
                compilation_options: Default::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 36,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &mesh_attrs,
                }],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_mesh"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: depth_state(true),
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let p_attrs = [
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 0, shader_location: 0 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32x3, offset: 12, shader_location: 1 },
            wgpu::VertexAttribute { format: wgpu::VertexFormat::Float32, offset: 24, shader_location: 2 },
        ];
        let additive = wgpu::BlendState {
            color: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
            alpha: wgpu::BlendComponent {
                src_factor: wgpu::BlendFactor::One,
                dst_factor: wgpu::BlendFactor::One,
                operation: wgpu::BlendOperation::Add,
            },
        };
        let particle_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("drag_window particles"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_particle"),
                compilation_options: Default::default(),
                buffers: &[wgpu::VertexBufferLayout {
                    array_stride: 28,
                    step_mode: wgpu::VertexStepMode::Instance,
                    attributes: &p_attrs,
                }],
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_particle"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend: Some(additive),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: depth_state(false),
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });
        let (tv, ti) = torus_mesh();
        let (cv, ci) = cube_mesh();
        let pv = particles();
        let torus_v = buf(device, &tv, wgpu::BufferUsages::VERTEX);
        buf_write(queue, &torus_v, &tv);
        let cube_v = buf(device, &cv, wgpu::BufferUsages::VERTEX);
        buf_write(queue, &cube_v, &cv);
        let particle_buf = buf(device, &pv, wgpu::BufferUsages::VERTEX);
        buf_write(queue, &particle_buf, &pv);
        Scene3d {
            mesh_pipeline,
            particle_pipeline,
            bind,
            uniform,
            torus_v,
            torus_i: ibuf(device, queue, &ti),
            torus_n: ti.len() as u32,
            cube_v,
            cube_i: ibuf(device, queue, &ci),
            cube_n: ci.len() as u32,
            particle_buf,
            particle_n: (pv.len() / 7) as u32,
            depth: None,
        }
    }

    // Renders.
    fn render(
        &mut self,
        gpu: &Gpu,
        view: &wgpu::TextureView,
        surface: (u32, u32),
        vp: Rect,
        st: &State,
        spin_angle: f32,
    ) {
        let (sw, sh) = surface;
        if self.depth.as_ref().map(|d| (d.0, d.1)) != Some((sw, sh)) {
            let tex = gpu.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("drag_window depth"),
                size: wgpu::Extent3d { width: sw, height: sh, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Depth24Plus,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            self.depth = Some((sw, sh, tex.create_view(&Default::default())));
        }
        let aspect = vp.w / vp.h;
        let proj = perspective(0.85, aspect, 0.1, 50.0);
        let view_m = translate(0.0, 0.0, -st.zoom);
        let model = mat_mul(
            &rot_x(st.pitch),
            &mat_mul(&rot_y(st.yaw + spin_angle), &rot_x(0.35)),
        );
        let mvp = mat_mul(&proj, &mat_mul(&view_m, &model));
        let mut uni = [0.0f32; 48];
        uni[0..16].copy_from_slice(&mvp);
        uni[16..32].copy_from_slice(&model);
        uni[32..36].copy_from_slice(&[0.55, 0.85, 0.65, 0.0]); // light dir
        uni[36..40].copy_from_slice(&[0.0, 0.0, st.zoom, 0.0]); // cam pos
        uni[40..44].copy_from_slice(&[1.0, 0.0, 0.0, 0.0]); // right
        uni[44..48].copy_from_slice(&[0.0, 1.0, 0.0, 0.0]); // up
        buf_write(&gpu.queue, &self.uniform, &uni);

        let mut enc = gpu
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("drag_window 3d"),
            });
        {
            let depth_view = &self.depth.as_ref().unwrap().2;
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("drag_window 3d"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Load, // chrome stays
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            let vx = vp.x.max(0.0);
            let vy = vp.y.max(0.0);
            let vw = vp.w.min(sw as f32 - vx).max(1.0);
            let vh = vp.h.min(sh as f32 - vy).max(1.0);
            pass.set_viewport(vx, vy, vw, vh, 0.0, 1.0);
            pass.set_scissor_rect(vx as u32, vy as u32, vw as u32, vh as u32);
            pass.set_bind_group(0, &self.bind, &[]);
            match st.shape {
                Shape::Torus => {
                    pass.set_pipeline(&self.mesh_pipeline);
                    pass.set_vertex_buffer(0, self.torus_v.slice(..));
                    pass.set_index_buffer(self.torus_i.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..self.torus_n, 0, 0..1);
                }
                Shape::Cube => {
                    pass.set_pipeline(&self.mesh_pipeline);
                    pass.set_vertex_buffer(0, self.cube_v.slice(..));
                    pass.set_index_buffer(self.cube_i.slice(..), wgpu::IndexFormat::Uint32);
                    pass.draw_indexed(0..self.cube_n, 0, 0..1);
                }
                Shape::Particles => {
                    pass.set_pipeline(&self.particle_pipeline);
                    pass.set_vertex_buffer(0, self.particle_buf.slice(..));
                    pass.draw(0..6, 0..self.particle_n);
                }
            }
        }
        gpu.queue.submit([enc.finish()]);
    }
}

// ---- host: winit window + wgpu surface + painter ----

struct Host {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    gpu: Gpu,
    scene: Scene3d,
    adapter_label: String,
    software: bool,
    present: wgpu::PresentMode,
}

struct App {
    host: Option<Host>,
    state: Option<State>,
    cursor: (f32, f32),
    start: Instant,
    last_frame: Instant,
    fps_ema: f32,
    ms_ema: f32,
    spin_angle: f32,
    last_title: Instant,
    frames: u64,
    failed: bool,
}

impl App {
    // Creates a new App.
    fn new() -> App {
        App {
            host: None,
            state: None,
            cursor: (0.0, 0.0),
            start: Instant::now(),
            last_frame: Instant::now(),
            fps_ema: 60.0,
            ms_ema: 16.7,
            spin_angle: 0.0,
            last_title: Instant::now(),
            frames: 0,
            failed: false,
        }
    }

    // Initialises the window, surface, and renderer.
    fn init(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let attrs = Window::default_attributes()
            .with_title("tok-ui GPU 3D - drag the window, orbit the scene")
            .with_inner_size(winit::dpi::LogicalSize::new(1180.0, 760.0));
        let window = Arc::new(
            event_loop.create_window(attrs).map_err(|e| e.to_string())?,
        );
        let size = window.inner_size();
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::all(),
            ..Default::default()
        });
        let surface = instance
            .create_surface(window.clone())
            .map_err(|e| format!("create_surface: {e}"))?;
        let adapter = pollster::block_on(instance.request_adapter(
            &wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: Some(&surface),
                force_fallback_adapter: false,
            },
        ))
        .map_err(|e| {
            format!(
                "NO GPU ADAPTER ({e}) -- tok-ui drag_window needs a GPU; \
                 NOT falling back to silent software. CPU reference \
                 painter: cargo run --example paint_tdl"
            )
        })?;
        let info = adapter.get_info();
        let software = info.device_type == wgpu::DeviceType::Cpu
            || ["llvmpipe", "swiftshader", "software", "warp"]
                .iter()
                .any(|s| info.name.to_lowercase().contains(s));
        if software {
            eprintln!(
                "[tok-ui] WARNING: SOFTWARE adapter {} ({:?}, {:?}) -- \
                 this is CPU rendering, labelled SOFTWARE on-screen; \
                 it is NOT hardware GPU acceleration",
                info.name, info.backend, info.device_type
            );
        } else {
            eprintln!(
                "[tok-ui] GPU adapter: {} ({:?}, {:?})",
                info.name, info.backend, info.device_type
            );
        }
        let (device, queue) = pollster::block_on(adapter.request_device(
            &wgpu::DeviceDescriptor {
                label: Some("tok-ui drag_window"),
                ..Default::default()
            },
        ))
        .map_err(|e| format!("request_device: {e}"))?;
        let caps = surface.get_capabilities(&adapter);
        // painter wants non-sRGB unorm to match CPU bytes;
        // take it when offered, else first format (logged)
        let format = caps
            .formats
            .iter()
            .copied()
            .find(|f| {
                matches!(
                    f,
                    wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm
                )
            })
            .unwrap_or(caps.formats[0]);
        // uncapped when possible so FPS proves accel, not vsync
        let present = [
            wgpu::PresentMode::Immediate,
            wgpu::PresentMode::Mailbox,
            wgpu::PresentMode::Fifo,
        ]
        .into_iter()
        .find(|m| caps.present_modes.contains(m))
        .unwrap_or(wgpu::PresentMode::Fifo);
        eprintln!(
            "[tok-ui] surface format {format:?}, present {present:?}{}",
            if present == wgpu::PresentMode::Fifo {
                " (vsync-capped: FPS tops out at refresh rate)"
            } else {
                " (uncapped)"
            }
        );
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width: size.width.max(1),
            height: size.height.max(1),
            present_mode: present,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            desired_maximum_frame_latency: 2,
        };
        surface.configure(&device, &config);
        let scene = Scene3d::new(&device, &queue, format);
        // painter on the same device/queue as the surface
        let gpu = Gpu::with_device(device, queue, info.name.clone(), info.backend, format);
        self.state = Some(State::new(config.width as f32, config.height as f32));
        self.host = Some(Host {
            window,
            surface,
            config,
            gpu,
            scene,
            adapter_label: info.name,
            software,
            present,
        });
        Ok(())
    }

    // Renders one frame.
    // UI: painted window and dock elements.
    fn render(&mut self) {
        let (Some(host), Some(st)) = (&mut self.host, &mut self.state) else {
            return;
        };
        let now = Instant::now();
        let dt = now.duration_since(self.last_frame).as_secs_f32();
        self.last_frame = now;
        if dt > 0.0 && dt < 1.0 {
            let fps = 1.0 / dt;
            self.fps_ema = self.fps_ema * 0.92 + fps * 0.08;
            self.ms_ema = self.ms_ema * 0.92 + dt * 1000.0 * 0.08;
        }
        if st.spin {
            self.spin_angle += dt * 0.7;
        }
        let (dw, dh) = (host.config.width as f32, host.config.height as f32);
        let t = self.start.elapsed().as_secs_f32();
        // quad count shown = ops from last frame is stale
        // by one; build once, count, rebuild only if the
        // printed count would change the text length class
        let info = FrameInfo {
            fps: self.fps_ema,
            ms: self.ms_ema,
            adapter: &host.adapter_label.clone(),
            software: host.software,
            quads: 0,
        };
        let mut draw = build_ops(st, dw, dh, t, &info);
        let quads = draw.ops.len();
        let info = FrameInfo { quads, ..info };
        draw = build_ops(st, dw, dh, t, &info);

        let frame = match host.surface.get_current_texture() {
            Ok(f) => f,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                host.surface.configure(&host.gpu.device, &host.config);
                return;
            }
            Err(e) => {
                eprintln!("[tok-ui] surface error: {e:?}");
                return;
            }
        };
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let prep = host.gpu.prepare(&draw);
        host.gpu.paint(&prep, &view);
        if let Some(vp) = st.viewport() {
            host.scene.render(
                &host.gpu,
                &view,
                (host.config.width, host.config.height),
                vp,
                st,
                self.spin_angle,
            );
        }
        frame.present();
        self.frames += 1;
        if self.last_title.elapsed().as_millis() > 500 {
            self.last_title = Instant::now();
            let title = format!(
                "tok-ui GPU 3D - {:.0} FPS {:.1} ms - {}{} - {:?}",
                self.fps_ema,
                self.ms_ema,
                if host.software { "SOFTWARE CPU: " } else { "" },
                host.adapter_label,
                host.present
            );
            host.window.set_title(&title);
            eprintln!(
                "[tok-ui] {:.0} fps {:.1} ms {} quads {}",
                self.fps_ema, self.ms_ema, quads, st.shape.label()
            );
        }
    }
}

impl ApplicationHandler for App {
    // Handles the application resuming: creates the window.
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.host.is_none() && !self.failed {
            if let Err(e) = self.init(event_loop) {
                eprintln!("[tok-ui] drag_window FAILED: {e}");
                self.failed = true;
                event_loop.exit();
            }
        }
    }

    // Returns the window event for an element id.
    fn window_event(
        &mut self,
        event_loop: &ActiveEventLoop,
        _id: WindowId,
        event: WindowEvent,
    ) {
        let Some(host) = &mut self.host else { return };
        let (dw, dh) = (host.config.width as f32, host.config.height as f32);
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(size) => {
                host.config.width = size.width.max(1);
                host.config.height = size.height.max(1);
                host.surface.configure(&host.gpu.device, &host.config);
                if let Some(st) = &mut self.state {
                    if st.maximized {
                        st.win = Rect {
                            x: 10.0,
                            y: 10.0,
                            w: dw - 20.0,
                            h: dh - 20.0,
                        };
                    }
                    st.clamp_win(host.config.width as f32, host.config.height as f32);
                }
            }
            WindowEvent::CursorMoved { position, .. } => {
                self.cursor = (position.x as f32, position.y as f32);
                if let Some(st) = &mut self.state {
                    st.pointer_move(self.cursor.0, self.cursor.1, dw, dh);
                }
            }
            WindowEvent::MouseInput {
                state: ElementState::Pressed,
                button: MouseButton::Left,
                ..
            } => {
                if let Some(st) = &mut self.state {
                    st.pointer_down(self.cursor.0, self.cursor.1, dw, dh);
                }
            }
            WindowEvent::MouseInput {
                state: ElementState::Released,
                button: MouseButton::Left,
                ..
            } => {
                if let Some(st) = &mut self.state {
                    st.pointer_up(self.cursor.0, self.cursor.1, dw, dh);
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let d = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y,
                    MouseScrollDelta::PixelDelta(p) => p.y as f32 / 40.0,
                };
                if let Some(st) = &mut self.state {
                    st.wheel(d);
                }
            }
            WindowEvent::KeyboardInput { event, .. }
                if event.state == ElementState::Pressed =>
            {
                match event.logical_key {
                    Key::Named(NamedKey::Escape) => event_loop.exit(),
                    Key::Character(ref s) if s.eq_ignore_ascii_case("q") => {
                        event_loop.exit()
                    }
                    Key::Character(ref s) if s.eq_ignore_ascii_case("s") => {
                        if let Some(st) = &mut self.state {
                            st.shape = st.shape.next();
                        }
                    }
                    _ => {}
                }
            }
            WindowEvent::RedrawRequested => self.render(),
            _ => {}
        }
    }

    // Handles the event loop about to wait: requests a redraw when needed.
    fn about_to_wait(&mut self, _event_loop: &ActiveEventLoop) {
        if let Some(host) = &self.host {
            host.window.request_redraw();
        }
    }
}

// ---- headless selftest: drag / orbit / buttons / ops ----

// Runs the built-in self-test and returns the failure count.
fn selftest() -> i32 {
    let (dw, dh) = (1180.0f32, 760.0f32);
    let mut st = State::new(dw, dh);
    let mut fails = 0;
    let mut check = |name: &str, ok: bool| {
        println!("{} {name}", if ok { "PASS" } else { "FAIL" });
        if !ok {
            fails += 1;
        }
    };
    // titlebar drag moves the window, not the orbit
    let (x0, y0, yaw0) = (st.win.x, st.win.y, st.yaw);
    st.pointer_down(x0 + 60.0, y0 + 19.0, dw, dh);
    st.pointer_move(x0 + 160.0, y0 + 79.0, dw, dh);
    st.pointer_up(x0 + 160.0, y0 + 79.0, dw, dh);
    check(
        "titlebar drag moves window +100/+60",
        (st.win.x - x0 - 100.0).abs() < 0.01 && (st.win.y - y0 - 60.0).abs() < 0.01,
    );
    check("titlebar drag leaves orbit alone", st.yaw == yaw0);
    // viewport drag orbits, window stays
    let vp = st.viewport().expect("viewport");
    let (wx, wy) = (st.win.x, st.win.y);
    st.pointer_down(vp.x + 100.0, vp.y + 100.0, dw, dh);
    st.pointer_move(vp.x + 200.0, vp.y + 50.0, dw, dh);
    st.pointer_up(vp.x + 200.0, vp.y + 50.0, dw, dh);
    check("viewport drag orbits yaw/pitch", st.yaw > yaw0 && st.pitch < 0.45);
    check("orbit leaves window alone", st.win.x == wx && st.win.y == wy);
    // buttons: counter, shape cycle, spin, stress
    let click = |st: &mut State, hit: Hit| {
        let r = st.buttons().into_iter().find(|b| b.0 == hit).unwrap().1;
        let (cx, cy) = r.centre();
        st.pointer_down(cx, cy, dw, dh);
        st.pointer_up(cx, cy, dw, dh);
    };
    click(&mut st, Hit::Plus);
    click(&mut st, Hit::Plus);
    click(&mut st, Hit::Minus);
    check("counter +/- = 1", st.counter == 1);
    click(&mut st, Hit::ShapeBtn);
    check("shape torus->cube", st.shape == Shape::Cube);
    click(&mut st, Hit::ShapeBtn);
    click(&mut st, Hit::ShapeBtn);
    check("shape cycles back to torus", st.shape == Shape::Torus);
    let spin0 = st.spin;
    click(&mut st, Hit::SpinBtn);
    check("spin toggles", st.spin != spin0);
    click(&mut st, Hit::StressBtn);
    check("stress toggles on", st.stress);
    // ops: kinds present, stress adds thousands, lowers
    let info = FrameInfo {
        fps: 60.0,
        ms: 16.7,
        adapter: "Selftest Adapter",
        software: false,
        quads: 0,
    };
    let stressed = build_ops(&st, dw, dh, 1.0, &info);
    st.stress = false;
    let plain = build_ops(&st, dw, dh, 1.0, &info);
    check(
        "stress adds ~3000 ops",
        stressed.ops.len() > plain.ops.len() + 2900,
    );
    for (kind, name) in [
        (2u8, "fill_rect"),
        (3, "border_rect"),
        (6, "fill_circle"),
    ] {
        check(
            &format!("ops contain {name}"),
            plain.ops.iter().any(|o| o.kind == kind),
        );
    }
    // settled glyphs: rocket-blue + Violet ring,
    // exactly 7 red pixel-delete pixels; maximized build
    // swaps square for orbiting blue/Violet double-ring
    check(
        "glyphs rocket-blue + violet square + 7 red pixels",
        plain.ops.iter().any(|o| o.kind == 2 && o.col == ROCKET)
            && plain.ops.iter().any(|o| o.kind == 2 && o.col == VIOLET)
            && plain.ops.iter()
                .filter(|o| o.kind == 2 && o.col == RED && o.w == 3 && o.h == 3)
                .count() == 7,
    );
    let mut smax = st.clone();
    smax.maximized = true;
    let d0 = build_ops(&smax, dw, dh, 0.0, &info);
    let d1 = build_ops(&smax, dw, dh, 0.4, &info);
    let ring_at = |d: &DrawList, col: [u8; 3]| {
        d.ops.iter().filter(|o| o.kind == 7 && o.col == col)
            .map(|o| (o.x, o.y)).collect::<Vec<_>>()
    };
    check(
        "maximized double-ring blue front + violet back, orbits",
        !ring_at(&d0, ROCKET).is_empty()
            && !ring_at(&d0, VIOLET).is_empty()
            && ring_at(&d0, ROCKET) != ring_at(&d1, ROCKET),
    );
    let (insts, batches) = tokui_wgpu::lower(&plain);
    check(
        "lower() instances+batches non-empty",
        !insts.is_empty() && !batches.is_empty(),
    );
    // meshes sane
    let (tv, ti) = torus_mesh();
    check(
        "torus mesh verts/idx",
        tv.len() % 9 == 0 && ti.len() % 3 == 0 && ti.len() > 10000,
    );
    let (cv, ci) = cube_mesh();
    check("cube mesh 24 verts 36 idx", cv.len() == 24 * 9 && ci.len() == 36);
    check("particles 6000", particles().len() == 6000 * 7);
    // 3D WGSL parses + validates headlessly (naga is a
    // dev-dependency; real compile happens on the GPU)
    let shader_ok = match naga::front::wgsl::parse_str(SHADER_3D) {
        Ok(m) => match naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::all(),
        )
        .validate(&m)
        {
            Ok(_) => true,
            Err(e) => {
                eprintln!("3D WGSL validate error: {e:?}");
                false
            }
        },
        Err(e) => {
            eprintln!("3D WGSL parse error: {e}");
            false
        }
    };
    check("3D WGSL validates with naga", shader_ok);
    // minimize collapses, maximize fills+restores
    let (cx, cy) = st.control(0).centre();
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check(
        "minimize collapses to titlebar, no viewport",
        st.minimized && st.viewport().is_none() && st.frame().h == TITLE_H,
    );
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check("minimize again restores", !st.minimized && st.viewport().is_some());
    let before = st.win;
    let (cx, cy) = st.control(1).centre();
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check(
        "maximize fills desktop",
        st.maximized && st.win.w == dw - 20.0 && st.win.h == dh - 20.0,
    );
    let (cx, cy) = st.control(1).centre();
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check("maximize again restores rect", !st.maximized && st.win == before);
    // close hides, reopen brings it back; clamp keeps title reachable
    let (cx, cy) = st.control(2).centre();
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check("close hides window", st.hidden);
    let (cx, cy) = st.reopen(dh).centre();
    st.pointer_down(cx, cy, dw, dh);
    st.pointer_up(cx, cy, dw, dh);
    check("reopen shows window", !st.hidden);
    st.pointer_down(st.win.x + 60.0, st.win.y + 19.0, dw, dh);
    st.pointer_move(-5000.0, -5000.0, dw, dh);
    st.pointer_up(-5000.0, -5000.0, dw, dh);
    check(
        "drag clamp keeps titlebar reachable",
        st.win.y >= 0.0 && st.win.x + st.win.w >= 90.0,
    );
    // wheel zoom clamps
    st.wheel(100.0);
    check("zoom clamps near", st.zoom >= 2.2);
    st.wheel(-100.0);
    check("zoom clamps far", st.zoom <= 8.0);

    if fails == 0 {
        println!("drag_window selftest: ALL PASS");
        0
    } else {
        println!("drag_window selftest: {fails} FAILURES");
        1
    }
}

// Program entry point.
fn main() -> std::process::ExitCode {
    if std::env::args().any(|a| a == "--selftest") {
        return std::process::ExitCode::from(selftest() as u8);
    }
    let event_loop = match EventLoop::new() {
        Ok(e) => e,
        Err(e) => {
            eprintln!("[tok-ui] drag_window: no event loop ({e}) -- needs a desktop session");
            return std::process::ExitCode::from(2);
        }
    };
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new();
    match event_loop.run_app(&mut app) {
        Ok(()) if !app.failed => std::process::ExitCode::SUCCESS,
        Ok(()) => std::process::ExitCode::from(2),
        Err(e) => {
            eprintln!("[tok-ui] drag_window: event loop error {e}");
            std::process::ExitCode::from(2)
        }
    }
}
