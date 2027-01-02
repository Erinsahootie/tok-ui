// Settings search + per-app permissions model (rustos
// UI R16): pure JS, ES5. Searchable shell settings (the
// R3 defs, categorised) plus a per-app permission
// ledger with ask-prompts. Decisions only: the host
// persists snapshot(), paints prompts, and enforces
// check() at its service doors -- this model grants
// nothing by itself and claims no sandbox. Caller
// time, validation never throws.
//
// Settings:
//   - toggle/choice/range defs with category +
//     keywords; set/toggle/cycle validated exactly like
//     R3 (unknown rejected, choice must be an option,
//     range clamped + step-snapped), dirty vs baseline,
//     snapshot()/apply() persist seam.
//   - searchSettings(q, category?): multi-token ranked
//     (title-prefix > id-prefix > title > category/
//     desc/keywords), empty query = category listing.
//
// Permissions:
//   - Catalog (host-extensible): files.read/write,
//     network, notifications, clipboard, autostart
//     default "ask"; camera/mic/location/screenshot
//     default "ask" at high risk. States per app:
//     "allow" | "ask" | "deny".
//   - registerApp(name, title, requested[]): only
//     requested permissions can ever be allowed;
//     check() on an unrequested permission is deny
//     with reason "not-requested" (an app cannot gain
//     a permission it never declared), unknown app or
//     permission likewise denied, never guessed.
//   - request(app, perm, nowMs): allow/deny answer
//     immediately; "ask" queues one pending prompt per
//     app+permission (repeat requests join it, counted)
//     and returns a {type:"permission-prompt"} intent.
//     resolvePrompt(id, "allow-once"|"allow-always"|
//     "deny-once"|"deny-always"): once answers the
//     waiters without persisting, always writes the
//     ledger. setPermission() is the settings-UI door;
//     revokeAll()/resetApp() are one-tap undo.
//   - Audit log (cap 128, caller timestamps): register,
//     set, prompt, resolve, revoke -- counts/labels
//     only. snapshot()/restore(): setting values + app
//     ledger; pending prompts do NOT restore (a prompt
//     nobody saw must not resurrect after reboot).
var SettingsPermissionsModel = (function () {
  var MAX_SETTINGS = 128, MAX_APPS = 128;
  var MAX_PERMS = 64, MAX_AUDIT = 128, MAX_PROMPTS = 32;
  var STATES = ["allow", "ask", "deny"];

  var DEFAULT_SETTINGS = [
    { id: "appearance", title: "Appearance",
      category: "Appearance", kind: "choice",
      desc: "Bright & Cool, dark or light",
      keywords: "theme dark light colour color",
      options: ["dark", "light"], value: "dark" },
    { id: "dock-autohide", title: "Dock auto-hide",
      category: "Dock", kind: "toggle",
      desc: "Left dock hides until edge hover",
      keywords: "dock hide reveal edge", value: true },
    { id: "dock-edit", title: "Dock edit mode",
      category: "Dock", kind: "toggle",
      desc: "Show add/remove on dock icons",
      keywords: "dock icons edit", value: false },
    { id: "snap-windows", title: "Edge snap",
      category: "Windows", kind: "toggle",
      desc: "Drag to an edge snaps the window",
      keywords: "window snap tile drag", value: true },
    { id: "clock-seconds", title: "Clock seconds",
      category: "Taskbar", kind: "toggle",
      desc: "Taskbar clock shows HH:MM:SS",
      keywords: "clock time seconds taskbar", value: false },
    { id: "terminal-scrollback",
      title: "Terminal scrollback", category: "Terminal",
      kind: "range", desc: "Lines kept",
      keywords: "terminal lines history scrollback",
      min: 100, max: 5000, step: 100, value: 500 },
    { id: "notifications-dnd",
      title: "Do not disturb", category: "Notifications",
      kind: "toggle",
      desc: "Hold notifications except critical",
      keywords: "notifications quiet dnd silent",
      value: false },
    { id: "idle-lock-minutes", title: "Idle lock",
      category: "Session", kind: "range",
      desc: "Minutes idle before lock (0 = off)",
      keywords: "lock idle timeout session security",
      min: 0, max: 240, step: 5, value: 0 }
  ];

  var DEFAULT_PERMISSIONS = [
    { id: "files.read", title: "Read files",
      desc: "Open files outside its own folder",
      risk: "medium", defaultState: "ask" },
    { id: "files.write", title: "Write files",
      desc: "Create, change and delete files",
      risk: "medium", defaultState: "ask" },
    { id: "network", title: "Network",
      desc: "Connect to the network",
      risk: "medium", defaultState: "ask" },
    { id: "notifications", title: "Notifications",
      desc: "Show notifications",
      risk: "low", defaultState: "ask" },
    { id: "clipboard", title: "Clipboard",
      desc: "Read and write the clipboard",
      risk: "medium", defaultState: "ask" },
    { id: "autostart", title: "Start on login",
      desc: "Launch automatically at login",
      risk: "low", defaultState: "ask" },
    { id: "camera", title: "Camera",
      desc: "Use the camera",
      risk: "high", defaultState: "ask" },
    { id: "microphone", title: "Microphone",
      desc: "Use the microphone",
      risk: "high", defaultState: "ask" },
    { id: "location", title: "Location",
      desc: "Know where this device is",
      risk: "high", defaultState: "ask" },
    { id: "screenshot", title: "Screenshot",
      desc: "Capture the screen",
      risk: "high", defaultState: "deny" }
  ];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s.length > max ? s.slice(0, max) : s;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fb) {
    var n = Number(v);
    return isFinite(n) ? n : fb;
  }

  // createSettingsPermissions: creates the settings permissions model
  // with validated state and intents.
  function createSettingsPermissions(opts) {
    opts = opts || {};
    // ---- settings defs ----
    var order = [], byId = {}, values = {}, baseline = {};
    var src = opts.settings || DEFAULT_SETTINGS;
    for (var i = 0; i < src.length &&
         order.length < MAX_SETTINGS; i++) {
      var d = src[i];
      if (!d || typeof d.id !== "string" || !d.id ||
          byId[d.id]) continue;
      var def = { id: d.id,
        title: clean(d.title || d.id, 64),
        category: clean(d.category || "General", 48),
        desc: clean(d.desc, 160),
        keywords: clean(d.keywords, 160),
        kind: (d.kind === "choice" || d.kind === "range")
          ? d.kind : "toggle",
        options: d.options ? d.options.slice(0) : null,
        min: d.min, max: d.max, step: d.step || 1 };
      byId[def.id] = def;
      order.push(def.id);
      var v = validate(def, d.value);
      values[def.id] = v.ok ? v.value : defaultFor(def);
      baseline[def.id] = values[def.id];
    }
    // defaultFor: returns the default for.
    function defaultFor(def) {
      if (def.kind === "choice")
        return def.options && def.options.length
          ? def.options[0] : "";
      if (def.kind === "range") return def.min || 0;
      return false;
    }
    // validate: validates.
    function validate(def, value) {
      if (def.kind === "toggle") {
        if (typeof value !== "boolean")
          return { ok: false,
            error: def.id + " wants boolean" };
        return { ok: true, value: value };
      }
      if (def.kind === "choice") {
        var o = def.options || [];
        for (var k = 0; k < o.length; k++)
          if (o[k] === value) return { ok: true, value: value };
        return { ok: false,
          error: def.id + ": not an option: " + String(value) };
      }
      var n = Number(value);
      if (!isFinite(n))
        return { ok: false, error: def.id + " wants a number" };
      if (def.min != null && n < def.min) n = def.min;
      if (def.max != null && n > def.max) n = def.max;
      if (def.step > 1)
        n = Math.round(n / def.step) * def.step;
      if (def.min != null && n < def.min) n = def.min;
      if (def.max != null && n > def.max) n = def.max;
      return { ok: true, value: n };
    }
    // settingView: returns the setting view.
    function settingView(def) {
      return { id: def.id, title: def.title,
        category: def.category, desc: def.desc,
        kind: def.kind,
        options: def.options ? def.options.slice(0) : null,
        min: def.min, max: def.max, step: def.step,
        value: values[def.id],
        dirty: values[def.id] !== baseline[def.id] };
    }

    // ---- permission catalog + ledger ----
    var catalog = [], permById = {};
    var psrc = opts.permissions || DEFAULT_PERMISSIONS;
    for (i = 0; i < psrc.length &&
         catalog.length < MAX_PERMS; i++) {
      var p = psrc[i];
      if (!p || typeof p.id !== "string" || !p.id ||
          permById[p.id]) continue;
      var perm = { id: p.id,
        title: clean(p.title || p.id, 64),
        desc: clean(p.desc, 160),
        risk: ["low", "medium", "high"].indexOf(p.risk) >= 0
          ? p.risk : "medium",
        defaultState: STATES.indexOf(p.defaultState) >= 0
          ? p.defaultState : "ask" };
      permById[perm.id] = perm;
      catalog.push(perm);
    }
    var apps = {}, appOrder = []; // name -> {title, requested[], states{}}
    var prompts = [];             // {id, app, perm, waiters, atMs}
    var promptSeq = 0;
    var audit = [];
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(ev) {
      for (var k = 0; k < listeners.length; k++) {
        try { listeners[k](ev); } catch (e) { /* host */ }
      }
    }
    // log: logs.
    function log(kind, app, perm, detail, nowMs) {
      audit.push({ kind: kind, app: app || null,
        perm: perm || null, detail: detail || null,
        atMs: num(nowMs, 0) });
      while (audit.length > MAX_AUDIT) audit.shift();
    }
    // appView: returns the app view.
    function appView(name) {
      var a = apps[name];
      if (!a) return null;
      var counts = { allow: 0, ask: 0, deny: 0 };
      var perms = a.requested.map(function (id) {
        var st = a.states[id];
        counts[st]++;
        return { id: id, title: permById[id].title,
          desc: permById[id].desc, risk: permById[id].risk,
          state: st,
          isDefault: st === permById[id].defaultState };
      });
      return { name: name, title: a.title,
        permissions: perms, counts: counts };
    }

    var model = {
      // ---- settings ----
      categories: function () {
        var seen = {}, out = [];
        for (var k = 0; k < order.length; k++) {
          var c = byId[order[k]].category;
          if (!seen[c]) { seen[c] = true; out.push(c); }
        }
        return out;
      },
      // settings: returns the current settings.
      settings: function (category) {
        var out = [];
        for (var k = 0; k < order.length; k++) {
          var def = byId[order[k]];
          if (category && def.category !== category) continue;
          out.push(settingView(def));
        }
        return out;
      },
      // searchSettings: searches the settings.
      searchSettings: function (query, category) {
        var tokens = clean(query, 128).toLowerCase()
          .split(/\s+/).filter(function (t) {
            return t.length > 0;
          });
        if (!tokens.length) return model.settings(category);
        var scored = [];
        for (var k = 0; k < order.length; k++) {
          var def = byId[order[k]];
          if (category && def.category !== category) continue;
          var title = def.title.toLowerCase();
          var hay = title + " " + def.id.toLowerCase() +
            " " + def.category.toLowerCase() + " " +
            def.desc.toLowerCase() + " " +
            def.keywords.toLowerCase();
          var s = 0, ok = true;
          for (var t = 0; t < tokens.length; t++) {
            if (hay.indexOf(tokens[t]) < 0) { ok = false; break; }
            if (title.indexOf(tokens[t]) === 0) s += 4;
            else if (def.id.toLowerCase()
                       .indexOf(tokens[t]) === 0) s += 3;
            else if (title.indexOf(tokens[t]) >= 0) s += 2;
            else s += 1;
          }
          if (ok) scored.push({ def: def, s: s, i: k });
        }
        scored.sort(function (a, b) {
          return b.s - a.s || a.i - b.i;
        });
        return scored.map(function (e) {
          var v = settingView(e.def);
          v.rank = e.s;
          return v;
        });
      },
      // get: returns.
      get: function (id) {
        return byId[id] ? values[id] : undefined;
      },
      // set: sets.
      set: function (id, value) {
        var def = byId[id];
        if (!def)
          return { ok: false, error: "unknown setting: " + id };
        var v = validate(def, value);
        if (!v.ok) return v;
        var changed = values[id] !== v.value;
        values[id] = v.value;
        if (changed)
          emit({ type: "setting", id: id, value: v.value });
        return { ok: true, value: v.value, changed: changed };
      },
      // toggle: toggles.
      toggle: function (id) {
        var def = byId[id];
        if (!def || def.kind !== "toggle")
          return { ok: false, error: "not a toggle: " + id };
        return model.set(id, !values[id]);
      },
      // cycle: returns the cycle.
      cycle: function (id) {
        var def = byId[id];
        if (!def || def.kind !== "choice" || !def.options)
          return { ok: false, error: "not a choice: " + id };
        var at = def.options.indexOf(values[id]);
        return model.set(id,
          def.options[(at + 1) % def.options.length]);
      },
      // dirty: reports whether it needs repainting.
      dirty: function () {
        return order.filter(function (id) {
          return values[id] !== baseline[id];
        });
      },
      // markSaved: returns the mark saved.
      markSaved: function () {
        for (var k = 0; k < order.length; k++)
          baseline[order[k]] = values[order[k]];
      },
      // resetSettings: resets the settings.
      resetSettings: function () {
        for (var k = 0; k < order.length; k++)
          values[order[k]] = baseline[order[k]];
        emit({ type: "settings-reset" });
      },
      // ---- permissions ----
      catalog: function () {
        return catalog.map(function (p) {
          return { id: p.id, title: p.title, desc: p.desc,
            risk: p.risk, defaultState: p.defaultState };
        });
      },
      // searchPermissions: searches the permissions.
      searchPermissions: function (query) {
        var q = clean(query, 128).toLowerCase();
        return model.catalog().filter(function (p) {
          return !q || (p.title + " " + p.id + " " + p.desc)
            .toLowerCase().indexOf(q) >= 0;
        });
      },
      // registerApp: registers the app.
      registerApp: function (name, title, requested, nowMs) {
        name = clean(name, 64);
        if (!name) return { ok: false, reason: "bad-name" };
        if (!apps[name] && appOrder.length >= MAX_APPS)
          return { ok: false, reason: "app-cap" };
        var req = [], unknown = [];
        var list = requested || [];
        for (var k = 0; k < list.length; k++) {
          if (!permById[list[k]]) unknown.push(list[k]);
          else if (req.indexOf(list[k]) < 0) req.push(list[k]);
        }
        var existing = apps[name];
        var states = {};
        for (k = 0; k < req.length; k++) {
          states[req[k]] = existing &&
            existing.states[req[k]]
            ? existing.states[req[k]]
            : permById[req[k]].defaultState;
        }
        if (!existing) appOrder.push(name);
        apps[name] = { title: clean(title || name, 64),
          requested: req, states: states };
        log("register", name, null,
          req.length + " requested", nowMs);
        return { ok: true, app: appView(name),
          unknown: unknown };
      },
      // unregisterApp: unregisters the app.
      unregisterApp: function (name, nowMs) {
        if (!apps[name])
          return { ok: false, reason: "unknown-app" };
        delete apps[name];
        appOrder.splice(appOrder.indexOf(name), 1);
        prompts = prompts.filter(function (pr) {
          return pr.app !== name;
        });
        log("unregister", name, null, null, nowMs);
        return { ok: true };
      },
      // The enforcement question. Deny is the answer to
      // anything undeclared/unknown, with the reason.
      check: function (name, permId) {
        if (!permById[permId])
          return { decision: "deny",
            reason: "unknown-permission" };
        var a = apps[name];
        if (!a) return { decision: "deny",
          reason: "unknown-app" };
        if (a.requested.indexOf(permId) < 0)
          return { decision: "deny",
            reason: "not-requested" };
        return { decision: a.states[permId],
          reason: "ledger" };
      },
      // setPermission: sets the permission.
      setPermission: function (name, permId, state, nowMs) {
        var a = apps[name];
        if (!a) return { ok: false, reason: "unknown-app" };
        if (!permById[permId])
          return { ok: false, reason: "unknown-permission" };
        if (a.requested.indexOf(permId) < 0)
          return { ok: false, reason: "not-requested" };
        if (STATES.indexOf(state) < 0)
          return { ok: false, reason: "bad-state" };
        a.states[permId] = state;
        log("set", name, permId, state, nowMs);
        emit({ type: "permission", app: name,
          perm: permId, state: state });
        return { ok: true, app: appView(name) };
      },
      // App asks at use time. allow/deny answer now;
      // ask queues (or joins) a prompt for the human.
      request: function (name, permId, nowMs) {
        var c = model.check(name, permId);
        if (c.decision !== "ask")
          return { ok: true, decision: c.decision,
            reason: c.reason, prompt: null };
        for (var k = 0; k < prompts.length; k++) {
          if (prompts[k].app === name &&
              prompts[k].perm === permId) {
            prompts[k].waiters++;
            return { ok: true, decision: "ask",
              reason: "prompt-pending",
              prompt: promptView(prompts[k]) };
          }
        }
        if (prompts.length >= MAX_PROMPTS)
          return { ok: false, decision: "deny",
            reason: "prompt-cap", prompt: null };
        promptSeq++;
        var pr = { id: "prompt-" + promptSeq, app: name,
          perm: permId, waiters: 1, atMs: num(nowMs, 0) };
        prompts.push(pr);
        log("prompt", name, permId, null, nowMs);
        var intent = { type: "permission-prompt",
          prompt: promptView(pr) };
        emit(intent);
        return { ok: true, decision: "ask",
          reason: "prompt-queued", prompt: promptView(pr),
          intent: intent };
      },
      // resolvePrompt: resolves the prompt.
      resolvePrompt: function (id, choice, nowMs) {
        var at = -1;
        for (var k = 0; k < prompts.length; k++)
          if (prompts[k].id === id) at = k;
        if (at < 0) return { ok: false, reason: "unknown-prompt" };
        var choices = ["allow-once", "allow-always",
          "deny-once", "deny-always"];
        if (choices.indexOf(choice) < 0)
          return { ok: false, reason: "bad-choice" };
        var pr = prompts.splice(at, 1)[0];
        var decision = choice.indexOf("allow") === 0
          ? "allow" : "deny";
        var persisted = choice.indexOf("always") > 0;
        if (persisted && apps[pr.app])
          apps[pr.app].states[pr.perm] = decision;
        log("resolve", pr.app, pr.perm, choice, nowMs);
        var result = { type: "permission-result",
          app: pr.app, perm: pr.perm, decision: decision,
          persisted: persisted, waiters: pr.waiters };
        emit(result);
        return { ok: true, result: result };
      },
      // pendingPrompts: returns the pending prompts.
      pendingPrompts: function () {
        return prompts.map(promptView);
      },
      // revokeAll: revokes the all.
      revokeAll: function (name, nowMs) {
        var a = apps[name];
        if (!a) return { ok: false, reason: "unknown-app" };
        for (var k = 0; k < a.requested.length; k++)
          a.states[a.requested[k]] = "deny";
        prompts = prompts.filter(function (pr) {
          return pr.app !== name;
        });
        log("revoke-all", name, null, null, nowMs);
        return { ok: true, app: appView(name) };
      },
      // resetApp: resets the app.
      resetApp: function (name, nowMs) {
        var a = apps[name];
        if (!a) return { ok: false, reason: "unknown-app" };
        for (var k = 0; k < a.requested.length; k++)
          a.states[a.requested[k]] =
            permById[a.requested[k]].defaultState;
        log("reset", name, null, null, nowMs);
        return { ok: true, app: appView(name) };
      },
      // app: returns the app.
      app: function (name) { return appView(name); },
      // apps: returns the apps.
      apps: function () {
        return appOrder.map(appView);
      },
      // audit: audits.
      audit: function () {
        return audit.map(function (e) {
          return { kind: e.kind, app: e.app, perm: e.perm,
            detail: e.detail, atMs: e.atMs };
        });
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var settings = {};
        for (var k = 0; k < order.length; k++)
          settings[order[k]] = values[order[k]];
        var ledger = {};
        for (k = 0; k < appOrder.length; k++) {
          var a = apps[appOrder[k]];
          ledger[appOrder[k]] = { title: a.title,
            requested: a.requested.slice(0),
            states: JSON.parse(JSON.stringify(a.states)) };
        }
        return { settings: settings, apps: ledger };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [];
        var settings = snap.settings || {};
        for (var id in settings) {
          var r = model.set(id, settings[id]);
          if (!r.ok) errors.push(r.error);
        }
        model.markSaved();
        var ledger = snap.apps || {};
        for (var name in ledger) {
          var entry = ledger[name] || {};
          var reg = model.registerApp(name, entry.title,
            entry.requested || [], nowMs);
          if (!reg.ok) { errors.push("bad-app:" + name); continue; }
          var states = entry.states || {};
          for (var permId in states) {
            var sr = model.setPermission(name, permId,
              states[permId], nowMs);
            if (!sr.ok)
              errors.push("bad-state:" + name + ":" + permId);
          }
        }
        prompts = []; // never resurrect an unseen prompt
        return { ok: errors.length === 0, errors: errors };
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
    // promptView: returns the prompt view.
    function promptView(pr) {
      var perm = permById[pr.perm];
      return { id: pr.id, app: pr.app,
        appTitle: apps[pr.app] ? apps[pr.app].title : pr.app,
        perm: pr.perm, permTitle: perm.title,
        desc: perm.desc, risk: perm.risk,
        waiters: pr.waiters, atMs: pr.atMs };
    }
    return model;
  }

  return { createSettingsPermissions:
      createSettingsPermissions,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DEFAULT_PERMISSIONS: DEFAULT_PERMISSIONS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SettingsPermissionsModel;
if (typeof globalThis !== "undefined")
  globalThis.SettingsPermissionsModel =
    SettingsPermissionsModel;
