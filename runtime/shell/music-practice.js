// Music practice model (tok-ui 0.99.89):
// pure JS, ES5, require()s nothing. Host seam
// only for sound and pitch: no audio synthesis,
// microphone, pitch detection or score OCR here
// -- the host plays click/tone intents and
// reports measured frequencies, the model owns
// pieces/sections, the deterministic metronome
// schedule on the caller clock (accents,
// subdivisions, count-in, swing, tempo ramp,
// tap tempo), tuner maths from a host-reported
// frequency (nearest note, cents, stability),
// practice sessions with attempt logging and
// progress against a stated tempo goal, and
// export. A live metronome/session snapshots
// paused; nothing claims to have heard a note.
var MusicPractice = (function () {
  var MAX_PIECES = 128, MAX_SECTIONS = 64;
  var MAX_ATTEMPTS = 512, MAX_HISTORY = 512;
  var MAX_BEATS_PER_TICK = 64, MAX_TAPS = 16;
  var NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F",
    "F#", "G", "G#", "A", "A#", "B"];
  var INSTRUMENTS = ["piano", "guitar", "violin",
    "viola", "cello", "flute", "clarinet", "voice",
    "drums", "other"];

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
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap);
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
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // parseNote: parses the note.
  function parseNote(v) {
    if (typeof v !== "string") return null;
    var m = /^([A-Ga-g])(#|b)?(-?\d)$/.exec(
      v.replace(/\s+/g, ""));
    if (!m) return null;
    var base = { C: 0, D: 2, E: 4, F: 5, G: 7,
      A: 9, B: 11 }[m[1].toUpperCase()];
    // midi: returns the midi.
    var midi = (parseInt(m[3], 10) + 1) * 12 + base +
      (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
    return midi >= 12 && midi <= 127 ? midi : null;
  }
  // noteName: returns the note name.
  function noteName(midi) {
    return NOTE_NAMES[((midi % 12) + 12) % 12] +
      (Math.floor(midi / 12) - 1);
  }
  // freqForMidi: returns the freq for midi.
  function freqForMidi(midi, a4) {
    return a4 * Math.pow(2, (midi - 69) / 12);
  }
  // round3: rounds a number to three decimal places.
  function round3(v) {
    return Math.round(v * 1000) / 1000;
  }

  // createMusicPractice: creates the music practice model with validated
  // state and intents.
  function createMusicPractice(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      a4Hz: clamp(num(opts.a4Hz) === null ? 440
        : opts.a4Hz, 415, 466),
      inTuneCents: intIn(opts.inTuneCents, 1, 50, 5),
      weeklyGoalMinutes: intIn(
        opts.weeklyGoalMinutes, 1, 10080, 150) };
    var pieces = [], attempts = [], tunerHistory = [];
    var minutesByDate = {};
    var metro = { state: "stopped", bpm: 100,
      beatsPerBar: 4, subdivision: 1,
      accents: [2, 1, 1, 1], countInBars: 1,
      swingPermille: 0, ramp: null,
      bar: 0, beat: 0, sub: 0, countInLeft: 0,
      nextAtMs: null, startedAtMs: null,
      beatsPlayed: 0 };
    var tuner = { targetMidi: 69, last: null,
      stableStreak: 0 };
    var session = null, seq = 0;
    var stats = { pieceOps: 0, metronomeOps: 0,
      tunerOps: 0, sessionOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "music-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findPiece: finds the piece.
    function findPiece(id) {
      var found = null;
      pieces.forEach(function (p) {
        if (p.id === id) found = p;
      });
      return found;
    }
    // cleanSections: returns the clean sections.
    function cleanSections(raw, fallbackBpm) {
      if (!Array.isArray(raw)) return [];
      return raw.slice(0, MAX_SECTIONS)
        .filter(isObj).map(function (s, i) {
          return { name: oneLine(s.name, 80) ||
              ("Section " + (i + 1)),
            bars: intIn(s.bars, 1, 10000, 8),
            targetBpm: intIn(s.targetBpm, 20, 300,
              fallbackBpm),
            done: !!s.done };
        });
    }

    // pieceOp: returns the piece op.
    function pieceOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create" || action === "update") {
        var title = oneLine(raw.title, 120);
        var piece;
        if (action === "create") {
          if (!title)
            return invalid("bad-title", null,
              raw.nowMs);
          if (pieces.length >= MAX_PIECES)
            return invalid("too-many-pieces", null,
              raw.nowMs);
          seq++;
          piece = { id: "piece-" + seq, title: title,
            composer: oneLine(raw.composer, 80),
            instrument: INSTRUMENTS.indexOf(
              raw.instrument) >= 0 ? raw.instrument
              : "other",
            targetBpm: intIn(raw.targetBpm, 20, 300,
              100),
            beatsPerBar: intIn(raw.beatsPerBar, 1,
              12, 4),
            key: oneLine(raw.key, 16),
            difficulty: intIn(raw.difficulty, 1, 10,
              5),
            sections: [], archived: false };
          piece.sections = cleanSections(
            raw.sections, piece.targetBpm);
          pieces.push(piece);
        } else {
          piece = findPiece(raw.pieceId);
          if (!piece)
            return invalid("unknown-piece",
              raw.pieceId, raw.nowMs);
          if (title) piece.title = title;
          if (raw.composer !== undefined)
            piece.composer = oneLine(raw.composer, 80);
          if (INSTRUMENTS.indexOf(raw.instrument) >= 0)
            piece.instrument = raw.instrument;
          if (raw.targetBpm !== undefined)
            piece.targetBpm = intIn(raw.targetBpm,
              20, 300, piece.targetBpm);
          if (raw.beatsPerBar !== undefined)
            piece.beatsPerBar = intIn(raw.beatsPerBar,
              1, 12, piece.beatsPerBar);
          if (raw.sections !== undefined)
            piece.sections = cleanSections(
              raw.sections, piece.targetBpm);
        }
        stats.pieceOps++;
        return { ok: true, action: action,
          piece: clone(piece),
          intents: [{ type: "music-piece",
            action: action, pieceId: piece.id,
            pieces: pieces.length,
            sections: piece.sections.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "archive" ||
          action === "section-done") {
        var target = findPiece(raw.pieceId);
        if (!target)
          return invalid("unknown-piece", raw.pieceId,
            raw.nowMs);
        if (action === "archive")
          target.archived = raw.archived !== false;
        else {
          var at = intIn(raw.sectionIndex, -1,
            MAX_SECTIONS, -1);
          if (at < 0 || at >= target.sections.length)
            return invalid("unknown-section", null,
              raw.nowMs);
          target.sections[at].done =
            raw.done !== false;
        }
        stats.pieceOps++;
        return { ok: true, action: action,
          piece: clone(target),
          intents: [{ type: "music-piece",
            action: action, pieceId: target.id,
            pieces: pieces.length,
            sections: target.sections.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      var query = oneLine(raw.query, 80).toLowerCase();
      var shown = pieces.filter(function (p) {
        return (raw.includeArchived || !p.archived) &&
          (!query || (p.title + " " + p.composer)
            .toLowerCase().indexOf(query) >= 0);
      });
      stats.pieceOps++;
      return { ok: true, action: action,
        pieces: clone(shown),
        intents: [{ type: "music-piece",
          action: action, pieceId: null,
          pieces: shown.length,
          sections: shown.reduce(function (n, p) {
            return n + p.sections.length;
          }, 0),
          atMs: num(raw.nowMs) }] };
    }

    // metroView: returns the metro view.
    function metroView() {
      return { state: metro.state, bpm: metro.bpm,
        beatsPerBar: metro.beatsPerBar,
        subdivision: metro.subdivision,
        accents: clone(metro.accents),
        countInBars: metro.countInBars,
        swingPermille: metro.swingPermille,
        ramp: clone(metro.ramp),
        bar: metro.bar, beat: metro.beat,
        sub: metro.sub,
        countInLeft: metro.countInLeft,
        beatsPlayed: metro.beatsPlayed,
        nextAtMs: metro.nextAtMs };
    }
    // beatIntervalMs: returns the beat interval ms.
    function beatIntervalMs() {
      return 60000 / metro.bpm / metro.subdivision;
    }
    // applyRampForBar: applies the ramp for bar.
    function applyRampForBar() {
      var r = metro.ramp;
      if (!r || metro.countInLeft > 0) return;
      if (metro.bar > 0 && metro.bar % r.everyBars ===
          0) {
        var next = metro.bpm + r.stepBpm *
          (r.endBpm >= r.startBpm ? 1 : -1);
        metro.bpm = r.endBpm >= r.startBpm
          ? Math.min(next, r.endBpm)
          : Math.max(next, r.endBpm);
        if (metro.bpm === r.endBpm) metro.ramp = null;
      }
    }
    // metronomeOp: returns the metronome op.
    function metronomeOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var events = [];
      if (action === "configure") {
        if (metro.state === "running")
          return invalid("metronome-running", null,
            raw.nowMs);
        if (raw.bpm !== undefined)
          metro.bpm = intIn(raw.bpm, 20, 300,
            metro.bpm);
        if (raw.beatsPerBar !== undefined)
          metro.beatsPerBar = intIn(raw.beatsPerBar,
            1, 12, metro.beatsPerBar);
        if ([1, 2, 3, 4, 6].indexOf(
            raw.subdivision) >= 0)
          metro.subdivision = raw.subdivision;
        if (raw.countInBars !== undefined)
          metro.countInBars = intIn(raw.countInBars,
            0, 8, metro.countInBars);
        if (raw.swingPermille !== undefined)
          metro.swingPermille = intIn(
            raw.swingPermille, 0, 750,
            metro.swingPermille);
        if (Array.isArray(raw.accents))
          metro.accents = raw.accents
            .slice(0, 12).map(function (a) {
              return intIn(a, 0, 2, 1);
            });
        while (metro.accents.length <
            metro.beatsPerBar)
          metro.accents.push(
            metro.accents.length === 0 ? 2 : 1);
        metro.accents = metro.accents.slice(0,
          metro.beatsPerBar);
        if (raw.ramp === null) metro.ramp = null;
        else if (isObj(raw.ramp)) {
          var end = intIn(raw.ramp.endBpm, 20, 300,
            metro.bpm);
          metro.ramp = end === metro.bpm ? null : {
            startBpm: metro.bpm, endBpm: end,
            stepBpm: intIn(raw.ramp.stepBpm, 1, 50,
              4),
            everyBars: intIn(raw.ramp.everyBars, 1,
              64, 4) };
        }
      } else if (action === "tap") {
        var taps = Array.isArray(raw.tapsMs)
          ? raw.tapsMs.slice(-MAX_TAPS)
              .filter(function (t) {
                return num(t) !== null;
              }).map(Math.floor)
          : [];
        if (taps.length < 2)
          return invalid("need-two-taps", null,
            raw.nowMs);
        var gaps = [];
        for (var i = 1; i < taps.length; i++) {
          var gap = taps[i] - taps[i - 1];
          if (gap >= 200 && gap <= 3000)
            gaps.push(gap);
        }
        if (!gaps.length)
          return invalid("bad-taps", null, raw.nowMs);
        gaps.sort(function (a, b) { return a - b; });
        var median = gaps[Math.floor(gaps.length / 2)];
        metro.bpm = clamp(Math.round(60000 / median),
          20, 300);
      } else if (action === "start" ||
          action === "resume") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        if (action === "start") {
          metro.bar = 0; metro.beat = 0; metro.sub = 0;
          metro.countInLeft = metro.countInBars;
          metro.beatsPlayed = 0;
        }
        metro.state = "running";
        metro.startedAtMs = Math.floor(raw.nowMs);
        metro.nextAtMs = metro.startedAtMs;
      } else if (action === "pause") {
        if (metro.state === "running")
          metro.state = "paused";
        metro.nextAtMs = null;
      } else if (action === "stop") {
        metro.state = "stopped";
        metro.bar = 0; metro.beat = 0; metro.sub = 0;
        metro.countInLeft = 0; metro.nextAtMs = null;
      } else if (action === "tick") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        var now = Math.floor(raw.nowMs);
        var dropped = 0;
        while (metro.state === "running" &&
            metro.nextAtMs !== null &&
            metro.nextAtMs <= now) {
          if (events.length >= MAX_BEATS_PER_TICK) {
            // Caller slept: skip the backlog, count
            // it, never burst hundreds of clicks.
            dropped++;
            metro.nextAtMs += beatIntervalMs();
            continue;
          }
          var accent = metro.sub > 0 ? 0
            : (metro.accents[metro.beat] === undefined
                ? 1 : metro.accents[metro.beat]);
          events.push({ atMs: Math.round(
              metro.nextAtMs),
            bar: metro.bar, beat: metro.beat,
            sub: metro.sub, accent: accent,
            countIn: metro.countInLeft > 0,
            bpm: metro.bpm,
            // Host plays this; model makes no sound.
            click: accent === 2 ? "accent"
              : accent === 0 ? "sub" : "beat" });
          metro.beatsPlayed++;
          var swing = metro.subdivision === 2 &&
            metro.sub === 0
            ? beatIntervalMs() *
                metro.swingPermille / 1000 : 0;
          metro.nextAtMs += beatIntervalMs() + swing -
            (metro.subdivision === 2 && metro.sub === 1
              ? beatIntervalMs() *
                  metro.swingPermille / 1000 : 0);
          metro.sub++;
          if (metro.sub >= metro.subdivision) {
            metro.sub = 0;
            metro.beat++;
            if (metro.beat >= metro.beatsPerBar) {
              metro.beat = 0;
              if (metro.countInLeft > 0)
                metro.countInLeft--;
              else metro.bar++;
              applyRampForBar();
            }
          }
        }
        stats.metronomeOps++;
        return { ok: true, action: action,
          metronome: metroView(), events: events,
          dropped: dropped,
          intents: [{ type: "music-metronome",
            action: action, state: metro.state,
            bpm: metro.bpm, events: events.length,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.metronomeOps++;
      return { ok: true, action: action,
        metronome: metroView(), events: events,
        intents: [{ type: "music-metronome",
          action: action, state: metro.state,
          bpm: metro.bpm, events: events.length,
          atMs: num(raw.nowMs) }] };
    }

    // tunerOp: returns the tuner op.
    function tunerOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "configure") {
        if (raw.a4Hz !== undefined) {
          if (num(raw.a4Hz) === null ||
              raw.a4Hz < 415 || raw.a4Hz > 466)
            return invalid("bad-a4", null, raw.nowMs);
          settings.a4Hz = raw.a4Hz;
        }
        if (raw.inTuneCents !== undefined)
          settings.inTuneCents = intIn(
            raw.inTuneCents, 1, 50,
            settings.inTuneCents);
        if (raw.targetNote !== undefined) {
          var midi = parseNote(raw.targetNote);
          if (midi === null)
            return invalid("bad-note", raw.targetNote,
              raw.nowMs);
          tuner.targetMidi = midi;
          tuner.stableStreak = 0;
        }
      } else if (action === "reading") {
        // Host measured it; without a frequency
        // there is no reading, never a guess.
        var hz = num(raw.frequencyHz);
        if (hz === null || hz < 20 || hz > 20000)
          return invalid("host-frequency-required",
            null, raw.nowMs);
        var confidence = intIn(raw.confidencePermille,
          0, 1000, 1000);
        var exactMidi = 69 + 12 *
          Math.log(hz / settings.a4Hz) / Math.LN2;
        var nearest = clamp(Math.round(exactMidi),
          12, 127);
        var targetHz = freqForMidi(tuner.targetMidi,
          settings.a4Hz);
        var cents = Math.round(1200 *
          Math.log(hz / targetHz) / Math.LN2);
        var inTune = Math.abs(cents) <=
          settings.inTuneCents && confidence >= 500;
        tuner.stableStreak = inTune
          ? tuner.stableStreak + 1 : 0;
        tuner.last = { frequencyHz: round3(hz),
          nearestNote: noteName(nearest),
          nearestMidi: nearest,
          targetNote: noteName(tuner.targetMidi),
          targetHz: round3(targetHz), cents: cents,
          direction: cents < -settings.inTuneCents
            ? "flat" : cents > settings.inTuneCents
            ? "sharp" : "in-tune",
          inTune: inTune, confidencePermille:
            confidence,
          stableStreak: tuner.stableStreak,
          atMs: num(raw.nowMs) };
        tunerHistory.push(clone(tuner.last));
        while (tunerHistory.length > MAX_HISTORY)
          tunerHistory.shift();
      } else if (action === "tone-plan") {
        // A plan for the host oscillator, not audio.
        var noteMidi = raw.note !== undefined
          ? parseNote(raw.note) : tuner.targetMidi;
        if (noteMidi === null)
          return invalid("bad-note", raw.note,
            raw.nowMs);
        stats.tunerOps++;
        return { ok: true, action: action,
          tone: { note: noteName(noteMidi),
            frequencyHz: round3(freqForMidi(noteMidi,
              settings.a4Hz)),
            durationMs: intIn(raw.durationMs, 100,
              10000, 2000),
            delivery: "host" },
          tuner: tunerView(),
          intents: [{ type: "music-tuner",
            action: action,
            targetNote: noteName(noteMidi),
            cents: tuner.last ? tuner.last.cents
              : null,
            inTune: tuner.last ? tuner.last.inTune
              : false,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.tunerOps++;
      return { ok: true, action: action,
        tuner: tunerView(),
        intents: [{ type: "music-tuner",
          action: action,
          targetNote: noteName(tuner.targetMidi),
          cents: tuner.last ? tuner.last.cents : null,
          inTune: tuner.last ? tuner.last.inTune
            : false,
          atMs: num(raw.nowMs) }] };
    }
    // tunerView: returns the tuner view.
    function tunerView() {
      return { a4Hz: settings.a4Hz,
        inTuneCents: settings.inTuneCents,
        targetNote: noteName(tuner.targetMidi),
        targetHz: round3(freqForMidi(
          tuner.targetMidi, settings.a4Hz)),
        last: clone(tuner.last),
        readings: tunerHistory.length };
    }

    // sessionView: returns the session view.
    function sessionView() {
      if (!session) return null;
      return { state: session.state,
        pieceId: session.pieceId,
        sectionIndex: session.sectionIndex,
        date: session.date,
        elapsedMs: session.elapsedMs,
        attempts: session.attemptCount,
        bestBpm: session.bestBpm };
    }
    // sessionOp: returns the session op.
    function sessionOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "start") {
        if (session && session.state !== "done")
          return invalid("session-active", null,
            raw.nowMs);
        var piece = findPiece(raw.pieceId);
        if (!piece)
          return invalid("unknown-piece", raw.pieceId,
            raw.nowMs);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date || ""))
          return invalid("bad-date", raw.date,
            raw.nowMs);
        session = { state: "active",
          pieceId: piece.id,
          sectionIndex: intIn(raw.sectionIndex, -1,
            MAX_SECTIONS, -1),
          date: raw.date, elapsedMs: 0,
          startedAtMs: num(raw.nowMs) === null ? 0
            : Math.floor(raw.nowMs),
          attemptCount: 0, bestBpm: null };
      } else if (action === "log-attempt") {
        if (!session || session.state !== "active")
          return invalid("no-active-session", null,
            raw.nowMs);
        var bpm = intIn(raw.bpm, 0, 300, 0);
        var accuracy = intIn(raw.accuracyPermille,
          -1, 1000, -1);
        if (!bpm || accuracy < 0)
          return invalid("bad-attempt", null,
            raw.nowMs);
        seq++;
        var attempt = { id: "attempt-" + seq,
          pieceId: session.pieceId,
          sectionIndex: session.sectionIndex,
          date: session.date, bpm: bpm,
          accuracyPermille: accuracy,
          mistakes: intIn(raw.mistakes, 0, 10000, 0),
          note: oneLine(raw.note, 200) };
        attempts.push(attempt);
        while (attempts.length > MAX_ATTEMPTS)
          attempts.shift();
        session.attemptCount++;
        if (accuracy >= 900 && (session.bestBpm ===
            null || bpm > session.bestBpm))
          session.bestBpm = bpm;
        stats.sessionOps++;
        return { ok: true, action: action,
          attempt: clone(attempt),
          session: sessionView(),
          intents: [{ type: "music-session",
            action: action, pieceId: session.pieceId,
            state: session.state,
            attempts: session.attemptCount,
            bestBpm: session.bestBpm,
            atMs: num(raw.nowMs) }] };
      } else if (action === "pause" ||
          action === "resume" || action === "finish" ||
          action === "view") {
        if (!session && action !== "view")
          return invalid("no-session", null, raw.nowMs);
        if (session && action === "pause" &&
            session.state === "active") {
          if (num(raw.nowMs) !== null)
            session.elapsedMs += Math.max(0,
              Math.floor(raw.nowMs) -
              session.startedAtMs);
          session.state = "paused";
        } else if (session && action === "resume" &&
            session.state === "paused") {
          session.state = "active";
          session.startedAtMs = num(raw.nowMs) === null
            ? 0 : Math.floor(raw.nowMs);
        } else if (session && action === "finish" &&
            session.state !== "done") {
          if (session.state === "active" &&
              num(raw.nowMs) !== null)
            session.elapsedMs += Math.max(0,
              Math.floor(raw.nowMs) -
              session.startedAtMs);
          session.state = "done";
          var minutes = Math.round(
            session.elapsedMs / 60000);
          if (minutes > 0)
            minutesByDate[session.date] =
              (minutesByDate[session.date] || 0) +
              minutes;
        }
      } else if (action === "progress") {
        var piece2 = raw.pieceId
          ? findPiece(raw.pieceId) : null;
        if (raw.pieceId && !piece2)
          return invalid("unknown-piece", raw.pieceId,
            raw.nowMs);
        var own = attempts.filter(function (a) {
          return !piece2 || a.pieceId === piece2.id;
        });
        var clean = own.filter(function (a) {
          return a.accuracyPermille >= 900;
        });
        var best = clean.reduce(function (m, a) {
          return Math.max(m, a.bpm);
        }, 0);
        var totalMinutes = Object.keys(minutesByDate)
          .reduce(function (n, d) {
            return n + minutesByDate[d];
          }, 0);
        stats.sessionOps++;
        return { ok: true, action: action,
          progress: { pieceId: piece2 ? piece2.id
              : null,
            attempts: own.length,
            cleanAttempts: clean.length,
            bestCleanBpm: best || null,
            targetBpm: piece2 ? piece2.targetBpm
              : null,
            targetReached: piece2
              ? best >= piece2.targetBpm : null,
            totalMinutes: totalMinutes,
            weeklyGoalMinutes:
              settings.weeklyGoalMinutes,
            sectionsDone: piece2 ? piece2.sections
              .filter(function (s) { return s.done; })
              .length : null,
            sections: piece2 ? piece2.sections.length
              : null },
          intents: [{ type: "music-session",
            action: action,
            pieceId: piece2 ? piece2.id : null,
            state: session ? session.state : "none",
            attempts: own.length,
            bestBpm: best || null,
            atMs: num(raw.nowMs) }] };
      } else {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.sessionOps++;
      return { ok: true, action: action,
        session: sessionView(),
        intents: [{ type: "music-session",
          action: action,
          pieceId: session ? session.pieceId : null,
          state: session ? session.state : "none",
          attempts: session ? session.attemptCount : 0,
          bestBpm: session ? session.bestBpm : null,
          atMs: num(raw.nowMs) }] };
    }

    // exportMusic: exports the music.
    function exportMusic(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        text = pieces.map(function (p) {
          return p.title + " (" + p.instrument +
            ", target " + p.targetBpm + " bpm): " +
            p.sections.filter(function (s) {
              return s.done;
            }).length + "/" + p.sections.length +
            " sections done";
        }).join("\n") + (pieces.length ? "\n" : "");
      } else if (format === "csv") {
        text = "date,piece,bpm,accuracy_permille," +
          "mistakes\n" + attempts.map(function (a) {
            var p = findPiece(a.pieceId);
            return [a.date,
              (p ? p.title : a.pieceId)
                .replace(/,/g, " "),
              a.bpm, a.accuracyPermille,
              a.mistakes].join(",");
          }).join("\n") + (attempts.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ pieces: pieces,
          attempts: attempts,
          minutesByDate: minutesByDate,
          settings: settings }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "music-export",
          format: format, pieces: pieces.length,
          attempts: attempts.length,
          length: text.length, atMs: num(raw.nowMs) }] };
    }

    return {
      pieceOp: pieceOp, metronomeOp: metronomeOp,
      tunerOp: tunerOp, sessionOp: sessionOp,
      exportMusic: exportMusic,
      // view: builds the read-only view of the current state.
      // UI: music practice surface descriptor/view.
      view: function () {
        return { pieces: pieces.length,
          attempts: attempts.length,
          metronome: metroView(), tuner: tunerView(),
          session: sessionView(),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: music practice surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "music-practice",
          children: [{ kind: "col", children: [
            { kind: "label", label: pieces.length +
              " pieces, metronome " + metro.bpm +
              " bpm (" + metro.state + "), tuner " +
              noteName(tuner.targetMidi) }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapMetro = clone(metro);
        if (snapMetro.state === "running")
          snapMetro.state = "paused";
        snapMetro.nextAtMs = null;
        snapMetro.startedAtMs = null;
        var snapSession = null;
        if (session && session.state !== "done") {
          snapSession = clone(session);
          snapSession.state = "paused";
          snapSession.startedAtMs = null;
        }
        return { version: 1, pieces: clone(pieces),
          attempts: clone(attempts),
          tunerHistory: clone(tunerHistory),
          tuner: clone(tuner),
          minutesByDate: clone(minutesByDate),
          metronome: snapMetro, session: snapSession,
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.pieces) ||
            snap.pieces.length > MAX_PIECES ||
            !Array.isArray(snap.attempts) ||
            snap.attempts.length > MAX_ATTEMPTS)
          return { ok: false, error: "bad-snapshot" };
        pieces = snap.pieces.filter(isObj).map(
          function (p) {
            return { id: oneLine(p.id, 64),
              title: oneLine(p.title, 120),
              composer: oneLine(p.composer, 80),
              instrument: INSTRUMENTS.indexOf(
                p.instrument) >= 0 ? p.instrument
                : "other",
              targetBpm: intIn(p.targetBpm, 20, 300,
                100),
              beatsPerBar: intIn(p.beatsPerBar, 1, 12,
                4),
              key: oneLine(p.key, 16),
              difficulty: intIn(p.difficulty, 1, 10,
                5),
              sections: cleanSections(p.sections,
                intIn(p.targetBpm, 20, 300, 100)),
              archived: !!p.archived };
          }).filter(function (p) {
            return p.id && p.title;
          });
        attempts = snap.attempts.filter(isObj).map(
          function (a) {
            return { id: oneLine(a.id, 64),
              pieceId: oneLine(a.pieceId, 64),
              sectionIndex: intIn(a.sectionIndex, -1,
                MAX_SECTIONS, -1),
              date: /^\d{4}-\d{2}-\d{2}$/.test(a.date)
                ? a.date : "1970-01-01",
              bpm: intIn(a.bpm, 20, 300, 100),
              accuracyPermille: intIn(
                a.accuracyPermille, 0, 1000, 0),
              mistakes: intIn(a.mistakes, 0, 10000, 0),
              note: oneLine(a.note, 200) };
          }).filter(function (a) {
            return a.id && findPiece(a.pieceId);
          });
        tunerHistory = Array.isArray(snap.tunerHistory)
          ? clone(snap.tunerHistory.slice(
              -MAX_HISTORY)) : [];
        if (isObj(snap.tuner)) {
          tuner.targetMidi = intIn(
            snap.tuner.targetMidi, 12, 127, 69);
          tuner.last = isObj(snap.tuner.last)
            ? clone(snap.tuner.last) : null;
          tuner.stableStreak = intIn(
            snap.tuner.stableStreak, 0, 10000, 0);
        }
        minutesByDate = isObj(snap.minutesByDate)
          ? clone(snap.minutesByDate) : {};
        var metroPaused = false;
        if (isObj(snap.metronome)) {
          metro.bpm = intIn(snap.metronome.bpm, 20,
            300, 100);
          metro.beatsPerBar = intIn(
            snap.metronome.beatsPerBar, 1, 12, 4);
          metro.subdivision = [1, 2, 3, 4, 6].indexOf(
            snap.metronome.subdivision) >= 0
            ? snap.metronome.subdivision : 1;
          metro.accents = Array.isArray(
            snap.metronome.accents)
            ? snap.metronome.accents.slice(0, 12)
                .map(function (a) {
                  return intIn(a, 0, 2, 1);
                }) : [2, 1, 1, 1];
          metro.countInBars = intIn(
            snap.metronome.countInBars, 0, 8, 1);
          metro.swingPermille = intIn(
            snap.metronome.swingPermille, 0, 750, 0);
          metro.ramp = isObj(snap.metronome.ramp)
            ? clone(snap.metronome.ramp) : null;
          metro.bar = intIn(snap.metronome.bar, 0,
            100000, 0);
          metro.beat = intIn(snap.metronome.beat, 0,
            11, 0);
          metro.sub = intIn(snap.metronome.sub, 0, 5,
            0);
          metro.countInLeft = intIn(
            snap.metronome.countInLeft, 0, 8, 0);
          metro.beatsPlayed = intIn(
            snap.metronome.beatsPlayed, 0, 10000000,
            0);
          metro.state = snap.metronome.state ===
              "paused" ? "paused" : "stopped";
          metro.nextAtMs = null;
          metroPaused = metro.state === "paused";
        }
        session = null;
        var sessionPaused = false;
        if (isObj(snap.session) &&
            findPiece(snap.session.pieceId)) {
          session = clone(snap.session);
          session.state = "paused";
          session.startedAtMs = null;
          sessionPaused = true;
        }
        if (isObj(snap.settings)) {
          settings.a4Hz = clamp(num(snap.settings.a4Hz)
            === null ? 440 : snap.settings.a4Hz, 415,
            466);
          settings.inTuneCents = intIn(
            snap.settings.inTuneCents, 1, 50, 5);
          settings.weeklyGoalMinutes = intIn(
            snap.settings.weeklyGoalMinutes, 1, 10080,
            150);
        }
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, pieces: pieces.length,
          attempts: attempts.length,
          metronomePaused: metroPaused,
          sessionPaused: sessionPaused };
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
  return { createMusicPractice: createMusicPractice,
    parseNote: parseNote, noteName: noteName };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MusicPractice;
if (typeof globalThis !== "undefined")
  globalThis.MusicPractice = MusicPractice;
