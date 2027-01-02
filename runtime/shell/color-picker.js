// Color picker model (tok-ui 0.99.33): pure JS,
// ES5, require()s nothing. Deterministic colour
// maths only: hex/rgb/hsl/hsv parse + format,
// preview vs commit (cancel reverts), capped
// swatches (Bright & Cool defaults) and recents,
// WCAG contrast against a caller background,
// harmonies, and an eyedropper seam (request out,
// host reports the sampled colour back, asked
// once while pending). The host owns paint and
// any screen sampling. Preview, open state and a
// pending eyedropper never snapshot.
var ColorPicker = (function () {
  var FORMATS = ["hex", "rgb", "hsl", "hsv"];
  var MAX_SWATCHES = 64, MAX_RECENT = 24;
  var NAMED = {
    "black": "#000000", "white": "#FFFFFF",
    "red": "#FF0000", "green": "#008000",
    "blue": "#0000FF", "yellow": "#FFFF00",
    "orange": "#FFA500", "purple": "#800080",
    "pink": "#FFC0CB", "gray": "#808080",
    "grey": "#808080", "transparent": "#00000000",
    // Bright & Cool identity set.
    "violet": "#8F00FF", "indigo": "#4B0082",
    "turquoise": "#40E0D0",
    "vibrant-blue": "#0339F8",
    "vibrant-indigo": "#3C40C6",
    "muted-turquoise": "#2EB8A8",
    "deep-turquoise": "#0E7C72",
    "rocket-blue": "#3366FF"
  };
  var DEFAULT_SWATCHES = ["#8F00FF", "#4B0082",
    "#40E0D0", "#0339F8", "#3C40C6", "#2EB8A8",
    "#0E7C72", "#3366FF", "#101014", "#FFFFFF",
    "#FF3B30", "#FFCC00"];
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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // round2: rounds a number to two decimal places.
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  // channel: returns the channel.
  function channel(v) {
    var n = num(v);
    return n === null ? null
      : clamp(Math.round(n), 0, 255);
  }
  // make: builds.
  function make(r, g, b, a) {
    return { r: r, g: g, b: b,
      a: a === undefined ? 1 : round2(clamp(a, 0, 1)) };
  }
  // parseColor: parses the color.
  function parseColor(raw) {
    if (isObj(raw)) {
      var r = channel(raw.r), g = channel(raw.g),
        b = channel(raw.b);
      if (r === null || g === null || b === null)
        return null;
      var a = raw.a === undefined ? 1 : num(raw.a);
      if (a === null || a < 0 || a > 1) return null;
      return make(r, g, b, a);
    }
    if (typeof raw !== "string") return null;
    var s = raw.replace(/^\s+|\s+$/g, "")
      .toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NAMED, s))
      s = NAMED[s].toLowerCase();
    var m = /^#([0-9a-f]{3,8})$/.exec(s);
    if (m) {
      var h = m[1];
      if (h.length === 3 || h.length === 4) {
        return make(parseInt(h[0] + h[0], 16),
          parseInt(h[1] + h[1], 16),
          parseInt(h[2] + h[2], 16),
          h.length === 4
            ? parseInt(h[3] + h[3], 16) / 255 : 1);
      }
      if (h.length === 6 || h.length === 8) {
        return make(parseInt(h.slice(0, 2), 16),
          parseInt(h.slice(2, 4), 16),
          parseInt(h.slice(4, 6), 16),
          h.length === 8
            ? parseInt(h.slice(6, 8), 16) / 255 : 1);
      }
      return null;
    }
    m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/
      .exec(s);
    if (m) {
      if (+m[1] > 255 || +m[2] > 255 || +m[3] > 255)
        return null;
      return make(+m[1], +m[2], +m[3],
        m[4] === undefined ? 1 : +m[4]);
    }
    m = /^hsla?\(\s*(\d{1,3}(?:\.\d+)?)\s*,\s*(\d{1,3}(?:\.\d+)?)%\s*,\s*(\d{1,3}(?:\.\d+)?)%\s*(?:,\s*(0|1|0?\.\d+)\s*)?\)$/
      .exec(s);
    if (m) {
      if (+m[1] > 360 || +m[2] > 100 || +m[3] > 100)
        return null;
      return hslToRgb(+m[1] % 360, +m[2] / 100,
        +m[3] / 100, m[4] === undefined ? 1 : +m[4]);
    }
    return null;
  }
  // hueRgb: returns the hue rgb.
  function hueRgb(p, q, t) {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }
  // hslToRgb: returns the hsl to rgb.
  function hslToRgb(h, s, l, a) {
    var r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      var q = l < 0.5 ? l * (1 + s)
        : l + s - l * s;
      var p = 2 * l - q, hk = h / 360;
      r = hueRgb(p, q, hk + 1 / 3);
      g = hueRgb(p, q, hk);
      b = hueRgb(p, q, hk - 1 / 3);
    }
    return make(Math.round(r * 255),
      Math.round(g * 255), Math.round(b * 255), a);
  }
  // hsvToRgb: returns the hsv to rgb.
  function hsvToRgb(h, s, v, a) {
    var c = v * s, x = c * (1 -
      Math.abs((h / 60) % 2 - 1)), m = v - c;
    var rgb = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0]
      : h < 180 ? [0, c, x] : h < 240 ? [0, x, c]
      : h < 300 ? [x, 0, c] : [c, 0, x];
    return make(Math.round((rgb[0] + m) * 255),
      Math.round((rgb[1] + m) * 255),
      Math.round((rgb[2] + m) * 255), a);
  }
  // toHslHsv: returns the to hsl hsv.
  function toHslHsv(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255;
    var max = Math.max(r, g, b),
      min = Math.min(r, g, b), d = max - min;
    var h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    var l = (max + min) / 2;
    var s = d === 0 ? 0
      : d / (1 - Math.abs(2 * l - 1));
    return { h: Math.round(h),
      hslS: Math.round(s * 100),
      l: Math.round(l * 100),
      hsvS: max === 0 ? 0
        : Math.round(d / max * 100),
      v: Math.round(max * 100) };
  }
  // hex2: returns the hex2.
  function hex2(n) {
    var s = n.toString(16).toUpperCase();
    return s.length < 2 ? "0" + s : s;
  }
  // toHex: returns the to hex.
  function toHex(c) {
    var base = "#" + hex2(c.r) + hex2(c.g) +
      hex2(c.b);
    return c.a < 1
      ? base + hex2(Math.round(c.a * 255)) : base;
  }
  // format: formats a value for display.
  function format(c, fmt) {
    if (!c) return null;
    var x = toHslHsv(c);
    if (fmt === "rgb")
      return c.a < 1 ? "rgba(" + c.r + ", " + c.g +
        ", " + c.b + ", " + c.a + ")"
        : "rgb(" + c.r + ", " + c.g + ", " + c.b + ")";
    if (fmt === "hsl")
      return c.a < 1 ? "hsla(" + x.h + ", " + x.hslS +
        "%, " + x.l + "%, " + c.a + ")"
        : "hsl(" + x.h + ", " + x.hslS + "%, " +
          x.l + "%)";
    if (fmt === "hsv")
      return "hsv(" + x.h + ", " + x.hsvS + "%, " +
        x.v + "%)";
    return toHex(c);
  }
  // describe: describes.
  function describe(c, fmt) {
    if (!c) return null;
    var x = toHslHsv(c);
    return { r: c.r, g: c.g, b: c.b, a: c.a,
      hex: toHex(c), text: format(c, fmt),
      hsl: { h: x.h, s: x.hslS, l: x.l },
      hsv: { h: x.h, s: x.hsvS, v: x.v } };
  }
  // luminance: returns the luminance.
  function luminance(c) {
    // f: returns the f.
    function f(v) {
      v = v / 255;
      return v <= 0.03928 ? v / 12.92
        : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) +
      0.0722 * f(c.b);
  }
  // contrast: returns the contrast.
  function contrast(a, b) {
    var la = luminance(a), lb = luminance(b);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return round2((hi + 0.05) / (lo + 0.05));
  }

  // createColorPicker: creates the color picker model with validated
  // state and intents.
  function createColorPicker(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var formatName = FORMATS.indexOf(opts.format) >= 0
      ? opts.format : "hex";
    var allowAlpha = opts.allowAlpha !== false;
    var committed = parseColor(opts.value ||
      opts.color || "#3C40C6") ||
      parseColor("#3C40C6");
    if (!allowAlpha) committed.a = 1;
    var preview = null;
    var background = parseColor(opts.background) ||
      parseColor("#101014");
    var swatches = [];
    var recent = [];
    var open = false, eyedropperPending = false;
    var stats = { changes: 0, commits: 0,
      invalid: 0, eyedrops: 0 };
    var listeners = [];

    // addTo: adds the to.
    function addTo(list, hex, cap) {
      var at = list.indexOf(hex);
      if (at >= 0) list.splice(at, 1);
      list.unshift(hex);
      if (list.length > cap) list.length = cap;
    }
    (Array.isArray(opts.swatches) ? opts.swatches
      : DEFAULT_SWATCHES).slice(0, MAX_SWATCHES)
      .forEach(function (s) {
        var c = parseColor(s);
        if (c && swatches.indexOf(toHex(c)) < 0)
          swatches.push(toHex(c));
      });
    (Array.isArray(opts.recent) ? opts.recent : [])
      .slice(0, MAX_RECENT).forEach(function (s) {
        var c = parseColor(s);
        if (c && recent.indexOf(toHex(c)) < 0)
          recent.push(toHex(c));
      });

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "color-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // changeIntent: builds the change intent for the host.
    function changeIntent(phase, nowMs) {
      stats.changes++;
      var c = preview || committed;
      return { type: "color-change", phase: phase,
        color: describe(c, formatName),
        hex: toHex(c), format: formatName,
        atMs: num(nowMs) };
    }
    // accept: accepts.
    function accept(c, raw) {
      if (!c) return invalid("bad-color",
        raw.color || raw.value || raw.hex, raw.nowMs);
      if (!allowAlpha && c.a < 1)
        return invalid("alpha-not-allowed",
          raw.color, raw.nowMs);
      preview = c;
      if (raw.preview) {
        return { ok: true,
          color: describe(preview, formatName),
          intents: [changeIntent("preview",
            raw.nowMs)] };
      }
      return commit(raw);
    }
    // setColor: sets the color.
    function setColor(raw) {
      raw = isObj(raw) ? raw : {};
      return accept(parseColor(raw.color !== undefined
        ? raw.color : raw.value !== undefined
        ? raw.value : raw.hex), raw);
    }
    // commit: commits.
    function commit(raw) {
      raw = isObj(raw) ? raw : {};
      if (preview) committed = preview;
      preview = null;
      stats.commits++;
      addTo(recent, toHex(committed), MAX_RECENT);
      return { ok: true,
        color: describe(committed, formatName),
        intents: [changeIntent("commit", raw.nowMs)] };
    }
    // cancel: cancels.
    function cancel(raw) {
      raw = isObj(raw) ? raw : {};
      preview = null;
      return { ok: true,
        color: describe(committed, formatName),
        intents: [changeIntent("cancel", raw.nowMs)] };
    }
    // setChannel: sets the channel.
    function setChannel(raw) {
      raw = isObj(raw) ? raw : {};
      var v = num(raw.value);
      if (v === null)
        return invalid("bad-channel", null, raw.nowMs);
      var cur = preview || committed;
      var x = toHslHsv(cur), c = null;
      if (raw.channel === "r" || raw.channel === "g" ||
          raw.channel === "b") {
        c = make(cur.r, cur.g, cur.b, cur.a);
        c[raw.channel] = clamp(Math.round(v), 0, 255);
      } else if (raw.channel === "a") {
        if (!allowAlpha)
          return invalid("alpha-not-allowed", null,
            raw.nowMs);
        c = make(cur.r, cur.g, cur.b,
          clamp(v, 0, 1));
      } else if (raw.channel === "h") {
        c = hslToRgb(((v % 360) + 360) % 360,
          x.hslS / 100, x.l / 100, cur.a);
      } else if (raw.channel === "s") {
        c = hslToRgb(x.h, clamp(v, 0, 100) / 100,
          x.l / 100, cur.a);
      } else if (raw.channel === "l") {
        c = hslToRgb(x.h, x.hslS / 100,
          clamp(v, 0, 100) / 100, cur.a);
      } else if (raw.channel === "v") {
        c = hsvToRgb(x.h, x.hsvS / 100,
          clamp(v, 0, 100) / 100, cur.a);
      } else {
        return invalid("bad-channel", null, raw.nowMs);
      }
      preview = c;
      return raw.preview === false ? commit(raw)
        : { ok: true,
            color: describe(preview, formatName),
            intents: [changeIntent("preview",
              raw.nowMs)] };
    }
    // pickSwatch: picks the swatch.
    function pickSwatch(raw) {
      raw = isObj(raw) ? raw : {};
      var hex = typeof raw.hex === "string" ? raw.hex
        : swatches[num(raw.index) === null ? -1
            : Math.floor(raw.index)];
      if (!hex || swatches.indexOf(
          toHex(parseColor(hex) || committed)) < 0 &&
          typeof raw.hex !== "string")
        return invalid("bad-swatch", raw.hex, raw.nowMs);
      return accept(parseColor(hex), raw);
    }
    // swatchOp: returns the swatch op.
    function swatchOp(raw) {
      raw = isObj(raw) ? raw : {};
      var c = parseColor(raw.hex || raw.color ||
        toHex(preview || committed));
      if (!c) return invalid("bad-color", raw.hex,
        raw.nowMs);
      var hex = toHex(c);
      if (raw.action === "remove") {
        var at = swatches.indexOf(hex);
        if (at < 0) return invalid("bad-swatch", hex,
          raw.nowMs);
        swatches.splice(at, 1);
      } else if (raw.action === "add" ||
          raw.action === undefined) {
        if (swatches.indexOf(hex) < 0 &&
            swatches.length >= MAX_SWATCHES)
          return invalid("swatches-full", hex,
            raw.nowMs);
        if (swatches.indexOf(hex) < 0)
          swatches.push(hex);
      } else {
        return invalid("bad-action", null, raw.nowMs);
      }
      return { ok: true, swatches: swatches.slice(),
        intents: [{ type: "color-swatch",
          action: raw.action || "add", hex: hex,
          count: swatches.length,
          atMs: num(raw.nowMs) }] };
    }
    // requestEyedropper: requests the eyedropper.
    function requestEyedropper(raw) {
      raw = isObj(raw) ? raw : {};
      if (eyedropperPending)
        return { ok: true, pending: true,
          intents: [] };
      eyedropperPending = true;
      return { ok: true, pending: true,
        intents: [{ type: "color-eyedropper",
          phase: "request", hex: null,
          atMs: num(raw.nowMs) }] };
    }
    // reportEyedropper: reports the eyedropper.
    function reportEyedropper(raw) {
      raw = isObj(raw) ? raw : {};
      if (!eyedropperPending)
        return invalid("eyedropper-not-pending",
          raw.hex, raw.nowMs);
      var c = parseColor(raw.color || raw.hex);
      if (!c) return invalid("bad-color", raw.hex,
        raw.nowMs);
      eyedropperPending = false;
      stats.eyedrops++;
      preview = c;
      return { ok: true,
        color: describe(preview, formatName),
        intents: [{ type: "color-eyedropper",
          phase: "report", hex: toHex(c),
          atMs: num(raw.nowMs) },
          changeIntent("preview", raw.nowMs)] };
    }
    // setFormat: sets the format.
    function setFormat(raw) {
      raw = isObj(raw) ? raw : {};
      if (FORMATS.indexOf(raw.format) < 0)
        return invalid("bad-format", raw.format,
          raw.nowMs);
      formatName = raw.format;
      return { ok: true, format: formatName,
        color: describe(preview || committed,
          formatName),
        intents: [changeIntent("format", raw.nowMs)] };
    }
    // setOpen: sets whether the surface is open.
    function setOpen(raw) {
      raw = isObj(raw) ? raw : {};
      open = raw.open === undefined ? !open
        : !!raw.open;
      return { ok: true, open: open,
        intents: [{ type: "color-open", open: open,
          atMs: num(raw.nowMs) }] };
    }
    // harmonies: returns the harmonies.
    function harmonies() {
      var c = preview || committed, x = toHslHsv(c);
      // at: returns the at.
      function at(deg) {
        return toHex(hslToRgb((x.h + deg) % 360,
          x.hslS / 100, x.l / 100, c.a));
      }
      return { complementary: at(180),
        analogous: [at(330), toHex(c), at(30)],
        triadic: [toHex(c), at(120), at(240)],
        splitComplementary: [toHex(c), at(150),
          at(210)] };
    }
    // view: builds the read-only view of the current state.
    // UI: color picker surface descriptor/view.
    function view() {
      var c = preview || committed;
      var ratio = contrast(c, background);
      return { format: formatName,
        allowAlpha: allowAlpha, open: open,
        color: describe(c, formatName),
        committed: describe(committed, formatName),
        previewing: !!preview,
        swatches: swatches.slice(),
        recent: recent.slice(),
        background: toHex(background),
        contrast: ratio,
        contrastGrades: { aa: ratio >= 4.5,
          aaLarge: ratio >= 3, aaa: ratio >= 7 },
        eyedropperPending: eyedropperPending,
        stats: { changes: stats.changes,
          commits: stats.commits,
          invalid: stats.invalid,
          eyedrops: stats.eyedrops } };
    }
    return {
      setColor: setColor, setChannel: setChannel,
      commit: commit, cancel: cancel,
      pickSwatch: pickSwatch, swatchOp: swatchOp,
      // addSwatch: adds the swatch.
      addSwatch: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "add"; return swatchOp(raw);
      },
      // removeSwatch: removes the swatch.
      removeSwatch: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "remove"; return swatchOp(raw);
      },
      requestEyedropper: requestEyedropper,
      reportEyedropper: reportEyedropper,
      setFormat: setFormat, setOpen: setOpen,
      harmonies: harmonies,
      // contrastWith: returns the contrast with.
      contrastWith: function (raw) {
        var c = parseColor(isObj(raw)
          ? raw.color || raw.hex : raw);
        return c ? contrast(preview || committed, c)
          : null;
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: color picker surface descriptor/view.
      descriptor: function () {
        var v = view();
        var kids = [{ kind: "label",
          label: v.color.text + " on " + v.background +
            " (" + v.contrast + ":1)" }];
        swatches.slice(0, 12).forEach(function (hex,
            i) {
          kids.push({ kind: "button",
            id: "color:swatch:" + i, label: hex,
            icon: "swatch", ghost: true });
        });
        kids.push({ kind: "button", id: "color:toggle",
          label: open ? "Close" : "Open",
          icon: "palette", ghost: true });
        return { kind: "panel", id: "color-picker",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, format: formatName,
          allowAlpha: allowAlpha,
          value: toHex(committed),
          background: toHex(background),
          swatches: swatches.slice(),
          recent: recent.slice(),
          // preview/open/eyedropper never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createColorPicker({
          format: snap.format,
          allowAlpha: snap.allowAlpha,
          value: snap.value,
          background: snap.background,
          swatches: snap.swatches,
          recent: snap.recent });
        var fs = fresh.snapshot();
        formatName = fs.format;
        allowAlpha = fs.allowAlpha;
        committed = parseColor(fs.value);
        background = parseColor(fs.background);
        swatches = fs.swatches;
        recent = fs.recent;
        preview = null; open = false;
        eyedropperPending = false;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          color: describe(committed, formatName) };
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
  return { createColorPicker: createColorPicker,
    FORMATS: FORMATS.slice(),
    DEFAULT_SWATCHES: DEFAULT_SWATCHES.slice(),
    // parseColor: parses the color.
    parseColor: function (raw) {
      var c = parseColor(raw);
      return c ? describe(c, "hex") : null;
    },
    // contrast: returns the contrast.
    contrast: function (a, b) {
      var ca = parseColor(a), cb = parseColor(b);
      return ca && cb ? contrast(ca, cb) : null;
    } };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ColorPicker;
if (typeof globalThis !== "undefined")
  globalThis.ColorPicker = ColorPicker;
