// Pen / tablet model (tok-ui 0.99.22): pure JS,
// ES5, require()s nothing. Input-devices (R53)
// lists pens and drawing-paint owns brushes, but
// the tablet seam itself -- device area mapped to
// a display, pressure curve, tilt, eraser end,
// barrel buttons, strokes as data, palm rejection
// while the pen is near -- had no model. The host
// reports tablets and feeds pen samples
// ({phase:"proximity-in"|"proximity-out"|"down"|
// "move"|"up"|"cancel"|"button", ...}); this model
// validates and clamps them, maps points, shapes
// pressure and returns pen-* intents. It reads no
// hardware and stores no stroke in a snapshot:
// finished strokes go to the host in the intent,
// only counts/bounds survive here. Caller clock,
// validation never throws, caps explicit, secret-
// shaped fields refused.
var PenTablet = (function () {
  var MAX_TABLETS = 8;
  var MAX_STROKE_POINTS = 4096;
  var MAX_BUTTONS = 8;
  var TOOLS = ["tip", "eraser"];
  var CURVES = ["linear", "soft", "firm"];
  var MODES = ["absolute", "relative"];
  var ROTATIONS = [0, 90, 180, 270];
  var BUTTON_ACTIONS = ["none", "right-click",
    "middle-click", "eraser-toggle", "undo",
    "redo", "pan", "eyedropper", "custom"];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // round2: rounds a number to two decimal places.
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  // round4: rounds a number to four decimal places.
  function round4(v) {
    return Math.round(v * 10000) / 10000;
  }
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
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
  // cleanRect: returns the clean rect.
  function cleanRect(raw) {
    if (!isObj(raw)) return null;
    var x = num(raw.x), y = num(raw.y);
    var w = num(raw.w), h = num(raw.h);
    if (x === null || y === null || w === null ||
        h === null || w <= 0 || h <= 0 ||
        w > 100000 || h > 100000) return null;
    return { x: x, y: y, w: w, h: h };
  }

  // createPenTablet: creates the pen tablet model with validated state
  // and intents.
  function createPenTablet(opts) {
    opts = isObj(opts) ? opts : {};
    var tablets = Object.create(null);
    var order = [];
    var pen = null;    // live sample state
    var stroke = null; // in-progress stroke
    var stats = { strokes: 0, cancelled: 0,
      points: 0, droppedPoints: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneTablet: returns the clone tablet.
    function cloneTablet(t) {
      return { id: t.id, name: t.name,
        area: { x: t.area.x, y: t.area.y,
          w: t.area.w, h: t.area.h },
        display: { x: t.display.x, y: t.display.y,
          w: t.display.w, h: t.display.h },
        pressureLevels: t.pressureLevels,
        tilt: t.tilt, eraser: t.eraser,
        buttons: t.buttons,
        enabled: t.enabled, leftHanded: t.leftHanded,
        mode: t.mode, rotation: t.rotation,
        curve: t.curve,
        buttonActions: t.buttonActions.slice(),
        connected: t.connected };
    }
    // normalizeTablet: normalizes the tablet.
    function normalizeTablet(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      var area = cleanRect(raw.area) ||
        { x: 0, y: 0, w: 1000, h: 625 };
      var display = cleanRect(raw.display) ||
        { x: 0, y: 0, w: 1920, h: 1080 };
      if (!id) return null;
      var buttons = num(raw.buttons);
      var actions = [];
      if (Array.isArray(raw.buttonActions))
        raw.buttonActions.slice(0, MAX_BUTTONS)
          .forEach(function (a) {
            actions.push(BUTTON_ACTIONS.indexOf(a) >= 0
              ? a : "none");
          });
      return { id: id,
        name: text(raw.name, 96) || id,
        area: area, display: display,
        pressureLevels: clamp(
          Math.floor(num(raw.pressureLevels) || 4096),
          1, 65536),
        tilt: raw.tilt !== false,
        eraser: raw.eraser !== false,
        buttons: clamp(Math.floor(buttons || 0),
          0, MAX_BUTTONS),
        enabled: raw.enabled !== false,
        leftHanded: !!raw.leftHanded,
        mode: MODES.indexOf(raw.mode) >= 0
          ? raw.mode : "absolute",
        rotation: ROTATIONS.indexOf(raw.rotation) >= 0
          ? raw.rotation : 0,
        curve: CURVES.indexOf(raw.curve) >= 0
          ? raw.curve : "linear",
        buttonActions: actions,
        connected: raw.connected !== false };
    }

    // registerTablet: registers the tablet.
    function registerTablet(raw) {
      var t = normalizeTablet(raw);
      if (!t) return { ok: false, error: "bad-tablet" };
      if (tablets[t.id])
        return { ok: false, error: "duplicate-id",
          id: t.id };
      if (order.length >= MAX_TABLETS)
        return { ok: false, error: "too-many-tablets",
          cap: MAX_TABLETS };
      tablets[t.id] = t;
      order.push(t.id);
      emit({ event: "tablet-registered", id: t.id });
      return { ok: true, tablet: cloneTablet(t) };
    }
    // removeTablet: removes the tablet.
    function removeTablet(id) {
      if (!tablets[id])
        return { ok: false, error: "unknown-tablet" };
      delete tablets[id];
      order = order.filter(function (o) {
        return o !== id;
      });
      if (pen && pen.tabletId === id) pen = null;
      if (stroke && stroke.tabletId === id)
        stroke = null;
      return { ok: true, id: id };
    }
    // Settings the host must apply come back as a
    // pen-configure intent; the model keeps the
    // stated values either way.
    function configure(id, raw) {
      var t = tablets[id];
      if (!t)
        return { ok: false, error: "unknown-tablet" };
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-config" };
      var errors = [];
      var next = cloneTablet(t);
      ["enabled", "leftHanded"].forEach(function (k) {
        if (raw[k] !== undefined) {
          if (typeof raw[k] === "boolean")
            next[k] = raw[k];
          else errors.push("bad-" + k);
        }
      });
      if (raw.mode !== undefined) {
        if (MODES.indexOf(raw.mode) >= 0)
          next.mode = raw.mode;
        else errors.push("bad-mode");
      }
      if (raw.rotation !== undefined) {
        if (ROTATIONS.indexOf(raw.rotation) >= 0)
          next.rotation = raw.rotation;
        else errors.push("bad-rotation");
      }
      if (raw.curve !== undefined) {
        if (CURVES.indexOf(raw.curve) >= 0)
          next.curve = raw.curve;
        else errors.push("bad-curve");
      }
      ["area", "display"].forEach(function (k) {
        if (raw[k] !== undefined) {
          var r = cleanRect(raw[k]);
          if (r) next[k] = r;
          else errors.push("bad-" + k);
        }
      });
      if (raw.buttonActions !== undefined) {
        if (!Array.isArray(raw.buttonActions) ||
            raw.buttonActions.length > MAX_BUTTONS ||
            raw.buttonActions.some(function (a) {
              return BUTTON_ACTIONS.indexOf(a) < 0;
            }))
          errors.push("bad-button-actions");
        else next.buttonActions =
          raw.buttonActions.slice();
      }
      Object.keys(raw).forEach(function (k) {
        if (["enabled", "leftHanded", "mode",
            "rotation", "curve", "area", "display",
            "buttonActions"].indexOf(k) < 0)
          errors.push("unknown-setting:" + k);
      });
      if (errors.length)
        return { ok: false, errors: errors };
      tablets[id] = next;
      emit({ event: "tablet-configured", id: id });
      return { ok: true, tablet: cloneTablet(next),
        intent: { type: "pen-configure",
          tabletId: id, mode: next.mode,
          rotation: next.rotation, curve: next.curve,
          leftHanded: next.leftHanded,
          enabled: next.enabled,
          area: next.area, display: next.display,
          buttonActions: next.buttonActions.slice() } };
    }

    // applyPressure: applies the pressure.
    function applyPressure(tablet, rawPressure) {
      var p = clamp(num(rawPressure) || 0, 0, 1);
      // Quantise to the hardware's stated levels
      // first, then shape: the curve never invents
      // resolution the pen did not report.
      var levels = tablet ? tablet.pressureLevels : 1;
      if (levels > 1)
        p = Math.round(p * (levels - 1)) /
          (levels - 1);
      var curve = tablet ? tablet.curve : "linear";
      if (curve === "soft") p = Math.sqrt(p);
      else if (curve === "firm") p = p * p;
      return round4(clamp(p, 0, 1));
    }
    // Tablet-area point -> display point, rotation
    // applied in normalised space, left-handed
    // mirrors the area before mapping.
    function mapPoint(id, rawX, rawY) {
      var t = tablets[id];
      var x = num(rawX), y = num(rawY);
      if (!t || x === null || y === null)
        return { ok: false, error: "bad-point" };
      var u = clamp((x - t.area.x) / t.area.w, 0, 1);
      var v = clamp((y - t.area.y) / t.area.h, 0, 1);
      if (t.leftHanded) { u = 1 - u; v = 1 - v; }
      var ru = u, rv = v;
      if (t.rotation === 90) { ru = 1 - v; rv = u; }
      else if (t.rotation === 180) {
        ru = 1 - u; rv = 1 - v;
      } else if (t.rotation === 270) {
        ru = v; rv = 1 - u;
      }
      return { ok: true,
        x: round2(t.display.x + ru * t.display.w),
        y: round2(t.display.y + rv * t.display.h),
        u: round4(ru), v: round4(rv) };
    }

    // samplePoint: samples the point.
    function samplePoint(t, raw) {
      var mapped = mapPoint(t.id, raw.x, raw.y);
      if (!mapped.ok) return null;
      var tool = TOOLS.indexOf(raw.tool) >= 0
        ? raw.tool : "tip";
      if (tool === "eraser" && !t.eraser)
        tool = "tip";
      return { x: mapped.x, y: mapped.y,
        pressure: applyPressure(t, raw.pressure),
        tiltX: t.tilt
          ? clamp(num(raw.tiltX) || 0, -90, 90) : 0,
        tiltY: t.tilt
          ? clamp(num(raw.tiltY) || 0, -90, 90) : 0,
        tool: tool };
    }

    // feed: returns the feed.
    function feed(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-event",
          intents: [] };
      var t = tablets[text(raw.tabletId, 64)];
      if (!t)
        return { ok: false, error: "unknown-tablet",
          intents: [] };
      if (!t.enabled || !t.connected)
        return { ok: true, ignored: t.enabled
          ? "disconnected" : "disabled", intents: [] };
      var phase = raw.phase;
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      var intents = [];

      if (phase === "proximity-in" ||
          phase === "proximity-out") {
        var inside = phase === "proximity-in";
        pen = inside
          ? { tabletId: t.id, tool:
              TOOLS.indexOf(raw.tool) >= 0 &&
              (raw.tool !== "eraser" || t.eraser)
              ? raw.tool : "tip", sinceMs: nowMs }
          : null;
        if (!inside && stroke &&
            stroke.tabletId === t.id) {
          stats.cancelled++;
          intents.push({ type: "pen-stroke-cancelled",
            tabletId: t.id, reason: "proximity-out",
            points: stroke.points.length,
            atMs: nowMs });
          stroke = null;
        }
        intents.push({ type: "pen-proximity",
          tabletId: t.id, inside: inside,
          tool: pen ? pen.tool : null, atMs: nowMs });
        emit({ event: "pen-proximity", inside: inside });
        return { ok: true, intents: intents };
      }
      if (phase === "button") {
        var rawIndex = num(raw.index);
        var index = rawIndex === null ? -1
          : Math.floor(rawIndex);
        if (index < 0 || index >= Math.max(t.buttons,
            t.buttonActions.length))
          return { ok: false, error: "bad-button",
            intents: [] };
        intents.push({ type: "pen-button",
          tabletId: t.id, index: index,
          pressed: !!raw.pressed,
          action: t.buttonActions[index] || "none",
          atMs: nowMs });
        return { ok: true, intents: intents };
      }
      if (["down", "move", "up", "cancel"]
          .indexOf(phase) < 0)
        return { ok: false, error: "bad-phase",
          intents: [] };
      var point = samplePoint(t, raw);
      if (!point)
        return { ok: false, error: "bad-point",
          intents: [] };
      if (!pen)
        pen = { tabletId: t.id, tool: point.tool,
          sinceMs: nowMs };
      pen.x = point.x; pen.y = point.y;
      pen.pressure = point.pressure;
      pen.tool = point.tool;

      if (phase === "down") {
        if (stroke)
          return { ok: false,
            error: "stroke-in-progress", intents: [] };
        stroke = { tabletId: t.id, tool: point.tool,
          startMs: nowMs, points: [point],
          dropped: 0 };
        return { ok: true, intents: intents,
          strokePoints: 1 };
      }
      if (phase === "move") {
        if (!stroke) {
          // Hover: reported, throttled by the host
          // feeding cadence, never stored.
          intents.push({ type: "pen-hover",
            tabletId: t.id, x: point.x, y: point.y,
            tool: point.tool, atMs: nowMs });
          return { ok: true, intents: intents };
        }
        if (stroke.points.length >=
            MAX_STROKE_POINTS) {
          stroke.dropped++;
          stats.droppedPoints++;
        } else stroke.points.push(point);
        return { ok: true, intents: intents,
          strokePoints: stroke.points.length,
          droppedPoints: stroke.dropped };
      }
      // up / cancel finish the stroke either way.
      if (!stroke)
        return { ok: false, error: "no-stroke",
          intents: [] };
      var done = stroke;
      stroke = null;
      if (phase === "cancel") {
        stats.cancelled++;
        intents.push({ type: "pen-stroke-cancelled",
          tabletId: t.id, reason: "host-cancel",
          points: done.points.length, atMs: nowMs });
        return { ok: true, intents: intents };
      }
      done.points.push(point);
      var minX = Infinity, minY = Infinity;
      var maxX = -Infinity, maxY = -Infinity;
      var pressureSum = 0, maxPressure = 0;
      var length = 0;
      done.points.forEach(function (p, i) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
        pressureSum += p.pressure;
        maxPressure = Math.max(maxPressure,
          p.pressure);
        if (i > 0) {
          var q = done.points[i - 1];
          var dx = p.x - q.x, dy = p.y - q.y;
          length += Math.sqrt(dx * dx + dy * dy);
        }
      });
      stats.strokes++;
      stats.points += done.points.length;
      intents.push({ type: "pen-stroke",
        tabletId: t.id, tool: done.tool,
        points: done.points,
        pointCount: done.points.length,
        droppedPoints: done.dropped,
        bounds: { x: round2(minX), y: round2(minY),
          w: round2(maxX - minX),
          h: round2(maxY - minY) },
        lengthPx: round2(length),
        durationMs: Math.max(0, nowMs - done.startMs),
        avgPressure: round4(
          pressureSum / done.points.length),
        maxPressure: maxPressure, atMs: nowMs });
      emit({ event: "pen-stroke",
        points: done.points.length });
      return { ok: true, intents: intents };
    }

    return {
      registerTablet: registerTablet,
      removeTablet: removeTablet,
      configure: configure,
      feed: feed,
      mapPoint: mapPoint,
      // applyPressure: applies the pressure.
      applyPressure: function (id, p) {
        return applyPressure(tablets[id], p);
      },
      // Palm rejection seam for gesture-touch: while
      // a pen is in proximity, touch is the palm.
      touchRejected: function () { return !!pen; },
      // view: builds the read-only view of the current state.
      // UI: pen tablet surface descriptor/view.
      view: function () {
        return { tablets: order.map(function (id) {
            return cloneTablet(tablets[id]);
          }),
          pen: pen ? { tabletId: pen.tabletId,
            tool: pen.tool, x: pen.x, y: pen.y,
            pressure: pen.pressure } : null,
          strokePoints: stroke
            ? stroke.points.length : 0,
          stats: { strokes: stats.strokes,
            cancelled: stats.cancelled,
            points: stats.points,
            droppedPoints: stats.droppedPoints } };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: pen tablet surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: order.length
            ? order.length + " tablet(s)" +
              (pen ? ", pen near" : "")
            : "No tablet",
          dim: !order.length }];
        order.forEach(function (id) {
          var t = tablets[id];
          kids.push({ kind: "button",
            id: "pen:" + id, label: t.name,
            icon: "image", ghost: !t.enabled,
            disabled: !t.connected,
            tooltip: t.mode + ", " + t.curve +
              " pressure, " + t.rotation + " deg" });
        });
        return { kind: "panel", id: "pen-tablet",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          tablets: order.map(function (id) {
            return cloneTablet(tablets[id]);
          }),
          stats: { strokes: stats.strokes,
            cancelled: stats.cancelled,
            points: stats.points,
            droppedPoints: stats.droppedPoints } };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.tablets))
          return { ok: false, error: "bad-snapshot" };
        var next = Object.create(null), nextOrder = [];
        var dropped = 0;
        snap.tablets.slice(0, MAX_TABLETS)
          .forEach(function (raw) {
            var t = normalizeTablet(raw);
            if (!t || next[t.id]) { dropped++; return; }
            // A restored tablet is not evidence the
            // hardware is plugged in now.
            t.connected = false;
            next[t.id] = t;
            nextOrder.push(t.id);
          });
        tablets = next;
        order = nextOrder;
        pen = null;
        stroke = null;
        if (isObj(snap.stats))
          ["strokes", "cancelled", "points",
            "droppedPoints"].forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          tablets: order.length };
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

  return { createPenTablet: createPenTablet,
    MAX_TABLETS: MAX_TABLETS,
    MAX_STROKE_POINTS: MAX_STROKE_POINTS,
    BUTTON_ACTIONS: BUTTON_ACTIONS.slice() };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PenTablet;
if (typeof globalThis !== "undefined")
  globalThis.PenTablet = PenTablet;
