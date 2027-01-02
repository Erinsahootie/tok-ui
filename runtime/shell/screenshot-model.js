// Screenshot region model (rustos UI R12): pure JS,
// ES5. Region selection decisions only -- capture is
// an intent ({type:"capture", mode, rect, delayMs});
// this model reads no pixels and writes no file. The
// host grabs the framebuffer, encodes and saves.
//
// Rules:
//   - Modes: "region" (drag select), "window" (host
//     supplies the window rect), "fullscreen".
//   - Region drag: begin(x,y) anchors, drag(x,y)
//     updates, end() commits. Reverse drags normalise;
//     the rect clamps inside the screen (host-set via
//     opts.screenW/H or setScreen); below minSize
//     (default 8px either side) end() refuses with
//     "too-small" and keeps selecting, so a stray click
//     never captures a sliver. Escape/cancel() aborts
//     with no intent.
//   - Aspect lock: setAspect("16:9"|"4:3"|"1:1"|
//     ratio number|null). While locked, drag adjusts
//     the rect to the ratio anchored at the begin
//     corner, shrinking to fit the screen edge rather
//     than leaving it. Bad ratios are refused.
//   - Nudge/resize after selection: moveBy(dx,dy)
//     clamps inside the screen keeping size;
//     resizeTo(w,h) clamps size and position (and
//     re-applies the aspect lock when set).
//   - delayMs validated 0..10000 rides on the intent
//     (host waits, e.g. to close a menu first).
//   - view() gives the paint inputs: state
//     (idle|selecting|selected), rect, label "640x480",
//     aspect, mode. Validation never throws.
var ScreenshotModel = (function () {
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
  // parseAspect: parses the aspect.
  function parseAspect(v) {
    if (v === null || v === undefined || v === "")
      return null;
    if (typeof v === "number")
      return isFinite(v) && v > 0.1 && v < 10 ? v : -1;
    if (typeof v === "string") {
      var m = v.trim().match(/^(\d+(?:\.\d+)?)\s*[:\/]\s*(\d+(?:\.\d+)?)$/);
      if (!m) return -1;
      var r = Number(m[1]) / Number(m[2]);
      return r > 0.1 && r < 10 ? r : -1;
    }
    return -1;
  }

  // createScreenshot: creates the screenshot model with validated state
  // and intents.
  function createScreenshot(opts) {
    opts = opts || {};
    var screen = {
      w: Math.max(64, num(opts.screenW, 1280)),
      h: Math.max(64, num(opts.screenH, 800))
    };
    var minSize = clamp(Math.floor(
      num(opts.minSize, 8)) || 8, 1, 256);
    var aspect = parseAspect(opts.aspect);
    if (aspect === -1) aspect = null;
    var delayMs = clamp(Math.floor(
      num(opts.delayMs, 0)), 0, 10000);
    var state = "idle"; // idle|selecting|selected
    var anchor = null;  // {x,y} begin corner
    var rect = null;    // current {x,y,w,h}
    var mode = "region";
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type) {
      var ev = { type: type, state: state,
        rect: rect ? copy(rect) : null };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // copy: copies.
    function copy(r) {
      return { x: r.x, y: r.y, w: r.w, h: r.h };
    }
    // clampPoint: clamps the point.
    function clampPoint(x, y) {
      return { x: clamp(Math.round(num(x, 0)), 0,
          screen.w),
        y: clamp(Math.round(num(y, 0)), 0, screen.h) };
    }
    // Rect from anchor to point, normalised, clamped,
    // aspect-locked (anchored, shrunk to fit).
    function rectTo(x, y) {
      var p = clampPoint(x, y);
      var x0 = Math.min(anchor.x, p.x);
      var y0 = Math.min(anchor.y, p.y);
      var w = Math.abs(p.x - anchor.x);
      var h = Math.abs(p.y - anchor.y);
      if (aspect) {
        // Fit ratio inside the dragged box, anchored at
        // the begin corner toward the drag direction.
        if (w / Math.max(1, h) > aspect)
          w = Math.round(h * aspect);
        else
          h = Math.round(w / aspect);
        x0 = p.x < anchor.x ? anchor.x - w : anchor.x;
        y0 = p.y < anchor.y ? anchor.y - h : anchor.y;
        // Shrink (never shift the anchor) at screen edge.
        if (x0 < 0) { w += x0; x0 = 0;
          h = Math.round(w / aspect);
          y0 = p.y < anchor.y ? anchor.y - h : anchor.y; }
        if (y0 < 0) { h += y0; y0 = 0;
          w = Math.round(h * aspect);
          x0 = p.x < anchor.x ? anchor.x - w : anchor.x; }
        if (x0 + w > screen.w) {
          w = screen.w - x0;
          h = Math.round(w / aspect);
          y0 = p.y < anchor.y ? anchor.y - h : anchor.y;
        }
        if (y0 + h > screen.h) {
          h = screen.h - y0;
          w = Math.round(h * aspect);
          x0 = p.x < anchor.x ? anchor.x - w : anchor.x;
        }
      }
      return { x: clamp(x0, 0, screen.w),
        y: clamp(y0, 0, screen.h),
        w: clamp(w, 0, screen.w), h: clamp(h, 0,
          screen.h) };
    }
    // clampRect: clamps the rect.
    function clampRect(r) {
      var w = clamp(Math.round(num(r.w, 0)), 0, screen.w);
      var h = clamp(Math.round(num(r.h, 0)), 0, screen.h);
      return { x: clamp(Math.round(num(r.x, 0)), 0,
          screen.w - w),
        y: clamp(Math.round(num(r.y, 0)), 0,
          screen.h - h),
        w: w, h: h };
    }
    // captureIntent: captures the intent.
    function captureIntent(m, r) {
      return { type: "capture", mode: m,
        rect: copy(r), delayMs: delayMs };
    }

    var model = {
      // setScreen: sets the screen.
      setScreen: function (w, h) {
        screen.w = Math.max(64, num(w, screen.w));
        screen.h = Math.max(64, num(h, screen.h));
        if (rect) rect = clampRect(rect);
        return model.view();
      },
      // setAspect: sets the aspect.
      setAspect: function (v) {
        var a = parseAspect(v);
        if (a === -1)
          return { ok: false, reason: "bad-aspect" };
        aspect = a;
        return { ok: true, aspect: aspect };
      },
      // setDelay: sets the delay.
      setDelay: function (ms) {
        delayMs = clamp(Math.floor(num(ms, 0)), 0, 10000);
        return { ok: true, delayMs: delayMs };
      },
      // begin: begins.
      begin: function (x, y) {
        anchor = clampPoint(x, y);
        rect = { x: anchor.x, y: anchor.y, w: 0, h: 0 };
        state = "selecting";
        mode = "region";
        emit("select-begin");
        return model.view();
      },
      // drag: handles dragging.
      drag: function (x, y) {
        if (state !== "selecting" || !anchor) return null;
        rect = rectTo(x, y);
        return model.view();
      },
      // Commit the drag. Too small: refuse, keep
      // selecting (host shows the hint).
      end: function () {
        if (state !== "selecting" || !rect)
          return { ok: false, reason: "not-selecting" };
        if (rect.w < minSize || rect.h < minSize)
          return { ok: false, reason: "too-small",
            rect: copy(rect), minSize: minSize };
        state = "selected";
        emit("select-end");
        return { ok: true, rect: copy(rect),
          intent: captureIntent("region", rect) };
      },
      // cancel: cancels.
      cancel: function () {
        var was = state;
        state = "idle";
        anchor = null;
        rect = null;
        if (was !== "idle") emit("select-cancel");
        return { ok: true, cancelled: was !== "idle" };
      },
      // handleKey: handles the key.
      // UI: screenshot element events.
      handleKey: function (key) {
        if (key === "escape" && state !== "idle")
          return model.cancel();
        return null;
      },
      // Host-picked window / whole screen: same intent
      // shape, rect clamped to the screen.
      captureWindow: function (winRect) {
        if (!winRect || typeof winRect !== "object")
          return { ok: false, reason: "bad-rect" };
        rect = clampRect(winRect);
        if (rect.w < 1 || rect.h < 1)
          return { ok: false, reason: "empty-rect" };
        state = "selected";
        mode = "window";
        emit("select-end");
        return { ok: true, rect: copy(rect),
          intent: captureIntent("window", rect) };
      },
      // captureFullscreen: captures the fullscreen.
      captureFullscreen: function () {
        rect = { x: 0, y: 0, w: screen.w, h: screen.h };
        state = "selected";
        mode = "fullscreen";
        emit("select-end");
        return { ok: true, rect: copy(rect),
          intent: captureIntent("fullscreen", rect) };
      },
      // moveBy: moves the by.
      moveBy: function (dx, dy) {
        if (state !== "selected" || !rect) return null;
        rect = clampRect({ x: rect.x + num(dx, 0),
          y: rect.y + num(dy, 0), w: rect.w, h: rect.h });
        return model.view();
      },
      // resizeTo: resizes the to.
      resizeTo: function (w, h) {
        if (state !== "selected" || !rect) return null;
        var nw = clamp(Math.round(num(w, rect.w)),
          minSize, screen.w - rect.x);
        var nh = clamp(Math.round(num(h, rect.h)),
          minSize, screen.h - rect.y);
        if (aspect) {
          nh = clamp(Math.round(nw / aspect), minSize,
            screen.h - rect.y);
          nw = clamp(Math.round(nh * aspect), minSize,
            screen.w - rect.x);
        }
        rect = { x: rect.x, y: rect.y, w: nw, h: nh };
        return model.view();
      },
      // Re-issue the capture intent for the current
      // selection (e.g. after moveBy/resizeTo).
      capture: function () {
        if (state !== "selected" || !rect)
          return { ok: false, reason: "no-selection" };
        return { ok: true, rect: copy(rect),
          intent: captureIntent(mode, rect) };
      },
      // view: builds the read-only view of the current state.
      // UI: screenshot surface descriptor/view.
      view: function () {
        return { state: state, mode: mode,
          rect: rect ? copy(rect) : null,
          label: rect ? rect.w + "x" + rect.h : null,
          aspect: aspect, delayMs: delayMs,
          minSize: minSize,
          screen: { w: screen.w, h: screen.h } };
      },
      // Snapshot/restore (0.99.5): settings + a finished
      // selection. A mid-drag "selecting" state never
      // restores (its anchor is transient pointer state);
      // it comes back idle, rect clamped to the screen.
      snapshot: function () {
        return { screen: { w: screen.w, h: screen.h },
          minSize: minSize, aspect: aspect,
          delayMs: delayMs, mode: mode,
          state: state === "selected" ? "selected"
            : "idle",
          rect: state === "selected" && rect
            ? copy(rect) : null };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        if (snap.screen && typeof snap.screen ===
            "object") {
          screen.w = Math.max(64,
            num(snap.screen.w, screen.w));
          screen.h = Math.max(64,
            num(snap.screen.h, screen.h));
        }
        minSize = clamp(Math.floor(
          num(snap.minSize, minSize)) || minSize,
          1, 256);
        var a = parseAspect(snap.aspect);
        aspect = a === -1 ? null : a;
        delayMs = clamp(Math.floor(
          num(snap.delayMs, delayMs)), 0, 10000);
        mode = snap.mode === "window" ||
          snap.mode === "fullscreen" ? snap.mode
          : "region";
        anchor = null;
        rect = null;
        state = "idle";
        if (snap.state === "selected" && snap.rect &&
            typeof snap.rect === "object") {
          var r = clampRect(snap.rect);
          if (r.w >= 1 && r.h >= 1) {
            rect = r;
            state = "selected";
          }
        }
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

  return { createScreenshot: createScreenshot };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ScreenshotModel;
if (typeof globalThis !== "undefined")
  globalThis.ScreenshotModel = ScreenshotModel;
