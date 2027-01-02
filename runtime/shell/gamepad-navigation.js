// Gamepad navigation model (tok-ui 0.99.23):
// pure JS, ES5, require()s nothing. Input-devices
// (R53) lists gamepads and games-library launches
// games, but driving the shell itself from a pad --
// d-pad / stick focus movement over a target grid,
// activate/back, shoulder paging, held-direction
// repeat, deadzone -- had no model. The host polls
// pads and feeds plain snapshots ({padId, buttons,
// axes, nowMs}, standard mapping); this model does
// edge detection and repeat on the caller clock
// and returns gamepad-* intents. It reads no
// device and rumbles nothing: rumble is an intent
// the host may honour. Disconnect clears held
// state so no direction sticks. Settings, button
// mapping and pad preferences snapshot; pads
// restore disconnected, held state never does.
var GamepadNavigation = (function () {
  var MAX_PADS = 8;
  var MAX_BUTTONS = 32;
  var MAX_AXES = 8;
  var MAX_TARGETS = 512;
  // Standard mapping (W3C gamepad): index -> name.
  var BUTTON_NAMES = ["a", "b", "x", "y", "lb",
    "rb", "lt", "rt", "back", "start", "ls", "rs",
    "dpad-up", "dpad-down", "dpad-left",
    "dpad-right", "home"];
  var ACTIONS = ["activate", "back", "context",
    "search", "tab-previous", "tab-next",
    "page-up", "page-down", "menu", "home",
    "none"];
  var DEFAULT_MAP = {
    a: "activate", b: "back", x: "context",
    y: "search", lb: "tab-previous",
    rb: "tab-next", lt: "page-up", rt: "page-down",
    back: "back", start: "menu", home: "home"
  };
  var DIRECTIONS = ["up", "down", "left", "right"];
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
    return Math.max(lo, Math.min(hi, v));
  }
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = { enabled: true, deadzone: 0.25,
      triggerThreshold: 0.5, repeatDelayMs: 400,
      repeatMs: 120, wrap: true, columns: 1 };
    if (base) Object.keys(out).forEach(function (k) {
      out[k] = base[k];
    });
    if (raw === undefined)
      return { settings: out, errors: [] };
    if (!isObj(raw) || hasSecret(raw, 0))
      return { settings: null,
        errors: ["bad-settings"] };
    var errors = [];
    var ranges = { deadzone: [0, 0.9],
      triggerThreshold: [0.05, 1],
      repeatDelayMs: [0, 5000], repeatMs: [30, 2000],
      columns: [1, 64] };
    Object.keys(raw).forEach(function (k) {
      if (k === "enabled" || k === "wrap") {
        if (typeof raw[k] === "boolean")
          out[k] = raw[k];
        else errors.push("bad-" + k);
        return;
      }
      if (!ranges[k]) {
        errors.push("unknown-setting:" + k);
        return;
      }
      var v = num(raw[k]);
      if (v === null || v < ranges[k][0] ||
          v > ranges[k][1])
        errors.push("out-of-range:" + k);
      else out[k] = k === "columns"
        ? Math.floor(v) : v;
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createGamepadNav: creates the gamepad nav model with validated state
  // and intents.
  function createGamepadNav(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings ||
      validateSettings(undefined, null).settings;
    var mapping = {};
    Object.keys(DEFAULT_MAP).forEach(function (k) {
      mapping[k] = DEFAULT_MAP[k];
    });
    var pads = Object.create(null);
    var order = [];
    var targets = [];   // {id, disabled}
    var focusIndex = -1;
    var counts = { navigations: 0, activations: 0,
      backs: 0, actions: 0, repeats: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // clonePad: returns the clone pad.
    function clonePad(p) {
      return { id: p.id, name: p.name,
        buttons: p.buttons, axes: p.axes,
        connected: p.connected };
    }

    // registerPad: registers the pad.
    function registerPad(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-pad" };
      var id = text(raw.id, 96);
      if (!id) return { ok: false, error: "bad-pad" };
      if (pads[id])
        return { ok: false, error: "duplicate-id",
          id: id };
      if (order.length >= MAX_PADS)
        return { ok: false, error: "too-many-pads",
          cap: MAX_PADS };
      pads[id] = { id: id,
        name: text(raw.name, 96) || id,
        buttons: clamp(Math.floor(
          num(raw.buttons) || BUTTON_NAMES.length),
          0, MAX_BUTTONS),
        axes: clamp(Math.floor(num(raw.axes) || 4),
          0, MAX_AXES),
        connected: raw.connected !== false,
        held: Object.create(null),   // name -> sinceMs
        heldDirection: null,         // {dir, sinceMs,
                                     //  nextRepeatMs}
        stickDirection: null };
      order.push(id);
      emit({ event: "pad-registered", id: id });
      return { ok: true, pad: clonePad(pads[id]) };
    }
    // disconnectPad: disconnects the pad.
    function disconnectPad(id) {
      var p = pads[id];
      if (!p)
        return { ok: false, error: "unknown-pad" };
      p.connected = false;
      // No stuck direction survives a disconnect.
      p.held = Object.create(null);
      p.heldDirection = null;
      p.stickDirection = null;
      emit({ event: "pad-disconnected", id: id });
      return { ok: true, id: id };
    }
    // setMapping: sets the mapping.
    function setMapping(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-mapping" };
      var errors = [], next = {};
      Object.keys(mapping).forEach(function (k) {
        next[k] = mapping[k];
      });
      Object.keys(raw).forEach(function (k) {
        if (BUTTON_NAMES.indexOf(k) < 0 ||
            k.indexOf("dpad-") === 0)
          errors.push("unmappable-button:" + k);
        else if (ACTIONS.indexOf(raw[k]) < 0)
          errors.push("bad-action:" + k);
        else next[k] = raw[k];
      });
      if (errors.length)
        return { ok: false, errors: errors };
      mapping = next;
      return { ok: true, mapping: view().mapping };
    }
    // setSettings: applies validated settings.
    function setSettings(raw) {
      var v = validateSettings(raw, settings);
      if (!v.settings)
        return { ok: false, errors: v.errors };
      settings = v.settings;
      return { ok: true, settings: view().settings };
    }

    // Focus targets: plain ids in grid order
    // (settings.columns wide), disabled skipped.
    function setTargets(raw) {
      var list = Array.isArray(raw) ? raw : [];
      var seen = Object.create(null), next = [];
      var dropped = 0;
      list.slice(0, MAX_TARGETS).forEach(function (t) {
        var id = isObj(t) ? text(t.id, 96)
          : text(t, 96);
        if (!id || seen[id]) { dropped++; return; }
        seen[id] = true;
        next.push({ id: id,
          disabled: !!(isObj(t) && t.disabled) });
      });
      var focusedId = focusIndex >= 0 &&
        targets[focusIndex]
        ? targets[focusIndex].id : null;
      targets = next;
      focusIndex = -1;
      targets.forEach(function (t, i) {
        if (t.id === focusedId && !t.disabled)
          focusIndex = i;
      });
      if (focusIndex < 0)
        targets.forEach(function (t, i) {
          if (focusIndex < 0 && !t.disabled)
            focusIndex = i;
        });
      return { ok: true, targets: targets.length,
        dropped: dropped,
        focusId: focusIndex >= 0
          ? targets[focusIndex].id : null };
    }
    // moveFocus: moves the focus.
    function moveFocus(direction) {
      if (!targets.length || focusIndex < 0)
        return null;
      var cols = settings.columns;
      var step = direction === "left" ? -1
        : direction === "right" ? 1
        : direction === "up" ? -cols : cols;
      var at = focusIndex;
      // Walk past disabled cells; bounded by the
      // target count so an all-disabled grid ends.
      for (var i = 0; i < targets.length; i++) {
        at += step;
        if (settings.wrap)
          at = ((at % targets.length) +
            targets.length) % targets.length;
        else if (at < 0 || at >= targets.length)
          return null;
        if (!targets[at].disabled) {
          focusIndex = at;
          return targets[at].id;
        }
        if (!settings.wrap &&
            (at <= 0 || at >= targets.length - 1))
          return null;
      }
      return null;
    }

    // navigateIntent: navigates to the intent.
    function navigateIntent(padId, direction, source,
        nowMs, repeated) {
      var focusId = moveFocus(direction);
      counts.navigations++;
      if (repeated) counts.repeats++;
      return { type: "gamepad-navigate",
        padId: padId, direction: direction,
        source: source, repeated: !!repeated,
        focusId: focusId, atMs: nowMs };
    }
    // actionIntent: returns the action intent.
    function actionIntent(padId, button, nowMs) {
      var action = mapping[button] || "none";
      if (action === "none") return null;
      var focusId = focusIndex >= 0 &&
        targets[focusIndex]
        ? targets[focusIndex].id : null;
      if (action === "activate") {
        counts.activations++;
        return { type: "gamepad-activate",
          padId: padId, button: button,
          focusId: focusId, atMs: nowMs };
      }
      if (action === "back") {
        counts.backs++;
        return { type: "gamepad-back", padId: padId,
          button: button, focusId: focusId,
          atMs: nowMs };
      }
      counts.actions++;
      return { type: "gamepad-action", padId: padId,
        button: button, action: action,
        focusId: focusId, atMs: nowMs };
    }
    // stickDirection: returns the stick direction.
    function stickDirection(axes) {
      var x = clamp(num(axes[0]) || 0, -1, 1);
      var y = clamp(num(axes[1]) || 0, -1, 1);
      var mag = Math.sqrt(x * x + y * y);
      if (mag < settings.deadzone) return null;
      return Math.abs(x) >= Math.abs(y)
        ? (x >= 0 ? "right" : "left")
        : (y >= 0 ? "down" : "up");
    }

    // One host poll. Buttons may be booleans or
    // {pressed, value}; analog triggers count as
    // pressed past the stated threshold.
    function feed(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-event",
          intents: [] };
      var pad = pads[text(raw.padId, 96)];
      if (!pad)
        return { ok: false, error: "unknown-pad",
          intents: [] };
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (!settings.enabled || !pad.connected)
        return { ok: true, ignored: settings.enabled
          ? "disconnected" : "disabled", intents: [] };
      var buttons = Array.isArray(raw.buttons)
        ? raw.buttons.slice(0, MAX_BUTTONS) : [];
      var axes = Array.isArray(raw.axes)
        ? raw.axes.slice(0, MAX_AXES) : [];
      var intents = [];
      var direction = null, dirSource = null;

      BUTTON_NAMES.forEach(function (name, i) {
        var b = buttons[i];
        var value = isObj(b) ? num(b.value) : null;
        var pressed = b === true ||
          (isObj(b) && (!!b.pressed ||
            (value !== null &&
              value >= settings.triggerThreshold)));
        var was = !!pad.held[name];
        if (pressed && !was) {
          pad.held[name] = nowMs;
          if (name.indexOf("dpad-") === 0) {
            direction = name.slice(5);
            dirSource = "dpad";
          } else {
            var intent = actionIntent(pad.id, name,
              nowMs);
            if (intent) intents.push(intent);
          }
        } else if (!pressed && was) {
          delete pad.held[name];
        }
      });
      // Held d-pad still counts as the direction
      // even on polls with no fresh edge.
      if (!direction)
        DIRECTIONS.forEach(function (d) {
          if (!direction && pad.held["dpad-" + d]) {
            direction = d;
            dirSource = "dpad";
          }
        });
      var stick = stickDirection(axes);
      if (!direction && stick) {
        direction = stick;
        dirSource = "stick";
      }
      pad.stickDirection = stick;

      if (direction) {
        if (!pad.heldDirection ||
            pad.heldDirection.dir !== direction) {
          pad.heldDirection = { dir: direction,
            source: dirSource, sinceMs: nowMs,
            nextRepeatMs: nowMs +
              settings.repeatDelayMs };
          intents.push(navigateIntent(pad.id,
            direction, dirSource, nowMs, false));
        } else if (nowMs >=
            pad.heldDirection.nextRepeatMs) {
          pad.heldDirection.nextRepeatMs =
            nowMs + settings.repeatMs;
          intents.push(navigateIntent(pad.id,
            direction, pad.heldDirection.source,
            nowMs, true));
        }
      } else pad.heldDirection = null;

      intents.forEach(function (intent) {
        emit({ event: "pad-intent",
          action: intent.action || intent.direction ||
            intent.button || null });
      });
      return { ok: true, intents: intents,
        focusId: focusIndex >= 0 && targets[focusIndex]
          ? targets[focusIndex].id : null };
    }

    // Rumble is a request, capped so a stuck host
    // loop cannot buzz forever.
    function rumble(raw) {
      raw = isObj(raw) ? raw : {};
      var pad = pads[text(raw.padId, 96)];
      if (!pad || !pad.connected)
        return { ok: false, error: "unknown-pad" };
      var durationMs = num(raw.durationMs);
      var intensity = num(raw.intensity);
      if (durationMs === null || intensity === null)
        return { ok: false, error: "bad-rumble" };
      return { ok: true, intent: {
        type: "gamepad-rumble", padId: pad.id,
        durationMs: clamp(Math.floor(durationMs),
          0, 2000),
        intensity: clamp(intensity, 0, 1) } };
    }

    // view: builds the read-only view of the current state.
    // UI: gamepad navigation surface descriptor/view.
    function view() {
      var s = {}, m = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      Object.keys(mapping).forEach(function (k) {
        m[k] = mapping[k];
      });
      return { settings: s, mapping: m,
        pads: order.map(function (id) {
          return clonePad(pads[id]);
        }),
        targets: targets.map(function (t) {
          return { id: t.id, disabled: t.disabled };
        }),
        focusId: focusIndex >= 0 && targets[focusIndex]
          ? targets[focusIndex].id : null,
        counts: { navigations: counts.navigations,
          activations: counts.activations,
          backs: counts.backs, actions: counts.actions,
          repeats: counts.repeats } };
    }

    return {
      registerPad: registerPad,
      disconnectPad: disconnectPad,
      setMapping: setMapping,
      setSettings: setSettings,
      setTargets: setTargets,
      feed: feed,
      rumble: rumble,
      // focus: focuses.
      focus: function (id) {
        var found = -1;
        targets.forEach(function (t, i) {
          if (t.id === id && !t.disabled) found = i;
        });
        if (found < 0)
          return { ok: false, error: "unknown-target" };
        focusIndex = found;
        return { ok: true, focusId: id };
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: gamepad navigation surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: order.length
            ? order.length + " gamepad(s), focus " +
              (view().focusId || "none")
            : "No gamepad",
          dim: !order.length }];
        order.forEach(function (id) {
          var p = pads[id];
          kids.push({ kind: "button",
            id: "pad:" + id, label: p.name,
            icon: "star", ghost: true,
            disabled: !p.connected,
            tooltip: "D-pad/stick navigate, A " +
              mapping.a + ", B " + mapping.b });
        });
        targets.slice(0, 12).forEach(function (t) {
          kids.push({ kind: "button",
            id: "pad-target:" + t.id, label: t.id,
            icon: "arrow",
            primary: view().focusId === t.id,
            ghost: view().focusId !== t.id,
            disabled: t.disabled });
        });
        return { kind: "panel",
          id: "gamepad-navigation",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var v = view();
        return { version: 1, settings: v.settings,
          mapping: v.mapping,
          pads: v.pads, counts: v.counts };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var v = validateSettings(snap.settings, null);
        if (!v.settings)
          return { ok: false, errors: v.errors };
        settings = v.settings;
        if (isObj(snap.mapping)) {
          mapping = {};
          Object.keys(DEFAULT_MAP).forEach(
            function (k) { mapping[k] = DEFAULT_MAP[k]; });
          setMapping(snap.mapping);
        }
        pads = Object.create(null);
        order = [];
        var dropped = 0;
        (Array.isArray(snap.pads) ? snap.pads : [])
          .slice(0, MAX_PADS).forEach(function (raw) {
            var copy = isObj(raw) ? {
              id: raw.id, name: raw.name,
              buttons: raw.buttons, axes: raw.axes,
              connected: false } : raw;
            if (!registerPad(copy).ok) dropped++;
          });
        if (isObj(snap.counts))
          Object.keys(counts).forEach(function (k) {
            var n = num(snap.counts[k]);
            counts[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        // Targets are the live screen, not state.
        targets = [];
        focusIndex = -1;
        return { ok: true, dropped: dropped,
          pads: order.length };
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

  return { createGamepadNav: createGamepadNav,
    BUTTON_NAMES: BUTTON_NAMES.slice(),
    ACTIONS: ACTIONS.slice(),
    MAX_PADS: MAX_PADS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GamepadNavigation;
if (typeof globalThis !== "undefined")
  globalThis.GamepadNavigation = GamepadNavigation;
