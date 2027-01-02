// Voice recorder model (rustos UI R30): pure JS, ES5.
// Recording session, recordings library, playback seam
// and a transcription queue. No microphone or speech
// claim: the host records/plays/transcribes and answers
// {type:"voice-..."} intents; it reports the saved file
// (reportSaved) and transcripts (reportTranscript).
// Caller time, validation never throws, caps explicit.
// Snapshot keeps library + settings; a live recording
// restores as an interrupted draft, a running
// transcription restores queued -- nothing auto-starts.
var VoiceRecorderModel = (function () {
  var MAX_RECORDINGS = 500, MAX_TAGS = 16;
  var MAX_ID = 64, MAX_TITLE = 120, MAX_URI = 512;
  var MAX_TRANSCRIPT = 100000, MAX_SEGMENTS = 1000;
  var MAX_PEAKS = 240, MAX_QUEUE = 100;
  var MAX_DURATION_MS = 14400000; // 4h
  var FORMATS = ["opus", "m4a", "wav", "mp3", "flac"];
  var SAMPLE_RATES = [8000, 16000, 22050, 44100, 48000];
  var BITRATES = [16, 32, 64, 96, 128, 192, 320]; // kbps
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  var TRANSCRIPT_STATES = ["none", "queued",
    "transcribing", "done", "failed"];
  var MAX_ATTEMPTS = 3;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // cleanBody: returns control-character-free body text capped in
  // length, or null.
  function cleanBody(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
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
  // pad: zero-pads a number to two digits.
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // formatDuration: formats the duration.
  function formatDuration(ms) {
    var s = Math.max(0, Math.floor((num(ms) || 0) / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h > 0 ? h + ":" + pad(m) + ":" + pad(s % 60) :
      m + ":" + pad(s % 60);
  }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(raw) {
    var out = [], seen = {};
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(raw[i], 32);
      if (t && !seen[t.toLowerCase()]) {
        seen[t.toLowerCase()] = 1; out.push(t);
      }
    }
    return out;
  }
  // "en", "en-US", "pt-BR" -> normalised, else null.
  function cleanLanguage(v) {
    var s = clean(v, 16);
    if (!s) return null;
    var m = /^([A-Za-z]{2,3})(?:[-_]([A-Za-z]{2,4}))?$/
      .exec(s);
    if (!m) return null;
    return m[1].toLowerCase() +
      (m[2] ? "-" + m[2].toUpperCase() : "");
  }

  // createVoiceRecorder: creates the voice recorder model with validated
  // state and intents.
  function createVoiceRecorder(opts) {
    opts = opts || {};
    var settings = {
      format: inList(FORMATS, opts.format) ?
        opts.format : "opus",
      sampleRate: inList(SAMPLE_RATES, opts.sampleRate) ?
        opts.sampleRate : 48000,
      bitrateKbps: inList(BITRATES, opts.bitrateKbps) ?
        opts.bitrateKbps : 64,
      language: cleanLanguage(opts.language) || "en",
      autoTranscribe: !!opts.autoTranscribe,
      maxDurationMs: clamp(Math.round(
        num(opts.maxDurationMs) || MAX_DURATION_MS),
        1000, MAX_DURATION_MS)
    };
    var recordings = {}, order = [];
    var state = "idle"; // idle|recording|paused|saving
    var currentId = null;
    var startedMs = null, pausedTotalMs = 0;
    var pauseStartedMs = null, peaks = [], peakLevel = 0;
    var playback = null; // {id, playing, baseMs, sinceMs, speed}
    var queue = [];      // ids awaiting transcription
    var transcribingId = null;
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null,
          state: state });
    }
    // elapsedMs: returns the elapsed ms.
    function elapsedMs(nowMs) {
      if (startedMs === null) return 0;
      var end = state === "paused" && pauseStartedMs !== null ?
        pauseStartedMs : nowMs;
      return Math.max(0, Math.round(end - startedMs -
        pausedTotalMs));
    }
    // validateRecording: validates the recording.
    function validateRecording(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var title = clean(raw.title, MAX_TITLE);
      if (!title) return { error: "bad-title" };
      var dur = num(raw.durationMs);
      if (dur === null || dur < 0 || dur > MAX_DURATION_MS)
        return { error: "bad-duration" };
      return { recording: {
        id: clean(raw.id, MAX_ID) || "rec" + (++seq),
        title: title,
        uri: clean(raw.uri, MAX_URI) || "",
        createdMs: Math.round(num(raw.createdMs) === null ?
          (num(nowMs) || 0) : raw.createdMs),
        durationMs: Math.round(dur),
        sizeBytes: clamp(Math.round(num(raw.sizeBytes) || 0),
          0, 2147483647),
        format: inList(FORMATS, raw.format) ?
          raw.format : settings.format,
        tags: cleanTags(raw.tags),
        favourite: !!raw.favourite, trashed: !!raw.trashed,
        status: raw.status === "interrupted" ?
          "interrupted" : "saved",
        transcriptState: inList(TRANSCRIPT_STATES,
          raw.transcriptState) ? raw.transcriptState : "none",
        transcript: cleanBody(raw.transcript,
          MAX_TRANSCRIPT) || "",
        language: cleanLanguage(raw.language) || null,
        segments: [], attempts: clamp(Math.round(
          num(raw.attempts) || 0), 0, MAX_ATTEMPTS),
        peaks: [] } };
    }
    // view: builds the read-only view of the current state.
    // UI: voice recorder surface descriptor/view.
    function view(r) {
      return { id: r.id, title: r.title, uri: r.uri,
        createdMs: r.createdMs, durationMs: r.durationMs,
        duration: formatDuration(r.durationMs),
        sizeBytes: r.sizeBytes, format: r.format,
        tags: r.tags.slice(0), favourite: r.favourite,
        trashed: r.trashed, status: r.status,
        transcriptState: r.transcriptState,
        hasTranscript: r.transcript.length > 0,
        transcript: r.transcript, language: r.language,
        segments: r.segments.map(function (s) {
          return { startMs: s.startMs, endMs: s.endMs,
            text: s.text }; }),
        attempts: r.attempts,
        peaks: r.peaks.slice(0) };
    }
    // summary: returns a summary of the current state.
    function summary(r) {
      var v = view(r);
      delete v.transcript; delete v.segments; delete v.peaks;
      return v;
    }
    // playbackPosition: positions the playback.
    function playbackPosition(nowMs) {
      if (!playback) return 0;
      var r = recordings[playback.id];
      var pos = playback.baseMs;
      if (playback.playing && num(nowMs) !== null)
        pos += (nowMs - playback.sinceMs) * playback.speed;
      return clamp(Math.round(pos), 0,
        r ? r.durationMs : 0);
    }

    var model = {
      // settings: returns the current settings.
      settings: function () {
        return { format: settings.format,
          sampleRate: settings.sampleRate,
          bitrateKbps: settings.bitrateKbps,
          language: settings.language,
          autoTranscribe: settings.autoTranscribe,
          maxDurationMs: settings.maxDurationMs };
      },
      // updateSettings: updates the settings.
      updateSettings: function (patch) {
        patch = patch || {};
        var errors = [];
        if (patch.format !== undefined) {
          if (inList(FORMATS, patch.format))
            settings.format = patch.format;
          else errors.push("bad-format");
        }
        if (patch.sampleRate !== undefined) {
          if (inList(SAMPLE_RATES, patch.sampleRate))
            settings.sampleRate = patch.sampleRate;
          else errors.push("bad-sample-rate");
        }
        if (patch.bitrateKbps !== undefined) {
          if (inList(BITRATES, patch.bitrateKbps))
            settings.bitrateKbps = patch.bitrateKbps;
          else errors.push("bad-bitrate");
        }
        if (patch.language !== undefined) {
          var lang = cleanLanguage(patch.language);
          if (lang) settings.language = lang;
          else errors.push("bad-language");
        }
        if (patch.autoTranscribe !== undefined)
          settings.autoTranscribe = !!patch.autoTranscribe;
        if (patch.maxDurationMs !== undefined) {
          if (num(patch.maxDurationMs) !== null)
            settings.maxDurationMs = clamp(Math.round(
              patch.maxDurationMs), 1000, MAX_DURATION_MS);
          else errors.push("bad-max-duration");
        }
        emit("settings", null);
        return { ok: errors.length === 0, errors: errors,
          settings: model.settings() };
      },

      // ---- recording session ----
      start: function (nowMs, title) {
        if (state !== "idle")
          return { ok: false, error: "busy" };
        if (order.length >= MAX_RECORDINGS)
          return { ok: false, error: "library-full" };
        var now = Math.round(num(nowMs) || 0);
        var id = "rec" + (++seq);
        recordings[id] = { id: id,
          title: clean(title, MAX_TITLE) ||
            "Recording " + seq,
          uri: "", createdMs: now, durationMs: 0,
          sizeBytes: 0, format: settings.format, tags: [],
          favourite: false, trashed: false,
          status: "recording", transcriptState: "none",
          transcript: "", language: null, segments: [],
          attempts: 0, peaks: [] };
        order.push(id);
        currentId = id; startedMs = now; pausedTotalMs = 0;
        pauseStartedMs = null; peaks = []; peakLevel = 0;
        state = "recording"; emit("record", id);
        return { ok: true, id: id, state: state,
          intent: { type: "voice-record-start", id: id,
            format: settings.format,
            sampleRate: settings.sampleRate,
            bitrateKbps: settings.bitrateKbps,
            maxDurationMs: settings.maxDurationMs,
            atMs: now } };
      },
      // pause: pauses.
      pause: function (nowMs) {
        if (state !== "recording")
          return { ok: false, error: "not-recording" };
        pauseStartedMs = Math.round(num(nowMs) || 0);
        state = "paused"; emit("record", currentId);
        return { ok: true, state: state,
          elapsedMs: elapsedMs(pauseStartedMs),
          intent: { type: "voice-record-pause",
            id: currentId } };
      },
      // resume: resumes.
      resume: function (nowMs) {
        if (state !== "paused")
          return { ok: false, error: "not-paused" };
        var now = Math.round(num(nowMs) || 0);
        pausedTotalMs += Math.max(0, now - pauseStartedMs);
        pauseStartedMs = null; state = "recording";
        emit("record", currentId);
        return { ok: true, state: state,
          intent: { type: "voice-record-resume",
            id: currentId } };
      },
      // Host level meter: 0..1, kept as capped peaks.
      reportLevel: function (level) {
        if (state !== "recording")
          return { ok: false, error: "not-recording" };
        if (num(level) === null)
          return { ok: false, error: "bad-level" };
        var v = Math.round(clamp(level, 0, 1) * 100) / 100;
        peakLevel = Math.max(peakLevel, v);
        peaks.push(v);
        if (peaks.length > MAX_PEAKS) peaks.shift();
        return { ok: true, level: v, peakLevel: peakLevel,
          clipping: v >= 0.99 };
      },
      // stop: stops.
      stop: function (nowMs) {
        if (state !== "recording" && state !== "paused")
          return { ok: false, error: "not-recording" };
        var now = Math.round(num(nowMs) || 0);
        var dur = elapsedMs(now);
        var r = recordings[currentId];
        if (r) { r.durationMs = dur; r.peaks = peaks.slice(0); }
        state = "saving"; emit("record", currentId);
        return { ok: true, id: currentId, state: state,
          durationMs: dur, duration: formatDuration(dur),
          intent: { type: "voice-record-stop",
            id: currentId, durationMs: dur, atMs: now } };
      },
      // discard: returns the discard.
      discard: function () {
        if (state === "idle" || !currentId)
          return { ok: false, error: "nothing-recording" };
        var id = currentId;
        delete recordings[id];
        order.splice(order.indexOf(id), 1);
        currentId = null; startedMs = null;
        pauseStartedMs = null; state = "idle";
        emit("record", id);
        return { ok: true, discarded: id,
          intent: { type: "voice-record-discard", id: id } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (id, raw, nowMs) {
        raw = raw || {};
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (state !== "saving" || currentId !== id)
          return { ok: false, error: "not-saving" };
        var uri = clean(raw.uri, MAX_URI);
        if (!uri) return { ok: false, error: "bad-uri" };
        r.uri = uri; r.status = "saved";
        if (num(raw.durationMs) !== null &&
            raw.durationMs >= 0 &&
            raw.durationMs <= MAX_DURATION_MS)
          r.durationMs = Math.round(raw.durationMs);
        r.sizeBytes = clamp(Math.round(
          num(raw.sizeBytes) || 0), 0, 2147483647);
        if (inList(FORMATS, raw.format)) r.format = raw.format;
        currentId = null; startedMs = null;
        pauseStartedMs = null; state = "idle";
        emit("saved", id);
        var out = { ok: true, recording: view(r) };
        if (settings.autoTranscribe) {
          var q = model.enqueueTranscription(id);
          if (q.ok) out.transcription = q;
        }
        return out;
      },
      // reportSaveError: reports the save error.
      reportSaveError: function (id, message) {
        var r = recordings[id];
        if (!r || state !== "saving" || currentId !== id)
          return { ok: false, error: "not-saving" };
        r.status = "interrupted";
        currentId = null; startedMs = null; state = "idle";
        emit("saved", id);
        return { ok: true, recording: view(r),
          error: clean(message, MAX_TITLE) || "save-failed" };
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var intents = [];
        if (state === "recording" &&
            elapsedMs(now) >= settings.maxDurationMs) {
          var stop = model.stop(now);
          if (stop.ok) intents.push(stop.intent);
        }
        var play = null;
        if (playback) {
          var pos = playbackPosition(now);
          var r = recordings[playback.id];
          if (playback.playing && r &&
              pos >= r.durationMs && r.durationMs > 0) {
            playback.playing = false;
            playback.baseMs = r.durationMs;
            intents.push({ type: "voice-play-ended",
              id: playback.id });
          }
          play = { id: playback.id,
            playing: playback.playing, positionMs: pos,
            position: formatDuration(pos),
            speed: playback.speed };
        }
        return { ok: true, state: state, intents: intents,
          elapsedMs: (state === "recording" ||
            state === "paused") ? elapsedMs(now) : null,
          elapsed: (state === "recording" ||
            state === "paused") ?
            formatDuration(elapsedMs(now)) : null,
          peakLevel: peakLevel, playback: play };
      },
      // view: builds the read-only view of the current state.
      // UI: voice recorder surface descriptor/view.
      view: function (nowMs) {
        var t = model.tick(nowMs);
        return { state: state, currentId: currentId,
          elapsedMs: t.elapsedMs, elapsed: t.elapsed,
          peakLevel: peakLevel, peaks: peaks.slice(0),
          settings: model.settings(),
          playback: t.playback,
          queueLength: queue.length,
          transcribingId: transcribingId,
          count: order.length };
      },

      // ---- library ----
      addRecording: function (raw, nowMs) {
        var v = validateRecording(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (recordings[v.recording.id])
          return { ok: false, error: "duplicate-id" };
        if (order.length >= MAX_RECORDINGS)
          return { ok: false, error: "library-full" };
        recordings[v.recording.id] = v.recording;
        order.push(v.recording.id);
        emit("library", v.recording.id);
        return { ok: true, recording: view(v.recording) };
      },
      // importRecordings: imports the recordings.
      importRecordings: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var added = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var r = model.addRecording(list[i], nowMs);
          if (r.ok) added++;
          else errors.push(r.error + ":" + i);
        }
        return { ok: errors.length === 0, added: added,
          errors: errors };
      },
      // recording: returns the recording.
      recording: function (id) {
        return recordings[id] ? view(recordings[id]) : null;
      },
      // list: builds a descriptor list node.
      list: function (opts) {
        opts = opts || {};
        var out = order.map(function (id) {
          return recordings[id]; }).filter(function (r) {
          if (opts.trashed !== undefined &&
              r.trashed !== !!opts.trashed) return false;
          if (opts.trashed === undefined && r.trashed)
            return false;
          if (opts.favourite && !r.favourite) return false;
          if (opts.tag && !inList(r.tags.map(function (t) {
              return t.toLowerCase(); }),
              String(opts.tag).toLowerCase())) return false;
          if (opts.transcriptState &&
              r.transcriptState !== opts.transcriptState)
            return false;
          return true;
        });
        out.sort(function (a, b) {
          return b.createdMs - a.createdMs ||
            (a.id < b.id ? -1 : 1); });
        return out.map(summary);
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        var needle = q.toLowerCase();
        var scored = [];
        order.forEach(function (id) {
          var r = recordings[id];
          if (r.trashed) return;
          var score = 0;
          if (r.title.toLowerCase().indexOf(needle) === 0)
            score = 4;
          else if (r.title.toLowerCase().indexOf(needle) >= 0)
            score = 3;
          else if (r.tags.join(" ").toLowerCase()
              .indexOf(needle) >= 0) score = 2;
          else if (r.transcript.toLowerCase()
              .indexOf(needle) >= 0) score = 1;
          if (score) scored.push({ r: r, score: score });
        });
        scored.sort(function (a, b) {
          return b.score - a.score ||
            b.r.createdMs - a.r.createdMs; });
        return scored.map(function (s) {
          var v = summary(s.r); v.score = s.score; return v; });
      },
      // rename: renames.
      rename: function (id, title) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        var t = clean(title, MAX_TITLE);
        if (!t) return { ok: false, error: "bad-title" };
        r.title = t; emit("library", id);
        return { ok: true, recording: view(r) };
      },
      // setTags: sets the tags.
      setTags: function (id, tags) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        r.tags = cleanTags(tags); emit("library", id);
        return { ok: true, recording: view(r) };
      },
      // toggleFavourite: toggles the favourite.
      toggleFavourite: function (id) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        r.favourite = !r.favourite; emit("library", id);
        return { ok: true, recording: view(r) };
      },
      // trash: returns the trash.
      trash: function (id) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (id === currentId)
          return { ok: false, error: "busy" };
        r.trashed = true;
        model.cancelTranscription(id);
        if (playback && playback.id === id) playback = null;
        emit("library", id);
        return { ok: true, recording: view(r) };
      },
      // restoreFromTrash: restores the from trash.
      restoreFromTrash: function (id) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        r.trashed = false; emit("library", id);
        return { ok: true, recording: view(r) };
      },
      // deleteForever: deletes the forever.
      deleteForever: function (id) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (!r.trashed)
          return { ok: false, error: "not-trashed" };
        delete recordings[id];
        order.splice(order.indexOf(id), 1);
        emit("library", id);
        return { ok: true, deleted: id,
          intent: { type: "voice-delete", id: id,
            uri: r.uri } };
      },
      // Trim is an intent; host renders a new file and
      // imports it. Bounds validated against duration.
      requestTrim: function (id, startMs, endMs) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        var s = Math.round(num(startMs) || 0);
        var e = num(endMs) === null ? r.durationMs :
          Math.round(endMs);
        if (s < 0 || e <= s || e > r.durationMs)
          return { ok: false, error: "bad-range" };
        return { ok: true,
          intent: { type: "voice-trim", id: id, uri: r.uri,
            startMs: s, endMs: e, durationMs: e - s } };
      },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (id, format) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        var f = format === undefined ? r.format : format;
        if (!inList(FORMATS, f))
          return { ok: false, error: "bad-format" };
        return { ok: true,
          intent: { type: "voice-export", id: id,
            uri: r.uri, format: f,
            includeTranscript: r.transcript.length > 0 } };
      },

      // ---- playback seam ----
      play: function (id, nowMs, speed) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (r.status !== "saved")
          return { ok: false, error: "not-saved" };
        var now = Math.round(num(nowMs) || 0);
        var sp = speed === undefined ?
          (playback ? playback.speed : 1) : speed;
        if (!inList(SPEEDS, sp))
          return { ok: false, error: "bad-speed" };
        var base = playback && playback.id === id ?
          playbackPosition(now) : 0;
        if (base >= r.durationMs) base = 0;
        playback = { id: id, playing: true, baseMs: base,
          sinceMs: now, speed: sp };
        emit("playback", id);
        return { ok: true, playback: model.tick(now).playback,
          intent: { type: "voice-play", id: id, uri: r.uri,
            positionMs: base, speed: sp } };
      },
      // pausePlayback: pauses the playback.
      pausePlayback: function (nowMs) {
        if (!playback || !playback.playing)
          return { ok: false, error: "not-playing" };
        var now = Math.round(num(nowMs) || 0);
        playback.baseMs = playbackPosition(now);
        playback.playing = false; playback.sinceMs = now;
        emit("playback", playback.id);
        return { ok: true, playback: model.tick(now).playback,
          intent: { type: "voice-play-pause",
            id: playback.id,
            positionMs: playback.baseMs } };
      },
      // seekPlayback: seeks in the playback.
      seekPlayback: function (positionMs, nowMs) {
        if (!playback)
          return { ok: false, error: "nothing-loaded" };
        if (num(positionMs) === null)
          return { ok: false, error: "bad-position" };
        var now = Math.round(num(nowMs) || 0);
        var r = recordings[playback.id];
        playback.baseMs = clamp(Math.round(positionMs), 0,
          r ? r.durationMs : 0);
        playback.sinceMs = now;
        emit("playback", playback.id);
        return { ok: true, playback: model.tick(now).playback,
          intent: { type: "voice-seek", id: playback.id,
            positionMs: playback.baseMs } };
      },
      // stopPlayback: stops the playback.
      stopPlayback: function () {
        if (!playback)
          return { ok: false, error: "nothing-loaded" };
        var id = playback.id; playback = null;
        emit("playback", id);
        return { ok: true,
          intent: { type: "voice-play-stop", id: id } };
      },

      // ---- transcription queue ----
      enqueueTranscription: function (id, language) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (r.status !== "saved")
          return { ok: false, error: "not-saved" };
        if (r.transcriptState === "queued" ||
            r.transcriptState === "transcribing")
          return { ok: false, error: "already-queued" };
        if (r.attempts >= MAX_ATTEMPTS &&
            r.transcriptState === "failed")
          return { ok: false, error: "attempts-exhausted" };
        if (queue.length >= MAX_QUEUE)
          return { ok: false, error: "queue-full" };
        var lang = language === undefined ?
          settings.language : cleanLanguage(language);
        if (!lang) return { ok: false, error: "bad-language" };
        r.language = lang;
        r.transcriptState = "queued";
        queue.push(id); emit("transcribe", id);
        return { ok: true, id: id, language: lang,
          position: queue.length };
      },
      // transcriptionQueue: queues the transcription.
      transcriptionQueue: function () {
        return queue.map(function (id, i) {
          var r = recordings[id];
          return { id: id, title: r ? r.title : "",
            language: r ? r.language : null,
            position: i + 1,
            attempts: r ? r.attempts : 0 }; });
      },
      // One at a time; host does the work.
      startNextTranscription: function (nowMs) {
        if (transcribingId)
          return { ok: false, error: "busy",
            id: transcribingId };
        while (queue.length &&
            !recordings[queue[0]]) queue.shift();
        if (!queue.length)
          return { ok: false, error: "queue-empty" };
        var id = queue.shift();
        var r = recordings[id];
        r.transcriptState = "transcribing";
        r.attempts++;
        transcribingId = id; emit("transcribe", id);
        return { ok: true, id: id,
          intent: { type: "voice-transcribe", id: id,
            uri: r.uri, language: r.language,
            attempt: r.attempts,
            atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportTranscript: reports the transcript.
      reportTranscript: function (id, raw) {
        raw = raw || {};
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (transcribingId !== id)
          return { ok: false, error: "not-transcribing" };
        var segments = [], errors = [];
        var rawSegs = raw.segments instanceof Array ?
          raw.segments : [];
        var lastEnd = 0;
        for (var i = 0; i < rawSegs.length &&
            segments.length < MAX_SEGMENTS; i++) {
          var s = rawSegs[i] || {};
          var text = cleanBody(s.text, 2000);
          var start = Math.round(num(s.startMs) || 0);
          var end = Math.round(num(s.endMs) || 0);
          if (!text || start < lastEnd || end < start ||
              end > r.durationMs + 1000) {
            errors.push("bad-segment:" + i); continue;
          }
          segments.push({ startMs: start, endMs: end,
            text: text });
          lastEnd = end;
        }
        var text2 = cleanBody(raw.text, MAX_TRANSCRIPT) ||
          (segments.length ? segments.map(function (s) {
            return s.text; }).join(" ") : null);
        if (!text2) {
          r.transcriptState = "failed";
          transcribingId = null; emit("transcribe", id);
          return { ok: false, error: "empty-transcript",
            retryable: r.attempts < MAX_ATTEMPTS };
        }
        r.transcript = text2.slice(0, MAX_TRANSCRIPT);
        r.segments = segments;
        r.transcriptState = "done";
        if (cleanLanguage(raw.language))
          r.language = cleanLanguage(raw.language);
        transcribingId = null; emit("transcribe", id);
        return { ok: true, recording: view(r),
          droppedSegments: errors.length, errors: errors };
      },
      // reportTranscriptionError: reports the transcription error.
      reportTranscriptionError: function (id, message) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        if (transcribingId !== id)
          return { ok: false, error: "not-transcribing" };
        r.transcriptState = "failed";
        transcribingId = null; emit("transcribe", id);
        return { ok: true, id: id,
          error: clean(message, MAX_TITLE) ||
            "transcription-failed",
          retryable: r.attempts < MAX_ATTEMPTS,
          attempts: r.attempts };
      },
      // cancelTranscription: cancels the transcription.
      cancelTranscription: function (id) {
        var r = recordings[id];
        if (!r) return { ok: false, error: "unknown-id" };
        var at = queue.indexOf(id);
        if (at >= 0) queue.splice(at, 1);
        var wasRunning = transcribingId === id;
        if (wasRunning) transcribingId = null;
        if (r.transcriptState === "queued" ||
            r.transcriptState === "transcribing")
          r.transcriptState = r.transcript ? "done" : "none";
        emit("transcribe", id);
        return { ok: true, id: id,
          intent: wasRunning ?
            { type: "voice-transcribe-cancel", id: id } :
            null };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var totalMs = 0, saved = 0, done = 0, bytes = 0;
        order.forEach(function (id) {
          var r = recordings[id];
          if (r.trashed) return;
          totalMs += r.durationMs; bytes += r.sizeBytes;
          if (r.status === "saved") saved++;
          if (r.transcriptState === "done") done++;
        });
        return { count: order.length, saved: saved,
          transcribed: done, totalDurationMs: totalMs,
          totalDuration: formatDuration(totalMs),
          totalSizeBytes: bytes, queued: queue.length };
      },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, settings: model.settings(),
          recordings: order.map(function (id) {
            var r = recordings[id];
            return { id: r.id, title: r.title, uri: r.uri,
              createdMs: r.createdMs,
              durationMs: r.durationMs,
              sizeBytes: r.sizeBytes, format: r.format,
              tags: r.tags, favourite: r.favourite,
              trashed: r.trashed,
              status: r.status === "saved" ?
                "saved" : "interrupted",
              transcriptState:
                r.transcriptState === "transcribing" ?
                  "queued" : r.transcriptState,
              transcript: r.transcript,
              language: r.language,
              segments: r.segments, attempts: r.attempts,
              peaks: r.peaks }; }),
          queue: queue.slice(0),
          transcribingId: transcribingId };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        recordings = {}; order = []; queue = [];
        transcribingId = null; playback = null;
        state = "idle"; currentId = null; startedMs = null;
        pauseStartedMs = null; peaks = []; peakLevel = 0;
        seq = Math.round(num(snap.seq) || 0);
        if (snap.settings) model.updateSettings(snap.settings);
        var list = snap.recordings instanceof Array ?
          snap.recordings : [];
        for (i = 0; i < list.length; i++) {
          var v = validateRecording(list[i]);
          if (v.error) {
            errors.push(v.error + ":recording:" + i);
            continue;
          }
          var r = v.recording;
          if (recordings[r.id]) {
            errors.push("duplicate-id:recording:" + i);
            continue;
          }
          if (order.length >= MAX_RECORDINGS) {
            errors.push("library-full:recording:" + i);
            continue;
          }
          var rawSegs = list[i].segments instanceof Array ?
            list[i].segments : [];
          for (var j = 0; j < rawSegs.length &&
              r.segments.length < MAX_SEGMENTS; j++) {
            var s = rawSegs[j] || {};
            var text = cleanBody(s.text, 2000);
            if (text) r.segments.push({
              startMs: clamp(Math.round(num(s.startMs) || 0),
                0, MAX_DURATION_MS),
              endMs: clamp(Math.round(num(s.endMs) || 0),
                0, MAX_DURATION_MS), text: text });
          }
          var rawPeaks = list[i].peaks instanceof Array ?
            list[i].peaks : [];
          r.peaks = rawPeaks.slice(0, MAX_PEAKS)
            .map(function (p) {
              return clamp(num(p) || 0, 0, 1); });
          recordings[r.id] = r; order.push(r.id);
        }
        // Rebuild queue: saved order first, then any
        // queued/transcribing recording not listed. The
        // one that was running goes to the front, queued.
        var wanted = [];
        if (snap.transcribingId) wanted.push(snap.transcribingId);
        (snap.queue instanceof Array ? snap.queue : [])
          .forEach(function (id) { wanted.push(id); });
        order.forEach(function (id) {
          if (recordings[id].transcriptState === "queued")
            wanted.push(id);
        });
        wanted.forEach(function (id) {
          var r = recordings[id];
          if (r && !r.trashed && r.status === "saved" &&
              queue.indexOf(id) < 0 &&
              queue.length < MAX_QUEUE) {
            r.transcriptState = "queued";
            queue.push(id);
          }
        });
        emit("restore", null);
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

  return { createVoiceRecorder: createVoiceRecorder,
    formatDuration: formatDuration,
    cleanLanguage: cleanLanguage,
    FORMATS: FORMATS.slice(0), SPEEDS: SPEEDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VoiceRecorderModel;
if (typeof globalThis !== "undefined")
  globalThis.VoiceRecorderModel = VoiceRecorderModel;
