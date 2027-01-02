// Voice control command model (tok-ui 0.99.24):
// pure JS, ES5, require()s nothing. HOST SPEECH
// SEAM ONLY: this model never opens a microphone,
// records no audio and recognises no speech. The
// host owns capture and recognition; it reports a
// wake event or a transcript (plain text) and
// answers voice-* intents -- start/stop listening,
// run this command action, speak this feedback.
// Voice-recorder (R30) records, a11y-assist (R52)
// speaks; this is the command grammar between
// them: registered phrases, deterministic matching
// (exact, then one trailing-slot capture), a
// confidence floor, confirmation for destructive
// commands, listening timeout on the caller clock.
// Transcripts are capped, history is opt-out and
// never snapshots; listening/pending state never
// restores. Validation never throws, caps
// explicit, secret-shaped actions refused.
var VoiceControl = (function () {
  var MAX_COMMANDS = 128;
  var MAX_PHRASES = 8;
  var MAX_HISTORY = 20;
  var MAX_TEXT = 256;
  var MODES = ["push-to-talk", "wake-phrase",
    "manual"];
  var YES = ["yes", "yeah", "confirm", "do it",
    "ok", "okay"];
  var NO = ["no", "cancel", "stop", "never mind",
    "nope"];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var DEFAULT_COMMANDS = [
    { id: "open-launcher",
      phrases: ["open launcher", "show apps",
        "open apps"],
      action: { kind: "open-surface",
        surface: "launcher" } },
    { id: "open-settings",
      phrases: ["open settings", "show settings"],
      action: { kind: "open-surface",
        surface: "settings" } },
    { id: "open-app",
      phrases: ["open *", "launch *", "start *"],
      action: { kind: "launch-app" } },
    { id: "go-back",
      phrases: ["go back", "back"],
      action: { kind: "navigate", direction: "back" } },
    { id: "scroll-down",
      phrases: ["scroll down"],
      action: { kind: "scroll", direction: "down" } },
    { id: "scroll-up",
      phrases: ["scroll up"],
      action: { kind: "scroll", direction: "up" } },
    { id: "activate",
      phrases: ["activate", "select", "press enter"],
      action: { kind: "activate-focused" } },
    { id: "lock-screen",
      phrases: ["lock screen", "lock the screen"],
      action: { kind: "lock-screen" },
      confirmRequired: true }
  ];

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
  // Phrase normalisation is the matching contract:
  // case, punctuation and runs of space never
  // change which command a transcript means.
  function normalizePhrase(v) {
    return text(v, MAX_TEXT).toLowerCase()
      .replace(/[^a-z0-9* ]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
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
  // cloneAction: returns the clone action.
  function cloneAction(a) {
    var out = {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      out[k] = Array.isArray(v) ? v.slice()
        : isObj(v) ? cloneAction(v) : v;
    });
    return out;
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var out = { enabled: true, mode: "push-to-talk",
      language: "en", wakePhrase: "hey shell",
      minConfidence: 0.5, listenTimeoutMs: 8000,
      confirmTimeoutMs: 10000, keepHistory: true,
      speakFeedback: true };
    if (base) Object.keys(out).forEach(function (k) {
      out[k] = base[k];
    });
    if (raw === undefined)
      return { settings: out, errors: [] };
    if (!isObj(raw) || hasSecret(raw, 0))
      return { settings: null,
        errors: ["bad-settings"] };
    var errors = [];
    Object.keys(raw).forEach(function (k) {
      var v = raw[k];
      if (k === "enabled" || k === "keepHistory" ||
          k === "speakFeedback") {
        if (typeof v === "boolean") out[k] = v;
        else errors.push("bad-" + k);
      } else if (k === "mode") {
        if (MODES.indexOf(v) >= 0) out.mode = v;
        else errors.push("bad-mode");
      } else if (k === "language") {
        if (typeof v === "string" &&
            /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(v))
          out.language = v;
        else errors.push("bad-language");
      } else if (k === "wakePhrase") {
        var w = normalizePhrase(v);
        if (w && w.length <= 48) out.wakePhrase = w;
        else errors.push("bad-wake-phrase");
      } else if (k === "minConfidence") {
        if (num(v) !== null && v >= 0 && v <= 1)
          out.minConfidence = v;
        else errors.push("out-of-range:" + k);
      } else if (k === "listenTimeoutMs" ||
          k === "confirmTimeoutMs") {
        if (num(v) !== null && v >= 1000 &&
            v <= 120000)
          out[k] = Math.floor(v);
        else errors.push("out-of-range:" + k);
      } else errors.push("unknown-setting:" + k);
    });
    return { settings: errors.length ? null : out,
      errors: errors };
  }

  // createVoiceControl: creates the voice control model with validated
  // state and intents.
  function createVoiceControl(opts) {
    opts = isObj(opts) ? opts : {};
    var checked = validateSettings(opts.settings,
      null);
    var settings = checked.settings ||
      validateSettings(undefined, null).settings;
    var commands = Object.create(null);
    var order = [];
    var phraseOwner = Object.create(null);
    var state = "idle"; // idle|listening|confirming
    var listenSinceMs = null;
    var pending = null; // {commandId, argument,
                        //  sinceMs}
    var history = [];   // {text, matched, atMs}
    var stats = { matched: 0, noMatch: 0,
      confirmed: 0, declined: 0, timeouts: 0,
      wakes: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneCommand: returns the clone command.
    function cloneCommand(c) {
      return { id: c.id, phrases: c.phrases.slice(),
        action: cloneAction(c.action),
        confirmRequired: c.confirmRequired,
        enabled: c.enabled, builtin: c.builtin };
    }
    // normalizeCommand: normalizes the command.
    function normalizeCommand(raw, builtin) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var id = text(raw.id, 64);
      if (!id || !/^[a-z][a-z0-9-]*$/.test(id))
        return null;
      var phrases = [];
      (Array.isArray(raw.phrases) ? raw.phrases : [])
        .slice(0, MAX_PHRASES).forEach(function (p) {
          var n = normalizePhrase(p);
          // A slot is only ever trailing: "open *".
          if (n && phrases.indexOf(n) < 0 &&
              (n.indexOf("*") < 0 ||
                n.slice(-2) === " *"))
            phrases.push(n);
        });
      if (!phrases.length) return null;
      var action = isObj(raw.action)
        ? cloneAction(raw.action)
        : { kind: "command", id: id };
      if (!text(action.kind, 64)) return null;
      return { id: id, phrases: phrases,
        action: action,
        confirmRequired: !!raw.confirmRequired,
        enabled: raw.enabled !== false,
        builtin: !!builtin };
    }
    // addCommand: adds the command.
    function addCommand(raw, builtin) {
      var c = normalizeCommand(raw, builtin);
      if (!c) return { ok: false,
        error: "bad-command" };
      if (commands[c.id])
        return { ok: false, error: "duplicate-id",
          id: c.id };
      if (order.length >= MAX_COMMANDS)
        return { ok: false, error: "too-many-commands",
          cap: MAX_COMMANDS };
      for (var i = 0; i < c.phrases.length; i++) {
        var owner = phraseOwner[c.phrases[i]];
        if (owner && owner !== c.id)
          return { ok: false,
            error: "phrase-conflict",
            phrase: c.phrases[i], owner: owner };
      }
      commands[c.id] = c;
      order.push(c.id);
      c.phrases.forEach(function (p) {
        phraseOwner[p] = c.id;
      });
      return { ok: true, command: cloneCommand(c) };
    }
    if (opts.defaults !== false)
      DEFAULT_COMMANDS.forEach(function (c) {
        addCommand(c, true);
      });

    // registerCommand: registers the command.
    function registerCommand(raw) {
      var r = addCommand(raw, false);
      if (r.ok) emit({ event: "voice-command-added",
        id: r.command.id });
      return r;
    }
    // removeCommand: removes the command.
    function removeCommand(id) {
      var c = commands[id];
      if (!c)
        return { ok: false, error: "unknown-command" };
      c.phrases.forEach(function (p) {
        delete phraseOwner[p];
      });
      delete commands[id];
      order = order.filter(function (o) {
        return o !== id;
      });
      if (pending && pending.commandId === id)
        pending = null;
      return { ok: true, id: id };
    }
    // setSettings: applies validated settings.
    function setSettings(raw) {
      var v = validateSettings(raw, settings);
      if (!v.settings)
        return { ok: false, errors: v.errors };
      settings = v.settings;
      var intents = [];
      if (!settings.enabled && state !== "idle") {
        state = "idle";
        pending = null;
        listenSinceMs = null;
        intents.push({ type: "voice-listen-stop",
          reason: "disabled" });
      }
      if (!settings.keepHistory) history = [];
      return { ok: true, settings: view().settings,
        intents: intents };
    }

    // startListening: starts the listening.
    function startListening(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      if (nowMs === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (!settings.enabled)
        return { ok: false, error: "disabled",
          intents: [] };
      if (state === "listening")
        return { ok: true, already: true, intents: [] };
      var source = text(raw.source, 32) || "manual";
      // Wake mode means the host heard the wake
      // phrase; a bare manual start is refused so
      // the privacy posture the user picked holds.
      // Push-to-talk/manual accept their own source.
      var allowed = settings.mode === "wake-phrase"
        ? source === "wake"
        : source === settings.mode ||
          source === "manual";
      if (!allowed)
        return { ok: false, error: "wrong-source",
          mode: settings.mode, intents: [] };
      state = "listening";
      listenSinceMs = nowMs;
      emit({ event: "voice-listening" });
      return { ok: true, state: state, intents: [{
        type: "voice-listen-start",
        language: settings.language,
        wakePhrase: settings.mode === "wake-phrase"
          ? settings.wakePhrase : null,
        timeoutMs: settings.listenTimeoutMs,
        atMs: nowMs }] };
    }
    // stopListening: stops the listening.
    function stopListening(reason, nowMs) {
      var was = state;
      state = "idle";
      listenSinceMs = null;
      pending = null;
      if (was === "idle")
        return { ok: true, wasListening: false,
          intents: [] };
      return { ok: true, wasListening: true,
        intents: [{ type: "voice-listen-stop",
          reason: text(reason, 32) || "manual",
          atMs: num(nowMs) }] };
    }
    // The host's wake detector fired; the model
    // only checks posture and opens the window.
    function reportWake(raw) {
      raw = isObj(raw) ? raw : {};
      var confidence = num(raw.confidence);
      if (settings.mode !== "wake-phrase")
        return { ok: false, error: "wrong-mode",
          intents: [] };
      if (confidence !== null &&
          confidence < settings.minConfidence)
        return { ok: true, ignored: "low-confidence",
          intents: [] };
      stats.wakes++;
      return startListening({ source: "wake",
        nowMs: raw.nowMs });
    }

    // matchTranscript: matches the transcript.
    function matchTranscript(normalized) {
      // Exact phrases first, in registration order.
      for (var i = 0; i < order.length; i++) {
        var c = commands[order[i]];
        if (c.enabled &&
            c.phrases.indexOf(normalized) >= 0)
          return { command: c, argument: null,
            via: "exact" };
      }
      // Then trailing-slot phrases, longest prefix
      // wins so "open settings" the exact command
      // and "open *" never fight ambiguously.
      var best = null;
      order.forEach(function (id) {
        var c = commands[id];
        if (!c.enabled) return;
        c.phrases.forEach(function (p) {
          if (p.slice(-2) !== " *") return;
          var prefix = p.slice(0, -1); // keeps space
          if (normalized.indexOf(prefix) === 0) {
            var argument = normalized
              .slice(prefix.length)
              .replace(/^\s+|\s+$/g, "");
            if (argument &&
                (!best ||
                  prefix.length > best.prefixLength))
              best = { command: c,
                argument: argument, via: "slot",
                prefixLength: prefix.length };
          }
        });
      });
      return best;
    }
    // commandIntent: returns the command intent.
    function commandIntent(c, argument, nowMs) {
      var action = cloneAction(c.action);
      if (argument !== null)
        action.argument = argument;
      return { type: "voice-command",
        commandId: c.id, action: action,
        argument: argument, atMs: nowMs };
    }
    // speakIntent: returns the speak intent.
    function speakIntent(message, nowMs) {
      if (!settings.speakFeedback) return null;
      return { type: "voice-speak",
        text: text(message, MAX_TEXT),
        language: settings.language, atMs: nowMs };
    }

    // Host-reported transcript. Interim results are
    // view-only; a final result is matched once.
    function reportTranscript(raw) {
      raw = isObj(raw) ? raw : {};
      var nowMs = num(raw.nowMs);
      var heard = normalizePhrase(raw.text);
      if (nowMs === null || !heard)
        return { ok: false, error: "bad-transcript",
          intents: [] };
      if (state === "idle")
        return { ok: false, error: "not-listening",
          intents: [] };
      if (!raw.final)
        return { ok: true, interim: heard,
          intents: [] };
      var confidence = num(raw.confidence);
      var intents = [];

      if (state === "confirming" && pending) {
        var c0 = commands[pending.commandId];
        state = "idle";
        listenSinceMs = null;
        var arg0 = pending.argument;
        pending = null;
        if (YES.indexOf(heard) >= 0 && c0) {
          stats.confirmed++;
          stats.matched++;
          intents.push(commandIntent(c0, arg0, nowMs));
          return { ok: true, matched: c0.id,
            confirmed: true, intents: intents };
        }
        stats.declined++;
        intents.push({ type: "voice-no-match",
          reason: "declined", text: heard,
          atMs: nowMs });
        var s0 = speakIntent("Cancelled", nowMs);
        if (s0) intents.push(s0);
        return { ok: true, matched: null,
          declined: true, intents: intents };
      }

      state = "idle";
      listenSinceMs = null;
      if (settings.keepHistory) {
        history.push({ text: heard, atMs: nowMs,
          matched: null });
        if (history.length > MAX_HISTORY)
          history.splice(0,
            history.length - MAX_HISTORY);
      }
      if (confidence !== null &&
          confidence < settings.minConfidence) {
        stats.noMatch++;
        intents.push({ type: "voice-no-match",
          reason: "low-confidence", text: heard,
          confidence: clamp(confidence, 0, 1),
          atMs: nowMs });
        var s1 = speakIntent(
          "I did not catch that", nowMs);
        if (s1) intents.push(s1);
        return { ok: true, matched: null,
          intents: intents };
      }
      var match = matchTranscript(heard);
      if (!match) {
        stats.noMatch++;
        intents.push({ type: "voice-no-match",
          reason: "unknown-phrase", text: heard,
          atMs: nowMs });
        var s2 = speakIntent(
          "No command for " + heard, nowMs);
        if (s2) intents.push(s2);
        return { ok: true, matched: null,
          intents: intents };
      }
      if (settings.keepHistory && history.length)
        history[history.length - 1].matched =
          match.command.id;
      if (match.command.confirmRequired) {
        state = "confirming";
        listenSinceMs = nowMs;
        pending = { commandId: match.command.id,
          argument: match.argument, sinceMs: nowMs };
        intents.push({ type: "voice-confirm-request",
          commandId: match.command.id,
          prompt: "Say yes to " +
            match.command.id.replace(/-/g, " "),
          timeoutMs: settings.confirmTimeoutMs,
          atMs: nowMs });
        var s3 = speakIntent("Say yes to " +
          match.command.id.replace(/-/g, " "),
          nowMs);
        if (s3) intents.push(s3);
        // Confirmation needs the host listening
        // again for the yes/no.
        intents.push({ type: "voice-listen-start",
          language: settings.language,
          wakePhrase: null,
          timeoutMs: settings.confirmTimeoutMs,
          atMs: nowMs });
        return { ok: true, matched: match.command.id,
          needsConfirm: true, intents: intents };
      }
      stats.matched++;
      intents.push(commandIntent(match.command,
        match.argument, nowMs));
      emit({ event: "voice-matched",
        id: match.command.id });
      return { ok: true, matched: match.command.id,
        argument: match.argument, via: match.via,
        intents: intents };
    }
    // reportError: reports the error.
    function reportError(raw) {
      raw = isObj(raw) ? raw : {};
      var stopped = stopListening("host-error",
        raw.nowMs);
      return { ok: true,
        error: text(raw.error, 64) || "host-error",
        intents: stopped.intents };
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      var at = num(nowMs);
      if (at === null)
        return { ok: false, error: "bad-time",
          intents: [] };
      if (state === "listening" &&
          listenSinceMs !== null &&
          at - listenSinceMs >=
            settings.listenTimeoutMs) {
        stats.timeouts++;
        return stopListening("timeout", at);
      }
      if (state === "confirming" && pending &&
          at - pending.sinceMs >=
            settings.confirmTimeoutMs) {
        stats.timeouts++;
        stats.declined++;
        return stopListening("confirm-timeout", at);
      }
      return { ok: true, state: state, intents: [] };
    }

    // view: builds the read-only view of the current state.
    // UI: voice control surface descriptor/view.
    function view() {
      var s = {};
      Object.keys(settings).forEach(function (k) {
        s[k] = settings[k];
      });
      return { settings: s, state: state,
        commands: order.map(function (id) {
          return cloneCommand(commands[id]);
        }),
        pending: pending
          ? { commandId: pending.commandId } : null,
        history: history.slice(),
        stats: { matched: stats.matched,
          noMatch: stats.noMatch,
          confirmed: stats.confirmed,
          declined: stats.declined,
          timeouts: stats.timeouts,
          wakes: stats.wakes } };
    }

    return {
      registerCommand: registerCommand,
      removeCommand: removeCommand,
      setSettings: setSettings,
      startListening: startListening,
      // stopListening: stops the listening.
      stopListening: function (raw) {
        raw = isObj(raw) ? raw : {};
        return stopListening(raw.reason, raw.nowMs);
      },
      reportWake: reportWake,
      reportTranscript: reportTranscript,
      reportError: reportError,
      tick: tick,
      // clearHistory: clears the history.
      clearHistory: function () {
        var n = history.length;
        history = [];
        return { ok: true, cleared: n };
      },
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: voice control surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: settings.enabled
            ? "Voice control " + state + " (" +
              settings.mode + ")"
            : "Voice control off",
          dim: !settings.enabled }];
        kids.push({ kind: "button",
          id: "voice:listen",
          label: state === "idle"
            ? "Start listening" : "Stop listening",
          icon: "bell", ghost: true,
          disabled: !settings.enabled,
          tooltip: "Host speech seam, no recording" });
        order.slice(0, 8).forEach(function (id) {
          var c = commands[id];
          kids.push({ kind: "label",
            label: c.phrases[0] + " -> " + c.id,
            dim: !c.enabled });
        });
        return { kind: "panel", id: "voice-control",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          settings: view().settings,
          // Only custom commands persist; builtins
          // come from code so they can evolve.
          commands: order.filter(function (id) {
            return !commands[id].builtin;
          }).map(function (id) {
            return cloneCommand(commands[id]);
          }),
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var v = validateSettings(snap.settings, null);
        if (!v.settings)
          return { ok: false, errors: v.errors };
        settings = v.settings;
        // Rebuild: builtins from code, custom from
        // the snapshot, conflicts dropped by name.
        commands = Object.create(null);
        order = [];
        phraseOwner = Object.create(null);
        DEFAULT_COMMANDS.forEach(function (c) {
          addCommand(c, true);
        });
        var dropped = 0;
        (Array.isArray(snap.commands)
          ? snap.commands : [])
          .slice(0, MAX_COMMANDS)
          .forEach(function (raw) {
            if (!addCommand(raw, false).ok) dropped++;
          });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        // Never restore listening, a pending
        // confirmation or transcript history.
        state = "idle";
        pending = null;
        listenSinceMs = null;
        history = [];
        return { ok: true, dropped: dropped,
          commands: order.length };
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

  return { createVoiceControl: createVoiceControl,
    MODES: MODES.slice(),
    MAX_COMMANDS: MAX_COMMANDS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VoiceControl;
if (typeof globalThis !== "undefined")
  globalThis.VoiceControl = VoiceControl;
