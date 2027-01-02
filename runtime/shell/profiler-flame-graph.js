// Profiler + flame graph model (tok-ui
// 0.99.60): pure JS, ES5, require()s nothing.
// NO SAMPLER: a host profiler (perf/samply/
// Instruments) feeds folded stacks in; this is
// the analysis layer -- capped profiles, a
// deterministic call tree with self/inclusive
// counts, flame layout rects, zoom to a node,
// search highlighting, top functions, hot path,
// baseline-vs-current comparison in percentage
// points, and collapsed-stack export. Start/stop
// are intents for the host; ingest is validated
// (positive integer counts, capped depth/frames,
// total cap) and refused by name, never silently
// truncated. Profiles snapshot; zoom and search
// do not.
var ProfilerFlameGraph = (function () {
  var MAX_PROFILES = 4, MAX_STACKS = 5000;
  var MAX_DEPTH = 128, MAX_FRAMES = 10000;
  var MAX_TOTAL = 100000000;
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
  // round4: rounds a number to four decimal places.
  function round4(v) {
    return Math.round(v * 10000) / 10000;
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
  // Frame names keep their punctuation (Rust/C++
  // symbols) but lose control characters and the
  // folded-stack separators, so export round-trips.
  function cleanFrame(v) {
    if (typeof v !== "string") return null;
    var name = v.replace(/[\u0000-\u001f\u007f;]/g,
      " ").replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, 256);
    return name || null;
  }

  // createProfilerFlameGraph: creates the profiler flame graph model
  // with validated state and intents.
  function createProfilerFlameGraph(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var profiles = [];
    var byId = Object.create(null);
    var stats = { ingests: 0, samples: 0,
      compares: 0, exports: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "profile-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // profileOf: returns the profile of.
    function profileOf(raw) {
      return byId[isObj(raw) ? raw.profileId : null];
    }
    // Folded stacks: [{frames:[root..leaf], count}]
    // or the text form "a;b;c 12" per line. Both
    // normalise to the same capped list; duplicate
    // stacks merge.
    function cleanStacks(raw) {
      var list = [];
      if (typeof raw === "string") {
        var lines = raw.split("\n");
        if (lines.length > MAX_STACKS)
          return null;
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].replace(/^\s+|\s+$/g,
            "");
          if (!line) continue;
          var at = line.lastIndexOf(" ");
          if (at < 0) return null;
          var count = Number(line.slice(at + 1));
          list.push({ frames: line.slice(0, at)
              .split(";"), count: count });
        }
      } else if (Array.isArray(raw)) {
        if (raw.length > MAX_STACKS) return null;
        list = raw;
      } else return null;
      var merged = Object.create(null);
      var order = [];
      var total = 0;
      var frameNames = Object.create(null);
      for (var j = 0; j < list.length; j++) {
        var entry = isObj(list[j]) ? list[j] : {};
        if (!Array.isArray(entry.frames) ||
            !entry.frames.length ||
            entry.frames.length > MAX_DEPTH)
          return null;
        var count2 = num(entry.count);
        if (count2 === null || count2 <= 0 ||
            Math.floor(count2) !== count2)
          return null;
        var frames = [];
        for (var k = 0; k < entry.frames.length;
            k++) {
          var name = cleanFrame(entry.frames[k]);
          if (!name) return null;
          frames.push(name);
          frameNames[name] = 1;
        }
        if (Object.keys(frameNames).length >
            MAX_FRAMES)
          return null;
        total += count2;
        if (total > MAX_TOTAL) return null;
        var key = frames.join(";");
        if (!merged[key]) {
          merged[key] = { frames: frames, count: 0 };
          order.push(key);
        }
        merged[key].count += count2;
      }
      order.sort();
      return { stacks: order.map(function (key) {
          return merged[key];
        }), total: total,
        frameCount: Object.keys(frameNames).length };
    }
    // defineProfile: returns the define profile.
    function defineProfile(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-profile", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          profiles.length >= MAX_PROFILES)
        return invalid("profiles-full", raw.id,
          raw.nowMs);
      var cleaned = raw.stacks === undefined
        ? { stacks: [], total: 0, frameCount: 0 }
        : cleanStacks(raw.stacks);
      if (!cleaned)
        return invalid("bad-stacks", raw.id,
          raw.nowMs);
      var p = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        target: cleanText(raw.target, 128) || null,
        state: "idle",
        stacks: cleaned.stacks,
        total: cleaned.total,
        frameCount: cleaned.frameCount,
        zoomPath: [], search: "",
        minPercent: clamp(num(raw.minPercent) || 0,
          0, 100) };
      if (byId[p.id]) {
        for (var m = 0; m < profiles.length; m++)
          if (profiles[m].id === p.id)
            profiles[m] = p;
      } else profiles.push(p);
      byId[p.id] = p;
      return { ok: true, profileId: p.id,
        total: p.total, stacks: p.stacks.length,
        intents: [] };
    }
    // Start/stop are host requests; the host
    // confirms by ingesting (or applyHostEvent).
    function sessionAction(raw) {
      raw = isObj(raw) ? raw : {};
      var p = profileOf(raw);
      if (!p) return invalid("bad-profile",
        raw.profileId, raw.nowMs);
      var action = raw.action;
      if (action === "start") {
        if (p.state === "recording")
          return invalid("bad-state:recording",
            action, raw.nowMs);
        p.state = "recording";
      } else if (action === "stop") {
        if (p.state !== "recording")
          return invalid("bad-state:" + p.state,
            action, raw.nowMs);
        p.state = "idle";
      } else if (action === "clear") {
        p.stacks = [];
        p.total = 0;
        p.frameCount = 0;
        p.zoomPath = [];
        p.search = "";
      } else if (action === "remove") {
        profiles.splice(profiles.indexOf(p), 1);
        delete byId[p.id];
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, profileId: p.id,
        action: action, state: p.state,
        intents: [{ type: "profile-session",
          profileId: p.id, action: action,
          state: p.state, target: p.target,
          atMs: num(raw.nowMs) }] };
    }
    // ingest: returns the ingest.
    function ingest(raw) {
      raw = isObj(raw) ? raw : {};
      var p = profileOf(raw);
      if (!p || hasSecret(raw, 0))
        return invalid("bad-profile", raw.profileId,
          raw.nowMs);
      var cleaned = cleanStacks(raw.stacks);
      if (!cleaned)
        return invalid("bad-stacks", p.id, raw.nowMs);
      if (raw.append) {
        var combined = cleanStacks(
          p.stacks.concat(cleaned.stacks));
        if (!combined)
          return invalid("bad-stacks", p.id,
            raw.nowMs);
        cleaned = combined;
      }
      p.stacks = cleaned.stacks;
      p.total = cleaned.total;
      p.frameCount = cleaned.frameCount;
      p.state = "idle";
      p.zoomPath = [];
      stats.ingests++;
      stats.samples += cleaned.total;
      var top = topFunctions(p, 1);
      return { ok: true, profileId: p.id,
        total: p.total, stacks: p.stacks.length,
        frames: p.frameCount,
        topSelf: top.length ? top[0] : null,
        intents: [{ type: "profile-result",
          profileId: p.id, total: p.total,
          stacks: p.stacks.length,
          frames: p.frameCount,
          topSelf: top.length ? top[0].name : null,
          atMs: num(raw.nowMs) }] };
    }
    // Call tree from folded stacks. Children sort
    // by name (stable layout) -- weight order is
    // available via topFunctions, not the flame.
    function buildTree(p) {
      var root = { name: "(all)", self: 0,
        inclusive: p.total,
        children: Object.create(null) };
      p.stacks.forEach(function (stack) {
        var node = root;
        stack.frames.forEach(function (name, i) {
          if (!node.children[name])
            node.children[name] = { name: name,
              self: 0, inclusive: 0,
              children: Object.create(null) };
          node = node.children[name];
          node.inclusive += stack.count;
          if (i === stack.frames.length - 1)
            node.self += stack.count;
        });
      });
      return root;
    }
    // nodeAt: returns the node at.
    function nodeAt(root, path) {
      var node = root;
      for (var i = 0; i < path.length; i++) {
        node = node.children[path[i]];
        if (!node) return null;
      }
      return node;
    }
    // percent: returns the percent.
    function percent(p, count) {
      return p.total
        ? round4(count / p.total * 100) : 0;
    }
    // topFunctions: returns the top functions.
    function topFunctions(p, limit) {
      var byName = Object.create(null);
      p.stacks.forEach(function (stack) {
        var seen = Object.create(null);
        stack.frames.forEach(function (name, i) {
          if (!byName[name])
            byName[name] = { name: name, self: 0,
              inclusive: 0 };
          if (!seen[name]) {
            byName[name].inclusive += stack.count;
            seen[name] = 1;
          }
          if (i === stack.frames.length - 1)
            byName[name].self += stack.count;
        });
      });
      return Object.keys(byName).map(function (name) {
        var f = byName[name];
        return { name: f.name, self: f.self,
          selfPercent: percent(p, f.self),
          inclusive: f.inclusive,
          inclusivePercent: percent(p,
            f.inclusive) };
      }).sort(function (a, b) {
        return b.self - a.self ||
          (a.name < b.name ? -1 : 1);
      }).slice(0, clamp(limit || 10, 1, 100));
    }
    // hotPath: returns the hot path.
    function hotPath(p) {
      var node = buildTree(p);
      var path = [];
      while (true) {
        var names = Object.keys(node.children);
        if (!names.length) break;
        names.sort(function (a, b) {
          return node.children[b].inclusive -
            node.children[a].inclusive ||
            (a < b ? -1 : 1);
        });
        node = node.children[names[0]];
        path.push({ name: node.name,
          inclusive: node.inclusive,
          percent: percent(p, node.inclusive),
          self: node.self });
        if (path.length > MAX_DEPTH) break;
      }
      return path;
    }
    // Flame rects: x/w as fractions of the zoomed
    // node's inclusive count, depth from the zoom
    // root. Nodes under minPercent prune from the
    // layout only, and the pruned share is named.
    function flameLayout(p) {
      var root = buildTree(p);
      var zoom = nodeAt(root, p.zoomPath) || root;
      var rects = [];
      var pruned = 0;
      var needle = p.search.toLowerCase();
      // walk: walks the entry tree depth-first.
      function walk(node, path, x, depth) {
        var w = zoom.inclusive
          ? node.inclusive / zoom.inclusive : 0;
        var pct = percent(p, node.inclusive);
        if (depth > 0 && pct < p.minPercent) {
          pruned += node.inclusive;
          return;
        }
        rects.push({ name: node.name,
          path: path.slice(), depth: depth,
          x: round4(x), w: round4(w),
          self: node.self,
          inclusive: node.inclusive,
          percent: pct,
          selfPercent: percent(p, node.self),
          match: !!needle && node.name
            .toLowerCase().indexOf(needle) >= 0 });
        var childX = x;
        Object.keys(node.children).sort()
          .forEach(function (name) {
            var child = node.children[name];
            walk(child, path.concat([name]), childX,
              depth + 1);
            childX += zoom.inclusive
              ? child.inclusive / zoom.inclusive : 0;
          });
      }
      walk(zoom, p.zoomPath.slice(), 0, 0);
      var matched = 0;
      rects.forEach(function (r) {
        if (r.match) matched += r.self;
      });
      return { rects: rects, pruned: pruned,
        prunedPercent: percent(p, pruned),
        matchedSelf: matched,
        matchedPercent: percent(p, matched),
        maxDepth: rects.reduce(function (m, r) {
          return Math.max(m, r.depth);
        }, 0) };
    }
    // flameView: returns the flame view.
    function flameView(raw) {
      raw = isObj(raw) ? raw : {};
      var p = profileOf(raw);
      if (!p) return invalid("bad-profile",
        raw.profileId, raw.nowMs);
      var action = raw.action || "view";
      if (action === "zoom") {
        if (!Array.isArray(raw.path) ||
            raw.path.length > MAX_DEPTH)
          return invalid("bad-path", p.id, raw.nowMs);
        var path = raw.path.map(cleanFrame);
        if (path.indexOf(null) >= 0 ||
            !nodeAt(buildTree(p), path))
          return invalid("bad-path",
            raw.path.join(";"), raw.nowMs);
        p.zoomPath = path;
      } else if (action === "zoom-out") {
        p.zoomPath = p.zoomPath.slice(0, -1);
      } else if (action === "reset") {
        p.zoomPath = [];
        p.search = "";
      } else if (action === "search") {
        p.search = cleanText(raw.query, 128);
      } else if (action === "min-percent") {
        p.minPercent = clamp(
          num(raw.minPercent) || 0, 0, 100);
      } else if (action !== "view") {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      var layout = flameLayout(p);
      return { ok: true, profileId: p.id,
        action: action, zoomPath: p.zoomPath.slice(),
        search: p.search, minPercent: p.minPercent,
        rects: layout.rects,
        prunedPercent: layout.prunedPercent,
        matchedPercent: layout.matchedPercent,
        maxDepth: layout.maxDepth,
        intents: action === "view" ? [] :
          [{ type: "flame-view",
            profileId: p.id, action: action,
            zoomPath: p.zoomPath.slice(),
            search: p.search,
            matchedPercent: layout.matchedPercent,
            atMs: num(raw.nowMs) }] };
    }
    // selfByName: returns the self by name.
    function selfByName(p) {
      var out = Object.create(null);
      topFunctions(p, MAX_FRAMES).forEach(
        function (f) { out[f.name] = f; });
      return out;
    }
    // Baseline vs current, in percentage points of
    // self time; only movers past the threshold,
    // biggest absolute move first.
    function compare(raw) {
      raw = isObj(raw) ? raw : {};
      var base = byId[raw.baselineId];
      var cur = byId[raw.currentId];
      if (!base || !cur || base === cur)
        return invalid("bad-compare", raw.baselineId,
          raw.nowMs);
      if (!base.total || !cur.total)
        return invalid("empty-profile",
          !base.total ? base.id : cur.id, raw.nowMs);
      var threshold = clamp(
        num(raw.thresholdPp) === null ? 0.1
          : raw.thresholdPp, 0, 100);
      var a = selfByName(base);
      var b = selfByName(cur);
      var names = Object.create(null);
      Object.keys(a).forEach(function (n) {
        names[n] = 1;
      });
      Object.keys(b).forEach(function (n) {
        names[n] = 1;
      });
      var movers = Object.keys(names).map(
        function (name) {
          var from = a[name]
            ? a[name].selfPercent : 0;
          var to = b[name] ? b[name].selfPercent : 0;
          return { name: name, fromPercent: from,
            toPercent: to,
            deltaPp: round4(to - from) };
        }).filter(function (m) {
          return Math.abs(m.deltaPp) >= threshold;
        }).sort(function (x, y) {
          return Math.abs(y.deltaPp) -
            Math.abs(x.deltaPp) ||
            (x.name < y.name ? -1 : 1);
        }).slice(0, 100);
      stats.compares++;
      return { ok: true, baselineId: base.id,
        currentId: cur.id, thresholdPp: threshold,
        movers: movers,
        regressions: movers.filter(function (m) {
          return m.deltaPp > 0;
        }).length,
        improvements: movers.filter(function (m) {
          return m.deltaPp < 0;
        }).length,
        intents: [{ type: "flame-compare",
          baselineId: base.id, currentId: cur.id,
          movers: movers.length,
          thresholdPp: threshold,
          atMs: num(raw.nowMs) }] };
    }
    // exportProfile: exports the profile.
    function exportProfile(raw) {
      raw = isObj(raw) ? raw : {};
      var p = profileOf(raw);
      if (!p) return invalid("bad-profile",
        raw.profileId, raw.nowMs);
      var format = raw.format === "json"
        ? "json" : "collapsed";
      var text = format === "json"
        ? JSON.stringify({ profileId: p.id,
            total: p.total,
            top: topFunctions(p, 20),
            stacks: p.stacks })
        : p.stacks.map(function (s) {
            return s.frames.join(";") + " " + s.count;
          }).join("\n");
      stats.exports++;
      return { ok: true, profileId: p.id,
        format: format, text: text,
        lines: p.stacks.length,
        intents: [{ type: "profile-export",
          profileId: p.id, format: format,
          lines: p.stacks.length, total: p.total,
          atMs: num(raw.nowMs) }] };
    }
    // profileView: returns the profile view.
    function profileView(p) {
      var layout = flameLayout(p);
      return { id: p.id, label: p.label,
        target: p.target, state: p.state,
        total: p.total, stacks: p.stacks.length,
        frames: p.frameCount,
        zoomPath: p.zoomPath.slice(),
        search: p.search, minPercent: p.minPercent,
        top: topFunctions(p, 10),
        hotPath: hotPath(p),
        rects: layout.rects,
        matchedPercent: layout.matchedPercent,
        prunedPercent: layout.prunedPercent };
    }

    (Array.isArray(opts.profiles)
      ? opts.profiles : []).forEach(defineProfile);

    // view: builds the read-only view of the current state.
    // UI: profiler flame graph surface descriptor/view.
    function view() {
      return { profiles: profiles.map(profileView),
        stats: clone(stats) };
    }
    return {
      defineProfile: defineProfile,
      sessionAction: sessionAction,
      ingest: ingest, flameView: flameView,
      compare: compare, exportProfile: exportProfile,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: profiler flame graph surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().profiles.forEach(function (p) {
          kids.push({ kind: "label",
            label: p.label + ": " + p.total +
              " samples" });
          p.top.slice(0, 8).forEach(function (f) {
            kids.push({ kind: "button",
              id: "flame:" + p.id + ":" + f.name,
              label: f.name + " " + f.selfPercent +
                "%", icon: "flame", ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No profiles" });
        return { kind: "panel",
          id: "profiler-flame-graph",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          profiles: profiles.map(function (p) {
            return { id: p.id, label: p.label,
              target: p.target,
              minPercent: p.minPercent,
              stacks: clone(p.stacks) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.profiles))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createProfilerFlameGraph();
        snap.profiles.slice(0, MAX_PROFILES)
          .forEach(function (p) {
            if (isObj(p)) fresh.defineProfile(p);
          });
        var fs = fresh.snapshot();
        profiles = [];
        byId = Object.create(null);
        fs.profiles.forEach(function (p) {
          defineProfile(p);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, profiles: profiles.length };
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
  return { createProfilerFlameGraph:
    createProfilerFlameGraph };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ProfilerFlameGraph;
if (typeof globalThis !== "undefined")
  globalThis.ProfilerFlameGraph =
    ProfilerFlameGraph;
