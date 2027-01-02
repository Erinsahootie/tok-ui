// Screen recording / stream model (tok-ui
// 0.99.80): pure JS, ES5, require()s nothing.
// Host seam only: no screen capture, no encoder,
// no network, no file I/O. The host enumerates
// sources, captures, encodes and publishes; this
// model owns the source registry (sensitive
// sources refused, excluded windows named), scene
// composition (layers, bounds, z-order), the
// recording plan (codec/container/fps/bitrate and
// a named size estimate), the record state
// machine on the caller clock (countdown, pause
// accounting, markers), host progress validation,
// the stream plan (destination, bitrate ladder,
// vault-ref credentials), host-fed stream health
// graded deterministically, and chapter/manifest
// export. Stream keys and passwords are refused
// outright; a live recording or stream never
// restores live -- it names interrupted and
// needsHostCheck.
var ScreenRecordingStream = (function () {
  var MAX_SOURCES = 64, MAX_SCENES = 32;
  var MAX_LAYERS = 32, MAX_MARKERS = 512;
  var MAX_EXCLUDED = 128;
  var SOURCE_KINDS = ["screen", "window", "region",
    "camera", "microphone", "system-audio",
    "image", "text"];
  var CODECS = ["h264", "h265", "vp9", "av1"];
  var CONTAINERS = ["mp4", "mkv", "webm", "mov"];
  var PROTOCOLS = ["rtmps", "srt", "webrtc", "hls"];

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
    var keys = ["streamKey", "stream_key", "password",
      "passcode", "token", "apiKey", "secret",
      "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // fmtClock: returns the fmt clock.
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    // pad: zero-pads a number to two digits.
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return pad(h) + ":" + pad(m) + ":" + pad(r);
  }
  // checkDestination: checks the destination.
  function checkDestination(raw, why) {
    var url = oneLine(raw, 2048);
    var m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i
      .exec(url);
    if (!m) { why.code = "bad-destination"; return null; }
    if (PROTOCOLS.indexOf(m[1].toLowerCase()) < 0) {
      why.code = "bad-protocol"; return null;
    }
    if (m[2].indexOf("@") >= 0) {
      why.code = "url-credentials-refused";
      return null;
    }
    if (m[4]) {
      var secret = ["key", "token", "password",
        "secret", "auth", "streamkey", "stream_key"];
      var parts = m[4].slice(1).split("&");
      for (var i = 0; i < parts.length; i++) {
        var k = parts[i].split("=")[0].toLowerCase();
        if (secret.indexOf(k) >= 0) {
          why.code = "url-secret-refused";
          return null;
        }
      }
    }
    return url;
  }

  // createScreenRecordingStream: creates the screen recording stream
  // model with validated state and intents.
  function createScreenRecordingStream(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      width: clamp(Math.floor(num(opts.width) || 1920),
        320, 7680),
      height: clamp(Math.floor(
        num(opts.height) || 1080), 240, 4320),
      fps: clamp(Math.floor(num(opts.fps) || 30),
        1, 120),
      codec: CODECS.indexOf(opts.codec) >= 0
        ? opts.codec : "h264",
      container: CONTAINERS.indexOf(opts.container) >= 0
        ? opts.container : "mp4",
      videoKbps: clamp(Math.floor(
        num(opts.videoKbps) || 6000), 200, 100000),
      audioKbps: clamp(Math.floor(
        num(opts.audioKbps) || 160), 32, 512),
      countdownSeconds: clamp(Math.floor(
        num(opts.countdownSeconds) || 0), 0, 30),
      maxDurationMinutes: clamp(Math.floor(
        num(opts.maxDurationMinutes) || 240), 1, 1440) };
    var sources = [], scenes = [], excluded = [];
    var seq = 0;
    var recording = null, stream = null;
    var markers = [];
    var stats = { sourceOps: 0, sceneOps: 0,
      recordOps: 0, streamOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "capture-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findSource: finds the source.
    function findSource(id) {
      var found = null;
      sources.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // findScene: finds the scene.
    function findScene(id) {
      var found = null;
      scenes.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // estimateBytesPerMinute: estimates the bytes per minute.
    function estimateBytesPerMinute() {
      return Math.floor((settings.videoKbps +
        settings.audioKbps) * 1000 / 8 * 60);
    }
    // sourceOp: returns the source op.
    function sourceOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "host-report") {
        if (!Array.isArray(raw.sources) ||
            raw.sources.length > MAX_SOURCES)
          return invalid("bad-sources", null, raw.nowMs);
        var next = [], seen = Object.create(null);
        var refused = [];
        for (var i = 0; i < raw.sources.length; i++) {
          var r = raw.sources[i];
          if (!isObj(r) || !oneLine(r.id, 64) ||
              SOURCE_KINDS.indexOf(r.kind) < 0)
            return invalid("bad-source:" + i, null,
              raw.nowMs);
          if (seen[r.id])
            return invalid("duplicate-source:" + i,
              null, raw.nowMs);
          seen[r.id] = true;
          if (r.sensitive) {
            refused.push(oneLine(r.id, 64));
            continue;
          }
          var w = Math.floor(num(r.width) || 0);
          var h = Math.floor(num(r.height) || 0);
          if ((w && (w < 16 || w > 16384)) ||
              (h && (h < 16 || h > 16384)))
            return invalid("bad-dimensions:" + i,
              null, raw.nowMs);
          next.push({ id: oneLine(r.id, 64),
            kind: r.kind,
            title: oneLine(r.title, 200) || r.id,
            width: w || null, height: h || null,
            app: oneLine(r.app, 100) || null });
        }
        sources = next;
        stats.sourceOps++;
        return { ok: true, action: action,
          sources: clone(sources),
          refusedSensitive: refused,
          intents: [{ type: "capture-source",
            action: action, sources: sources.length,
            refused: refused.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "exclude" || action === "include") {
        var title = oneLine(raw.title, 200);
        if (!title)
          return invalid("bad-title", null, raw.nowMs);
        if (action === "exclude") {
          if (excluded.indexOf(title) < 0) {
            if (excluded.length >= MAX_EXCLUDED)
              return invalid("too-many-excluded",
                title, raw.nowMs);
            excluded.push(title);
          }
        } else {
          excluded = excluded.filter(function (t) {
            return t !== title;
          });
        }
        stats.sourceOps++;
        return { ok: true, action: action,
          excluded: excluded.slice(),
          intents: [{ type: "capture-source",
            action: action, sources: sources.length,
            refused: excluded.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "settings") {
        if (num(raw.width) !== null)
          settings.width = clamp(Math.floor(raw.width),
            320, 7680);
        if (num(raw.height) !== null)
          settings.height = clamp(Math.floor(raw.height),
            240, 4320);
        if (num(raw.fps) !== null)
          settings.fps = clamp(Math.floor(raw.fps),
            1, 120);
        if (CODECS.indexOf(raw.codec) >= 0)
          settings.codec = raw.codec;
        if (CONTAINERS.indexOf(raw.container) >= 0)
          settings.container = raw.container;
        if (num(raw.videoKbps) !== null)
          settings.videoKbps = clamp(Math.floor(
            raw.videoKbps), 200, 100000);
        if (num(raw.audioKbps) !== null)
          settings.audioKbps = clamp(Math.floor(
            raw.audioKbps), 32, 512);
        if (num(raw.countdownSeconds) !== null)
          settings.countdownSeconds = clamp(Math.floor(
            raw.countdownSeconds), 0, 30);
        // Container/codec pairing the host can
        // actually mux; refuse the rest by name.
        if ((settings.container === "webm" &&
              settings.codec !== "vp9" &&
              settings.codec !== "av1") ||
            (settings.container === "mp4" &&
              settings.codec === "vp9"))
          return invalid("codec-container-mismatch",
            settings.codec + "/" + settings.container,
            raw.nowMs);
        stats.sourceOps++;
        return { ok: true, action: action,
          settings: clone(settings),
          estimateBytesPerMinute:
            estimateBytesPerMinute(),
          intents: [{ type: "capture-source",
            action: action, sources: sources.length,
            refused: excluded.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.sourceOps++;
      return { ok: true, action: action,
        sources: clone(sources),
        excluded: excluded.slice(),
        settings: clone(settings),
        estimateBytesPerMinute:
          estimateBytesPerMinute(),
        intents: [{ type: "capture-source",
          action: action, sources: sources.length,
          refused: excluded.length,
          atMs: num(raw.nowMs) }] };
    }
    // checkLayers: checks the layers.
    function checkLayers(rawLayers) {
      if (!Array.isArray(rawLayers) ||
          rawLayers.length > MAX_LAYERS)
        return { error: "bad-layers" };
      var layers = [];
      for (var i = 0; i < rawLayers.length; i++) {
        var l = rawLayers[i];
        if (!isObj(l) || !findSource(l.sourceId))
          return { error: "unknown-source:" + i };
        var x = Math.floor(num(l.x) || 0);
        var y = Math.floor(num(l.y) || 0);
        var w = Math.floor(num(l.w) || settings.width);
        var h = Math.floor(num(l.h) || settings.height);
        if (x < 0 || y < 0 || w <= 0 || h <= 0 ||
            x + w > settings.width ||
            y + h > settings.height)
          return { error: "layer-out-of-bounds:" + i };
        var opacity = num(l.opacityPermille);
        layers.push({ sourceId: l.sourceId, x: x, y: y,
          w: w, h: h,
          z: clamp(Math.floor(num(l.z) || i), 0, 999),
          opacityPermille: opacity === null ? 1000
            : clamp(Math.floor(opacity), 0, 1000),
          visible: l.visible !== false });
      }
      layers.sort(function (a, b) { return a.z - b.z; });
      return { layers: layers };
    }
    // sceneOp: returns the scene op.
    function sceneOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "create" || action === "update") {
        var checked = checkLayers(raw.layers || []);
        if (checked.error)
          return invalid(checked.error, null, raw.nowMs);
        var scene;
        if (action === "create") {
          if (!oneLine(raw.name, 100))
            return invalid("bad-name", null, raw.nowMs);
          if (scenes.length >= MAX_SCENES)
            return invalid("too-many-scenes", null,
              raw.nowMs);
          seq++;
          scene = { id: "scene-" + seq,
            name: oneLine(raw.name, 100),
            layers: checked.layers };
          scenes.push(scene);
        } else {
          scene = findScene(raw.sceneId);
          if (!scene)
            return invalid("unknown-scene", raw.sceneId,
              raw.nowMs);
          scene.layers = checked.layers;
          if (oneLine(raw.name, 100))
            scene.name = oneLine(raw.name, 100);
        }
        stats.sceneOps++;
        return { ok: true, action: action,
          scene: clone(scene),
          warnings: sceneWarnings(scene),
          intents: [{ type: "capture-scene",
            action: action, sceneId: scene.id,
            layers: scene.layers.length,
            scenes: scenes.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var victim = findScene(raw.sceneId);
        if (!victim)
          return invalid("unknown-scene", raw.sceneId,
            raw.nowMs);
        if (recording && recording.sceneId === victim.id &&
            recording.state !== "done")
          return invalid("scene-in-use", victim.id,
            raw.nowMs);
        scenes = scenes.filter(function (s) {
          return s.id !== victim.id;
        });
        stats.sceneOps++;
        return { ok: true, action: action,
          sceneId: victim.id,
          intents: [{ type: "capture-scene",
            action: action, sceneId: victim.id,
            layers: 0, scenes: scenes.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.sceneOps++;
      return { ok: true, action: action,
        scenes: clone(scenes),
        intents: [{ type: "capture-scene",
          action: action, sceneId: null, layers: 0,
          scenes: scenes.length,
          atMs: num(raw.nowMs) }] };
    }
    // sceneWarnings: returns the scene warnings.
    function sceneWarnings(scene) {
      var warnings = [];
      var kinds = scene.layers.filter(function (l) {
        return l.visible;
      }).map(function (l) {
        var s = findSource(l.sourceId);
        return s ? s.kind : "?";
      });
      if (!kinds.length) warnings.push("empty-scene");
      if (kinds.indexOf("screen") < 0 &&
          kinds.indexOf("window") < 0 &&
          kinds.indexOf("region") < 0 &&
          kinds.indexOf("camera") < 0)
        warnings.push("no-video-source");
      if (kinds.indexOf("microphone") < 0 &&
          kinds.indexOf("system-audio") < 0)
        warnings.push("no-audio-source");
      scene.layers.forEach(function (l) {
        var s = findSource(l.sourceId);
        if (s && excluded.indexOf(s.title) >= 0)
          warnings.push("excluded-window-in-scene:" +
            s.id);
      });
      return warnings;
    }
    // elapsedOf: returns the elapsed of.
    function elapsedOf(now) {
      if (!recording) return 0;
      var ms = recording.accumulatedMs;
      if (recording.state === "recording" &&
          recording.startedAtMs !== null && now !== null)
        ms += Math.max(0, now - recording.startedAtMs);
      return ms;
    }
    // recordOp: records the op.
    function recordOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "state";
      var now = num(raw.nowMs);
      if (action === "plan" || action === "start") {
        var scene = findScene(raw.sceneId) ||
          scenes[0] || null;
        if (!scene)
          return invalid("no-scene", raw.sceneId,
            raw.nowMs);
        var warnings = sceneWarnings(scene);
        if (warnings.indexOf("empty-scene") >= 0 ||
            warnings.indexOf("no-video-source") >= 0)
          return invalid("scene-not-recordable",
            scene.id, raw.nowMs);
        if (action === "start") {
          if (recording &&
              (recording.state === "recording" ||
               recording.state === "paused" ||
               recording.state === "countdown"))
            return invalid("already-recording",
              recording.id, raw.nowMs);
          if (now === null)
            return invalid("bad-clock", null, raw.nowMs);
          seq++;
          recording = { id: "rec-" + seq,
            sceneId: scene.id,
            state: settings.countdownSeconds
              ? "countdown" : "recording",
            startedAtMs: settings.countdownSeconds
              ? null : now,
            countdownEndsMs: settings.countdownSeconds
              ? now + settings.countdownSeconds * 1000
              : null,
            accumulatedMs: 0, bytes: 0,
            framesDropped: 0, outputRef: null,
            interrupted: false };
          markers = [];
        }
        stats.recordOps++;
        return { ok: true, action: action,
          // A plan for the host, named as such: the
          // host captures and encodes.
          plan: { sceneId: scene.id,
            layers: clone(scene.layers),
            excludedWindows: excluded.slice(),
            width: settings.width,
            height: settings.height,
            fps: settings.fps, codec: settings.codec,
            container: settings.container,
            videoKbps: settings.videoKbps,
            audioKbps: settings.audioKbps,
            countdownSeconds:
              settings.countdownSeconds,
            estimateBytesPerMinute:
              estimateBytesPerMinute(),
            estimateBytesForMaxDuration:
              estimateBytesPerMinute() *
              settings.maxDurationMinutes },
          warnings: warnings,
          recording: recordingView(now),
          intents: [{ type: "capture-record",
            action: action, sceneId: scene.id,
            state: recording ? recording.state
              : "planned",
            elapsedMs: Math.floor(elapsedOf(now)),
            atMs: now }] };
      }
      if (!recording)
        return invalid("no-recording", null, raw.nowMs);
      if (action === "tick") {
        if (now === null)
          return invalid("bad-clock", null, raw.nowMs);
        if (recording.state === "countdown" &&
            now >= recording.countdownEndsMs) {
          recording.state = "recording";
          recording.startedAtMs =
            recording.countdownEndsMs;
          recording.countdownEndsMs = null;
        }
        if (recording.state === "recording" &&
            elapsedOf(now) >=
              settings.maxDurationMinutes * 60000) {
          recording.accumulatedMs = elapsedOf(now);
          recording.state = "stopping";
          recording.startedAtMs = null;
        }
      } else if (action === "pause") {
        if (recording.state !== "recording")
          return invalid("not-recording", recording.id,
            raw.nowMs);
        recording.accumulatedMs = elapsedOf(now);
        recording.state = "paused";
        recording.startedAtMs = null;
      } else if (action === "resume") {
        if (recording.state !== "paused")
          return invalid("not-paused", recording.id,
            raw.nowMs);
        recording.state = "recording";
        recording.startedAtMs = now;
      } else if (action === "marker") {
        if (recording.state !== "recording" &&
            recording.state !== "paused")
          return invalid("not-recording", recording.id,
            raw.nowMs);
        if (markers.length >= MAX_MARKERS)
          return invalid("too-many-markers",
            recording.id, raw.nowMs);
        markers.push({
          atMs: Math.floor(elapsedOf(now)),
          label: oneLine(raw.label, 200) ||
            "Marker " + (markers.length + 1) });
      } else if (action === "report") {
        var bytes = num(raw.bytes);
        var dropped = num(raw.framesDropped);
        if (bytes !== null) {
          if (bytes < recording.bytes)
            return invalid("bytes-regressed",
              recording.id, raw.nowMs);
          recording.bytes = Math.floor(bytes);
        }
        if (dropped !== null) {
          if (dropped < recording.framesDropped)
            return invalid("dropped-regressed",
              recording.id, raw.nowMs);
          recording.framesDropped = Math.floor(dropped);
        }
      } else if (action === "stop") {
        if (recording.state === "done")
          return invalid("already-done", recording.id,
            raw.nowMs);
        recording.accumulatedMs = elapsedOf(now);
        recording.state = "stopping";
        recording.startedAtMs = null;
        recording.countdownEndsMs = null;
      } else if (action === "finalize") {
        if (recording.state !== "stopping")
          return invalid("not-stopping", recording.id,
            raw.nowMs);
        var outRef = oneLine(raw.outputRef, 512);
        if (!outRef)
          return invalid("bad-output-ref", recording.id,
            raw.nowMs);
        if (hasSecret(raw))
          return invalid("secret-refused", null,
            raw.nowMs);
        recording.outputRef = outRef;
        if (num(raw.bytes) !== null)
          recording.bytes = Math.max(0,
            Math.floor(raw.bytes));
        recording.state = "done";
      } else if (action !== "state") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.recordOps++;
      return { ok: true, action: action,
        recording: recordingView(now),
        markers: clone(markers),
        intents: [{ type: "capture-record",
          action: action,
          sceneId: recording.sceneId,
          state: recording.state,
          elapsedMs: Math.floor(elapsedOf(now)),
          atMs: now }] };
    }
    // recordingView: returns the recording view.
    function recordingView(now) {
      if (!recording) return null;
      var elapsed = Math.floor(elapsedOf(now));
      return { id: recording.id,
        sceneId: recording.sceneId,
        state: recording.state,
        elapsedMs: elapsed,
        elapsedClock: fmtClock(elapsed),
        bytes: recording.bytes,
        framesDropped: recording.framesDropped,
        outputRef: recording.outputRef,
        interrupted: recording.interrupted,
        markers: markers.length };
    }
    // streamOp: returns the stream op.
    function streamOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "state";
      var now = num(raw.nowMs);
      if (action === "plan" || action === "start") {
        if (hasSecret(raw))
          return invalid("secret-refused", null,
            raw.nowMs);
        var why = {};
        var destination = checkDestination(
          raw.destination, why);
        if (!destination)
          return invalid(why.code, null, raw.nowMs);
        var scene = findScene(raw.sceneId) ||
          scenes[0] || null;
        if (!scene)
          return invalid("no-scene", raw.sceneId,
            raw.nowMs);
        var warnings = sceneWarnings(scene);
        if (warnings.indexOf("no-video-source") >= 0)
          return invalid("scene-not-streamable",
            scene.id, raw.nowMs);
        var ladder = [settings.videoKbps,
          Math.floor(settings.videoKbps / 2),
          Math.floor(settings.videoKbps / 4)]
          .filter(function (v, i, a) {
            return v >= 200 && a.indexOf(v) === i;
          }).map(function (kbps) {
            return { videoKbps: kbps,
              audioKbps: settings.audioKbps,
              width: kbps === settings.videoKbps
                ? settings.width
                : Math.floor(settings.width *
                    Math.sqrt(kbps /
                      settings.videoKbps)),
              height: kbps === settings.videoKbps
                ? settings.height
                : Math.floor(settings.height *
                    Math.sqrt(kbps /
                      settings.videoKbps)) };
          });
        if (action === "start") {
          if (stream && stream.state === "live")
            return invalid("already-streaming",
              stream.id, raw.nowMs);
          seq++;
          stream = { id: "stream-" + seq,
            sceneId: scene.id,
            destination: destination,
            vaultRef: oneLine(raw.vaultRef, 128) ||
              null,
            state: "live", startedAtMs: now,
            viewers: 0, health: null,
            interrupted: false };
        }
        stats.streamOps++;
        return { ok: true, action: action,
          // A plan for the host, named as such: the
          // host publishes; the stream key comes
          // from the vault, never through here.
          plan: { sceneId: scene.id,
            destination: destination,
            vaultRef: oneLine(raw.vaultRef, 128) ||
              null,
            ladder: ladder,
            excludedWindows: excluded.slice() },
          warnings: warnings,
          stream: streamView(now),
          intents: [{ type: "capture-stream",
            action: action, sceneId: scene.id,
            state: stream ? stream.state : "planned",
            viewers: stream ? stream.viewers : 0,
            grade: stream && stream.health
              ? stream.health.grade : null,
            atMs: now }] };
      }
      if (!stream)
        return invalid("no-stream", null, raw.nowMs);
      if (action === "health") {
        var bitrate = num(raw.bitrateKbps);
        var droppedPermille =
          num(raw.droppedPermille);
        var rtt = num(raw.rttMs);
        if (bitrate === null || bitrate < 0 ||
            droppedPermille === null ||
            droppedPermille < 0 ||
            droppedPermille > 1000 ||
            rtt === null || rtt < 0)
          return invalid("bad-health", null, raw.nowMs);
        if (num(raw.viewers) !== null)
          stream.viewers = Math.max(0,
            Math.floor(raw.viewers));
        var ratio = settings.videoKbps
          ? bitrate / settings.videoKbps : 0;
        var grade = "good";
        if (ratio < 0.8 || droppedPermille > 20 ||
            rtt > 1000) grade = "fair";
        if (ratio < 0.5 || droppedPermille > 100 ||
            rtt > 3000) grade = "poor";
        stream.health = {
          bitrateKbps: Math.floor(bitrate),
          droppedPermille: Math.floor(droppedPermille),
          rttMs: Math.floor(rtt), grade: grade,
          hint: grade === "good" ? "keep"
            : grade === "fair"
            ? "drop-one-ladder-rung"
            : "drop-to-lowest-rung",
          atMs: now };
      } else if (action === "stop") {
        if (stream.state !== "live")
          return invalid("not-live", stream.id,
            raw.nowMs);
        stream.state = "ended";
      } else if (action !== "state") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.streamOps++;
      return { ok: true, action: action,
        stream: streamView(now),
        intents: [{ type: "capture-stream",
          action: action, sceneId: stream.sceneId,
          state: stream.state,
          viewers: stream.viewers,
          grade: stream.health
            ? stream.health.grade : null,
          atMs: now }] };
    }
    // streamView: returns the stream view.
    function streamView(now) {
      if (!stream) return null;
      return { id: stream.id, sceneId: stream.sceneId,
        destination: stream.destination,
        vaultRef: stream.vaultRef,
        state: stream.state,
        uptimeMs: stream.startedAtMs !== null &&
          now !== null
          ? Math.max(0, now - stream.startedAtMs)
          : null,
        viewers: stream.viewers,
        health: stream.health,
        interrupted: stream.interrupted };
    }
    // exportCapture: exports the capture.
    function exportCapture(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "chapters";
      var text;
      if (format === "chapters") {
        text = markers.map(function (m) {
          return fmtClock(m.atMs) + " " + m.label;
        }).join("\n") + (markers.length ? "\n" : "");
      } else if (format === "manifest") {
        text = JSON.stringify({
          settings: settings,
          estimateBytesPerMinute:
            estimateBytesPerMinute(),
          scenes: scenes, excludedWindows: excluded,
          recording: recordingView(num(raw.nowMs)),
          markers: markers,
          stream: stream
            ? { destination: stream.destination,
                vaultRef: stream.vaultRef,
                state: stream.state } : null },
          null, 2) + "\n";
      } else if (format === "ffmpeg-plan") {
        // A command plan for the host to review and
        // run; this model never executes anything.
        var scene = findScene(raw.sceneId) ||
          scenes[0];
        if (!scene)
          return invalid("no-scene", raw.sceneId,
            raw.nowMs);
        var inputs = scene.layers.filter(function (l) {
          return l.visible;
        }).map(function (l) {
          var s = findSource(l.sourceId);
          return "# input " + l.sourceId + " (" +
            (s ? s.kind : "?") + ") at " + l.x + "," +
            l.y + " " + l.w + "x" + l.h;
        });
        text = inputs.join("\n") +
          "\nffmpeg -f x11grab -video_size " +
          settings.width + "x" + settings.height +
          " -framerate " + settings.fps +
          " -i :0.0 -c:v " +
          (settings.codec === "h264" ? "libx264"
            : settings.codec === "h265" ? "libx265"
            : settings.codec === "vp9" ? "libvpx-vp9"
            : "libsvtav1") +
          " -b:v " + settings.videoKbps + "k" +
          " -c:a aac -b:a " + settings.audioKbps +
          "k output." + settings.container + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "capture-export",
          format: format, markers: markers.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      sourceOp: sourceOp,
      sceneOp: sceneOp,
      recordOp: recordOp,
      streamOp: streamOp,
      exportCapture: exportCapture,
      // view: builds the read-only view of the current state.
      // UI: screen recording stream surface descriptor/view.
      view: function () {
        return { sources: clone(sources),
          scenes: clone(scenes),
          excluded: excluded.slice(),
          recording: recordingView(null),
          stream: streamView(null),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: screen recording stream surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "screen-recording-stream",
          children: [{ kind: "col", children: [
            { kind: "label", label: scenes.length +
              " scenes, recording " + (recording
                ? recording.state : "idle") +
              ", stream " + (stream
                ? stream.state : "idle") }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sources: clone(sources),
          scenes: clone(scenes),
          excluded: excluded.slice(),
          settings: clone(settings),
          // Live capture never snapshots as live.
          recording: recording ? {
            id: recording.id,
            sceneId: recording.sceneId,
            state: recording.state,
            accumulatedMs: Math.floor(
              recording.accumulatedMs),
            bytes: recording.bytes,
            outputRef: recording.outputRef } : null,
          stream: stream ? { id: stream.id,
            sceneId: stream.sceneId,
            destination: stream.destination,
            vaultRef: stream.vaultRef,
            state: stream.state } : null,
          markers: clone(markers), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.sources) ||
            snap.sources.length > MAX_SOURCES ||
            !Array.isArray(snap.scenes) ||
            snap.scenes.length > MAX_SCENES)
          return { ok: false, error: "bad-snapshot" };
        var nextSources = [];
        for (var i = 0; i < snap.sources.length; i++) {
          var s = snap.sources[i];
          if (!isObj(s) || !oneLine(s.id, 64) ||
              SOURCE_KINDS.indexOf(s.kind) < 0)
            return { ok: false,
              error: "bad-snapshot" };
          nextSources.push({ id: oneLine(s.id, 64),
            kind: s.kind,
            title: oneLine(s.title, 200) || s.id,
            width: num(s.width), height: num(s.height),
            app: oneLine(s.app, 100) || null });
        }
        sources = nextSources;
        if (isObj(snap.settings)) {
          settings.width = clamp(Math.floor(
            num(snap.settings.width) || 1920), 320, 7680);
          settings.height = clamp(Math.floor(
            num(snap.settings.height) || 1080),
            240, 4320);
          settings.fps = clamp(Math.floor(
            num(snap.settings.fps) || 30), 1, 120);
          settings.codec =
            CODECS.indexOf(snap.settings.codec) >= 0
              ? snap.settings.codec : "h264";
          settings.container =
            CONTAINERS.indexOf(snap.settings.container)
              >= 0 ? snap.settings.container : "mp4";
          settings.videoKbps = clamp(Math.floor(
            num(snap.settings.videoKbps) || 6000),
            200, 100000);
          settings.audioKbps = clamp(Math.floor(
            num(snap.settings.audioKbps) || 160),
            32, 512);
          settings.countdownSeconds = clamp(Math.floor(
            num(snap.settings.countdownSeconds) || 0),
            0, 30);
          settings.maxDurationMinutes = clamp(
            Math.floor(num(
              snap.settings.maxDurationMinutes) || 240),
            1, 1440);
        }
        var nextScenes = [];
        for (var j = 0; j < snap.scenes.length; j++) {
          var sc = snap.scenes[j];
          if (!isObj(sc) || !oneLine(sc.id, 32) ||
              !oneLine(sc.name, 100))
            return { ok: false,
              error: "bad-snapshot" };
          var checked = checkLayers(sc.layers || []);
          if (checked.error)
            return { ok: false,
              error: "bad-snapshot" };
          nextScenes.push({ id: oneLine(sc.id, 32),
            name: oneLine(sc.name, 100),
            layers: checked.layers });
        }
        scenes = nextScenes;
        excluded = Array.isArray(snap.excluded)
          ? snap.excluded.slice(0, MAX_EXCLUDED)
              .map(function (t) {
                return oneLine(t, 200);
              }).filter(Boolean) : [];
        markers = Array.isArray(snap.markers)
          ? snap.markers.slice(0, MAX_MARKERS)
              .filter(isObj).map(function (m) {
                return { atMs: Math.max(0, Math.floor(
                    num(m.atMs) || 0)),
                  label: oneLine(m.label, 200) ||
                    "Marker" };
              }) : [];
        var interrupted = false;
        recording = null;
        if (isObj(snap.recording) &&
            findScene(snap.recording.sceneId)) {
          var wasLive = ["recording", "paused",
            "countdown", "stopping"].indexOf(
            snap.recording.state) >= 0;
          interrupted = wasLive;
          recording = { id: oneLine(
              snap.recording.id, 32) || "rec",
            sceneId: snap.recording.sceneId,
            state: wasLive ? "interrupted"
              : snap.recording.state === "done"
              ? "done" : "interrupted",
            startedAtMs: null, countdownEndsMs: null,
            accumulatedMs: Math.max(0, Math.floor(
              num(snap.recording.accumulatedMs) || 0)),
            bytes: Math.max(0, Math.floor(
              num(snap.recording.bytes) || 0)),
            framesDropped: 0,
            outputRef: oneLine(
              snap.recording.outputRef, 512) || null,
            interrupted: wasLive };
        }
        stream = null;
        if (isObj(snap.stream) &&
            findScene(snap.stream.sceneId)) {
          var why = {};
          var destination = checkDestination(
            snap.stream.destination, why);
          if (destination) {
            var streamLive =
              snap.stream.state === "live";
            if (streamLive) interrupted = true;
            stream = { id: oneLine(snap.stream.id, 32) ||
                "stream",
              sceneId: snap.stream.sceneId,
              destination: destination,
              vaultRef: oneLine(snap.stream.vaultRef,
                128) || null,
              state: streamLive ? "interrupted"
                : "ended",
              startedAtMs: null, viewers: 0,
              health: null,
              interrupted: streamLive };
          }
        }
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, sources: sources.length,
          scenes: scenes.length,
          interrupted: interrupted,
          needsHostCheck: interrupted,
          recordingState: recording
            ? recording.state : null,
          streamState: stream ? stream.state : null };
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
  return { createScreenRecordingStream:
    createScreenRecordingStream };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ScreenRecordingStream;
if (typeof globalThis !== "undefined")
  globalThis.ScreenRecordingStream =
    ScreenRecordingStream;
