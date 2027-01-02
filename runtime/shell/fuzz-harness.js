// Fuzz/property harness for snapshot restore +
// intent validation (tok-ui 0.99.13): pure JS, ES5,
// require()s nothing -- the host hands in model
// factories, seed snapshots and an intent registry
// (stress-harness precedent). The models promise
// "validation never throws"; the stress harness
// checks that under well-formed load, this checks
// it under malformed input: seeded mutations of a
// real snapshot (type flips, deleted/renamed keys,
// junk values, oversize strings/arrays, non-finite
// numbers) fed to restore(), and mutated intents
// fed to validateIntent().
//
// Properties checked, per case:
//  snapshot: restore() never throws and returns an
//    object with a boolean ok (or a bare boolean:
//    wm.restore(string) is un-minimize by design);
//    an accepted restore
//    is a fixed point -- snapshot() of the result
//    is JSON-serializable and restores ok into a
//    second fresh instance at the same nowMs.
//  intent: validateIntent() never throws and
//    returns {ok:boolean, known:boolean,
//    errors:[], extraFields:[]}; an unmutated
//    generated intent (required fields sampled by
//    kind) validates ok; an unknown type is
//    refused, and accepted-with-warning only under
//    {allowUnknown:true}; an extra field is
//    reported in extraFields, never fatal.
// Refusals are success here (validation working);
// only throws, bad result shapes and broken fixed
// points fail the report. Deterministic: same
// seed + same inputs = same report, failures carry
// seed/iteration/name so a case replays exactly.
var FuzzHarness = (function () {
  var MAX_CASES = 100000;
  var DEFAULT_CASES = 1000;
  var JUNK = [null, true, false, 0, -1, 3.5, 1e15,
    NaN, Infinity, -Infinity, "", "x", "__proto__",
    [], {}, [null, null], { nested: { deep: [1] } }];

  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // rng: returns the rng.
  function rng(seed) {
    // state: returns the current state.
    var state = (Math.floor(num(seed, 1)) >>> 0) || 1;
    return function () {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return v === undefined ? undefined
      : JSON.parse(JSON.stringify(v));
  }
  // pick: picks.
  function pick(rand, arr) {
    return arr[Math.floor(rand() * arr.length)];
  }
  // Collect [parent, key] slots under root (depth
  // capped) so a mutation can hit any nested field.
  function slots(root) {
    var out = [];
    (function walk(v, depth) {
      if (!v || typeof v !== "object" || depth > 8)
        return;
      var keys = Array.isArray(v)
        ? v.map(function (_, i) { return i; })
        : Object.keys(v);
      keys.forEach(function (k) {
        out.push([v, k]);
        walk(v[k], depth + 1);
      });
    })(root, 0);
    return out;
  }
  // junkValue: returns the junk value.
  function junkValue(rand) {
    var v = pick(rand, JUNK);
    if (rand() < 0.08) { // oversize string
      var s = "";
      while (s.length < 5000) s += "0123456789abcdef";
      return s;
    }
    if (rand() < 0.08) { // oversize array
      var a = [];
      for (var i = 0; i < 300; i++) a.push(i);
      return a;
    }
    return clone(v) === undefined ? v : clone(v);
  }
  // Deep-clone value, apply 1-3 seeded mutations.
  // The input is never mutated. A non-object input
  // mutates to a junk value outright.
  function mutate(value, rand) {
    rand = typeof rand === "function" ? rand : rng(1);
    var root = clone(value);
    if (!root || typeof root !== "object")
      return junkValue(rand);
    var rounds = 1 + Math.floor(rand() * 3);
    for (var r = 0; r < rounds; r++) {
      var all = slots(root);
      if (!all.length) break;
      var slot = pick(rand, all);
      var parent = slot[0], key = slot[1];
      var op = Math.floor(rand() * 7);
      if (op === 0) parent[key] = junkValue(rand);
      else if (op === 1) {
        if (Array.isArray(parent))
          parent.splice(key, 1);
        else delete parent[key];
      } else if (op === 2 &&
          typeof parent[key] === "number")
        parent[key] = String(parent[key]);
      else if (op === 3 &&
          typeof parent[key] === "string")
        parent[key] = parent[key].slice(0, 1) +
          "\x00\x1f" + parent[key];
      else if (op === 4 && isObj(parent)) {
        parent[key + "Fuzz"] = parent[key];
        delete parent[key];
      } else if (op === 5 && Array.isArray(parent[key]))
        parent[key] = parent[key].concat(
          parent[key], parent[key]);
      else if (isObj(parent))
        parent.extraFuzzField = junkValue(rand);
      else parent[key] = junkValue(rand);
    }
    return root;
  }

  // cases: returns the cases.
  function cases(opts) {
    var n = Math.floor(num(opts && opts.cases,
      DEFAULT_CASES));
    if (!(n > 0)) n = DEFAULT_CASES;
    return Math.min(n, MAX_CASES);
  }
  // fail: builds a failure result with an error code.
  function fail(list, entry) {
    if (list.length < 20) list.push(entry);
  }

  // entries: [{name, make, snapshot}] -- make()
  // returns a fresh model instance; snapshot is a
  // valid snapshot object for it (host-produced).
  // opts: {cases (per entry), seed, nowMs}
  function fuzzSnapshots(entries, opts) {
    opts = opts || {};
    var per = cases(opts);
    var seed = Math.floor(num(opts.seed, 1)) || 1;
    var nowMs = num(opts.nowMs, 1000);
    var rand = rng(seed);
    var report = { ok: true, seed: seed,
      casesPerEntry: per, total: 0, accepted: 0,
      refused: 0, threw: 0, shapeViolations: 0,
      fixedPointFailures: 0, perEntry: {},
      failures: [] };
    (Array.isArray(entries) ? entries : [])
      .forEach(function (entry) {
        var name = entry && entry.name || "?";
        var stat = { cases: 0, accepted: 0,
          refused: 0, failures: 0 };
        report.perEntry[name] = stat;
        if (!entry || typeof entry.make !== "function")
          return;
        for (var i = 0; i < per; i++) {
          // Every tenth case replaces the whole
          // snapshot with junk (truncated/corrupt
          // storage), the rest mutate inside it.
          var mutated = i % 10 === 9
            ? junkValue(rand)
            : mutate(entry.snapshot, rand);
          report.total++; stat.cases++;
          var model = null, result = null;
          try {
            model = entry.make();
            result = model.restore(mutated, nowMs);
          } catch (e) {
            report.threw++; stat.failures++;
            fail(report.failures, { entry: name,
              iteration: i, kind: "threw",
              message: String(e && e.message || e) });
            continue;
          }
          if (typeof result === "boolean")
            result = { ok: result };
          if (!isObj(result) ||
              typeof result.ok !== "boolean") {
            report.shapeViolations++;
            stat.failures++;
            fail(report.failures, { entry: name,
              iteration: i, kind: "bad-shape" });
            continue;
          }
          if (!result.ok) {
            report.refused++; stat.refused++;
            continue;
          }
          report.accepted++; stat.accepted++;
          // Fixed point: own snapshot must restore.
          try {
            var snap = model.snapshot(nowMs);
            JSON.stringify(snap);
            var again = entry.make()
              .restore(clone(snap), nowMs);
            if (!isObj(again) || again.ok !== true)
              throw new Error("re-restore refused");
          } catch (e2) {
            report.fixedPointFailures++;
            stat.failures++;
            fail(report.failures, { entry: name,
              iteration: i, kind: "fixed-point",
              message: String(e2 && e2.message || e2) });
          }
        }
      });
    report.ok = !report.threw &&
      !report.shapeViolations &&
      !report.fixedPointFailures;
    return report;
  }

  // sample: samples.
  function sample(kind, rand) {
    if (kind === "string")
      return pick(rand, ["win-1", "files", "left",
        "app", ""]);
    if (kind === "number")
      return Math.floor(rand() * 100);
    if (kind === "boolean") return rand() < 0.5;
    if (kind === "array") return ["win-1"];
    if (kind === "object")
      return { x: 0, y: 0, w: 320, h: 200 };
    return "any";
  }
  // validIntent: reports whether it is valid the intent.
  function validIntent(entry, rand) {
    var intent = { type: entry.type };
    Object.keys(entry.required || {})
      .forEach(function (f) {
        intent[f] = sample(entry.required[f], rand);
      });
    Object.keys(entry.optional || {})
      .forEach(function (f) {
        if (rand() < 0.5)
          intent[f] = sample(entry.optional[f], rand);
      });
    return intent;
  }

  // registry: an intent-registry instance (entries()
  // + validateIntent()). opts: {cases, seed}
  function fuzzIntents(registry, opts) {
    opts = opts || {};
    var total = cases(opts);
    var seed = Math.floor(num(opts.seed, 1)) || 1;
    var rand = rng(seed);
    var report = { ok: true, seed: seed, total: 0,
      validChecked: 0, mutatedAccepted: 0,
      mutatedRefused: 0, threw: 0,
      shapeViolations: 0, propertyFailures: 0,
      failures: [] };
    if (!registry ||
        typeof registry.entries !== "function" ||
        typeof registry.validateIntent !== "function")
      return { ok: false, seed: seed, total: 0,
        failures: [{ kind: "bad-registry" }] };
    var entries = registry.entries();
    // checkShape: checks the shape.
    function checkShape(r, i, what) {
      if (!isObj(r) || typeof r.ok !== "boolean" ||
          typeof r.known !== "boolean" ||
          !Array.isArray(r.errors) ||
          !Array.isArray(r.extraFields)) {
        report.shapeViolations++;
        fail(report.failures, { iteration: i,
          kind: "bad-shape", what: what });
        return false;
      }
      return true;
    }
    for (var i = 0; i < total; i++) {
      var entry = pick(rand, entries);
      var intent = validIntent(entry, rand);
      report.total++;
      try {
        // Property 1: generated-valid validates ok.
        var good = registry.validateIntent(
          clone(intent));
        if (checkShape(good, i, "valid")) {
          report.validChecked++;
          if (!good.ok || !good.known) {
            report.propertyFailures++;
            fail(report.failures, { iteration: i,
              kind: "valid-refused",
              type: entry.type, errors: good.errors });
          }
        }
        // Property 2: extra field reported, not fatal.
        var extra = clone(intent);
        extra.extraFuzzField = 1;
        var er = registry.validateIntent(extra);
        if (checkShape(er, i, "extra") &&
            (!er.ok || er.extraFields.indexOf(
              "extraFuzzField") < 0)) {
          report.propertyFailures++;
          fail(report.failures, { iteration: i,
            kind: "extra-field", type: entry.type });
        }
        // Property 3: mutated intent never throws,
        // always returns the stated shape.
        var mutated = mutate(intent, rand);
        var mr = registry.validateIntent(mutated);
        if (checkShape(mr, i, "mutated")) {
          if (mr.ok) report.mutatedAccepted++;
          else report.mutatedRefused++;
        }
      } catch (e) {
        report.threw++;
        fail(report.failures, { iteration: i,
          kind: "threw", type: entry.type,
          message: String(e && e.message || e) });
      }
    }
    // Property 4: unknown-type discipline.
    try {
      var unknown = { type: "fuzz-no-such-intent" };
      var strict = registry.validateIntent(unknown);
      var lax = registry.validateIntent(unknown,
        { allowUnknown: true });
      if (strict.ok || strict.known ||
          !lax.ok || lax.known) {
        report.propertyFailures++;
        fail(report.failures,
          { kind: "unknown-discipline" });
      }
    } catch (e2) {
      report.threw++;
      fail(report.failures, { kind: "threw",
        what: "unknown",
        message: String(e2 && e2.message || e2) });
    }
    report.ok = !report.threw &&
      !report.shapeViolations &&
      !report.propertyFailures;
    return report;
  }

  // Aggregate: runFuzz({snapshots: entries,
  // registry}, opts) -- either part may be omitted.
  function runFuzz(parts, opts) {
    parts = parts || {};
    var out = { ok: true, snapshots: null,
      intents: null };
    if (parts.snapshots) {
      out.snapshots = fuzzSnapshots(
        parts.snapshots, opts);
      out.ok = out.ok && out.snapshots.ok;
    }
    if (parts.registry) {
      out.intents = fuzzIntents(parts.registry,
        opts);
      out.ok = out.ok && out.intents.ok;
    }
    return out;
  }

  return { runFuzz: runFuzz,
    fuzzSnapshots: fuzzSnapshots,
    fuzzIntents: fuzzIntents, mutate: mutate,
    rng: rng, DEFAULT_CASES: DEFAULT_CASES,
    MAX_CASES: MAX_CASES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FuzzHarness;
if (typeof globalThis !== "undefined")
  globalThis.FuzzHarness = FuzzHarness;
