// Progress / spinner / skeleton model
// (tok-ui 0.99.42): pure JS, ES5, require()s
// nothing. Three loading widgets as data in one
// model: progress bars (determinate percent +
// caller-clock rate/ETA, indeterminate sweep,
// complete/error exactly once per run), spinners
// (show-delay so fast work never flashes, angle
// from the caller clock, reduced-motion parks
// the angle), and skeletons (capped placeholder
// blocks, shimmer phase, loading timeout named
// once). The host paints; elapsed clocks, angles
// and shimmer phase never snapshot -- a restored
// loading widget restarts its clock on first tick.
var ProgressSpinnerSkeleton = (function () {
  var MAX_EACH = 32, MAX_BLOCKS = 64;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var BLOCK_KINDS = { text: 1, title: 1, avatar: 1,
    image: 1, rect: 1, button: 1 };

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
  // tidy: returns the tidy.
  function tidy(v) {
    return Math.round(v * 1000) / 1000;
  }

  // createProgressSpinnerSkeleton: creates the progress spinner skeleton
  // model with validated state and intents.
  function createProgressSpinnerSkeleton(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var bars = [], spinners = [], skeletons = [];
    var barById = Object.create(null);
    var spinById = Object.create(null);
    var skelById = Object.create(null);
    var stats = { updates: 0, completes: 0,
      errors: 0, timeouts: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "loading-invalid",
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

    // ---- progress ----
    function defineProgress(raw) {
      raw = isObj(raw) ? raw : {};
      var max = raw.max === undefined ? 100
        : num(raw.max);
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || max === null ||
          !(max > 0) || max > 1e12)
        return invalid("bad-progress", raw.id,
          raw.nowMs);
      if (!barById[raw.id] && bars.length >= MAX_EACH)
        return invalid("progress-full", raw.id,
          raw.nowMs);
      var value = clamp(num(raw.value) || 0, 0, max);
      var state = raw.state === "complete" ||
          raw.state === "error" ||
          raw.state === "paused" ? raw.state
        : "active";
      if (value >= max && state === "active")
        state = "complete";
      var row = { id: raw.id,
        label: cleanText(raw.label, 64), max: max,
        value: value,
        indeterminate: !!raw.indeterminate &&
          state === "active",
        state: state,
        message: cleanText(raw.message, 160),
        showPercent: raw.showPercent === undefined
          ? true : !!raw.showPercent,
        startedAtMs: null, startValue: value,
        announced: state === "complete" ||
          state === "error" };
      upsert(bars, barById, row);
      return { ok: true, id: raw.id, value: value,
        state: state, intents: [] };
    }
    // barView: returns the bar view.
    function barView(r, now) {
      var pct = r.indeterminate ? null
        : tidy(r.value / r.max * 100);
      var etaMs = null, rate = null;
      if (!r.indeterminate && r.state === "active" &&
          r.startedAtMs !== null && now !== null &&
          now > r.startedAtMs &&
          r.value > r.startValue) {
        rate = tidy((r.value - r.startValue) /
          (now - r.startedAtMs) * 1000);
        if (rate > 0)
          etaMs = Math.round((r.max - r.value) /
            rate * 1000);
      }
      return { id: r.id, label: r.label, max: r.max,
        value: r.value, percent: pct,
        indeterminate: r.indeterminate,
        state: r.state, message: r.message,
        showPercent: r.showPercent,
        percentText: pct === null ? ""
          : Math.floor(pct) + "%",
        ratePerSec: rate, etaMs: etaMs };
    }
    // updateProgress: updates the progress.
    function updateProgress(raw) {
      raw = isObj(raw) ? raw : {};
      var row = barById[raw.id];
      if (!row)
        return invalid("bad-progress", raw.id,
          raw.nowMs);
      var now = num(raw.nowMs);
      var intents = [];
      if (raw.reset) {
        row.value = 0;
        row.state = "active";
        row.announced = false;
        row.startedAtMs = now;
        row.startValue = 0;
        row.message = cleanText(raw.message, 160);
      }
      if (raw.indeterminate !== undefined)
        row.indeterminate = !!raw.indeterminate &&
          row.state === "active";
      if (num(raw.value) !== null) {
        if (row.startedAtMs === null && now !== null) {
          row.startedAtMs = now;
          row.startValue = row.value;
        }
        row.value = clamp(raw.value, 0, row.max);
        row.indeterminate = false;
        if (row.state === "paused")
          row.state = "active";
      }
      if (typeof raw.message === "string")
        row.message = cleanText(raw.message, 160);
      if (raw.state === "paused" &&
          row.state === "active")
        row.state = "paused";
      else if (raw.state === "active" &&
          row.state === "paused") {
        row.state = "active";
        row.startedAtMs = now;
        row.startValue = row.value;
      }
      stats.updates++;
      var view = barView(row, now);
      intents.push({ type: "progress-change",
        id: row.id, value: row.value, max: row.max,
        percent: view.percent,
        indeterminate: row.indeterminate,
        state: row.state, message: row.message,
        etaMs: view.etaMs, atMs: now });
      if (raw.state === "error" && !row.announced) {
        row.state = "error";
        row.indeterminate = false;
        row.announced = true;
        stats.errors++;
        intents.push({ type: "progress-error",
          id: row.id, value: row.value,
          percent: barView(row, now).percent,
          message: row.message, atMs: now });
      } else if (row.value >= row.max &&
          row.state === "active" && !row.announced) {
        row.state = "complete";
        row.announced = true;
        stats.completes++;
        intents.push({ type: "progress-complete",
          id: row.id, value: row.value,
          percent: 100, message: row.message,
          atMs: now });
      }
      return { ok: true, id: row.id,
        value: row.value, state: row.state,
        percent: barView(row, now).percent,
        etaMs: view.etaMs, intents: intents };
    }

    // ---- spinner ----
    function defineSpinner(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-spinner", raw.id,
          raw.nowMs);
      if (!spinById[raw.id] &&
          spinners.length >= MAX_EACH)
        return invalid("spinners-full", raw.id,
          raw.nowMs);
      var period = num(raw.periodMs);
      var delay = num(raw.showDelayMs);
      var size = ["xs", "sm", "md", "lg", "xl"]
        .indexOf(raw.size) >= 0 ? raw.size : "md";
      var row = { id: raw.id,
        label: cleanText(raw.label, 64) || "Loading",
        size: size,
        periodMs: period === null ? 900
          : clamp(Math.floor(period), 100, 10000),
        showDelayMs: delay === null ? 150
          : clamp(Math.floor(delay), 0, 10000),
        reducedMotion: !!raw.reducedMotion,
        active: !!raw.active, startedAtMs: null,
        visible: false };
      upsert(spinners, spinById, row);
      return { ok: true, id: raw.id,
        active: row.active, intents: [] };
    }
    // spinAngle: returns the spin angle.
    function spinAngle(r, now) {
      if (!r.visible || r.reducedMotion ||
          r.startedAtMs === null || now === null)
        return 0;
      var elapsed = Math.max(0, now - r.startedAtMs -
        r.showDelayMs);
      return Math.floor(elapsed % r.periodMs /
        r.periodMs * 360);
    }
    // setSpinner: sets the spinner.
    function setSpinner(raw) {
      raw = isObj(raw) ? raw : {};
      var row = spinById[raw.id];
      if (!row)
        return invalid("bad-spinner", raw.id,
          raw.nowMs);
      var now = num(raw.nowMs);
      var intents = [];
      if (raw.reducedMotion !== undefined)
        row.reducedMotion = !!raw.reducedMotion;
      if (raw.active !== undefined) {
        var want = !!raw.active;
        if (want && !row.active) {
          row.active = true;
          row.startedAtMs = now;
          row.visible = row.showDelayMs === 0;
          if (row.visible)
            intents.push({ type: "spinner-state",
              id: row.id, active: true, visible: true,
              label: row.label, atMs: now });
        } else if (!want && row.active) {
          var wasVisible = row.visible;
          row.active = false;
          row.visible = false;
          row.startedAtMs = null;
          // Fast work that never showed stays silent.
          if (wasVisible)
            intents.push({ type: "spinner-state",
              id: row.id, active: false,
              visible: false, label: row.label,
              atMs: now });
        }
      }
      return { ok: true, id: row.id,
        active: row.active, visible: row.visible,
        angle: spinAngle(row, now), intents: intents };
    }

    // ---- skeleton ----
    function cleanBlocks(raw) {
      if (!Array.isArray(raw) || !raw.length ||
          raw.length > MAX_BLOCKS) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var b = raw[i];
        if (!isObj(b) || !ID_RE.test(b.id || "") ||
            seen[b.id] || !BLOCK_KINDS[b.kind])
          return null;
        seen[b.id] = true;
        var lines = num(b.lines);
        var width = num(b.widthPct);
        out.push({ id: b.id, kind: b.kind,
          lines: b.kind === "text"
            ? clamp(Math.floor(lines || 1), 1, 12)
            : 1,
          widthPct: width === null ? 100
            : clamp(Math.round(width), 5, 100) });
      }
      return out;
    }
    // defineSkeleton: returns the define skeleton.
    function defineSkeleton(raw) {
      raw = isObj(raw) ? raw : {};
      var blocks = !hasSecret(raw, 0) &&
          ID_RE.test(raw.id || "")
        ? cleanBlocks(raw.blocks) : null;
      if (!blocks)
        return invalid("bad-skeleton", raw.id,
          raw.nowMs);
      if (!skelById[raw.id] &&
          skeletons.length >= MAX_EACH)
        return invalid("skeletons-full", raw.id,
          raw.nowMs);
      var timeout = num(raw.timeoutMs);
      var row = { id: raw.id,
        label: cleanText(raw.label, 64) || "Loading",
        blocks: blocks,
        state: raw.state === "ready" ? "ready"
          : "loading",
        timeoutMs: timeout === null ? 15000
          : clamp(Math.floor(timeout), 0, 300000),
        reducedMotion: !!raw.reducedMotion,
        startedAtMs: null, timedOut: false };
      upsert(skeletons, skelById, row);
      return { ok: true, id: raw.id, state: row.state,
        blocks: blocks.length, intents: [] };
    }
    // setSkeleton: sets the skeleton.
    function setSkeleton(raw) {
      raw = isObj(raw) ? raw : {};
      var row = skelById[raw.id];
      if (!row)
        return invalid("bad-skeleton", raw.id,
          raw.nowMs);
      var now = num(raw.nowMs);
      var want = raw.state === "ready" ? "ready"
        : raw.state === "loading" ? "loading" : null;
      if (!want)
        return invalid("bad-state", raw.state,
          raw.nowMs);
      var intents = [];
      if (want !== row.state) {
        row.state = want;
        row.startedAtMs = want === "loading" ? now
          : null;
        if (want === "loading") row.timedOut = false;
        intents.push({ type: "skeleton-state",
          id: row.id, state: want,
          blocks: row.blocks.length, atMs: now });
      }
      return { ok: true, id: row.id, state: row.state,
        intents: intents };
    }
    // Caller clock: spinner show-delay crossing and
    // skeleton timeout fire once; angles/phases are
    // read from view(nowMs), never pushed per frame.
    function tick(nowMs) {
      var now = num(nowMs);
      if (now === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      var intents = [];
      spinners.forEach(function (r) {
        if (!r.active) return;
        if (r.startedAtMs === null) {
          r.startedAtMs = now;
          return;
        }
        if (!r.visible &&
            now - r.startedAtMs >= r.showDelayMs) {
          r.visible = true;
          intents.push({ type: "spinner-state",
            id: r.id, active: true, visible: true,
            label: r.label, atMs: now });
        }
      });
      skeletons.forEach(function (r) {
        if (r.state !== "loading") return;
        if (r.startedAtMs === null) {
          r.startedAtMs = now;
          return;
        }
        if (r.timeoutMs > 0 && !r.timedOut &&
            now - r.startedAtMs >= r.timeoutMs) {
          r.timedOut = true;
          stats.timeouts++;
          intents.push({ type: "skeleton-state",
            id: r.id, state: "timeout",
            blocks: r.blocks.length, atMs: now });
        }
      });
      return { ok: true, intents: intents };
    }

    (Array.isArray(opts.progress) ? opts.progress : [])
      .forEach(defineProgress);
    (Array.isArray(opts.spinners) ? opts.spinners : [])
      .forEach(defineSpinner);
    (Array.isArray(opts.skeletons) ? opts.skeletons
      : []).forEach(defineSkeleton);

    // view: builds the read-only view of the current state.
    // UI: progress spinner skeleton surface descriptor/view.
    function view(nowMs) {
      var now = num(nowMs);
      return {
        progress: bars.map(function (r) {
          return barView(r, now);
        }),
        spinners: spinners.map(function (r) {
          return { id: r.id, label: r.label,
            size: r.size, periodMs: r.periodMs,
            showDelayMs: r.showDelayMs,
            reducedMotion: r.reducedMotion,
            active: r.active, visible: r.visible,
            angle: spinAngle(r, now) };
        }),
        skeletons: skeletons.map(function (r) {
          var phase = 0;
          if (r.state === "loading" &&
              !r.reducedMotion &&
              r.startedAtMs !== null && now !== null)
            phase = tidy(((now - r.startedAtMs) %
              1600) / 1600);
          return { id: r.id, label: r.label,
            blocks: clone(r.blocks), state: r.state,
            timeoutMs: r.timeoutMs,
            reducedMotion: r.reducedMotion,
            timedOut: r.timedOut, shimmer: phase };
        }),
        stats: { updates: stats.updates,
          completes: stats.completes,
          errors: stats.errors,
          timeouts: stats.timeouts,
          invalid: stats.invalid } };
    }
    return {
      defineProgress: defineProgress,
      updateProgress: updateProgress,
      defineSpinner: defineSpinner,
      setSpinner: setSpinner,
      defineSkeleton: defineSkeleton,
      setSkeleton: setSkeleton,
      tick: tick, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: progress spinner skeleton surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.progress.forEach(function (p) {
          kids.push({ kind: "label",
            label: (p.label || p.id) + ": " +
              (p.indeterminate ? "working"
                : p.percentText) +
              (p.state === "active" ? ""
                : " (" + p.state + ")") });
        });
        v.spinners.forEach(function (s) {
          if (s.visible)
            kids.push({ kind: "label",
              label: s.label + "..." });
        });
        v.skeletons.forEach(function (s) {
          if (s.state === "loading")
            kids.push({ kind: "label",
              label: s.label + " (" +
                s.blocks.length + " blocks)" });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "Nothing loading" });
        return { kind: "panel",
          id: "progress-spinner-skeleton",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          progress: bars.map(function (r) {
            return { id: r.id, label: r.label,
              max: r.max, value: r.value,
              indeterminate: r.indeterminate,
              state: r.state, message: r.message,
              showPercent: r.showPercent };
          }),
          spinners: spinners.map(function (r) {
            return { id: r.id, label: r.label,
              size: r.size, periodMs: r.periodMs,
              showDelayMs: r.showDelayMs,
              reducedMotion: r.reducedMotion,
              active: r.active };
          }),
          skeletons: skeletons.map(function (r) {
            return { id: r.id, label: r.label,
              blocks: clone(r.blocks),
              state: r.state, timeoutMs: r.timeoutMs,
              reducedMotion: r.reducedMotion };
          }),
          // clocks/angles/shimmer never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.progress) ||
            !Array.isArray(snap.spinners) ||
            !Array.isArray(snap.skeletons))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createProgressSpinnerSkeleton({
          progress: snap.progress,
          spinners: snap.spinners,
          skeletons: snap.skeletons });
        var fs = fresh.snapshot();
        bars = []; spinners = []; skeletons = [];
        barById = Object.create(null);
        spinById = Object.create(null);
        skelById = Object.create(null);
        fs.progress.forEach(defineProgress);
        fs.spinners.forEach(defineSpinner);
        fs.skeletons.forEach(defineSkeleton);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, progress: bars.length,
          spinners: spinners.length,
          skeletons: skeletons.length };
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
  return { createProgressSpinnerSkeleton:
    createProgressSpinnerSkeleton };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ProgressSpinnerSkeleton;
if (typeof globalThis !== "undefined")
  globalThis.ProgressSpinnerSkeleton =
    ProgressSpinnerSkeleton;
