// Input devices / keyboard layouts model (rustos
// UI R53): pure JS, ES5. Host-reported keyboards,
// mice, touchpads, touchscreens, pens and gamepads;
// a keyboard-layout catalog with an ordered active
// set and switching; keyboard/pointer/touchpad/pen/
// gamepad settings; key bindings with chord conflict
// detection; and an ephemeral recent-event view that
// resolves a pressed chord to its binding. The host
// owns drivers, the seat, keymaps and event delivery:
// this model emits input-* intents and never claims
// to read a device. Secret-shaped fields are refused
// outright (a pairing code or credential has no place
// here). Deterministic: callers pass nowMs, nothing
// reads a clock, validation never throws, caps are
// explicit. Snapshot keeps devices/layouts/settings/
// bindings/preferences; devices restore disconnected
// and recent events never restore, a bad restore
// rolls back. Undo/redo covers settings, the active
// layout set, bindings and device preferences.
var InputDevicesModel = (function () {
  var MAX_DEVICES = 64, MAX_LAYOUTS = 64;
  var MAX_ACTIVE_LAYOUTS = 8, MAX_BINDINGS = 128;
  var MAX_EVENTS = 100, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120;
  var KINDS = ["keyboard", "mouse", "touchpad",
    "touchscreen", "pen", "gamepad", "tablet",
    "other"];
  var CONNECTIONS = ["builtin", "usb", "bluetooth",
    "virtual", "other"];
  var MODIFIERS = ["ctrl", "alt", "shift", "super"];
  var NAMED_CODES = ["space", "enter", "escape",
    "tab", "backspace", "delete", "insert", "home",
    "end", "pageup", "pagedown", "left", "right",
    "up", "down", "printscreen", "pause", "menu",
    "capslock", "numlock", "scrolllock", "minus",
    "equal", "comma", "period", "slash", "backslash",
    "semicolon", "apostrophe", "bracketleft",
    "bracketright", "grave"];
  var ACTIONS = ["launcher", "window-switcher",
    "workspace-next", "workspace-previous",
    "window-close", "window-minimize",
    "window-maximize", "screenshot", "lock-screen",
    "terminal", "files", "settings", "dock-toggle",
    "layout-next", "layout-previous", "volume-up",
    "volume-down", "volume-mute", "brightness-up",
    "brightness-down", "media-play-pause",
    "media-next", "media-previous", "custom"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "token", "accesstoken", "refreshtoken",
    "sessiontoken", "apikey", "credential",
    "credentials", "pin", "otp", "totp", "seed",
    "pairingcode", "passkey", "linkkey", "salt",
    "recoverycode", "biometric", "fingerprint"];
  var DEFAULT_LAYOUTS = [
    { id: "en-US", name: "English (US)",
      language: "en", variant: "us" },
    { id: "en-GB", name: "English (UK)",
      language: "en", variant: "uk" },
    { id: "de-DE", name: "German", language: "de",
      variant: "de", deadKeys: true },
    { id: "fr-FR", name: "French", language: "fr",
      variant: "fr", deadKeys: true },
    { id: "es-ES", name: "Spanish", language: "es",
      variant: "es", deadKeys: true },
    { id: "en-DV", name: "English (Dvorak)",
      language: "en", variant: "dvorak" }];
  var DEFAULT_BINDINGS = [
    { chord: "super+space", action: "launcher" },
    { chord: "alt+tab", action: "window-switcher" },
    { chord: "super+left", action: "workspace-previous" },
    { chord: "super+right", action: "workspace-next" },
    { chord: "super+l", action: "lock-screen" },
    { chord: "super+shift+s", action: "screenshot" },
    { chord: "ctrl+alt+t", action: "terminal" },
    { chord: "super+shift+space",
      action: "layout-next" }];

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
  // Deep (bounded) secret-field scan: a secret nested
  // in capabilities/settings is still refused.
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
  // Chord: modifiers (any order, deduped, canonical
  // ctrl/alt/shift/super order) + one code: a letter,
  // digit, F1-F24, or a named code. Returns the
  // canonical string or null.
  function normalizeChord(raw) {
    if (typeof raw !== "string") return null;
    var parts = raw.toLowerCase().split("+")
      .map(function (p) {
        return p.replace(/\s+/g, "");
      }).filter(function (p) { return p; });
    if (!parts.length || parts.length > 5) return null;
    var code = parts[parts.length - 1];
    var mods = parts.slice(0, parts.length - 1);
    var alias = { control: "ctrl", meta: "super",
      win: "super", cmd: "super", option: "alt" };
    var seen = {};
    for (var i = 0; i < mods.length; i++) {
      var m = alias[mods[i]] || mods[i];
      if (!inList(MODIFIERS, m) || seen[m]) return null;
      seen[m] = true;
    }
    var codeOk = /^[a-z0-9]$/.test(code) ||
      inList(NAMED_CODES, code) ||
      (/^f([1-9]|1[0-9]|2[0-4])$/.test(code));
    if (!codeOk) return null;
    var ordered = MODIFIERS.filter(function (m) {
      return seen[m];
    });
    return ordered.concat([code]).join("+");
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return {
      keyboard: { repeatDelayMs: 400, repeatRateHz: 30,
        composeKey: "none", numLockOnBoot: true,
        capsLockAsCtrl: false },
      pointer: { accelProfile: "adaptive", speed: 0,
        scrollDirection: "traditional", scrollSpeed: 1,
        doubleClickMs: 400, primaryButton: "left",
        pointerSize: 24 },
      touchpad: { tapToClick: true,
        twoFingerScroll: true, edgeScroll: false,
        disableWhileTyping: true, palmDetection: true,
        naturalScroll: false },
      pen: { pressureCurve: "linear",
        relativeMode: false, eraserButton: "eraser" },
      gamepad: { deadzone: 0.15,
        triggerThreshold: 0.1 } };
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, prior) {
    raw = raw || {};
    var next = clone(prior);
    var groups = ["keyboard", "pointer", "touchpad",
      "pen", "gamepad"];
    for (var g = 0; g < groups.length; g++) {
      var name = groups[g], patch = raw[name];
      if (patch === undefined) continue;
      if (!patch || typeof patch !== "object")
        return { error: "bad-" + name };
      var cur = next[name];
      var keys = Object.keys(patch);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], v = patch[k];
        if (!(k in cur))
          return { error: "unknown-setting:" +
            name + "." + k };
        if (typeof cur[k] === "boolean") {
          cur[k] = !!v;
        } else if (typeof cur[k] === "number") {
          var n = num(v);
          if (n === null)
            return { error: "bad-" + name + "." + k };
          cur[k] = n;
        } else {
          var s = clean(v, 32);
          if (!s)
            return { error: "bad-" + name + "." + k };
          cur[k] = s;
        }
      }
    }
    var kb = next.keyboard, pt = next.pointer;
    if (kb.repeatDelayMs < 100 || kb.repeatDelayMs > 2000)
      return { error: "bad-repeat-delay" };
    kb.repeatDelayMs = Math.round(kb.repeatDelayMs);
    if (kb.repeatRateHz < 1 || kb.repeatRateHz > 100)
      return { error: "bad-repeat-rate" };
    kb.repeatRateHz = Math.round(kb.repeatRateHz);
    if (!inList(["none", "right-alt", "menu",
        "capslock"], kb.composeKey))
      return { error: "bad-compose-key" };
    if (!inList(["flat", "adaptive"], pt.accelProfile))
      return { error: "bad-accel-profile" };
    if (pt.speed < -1 || pt.speed > 1)
      return { error: "bad-pointer-speed" };
    pt.speed = Math.round(pt.speed * 20) / 20;
    if (!inList(["natural", "traditional"],
        pt.scrollDirection))
      return { error: "bad-scroll-direction" };
    if (pt.scrollSpeed < 0.25 || pt.scrollSpeed > 4)
      return { error: "bad-scroll-speed" };
    pt.scrollSpeed = Math.round(pt.scrollSpeed * 4) / 4;
    if (pt.doubleClickMs < 100 || pt.doubleClickMs > 1000)
      return { error: "bad-double-click" };
    pt.doubleClickMs = Math.round(pt.doubleClickMs);
    if (!inList(["left", "right"], pt.primaryButton))
      return { error: "bad-primary-button" };
    if (pt.pointerSize < 16 || pt.pointerSize > 64)
      return { error: "bad-pointer-size" };
    pt.pointerSize = Math.round(pt.pointerSize);
    if (!inList(["linear", "soft", "firm"],
        next.pen.pressureCurve))
      return { error: "bad-pressure-curve" };
    if (!inList(["eraser", "right-click", "middle-click",
        "none"], next.pen.eraserButton))
      return { error: "bad-eraser-button" };
    if (next.gamepad.deadzone < 0 ||
        next.gamepad.deadzone > 0.9)
      return { error: "bad-deadzone" };
    next.gamepad.deadzone =
      Math.round(next.gamepad.deadzone * 100) / 100;
    if (next.gamepad.triggerThreshold < 0 ||
        next.gamepad.triggerThreshold > 0.9)
      return { error: "bad-trigger-threshold" };
    next.gamepad.triggerThreshold =
      Math.round(next.gamepad.triggerThreshold * 100) /
        100;
    return { settings: next };
  }

  // createInput: creates the input model with validated state and
  // intents.
  function createInput(opts) {
    opts = opts || {};
    var devices = []; // host-reported
    var layouts = clone(DEFAULT_LAYOUTS);
    var activeLayouts = ["en-US"];
    var currentLayout = "en-US";
    var settings = defaultSettings();
    var bindings = DEFAULT_BINDINGS.map(function (b) {
      return { chord: b.chord, action: b.action,
        scope: "global", customAction: null };
    });
    var prefs = {}; // deviceId -> {alias, enabled}
    var events = []; // ephemeral, never snapshot
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            devices: devices.length,
            connected: devices.filter(function (d) {
              return d.connected;
            }).length,
            currentLayout: currentLayout });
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
    // layoutById: lays out the by id.
    function layoutById(id) {
      var found = null;
      layouts.forEach(function (l) {
        if (l.id === id) found = l;
      });
      return found;
    }
    // state: returns the current state.
    function state() {
      return { settings: clone(settings),
        activeLayouts: activeLayouts.slice(0),
        currentLayout: currentLayout,
        bindings: clone(bindings), prefs: clone(prefs) };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      settings = clone(s.settings);
      activeLayouts = s.activeLayouts.slice(0);
      currentLayout = s.currentLayout;
      bindings = clone(s.bindings);
      prefs = clone(s.prefs);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = [];
    }
    // deviceView: returns the device view.
    function deviceView(d) {
      var p = prefs[d.id] || {};
      var v = clone(d);
      v.alias = p.alias || null;
      v.displayName = p.alias || d.name;
      v.enabled = p.enabled !== false;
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
      var connection = raw.connection || "other";
      if (!inList(CONNECTIONS, connection))
        return { error: "bad-connection" };
      var battery = raw.batteryPct === undefined ||
        raw.batteryPct === null ? null :
        num(raw.batteryPct);
      if (raw.batteryPct !== undefined &&
          raw.batteryPct !== null &&
          (battery === null || battery < 0 ||
            battery > 100))
        return { error: "bad-battery" };
      var caps = raw.capabilities || {};
      // capInt: returns the cap int.
      function capInt(k, hi) {
        var v = caps[k] === undefined ? 0 : num(caps[k]);
        return (v === null || v < 0 || v > hi) ?
          null : Math.round(v);
      }
      var buttons = capInt("buttons", 64);
      var axes = capInt("axes", 32);
      var pressure = capInt("pressureLevels", 65536);
      if (buttons === null || axes === null ||
          pressure === null)
        return { error: "bad-capabilities" };
      return { device: { id: raw.id, name: name,
        kind: raw.kind, connection: connection,
        connected: !!raw.connected,
        batteryPct: battery === null ? null :
          Math.round(battery),
        vendor: clean(raw.vendor, MAX_NAME),
        capabilities: { buttons: buttons, axes: axes,
          pressureLevels: pressure,
          hasScroll: !!caps.hasScroll,
          hasTouch: !!caps.hasTouch,
          hasTilt: !!caps.hasTilt },
        layoutId: raw.layoutId === undefined ||
          raw.layoutId === null ? null :
          (validId(raw.layoutId) ? raw.layoutId : null),
        lastSeenMs: Math.round(num(raw.lastSeenMs) || 0) } };
    }
    // validateLayout: validates the layout.
    function validateLayout(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      var lang = clean(raw.language, 35);
      if (!lang ||
          !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/
            .test(lang))
        return { error: "bad-language" };
      return { layout: { id: raw.id, name: name,
        language: lang,
        variant: clean(raw.variant, 32) || "default",
        deadKeys: !!raw.deadKeys } };
    }
    // validateBinding: validates the binding.
    function validateBinding(raw) {
      raw = raw || {};
      var chord = normalizeChord(raw.chord);
      if (!chord) return { error: "bad-chord" };
      if (!inList(ACTIONS, raw.action))
        return { error: "bad-action" };
      var scope = raw.scope || "global";
      if (scope !== "global" && !validId(scope))
        return { error: "bad-scope" };
      var custom = null;
      if (raw.action === "custom") {
        custom = clean(raw.customAction, MAX_ID);
        if (!custom || !validId(custom))
          return { error: "bad-custom-action" };
      }
      return { binding: { chord: chord,
        action: raw.action, scope: scope,
        customAction: custom } };
    }
    // bindingConflict: returns the binding conflict.
    function bindingConflict(b, exceptChord) {
      var found = null;
      bindings.forEach(function (x) {
        if (x.chord === b.chord && x.scope === b.scope &&
            x.chord !== exceptChord)
          found = x;
      });
      return found;
    }

    var model = {
      // Host replaces the device list wholesale;
      // alias/enabled preferences survive re-reports.
      reportDevices: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_DEVICES)
          return { ok: false, error: "too-many-devices" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateDevice(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.device.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.device.id] = true;
          if (!v.device.lastSeenMs)
            v.device.lastSeenMs =
              Math.round(num(nowMs) || 0);
          next.push(v.device);
        }
        devices = next;
        emit("devices", null);
        return { ok: true, devices: devices.length,
          connected: devices.filter(function (d) {
            return d.connected;
          }).length };
      },
      // devices: returns the devices.
      devices: function (kind) {
        return devices.filter(function (d) {
          return !kind || d.kind === kind;
        }).map(deviceView);
      },
      // device: returns the device.
      device: function (id) {
        var d = deviceById(id);
        return d ? deviceView(d) : null;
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
        var next = clone(prefs[id] || {});
        if (patch.alias !== undefined)
          next.alias = patch.alias === null ? null :
            clean(patch.alias, MAX_NAME);
        if (patch.alias !== undefined &&
            patch.alias !== null && !next.alias)
          return { ok: false, error: "bad-alias" };
        if (patch.enabled !== undefined)
          next.enabled = !!patch.enabled;
        pushUndo();
        prefs[id] = next;
        emit("device-preference", id);
        return { ok: true, device: deviceView(d),
          intent: { type: "input-device-enabled",
            deviceId: id,
            enabled: next.enabled !== false } };
      },
      // Host replaces/merges the layout catalog. The
      // seeded catalog stands until the host reports;
      // active layouts missing from a new catalog are
      // dropped, never leaving an empty active set if
      // the catalog itself is non-empty.
      reportLayouts: function (list) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (!list.length)
          return { ok: false, error: "empty-catalog" };
        if (list.length > MAX_LAYOUTS)
          return { ok: false, error: "too-many-layouts" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateLayout(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.layout.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.layout.id] = true;
          next.push(v.layout);
        }
        layouts = next;
        activeLayouts = activeLayouts.filter(
          function (id) { return !!layoutById(id); });
        if (!activeLayouts.length)
          activeLayouts = [layouts[0].id];
        if (activeLayouts.indexOf(currentLayout) < 0)
          currentLayout = activeLayouts[0];
        emit("layouts", null);
        return { ok: true, layouts: layouts.length,
          activeLayouts: activeLayouts.slice(0),
          currentLayout: currentLayout };
      },
      // layouts: returns the layouts.
      layouts: function () { return clone(layouts); },
      // activeLayouts: returns the active layouts.
      activeLayouts: function () {
        return activeLayouts.map(function (id) {
          var l = layoutById(id);
          return { id: id, name: l ? l.name : id,
            current: id === currentLayout };
        });
      },
      // currentLayout: lays out the current.
      currentLayout: function () {
        var l = layoutById(currentLayout);
        return l ? clone(l) : null;
      },
      // addLayout: adds the layout.
      addLayout: function (id) {
        if (!layoutById(id))
          return { ok: false, error: "unknown-layout" };
        if (activeLayouts.indexOf(id) >= 0)
          return { ok: false, error: "already-active" };
        if (activeLayouts.length >= MAX_ACTIVE_LAYOUTS)
          return { ok: false,
            error: "too-many-active-layouts" };
        pushUndo();
        activeLayouts.push(id);
        emit("layout-add", id);
        return { ok: true,
          activeLayouts: activeLayouts.slice(0),
          intent: { type: "input-layouts-changed",
            activeLayouts: activeLayouts.slice(0),
            currentLayout: currentLayout } };
      },
      // removeLayout: removes the layout.
      removeLayout: function (id) {
        var at = activeLayouts.indexOf(id);
        if (at < 0)
          return { ok: false, error: "not-active" };
        if (activeLayouts.length <= 1)
          return { ok: false, error: "last-layout" };
        pushUndo();
        activeLayouts.splice(at, 1);
        if (currentLayout === id)
          currentLayout = activeLayouts[0];
        emit("layout-remove", id);
        return { ok: true,
          activeLayouts: activeLayouts.slice(0),
          currentLayout: currentLayout,
          intent: { type: "input-layouts-changed",
            activeLayouts: activeLayouts.slice(0),
            currentLayout: currentLayout } };
      },
      // moveLayout: moves the layout.
      moveLayout: function (id, toIndex) {
        var at = activeLayouts.indexOf(id);
        if (at < 0)
          return { ok: false, error: "not-active" };
        var to = num(toIndex);
        if (to === null)
          return { ok: false, error: "bad-index" };
        to = clamp(Math.round(to), 0,
          activeLayouts.length - 1);
        pushUndo();
        activeLayouts.splice(at, 1);
        activeLayouts.splice(to, 0, id);
        emit("layout-move", id);
        return { ok: true,
          activeLayouts: activeLayouts.slice(0) };
      },
      // Switch current layout: explicit id (must be
      // active), or "next"/"previous" with wrap.
      switchLayout: function (target) {
        var next = null;
        if (target === "next" || target === "previous") {
          var at = activeLayouts.indexOf(currentLayout);
          var step = target === "next" ? 1 : -1;
          next = activeLayouts[(at + step +
            activeLayouts.length) % activeLayouts.length];
        } else if (activeLayouts.indexOf(target) >= 0) {
          next = target;
        } else {
          return { ok: false,
            error: layoutById(target) ? "not-active" :
              "unknown-layout" };
        }
        if (next === currentLayout)
          return { ok: true, currentLayout: next,
            intent: null };
        pushUndo();
        currentLayout = next;
        emit("layout-switch", next);
        return { ok: true, currentLayout: next,
          intent: { type: "input-layout-switch",
            layoutId: next,
            activeLayouts: activeLayouts.slice(0) } };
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
          intent: { type: "input-settings",
            settings: clone(settings) } };
      },
      // bindings: returns the bindings.
      bindings: function (scope) {
        return bindings.filter(function (b) {
          return !scope || b.scope === scope;
        }).map(clone);
      },
      // setBinding: sets the binding.
      setBinding: function (raw) {
        var secret = secretFieldIn(raw || {});
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var v = validateBinding(raw);
        if (v.error) return { ok: false, error: v.error };
        var conflict = bindingConflict(v.binding, null);
        if (conflict && !(raw && raw.replace === true))
          return { ok: false,
            error: "chord-conflict:" + conflict.action };
        if (!conflict && bindings.length >= MAX_BINDINGS)
          return { ok: false, error: "too-many-bindings" };
        pushUndo();
        if (conflict)
          bindings = bindings.filter(function (b) {
            return !(b.chord === v.binding.chord &&
              b.scope === v.binding.scope);
          });
        bindings.push(v.binding);
        emit("binding", v.binding.chord);
        return { ok: true, binding: clone(v.binding),
          replaced: conflict ? clone(conflict) : null,
          intent: { type: "input-bindings-changed",
            bindings: clone(bindings) } };
      },
      // removeBinding: removes the binding.
      removeBinding: function (chord, scope) {
        var normalized = normalizeChord(chord);
        if (!normalized)
          return { ok: false, error: "bad-chord" };
        scope = scope || "global";
        var found = null;
        bindings.forEach(function (b) {
          if (b.chord === normalized && b.scope === scope)
            found = b;
        });
        if (!found)
          return { ok: false, error: "unknown-binding" };
        pushUndo();
        bindings = bindings.filter(function (b) {
          return b !== found;
        });
        emit("binding-remove", normalized);
        return { ok: true, removed: clone(found),
          intent: { type: "input-bindings-changed",
            bindings: clone(bindings) } };
      },
      // resetBindings: resets the bindings.
      resetBindings: function () {
        pushUndo();
        bindings = DEFAULT_BINDINGS.map(function (b) {
          return { chord: b.chord, action: b.action,
            scope: "global", customAction: null };
        });
        emit("bindings-reset", null);
        return { ok: true, bindings: clone(bindings),
          intent: { type: "input-bindings-changed",
            bindings: clone(bindings) } };
      },
      // Resolve a chord (optionally in an app scope;
      // app scope wins over global).
      resolveChord: function (chord, scope) {
        var normalized = normalizeChord(chord);
        if (!normalized) return null;
        var global = null, scoped = null;
        bindings.forEach(function (b) {
          if (b.chord !== normalized) return;
          if (b.scope === "global") global = b;
          if (scope && b.scope === scope) scoped = b;
        });
        var hit = scoped || global;
        return hit ? clone(hit) : null;
      },
      // Ephemeral host event for a test/settings pane:
      // capped, never snapshot. A pressed key event
      // resolves its chord to a binding, if any.
      reportEvent: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        if (!inList(["key", "pointer", "button",
            "axis", "touch"], raw.kind))
          return { ok: false, error: "bad-kind" };
        var deviceId = raw.deviceId === undefined ||
          raw.deviceId === null ? null : raw.deviceId;
        if (deviceId !== null && !deviceById(deviceId))
          return { ok: false, error: "unknown-device" };
        var chord = null, binding = null;
        if (raw.kind === "key") {
          // mods: returns the mods.
          var mods = (raw.modifiers instanceof Array) ?
            raw.modifiers : [];
          var code = clean(raw.code, 32);
          if (!code)
            return { ok: false, error: "bad-code" };
          chord = normalizeChord(
            mods.concat([code.toLowerCase()]).join("+"));
          if (!chord)
            return { ok: false, error: "bad-chord" };
          if (raw.pressed !== false)
            binding = model.resolveChord(chord,
              raw.scope);
        }
        var ev = { kind: raw.kind, deviceId: deviceId,
          chord: chord,
          pressed: raw.pressed !== false,
          x: num(raw.x) === null ? null :
            Math.round(raw.x),
          y: num(raw.y) === null ? null :
            Math.round(raw.y),
          value: num(raw.value) === null ? null :
            Math.round(raw.value * 1000) / 1000,
          action: binding ? binding.action : null,
          atMs: Math.round(num(nowMs) || 0) };
        events.push(ev);
        if (events.length > MAX_EVENTS)
          events = events.slice(-MAX_EVENTS);
        emit("event", deviceId);
        return { ok: true, event: clone(ev),
          binding: binding };
      },
      // recentEvents: returns the recent events.
      recentEvents: function (limit) {
        var n = num(limit) === null ? 20 :
          clamp(Math.round(limit), 1, MAX_EVENTS);
        return clone(events.slice(-n).reverse());
      },
      // health: returns a health summary of the model state.
      health: function () {
        var connected = devices.filter(function (d) {
          return d.connected;
        });
        var hasKeyboard = connected.some(function (d) {
          return d.kind === "keyboard" &&
            (prefs[d.id] || {}).enabled !== false;
        });
        var hasPointer = connected.some(function (d) {
          return inList(["mouse", "touchpad",
            "touchscreen", "pen"], d.kind) &&
            (prefs[d.id] || {}).enabled !== false;
        });
        var low = connected.filter(function (d) {
          return d.batteryPct !== null &&
            d.batteryPct <= 20;
        }).map(function (d) { return d.id; });
        var score = 100 - (hasKeyboard ? 0 : 25) -
          (hasPointer ? 0 : 25) -
          Math.min(20, low.length * 10);
        return { score: clamp(Math.round(score), 0, 100),
          devices: devices.length,
          connected: connected.length,
          hasKeyboard: hasKeyboard,
          hasPointer: hasPointer,
          lowBattery: low,
          currentLayout: currentLayout,
          activeLayouts: activeLayouts.length,
          bindings: bindings.length };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { health: model.health(),
          settings: clone(settings) };
      },
      // view: builds the read-only view of the current state.
      // UI: input devices surface descriptor/view.
      view: function () {
        return { devices: model.devices(),
          layouts: clone(layouts),
          activeLayouts: model.activeLayouts(),
          currentLayout: currentLayout,
          settings: clone(settings),
          bindings: clone(bindings),
          recentEvents: model.recentEvents(20),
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
        return { ok: true, settings: clone(settings),
          currentLayout: currentLayout };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, settings: clone(settings),
          currentLayout: currentLayout };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { devices: clone(devices),
          layouts: clone(layouts),
          activeLayouts: activeLayouts.slice(0),
          currentLayout: currentLayout,
          settings: clone(settings),
          bindings: clone(bindings),
          prefs: clone(prefs) };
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
          // Devices restore disconnected: the host
          // re-reports what is actually attached.
          v.device.connected = false;
          nextDevices.push(v.device);
        });
        var nextLayouts = [], seenLayout = {};
        var rawLayouts = snap.layouts;
        if (!(rawLayouts instanceof Array) ||
            !rawLayouts.length ||
            rawLayouts.length > MAX_LAYOUTS)
          errors.push("bad-layouts");
        else rawLayouts.forEach(function (raw, i) {
          var v = validateLayout(raw);
          if (v.error || seenLayout[raw && raw.id]) {
            errors.push((v.error || "duplicate-id") +
              ":" + i);
            return;
          }
          seenLayout[v.layout.id] = true;
          nextLayouts.push(v.layout);
        });
        var nextActive = [];
        var rawActive = snap.activeLayouts || [];
        if (!(rawActive instanceof Array) ||
            !rawActive.length ||
            rawActive.length > MAX_ACTIVE_LAYOUTS)
          errors.push("bad-active-layouts");
        else rawActive.forEach(function (id) {
          if (!seenLayout[id] ||
              nextActive.indexOf(id) >= 0)
            errors.push("bad-active-layout:" + id);
          else nextActive.push(id);
        });
        var nextCurrent = snap.currentLayout;
        if (nextActive.indexOf(nextCurrent) < 0)
          errors.push("bad-current-layout");
        var sv = validateSettings(snap.settings || {},
          defaultSettings());
        if (sv.error) errors.push(sv.error);
        var nextBindings = [];
        var rawBindings = snap.bindings || [];
        if (!(rawBindings instanceof Array) ||
            rawBindings.length > MAX_BINDINGS)
          errors.push("bad-bindings");
        else rawBindings.forEach(function (raw, i) {
          var v = validateBinding(raw);
          if (v.error) {
            errors.push(v.error + ":" + i);
            return;
          }
          var dup = nextBindings.some(function (b) {
            return b.chord === v.binding.chord &&
              b.scope === v.binding.scope;
          });
          if (dup) errors.push("chord-conflict:" + i);
          else nextBindings.push(v.binding);
        });
        var nextPrefs = {};
        if (snap.prefs && typeof snap.prefs === "object")
          Object.keys(snap.prefs).forEach(function (id) {
            var p = snap.prefs[id] || {};
            nextPrefs[id] = {
              alias: p.alias === null ||
                p.alias === undefined ? null :
                clean(p.alias, MAX_NAME),
              enabled: p.enabled !== false };
          });
        if (errors.length)
          return { ok: false, errors: errors };
        devices = nextDevices;
        layouts = nextLayouts;
        activeLayouts = nextActive;
        currentLayout = nextCurrent;
        settings = sv.settings;
        bindings = nextBindings;
        prefs = nextPrefs;
        events = []; // never restore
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

  return { createInput: createInput,
    KINDS: KINDS.slice(0), ACTIONS: ACTIONS.slice(0),
    normalizeChord: normalizeChord };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = InputDevicesModel;
if (typeof globalThis !== "undefined")
  globalThis.InputDevicesModel = InputDevicesModel;
