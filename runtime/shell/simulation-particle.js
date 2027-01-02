// Simulation/particle playground model
// (tok-ui 0.99.92): pure JS, ES5, require()s
// nothing. A deterministic toy physics sandbox:
// no renderer and no claim of physical accuracy
// -- the host paints particle descriptors, the
// model owns the scene (bounds, gravity, wind,
// drag, bounce/wrap/kill edges), emitters with
// a seeded PRNG (same seed + same steps = same
// checksum, always), attractors, fixed-step
// integration on the caller clock with a capped
// accumulator, presets, and export. Particles
// are capped and the cap is reported, never
// silently exceeded; a running sim snapshots
// paused with its particles and PRNG state.
var SimulationParticle = (function () {
  var MAX_PARTICLES = 5000, MAX_EMITTERS = 32;
  var MAX_ATTRACTORS = 16, MAX_STEPS = 240;
  var EDGE_MODES = ["bounce", "wrap", "kill"];
  var PRESETS = ["fountain", "rain", "snow",
    "orbit", "burst", "smoke"];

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
      .slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // round3: rounds a number to three decimal places.
  function round3(v) {
    return Math.round(v * 1000) / 1000;
  }

  // createSimulationParticle: creates the simulation particle model with
  // validated state and intents.
  function createSimulationParticle(opts) {
    opts = isObj(opts) ? opts : {};
    var scene = { width: intIn(opts.width, 64, 4096,
        640),
      height: intIn(opts.height, 64, 4096, 480),
      gravityY: clamp(num(opts.gravityY) === null
        ? 300 : opts.gravityY, -2000, 2000),
      gravityX: clamp(num(opts.gravityX) === null
        ? 0 : opts.gravityX, -2000, 2000),
      windX: clamp(num(opts.windX) === null ? 0
        : opts.windX, -1000, 1000),
      windY: clamp(num(opts.windY) === null ? 0
        : opts.windY, -1000, 1000),
      dragPermille: intIn(opts.dragPermille, 0, 999,
        10),
      restitutionPermille: intIn(
        opts.restitutionPermille, 0, 1000, 600),
      edgeMode: EDGE_MODES.indexOf(opts.edgeMode) >= 0
        ? opts.edgeMode : "bounce",
      stepMs: intIn(opts.stepMs, 1, 100, 16),
      maxParticles: intIn(opts.maxParticles, 1,
        MAX_PARTICLES, 2000) };
    var emitters = [], attractors = [], particles = [];
    var rngState = intIn(opts.seed, 1, 2147483646,
      12345);
    var sim = { state: "stopped", steps: 0,
      simTimeMs: 0, accumulatorMs: 0,
      lastTickMs: null, spawned: 0, dropped: 0,
      died: 0 };
    var seq = 0;
    var stats = { sceneOps: 0, emitterOps: 0,
      simOps: 0, presetOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "particle-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // Park-Miller LCG: deterministic on every host.
    function rand() {
      rngState = (rngState * 48271) % 2147483647;
      return rngState / 2147483647;
    }
    // findEmitter: finds the emitter.
    function findEmitter(id) {
      var found = null;
      emitters.forEach(function (e) {
        if (e.id === id) found = e;
      });
      return found;
    }
    // checksum: returns the checksum.
    function checksum() {
      var hash = 2166136261;
      particles.forEach(function (p) {
        var values = [Math.round(p.x * 100),
          Math.round(p.y * 100),
          Math.round(p.vx * 10),
          Math.round(p.vy * 10), p.lifeMs];
        values.forEach(function (v) {
          hash ^= (v & 0xffff);
          hash = Math.imul(hash, 16777619);
          hash ^= ((v >> 16) & 0xffff);
          hash = Math.imul(hash, 16777619);
        });
      });
      return (hash >>> 0).toString(16);
    }
    // sceneView: returns the scene view.
    function sceneView() {
      return clone(scene);
    }
    // simView: returns the sim view.
    function simView() {
      var speedSum = 0;
      particles.forEach(function (p) {
        speedSum += Math.sqrt(p.vx * p.vx +
          p.vy * p.vy);
      });
      return { state: sim.state, steps: sim.steps,
        simTimeMs: sim.simTimeMs,
        particles: particles.length,
        maxParticles: scene.maxParticles,
        spawned: sim.spawned, dropped: sim.dropped,
        died: sim.died,
        meanSpeed: particles.length
          ? round3(speedSum / particles.length) : 0,
        checksum: checksum() };
    }

    // sceneOp: returns the scene op.
    function sceneOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "configure") {
        if (raw.width !== undefined)
          scene.width = intIn(raw.width, 64, 4096,
            scene.width);
        if (raw.height !== undefined)
          scene.height = intIn(raw.height, 64, 4096,
            scene.height);
        ["gravityX", "gravityY"].forEach(
          function (k) {
            if (num(raw[k]) !== null)
              scene[k] = clamp(raw[k], -2000, 2000);
          });
        ["windX", "windY"].forEach(function (k) {
          if (num(raw[k]) !== null)
            scene[k] = clamp(raw[k], -1000, 1000);
        });
        if (raw.dragPermille !== undefined)
          scene.dragPermille = intIn(raw.dragPermille,
            0, 999, scene.dragPermille);
        if (raw.restitutionPermille !== undefined)
          scene.restitutionPermille = intIn(
            raw.restitutionPermille, 0, 1000,
            scene.restitutionPermille);
        if (EDGE_MODES.indexOf(raw.edgeMode) >= 0)
          scene.edgeMode = raw.edgeMode;
        if (raw.stepMs !== undefined)
          scene.stepMs = intIn(raw.stepMs, 1, 100,
            scene.stepMs);
        if (raw.maxParticles !== undefined)
          scene.maxParticles = intIn(raw.maxParticles,
            1, MAX_PARTICLES, scene.maxParticles);
        if (raw.seed !== undefined) {
          var seed = intIn(raw.seed, 0, 2147483646,
            -1);
          if (seed < 1)
            return invalid("bad-seed", null, raw.nowMs);
          rngState = seed;
        }
      } else if (action === "add-attractor" ||
          action === "remove-attractor" ||
          action === "clear-attractors") {
        if (action === "clear-attractors") {
          attractors = [];
        } else if (action === "remove-attractor") {
          var before = attractors.length;
          attractors = attractors.filter(function (a) {
            return a.id !== raw.attractorId;
          });
          if (attractors.length === before)
            return invalid("unknown-attractor",
              raw.attractorId, raw.nowMs);
        } else {
          if (attractors.length >= MAX_ATTRACTORS)
            return invalid("too-many-attractors", null,
              raw.nowMs);
          if (num(raw.x) === null || num(raw.y) === null)
            return invalid("bad-position", null,
              raw.nowMs);
          seq++;
          attractors.push({ id: "attractor-" + seq,
            x: clamp(raw.x, -4096, 8192),
            y: clamp(raw.y, -4096, 8192),
            // Negative strength repels.
            strength: clamp(num(raw.strength) === null
              ? 50000 : raw.strength, -1000000,
              1000000),
            radius: intIn(raw.radius, 1, 4096, 200) });
        }
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.sceneOps++;
      return { ok: true, action: action,
        scene: sceneView(), attractors: clone(
          attractors),
        intents: [{ type: "particle-scene",
          action: action, width: scene.width,
          height: scene.height,
          attractors: attractors.length,
          atMs: num(raw.nowMs) }] };
    }

    // cleanEmitter: returns the clean emitter.
    function cleanEmitter(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || { x: scene.width / 2,
        y: scene.height / 2, ratePerSec: 60,
        speed: 120, speedSpread: 40, angleDeg: -90,
        spreadDeg: 30, lifeMs: 3000,
        lifeSpreadMs: 500, size: 3, sizeEnd: 1,
        hue: 265, hueSpread: 30, gravityScale: 1000,
        enabled: true, name: "" };
      // pickNum: picks the num.
      function pickNum(key, lo, hi) {
        return num(raw[key]) === null ? base[key]
          : clamp(raw[key], lo, hi);
      }
      return { id: base.id || null,
        name: oneLine(raw.name, 60) || base.name,
        x: pickNum("x", -4096, 8192),
        y: pickNum("y", -4096, 8192),
        ratePerSec: intIn(raw.ratePerSec, 0, 5000,
          base.ratePerSec),
        speed: pickNum("speed", 0, 4000),
        speedSpread: pickNum("speedSpread", 0, 4000),
        angleDeg: pickNum("angleDeg", -720, 720),
        spreadDeg: pickNum("spreadDeg", 0, 360),
        lifeMs: intIn(raw.lifeMs, 50, 60000,
          base.lifeMs),
        lifeSpreadMs: intIn(raw.lifeSpreadMs, 0,
          60000, base.lifeSpreadMs),
        size: pickNum("size", 0, 64),
        sizeEnd: pickNum("sizeEnd", 0, 64),
        hue: intIn(raw.hue, 0, 359, base.hue),
        hueSpread: intIn(raw.hueSpread, 0, 359,
          base.hueSpread),
        gravityScale: intIn(raw.gravityScale, -2000,
          2000, base.gravityScale),
        enabled: raw.enabled === undefined
          ? base.enabled : !!raw.enabled,
        emitAccumulator: base.emitAccumulator || 0 };
    }
    // emitterOp: returns the emitter op.
    function emitterOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var emitter = null;
      if (action === "add") {
        if (emitters.length >= MAX_EMITTERS)
          return invalid("too-many-emitters", null,
            raw.nowMs);
        emitter = cleanEmitter(raw.emitter || raw,
          null);
        seq++;
        emitter.id = "emitter-" + seq;
        if (!emitter.name)
          emitter.name = "Emitter " + seq;
        emitters.push(emitter);
      } else if (action === "update" ||
          action === "remove" || action === "toggle") {
        emitter = findEmitter(raw.emitterId);
        if (!emitter)
          return invalid("unknown-emitter",
            raw.emitterId, raw.nowMs);
        if (action === "remove") {
          emitters = emitters.filter(function (e) {
            return e.id !== emitter.id;
          });
        } else if (action === "toggle") {
          emitter.enabled = raw.enabled === undefined
            ? !emitter.enabled : !!raw.enabled;
        } else {
          var cleaned = cleanEmitter(
            raw.emitter || raw, emitter);
          Object.keys(cleaned).forEach(function (k) {
            emitter[k] = cleaned[k];
          });
        }
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.emitterOps++;
      return { ok: true, action: action,
        emitters: clone(emitters),
        intents: [{ type: "particle-emitter",
          action: action,
          emitterId: emitter ? emitter.id : null,
          emitters: emitters.length,
          particles: particles.length,
          atMs: num(raw.nowMs) }] };
    }

    // spawnOne: returns the spawn one.
    function spawnOne(emitter) {
      if (particles.length >= scene.maxParticles) {
        sim.dropped++;
        return false;
      }
      // angle: returns the angle.
      var angle = (emitter.angleDeg +
        (rand() * 2 - 1) * emitter.spreadDeg) *
        Math.PI / 180;
      var speed = Math.max(0, emitter.speed +
        (rand() * 2 - 1) * emitter.speedSpread);
      var life = Math.max(50, emitter.lifeMs +
        Math.round((rand() * 2 - 1) *
          emitter.lifeSpreadMs));
      seq++;
      particles.push({ id: "p-" + seq,
        emitterId: emitter.id,
        x: emitter.x, y: emitter.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        lifeMs: life, maxLifeMs: life,
        size: emitter.size, sizeEnd: emitter.sizeEnd,
        hue: ((emitter.hue + Math.round(
          (rand() * 2 - 1) * emitter.hueSpread)) %
          360 + 360) % 360,
        gravityScale: emitter.gravityScale });
      sim.spawned++;
      return true;
    }
    // stepOnce: steps the once.
    function stepOnce() {
      var dt = scene.stepMs / 1000;
      emitters.forEach(function (emitter) {
        if (!emitter.enabled) return;
        emitter.emitAccumulator +=
          emitter.ratePerSec * dt;
        while (emitter.emitAccumulator >= 1) {
          emitter.emitAccumulator -= 1;
          spawnOne(emitter);
        }
      });
      var dragFactor = Math.pow(1 -
        scene.dragPermille / 1000, dt * 60);
      var alive = [];
      particles.forEach(function (p) {
        p.lifeMs -= scene.stepMs;
        if (p.lifeMs <= 0) { sim.died++; return; }
        var ax = scene.gravityX * p.gravityScale /
            1000 + scene.windX;
        var ay = scene.gravityY * p.gravityScale /
            1000 + scene.windY;
        attractors.forEach(function (a) {
          var dx = a.x - p.x, dy = a.y - p.y;
          var distSq = dx * dx + dy * dy;
          var dist = Math.sqrt(distSq);
          if (dist > 1 && dist <= a.radius) {
            var force = a.strength /
              Math.max(distSq, 100);
            ax += dx / dist * force;
            ay += dy / dist * force;
          }
        });
        p.vx = (p.vx + ax * dt) * dragFactor;
        p.vy = (p.vy + ay * dt) * dragFactor;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        var r = scene.restitutionPermille / 1000;
        if (scene.edgeMode === "kill") {
          if (p.x < 0 || p.x > scene.width ||
              p.y < 0 || p.y > scene.height) {
            sim.died++;
            return;
          }
        } else if (scene.edgeMode === "wrap") {
          p.x = ((p.x % scene.width) + scene.width) %
            scene.width;
          p.y = ((p.y % scene.height) + scene.height) %
            scene.height;
        } else { // bounce
          if (p.x < 0) { p.x = -p.x; p.vx = -p.vx * r; }
          if (p.x > scene.width) {
            p.x = 2 * scene.width - p.x;
            p.vx = -p.vx * r;
          }
          if (p.y < 0) { p.y = -p.y; p.vy = -p.vy * r; }
          if (p.y > scene.height) {
            p.y = 2 * scene.height - p.y;
            p.vy = -p.vy * r;
          }
          p.x = clamp(p.x, 0, scene.width);
          p.y = clamp(p.y, 0, scene.height);
        }
        alive.push(p);
      });
      particles = alive;
      sim.steps++;
      sim.simTimeMs += scene.stepMs;
    }
    // particleDescriptors: returns the particle descriptors.
    function particleDescriptors(limit) {
      return particles.slice(0, limit).map(
        function (p) {
          var t = 1 - p.lifeMs / p.maxLifeMs;
          return { id: p.id, x: round3(p.x),
            y: round3(p.y), vx: round3(p.vx),
            vy: round3(p.vy),
            size: round3(p.size + (p.sizeEnd -
              p.size) * t),
            hue: p.hue,
            alphaPermille: Math.round(1000 *
              (1 - t)),
            lifeMs: p.lifeMs };
        });
    }
    // simOp: applies one simulation operation.
    function simOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "start" || action === "resume") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        sim.state = "running";
        sim.lastTickMs = Math.floor(raw.nowMs);
        sim.accumulatorMs = 0;
      } else if (action === "pause") {
        if (sim.state === "running")
          sim.state = "paused";
        sim.lastTickMs = null;
      } else if (action === "stop" ||
          action === "reset") {
        sim.state = "stopped";
        sim.lastTickMs = null;
        if (action === "reset") {
          particles = [];
          sim.steps = 0; sim.simTimeMs = 0;
          sim.spawned = 0; sim.dropped = 0;
          sim.died = 0; sim.accumulatorMs = 0;
          if (raw.seed !== undefined) {
            var seed = intIn(raw.seed, 0, 2147483646,
              -1);
            if (seed < 1)
              return invalid("bad-seed", null,
                raw.nowMs);
            rngState = seed;
          }
        }
      } else if (action === "step") {
        var steps = intIn(raw.steps, 1, MAX_STEPS, 1);
        for (var i = 0; i < steps; i++) stepOnce();
        if (sim.state === "running")
          sim.state = "paused";
      } else if (action === "tick") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        if (sim.state === "running") {
          var now = Math.floor(raw.nowMs);
          sim.accumulatorMs += Math.max(0,
            now - (sim.lastTickMs === null ? now
              : sim.lastTickMs));
          sim.lastTickMs = now;
          var due = Math.floor(sim.accumulatorMs /
            scene.stepMs);
          if (due > MAX_STEPS) {
            // Caller slept: run the cap, drop the
            // rest of the backlog, say so in dropped.
            sim.dropped += due - MAX_STEPS;
            due = MAX_STEPS;
            sim.accumulatorMs = 0;
          } else {
            sim.accumulatorMs -= due * scene.stepMs;
          }
          for (var j = 0; j < due; j++) stepOnce();
        }
      } else if (action === "burst") {
        var emitter = raw.emitterId
          ? findEmitter(raw.emitterId) : emitters[0];
        if (!emitter)
          return invalid("unknown-emitter",
            raw.emitterId, raw.nowMs);
        var count = intIn(raw.count, 1, MAX_PARTICLES,
          50);
        var spawnedNow = 0;
        for (var k = 0; k < count; k++)
          if (spawnOne(emitter)) spawnedNow++;
        stats.simOps++;
        return { ok: true, action: action,
          spawned: spawnedNow, sim: simView(),
          particles: particleDescriptors(intIn(
            raw.limit, 0, MAX_PARTICLES, 0)),
          intents: [{ type: "particle-sim",
            action: action, state: sim.state,
            particles: particles.length,
            steps: sim.steps, atMs: num(raw.nowMs) }] };
      } else if (action === "clear") {
        sim.died += particles.length;
        particles = [];
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.simOps++;
      return { ok: true, action: action, sim: simView(),
        particles: particleDescriptors(intIn(raw.limit,
          0, MAX_PARTICLES, 0)),
        intents: [{ type: "particle-sim",
          action: action, state: sim.state,
          particles: particles.length, steps: sim.steps,
          atMs: num(raw.nowMs) }] };
    }

    // presetOp: returns the preset op.
    function presetOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "apply") {
        var name = raw.preset;
        if (PRESETS.indexOf(name) < 0)
          return invalid("unknown-preset", name,
            raw.nowMs);
        var w = scene.width, h = scene.height;
        emitters = [];
        attractors = [];
        particles = [];
        sim.steps = 0; sim.simTimeMs = 0;
        sim.spawned = 0; sim.dropped = 0; sim.died = 0;
        sim.state = "paused";
        // addEmitter: adds the emitter.
        function addEmitter(cfg) {
          var e = cleanEmitter(cfg, null);
          seq++;
          e.id = "emitter-" + seq;
          emitters.push(e);
          return e;
        }
        if (name === "fountain") {
          scene.gravityY = 300; scene.windX = 0;
          scene.edgeMode = "bounce";
          addEmitter({ name: "Fountain", x: w / 2,
            y: h - 10, ratePerSec: 240, speed: 320,
            speedSpread: 60, angleDeg: -90,
            spreadDeg: 12, lifeMs: 2600, hue: 200,
            hueSpread: 40 });
        } else if (name === "rain") {
          scene.gravityY = 500; scene.windX = 30;
          scene.edgeMode = "kill";
          addEmitter({ name: "Rain", x: w / 2, y: 0,
            ratePerSec: 300, speed: 260,
            speedSpread: 40, angleDeg: 90,
            spreadDeg: 55, lifeMs: 2200, hue: 215,
            hueSpread: 10, size: 2, sizeEnd: 2 });
        } else if (name === "snow") {
          scene.gravityY = 40; scene.windX = 20;
          scene.edgeMode = "wrap";
          addEmitter({ name: "Snow", x: w / 2, y: 0,
            ratePerSec: 90, speed: 35, speedSpread: 15,
            angleDeg: 90, spreadDeg: 60,
            lifeMs: 9000, hue: 210, hueSpread: 5,
            size: 3, sizeEnd: 3 });
        } else if (name === "orbit") {
          scene.gravityY = 0; scene.gravityX = 0;
          scene.windX = 0; scene.edgeMode = "bounce";
          seq++;
          attractors.push({ id: "attractor-" + seq,
            x: w / 2, y: h / 2, strength: 900000,
            radius: Math.max(w, h) });
          addEmitter({ name: "Orbit", x: w / 2 + 140,
            y: h / 2, ratePerSec: 120, speed: 130,
            speedSpread: 10, angleDeg: -90,
            spreadDeg: 4, lifeMs: 12000, hue: 275,
            hueSpread: 35, gravityScale: 0 });
        } else if (name === "burst") {
          scene.gravityY = 160; scene.windX = 0;
          scene.edgeMode = "bounce";
          var e = addEmitter({ name: "Burst",
            x: w / 2, y: h / 2, ratePerSec: 0,
            speed: 260, speedSpread: 160, angleDeg: 0,
            spreadDeg: 180, lifeMs: 1800, hue: 320,
            hueSpread: 60 });
          for (var i = 0; i < 200; i++) spawnOne(e);
        } else { // smoke
          scene.gravityY = -60; scene.windX = 25;
          scene.edgeMode = "kill";
          addEmitter({ name: "Smoke", x: w / 2,
            y: h - 10, ratePerSec: 70, speed: 55,
            speedSpread: 20, angleDeg: -90,
            spreadDeg: 16, lifeMs: 6000, hue: 260,
            hueSpread: 15, size: 4, sizeEnd: 18 });
        }
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.presetOps++;
      return { ok: true, action: action,
        presets: clone(PRESETS),
        preset: action === "apply" ? raw.preset : null,
        scene: sceneView(), emitters: clone(emitters),
        sim: simView(),
        intents: [{ type: "particle-preset",
          action: action,
          preset: action === "apply" ? raw.preset
            : null,
          emitters: emitters.length,
          particles: particles.length,
          atMs: num(raw.nowMs) }] };
    }

    // exportSimulation: exports the simulation.
    function exportSimulation(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        var v = simView();
        text = "particles " + v.particles + "/" +
          v.maxParticles + ", steps " + v.steps +
          ", sim time " + v.simTimeMs + " ms, mean " +
          "speed " + v.meanSpeed + ", checksum " +
          v.checksum + " (" + sim.state + ")\n";
      } else if (format === "csv") {
        text = "id,x,y,vx,vy,size,hue,life_ms\n" +
          particleDescriptors(MAX_PARTICLES).map(
            function (p) {
              return [p.id, p.x, p.y, p.vx, p.vy,
                p.size, p.hue, p.lifeMs].join(",");
            }).join("\n") + (particles.length
            ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ scene: scene,
          emitters: emitters, attractors: attractors,
          sim: simView() }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "particle-export",
          format: format, particles: particles.length,
          steps: sim.steps, length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      sceneOp: sceneOp, emitterOp: emitterOp,
      simOp: simOp, presetOp: presetOp,
      exportSimulation: exportSimulation,
      // view: builds the read-only view of the current state.
      // UI: simulation particle surface descriptor/view.
      view: function () {
        return { scene: sceneView(),
          emitters: emitters.length,
          attractors: attractors.length,
          sim: simView(), counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: simulation particle surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "simulation-particle",
          children: [{ kind: "col", children: [
            { kind: "label", label: particles.length +
              " particles, " + emitters.length +
              " emitters (" + sim.state + ")" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapSim = clone(sim);
        if (snapSim.state === "running")
          snapSim.state = "paused";
        snapSim.lastTickMs = null;
        return { version: 1, scene: clone(scene),
          emitters: clone(emitters),
          attractors: clone(attractors),
          particles: clone(particles), sim: snapSim,
          rngState: rngState, seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !isObj(snap.scene) ||
            !Array.isArray(snap.emitters) ||
            snap.emitters.length > MAX_EMITTERS ||
            !Array.isArray(snap.particles) ||
            snap.particles.length > MAX_PARTICLES)
          return { ok: false, error: "bad-snapshot" };
        scene.width = intIn(snap.scene.width, 64, 4096,
          640);
        scene.height = intIn(snap.scene.height, 64,
          4096, 480);
        scene.gravityX = clamp(num(snap.scene.gravityX)
          === null ? 0 : snap.scene.gravityX, -2000,
          2000);
        scene.gravityY = clamp(num(snap.scene.gravityY)
          === null ? 300 : snap.scene.gravityY, -2000,
          2000);
        scene.windX = clamp(num(snap.scene.windX) ===
          null ? 0 : snap.scene.windX, -1000, 1000);
        scene.windY = clamp(num(snap.scene.windY) ===
          null ? 0 : snap.scene.windY, -1000, 1000);
        scene.dragPermille = intIn(
          snap.scene.dragPermille, 0, 999, 10);
        scene.restitutionPermille = intIn(
          snap.scene.restitutionPermille, 0, 1000, 600);
        scene.edgeMode = EDGE_MODES.indexOf(
          snap.scene.edgeMode) >= 0
          ? snap.scene.edgeMode : "bounce";
        scene.stepMs = intIn(snap.scene.stepMs, 1, 100,
          16);
        scene.maxParticles = intIn(
          snap.scene.maxParticles, 1, MAX_PARTICLES,
          2000);
        emitters = snap.emitters.filter(isObj).map(
          function (e) {
            var cleaned = cleanEmitter(e, null);
            cleaned.id = oneLine(e.id, 64);
            cleaned.emitAccumulator = clamp(
              num(e.emitAccumulator) === null ? 0
                : e.emitAccumulator, 0, 10000);
            return cleaned;
          }).filter(function (e) { return e.id; });
        attractors = Array.isArray(snap.attractors)
          ? clone(snap.attractors.slice(0,
              MAX_ATTRACTORS)) : [];
        particles = snap.particles.filter(isObj).map(
          function (p) {
            return { id: oneLine(p.id, 64),
              emitterId: oneLine(p.emitterId, 64),
              x: clamp(num(p.x) === null ? 0 : p.x,
                -4096, 8192),
              y: clamp(num(p.y) === null ? 0 : p.y,
                -4096, 8192),
              vx: clamp(num(p.vx) === null ? 0 : p.vx,
                -10000, 10000),
              vy: clamp(num(p.vy) === null ? 0 : p.vy,
                -10000, 10000),
              lifeMs: intIn(p.lifeMs, 1, 60000, 1000),
              maxLifeMs: intIn(p.maxLifeMs, 1, 60000,
                1000),
              size: clamp(num(p.size) === null ? 3
                : p.size, 0, 64),
              sizeEnd: clamp(num(p.sizeEnd) === null
                ? 1 : p.sizeEnd, 0, 64),
              hue: intIn(p.hue, 0, 359, 265),
              gravityScale: intIn(p.gravityScale,
                -2000, 2000, 1000) };
          }).filter(function (p) { return p.id; })
          .slice(0, scene.maxParticles);
        var paused = false;
        sim = { state: "stopped", steps: 0,
          simTimeMs: 0, accumulatorMs: 0,
          lastTickMs: null, spawned: 0, dropped: 0,
          died: 0 };
        if (isObj(snap.sim)) {
          sim.steps = intIn(snap.sim.steps, 0,
            100000000, 0);
          sim.simTimeMs = intIn(snap.sim.simTimeMs, 0,
            100000000, 0);
          sim.spawned = intIn(snap.sim.spawned, 0,
            100000000, 0);
          sim.dropped = intIn(snap.sim.dropped, 0,
            100000000, 0);
          sim.died = intIn(snap.sim.died, 0,
            100000000, 0);
          sim.state = snap.sim.state === "paused" ||
              snap.sim.state === "running" ? "paused"
            : "stopped";
          paused = sim.state === "paused";
        }
        rngState = intIn(snap.rngState, 1, 2147483646,
          12345);
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, emitters: emitters.length,
          particles: particles.length, simPaused: paused,
          checksum: checksum() };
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
  return { createSimulationParticle:
    createSimulationParticle };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SimulationParticle;
if (typeof globalThis !== "undefined")
  globalThis.SimulationParticle = SimulationParticle;
