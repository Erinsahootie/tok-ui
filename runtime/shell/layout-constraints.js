// Layout constraint solver model (tok-ui
// 0.99.26): pure JS, ES5, require()s nothing.
// A deterministic Cassowary-lite: boxes own
// x/y/w/h variables with preferred sizes and
// min/max bounds; constraints are linear
// relations (terms of coef * box.field, eq /
// lte / gte against a rhs) at required / strong
// / weak strength. Solving is fixed-order
// iterative projection -- constraints in
// strength-then-insertion order, a capped
// iteration count, bounds clamped each pass --
// so the same inputs always produce the same
// rects on every host. Required constraints
// that cannot hold are reported by id as a
// layout-conflict intent with their residual
// error, never silently dropped; strong/weak
// misses are named violations on the apply
// intent. The host paints layout-apply rects.
// No clock, no RNG; the last solution never
// snapshots (re-solve after restore).
var LayoutConstraints = (function () {
  var MAX_BOXES = 128;
  var MAX_CONSTRAINTS = 512;
  var MAX_TERMS = 16;
  var MAX_COORD = 100000;
  var FIELDS = ["x", "y", "w", "h"];
  var RELATIONS = ["eq", "lte", "gte"];
  var STRENGTHS = ["required", "strong", "weak"];
  var STRENGTH_RANK = { required: 0, strong: 1,
    weak: 2 };
  // Projection step per strength within its
  // phase; hierarchy between strengths is the
  // phase order in solve(), not the step size.
  var STRENGTH_STEP = { required: 1, strong: 0.5,
    weak: 0.1 };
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
  // round3: rounds a number to three decimal places.
  function round3(v) {
    var r = Math.round(v * 1000) / 1000;
    return r === 0 ? 0 : r;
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
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = { maxIterations: 200, epsilon: 0.01 };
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
      if (k === "maxIterations") {
        if (num(v) !== null && v >= 1 && v <= 1000 &&
            Math.floor(v) === v) out[k] = v;
        else errors.push("out-of-range:" + k);
      } else if (k === "epsilon") {
        if (num(v) !== null && v >= 0.0001 && v <= 1)
          out[k] = v;
        else errors.push("out-of-range:" + k);
      } else errors.push("unknown-setting:" + k);
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createLayoutConstraints: creates the layout constraints model with
  // validated state and intents.
  function createLayoutConstraints(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings ||
      validateSettings(undefined, null).settings;
    var boxes = Object.create(null);
    var boxOrder = [];
    var constraints = Object.create(null);
    var constraintOrder = [];
    var container = null; // {w, h}
    var lastSolution = null;
    var stats = { solves: 0, conflicts: 0,
      overflows: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneBox: returns the clone box.
    function cloneBox(b) {
      return { id: b.id, x: b.x, y: b.y,
        w: b.w, h: b.h, minW: b.minW, maxW: b.maxW,
        minH: b.minH, maxH: b.maxH, weight: b.weight };
    }
    // normalizeBox: normalizes the box.
    function normalizeBox(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id)) return null;
      var b = { id: id, x: 0, y: 0, w: 0, h: 0,
        minW: 0, maxW: MAX_COORD, minH: 0,
        maxH: MAX_COORD, weight: 1 };
      var fields = ["x", "y", "w", "h", "minW",
        "maxW", "minH", "maxH", "weight"];
      for (var i = 0; i < fields.length; i++) {
        var k = fields[i];
        if (raw[k] === undefined) continue;
        var v = num(raw[k]);
        if (v === null || Math.abs(v) > MAX_COORD)
          return null;
        b[k] = v;
      }
      if (b.w < 0 || b.h < 0 || b.minW < 0 ||
          b.minH < 0 || b.maxW < b.minW ||
          b.maxH < b.minH || b.weight <= 0 ||
          b.weight > 1000) return null;
      b.w = clamp(b.w, b.minW, b.maxW);
      b.h = clamp(b.h, b.minH, b.maxH);
      return b;
    }
    // addBox: adds the box.
    function addBox(raw) {
      var b = normalizeBox(raw);
      if (!b) return { ok: false, error: "bad-box" };
      if (boxes[b.id])
        return { ok: false, error: "duplicate-id",
          id: b.id };
      if (boxOrder.length >= MAX_BOXES)
        return { ok: false, error: "too-many-boxes",
          cap: MAX_BOXES };
      boxes[b.id] = b;
      boxOrder.push(b.id);
      return { ok: true, box: cloneBox(b) };
    }
    // removeBox: removes the box.
    function removeBox(id) {
      if (!boxes[id])
        return { ok: false, error: "unknown-box" };
      delete boxes[id];
      boxOrder = boxOrder.filter(function (o) {
        return o !== id;
      });
      // Constraints naming the box go with it,
      // counted so the caller hears about it.
      var dropped = 0;
      constraintOrder.slice().forEach(function (cid) {
        var c = constraints[cid];
        var uses = c.terms.some(function (t) {
          return t.box === id;
        });
        if (uses) {
          delete constraints[cid];
          dropped++;
        }
      });
      constraintOrder = constraintOrder.filter(
        function (cid) { return !!constraints[cid]; });
      return { ok: true, id: id,
        droppedConstraints: dropped };
    }
    // cloneConstraint: returns the clone constraint.
    function cloneConstraint(c) {
      return { id: c.id, relation: c.relation,
        rhs: c.rhs, strength: c.strength,
        terms: c.terms.map(function (t) {
          return { box: t.box, field: t.field,
            coef: t.coef };
        }) };
    }
    // normalizeConstraint: normalizes the constraint.
    function normalizeConstraint(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id)) return null;
      if (RELATIONS.indexOf(raw.relation) < 0)
        return null;
      var strength = raw.strength === undefined
        ? "required" : raw.strength;
      if (STRENGTHS.indexOf(strength) < 0)
        return null;
      var rhs = num(raw.rhs);
      if (rhs === null || Math.abs(rhs) > MAX_COORD)
        return null;
      if (!Array.isArray(raw.terms) ||
          !raw.terms.length ||
          raw.terms.length > MAX_TERMS) return null;
      var terms = [], seen = Object.create(null);
      for (var i = 0; i < raw.terms.length; i++) {
        var t = raw.terms[i];
        if (!isObj(t) || !boxes[t.box] ||
            FIELDS.indexOf(t.field) < 0) return null;
        var coef = t.coef === undefined ? 1
          : num(t.coef);
        if (coef === null || coef === 0 ||
            Math.abs(coef) > 1000) return null;
        var key = t.box + "." + t.field;
        if (seen[key]) return null; // merge by hand
        seen[key] = true;
        terms.push({ box: t.box, field: t.field,
          coef: coef });
      }
      return { id: id, relation: raw.relation,
        rhs: rhs, strength: strength, terms: terms };
    }
    // addConstraint: adds the constraint.
    function addConstraint(raw) {
      var c = normalizeConstraint(raw);
      if (!c)
        return { ok: false, error: "bad-constraint" };
      if (constraints[c.id])
        return { ok: false, error: "duplicate-id",
          id: c.id };
      if (constraintOrder.length >= MAX_CONSTRAINTS)
        return { ok: false,
          error: "too-many-constraints",
          cap: MAX_CONSTRAINTS };
      constraints[c.id] = c;
      constraintOrder.push(c.id);
      return { ok: true, constraint: cloneConstraint(c) };
    }
    // removeConstraint: removes the constraint.
    function removeConstraint(id) {
      if (!constraints[id])
        return { ok: false,
          error: "unknown-constraint" };
      delete constraints[id];
      constraintOrder = constraintOrder.filter(
        function (o) { return o !== id; });
      return { ok: true, id: id };
    }
    // Convenience builders over the same linear
    // form, so hosts rarely hand-write terms.
    function pin(id, box, field, value, strength) {
      return addConstraint({ id: id, relation: "eq",
        rhs: value, strength: strength,
        terms: [{ box: box, field: field, coef: 1 }] });
    }
    // gapAfter: returns the gap after.
    function gapAfter(id, before, after, axis, gap,
        strength) {
      // after.pos - before.pos - before.size = gap
      var pos = axis === "y" ? "y" : "x";
      var size = axis === "y" ? "h" : "w";
      return addConstraint({ id: id, relation: "eq",
        rhs: gap, strength: strength, terms: [
          { box: after, field: pos, coef: 1 },
          { box: before, field: pos, coef: -1 },
          { box: before, field: size, coef: -1 }] });
    }
    // equalSize: returns the equal size.
    function equalSize(id, a, b, axis, strength) {
      var size = axis === "y" ? "h" : "w";
      return addConstraint({ id: id, relation: "eq",
        rhs: 0, strength: strength, terms: [
          { box: a, field: size, coef: 1 },
          { box: b, field: size, coef: -1 }] });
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
    // setContainer: sets the container.
    function setContainer(raw) {
      if (!isObj(raw)) return { ok: false,
        error: "bad-container" };
      var w = num(raw.w), h = num(raw.h);
      if (w === null || h === null || w < 0 || h < 0 ||
          w > MAX_COORD || h > MAX_COORD)
        return { ok: false, error: "bad-container" };
      container = { w: w, h: h };
      return { ok: true, container: { w: w, h: h } };
    }

    // constraintError: reports the constraint.
    function constraintError(c, vars) {
      var sum = 0;
      c.terms.forEach(function (t) {
        sum += t.coef * vars[t.box][t.field];
      });
      return sum - c.rhs;
    }
    // violated: returns the violated.
    function violated(c, error) {
      if (c.relation === "eq")
        return Math.abs(error) > settings.epsilon;
      if (c.relation === "lte")
        return error > settings.epsilon;
      return error < -settings.epsilon;
    }
    // Solve from preferred values. Deterministic:
    // strength order, insertion order inside a
    // strength, fixed projection math, bounds
    // clamped after every pass.
    function solve(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.container !== undefined) {
        var sc = setContainer(raw.container);
        if (!sc.ok)
          return { ok: false, error: sc.error,
            intents: [] };
      }
      var nowMs = num(raw.nowMs);
      var vars = Object.create(null);
      boxOrder.forEach(function (id) {
        var b = boxes[id];
        vars[id] = { x: b.x, y: b.y, w: b.w, h: b.h };
      });
      var ordered = constraintOrder.slice().sort(
        function (a, b) {
          var d = STRENGTH_RANK[constraints[a]
              .strength] -
            STRENGTH_RANK[constraints[b].strength];
          return d !== 0 ? d
            : constraintOrder.indexOf(a) -
              constraintOrder.indexOf(b);
        });
      // Hierarchical phases: required first, then
      // strong, then weak. A weaker phase repairs
      // the stronger constraints after each pass
      // and reverts if it cannot -- so a weak
      // preference can never pull a required pin
      // off its value at equilibrium.
      function clampVars() {
        boxOrder.forEach(function (id) {
          var b = boxes[id], v = vars[id];
          v.w = clamp(v.w, b.minW, b.maxW);
          v.h = clamp(v.h, b.minH, b.maxH);
          v.x = clamp(v.x, -MAX_COORD, MAX_COORD);
          v.y = clamp(v.y, -MAX_COORD, MAX_COORD);
        });
      }
      // project: projects.
      function project(c) {
        var error = constraintError(c, vars);
        if (!violated(c, error)) return 0;
        var denom = 0;
        c.terms.forEach(function (t) {
          denom += t.coef * t.coef *
            boxes[t.box].weight;
        });
        if (!denom) return 0;
        var step = STRENGTH_STEP[c.strength];
        var moved = 0;
        c.terms.forEach(function (t) {
          var delta = -error * step * t.coef *
            boxes[t.box].weight / denom;
          vars[t.box][t.field] += delta;
          moved = Math.max(moved, Math.abs(delta));
        });
        return moved;
      }
      // worstError: reports the worst.
      function worstError(strengths) {
        var worst = 0;
        ordered.forEach(function (cid) {
          var c = constraints[cid];
          if (strengths.indexOf(c.strength) < 0)
            return;
          var error = constraintError(c, vars);
          if (violated(c, error))
            worst = Math.max(worst, Math.abs(error));
        });
        return worst;
      }
      // cloneVars: returns the clone vars.
      function cloneVars() {
        var out = Object.create(null);
        boxOrder.forEach(function (id) {
          var v = vars[id];
          out[id] = { x: v.x, y: v.y, w: v.w,
            h: v.h };
        });
        return out;
      }
      var iterations = 0;
      var phases = [
        { strength: "required", preserve: [] },
        { strength: "strong",
          preserve: ["required"] },
        { strength: "weak",
          preserve: ["required", "strong"] }];
      phases.forEach(function (phase) {
        var mine = ordered.filter(function (cid) {
          return constraints[cid].strength ===
            phase.strength;
        });
        if (!mine.length) return;
        for (var pass = 0;
            pass < settings.maxIterations; pass++) {
          iterations++;
          var before = cloneVars();
          var preserveBefore = phase.preserve.length
            ? worstError(phase.preserve) : 0;
          var moved = 0;
          mine.forEach(function (cid) {
            moved = Math.max(moved,
              project(constraints[cid]));
          });
          clampVars();
          // Repair stronger constraints the weaker
          // phase just disturbed.
          for (var repair = 0; repair < 50;
              repair++) {
            var repairMoved = 0;
            ordered.forEach(function (cid) {
              var c = constraints[cid];
              if (phase.preserve.indexOf(
                  c.strength) >= 0)
                repairMoved = Math.max(repairMoved,
                  project(c));
            });
            clampVars();
            if (repairMoved <=
                settings.epsilon / 10) break;
          }
          if (phase.preserve.length &&
              worstError(phase.preserve) >
                Math.max(settings.epsilon,
                  preserveBefore + settings.epsilon)) {
            vars = before; // weaker phase yields
            break;
          }
          if (moved <= settings.epsilon / 10) break;
        }
      });
      var rects = boxOrder.map(function (id) {
        var v = vars[id];
        return { id: id, x: round3(v.x),
          y: round3(v.y), w: round3(v.w),
          h: round3(v.h) };
      });
      var violations = [];
      ordered.forEach(function (cid) {
        var c = constraints[cid];
        var error = constraintError(c, vars);
        if (violated(c, error))
          violations.push({ id: cid,
            strength: c.strength,
            error: round3(error) });
      });
      var requiredBad = violations.filter(
        function (v) {
          return v.strength === "required";
        });
      var overflow = [];
      if (container) rects.forEach(function (r) {
        if (r.x < 0 || r.y < 0 ||
            r.x + r.w > container.w ||
            r.y + r.h > container.h)
          overflow.push(r.id);
      });
      stats.solves++;
      lastSolution = { rects: rects,
        violations: violations, iterations: iterations };
      var intents = [];
      if (requiredBad.length) {
        stats.conflicts++;
        intents.push({ type: "layout-conflict",
          constraints: requiredBad.map(function (v) {
            return v.id;
          }),
          violations: violations, rects: rects,
          iterations: iterations, atMs: nowMs });
      } else {
        intents.push({ type: "layout-apply",
          rects: rects, violations: violations,
          container: container
            ? { w: container.w, h: container.h }
            : null,
          iterations: iterations, atMs: nowMs });
      }
      if (overflow.length) {
        stats.overflows++;
        intents.push({ type: "layout-overflow",
          boxes: overflow,
          container: { w: container.w,
            h: container.h },
          atMs: nowMs });
      }
      emit({ event: "layout-solved",
        ok: !requiredBad.length });
      return { ok: !requiredBad.length, rects: rects,
        violations: violations, overflow: overflow,
        iterations: iterations, intents: intents };
    }

    // view: builds the read-only view of the current state.
    // UI: layout constraints surface descriptor/view.
    function view() {
      var s = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      return { settings: s,
        container: container
          ? { w: container.w, h: container.h } : null,
        boxes: boxOrder.map(function (id) {
          return cloneBox(boxes[id]);
        }),
        constraints: constraintOrder.map(
          function (id) {
            return cloneConstraint(constraints[id]);
          }),
        solution: lastSolution,
        stats: { solves: stats.solves,
          conflicts: stats.conflicts,
          overflows: stats.overflows } };
    }

    return {
      addBox: addBox,
      removeBox: removeBox,
      addConstraint: addConstraint,
      removeConstraint: removeConstraint,
      pin: pin,
      gapAfter: gapAfter,
      equalSize: equalSize,
      setSettings: setSettings,
      setContainer: setContainer,
      solve: solve,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: layout constraints surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: "Layout " + boxOrder.length +
            " boxes, " + constraintOrder.length +
            " constraints" +
            (container ? " in " + container.w + "x" +
              container.h : ""),
          dim: !boxOrder.length }];
        boxOrder.slice(0, 8).forEach(function (id) {
          var r = null;
          if (lastSolution)
            lastSolution.rects.forEach(function (x) {
              if (x.id === id) r = x;
            });
          kids.push({ kind: "label", label: r
            ? id + " " + r.x + "," + r.y + " " +
              r.w + "x" + r.h
            : id + " unsolved", dim: !r });
        });
        return { kind: "panel", id: "layout",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          settings: view().settings,
          container: view().container,
          boxes: view().boxes,
          constraints: view().constraints,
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
        boxes = Object.create(null);
        boxOrder = [];
        constraints = Object.create(null);
        constraintOrder = [];
        container = null;
        if (snap.container) setContainer(
          snap.container);
        var dropped = 0;
        (Array.isArray(snap.boxes) ? snap.boxes : [])
          .slice(0, MAX_BOXES)
          .forEach(function (raw) {
            if (!addBox(raw).ok) dropped++;
          });
        (Array.isArray(snap.constraints)
          ? snap.constraints : [])
          .slice(0, MAX_CONSTRAINTS)
          .forEach(function (raw) {
            if (!addConstraint(raw).ok) dropped++;
          });
        // The solution never restores: rects are
        // derived state, re-solved on demand.
        lastSolution = null;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          boxes: boxOrder.length,
          constraints: constraintOrder.length };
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

  return { createLayoutConstraints:
      createLayoutConstraints,
    STRENGTHS: STRENGTHS.slice(),
    RELATIONS: RELATIONS.slice(),
    MAX_BOXES: MAX_BOXES,
    MAX_CONSTRAINTS: MAX_CONSTRAINTS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = LayoutConstraints;
if (typeof globalThis !== "undefined")
  globalThis.LayoutConstraints = LayoutConstraints;
