// Updates / firmware model (rustos UI R56): pure
// JS, ES5. Companion to the R20 software store (app
// packages): this is the system panel -- OS/kernel/
// firmware/driver/bootloader components, host-
// reported available updates with version ordering,
// check throttling, download/install queue with
// power/battery gates, firmware flashing phases that
// cannot be cancelled mid-flash, defer/hold,
// reboot-required state, rollback seam and history.
// The host owns fetching, signature verification,
// flashing and rebooting: this model emits update-*
// intents, stores only host-reported verification
// flags (never a signing key or credential --
// secret-shaped fields are refused outright), and
// never claims an update is genuine. Deterministic:
// callers pass nowMs, nothing reads a clock,
// validation never throws, caps explicit. Snapshot
// keeps system/components/updates/settings/history/
// holds; in-progress work restores interrupted (a
// half-flash is never resumed blind), a bad restore
// rolls back. Undo/redo covers settings and holds.
var UpdatesFirmwareModel = (function () {
  var MAX_COMPONENTS = 128, MAX_UPDATES = 256;
  var MAX_HISTORY = 200, MAX_SETTINGS_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_NOTES = 1000;
  var COMPONENT_KINDS = ["os", "kernel", "firmware",
    "driver", "bootloader", "recovery", "other"];
  var CHANNELS = ["stable", "beta", "dev"];
  var SEVERITIES = ["critical", "security", "bugfix",
    "feature"];
  var PHASES = ["queued", "downloading", "verifying",
    "ready", "installing", "flashing", "rebooting",
    "paused", "held", "deferred", "done", "failed",
    "interrupted", "cancelled"];
  var ACTIVE_PHASES = ["queued", "downloading",
    "verifying", "ready", "installing", "flashing",
    "rebooting", "paused"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "signingkey", "token", "accesstoken",
    "refreshtoken", "sessiontoken", "apikey",
    "credential", "credentials", "pin", "otp",
    "totp", "seed", "salt", "recoverycode",
    "biometric", "fingerprint"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ?
      v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) {
    return list.indexOf(v) >= 0;
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // fieldKey: returns the normalised key used to spot secret fields.
  function fieldKey(k) {
    return String(k).toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }
  // secretFieldIn: reports whether an object carries a secret-named
  // field.
  function secretFieldIn(raw, depth) {
    if (!raw || typeof raw !== "object") return null;
    depth = depth || 0;
    if (depth > 6) return null;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      var v = raw[keys[i]];
      if (SECRET_FIELDS.indexOf(fieldKey(keys[i])) >= 0 &&
          v !== undefined && v !== null)
        return keys[i];
      if (v && typeof v === "object") {
        var nested = secretFieldIn(v, depth + 1);
        if (nested) return nested;
      }
    }
    return null;
  }
  // validId: reports whether an id is well-formed.
  function validId(id) {
    return typeof id === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(id);
  }
  // Dotted-numeric version with optional -suffix:
  // "1.2.3", "2026.12", "2.0-rc1". A release beats
  // its own prerelease suffix; suffixes compare
  // lexically. Returns -1/0/1, or null if unparsable.
  function parseVersion(v) {
    if (typeof v !== "string") return null;
    var m = /^v?(\d+(?:\.\d+){0,5})(?:-([0-9A-Za-z.-]{1,32}))?$/
      .exec(v.trim());
    if (!m) return null;
    return { parts: m[1].split(".").map(function (p) {
        return parseInt(p, 10);
      }), suffix: m[2] || null };
  }
  // compareVersions: compares two dotted versions.
  function compareVersions(a, b) {
    var pa = parseVersion(a), pb = parseVersion(b);
    if (!pa || !pb) return null;
    var len = Math.max(pa.parts.length, pb.parts.length);
    for (var i = 0; i < len; i++) {
      var x = pa.parts[i] || 0, y = pb.parts[i] || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    if (pa.suffix === pb.suffix) return 0;
    if (pa.suffix === null) return 1;
    if (pb.suffix === null) return -1;
    return pa.suffix < pb.suffix ? -1 : 1;
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return { channel: "stable", autoCheck: true,
      checkIntervalMs: 86400000,
      autoDownload: true,
      autoInstall: "security", // never|security|all
      meteredPolicy: "ask", // ask|allow|block
      installWindowStartHour: 2,
      installWindowEndHour: 5,
      deferDays: 0 };
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, prior) {
    raw = raw || {};
    var next = clone(prior);
    if (raw.channel !== undefined) {
      if (!inList(CHANNELS, raw.channel))
        return { error: "bad-channel" };
      next.channel = raw.channel;
    }
    ["autoCheck", "autoDownload"].forEach(function (k) {
      if (raw[k] !== undefined) next[k] = !!raw[k];
    });
    if (raw.checkIntervalMs !== undefined) {
      var ci = num(raw.checkIntervalMs);
      if (ci === null || ci < 3600000 ||
          ci > 2592000000)
        return { error: "bad-check-interval" };
      next.checkIntervalMs = Math.round(ci);
    }
    if (raw.autoInstall !== undefined) {
      if (!inList(["never", "security", "all"],
          raw.autoInstall))
        return { error: "bad-auto-install" };
      next.autoInstall = raw.autoInstall;
    }
    if (raw.meteredPolicy !== undefined) {
      if (!inList(["ask", "allow", "block"],
          raw.meteredPolicy))
        return { error: "bad-metered-policy" };
      next.meteredPolicy = raw.meteredPolicy;
    }
    [["installWindowStartHour"], ["installWindowEndHour"]]
      .forEach(function (pair) {
        var k = pair[0];
        if (raw[k] !== undefined) {
          var h = num(raw[k]);
          if (h === null || h < 0 || h > 23)
            next.__error = "bad-install-window";
          else next[k] = Math.round(h);
        }
      });
    if (next.__error) {
      var e = next.__error;
      delete next.__error;
      return { error: e };
    }
    if (raw.deferDays !== undefined) {
      var d = num(raw.deferDays);
      if (d === null || d < 0 || d > 90)
        return { error: "bad-defer-days" };
      next.deferDays = Math.round(d);
    }
    return { settings: next };
  }

  // createUpdates: creates the updates model with validated state and
  // intents.
  function createUpdates(opts) {
    opts = opts || {};
    var system = { osName: null, osVersion: null,
      build: null, architecture: null,
      lastCheckMs: null, rebootRequired: false,
      diskFreeBytes: null };
    var components = []; // host-reported
    var updates = []; // host-reported + queue state
    var settings = defaultSettings();
    var holds = {}; // componentId -> true
    var history = [];
    var power = { onAc: null, batteryPct: null,
      metered: false };
    var checking = null; // {startedMs}
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            components: components.length,
            pending: updates.filter(function (u) {
              return inList(ACTIVE_PHASES, u.phase) ||
                u.phase === "available";
            }).length,
            rebootRequired: system.rebootRequired });
        } catch (e) { /* host listener bug */ }
      }
    }
    // componentById: returns the component by id.
    function componentById(id) {
      var found = null;
      components.forEach(function (c) {
        if (c.id === id) found = c;
      });
      return found;
    }
    // updateById: updates the by id.
    function updateById(id) {
      var found = null;
      updates.forEach(function (u) {
        if (u.id === id) found = u;
      });
      return found;
    }
    // state: returns the current state.
    function state() {
      return { settings: clone(settings),
        holds: clone(holds) };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      settings = clone(s.settings);
      holds = clone(s.holds);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_SETTINGS_HISTORY)
        undoStack.shift();
      redoStack = [];
    }
    // pushHistory: pushes the history.
    function pushHistory(entry, nowMs) {
      seq++;
      entry.id = "hist-" + seq;
      entry.atMs = Math.round(num(nowMs) || 0);
      history.push(entry);
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    // validateComponent: validates the component.
    function validateComponent(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      if (!inList(COMPONENT_KINDS, raw.kind))
        return { error: "bad-kind" };
      if (!parseVersion(raw.currentVersion))
        return { error: "bad-version" };
      return { component: { id: raw.id, name: name,
        kind: raw.kind,
        currentVersion: raw.currentVersion.trim(),
        vendor: clean(raw.vendor, MAX_NAME),
        deviceId: raw.deviceId === undefined ||
          raw.deviceId === null ? null :
          (validId(raw.deviceId) ? raw.deviceId : null),
        updateable: raw.updateable !== false,
        rollbackAvailable: !!raw.rollbackAvailable,
        previousVersion: raw.previousVersion &&
          parseVersion(raw.previousVersion) ?
          raw.previousVersion.trim() : null,
        critical: !!raw.critical } };
    }
    // validateUpdate: validates the update.
    function validateUpdate(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      if (!validId(raw.componentId))
        return { error: "bad-component" };
      if (!parseVersion(raw.version))
        return { error: "bad-version" };
      var channel = raw.channel || "stable";
      if (!inList(CHANNELS, channel))
        return { error: "bad-channel" };
      var severity = raw.severity || "bugfix";
      if (!inList(SEVERITIES, severity))
        return { error: "bad-severity" };
      var size = raw.sizeBytes === undefined ||
        raw.sizeBytes === null ? null :
        num(raw.sizeBytes);
      if (raw.sizeBytes !== undefined &&
          raw.sizeBytes !== null &&
          (size === null || size < 0 ||
            size > 1099511627776))
        return { error: "bad-size" };
      var minBattery = raw.minBatteryPct === undefined ?
        30 : num(raw.minBatteryPct);
      if (minBattery === null || minBattery < 0 ||
          minBattery > 100)
        return { error: "bad-min-battery" };
      var phase = raw.phase || "available";
      if (phase !== "available" &&
          !inList(PHASES, phase))
        return { error: "bad-phase" };
      return { update: { id: raw.id,
        componentId: raw.componentId,
        version: raw.version.trim(),
        channel: channel, severity: severity,
        sizeBytes: size === null ? null :
          Math.round(size),
        releasedMs: raw.releasedMs === undefined ||
          raw.releasedMs === null ? null :
          Math.round(num(raw.releasedMs) || 0),
        requiresReboot: !!raw.requiresReboot,
        requiresPower: raw.requiresPower !== false,
        minBatteryPct: Math.round(minBattery),
        notes: clean(raw.notes, MAX_NOTES),
        // Host-reported verification flags only; the
        // model stores no key and verifies nothing.
        signatureVerified: !!raw.signatureVerified,
        checksumAlgorithm: clean(
          raw.checksumAlgorithm, 32),
        phase: phase,
        progressPct: 0, downloadedBytes: 0,
        error: null, deferredUntilMs: null,
        queuedMs: null } };
    }
    // updateView: updates the view.
    function updateView(u, nowMs) {
      var c = componentById(u.componentId);
      var v = clone(u);
      v.componentName = c ? c.name : u.componentId;
      v.componentKind = c ? c.kind : null;
      v.currentVersion = c ? c.currentVersion : null;
      v.isNewer = c ? compareVersions(u.version,
        c.currentVersion) > 0 : false;
      v.held = !!holds[u.componentId] ||
        u.phase === "held";
      v.deferred = u.deferredUntilMs !== null &&
        num(nowMs) !== null &&
        u.deferredUntilMs > nowMs;
      v.percent = u.sizeBytes ?
        clamp(Math.round(u.downloadedBytes * 100 /
          u.sizeBytes), 0, 100) : u.progressPct;
      return v;
    }
    // channelRank: ranks the channel.
    function channelRank(ch) {
      return { stable: 0, beta: 1, dev: 2 }[ch];
    }
    // visibleUpdate: reports whether it is visible the update.
    function visibleUpdate(u) {
      return channelRank(u.channel) <=
        channelRank(settings.channel);
    }
    // powerGate: returns the power gate.
    function powerGate(u) {
      if (!u.requiresPower) return null;
      if (power.onAc === true) return null;
      if (power.batteryPct !== null &&
          power.batteryPct >= u.minBatteryPct)
        return null;
      if (power.onAc === null &&
          power.batteryPct === null)
        return "power-unknown";
      return "insufficient-power";
    }

    var model = {
      // reportSystem: reports the system.
      reportSystem: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = clone(system);
        if (raw.osName !== undefined)
          next.osName = clean(raw.osName, MAX_NAME);
        if (raw.osVersion !== undefined) {
          if (raw.osVersion !== null &&
              !parseVersion(raw.osVersion))
            return { ok: false, error: "bad-version" };
          next.osVersion = raw.osVersion ?
            raw.osVersion.trim() : null;
        }
        if (raw.build !== undefined)
          next.build = clean(raw.build, 64);
        if (raw.architecture !== undefined)
          next.architecture = clean(raw.architecture, 32);
        if (raw.lastCheckMs !== undefined)
          next.lastCheckMs = raw.lastCheckMs === null ?
            null : Math.round(num(raw.lastCheckMs) || 0);
        if (raw.rebootRequired !== undefined)
          next.rebootRequired = !!raw.rebootRequired;
        if (raw.diskFreeBytes !== undefined) {
          var d = raw.diskFreeBytes === null ? null :
            num(raw.diskFreeBytes);
          if (raw.diskFreeBytes !== null &&
              (d === null || d < 0))
            return { ok: false, error: "bad-disk-free" };
          next.diskFreeBytes = d === null ? null :
            Math.round(d);
        }
        system = next;
        emit("system", null);
        return { ok: true, system: clone(system) };
      },
      // system: returns the system.
      system: function () { return clone(system); },
      // reportPower: reports the power.
      reportPower: function (raw) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = clone(power);
        if (raw.onAc !== undefined)
          next.onAc = raw.onAc === null ? null :
            !!raw.onAc;
        if (raw.batteryPct !== undefined) {
          var b = raw.batteryPct === null ? null :
            num(raw.batteryPct);
          if (raw.batteryPct !== null &&
              (b === null || b < 0 || b > 100))
            return { ok: false, error: "bad-battery" };
          next.batteryPct = b === null ? null :
            Math.round(b);
        }
        if (raw.metered !== undefined)
          next.metered = !!raw.metered;
        power = next;
        emit("power", null);
        return { ok: true, power: clone(power) };
      },
      // power: returns the power.
      power: function () { return clone(power); },
      // reportComponents: reports the components.
      reportComponents: function (list) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_COMPONENTS)
          return { ok: false,
            error: "too-many-components" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateComponent(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.component.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.component.id] = true;
          next.push(v.component);
        }
        components = next;
        emit("components", null);
        return { ok: true,
          components: components.length };
      },
      // components: returns the components.
      components: function () {
        return components.map(function (c) {
          var v = clone(c);
          v.held = !!holds[c.id];
          v.availableUpdates = updates.filter(
            function (u) {
              return u.componentId === c.id &&
                u.phase === "available" &&
                visibleUpdate(u) &&
                compareVersions(u.version,
                  c.currentVersion) > 0;
            }).length;
          return v;
        });
      },
      // component: returns the component.
      component: function (id) {
        var c = componentById(id);
        if (!c) return null;
        return model.components().filter(function (x) {
          return x.id === id;
        })[0];
      },
      // Host replaces the available-update catalog;
      // queue state for updates already in flight is
      // preserved by id, finished ones drop out.
      reportUpdates: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_UPDATES)
          return { ok: false, error: "too-many-updates" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateUpdate(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.update.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          if (!componentById(v.update.componentId))
            return { ok: false,
              error: "unknown-component:" + i };
          seen[v.update.id] = true;
          var existing = updateById(v.update.id);
          if (existing &&
              inList(ACTIVE_PHASES, existing.phase)) {
            v.update.phase = existing.phase;
            v.update.progressPct = existing.progressPct;
            v.update.downloadedBytes =
              existing.downloadedBytes;
            v.update.queuedMs = existing.queuedMs;
          } else if (existing &&
              existing.phase === "held") {
            v.update.phase = "held";
          } else if (existing &&
              existing.deferredUntilMs !== null) {
            v.update.deferredUntilMs =
              existing.deferredUntilMs;
            v.update.phase = existing.phase;
          }
          next.push(v.update);
        }
        updates = next;
        emit("updates", null);
        return { ok: true, updates: updates.length,
          available: model.availableUpdates(nowMs)
            .length };
      },
      // updates: returns the updates.
      updates: function (nowMs) {
        return updates.map(function (u) {
          return updateView(u, nowMs);
        });
      },
      // update: updates.
      update: function (id, nowMs) {
        var u = updateById(id);
        return u ? updateView(u, nowMs) : null;
      },
      // Newer-than-installed, on-channel, not held or
      // deferred, newest first per component is the
      // caller's pick; severity then release order.
      availableUpdates: function (nowMs) {
        var sev = { critical: 0, security: 1,
          bugfix: 2, feature: 3 };
        return updates.filter(function (u) {
          var c = componentById(u.componentId);
          return u.phase === "available" && c &&
            c.updateable && visibleUpdate(u) &&
            !holds[u.componentId] &&
            compareVersions(u.version,
              c.currentVersion) > 0 &&
            !(u.deferredUntilMs !== null &&
              num(nowMs) !== null &&
              u.deferredUntilMs > nowMs);
        }).sort(function (a, b) {
          return (sev[a.severity] - sev[b.severity]) ||
            ((b.releasedMs || 0) - (a.releasedMs || 0)) ||
            (a.id < b.id ? -1 : 1);
        }).map(function (u) {
          return updateView(u, nowMs);
        });
      },
      // requestCheck: requests the check.
      requestCheck: function (nowMs, opts) {
        opts = opts || {};
        if (checking)
          return { ok: false, error: "already-checking" };
        var now = Math.round(num(nowMs) || 0);
        if (opts.force !== true && settings.autoCheck &&
            system.lastCheckMs !== null &&
            now - system.lastCheckMs <
              settings.checkIntervalMs)
          return { ok: false, error: "check-throttled",
            nextCheckMs: system.lastCheckMs +
              settings.checkIntervalMs };
        if (power.metered &&
            settings.meteredPolicy === "block" &&
            opts.confirmed !== true)
          return { ok: false, error: "metered-blocked" };
        checking = { startedMs: now };
        emit("check", null);
        return { ok: true, intent: {
          type: "update-check",
          channel: settings.channel } };
      },
      // reportCheckResult: reports the check result.
      reportCheckResult: function (result, nowMs) {
        result = result || {};
        var secret = secretFieldIn(result);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        if (!checking)
          return { ok: false, error: "not-checking" };
        checking = null;
        var now = Math.round(num(nowMs) || 0);
        if (result.ok === false) {
          pushHistory({ action: "check-failed",
            error: clean(result.error, MAX_NAME) }, now);
          emit("check-failed", null);
          return { ok: true, checked: false,
            error: clean(result.error, MAX_NAME) ||
              "host-refused" };
        }
        system.lastCheckMs = now;
        var count = num(result.availableCount);
        pushHistory({ action: "checked",
          availableCount: count === null ? null :
            Math.round(count) }, now);
        emit("checked", null);
        // Auto-download plan: security (or all, per
        // settings) available updates, as intents the
        // caller may queue; nothing auto-queues here.
        var plan = [];
        if (settings.autoDownload &&
            settings.autoInstall !== "never")
          plan = model.availableUpdates(now)
            .filter(function (u) {
              return settings.autoInstall === "all" ||
                u.severity === "security" ||
                u.severity === "critical";
            }).map(function (u) { return u.id; });
        return { ok: true, checked: true,
          lastCheckMs: now, autoPlan: plan };
      },
      // isChecking: reports whether the checking condition holds.
      isChecking: function () { return !!checking; },
      // nextCheckMs: returns the next check ms.
      nextCheckMs: function () {
        if (!settings.autoCheck ||
            system.lastCheckMs === null) return null;
        return system.lastCheckMs +
          settings.checkIntervalMs;
      },
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var v = validateSettings(patch, settings);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        settings = v.settings;
        emit("settings", null);
        return { ok: true, settings: clone(settings),
          intent: { type: "update-settings",
            settings: clone(settings) } };
      },
      // setHold: sets the hold.
      setHold: function (componentId, held) {
        if (!componentById(componentId))
          return { ok: false,
            error: "unknown-component" };
        pushUndo();
        if (held) holds[componentId] = true;
        else delete holds[componentId];
        emit("hold", componentId);
        return { ok: true, componentId: componentId,
          held: !!held };
      },
      // deferUpdate: updates the defer.
      deferUpdate: function (id, days, nowMs) {
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        if (inList(ACTIVE_PHASES, u.phase))
          return { ok: false, error: "already-active" };
        var d = num(days);
        if (d === null || d < 0 || d > 90)
          return { ok: false, error: "bad-defer-days" };
        var now = Math.round(num(nowMs) || 0);
        u.deferredUntilMs = d === 0 ? null :
          now + Math.round(d) * 86400000;
        u.phase = d === 0 ? "available" : "deferred";
        emit("defer", id);
        return { ok: true, update: updateView(u, now) };
      },
      // Queue for download. Downgrades and same-version
      // are refused here; rollback is its own door.
      queueUpdate: function (id, nowMs, opts) {
        opts = opts || {};
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        var c = componentById(u.componentId);
        if (!c || !c.updateable)
          return { ok: false,
            error: "component-not-updateable" };
        if (holds[u.componentId] && opts.force !== true)
          return { ok: false, error: "component-held" };
        if (!visibleUpdate(u) && opts.force !== true)
          return { ok: false, error: "off-channel" };
        var cmp = compareVersions(u.version,
          c.currentVersion);
        if (cmp === 0)
          return { ok: false, error: "already-current" };
        if (cmp < 0)
          return { ok: false, error: "downgrade-refused" };
        if (inList(ACTIVE_PHASES, u.phase))
          return { ok: false, error: "already-active" };
        if (u.phase === "done")
          return { ok: false, error: "already-done" };
        if (power.metered &&
            settings.meteredPolicy === "block" &&
            opts.confirmed !== true)
          return { ok: false, error: "metered-blocked" };
        if (power.metered &&
            settings.meteredPolicy === "ask" &&
            opts.confirmed !== true)
          return { ok: false, error: "confirm-required",
            reason: "metered" };
        if (system.diskFreeBytes !== null &&
            u.sizeBytes !== null &&
            u.sizeBytes > system.diskFreeBytes)
          return { ok: false,
            error: "insufficient-disk" };
        var now = Math.round(num(nowMs) || 0);
        u.phase = "queued";
        u.progressPct = 0;
        u.downloadedBytes = 0;
        u.error = null;
        u.deferredUntilMs = null;
        u.queuedMs = now;
        emit("queue", id);
        return { ok: true, update: updateView(u, now),
          intent: { type: "update-download",
            updateId: u.id, componentId: u.componentId,
            version: u.version, sizeBytes: u.sizeBytes,
            channel: u.channel } };
      },
      // reportProgress: reports the progress.
      reportProgress: function (id, raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        if (!inList(ACTIVE_PHASES, u.phase))
          return { ok: false, error: "not-active" };
        if (raw.phase !== undefined) {
          if (!inList(["downloading", "verifying",
              "ready", "installing", "flashing",
              "rebooting"], raw.phase))
            return { ok: false, error: "bad-phase" };
          u.phase = raw.phase;
        } else if (u.phase === "queued") {
          u.phase = "downloading";
        }
        if (raw.downloadedBytes !== undefined) {
          var d = num(raw.downloadedBytes);
          if (d === null || d < 0)
            return { ok: false,
              error: "bad-downloaded-bytes" };
          u.downloadedBytes = Math.round(d);
          if (u.sizeBytes !== null)
            u.downloadedBytes = Math.min(
              u.downloadedBytes, u.sizeBytes);
        }
        if (raw.progressPct !== undefined) {
          var p = num(raw.progressPct);
          if (p === null || p < 0 || p > 100)
            return { ok: false, error: "bad-progress" };
          u.progressPct = Math.round(p);
        }
        if (raw.signatureVerified !== undefined)
          u.signatureVerified = !!raw.signatureVerified;
        emit("progress", id);
        return { ok: true,
          update: updateView(u, nowMs) };
      },
      // pauseUpdate: pauses the update.
      pauseUpdate: function (id) {
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        if (!inList(["queued", "downloading"], u.phase))
          return { ok: false, error: "cannot-pause" };
        u.phase = "paused";
        emit("pause", id);
        return { ok: true, update: updateView(u),
          intent: { type: "update-pause",
            updateId: id } };
      },
      // resumeUpdate: resumes the update.
      resumeUpdate: function (id, nowMs) {
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        if (u.phase !== "paused" &&
            u.phase !== "interrupted")
          return { ok: false, error: "not-paused" };
        u.phase = "queued";
        u.queuedMs = Math.round(num(nowMs) || 0);
        emit("resume", id);
        return { ok: true, update: updateView(u, nowMs),
          intent: { type: "update-download",
            updateId: u.id, componentId: u.componentId,
            version: u.version, sizeBytes: u.sizeBytes,
            resume: true } };
      },
      // cancelUpdate: cancels the update.
      cancelUpdate: function (id, nowMs) {
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        // Mid-flash/install/reboot cannot cancel:
        // stopping there bricks hardware.
        if (inList(["installing", "flashing",
            "rebooting"], u.phase))
          return { ok: false,
            error: "cannot-cancel-" + u.phase };
        if (!inList(ACTIVE_PHASES, u.phase) &&
            u.phase !== "deferred")
          return { ok: false, error: "not-active" };
        u.phase = "cancelled";
        pushHistory({ action: "cancelled",
          updateId: u.id, componentId: u.componentId,
          version: u.version }, nowMs);
        emit("cancel", id);
        return { ok: true, update: updateView(u, nowMs),
          intent: { type: "update-cancel",
            updateId: id } };
      },
      // Install a downloaded+verified update. Firmware
      // needs explicit confirmation and power; an
      // unverified signature is refused, never waved.
      requestInstall: function (id, opts, nowMs) {
        opts = opts || {};
        var secret = secretFieldIn(opts);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        var c = componentById(u.componentId);
        if (u.phase !== "ready")
          return { ok: false, error: "not-ready" };
        if (!u.signatureVerified)
          return { ok: false,
            error: "signature-unverified" };
        var gate = powerGate(u);
        if (gate) return { ok: false, error: gate,
          minBatteryPct: u.minBatteryPct };
        if (c && c.kind === "firmware" &&
            opts.confirmed !== true)
          return { ok: false, error: "confirm-required",
            reason: "firmware" };
        u.phase = c && c.kind === "firmware" ?
          "flashing" : "installing";
        emit("install", id);
        return { ok: true, update: updateView(u, nowMs),
          intent: { type: "update-install",
            updateId: u.id, componentId: u.componentId,
            version: u.version,
            requiresReboot: u.requiresReboot } };
      },
      // reportInstallResult: reports the install result.
      reportInstallResult: function (id, result, nowMs) {
        result = result || {};
        var secret = secretFieldIn(result);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = updateById(id);
        if (!u) return { ok: false,
          error: "unknown-update" };
        if (!inList(["installing", "flashing",
            "rebooting", "ready"], u.phase))
          return { ok: false, error: "not-installing" };
        var now = Math.round(num(nowMs) || 0);
        if (result.ok === false) {
          u.phase = "failed";
          u.error = clean(result.error, MAX_NAME) ||
            "host-refused";
          pushHistory({ action: "install-failed",
            updateId: u.id, componentId: u.componentId,
            version: u.version, error: u.error }, now);
          var c = componentById(u.componentId);
          emit("install-failed", id);
          return { ok: true, installed: false,
            update: updateView(u, now),
            rollbackIntent: c && c.rollbackAvailable ?
              { type: "update-rollback",
                componentId: c.id,
                toVersion: c.previousVersion } : null };
        }
        u.phase = "done";
        u.progressPct = 100;
        var comp = componentById(u.componentId);
        if (comp) {
          comp.previousVersion = comp.currentVersion;
          comp.currentVersion = u.version;
          comp.rollbackAvailable = true;
        }
        if (u.requiresReboot ||
            result.rebootRequired === true)
          system.rebootRequired = true;
        pushHistory({ action: "installed",
          updateId: u.id, componentId: u.componentId,
          version: u.version }, now);
        emit("installed", id);
        return { ok: true, installed: true,
          update: updateView(u, now),
          rebootRequired: system.rebootRequired };
      },
      // requestReboot: requests the reboot.
      requestReboot: function (opts) {
        opts = opts || {};
        if (!system.rebootRequired)
          return { ok: false,
            error: "no-reboot-required" };
        if (updates.some(function (u) {
            return inList(["installing", "flashing"],
              u.phase);
          }))
          return { ok: false, error: "install-active" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        return { ok: true, intent: {
          type: "update-reboot" } };
      },
      // requestRollback: requests the rollback.
      requestRollback: function (componentId, opts,
          nowMs) {
        opts = opts || {};
        var c = componentById(componentId);
        if (!c) return { ok: false,
          error: "unknown-component" };
        if (!c.rollbackAvailable || !c.previousVersion)
          return { ok: false,
            error: "rollback-unavailable" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        pushHistory({ action: "rollback-requested",
          componentId: c.id,
          version: c.previousVersion }, nowMs);
        return { ok: true, intent: {
          type: "update-rollback", componentId: c.id,
          fromVersion: c.currentVersion,
          toVersion: c.previousVersion } };
      },
      // queue: queues.
      queue: function (nowMs) {
        return updates.filter(function (u) {
          return inList(ACTIVE_PHASES, u.phase);
        }).sort(function (a, b) {
          return (a.queuedMs || 0) - (b.queuedMs || 0);
        }).map(function (u) {
          return updateView(u, nowMs);
        });
      },
      // history: returns the change history.
      history: function (limit) {
        var n = num(limit) === null ? 50 :
          clamp(Math.round(limit), 1, MAX_HISTORY);
        return clone(history.slice(-n).reverse());
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        var available = model.availableUpdates(nowMs);
        var security = available.filter(function (u) {
          return u.severity === "security" ||
            u.severity === "critical";
        }).length;
        var failed = updates.filter(function (u) {
          return u.phase === "failed" ||
            u.phase === "interrupted";
        }).length;
        var now = num(nowMs);
        var overdue = settings.autoCheck &&
          system.lastCheckMs !== null && now !== null &&
          now - system.lastCheckMs >
            settings.checkIntervalMs * 2;
        var score = 100 - Math.min(40, security * 15) -
          Math.min(20, failed * 10) -
          (system.rebootRequired ? 10 : 0) -
          (overdue ? 10 : 0);
        return { score: clamp(Math.round(score), 0, 100),
          components: components.length,
          available: available.length,
          securityPending: security,
          active: model.queue(nowMs).length,
          failedOrInterrupted: failed,
          heldComponents: Object.keys(holds).length,
          rebootRequired: system.rebootRequired,
          lastCheckMs: system.lastCheckMs,
          checkOverdue: !!overdue,
          checking: !!checking };
      },
      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { health: model.health(nowMs),
          settings: clone(settings) };
      },
      // view: builds the read-only view of the current state.
      // UI: updates firmware surface descriptor/view.
      view: function (nowMs) {
        return { system: clone(system),
          components: model.components(),
          updates: model.updates(nowMs),
          available: model.availableUpdates(nowMs),
          queue: model.queue(nowMs),
          settings: clone(settings),
          holds: clone(holds), power: clone(power),
          history: model.history(20),
          health: model.health(nowMs),
          canUndo: model.canUndo(),
          canRedo: model.canRedo() };
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(state());
        applyState(undoStack.pop());
        emit("undo", null);
        return { ok: true, settings: clone(settings) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, settings: clone(settings) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { system: clone(system),
          components: clone(components),
          updates: clone(updates),
          settings: clone(settings), holds: clone(holds),
          history: clone(history), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var secret = secretFieldIn(snap);
        if (secret) return { ok: false, errors: [
          "secret-field-refused:" + secret] };
        var errors = [];
        var nextComponents = [], seenComp = {};
        var rawComponents = snap.components || [];
        if (!(rawComponents instanceof Array) ||
            rawComponents.length > MAX_COMPONENTS)
          errors.push("bad-components");
        else rawComponents.forEach(function (raw, i) {
          var v = validateComponent(raw);
          if (v.error || seenComp[raw && raw.id]) {
            errors.push((v.error || "duplicate-id") +
              ":" + i);
            return;
          }
          seenComp[v.component.id] = true;
          nextComponents.push(v.component);
        });
        var nextUpdates = [], seenUpd = {};
        var rawUpdates = snap.updates || [];
        if (!(rawUpdates instanceof Array) ||
            rawUpdates.length > MAX_UPDATES)
          errors.push("bad-updates");
        else rawUpdates.forEach(function (raw, i) {
          var v = validateUpdate(raw);
          if (v.error || seenUpd[raw && raw.id]) {
            errors.push((v.error || "duplicate-id") +
              ":" + i);
            return;
          }
          if (!seenComp[v.update.componentId]) {
            errors.push("unknown-component:" + i);
            return;
          }
          seenUpd[v.update.id] = true;
          // In-progress work restores interrupted:
          // resume is explicit, a half-flash is never
          // silently continued.
          if (inList(ACTIVE_PHASES, v.update.phase))
            v.update.phase = "interrupted";
          v.update.progressPct =
            clamp(Math.round(num(raw.progressPct) || 0),
              0, 100);
          v.update.downloadedBytes =
            Math.max(0, Math.round(
              num(raw.downloadedBytes) || 0));
          v.update.error = clean(raw.error, MAX_NAME);
          v.update.deferredUntilMs =
            raw.deferredUntilMs === undefined ||
            raw.deferredUntilMs === null ? null :
            Math.round(num(raw.deferredUntilMs) || 0);
          v.update.queuedMs = raw.queuedMs === undefined ||
            raw.queuedMs === null ? null :
            Math.round(num(raw.queuedMs) || 0);
          nextUpdates.push(v.update);
        });
        var sv = validateSettings(snap.settings || {},
          defaultSettings());
        if (sv.error) errors.push(sv.error);
        var nextHolds = {};
        if (snap.holds && typeof snap.holds === "object")
          Object.keys(snap.holds).forEach(function (id) {
            if (seenComp[id] && snap.holds[id])
              nextHolds[id] = true;
          });
        var nextHistory = [];
        var rawHistory = snap.history || [];
        if (!(rawHistory instanceof Array) ||
            rawHistory.length > MAX_HISTORY)
          errors.push("bad-history");
        else rawHistory.forEach(function (raw, i) {
          raw = raw || {};
          var action = clean(raw.action, 64);
          if (!action) {
            errors.push("bad-history:" + i);
            return;
          }
          nextHistory.push({
            id: clean(raw.id, MAX_ID) || "hist-0",
            action: action,
            updateId: raw.updateId &&
              validId(raw.updateId) ? raw.updateId : null,
            componentId: raw.componentId &&
              validId(raw.componentId) ?
              raw.componentId : null,
            version: raw.version &&
              parseVersion(raw.version) ?
              raw.version.trim() : null,
            error: clean(raw.error, MAX_NAME),
            availableCount: raw.availableCount ===
              undefined || raw.availableCount === null ?
              null : Math.round(num(raw.availableCount) ||
                0),
            atMs: Math.round(num(raw.atMs) || 0) });
        });
        var nextSystem = clone(system);
        if (snap.system && typeof snap.system ===
            "object") {
          var s = snap.system;
          nextSystem = {
            osName: clean(s.osName, MAX_NAME),
            osVersion: s.osVersion &&
              parseVersion(s.osVersion) ?
              s.osVersion.trim() : null,
            build: clean(s.build, 64),
            architecture: clean(s.architecture, 32),
            lastCheckMs: s.lastCheckMs === undefined ||
              s.lastCheckMs === null ? null :
              Math.round(num(s.lastCheckMs) || 0),
            rebootRequired: !!s.rebootRequired,
            diskFreeBytes: s.diskFreeBytes ===
              undefined || s.diskFreeBytes === null ?
              null : Math.max(0, Math.round(
                num(s.diskFreeBytes) || 0)) };
        }
        if (errors.length)
          return { ok: false, errors: errors };
        system = nextSystem;
        components = nextComponents;
        updates = nextUpdates;
        settings = sv.settings;
        holds = nextHolds;
        history = nextHistory;
        checking = null; // never restore
        power = { onAc: null, batteryPct: null,
          metered: false };
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        emit("restore", null);
        return { ok: true, errors: [] };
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
    return model;
  }

  return { createUpdates: createUpdates,
    COMPONENT_KINDS: COMPONENT_KINDS.slice(0),
    CHANNELS: CHANNELS.slice(0),
    compareVersions: compareVersions };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = UpdatesFirmwareModel;
if (typeof globalThis !== "undefined")
  globalThis.UpdatesFirmwareModel =
    UpdatesFirmwareModel;
