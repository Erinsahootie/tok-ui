// Font picker / typography model (tok-ui
// 0.99.35): pure JS, ES5, require()s nothing.
// Host-reported families (capped; availability is
// the host's claim, never invented here) with
// category fallbacks, search/filter, favourites,
// and a validated typography state: size, weight,
// style, line height, letter spacing, alignment,
// decoration, transform and variable-font axes
// bounded by the family's declared ranges. CSS
// export and a modular type scale are pure
// functions of that state. Selecting a missing
// family is allowed and reported with its resolved
// fallback, so hosts can offer to install it.
// Query and open state never snapshot.
var FontPicker = (function () {
  var MAX_FAMILIES = 128, MAX_FAVORITES = 64;
  var CATEGORIES = ["sans", "serif", "mono",
    "display", "handwriting"];
  var GENERIC = { sans: "sans-serif",
    serif: "serif", mono: "monospace",
    display: "sans-serif",
    handwriting: "cursive" };
  var STYLES = ["normal", "italic", "oblique"];
  var ALIGNS = ["left", "center", "right",
    "justify"];
  var DECORATIONS = ["underline", "line-through",
    "overline"];
  var TRANSFORMS = ["none", "uppercase",
    "lowercase", "capitalize"];
  var DEFAULT_FAMILIES = [
    { id: "tok-mono", family: "Tok Mono",
      category: "mono", available: true,
      weights: [400, 700], styles: ["normal"] },
    { id: "sightline", family: "Sightline",
      category: "mono", available: true,
      weights: [400], styles: ["normal"] },
    { id: "system-sans", family: "System Sans",
      category: "sans", available: true,
      weights: [300, 400, 500, 600, 700, 800],
      styles: ["normal", "italic"] },
    { id: "system-serif", family: "System Serif",
      category: "serif", available: true,
      weights: [400, 700],
      styles: ["normal", "italic"] },
    { id: "system-mono", family: "System Mono",
      category: "mono", available: true,
      weights: [400, 700],
      styles: ["normal", "italic"] }
  ];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;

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
  // round2: rounds a number to two decimal places.
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  // cleanFamily: returns the clean family.
  function cleanFamily(raw, custom) {
    if (!isObj(raw) || hasSecret(raw, 0)) return null;
    var id = typeof raw.id === "string" ? raw.id : "";
    var family = typeof raw.family === "string"
      ? raw.family.replace(/["'<>\\]/g, "")
          .replace(/\s+/g, " ")
          .replace(/^\s+|\s+$/g, "") : "";
    if (!ID_RE.test(id) || !family ||
        family.length > 64 ||
        CATEGORIES.indexOf(raw.category) < 0)
      return null;
    var weights = [];
    (Array.isArray(raw.weights) ? raw.weights : [400])
      .slice(0, 9).forEach(function (w) {
        var n = num(w);
        if (n !== null && n >= 100 && n <= 900 &&
            n % 100 === 0 &&
            weights.indexOf(n) < 0) weights.push(n);
      });
    if (!weights.length) weights = [400];
    weights.sort(function (a, b) { return a - b; });
    var styles = [];
    (Array.isArray(raw.styles) ? raw.styles
      : ["normal"]).forEach(function (s) {
        if (STYLES.indexOf(s) >= 0 &&
            styles.indexOf(s) < 0) styles.push(s);
      });
    if (!styles.length) styles = ["normal"];
    var axes = {};
    if (isObj(raw.axes))
      ["wght", "wdth", "opsz"].forEach(function (k) {
        var a = raw.axes[k];
        if (isObj(a) && num(a.min) !== null &&
            num(a.max) !== null && a.min < a.max &&
            a.min >= 1 && a.max <= 1000)
          axes[k] = { min: a.min, max: a.max };
      });
    return { id: id, family: family,
      category: raw.category,
      available: raw.available !== false,
      weights: weights, styles: styles, axes: axes,
      custom: !!custom };
  }
  // cloneFamily: returns the clone family.
  function cloneFamily(f) {
    var axes = {};
    Object.keys(f.axes).forEach(function (k) {
      axes[k] = { min: f.axes[k].min,
        max: f.axes[k].max };
    });
    return { id: f.id, family: f.family,
      category: f.category, available: f.available,
      weights: f.weights.slice(),
      styles: f.styles.slice(), axes: axes,
      custom: f.custom };
  }

  // createFontPicker: creates the font picker model with validated state
  // and intents.
  function createFontPicker(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var families = [], byId = Object.create(null);
    var favorites = [];
    var query = "", category = null, open = false;
    var state = { familyId: "system-sans",
      size: 16, unit: "px", weight: 400,
      style: "normal", lineHeight: 1.4,
      letterSpacing: 0, align: "left",
      decorations: [], transform: "none",
      axes: {}, previewText: "Bright & Cool 123" };
    var stats = { changes: 0, invalid: 0,
      searches: 0 };
    var listeners = [];

    // addFamily: adds the family.
    function addFamily(f) {
      if (!f || byId[f.id] ||
          families.length >= MAX_FAMILIES)
        return false;
      families.push(f);
      byId[f.id] = f;
      return true;
    }
    DEFAULT_FAMILIES.forEach(function (raw) {
      addFamily(cleanFamily(raw, false));
    });
    (Array.isArray(opts.families) ? opts.families : [])
      .forEach(function (raw) {
        addFamily(cleanFamily(raw, true));
      });
    (Array.isArray(opts.favorites)
      ? opts.favorites : []).slice(0, MAX_FAVORITES)
      .forEach(function (id) {
        if (byId[id] && favorites.indexOf(id) < 0)
          favorites.push(id);
      });

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "font-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // current: returns the current.
    function current() {
      return byId[state.familyId] ||
        byId["system-sans"];
    }
    // resolved: returns the resolved.
    function resolved() {
      var f = current();
      if (f.available) return f;
      for (var i = 0; i < families.length; i++)
        if (families[i].category === f.category &&
            families[i].available)
          return families[i];
      return byId["system-sans"];
    }
    // stack: returns the stack.
    function stack() {
      var f = current(), r = resolved();
      var names = [f.family];
      if (r.id !== f.id) names.push(r.family);
      names.push(GENERIC[f.category]);
      return names;
    }
    // present: returns the present.
    function present(f) {
      var c = cloneFamily(f);
      c.favorite = favorites.indexOf(f.id) >= 0;
      c.selected = f.id === state.familyId;
      return c;
    }
    // filtered: returns the filtered.
    function filtered() {
      var tokens = query.toLowerCase()
        .split(/\s+/).filter(Boolean).slice(0, 8);
      var rows = [];
      families.forEach(function (f, index) {
        if (category && f.category !== category)
          return;
        var hay = (f.family + " " + f.id + " " +
          f.category).toLowerCase();
        var score = 0;
        for (var i = 0; i < tokens.length; i++) {
          if (f.family.toLowerCase()
              .indexOf(tokens[i]) === 0) score += 40;
          else if (hay.indexOf(tokens[i]) >= 0)
            score += 10;
          else return;
        }
        rows.push({ f: f, score: score,
          index: index });
      });
      if (tokens.length)
        rows.sort(function (a, b) {
          return b.score - a.score ||
            a.index - b.index;
        });
      return rows.map(function (r) {
        return present(r.f);
      });
    }
    // typography: returns the typography.
    function typography() {
      var f = current(), r = resolved();
      return { familyId: f.id, family: f.family,
        category: f.category, available: f.available,
        resolvedFamilyId: r.id,
        resolvedFamily: r.family, stack: stack(),
        size: state.size, unit: state.unit,
        weight: state.weight, style: state.style,
        lineHeight: state.lineHeight,
        letterSpacing: state.letterSpacing,
        align: state.align,
        decorations: state.decorations.slice(),
        transform: state.transform,
        axes: JSON.parse(JSON.stringify(state.axes)),
        previewText: state.previewText,
        preview: applyTransform(state.previewText) };
    }
    // applyTransform: applies the transform.
    function applyTransform(text) {
      if (state.transform === "uppercase")
        return text.toUpperCase();
      if (state.transform === "lowercase")
        return text.toLowerCase();
      if (state.transform === "capitalize")
        return text.replace(/\b[a-z]/g,
          function (c) { return c.toUpperCase(); });
      return text;
    }
    // changeIntent: builds the change intent for the host.
    function changeIntent(nowMs) {
      stats.changes++;
      var t = typography();
      return { type: "font-change",
        familyId: t.familyId, family: t.family,
        available: t.available,
        resolvedFamily: t.resolvedFamily,
        size: t.size, unit: t.unit,
        weight: t.weight, style: t.style,
        lineHeight: t.lineHeight,
        align: t.align, atMs: num(nowMs) };
    }
    // Validate a partial update all-or-nothing;
    // returns an error code or null and applies.
    function applyState(raw) {
      var next = JSON.parse(JSON.stringify(state));
      if (raw.familyId !== undefined) {
        if (!byId[raw.familyId])
          return "bad-family";
        next.familyId = raw.familyId;
        // Weight/style/axes must fit the new
        // family; snap to its nearest offered.
        var f = byId[raw.familyId];
        if (f.weights.indexOf(next.weight) < 0)
          next.weight = f.weights.reduce(
            function (best, w) {
              return Math.abs(w - next.weight) <
                Math.abs(best - next.weight)
                ? w : best;
            }, f.weights[0]);
        if (f.styles.indexOf(next.style) < 0)
          next.style = "normal";
        Object.keys(next.axes).forEach(function (k) {
          if (!f.axes[k]) delete next.axes[k];
        });
      }
      var fam = byId[next.familyId];
      if (raw.size !== undefined) {
        var size = num(raw.size);
        if (size === null || size < 6 || size > 288)
          return "bad-size";
        next.size = round2(size);
      }
      if (raw.unit !== undefined) {
        if (raw.unit !== "px" && raw.unit !== "pt")
          return "bad-unit";
        next.unit = raw.unit;
      }
      if (raw.weight !== undefined) {
        var w = num(raw.weight);
        if (w === null || fam.weights.indexOf(w) < 0)
          return "bad-weight";
        next.weight = w;
      }
      if (raw.style !== undefined) {
        if (fam.styles.indexOf(raw.style) < 0)
          return "bad-style";
        next.style = raw.style;
      }
      if (raw.lineHeight !== undefined) {
        var lh = num(raw.lineHeight);
        if (lh === null || lh < 0.8 || lh > 3)
          return "bad-line-height";
        next.lineHeight = round2(lh);
      }
      if (raw.letterSpacing !== undefined) {
        var ls = num(raw.letterSpacing);
        if (ls === null || ls < -0.1 || ls > 1)
          return "bad-letter-spacing";
        next.letterSpacing = round2(ls);
      }
      if (raw.align !== undefined) {
        if (ALIGNS.indexOf(raw.align) < 0)
          return "bad-align";
        next.align = raw.align;
      }
      if (raw.decorations !== undefined) {
        if (!Array.isArray(raw.decorations) ||
            raw.decorations.some(function (d) {
              return DECORATIONS.indexOf(d) < 0;
            })) return "bad-decoration";
        next.decorations = DECORATIONS.filter(
          function (d) {
            return raw.decorations.indexOf(d) >= 0;
          });
      }
      if (raw.transform !== undefined) {
        if (TRANSFORMS.indexOf(raw.transform) < 0)
          return "bad-transform";
        next.transform = raw.transform;
      }
      if (raw.axes !== undefined) {
        if (!isObj(raw.axes)) return "bad-axes";
        var axes = {};
        var keys = Object.keys(raw.axes);
        for (var i = 0; i < keys.length; i++) {
          var range = fam.axes[keys[i]];
          var v = num(raw.axes[keys[i]]);
          if (!range || v === null ||
              v < range.min || v > range.max)
            return "bad-axes";
          axes[keys[i]] = round2(v);
        }
        next.axes = axes;
      }
      if (raw.previewText !== undefined) {
        if (typeof raw.previewText !== "string" ||
            raw.previewText.length > 128)
          return "bad-preview";
        next.previewText = raw.previewText
          .replace(/[\u0000-\u001f\u007f]/g, " ");
      }
      state = next;
      return null;
    }
    // setTypography: sets the typography.
    function setTypography(raw) {
      raw = isObj(raw) ? raw : {};
      var err = applyState(raw);
      if (err) return invalid(err, raw.familyId,
        raw.nowMs);
      return { ok: true, typography: typography(),
        intents: [changeIntent(raw.nowMs)] };
    }
    // setQuery: sets the search query.
    function setQuery(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.category !== undefined &&
          raw.category !== null &&
          CATEGORIES.indexOf(raw.category) < 0)
        return invalid("bad-category", raw.category,
          raw.nowMs);
      query = typeof raw.query === "string"
        ? raw.query.slice(0, 64) : query;
      if (raw.category !== undefined)
        category = raw.category;
      stats.searches++;
      var rows = filtered();
      return { ok: true, count: rows.length,
        families: rows, intents: [] };
    }
    // toggleFavorite: toggles the favorite.
    function toggleFavorite(raw) {
      raw = isObj(raw) ? raw : {};
      if (!byId[raw.id])
        return invalid("bad-family", raw.id,
          raw.nowMs);
      var at = favorites.indexOf(raw.id);
      var favorite;
      if (at >= 0) {
        favorites.splice(at, 1);
        favorite = false;
      } else {
        if (favorites.length >= MAX_FAVORITES)
          return invalid("favorites-full", raw.id,
            raw.nowMs);
        favorites.push(raw.id);
        favorite = true;
      }
      return { ok: true, favorite: favorite,
        intents: [{ type: "font-favorite",
          id: raw.id, favorite: favorite,
          count: favorites.length,
          atMs: num(raw.nowMs) }] };
    }
    // libraryOp: returns the library op.
    function libraryOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.action === "remove") {
        var f = byId[raw.id];
        if (!f || !f.custom)
          return invalid("bad-family", raw.id,
            raw.nowMs);
        families = families.filter(function (x) {
          return x.id !== raw.id;
        });
        delete byId[raw.id];
        favorites = favorites.filter(function (id) {
          return id !== raw.id;
        });
        if (state.familyId === raw.id)
          state.familyId = "system-sans";
        return { ok: true, count: families.length,
          intents: [{ type: "font-library",
            action: "remove", id: raw.id,
            count: families.length,
            atMs: num(raw.nowMs) }] };
      }
      var fam = cleanFamily(isObj(raw.family)
        ? raw.family : raw, true);
      if (!fam) return invalid("bad-family",
        raw.id, raw.nowMs);
      if (!addFamily(fam))
        return invalid(byId[fam.id]
          ? "duplicate-id" : "families-full",
          fam.id, raw.nowMs);
      return { ok: true, family: present(fam),
        count: families.length,
        intents: [{ type: "font-library",
          action: "add", id: fam.id,
          count: families.length,
          atMs: num(raw.nowMs) }] };
    }
    // setOpen: sets whether the surface is open.
    function setOpen(raw) {
      raw = isObj(raw) ? raw : {};
      open = raw.open === undefined ? !open
        : !!raw.open;
      return { ok: true, open: open,
        intents: [{ type: "font-open", open: open,
          atMs: num(raw.nowMs) }] };
    }
    // css: returns the css.
    function css() {
      var t = typography();
      var quoted = t.stack.map(function (name) {
        return name.indexOf(" ") >= 0 &&
          name.indexOf("-") < 0
          ? '"' + name + '"' : name;
      }).join(", ");
      var parts = [
        "font-family: " + quoted + ";",
        "font-size: " + t.size + t.unit + ";",
        "font-weight: " + t.weight + ";",
        "font-style: " + t.style + ";",
        "line-height: " + t.lineHeight + ";",
        "letter-spacing: " + t.letterSpacing + "em;",
        "text-align: " + t.align + ";"
      ];
      if (t.decorations.length)
        parts.push("text-decoration: " +
          t.decorations.join(" ") + ";");
      if (t.transform !== "none")
        parts.push("text-transform: " +
          t.transform + ";");
      var axisKeys = Object.keys(t.axes).sort();
      if (axisKeys.length)
        parts.push("font-variation-settings: " +
          axisKeys.map(function (k) {
            return '"' + k + '" ' + t.axes[k];
          }).join(", ") + ";");
      return parts.join("\n");
    }
    // scale: scales.
    function scale(raw) {
      raw = isObj(raw) ? raw : {};
      var base = num(raw.base);
      base = base !== null && base >= 6 && base <= 288
        ? base : state.size;
      var ratio = num(raw.ratio);
      ratio = ratio !== null && ratio > 1 &&
        ratio <= 2 ? ratio : 1.25;
      var steps = num(raw.steps);
      steps = steps !== null &&
        Math.floor(steps) === steps &&
        steps >= 1 && steps <= 12 ? steps : 6;
      var out = [];
      for (var i = 0; i < steps; i++)
        out.push(round2(base *
          Math.pow(ratio, i - 1)));
      return { base: base, ratio: ratio,
        sizes: out };
    }
    // view: builds the read-only view of the current state.
    // UI: font picker surface descriptor/view.
    function view() {
      return { open: open, query: query,
        category: category,
        typography: typography(),
        families: filtered(),
        total: families.length,
        favorites: favorites.slice(),
        stats: { changes: stats.changes,
          invalid: stats.invalid,
          searches: stats.searches } };
    }
    if (isObj(opts.typography))
      applyState(opts.typography);
    else if (opts.familyId)
      applyState({ familyId: opts.familyId });

    return {
      setTypography: setTypography,
      // selectFamily: selects the family.
      selectFamily: function (raw) {
        raw = isObj(raw) ? raw : {};
        return setTypography({ familyId: raw.id ||
          raw.familyId, nowMs: raw.nowMs });
      },
      setQuery: setQuery,
      toggleFavorite: toggleFavorite,
      libraryOp: libraryOp,
      // addFamily: adds the family.
      addFamily: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "add"; return libraryOp(raw);
      },
      // removeFamily: removes the family.
      removeFamily: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.action = "remove"; return libraryOp(raw);
      },
      setOpen: setOpen, css: css, scale: scale,
      families: filtered, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: font picker surface descriptor/view.
      descriptor: function () {
        var t = typography();
        var kids = [{ kind: "label",
          label: t.preview + " (" + t.family + " " +
            t.size + t.unit + " " + t.weight + ")" }];
        filtered().slice(0, 8).forEach(function (f) {
          kids.push({ kind: "button",
            id: "font:" + f.id,
            label: f.family +
              (f.available ? "" : " (missing)"),
            ghost: true });
        });
        kids.push({ kind: "button", id: "font:toggle",
          label: open ? "Close" : "Open",
          icon: "type", ghost: true });
        return { kind: "panel", id: "font-picker",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          typography: JSON.parse(JSON.stringify(
            state)),
          favorites: favorites.slice(),
          custom: families.filter(function (f) {
            return f.custom;
          }).map(cloneFamily),
          // query/category/open never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createFontPicker({
          families: snap.custom,
          favorites: snap.favorites,
          typography: snap.typography });
        var fs = fresh.snapshot();
        families = families.filter(function (f) {
          return !f.custom;
        });
        byId = Object.create(null);
        families.forEach(function (f) {
          byId[f.id] = f;
        });
        fs.custom.forEach(function (raw) {
          addFamily(cleanFamily(raw, true));
        });
        favorites = fs.favorites;
        state = fs.typography;
        if (!byId[state.familyId])
          state.familyId = "system-sans";
        query = ""; category = null; open = false;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, typography: typography() };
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
  return { createFontPicker: createFontPicker,
    CATEGORIES: CATEGORIES.slice(),
    DEFAULT_FAMILIES: DEFAULT_FAMILIES.map(
      function (f) { return f.id; }) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FontPicker;
if (typeof globalThis !== "undefined")
  globalThis.FontPicker = FontPicker;
