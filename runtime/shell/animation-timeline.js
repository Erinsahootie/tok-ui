// Animation / timeline easing model (tok-ui
// 0.99.25): pure JS, ES5, require()s nothing.
// Deterministic: the caller owns the clock
// (nowMs passed in, no Date/RNG reads), sampling
// a position is a pure function of the tracks,
// and every emitted value is rounded to 6dp so
// the same inputs always paint the same frame.
// Tracks animate one numeric property through
// keyframes; each keyframe carries the easing
// used to reach the next one (named easings or
// a validated cubic-bezier). The host paints
// animation-frame intents and answers
// animation-finished / -looped / -cancelled.
// Reduced motion is a setting, not a host guess:
// when on, playback lands on the final frame at
// once. Playing state never snapshots -- a
// restored timeline is paused at its position.
var AnimationTimeline = (function () {
  var MAX_TRACKS = 64;
  var MAX_KEYFRAMES = 64;
  var MAX_DURATION_MS = 3600000;
  var MAX_DELAY_MS = 60000;
  var MAX_VALUE = 1e9;
  var DIRECTIONS = ["normal", "reverse",
    "alternate", "alternate-reverse"];
  var FILLS = ["none", "forwards", "backwards",
    "both"];
  var EASINGS = ["linear", "ease-in-quad",
    "ease-out-quad", "ease-in-out-quad",
    "ease-in-cubic", "ease-out-cubic",
    "ease-in-out-cubic", "step-start",
    "step-end", "cubic-bezier"];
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
  // round6: rounds a number to six decimal places.
  function round6(v) {
    var r = Math.round(v * 1e6) / 1e6;
    return r === 0 ? 0 : r; // never -0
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

  // Easing evaluation, t in [0,1]. cubic-bezier
  // solves x(u)=t by fixed 24-step bisection --
  // no iteration count depends on the input, so
  // results are bit-stable across hosts.
  function bezierAxis(u, a, b) {
    var w = 1 - u;
    return 3 * w * w * u * a + 3 * w * u * u * b +
      u * u * u;
  }
  // ease: eases.
  function ease(name, t, points) {
    t = clamp(t, 0, 1);
    if (name === "linear") return t;
    if (name === "step-start") return t > 0 ? 1 : 0;
    if (name === "step-end") return t >= 1 ? 1 : 0;
    if (name === "ease-in-quad") return t * t;
    if (name === "ease-out-quad")
      return 1 - (1 - t) * (1 - t);
    if (name === "ease-in-out-quad")
      return t < 0.5 ? 2 * t * t
        : 1 - Math.pow(-2 * t + 2, 2) / 2;
    if (name === "ease-in-cubic") return t * t * t;
    if (name === "ease-out-cubic")
      return 1 - Math.pow(1 - t, 3);
    if (name === "ease-in-out-cubic")
      return t < 0.5 ? 4 * t * t * t
        : 1 - Math.pow(-2 * t + 2, 3) / 2;
    if (name === "cubic-bezier" && points) {
      var lo = 0, hi = 1, u = t, i;
      for (i = 0; i < 24; i++) {
        u = (lo + hi) / 2;
        if (bezierAxis(u, points[0], points[2]) < t)
          lo = u;
        else hi = u;
      }
      return bezierAxis(u, points[1], points[3]);
    }
    return t;
  }
  // validEasing: reports whether it is valid the easing.
  function validEasing(raw) {
    if (typeof raw === "string")
      return EASINGS.indexOf(raw) >= 0 &&
        raw !== "cubic-bezier"
        ? { name: raw, points: null } : null;
    if (isObj(raw) && raw.name === "cubic-bezier" &&
        Array.isArray(raw.points) &&
        raw.points.length === 4) {
      var p = raw.points.map(num);
      if (p.indexOf(null) >= 0) return null;
      // CSS rule: x control points in [0,1] so
      // x(u) stays monotonic; y may overshoot,
      // capped so a track cannot fling values.
      if (p[0] < 0 || p[0] > 1 || p[2] < 0 ||
          p[2] > 1 || p[1] < -2 || p[1] > 2 ||
          p[3] < -2 || p[3] > 2) return null;
      return { name: "cubic-bezier", points: p };
    }
    return null;
  }

  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = { reducedMotion: false, loop: false,
      playbackRate: 1 };
    if (base) Object.keys(out).forEach(function (k) {
      out[k] = base[k];
    });
    if (raw === undefined)
      return { settings: out, errors: [] };
    if (!isObj(raw) || hasSecret(raw, 0))
      return { settings: null,
        errors: ["bad-settings"] };
    var errors = [];
    Object.keys(raw).forEach(function (k) {
      var v = raw[k];
      if (k === "reducedMotion" || k === "loop") {
        if (typeof v === "boolean") out[k] = v;
        else errors.push("bad-" + k);
      } else if (k === "playbackRate") {
        if (num(v) !== null && v >= 0.1 && v <= 4)
          out[k] = v;
        else errors.push("out-of-range:" + k);
      } else errors.push("unknown-setting:" + k);
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createAnimationTimeline: creates the animation timeline model with
  // validated state and intents.
  function createAnimationTimeline(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings ||
      validateSettings(undefined, null).settings;
    var tracks = Object.create(null);
    var order = [];
    var positionMs = 0;   // timeline position
    var playing = false;
    var anchorMs = null;  // caller clock at play()
    var anchorPos = 0;    // position at anchorMs
    var finished = false;
    var loopCount = 0;
    var stats = { frames: 0, finishes: 0,
      loops: 0, cancels: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneTrack: tracks the clone.
    function cloneTrack(t) {
      return { id: t.id, property: t.property,
        durationMs: t.durationMs, delayMs: t.delayMs,
        iterations: t.iterations,
        direction: t.direction, fill: t.fill,
        keyframes: t.keyframes.map(function (k) {
          return { offset: k.offset, value: k.value,
            easing: k.points
              ? { name: k.easing,
                  points: k.points.slice() }
              : k.easing };
        }) };
    }
    // normalizeTrack: normalizes the track.
    function normalizeTrack(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      var property = text(raw.property, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id) ||
          !/^[a-z][a-zA-Z0-9-]*$/.test(property))
        return null;
      var duration = num(raw.durationMs);
      if (duration === null || duration < 1 ||
          duration > MAX_DURATION_MS) return null;
      var delay = raw.delayMs === undefined ? 0
        : num(raw.delayMs);
      if (delay === null || delay < 0 ||
          delay > MAX_DELAY_MS) return null;
      // iterations: 1..100, or -1 for infinite.
      var iterations = raw.iterations === undefined
        ? 1 : num(raw.iterations);
      if (iterations === null ||
          (iterations !== -1 &&
            (iterations < 1 || iterations > 100 ||
              Math.floor(iterations) !== iterations)))
        return null;
      var direction = raw.direction === undefined
        ? "normal" : raw.direction;
      var fill = raw.fill === undefined
        ? "forwards" : raw.fill;
      if (DIRECTIONS.indexOf(direction) < 0 ||
          FILLS.indexOf(fill) < 0) return null;
      if (!Array.isArray(raw.keyframes) ||
          raw.keyframes.length < 2 ||
          raw.keyframes.length > MAX_KEYFRAMES)
        return null;
      var frames = [], i, k, e;
      for (i = 0; i < raw.keyframes.length; i++) {
        k = raw.keyframes[i];
        if (!isObj(k)) return null;
        var offset = num(k.offset);
        var value = num(k.value);
        if (offset === null || offset < 0 ||
            offset > 1 || value === null ||
            Math.abs(value) > MAX_VALUE) return null;
        e = validEasing(k.easing === undefined
          ? "linear" : k.easing);
        if (!e) return null;
        frames.push({ offset: offset, value: value,
          easing: e.name, points: e.points });
      }
      frames.sort(function (a, b) {
        return a.offset - b.offset;
      });
      // Duplicate offsets would make the segment
      // choice ambiguous; refuse the track.
      for (i = 1; i < frames.length; i++)
        if (frames[i].offset === frames[i - 1].offset)
          return null;
      return { id: id, property: property,
        durationMs: Math.floor(duration),
        delayMs: Math.floor(delay),
        iterations: iterations, direction: direction,
        fill: fill, keyframes: frames };
    }
    // addTrack: adds the track.
    function addTrack(raw) {
      var t = normalizeTrack(raw);
      if (!t) return { ok: false, error: "bad-track" };
      if (tracks[t.id])
        return { ok: false, error: "duplicate-id",
          id: t.id };
      if (order.length >= MAX_TRACKS)
        return { ok: false, error: "too-many-tracks",
          cap: MAX_TRACKS };
      tracks[t.id] = t;
      order.push(t.id);
      return { ok: true, track: cloneTrack(t) };
    }
    // removeTrack: removes the track.
    function removeTrack(id) {
      if (!tracks[id])
        return { ok: false, error: "unknown-track" };
      delete tracks[id];
      order = order.filter(function (o) {
        return o !== id;
      });
      return { ok: true, id: id };
    }

    // Total finite length, or null when any track
    // loops forever (timeline never finishes).
    function totalMs() {
      var total = 0;
      for (var i = 0; i < order.length; i++) {
        var t = tracks[order[i]];
        if (t.iterations === -1) return null;
        total = Math.max(total, t.delayMs +
          t.durationMs * t.iterations);
      }
      return total;
    }
    // directed: returns the directed.
    function directed(t, iteration, frac) {
      var odd = iteration % 2 === 1;
      if (t.direction === "reverse") return 1 - frac;
      if (t.direction === "alternate")
        return odd ? 1 - frac : frac;
      if (t.direction === "alternate-reverse")
        return odd ? frac : 1 - frac;
      return frac;
    }
    // valueAt: returns the value at.
    function valueAt(t, progress) {
      var frames = t.keyframes;
      if (progress <= frames[0].offset)
        return frames[0].value;
      var last = frames[frames.length - 1];
      if (progress >= last.offset) return last.value;
      for (var i = 0; i < frames.length - 1; i++) {
        var a = frames[i], b = frames[i + 1];
        if (progress >= a.offset &&
            progress <= b.offset) {
          // local: returns the local.
          var local = (progress - a.offset) /
            (b.offset - a.offset);
          var eased = ease(a.easing, local, a.points);
          return a.value + (b.value - a.value) * eased;
        }
      }
      return last.value;
    }
    // Pure sample of one track at a timeline
    // position; null when fill leaves it unpainted
    // (before delay / after end with fill none).
    function sampleTrack(t, posMs) {
      var local = posMs - t.delayMs;
      if (local < 0) {
        if (t.fill === "backwards" ||
            t.fill === "both")
          return { value: round6(valueAt(t,
              directed(t, 0, 0))),
            progress: round6(directed(t, 0, 0)),
            phase: "before" };
        return null;
      }
      var span = t.durationMs *
        (t.iterations === -1 ? Infinity
          : t.iterations);
      if (local >= span) {
        if (t.fill === "forwards" || t.fill === "both") {
          var endProgress = directed(t,
            t.iterations - 1, 1);
          return { value: round6(valueAt(t,
              endProgress)),
            progress: round6(endProgress),
            phase: "after" };
        }
        return null;
      }
      var iteration = Math.floor(local /
        t.durationMs);
      // frac: returns the frac.
      var frac = (local - iteration * t.durationMs) /
        t.durationMs;
      var progress = directed(t, iteration, frac);
      return { value: round6(valueAt(t, progress)),
        progress: round6(progress), phase: "active",
        iteration: iteration };
    }
    // sample: samples.
    function sample(posMs) {
      var pos = num(posMs);
      if (pos === null || pos < 0)
        return { ok: false, error: "bad-position",
          values: [] };
      var values = [];
      order.forEach(function (id) {
        var t = tracks[id];
        var s = sampleTrack(t, pos);
        if (s) values.push({ trackId: id,
          property: t.property, value: s.value,
          progress: s.progress, phase: s.phase });
      });
      return { ok: true, positionMs: round6(pos),
        values: values };
    }
    // frameIntent: returns the frame intent.
    function frameIntent(posMs, nowMs) {
      stats.frames++;
      return { type: "animation-frame",
        positionMs: round6(posMs),
        values: sample(posMs).values, atMs: nowMs };
    }
    // setSettings: applies validated settings.
    function setSettings(raw) {
      var v = validateSettings(raw, settings);
      if (!v.settings)
        return { ok: false, errors: v.errors };
      settings = v.settings;
      return { ok: true, settings: view().settings,
        intents: [] };
    }
    // play: plays.
    function play(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (!order.length)
        return { ok: false, error: "no-tracks",
          intents: [] };
      if (finished) { // replay from the start
        positionMs = 0;
        finished = false;
        loopCount = 0;
      }
      if (settings.reducedMotion) {
        // Land on the final frame (or, for an
        // infinite timeline, one full cycle end)
        // and finish in the same call.
        var total = totalMs();
        var end = total === null
          ? Math.max.apply(null, order.map(
              function (id) {
                var t = tracks[id];
                return t.delayMs + t.durationMs;
              }))
          : total;
        positionMs = end;
        playing = false;
        finished = true;
        stats.finishes++;
        emit({ event: "animation-finished",
          reducedMotion: true });
        return { ok: true, reducedMotion: true,
          positionMs: end, intents: [
            frameIntent(end, nowMs),
            { type: "animation-finished",
              positionMs: end, reducedMotion: true,
              atMs: nowMs }] };
      }
      playing = true;
      anchorMs = nowMs;
      anchorPos = positionMs;
      return { ok: true, playing: true,
        positionMs: positionMs,
        intents: [frameIntent(positionMs, nowMs)] };
    }
    // pause: pauses.
    function pause(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (playing)
        positionMs = anchorPos +
          (nowMs - anchorMs) * settings.playbackRate;
      playing = false;
      anchorMs = null;
      return { ok: true, playing: false,
        positionMs: round6(positionMs), intents: [] };
    }
    // seek: seeks in.
    function seek(raw) {
      raw = isObj(raw) ? raw : {};
      var pos = num(raw.positionMs);
      var nowMs = num(raw.nowMs);
      if (pos === null || pos < 0 || nowMs === null)
        return { ok: false, error: "bad-seek",
          intents: [] };
      var total = totalMs();
      positionMs = total === null ? pos
        : Math.min(pos, total);
      finished = total !== null &&
        positionMs >= total;
      if (playing) {
        anchorMs = nowMs;
        anchorPos = positionMs;
      }
      return { ok: true,
        positionMs: round6(positionMs),
        intents: [frameIntent(positionMs, nowMs)] };
    }
    // cancel: cancels.
    function cancel(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      var was = playing;
      playing = false;
      anchorMs = null;
      positionMs = 0;
      finished = false;
      loopCount = 0;
      stats.cancels++;
      return { ok: true, wasPlaying: was,
        intents: [{ type: "animation-cancelled",
          reason: text(raw.reason, 32) || "manual",
          atMs: nowMs }] };
    }
    // Advance on the caller clock. Emits one frame
    // intent per tick while playing, a looped
    // intent per whole-timeline cycle crossed
    // (settings.loop, finite timelines only;
    // per-track iteration
    // is in sample()), and finished exactly once.
    function tick(nowMs) {
      var at = num(nowMs);
      if (at === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (!playing)
        return { ok: true, playing: false,
          positionMs: round6(positionMs),
          intents: [] };
      var pos = anchorPos +
        (at - anchorMs) * settings.playbackRate;
      if (pos < anchorPos) pos = anchorPos;
      var total = totalMs();
      var intents = [];
      if (total !== null && total > 0 &&
          settings.loop && pos >= total) {
        var cycles = Math.floor(pos / total);
        var wrapped = pos - cycles * total;
        for (var c = 0; c < cycles; c++) {
          loopCount++;
          stats.loops++;
          intents.push({ type: "animation-looped",
            cycle: loopCount,
            positionMs: round6(wrapped), atMs: at });
        }
        positionMs = wrapped;
        anchorMs = at;
        anchorPos = wrapped;
        intents.push(frameIntent(wrapped, at));
        return { ok: true, playing: true,
          positionMs: round6(wrapped),
          intents: intents };
      }
      if (total !== null && pos >= total) {
        positionMs = total;
        playing = false;
        anchorMs = null;
        finished = true;
        stats.finishes++;
        intents.push(frameIntent(total, at));
        intents.push({ type: "animation-finished",
          positionMs: total, reducedMotion: false,
          atMs: at });
        emit({ event: "animation-finished",
          reducedMotion: false });
        return { ok: true, playing: false,
          finished: true, positionMs: total,
          intents: intents };
      }
      positionMs = pos;
      intents.push(frameIntent(pos, at));
      return { ok: true, playing: true,
        positionMs: round6(pos), intents: intents };
    }

    // view: builds the read-only view of the current state.
    // UI: animation timeline surface descriptor/view.
    function view() {
      var s = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      return { settings: s, playing: playing,
        finished: finished,
        positionMs: round6(positionMs),
        totalMs: totalMs(),
        tracks: order.map(function (id) {
          return cloneTrack(tracks[id]);
        }),
        stats: { frames: stats.frames,
          finishes: stats.finishes, loops: stats.loops,
          cancels: stats.cancels } };
    }

    return {
      addTrack: addTrack,
      removeTrack: removeTrack,
      setSettings: setSettings,
      play: play,
      pause: pause,
      seek: seek,
      cancel: cancel,
      tick: tick,
      sample: sample,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: animation timeline surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: "Animation " +
            (playing ? "playing" : finished
              ? "finished" : "paused") + " at " +
            Math.round(positionMs) + "ms",
          dim: !order.length }];
        order.slice(0, 8).forEach(function (id) {
          var t = tracks[id];
          kids.push({ kind: "label",
            label: id + " " + t.property + " " +
              t.durationMs + "ms" });
        });
        kids.push({ kind: "button",
          id: "animation:toggle",
          label: playing ? "Pause" : "Play",
          icon: "play", ghost: true,
          disabled: !order.length,
          tooltip: "Caller-clock timeline" });
        return { kind: "panel", id: "animation",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          settings: view().settings,
          positionMs: round6(positionMs),
          tracks: order.map(function (id) {
            return cloneTrack(tracks[id]);
          }),
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var v = validateSettings(snap.settings, null);
        if (!v.settings)
          return { ok: false, errors: v.errors };
        settings = v.settings;
        tracks = Object.create(null);
        order = [];
        var dropped = 0;
        (Array.isArray(snap.tracks) ? snap.tracks : [])
          .slice(0, MAX_TRACKS)
          .forEach(function (raw) {
            if (!addTrack(raw).ok) dropped++;
          });
        var pos = num(snap.positionMs);
        var total = totalMs();
        positionMs = pos === null || pos < 0 ? 0
          : total === null ? pos
          : Math.min(pos, total);
        // Playing never restores: the host clock
        // that anchored playback is gone.
        playing = false;
        anchorMs = null;
        finished = total !== null && total > 0 &&
          positionMs >= total;
        loopCount = 0;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          tracks: order.length,
          positionMs: round6(positionMs) };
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

  return { createAnimationTimeline:
      createAnimationTimeline,
    // ease: eases.
    ease: function (name, t, points) {
      var e = validEasing(points
        ? { name: name, points: points } : name);
      return e ? round6(ease(e.name, num(t) || 0,
        e.points)) : null;
    },
    EASINGS: EASINGS.slice(),
    DIRECTIONS: DIRECTIONS.slice(),
    MAX_TRACKS: MAX_TRACKS,
    MAX_KEYFRAMES: MAX_KEYFRAMES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = AnimationTimeline;
if (typeof globalThis !== "undefined")
  globalThis.AnimationTimeline = AnimationTimeline;
