// Display / monitors model (rustos UI R50): pure
// JS, ES5. The host owns modesetting, EDID and every
// scanout: this model owns host-reported outputs
// (connector, modes, current mode, position, scale,
// rotation, primary, HDR/VRR flags, physical size),
// layout validation (logical rects after scale +
// rotation, overlap detection, exactly-one-primary,
// never disable the last enabled output), staged
// layout edits with a keep-changes confirmation
// window (apply intent, host reports applied, user
// confirms before the deadline or tick reverts to
// the previous layout), mirror/extend arrangement
// helpers, and per-output brightness/night-light
// settings as intents. No modeset, colour or GPU
// claim: Bright & Cool paint and hardware accel stay
// host concerns. Deterministic: callers pass nowMs,
// nothing reads a clock, validation never throws,
// caps explicit. Snapshot keeps outputs/settings;
// a pending apply never restores, a bad restore
// rolls back. Undo/redo covers staged layout and
// brightness/night-light settings.
var DisplayMonitorsModel = (function () {
  var MAX_OUTPUTS = 16, MAX_MODES = 64;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var CONNECTORS = ["edp", "hdmi", "dp", "usb-c",
    "dvi", "vga", "virtual", "other"];
  var ROTATIONS = [0, 90, 180, 270];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "privatekey", "key",
    "token", "apikey", "credential", "credentials",
    "pin", "otp", "totp", "seed"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) { return list.indexOf(v) >= 0; }
  // clone: deep-clones a plain data value.
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  // fieldKey: returns the normalised key used to spot secret fields.
  function fieldKey(k) {
    return String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  // secretFieldIn: reports whether an object carries a secret-named
  // field.
  function secretFieldIn(raw) {
    if (!raw || typeof raw !== "object") return null;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++)
      if (SECRET_FIELDS.indexOf(fieldKey(keys[i])) >= 0 &&
          raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null)
        return keys[i];
    return null;
  }
  // Scale snapped to quarter steps, 0.5..3.
  function snapScale(v) {
    var n = num(v);
    if (n === null) return null;
    return clamp(Math.round(n * 4) / 4, 0.5, 3);
  }
  // validateMode: validates the mode.
  function validateMode(raw) {
    if (!raw || typeof raw !== "object") return null;
    var w = num(raw.width), h = num(raw.height);
    var hz = num(raw.refreshHz);
    if (w === null || h === null ||
        w < 320 || w > 16384 || h < 200 || h > 16384)
      return null;
    if (hz !== null && (hz < 24 || hz > 480))
      return null;
    return { width: Math.round(w),
      height: Math.round(h),
      refreshHz: hz === null ? 60 :
        Math.round(hz * 100) / 100,
      interlaced: !!raw.interlaced };
  }
  // modeKey: returns the mode key.
  function modeKey(m) {
    return m.width + "x" + m.height + "@" +
      m.refreshHz + (m.interlaced ? "i" : "");
  }

  // createDisplay: creates the display model with validated state and
  // intents.
  function createDisplay(opts) {
    opts = opts || {};
    var confirmTimeoutMs = clamp(Math.round(
      num(opts.confirmTimeoutMs) === null ? 15000 :
        opts.confirmTimeoutMs), 5000, 60000);
    var outputs = []; // applied layout (host truth)
    var staged = null; // edited copy awaiting apply
    var pendingApply = null;
    // {deadlineMs, previous, layout}
    var settings = { nightLight: false,
      nightLightTempK: 3400, nightLightStrength: 50 };
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            outputs: outputs.length,
            enabled: outputs.filter(function (o) {
              return o.enabled && o.connected;
            }).length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // state: returns the current state.
    function state() {
      return { staged: staged ? clone(staged) : null,
        settings: clone(settings),
        brightness: outputs.map(function (o) {
          return { id: o.id,
            brightnessPct: o.brightnessPct };
        }) };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      staged = s.staged ? clone(s.staged) : null;
      settings = clone(s.settings);
      s.brightness.forEach(function (b) {
        var o = outputById(outputs, b.id);
        if (o) o.brightnessPct = b.brightnessPct;
      });
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // outputById: returns the output by id.
    function outputById(list, id) {
      for (var i = 0; i < list.length; i++)
        if (list[i].id === id) return list[i];
      return null;
    }
    // validateOutput: validates the output.
    function validateOutput(raw, prior) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var id = clean(raw.id, MAX_ID);
      if (!id) return { error: "bad-id" };
      var connector = raw.connector ||
        (prior && prior.connector) || "other";
      if (!inList(CONNECTORS, connector))
        return { error: "bad-connector" };
      var modes = [];
      if (raw.modes !== undefined) {
        if (!(raw.modes instanceof Array) ||
            raw.modes.length > MAX_MODES)
          return { error: "bad-modes" };
        var seenModes = {};
        for (var i = 0; i < raw.modes.length; i++) {
          var m = validateMode(raw.modes[i]);
          if (!m) return { error: "bad-modes" };
          if (!seenModes[modeKey(m)]) {
            seenModes[modeKey(m)] = true;
            modes.push(m);
          }
        }
      } else if (prior) modes = clone(prior.modes);
      var current = null;
      if (raw.currentMode !== undefined &&
          raw.currentMode !== null) {
        current = validateMode(raw.currentMode);
        if (!current) return { error: "bad-mode" };
        if (modes.length &&
            !modes.some(function (m) {
              return modeKey(m) === modeKey(current);
            }))
          return { error: "mode-not-supported" };
      } else if (prior) current = clone(prior.currentMode);
      else if (modes.length) current = clone(modes[0]);
      var rotation = num(raw.rotation);
      if (rotation === null)
        rotation = prior ? prior.rotation : 0;
      if (!inList(ROTATIONS, Math.round(rotation)))
        return { error: "bad-rotation" };
      var scale = raw.scale === undefined ?
        (prior ? prior.scale : 1) : snapScale(raw.scale);
      if (scale === null) return { error: "bad-scale" };
      var x = num(raw.x), y = num(raw.y);
      if ((x !== null && Math.abs(x) > 32768) ||
          (y !== null && Math.abs(y) > 32768))
        return { error: "bad-position" };
      var brightness = num(raw.brightnessPct);
      if (brightness !== null &&
          (brightness < 0 || brightness > 100))
        return { error: "bad-brightness" };
      var physW = num(raw.physicalWidthMm);
      var physH = num(raw.physicalHeightMm);
      if ((physW !== null && (physW <= 0 ||
            physW > 3000)) ||
          (physH !== null && (physH <= 0 ||
            physH > 3000)))
        return { error: "bad-physical-size" };
      return { output: { id: id,
        name: clean(raw.name, MAX_NAME) ||
          (prior && prior.name) || id,
        connector: connector,
        connected: raw.connected !== false,
        enabled: raw.enabled === undefined ?
          (prior ? prior.enabled : true) :
          !!raw.enabled,
        primary: raw.primary === undefined ?
          (prior ? prior.primary : false) :
          !!raw.primary,
        modes: modes, currentMode: current,
        x: Math.round(x === null ?
          (prior ? prior.x : 0) : x),
        y: Math.round(y === null ?
          (prior ? prior.y : 0) : y),
        scale: scale, rotation: Math.round(rotation),
        hdr: raw.hdr === undefined ?
          (prior ? prior.hdr : false) : !!raw.hdr,
        hdrCapable: raw.hdrCapable === undefined ?
          (prior ? prior.hdrCapable : false) :
          !!raw.hdrCapable,
        vrr: raw.vrr === undefined ?
          (prior ? prior.vrr : false) : !!raw.vrr,
        vrrCapable: raw.vrrCapable === undefined ?
          (prior ? prior.vrrCapable : false) :
          !!raw.vrrCapable,
        brightnessPct: brightness === null ?
          (prior ? prior.brightnessPct : 100) :
          Math.round(brightness),
        physicalWidthMm: physW === null ?
          (prior ? prior.physicalWidthMm : null) :
          Math.round(physW),
        physicalHeightMm: physH === null ?
          (prior ? prior.physicalHeightMm : null) :
          Math.round(physH),
        colorProfile: clean(raw.colorProfile, 120) ||
          (prior && prior.colorProfile) || null } };
    }
    // Logical rect: rotation swaps axes, scale divides.
    function logicalRect(o) {
      if (!o.currentMode) return null;
      var w = o.currentMode.width;
      var h = o.currentMode.height;
      if (o.rotation === 90 || o.rotation === 270) {
        var t = w; w = h; h = t;
      }
      return { x: o.x, y: o.y,
        width: Math.round(w / o.scale),
        height: Math.round(h / o.scale) };
    }
    // rectsOverlap: returns the rects overlap.
    function rectsOverlap(a, b) {
      return a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height;
    }
    // sameRect: returns the same rect.
    function sameRect(a, b) {
      return a.x === b.x && a.y === b.y &&
        a.width === b.width && a.height === b.height;
    }
    // Layout problems: [] means applyable. Mirrored
    // outputs share an identical rect on purpose and
    // are not an overlap error.
    function layoutProblems(list) {
      var problems = [];
      var active = list.filter(function (o) {
        return o.connected && o.enabled;
      });
      if (list.some(function (o) { return o.connected; }) &&
          !active.length)
        problems.push("no-enabled-output");
      var primaries = active.filter(function (o) {
        return o.primary;
      });
      if (active.length && primaries.length !== 1)
        problems.push(primaries.length ?
          "multiple-primary" : "no-primary");
      active.forEach(function (o) {
        if (!o.currentMode)
          problems.push("no-mode:" + o.id);
        if (o.hdr && !o.hdrCapable)
          problems.push("hdr-not-capable:" + o.id);
        if (o.vrr && !o.vrrCapable)
          problems.push("vrr-not-capable:" + o.id);
      });
      for (var i = 0; i < active.length; i++)
        for (var j = i + 1; j < active.length; j++) {
          var ra = logicalRect(active[i]);
          var rb = logicalRect(active[j]);
          if (ra && rb && rectsOverlap(ra, rb) &&
              !sameRect(ra, rb))
            problems.push("overlap:" + active[i].id +
              ":" + active[j].id);
        }
      return problems;
    }
    // outputView: returns the output view.
    function outputView(o) {
      var v = clone(o);
      v.logical = logicalRect(o);
      v.dpi = (o.currentMode && o.physicalWidthMm) ?
        Math.round(o.currentMode.width /
          (o.physicalWidthMm / 25.4)) : null;
      v.mirroredWith = outputs.filter(function (p) {
        return p.id !== o.id && p.connected &&
          p.enabled && o.connected && o.enabled &&
          logicalRect(p) && logicalRect(o) &&
          sameRect(logicalRect(p), logicalRect(o));
      }).map(function (p) { return p.id; });
      return v;
    }
    // expirePending: returns the expire pending.
    function expirePending(nowMs) {
      if (pendingApply && num(nowMs) !== null &&
          nowMs >= pendingApply.deadlineMs) {
        var previous = pendingApply.previous;
        pendingApply = null;
        outputs = previous;
        staged = null;
        emit("apply-reverted", null);
        return { reverted: true, intent: {
          type: "display-apply",
          layout: clone(previous),
          reason: "confirm-timeout" } };
      }
      return null;
    }

    var model = {
      // Host report replaces the applied layout;
      // brightness survives re-reports.
      reportOutputs: function (rawList, nowMs) {
        if (!(rawList instanceof Array) ||
            rawList.length > MAX_OUTPUTS)
          return { ok: false, error: "bad-outputs" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var id = rawList[i] &&
            clean(rawList[i].id, MAX_ID);
          var v = validateOutput(rawList[i],
            id ? outputById(outputs, id) : null);
          if (v.error)
            return { ok: false, error: v.error,
              index: i };
          if (seen[v.output.id])
            return { ok: false, error: "duplicate-id",
              index: i };
          seen[v.output.id] = true;
          next.push(v.output);
        }
        outputs = next;
        emit("outputs", null);
        return { ok: true,
          outputs: model.outputs(),
          problems: layoutProblems(outputs) };
      },
      // outputs: returns the outputs.
      outputs: function () {
        return outputs.map(outputView);
      },
      // output: returns the output.
      output: function (id) {
        var o = outputById(outputs,
          clean(id, MAX_ID) || "");
        return o ? outputView(o) : null;
      },
      // primary: returns the primary.
      primary: function () {
        var p = outputs.filter(function (o) {
          return o.connected && o.enabled && o.primary;
        })[0];
        return p ? outputView(p) : null;
      },
      // Bounding box of enabled logical rects.
      desktopSize: function (list) {
        // active: returns the active entry.
        var active = (list || outputs).filter(
          function (o) {
            return o.connected && o.enabled &&
              logicalRect(o);
          });
        if (!active.length) return null;
        var minX = Infinity, minY = Infinity;
        var maxX = -Infinity, maxY = -Infinity;
        active.forEach(function (o) {
          var r = logicalRect(o);
          minX = Math.min(minX, r.x);
          minY = Math.min(minY, r.y);
          maxX = Math.max(maxX, r.x + r.width);
          maxY = Math.max(maxY, r.y + r.height);
        });
        return { x: minX, y: minY,
          width: maxX - minX, height: maxY - minY };
      },
      // problems: returns the problems.
      problems: function () {
        return layoutProblems(staged || outputs);
      },
      // --- staged editing ---
      beginStaging: function () {
        if (pendingApply)
          return { ok: false, error: "apply-pending" };
        if (!staged) staged = clone(outputs);
        return { ok: true,
          staged: staged.map(outputView),
          problems: layoutProblems(staged) };
      },
      // stagedOutputs: returns the staged outputs.
      stagedOutputs: function () {
        return staged ? staged.map(outputView) : null;
      },
      // stagePatch: stages the patch.
      stagePatch: function (id, patch) {
        if (!staged) model.beginStaging();
        if (!staged)
          return { ok: false, error: "apply-pending" };
        var o = outputById(staged,
          clean(id, MAX_ID) || "");
        if (!o) return { ok: false,
          error: "unknown-output" };
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var merged = clone(o);
        Object.keys(patch).forEach(function (k) {
          merged[k] = patch[k];
        });
        merged.id = o.id;
        var v = validateOutput(merged, o);
        if (v.error)
          return { ok: false, error: v.error };
        // Never disable the last enabled output.
        var next = staged.map(function (p) {
          return p.id === o.id ? v.output : p;
        });
        var active = next.filter(function (p) {
          return p.connected && p.enabled;
        });
        if (!active.length && next.some(function (p) {
            return p.connected;
          }))
          return { ok: false,
            error: "last-enabled-output" };
        pushUndo();
        // Setting primary moves it, never duplicates.
        if (patch.primary === true)
          next.forEach(function (p) {
            if (p.id !== o.id) p.primary = false;
          });
        staged = next;
        emit("stage", o.id);
        return { ok: true, output: outputView(v.output),
          problems: layoutProblems(staged) };
      },
      // Row arrangement: enabled outputs left to right
      // in current x order, tops aligned, no gaps.
      stageAutoArrange: function () {
        if (!staged) model.beginStaging();
        if (!staged)
          return { ok: false, error: "apply-pending" };
        pushUndo();
        var active = staged.filter(function (o) {
          return o.connected && o.enabled &&
            logicalRect(o);
        }).sort(function (a, b) {
          return a.x - b.x || (a.id < b.id ? -1 : 1);
        });
        var x = 0;
        active.forEach(function (o) {
          o.x = x; o.y = 0;
          x += logicalRect(o).width;
        });
        emit("stage-arrange", null);
        return { ok: true,
          staged: staged.map(outputView),
          problems: layoutProblems(staged) };
      },
      // Mirror: every enabled output shares the
      // primary's logical rect (mode/scale adjusted
      // only by position; host picks a common mode).
      stageMirror: function () {
        if (!staged) model.beginStaging();
        if (!staged)
          return { ok: false, error: "apply-pending" };
        var primary = staged.filter(function (o) {
          return o.connected && o.enabled && o.primary;
        })[0] || staged.filter(function (o) {
          return o.connected && o.enabled;
        })[0];
        if (!primary)
          return { ok: false, error: "no-enabled-output" };
        pushUndo();
        staged.forEach(function (o) {
          if (!o.connected || !o.enabled ||
              o.id === primary.id) return;
          o.x = primary.x; o.y = primary.y;
          // True mirror needs an identical logical
          // rect: adopt the primary's mode when this
          // output supports it, else scale towards it
          // (any remaining mismatch stays an honest
          // overlap problem for the user to fix).
          var common = null;
          o.modes.forEach(function (m) {
            if (primary.currentMode &&
                m.width === primary.currentMode.width &&
                m.height === primary.currentMode.height &&
                (!common || m.refreshHz ===
                  primary.currentMode.refreshHz))
              common = m;
          });
          if (common) {
            o.currentMode = clone(common);
            o.scale = primary.scale;
            o.rotation = primary.rotation;
          } else if (o.currentMode &&
              logicalRect(primary)) {
            o.scale = snapScale(o.currentMode.width /
              logicalRect(primary).width) || o.scale;
          }
        });
        emit("stage-mirror", null);
        return { ok: true,
          staged: staged.map(outputView),
          problems: layoutProblems(staged) };
      },
      // discardStaged: returns the discard staged.
      discardStaged: function () {
        var had = !!staged;
        staged = null;
        emit("stage-discard", null);
        return { ok: true, discarded: had };
      },
      // Apply = intent + confirmation window. Host
      // modesets, then reportApplied(); user keeps via
      // confirmKeep() before the deadline or tick()
      // reverts (and emits a revert intent).
      requestApply: function (nowMs) {
        expirePending(nowMs);
        if (pendingApply)
          return { ok: false, error: "apply-pending" };
        if (!staged)
          return { ok: false, error: "nothing-staged" };
        var problems = layoutProblems(staged);
        if (problems.length)
          return { ok: false, error: "layout-invalid",
            problems: problems };
        var now = Math.round(num(nowMs) || 0);
        pendingApply = { deadlineMs:
            now + confirmTimeoutMs,
          previous: clone(outputs),
          layout: clone(staged),
          hostApplied: false };
        var layout = clone(staged);
        staged = null;
        emit("apply", null);
        return { ok: true,
          deadlineMs: pendingApply.deadlineMs,
          intent: { type: "display-apply",
            layout: layout } };
      },
      // reportApplied: reports the applied.
      reportApplied: function (ok, error, nowMs) {
        if (!pendingApply)
          return { ok: false, error: "no-pending-apply" };
        if (!ok) {
          var previous = pendingApply.previous;
          pendingApply = null;
          outputs = previous;
          emit("apply-failed", null);
          return { ok: true, reverted: true,
            error: clean(error, 200) ||
              "modeset-failed" };
        }
        pendingApply.hostApplied = true;
        outputs = clone(pendingApply.layout);
        emit("applied", null);
        return { ok: true,
          deadlineMs: pendingApply.deadlineMs,
          outputs: model.outputs() };
      },
      // confirmKeep: confirms the keep.
      confirmKeep: function (nowMs) {
        var expired = expirePending(nowMs);
        if (expired)
          return { ok: false, error: "confirm-expired",
            intent: expired.intent };
        if (!pendingApply)
          return { ok: false, error: "no-pending-apply" };
        pendingApply = null;
        emit("apply-kept", null);
        return { ok: true, outputs: model.outputs() };
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        var expired = expirePending(nowMs);
        return { ok: true,
          reverted: !!expired,
          intents: expired ? [expired.intent] : [] };
      },
      // pendingApply: applies the pending.
      pendingApply: function (nowMs) {
        expirePending(nowMs);
        return pendingApply ? {
          deadlineMs: pendingApply.deadlineMs,
          hostApplied: pendingApply.hostApplied,
          remainingMs: num(nowMs) === null ? null :
            Math.max(0, pendingApply.deadlineMs -
              Math.round(nowMs)) } : null;
      },
      // setBrightness: sets the brightness.
      setBrightness: function (id, pct) {
        var o = outputById(outputs,
          clean(id, MAX_ID) || "");
        if (!o) return { ok: false,
          error: "unknown-output" };
        var v = num(pct);
        if (v === null || v < 0 || v > 100)
          return { ok: false, error: "bad-brightness" };
        pushUndo();
        o.brightnessPct = Math.round(v);
        emit("brightness", o.id);
        return { ok: true, output: outputView(o),
          intent: { type: "display-brightness",
            id: o.id, brightnessPct: o.brightnessPct } };
      },
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var next = clone(settings);
        if (patch.nightLight !== undefined)
          next.nightLight = !!patch.nightLight;
        if (patch.nightLightTempK !== undefined) {
          var t = num(patch.nightLightTempK);
          if (t === null || t < 1000 || t > 6500)
            return { ok: false, error: "bad-temp" };
          next.nightLightTempK = Math.round(t);
        }
        if (patch.nightLightStrength !== undefined) {
          var s = num(patch.nightLightStrength);
          if (s === null || s < 0 || s > 100)
            return { ok: false, error: "bad-strength" };
          next.nightLightStrength = Math.round(s);
        }
        pushUndo();
        settings = next;
        emit("settings", null);
        return { ok: true, settings: clone(settings),
          intent: { type: "display-night-light",
            settings: clone(settings) } };
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        expirePending(nowMs);
        var problems = layoutProblems(outputs);
        var score = 100 - problems.length * 20 -
          (pendingApply ? 5 : 0);
        return { score: clamp(Math.round(score), 0, 100),
          outputs: outputs.length,
          connected: outputs.filter(function (o) {
            return o.connected;
          }).length,
          enabled: outputs.filter(function (o) {
            return o.connected && o.enabled;
          }).length,
          primary: model.primary() ?
            model.primary().id : null,
          desktop: model.desktopSize(),
          problems: problems,
          applyPending: !!pendingApply };
      },
      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { health: model.health(nowMs),
          settings: clone(settings) };
      },
      // view: builds the read-only view of the current state.
      // UI: display monitors surface descriptor/view.
      view: function (nowMs) {
        return { outputs: model.outputs(),
          staged: model.stagedOutputs(),
          problems: model.problems(),
          settings: clone(settings),
          pendingApply: model.pendingApply(nowMs),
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
        return { outputs: clone(outputs),
          settings: clone(settings),
          confirmTimeoutMs: confirmTimeoutMs };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.outputs instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        if (snap.outputs.length > MAX_OUTPUTS)
          errors.push("too-many-outputs");
        var next = [], seen = {};
        snap.outputs.slice(0, MAX_OUTPUTS).forEach(
          function (raw, i) {
            var v = validateOutput(raw, null);
            if (v.error) {
              errors.push(v.error + ":output:" + i);
              return;
            }
            if (seen[v.output.id]) {
              errors.push("duplicate-id:output:" + i);
              return;
            }
            seen[v.output.id] = true;
            next.push(v.output);
          });
        var nextSettings = clone(settings);
        if (snap.settings &&
            typeof snap.settings === "object") {
          var sSecret = secretFieldIn(snap.settings);
          if (sSecret)
            errors.push("secret-field-refused:" +
              sSecret);
          nextSettings = { nightLight:
              !!snap.settings.nightLight,
            nightLightTempK: clamp(Math.round(
              num(snap.settings.nightLightTempK) ||
                3400), 1000, 6500),
            nightLightStrength: clamp(Math.round(
              num(snap.settings.nightLightStrength) ===
                null ? 50 :
                snap.settings.nightLightStrength),
              0, 100) };
        }
        if (errors.length)
          return { ok: false, errors: errors };
        outputs = next;
        settings = nextSettings;
        staged = null;
        pendingApply = null;
        if (num(snap.confirmTimeoutMs) !== null)
          confirmTimeoutMs = clamp(Math.round(
            snap.confirmTimeoutMs), 5000, 60000);
        undoStack = []; redoStack = [];
        emit("restore", null);
        return { ok: true, errors: [],
          problems: layoutProblems(outputs) };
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

  return { createDisplay: createDisplay,
    CONNECTORS: CONNECTORS.slice(0),
    ROTATIONS: ROTATIONS.slice(0),
    snapScale: snapScale };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DisplayMonitorsModel;
if (typeof globalThis !== "undefined")
  globalThis.DisplayMonitorsModel =
    DisplayMonitorsModel;
