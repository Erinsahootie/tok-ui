// Physics/mechanics simulator model (tok-ui
// 0.99.97): pure JS, ES5, require()s nothing.
// Deterministic point-mass mechanics: no renderer,
// no rigid-body rotation/contact solver and no
// real-world safety claim. Semi-implicit Euler at
// a caller-chosen fixed step, gravity, linear
// drag, springs, bounds bounce and elastic
// pairwise collisions. Same state + steps = same
// result; the caller clock only stamps intents.
// A running sim snapshots paused. Caps reported;
// secrets refused.
var PhysicsMechanics = (function () {
  var MAX_BODIES = 64, MAX_SPRINGS = 128;
  var MAX_STEPS = 100000, MAX_MEASURES = 256;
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
  var PRESETS = ["projectile", "orbit",
    "spring-oscillator", "bounce-box",
    "elastic-collision", "pendulum-bob"];

  // createPhysicsMechanics: creates the physics mechanics model with
  // validated state and intents.
  function createPhysicsMechanics(opts) {
    opts = isObj(opts) ? opts : {};
    var bodies = [], springs = [], measures = [];
    var world = { gravityX: 0, gravityY: -9.81,
      dragPerSec: 0, restitution: 0.8,
      bounds: null, dtSec: 1 / 240 };
    var state = "paused", steps = 0, seq = 0;
    var preset = null;
    var stats = { bodyOps: 0, worldOps: 0,
      simOps: 0, measureOps: 0, exports: 0,
      invalid: 0, collisions: 0, bounces: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "phys-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findBody: finds the body.
    function findBody(id) {
      var key = slug(id), found = null;
      bodies.forEach(function (b) {
        if (b.id === key) found = b;
      });
      return found;
    }
    // bodyView: returns the body view.
    function bodyView(b) {
      var speed = Math.sqrt(b.vx * b.vx +
        b.vy * b.vy);
      return { id: b.id, name: b.name,
        massKg: b.massKg, radiusM: b.radiusM,
        xM: round(b.x, 6), yM: round(b.y, 6),
        vxMps: round(b.vx, 6),
        vyMps: round(b.vy, 6),
        speedMps: round(speed, 6),
        kineticJ: round(0.5 * b.massKg * speed *
          speed, 6), pinned: b.pinned,
        forceX: b.forceX, forceY: b.forceY };
    }
    // energies: returns the energies.
    function energies() {
      var ke = 0, pe = 0, px = 0, py = 0;
      bodies.forEach(function (b) {
        ke += 0.5 * b.massKg *
          (b.vx * b.vx + b.vy * b.vy);
        pe += -b.massKg * (world.gravityX * b.x +
          world.gravityY * b.y);
        px += b.massKg * b.vx;
        py += b.massKg * b.vy;
      });
      springs.forEach(function (s) {
        var a = findBody(s.aId), b = findBody(s.bId);
        if (!a || !b) return;
        var dx = b.x - a.x, dy = b.y - a.y;
        var stretch = Math.sqrt(dx * dx + dy * dy) -
          s.restLengthM;
        pe += 0.5 * s.stiffnessNpm * stretch *
          stretch;
      });
      return { kineticJ: round(ke, 6),
        potentialJ: round(pe, 6),
        totalJ: round(ke + pe, 6),
        momentumX: round(px, 6),
        momentumY: round(py, 6) };
    }
    // addBody: adds the body.
    function addBody(raw) {
      if (!isObj(raw)) return null;
      var name = cleanText(raw.name || raw.id, 48);
      var id = slug(raw.id || name) ||
        "body-" + (++seq);
      if (findBody(id)) id = id + "-" + (++seq);
      var mass = num(raw.massKg);
      if (mass === null || mass <= 0 ||
          mass > 1000000) return null;
      var b = { id: id, name: name || id,
        massKg: mass,
        radiusM: clamp(num(raw.radiusM) === null
          ? 0.25 : num(raw.radiusM), 0.001, 100),
        x: clamp(num(raw.xM) || 0, -1e6, 1e6),
        y: clamp(num(raw.yM) || 0, -1e6, 1e6),
        vx: clamp(num(raw.vxMps) || 0, -1e5, 1e5),
        vy: clamp(num(raw.vyMps) || 0, -1e5, 1e5),
        pinned: !!raw.pinned,
        forceX: clamp(num(raw.forceX) || 0,
          -1e7, 1e7),
        forceY: clamp(num(raw.forceY) || 0,
          -1e7, 1e7) };
      if (b.pinned) { b.vx = 0; b.vy = 0; }
      bodies.push(b);
      return b;
    }
    // addSpring: adds the spring.
    function addSpring(raw) {
      if (!isObj(raw)) return null;
      var a = findBody(raw.aId), b = findBody(raw.bId);
      var k = num(raw.stiffnessNpm);
      if (!a || !b || a === b || k === null ||
          k < 0 || k > 1e7) return null;
      var dx = b.x - a.x, dy = b.y - a.y;
      var rest = num(raw.restLengthM);
      var s = { id: slug(raw.id) ||
          "spring-" + (++seq),
        aId: a.id, bId: b.id, stiffnessNpm: k,
        dampingNspm: clamp(num(raw.dampingNspm) || 0,
          0, 1e6),
        restLengthM: rest === null
          ? Math.sqrt(dx * dx + dy * dy)
          : clamp(rest, 0, 1e6) };
      springs.push(s);
      return s;
    }
    // stepOnce: steps the once.
    function stepOnce() {
      var dt = world.dtSec;
      var ax = {}, ay = {};
      bodies.forEach(function (b) {
        ax[b.id] = world.gravityX +
          b.forceX / b.massKg;
        ay[b.id] = world.gravityY +
          b.forceY / b.massKg;
      });
      springs.forEach(function (s) {
        var a = findBody(s.aId), b = findBody(s.bId);
        if (!a || !b) return;
        var dx = b.x - a.x, dy = b.y - a.y;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1e-12) return;
        var ux = dx / len, uy = dy / len;
        var rel = (b.vx - a.vx) * ux +
          (b.vy - a.vy) * uy;
        var f = s.stiffnessNpm *
          (len - s.restLengthM) +
          s.dampingNspm * rel;
        ax[a.id] += f * ux / a.massKg;
        ay[a.id] += f * uy / a.massKg;
        ax[b.id] -= f * ux / b.massKg;
        ay[b.id] -= f * uy / b.massKg;
      });
      var dragF = Math.max(0,
        1 - world.dragPerSec * dt);
      bodies.forEach(function (b) {
        if (b.pinned) return;
        b.vx = (b.vx + ax[b.id] * dt) * dragF;
        b.vy = (b.vy + ay[b.id] * dt) * dragF;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        var bd = world.bounds;
        if (bd) {
          if (b.x < bd.minX + b.radiusM) {
            b.x = bd.minX + b.radiusM;
            if (b.vx < 0) {
              b.vx = -b.vx * world.restitution;
              stats.bounces++;
            }
          }
          if (b.x > bd.maxX - b.radiusM) {
            b.x = bd.maxX - b.radiusM;
            if (b.vx > 0) {
              b.vx = -b.vx * world.restitution;
              stats.bounces++;
            }
          }
          if (b.y < bd.minY + b.radiusM) {
            b.y = bd.minY + b.radiusM;
            if (b.vy < 0) {
              b.vy = -b.vy * world.restitution;
              stats.bounces++;
            }
          }
          if (b.y > bd.maxY - b.radiusM) {
            b.y = bd.maxY - b.radiusM;
            if (b.vy > 0) {
              b.vy = -b.vy * world.restitution;
              stats.bounces++;
            }
          }
        }
      });
      // Elastic pairwise collision, normal impulse
      // with restitution; pinned bodies act infinite.
      for (var i = 0; i < bodies.length; i++)
        for (var j = i + 1; j < bodies.length; j++) {
          var a = bodies[i], b = bodies[j];
          if (a.pinned && b.pinned) continue;
          var dx = b.x - a.x, dy = b.y - a.y;
          var minD = a.radiusM + b.radiusM;
          var d2 = dx * dx + dy * dy;
          if (d2 >= minD * minD || d2 < 1e-18)
            continue;
          var d = Math.sqrt(d2);
          var ux = dx / d, uy = dy / d;
          var rel = (b.vx - a.vx) * ux +
            (b.vy - a.vy) * uy;
          if (rel >= 0) continue;
          var ima = a.pinned ? 0 : 1 / a.massKg;
          var imb = b.pinned ? 0 : 1 / b.massKg;
          var impulse = -(1 + world.restitution) *
            rel / (ima + imb);
          a.vx -= impulse * ima * ux;
          a.vy -= impulse * ima * uy;
          b.vx += impulse * imb * ux;
          b.vy += impulse * imb * uy;
          var overlap = minD - d;
          var totalIm = ima + imb;
          a.x -= ux * overlap * ima / totalIm;
          a.y -= uy * overlap * ima / totalIm;
          b.x += ux * overlap * imb / totalIm;
          b.y += uy * overlap * imb / totalIm;
          stats.collisions++;
        }
      steps++;
    }
    // loadPreset: loads the preset.
    function loadPreset(name) {
      bodies = []; springs = []; steps = 0;
      state = "paused"; preset = name;
      world = { gravityX: 0, gravityY: -9.81,
        dragPerSec: 0, restitution: 0.8,
        bounds: null, dtSec: 1 / 240 };
      if (name === "projectile") {
        addBody({ id: "ball", massKg: 1, xM: 0,
          yM: 0.25, vxMps: 10, vyMps: 10 });
        world.bounds = { minX: -5, maxX: 40,
          minY: 0, maxY: 30 };
      } else if (name === "orbit") {
        world.gravityY = 0;
        addBody({ id: "anchor", massKg: 100,
          xM: 0, yM: 0, pinned: true });
        addBody({ id: "satellite", massKg: 1,
          xM: 5, yM: 0, vyMps: 3 });
        addSpring({ aId: "anchor",
          bId: "satellite", stiffnessNpm: 2,
          restLengthM: 0 });
      } else if (name === "spring-oscillator") {
        world.gravityY = 0;
        addBody({ id: "wall", massKg: 100,
          pinned: true });
        addBody({ id: "mass", massKg: 2, xM: 3 });
        addSpring({ aId: "wall", bId: "mass",
          stiffnessNpm: 50, restLengthM: 2 });
      } else if (name === "bounce-box") {
        world.bounds = { minX: 0, maxX: 10,
          minY: 0, maxY: 8 };
        addBody({ id: "ball", massKg: 1, xM: 2,
          yM: 6, vxMps: 4, vyMps: 0 });
      } else if (name === "elastic-collision") {
        world.gravityY = 0;
        world.restitution = 1;
        addBody({ id: "left", massKg: 1, xM: -2,
          vxMps: 3, radiusM: 0.5 });
        addBody({ id: "right", massKg: 1, xM: 2,
          vxMps: -3, radiusM: 0.5 });
      } else if (name === "pendulum-bob") {
        addBody({ id: "pivot", massKg: 100,
          xM: 0, yM: 5, pinned: true });
        addBody({ id: "bob", massKg: 1, xM: 2,
          yM: 1 });
        addSpring({ aId: "pivot", bId: "bob",
          stiffnessNpm: 5000,
          restLengthM: Math.sqrt(20) });
      }
    }
    loadPreset("projectile");

    // bodyOp: returns the body op.
    function bodyOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "list";
      stats.bodyOps++;
      var body = null;
      if (action === "add") {
        if (bodies.length >= MAX_BODIES)
          return invalid("body-cap", action,
            raw.nowMs);
        body = addBody(raw.body || raw);
        if (!body)
          return invalid("bad-body", action,
            raw.nowMs);
      } else if (action === "remove") {
        body = findBody(raw.bodyId || raw.id);
        if (!body)
          return invalid("unknown-body", raw.bodyId,
            raw.nowMs);
        bodies = bodies.filter(function (b) {
          return b !== body;
        });
        springs = springs.filter(function (s) {
          return s.aId !== body.id &&
            s.bId !== body.id;
        });
      } else if (action === "impulse") {
        body = findBody(raw.bodyId || raw.id);
        if (!body || body.pinned)
          return invalid("unknown-or-pinned-body",
            raw.bodyId, raw.nowMs);
        body.vx += clamp(num(raw.impulseX) || 0,
          -1e7, 1e7) / body.massKg;
        body.vy += clamp(num(raw.impulseY) || 0,
          -1e7, 1e7) / body.massKg;
      } else if (action === "spring-add") {
        if (springs.length >= MAX_SPRINGS)
          return invalid("spring-cap", action,
            raw.nowMs);
        var spring = addSpring(raw.spring || raw);
        if (!spring)
          return invalid("bad-spring", action,
            raw.nowMs);
        return { ok: true, action: action,
          spring: clone(spring),
          springs: springs.length,
          intents: [{ type: "phys-body",
            action: action, bodyId: spring.bId,
            bodies: bodies.length,
            springs: springs.length,
            atMs: num(raw.nowMs) }] };
      } else if (action === "clear") {
        bodies = []; springs = []; steps = 0;
      } else if (action !== "list" &&
          action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        body: body ? bodyView(body) : null,
        bodies: bodies.map(bodyView),
        springs: clone(springs),
        caps: { bodies: MAX_BODIES,
          springs: MAX_SPRINGS },
        intents: [{ type: "phys-body",
          action: action,
          bodyId: body ? body.id : null,
          bodies: bodies.length,
          springs: springs.length,
          atMs: num(raw.nowMs) }] };
    }
    // worldOp: returns the world op.
    function worldOp(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.worldOps++;
      if (action === "preset") {
        var name = cleanText(raw.preset, 48);
        if (PRESETS.indexOf(name) < 0)
          return invalid("unknown-preset", name,
            raw.nowMs);
        loadPreset(name);
      } else if (action === "configure") {
        if (num(raw.gravityX) !== null)
          world.gravityX = clamp(raw.gravityX,
            -1000, 1000);
        if (num(raw.gravityY) !== null)
          world.gravityY = clamp(raw.gravityY,
            -1000, 1000);
        if (num(raw.dragPerSec) !== null)
          world.dragPerSec = clamp(raw.dragPerSec,
            0, 100);
        if (num(raw.restitution) !== null)
          world.restitution = clamp(
            raw.restitution, 0, 1);
        if (num(raw.dtSec) !== null)
          world.dtSec = clamp(raw.dtSec,
            1 / 10000, 1 / 10);
        if (raw.bounds === null) world.bounds = null;
        else if (isObj(raw.bounds)) {
          var bd = raw.bounds;
          if (num(bd.minX) === null ||
              num(bd.maxX) === null ||
              num(bd.minY) === null ||
              num(bd.maxY) === null ||
              bd.maxX <= bd.minX ||
              bd.maxY <= bd.minY)
            return invalid("bad-bounds", action,
              raw.nowMs);
          world.bounds = { minX: bd.minX,
            maxX: bd.maxX, minY: bd.minY,
            maxY: bd.maxY };
        }
        preset = null;
      } else if (action !== "view" &&
          action !== "presets") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        preset: preset, presets: PRESETS.slice(),
        world: clone(world), bodies: bodies.length,
        intents: [{ type: "phys-world",
          action: action, preset: preset,
          bodies: bodies.length,
          gravityY: world.gravityY,
          atMs: num(raw.nowMs) }] };
    }
    // simOp: applies one simulation operation.
    function simOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.simOps++;
      var ran = 0;
      if (action === "step" ||
          action === "advance") {
        ran = intIn(raw.steps, 1, MAX_STEPS, 1);
        for (var i = 0; i < ran; i++) stepOnce();
        if (state !== "running") state = "paused";
      } else if (action === "run") {
        state = "running";
        ran = intIn(raw.steps, 0, MAX_STEPS, 0);
        for (var j = 0; j < ran; j++) stepOnce();
      } else if (action === "pause") {
        state = "paused";
      } else if (action === "reset") {
        if (preset) loadPreset(preset);
        else steps = 0;
        state = "paused";
      } else if (action !== "view") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        state: state, steps: steps, ran: ran,
        timeSec: round(steps * world.dtSec, 6),
        bodies: bodies.map(bodyView),
        energy: energies(),
        collisions: stats.collisions,
        bounces: stats.bounces,
        capSteps: MAX_STEPS,
        intents: [{ type: "phys-sim",
          action: action, state: state,
          steps: steps, bodies: bodies.length,
          atMs: num(raw.nowMs) }] };
    }
    // measureOp: measures the op.
    function measureOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = cleanText(raw.action, 32) ||
        "view";
      stats.measureOps++;
      var e = energies();
      if (action === "record") {
        if (measures.length >= MAX_MEASURES)
          measures.shift();
        measures.push({ label: cleanText(
            raw.label, 64) || "measure-" +
            (measures.length + 1),
          steps: steps,
          timeSec: round(steps * world.dtSec, 6),
          energy: e,
          bodies: bodies.map(bodyView) });
      } else if (action === "clear") {
        measures = [];
      } else if (action !== "view" &&
          action !== "list" &&
          action !== "energy") {
        return invalid("unknown-action", action,
          raw.nowMs);
      }
      return { ok: true, action: action,
        energy: e, measures: clone(measures),
        intents: [{ type: "phys-measure",
          action: action, measures: measures.length,
          totalJ: e.totalJ, steps: steps,
          atMs: num(raw.nowMs) }] };
    }
    // exportPhys: exports the phys.
    function exportPhys(raw) {
      raw = isObj(raw) ? raw : {};
      var format = cleanText(raw.format, 16) ||
        "summary";
      if (["summary", "csv", "json"]
          .indexOf(format) < 0)
        return invalid("unknown-format", format,
          raw.nowMs);
      stats.exports++;
      var text;
      if (format === "csv") {
        text = "id,massKg,xM,yM,vxMps,vyMps\n" +
          bodies.map(function (b) {
            var v = bodyView(b);
            return [v.id, v.massKg, v.xM, v.yM,
              v.vxMps, v.vyMps].join(",");
          }).join("\n");
      } else if (format === "json") {
        text = JSON.stringify({ preset: preset,
          world: world, steps: steps,
          bodies: bodies.map(bodyView),
          springs: springs, energy: energies() });
      } else {
        var e = energies();
        text = "physics " + (preset || "custom") +
          ": " + bodies.length + " bodies, " +
          springs.length + " springs, " + steps +
          " steps, total " + e.totalJ + " J";
      }
      return { ok: true, format: format,
        text: text,
        intents: [{ type: "phys-export",
          format: format, bodies: bodies.length,
          steps: steps, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: physics mechanics surface descriptor/view.
    function view() {
      return { preset: preset, state: state,
        steps: steps,
        timeSec: round(steps * world.dtSec, 6),
        bodies: bodies.length,
        springs: springs.length,
        measures: measures.length,
        energy: energies(),
        caps: { bodies: MAX_BODIES,
          springs: MAX_SPRINGS,
          stepsPerCall: MAX_STEPS,
          measures: MAX_MEASURES } };
    }
    return {
      bodyOp: bodyOp, worldOp: worldOp,
      simOp: simOp, measureOp: measureOp,
      exportPhys: exportPhys, view: view,
      // stats: returns counts summarising the model state.
      stats: function () { return clone(stats); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, preset: preset,
          state: state === "running"
            ? "paused" : state,
          wasRunning: state === "running",
          steps: steps, seq: seq,
          world: clone(world),
          bodies: clone(bodies),
          springs: clone(springs),
          measures: clone(measures),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.bodies) ||
            snap.bodies.length > MAX_BODIES)
          return { ok: false,
            error: "bad-snapshot" };
        bodies = []; springs = [];
        snap.bodies.forEach(function (raw) {
          addBody({ id: raw.id, name: raw.name,
            massKg: raw.massKg,
            radiusM: raw.radiusM, xM: raw.x,
            yM: raw.y, vxMps: raw.vx,
            vyMps: raw.vy, pinned: raw.pinned,
            forceX: raw.forceX,
            forceY: raw.forceY });
        });
        if (Array.isArray(snap.springs))
          snap.springs.slice(0, MAX_SPRINGS)
            .forEach(function (s) {
              addSpring(s);
            });
        if (isObj(snap.world)) {
          world.gravityX = clamp(
            num(snap.world.gravityX) || 0,
            -1000, 1000);
          world.gravityY = num(snap.world.gravityY)
            === null ? -9.81
            : clamp(snap.world.gravityY, -1000, 1000);
          world.dragPerSec = clamp(
            num(snap.world.dragPerSec) || 0, 0, 100);
          world.restitution = clamp(
            num(snap.world.restitution) === null
              ? 0.8 : snap.world.restitution, 0, 1);
          world.dtSec = clamp(
            num(snap.world.dtSec) || 1 / 240,
            1 / 10000, 1 / 10);
          world.bounds = isObj(snap.world.bounds)
            ? clone(snap.world.bounds) : null;
        }
        preset = PRESETS.indexOf(snap.preset) >= 0
          ? snap.preset : null;
        steps = Math.max(0,
          Math.floor(num(snap.steps) || 0));
        seq = Math.max(0,
          Math.floor(num(snap.seq) || 0));
        measures = Array.isArray(snap.measures)
          ? clone(snap.measures.slice(-MAX_MEASURES))
          : [];
        state = "paused";
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, bodies: bodies.length,
          springs: springs.length,
          simPaused: true, steps: steps };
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
  return { createPhysicsMechanics:
    createPhysicsMechanics, PRESETS: PRESETS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PhysicsMechanics;
if (typeof globalThis !== "undefined")
  globalThis.PhysicsMechanics = PhysicsMechanics;
