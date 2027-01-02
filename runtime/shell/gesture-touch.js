// Gesture / touch model (tok-ui 0.99.21): pure
// JS, ES5, require()s nothing. Input-devices
// (R53) knows a touchscreen exists; nothing turned
// raw contacts into shell gestures. The host feeds
// plain contact events ({phase:"down"|"move"|"up"|
// "cancel", id, x, y, nowMs, size?}) and this model
// recognises tap, double-tap, long-press, swipe,
// pan, pinch and two-finger rotate, returning
// gesture-* intents for the host to route. It reads
// no device, paints nothing and owns no clock:
// callers pass nowMs, validation never throws, caps
// are explicit. A second contact cancels tap /
// long-press candidacy and starts pinch/rotate;
// palm-sized contacts are rejected by name, never
// silently. Settings + recognition counts snapshot;
// live contacts and tap history never restore (a
// finger held across a reboot is not a gesture).
var GestureTouch = (function () {
  var MAX_CONTACTS = 10;
  var MAX_HISTORY = 100;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var DEFAULTS = {
    enabled: true,
    tapMaxMs: 300,        // 50..1000
    tapSlopPx: 12,        // 1..64
    doubleTapMs: 350,     // 100..1000
    doubleTapSlopPx: 40,  // 1..128
    longPressMs: 500,     // 200..3000
    swipeMinPx: 48,       // 8..512
    swipeMaxMs: 600,      // 100..3000
    panMinPx: 12,         // 1..128
    pinchStep: 0.05,      // 0.01..0.5 scale delta
    rotateStepDeg: 5,     // 1..45
    palmMaxPx: 90         // 0..400, 0 disables
  };
  var RANGES = {
    tapMaxMs: [50, 1000], tapSlopPx: [1, 64],
    doubleTapMs: [100, 1000],
    doubleTapSlopPx: [1, 128],
    longPressMs: [200, 3000],
    swipeMinPx: [8, 512], swipeMaxMs: [100, 3000],
    panMinPx: [1, 128], pinchStep: [0.01, 0.5],
    rotateStepDeg: [1, 45], palmMaxPx: [0, 400]
  };

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return typeof v === "number" && isFinite(v)
      ? v : null;
  }
  // round2: rounds a number to two decimal places.
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = {}, errors = [];
    Object.keys(DEFAULTS).forEach(function (k) {
      out[k] = base ? base[k] : DEFAULTS[k];
    });
    if (raw === undefined) return { settings: out,
      errors: errors };
    if (!isObj(raw) || hasSecret(raw, 0))
      return { settings: null,
        errors: ["bad-settings"] };
    Object.keys(raw).forEach(function (k) {
      if (k === "enabled") {
        if (typeof raw[k] === "boolean")
          out.enabled = raw[k];
        else errors.push("bad-enabled");
        return;
      }
      var range = RANGES[k];
      if (!range) {
        errors.push("unknown-setting:" + k);
        return;
      }
      var v = num(raw[k]);
      if (v === null || v < range[0] || v > range[1])
        errors.push("out-of-range:" + k);
      else out[k] = v;
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createGestureTouch: creates the gesture touch model with validated
  // state and intents.
  function createGestureTouch(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings || (function () {
      var s = {};
      Object.keys(DEFAULTS).forEach(function (k) {
        s[k] = DEFAULTS[k];
      });
      return s;
    })();
    var contacts = Object.create(null); // id -> c
    var order = [];                     // contact ids
    var lastTap = null;  // {x, y, atMs}
    var pair = null;     // pinch/rotate baseline
    var history = [];    // {gesture, atMs}
    var counts = Object.create(null);
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // record: records an entry or event.
    function record(intent) {
      counts[intent.gesture] =
        (counts[intent.gesture] || 0) + 1;
      history.push({ gesture: intent.gesture,
        atMs: intent.atMs });
      if (history.length > MAX_HISTORY)
        history.splice(0,
          history.length - MAX_HISTORY);
      emit({ event: "gesture-recognised",
        gesture: intent.gesture });
      return intent;
    }
    // dist: returns the dist.
    function dist(ax, ay, bx, by) {
      var dx = bx - ax, dy = by - ay;
      return Math.sqrt(dx * dx + dy * dy);
    }
    // pairState: returns the pair state.
    function pairState() {
      if (order.length !== 2) return null;
      var a = contacts[order[0]];
      var b = contacts[order[1]];
      if (!a || !b) return null;
      return {
        d: Math.max(1, dist(a.x, a.y, b.x, b.y)),
        angle: Math.atan2(b.y - a.y, b.x - a.x) *
          180 / Math.PI,
        cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
    // angleDelta: returns the angle delta.
    function angleDelta(from, to) {
      var d = to - from;
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      return d;
    }

    // feed: returns the feed.
    function feed(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-event",
          intents: [] };
      var phase = raw.phase;
      if (["down", "move", "up", "cancel"]
          .indexOf(phase) < 0)
        return { ok: false, error: "bad-phase",
          intents: [] };
      var id = typeof raw.id === "number" ||
          typeof raw.id === "string"
        ? String(raw.id).slice(0, 32) : "";
      var x = num(raw.x), y = num(raw.y);
      var nowMs = num(raw.nowMs);
      if (!id || x === null || y === null ||
          nowMs === null)
        return { ok: false, error: "bad-contact",
          intents: [] };
      if (!settings.enabled)
        return { ok: true, ignored: "disabled",
          intents: [] };
      var size = num(raw.size);
      var intents = [];

      if (phase === "down") {
        if (contacts[id])
          return { ok: false,
            error: "duplicate-contact", intents: [] };
        if (order.length >= MAX_CONTACTS)
          return { ok: false, error: "too-many-contacts",
            cap: MAX_CONTACTS, intents: [] };
        if (settings.palmMaxPx > 0 && size !== null &&
            size > settings.palmMaxPx) {
          intents.push(record({
            type: "gesture-cancel", gesture: "cancel",
            reason: "palm-rejected", x: x, y: y,
            size: size, atMs: nowMs }));
          return { ok: true, rejected: "palm",
            intents: intents };
        }
        contacts[id] = { id: id, x: x, y: y,
          startX: x, startY: y, startMs: nowMs,
          lastMs: nowMs, moved: 0, panning: false,
          longPressed: false,
          // Only a lone first contact can tap or
          // long-press; joining fingers cannot.
          candidate: order.length === 0 };
        order.push(id);
        if (order.length === 2) {
          contacts[order[0]].candidate = false;
          // Paired fingers pinch/rotate; their lift
          // is never a swipe or a tap.
          contacts[order[0]].paired = true;
          contacts[id].paired = true;
          pair = pairState();
          pair.reportedScale = 1;
          pair.reportedAngle = 0;
        } else if (order.length > 2) {
          pair = null;
        }
        return { ok: true, intents: intents,
          contacts: order.length };
      }

      var c = contacts[id];
      if (!c)
        return { ok: false, error: "unknown-contact",
          intents: [] };
      // Caller clocks can step backwards (NTP); a
      // contact never travels back in time.
      nowMs = Math.max(nowMs, c.lastMs);
      c.lastMs = nowMs;

      if (phase === "move") {
        c.x = x; c.y = y;
        c.moved = Math.max(c.moved,
          dist(c.startX, c.startY, x, y));
        if (order.length === 1 &&
            c.moved >= settings.panMinPx &&
            !c.longPressed) {
          var panPhase = c.panning ? "move" : "start";
          c.panning = true;
          intents.push(record({
            type: "gesture-pan", gesture: "pan",
            phase: panPhase,
            x: x, y: y,
            dx: round2(x - c.startX),
            dy: round2(y - c.startY),
            atMs: nowMs }));
        }
        if (order.length === 2 && pair) {
          var now = pairState();
          var scale = now.d / pair.d;
          if (Math.abs(scale - pair.reportedScale) >=
              settings.pinchStep) {
            pair.reportedScale = scale;
            intents.push(record({
              type: "gesture-pinch",
              gesture: "pinch",
              scale: round2(scale),
              centerX: round2(now.cx),
              centerY: round2(now.cy),
              atMs: nowMs }));
          }
          var turned = angleDelta(pair.angle,
            now.angle);
          if (Math.abs(turned - pair.reportedAngle) >=
              settings.rotateStepDeg) {
            pair.reportedAngle = turned;
            intents.push(record({
              type: "gesture-rotate",
              gesture: "rotate",
              degrees: round2(turned),
              centerX: round2(now.cx),
              centerY: round2(now.cy),
              atMs: nowMs }));
          }
        }
        return { ok: true, intents: intents,
          contacts: order.length };
      }

      // up / cancel: the contact leaves either way.
      delete contacts[id];
      order = order.filter(function (o) {
        return o !== id;
      });
      if (order.length < 2) pair = null;
      else if (order.length === 2) {
        pair = pairState();
        pair.reportedScale = 1;
        pair.reportedAngle = 0;
      }
      if (phase === "cancel") {
        intents.push(record({
          type: "gesture-cancel", gesture: "cancel",
          reason: "host-cancel", x: x, y: y,
          atMs: nowMs }));
        return { ok: true, intents: intents,
          contacts: order.length };
      }
      var heldMs = nowMs - c.startMs;
      var travelled = dist(c.startX, c.startY, x, y);
      if (c.panning) {
        intents.push(record({
          type: "gesture-pan", gesture: "pan",
          phase: "end", x: x, y: y,
          dx: round2(x - c.startX),
          dy: round2(y - c.startY), atMs: nowMs }));
      }
      // Swipe wins over pan-end ordering: both are
      // reported, pan first, so a host can fling.
      if (!c.paired &&
          travelled >= settings.swipeMinPx &&
          heldMs <= settings.swipeMaxMs &&
          heldMs > 0) {
        var dx = x - c.startX, dy = y - c.startY;
        intents.push(record({
          type: "gesture-swipe", gesture: "swipe",
          direction: Math.abs(dx) >= Math.abs(dy)
            ? (dx >= 0 ? "right" : "left")
            : (dy >= 0 ? "down" : "up"),
          distancePx: round2(travelled),
          velocityPxPerMs:
            round2(travelled / heldMs),
          x: x, y: y, atMs: nowMs }));
      } else if (c.candidate && !c.longPressed &&
          heldMs <= settings.tapMaxMs &&
          c.moved <= settings.tapSlopPx) {
        if (lastTap &&
            nowMs - lastTap.atMs <=
              settings.doubleTapMs &&
            dist(lastTap.x, lastTap.y, x, y) <=
              settings.doubleTapSlopPx) {
          lastTap = null;
          intents.push(record({
            type: "gesture-double-tap",
            gesture: "double-tap", x: x, y: y,
            atMs: nowMs }));
        } else {
          lastTap = { x: x, y: y, atMs: nowMs };
          intents.push(record({
            type: "gesture-tap", gesture: "tap",
            x: x, y: y, atMs: nowMs }));
        }
      }
      return { ok: true, intents: intents,
        contacts: order.length };
    }

    // Long-press is time, not motion: the host
    // ticks on its own frame/clock cadence.
    function tick(nowMs) {
      var at = num(nowMs);
      var intents = [];
      if (at === null)
        return { ok: false, error: "bad-time",
          intents: intents };
      if (settings.enabled && order.length === 1) {
        var c = contacts[order[0]];
        if (c && c.candidate && !c.longPressed &&
            !c.panning &&
            c.moved <= settings.tapSlopPx &&
            at - c.startMs >= settings.longPressMs) {
          c.longPressed = true;
          lastTap = null;
          intents.push(record({
            type: "gesture-long-press",
            gesture: "long-press", x: c.x, y: c.y,
            heldMs: at - c.startMs, atMs: at }));
        }
      }
      return { ok: true, intents: intents };
    }

    // setSettings: applies validated settings.
    function setSettings(raw) {
      var v = validateSettings(raw, settings);
      if (!v.settings)
        return { ok: false, errors: v.errors };
      settings = v.settings;
      if (!settings.enabled) {
        contacts = Object.create(null);
        order = [];
        pair = null;
        lastTap = null;
      }
      emit({ event: "gesture-settings" });
      return { ok: true, settings: view().settings };
    }

    // view: builds the read-only view of the current state.
    // UI: gesture touch surface descriptor/view.
    function view() {
      var s = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      var c = {};
      Object.keys(counts).forEach(function (k) {
        c[k] = counts[k];
      });
      return { settings: s, contacts: order.length,
        counts: c, history: history.slice() };
    }

    return {
      feed: feed,
      tick: tick,
      setSettings: setSettings,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: gesture touch surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: settings.enabled
            ? "Touch gestures on, " + order.length +
              " contact(s)"
            : "Touch gestures off",
          dim: !settings.enabled }];
        kids.push({ kind: "button",
          id: "gesture:toggle",
          label: settings.enabled
            ? "Disable gestures" : "Enable gestures",
          icon: "check", ghost: true,
          tooltip: "Tap, swipe, pinch and rotate" });
        history.slice(-5).forEach(function (h, i) {
          kids.push({ kind: "label",
            label: h.gesture + " at " + h.atMs,
            dim: true });
        });
        return { kind: "panel", id: "gesture-touch",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          settings: view().settings,
          counts: view().counts };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var v = validateSettings(snap.settings,
          null);
        if (!v.settings)
          return { ok: false, errors: v.errors };
        settings = v.settings;
        counts = Object.create(null);
        var dropped = 0;
        if (isObj(snap.counts))
          Object.keys(snap.counts)
            .slice(0, MAX_HISTORY)
            .forEach(function (k) {
              var n = num(snap.counts[k]);
              if (n === null || n < 0 ||
                  k.length > 32) { dropped++; return; }
              counts[k] = Math.floor(n);
            });
        // Live fingers never restore.
        contacts = Object.create(null);
        order = [];
        pair = null;
        lastTap = null;
        history = [];
        return { ok: true, dropped: dropped };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn !== "function")
          return function () {};
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
  }

  return { createGestureTouch: createGestureTouch,
    MAX_CONTACTS: MAX_CONTACTS,
    DEFAULTS: (function () {
      var s = {};
      Object.keys(DEFAULTS).forEach(function (k) {
        s[k] = DEFAULTS[k];
      });
      return s;
    })() };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GestureTouch;
if (typeof globalThis !== "undefined")
  globalThis.GestureTouch = GestureTouch;
