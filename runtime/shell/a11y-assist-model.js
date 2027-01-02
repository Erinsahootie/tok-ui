// Accessibility assist model (rustos UI R52): pure
// JS, ES5. Companion to the R12 a11y settings model
// (scale/contrast/motion/focus ring): this model
// owns the magnifier (zoom, mode, lens, follow
// target, deterministic source-rect maths for a
// given screen + focus point) and the screen-reader
// speech queue (polite/assertive/status priorities,
// assertive preemption, host started/finished
// reports, pause/resume, capped history, braille
// line rendering). The host/AT owns the accessibility
// tree, speech synthesis and braille hardware: this
// model emits reader-* intents and never claims to
// speak. Announcements are user content: capped,
// control-stripped, never logged by the model, and
// pending speech never restores (a stale utterance
// after reboot would be wrong). Deterministic:
// callers pass nowMs, nothing reads a clock,
// validation never throws, caps explicit. Snapshot
// keeps magnifier/reader settings + history; the
// queue and speaking state never restore, a bad
// restore rolls back. Undo/redo covers settings.
var AccessibilityAssistModel = (function () {
  var MAX_QUEUE = 100, MAX_HISTORY = 200;
  var MAX_TEXT = 2000, MAX_HISTORY_TEXT = 500;
  var MAX_SETTINGS_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120;
  var MAG_MODES = ["full-screen", "lens", "docked"];
  var FOLLOW = ["focus", "mouse", "caret", "none"];
  var PRIORITIES = ["polite", "assertive", "status"];
  var PUNCTUATION = ["none", "some", "most", "all"];
  var VERBOSITY = ["low", "normal", "high"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "privatekey", "key",
    "token", "apikey", "credential", "credentials",
    "pin", "otp", "totp", "seed"];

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
  // Zoom snapped to quarter steps, 1..16.
  function snapZoom(v) {
    var n = num(v);
    if (n === null) return null;
    return clamp(Math.round(n * 4) / 4, 1, 16);
  }

  // createAssist: creates the assist model with validated state and
  // intents.
  function createAssist(opts) {
    opts = opts || {};
    var magnifier = { enabled: false, zoom: 2,
      mode: "full-screen", follow: "focus",
      lensWidth: 400, lensHeight: 300,
      dockedHeight: 240, invert: false,
      smoothing: true, showCrosshair: false };
    var reader = { enabled: false, voice: null,
      lang: "en", rate: 1, pitch: 1, volume: 100,
      punctuation: "some", verbosity: "normal",
      brailleEnabled: false, brailleCells: 40,
      announceHints: true };
    var queue = []; // utterances awaiting host speech
    var speaking = null; // utterance host is speaking
    var paused = false;
    var history = []; // finished/cancelled, newest last
    var position = null;
    // {app, nodeId, label, role} host-reported
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            queued: queue.length,
            speaking: !!speaking,
            magnifier: magnifier.enabled,
            reader: reader.enabled });
        } catch (e) { /* host listener bug */ }
      }
    }
    // settingsState: returns the settings state.
    function settingsState() {
      return { magnifier: clone(magnifier),
        reader: clone(reader) };
    }
    // applySettings: applies the settings.
    function applySettings(s) {
      magnifier = clone(s.magnifier);
      reader = clone(s.reader);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(settingsState());
      if (undoStack.length > MAX_SETTINGS_HISTORY)
        undoStack.shift();
      redoStack = [];
    }
    // validateMagnifier: validates the magnifier.
    function validateMagnifier(raw, prior) {
      raw = raw || {};
      var next = clone(prior);
      if (raw.enabled !== undefined)
        next.enabled = !!raw.enabled;
      if (raw.zoom !== undefined) {
        var z = snapZoom(raw.zoom);
        if (z === null) return { error: "bad-zoom" };
        next.zoom = z;
      }
      if (raw.mode !== undefined) {
        if (!inList(MAG_MODES, raw.mode))
          return { error: "bad-mode" };
        next.mode = raw.mode;
      }
      if (raw.follow !== undefined) {
        if (!inList(FOLLOW, raw.follow))
          return { error: "bad-follow" };
        next.follow = raw.follow;
      }
      var dims = [["lensWidth", 100, 4000],
        ["lensHeight", 80, 4000],
        ["dockedHeight", 60, 2000]];
      for (var i = 0; i < dims.length; i++) {
        var k = dims[i][0];
        if (raw[k] !== undefined) {
          var v = num(raw[k]);
          if (v === null || v < dims[i][1] ||
              v > dims[i][2])
            return { error: "bad-" + k };
          next[k] = Math.round(v);
        }
      }
      ["invert", "smoothing", "showCrosshair"].forEach(
        function (k) {
          if (raw[k] !== undefined) next[k] = !!raw[k];
        });
      return { magnifier: next };
    }
    // validateReader: validates the reader.
    function validateReader(raw, prior) {
      raw = raw || {};
      var next = clone(prior);
      if (raw.enabled !== undefined)
        next.enabled = !!raw.enabled;
      if (raw.voice !== undefined)
        next.voice = raw.voice === null ? null :
          clean(raw.voice, MAX_NAME);
      if (raw.voice !== undefined &&
          raw.voice !== null && !next.voice)
        return { error: "bad-voice" };
      if (raw.lang !== undefined) {
        var lang = clean(raw.lang, 35);
        if (!lang ||
            !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/
              .test(lang))
          return { error: "bad-lang" };
        next.lang = lang;
      }
      if (raw.rate !== undefined) {
        var rate = num(raw.rate);
        if (rate === null || rate < 0.5 || rate > 4)
          return { error: "bad-rate" };
        next.rate = Math.round(rate * 20) / 20;
      }
      if (raw.pitch !== undefined) {
        var pitch = num(raw.pitch);
        if (pitch === null || pitch < 0.5 || pitch > 2)
          return { error: "bad-pitch" };
        next.pitch = Math.round(pitch * 20) / 20;
      }
      if (raw.volume !== undefined) {
        var vol = num(raw.volume);
        if (vol === null || vol < 0 || vol > 100)
          return { error: "bad-volume" };
        next.volume = Math.round(vol);
      }
      if (raw.punctuation !== undefined) {
        if (!inList(PUNCTUATION, raw.punctuation))
          return { error: "bad-punctuation" };
        next.punctuation = raw.punctuation;
      }
      if (raw.verbosity !== undefined) {
        if (!inList(VERBOSITY, raw.verbosity))
          return { error: "bad-verbosity" };
        next.verbosity = raw.verbosity;
      }
      if (raw.brailleEnabled !== undefined)
        next.brailleEnabled = !!raw.brailleEnabled;
      if (raw.brailleCells !== undefined) {
        var cells = num(raw.brailleCells);
        if (cells === null || cells < 10 || cells > 80)
          return { error: "bad-braille-cells" };
        next.brailleCells = Math.round(cells);
      }
      if (raw.announceHints !== undefined)
        next.announceHints = !!raw.announceHints;
      return { reader: next };
    }
    // utteranceView: returns the utterance view.
    function utteranceView(u) { return clone(u); }
    // pushHistory: pushes the history.
    function pushHistory(u, outcome, nowMs) {
      history.push({ id: u.id,
        text: u.text.slice(0, MAX_HISTORY_TEXT),
        priority: u.priority, source: u.source,
        outcome: outcome,
        atMs: Math.round(num(nowMs) || 0) });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    // Next utterance the host should speak: assertive
    // before status before polite, FIFO within each.
    function nextInQueue() {
      var order = { assertive: 0, status: 1,
        polite: 2 };
      var best = null;
      queue.forEach(function (u) {
        if (!best ||
            order[u.priority] < order[best.priority] ||
            (order[u.priority] ===
              order[best.priority] &&
              u.queuedMs < best.queuedMs))
          best = u;
      });
      return best;
    }
    // speakIntent: returns the speak intent.
    function speakIntent(u) {
      return { type: "reader-speak", utteranceId: u.id,
        text: u.text, priority: u.priority,
        voice: reader.voice, lang: u.lang || reader.lang,
        rate: reader.rate, pitch: reader.pitch,
        volume: reader.volume,
        punctuation: reader.punctuation };
    }

    var model = {
      // magnifier: returns the magnifier.
      magnifier: function () { return clone(magnifier); },
      // reader: returns the reader.
      reader: function () { return clone(reader); },
      // setMagnifier: sets the magnifier.
      setMagnifier: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var v = validateMagnifier(patch, magnifier);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        magnifier = v.magnifier;
        emit("magnifier", null);
        return { ok: true, magnifier: clone(magnifier),
          intent: { type: "magnifier-settings",
            magnifier: clone(magnifier) } };
      },
      // Zoom step in/out by quarter steps (keys/buttons).
      zoomStep: function (steps) {
        var n = num(steps);
        if (n === null || n === 0 || Math.abs(n) > 40)
          return { ok: false, error: "bad-steps" };
        return model.setMagnifier({ enabled: true,
          zoom: magnifier.zoom + Math.round(n) * 0.25 });
      },
      // Source rect the host should scale up: viewport
      // is screen (full-screen), lens, or docked strip;
      // source = viewport / zoom, centred on the focus
      // point and clamped inside the screen.
      magnifierRect: function (screen, focus) {
        if (!screen || num(screen.width) === null ||
            num(screen.height) === null ||
            screen.width <= 0 || screen.height <= 0)
          return null;
        var sw = Math.round(screen.width);
        var sh = Math.round(screen.height);
        var viewW = magnifier.mode === "lens" ?
          Math.min(magnifier.lensWidth, sw) : sw;
        var viewH = magnifier.mode === "lens" ?
          Math.min(magnifier.lensHeight, sh) :
          magnifier.mode === "docked" ?
            Math.min(magnifier.dockedHeight, sh) : sh;
        var srcW = Math.max(1,
          Math.round(viewW / magnifier.zoom));
        var srcH = Math.max(1,
          Math.round(viewH / magnifier.zoom));
        var fx = focus && num(focus.x) !== null ?
          focus.x : sw / 2;
        var fy = focus && num(focus.y) !== null ?
          focus.y : sh / 2;
        var x = clamp(Math.round(fx - srcW / 2), 0,
          Math.max(0, sw - srcW));
        var y = clamp(Math.round(fy - srcH / 2), 0,
          Math.max(0, sh - srcH));
        return { enabled: magnifier.enabled,
          mode: magnifier.mode, zoom: magnifier.zoom,
          source: { x: x, y: y, width: srcW,
            height: srcH },
          viewport: { width: viewW, height: viewH },
          focusInside: fx >= x && fx <= x + srcW &&
            fy >= y && fy <= y + srcH };
      },
      // setReader: sets the reader.
      setReader: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var v = validateReader(patch, reader);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        reader = v.reader;
        emit("reader", null);
        return { ok: true, reader: clone(reader),
          intent: { type: "reader-settings",
            reader: clone(reader) } };
      },
      // Enqueue speech. Assertive interrupts current
      // polite/status speech (interrupt intent; the
      // interrupted utterance goes to history). Polite
      // overflow drops the oldest polite utterance;
      // assertive/status overflow is refused so alerts
      // are never silently lost.
      announce: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        if (!reader.enabled)
          return { ok: false, error: "reader-disabled" };
        var text = clean(raw.text, MAX_TEXT);
        if (!text) return { ok: false,
          error: "bad-text" };
        var priority = raw.priority || "polite";
        if (!inList(PRIORITIES, priority))
          return { ok: false, error: "bad-priority" };
        var lang = raw.lang === undefined ? null :
          clean(raw.lang, 35);
        if (raw.lang !== undefined &&
            (!lang ||
              !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/
                .test(lang)))
          return { ok: false, error: "bad-lang" };
        // Exact duplicate of the speaking/queued text
        // from the same source is a no-op (apps often
        // announce twice).
        var source = clean(raw.source, MAX_ID) ||
          "shell";
        // duplicate: returns the duplicate.
        var duplicate = (speaking &&
            speaking.text === text &&
            speaking.source === source) ||
          queue.some(function (u) {
            return u.text === text &&
              u.source === source;
          });
        if (duplicate && raw.force !== true)
          return { ok: true, duplicate: true,
            utterance: null, intents: [] };
        var now = Math.round(num(nowMs) || 0);
        seq++;
        var utterance = { id: "utt-" + seq, text: text,
          priority: priority, source: source,
          lang: lang, queuedMs: now };
        var intents = [];
        if (priority === "assertive" && speaking &&
            speaking.priority !== "assertive") {
          pushHistory(speaking, "interrupted", now);
          intents.push({ type: "reader-stop",
            utteranceId: speaking.id,
            reason: "assertive-preempt" });
          speaking = null;
        }
        if (queue.length >= MAX_QUEUE) {
          if (priority !== "polite")
            return { ok: false, error: "queue-full" };
          var oldestPolite = null;
          queue.forEach(function (u) {
            if (u.priority === "polite" &&
                (!oldestPolite ||
                  u.queuedMs < oldestPolite.queuedMs))
              oldestPolite = u;
          });
          if (!oldestPolite)
            return { ok: false, error: "queue-full" };
          queue = queue.filter(function (u) {
            return u.id !== oldestPolite.id;
          });
          pushHistory(oldestPolite, "dropped", now);
        }
        queue.push(utterance);
        // Idle + not paused: hand the head to the host
        // immediately (it reports started/finished).
        if (!speaking && !paused) {
          var next = nextInQueue();
          queue = queue.filter(function (u) {
            return u.id !== next.id;
          });
          speaking = next;
          intents.push(speakIntent(next));
        }
        emit("announce", utterance.id);
        return { ok: true,
          utterance: utteranceView(utterance),
          intents: intents,
          queued: queue.length,
          speaking: speaking ? speaking.id : null };
      },
      // reportSpeechStarted: reports the speech started.
      reportSpeechStarted: function (id, nowMs) {
        if (!speaking || speaking.id !== id)
          return { ok: false, error: "not-speaking" };
        speaking.startedMs =
          Math.round(num(nowMs) || 0);
        emit("speech-started", id);
        return { ok: true,
          utterance: utteranceView(speaking) };
      },
      // Host finished (or failed) the current
      // utterance: advance the queue.
      reportSpeechFinished: function (id, result,
          nowMs) {
        result = result || {};
        if (!speaking || speaking.id !== id)
          return { ok: false, error: "not-speaking" };
        pushHistory(speaking,
          result.ok === false ? "failed" : "spoken",
          nowMs);
        speaking = null;
        var intents = [];
        if (!paused && queue.length) {
          var next = nextInQueue();
          queue = queue.filter(function (u) {
            return u.id !== next.id;
          });
          speaking = next;
          intents.push(speakIntent(next));
        }
        emit("speech-finished", id);
        return { ok: true, intents: intents,
          speaking: speaking ? speaking.id : null,
          queued: queue.length };
      },
      // cancelSpeech: cancels the speech.
      cancelSpeech: function (id, nowMs) {
        var now = Math.round(num(nowMs) || 0);
        if (id === undefined || id === null) {
          var cancelled = queue.length +
            (speaking ? 1 : 0);
          queue.forEach(function (u) {
            pushHistory(u, "cancelled", now);
          });
          queue = [];
          var intents = [];
          if (speaking) {
            pushHistory(speaking, "cancelled", now);
            intents.push({ type: "reader-stop",
              utteranceId: speaking.id,
              reason: "cancel-all" });
            speaking = null;
          }
          emit("speech-cancel", null);
          return { ok: true, cancelled: cancelled,
            intents: intents };
        }
        if (speaking && speaking.id === id) {
          pushHistory(speaking, "cancelled", now);
          speaking = null;
          emit("speech-cancel", id);
          return { ok: true, cancelled: 1,
            intents: [{ type: "reader-stop",
              utteranceId: id, reason: "cancel" }] };
        }
        var found = null;
        queue.forEach(function (u) {
          if (u.id === id) found = u;
        });
        if (!found)
          return { ok: false,
            error: "unknown-utterance" };
        queue = queue.filter(function (u) {
          return u.id !== id;
        });
        pushHistory(found, "cancelled", now);
        emit("speech-cancel", id);
        return { ok: true, cancelled: 1, intents: [] };
      },
      // pauseSpeech: pauses the speech.
      pauseSpeech: function () {
        if (paused)
          return { ok: false, error: "already-paused" };
        paused = true;
        emit("speech-pause", null);
        return { ok: true, intent: {
          type: "reader-pause",
          utteranceId: speaking ? speaking.id : null } };
      },
      // resumeSpeech: resumes the speech.
      resumeSpeech: function (nowMs) {
        if (!paused)
          return { ok: false, error: "not-paused" };
        paused = false;
        var intents = [{ type: "reader-resume",
          utteranceId: speaking ? speaking.id : null }];
        if (!speaking && queue.length) {
          var next = nextInQueue();
          queue = queue.filter(function (u) {
            return u.id !== next.id;
          });
          speaking = next;
          intents.push(speakIntent(next));
        }
        emit("speech-resume", null);
        return { ok: true, intents: intents,
          speaking: speaking ? speaking.id : null };
      },
      // queue: queues.
      queue: function () {
        var order = { assertive: 0, status: 1,
          polite: 2 };
        return queue.slice(0).sort(function (a, b) {
          return order[a.priority] -
            order[b.priority] ||
            a.queuedMs - b.queuedMs;
        }).map(utteranceView);
      },
      // speaking: returns the speaking.
      speaking: function () {
        return speaking ? utteranceView(speaking) :
          null;
      },
      // isPaused: reports whether the paused condition holds.
      isPaused: function () { return paused; },
      // history: returns the change history.
      history: function (limit) {
        var n = num(limit) === null ? 20 :
          clamp(Math.round(limit), 1, MAX_HISTORY);
        return clone(history.slice(-n).reverse());
      },
      // Braille line for the current/last utterance:
      // plain text windowed to the cell count (host
      // translates to braille cells).
      brailleLine: function (offset) {
        if (!reader.brailleEnabled) return null;
        var text = speaking ? speaking.text :
          (history.length ?
            history[history.length - 1].text : "");
        var at = clamp(Math.round(num(offset) || 0), 0,
          Math.max(0, text.length - 1));
        return { text: text.slice(at,
            at + reader.brailleCells),
          offset: at, cells: reader.brailleCells,
          totalLength: text.length,
          hasMore: at + reader.brailleCells <
            text.length };
      },
      // Reading position is host-reported (AT tree);
      // navigation is an intent, never a tree claim.
      reportPosition: function (raw, nowMs) {
        raw = raw || {};
        var app = clean(raw.app, MAX_ID);
        var nodeId = clean(raw.nodeId, MAX_ID);
        if (!app || !nodeId)
          return { ok: false, error: "bad-position" };
        position = { app: app, nodeId: nodeId,
          label: clean(raw.label, MAX_TEXT),
          role: clean(raw.role, 64),
          atMs: Math.round(num(nowMs) || 0) };
        emit("position", nodeId);
        return { ok: true, position: clone(position) };
      },
      // position: positions.
      position: function () {
        return position ? clone(position) : null;
      },
      // requestNavigate: requests the navigate.
      requestNavigate: function (direction) {
        if (!reader.enabled)
          return { ok: false, error: "reader-disabled" };
        if (!inList(["next", "previous", "first",
            "last", "next-heading", "previous-heading",
            "next-link", "previous-link", "parent",
            "activate"], direction))
          return { ok: false, error: "bad-direction" };
        return { ok: true, intent: {
          type: "reader-navigate",
          direction: direction,
          from: position ? clone(position) : null } };
      },
      // health: returns a health summary of the model state.
      health: function () {
        var failed = history.filter(function (h) {
          return h.outcome === "failed";
        }).length;
        var score = 100 -
          Math.min(20, queue.length) -
          Math.min(20, failed * 5);
        return { score: clamp(Math.round(score), 0, 100),
          magnifierEnabled: magnifier.enabled,
          zoom: magnifier.zoom,
          readerEnabled: reader.enabled,
          speaking: speaking ? speaking.id : null,
          queued: queue.length,
          queuedAssertive: queue.filter(function (u) {
            return u.priority === "assertive";
          }).length,
          paused: paused,
          historyCount: history.length,
          failedUtterances: failed };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { health: model.health(),
          magnifier: clone(magnifier),
          reader: clone(reader) };
      },
      // view: builds the read-only view of the current state.
      // UI: a11y assist surface descriptor/view.
      view: function () {
        return { magnifier: clone(magnifier),
          reader: clone(reader),
          speaking: model.speaking(),
          queue: model.queue(),
          paused: paused,
          position: model.position(),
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
        redoStack.push(settingsState());
        applySettings(undoStack.pop());
        emit("undo", null);
        return { ok: true,
          magnifier: clone(magnifier),
          reader: clone(reader) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(settingsState());
        applySettings(redoStack.pop());
        emit("redo", null);
        return { ok: true,
          magnifier: clone(magnifier),
          reader: clone(reader) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { magnifier: clone(magnifier),
          reader: clone(reader),
          history: clone(history), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !snap.magnifier ||
            typeof snap.magnifier !== "object" ||
            !snap.reader ||
            typeof snap.reader !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        var magSecret = secretFieldIn(snap.magnifier);
        if (magSecret)
          errors.push("secret-field-refused:" +
            magSecret);
        var readerSecret = secretFieldIn(snap.reader);
        if (readerSecret)
          errors.push("secret-field-refused:" +
            readerSecret);
        var mv = validateMagnifier(snap.magnifier,
          magnifier);
        if (mv.error) errors.push(mv.error);
        var rv = validateReader(snap.reader, reader);
        if (rv.error) errors.push(rv.error);
        var nextHistory = [];
        var rawHistory = snap.history || [];
        if (!(rawHistory instanceof Array)) {
          errors.push("bad-history");
          rawHistory = [];
        }
        if (rawHistory.length > MAX_HISTORY)
          errors.push("too-much-history");
        rawHistory.slice(-MAX_HISTORY).forEach(
          function (raw, i) {
            if (!raw || typeof raw !== "object" ||
                !clean(raw.text, MAX_HISTORY_TEXT)) {
              errors.push("bad-history:" + i);
              return;
            }
            nextHistory.push({
              id: clean(raw.id, MAX_ID) || "utt-0",
              text: clean(raw.text, MAX_HISTORY_TEXT),
              priority: inList(PRIORITIES,
                raw.priority) ? raw.priority : "polite",
              source: clean(raw.source, MAX_ID) ||
                "shell",
              outcome: inList(["spoken", "failed",
                "cancelled", "interrupted", "dropped"],
                raw.outcome) ? raw.outcome : "spoken",
              atMs: Math.round(num(raw.atMs) || 0) });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        magnifier = mv.magnifier;
        reader = rv.reader;
        history = nextHistory;
        // Pending speech and position never restore.
        queue = [];
        speaking = null;
        paused = false;
        position = null;
        seq = Math.max(seq, Math.round(num(snap.seq) ||
          0));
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

  return { createAssist: createAssist,
    MAG_MODES: MAG_MODES.slice(0),
    FOLLOW: FOLLOW.slice(0),
    PRIORITIES: PRIORITIES.slice(0),
    snapZoom: snapZoom };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = AccessibilityAssistModel;
if (typeof globalThis !== "undefined")
  globalThis.AccessibilityAssistModel =
    AccessibilityAssistModel;
