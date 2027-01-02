// Performance/stress harness for the shell models
// (tok-ui 0.99.12): pure JS, ES5, require()s nothing
// -- the host constructs model instances and hands
// them in (shell-controller precedent). One seeded
// event mix (default 10,000 events) drives dock /
// notifications / clipboard / WM / workspaces /
// window-switcher past their caps, then reports:
// per-op counts, exceptions caught (models promise
// validation never throws -- this is the check),
// cap observations (observed vs limit per model),
// a deterministic FNV-1a checksum of the final
// snapshots (same seed + same models = same
// checksum, on node and tok-js alike), optional
// snapshot/restore round-trip into fresh instances,
// and timing from an injected clock.
//
// Timing honesty: the harness reads no clock itself.
// opts.nowFn is the host's (Date.now in the demo, a
// fixed-step fake in tests, which makes the whole
// report byte-deterministic). Without nowFn,
// elapsedMs/eventsPerSec report null -- never a
// fabricated number. Sandbox timing is sandbox
// timing; on-box numbers come from running
// examples/stress-harness-demo.mjs on the reference machine's box.
var StressHarness = (function () {
  var MAX_EVENTS = 1000000;
  var DEFAULT_EVENTS = 10000;
  var ZONES = ["left", "right", "top-left",
    "bottom-right", "center", "maximize"];
  var PRIORITIES = ["low", "normal", "high",
    "critical"];

  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // Seeded LCG (Numerical Recipes constants): the
  // same sequence on every engine, no Math.random.
  function rng(seed) {
    // state: returns the current state.
    var state = (Math.floor(num(seed, 1)) >>> 0) || 1;
    return function () {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  // checksum: returns the checksum.
  function checksum(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i) & 0xff;
      hash = (hash * 0x01000193) >>> 0;
    }
    var hex = hash.toString(16);
    while (hex.length < 8) hex = "0" + hex;
    return hex;
  }
  // has: reports whether it has .
  function has(model, method) {
    return !!model && typeof model === "object" &&
      typeof model[method] === "function";
  }

  // models: {dock, notifications, clipboard, wm,
  // workspaces, switcher} -- any subset; ops for a
  // missing model are skipped and counted as such.
  // opts: {events, seed, nowFn, fresh} where fresh
  // is a same-shaped map of fresh instances for the
  // restore round-trip check.
  function runStress(models, opts) {
    models = models || {};
    opts = opts || {};
    var events = Math.floor(num(opts.events,
      DEFAULT_EVENTS));
    if (!(events > 0)) events = DEFAULT_EVENTS;
    if (events > MAX_EVENTS) events = MAX_EVENTS;
    var seed = Math.floor(num(opts.seed, 1)) || 1;
    var rand = rng(seed);
    var ops = {}, errors = [], skipped = 0;
    // count: counts.
    function count(name) {
      ops[name] = (ops[name] || 0) + 1;
    }
    // icons: returns the icons.
    function icons(n, tag) {
      var out = [];
      for (var i = 0; i < n; i++)
        out.push({ id: "icon-" + i,
          title: tag + " " + i, icon: "star",
          badge: i % 7 === 0 ? "9" : "" });
      return out;
    }

    var started = typeof opts.nowFn === "function"
      ? num(opts.nowFn(), 0) : null;
    for (var i = 0; i < events; i++) {
      var pick = Math.floor(rand() * 24);
      var now = i; // deterministic model time
      try {
        if (pick < 3 && has(models.dock, "publish")) {
          count("dock-publish");
          // 40 apps x 30 icons: past both dock caps.
          models.dock.publish("app-" + (i % 40),
            icons(30, "App"));
          models.dock.setActive("app-" + (i % 40));
        } else if (pick === 3 &&
            has(models.dock, "click")) {
          count("dock-click");
          models.dock.click("icon-" + (i % 30));
        } else if (pick < 8 &&
            has(models.notifications, "push")) {
          count("notify-push");
          models.notifications.push({
            id: "n" + (i % 200), app: "stress",
            title: "Notice " + (i % 200),
            priority: PRIORITIES[i % 4],
            dedupeKey: "k" + (i % 120) }, now);
        } else if (pick === 8 &&
            has(models.notifications, "tick")) {
          count("notify-tick");
          models.notifications.tick(now);
          if (i % 997 === 0)
            models.notifications.setDnd(i % 1994 === 0,
              now);
        } else if (pick < 11 &&
            has(models.clipboard, "add")) {
          count("clipboard-add");
          models.clipboard.add("entry " + (i % 300),
            { nowMs: now, app: "stress",
              pinned: i % 101 === 0 });
        } else if (pick === 11 &&
            has(models.clipboard, "search")) {
          count("clipboard-search");
          models.clipboard.search("entry 1");
        } else if (pick < 15 && has(models.wm, "open")) {
          count("wm-open-focus");
          var wid = "win-" + (i % 64);
          models.wm.open(wid, { x: (i * 7) % 600,
            y: (i * 11) % 300, w: 320, h: 220 },
            "Window " + (i % 64));
          if (has(models.workspaces, "register"))
            models.workspaces.register(wid,
              { x: 0, y: 0, w: 320, h: 220 });
          if (has(models.switcher, "noteFocus"))
            models.switcher.noteFocus(wid,
              { title: "Window " + (i % 64) });
        } else if (pick === 15 &&
            has(models.wm, "minimize")) {
          count("wm-minimize-restore");
          models.wm.minimize("win-" + (i % 64));
          models.wm.restore("win-" + ((i + 1) % 64));
        } else if (pick === 16 &&
            has(models.wm, "toggleMaximize")) {
          count("wm-maximize-move");
          models.wm.toggleMaximize("win-" + (i % 64));
          models.wm.move("win-" + ((i + 2) % 64),
            (i * 3) % 500, (i * 5) % 250);
        } else if (pick < 19 &&
            has(models.workspaces, "switchTo")) {
          count("workspace-switch-tile");
          models.workspaces.switchTo(i % 12);
          models.workspaces.tile("win-" + (i % 64),
            ZONES[i % ZONES.length]);
          models.workspaces.moveWindow(
            "win-" + ((i + 3) % 64), i % 12);
        } else if (pick === 19 &&
            has(models.workspaces, "addWorkspace")) {
          count("workspace-add");
          models.workspaces.addWorkspace("ws-" + i);
        } else if (pick < 22 &&
            has(models.switcher, "begin")) {
          count("switcher-cycle");
          models.switcher.begin(1);
          models.switcher.cycle(1);
          if (i % 2) models.switcher.commit();
          else models.switcher.cancel();
        } else if (pick === 22 &&
            has(models.wm, "close")) {
          count("wm-close");
          models.wm.close("win-" + (i % 64));
        } else if (pick === 23 &&
            has(models.notifications, "dismiss")) {
          count("notify-dismiss");
          models.notifications.dismiss(
            "n" + (i % 200), now);
        } else {
          skipped++;
        }
      } catch (e) {
        if (errors.length < 20)
          errors.push({ at: i, pick: pick,
            message: String(e && e.message || e) });
        else if (errors.length === 20)
          errors.push({ at: i, pick: pick,
            message: "further errors suppressed" });
      }
    }
    var elapsed = started === null ? null
      : Math.max(0, num(opts.nowFn(), started) -
          started);

    // Cap observations: observed vs the model's own
    // stated limit (defaults; a host that constructed
    // a model with smaller caps passes opts.caps).
    var capsIn = opts.caps || {};
    var caps = [];
    // cap: returns the cap.
    function cap(name, limit, observed) {
      caps.push({ name: name, limit: limit,
        observed: observed,
        ok: observed <= limit });
    }
    if (has(models.dock, "publishedApps")) {
      cap("dock-apps", num(capsIn.dockApps, 32),
        models.dock.publishedApps().length);
      var maxIcons = 0;
      models.dock.publishedApps().forEach(
        function (app) {
          maxIcons = Math.max(maxIcons,
            models.dock.iconsFor(app).length);
        });
      cap("dock-icons-per-app",
        num(capsIn.dockIcons, 24), maxIcons);
    }
    if (has(models.notifications, "view"))
      cap("notifications-total",
        num(capsIn.notifications, 54),
        models.notifications.view().total);
    if (has(models.clipboard, "list"))
      cap("clipboard-items",
        num(capsIn.clipboard, 50),
        models.clipboard.list().length);
    if (has(models.workspaces, "workspaceNames"))
      cap("workspaces", num(capsIn.workspaces, 9),
        models.workspaces.workspaceNames().length);
    if (has(models.switcher, "mru"))
      cap("switcher-mru", num(capsIn.switcher, 32),
        models.switcher.mru().length);
    if (has(models.wm, "windows"))
      cap("wm-windows", num(capsIn.wmWindows, 512),
        models.wm.windows().length);

    // Snapshot checksum + optional restore round-trip
    // into fresh instances (0.99.9 restores under
    // load: every model here must come back ok).
    var snaps = {}, restore = null;
    ["dock", "notifications", "clipboard", "wm",
     "workspaces", "switcher"].forEach(function (k) {
      if (has(models[k], "snapshot")) {
        try { snaps[k] = models[k].snapshot(events); }
        catch (e) { snaps[k] = null; }
      }
    });
    if (opts.fresh) {
      restore = { ok: true, restored: [], failed: [] };
      Object.keys(snaps).forEach(function (k) {
        var fresh = opts.fresh[k];
        var r = null;
        try {
          r = has(fresh, "restore")
            ? fresh.restore(snaps[k], events) : null;
        } catch (e) { r = null; }
        if (r && r.ok === true)
          restore.restored.push(k);
        else {
          restore.ok = false;
          restore.failed.push(k);
        }
      });
      restore.restored.sort();
      restore.failed.sort();
    }

    var capsOk = caps.every(function (c) {
      return c.ok;
    });
    return { ok: !errors.length && capsOk &&
        (!restore || restore.ok),
      events: events, seed: seed, ops: ops,
      skipped: skipped, errors: errors, caps: caps,
      checksum: checksum(JSON.stringify(snaps)),
      elapsedMs: elapsed,
      eventsPerSec: elapsed && elapsed > 0
        ? Math.round(events / elapsed * 1000) : null,
      restore: restore };
  }

  return { runStress: runStress, rng: rng,
    checksum: checksum,
    DEFAULT_EVENTS: DEFAULT_EVENTS,
    MAX_EVENTS: MAX_EVENTS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = StressHarness;
if (typeof globalThis !== "undefined")
  globalThis.StressHarness = StressHarness;
