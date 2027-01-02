// Theme tokens editor model, Bright & Cool
// (tok-ui 0.99.16): pure JS, ES5, require()s
// nothing. The Bright & Cool tokens live as a
// SPEC table + CSS vars in tokui.tok; a settings
// surface that lets Alpha tweak them needs a
// model first: named tokens with dark/light base
// values (exactly the SPEC table), per-mode
// overrides, undo/redo, dirty tracking, WCAG
// contrast audit of the pairs the design rules
// depend on, and CSS/JSON export a host can
// apply. Editing is allowed to break contrast --
// the editor reports it, it does not silently
// refuse or silently ship it: set() returns the
// audit warnings for the edited mode, audit()
// lists every failing pair with its ratio.
//
// Rules carried from SPEC (Alpha, 2026-12-18):
// white text on dark colours, dark #101014 text
// on light colours; active = Vibrant Indigo fill,
// hover = Violet; outline grey is border/UI only
// (3.0), never body text (4.5). Token names are
// the CSS var names without "--". Values are hex
// (#RGB/#RRGGBB/#RRGGBBAA, normalized uppercase
// #RRGGBB[AA]); unknown tokens and bad values are
// refused, never stored. Snapshot/restore carries
// mode + overrides only (base stays SPEC).
// Listeners get plain {event:...} notices, not
// intents -- no new intent vocabulary is minted
// here. Applying exported CSS is the host's job;
// nothing here paints.
var ThemeTokensEditor = (function () {
  var MAX_UNDO = 50;
  // name: [dark, light, role]
  var BASE = {
    "bg": ["#23232C", "#F4F4F8", "surface/base"],
    "surface": ["#2E2E38", "#E8E8EE",
      "surface/raised"],
    "hover": ["#3D3D4A", "#D6D6DE", "hover surface"],
    "border": ["#737382", "#737382",
      "greyed outline, hairlines"],
    "outline": ["#737382", "#737382",
      "greyed outline"],
    "divider": ["#3D3D4A", "#D6D6DE", "dividers"],
    "deep": ["#101014", "#FFFFFF",
      "surface/deep, input bg"],
    "depth": ["#4B0082", "#4B0082",
      "window titlebar, white text"],
    "text": ["#FFFFFF", "#23232C", "primary text"],
    "dim": ["#BEBEC9", "#555562", "muted text"],
    "accent": ["#3C40C6", "#3C40C6",
      "state/active primary fill"],
    "secondary": ["#2EB8A8", "#0E7C72",
      "state/active secondary, focus"],
    "purple": ["#8F00FF", "#8F00FF",
      "state/hover primary, avatar"],
    "hover-purple": ["#8F00FF", "#8F00FF",
      "state/hover primary"],
    "highlight": ["#40E0D0", "#0339F8",
      "accent/highlight"],
    "link": ["#40E0D0", "#0E7C72",
      "interactive/link"],
    "on-light": ["#101014", "#101014",
      "dark text on light colours"],
    "danger": ["#E5484D", "#E5484D",
      "destructive/close, dark text"],
    "ok": ["#46A758", "#46A758",
      "success, dark text"],
    "warn": ["#E5C07B", "#E5C07B",
      "warning, dark text"]
  };
  var NAMES = Object.keys(BASE);
  // [fg, bg, minRatio, label] per mode; fg/bg are
  // token names, resolved in that mode. "text" on
  // accent/purple/depth is the white-on-dark rule;
  // on-light on danger/ok/warn the dark-on-light
  // rule. Highlight carries dark text in dark
  // mode (turquoise) and white in light (blue).
  function pairs(mode) {
    return [
      ["text", "bg", 4.5, "body text on base"],
      ["text", "surface", 4.5, "body text on raised"],
      ["dim", "bg", 4.5, "muted text on base"],
      // White on these fills in BOTH modes (SPEC
      // state rule), so the fg is a literal, not
      // the mode's text token (dark in light mode).
      ["#FFFFFF", "accent", 4.5, "text on active fill"],
      ["#FFFFFF", "purple", 4.5, "text on hover fill"],
      ["#FFFFFF", "depth", 4.5, "titlebar text"],
      ["on-light", "danger", 4.5, "text on danger"],
      ["on-light", "ok", 4.5, "text on ok"],
      ["on-light", "warn", 4.5, "text on warn"],
      mode === "dark"
        ? ["on-light", "highlight", 4.5,
           "text on highlight"]
        : ["#FFFFFF", "highlight", 4.5,
           "text on highlight"],
      ["link", "bg", 4.5, "link on base"],
      ["border", "bg", 3.0, "outline on base (UI)"]
    ];
  }

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // normalizeHex: normalizes the hex.
  function normalizeHex(v) {
    if (typeof v !== "string") return null;
    var m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
      .exec(v.trim());
    if (!m) return null;
    var h = m[1].toUpperCase();
    if (h.length === 3)
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return "#" + h;
  }
  // channel: returns the channel.
  function channel(hex, i) {
    var c = parseInt(hex.slice(1 + i * 2, 3 + i * 2),
      16) / 255;
    return c <= 0.03928 ? c / 12.92
      : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  // luminance: returns the luminance.
  function luminance(hex) {
    var h = normalizeHex(hex);
    if (!h) return null;
    return 0.2126 * channel(h, 0) +
      0.7152 * channel(h, 1) +
      0.0722 * channel(h, 2);
  }
  // WCAG contrast ratio, 1..21; null on bad input.
  // Alpha is ignored (tokens are opaque surfaces;
  // a translucent override audits as its RGB).
  function contrastRatio(fg, bg) {
    var a = luminance(fg), b = luminance(bg);
    if (a === null || b === null) return null;
    var hi = Math.max(a, b), lo = Math.min(a, b);
    return (hi + 0.05) / (lo + 0.05);
  }

  // createThemeEditor: creates the theme editor model with validated
  // state and intents.
  function createThemeEditor(opts) {
    opts = isObj(opts) ? opts : {};
    var mode = opts.mode === "light" ? "light" : "dark";
    var overrides = { dark: {}, light: {} };
    var undoStack = [], redoStack = [];
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // baseValue: returns the base value.
    function baseValue(name, m) {
      return BASE[name][m === "light" ? 1 : 0];
    }
    // get: returns.
    function get(name, m) {
      m = m === "light" || m === "dark" ? m : mode;
      if (!BASE[name]) return null;
      return overrides[m][name] || baseValue(name, m);
    }
    // tokens: returns the tokens.
    function tokens(m) {
      m = m === "light" || m === "dark" ? m : mode;
      var out = {};
      NAMES.forEach(function (n) {
        out[n] = get(n, m);
      });
      return out;
    }
    // dirty: reports whether it needs repainting.
    function dirty(m) {
      var modes = m ? [m] : ["dark", "light"];
      var out = [];
      modes.forEach(function (mm) {
        Object.keys(overrides[mm]).sort()
          .forEach(function (n) {
            if (overrides[mm][n] !== baseValue(n, mm))
              out.push(mm + ":" + n);
          });
      });
      return out;
    }
    // audit: audits.
    function audit(m) {
      m = m === "light" || m === "dark" ? m : mode;
      var results = pairs(m).map(function (p) {
        var ratio = contrastRatio(
          p[0][0] === "#" ? p[0] : get(p[0], m),
          get(p[1], m));
        return { fg: p[0], bg: p[1], min: p[2],
          label: p[3], mode: m,
          ratio: Math.round(ratio * 100) / 100,
          ok: ratio >= p[2] };
      });
      var failing = results.filter(function (r) {
        return !r.ok;
      });
      return { ok: !failing.length, mode: m,
        pairs: results, failing: failing };
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(JSON.stringify(overrides));
      if (undoStack.length > MAX_UNDO)
        undoStack.shift();
      redoStack = [];
    }
    // set: sets.
    function set(name, value, m) {
      m = m === "light" || m === "dark" ? m : mode;
      if (!BASE[name])
        return { ok: false,
          errors: ["unknown-token:" + name] };
      var hex = normalizeHex(value);
      if (!hex)
        return { ok: false,
          errors: ["bad-hex:" + name] };
      pushUndo();
      if (hex === baseValue(name, m))
        delete overrides[m][name];
      else overrides[m][name] = hex;
      var warnings = audit(m).failing;
      emit({ event: "token-set", name: name,
        mode: m, value: hex });
      return { ok: true, name: name, mode: m,
        value: hex, warnings: warnings };
    }
    // reset: resets.
    function reset(name, m) {
      pushUndo();
      if (name && BASE[name]) {
        var modes = m ? [m] : ["dark", "light"];
        modes.forEach(function (mm) {
          delete overrides[mm][name];
        });
      } else if (!name) {
        overrides = { dark: {}, light: {} };
      } else {
        undoStack.pop();
        return { ok: false,
          errors: ["unknown-token:" + name] };
      }
      emit({ event: "token-reset", name: name || null });
      return { ok: true, dirty: dirty() };
    }
    // undo: undoes the last change.
    function undo() {
      if (!undoStack.length)
        return { ok: false, errors: ["nothing-to-undo"] };
      redoStack.push(JSON.stringify(overrides));
      overrides = JSON.parse(undoStack.pop());
      emit({ event: "undo" });
      return { ok: true, dirty: dirty() };
    }
    // redo: redoes the last undone change.
    function redo() {
      if (!redoStack.length)
        return { ok: false, errors: ["nothing-to-redo"] };
      undoStack.push(JSON.stringify(overrides));
      overrides = JSON.parse(redoStack.pop());
      emit({ event: "redo" });
      return { ok: true, dirty: dirty() };
    }
    // exportCss: exports the css.
    function exportCss() {
      // block: blocks.
      function block(selector, m) {
        var vars = NAMES.map(function (n) {
          return "--" + n + ":" + get(n, m);
        }).join(";");
        return selector + "{" + vars + "}";
      }
      return block(":root", "dark") + "\n" +
        "@media (prefers-color-scheme:light){" +
        block(":root", "light") + "}\n";
    }
    // exportJson: exports the json.
    function exportJson() {
      return JSON.stringify({
        theme: "bright-cool", version: 1,
        dark: tokens("dark"), light: tokens("light"),
        overrides: overrides }, null, 2) + "\n";
    }
    // Import overrides (exportJson shape or a bare
    // {dark:{},light:{}}); all-or-nothing.
    function importJson(text) {
      var parsed = null;
      try { parsed = JSON.parse(String(text)); }
      catch (e) {
        return { ok: false, errors: ["bad-json"] };
      }
      var src = isObj(parsed) && isObj(parsed.overrides)
        ? parsed.overrides : parsed;
      if (!isObj(src))
        return { ok: false, errors: ["bad-theme"] };
      var next = { dark: {}, light: {} }, errors = [];
      ["dark", "light"].forEach(function (m) {
        if (src[m] === undefined) return;
        if (!isObj(src[m])) {
          errors.push("bad-mode:" + m);
          return;
        }
        Object.keys(src[m]).forEach(function (n) {
          var hex = normalizeHex(src[m][n]);
          if (!BASE[n]) errors.push("unknown-token:" + n);
          else if (!hex) errors.push("bad-hex:" + n);
          else if (hex !== baseValue(n, m))
            next[m][n] = hex;
        });
      });
      if (errors.length)
        return { ok: false, errors: errors };
      pushUndo();
      overrides = next;
      emit({ event: "import" });
      return { ok: true, dirty: dirty(),
        warnings: audit("dark").failing
          .concat(audit("light").failing) };
    }
    // Editor rows for a settings surface / view
    // descriptor: one button per token.
    function view() {
      return { mode: mode, dirty: dirty(),
        rows: NAMES.map(function (n) {
          return { name: n, role: BASE[n][2],
            dark: get(n, "dark"),
            light: get(n, "light"),
            overridden:
              overrides.dark[n] !== undefined ||
              overrides.light[n] !== undefined };
        }) };
    }
    // descriptor: builds the interface descriptor for the current state.
    // UI: theme tokens editor surface descriptor/view.
    function descriptor() {
      return { kind: "panel", id: "theme-tokens",
        children: [{ kind: "col", children:
          [{ kind: "label",
             label: "Bright & Cool tokens (" +
               mode + ")", dim: true,
             id: "theme:status" }].concat(
            NAMES.map(function (n) {
              return { kind: "button",
                id: "theme:" + n,
                label: n + " " + get(n, mode),
                badge: overrides[mode][n]
                  ? "edited" : undefined,
                tooltip: BASE[n][2] };
            })) }] };
    }
    // snapshot: returns a serialisable snapshot of the state for the host
    // to persist.
    function snapshot() {
      return { mode: mode,
        overrides: JSON.parse(
          JSON.stringify(overrides)) };
    }
    // restore: restores state from a snapshot, validating every field.
    function restore(snap) {
      if (!isObj(snap) || !isObj(snap.overrides))
        return { ok: false, errors: ["bad-snapshot"] };
      var r = importJson(JSON.stringify(
        { overrides: snap.overrides }));
      if (!r.ok) return r;
      mode = snap.mode === "light" ? "light" : "dark";
      undoStack = []; redoStack = [];
      return { ok: true, mode: mode, dirty: dirty() };
    }

    return {
      get: get, tokens: tokens, set: set,
      reset: reset, undo: undo, redo: redo,
      dirty: dirty, audit: audit, view: view,
      descriptor: descriptor,
      exportCss: exportCss, exportJson: exportJson,
      importJson: importJson,
      // setMode: sets the mode.
      setMode: function (m) {
        if (m !== "dark" && m !== "light")
          return { ok: false, errors: ["bad-mode"] };
        mode = m;
        emit({ event: "mode", mode: mode });
        return { ok: true, mode: mode };
      },
      // mode: returns the mode.
      mode: function () { return mode; },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn === "function")
          listeners.push(fn);
        return function () {
          var i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
      snapshot: snapshot, restore: restore
    };
  }

  return { createThemeEditor: createThemeEditor,
    contrastRatio: contrastRatio,
    normalizeHex: normalizeHex,
    TOKEN_NAMES: NAMES.slice(),
    BASE: JSON.parse(JSON.stringify(BASE)) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ThemeTokensEditor;
if (typeof globalThis !== "undefined")
  globalThis.ThemeTokensEditor = ThemeTokensEditor;
