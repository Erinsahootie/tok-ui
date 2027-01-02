// Slider / range / stepper model
// (tok-ui 0.99.41): pure JS, ES5, require()s
// nothing. Three numeric controls as data in one
// model: single sliders (orientation, inverted,
// marks, preview-vs-commit drag), dual-thumb
// ranges (minimum gap, clamp or push the other
// thumb), and steppers (wrap or clamp, typed
// input parsed strictly, hold-to-repeat on the
// caller clock). Values always snap to the step
// grid anchored at min and clamp to [min,max];
// formatting is deterministic (fixed decimals +
// unit, no locale). The host paints thumbs and
// tracks; drag/hold/focus never snapshot.
var SliderRangeStepper = (function () {
  var MAX_EACH = 32, MAX_MARKS = 32;
  var MAX_ABS = 1e12, MAX_STEPS = 1000000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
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
    return v < lo ? lo : v > hi ? hi : v;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // Kill binary-float dust (0.30000000000000004)
  // deterministically at 10 decimal places.
  function tidy(v) {
    return Math.round(v * 1e10) / 1e10;
  }

  // Shared numeric spec; null when invalid.
  function spec(raw) {
    var min = num(raw.min), max = num(raw.max);
    var step = raw.step === undefined ? 1
      : num(raw.step);
    if (min === null || max === null ||
        step === null || !(min < max) ||
        Math.abs(min) > MAX_ABS ||
        Math.abs(max) > MAX_ABS || !(step > 0) ||
        step > max - min ||
        (max - min) / step > MAX_STEPS)
      return null;
    var decimals = raw.decimals === undefined
      ? null : num(raw.decimals);
    if (decimals === null) {
      // Derive from the step: 0.25 -> 2, 5 -> 0.
      decimals = 0;
      var s = step;
      while (decimals < 6 &&
          Math.abs(s - Math.round(s)) > 1e-9) {
        s *= 10; decimals++;
      }
    }
    return { min: min, max: max, step: step,
      decimals: clamp(Math.floor(decimals), 0, 6),
      unit: cleanText(raw.unit, 12),
      label: cleanText(raw.label, 64),
      disabled: !!raw.disabled };
  }
  // snap: snaps.
  function snap(sp, v) {
    var k = Math.round((v - sp.min) / sp.step);
    return tidy(clamp(sp.min + k * sp.step,
      sp.min, sp.max));
  }
  // format: formats a value for display.
  function format(sp, v) {
    var text = v.toFixed(sp.decimals);
    return sp.unit ? text + " " + sp.unit : text;
  }
  // percent: returns the percent.
  function percent(sp, v) {
    return tidy((v - sp.min) / (sp.max - sp.min) *
      100);
  }
  // cleanMarks: returns the clean marks.
  function cleanMarks(raw, sp) {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > MAX_MARKS)
      return null;
    var out = [], seen = Object.create(null);
    for (var i = 0; i < raw.length; i++) {
      var m = raw[i], v = isObj(m) ? num(m.value)
        : num(m);
      if (v === null || v < sp.min || v > sp.max)
        return null;
      var at = snap(sp, v);
      if (seen[at]) return null;
      seen[at] = true;
      out.push({ value: at,
        label: isObj(m) ? cleanText(m.label, 32)
          : "" });
    }
    out.sort(function (a, b) {
      return a.value - b.value;
    });
    return out;
  }

  // createSliderRangeStepper: creates the slider range stepper model
  // with validated state and intents.
  function createSliderRangeStepper(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var sliders = [], ranges = [], steppers = [];
    var sliderById = Object.create(null);
    var rangeById = Object.create(null);
    var stepperById = Object.create(null);
    var stats = { changes: 0, drags: 0, repeats: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "numeric-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // upsert: inserts or updates an entry after validation.
    function upsert(list, byId, row) {
      if (byId[row.id]) {
        for (var i = 0; i < list.length; i++)
          if (list[i].id === row.id) list[i] = row;
      } else list.push(row);
      byId[row.id] = row;
    }

    // ---- slider ----
    function defineSlider(raw) {
      raw = isObj(raw) ? raw : {};
      var sp = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "") ? spec(raw) : null;
      var marks = sp ? cleanMarks(raw.marks, sp)
        : null;
      var value = sp && num(raw.value) !== null
        ? snap(sp, raw.value)
        : sp ? sp.min : null;
      if (!sp || !marks)
        return invalid("bad-slider", raw.id, raw.nowMs);
      if (!sliderById[raw.id] &&
          sliders.length >= MAX_EACH)
        return invalid("sliders-full", raw.id,
          raw.nowMs);
      var row = { id: raw.id, spec: sp, marks: marks,
        value: value, committed: value,
        orientation: raw.orientation === "vertical"
          ? "vertical" : "horizontal",
        inverted: !!raw.inverted, dragging: false };
      upsert(sliders, sliderById, row);
      return { ok: true, id: raw.id, value: value,
        intents: [] };
    }
    // sliderIntent: returns the slider intent.
    function sliderIntent(row, from, phase, via,
        nowMs) {
      stats.changes++;
      return { type: "slider-change", id: row.id,
        value: row.value, from: from, phase: phase,
        via: via, percent: percent(row.spec,
          row.value),
        valueText: format(row.spec, row.value),
        atMs: num(nowMs) };
    }
    // setSlider: sets the slider.
    function setSlider(raw, via) {
      raw = isObj(raw) ? raw : {};
      var row = sliderById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-slider", raw.id, raw.nowMs);
      var v = num(raw.value);
      if (v === null)
        return invalid("bad-value", null, raw.nowMs);
      var phase = raw.phase === "preview"
        ? "preview" : "commit";
      var from = row.value;
      row.value = snap(row.spec, v);
      if (phase === "commit")
        row.committed = row.value;
      return { ok: true, id: row.id, value: row.value,
        phase: phase,
        intents: [sliderIntent(row, from, phase,
          via || "program", raw.nowMs)] };
    }
    // dragSlider: handles dragging the slider.
    function dragSlider(raw) {
      raw = isObj(raw) ? raw : {};
      var row = sliderById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-slider", raw.id, raw.nowMs);
      var phase = raw.phase;
      if (phase !== "start" && phase !== "move" &&
          phase !== "end" && phase !== "cancel")
        return invalid("bad-drag", phase, raw.nowMs);
      if (phase === "cancel") {
        // Cancel reverts to the committed value.
        var was = row.value;
        row.value = row.committed;
        row.dragging = false;
        stats.drags++;
        return { ok: true, id: row.id,
          value: row.value, phase: phase,
          intents: [{ type: "slider-drag",
            id: row.id, phase: phase,
            value: row.value, from: was,
            atMs: num(raw.nowMs) }] };
      }
      var frac = num(raw.fraction);
      if (frac === null && phase !== "end")
        return invalid("bad-drag", null, raw.nowMs);
      var intents = [];
      if (phase === "start") {
        row.dragging = true;
        stats.drags++;
        intents.push({ type: "slider-drag",
          id: row.id, phase: phase, value: row.value,
          from: row.value, atMs: num(raw.nowMs) });
      }
      if (frac !== null) {
        var f = clamp(frac, 0, 1);
        if (row.inverted) f = 1 - f;
        var moved = setSlider({ id: row.id,
          value: row.spec.min + f *
            (row.spec.max - row.spec.min),
          phase: phase === "end" ? "commit"
            : "preview",
          nowMs: raw.nowMs }, "drag");
        intents = intents.concat(moved.intents);
      } else if (phase === "end") {
        row.committed = row.value;
      }
      if (phase === "end") {
        row.dragging = false;
        intents.push({ type: "slider-drag",
          id: row.id, phase: phase, value: row.value,
          from: row.committed, atMs: num(raw.nowMs) });
      }
      return { ok: true, id: row.id,
        value: row.value, phase: phase,
        intents: intents };
    }
    // keyDelta: returns the key delta.
    function keyDelta(sp, row, key) {
      var horiz = !row || row.orientation !==
        "vertical";
      var flip = row && row.inverted ? -1 : 1;
      if (key === (horiz ? "right" : "up"))
        return sp.step * flip;
      if (key === (horiz ? "left" : "down"))
        return -sp.step * flip;
      if (key === "page-up") return sp.step * 10;
      if (key === "page-down") return -sp.step * 10;
      return null;
    }
    // keySlider: returns the key slider.
    function keySlider(raw) {
      raw = isObj(raw) ? raw : {};
      var row = sliderById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-slider", raw.id, raw.nowMs);
      if (raw.key === "home" || raw.key === "end")
        return setSlider({ id: row.id,
          value: raw.key === "home" ? row.spec.min
            : row.spec.max, nowMs: raw.nowMs },
          "keyboard");
      var d = keyDelta(row.spec, row, raw.key);
      if (d === null)
        return invalid("bad-key", raw.key, raw.nowMs);
      return setSlider({ id: row.id,
        value: row.value + d, nowMs: raw.nowMs },
        "keyboard");
    }

    // ---- range (dual thumb) ----
    function defineRange(raw) {
      raw = isObj(raw) ? raw : {};
      var sp = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "") ? spec(raw) : null;
      var marks = sp ? cleanMarks(raw.marks, sp)
        : null;
      if (!sp || !marks)
        return invalid("bad-range", raw.id, raw.nowMs);
      var gapSteps = raw.minGapSteps === undefined
        ? 1 : num(raw.minGapSteps);
      if (gapSteps === null || gapSteps < 0 ||
          gapSteps * sp.step > sp.max - sp.min)
        return invalid("bad-range", raw.id, raw.nowMs);
      if (!rangeById[raw.id] &&
          ranges.length >= MAX_EACH)
        return invalid("ranges-full", raw.id,
          raw.nowMs);
      var gap = tidy(Math.floor(gapSteps) * sp.step);
      var low = snap(sp, num(raw.low) === null
        ? sp.min : raw.low);
      var high = snap(sp, num(raw.high) === null
        ? sp.max : raw.high);
      if (high - low < gap) {
        high = snap(sp, low + gap);
        if (high - low < gap) low = snap(sp,
          high - gap);
      }
      var row = { id: raw.id, spec: sp, marks: marks,
        low: low, high: high, minGap: gap,
        mode: raw.mode === "push" ? "push" : "clamp",
        orientation: raw.orientation === "vertical"
          ? "vertical" : "horizontal",
        inverted: !!raw.inverted,
        activeThumb: "low", dragging: false };
      upsert(ranges, rangeById, row);
      return { ok: true, id: raw.id, low: low,
        high: high, intents: [] };
    }
    // setRange: sets the range.
    function setRange(raw, via) {
      raw = isObj(raw) ? raw : {};
      var row = rangeById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-range", raw.id, raw.nowMs);
      var thumb = raw.thumb === "high" ? "high"
        : raw.thumb === "low" ? "low" : null;
      var v = num(raw.value);
      if (!thumb || v === null)
        return invalid("bad-value", raw.thumb,
          raw.nowMs);
      var fromLow = row.low, fromHigh = row.high;
      var want = snap(row.spec, v);
      if (thumb === "low") {
        if (want > row.high - row.minGap) {
          if (row.mode === "push") {
            row.high = snap(row.spec,
              want + row.minGap);
            if (row.high > row.spec.max)
              row.high = row.spec.max;
            want = snap(row.spec,
              row.high - row.minGap);
          } else want = snap(row.spec,
            row.high - row.minGap);
        }
        row.low = want;
      } else {
        if (want < row.low + row.minGap) {
          if (row.mode === "push") {
            row.low = snap(row.spec,
              want - row.minGap);
            if (row.low < row.spec.min)
              row.low = row.spec.min;
            want = snap(row.spec,
              row.low + row.minGap);
          } else want = snap(row.spec,
            row.low + row.minGap);
        }
        row.high = want;
      }
      row.activeThumb = thumb;
      stats.changes++;
      return { ok: true, id: row.id, low: row.low,
        high: row.high, thumb: thumb,
        intents: [{ type: "range-change", id: row.id,
          low: row.low, high: row.high,
          fromLow: fromLow, fromHigh: fromHigh,
          thumb: thumb, via: via || "program",
          lowText: format(row.spec, row.low),
          highText: format(row.spec, row.high),
          atMs: num(raw.nowMs) }] };
    }
    // keyRange: returns the key range.
    function keyRange(raw) {
      raw = isObj(raw) ? raw : {};
      var row = rangeById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-range", raw.id, raw.nowMs);
      if (raw.key === "tab") {
        row.activeThumb = row.activeThumb === "low"
          ? "high" : "low";
        return { ok: true, id: row.id,
          activeThumb: row.activeThumb, intents: [] };
      }
      var thumb = raw.thumb === "high" ||
          raw.thumb === "low" ? raw.thumb
        : row.activeThumb;
      if (raw.key === "home" || raw.key === "end")
        return setRange({ id: row.id, thumb: thumb,
          value: raw.key === "home" ? row.spec.min
            : row.spec.max, nowMs: raw.nowMs },
          "keyboard");
      var d = keyDelta(row.spec, row, raw.key);
      if (d === null)
        return invalid("bad-key", raw.key, raw.nowMs);
      return setRange({ id: row.id, thumb: thumb,
        value: row[thumb] + d, nowMs: raw.nowMs },
        "keyboard");
    }
    // dragRange: handles dragging the range.
    function dragRange(raw) {
      raw = isObj(raw) ? raw : {};
      var row = rangeById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-range", raw.id, raw.nowMs);
      var frac = num(raw.fraction);
      if (frac === null)
        return invalid("bad-drag", null, raw.nowMs);
      var f = clamp(frac, 0, 1);
      if (row.inverted) f = 1 - f;
      var value = row.spec.min + f *
        (row.spec.max - row.spec.min);
      // Nearest thumb wins; ties go to low.
      var thumb = raw.thumb === "high" ||
          raw.thumb === "low" ? raw.thumb
        : Math.abs(value - row.low) <=
            Math.abs(value - row.high) ? "low"
          : "high";
      return setRange({ id: row.id, thumb: thumb,
        value: value, nowMs: raw.nowMs }, "drag");
    }

    // ---- stepper ----
    function defineStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var sp = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "") ? spec(raw) : null;
      if (!sp)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      if (!stepperById[raw.id] &&
          steppers.length >= MAX_EACH)
        return invalid("steppers-full", raw.id,
          raw.nowMs);
      var value = snap(sp, num(raw.value) === null
        ? sp.min : raw.value);
      var row = { id: raw.id, spec: sp, value: value,
        wrap: !!raw.wrap, holdDir: 0, holdSinceMs: null,
        nextRepeatMs: null };
      upsert(steppers, stepperById, row);
      return { ok: true, id: raw.id, value: value,
        intents: [] };
    }
    // setStepperValue: sets the stepper value.
    function setStepperValue(row, want, via, nowMs) {
      var from = row.value;
      var v = want;
      if (row.wrap) {
        var span = row.spec.max - row.spec.min +
          row.spec.step;
        v = row.spec.min +
          (((want - row.spec.min) % span) + span) %
          span;
      }
      row.value = snap(row.spec, v);
      stats.changes++;
      return { ok: true, id: row.id,
        value: row.value,
        canDecrement: row.wrap ||
          row.value > row.spec.min,
        canIncrement: row.wrap ||
          row.value < row.spec.max,
        intents: [{ type: "stepper-change",
          id: row.id, value: row.value, from: from,
          via: via, valueText: format(row.spec,
            row.value), atMs: num(nowMs) }] };
    }
    // setStepper: sets the stepper.
    function setStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      if (num(raw.value) === null)
        return invalid("bad-value", null, raw.nowMs);
      return setStepperValue(row, raw.value,
        "program", raw.nowMs);
    }
    // stepStepper: steps the stepper.
    function stepStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      var dir = num(raw.direction);
      if (dir === null || dir === 0)
        return invalid("bad-value", null, raw.nowMs);
      var steps = num(raw.steps) === null ? 1
        : clamp(Math.floor(Math.abs(raw.steps)), 1,
            1000);
      return setStepperValue(row,
        row.value + (dir > 0 ? 1 : -1) * steps *
          row.spec.step,
        raw.via === "keyboard" ? "keyboard"
          : "program", raw.nowMs);
    }
    // keyStepper: returns the key stepper.
    function keyStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      if (raw.key === "home" || raw.key === "end")
        return setStepperValue(row,
          raw.key === "home" ? row.spec.min
            : row.spec.max, "keyboard", raw.nowMs);
      var d = keyDelta(row.spec, null, raw.key);
      if (d === null)
        return invalid("bad-key", raw.key, raw.nowMs);
      return setStepperValue(row, row.value + d,
        "keyboard", raw.nowMs);
    }
    // inputStepper: returns the input stepper.
    function inputStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      var text = cleanText(raw.text, 64);
      if (row.spec.unit &&
          text.slice(-row.spec.unit.length) ===
            row.spec.unit)
        text = cleanText(text.slice(0,
          -row.spec.unit.length), 64);
      // Strict: one signed decimal, nothing else.
      if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(text))
        return invalid("bad-input", raw.text,
          raw.nowMs);
      return setStepperValue(row, parseFloat(text),
        "input", raw.nowMs);
    }
    // holdStepper: returns the hold stepper.
    function holdStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row || row.spec.disabled)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      var dir = num(raw.direction), now = num(raw.nowMs);
      if (dir === null || dir === 0 || now === null)
        return invalid("bad-value", null, raw.nowMs);
      row.holdDir = dir > 0 ? 1 : -1;
      row.holdSinceMs = now;
      row.nextRepeatMs = now + 400;
      return stepStepper({ id: row.id,
        direction: row.holdDir, nowMs: now });
    }
    // releaseStepper: releases the stepper.
    function releaseStepper(raw) {
      raw = isObj(raw) ? raw : {};
      var row = stepperById[raw.id];
      if (!row)
        return invalid("bad-stepper", raw.id,
          raw.nowMs);
      row.holdDir = 0;
      row.holdSinceMs = null;
      row.nextRepeatMs = null;
      return { ok: true, id: row.id,
        value: row.value, intents: [] };
    }
    // Hold repeat: 400ms delay, then every 80ms,
    // at most 50 repeats per tick (caller clock).
    function tick(nowMs) {
      var now = num(nowMs);
      if (now === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      var intents = [];
      steppers.forEach(function (row) {
        if (!row.holdDir || row.spec.disabled ||
            row.nextRepeatMs === null) return;
        var n = 0;
        while (now >= row.nextRepeatMs && n < 50) {
          var r = stepStepper({ id: row.id,
            direction: row.holdDir, nowMs: now });
          r.intents[0].via = "repeat";
          intents = intents.concat(r.intents);
          stats.repeats++;
          row.nextRepeatMs += 80;
          n++;
          if (!row.wrap &&
              ((row.holdDir > 0 &&
                row.value >= row.spec.max) ||
               (row.holdDir < 0 &&
                row.value <= row.spec.min))) {
            row.holdDir = 0;
            row.nextRepeatMs = null;
            break;
          }
        }
        if (row.nextRepeatMs !== null &&
            now >= row.nextRepeatMs)
          row.nextRepeatMs = now + 80;
      });
      return { ok: true, intents: intents };
    }

    (Array.isArray(opts.sliders) ? opts.sliders : [])
      .forEach(defineSlider);
    (Array.isArray(opts.ranges) ? opts.ranges : [])
      .forEach(defineRange);
    (Array.isArray(opts.steppers) ? opts.steppers : [])
      .forEach(defineStepper);

    // view: builds the read-only view of the current state.
    // UI: slider range stepper surface descriptor/view.
    function view() {
      return {
        sliders: sliders.map(function (r) {
          return { id: r.id, label: r.spec.label,
            min: r.spec.min, max: r.spec.max,
            step: r.spec.step, value: r.value,
            committed: r.committed,
            percent: percent(r.spec, r.value),
            valueText: format(r.spec, r.value),
            marks: clone(r.marks),
            orientation: r.orientation,
            inverted: r.inverted,
            disabled: r.spec.disabled,
            dragging: r.dragging };
        }),
        ranges: ranges.map(function (r) {
          return { id: r.id, label: r.spec.label,
            min: r.spec.min, max: r.spec.max,
            step: r.spec.step, low: r.low,
            high: r.high, minGap: r.minGap,
            mode: r.mode,
            lowPercent: percent(r.spec, r.low),
            highPercent: percent(r.spec, r.high),
            lowText: format(r.spec, r.low),
            highText: format(r.spec, r.high),
            marks: clone(r.marks),
            orientation: r.orientation,
            inverted: r.inverted,
            disabled: r.spec.disabled,
            activeThumb: r.activeThumb };
        }),
        steppers: steppers.map(function (r) {
          return { id: r.id, label: r.spec.label,
            min: r.spec.min, max: r.spec.max,
            step: r.spec.step, value: r.value,
            valueText: format(r.spec, r.value),
            wrap: r.wrap, disabled: r.spec.disabled,
            canDecrement: r.wrap ||
              r.value > r.spec.min,
            canIncrement: r.wrap ||
              r.value < r.spec.max,
            holding: r.holdDir !== 0 };
        }),
        stats: { changes: stats.changes,
          drags: stats.drags, repeats: stats.repeats,
          invalid: stats.invalid } };
    }
    // snapRows: snaps the rows.
    function snapRows(list, extra) {
      return list.map(function (r) {
        var row = { id: r.id, min: r.spec.min,
          max: r.spec.max, step: r.spec.step,
          decimals: r.spec.decimals,
          unit: r.spec.unit, label: r.spec.label,
          disabled: r.spec.disabled };
        extra(row, r);
        return row;
      });
    }
    return {
      defineSlider: defineSlider, setSlider: setSlider,
      dragSlider: dragSlider, keySlider: keySlider,
      defineRange: defineRange, setRange: setRange,
      keyRange: keyRange, dragRange: dragRange,
      defineStepper: defineStepper,
      setStepper: setStepper, stepStepper: stepStepper,
      keyStepper: keyStepper, inputStepper: inputStepper,
      holdStepper: holdStepper,
      releaseStepper: releaseStepper,
      tick: tick, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: slider range stepper surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.sliders.forEach(function (s) {
          kids.push({ kind: "label",
            label: (s.label || s.id) + ": " +
              s.valueText });
          kids.push({ kind: "button",
            id: "slider:" + s.id + ":dec",
            label: "-", icon: "star", ghost: true,
            disabled: s.disabled });
          kids.push({ kind: "button",
            id: "slider:" + s.id + ":inc",
            label: "+", icon: "star", ghost: true,
            disabled: s.disabled });
        });
        v.ranges.forEach(function (r) {
          kids.push({ kind: "label",
            label: (r.label || r.id) + ": " +
              r.lowText + " to " + r.highText });
        });
        v.steppers.forEach(function (s) {
          kids.push({ kind: "button",
            id: "stepper:" + s.id + ":dec",
            label: "-", icon: "star", ghost: true,
            disabled: s.disabled || !s.canDecrement });
          kids.push({ kind: "label",
            label: (s.label || s.id) + ": " +
              s.valueText });
          kids.push({ kind: "button",
            id: "stepper:" + s.id + ":inc",
            label: "+", icon: "star", ghost: true,
            disabled: s.disabled || !s.canIncrement });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No slider/range/stepper" });
        return { kind: "panel",
          id: "slider-range-stepper",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sliders: snapRows(sliders, function (row, r) {
            row.value = r.committed;
            row.marks = clone(r.marks);
            row.orientation = r.orientation;
            row.inverted = r.inverted;
          }),
          ranges: snapRows(ranges, function (row, r) {
            row.low = r.low; row.high = r.high;
            row.minGapSteps = r.spec.step
              ? Math.round(r.minGap / r.spec.step) : 0;
            row.mode = r.mode;
            row.marks = clone(r.marks);
            row.orientation = r.orientation;
            row.inverted = r.inverted;
          }),
          steppers: snapRows(steppers,
            function (row, r) {
              row.value = r.value; row.wrap = r.wrap;
            }),
          // drag preview/hold/focus never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.sliders) ||
            !Array.isArray(snap.ranges) ||
            !Array.isArray(snap.steppers))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createSliderRangeStepper({
          sliders: snap.sliders, ranges: snap.ranges,
          steppers: snap.steppers });
        var fs = fresh.snapshot();
        sliders = []; ranges = []; steppers = [];
        sliderById = Object.create(null);
        rangeById = Object.create(null);
        stepperById = Object.create(null);
        fs.sliders.forEach(defineSlider);
        fs.ranges.forEach(defineRange);
        fs.steppers.forEach(defineStepper);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, sliders: sliders.length,
          ranges: ranges.length,
          steppers: steppers.length };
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
  return { createSliderRangeStepper:
    createSliderRangeStepper };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SliderRangeStepper;
if (typeof globalThis !== "undefined")
  globalThis.SliderRangeStepper = SliderRangeStepper;
