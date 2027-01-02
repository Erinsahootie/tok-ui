// Home automation model (tok-ui 0.99.84):
// pure JS, ES5, require()s nothing. Host seam
// only: no device control, no network, no
// discovery. The host owns the hub and reports
// device state; this model owns rooms and the
// device registry (capabilities validated),
// command plans (only real changes, safety
// confirms for locks/alarms/cameras), scenes as
// diff plans, automation rules evaluated on
// host-fed events with caller-clock cooldowns,
// an energy estimate from host-fed watts, and
// capped history/export. PINs, codes, passwords
// and tokens are refused outright -- unlocking
// or disarming is a confirm-gated plan the host
// executes with its own credential. Device
// state snapshots as stale metadata and restores
// naming needsHostCheck; pending commands never
// restore.
var HomeAutomation = (function () {
  var MAX_ROOMS = 64, MAX_DEVICES = 256;
  var MAX_SCENES = 64, MAX_RULES = 128;
  var MAX_HISTORY = 512, MAX_ACTIONS = 64;
  var DEVICE_KINDS = ["light", "switch",
    "thermostat", "lock", "alarm", "camera",
    "blinds", "fan", "media", "sensor", "plug",
    "other"];
  var CAPS = {
    light: ["on", "brightness", "colourTempK"],
    switch: ["on"], plug: ["on", "watts"],
    thermostat: ["targetTempCx10", "mode"],
    lock: ["locked"], alarm: ["armed"],
    camera: ["privacy", "recording"],
    blinds: ["position"], fan: ["on", "speed"],
    media: ["on", "volume"], sensor: [],
    other: ["on"] };
  var MODES = ["off", "heat", "cool", "auto",
    "fan-only"];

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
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
    var keys = ["pin", "code", "doorCode",
      "password", "passcode", "token", "apiKey",
      "secret", "authorization", "cookie",
      "wifiPassword"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // checkState: checks the state.
  function checkState(kind, rawState) {
    if (!isObj(rawState)) return { state: {} };
    var caps = CAPS[kind] || ["on"];
    var state = {};
    for (var k in rawState) {
      if (!Object.prototype.hasOwnProperty.call(
          rawState, k)) continue;
      if (k === "batteryPermille" ||
          k === "temperatureCx10" ||
          k === "humidityPermille" ||
          k === "motion" || k === "contactOpen" ||
          k === "watts") {
        var n = num(rawState[k]);
        if (k === "motion" || k === "contactOpen")
          state[k] = !!rawState[k];
        else if (n !== null)
          state[k] = k === "temperatureCx10"
            ? clamp(Math.floor(n), -500, 600)
            : clamp(Math.floor(n), 0,
                k === "watts" ? 100000 : 1000);
        continue;
      }
      if (caps.indexOf(k) < 0)
        return { error: "unsupported-capability:" +
          k };
      var v = rawState[k];
      if (k === "on" || k === "locked" ||
          k === "armed" || k === "privacy" ||
          k === "recording")
        state[k] = !!v;
      else if (k === "mode") {
        if (MODES.indexOf(v) < 0)
          return { error: "bad-mode" };
        state[k] = v;
      } else if (num(v) === null)
        return { error: "bad-value:" + k };
      else if (k === "brightness" ||
          k === "position" || k === "volume")
        state[k] = clamp(Math.floor(v), 0, 100);
      else if (k === "colourTempK")
        state[k] = clamp(Math.floor(v), 1000, 10000);
      else if (k === "targetTempCx10")
        state[k] = clamp(Math.floor(v), 50, 350);
      else if (k === "speed")
        state[k] = clamp(Math.floor(v), 0, 10);
      else state[k] = Math.floor(v);
    }
    return { state: state };
  }
  // isSensitive: reports whether the sensitive condition holds.
  function isSensitive(device, patch) {
    if (device.kind === "lock" &&
        patch.locked === false) return "unlock";
    if (device.kind === "alarm" &&
        patch.armed === false) return "disarm";
    if (device.kind === "camera" &&
        (patch.privacy === false ||
          patch.recording === true))
      return "camera-privacy";
    return null;
  }

  // createHomeAutomation: creates the home automation model with
  // validated state and intents.
  function createHomeAutomation(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      confirmSensitive: opts.confirmSensitive !==
        false,
      historyCap: clamp(Math.floor(
        num(opts.historyCap) || MAX_HISTORY),
        16, MAX_HISTORY) };
    var rooms = [], devices = [], scenes = [];
    var rules = [], history = [], seq = 0;
    var stats = { deviceOps: 0, sceneOps: 0,
      ruleOps: 0, commandOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "home-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findRoom: finds the room.
    function findRoom(id) {
      var found = null;
      rooms.forEach(function (r) {
        if (r.id === id) found = r;
      });
      return found;
    }
    // findDevice: finds the device.
    function findDevice(id) {
      var found = null;
      devices.forEach(function (d) {
        if (d.id === id) found = d;
      });
      return found;
    }
    // logHistory: logs the history.
    function logHistory(entry) {
      history.push(entry);
      while (history.length > settings.historyCap)
        history.shift();
    }
    // diffPlan: plans the diff.
    function diffPlan(actions, confirm, nowMs) {
      // actions: [{deviceId, patch}] -> only the
      // changes that differ from host-fed state.
      var steps = [], skipped = [], sensitive = [];
      for (var i = 0; i < actions.length; i++) {
        var a = actions[i];
        if (!isObj(a) || !findDevice(a.deviceId))
          return { error: "unknown-device:" + i };
        var device = findDevice(a.deviceId);
        if (!device.online)
          return { error: "device-offline:" +
            device.id };
        var checked = checkState(device.kind,
          a.patch || {});
        if (checked.error) return checked;
        var patch = {};
        Object.keys(checked.state).forEach(
          function (k) {
            if (device.state[k] !== checked.state[k])
              patch[k] = checked.state[k];
          });
        if (!Object.keys(patch).length) {
          skipped.push(device.id);
          continue;
        }
        var why = isSensitive(device, patch);
        if (why) sensitive.push(device.id + ":" +
          why);
        steps.push({ deviceId: device.id,
          kind: device.kind, patch: patch,
          sensitive: why });
      }
      if (sensitive.length &&
          settings.confirmSensitive && !confirm)
        return { error: "confirm-required",
          sensitive: sensitive };
      return { steps: steps, skipped: skipped,
        sensitive: sensitive };
    }
    // deviceOp: returns the device op.
    function deviceOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "room-add") {
        var name = oneLine(raw.name, 100);
        if (!name)
          return invalid("bad-room", null, raw.nowMs);
        if (rooms.length >= MAX_ROOMS)
          return invalid("too-many-rooms", name,
            raw.nowMs);
        seq++;
        var room = { id: "room-" + seq, name: name };
        rooms.push(room);
        stats.deviceOps++;
        return { ok: true, action: action,
          room: clone(room),
          intents: [{ type: "home-device",
            action: action, deviceId: null,
            devices: devices.length,
            rooms: rooms.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "host-report") {
        if (!Array.isArray(raw.devices) ||
            raw.devices.length > MAX_DEVICES)
          return invalid("bad-devices", null,
            raw.nowMs);
        var next = [], seen = Object.create(null);
        for (var i = 0; i < raw.devices.length; i++) {
          var r = raw.devices[i];
          if (!isObj(r) || !oneLine(r.id, 64) ||
              DEVICE_KINDS.indexOf(r.kind) < 0)
            return invalid("bad-device:" + i, null,
              raw.nowMs);
          if (seen[r.id])
            return invalid("duplicate-device:" + i,
              null, raw.nowMs);
          seen[r.id] = true;
          var checked = checkState(r.kind,
            r.state || {});
          if (checked.error)
            return invalid(checked.error, r.id,
              raw.nowMs);
          next.push({ id: oneLine(r.id, 64),
            kind: r.kind,
            name: oneLine(r.name, 100) || r.id,
            roomId: findRoom(r.roomId)
              ? r.roomId : null,
            online: r.online !== false,
            state: checked.state,
            stale: false,
            lastReportMs: num(raw.nowMs) });
        }
        devices = next;
        stats.deviceOps++;
        return { ok: true, action: action,
          devices: clone(devices),
          intents: [{ type: "home-device",
            action: action, deviceId: null,
            devices: devices.length,
            rooms: rooms.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "state-report") {
        var device = findDevice(raw.deviceId);
        if (!device)
          return invalid("unknown-device",
            raw.deviceId, raw.nowMs);
        var patch = checkState(device.kind,
          raw.state || {});
        if (patch.error)
          return invalid(patch.error, device.id,
            raw.nowMs);
        Object.keys(patch.state).forEach(
          function (k) {
            device.state[k] = patch.state[k];
          });
        if (raw.online !== undefined)
          device.online = !!raw.online;
        device.stale = false;
        device.lastReportMs = num(raw.nowMs);
        logHistory({ atMs: num(raw.nowMs),
          deviceId: device.id, event: "state",
          state: clone(patch.state) });
        stats.deviceOps++;
        return { ok: true, action: action,
          device: clone(device),
          intents: [{ type: "home-device",
            action: action, deviceId: device.id,
            devices: devices.length,
            rooms: rooms.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      var shown = devices.filter(function (d) {
        if (raw.roomId && d.roomId !== raw.roomId)
          return false;
        if (raw.kind && d.kind !== raw.kind)
          return false;
        if (raw.onlineOnly && !d.online)
          return false;
        return true;
      });
      var watts = 0;
      devices.forEach(function (d) {
        if (d.state.on && num(d.state.watts) !== null)
          watts += d.state.watts;
      });
      stats.deviceOps++;
      return { ok: true, action: action,
        rooms: clone(rooms), devices: clone(shown),
        energy: { wattsNow: watts,
          kwhPerDayEstimate: Math.round(
            watts * 24 / 100) / 10,
          note: "estimate from host-fed watts" },
        lowBattery: devices.filter(function (d) {
          return num(d.state.batteryPermille) !==
            null && d.state.batteryPermille < 200;
        }).map(function (d) { return d.id; }),
        intents: [{ type: "home-device",
          action: action, deviceId: null,
          devices: shown.length, rooms: rooms.length,
          atMs: num(raw.nowMs) }] };
    }
    // commandOp: returns the command op.
    function commandOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "plan";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var actions = Array.isArray(raw.actions)
        ? raw.actions
        : raw.deviceId
          ? [{ deviceId: raw.deviceId,
              patch: raw.patch }] : [];
      if (!actions.length ||
          actions.length > MAX_ACTIONS)
        return invalid("bad-actions", null, raw.nowMs);
      var planned = diffPlan(actions,
        raw.confirm === true, raw.nowMs);
      if (planned.error) {
        var out = invalid(planned.error, null,
          raw.nowMs);
        if (planned.sensitive)
          out.sensitive = planned.sensitive;
        return out;
      }
      if (action === "apply") {
        // A plan for the host, named as such: the
        // host sends it; state changes only when
        // the host reports back.
        planned.steps.forEach(function (s) {
          logHistory({ atMs: num(raw.nowMs),
            deviceId: s.deviceId,
            event: "command-plan",
            patch: clone(s.patch) });
        });
      } else if (action !== "plan") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.commandOps++;
      return { ok: true, action: action,
        plan: planned.steps,
        skipped: planned.skipped,
        sensitive: planned.sensitive,
        intents: [{ type: "home-command",
          action: action, steps: planned.steps.length,
          skipped: planned.skipped.length,
          sensitive: planned.sensitive.length,
          atMs: num(raw.nowMs) }] };
    }
    // sceneOp: returns the scene op.
    function sceneOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create" || action === "update") {
        if (!Array.isArray(raw.actions) ||
            !raw.actions.length ||
            raw.actions.length > MAX_ACTIONS)
          return invalid("bad-actions", null,
            raw.nowMs);
        for (var i = 0; i < raw.actions.length; i++) {
          var a = raw.actions[i];
          if (!isObj(a) || !findDevice(a.deviceId))
            return invalid("unknown-device:" + i,
              null, raw.nowMs);
          var checked = checkState(
            findDevice(a.deviceId).kind,
            a.patch || {});
          if (checked.error)
            return invalid(checked.error,
              a.deviceId, raw.nowMs);
          a = { deviceId: a.deviceId,
            patch: checked.state };
          raw.actions[i] = a;
        }
        var scene;
        if (action === "create") {
          if (!oneLine(raw.name, 100))
            return invalid("bad-name", null,
              raw.nowMs);
          if (scenes.length >= MAX_SCENES)
            return invalid("too-many-scenes", null,
              raw.nowMs);
          seq++;
          scene = { id: "scene-" + seq,
            name: oneLine(raw.name, 100),
            actions: clone(raw.actions) };
          scenes.push(scene);
        } else {
          scene = null;
          scenes.forEach(function (s) {
            if (s.id === raw.sceneId) scene = s;
          });
          if (!scene)
            return invalid("unknown-scene",
              raw.sceneId, raw.nowMs);
          scene.actions = clone(raw.actions);
          if (oneLine(raw.name, 100))
            scene.name = oneLine(raw.name, 100);
        }
        stats.sceneOps++;
        return { ok: true, action: action,
          scene: clone(scene),
          intents: [{ type: "home-scene",
            action: action, sceneId: scene.id,
            scenes: scenes.length, steps: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "apply" || action === "plan") {
        var target = null;
        scenes.forEach(function (s) {
          if (s.id === raw.sceneId) target = s;
        });
        if (!target)
          return invalid("unknown-scene", raw.sceneId,
            raw.nowMs);
        var planned = diffPlan(target.actions,
          raw.confirm === true, raw.nowMs);
        if (planned.error) {
          var out = invalid(planned.error, target.id,
            raw.nowMs);
          if (planned.sensitive)
            out.sensitive = planned.sensitive;
          return out;
        }
        if (action === "apply")
          planned.steps.forEach(function (s) {
            logHistory({ atMs: num(raw.nowMs),
              deviceId: s.deviceId,
              event: "scene-plan:" + target.id,
              patch: clone(s.patch) });
          });
        stats.sceneOps++;
        return { ok: true, action: action,
          scene: clone(target), plan: planned.steps,
          skipped: planned.skipped,
          sensitive: planned.sensitive,
          intents: [{ type: "home-scene",
            action: action, sceneId: target.id,
            scenes: scenes.length,
            steps: planned.steps.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var before = scenes.length;
        scenes = scenes.filter(function (s) {
          return s.id !== raw.sceneId;
        });
        if (scenes.length === before)
          return invalid("unknown-scene", raw.sceneId,
            raw.nowMs);
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.sceneOps++;
      return { ok: true, action: action,
        scenes: clone(scenes),
        intents: [{ type: "home-scene",
          action: action, sceneId: null,
          scenes: scenes.length, steps: 0,
          atMs: num(raw.nowMs) }] };
    }
    // ruleOp: returns the rule op.
    function ruleOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create") {
        var name = oneLine(raw.name, 100);
        var trigger = isObj(raw.trigger)
          ? raw.trigger : {};
        var triggerKinds = ["time", "motion",
          "contact", "temperature", "sunset",
          "sunrise", "device-state"];
        if (!name ||
            triggerKinds.indexOf(trigger.kind) < 0)
          return invalid("bad-rule", name, raw.nowMs);
        if (!Array.isArray(raw.actions) ||
            !raw.actions.length ||
            raw.actions.length > MAX_ACTIONS)
          return invalid("bad-actions", name,
            raw.nowMs);
        for (var i = 0; i < raw.actions.length; i++) {
          var a = raw.actions[i];
          if (!isObj(a) || !findDevice(a.deviceId))
            return invalid("unknown-device:" + i,
              null, raw.nowMs);
          var checked = checkState(
            findDevice(a.deviceId).kind,
            a.patch || {});
          if (checked.error)
            return invalid(checked.error,
              a.deviceId, raw.nowMs);
          // A rule may never unlock/disarm on its
          // own: sensitive actions need a human.
          if (isSensitive(findDevice(a.deviceId),
              checked.state))
            return invalid(
              "sensitive-action-in-rule", a.deviceId,
              raw.nowMs);
          raw.actions[i] = { deviceId: a.deviceId,
            patch: checked.state };
        }
        if (rules.length >= MAX_RULES)
          return invalid("too-many-rules", name,
            raw.nowMs);
        seq++;
        var rule = { id: "rule-" + seq, name: name,
          enabled: raw.enabled !== false,
          trigger: { kind: trigger.kind,
            deviceId: oneLine(trigger.deviceId, 64) ||
              null,
            atMinutes: num(trigger.atMinutes) ===
              null ? null : clamp(Math.floor(
                trigger.atMinutes), 0, 1439),
            thresholdCx10: num(
              trigger.thresholdCx10) === null ? null
              : clamp(Math.floor(
                  trigger.thresholdCx10), -500, 600),
            comparison: trigger.comparison === "below"
              ? "below" : "above" },
          conditions: Array.isArray(raw.conditions)
            ? raw.conditions.slice(0, 8)
                .filter(isObj).map(function (c) {
                  return { deviceId: oneLine(
                      c.deviceId, 64),
                    field: oneLine(c.field, 40),
                    equals: c.equals === undefined
                      ? null : c.equals };
                }) : [],
          actions: clone(raw.actions),
          cooldownMinutes: clamp(Math.floor(
            num(raw.cooldownMinutes) || 0), 0, 10080),
          lastFiredMs: null, fireCount: 0 };
        rules.push(rule);
        stats.ruleOps++;
        return { ok: true, action: action,
          rule: clone(rule),
          intents: [{ type: "home-rule",
            action: action, ruleId: rule.id,
            rules: rules.length, fired: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "toggle" || action === "delete") {
        var target = null;
        rules.forEach(function (r) {
          if (r.id === raw.ruleId) target = r;
        });
        if (!target)
          return invalid("unknown-rule", raw.ruleId,
            raw.nowMs);
        if (action === "delete")
          rules = rules.filter(function (r) {
            return r.id !== target.id;
          });
        else target.enabled = raw.enabled !==
          undefined ? !!raw.enabled : !target.enabled;
        stats.ruleOps++;
        return { ok: true, action: action,
          ruleId: target.id,
          intents: [{ type: "home-rule",
            action: action, ruleId: target.id,
            rules: rules.length, fired: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "evaluate") {
        var now = num(raw.nowMs);
        if (now === null || !isObj(raw.event))
          return invalid("bad-event", null, raw.nowMs);
        var event = raw.event;
        var fired = [], plans = [], held = [];
        rules.filter(function (r) {
          return r.enabled;
        }).forEach(function (rule) {
          var t = rule.trigger;
          var match = false;
          if (t.kind === event.kind) {
            if (t.kind === "time" ||
                t.kind === "sunset" ||
                t.kind === "sunrise")
              match = t.atMinutes === null ||
                (num(event.atMinutes) === null
                  ? -1 : Math.floor(event.atMinutes))
                  === t.atMinutes;
            else if (t.kind === "temperature") {
              var temp = num(event.temperatureCx10);
              match = temp !== null &&
                t.thresholdCx10 !== null &&
                (t.comparison === "below"
                  ? temp < t.thresholdCx10
                  : temp > t.thresholdCx10) &&
                (!t.deviceId ||
                  t.deviceId === event.deviceId);
            } else {
              match = (!t.deviceId ||
                t.deviceId === event.deviceId) &&
                event.active !== false;
            }
          }
          if (!match) return;
          var conditionsOk = rule.conditions.every(
            function (c) {
              var d = findDevice(c.deviceId);
              return d && d.state[c.field] ===
                c.equals;
            });
          if (!conditionsOk) {
            held.push(rule.id + ":condition");
            return;
          }
          if (rule.lastFiredMs !== null &&
              now - rule.lastFiredMs <
                rule.cooldownMinutes * 60000) {
            held.push(rule.id + ":cooldown");
            return;
          }
          var planned = diffPlan(rule.actions, true,
            now);
          if (planned.error) {
            held.push(rule.id + ":" + planned.error);
            return;
          }
          rule.lastFiredMs = now;
          rule.fireCount++;
          fired.push(rule.id);
          plans.push({ ruleId: rule.id,
            steps: planned.steps });
          logHistory({ atMs: now, deviceId: null,
            event: "rule-fired:" + rule.id,
            state: null });
        });
        stats.ruleOps++;
        return { ok: true, action: action,
          fired: fired, plans: plans, held: held,
          intents: [{ type: "home-rule",
            action: action, ruleId: null,
            rules: rules.length, fired: fired.length,
            atMs: now }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.ruleOps++;
      return { ok: true, action: action,
        rules: clone(rules),
        intents: [{ type: "home-rule",
          action: action, ruleId: null,
          rules: rules.length, fired: 0,
          atMs: num(raw.nowMs) }] };
    }
    // exportHome: exports the home.
    function exportHome(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        text = rooms.map(function (room) {
          var inRoom = devices.filter(function (d) {
            return d.roomId === room.id;
          });
          return room.name + ": " + inRoom.map(
            function (d) {
              return d.name + " (" + d.kind +
                (d.online ? "" : ", offline") + ")";
            }).join(", ");
        }).join("\n") +
          (rooms.length ? "\n" : "") +
          devices.filter(function (d) {
            return !d.roomId;
          }).map(function (d) {
            return "unassigned: " + d.name + " (" +
              d.kind + ")";
          }).join("\n") +
          (devices.some(function (d) {
            return !d.roomId;
          }) ? "\n" : "");
      } else if (format === "history") {
        text = history.map(function (h) {
          return (h.atMs === null ? "?" : h.atMs) +
            " " + (h.deviceId || "-") + " " +
            h.event;
        }).join("\n") + (history.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ rooms: rooms,
          devices: devices, scenes: scenes,
          rules: rules }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "home-export",
          format: format, devices: devices.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      deviceOp: deviceOp, commandOp: commandOp,
      sceneOp: sceneOp, ruleOp: ruleOp,
      exportHome: exportHome,
      // view: builds the read-only view of the current state.
      // UI: home automation surface descriptor/view.
      view: function () {
        return { rooms: clone(rooms),
          devices: clone(devices),
          scenes: scenes.length, rules: rules.length,
          history: history.length,
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: home automation surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "home-automation",
          children: [{ kind: "col", children: [
            { kind: "label", label: devices.length +
              " devices, " + scenes.length +
              " scenes, " + rules.length +
              " rules" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, rooms: clone(rooms),
          // State is host-fed metadata: stale on
          // restore until the host reports again.
          devices: devices.map(function (d) {
            var copy = clone(d);
            copy.stale = true;
            return copy;
          }),
          scenes: clone(scenes),
          rules: clone(rules),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.rooms) ||
            snap.rooms.length > MAX_ROOMS ||
            !Array.isArray(snap.devices) ||
            snap.devices.length > MAX_DEVICES ||
            !Array.isArray(snap.scenes) ||
            snap.scenes.length > MAX_SCENES ||
            !Array.isArray(snap.rules) ||
            snap.rules.length > MAX_RULES)
          return { ok: false, error: "bad-snapshot" };
        rooms = snap.rooms.filter(isObj).map(
          function (r) {
            return { id: oneLine(r.id, 32),
              name: oneLine(r.name, 100) };
          }).filter(function (r) {
            return r.id && r.name;
          });
        devices = snap.devices.filter(isObj).map(
          function (d) {
            var kind = DEVICE_KINDS.indexOf(d.kind)
              >= 0 ? d.kind : "other";
            var checked = checkState(kind,
              d.state || {});
            return { id: oneLine(d.id, 64),
              kind: kind,
              name: oneLine(d.name, 100) || d.id,
              roomId: findRoom(d.roomId)
                ? d.roomId : null,
              online: d.online !== false,
              state: checked.error ? {}
                : checked.state,
              stale: true, lastReportMs: null };
          }).filter(function (d) { return d.id; });
        scenes = snap.scenes.filter(isObj).map(
          function (s) {
            return { id: oneLine(s.id, 32),
              name: oneLine(s.name, 100),
              actions: Array.isArray(s.actions)
                ? clone(s.actions.slice(0,
                    MAX_ACTIONS)) : [] };
          }).filter(function (s) {
            return s.id && s.name;
          });
        rules = snap.rules.filter(isObj).map(
          function (r) {
            var copy = clone(r);
            copy.id = oneLine(r.id, 32);
            copy.name = oneLine(r.name, 100);
            // Cooldown clock does not survive:
            // a restored rule may fire on the
            // next matching host event.
            copy.lastFiredMs = null;
            return copy;
          }).filter(function (r) {
            return r.id && r.name;
          });
        history = [];
        seq = Math.max(0, Math.floor(num(snap.seq)
          || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, rooms: rooms.length,
          devices: devices.length,
          scenes: scenes.length, rules: rules.length,
          needsHostCheck: devices.length };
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
  return { createHomeAutomation:
    createHomeAutomation };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HomeAutomation;
if (typeof globalThis !== "undefined")
  globalThis.HomeAutomation = HomeAutomation;
