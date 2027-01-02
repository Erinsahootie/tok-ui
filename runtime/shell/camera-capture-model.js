// Camera capture model (rustos UI R29): pure JS, ES5.
// Device/mode/settings state, photo + video capture
// flow and a recent-captures list. No camera claim:
// the host enumerates devices (reportDevices), owns
// permission, preview, sensor and files, and answers
// {type:"camera-..."} intents with reportCapture /
// reportRecording. Caller time, validation never
// throws, caps explicit. Snapshot keeps settings +
// recent metadata only -- permission restores unknown
// (host re-checks), countdown/recording never restore,
// and no location coordinates are ever held.
var CameraCaptureModel = (function () {
  var MAX_DEVICES = 8, MAX_RESOLUTIONS = 16;
  var MAX_RECENT = 50, MAX_ID = 64, MAX_NAME = 80;
  var MAX_URI = 512, MAX_VIDEO_MS = 3600000; // 1h
  var MODES = ["photo", "video"];
  var FACINGS = ["back", "front", "external"];
  var FLASH = ["off", "on", "auto"];
  var TIMERS = [0, 3, 10];
  var ASPECTS = ["4:3", "16:9", "1:1", "full"];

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
  // formatDuration: formats the duration.
  function formatDuration(ms) {
    var s = Math.max(0, Math.floor((num(ms) || 0) / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    var sec = s % 60;
    // pad: zero-pads a number to two digits.
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return h > 0 ? h + ":" + pad(m) + ":" + pad(sec) :
      m + ":" + pad(sec);
  }

  // createCameraCapture: creates the camera capture model with validated
  // state and intents.
  function createCameraCapture(opts) {
    opts = opts || {};
    var devices = {}, deviceOrder = [];
    var deviceId = null;
    var permission = "unknown"; // unknown|granted|denied
    var mode = inList(MODES, opts.mode) ? opts.mode : "photo";
    var settings = {
      flash: inList(FLASH, opts.flash) ? opts.flash : "auto",
      torch: false, hdr: !!opts.hdr, grid: !!opts.grid,
      timerS: inList(TIMERS, opts.timerS) ? opts.timerS : 0,
      aspect: inList(ASPECTS, opts.aspect) ? opts.aspect : "4:3",
      zoom: 1, exposure: 0, // EV, -2..2 step 0.5
      resolution: null,      // {w,h} or null = device default
      locationTag: !!opts.locationTag, // bool only, no coords
      mirrorFront: opts.mirrorFront !== false
    };
    var state = "idle"; // idle|countdown|capturing|recording|paused
    var countdownEndsMs = null, pendingCapture = null;
    var recordStartedMs = null, recordPausedMs = 0;
    var pauseStartedMs = null, maxVideoMs = clamp(
      Math.round(num(opts.maxVideoMs) || MAX_VIDEO_MS),
      1000, MAX_VIDEO_MS);
    var focus = null; // {x,y} normalised 0..1, host paints
    var recent = [];  // newest first
    var seq = 0;
    var lastError = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, state: state,
          deviceId: deviceId, mode: mode });
    }
    // device: returns the device.
    function device() {
      return deviceId ? devices[deviceId] || null : null;
    }
    // validateDevice: validates the device.
    function validateDevice(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      if (!id) return { error: "bad-id" };
      var modes = [];
      var rawModes = raw.modes instanceof Array ?
        raw.modes : MODES;
      for (var i = 0; i < rawModes.length; i++)
        if (inList(MODES, rawModes[i]) &&
            !inList(modes, rawModes[i]))
          modes.push(rawModes[i]);
      if (!modes.length) return { error: "bad-modes" };
      var resolutions = [];
      var rawRes = raw.resolutions instanceof Array ?
        raw.resolutions : [];
      for (i = 0; i < rawRes.length &&
          resolutions.length < MAX_RESOLUTIONS; i++) {
        var r = rawRes[i] || {};
        var w = Math.round(num(r.w) || 0);
        var h = Math.round(num(r.h) || 0);
        if (w >= 160 && w <= 16384 && h >= 120 && h <= 16384)
          resolutions.push({ w: w, h: h });
      }
      resolutions.sort(function (a, b) {
        return b.w * b.h - a.w * a.h; });
      return { device: { id: id,
        name: clean(raw.name, MAX_NAME) || id,
        facing: inList(FACINGS, raw.facing) ?
          raw.facing : "external",
        modes: modes, resolutions: resolutions,
        maxZoom: clamp(num(raw.maxZoom) || 1, 1, 30),
        hasFlash: !!raw.hasFlash, hasTorch: !!raw.hasTorch } };
    }
    // deviceView: returns the device view.
    function deviceView(d) {
      return { id: d.id, name: d.name, facing: d.facing,
        modes: d.modes.slice(0),
        resolutions: d.resolutions.map(function (r) {
          return { w: r.w, h: r.h,
            label: r.w + "x" + r.h }; }),
        maxZoom: d.maxZoom, hasFlash: d.hasFlash,
        hasTorch: d.hasTorch, selected: d.id === deviceId };
    }
    // settingsView: returns the settings view.
    function settingsView() {
      var d = device();
      return { mode: mode, flash: settings.flash,
        torch: settings.torch, hdr: settings.hdr,
        grid: settings.grid, timerS: settings.timerS,
        aspect: settings.aspect, zoom: settings.zoom,
        maxZoom: d ? d.maxZoom : 1,
        exposure: settings.exposure,
        resolution: settings.resolution ?
          { w: settings.resolution.w,
            h: settings.resolution.h } : null,
        locationTag: settings.locationTag,
        mirrorFront: settings.mirrorFront,
        mirrored: !!(d && d.facing === "front" &&
          settings.mirrorFront) };
    }
    // clampSettingsToDevice: clamps the settings to device.
    function clampSettingsToDevice() {
      var d = device();
      if (!d) return;
      if (!inList(d.modes, mode)) mode = d.modes[0];
      settings.zoom = clamp(settings.zoom, 1, d.maxZoom);
      if (!d.hasFlash && settings.flash !== "off")
        settings.flash = "off";
      if (!d.hasTorch) settings.torch = false;
      if (settings.resolution) {
        var ok = false;
        for (var i = 0; i < d.resolutions.length; i++)
          if (d.resolutions[i].w === settings.resolution.w &&
              d.resolutions[i].h === settings.resolution.h)
            ok = true;
        if (!ok) settings.resolution = null;
      }
    }
    // captureIntent: captures the intent.
    function captureIntent(nowMs) {
      var id = "cap" + (++seq);
      pendingCapture = { id: id, kind: mode,
        deviceId: deviceId, atMs: Math.round(nowMs) };
      state = "capturing";
      emit("capture");
      return { type: "camera-capture", id: id, mode: mode,
        deviceId: deviceId, settings: settingsView(),
        focus: focus ? { x: focus.x, y: focus.y } : null,
        atMs: Math.round(nowMs) };
    }
    // recordingMs: returns the recording ms.
    function recordingMs(nowMs) {
      if (recordStartedMs === null) return 0;
      var end = state === "paused" && pauseStartedMs !== null ?
        pauseStartedMs : nowMs;
      return Math.max(0, Math.round(end - recordStartedMs -
        recordPausedMs));
    }
    // addRecent: adds the recent.
    function addRecent(item) {
      recent.unshift(item);
      if (recent.length > MAX_RECENT)
        recent.length = MAX_RECENT;
    }
    // recentView: returns the recent view.
    function recentView(c) {
      var v = { id: c.id, kind: c.kind, uri: c.uri,
        w: c.w, h: c.h, sizeBytes: c.sizeBytes,
        atMs: c.atMs, favourite: c.favourite,
        deviceId: c.deviceId };
      if (c.kind === "video") {
        v.durationMs = c.durationMs;
        v.duration = formatDuration(c.durationMs);
      }
      return v;
    }

    var model = {
      // ---- host device / permission seam ----
      reportDevices: function (list) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var errors = [], next = {}, order = [];
        for (var i = 0; i < list.length &&
            order.length < MAX_DEVICES; i++) {
          var v = validateDevice(list[i]);
          if (v.error) { errors.push(v.error + ":" + i); continue; }
          if (next[v.device.id]) {
            errors.push("duplicate-id:" + i); continue;
          }
          next[v.device.id] = v.device;
          order.push(v.device.id);
        }
        devices = next; deviceOrder = order;
        if (!deviceId || !devices[deviceId])
          deviceId = order.length ? order[0] : null;
        clampSettingsToDevice();
        emit("devices");
        return { ok: errors.length === 0, errors: errors,
          devices: model.devices() };
      },
      // devices: returns the devices.
      devices: function () {
        return deviceOrder.map(function (id) {
          return deviceView(devices[id]); });
      },
      // selectDevice: selects the device.
      selectDevice: function (id) {
        if (!devices[id])
          return { ok: false, error: "unknown-device" };
        if (state === "recording" || state === "paused" ||
            state === "capturing")
          return { ok: false, error: "busy" };
        deviceId = id; focus = null;
        clampSettingsToDevice();
        emit("device");
        return { ok: true, device: deviceView(devices[id]),
          intent: { type: "camera-open", deviceId: id,
            mode: mode, settings: settingsView() } };
      },
      // Flip to the first device of the opposite facing.
      switchFacing: function () {
        var d = device();
        if (!d) return { ok: false, error: "no-device" };
        var want = d.facing === "front" ? "back" : "front";
        for (var i = 0; i < deviceOrder.length; i++)
          if (devices[deviceOrder[i]].facing === want)
            return model.selectDevice(deviceOrder[i]);
        return { ok: false, error: "no-" + want + "-device" };
      },
      // requestPermission: requests the permission.
      requestPermission: function () {
        if (permission === "granted")
          return { ok: true, permission: permission };
        return { ok: true, permission: permission,
          intent: { type: "camera-permission-request" } };
      },
      // reportPermission: reports the permission.
      reportPermission: function (granted) {
        permission = granted ? "granted" : "denied";
        if (!granted && state === "countdown") {
          state = "idle"; countdownEndsMs = null;
        }
        emit("permission");
        return { ok: true, permission: permission };
      },
      // permission: returns the permission.
      permission: function () { return permission; },

      // ---- settings ----
      setMode: function (m) {
        if (!inList(MODES, m))
          return { ok: false, error: "bad-mode" };
        var d = device();
        if (d && !inList(d.modes, m))
          return { ok: false, error: "mode-unsupported" };
        if (state !== "idle" && state !== "countdown")
          return { ok: false, error: "busy" };
        mode = m; emit("settings");
        return { ok: true, settings: settingsView() };
      },
      // setFlash: sets the flash.
      setFlash: function (f) {
        if (!inList(FLASH, f))
          return { ok: false, error: "bad-flash" };
        var d = device();
        if (d && !d.hasFlash && f !== "off")
          return { ok: false, error: "no-flash" };
        settings.flash = f; emit("settings");
        return { ok: true, settings: settingsView() };
      },
      // setTorch: sets the torch.
      setTorch: function (on) {
        var d = device();
        if (on && d && !d.hasTorch)
          return { ok: false, error: "no-torch" };
        settings.torch = !!on; emit("settings");
        return { ok: true, settings: settingsView(),
          intent: { type: "camera-torch",
            on: settings.torch, deviceId: deviceId } };
      },
      // setZoom: sets the zoom.
      setZoom: function (z) {
        if (num(z) === null)
          return { ok: false, error: "bad-zoom" };
        var d = device();
        settings.zoom = Math.round(clamp(z, 1,
          d ? d.maxZoom : 30) * 10) / 10;
        emit("settings");
        return { ok: true, zoom: settings.zoom,
          intent: { type: "camera-zoom", zoom: settings.zoom,
            deviceId: deviceId } };
      },
      // setExposure: sets the exposure.
      setExposure: function (ev) {
        if (num(ev) === null)
          return { ok: false, error: "bad-exposure" };
        settings.exposure = clamp(Math.round(ev * 2) / 2,
          -2, 2);
        emit("settings");
        return { ok: true, exposure: settings.exposure };
      },
      // setResolution: sets the resolution.
      setResolution: function (w, h) {
        if (w === null || w === undefined) {
          settings.resolution = null; emit("settings");
          return { ok: true, settings: settingsView() };
        }
        var d = device();
        var found = null;
        if (d) for (var i = 0; i < d.resolutions.length; i++)
          if (d.resolutions[i].w === Math.round(w) &&
              d.resolutions[i].h === Math.round(h))
            found = d.resolutions[i];
        if (!found)
          return { ok: false, error: "bad-resolution" };
        settings.resolution = { w: found.w, h: found.h };
        emit("settings");
        return { ok: true, settings: settingsView() };
      },
      // timerS/aspect/hdr/grid/locationTag/mirrorFront;
      // unknown keys and bad values are reported, the
      // rest still apply.
      updateSettings: function (patch) {
        patch = patch || {};
        var errors = [];
        if (patch.timerS !== undefined) {
          if (inList(TIMERS, patch.timerS))
            settings.timerS = patch.timerS;
          else errors.push("bad-timer");
        }
        if (patch.aspect !== undefined) {
          if (inList(ASPECTS, patch.aspect))
            settings.aspect = patch.aspect;
          else errors.push("bad-aspect");
        }
        var bools = ["hdr", "grid", "locationTag",
          "mirrorFront"];
        for (var i = 0; i < bools.length; i++)
          if (patch[bools[i]] !== undefined)
            settings[bools[i]] = !!patch[bools[i]];
        emit("settings");
        return { ok: errors.length === 0, errors: errors,
          settings: settingsView() };
      },
      // settings: returns the current settings.
      settings: function () { return settingsView(); },
      // tapFocus: focuses the tap.
      tapFocus: function (x, y) {
        if (num(x) === null || num(y) === null)
          return { ok: false, error: "bad-point" };
        focus = { x: Math.round(clamp(x, 0, 1) * 1000) / 1000,
          y: Math.round(clamp(y, 0, 1) * 1000) / 1000 };
        emit("focus");
        return { ok: true, focus: { x: focus.x, y: focus.y },
          intent: { type: "camera-focus", deviceId: deviceId,
            x: focus.x, y: focus.y,
            exposure: settings.exposure } };
      },

      // ---- photo capture ----
      capturePhoto: function (nowMs) {
        if (mode !== "photo")
          return { ok: false, error: "wrong-mode" };
        if (!device()) return { ok: false, error: "no-device" };
        if (permission !== "granted")
          return { ok: false, error: "no-permission",
            intent: { type: "camera-permission-request" } };
        if (state !== "idle")
          return { ok: false, error: "busy" };
        var now = Math.round(num(nowMs) || 0);
        if (settings.timerS > 0) {
          state = "countdown";
          countdownEndsMs = now + settings.timerS * 1000;
          emit("countdown");
          return { ok: true, state: state,
            countdownEndsMs: countdownEndsMs,
            remainingMs: settings.timerS * 1000 };
        }
        return { ok: true, state: "capturing",
          intent: captureIntent(now) };
      },
      // cancelCountdown: cancels the countdown.
      cancelCountdown: function () {
        if (state !== "countdown")
          return { ok: false, error: "not-counting" };
        state = "idle"; countdownEndsMs = null;
        emit("countdown");
        return { ok: true, state: state };
      },
      // reportCapture: reports the capture.
      reportCapture: function (raw, nowMs) {
        raw = raw || {};
        if (!pendingCapture || pendingCapture.kind !== "photo")
          return { ok: false, error: "nothing-pending" };
        if (raw.id && raw.id !== pendingCapture.id)
          return { ok: false, error: "id-mismatch" };
        var uri = clean(raw.uri, MAX_URI);
        if (!uri) return { ok: false, error: "bad-uri" };
        var item = { id: pendingCapture.id, kind: "photo",
          uri: uri,
          w: clamp(Math.round(num(raw.w) || 0), 0, 16384),
          h: clamp(Math.round(num(raw.h) || 0), 0, 16384),
          sizeBytes: clamp(Math.round(num(raw.sizeBytes) || 0),
            0, 2147483647),
          atMs: Math.round(num(nowMs) ||
            pendingCapture.atMs),
          favourite: false,
          deviceId: pendingCapture.deviceId };
        pendingCapture = null; state = "idle"; lastError = null;
        addRecent(item); emit("captured");
        return { ok: true, capture: recentView(item) };
      },
      // reportCaptureError: reports the capture error.
      reportCaptureError: function (message) {
        if (state !== "capturing" && state !== "countdown")
          return { ok: false, error: "nothing-pending" };
        pendingCapture = null; state = "idle";
        countdownEndsMs = null;
        lastError = clean(message, MAX_NAME) || "capture-failed";
        emit("error");
        return { ok: true, error: lastError };
      },

      // ---- video recording ----
      startRecording: function (nowMs) {
        if (mode !== "video")
          return { ok: false, error: "wrong-mode" };
        if (!device()) return { ok: false, error: "no-device" };
        if (permission !== "granted")
          return { ok: false, error: "no-permission",
            intent: { type: "camera-permission-request" } };
        if (state !== "idle")
          return { ok: false, error: "busy" };
        var now = Math.round(num(nowMs) || 0);
        var id = "cap" + (++seq);
        pendingCapture = { id: id, kind: "video",
          deviceId: deviceId, atMs: now };
        recordStartedMs = now; recordPausedMs = 0;
        pauseStartedMs = null; state = "recording";
        emit("record");
        return { ok: true, state: state,
          intent: { type: "camera-record-start", id: id,
            deviceId: deviceId, settings: settingsView(),
            maxDurationMs: maxVideoMs, atMs: now } };
      },
      // pauseRecording: pauses the recording.
      pauseRecording: function (nowMs) {
        if (state !== "recording")
          return { ok: false, error: "not-recording" };
        pauseStartedMs = Math.round(num(nowMs) || 0);
        state = "paused"; emit("record");
        return { ok: true, state: state,
          durationMs: recordingMs(pauseStartedMs),
          intent: { type: "camera-record-pause",
            id: pendingCapture ? pendingCapture.id : null } };
      },
      // resumeRecording: resumes the recording.
      resumeRecording: function (nowMs) {
        if (state !== "paused")
          return { ok: false, error: "not-paused" };
        var now = Math.round(num(nowMs) || 0);
        recordPausedMs += Math.max(0, now - pauseStartedMs);
        pauseStartedMs = null; state = "recording";
        emit("record");
        return { ok: true, state: state,
          intent: { type: "camera-record-resume",
            id: pendingCapture ? pendingCapture.id : null } };
      },
      // stopRecording: stops the recording.
      stopRecording: function (nowMs) {
        if (state !== "recording" && state !== "paused")
          return { ok: false, error: "not-recording" };
        var now = Math.round(num(nowMs) || 0);
        var dur = recordingMs(now);
        var id = pendingCapture ? pendingCapture.id : null;
        state = "capturing"; // awaiting host file report
        emit("record");
        return { ok: true, state: state, durationMs: dur,
          duration: formatDuration(dur),
          intent: { type: "camera-record-stop", id: id,
            durationMs: dur, atMs: now } };
      },
      // reportRecording: reports the recording.
      reportRecording: function (raw, nowMs) {
        raw = raw || {};
        if (!pendingCapture || pendingCapture.kind !== "video")
          return { ok: false, error: "nothing-pending" };
        if (raw.id && raw.id !== pendingCapture.id)
          return { ok: false, error: "id-mismatch" };
        var uri = clean(raw.uri, MAX_URI);
        if (!uri) return { ok: false, error: "bad-uri" };
        var dur = clamp(Math.round(num(raw.durationMs) ||
          recordingMs(num(nowMs) || pendingCapture.atMs)),
          0, MAX_VIDEO_MS);
        var item = { id: pendingCapture.id, kind: "video",
          uri: uri,
          w: clamp(Math.round(num(raw.w) || 0), 0, 16384),
          h: clamp(Math.round(num(raw.h) || 0), 0, 16384),
          sizeBytes: clamp(Math.round(num(raw.sizeBytes) || 0),
            0, 2147483647),
          durationMs: dur,
          atMs: Math.round(num(nowMs) ||
            pendingCapture.atMs),
          favourite: false,
          deviceId: pendingCapture.deviceId };
        pendingCapture = null; state = "idle";
        recordStartedMs = null; pauseStartedMs = null;
        recordPausedMs = 0; lastError = null;
        addRecent(item); emit("captured");
        return { ok: true, capture: recentView(item) };
      },

      // Caller tick: countdown fire + video cap auto-stop.
      // Each fires once (state moves on).
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var intents = [];
        if (state === "countdown" &&
            countdownEndsMs !== null && now >= countdownEndsMs) {
          countdownEndsMs = null;
          intents.push(captureIntent(now));
        }
        if (state === "recording" &&
            recordingMs(now) >= maxVideoMs) {
          var stop = model.stopRecording(now);
          if (stop.ok) intents.push(stop.intent);
        }
        return { ok: true, state: state, intents: intents,
          countdownRemainingMs: state === "countdown" ?
            Math.max(0, countdownEndsMs - now) : null,
          recordingMs: (state === "recording" ||
            state === "paused") ? recordingMs(now) : null,
          recordingDuration: (state === "recording" ||
            state === "paused") ?
            formatDuration(recordingMs(now)) : null };
      },
      // view: builds the read-only view of the current state.
      // UI: camera capture surface descriptor/view.
      view: function (nowMs) {
        var t = model.tick(nowMs);
        return { state: state, mode: mode,
          permission: permission, deviceId: deviceId,
          devices: model.devices(),
          settings: settingsView(),
          focus: focus ? { x: focus.x, y: focus.y } : null,
          countdownRemainingMs: t.countdownRemainingMs,
          recordingMs: t.recordingMs,
          recordingDuration: t.recordingDuration,
          lastCapture: recent.length ?
            recentView(recent[0]) : null,
          recentCount: recent.length, lastError: lastError };
      },

      // ---- recent captures ----
      recent: function (kind) {
        return recent.filter(function (c) {
          return !kind || c.kind === kind;
        }).map(recentView);
      },
      // toggleFavourite: toggles the favourite.
      toggleFavourite: function (id) {
        for (var i = 0; i < recent.length; i++)
          if (recent[i].id === id) {
            recent[i].favourite = !recent[i].favourite;
            emit("recent");
            return { ok: true,
              capture: recentView(recent[i]) };
          }
        return { ok: false, error: "unknown-id" };
      },
      // removeRecent: removes the recent.
      removeRecent: function (id) {
        for (var i = 0; i < recent.length; i++)
          if (recent[i].id === id) {
            var gone = recent.splice(i, 1)[0];
            emit("recent");
            return { ok: true, removed: recentView(gone),
              intent: { type: "camera-delete-capture",
                id: gone.id, uri: gone.uri } };
          }
        return { ok: false, error: "unknown-id" };
      },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, mode: mode, deviceId: deviceId,
          settings: { flash: settings.flash,
            hdr: settings.hdr, grid: settings.grid,
            timerS: settings.timerS, aspect: settings.aspect,
            zoom: settings.zoom, exposure: settings.exposure,
            resolution: settings.resolution,
            locationTag: settings.locationTag,
            mirrorFront: settings.mirrorFront },
          maxVideoMs: maxVideoMs,
          recent: recent.map(function (c) {
            return { id: c.id, kind: c.kind, uri: c.uri,
              w: c.w, h: c.h, sizeBytes: c.sizeBytes,
              durationMs: c.durationMs || 0, atMs: c.atMs,
              favourite: c.favourite,
              deviceId: c.deviceId }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        seq = Math.round(num(snap.seq) || 0);
        if (inList(MODES, snap.mode)) mode = snap.mode;
        if (snap.deviceId && devices[snap.deviceId])
          deviceId = snap.deviceId;
        var s = snap.settings || {};
        if (inList(FLASH, s.flash)) settings.flash = s.flash;
        if (inList(TIMERS, s.timerS))
          settings.timerS = s.timerS;
        if (inList(ASPECTS, s.aspect))
          settings.aspect = s.aspect;
        settings.hdr = !!s.hdr; settings.grid = !!s.grid;
        settings.locationTag = !!s.locationTag;
        settings.mirrorFront = s.mirrorFront !== false;
        settings.torch = false;
        if (num(s.zoom) !== null)
          settings.zoom = clamp(s.zoom, 1, 30);
        if (num(s.exposure) !== null)
          settings.exposure = clamp(
            Math.round(s.exposure * 2) / 2, -2, 2);
        settings.resolution = null;
        if (s.resolution && num(s.resolution.w) !== null &&
            num(s.resolution.h) !== null)
          settings.resolution = {
            w: Math.round(s.resolution.w),
            h: Math.round(s.resolution.h) };
        if (num(snap.maxVideoMs) !== null)
          maxVideoMs = clamp(Math.round(snap.maxVideoMs),
            1000, MAX_VIDEO_MS);
        recent = [];
        var list = snap.recent instanceof Array ?
          snap.recent : [];
        for (i = 0; i < list.length &&
            recent.length < MAX_RECENT; i++) {
          var c = list[i] || {};
          var id = clean(c.id, MAX_ID);
          var uri = clean(c.uri, MAX_URI);
          if (!id || !uri || !inList(MODES, c.kind)) {
            errors.push("bad-capture:" + i); continue;
          }
          recent.push({ id: id, kind: c.kind, uri: uri,
            w: clamp(Math.round(num(c.w) || 0), 0, 16384),
            h: clamp(Math.round(num(c.h) || 0), 0, 16384),
            sizeBytes: clamp(Math.round(
              num(c.sizeBytes) || 0), 0, 2147483647),
            durationMs: clamp(Math.round(
              num(c.durationMs) || 0), 0, MAX_VIDEO_MS),
            atMs: Math.round(num(c.atMs) || 0),
            favourite: !!c.favourite,
            deviceId: clean(c.deviceId, MAX_ID) });
        }
        // Never restore live capture state or permission.
        state = "idle"; pendingCapture = null;
        countdownEndsMs = null; recordStartedMs = null;
        pauseStartedMs = null; recordPausedMs = 0;
        permission = "unknown"; focus = null;
        clampSettingsToDevice();
        emit("restore");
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
    return model;
  }

  return { createCameraCapture: createCameraCapture,
    formatDuration: formatDuration, MODES: MODES.slice(0),
    FLASH: FLASH.slice(0), TIMERS: TIMERS.slice(0),
    ASPECTS: ASPECTS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CameraCaptureModel;
if (typeof globalThis !== "undefined")
  globalThis.CameraCaptureModel = CameraCaptureModel;
