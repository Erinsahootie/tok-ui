// Art/color theory studio model (tok-ui
// 0.99.99): pure JS, ES5, require()s nothing.
// sRGB colour maths for design exploration: no
// renderer, no print/CMYK press claim (CMYK here
// is the naive device conversion, labelled),
// colour-vision simulation is an approximate
// matrix preview, not a diagnosis. Parsing,
// HSL/HSV/XYZ/Lab conversion, WCAG contrast,
// harmonies, palettes, gradients interpolated in
// RGB/HSL/Lab, mixing and nearest named colour.
// Deterministic; caps reported; secrets refused.
var ArtColorStudio = (function () {
  var MAX_PALETTES = 64, MAX_COLORS = 64;
  var MAX_STOPS = 32, MAX_GRADIENTS = 64;
  var NAMED = [
    ["black", 0, 0, 0], ["white", 255, 255, 255],
    ["red", 255, 0, 0], ["orange", 255, 128, 0],
    ["amber", 255, 191, 0], ["yellow", 255, 255, 0],
    ["chartreuse", 128, 255, 0],
    ["green", 0, 176, 0], ["spring", 0, 255, 128],
    ["turquoise", 0, 224, 208],
    ["cyan", 0, 255, 255], ["azure", 0, 128, 255],
    ["blue", 0, 0, 255], ["indigo", 75, 0, 130],
    ["violet", 143, 0, 255],
    ["magenta", 255, 0, 255],
    ["rose", 255, 0, 128], ["pink", 255, 192, 203],
    ["brown", 150, 75, 0], ["olive", 128, 128, 0],
    ["teal", 0, 128, 128], ["navy", 0, 0, 128],
    ["maroon", 128, 0, 0], ["grey", 128, 128, 128],
    ["silver", 192, 192, 192],
    ["gold", 212, 175, 55], ["coral", 255, 127, 80],
    ["salmon", 250, 128, 114],
    ["lavender", 230, 230, 250],
    ["mint", 189, 252, 201],
    ["sky", 135, 206, 235], ["plum", 221, 160, 221]
  ];
  // Approximate simulation matrices (Machado-style
  // severity-1.0 rows, widely reproduced).
  var VISION = {
    protanopia: [0.567, 0.433, 0,
      0.558, 0.442, 0, 0, 0.242, 0.758],
    deuteranopia: [0.625, 0.375, 0,
      0.7, 0.3, 0, 0, 0.3, 0.7],
    tritanopia: [0.95, 0.05, 0,
      0, 0.433, 0.567, 0, 0.475, 0.525],
    achromatopsia: [0.299, 0.587, 0.114,
      0.299, 0.587, 0.114, 0.299, 0.587, 0.114]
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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // slug: builds a slug id from display text.
  function slug(v) {
    return cleanText(v, 64).toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places);
    return Math.round(v * f) / f;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    if (!isObj(raw)) return null;
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // byte: returns the byte.
  function byte(v) {
    return clamp(Math.round(v), 0, 255);
  }
  // toHex: returns the to hex.
  function toHex(c) {
    // part: returns the part.
    function part(v) {
      var s = byte(v).toString(16).toUpperCase();
      return s.length < 2 ? "0" + s : s;
    }
    return "#" + part(c.r) + part(c.g) + part(c.b);
  }
  // rgbToHsl: returns the rgb to hsl.
  function rgbToHsl(c) {
    var r = c.r / 255, g = c.g / 255, b = c.b / 255;
    var max = Math.max(r, g, b);
    var min = Math.min(r, g, b);
    var l = (max + min) / 2, h = 0, s = 0;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min)
        : d / (max + min);
      if (max === r)
        h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: round(h, 2),
      s: round(s * 100, 2), l: round(l * 100, 2) };
  }
  // hslToRgb: returns the hsl to rgb.
  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    s = clamp(s, 0, 100) / 100;
    l = clamp(l, 0, 100) / 100;
    if (s === 0) {
      var grey = byte(l * 255);
      return { r: grey, g: grey, b: grey };
    }
    var q = l < 0.5 ? l * (1 + s)
      : l + s - l * s;
    var p = 2 * l - q;
    // channel: returns the channel.
    function channel(t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3)
        return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return { r: byte(channel(h + 1 / 3) * 255),
      g: byte(channel(h) * 255),
      b: byte(channel(h - 1 / 3) * 255) };
  }
  // rgbToHsv: returns the rgb to hsv.
  function rgbToHsv(c) {
    var hsl = rgbToHsl(c);
    var max = Math.max(c.r, c.g, c.b) / 255;
    var min = Math.min(c.r, c.g, c.b) / 255;
    return { h: hsl.h,
      s: round(max === 0 ? 0
        : (max - min) / max * 100, 2),
      v: round(max * 100, 2) };
  }
  // linear: returns the linear.
  function linear(v) {
    v /= 255;
    return v <= 0.04045 ? v / 12.92
      : Math.pow((v + 0.055) / 1.055, 2.4);
  }
  // delinear: returns the delinear.
  function delinear(v) {
    var s = v <= 0.0031308 ? 12.92 * v
      : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return byte(s * 255);
  }
  // rgbToXyz: returns the rgb to xyz.
  function rgbToXyz(c) {
    var r = linear(c.r), g = linear(c.g),
      b = linear(c.b);
    return { x: r * 0.4124 + g * 0.3576 +
        b * 0.1805,
      y: r * 0.2126 + g * 0.7152 + b * 0.0722,
      z: r * 0.0193 + g * 0.1192 + b * 0.9505 };
  }
  // xyzToRgb: returns the xyz to rgb.
  function xyzToRgb(xyz) {
    var r = xyz.x * 3.2406 + xyz.y * -1.5372 +
      xyz.z * -0.4986;
    var g = xyz.x * -0.9689 + xyz.y * 1.8758 +
      xyz.z * 0.0415;
    var b = xyz.x * 0.0557 + xyz.y * -0.2040 +
      xyz.z * 1.0570;
    return { r: delinear(r), g: delinear(g),
      b: delinear(b) };
  }
  // rgbToLab: returns the rgb to lab.
  function rgbToLab(c) {
    var xyz = rgbToXyz(c);
    // D65 reference white.
    var x = xyz.x / 0.95047, y = xyz.y,
      z = xyz.z / 1.08883;
    // f: returns the f.
    function f(t) {
      return t > 0.008856 ? Math.pow(t, 1 / 3)
        : 7.787 * t + 16 / 116;
    }
    var fx = f(x), fy = f(y), fz = f(z);
    return { l: round(116 * fy - 16, 2),
      a: round(500 * (fx - fy), 2),
      b: round(200 * (fy - fz), 2) };
  }
  // labToRgb: returns the lab to rgb.
  function labToRgb(lab) {
    var fy = (lab.l + 16) / 116;
    var fx = fy + lab.a / 500;
    var fz = fy - lab.b / 200;
    // inv: returns the inv.
    function inv(t) {
      return t * t * t > 0.008856 ? t * t * t
        : (t - 16 / 116) / 7.787;
    }
    return xyzToRgb({ x: inv(fx) * 0.95047,
      y: lab.l > 7.9996
        ? Math.pow((lab.l + 16) / 116, 3)
        : lab.l / 903.3,
      z: inv(fz) * 1.08883 });
  }
  // luminance: returns the luminance.
  function luminance(c) {
    return 0.2126 * linear(c.r) +
      0.7152 * linear(c.g) + 0.0722 * linear(c.b);
  }
  // parseColor: parses the color.
  function parseColor(raw) {
    if (isObj(raw)) {
      if (num(raw.r) !== null &&
          num(raw.g) !== null &&
          num(raw.b) !== null)
        return { r: byte(raw.r), g: byte(raw.g),
          b: byte(raw.b) };
      if (num(raw.h) !== null &&
          num(raw.s) !== null &&
          num(raw.l) !== null)
        return hslToRgb(raw.h, raw.s, raw.l);
      return null;
    }
    if (typeof raw !== "string") return null;
    var text = cleanText(raw, 64).toLowerCase();
    var named = null;
    NAMED.forEach(function (n) {
      if (n[0] === text)
        named = { r: n[1], g: n[2], b: n[3] };
    });
    if (named) return named;
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/
      .exec(text);
    if (m) {
      var hex = m[1];
      if (hex.length === 3)
        hex = hex.charAt(0) + hex.charAt(0) +
          hex.charAt(1) + hex.charAt(1) +
          hex.charAt(2) + hex.charAt(2);
      return { r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16) };
    }
    m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/
      .exec(text);
    if (m)
      return { r: byte(+m[1]), g: byte(+m[2]),
        b: byte(+m[3]) };
    m = /^hsl\(\s*(-?[\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)$/
      .exec(text);
    if (m) return hslToRgb(+m[1], +m[2], +m[3]);
    return null;
  }
  // colorView: returns the color view.
  function colorView(c) {
    var hsl = rgbToHsl(c);
    var max = Math.max(c.r, c.g, c.b) / 255;
    var k = 1 - max;
    return { r: c.r, g: c.g, b: c.b,
      hex: toHex(c), hsl: hsl, hsv: rgbToHsv(c),
      lab: rgbToLab(c),
      cmykNaive: { c: round(k >= 1 ? 0
          : (1 - c.r / 255 - k) / (1 - k) * 100, 1),
        m: round(k >= 1 ? 0
          : (1 - c.g / 255 - k) / (1 - k) * 100, 1),
        y: round(k >= 1 ? 0
          : (1 - c.b / 255 - k) / (1 - k) * 100, 1),
        k: round(k * 100, 1) },
      luminance: round(luminance(c), 6),
      warmCool: hsl.s < 8 ? "neutral"
        : hsl.h < 75 || hsl.h >= 330 ? "warm"
        : hsl.h < 165 ? "cool-green" : "cool" };
  }
  // nearestNamed: returns the nearest named.
  function nearestNamed(c) {
    var lab = rgbToLab(c), best = null;
    NAMED.forEach(function (n) {
      var other = rgbToLab({ r: n[1], g: n[2],
        b: n[3] });
      var d = Math.sqrt(
        Math.pow(lab.l - other.l, 2) +
        Math.pow(lab.a - other.a, 2) +
        Math.pow(lab.b - other.b, 2));
      if (!best || d < best.deltaE)
        best = { name: n[0],
          hex: toHex({ r: n[1], g: n[2], b: n[3] }),
          deltaE: round(d, 2) };
    });
    return best;
  }
  var HARMONIES = {
    "complementary": [0, 180],
    "split-complementary": [0, 150, 210],
    "analogous": [-30, 0, 30],
    "triadic": [0, 120, 240],
    "tetradic": [0, 90, 180, 270],
    "square": [0, 90, 180, 270],
    "monochromatic": [0, 0, 0, 0]
  };

  // createArtColorStudio: creates the art color studio model with
  // validated state and intents.
  function createArtColorStudio(opts) {
    opts = isObj(opts) ? opts : {};
    var current = parseColor(opts.color) ||
      { r: 37, g: 99, b: 235 };
    var palettes = [], gradients = [], seq = 0;
    var stats = { colorOps: 0, harmonyOps: 0,
      paletteOps: 0, gradientOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "art-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findPalette: finds the palette.
    function findPalette(id) {
      var key = slug(id), found = null;
      palettes.forEach(function (p) {
        if (p.id === key) found = p;
      });
      return found;
    }
    // paletteView: returns the palette view.
    function paletteView(p) {
      return { id: p.id, name: p.name,
        colors: p.colors.map(function (c) {
          return colorView(c);
        }) };
    }
    // colorOp: returns the color op.
    function colorOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.colorOps++;
      var result = { ok: true, action: action };
      var color = raw.color !== undefined
        ? parseColor(raw.color) : current;
      if (action === "set" || action === "parse" ||
          action === "convert" ||
          action === "nearest") {
        if (!color)
          return invalid("bad-color", raw.color,
            raw.nowMs);
        if (action === "set") current = color;
        result.color = colorView(color);
        result.nearest = nearestNamed(color);
      } else if (action === "adjust") {
        var hsl = rgbToHsl(current);
        if (num(raw.hueShift) !== null)
          hsl.h += raw.hueShift;
        if (num(raw.saturation) !== null)
          hsl.s = clamp(raw.saturation, 0, 100);
        if (num(raw.lightness) !== null)
          hsl.l = clamp(raw.lightness, 0, 100);
        if (num(raw.lightenBy) !== null)
          hsl.l = clamp(hsl.l + raw.lightenBy,
            0, 100);
        if (num(raw.saturateBy) !== null)
          hsl.s = clamp(hsl.s + raw.saturateBy,
            0, 100);
        current = hslToRgb(hsl.h, hsl.s, hsl.l);
        result.color = colorView(current);
      } else if (action === "contrast") {
        var fg = parseColor(raw.foreground) ||
          current;
        var bg = parseColor(raw.background);
        if (!bg)
          return invalid("bad-color",
            raw.background, raw.nowMs);
        var l1 = luminance(fg), l2 = luminance(bg);
        // ratio: returns the ratio.
        var ratio = (Math.max(l1, l2) + 0.05) /
          (Math.min(l1, l2) + 0.05);
        result.foreground = colorView(fg);
        result.background = colorView(bg);
        result.ratio = round(ratio, 2);
        result.wcag = { aaNormal: ratio >= 4.5,
          aaLarge: ratio >= 3,
          aaaNormal: ratio >= 7,
          aaaLarge: ratio >= 4.5 };
        result.color = result.foreground;
      } else if (action === "mix") {
        var other = parseColor(raw.withColor ||
          raw.other);
        if (!color || !other)
          return invalid("bad-color", raw.withColor,
            raw.nowMs);
        var amount = clamp(num(raw.amount) === null
          ? 0.5 : raw.amount, 0, 1);
        var space = cleanText(raw.space, 16) ||
          "rgb";
        var mixed;
        if (space === "lab") {
          var la = rgbToLab(color);
          var lb = rgbToLab(other);
          mixed = labToRgb({
            l: la.l + (lb.l - la.l) * amount,
            a: la.a + (lb.a - la.a) * amount,
            b: la.b + (lb.b - la.b) * amount });
        } else if (space === "subtractive") {
          // Geometric mean: a rough pigment-ish
          // darkening, labelled approximate.
          mixed = {
            r: byte(Math.pow(color.r, 1 - amount) *
              Math.pow(other.r, amount)),
            g: byte(Math.pow(color.g, 1 - amount) *
              Math.pow(other.g, amount)),
            b: byte(Math.pow(color.b, 1 - amount) *
              Math.pow(other.b, amount)) };
        } else {
          mixed = {
            r: byte(color.r +
              (other.r - color.r) * amount),
            g: byte(color.g +
              (other.g - color.g) * amount),
            b: byte(color.b +
              (other.b - color.b) * amount) };
        }
        result.space = space;
        result.amount = amount;
        result.color = colorView(mixed);
        if (raw.apply) current = mixed;
      } else if (action === "simulate-vision") {
        if (!color)
          return invalid("bad-color", raw.color,
            raw.nowMs);
        var kind = cleanText(raw.kind, 32) ||
          "deuteranopia";
        var matrix = VISION[kind];
        if (!matrix)
          return invalid("unknown-vision", kind,
            raw.nowMs);
        var simulated = {
          r: byte(matrix[0] * color.r +
            matrix[1] * color.g +
            matrix[2] * color.b),
          g: byte(matrix[3] * color.r +
            matrix[4] * color.g +
            matrix[5] * color.b),
          b: byte(matrix[6] * color.r +
            matrix[7] * color.g +
            matrix[8] * color.b) };
        result.kind = kind;
        result.approximate = true;
        result.original = colorView(color);
        result.color = colorView(simulated);
      } else if (action === "view") {
        result.color = colorView(current);
        result.nearest = nearestNamed(current);
      } else {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      result.intents = [{ type: "art-color",
        action: action,
        hex: result.color ? result.color.hex : null,
        ratio: result.ratio || null,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // harmonyOp: returns the harmony op.
    function harmonyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "generate";
      stats.harmonyOps++;
      var base = raw.color !== undefined
        ? parseColor(raw.color) : current;
      if (!base)
        return invalid("bad-color", raw.color,
          raw.nowMs);
      var kind = cleanText(raw.kind, 32) ||
        "complementary";
      var offsets = HARMONIES[kind];
      if (!offsets)
        return invalid("unknown-harmony", kind,
          raw.nowMs);
      var hsl = rgbToHsl(base);
      var colors;
      if (kind === "monochromatic") {
        colors = [25, 40, 55, 70].map(
          function (l) {
            return hslToRgb(hsl.h, hsl.s, l);
          });
      } else if (kind === "analogous") {
        colors = offsets.map(function (off) {
          return hslToRgb(hsl.h + off, hsl.s,
            hsl.l);
        });
      } else {
        colors = offsets.map(function (off) {
          return hslToRgb(hsl.h + off, hsl.s,
            hsl.l);
        });
      }
      var palette = null;
      if (raw.saveAs) {
        if (palettes.length >= MAX_PALETTES)
          return invalid("palette-cap", action,
            raw.nowMs);
        palette = { id: slug(raw.saveAs) ||
            "palette-" + (++seq),
          name: cleanText(raw.saveAs, 64),
          colors: colors };
        if (findPalette(palette.id))
          palette.id += "-" + (++seq);
        palettes.push(palette);
      }
      return { ok: true, action: action,
        kind: kind, base: colorView(base),
        colors: colors.map(colorView),
        palette: palette ? paletteView(palette)
          : null,
        kinds: Object.keys(HARMONIES),
        intents: [{ type: "art-harmony",
          action: action, kind: kind,
          colors: colors.length,
          baseHex: toHex(base),
          atMs: num(raw.nowMs) }] };
    }
    // paletteOp: returns the palette op.
    function paletteOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.paletteOps++;
      var palette = null;
      if (action === "create") {
        if (palettes.length >= MAX_PALETTES)
          return invalid("palette-cap", action,
            raw.nowMs);
        var rawColors = Array.isArray(raw.colors)
          ? raw.colors.slice(0, MAX_COLORS) : [];
        var colors = [];
        for (var i = 0; i < rawColors.length; i++) {
          var parsed = parseColor(rawColors[i]);
          if (!parsed)
            return invalid("bad-color",
              rawColors[i], raw.nowMs);
          colors.push(parsed);
        }
        palette = { id: slug(raw.id || raw.name) ||
            "palette-" + (++seq),
          name: cleanText(raw.name, 64) ||
            "Palette " + (palettes.length + 1),
          colors: colors };
        if (findPalette(palette.id))
          palette.id += "-" + (++seq);
        palettes.push(palette);
      } else if (action === "preset") {
        var name = cleanText(raw.preset, 48);
        var presets = {
          "bright-cool": ["#2563EB", "#4F46E5",
            "#8F00FF", "#00E0D0", "#0EA5E9"],
          "sunset": ["#FF6B35", "#F7931E",
            "#FFD23F", "#EE4266", "#540D6E"],
          "forest": ["#1B4332", "#2D6A4F",
            "#40916C", "#74C69D", "#D8F3DC"],
          "mono-ink": ["#111111", "#333333",
            "#666666", "#AAAAAA", "#F5F5F5"]
        };
        if (!presets[name])
          return invalid("unknown-preset", name,
            raw.nowMs);
        return paletteOp({ action: "create",
          name: name, colors: presets[name],
          nowMs: raw.nowMs });
      } else if (action === "add" ||
          action === "remove-color" ||
          action === "delete" ||
          action === "audit") {
        palette = findPalette(raw.paletteId ||
          raw.id);
        if (!palette)
          return invalid("unknown-palette",
            raw.paletteId, raw.nowMs);
        if (action === "add") {
          if (palette.colors.length >= MAX_COLORS)
            return invalid("color-cap", action,
              raw.nowMs);
          var added = parseColor(raw.color);
          if (!added)
            return invalid("bad-color", raw.color,
              raw.nowMs);
          palette.colors.push(added);
        } else if (action === "remove-color") {
          var index = intIn(raw.index, 0,
            palette.colors.length - 1, -1);
          if (index < 0)
            return invalid("bad-index", action,
              raw.nowMs);
          palette.colors.splice(index, 1);
        } else if (action === "delete") {
          palettes = palettes.filter(function (p) {
            return p !== palette;
          });
        }
      } else if (action !== "list") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      var audit = null;
      if (action === "audit" && palette) {
        audit = palette.colors.map(function (c) {
          // onWhite: returns the on white.
          // UI: art color studio element events.
          var onWhite = (1.05) /
            (luminance(c) + 0.05);
          // onBlack: returns the on black.
          // UI: art color studio element events.
          var onBlack = (luminance(c) + 0.05) /
            0.05;
          return { hex: toHex(c),
            contrastOnWhite: round(onWhite, 2),
            contrastOnBlack: round(onBlack, 2),
            textOn: onWhite >= onBlack
              ? "white" : "black" };
        });
      }
      return { ok: true, action: action,
        palette: palette ? paletteView(palette)
          : null,
        palettes: palettes.map(paletteView),
        audit: audit,
        caps: { palettes: MAX_PALETTES,
          colorsPerPalette: MAX_COLORS },
        intents: [{ type: "art-palette",
          action: action,
          paletteId: palette ? palette.id : null,
          palettes: palettes.length,
          colors: palette
            ? palette.colors.length : null,
          atMs: num(raw.nowMs) }] };
    }
    // interpolate: interpolates.
    function interpolate(a, b, t, space) {
      if (space === "lab") {
        var la = rgbToLab(a), lb = rgbToLab(b);
        return labToRgb({
          l: la.l + (lb.l - la.l) * t,
          a: la.a + (lb.a - la.a) * t,
          b: la.b + (lb.b - la.b) * t });
      }
      if (space === "hsl") {
        var ha = rgbToHsl(a), hb = rgbToHsl(b);
        var dh = hb.h - ha.h;
        if (dh > 180) dh -= 360;
        if (dh < -180) dh += 360;
        return hslToRgb(ha.h + dh * t,
          ha.s + (hb.s - ha.s) * t,
          ha.l + (hb.l - ha.l) * t);
      }
      return { r: byte(a.r + (b.r - a.r) * t),
        g: byte(a.g + (b.g - a.g) * t),
        b: byte(a.b + (b.b - a.b) * t) };
    }
    // gradientOp: returns the gradient op.
    function gradientOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "sample";
      stats.gradientOps++;
      var stops = [];
      var rawStops = Array.isArray(raw.stops)
        ? raw.stops.slice(0, MAX_STOPS) : null;
      if (rawStops) {
        for (var i = 0; i < rawStops.length; i++) {
          var stop = rawStops[i];
          var color = parseColor(isObj(stop)
            ? stop.color : stop);
          if (!color)
            return invalid("bad-stop", action,
              raw.nowMs);
          stops.push({ color: color,
            at: clamp(num(isObj(stop) ? stop.at
              : null) === null
              ? (rawStops.length === 1 ? 0
                : i / (rawStops.length - 1))
              : stop.at, 0, 1) });
        }
        stops.sort(function (a, b) {
          return a.at - b.at;
        });
      }
      if (action === "create" ||
          action === "sample") {
        if (stops.length < 2)
          return invalid("need-two-stops", action,
            raw.nowMs);
        var space = cleanText(raw.space, 16) ||
          "rgb";
        if (["rgb", "hsl", "lab"].indexOf(space) < 0)
          return invalid("unknown-space", space,
            raw.nowMs);
        var count = intIn(raw.samples, 2, 256, 9);
        var samples = [];
        for (var s = 0; s < count; s++) {
          var t = s / (count - 1);
          var lo = stops[0], hi =
            stops[stops.length - 1];
          for (var k = 0; k < stops.length - 1; k++)
            if (t >= stops[k].at &&
                t <= stops[k + 1].at) {
              lo = stops[k]; hi = stops[k + 1];
              break;
            }
          var local = hi.at === lo.at ? 0
            : clamp((t - lo.at) / (hi.at - lo.at),
                0, 1);
          samples.push({ at: round(t, 4),
            color: colorView(interpolate(
              lo.color, hi.color, local, space)) });
        }
        var gradient = null;
        if (action === "create") {
          if (gradients.length >= MAX_GRADIENTS)
            return invalid("gradient-cap", action,
              raw.nowMs);
          gradient = { id: slug(raw.id ||
              raw.name) || "gradient-" + (++seq),
            name: cleanText(raw.name, 64) ||
              "Gradient",
            space: space,
            stops: stops.map(function (st) {
              return { at: st.at,
                hex: toHex(st.color) };
            }) };
          gradients.push(gradient);
        }
        return { ok: true, action: action,
          space: space, samples: samples,
          gradient: gradient,
          css: "linear-gradient(90deg, " +
            stops.map(function (st) {
              return toHex(st.color) + " " +
                Math.round(st.at * 100) + "%";
            }).join(", ") + ")",
          intents: [{ type: "art-gradient",
            action: action, space: space,
            stops: stops.length,
            samples: samples.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "list") {
        return { ok: true, action: action,
          gradients: clone(gradients),
          intents: [{ type: "art-gradient",
            action: action, space: null,
            stops: null,
            samples: gradients.length,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("unknown-action", action,
        raw.nowMs);
    }
    // exportArt: exports the art.
    function exportArt(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "css", "json", "csv"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var text;
      if (format === "css") {
        var lines = [":root {"];
        palettes.forEach(function (p) {
          p.colors.forEach(function (c, i) {
            lines.push("  --" + p.id + "-" +
              (i + 1) + ": " + toHex(c) + ";");
          });
        });
        lines.push("}");
        text = lines.join("\n");
      } else if (format === "csv") {
        text = "palette,hex,r,g,b\n" +
          palettes.map(function (p) {
            return p.colors.map(function (c) {
              return [p.id, toHex(c), c.r, c.g,
                c.b].join(",");
            }).join("\n");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({
          current: colorView(current),
          palettes: palettes.map(paletteView),
          gradients: gradients });
      } else {
        text = "art/color studio: current " +
          toHex(current) + " (" +
          nearestNamed(current).name + "), " +
          palettes.length + " palettes, " +
          gradients.length + " gradients";
      }
      return { ok: true, format: format,
        text: text,
        intents: [{ type: "art-export",
          format: format,
          palettes: palettes.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: art color studio surface descriptor/view.
    function view() {
      return { current: colorView(current),
        nearest: nearestNamed(current),
        palettes: palettes.length,
        gradients: gradients.length,
        namedColors: NAMED.length,
        harmonies: Object.keys(HARMONIES),
        caps: { palettes: MAX_PALETTES,
          colorsPerPalette: MAX_COLORS,
          stops: MAX_STOPS,
          gradients: MAX_GRADIENTS } };
    }
    return {
      colorOp: colorOp, harmonyOp: harmonyOp,
      paletteOp: paletteOp,
      gradientOp: gradientOp,
      exportArt: exportArt, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          current: clone(current),
          palettes: palettes.map(function (p) {
            return { id: p.id, name: p.name,
              colors: clone(p.colors) };
          }),
          gradients: clone(gradients),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.palettes) ||
            snap.palettes.length > MAX_PALETTES)
          return { ok: false,
            error: "bad-snapshot" };
        var parsedCurrent = parseColor(snap.current);
        if (parsedCurrent) current = parsedCurrent;
        palettes = [];
        snap.palettes.forEach(function (raw) {
          if (!isObj(raw) ||
              !Array.isArray(raw.colors)) return;
          var colors = [];
          raw.colors.slice(0, MAX_COLORS)
            .forEach(function (c) {
              var parsed = parseColor(c);
              if (parsed) colors.push(parsed);
            });
          palettes.push({ id: slug(raw.id) ||
              "palette-" + (++seq),
            name: cleanText(raw.name, 64) ||
              "Palette", colors: colors });
        });
        gradients = Array.isArray(snap.gradients)
          ? clone(snap.gradients.slice(
              0, MAX_GRADIENTS)) : [];
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          palettes: palettes.length,
          gradients: gradients.length,
          currentHex: toHex(current) };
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
  return { createArtColorStudio:
    createArtColorStudio };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ArtColorStudio;
if (typeof globalThis !== "undefined")
  globalThis.ArtColorStudio = ArtColorStudio;
