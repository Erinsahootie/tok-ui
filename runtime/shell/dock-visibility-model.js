// Dock auto-hide model (rustos UI R6): pure JS, ES5.
//
// When is the left dock shown? The host owns pixels and
// the pointer; this owns the decision, deterministically:
// every entry point takes nowMs from the caller, nothing
// reads a clock, so node tests and tok-js agree exactly.
//
// Rules (Bright & Cool shell, dock on the left by
// default; right/top/bottom edges work the same):
//   - pinned, or auto-hide off: always visible.
//   - pointer inside the dock, or keyboard focus inside
//     it: visible, any pending hide cancelled.
//   - pointer in the edge reveal strip: reveal (after
//     revealDelayMs if set; leaving the strip cancels a
//     pending reveal).
//   - pointer leaves dock+strip: hide after hideDelayMs;
//     re-entering cancels. tick(nowMs) applies deadlines
//     (the host ticks on its frame/timer; view() alone
//     never hides anything behind the host's back).
//   - hideMode "always": hide whenever the pointer is
//     away. hideMode "overlap" (intelligent): only hide
//     while the focused window overlaps the dock rect;
//     with no overlap the dock stays, and losing the
//     overlap (focus change / window moved) brings it
//     back. A revealed dock overlays the focused window.
// view() gives the host paint inputs: visible, state,
// reason, dockRect, revealRect, hideAt/revealAt deadlines
// and offsetPx (0 shown, -(size-peekPx) hidden, signed
// for the edge) for slide animation.
var DockVisibilityModel = (function () {
  var EDGES = { left: 1, right: 1, top: 1, bottom: 1 };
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
  // rectsOverlap: returns the rects overlap.
  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w &&
      a.y < b.y + b.h && b.y < a.y + a.h;
  }

  // createDockVisibility: creates the dock visibility model with
  // validated state and intents.
  function createDockVisibility(opts) {
    opts = opts || {};
    var edge = EDGES[opts.edge] ? opts.edge : "left";
    var size = clamp(num(opts.size, 80), 32, 240);
    var edgePx = clamp(num(opts.edgePx, 4), 1, 32);
    var peekPx = clamp(num(opts.peekPx, 0), 0, size - 1);
    var hideDelayMs = clamp(num(opts.hideDelayMs, 600),
      0, 5000);
    var revealDelayMs = clamp(num(opts.revealDelayMs, 0),
      0, 2000);
    var screen = {
      w: Math.max(200, num(opts.screenW, 1280)),
      h: Math.max(200, num(opts.screenH, 800))
    };
    var autoHide = opts.autoHide !== false;
    var pinned = !!opts.pinned;
    var hideMode = opts.hideMode === "overlap"
      ? "overlap" : "always";

    var visible = true;
    var pointerInDock = false;
    var pointerAtEdge = false;
    var dockFocused = false;
    var focusedRect = null;   // focused window rect or null
    var hideAt = null;        // deadline ms or null
    var revealAt = null;
    var reason = "initial";
    var listeners = [];

    // dockRect: returns the dock rect.
    function dockRect() {
      if (edge === "left")
        return { x: 0, y: 0, w: size, h: screen.h };
      if (edge === "right")
        return { x: screen.w - size, y: 0, w: size,
          h: screen.h };
      if (edge === "top")
        return { x: 0, y: 0, w: screen.w, h: size };
      return { x: 0, y: screen.h - size, w: screen.w,
        h: size };
    }
    // revealRect: returns the reveal rect.
    function revealRect() {
      var r = dockRect();
      if (edge === "left") r.w = edgePx;
      else if (edge === "right") {
        r.x = screen.w - edgePx; r.w = edgePx;
      } else if (edge === "top") r.h = edgePx;
      else { r.y = screen.h - edgePx; r.h = edgePx; }
      return r;
    }
    // overlaps: reports whether two ranges or rectangles overlap.
    function overlaps() {
      return !!(focusedRect &&
        rectsOverlap(focusedRect, dockRect()));
    }
    // heldOpen: opens the held.
    function heldOpen() {
      return pinned || !autoHide || pointerInDock ||
        dockFocused ||
        (hideMode === "overlap" && !overlaps());
    }
    // emit: notifies subscribers of a state change.
    function emit(type) {
      var ev = { type: type, visible: visible,
        reason: reason };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // show: shows.
    function show(why) {
      hideAt = null;
      revealAt = null;
      if (!visible) { visible = true; reason = why;
        emit("dock-show"); }
      else reason = why;
    }
    // scheduleHide: schedules the hide.
    function scheduleHide(now, why) {
      if (!visible || heldOpen()) { hideAt = null; return; }
      if (hideAt === null) {
        hideAt = now + hideDelayMs;
        reason = why;
      }
    }
    // Re-evaluate after any state change at time `now`.
    function settle(now, why) {
      if (heldOpen()) {
        show(pinned ? "pinned"
          : !autoHide ? "auto-hide-off"
          : pointerInDock ? "pointer-in-dock"
          : dockFocused ? "dock-focused"
          : "no-overlap");
        return;
      }
      if (pointerAtEdge) {
        hideAt = null;
        if (visible) { reason = "edge"; return; }
        if (revealDelayMs <= 0) { show("edge"); return; }
        if (revealAt === null) {
          revealAt = now + revealDelayMs;
          reason = "reveal-pending";
        }
        return;
      }
      revealAt = null;
      scheduleHide(now, why || "pointer-away");
    }

    var model = {
      // view: builds the read-only view of the current state.
      // UI: dock visibility surface descriptor/view.
      view: function () {
        var hidden = !visible;
        var off = hidden ? -(size - peekPx) : 0;
        if (edge === "right" || edge === "bottom")
          off = -off;
        return {
          visible: visible,
          state: pinned ? "pinned"
            : !autoHide ? "always-visible"
            : visible && hideAt !== null ? "hide-pending"
            : visible ? "shown"
            : revealAt !== null ? "reveal-pending"
            : "hidden",
          reason: reason,
          edge: edge, size: size, autoHide: autoHide,
          pinned: pinned, hideMode: hideMode,
          focusedOverlap: overlaps(),
          hideAt: hideAt, revealAt: revealAt,
          dockRect: dockRect(), revealRect: revealRect(),
          offsetPx: off
        };
      },
      // Pointer moved to (x, y) screen px at nowMs.
      pointerMove: function (x, y, nowMs) {
        var now = num(nowMs, 0);
        var dr = dockRect(), rr = revealRect();
        pointerInDock = visible &&
          x >= dr.x && x < dr.x + dr.w &&
          y >= dr.y && y < dr.y + dr.h;
        pointerAtEdge =
          x >= rr.x && x < rr.x + rr.w &&
          y >= rr.y && y < rr.y + rr.h;
        settle(now);
        return model.view();
      },
      // pointerLeave: leaves the pointer.
      pointerLeave: function (nowMs) {
        pointerInDock = false;
        pointerAtEdge = false;
        settle(num(nowMs, 0), "pointer-left-screen");
        return model.view();
      },
      // setDockFocused: sets the dock focused.
      setDockFocused: function (focused, nowMs) {
        dockFocused = !!focused;
        settle(num(nowMs, 0), "dock-focus-lost");
        return model.view();
      },
      // Focused window rect (or null: desktop/none). In
      // overlap mode this alone can show/hide the dock.
      setFocusedWindow: function (rect, nowMs) {
        focusedRect = rect ? {
          x: num(rect.x, 0), y: num(rect.y, 0),
          w: Math.max(0, num(rect.w, 0)),
          h: Math.max(0, num(rect.h, 0))
        } : null;
        settle(num(nowMs, 0),
          overlaps() ? "focused-overlap" : "pointer-away");
        return model.view();
      },
      // setPinned: sets the pinned.
      setPinned: function (value, nowMs) {
        pinned = !!value;
        settle(num(nowMs, 0), "unpinned");
        return model.view();
      },
      // setAutoHide: sets the auto hide.
      setAutoHide: function (value, nowMs) {
        autoHide = !!value;
        settle(num(nowMs, 0), "auto-hide-on");
        return model.view();
      },
      // setHideMode: sets the hide mode.
      setHideMode: function (mode, nowMs) {
        if (mode === "always" || mode === "overlap")
          hideMode = mode;
        settle(num(nowMs, 0), "hide-mode");
        return model.view();
      },
      // setScreen: sets the screen.
      setScreen: function (w, h, nowMs) {
        screen.w = Math.max(200, num(w, screen.w));
        screen.h = Math.max(200, num(h, screen.h));
        settle(num(nowMs, 0), "screen");
        return model.view();
      },
      // Apply reveal/hide deadlines. Host calls this on a
      // timer/frame; returns the (possibly changed) view.
      tick: function (nowMs) {
        var now = num(nowMs, 0);
        if (revealAt !== null && now >= revealAt &&
            pointerAtEdge && !heldOpen())
          show("edge");
        else if (hideAt !== null && now >= hideAt &&
            !heldOpen() && !pointerAtEdge) {
          hideAt = null;
          if (visible) {
            visible = false;
            emit("dock-hide");
          }
        }
        return model.view();
      },
      // Snapshot/restore (0.99.5): config + visibility
      // only. Pointer/focus/deadlines are transient host
      // state and never restore (a restored deadline
      // could hide the dock behind the host's back).
      snapshot: function () {
        return { edge: edge, size: size, edgePx: edgePx,
          peekPx: peekPx, hideDelayMs: hideDelayMs,
          revealDelayMs: revealDelayMs,
          screen: { w: screen.w, h: screen.h },
          autoHide: autoHide, pinned: pinned,
          hideMode: hideMode, visible: visible };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        if (EDGES[snap.edge]) edge = snap.edge;
        size = clamp(num(snap.size, size), 32, 240);
        edgePx = clamp(num(snap.edgePx, edgePx), 1, 32);
        peekPx = clamp(num(snap.peekPx, peekPx), 0,
          size - 1);
        hideDelayMs = clamp(num(snap.hideDelayMs,
          hideDelayMs), 0, 5000);
        revealDelayMs = clamp(num(snap.revealDelayMs,
          revealDelayMs), 0, 2000);
        if (snap.screen && typeof snap.screen ===
            "object") {
          screen.w = Math.max(200,
            num(snap.screen.w, screen.w));
          screen.h = Math.max(200,
            num(snap.screen.h, screen.h));
        }
        if (snap.autoHide !== undefined)
          autoHide = !!snap.autoHide;
        if (snap.pinned !== undefined)
          pinned = !!snap.pinned;
        if (snap.hideMode === "always" ||
            snap.hideMode === "overlap")
          hideMode = snap.hideMode;
        pointerInDock = false;
        pointerAtEdge = false;
        dockFocused = false;
        focusedRect = null;
        hideAt = null;
        revealAt = null;
        visible = heldOpen() ? true
          : snap.visible !== false;
        reason = "restored";
        return { ok: true, snapshot: model.snapshot(),
          view: model.view() };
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
    return model;
  }

  return { createDockVisibility: createDockVisibility,
    rectsOverlap: rectsOverlap };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DockVisibilityModel;
if (typeof globalThis !== "undefined")
  globalThis.DockVisibilityModel = DockVisibilityModel;
