// Window-manager chrome model (rustos UI R2): pure JS.
//
// The host WM already exists (runtime.tok: drag/resize/snap/
// minimize/maximize/close, taskbar pinned topmost, work area
// above it). This model is the same semantics as a testable
// state machine -- node + tok-js (ES5) -- so the rustos shell
// host, a wgpu example, or a component can drive identical
// geometry without re-deriving it, and so the rules have unit
// tests (shell-models.test.mjs) instead of only pointer
// events in a demo. It paints nothing; the host paints chrome
// from controlRects()/snapshot() using TOKENS.
//
// Settled chrome: 40px titlebar, controls right in
// Windows order, centres x+w-84/-52/-20, y+20 (32px
// pitch) --
//   minimize: horizontal solid blue rocket #3366FF
//   maximize AND restore: double ring, blue front /
//     Violet back
//   close:    red square disintegrating (pixel square,
//     bottom-right corner breaking away; PIXEL_DELETE_B
//     below is the pixel list every surface paints)
// In rustos these animate (rocket launches on minimize,
// double-ring = two planets orbiting on restore,
// pixel-delete dissolves on close); KDE/static hosts paint
// the resting glyph. controlAnimation() is the pure,
// deterministic frame helper for that: same kind + elapsed
// ms + state in, same frame out, no clock read here.
// Titlebar depth Indigo #4B0082, white text; focus ring
// muted turquoise #2EB8A8; snap ghost muted turquoise.
//
// Semantics mirrored from runtime/README.md "Window
// management": topmost-first hit test, minimized/closed
// never hit; title drag keeps grab offset, clamped so the
// titlebar stays reachable and out from under the taskbar;
// 8 resize handles (6px), min 200x140 or the initial size if
// smaller, moving edge clamped to the work area, resize
// disabled while maximized/snapped; drag to left/right edge
// snaps to that half, top edge maximizes, ghost preview
// while dragging; dragging a snapped/maximized title unsnaps
// and restores pre-snap size; double-click title toggles
// maximize; press on a control acts on release over the same
// control; minimize focus falls to topmost visible; close
// keeps geometry for reopen; focus raises z.
//
// snapshot() deliberately matches the prelude shell.state()
// shape ({open, focused, components:[{name,title,open,
// focused,z,minimized,maximized,snapped,x,y,w,h}]}) so
// taskbar.js-style readers work against either source.
var WmModel = (function () {
  var TOKENS = {
    titlebar: "#4B0082", titlebarText: "#FFFFFF",
    titlebarDim: "#2E2E38", focusRing: "#2EB8A8",
    snapGhost: "#2EB8A8", surface: "#23232C",
    raised: "#2E2E38", active: "#3C40C6", hover: "#8F00FF",
    highlight: "#40E0D0", outline: "#737382",
    minimize: "#3366FF", maximize: "#8F00FF",
    restoreFront: "#3366FF", restoreBack: "#8F00FF",
    close: "#E5484D"
  };
  // Square disintegrating: 3x3 red pixel blocks, top-left
  // offsets from the control centre. Top and left edges
  // of the square intact, bottom-right corner breaking
  // into drifting pixels. Not an X. tokui.tok and the
  // HTML CSS paint exactly these offsets.
  var PIXEL_DELETE_B = [
    { x: -9, y: -9 }, { x: -5, y: -9 }, { x: -1, y: -9 },
    { x: 3, y: -9 }, { x: -9, y: -5 }, { x: -9, y: -1 },
    { x: -9, y: 3 }, { x: -9, y: 7 }, { x: -5, y: 7 },
    { x: 7, y: -9 }, { x: 7, y: -4 }, { x: 1, y: 7 },
    { x: 6, y: 3 }, { x: 10, y: 8 }, { x: 11, y: -1 }
  ];
  var CONTROL_ANIM = {
    minimize: { name: "rocket-launch", durationMs: 360,
      trigger: "minimize", loop: false },
    maximize: { name: "planet-orbit", durationMs: 1600,
      trigger: "maximize-or-hover", loop: true },
    restore: { name: "planet-orbit", durationMs: 1600,
      trigger: "restore-or-hover", loop: true },
    close: { name: "pixel-dissolve", durationMs: 320,
      trigger: "close", loop: false }
  };
  var DEFAULTS = {
    titlebarH: 40, edge: 6, minW: 200, minH: 140,
    minVisible: 90,   // titlebar px kept reachable sideways
    snapEdge: 8        // px from work edge that arms snap
  };
  var CURSORS = {
    body: "default", titlebar: "move",
    minimize: "pointer", maximize: "pointer", close: "pointer",
    "resize-n": "ns-resize", "resize-s": "ns-resize",
    "resize-e": "ew-resize", "resize-w": "ew-resize",
    "resize-ne": "nesw-resize", "resize-sw": "nesw-resize",
    "resize-nw": "nwse-resize", "resize-se": "nwse-resize"
  };

  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // copyRect: copies the rect.
  function copyRect(r) {
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  }

  // round3: rounds a number to three decimal places.
  function round3(v) {
    var r = Math.round(v * 1000) / 1000;
    return r === 0 ? 0 : r; // never -0 in a frame
  }

  // Pure animation frame for one control. `kind` is
  // minimize|maximize|restore|close (maximize with
  // opts.maximized means restore). `elapsedMs` is time
  // since the trigger (orbit: any monotonic clock; it
  // loops). opts: {maximized, reducedMotion, durationMs}.
  // Returns null for an unknown kind. The host applies
  // dx/dy/scale/opacity to the resting glyph, front/back
  // offsets to the two rings, and per-pixel scatter to
  // the pixel-delete set. Reduced motion: one-shot
  // animations report done at once, orbit rests at its
  // settled angle -- the action still completes.
  function controlAnimation(kind, elapsedMs, opts) {
    opts = opts || {};
    if (kind === "maximize" && opts.maximized)
      kind = "restore";
    var spec = CONTROL_ANIM[kind];
    if (!spec) return null;
    var dur = num(opts.durationMs, spec.durationMs);
    if (dur < 0) dur = spec.durationMs;
    var t = num(elapsedMs, 0);
    if (t < 0) t = 0;
    var reduced = !!opts.reducedMotion;
    var p = 0;
    if (spec.loop) p = dur > 0 ? (t % dur) / dur : 0;
    else if (dur > 0) p = clamp(t / dur, 0, 1);
    else p = 1;
    if (reduced && !spec.loop) p = 1;
    var frame = { kind: kind, name: spec.name,
      durationMs: dur, loop: spec.loop,
      progress: round3(p),
      done: !spec.loop && p >= 1,
      dx: 0, dy: 0, scale: 1, opacity: 1,
      angleDeg: null, front: null, back: null,
      pixels: null, exhaust: 0 };
    if (kind === "minimize") {
      // Rocket launches up-right, shrinking and fading;
      // ease-in so it accelerates away. Exhaust grows.
      var e = p * p;
      frame.dx = round3(20 * e);
      frame.dy = round3(-16 * e);
      frame.scale = round3(1 - 0.45 * p);
      frame.opacity = round3(1 - p);
      frame.exhaust = round3(4 + 10 * p);
    } else if (kind === "restore" || kind === "maximize") {
      // Two planets orbiting: blue front starts lower-left
      // (135deg, y-down), Violet back opposite; radius
      // 3.5px around the control centre, 1600ms a turn.
      var ang = reduced ? 135 : 135 + p * 360;
      var rad = ang * Math.PI / 180;
      var ox = 3.5 * Math.cos(rad), oy = 3.5 * Math.sin(rad);
      frame.angleDeg = round3(((ang % 360) + 360) % 360);
      frame.front = { dx: round3(ox), dy: round3(oy),
        color: TOKENS.restoreFront };
      frame.back = { dx: round3(-ox), dy: round3(-oy),
        color: TOKENS.restoreBack };
      frame.done = false;
    } else if (kind === "close") {
      // Pixels scatter outward from the centre and vanish
      // in list order (staggered), shrinking as they go.
      frame.pixels = [];
      for (var i = 0; i < PIXEL_DELETE_B.length; i++) {
        var px = PIXEL_DELETE_B[i];
        var cx = px.x + 1, cy = px.y + 1;
        var len = Math.sqrt(cx * cx + cy * cy) || 1;
        // vanish: returns the vanish.
        var vanish = (i + 1) / (PIXEL_DELETE_B.length + 1);
        var local = clamp(p / vanish, 0, 1);
        frame.pixels.push({ x: px.x, y: px.y,
          dx: round3(cx / len * 8 * p),
          dy: round3(cy / len * 8 * p),
          size: round3(3 * (1 - 0.6 * local)),
          opacity: round3(1 - local) });
      }
      frame.opacity = round3(1 - p);
    }
    return frame;
  }

  // Control cells: 32px wide, full titlebar height, centred
  // on the settled centres. Shape/fill/glyph/animation
  // describe the paint; a host that draws the old blue
  // line / square outline / red O is off-spec (2026-12-22
  // evening revision). Second arg is titlebarH (number,
  // legacy) or opts {titlebarH, maximized}; win.maximized
  // is honoured too. The middle cell keeps kind
  // "maximize" for hit-testing; action/shape say restore
  // when maximized.
  function controlRects(win, titlebarH) {
    // opts: returns the opts.
    var opts = (titlebarH && typeof titlebarH === "object")
      ? titlebarH : { titlebarH: titlebarH };
    var th = num(opts.titlebarH, DEFAULTS.titlebarH);
    var maximized = !!(opts.maximized || win.maximized);
    // anim: returns the anim.
    function anim(kind) {
      var a = CONTROL_ANIM[kind];
      return { name: a.name, durationMs: a.durationMs,
        trigger: a.trigger, loop: a.loop,
        reducedMotion: a.loop ? "resting-glyph" : "instant" };
    }
    var kinds = [
      { kind: "minimize", action: "minimize",
        shape: "rocket", orientation: "horizontal",
        color: TOKENS.minimize, fill: TOKENS.minimize,
        glyph: { w: 16, h: 12, nose: "right",
          porthole: true },
        animation: anim("minimize"),
        cx: win.x + win.w - 84 },
      maximized
        ? { kind: "maximize", action: "restore",
            shape: "double-ring",
            color: TOKENS.restoreFront,
            fill: null,
            glyph: { ringR: 6, ringWidth: 2,
              front: { dx: -3, dy: 3,
                color: TOKENS.restoreFront },
              back: { dx: 3, dy: -3,
                color: TOKENS.restoreBack } },
            animation: anim("restore"),
            cx: win.x + win.w - 52 }
        : { kind: "maximize", action: "maximize",
            shape: "double-ring",
            color: TOKENS.restoreFront,
            fill: null,
            glyph: { ringR: 6, ringWidth: 2,
              front: { dx: -3, dy: 3,
                color: TOKENS.restoreFront },
              back: { dx: 3, dy: -3,
                color: TOKENS.restoreBack } },
            animation: anim("maximize"),
            cx: win.x + win.w - 52 },
      { kind: "close", action: "close",
        shape: "pixel-delete", variant: "B",
        color: TOKENS.close, fill: TOKENS.close,
        glyph: { pixel: 3,
          pixels: PIXEL_DELETE_B.map(function (p) {
            return { x: p.x, y: p.y };
          }) },
        animation: anim("close"),
        cx: win.x + win.w - 20 }
    ];
    for (var i = 0; i < kinds.length; i++) {
      kinds[i].x = kinds[i].cx - 16;
      kinds[i].y = win.y;
      kinds[i].w = 32;
      kinds[i].h = th;
      kinds[i].cy = win.y + th / 2;
    }
    return kinds;
  }

  // createWM: creates the wm model with validated state and intents.
  function createWM(opts) {
    opts = opts || {};
    var work = opts.workArea
      ? { x: num(opts.workArea.x, 0), y: num(opts.workArea.y, 0),
          w: num(opts.workArea.w, 960),
          h: num(opts.workArea.h, 584) }
      : { x: 0, y: 0, w: num(opts.width, 960),
          h: num(opts.height, 640) - num(opts.taskbarH, 56) };
    var titlebarH = num(opts.titlebarH, DEFAULTS.titlebarH);
    var edge = num(opts.edge, DEFAULTS.edge);
    var defMinW = num(opts.minW, DEFAULTS.minW);
    var defMinH = num(opts.minH, DEFAULTS.minH);
    var minVisible = num(opts.minVisible, DEFAULTS.minVisible);
    var snapEdge = num(opts.snapEdge, DEFAULTS.snapEdge);

    var wins = {};    // id -> window record
    var order = [];   // ids, creation order
    var zTop = 0;
    var focused = null;
    var drag = null;  // active pointer session
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, id, extra) {
      var ev = { type: type, id: id || null };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* listener's bug */ }
      }
    }
    // workRight: returns the work right.
    function workRight() { return work.x + work.w; }
    // workBottom: returns the work bottom.
    function workBottom() { return work.y + work.h; }

    // Keep the titlebar reachable: never above the work area,
    // never under the taskbar, at least minVisible px of it
    // on-screen sideways.
    function clampTitlebar(win) {
      win.y = clamp(win.y, work.y, workBottom() - titlebarH);
      win.x = clamp(win.x, work.x - win.w + minVisible,
        workRight() - minVisible);
      return win;
    }
    // raise: returns the raise.
    function raise(win) { win.z = ++zTop; }
    // visible: reports whether it is visible.
    function visible(win) { return win.open && !win.minimized; }
    // topmostVisible: reports whether it is visible the topmost.
    function topmostVisible() {
      var best = null;
      for (var i = 0; i < order.length; i++) {
        var w = wins[order[i]];
        if (visible(w) && (!best || w.z > best.z)) best = w;
      }
      return best;
    }
    // focusFallback: focuses the fallback.
    function focusFallback() {
      var top = topmostVisible();
      focused = top ? top.id : null;
      return focused;
    }
    // setFocus: sets the focus.
    function setFocus(win) {
      raise(win);
      focused = win.id;
    }
    // saveRestore: saves the restore.
    function saveRestore(win) {
      if (!win.maximized && !win.snapped)
        win.restore = copyRect(win);
    }
    // applyRect: applies the rect.
    function applyRect(win, r) {
      win.x = r.x; win.y = r.y; win.w = r.w; win.h = r.h;
    }
    // snapRect: snaps the rect.
    function snapRect(side) {
      var half = Math.floor(work.w / 2);
      if (side === "left")
        return { x: work.x, y: work.y, w: half, h: work.h };
      return { x: work.x + half, y: work.y,
        w: work.w - half, h: work.h };
    }

    // pub: publishes a state-change notification.
    function pub(win) {
      return { id: win.id, name: win.id, title: win.title,
        x: win.x, y: win.y, w: win.w, h: win.h, z: win.z,
        open: win.open, focused: focused === win.id,
        minimized: win.minimized, maximized: win.maximized,
        snapped: win.snapped,
        restore: win.restore ? copyRect(win.restore) : null };
    }

    var wm = {
      // workArea: returns the work area.
      workArea: function () { return copyRect(work); },
      // setWorkArea: sets the work area.
      setWorkArea: function (r) {
        work = { x: num(r.x, work.x), y: num(r.y, work.y),
          w: num(r.w, work.w), h: num(r.h, work.h) };
        for (var i = 0; i < order.length; i++) {
          var w = wins[order[i]];
          if (w.maximized) applyRect(w, work);
          else if (w.snapped) applyRect(w, snapRect(w.snapped));
          else clampTitlebar(w);
        }
        emit("work-area", null);
        return copyRect(work);
      },

      // Add (or reopen) a window. Reopening a closed window
      // with no rect restores its last geometry. New windows
      // clamp into the work area at >= min size (min is the
      // smaller of the default and the initial size, so a
      // deliberately small window can stay small).
      open: function (id, rect, title) {
        if (typeof id !== "string" || !id) return null;
        var win = wins[id];
        if (!win) {
          rect = rect || {};
          var w = Math.max(40, num(rect.w, 480));
          var h = Math.max(titlebarH + 20, num(rect.h, 320));
          win = { id: id, title: title || id,
            x: num(rect.x, work.x + 40),
            y: num(rect.y, work.y + 40), w: w, h: h,
            z: 0, open: true, minimized: false,
            maximized: false, snapped: "", restore: null,
            minW: Math.min(defMinW, w),
            minH: Math.min(defMinH, h) };
          wins[id] = win;
          order.push(id);
          clampTitlebar(win);
        } else {
          win.open = true;
          win.minimized = false;
          if (title) win.title = title;
          if (rect) {
            applyRect(win, { x: num(rect.x, win.x),
              y: num(rect.y, win.y), w: num(rect.w, win.w),
              h: num(rect.h, win.h) });
            win.maximized = false;
            win.snapped = "";
            clampTitlebar(win);
          }
        }
        setFocus(win);
        emit("open", id);
        return pub(win);
      },
      // get: returns.
      get: function (id) {
        return wins[id] ? pub(wins[id]) : null;
      },
      // windows: returns the windows.
      windows: function () {
        var out = [];
        for (var i = 0; i < order.length; i++)
          out.push(pub(wins[order[i]]));
        out.sort(function (a, b) { return a.z - b.z; });
        return out;
      },
      // focusedId: returns the focused id.
      focusedId: function () { return focused; },

      // focus: focuses.
      focus: function (id) {
        var win = wins[id];
        if (!win || !win.open) return false;
        win.minimized = false; // focus restores, taskbar rule
        setFocus(win);
        emit("focus", id);
        return true;
      },
      // close: closes.
      close: function (id) {
        var win = wins[id];
        if (!win || !win.open) return false;
        // Geometry is kept for reopen; max/snap state is not
        // (host: close restores geometry before clearing).
        if (win.maximized || win.snapped) {
          if (win.restore) applyRect(win, win.restore);
          win.maximized = false;
          win.snapped = "";
        }
        win.open = false;
        win.minimized = false;
        if (focused === id) focusFallback();
        emit("close", id);
        return true;
      },
      // minimize: returns the minimize.
      minimize: function (id) {
        var win = wins[id];
        if (!win || !win.open || win.minimized) return false;
        win.minimized = true;
        if (focused === id) focusFallback();
        emit("minimize", id);
        return true;
      },
      // restore(id): un-minimize and focus (taskbar
      // restore; does not un-maximize -- that is
      // toggleMaximize/restoreRect). restore(snap)
      // (0.99.9): snapshot restore, dispatched on the
      // argument type so neither meaning breaks the
      // other; only the object form returns {ok:...},
      // which is what persistence/controller count.
      // Snapshot restore replaces the window set
      // (closed windows included: geometry for
      // reopen), re-validated: duplicate ids first
      // wins, rects clamped titlebar-reachable,
      // maximized/snapped rects recomputed from the
      // work area, focus falls back to the topmost
      // visible window when the stored focus is
      // closed/minimized/unknown, and any pointer
      // drag session is transient and never restores.
      restore: function (idOrSnap) {
        if (idOrSnap && typeof idOrSnap === "object") {
          var snap = idOrSnap;
          if (Array.isArray(snap) ||
              !Array.isArray(snap.components))
            return { ok: false,
              reason: "bad-snapshot" };
          if (snap.workArea &&
              typeof snap.workArea === "object")
            work = { x: num(snap.workArea.x, work.x),
              y: num(snap.workArea.y, work.y),
              w: Math.max(200, num(snap.workArea.w,
                work.w)),
              h: Math.max(200, num(snap.workArea.h,
                work.h)) };
          var nextWins = {}, nextOrder = [];
          var dropped = 0, nextZ = 0;
          var comps = snap.components.slice(0);
          comps.sort(function (a, b) {
            return num(a && a.z, 0) - num(b && b.z, 0);
          });
          for (var i = 0; i < comps.length; i++) {
            var raw = comps[i] || {};
            var id = typeof raw.name === "string" &&
              raw.name ? raw.name
              : (typeof raw.id === "string" ? raw.id
                 : "");
            id = id.replace(/[\x00-\x1f\x7f]/g, "")
              .slice(0, 64);
            if (!id || nextWins[id] ||
                nextOrder.length >= 512) {
              dropped++;
              continue;
            }
            var w = Math.max(40, num(raw.w, 480));
            var h = Math.max(titlebarH + 20,
              num(raw.h, 320));
            var win = { id: id,
              title: typeof raw.title === "string" &&
                raw.title
                ? raw.title
                    .replace(/[\x00-\x1f\x7f]/g, "")
                    .slice(0, 80) : id,
              x: num(raw.x, work.x + 40),
              y: num(raw.y, work.y + 40), w: w, h: h,
              z: ++nextZ, open: raw.open !== false,
              minimized: !!raw.minimized,
              maximized: !!raw.maximized,
              snapped: raw.snapped === "left" ||
                raw.snapped === "right"
                ? raw.snapped : "",
              restore: raw.restore &&
                typeof raw.restore === "object"
                ? { x: num(raw.restore.x, work.x + 40),
                    y: num(raw.restore.y, work.y + 40),
                    w: Math.max(40,
                      num(raw.restore.w, 480)),
                    h: Math.max(titlebarH + 20,
                      num(raw.restore.h, 320)) }
                : null,
              minW: Math.min(defMinW, w),
              minH: Math.min(defMinH, h) };
            if (!win.open) {
              win.minimized = false;
              win.maximized = false;
              win.snapped = "";
            } else if (win.maximized) {
              win.snapped = "";
              applyRect(win, work);
            } else if (win.snapped) {
              applyRect(win, snapRect(win.snapped));
            } else clampTitlebar(win);
            nextWins[id] = win;
            nextOrder.push(id);
          }
          wins = nextWins;
          order = nextOrder;
          zTop = nextZ;
          drag = null;
          var wantFocus = typeof snap.focused ===
            "string" ? snap.focused : "";
          var fw = wins[wantFocus];
          if (fw && visible(fw)) focused = wantFocus;
          else focusFallback();
          emit("restore-snapshot", focused);
          return { ok: true, windows: nextOrder.length,
            dropped: dropped, focused: focused,
            snapshot: wm.snapshot() };
        }
        var win2 = wins[idOrSnap];
        if (!win2 || !win2.open) return false;
        win2.minimized = false;
        setFocus(win2);
        emit("restore", idOrSnap);
        return true;
      },
      // maximize: returns the maximize.
      maximize: function (id) {
        var win = wins[id];
        if (!win || !win.open) return false;
        if (win.maximized) { setFocus(win); return true; }
        saveRestore(win);
        win.minimized = false;
        win.snapped = "";
        win.maximized = true;
        applyRect(win, work);
        setFocus(win);
        emit("maximize", id);
        return true;
      },
      // unmaximize: returns the unmaximize.
      unmaximize: function (id) {
        var win = wins[id];
        if (!win || !win.maximized) return false;
        win.maximized = false;
        if (win.restore) applyRect(win, win.restore);
        clampTitlebar(win);
        setFocus(win);
        emit("unmaximize", id);
        return true;
      },
      // toggleMaximize: toggles the maximize.
      toggleMaximize: function (id) {
        var win = wins[id];
        if (!win || !win.open) return false;
        return win.maximized ? wm.unmaximize(id)
                             : wm.maximize(id);
      },
      // snap: snaps.
      snap: function (id, side) {
        var win = wins[id];
        if (!win || !win.open) return false;
        if (side !== "left" && side !== "right")
          return wm.unsnap(id);
        saveRestore(win);
        win.minimized = false;
        win.maximized = false;
        win.snapped = side;
        applyRect(win, snapRect(side));
        setFocus(win);
        emit("snap", id, { side: side });
        return true;
      },
      // unsnap: returns the unsnap.
      unsnap: function (id) {
        var win = wins[id];
        if (!win || !win.snapped) return false;
        win.snapped = "";
        if (win.restore) applyRect(win, win.restore);
        clampTitlebar(win);
        setFocus(win);
        emit("unsnap", id);
        return true;
      },
      // Back to floating pre-max/pre-snap geometry.
      restoreRect: function (id) {
        var win = wins[id];
        if (!win) return false;
        if (win.maximized) return wm.unmaximize(id);
        if (win.snapped) return wm.unsnap(id);
        return false;
      },
      // Taskbar toggle: closed->open, minimized->restore,
      // focused->minimize, open->focus (taskbar.js rule).
      taskbarToggle: function (id) {
        var win = wins[id];
        if (!win || !win.open) return wm.open(id) ? "open" : null;
        if (win.minimized) { wm.restore(id); return "restore"; }
        if (focused === id) { wm.minimize(id); return "minimize"; }
        wm.focus(id);
        return "focus";
      },

      // Direct move (keyboard/programmatic). No-op while
      // maximized/snapped: unsnap first, like a title drag.
      move: function (id, x, y) {
        var win = wins[id];
        if (!win || !visible(win) ||
            win.maximized || win.snapped) return false;
        win.x = num(x, win.x);
        win.y = num(y, win.y);
        clampTitlebar(win);
        emit("move", id, { x: win.x, y: win.y });
        return true;
      },
      // Resize by dragging `edgeName` ("n","se",...) to the
      // point (px,py). Min size enforced; the moving edge
      // clamps to the work area; opposite edge stays put.
      resizeTo: function (id, edgeName, px, py) {
        var win = wins[id];
        if (!win || !visible(win) ||
            win.maximized || win.snapped) return false;
        var left = win.x, top = win.y;
        var right = win.x + win.w, bottom = win.y + win.h;
        if (edgeName.indexOf("e") >= 0)
          right = clamp(num(px, right),
            left + win.minW, workRight());
        if (edgeName.indexOf("w") >= 0)
          left = clamp(num(px, left),
            work.x, right - win.minW);
        if (edgeName.indexOf("s") >= 0)
          bottom = clamp(num(py, bottom),
            top + win.minH, workBottom());
        if (edgeName.indexOf("n") >= 0)
          top = clamp(num(py, top),
            work.y, bottom - win.minH);
        win.x = left; win.y = top;
        win.w = right - left; win.h = bottom - top;
        emit("resize", id, { w: win.w, h: win.h });
        return true;
      },

      // Topmost-first hit test. Returns {id, zone, cursor}
      // or null (desktop). Zones: minimize/maximize/close,
      // titlebar, resize-<edge>, body.
      hitTest: function (x, y) {
        var sorted = wm.windows(); // z ascending
        for (var i = sorted.length - 1; i >= 0; i--) {
          var win = wins[sorted[i].id];
          if (!visible(win)) continue;
          // Resize handles reach `edge` px outside the rect.
          if (x < win.x - edge || x >= win.x + win.w + edge ||
              y < win.y - edge || y >= win.y + win.h + edge)
            continue;
          var zone = null;
          // Controls win over the north/east resize strips
          // they overlap; resize strips win over titlebar/
          // body, so all 8 handles work inside the rect too.
          if (y < win.y + titlebarH && y >= win.y &&
              x >= win.x && x < win.x + win.w) {
            var ctrls = controlRects(win, titlebarH);
            for (var c = 0; c < ctrls.length; c++) {
              if (x >= ctrls[c].x &&
                  x < ctrls[c].x + ctrls[c].w) {
                zone = ctrls[c].kind;
                break;
              }
            }
          }
          if (!zone && !win.maximized && !win.snapped) {
            var e = "";
            if (y < win.y + edge) e += "n";
            else if (y >= win.y + win.h - edge) e += "s";
            if (x < win.x + edge) e += "w";
            else if (x >= win.x + win.w - edge) e += "e";
            if (e) zone = "resize-" + e;
          }
          if (!zone) {
            zone = (y >= win.y && y < win.y + titlebarH &&
              x >= win.x && x < win.x + win.w)
              ? "titlebar" : "body";
          }
          // Inside the outside-handle margin but not on an
          // edge (shouldn't happen) still counts as body only
          // when actually inside the rect.
          if (zone === "body" &&
              (x < win.x || x >= win.x + win.w ||
               y < win.y || y >= win.y + win.h))
            continue;
          return { id: win.id, zone: zone,
            cursor: CURSORS[zone] || "default" };
        }
        return null;
      },

      // Pointer session. Down focuses/raises and arms drag,
      // resize, or a control press; move drags/resizes and
      // reports the snap ghost; up applies snap/maximize or
      // fires the control if released over the same one.
      // Returns an intent/effect object or null.
      pointerDown: function (x, y) {
        var hit = wm.hitTest(x, y);
        drag = null;
        if (!hit) return null;
        var win = wins[hit.id];
        setFocus(win);
        emit("focus", win.id);
        if (hit.zone === "minimize" || hit.zone === "maximize" ||
            hit.zone === "close") {
          drag = { kind: "control", id: win.id,
            zone: hit.zone };
          return { type: "control-press", id: win.id,
            zone: hit.zone };
        }
        if (hit.zone === "titlebar") {
          drag = { kind: "move", id: win.id,
            grabDX: x - win.x, grabDY: y - win.y,
            grabFrac: win.w ? (x - win.x) / win.w : 0.5,
            moved: false, preview: null };
          return { type: "drag-start", id: win.id };
        }
        if (hit.zone.indexOf("resize-") === 0) {
          drag = { kind: "resize", id: win.id,
            edge: hit.zone.slice(7) };
          return { type: "resize-start", id: win.id,
            edge: drag.edge };
        }
        return { type: "body-press", id: win.id };
      },
      // pointerMove: moves the pointer.
      pointerMove: function (x, y) {
        if (!drag) return null;
        var win = wins[drag.id];
        if (!win) { drag = null; return null; }
        if (drag.kind === "resize") {
          wm.resizeTo(win.id, drag.edge, x, y);
          return { type: "resize", id: win.id,
            rect: copyRect(win) };
        }
        if (drag.kind !== "move") return null;
        // Dragging a snapped/maximized title unsnaps and
        // restores pre-snap size, anchored at the grab point.
        if (win.maximized || win.snapped) {
          var r = win.restore || { w: 480, h: 320 };
          win.maximized = false;
          win.snapped = "";
          win.w = r.w; win.h = r.h;
          win.x = Math.round(x - drag.grabFrac * win.w);
          win.y = work.y;
          drag.grabDX = x - win.x;
          drag.grabDY = Math.min(drag.grabDY, titlebarH - 1);
          emit("unsnap", win.id, { via: "drag" });
        }
        win.x = x - drag.grabDX;
        win.y = y - drag.grabDY;
        clampTitlebar(win);
        drag.moved = true;
        // Snap ghost: pointer at a work edge arms it; the
        // window itself only snaps on release.
        drag.preview = null;
        if (x <= work.x + snapEdge)
          drag.preview = { side: "left", rect: snapRect("left") };
        else if (x >= workRight() - snapEdge)
          drag.preview = { side: "right",
            rect: snapRect("right") };
        else if (y <= work.y + snapEdge)
          drag.preview = { side: "maximize",
            rect: copyRect(work) };
        emit("move", win.id, { x: win.x, y: win.y });
        return { type: "drag", id: win.id,
          rect: copyRect(win), preview: drag.preview };
      },
      // pointerUp: returns the pointer up.
      pointerUp: function (x, y) {
        if (!drag) return null;
        var session = drag;
        drag = null;
        var win = wins[session.id];
        if (!win) return null;
        if (session.kind === "control") {
          var hit = wm.hitTest(x, y);
          if (!hit || hit.id !== win.id ||
              hit.zone !== session.zone)
            return { type: "control-cancel", id: win.id,
              zone: session.zone };
          if (session.zone === "close") wm.close(win.id);
          else if (session.zone === "minimize")
            wm.minimize(win.id);
          else wm.toggleMaximize(win.id);
          return { type: "control", id: win.id,
            zone: session.zone };
        }
        if (session.kind === "move" && session.preview) {
          if (session.preview.side === "maximize")
            wm.maximize(win.id);
          else wm.snap(win.id, session.preview.side);
          return { type: "snap", id: win.id,
            side: session.preview.side, rect: copyRect(win) };
        }
        return { type: session.kind === "resize"
            ? "resize-end" : "drag-end",
          id: win.id, rect: copyRect(win) };
      },
      // dblClick: handles a click on the dbl.
      dblClick: function (x, y) {
        var hit = wm.hitTest(x, y);
        if (!hit || hit.zone !== "titlebar") return null;
        wm.toggleMaximize(hit.id);
        return { type: "toggle-maximize", id: hit.id,
          maximized: wins[hit.id].maximized };
      },
      // dragPreview: handles dragging the preview.
      dragPreview: function () {
        return drag && drag.preview ? drag.preview : null;
      },
      // Paint descriptors for one window's controls
      // (maximized state read from the window itself).
      controlRects: function (id) {
        var win = wins[id];
        return win ? controlRects(win, titlebarH) : null;
      },

      // Prelude shell.state() shape (see header), plus
      // additive 0.99.9 fields (workArea, per-window
      // restore rect) so restore(snap) round-trips;
      // shell.state() readers ignore extra fields.
      snapshot: function () {
        var open = [], comps = [];
        var sorted = wm.windows();
        for (var i = 0; i < sorted.length; i++) {
          if (sorted[i].open) open.push(sorted[i].id);
          comps.push({ name: sorted[i].id,
            title: sorted[i].title, open: sorted[i].open,
            focused: sorted[i].focused, z: sorted[i].z,
            minimized: sorted[i].minimized,
            maximized: sorted[i].maximized,
            snapped: sorted[i].snapped,
            x: sorted[i].x, y: sorted[i].y,
            w: sorted[i].w, h: sorted[i].h,
            restore: sorted[i].restore });
        }
        return { open: open, focused: focused || "",
          workArea: copyRect(work),
          components: comps };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
    return wm;
  }

  return { createWM: createWM, controlRects: controlRects,
    controlAnimation: controlAnimation,
    PIXEL_DELETE_B: PIXEL_DELETE_B,
    CONTROL_ANIM: CONTROL_ANIM,
    TOKENS: TOKENS, DEFAULTS: DEFAULTS, CURSORS: CURSORS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WmModel;
if (typeof globalThis !== "undefined")
  globalThis.WmModel = WmModel;
