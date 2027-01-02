// Media player queue/seek model (rustos UI R17): pure
// JS, ES5. Queue, play order (repeat/shuffle), position,
// seek, volume. No decoding, no audio/video claim: the
// host owns the player and applies {type:"media"}
// intents; it reports buffered/ended back. Caller time
// (tick(nowMs) advances position), validation never
// throws, caps explicit. Shuffle is a seeded LCG
// Fisher-Yates, so the same seed + queue = same order.
// Snapshot restores paused -- never auto-plays.
var MediaPlayerModel = (function () {
  var MAX_QUEUE = 256, MAX_TITLE = 120, MAX_ID = 64;
  var MAX_DURATION = 86400000; // 24h
  var REPEATS = ["off", "all", "one"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "").replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // createMediaPlayer: creates the media player model with validated
  // state and intents.
  function createMediaPlayer(opts) {
    opts = opts || {};
    var queue = [];      // items in queue order
    var order = [];      // ids in play order
    var currentId = null;
    var state = "idle";  // idle|playing|paused|stopped|ended
    var positionMs = 0, bufferedMs = 0, rate = 1;
    var lastTickMs = null;
    var repeat = REPEATS.indexOf(opts.repeat) >= 0 ?
      opts.repeat : "off";
    var shuffle = false, shuffleSeed = 1;
    var volume = clamp(Math.round(num(opts.volume) === null ?
      70 : opts.volume), 0, 100);
    var muted = false, volumeBeforeMute = volume;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, state: state,
          currentId: currentId, positionMs: positionMs });
    }
    // item: returns the item.
    function item(id) {
      for (var i = 0; i < queue.length; i++)
        if (queue[i].id === id) return queue[i];
      return null;
    }
    // validate: validates.
    function validate(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var title = clean(raw.title, MAX_TITLE);
      if (!id) return { error: "bad-id" };
      if (!title) return { error: "bad-title" };
      var dur = num(raw.durationMs);
      if (dur === null || dur < 0 || dur > MAX_DURATION)
        return { error: "bad-duration" };
      var kind = raw.kind === "video" ? "video" : "audio";
      return { item: { id: id, title: title,
        artist: clean(raw.artist, MAX_TITLE) || "",
        kind: kind, durationMs: Math.round(dur),
        src: clean(raw.src, 512) || "" } };
    }
    // rebuildOrder: orders the rebuild.
    function rebuildOrder() {
      order = queue.map(function (q) { return q.id; });
      if (!shuffle) return;
      var s = shuffleSeed >>> 0 || 1;
      // rnd: returns the rnd.
      function rnd() { // LCG, deterministic
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      }
      for (var i = order.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var t = order[i]; order[i] = order[j]; order[j] = t;
      }
      // Current stays first so toggling shuffle mid-track
      // never replays or skips what is playing.
      if (currentId) {
        var at = order.indexOf(currentId);
        if (at > 0) { order.splice(at, 1); order.unshift(currentId); }
      }
    }
    // intent: returns the intent.
    function intent(action, extra) {
      var it = { type: "media", action: action,
        id: currentId, positionMs: Math.round(positionMs) };
      if (extra) for (var k in extra) it[k] = extra[k];
      return it;
    }
    // load: loads state from the host or a snapshot.
    function load(id, autoplay) {
      currentId = id; positionMs = 0; bufferedMs = 0;
      lastTickMs = null;
      state = autoplay ? "playing" : "paused";
      emit("load");
      return { ok: true, intent: intent(
        autoplay ? "play" : "load",
        { src: item(id) ? item(id).src : "" }) };
    }
    // step: steps.
    function step(dir, autoplay) {
      if (!order.length) return { ok: false, error: "empty" };
      var at = order.indexOf(currentId);
      var next = at + dir;
      if (next >= order.length) {
        if (repeat !== "all")
          return { ok: false, error: "end-of-queue" };
        next = 0;
      }
      if (next < 0) {
        if (repeat !== "all")
          return { ok: false, error: "start-of-queue" };
        next = order.length - 1;
      }
      return load(order[next],
        autoplay !== undefined ? autoplay :
          state === "playing");
    }
    // ended: returns the ended.
    function ended() {
      var cur = item(currentId);
      if (cur) positionMs = cur.durationMs;
      if (repeat === "one" && currentId)
        return load(currentId, true);
      var r = step(1, true);
      if (r.ok) return r;
      state = "ended"; lastTickMs = null; emit("ended");
      return { ok: true, ended: true,
        intent: intent("stop") };
    }

    var model = {
      // enqueue: returns the enqueue.
      enqueue: function (raw) {
        var v = validate(raw);
        if (v.error) return { ok: false, error: v.error };
        if (item(v.item.id))
          return { ok: false, error: "duplicate-id" };
        if (queue.length >= MAX_QUEUE)
          return { ok: false, error: "queue-full" };
        queue.push(v.item); rebuildOrder(); emit("queue");
        return { ok: true, id: v.item.id };
      },
      // enqueueNext: returns the enqueue next.
      enqueueNext: function (raw) {
        var r = model.enqueue(raw);
        if (!r.ok) return r;
        var at = queue.length - 1;
        var cur = -1, i;
        for (i = 0; i < queue.length; i++)
          if (queue[i].id === currentId) cur = i;
        if (cur >= 0 && at > cur + 1) {
          var it = queue.splice(at, 1)[0];
          queue.splice(cur + 1, 0, it);
        }
        rebuildOrder(); emit("queue");
        return r;
      },
      // remove: removes.
      remove: function (id) {
        var at = -1, i;
        for (i = 0; i < queue.length; i++)
          if (queue[i].id === id) at = i;
        if (at < 0) return { ok: false, error: "unknown-id" };
        queue.splice(at, 1);
        var wasCurrent = id === currentId;
        rebuildOrder();
        if (wasCurrent) {
          currentId = null; positionMs = 0; bufferedMs = 0;
          state = "idle"; lastTickMs = null;
        }
        emit("queue");
        return { ok: true, wasCurrent: wasCurrent,
          intent: wasCurrent ? intent("stop") : null };
      },
      // move: moves.
      move: function (id, toIndex) {
        var at = -1, i;
        for (i = 0; i < queue.length; i++)
          if (queue[i].id === id) at = i;
        if (at < 0 || num(toIndex) === null)
          return { ok: false, error: "unknown-id" };
        var to = clamp(Math.round(toIndex), 0, queue.length - 1);
        var it = queue.splice(at, 1)[0];
        queue.splice(to, 0, it); rebuildOrder(); emit("queue");
        return { ok: true, index: to };
      },
      // clearUpcoming: clears the upcoming.
      clearUpcoming: function () {
        if (!currentId) { queue = []; }
        else queue = queue.filter(function (q) {
          return q.id === currentId; });
        rebuildOrder(); emit("queue");
        return { ok: true, kept: queue.length };
      },
      // play: plays.
      play: function (id) {
        if (id !== undefined) {
          if (!item(id))
            return { ok: false, error: "unknown-id" };
          if (id !== currentId) return load(id, true);
        }
        if (!currentId) {
          if (!order.length)
            return { ok: false, error: "empty" };
          return load(order[0], true);
        }
        if (state === "ended") positionMs = 0;
        state = "playing"; lastTickMs = null; emit("play");
        return { ok: true, intent: intent("play") };
      },
      // pause: pauses.
      pause: function () {
        if (state !== "playing")
          return { ok: false, error: "not-playing" };
        state = "paused"; lastTickMs = null; emit("pause");
        return { ok: true, intent: intent("pause") };
      },
      // toggle: toggles.
      toggle: function () {
        return state === "playing" ?
          model.pause() : model.play();
      },
      // stop: stops.
      stop: function () {
        state = "stopped"; positionMs = 0; lastTickMs = null;
        emit("stop");
        return { ok: true, intent: intent("stop") };
      },
      // next: returns the next entry.
      next: function () { return step(1); },
      // previous: returns the previous.
      previous: function () {
        // Convention: >3s in, previous restarts the track.
        if (currentId && positionMs > 3000) {
          positionMs = 0; emit("seek");
          return { ok: true, restarted: true,
            intent: intent("seek") };
        }
        return step(-1);
      },
      // noteEnded: returns the note ended.
      noteEnded: function () {
        if (!currentId) return { ok: false, error: "idle" };
        return ended();
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        if (num(nowMs) === null)
          return { ok: false, error: "bad-time" };
        if (state === "playing" && lastTickMs !== null &&
            nowMs > lastTickMs) {
          positionMs += (nowMs - lastTickMs) * rate;
          var cur = item(currentId);
          if (cur && cur.durationMs > 0 &&
              positionMs >= cur.durationMs) {
            lastTickMs = nowMs;
            var r = ended();
            return { ok: true, positionMs: positionMs,
              intent: r.intent || null, ended: !!r.ended };
          }
        }
        lastTickMs = nowMs;
        return { ok: true, positionMs: Math.round(positionMs) };
      },
      // seekTo: seeks in the to.
      seekTo: function (ms) {
        var cur = item(currentId);
        if (!cur) return { ok: false, error: "idle" };
        if (num(ms) === null)
          return { ok: false, error: "bad-position" };
        if (!cur.durationMs)
          return { ok: false, error: "unknown-duration" };
        positionMs = clamp(Math.round(ms), 0, cur.durationMs);
        if (state === "ended" && positionMs < cur.durationMs)
          state = "paused";
        emit("seek");
        return { ok: true, positionMs: positionMs,
          intent: intent("seek") };
      },
      // seekBy: seeks in the by.
      seekBy: function (deltaMs) {
        if (num(deltaMs) === null)
          return { ok: false, error: "bad-position" };
        return model.seekTo(positionMs + deltaMs);
      },
      // seekFraction: seeks in the fraction.
      seekFraction: function (f) {
        var cur = item(currentId);
        if (!cur || !cur.durationMs)
          return { ok: false, error: "unknown-duration" };
        if (num(f) === null)
          return { ok: false, error: "bad-position" };
        return model.seekTo(clamp(f, 0, 1) * cur.durationMs);
      },
      // setBuffered: sets the buffered.
      setBuffered: function (ms) {
        var cur = item(currentId);
        if (!cur || num(ms) === null)
          return { ok: false, error: "bad-position" };
        bufferedMs = clamp(Math.round(ms), 0,
          cur.durationMs || Math.round(ms));
        return { ok: true, bufferedMs: bufferedMs };
      },
      // setRate: sets the rate.
      setRate: function (r) {
        if (num(r) === null || r < 0.25 || r > 2)
          return { ok: false, error: "bad-rate" };
        rate = Math.round(r * 100) / 100; emit("rate");
        return { ok: true, rate: rate,
          intent: intent("rate", { rate: rate }) };
      },
      // setRepeat: sets the repeat.
      setRepeat: function (r) {
        if (REPEATS.indexOf(r) < 0)
          return { ok: false, error: "bad-repeat" };
        repeat = r; emit("repeat");
        return { ok: true, repeat: repeat };
      },
      // cycleRepeat: repeats the cycle.
      cycleRepeat: function () {
        return model.setRepeat(REPEATS[
          (REPEATS.indexOf(repeat) + 1) % REPEATS.length]);
      },
      // setShuffle: sets the shuffle.
      setShuffle: function (on, seed) {
        shuffle = !!on;
        if (num(seed) !== null) shuffleSeed = seed >>> 0 || 1;
        rebuildOrder(); emit("shuffle");
        return { ok: true, shuffle: shuffle,
          order: order.slice(0) };
      },
      // setVolume: sets the volume.
      setVolume: function (v) {
        if (num(v) === null)
          return { ok: false, error: "bad-volume" };
        volume = clamp(Math.round(v), 0, 100);
        if (volume > 0) muted = false;
        emit("volume");
        return { ok: true, volume: volume, muted: muted,
          intent: intent("volume",
            { volume: muted ? 0 : volume }) };
      },
      // toggleMute: toggles the mute.
      toggleMute: function () {
        if (muted) { muted = false; volume = volumeBeforeMute; }
        else { volumeBeforeMute = volume || 70; muted = true; }
        emit("volume");
        return { ok: true, volume: volume, muted: muted,
          intent: intent("volume",
            { volume: muted ? 0 : volume }) };
      },
      // view: builds the read-only view of the current state.
      // UI: media player surface descriptor/view.
      view: function () {
        var cur = item(currentId);
        var dur = cur ? cur.durationMs : 0;
        return { state: state, current: cur ?
            { id: cur.id, title: cur.title,
              artist: cur.artist, kind: cur.kind,
              durationMs: dur } : null,
          positionMs: Math.round(positionMs),
          bufferedMs: bufferedMs, durationMs: dur,
          fraction: dur ? positionMs / dur : 0,
          remainingMs: dur ?
            Math.max(0, dur - Math.round(positionMs)) : 0,
          rate: rate, repeat: repeat, shuffle: shuffle,
          volume: volume, muted: muted,
          queue: queue.map(function (q) {
            return { id: q.id, title: q.title,
              artist: q.artist, kind: q.kind,
              durationMs: q.durationMs,
              isCurrent: q.id === currentId }; }),
          order: order.slice(0) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { queue: queue.map(function (q) {
            return { id: q.id, title: q.title,
              artist: q.artist, kind: q.kind,
              durationMs: q.durationMs, src: q.src }; }),
          currentId: currentId,
          positionMs: Math.round(positionMs),
          repeat: repeat, shuffle: shuffle,
          shuffleSeed: shuffleSeed, volume: volume,
          muted: muted, rate: rate };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], list = snap.queue || [], i;
        queue = []; currentId = null; state = "idle";
        positionMs = 0; bufferedMs = 0; lastTickMs = null;
        for (i = 0; i < list.length; i++) {
          var r = model.enqueue(list[i]);
          if (!r.ok) errors.push(r.error + ":" + i);
        }
        if (snap.currentId && item(snap.currentId)) {
          currentId = snap.currentId;
          var cur = item(currentId);
          positionMs = clamp(num(snap.positionMs) || 0, 0,
            cur.durationMs || 0);
          state = "paused"; // never auto-play on restore
        } else if (snap.currentId)
          errors.push("unknown-current");
        model.setRepeat(snap.repeat);
        model.setVolume(num(snap.volume) === null ?
          70 : snap.volume);
        muted = !!snap.muted;
        if (num(snap.rate) !== null) model.setRate(snap.rate);
        model.setShuffle(!!snap.shuffle, snap.shuffleSeed);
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

  return { createMediaPlayer: createMediaPlayer,
    MAX_QUEUE: MAX_QUEUE };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MediaPlayerModel;
if (typeof globalThis !== "undefined")
  globalThis.MediaPlayerModel = MediaPlayerModel;
