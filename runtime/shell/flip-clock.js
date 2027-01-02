// Digital flip clock UI element (Alpha 2026-12-23,
// reference photo 09:41:28): pure JS, ES5. Split-flap
// digit cards -- near-black rounded cards, bold white
// digits, a hairline split across the middle, colon
// dot pairs between HH MM SS. Decisions only: caller
// feeds epoch time + a monotonic nowMs, host paints
// view() cards (or geometry() rects) and runs its own
// frame loop. No clock read, no timers, no DOM.
//
// Rules:
//   - setTime(epochMs, tzOffsetMin, nowMs): each digit
//     that changed starts a flip at nowMs; unchanged
//     digits stay put (seconds flip alone most ticks).
//     First set never flips. A digit re-changed mid-flip
//     restarts from its newest previous value.
//   - view(nowMs): per card {unit, digit, previous,
//     flipping, progress 0..1, phase "top"|"bottom"|
//     "rest", flapScaleY, topDigit, bottomDigit}.
//     Classic split-flap: first half the old top folds
//     down (topDigit=previous, scaleY 1->0), second
//     half the new bottom unfolds (bottomDigit=digit,
//     scaleY 0->1); static halves already show the new
//     top / old bottom. Eased ease-in-out, rounded 6dp.
//   - Prefs: hour12 (AM/PM suffix in view, hour card
//     unpadded tens becomes blank), seconds on/off,
//     flipMs 0..2000 (default 600), reducedMotion
//     (flips land instantly), theme "reference"
//     (photo black/white) | "bright-cool" (dark card,
//     gradient-ready tokens + turquoise colon dots).
//   - geometry(width, height): card/colon rects in
//     paint order, splitY, radius, fontSize -- host
//     paints exactly what Alpha pointed at, any size.
//   - a11y: label "09:41:28", role "timer",
//     live "off" (a per-second live region is noise;
//     host may announce on demand). Validation never
//     throws; snapshot()/restore() cover prefs only.
var FlipClock = (function () {
  var THEMES = {
    "reference": { card: "#1a1a1a", cardEdge: "#000000",
      digit: "#ffffff", split: "#000000",
      colon: "#d8d8d8", suffix: "#d8d8d8" },
    "bright-cool": { card: "#101014",
      cardEdge: "#3c40c6", digit: "#f4f4f8",
      split: "#000000", colon: "#40e0d0",
      suffix: "#40e0d0" }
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
  // round6: rounds a number to six decimal places.
  function round6(v) {
    var r = Math.round(v * 1e6) / 1e6;
    return r === 0 ? 0 : r;
  }
  // pad2: zero-pads a number to two digits.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // easeInOut: eases the in out.
  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t
      : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  // createFlipClock: creates the flip clock model with validated state
  // and intents.
  function createFlipClock(opts) {
    opts = opts || {};
    var hour12 = !!opts.hour12;
    var showSeconds = opts.seconds !== false;
    var flipMs = clamp(Math.round(num(opts.flipMs, 600)),
      0, 2000);
    var reducedMotion = !!opts.reducedMotion;
    var theme = THEMES[opts.theme] ? opts.theme
      : "reference";
    var digits = null;    // ["0","9","4","1","2","8"]
    var previous = null;  // digit before current flip
    var flipStart = null; // per-card nowMs or null
    var suffix = "";      // "AM" | "PM" | ""
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, extra) {
      var ev = { type: type };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host */ }
      }
    }
    // units: returns the units.
    function units() {
      return showSeconds
        ? ["hour", "hour", "minute", "minute",
           "second", "second"]
        : ["hour", "hour", "minute", "minute"];
    }
    // label: labels.
    function label() {
      if (!digits) return "--:--" +
        (showSeconds ? ":--" : "");
      var s = digits[0] + digits[1] + ":" +
        digits[2] + digits[3];
      if (showSeconds) s += ":" + digits[4] + digits[5];
      return hour12 ? s.replace(/^ /, "") + " " + suffix
        : s;
    }

    var model = {
      // setTime: sets the time.
      setTime: function (epochMs, tzOffsetMin, nowMs) {
        var t = num(epochMs, NaN);
        if (!isFinite(t))
          return { ok: false, reason: "bad-time" };
        var now = num(nowMs, 0);
        var d = new Date(t + clamp(
          num(tzOffsetMin, 0), -840, 840) * 60000);
        var h = d.getUTCHours();
        suffix = hour12 ? (h < 12 ? "AM" : "PM") : "";
        if (hour12) h = h % 12 || 12;
        var hs = hour12 && h < 10 ? " " + h : pad2(h);
        // next: returns the next entry.
        var next = (hs + pad2(d.getUTCMinutes()) +
          pad2(d.getUTCSeconds())).split("");
        var changed = [];
        if (!digits) {
          digits = next; previous = next.slice();
          flipStart = [null, null, null, null, null, null];
        } else {
          for (var i = 0; i < 6; i++) {
            if (next[i] !== digits[i]) {
              previous[i] = digits[i];
              digits[i] = next[i];
              flipStart[i] = (reducedMotion || !flipMs)
                ? null : now;
              changed.push(i);
            }
          }
        }
        if (changed.length)
          emit("flip-clock-flip", { changed: changed,
            label: label() });
        return { ok: true, label: label(),
          changed: changed };
      },

      // view: builds the read-only view of the current state.
      // UI: flip clock surface descriptor/view.
      view: function (nowMs) {
        var now = num(nowMs, 0);
        var us = units();
        var cards = [];
        var anyFlipping = false;
        for (var i = 0; i < us.length; i++) {
          var digit = digits ? digits[i] : "-";
          var prev = previous ? previous[i] : digit;
          var start = flipStart ? flipStart[i] : null;
          var progress = 1;
          if (start !== null && flipMs > 0)
            progress = clamp((now - start) / flipMs, 0, 1);
          var flipping = start !== null && progress < 1;
          if (flipping) anyFlipping = true;
          var eased = easeInOut(progress);
          var phase = !flipping ? "rest"
            : (eased < 0.5 ? "top" : "bottom");
          cards.push({
            index: i, unit: us[i],
            digit: digit, previous: prev,
            blank: digit === " ",
            flipping: flipping,
            progress: round6(progress),
            phase: phase,
            // Folding flap height factor for the host:
            // top half shrinks 1->0, bottom grows 0->1.
            flapScaleY: round6(!flipping ? 1
              : phase === "top" ? 1 - eased * 2
              : (eased - 0.5) * 2),
            topDigit: phase === "top" ? prev : digit,
            bottomDigit: flipping && phase !== "bottom"
              ? prev : digit,
            staticTop: digit,
            staticBottom: flipping ? prev : digit
          });
        }
        return {
          label: label(), suffix: suffix,
          hour12: hour12, seconds: showSeconds,
          flipping: anyFlipping, cards: cards,
          colons: showSeconds ? [1, 3] : [1],
          theme: theme, colors: THEMES[theme],
          a11y: { role: "timer", label: label(),
            live: "off" }
        };
      },

      // Paint rects for a width x height box: 4 or 6
      // cards (aspect ~0.72 like the reference), colon
      // dot pairs centred in the gaps, splitY hairline.
      geometry: function (width, height) {
        var w = Math.max(0, num(width, 0));
        var h = Math.max(0, num(height, 0));
        var n = showSeconds ? 6 : 4;
        var gaps = n + 1;               // incl. edges
        var colonW = h * 0.22;
        var cardW = Math.min(h * 0.72,
          (w - colonW * (showSeconds ? 2 : 1)) /
            (n + 0.35));
        if (cardW < 0) cardW = 0;
        var gap = Math.max(2, cardW * 0.07);
        var total = cardW * n + gap * (n - 1) +
          colonW * (showSeconds ? 2 : 1);
        var x = Math.max(0, (w - total) / 2);
        var cards = [], colons = [];
        for (var i = 0; i < n; i++) {
          cards.push({ index: i, x: round6(x), y: 0,
            w: round6(cardW), h: round6(h),
            radius: round6(Math.min(10, h * 0.08)),
            splitY: round6(h / 2) });
          x += cardW;
          if (i === 1 || (showSeconds && i === 3)) {
            var cy = h / 2, off = h * 0.14;
            colons.push({ afterIndex: i,
              dots: [
                { cx: round6(x + colonW / 2),
                  cy: round6(cy - off),
                  r: round6(Math.max(1.5, h * 0.035)) },
                { cx: round6(x + colonW / 2),
                  cy: round6(cy + off),
                  r: round6(Math.max(1.5, h * 0.035)) }
              ] });
            x += colonW;
          } else if (i < n - 1) {
            x += gap;
          }
        }
        return { width: w, height: h, cards: cards,
          colons: colons,
          fontSize: round6(h * 0.72),
          totalWidth: round6(total) };
      },

      // setPrefs: sets the prefs.
      setPrefs: function (prefs) {
        prefs = prefs || {};
        if (prefs.hour12 !== undefined)
          hour12 = !!prefs.hour12;
        if (prefs.seconds !== undefined)
          showSeconds = !!prefs.seconds;
        if (prefs.flipMs !== undefined)
          flipMs = clamp(Math.round(
            num(prefs.flipMs, flipMs)), 0, 2000);
        if (prefs.reducedMotion !== undefined)
          reducedMotion = !!prefs.reducedMotion;
        if (prefs.theme !== undefined && THEMES[prefs.theme])
          theme = prefs.theme;
        if (reducedMotion && flipStart)
          flipStart = [null, null, null, null, null, null];
        return model.snapshot();
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { hour12: hour12, seconds: showSeconds,
          flipMs: flipMs, reducedMotion: reducedMotion,
          theme: theme };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        model.setPrefs(snap);
        return { ok: true, snapshot: model.snapshot() };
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

  return { createFlipClock: createFlipClock,
    THEMES: THEMES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FlipClock;
if (typeof globalThis !== "undefined")
  globalThis.FlipClock = FlipClock;
