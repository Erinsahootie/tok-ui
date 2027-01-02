// Accessibility settings model (rustos UI R12): pure
// JS, ES5. The shell's a11y preferences as validated
// state with a persistence seam -- the host stores
// serialize() output wherever it keeps settings and
// applies view() tokens to paint. No AT bridge claim:
// screen-reader plumbing is the host OS seam (SPEC
// Round 32), this is only the user's settings.
//
// Settings (all validated, never throws):
//   scale         0.75..2.0, snapped to 0.05 steps
//                 (text/UI scale factor)
//   contrast      "normal" | "high"
//   reducedMotion boolean (feeds WmModel.
//                 controlAnimation reducedMotion and
//                 host slide/orbit animation)
//   focusRing     {width: 1..4 px base, style:
//                 "solid"|"double"} -- painted width
//                 scales with `scale`, min 2px when
//                 contrast is high
// Presets: "default", "low-vision" (scale 1.5, high
// contrast, wide ring), "reduced-motion", "high-
// contrast". A preset is just a validated batch set;
// later single sets diverge freely (preset name is
// reported only while values still match it).
// set(key, value) / setMany(obj) return {ok, errors,
// changed:[keys]}; unknown keys and bad values are
// reported, never applied. snapshot()/restore() and
// serialize()/restoreJson() are the persist seam:
// restore validates the same way, so a corrupt or
// future-version blob degrades to defaults + errors,
// never a crash. view() derives paint tokens:
// scaled focus-ring width, animationScale (0 when
// reduced motion), contrast token names.
var A11yModel = (function () {
  var DEFAULTS = { scale: 1, contrast: "normal",
    reducedMotion: false,
    focusRing: { width: 2, style: "solid" } };
  var PRESETS = {
    "default": { scale: 1, contrast: "normal",
      reducedMotion: false,
      focusRing: { width: 2, style: "solid" } },
    "low-vision": { scale: 1.5, contrast: "high",
      reducedMotion: false,
      focusRing: { width: 3, style: "double" } },
    "reduced-motion": { scale: 1, contrast: "normal",
      reducedMotion: true,
      focusRing: { width: 2, style: "solid" } },
    "high-contrast": { scale: 1.15, contrast: "high",
      reducedMotion: false,
      focusRing: { width: 3, style: "solid" } }
  };
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // snapScale: snaps the scale.
  function snapScale(v) {
    var n = Number(v);
    if (!isFinite(n)) return null;
    n = Math.round(n / 0.05) * 0.05;
    n = Math.round(n * 100) / 100;
    return n < 0.75 ? 0.75 : (n > 2 ? 2 : n);
  }
  // Validate one key; returns {value} or {error}.
  function validate(key, value) {
    if (key === "scale") {
      var s = snapScale(value);
      return s === null ? { error: "scale:not-a-number" }
        : { value: s };
    }
    if (key === "contrast")
      return value === "normal" || value === "high"
        ? { value: value }
        : { error: "contrast:bad-value" };
    if (key === "reducedMotion")
      return typeof value === "boolean"
        ? { value: value }
        : { error: "reducedMotion:not-boolean" };
    if (key === "focusRing") {
      if (!value || typeof value !== "object")
        return { error: "focusRing:not-object" };
      var w = Number(value.width);
      if (!isFinite(w))
        return { error: "focusRing.width:not-a-number" };
      w = Math.max(1, Math.min(4, Math.round(w)));
      var style = value.style === undefined ? "solid"
        : value.style;
      if (style !== "solid" && style !== "double")
        return { error: "focusRing.style:bad-value" };
      return { value: { width: w, style: style } };
    }
    return { error: key + ":unknown" };
  }

  // createA11ySettings: creates the a11y settings model with validated
  // state and intents.
  function createA11ySettings(opts) {
    var values = clone(DEFAULTS);
    var listeners = [];
    // emit: notifies subscribers of a state change.
    function emit(changed) {
      var ev = { type: "a11y-change", changed: changed,
        values: clone(values) };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // same: returns the same.
    function same(a, b) {
      return JSON.stringify(a) === JSON.stringify(b);
    }
    var model = {
      // get: returns.
      get: function (key) {
        return key in values ? clone(values[key])
          : undefined;
      },
      // set: sets.
      set: function (key, value) {
        var one = {};
        one[key] = value;
        return model.setMany(one);
      },
      // setMany: sets the many.
      setMany: function (obj) {
        if (!obj || typeof obj !== "object")
          return { ok: false, errors: ["not-object"],
            changed: [] };
        var errors = [], changed = [];
        for (var key in obj) {
          var r = validate(key, obj[key]);
          if (r.error) { errors.push(r.error); continue; }
          if (!same(values[key], r.value)) {
            values[key] = r.value;
            changed.push(key);
          }
        }
        if (changed.length) emit(changed);
        return { ok: errors.length === 0,
          errors: errors, changed: changed };
      },
      // applyPreset: applies the preset.
      applyPreset: function (name) {
        if (!PRESETS[name])
          return { ok: false, errors: ["preset:unknown"],
            changed: [] };
        var r = model.setMany(clone(PRESETS[name]));
        r.preset = name;
        return r;
      },
      // Name of the preset the values still match, else
      // "custom".
      preset: function () {
        for (var name in PRESETS)
          if (same(values, PRESETS[name])) return name;
        return "custom";
      },
      // reset: resets.
      reset: function () {
        return model.applyPreset("default");
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () { return clone(values); },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-object"],
            changed: [] };
        // Start from defaults so missing keys in an old
        // blob cannot leave stale values behind.
        var merged = clone(DEFAULTS);
        for (var k in snap) merged[k] = snap[k];
        values = clone(DEFAULTS);
        return model.setMany(merged);
      },
      // serialize: returns the serialize.
      serialize: function () {
        return JSON.stringify(values);
      },
      // restoreJson: restores the json.
      restoreJson: function (text) {
        var parsed = null;
        try { parsed = JSON.parse(String(text)); }
        catch (e) {
          return { ok: false, errors: ["bad-json"],
            changed: [] };
        }
        return model.restore(parsed);
      },
      // Paint tokens derived from the settings.
      view: function () {
        var ring = Math.round(
          values.focusRing.width * values.scale);
        if (values.contrast === "high")
          ring = Math.max(2, ring);
        return {
          scale: values.scale,
          contrast: values.contrast,
          reducedMotion: values.reducedMotion,
          focusRing: { width: values.focusRing.width,
            style: values.focusRing.style,
            paintedWidthPx: Math.max(1, ring),
            colorToken: values.contrast === "high"
              ? "focusRingHighContrast" : "focusRing" },
          animationScale: values.reducedMotion ? 0 : 1,
          preset: model.preset()
        };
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
    if (opts && typeof opts === "object")
      model.setMany(opts);
    return model;
  }

  return { createA11ySettings: createA11ySettings,
    DEFAULTS: clone(DEFAULTS),
    PRESETS: Object.keys(PRESETS) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = A11yModel;
if (typeof globalThis !== "undefined")
  globalThis.A11yModel = A11yModel;
