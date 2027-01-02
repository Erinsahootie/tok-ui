//! rustos shell demo on the tok-ui GPU painter.
//!
//! A Bright & Cool desktop proving the rustos shell
//! shape before it lands in rustos itself: a left
//! vertical dynamic dock owned by the OS, whose lower
//! tool section swaps with the active app (Pluto
//! bookmarks, paint brushes, risky console actions,
//! RustyIDE designer/code, ...), plus multiple real
//! windows -- launcher / terminal / files / settings
//! open at start, Pluto / paint / risky / RustyIDE one
//! dock click away. Drag by the titlebar, resize from
//! the bottom-right corner, click to focus (raises z),
//! minimize / maximize / close per the settled specification
//! (solid blue rocket, orbiting double-ring
//! maximize/restore, red square disintegrating close).
//! Dock click opens or focuses;
//! minimized/closed windows come back from the dock.
//! Tab cycles focus, Esc/q quits.
//!
//! This is a tok-ui-side demo only: it does not touch
//! the rustos repo. All chrome/content is tok-ui
//! draw-list ops painted by tokui-wgpu, following the
//! drag_window.rs patterns (proven 60fps on HD 4600).
//!
//! Run on the reference system:
//!   cd crates/tokui-wgpu
//!   cargo run --release --example rustos_shell
//! Headless logic proof (no window, no GPU):
//!   cargo run --example rustos_shell -- --selftest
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
use winit::event::{ElementState, MouseButton, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{Key, NamedKey};
use winit::window::{Window, WindowId};

// Bright & Cool (PLUTO-PALETTE.md / SPEC design tokens)
const VIOLET: [u8; 3] = [0x8F, 0x00, 0xFF];
const INDIGO_DEEP: [u8; 3] = [0x4B, 0x00, 0x82];
const TURQ: [u8; 3] = [0x40, 0xE0, 0xD0];
const BLUE: [u8; 3] = [0x03, 0x39, 0xF8]; // Vibrant Blue
const INDIGO: [u8; 3] = [0x3C, 0x40, 0xC6]; // Vibrant Indigo
const TEAL: [u8; 3] = [0x2E, 0xB8, 0xA8];
const DEEP: [u8; 3] = [0x10, 0x10, 0x14];
const BASE: [u8; 3] = [0x23, 0x23, 0x2C];
const RAISED: [u8; 3] = [0x2E, 0x2E, 0x38];
const GREY: [u8; 3] = [0x73, 0x73, 0x82];
const DIM: [u8; 3] = [0xBE, 0xBE, 0xC9];
const WHITE: [u8; 3] = [0xFF, 0xFF, 0xFF];
const RED: [u8; 3] = [0xE5, 0x48, 0x4D];
const GREEN: [u8; 3] = [0x3D, 0xD9, 0x7A];
const AMBER: [u8; 3] = [0xFF, 0xB0, 0x2E];

const DOCK_W: f32 = 80.0;
const TITLE_H: f32 = 36.0;
const MIN_W: f32 = 280.0;
const MIN_H: f32 = 200.0;
const GRIP: f32 = 20.0; // resize corner square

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
enum AppId {
    Launcher,
    Terminal,
    Files,
    Settings,
    Pluto,
    Paint,
    Risky,
    RustyIde,
}
const APPS: [AppId; 8] = [
    AppId::Launcher,
    AppId::Terminal,
    AppId::Files,
    AppId::Settings,
    AppId::Pluto,
    AppId::Paint,
    AppId::Risky,
    AppId::RustyIde,
];
impl AppId {
    // Returns the application index.
    fn idx(self) -> usize {
        APPS.iter().position(|a| *a == self).unwrap()
    }
    // Returns the application window title.
    fn title(self) -> &'static str {
        match self {
            AppId::Launcher => "LAUNCHER",
            AppId::Terminal => "TERMINAL",
            AppId::Files => "FILES",
            AppId::Settings => "SETTINGS",
            AppId::Pluto => "PLUTO",
            AppId::Paint => "PAINT",
            AppId::Risky => "RISKY CONSOLE",
            AppId::RustyIde => "RUSTYIDE",
        }
    }
    // Returns the short application name for the dock.
    fn short(self) -> &'static str {
        match self {
            AppId::Launcher => "APPS",
            AppId::Terminal => "TERM",
            AppId::Files => "FILES",
            AppId::Settings => "SETUP",
            AppId::Pluto => "PLUTO",
            AppId::Paint => "PAINT",
            AppId::Risky => "RISKY",
            AppId::RustyIde => "IDE",
        }
    }
    // Returns the application initials for its dock icon.
    fn initials(self) -> &'static str {
        match self {
            AppId::Launcher => "GO",
            AppId::Terminal => ">_",
            AppId::Files => "FI",
            AppId::Settings => "SE",
            AppId::Pluto => "PL",
            AppId::Paint => "PA",
            AppId::Risky => "RV",
            AppId::RustyIde => "ID",
        }
    }
    // Returns the application accent colour.
    fn color(self) -> [u8; 3] {
        match self {
            AppId::Launcher => VIOLET,
            AppId::Terminal => TEAL,
            AppId::Files => AMBER,
            AppId::Settings => GREY,
            AppId::Pluto => INDIGO,
            AppId::Paint => RED,
            AppId::Risky => BLUE,
            AppId::RustyIde => TURQ,
        }
    }
    /// The dynamic dock section this app publishes to
    /// the OS dock while it is the active app.
    fn tools(self) -> [&'static str; 4] {
        match self {
            AppId::Launcher => ["ALL", "TERM", "FILES", "SETUP"],
            AppId::Terminal => ["NEW", "CLEAR", "RUN", "KILL"],
            AppId::Files => ["HOME", "DOCS", "DOWN", "PICS"],
            AppId::Settings => ["GPU", "DOCK", "THEME", "ABOUT"],
            // Pluto publishes its bookmarks to the dock
            AppId::Pluto => ["WIKI", "MOZ", "W3", "NEWS"],
            // paint publishes its brushes
            AppId::Paint => ["PEN", "BRUSH", "FILL", "ERASE"],
            // risky publishes console actions
            AppId::Risky => ["RUN", "STEP", "RESET", "LOG"],
            // RustyIDE publishes designer/code switch
            AppId::RustyIde => ["DESIGN", "CODE", "RUN", "PROPS"],
        }
    }
    // Returns the starting window rectangle for the application.
    fn start_rect(self) -> Rect {
        match self {
            AppId::Launcher => Rect {
                x: 104.0,
                y: 36.0,
                w: 540.0,
                h: 430.0,
            },
            AppId::Terminal => Rect {
                x: 390.0,
                y: 190.0,
                w: 580.0,
                h: 370.0,
            },
            AppId::Files => Rect {
                x: 190.0,
                y: 300.0,
                w: 500.0,
                h: 340.0,
            },
            AppId::Settings => Rect {
                x: 680.0,
                y: 64.0,
                w: 460.0,
                h: 390.0,
            },
            AppId::Pluto => Rect {
                x: 150.0,
                y: 56.0,
                w: 780.0,
                h: 530.0,
            },
            AppId::Paint => Rect {
                x: 230.0,
                y: 90.0,
                w: 650.0,
                h: 470.0,
            },
            AppId::Risky => Rect {
                x: 270.0,
                y: 110.0,
                w: 630.0,
                h: 450.0,
            },
            AppId::RustyIde => Rect {
                x: 180.0,
                y: 70.0,
                w: 730.0,
                h: 510.0,
            },
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Ctrl {
    Min,
    Max,
    Close,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Hit {
    DockApp(AppId),
    DockTool(usize),
    Control(AppId, Ctrl),
    Title(AppId),
    Resize(AppId),
    Tile(AppId), // launcher tile -> target app
    Body(AppId),
    Dock,
    Desktop,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Drag {
    None,
    Window {
        id: AppId,
        dx: f32,
        dy: f32,
    },
    Resize {
        id: AppId,
        sx: f32,
        sy: f32,
        w0: f32,
        h0: f32,
    },
}

#[derive(Clone, Debug)]
struct Win {
    id: AppId,
    rect: Rect,
    saved: Rect, // pre-maximize rect
    open: bool,
    minimized: bool,
    maximized: bool,
}
impl Win {
    // Returns the rectangle of a window control.
    // UI: window frame, title bar, and window controls.
    fn control(&self, c: Ctrl) -> Rect {
        let i = match c {
            Ctrl::Min => 0,
            Ctrl::Max => 1,
            Ctrl::Close => 2,
        };
        Rect {
            x: self.rect.x + self.rect.w - 44.0 - (2 - i) as f32 * 42.0,
            y: self.rect.y + 2.0,
            w: 36.0,
            h: TITLE_H - 4.0,
        }
    }
    // Returns the resize-grip rectangle.
    // UI: window frame, title bar, and window controls.
    fn grip(&self) -> Rect {
        Rect {
            x: self.rect.x + self.rect.w - GRIP,
            y: self.rect.y + self.rect.h - GRIP,
            w: GRIP,
            h: GRIP,
        }
    }
    // Returns the inner body rectangle of the window.
    fn inner(&self) -> Rect {
        Rect {
            x: self.rect.x + 14.0,
            y: self.rect.y + TITLE_H + 12.0,
            w: (self.rect.w - 28.0).max(10.0),
            h: (self.rect.h - TITLE_H - 26.0).max(10.0),
        }
    }
}

/// Launcher tiles (every app but the launcher itself);
/// shared by hit-testing and painting so they agree.
fn launcher_tiles(win: &Win) -> Vec<(AppId, Rect)> {
    let inner = win.inner();
    let cols = 3usize;
    let gap = 12.0;
    let tw = ((inner.w - gap * (cols - 1) as f32) / cols as f32).max(60.0);
    let rows = 3usize; // 7 tiles
    let th = (((inner.h - 34.0) - gap * (rows - 1) as f32) / rows as f32).clamp(44.0, 96.0);
    let mut out = Vec::new();
    for (n, app) in APPS.iter().filter(|a| **a != AppId::Launcher).enumerate() {
        let (c, r) = (n % cols, n / cols);
        out.push((
            *app,
            Rect {
                x: inner.x + c as f32 * (tw + gap),
                y: inner.y + 34.0 + r as f32 * (th + gap),
                w: tw,
                h: th,
            },
        ));
    }
    out
}

/// Pure shell state: no window, no GPU. The --selftest
/// drives exactly this; the host only forwards events.
#[derive(Clone, Debug)]
struct State {
    wins: Vec<Win>,
    order: Vec<AppId>, // bottom .. top (z-order)
    focused: Option<AppId>,
    drag: Drag,
    pressed: Option<Hit>,
    /// selected dock tool per app, kept across switches
    tool: [usize; 8],
    status: String,
    risky_runs: u32,
    term_runs: u32,
}

impl State {
    // Creates a new State.
    fn new(dw: f32, dh: f32) -> State {
        let wins = APPS
            .iter()
            .map(|id| {
                let mut r = id.start_rect();
                r.w = r.w.min((dw - DOCK_W - 24.0).max(MIN_W));
                r.h = r.h.min((dh - 24.0).max(MIN_H));
                r.x = r.x.clamp(DOCK_W + 8.0, (dw - 120.0).max(DOCK_W + 8.0));
                r.y = r.y.clamp(8.0, (dh - 120.0).max(8.0));
                let open = matches!(
                    id,
                    AppId::Launcher | AppId::Terminal | AppId::Files | AppId::Settings
                );
                Win {
                    id: *id,
                    rect: r,
                    saved: r,
                    open,
                    minimized: false,
                    maximized: false,
                }
            })
            .collect();
        State {
            wins,
            // launcher on top at start, terminal under it
            order: vec![
                AppId::Files,
                AppId::Settings,
                AppId::Terminal,
                AppId::Launcher,
            ],
            focused: Some(AppId::Launcher),
            drag: Drag::None,
            pressed: None,
            tool: [0; 8],
            status: "RUSTOS SHELL - CLICK AN APP IN THE DOCK".into(),
            risky_runs: 0,
            term_runs: 0,
        }
    }

    // Returns the window state for an application.
    // UI: window frame, title bar, and window controls.
    fn win(&self, id: AppId) -> &Win {
        self.wins.iter().find(|w| w.id == id).unwrap()
    }
    // Returns mutable window state for an application.
    // UI: window frame, title bar, and window controls.
    fn win_mut(&mut self, id: AppId) -> &mut Win {
        self.wins.iter_mut().find(|w| w.id == id).unwrap()
    }
    // Reports whether an application window is visible.
    fn is_visible(&self, id: AppId) -> bool {
        let w = self.win(id);
        w.open && !w.minimized
    }
    /// Tools the dock currently shows: the focused
    /// app's published section (none when no app active).
    fn dock_tools(&self) -> Option<(AppId, [&'static str; 4])> {
        self.focused.map(|id| (id, id.tools()))
    }
    // Reports whether the IDE window is in code mode.
    fn ide_code_mode(&self) -> bool {
        self.tool[AppId::RustyIde.idx()] == 1
    }

    // Returns the dock rectangle for an application icon.
    // UI: dock icons and tool buttons.
    fn dock_app_rect(i: usize) -> Rect {
        Rect {
            x: 12.0,
            y: 10.0 + i as f32 * 50.0,
            w: 56.0,
            h: 42.0,
        }
    }
    // Returns the dock rectangle for a tool icon.
    // UI: dock icons and tool buttons.
    fn dock_tool_rect(i: usize) -> Rect {
        Rect {
            x: 12.0,
            y: 452.0 + i as f32 * 52.0,
            w: 56.0,
            h: 44.0,
        }
    }

    // Hit-tests a point against the window, dock, and controls.
    // UI: window, dock, and control hit targets; pointer events.
    fn hit(&self, x: f32, y: f32) -> Hit {
        // the OS dock is always on top
        if x < DOCK_W {
            for (i, app) in APPS.iter().enumerate() {
                if Self::dock_app_rect(i).contains(x, y) {
                    return Hit::DockApp(*app);
                }
            }
            if self.focused.is_some() {
                for i in 0..4 {
                    if Self::dock_tool_rect(i).contains(x, y) {
                        return Hit::DockTool(i);
                    }
                }
            }
            return Hit::Dock;
        }
        // windows topmost first
        for id in self.order.iter().rev() {
            if !self.is_visible(*id) {
                continue;
            }
            let w = self.win(*id);
            if !w.rect.contains(x, y) {
                continue;
            }
            for c in [Ctrl::Min, Ctrl::Max, Ctrl::Close] {
                if w.control(c).contains(x, y) {
                    return Hit::Control(*id, c);
                }
            }
            if *id == AppId::Launcher {
                for (target, r) in launcher_tiles(w) {
                    if r.contains(x, y) {
                        return Hit::Tile(target);
                    }
                }
            }
            if !w.maximized && w.grip().contains(x, y) {
                return Hit::Resize(*id);
            }
            if y < w.rect.y + TITLE_H {
                return Hit::Title(*id);
            }
            return Hit::Body(*id);
        }
        Hit::Desktop
    }

    // Focuses an application window and raises it.
    // UI: focused window and keyboard focus order.
    fn focus(&mut self, id: AppId) {
        self.order.retain(|a| *a != id);
        self.order.push(id);
        self.focused = Some(id);
    }
    // Refocuses the topmost visible window.
    // UI: focused window and keyboard focus order.
    fn refocus_top(&mut self) {
        self.focused = self
            .order
            .iter()
            .rev()
            .copied()
            .find(|id| self.is_visible(*id));
    }
    // Opens or focuses an application window.
    // UI: dock launcher and application windows.
    fn open_app(&mut self, id: AppId) {
        {
            let w = self.win_mut(id);
            w.open = true;
            w.minimized = false;
        }
        self.focus(id);
        self.status = format!("{} ACTIVE - DOCK TOOLS SWAPPED", id.title());
    }
    // Cycles keyboard focus to the next window.
    // UI: focused window and keyboard focus order.
    fn cycle_focus(&mut self) {
        let vis: Vec<AppId> = self
            .order
            .iter()
            .copied()
            .filter(|id| self.is_visible(*id))
            .collect();
        if vis.len() < 2 {
            return;
        }
        // focus the bottom-most visible: rotates the stack
        let next = vis[0];
        self.focus(next);
        self.status = format!("{} ACTIVE - DOCK TOOLS SWAPPED", next.title());
    }

    // Clamps the window inside the desktop bounds.
    // UI: window frame, title bar, and window controls.
    fn clamp_win(&mut self, id: AppId, dw: f32, dh: f32) {
        let w = self.win_mut(id);
        // titlebar always grabbable, never under the dock
        w.rect.x = w.rect.x.clamp(DOCK_W + 4.0, (dw - 90.0).max(DOCK_W + 4.0));
        w.rect.y = w.rect.y.clamp(0.0, (dh - TITLE_H).max(0.0));
    }

    // Applies a dock tool action.
    // UI: dock launcher and application windows.
    fn apply_tool(&mut self, i: usize) {
        let Some(id) = self.focused else { return };
        self.tool[id.idx()] = i;
        let label = id.tools()[i];
        self.status = match (id, i) {
            (AppId::Launcher, 1) => return self.open_app(AppId::Terminal),
            (AppId::Launcher, 2) => return self.open_app(AppId::Files),
            (AppId::Launcher, 3) => return self.open_app(AppId::Settings),
            (AppId::Pluto, _) => format!("PLUTO BOOKMARK: {label}"),
            (AppId::Paint, _) => format!("PAINT BRUSH: {label}"),
            (AppId::Risky, 0) => {
                self.risky_runs += 1;
                format!("RISKY RUN #{} - GUEST RUNNING", self.risky_runs)
            }
            (AppId::Risky, _) => format!("RISKY CONSOLE: {label}"),
            (AppId::RustyIde, 0) => "RUSTYIDE DESIGNER".into(),
            (AppId::RustyIde, 1) => "RUSTYIDE CODE - FMAIN.CLASS".into(),
            (AppId::Terminal, 2) => {
                self.term_runs += 1;
                format!("TERMINAL RUN #{}", self.term_runs)
            }
            _ => format!("{}: {}", id.title(), label),
        };
    }

    // Activates the hit target: window control, dock icon, or tool.
    // UI: window, dock, and control hit targets; pointer events.
    fn activate(&mut self, hit: Hit, dw: f32, dh: f32) {
        match hit {
            Hit::DockApp(id) | Hit::Tile(id) => self.open_app(id),
            Hit::DockTool(i) => self.apply_tool(i),
            Hit::Control(id, Ctrl::Min) => {
                self.win_mut(id).minimized = true;
                self.status = format!("{} MINIMIZED - DOCK RESTORES IT", id.title());
                self.refocus_top();
            }
            Hit::Control(id, Ctrl::Max) => {
                let work = Rect {
                    x: DOCK_W + 8.0,
                    y: 8.0,
                    w: (dw - DOCK_W - 16.0).max(MIN_W),
                    h: (dh - 16.0).max(MIN_H),
                };
                let w = self.win_mut(id);
                if w.maximized {
                    w.rect = w.saved;
                    w.maximized = false;
                } else {
                    w.saved = w.rect;
                    w.rect = work;
                    w.maximized = true;
                    w.minimized = false;
                }
                self.focus(id);
            }
            Hit::Control(id, Ctrl::Close) => {
                let w = self.win_mut(id);
                w.open = false;
                w.minimized = false;
                w.maximized = false;
                self.status = format!("{} CLOSED - DOCK REOPENS IT", id.title());
                self.refocus_top();
            }
            _ => {}
        }
    }

    // Handles a pointer press: drag, resize, or control activation.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_down(&mut self, x: f32, y: f32) {
        let hit = self.hit(x, y);
        self.pressed = Some(hit);
        match hit {
            Hit::Title(id) => {
                self.focus(id);
                if !self.win(id).maximized {
                    let r = self.win(id).rect;
                    self.drag = Drag::Window {
                        id,
                        dx: x - r.x,
                        dy: y - r.y,
                    };
                }
            }
            Hit::Resize(id) => {
                self.focus(id);
                let r = self.win(id).rect;
                self.drag = Drag::Resize {
                    id,
                    sx: x,
                    sy: y,
                    w0: r.w,
                    h0: r.h,
                };
            }
            Hit::Body(id) | Hit::Control(id, _) => self.focus(id),
            Hit::Tile(_) => self.focus(AppId::Launcher),
            _ => {}
        }
    }
    // Handles pointer movement during a drag or resize.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_move(&mut self, x: f32, y: f32, dw: f32, dh: f32) {
        match self.drag {
            Drag::Window { id, dx, dy } => {
                {
                    let w = self.win_mut(id);
                    w.rect.x = x - dx;
                    w.rect.y = y - dy;
                }
                self.clamp_win(id, dw, dh);
            }
            Drag::Resize { id, sx, sy, w0, h0 } => {
                let w = self.win_mut(id);
                w.rect.w = (w0 + x - sx).clamp(MIN_W, (dw - w.rect.x - 4.0).max(MIN_W));
                w.rect.h = (h0 + y - sy).clamp(MIN_H, (dh - w.rect.y - 4.0).max(MIN_H));
            }
            Drag::None => {}
        }
    }
    // Handles a pointer release, ending any drag or resize.
    // UI: window, dock, and control hit targets; pointer events.
    fn pointer_up(&mut self, x: f32, y: f32, dw: f32, dh: f32) {
        let was_drag = self.drag;
        self.drag = Drag::None;
        // click = press+release on the same target, and
        // not the end of a window/resize drag
        if was_drag == Drag::None {
            if let Some(p) = self.pressed {
                if self.hit(x, y) == p {
                    self.activate(p, dw, dh);
                }
            }
        }
        self.pressed = None;
    }
    // Handles a desktop resize, reclamping windows.
    fn on_desktop_resize(&mut self, dw: f32, dh: f32) {
        let ids: Vec<AppId> = self.order.clone();
        for id in ids {
            if self.win(id).maximized {
                self.win_mut(id).rect = Rect {
                    x: DOCK_W + 8.0,
                    y: 8.0,
                    w: (dw - DOCK_W - 16.0).max(MIN_W),
                    h: (dh - 16.0).max(MIN_H),
                };
            }
            self.clamp_win(id, dw, dh);
        }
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
// Appends a line draw operation.
// UI: painted window and dock elements.
fn line(ops: &mut Vec<Op>, x1: f32, y1: f32, x2: f32, y2: f32, col: [u8; 3], width: i16) {
    let mut o = op(5, x1, y1, x2, y2, col); // w/h = 2nd endpoint
    o.aux = width;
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

/// 3x5 pixel font, rows top..bottom, bit2 = left pixel
/// (same as drag_window; enough for labels/FPS/adapter
/// on-screen without an atlas).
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
        '>' => [4, 2, 1, 2, 4],
        '<' => [1, 2, 4, 2, 1],
        '_' => [0, 0, 0, 0, 7],
        '=' => [0, 7, 0, 7, 0],
        '#' => [5, 7, 5, 7, 5],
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
/// Truncate to fit max_w at scale (no ellipsis glyph).
fn fit(s: &str, max_w: f32, scale: f32) -> String {
    let mut out = String::new();
    for c in s.chars() {
        if text_w(&format!("{out}{c}"), scale) > max_w {
            break;
        }
        out.push(c);
    }
    out
}
// Appends text draw operations fitted to a maximum width.
// UI: painted window and dock elements.
fn text_fit(ops: &mut Vec<Op>, x: f32, y: f32, s: &str, col: [u8; 3], scale: f32, max_w: f32) {
    let s = fit(s, max_w, scale);
    text(ops, x, y, &s, col, scale);
}
// Appends centred text draw operations.
// UI: painted window and dock elements.
fn text_centre(ops: &mut Vec<Op>, r: Rect, y: f32, s: &str, col: [u8; 3], scale: f32) {
    let s = fit(s, r.w - 6.0, scale);
    text(
        ops,
        r.x + (r.w - text_w(&s, scale)) / 2.0,
        y,
        &s,
        col,
        scale,
    );
}

struct FrameInfo<'a> {
    fps: f32,
    ms: f32,
    adapter: &'a str,
    software: bool,
    quads: usize,
}

// Appends rows of text draw operations.
// UI: painted window and dock elements.
fn lines(ops: &mut Vec<Op>, r: Rect, rows: &[(&str, [u8; 3])], scale: f32, step: f32) {
    for (i, (s, col)) in rows.iter().enumerate() {
        let y = r.y + i as f32 * step;
        if y + 5.0 * scale > r.y + r.h {
            break;
        }
        text_fit(ops, r.x, y, s, *col, scale, r.w);
    }
}

/// Per-app window content (demo-grade, but each app's
/// dock tools visibly change it).
fn content(ops: &mut Vec<Op>, st: &State, win: &Win, info: &FrameInfo) {
    let r = win.inner();
    let sel = st.tool[win.id.idx()];
    let tool = win.id.tools()[sel];
    match win.id {
        AppId::Launcher => {
            text_fit(
                ops,
                r.x,
                r.y + 2.0,
                "RUSTOS APPS - PICK ONE",
                WHITE,
                2.2,
                r.w,
            );
            for (target, tile) in launcher_tiles(win) {
                let (fillc, ringc) = if st.focused == Some(target) {
                    (INDIGO, TURQ)
                } else if st.is_visible(target) {
                    (RAISED, target.color())
                } else {
                    (RAISED, GREY)
                };
                border(ops, tile, fillc, ringc, 2, 10);
                let (cx, _) = tile.centre();
                circle(ops, cx, tile.y + 26.0, 17, target.color(), 255);
                text_centre(ops, tile, tile.y + 21.0, target.initials(), WHITE, 2.0);
                text_centre(
                    ops,
                    tile,
                    tile.y + tile.h - 20.0,
                    target.title(),
                    WHITE,
                    1.5,
                );
            }
        }
        AppId::Terminal => {
            border(ops, r, DEEP, TEAL, 2, 8);
            let run = format!("> RUN #{} - TOOL {}", st.term_runs, tool);
            lines(
                ops,
                Rect {
                    x: r.x + 14.0,
                    y: r.y + 14.0,
                    w: r.w - 28.0,
                    h: r.h - 28.0,
                },
                &[
                    ("> ECHO HI", GREEN),
                    ("HI", WHITE),
                    ("> CARGO RUN --EXAMPLE RUSTOS_SHELL", GREEN),
                    ("GPU SHELL UP - DOCK IS DYNAMIC", TURQ),
                    (run.as_str(), AMBER),
                    ("> _", GREEN),
                ],
                2.0,
                26.0,
            );
        }
        AppId::Files => {
            let rows = ["HOME", "DOCS", "DOWNLOADS", "PICTURES", "RUSTOS", "TOK-UI"];
            for (i, name) in rows.iter().enumerate() {
                let row = Rect {
                    x: r.x,
                    y: r.y + i as f32 * 46.0,
                    w: r.w,
                    h: 38.0,
                };
                if row.y + row.h > r.y + r.h {
                    break;
                }
                let active = i == sel || (sel == 3 && i == 3);
                border(
                    ops,
                    row,
                    if active { INDIGO } else { RAISED },
                    if active { TURQ } else { GREY },
                    2,
                    8,
                );
                fill(
                    ops,
                    Rect {
                        x: row.x + 10.0,
                        y: row.y + 9.0,
                        w: 26.0,
                        h: 20.0,
                    },
                    AMBER,
                    255,
                    3,
                );
                text_fit(
                    ops,
                    row.x + 48.0,
                    row.y + 13.0,
                    name,
                    WHITE,
                    2.0,
                    row.w - 60.0,
                );
            }
        }
        AppId::Settings => {
            let adapter = fit(&info.adapter.to_uppercase(), r.w - 190.0, 1.6);
            let rows: Vec<(String, String)> = vec![
                (
                    "GPU ACCEL".into(),
                    if info.software {
                        "SOFTWARE!".into()
                    } else {
                        "ON".into()
                    },
                ),
                ("DOCK".into(), "LEFT DYNAMIC".into()),
                ("THEME".into(), "BRIGHT+COOL".into()),
                ("ADAPTER".into(), adapter),
                ("SELECTED".into(), tool.into()),
            ];
            for (i, (k, v)) in rows.iter().enumerate() {
                let row = Rect {
                    x: r.x,
                    y: r.y + i as f32 * 52.0,
                    w: r.w,
                    h: 42.0,
                };
                if row.y + row.h > r.y + r.h {
                    break;
                }
                border(ops, row, RAISED, if i == sel { TURQ } else { GREY }, 2, 8);
                text_fit(ops, row.x + 14.0, row.y + 15.0, k, DIM, 1.8, 150.0);
                text_fit(
                    ops,
                    row.x + 170.0,
                    row.y + 15.0,
                    v,
                    if info.software && i == 0 { RED } else { TURQ },
                    1.8,
                    row.w - 184.0,
                );
            }
        }
        AppId::Pluto => {
            // address bar shows the dock bookmark picked
            let bar = Rect {
                x: r.x,
                y: r.y,
                w: r.w,
                h: 38.0,
            };
            border(ops, bar, DEEP, TURQ, 2, 19);
            text_fit(
                ops,
                bar.x + 18.0,
                bar.y + 13.0,
                &format!("PLUTO://{tool} - BOOKMARK FROM DOCK"),
                WHITE,
                1.8,
                bar.w - 36.0,
            );
            let page = Rect {
                x: r.x,
                y: r.y + 50.0,
                w: r.w,
                h: (r.h - 50.0).max(10.0),
            };
            border(ops, page, RAISED, GREY, 2, 10);
            text_fit(
                ops,
                page.x + 20.0,
                page.y + 20.0,
                tool,
                WHITE,
                4.0,
                page.w - 40.0,
            );
            for i in 0..6 {
                let y = page.y + 78.0 + i as f32 * 30.0;
                if y + 12.0 > page.y + page.h {
                    break;
                }
                let w = (page.w - 40.0) * [0.92, 0.78, 0.85, 0.6, 0.88, 0.45][i];
                fill(
                    ops,
                    Rect {
                        x: page.x + 20.0,
                        y,
                        w,
                        h: 11.0,
                    },
                    DIM,
                    160,
                    5,
                );
            }
            circle(ops, page.x + page.w - 70.0, page.y + 52.0, 30, VIOLET, 200);
            circle(ops, page.x + page.w - 70.0, page.y + 52.0, 12, TURQ, 255);
        }
        AppId::Paint => {
            let canvas = Rect {
                x: r.x,
                y: r.y,
                w: r.w,
                h: (r.h - 52.0).max(10.0),
            };
            border(ops, canvas, DIM, GREY, 2, 8);
            // strokes; selected brush changes weight/colour
            let (brush_col, wd) = match sel {
                0 => (DEEP, 3),
                1 => (VIOLET, 9),
                2 => (TURQ, 14),
                _ => (WHITE, 12),
            };
            for i in 0..5 {
                let y = canvas.y + 44.0 + i as f32 * ((canvas.h - 80.0) / 5.0).max(18.0);
                if y > canvas.y + canvas.h - 16.0 {
                    break;
                }
                line(
                    ops,
                    canvas.x + 36.0,
                    y,
                    canvas.x + canvas.w - 36.0 - i as f32 * 34.0,
                    y - 18.0,
                    [VIOLET, TURQ, RED, BLUE, TEAL][i],
                    wd,
                );
            }
            circle(
                ops,
                canvas.x + canvas.w - 80.0,
                canvas.y + 66.0,
                34,
                brush_col,
                255,
            );
            circle(
                ops,
                canvas.x + canvas.w - 80.0,
                canvas.y + 66.0,
                14,
                AMBER,
                255,
            );
            text_fit(
                ops,
                r.x,
                r.y + r.h - 36.0,
                &format!("BRUSH: {tool} - PICK IN DOCK"),
                WHITE,
                2.0,
                r.w,
            );
            for (i, c) in [VIOLET, TURQ, RED, BLUE, AMBER, GREEN].iter().enumerate() {
                circle(
                    ops,
                    r.x + r.w - 170.0 + i as f32 * 30.0,
                    r.y + r.h - 26.0,
                    11,
                    *c,
                    255,
                );
            }
        }
        AppId::Risky => {
            border(ops, r, DEEP, BLUE, 2, 8);
            let run = format!("RUNS {} - TOOL {}", st.risky_runs, tool);
            lines(
                ops,
                Rect {
                    x: r.x + 14.0,
                    y: r.y + 14.0,
                    w: r.w - 28.0,
                    h: r.h - 28.0,
                },
                &[
                    ("RISKY RV64 CONSOLE", TURQ),
                    ("PC 80000000  HART 0", DIM),
                    ("LINUX GUEST - VIRTIO-GPU", WHITE),
                    (run.as_str(), AMBER),
                    ("DOCK: RUN STEP RESET LOG", GREEN),
                ],
                2.0,
                28.0,
            );
        }
        AppId::RustyIde => {
            if st.ide_code_mode() {
                border(ops, r, DEEP, TURQ, 2, 8);
                lines(
                    ops,
                    Rect {
                        x: r.x + 16.0,
                        y: r.y + 14.0,
                        w: r.w - 32.0,
                        h: r.h - 28.0,
                    },
                    &[
                        ("FMAIN.CLASS", AMBER),
                        ("FN MAIN() {", VIOLET),
                        ("  LET DOCK = OS.DYNAMIC()", WHITE),
                        ("  DOCK.PUBLISH(TOOLS)", TURQ),
                        ("}", VIOLET),
                    ],
                    2.0,
                    28.0,
                );
            } else {
                // designer: toolbox column + form canvas
                let tools = Rect {
                    x: r.x,
                    y: r.y,
                    w: 92.0,
                    h: r.h,
                };
                border(ops, tools, RAISED, GREY, 2, 8);
                text_fit(ops, tools.x + 10.0, tools.y + 12.0, "TOOLS", DIM, 1.6, 72.0);
                for i in 0..5 {
                    let b = Rect {
                        x: tools.x + 12.0,
                        y: tools.y + 40.0 + i as f32 * 46.0,
                        w: 68.0,
                        h: 36.0,
                    };
                    if b.y + b.h > tools.y + tools.h {
                        break;
                    }
                    border(ops, b, BASE, [VIOLET, TURQ, BLUE, TEAL, AMBER][i], 2, 6);
                }
                let form = Rect {
                    x: r.x + 106.0,
                    y: r.y,
                    w: (r.w - 106.0).max(10.0),
                    h: r.h,
                };
                border(ops, form, DIM, GREY, 2, 8);
                text_fit(
                    ops,
                    form.x + 16.0,
                    form.y + 14.0,
                    "FMAIN.FORM DESIGNER",
                    DEEP,
                    1.8,
                    form.w - 32.0,
                );
                for (i, (w, h)) in [(0.7, 40.0), (0.45, 40.0), (0.85, 90.0)].iter().enumerate() {
                    let b = Rect {
                        x: form.x + 18.0,
                        y: form.y + 52.0 + i as f32 * 64.0,
                        w: (form.w - 36.0) * w,
                        h: *h,
                    };
                    if b.y + b.h > form.y + form.h {
                        break;
                    }
                    border(ops, b, WHITE, VIOLET, 2, 6);
                }
            }
        }
    }
}

// Appends the draw operations for one window.
// UI: window frame, title bar, and window controls.
fn window_ops(ops: &mut Vec<Op>, st: &State, win: &Win, t: f32, info: &FrameInfo) {
    let f = win.rect;
    let focused = st.focused == Some(win.id);
    fill(
        ops,
        Rect {
            x: f.x + 8.0,
            y: f.y + 10.0,
            w: f.w,
            h: f.h,
        },
        DEEP,
        130,
        12,
    );
    border(ops, f, BASE, if focused { TURQ } else { GREY }, 2, 12);
    let title_col = if focused { INDIGO_DEEP } else { RAISED };
    fill(
        ops,
        Rect {
            x: f.x + 2.0,
            y: f.y + 2.0,
            w: f.w - 4.0,
            h: TITLE_H - 2.0,
        },
        title_col,
        255,
        10,
    );
    fill(
        ops,
        Rect {
            x: f.x + 2.0,
            y: f.y + TITLE_H - 12.0,
            w: f.w - 4.0,
            h: 10.0,
        },
        title_col,
        255,
        0,
    );
    circle(ops, f.x + 22.0, f.y + TITLE_H / 2.0, 9, win.id.color(), 255);
    text_fit(
        ops,
        f.x + 40.0,
        f.y + 12.0,
        win.id.title(),
        if focused { WHITE } else { DIM },
        2.2,
        f.w - 180.0,
    );
    // Settled controls: rocket / square-or-orbiting
    // double-ring / square disintegrating (window_controls).
    window_controls(
        ops,
        win.control(Ctrl::Min).centre(),
        win.control(Ctrl::Max).centre(),
        win.control(Ctrl::Close).centre(),
        win.maximized,
        t,
    );

    content(ops, st, win, info);

    if !win.maximized {
        // resize grip, bottom-right corner
        for i in 0..3 {
            let d = 5.0 + i as f32 * 5.0;
            line(
                ops,
                f.x + f.w - 4.0 - d,
                f.y + f.h - 4.0,
                f.x + f.w - 4.0,
                f.y + f.h - 4.0 - d,
                TURQ,
                2,
            );
        }
    }
}

// Appends the draw operations for the dock.
// UI: dock icons and tool buttons.
fn dock_ops(ops: &mut Vec<Op>, st: &State, dh: f32) {
    fill(
        ops,
        Rect {
            x: 0.0,
            y: 0.0,
            w: DOCK_W,
            h: dh,
        },
        INDIGO_DEEP,
        242,
        0,
    );
    line(ops, DOCK_W - 1.0, 0.0, DOCK_W - 1.0, dh, TURQ, 2);
    for (i, app) in APPS.iter().enumerate() {
        let r = State::dock_app_rect(i);
        let focused = st.focused == Some(*app);
        let (fillc, ringc) = if focused {
            (INDIGO, TURQ)
        } else if st.pressed == Some(Hit::DockApp(*app)) {
            (VIOLET, WHITE)
        } else {
            (RAISED, GREY)
        };
        border(ops, r, fillc, ringc, if focused { 3 } else { 2 }, 10);
        circle(ops, r.x + 15.0, r.y + 15.0, 8, app.color(), 255);
        text(ops, r.x + 27.0, r.y + 10.0, app.initials(), WHITE, 1.7);
        text_centre(ops, r, r.y + 28.0, app.short(), DIM, 1.1);
        if st.win(*app).open {
            // running dot (dim when minimized)
            circle(
                ops,
                r.x + r.w - 7.0,
                r.y + 8.0,
                4,
                if st.is_visible(*app) { GREEN } else { AMBER },
                255,
            );
        }
    }
    // dynamic section: the active app's published tools
    line(ops, 12.0, 424.0, DOCK_W - 12.0, 424.0, TURQ, 2);
    match st.dock_tools() {
        Some((id, tools)) => {
            text_centre(
                ops,
                Rect {
                    x: 0.0,
                    y: 0.0,
                    w: DOCK_W,
                    h: 0.0,
                },
                432.0,
                id.short(),
                TURQ,
                1.4,
            );
            for (i, label) in tools.iter().enumerate() {
                let r = State::dock_tool_rect(i);
                if r.y + r.h > dh - 6.0 {
                    break;
                }
                let selected = st.tool[id.idx()] == i;
                let (fillc, ringc) = if selected {
                    (INDIGO, TURQ)
                } else if st.pressed == Some(Hit::DockTool(i)) {
                    (VIOLET, WHITE)
                } else {
                    (BASE, GREY)
                };
                border(ops, r, fillc, ringc, if selected { 3 } else { 2 }, 10);
                circle(ops, r.x + r.w / 2.0, r.y + 15.0, 7, id.color(), 255);
                text_centre(ops, r, r.y + 27.0, label, WHITE, 1.3);
            }
        }
        None => {
            text_centre(
                ops,
                Rect {
                    x: 0.0,
                    y: 0.0,
                    w: DOCK_W,
                    h: 0.0,
                },
                432.0,
                "NO APP",
                DIM,
                1.4,
            );
        }
    }
}

/// Whole desktop as one draw list: gradient + glow,
/// windows bottom-to-top, dock on top, FPS/status pills.
fn build_ops(st: &State, dw: f32, dh: f32, t: f32, info: &FrameInfo) -> DrawList {
    let mut ops: Vec<Op> = Vec::with_capacity(1600);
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
            Rect {
                x: 0.0,
                y: dh * i as f32 / strips as f32,
                w: dw,
                h: dh / strips as f32 + 1.0,
            },
            col,
            255,
            0,
        );
    }
    for i in 0..7 {
        let fi = i as f32;
        let cx = DOCK_W + (dw - DOCK_W) * (0.10 + 0.13 * fi) + (t * 0.35 + fi * 1.7).sin() * 24.0;
        let cy = dh * 0.30 + (t * 0.5 + fi * 2.3).cos() * 32.0;
        circle(
            &mut ops,
            cx,
            cy,
            44,
            if i % 2 == 0 { VIOLET } else { TURQ },
            34,
        );
        circle(&mut ops, cx, cy, 5, TURQ, 200);
    }

    for id in &st.order {
        if st.is_visible(*id) {
            window_ops(&mut ops, st, st.win(*id), t, info);
        }
    }
    dock_ops(&mut ops, st, dh);

    // FPS + adapter pill, top-right (always on screen)
    let pill_w = 430.0f32.min(dw - DOCK_W - 24.0).max(120.0);
    let pill = Rect {
        x: dw - pill_w - 12.0,
        y: 10.0,
        w: pill_w,
        h: 52.0,
    };
    border(
        &mut ops,
        pill,
        DEEP,
        if info.software { RED } else { TURQ },
        2,
        10,
    );
    let fps_line = format!(
        "FPS {:.0}  {:.1}MS  {} QUADS",
        info.fps, info.ms, info.quads
    );
    text_fit(
        &mut ops,
        pill.x + 14.0,
        pill.y + 8.0,
        &fps_line,
        WHITE,
        2.0,
        pill.w - 28.0,
    );
    let mut adapter = info.adapter.to_uppercase();
    if info.software {
        adapter = format!("SOFTWARE CPU - {adapter}");
    }
    text_fit(
        &mut ops,
        pill.x + 14.0,
        pill.y + 30.0,
        &adapter,
        if info.software { RED } else { DIM },
        1.6,
        pill.w - 28.0,
    );
    // status pill, bottom (what the last action did)
    let sw = (dw - DOCK_W - 24.0).min(760.0).max(120.0);
    let status = Rect {
        x: DOCK_W + 12.0,
        y: dh - 46.0,
        w: sw,
        h: 34.0,
    };
    border(&mut ops, status, DEEP, INDIGO, 2, 10);
    text_fit(
        &mut ops,
        status.x + 14.0,
        status.y + 11.0,
        &st.status,
        TURQ,
        1.8,
        sw - 28.0,
    );

    DrawList {
        viewport: (dw as u32, dh as u32),
        atlas_w: 0,
        atlas_h: 0,
        atlas: vec![],
        images: vec![],
        ops,
    }
}

// ---- host: winit window + wgpu surface + painter ----

struct Host {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    gpu: Gpu,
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
    last_title: Instant,
    last_quads: usize,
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
            last_title: Instant::now(),
            last_quads: 0,
            failed: false,
        }
    }

    // Initialises the window, surface, and renderer.
    fn init(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let attrs = Window::default_attributes()
            .with_title("rustos shell - tok-ui GPU")
            .with_inner_size(winit::dpi::LogicalSize::new(1280.0, 800.0));
        let window = Arc::new(event_loop.create_window(attrs).map_err(|e| e.to_string())?);
        let size = window.inner_size();
        let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
            backends: wgpu::Backends::all(),
            ..Default::default()
        });
        let surface = instance
            .create_surface(window.clone())
            .map_err(|e| format!("create_surface: {e}"))?;
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        }))
        .map_err(|e| {
            format!(
                "NO GPU ADAPTER ({e}) -- rustos_shell needs a GPU; \
                 NOT falling back to silent software"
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
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("tok-ui rustos_shell"),
            ..Default::default()
        }))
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
        let gpu = Gpu::with_device(device, queue, info.name.clone(), info.backend, format);
        self.state = Some(State::new(config.width as f32, config.height as f32));
        self.host = Some(Host {
            window,
            surface,
            config,
            gpu,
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
        let (dw, dh) = (host.config.width as f32, host.config.height as f32);
        let t = self.start.elapsed().as_secs_f32();
        let adapter = host.adapter_label.clone();
        let info = FrameInfo {
            fps: self.fps_ema,
            ms: self.ms_ema,
            adapter: &adapter,
            software: host.software,
            quads: self.last_quads, // one frame stale, fine
        };
        let draw = build_ops(st, dw, dh, t, &info);
        self.last_quads = draw.ops.len();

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
        frame.present();
        if self.last_title.elapsed().as_millis() > 500 {
            self.last_title = Instant::now();
            let active = st.focused.map(|id| id.title()).unwrap_or("NO APP");
            let title = format!(
                "rustos shell - {:.0} FPS {:.1} ms - {}{} - {:?} - {}",
                self.fps_ema,
                self.ms_ema,
                if host.software { "SOFTWARE CPU: " } else { "" },
                host.adapter_label,
                host.present,
                active
            );
            host.window.set_title(&title);
            eprintln!(
                "[tok-ui] {:.0} fps {:.1} ms {} quads active={}",
                self.fps_ema, self.ms_ema, self.last_quads, active
            );
        }
    }
}

impl ApplicationHandler for App {
    // Handles the application resuming: creates the window.
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.host.is_none() && !self.failed {
            if let Err(e) = self.init(event_loop) {
                eprintln!("[tok-ui] rustos_shell FAILED: {e}");
                self.failed = true;
                event_loop.exit();
            }
        }
    }

    // Handles one window event.
    // UI: window frame, title bar, and window controls.
    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(host) = &mut self.host else { return };
        let (dw, dh) = (host.config.width as f32, host.config.height as f32);
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(size) => {
                host.config.width = size.width.max(1);
                host.config.height = size.height.max(1);
                host.surface.configure(&host.gpu.device, &host.config);
                if let Some(st) = &mut self.state {
                    st.on_desktop_resize(host.config.width as f32, host.config.height as f32);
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
                    st.pointer_down(self.cursor.0, self.cursor.1);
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
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                match event.logical_key {
                    Key::Named(NamedKey::Escape) => event_loop.exit(),
                    Key::Named(NamedKey::Tab) => {
                        if let Some(st) = &mut self.state {
                            st.cycle_focus();
                        }
                    }
                    Key::Character(ref s) if s.eq_ignore_ascii_case("q") => event_loop.exit(),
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

// ---- headless selftest: dock / windows / z / tools ----

// Runs the built-in self-test and returns the failure count.
fn selftest() -> i32 {
    let (dw, dh) = (1280.0f32, 800.0f32);
    let mut st = State::new(dw, dh);
    let mut fails = 0;
    let mut check = |name: &str, ok: bool| {
        println!("{} {name}", if ok { "PASS" } else { "FAIL" });
        if !ok {
            fails += 1;
        }
    };
    let click = |st: &mut State, x: f32, y: f32| {
        st.pointer_down(x, y);
        st.pointer_up(x, y, dw, dh);
    };
    let dock_click = |st: &mut State, id: AppId| {
        let (cx, cy) = State::dock_app_rect(id.idx()).centre();
        st.pointer_down(cx, cy);
        st.pointer_up(cx, cy, dw, dh);
    };
    let tool_click = |st: &mut State, i: usize| {
        let (cx, cy) = State::dock_tool_rect(i).centre();
        st.pointer_down(cx, cy);
        st.pointer_up(cx, cy, dw, dh);
    };

    // start state: 4 windows open, launcher focused
    check(
        "launcher/terminal/files/settings open at start",
        [
            AppId::Launcher,
            AppId::Terminal,
            AppId::Files,
            AppId::Settings,
        ]
        .iter()
        .all(|id| st.is_visible(*id)),
    );
    check(
        "pluto/paint/risky/ide closed at start",
        [AppId::Pluto, AppId::Paint, AppId::Risky, AppId::RustyIde]
            .iter()
            .all(|id| !st.win(*id).open),
    );
    check(
        "launcher focused, on top",
        st.focused == Some(AppId::Launcher) && st.order.last() == Some(&AppId::Launcher),
    );
    check(
        "dock tools are launcher's",
        st.dock_tools() == Some((AppId::Launcher, AppId::Launcher.tools())),
    );

    // dock click opens Pluto, tools swap to bookmarks
    dock_click(&mut st, AppId::Pluto);
    check(
        "dock click opens+focuses Pluto",
        st.is_visible(AppId::Pluto)
            && st.focused == Some(AppId::Pluto)
            && st.order.last() == Some(&AppId::Pluto),
    );
    check(
        "dock swapped to Pluto bookmarks",
        st.dock_tools() == Some((AppId::Pluto, ["WIKI", "MOZ", "W3", "NEWS"])),
    );
    tool_click(&mut st, 2);
    check(
        "bookmark tool selects W3",
        st.tool[AppId::Pluto.idx()] == 2 && st.status.contains("W3"),
    );

    // paint brushes, selection kept per app
    dock_click(&mut st, AppId::Paint);
    check(
        "dock swapped to paint brushes",
        st.dock_tools() == Some((AppId::Paint, ["PEN", "BRUSH", "FILL", "ERASE"])),
    );
    tool_click(&mut st, 2);
    check("brush tool selects FILL", st.tool[AppId::Paint.idx()] == 2);
    dock_click(&mut st, AppId::Pluto);
    check(
        "per-app tool kept (Pluto still W3, paint FILL)",
        st.tool[AppId::Pluto.idx()] == 2 && st.tool[AppId::Paint.idx()] == 2,
    );

    // risky console RUN counts
    dock_click(&mut st, AppId::Risky);
    check(
        "dock swapped to risky console",
        st.dock_tools() == Some((AppId::Risky, ["RUN", "STEP", "RESET", "LOG"])),
    );
    tool_click(&mut st, 0);
    tool_click(&mut st, 0);
    check("risky RUN counts 2", st.risky_runs == 2);

    // RustyIDE designer <-> code via dock
    dock_click(&mut st, AppId::RustyIde);
    check(
        "dock swapped to RustyIDE designer/code",
        st.dock_tools() == Some((AppId::RustyIde, ["DESIGN", "CODE", "RUN", "PROPS"]))
            && !st.ide_code_mode(),
    );
    tool_click(&mut st, 1);
    check("CODE tool switches to code mode", st.ide_code_mode());
    tool_click(&mut st, 0);
    check("DESIGN tool switches back", !st.ide_code_mode());

    // focus raises z: dock Files then Terminal
    dock_click(&mut st, AppId::Files);
    check(
        "focus Files raises it",
        st.order.last() == Some(&AppId::Files),
    );
    dock_click(&mut st, AppId::Terminal);
    check(
        "focus Terminal raises it",
        st.order.last() == Some(&AppId::Terminal) && st.focused == Some(AppId::Terminal),
    );
    // body click focuses the clicked window
    st.win_mut(AppId::Files).rect = Rect {
        x: 900.0,
        y: 480.0,
        w: 320.0,
        h: 260.0,
    };
    click(&mut st, 960.0, 560.0);
    check(
        "body click focuses+raises Files",
        st.focused == Some(AppId::Files) && st.order.last() == Some(&AppId::Files),
    );
    // overlap: topmost window wins the hit
    st.win_mut(AppId::Terminal).rect = st.win(AppId::Files).rect;
    st.focus(AppId::Terminal);
    check(
        "overlap hit picks topmost (Terminal title)",
        st.hit(960.0, 480.0 + 10.0) == Hit::Title(AppId::Terminal),
    );
    // dock wins over a window slid under it
    st.win_mut(AppId::Terminal).rect.x = 0.0;
    let (cx, cy) = State::dock_app_rect(AppId::Settings.idx()).centre();
    check(
        "dock hit beats window under dock",
        st.hit(cx, cy) == Hit::DockApp(AppId::Settings),
    );

    // titlebar drag moves only that window
    dock_click(&mut st, AppId::Settings);
    let before = st.win(AppId::Settings).rect;
    let other = st.win(AppId::Files).rect;
    st.pointer_down(before.x + 80.0, before.y + 18.0);
    st.pointer_move(before.x + 180.0, before.y + 78.0, dw, dh);
    st.pointer_up(before.x + 180.0, before.y + 78.0, dw, dh);
    let after = st.win(AppId::Settings).rect;
    check(
        "titlebar drag moves window +100/+60",
        (after.x - before.x - 100.0).abs() < 0.01 && (after.y - before.y - 60.0).abs() < 0.01,
    );
    check(
        "drag leaves other windows alone",
        st.win(AppId::Files).rect == other,
    );
    // drag clamp: titlebar reachable, never under dock
    st.pointer_down(after.x + 80.0, after.y + 18.0);
    st.pointer_move(-5000.0, -5000.0, dw, dh);
    st.pointer_up(-5000.0, -5000.0, dw, dh);
    let r = st.win(AppId::Settings).rect;
    check(
        "drag clamp keeps title right of dock",
        r.x >= DOCK_W && r.y >= 0.0,
    );

    // resize corner grows, clamps at minimum
    dock_click(&mut st, AppId::Terminal);
    st.win_mut(AppId::Terminal).rect = Rect {
        x: 300.0,
        y: 200.0,
        w: 500.0,
        h: 340.0,
    };
    let (gx, gy) = st.win(AppId::Terminal).grip().centre();
    check(
        "grip hit is Resize",
        st.hit(gx, gy) == Hit::Resize(AppId::Terminal),
    );
    st.pointer_down(gx, gy);
    st.pointer_move(gx + 120.0, gy + 80.0, dw, dh);
    st.pointer_up(gx + 120.0, gy + 80.0, dw, dh);
    let r = st.win(AppId::Terminal).rect;
    check("resize grows +120/+80", r.w == 620.0 && r.h == 420.0);
    let (gx, gy) = st.win(AppId::Terminal).grip().centre();
    st.pointer_down(gx, gy);
    st.pointer_move(0.0, 0.0, dw, dh);
    st.pointer_up(0.0, 0.0, dw, dh);
    let r = st.win(AppId::Terminal).rect;
    check("resize clamps at min size", r.w == MIN_W && r.h == MIN_H);

    // minimize hides to dock, focus falls back, dock restores
    dock_click(&mut st, AppId::Files);
    let (cx, cy) = st.win(AppId::Files).control(Ctrl::Min).centre();
    click(&mut st, cx, cy);
    check(
        "minimize hides window, focus falls back",
        !st.is_visible(AppId::Files) && st.focused != Some(AppId::Files),
    );
    dock_click(&mut st, AppId::Files);
    check(
        "dock restores minimized",
        st.is_visible(AppId::Files) && st.focused == Some(AppId::Files),
    );

    // maximize fills work area right of dock, restores
    let before = st.win(AppId::Files).rect;
    let (cx, cy) = st.win(AppId::Files).control(Ctrl::Max).centre();
    click(&mut st, cx, cy);
    let r = st.win(AppId::Files).rect;
    check(
        "maximize fills right of dock",
        st.win(AppId::Files).maximized
            && r.x == DOCK_W + 8.0
            && r.w == dw - DOCK_W - 16.0
            && r.h == dh - 16.0,
    );
    // maximized: no resize grip, title drag does not move
    let (gx, gy) = st.win(AppId::Files).grip().centre();
    check(
        "maximized has no resize grip",
        st.hit(gx, gy) != Hit::Resize(AppId::Files),
    );
    let (cx, cy) = st.win(AppId::Files).control(Ctrl::Max).centre();
    click(&mut st, cx, cy);
    check(
        "maximize again restores rect",
        !st.win(AppId::Files).maximized && st.win(AppId::Files).rect == before,
    );

    // close hides, press/release mismatch does not close
    dock_click(&mut st, AppId::Paint);
    let (cx, cy) = st.win(AppId::Paint).control(Ctrl::Close).centre();
    st.pointer_down(cx, cy);
    st.pointer_up(600.0, 700.0, dw, dh);
    check(
        "press close + release elsewhere keeps window",
        st.is_visible(AppId::Paint),
    );
    click(&mut st, cx, cy);
    check(
        "close hides window",
        !st.win(AppId::Paint).open && st.focused != Some(AppId::Paint),
    );
    dock_click(&mut st, AppId::Paint);
    check("dock reopens closed window", st.is_visible(AppId::Paint));

    // launcher tile opens its app
    dock_click(&mut st, AppId::Launcher);
    let tiles = launcher_tiles(st.win(AppId::Launcher));
    let (tile_app, tile_r) = tiles[0];
    let (cx, cy) = tile_r.centre();
    // tile may be covered if another window overlaps the
    // launcher; launcher was just focused, so it is top
    click(&mut st, cx, cy);
    check(
        "launcher tile opens+focuses its app",
        st.focused == Some(tile_app) && st.is_visible(tile_app),
    );

    // Tab cycle rotates focus among visible windows
    let f0 = st.focused;
    st.cycle_focus();
    check(
        "cycle_focus moves focus",
        st.focused.is_some() && st.focused != f0,
    );

    // ops: kinds present, dock+windows lower cleanly
    let info = FrameInfo {
        fps: 60.0,
        ms: 16.7,
        adapter: "Selftest Adapter",
        software: false,
        quads: 0,
    };
    let draw = build_ops(&st, dw, dh, 1.0, &info);
    for (kind, name) in [
        (2u8, "fill_rect"),
        (3, "border_rect"),
        (5, "line (grip)"),
        (6, "fill_circle"),
    ] {
        check(
            &format!("ops contain {name}"),
            draw.ops.iter().any(|o| o.kind == kind),
        );
    }
    // settled glyphs present: rocket-blue fills, Violet
    // square fills, red pixel-delete pixels (3x3 fills)
    check(
        "glyphs rocket-blue + violet square + red pixels",
        draw.ops.iter().any(|o| o.kind == 2 && o.col == ROCKET)
            && draw.ops.iter().any(|o| o.kind == 2 && o.col == VIOLET)
            && draw.ops.iter()
                .filter(|o| o.kind == 2 && o.col == RED && o.w == 3 && o.h == 3)
                .count() >= 7,
    );
    // maximized window paints orbiting double-ring:
    // blue-front + Violet-back ring ops, positions move
    // with frame time
    let mut smax = st.clone();
    smax.open_app(AppId::Files);
    smax.win_mut(AppId::Files).maximized = true;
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
    let (insts, batches) = tokui_wgpu::lower(&draw);
    check(
        "lower() instances+batches non-empty",
        !insts.is_empty() && !batches.is_empty(),
    );
    check(
        "desktop ops in sane range",
        draw.ops.len() > 400 && draw.ops.len() < 20000,
    );
    // software-labelled frame still builds (red pill path)
    let sw_info = FrameInfo {
        software: true,
        ..info
    };
    let sw_draw = build_ops(&st, dw, dh, 1.0, &sw_info);
    check("software-labelled frame builds", !sw_draw.ops.is_empty());
    // every app's content builds without panic
    let mut all_ok = true;
    for app in APPS {
        let mut s2 = State::new(dw, dh);
        s2.open_app(app);
        let d = build_ops(&s2, dw, dh, 0.5, &info);
        if d.ops.is_empty() {
            all_ok = false;
        }
    }
    check("every app focused frame builds", all_ok);

    if fails == 0 {
        println!("rustos_shell selftest: ALL PASS");
        0
    } else {
        println!("rustos_shell selftest: {fails} FAILURES");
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
            eprintln!("[tok-ui] rustos_shell: no event loop ({e}) -- needs a desktop session");
            return std::process::ExitCode::from(2);
        }
    };
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new();
    match event_loop.run_app(&mut app) {
        Ok(()) if !app.failed => std::process::ExitCode::SUCCESS,
        Ok(()) => std::process::ExitCode::from(2),
        Err(e) => {
            eprintln!("[tok-ui] rustos_shell: event loop error {e}");
            std::process::ExitCode::from(2)
        }
    }
}
