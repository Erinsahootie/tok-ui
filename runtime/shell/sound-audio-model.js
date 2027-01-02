// Sound / audio devices + mixer model (rustos UI
// R54): pure JS, ES5. Companion to the R41 audio
// editor and R17 media player: this is the system
// sound panel -- host-reported output/input devices
// with profiles, default-device selection with a
// deterministic fallback when the default vanishes,
// master + per-app stream mixer (volume/mute/balance,
// effective volume and dB maths), per-app routing
// rules, speaker/mic test seams with host-reported
// levels. The host owns drivers, mixing and DSP:
// this model emits audio-* intents and never claims
// to play or record. Secret-shaped fields are
// refused outright. Deterministic: callers pass
// nowMs, nothing reads a clock, validation never
// throws, caps are explicit. Snapshot keeps devices/
// defaults/master/settings/routing rules; devices
// restore unavailable, streams and test sessions
// never restore, a bad restore rolls back. Undo/redo
// covers defaults, master, settings and rules.
var SoundAudioModel = (function () {
  var MAX_DEVICES = 64, MAX_STREAMS = 128;
  var MAX_RULES = 64, MAX_PROFILES = 16;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var KINDS = ["speaker", "headphones", "hdmi",
    "usb", "bluetooth", "microphone", "line-in",
    "line-out", "other"];
  var DIRECTIONS = ["output", "input", "duplex"];
  var SAMPLE_RATES = [8000, 16000, 22050, 32000,
    44100, 48000, 88200, 96000, 176400, 192000];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "token", "accesstoken", "refreshtoken",
    "sessiontoken", "apikey", "credential",
    "credentials", "pin", "otp", "totp", "seed",
    "pairingcode", "passkey", "linkkey", "salt",
    "recoverycode", "biometric", "fingerprint"];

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
  // Percent (0-150) -> dB relative to 100%: cubic
  // taper, 40*log10(v/100). 0% is silence: null, not
  // -Infinity, so views stay JSON-safe.
  function volumeToDb(pct) {
    var n = num(pct);
    if (n === null || n <= 0) return null;
    return Math.round(40 * Math.log(n / 100) /
      Math.LN10 * 10) / 10;
  }
  // validateVolume: validates the volume.
  function validateVolume(v, hi) {
    var n = num(v);
    if (n === null || n < 0 || n > hi) return null;
    return Math.round(n);
  }
  // defaultMaster: returns the default master.
  function defaultMaster() {
    return { output: { volume: 70, muted: false,
        balance: 0 },
      input: { volume: 80, muted: false, balance: 0 },
      alertVolume: 70 };
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return { monoDownmix: false,
      latencyMode: "balanced",
      preferredSampleRate: 48000,
      switchToNewDevice: true,
      micSidetone: false,
      duckOnCall: true };
  }
  // validateMaster: validates the master.
  function validateMaster(raw, prior) {
    raw = raw || {};
    var next = clone(prior);
    ["output", "input"].forEach(function (dir) {
      var patch = raw[dir];
      if (patch === undefined) return;
      if (!patch || typeof patch !== "object")
        next.__error = "bad-" + dir;
      else {
        if (patch.volume !== undefined) {
          var v = validateVolume(patch.volume, 150);
          if (v === null) next.__error = "bad-volume";
          else next[dir].volume = v;
        }
        if (patch.muted !== undefined)
          next[dir].muted = !!patch.muted;
        if (patch.balance !== undefined) {
          var b = num(patch.balance);
          if (b === null || b < -100 || b > 100)
            next.__error = "bad-balance";
          else next[dir].balance = Math.round(b);
        }
      }
    });
    if (next.__error) {
      var e = next.__error;
      delete next.__error;
      return { error: e };
    }
    if (raw.alertVolume !== undefined) {
      var a = validateVolume(raw.alertVolume, 100);
      if (a === null) return { error: "bad-alert-volume" };
      next.alertVolume = a;
    }
    return { master: next };
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, prior) {
    raw = raw || {};
    var next = clone(prior);
    ["monoDownmix", "switchToNewDevice", "micSidetone",
      "duckOnCall"].forEach(function (k) {
      if (raw[k] !== undefined) next[k] = !!raw[k];
    });
    if (raw.latencyMode !== undefined) {
      if (!inList(["low", "balanced", "stable"],
          raw.latencyMode))
        return { error: "bad-latency-mode" };
      next.latencyMode = raw.latencyMode;
    }
    if (raw.preferredSampleRate !== undefined) {
      if (!inList(SAMPLE_RATES,
          raw.preferredSampleRate))
        return { error: "bad-sample-rate" };
      next.preferredSampleRate = raw.preferredSampleRate;
    }
    return { settings: next };
  }

  // createSound: creates the sound model with validated state and
  // intents.
  function createSound(opts) {
    opts = opts || {};
    var devices = []; // host-reported
    var streams = []; // host-reported app streams
    var defaults = { output: null, input: null };
    var master = defaultMaster();
    var settings = defaultSettings();
    var rules = []; // {app, deviceId, direction}
    var devicePrefs = {}; // id -> {alias, profile}
    var test = null; // ephemeral speaker/mic test
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            devices: devices.length,
            streams: streams.length,
            defaultOutput: defaults.output,
            defaultInput: defaults.input });
        } catch (e) { /* host listener bug */ }
      }
    }
    // deviceById: returns the device by id.
    function deviceById(id) {
      var found = null;
      devices.forEach(function (d) {
        if (d.id === id) found = d;
      });
      return found;
    }
    // streamById: returns the stream by id.
    function streamById(id) {
      var found = null;
      streams.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // state: returns the current state.
    function state() {
      return { defaults: clone(defaults),
        master: clone(master),
        settings: clone(settings),
        rules: clone(rules),
        devicePrefs: clone(devicePrefs) };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      defaults = clone(s.defaults);
      master = clone(s.master);
      settings = clone(s.settings);
      rules = clone(s.rules);
      devicePrefs = clone(s.devicePrefs);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = [];
    }
    // serves: returns the serves.
    function serves(d, direction) {
      return d.direction === direction ||
        d.direction === "duplex";
    }
    // Deterministic fallback: available devices for
    // the direction, headphones/speaker/mic first by
    // kind rank, then name, then id.
    function fallbackDevice(direction) {
      var rank = { headphones: 0, speaker: 1,
        microphone: 0, usb: 2, bluetooth: 3,
        hdmi: 4, "line-out": 5, "line-in": 5,
        other: 6 };
      var candidates = devices.filter(function (d) {
        return d.available && serves(d, direction);
      }).sort(function (a, b) {
        return (rank[a.kind] - rank[b.kind]) ||
          (a.name < b.name ? -1 :
            a.name > b.name ? 1 : 0) ||
          (a.id < b.id ? -1 : 1);
      });
      return candidates.length ? candidates[0] : null;
    }
    // deviceView: returns the device view.
    function deviceView(d) {
      var p = devicePrefs[d.id] || {};
      var v = clone(d);
      v.alias = p.alias || null;
      v.displayName = p.alias || d.name;
      v.profile = p.profile || d.activeProfile;
      v.isDefaultOutput = defaults.output === d.id;
      v.isDefaultInput = defaults.input === d.id;
      v.lowBattery = d.batteryPct !== null &&
        d.batteryPct <= 20;
      return v;
    }
    // validateDevice: validates the device.
    function validateDevice(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      if (!inList(KINDS, raw.kind))
        return { error: "bad-kind" };
      if (!inList(DIRECTIONS, raw.direction))
        return { error: "bad-direction" };
      var profiles = [];
      var rawProfiles = raw.profiles || [];
      if (!(rawProfiles instanceof Array) ||
          rawProfiles.length > MAX_PROFILES)
        return { error: "bad-profiles" };
      for (var i = 0; i < rawProfiles.length; i++) {
        var p = clean(rawProfiles[i], 64);
        if (!p) return { error: "bad-profiles" };
        if (profiles.indexOf(p) < 0) profiles.push(p);
      }
      var activeProfile = raw.activeProfile ===
        undefined || raw.activeProfile === null ?
        (profiles.length ? profiles[0] : null) :
        clean(raw.activeProfile, 64);
      if (activeProfile !== null &&
          profiles.length &&
          profiles.indexOf(activeProfile) < 0)
        return { error: "profile-not-supported" };
      var rates = [];
      var rawRates = raw.sampleRates || [];
      if (!(rawRates instanceof Array) ||
          rawRates.length > SAMPLE_RATES.length)
        return { error: "bad-sample-rates" };
      for (var r = 0; r < rawRates.length; r++) {
        if (!inList(SAMPLE_RATES, rawRates[r]))
          return { error: "bad-sample-rates" };
        if (rates.indexOf(rawRates[r]) < 0)
          rates.push(rawRates[r]);
      }
      var channels = raw.channels === undefined ? 2 :
        num(raw.channels);
      if (channels === null || channels < 1 ||
          channels > 32)
        return { error: "bad-channels" };
      var latency = raw.latencyMs === undefined ||
        raw.latencyMs === null ? null :
        num(raw.latencyMs);
      if (raw.latencyMs !== undefined &&
          raw.latencyMs !== null &&
          (latency === null || latency < 0 ||
            latency > 10000))
        return { error: "bad-latency" };
      var battery = raw.batteryPct === undefined ||
        raw.batteryPct === null ? null :
        num(raw.batteryPct);
      if (raw.batteryPct !== undefined &&
          raw.batteryPct !== null &&
          (battery === null || battery < 0 ||
            battery > 100))
        return { error: "bad-battery" };
      return { device: { id: raw.id, name: name,
        kind: raw.kind, direction: raw.direction,
        available: raw.available !== false,
        profiles: profiles,
        activeProfile: activeProfile,
        sampleRates: rates,
        channels: Math.round(channels),
        latencyMs: latency === null ? null :
          Math.round(latency),
        batteryPct: battery === null ? null :
          Math.round(battery) } };
    }
    // validateStream: validates the stream.
    function validateStream(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      var app = clean(raw.app, MAX_ID);
      if (!app || !validId(app))
        return { error: "bad-app" };
      var direction = raw.direction || "output";
      if (!inList(["output", "input"], direction))
        return { error: "bad-direction" };
      var volume = raw.volume === undefined ? 100 :
        validateVolume(raw.volume, 150);
      if (volume === null) return { error: "bad-volume" };
      var peak = raw.peakPct === undefined ||
        raw.peakPct === null ? null : num(raw.peakPct);
      if (raw.peakPct !== undefined &&
          raw.peakPct !== null &&
          (peak === null || peak < 0 || peak > 200))
        return { error: "bad-peak" };
      return { stream: { id: raw.id, app: app,
        title: clean(raw.title, MAX_NAME) || app,
        direction: direction,
        deviceId: raw.deviceId === undefined ||
          raw.deviceId === null ? null :
          (validId(raw.deviceId) ? raw.deviceId : null),
        volume: volume, muted: !!raw.muted,
        peakPct: peak === null ? null : Math.round(peak),
        corked: !!raw.corked } };
    }
    // streamView: returns the stream view.
    function streamView(s) {
      var m = master[s.direction];
      // effective: returns the effective.
      var effective = (s.muted || m.muted) ? 0 :
        Math.round(m.volume * s.volume / 100);
      var v = clone(s);
      v.effectiveVolume = effective;
      v.effectiveDb = volumeToDb(effective);
      v.clipping = s.peakPct !== null &&
        s.peakPct >= 100;
      return v;
    }
    // ruleFor: returns the rule for.
    function ruleFor(app, direction) {
      var found = null;
      rules.forEach(function (r) {
        if (r.app === app && r.direction === direction)
          found = r;
      });
      return found;
    }

    var model = {
      // Host replaces the device list. If a default
      // vanished or went unavailable, the fallback
      // pick is adopted and reported as an intent so
      // the host can reroute; a host-flagged default
      // (isDefaultOutput/Input) is adopted when the
      // model has none yet.
      reportDevices: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_DEVICES)
          return { ok: false, error: "too-many-devices" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        var hostDefaults = { output: null, input: null };
        for (var i = 0; i < list.length; i++) {
          var v = validateDevice(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.device.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.device.id] = true;
          next.push(v.device);
          if (list[i].isDefaultOutput)
            hostDefaults.output = v.device.id;
          if (list[i].isDefaultInput)
            hostDefaults.input = v.device.id;
        }
        var previous = clone(defaults);
        devices = next;
        var intents = [];
        ["output", "input"].forEach(function (dir) {
          var cur = defaults[dir] ?
            deviceById(defaults[dir]) : null;
          if (cur && cur.available && serves(cur, dir))
            return;
          if (!cur && hostDefaults[dir]) {
            var hd = deviceById(hostDefaults[dir]);
            if (hd && hd.available && serves(hd, dir)) {
              defaults[dir] = hd.id;
              return;
            }
          }
          var fb = fallbackDevice(dir);
          defaults[dir] = fb ? fb.id : null;
          if (previous[dir] &&
              previous[dir] !== defaults[dir])
            intents.push({
              type: "audio-default-device",
              direction: dir,
              deviceId: defaults[dir],
              reason: "default-unavailable" });
        });
        emit("devices", null);
        return { ok: true, devices: devices.length,
          defaults: clone(defaults), intents: intents };
      },
      // devices: returns the devices.
      devices: function (direction) {
        return devices.filter(function (d) {
          return !direction || serves(d, direction);
        }).map(deviceView);
      },
      // device: returns the device.
      device: function (id) {
        var d = deviceById(id);
        return d ? deviceView(d) : null;
      },
      // defaults: returns the defaults.
      defaults: function () { return clone(defaults); },
      // defaultDevice: returns the default device.
      defaultDevice: function (direction) {
        var d = defaults[direction] ?
          deviceById(defaults[direction]) : null;
        return d ? deviceView(d) : null;
      },
      // setDefaultDevice: sets the default device.
      setDefaultDevice: function (direction, id) {
        if (!inList(["output", "input"], direction))
          return { ok: false, error: "bad-direction" };
        var d = deviceById(id);
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!serves(d, direction))
          return { ok: false, error: "wrong-direction" };
        if (!d.available)
          return { ok: false,
            error: "device-unavailable" };
        pushUndo();
        defaults[direction] = id;
        emit("default", id);
        return { ok: true, defaults: clone(defaults),
          intent: { type: "audio-default-device",
            direction: direction, deviceId: id,
            reason: "user" } };
      },
      // setDevicePreference: sets the device preference.
      setDevicePreference: function (id, patch) {
        var d = deviceById(id);
        if (!d) return { ok: false,
          error: "unknown-device" };
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = clone(devicePrefs[id] || {});
        if (patch.alias !== undefined) {
          next.alias = patch.alias === null ? null :
            clean(patch.alias, MAX_NAME);
          if (patch.alias !== null && !next.alias)
            return { ok: false, error: "bad-alias" };
        }
        var intents = [];
        if (patch.profile !== undefined) {
          var profile = clean(patch.profile, 64);
          if (!profile ||
              d.profiles.indexOf(profile) < 0)
            return { ok: false,
              error: "profile-not-supported" };
          next.profile = profile;
          intents.push({ type: "audio-device-profile",
            deviceId: id, profile: profile });
        }
        pushUndo();
        devicePrefs[id] = next;
        emit("device-preference", id);
        return { ok: true, device: deviceView(d),
          intents: intents };
      },
      // master: returns the master.
      master: function () {
        var m = clone(master);
        m.output.db = volumeToDb(
          m.output.muted ? 0 : m.output.volume);
        m.input.db = volumeToDb(
          m.input.muted ? 0 : m.input.volume);
        return m;
      },
      // setMaster: sets the master.
      setMaster: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var v = validateMaster(patch, master);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        master = v.master;
        emit("master", null);
        return { ok: true, master: model.master(),
          intent: { type: "audio-master",
            master: clone(master),
            defaultOutput: defaults.output,
            defaultInput: defaults.input } };
      },
      // Step master volume (media keys): unmutes on
      // step-up, like a real volume key.
      stepMasterVolume: function (direction, steps) {
        if (!inList(["output", "input"], direction))
          return { ok: false, error: "bad-direction" };
        var n = num(steps);
        if (n === null || n === 0 || Math.abs(n) > 30)
          return { ok: false, error: "bad-steps" };
        var patch = {};
        patch[direction] = {
          volume: clamp(master[direction].volume +
            Math.round(n) * 5, 0, 150),
          muted: n > 0 ? false :
            master[direction].muted };
        return model.setMaster(patch);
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
        // A preferred rate the default output cannot
        // do is refused, never silently resampled here.
        var out = defaults.output ?
          deviceById(defaults.output) : null;
        if (out && out.sampleRates.length &&
            out.sampleRates.indexOf(
              v.settings.preferredSampleRate) < 0)
          return { ok: false,
            error: "sample-rate-not-supported" };
        pushUndo();
        settings = v.settings;
        emit("settings", null);
        return { ok: true, settings: clone(settings),
          intent: { type: "audio-settings",
            settings: clone(settings) } };
      },
      // Host replaces the stream list; routing rules
      // that disagree with a stream's device produce
      // route intents for the host to apply.
      reportStreams: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_STREAMS)
          return { ok: false, error: "too-many-streams" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateStream(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.stream.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.stream.id] = true;
          next.push(v.stream);
        }
        streams = next;
        var intents = [];
        streams.forEach(function (s) {
          var rule = ruleFor(s.app, s.direction);
          if (rule && s.deviceId !== rule.deviceId) {
            var d = deviceById(rule.deviceId);
            if (d && d.available &&
                serves(d, s.direction))
              intents.push({ type: "audio-route-stream",
                streamId: s.id, app: s.app,
                deviceId: rule.deviceId });
          }
        });
        emit("streams", null);
        return { ok: true, streams: streams.length,
          intents: intents };
      },
      // streams: returns the streams.
      streams: function (direction) {
        return streams.filter(function (s) {
          return !direction || s.direction === direction;
        }).map(streamView);
      },
      // stream: returns the stream.
      stream: function (id) {
        var s = streamById(id);
        return s ? streamView(s) : null;
      },
      // setStreamVolume: sets the stream volume.
      setStreamVolume: function (id, volume) {
        var s = streamById(id);
        if (!s) return { ok: false,
          error: "unknown-stream" };
        var v = validateVolume(volume, 150);
        if (v === null) return { ok: false,
          error: "bad-volume" };
        s.volume = v;
        if (v > 0) s.muted = false;
        emit("stream-volume", id);
        return { ok: true, stream: streamView(s),
          intent: { type: "audio-stream-volume",
            streamId: id, volume: v, muted: s.muted } };
      },
      // setStreamMuted: sets the stream muted.
      setStreamMuted: function (id, muted) {
        var s = streamById(id);
        if (!s) return { ok: false,
          error: "unknown-stream" };
        s.muted = !!muted;
        emit("stream-mute", id);
        return { ok: true, stream: streamView(s),
          intent: { type: "audio-stream-volume",
            streamId: id, volume: s.volume,
            muted: s.muted } };
      },
      // routeStream: routes the stream.
      routeStream: function (id, deviceId) {
        var s = streamById(id);
        if (!s) return { ok: false,
          error: "unknown-stream" };
        var d = deviceById(deviceId);
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!serves(d, s.direction))
          return { ok: false, error: "wrong-direction" };
        if (!d.available)
          return { ok: false,
            error: "device-unavailable" };
        emit("stream-route", id);
        return { ok: true,
          intent: { type: "audio-route-stream",
            streamId: id, app: s.app,
            deviceId: deviceId } };
      },
      // rules: returns the rules.
      rules: function () { return clone(rules); },
      // setRule: sets the rule.
      setRule: function (raw) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var app = clean(raw.app, MAX_ID);
        if (!app || !validId(app))
          return { ok: false, error: "bad-app" };
        var direction = raw.direction || "output";
        if (!inList(["output", "input"], direction))
          return { ok: false, error: "bad-direction" };
        var d = deviceById(raw.deviceId);
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!serves(d, direction))
          return { ok: false, error: "wrong-direction" };
        var existing = ruleFor(app, direction);
        if (!existing && rules.length >= MAX_RULES)
          return { ok: false, error: "too-many-rules" };
        pushUndo();
        if (existing) existing.deviceId = raw.deviceId;
        else rules.push({ app: app,
          deviceId: raw.deviceId, direction: direction });
        emit("rule", app);
        return { ok: true, rules: clone(rules) };
      },
      // removeRule: removes the rule.
      removeRule: function (app, direction) {
        direction = direction || "output";
        var existing = ruleFor(app, direction);
        if (!existing)
          return { ok: false, error: "unknown-rule" };
        pushUndo();
        rules = rules.filter(function (r) {
          return r !== existing;
        });
        emit("rule-remove", app);
        return { ok: true, rules: clone(rules) };
      },
      // Speaker test: intent only, host plays the tone.
      requestSpeakerTest: function (deviceId, channel) {
        var d = deviceById(deviceId ||
          defaults.output);
        if (!d) return { ok: false,
          error: "no-output-device" };
        if (!serves(d, "output"))
          return { ok: false, error: "wrong-direction" };
        if (!d.available)
          return { ok: false,
            error: "device-unavailable" };
        channel = channel || "both";
        if (!inList(["left", "right", "both", "center",
            "surround"], channel))
          return { ok: false, error: "bad-channel" };
        return { ok: true, intent: {
          type: "audio-speaker-test", deviceId: d.id,
          channel: channel,
          volume: master.output.muted ? 0 :
            master.output.volume } };
      },
      // Mic test session: host reports levels; the
      // model tracks peak/clipping only. Ephemeral.
      startMicTest: function (deviceId, nowMs) {
        var d = deviceById(deviceId || defaults.input);
        if (!d) return { ok: false,
          error: "no-input-device" };
        if (!serves(d, "input"))
          return { ok: false, error: "wrong-direction" };
        if (!d.available)
          return { ok: false,
            error: "device-unavailable" };
        if (test) return { ok: false,
          error: "test-running" };
        test = { deviceId: d.id, peakPct: 0,
          samples: 0, clippedSamples: 0,
          startedMs: Math.round(num(nowMs) || 0) };
        emit("mic-test", d.id);
        return { ok: true, intent: {
          type: "audio-mic-test-start",
          deviceId: d.id } };
      },
      // reportMicLevel: reports the mic level.
      reportMicLevel: function (peakPct, nowMs) {
        if (!test) return { ok: false,
          error: "no-test-running" };
        var peak = num(peakPct);
        if (peak === null || peak < 0 || peak > 200)
          return { ok: false, error: "bad-peak" };
        peak = Math.round(peak);
        test.samples++;
        if (peak > test.peakPct) test.peakPct = peak;
        if (peak >= 100) test.clippedSamples++;
        return { ok: true, test: clone(test),
          levelDb: volumeToDb(peak),
          clipping: peak >= 100 };
      },
      // stopMicTest: stops the mic test.
      stopMicTest: function () {
        if (!test) return { ok: false,
          error: "no-test-running" };
        var done = clone(test);
        test = null;
        emit("mic-test-stop", done.deviceId);
        return { ok: true, test: done,
          verdict: done.samples === 0 ? "no-signal" :
            done.clippedSamples > 0 ? "clipping" :
            done.peakPct < 10 ? "too-quiet" : "ok",
          intent: { type: "audio-mic-test-stop",
            deviceId: done.deviceId } };
      },
      // health: returns a health summary of the model state.
      health: function () {
        var out = defaults.output ?
          deviceById(defaults.output) : null;
        var input = defaults.input ?
          deviceById(defaults.input) : null;
        var clipping = streams.filter(function (s) {
          return s.peakPct !== null && s.peakPct >= 100;
        }).map(function (s) { return s.id; });
        var low = devices.filter(function (d) {
          return d.available && d.batteryPct !== null &&
            d.batteryPct <= 20;
        }).map(function (d) { return d.id; });
        var score = 100 - (out ? 0 : 30) -
          (input ? 0 : 20) -
          (master.output.muted ? 10 : 0) -
          Math.min(20, clipping.length * 10) -
          Math.min(10, low.length * 5);
        return { score: clamp(Math.round(score), 0, 100),
          devices: devices.length,
          available: devices.filter(function (d) {
            return d.available;
          }).length,
          defaultOutput: defaults.output,
          defaultInput: defaults.input,
          outputMuted: master.output.muted,
          inputMuted: master.input.muted,
          streams: streams.length,
          clippingStreams: clipping,
          lowBattery: low };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { health: model.health(),
          master: model.master() };
      },
      // view: builds the read-only view of the current state.
      // UI: sound audio surface descriptor/view.
      view: function () {
        return { devices: model.devices(),
          defaults: clone(defaults),
          master: model.master(),
          settings: clone(settings),
          streams: model.streams(),
          rules: clone(rules),
          micTest: test ? clone(test) : null,
          health: model.health(),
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
        return { ok: true, defaults: clone(defaults),
          master: model.master() };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, defaults: clone(defaults),
          master: model.master() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { devices: clone(devices),
          defaults: clone(defaults),
          master: clone(master),
          settings: clone(settings),
          rules: clone(rules),
          devicePrefs: clone(devicePrefs) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var secret = secretFieldIn(snap);
        if (secret) return { ok: false, errors: [
          "secret-field-refused:" + secret] };
        var errors = [];
        var nextDevices = [], seen = {};
        var rawDevices = snap.devices || [];
        if (!(rawDevices instanceof Array) ||
            rawDevices.length > MAX_DEVICES)
          errors.push("bad-devices");
        else rawDevices.forEach(function (raw, i) {
          var v = validateDevice(raw);
          if (v.error || seen[raw && raw.id]) {
            errors.push((v.error || "duplicate-id") +
              ":" + i);
            return;
          }
          seen[v.device.id] = true;
          // Devices restore unavailable: the host
          // re-reports what is actually present.
          v.device.available = false;
          nextDevices.push(v.device);
        });
        var nextDefaults = { output: null, input: null };
        ["output", "input"].forEach(function (dir) {
          var id = snap.defaults && snap.defaults[dir];
          if (id === null || id === undefined) return;
          var d = null;
          nextDevices.forEach(function (x) {
            if (x.id === id) d = x;
          });
          if (!d || !serves(d, dir))
            errors.push("bad-default-" + dir);
          else nextDefaults[dir] = id;
        });
        var mv = validateMaster(snap.master || {},
          defaultMaster());
        if (mv.error) errors.push(mv.error);
        var sv = validateSettings(snap.settings || {},
          defaultSettings());
        if (sv.error) errors.push(sv.error);
        var nextRules = [];
        var rawRules = snap.rules || [];
        if (!(rawRules instanceof Array) ||
            rawRules.length > MAX_RULES)
          errors.push("bad-rules");
        else rawRules.forEach(function (raw, i) {
          raw = raw || {};
          var app = clean(raw.app, MAX_ID);
          var direction = raw.direction || "output";
          if (!app || !validId(app) ||
              !inList(["output", "input"], direction) ||
              !seen[raw.deviceId])
            errors.push("bad-rule:" + i);
          else if (nextRules.some(function (r) {
              return r.app === app &&
                r.direction === direction;
            }))
            errors.push("duplicate-rule:" + i);
          else nextRules.push({ app: app,
            deviceId: raw.deviceId,
            direction: direction });
        });
        var nextPrefs = {};
        if (snap.devicePrefs &&
            typeof snap.devicePrefs === "object")
          Object.keys(snap.devicePrefs)
            .forEach(function (id) {
              var p = snap.devicePrefs[id] || {};
              nextPrefs[id] = {
                alias: p.alias === null ||
                  p.alias === undefined ? null :
                  clean(p.alias, MAX_NAME),
                profile: p.profile === null ||
                  p.profile === undefined ? null :
                  clean(p.profile, 64) };
            });
        if (errors.length)
          return { ok: false, errors: errors };
        devices = nextDevices;
        defaults = nextDefaults;
        master = mv.master;
        settings = sv.settings;
        rules = nextRules;
        devicePrefs = nextPrefs;
        streams = []; // apps re-report; never restore
        test = null;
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

  return { createSound: createSound,
    KINDS: KINDS.slice(0),
    SAMPLE_RATES: SAMPLE_RATES.slice(0),
    volumeToDb: volumeToDb };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SoundAudioModel;
if (typeof globalThis !== "undefined")
  globalThis.SoundAudioModel = SoundAudioModel;
