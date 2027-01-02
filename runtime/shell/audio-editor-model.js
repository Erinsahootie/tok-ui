// Audio editor waveform model (rustos UI R41): pure
// JS, ES5. Project (sample rate/channels/bit depth),
// tracks and clips on an integer-millisecond timeline.
// Clips carry host-supplied waveform peaks (permille
// 0..1000, one value per bucket) so the host painter
// can draw a waveform and this model can downsample,
// find peak level and compute a normalise gain without
// ever touching samples. Edit ops: place/move/trim/
// split/duplicate/ripple-delete with per-track overlap
// refusal, fades, gain/pan, mute/solo/lock, markers and
// label regions, selection + playhead + loop tick,
// record/export intents with host progress reports.
// No codec, decode, DSP or file claim: the host owns
// audio and answers {type:"audio-..."} intents.
// Deterministic, validation never throws, caps
// explicit. Snapshot keeps project/tracks/clips;
// undo, live playback, recording and export progress
// never restore.
var AudioEditorModel = (function () {
  var MAX_TRACKS = 16, MAX_CLIPS = 1000;
  var MAX_PEAKS = 2000, MAX_PEAKS_TOTAL = 200000;
  var MAX_MARKERS = 1000, MAX_LABELS = 1000;
  var MAX_EFFECTS = 12, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120;
  var MAX_DURATION_MS = 24 * 60 * 60 * 1000;
  var SAMPLE_RATES = [8000, 16000, 22050, 44100, 48000,
    88200, 96000, 192000];
  var BIT_DEPTHS = [16, 24, 32];
  var EFFECTS = ["eq", "reverb", "delay", "chorus",
    "compressor", "limiter", "gate", "noise-reduction",
    "de-esser", "pitch-shift", "time-stretch", "reverse"];
  var EXPORT_FORMATS = ["wav", "flac", "mp3", "ogg",
    "opus", "aiff"];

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
  // ms: returns the ms.
  function ms(v, fallback) {
    return clamp(Math.round(num(v) === null ?
      (fallback || 0) : v), 0, MAX_DURATION_MS);
  }

  // createAudioEditor: creates the audio editor model with validated
  // state and intents.
  function createAudioEditor(opts) {
    opts = opts || {};
    var title = clean(opts.title, 200) || "Untitled audio";
    var sampleRate = inList(SAMPLE_RATES, opts.sampleRate) ?
      opts.sampleRate : 48000;
    var channels = opts.channels === 1 ? 1 : 2;
    var bitDepth = inList(BIT_DEPTHS, opts.bitDepth) ?
      opts.bitDepth : 24;
    var tracks = [], markers = [], labels = [];
    var playheadMs = 0, selInMs = null, selOutMs = null;
    var playing = false, loopSelection = false;
    var recording = null; // {trackId,startedMs} host seam
    var level = null; // {peakPermille,clipping} host seam
    var exporting = null; // {format,pct,state} host seam
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, playheadMs: playheadMs,
            durationMs: durationMs() });
        } catch (e) { /* host listener bug */ }
      }
    }
    // trackIndex: tracks the index.
    function trackIndex(id) {
      for (var i = 0; i < tracks.length; i++)
        if (tracks[i].id === id) return i;
      return -1;
    }
    // trackById: tracks the by id.
    function trackById(id) {
      var i = trackIndex(id);
      return i < 0 ? null : tracks[i];
    }
    // totalClips: returns the total clips.
    function totalClips() {
      var n = 0;
      tracks.forEach(function (t) { n += t.clips.length; });
      return n;
    }
    // totalPeaks: returns the total peaks.
    function totalPeaks() {
      var n = 0;
      tracks.forEach(function (t) {
        t.clips.forEach(function (c) {
          n += c.peaks.length; });
      });
      return n;
    }
    // durationMs: returns the duration ms.
    function durationMs() {
      var end = 0;
      tracks.forEach(function (t) {
        t.clips.forEach(function (c) {
          end = Math.max(end, c.startMs + c.durationMs);
        });
      });
      return end;
    }
    // state: returns the current state.
    function state() {
      return { title: title, sampleRate: sampleRate,
        channels: channels, bitDepth: bitDepth,
        tracks: clone(tracks), markers: clone(markers),
        labels: clone(labels), playheadMs: playheadMs,
        selInMs: selInMs, selOutMs: selOutMs,
        loopSelection: loopSelection, seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; sampleRate = s.sampleRate;
      channels = s.channels; bitDepth = s.bitDepth;
      tracks = clone(s.tracks); markers = clone(s.markers);
      labels = clone(s.labels); playheadMs = s.playheadMs;
      selInMs = s.selInMs; selOutMs = s.selOutMs;
      loopSelection = s.loopSelection;
      seq = s.seq || seq; playing = false;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validatePeaks: validates the peaks.
    function validatePeaks(raw) {
      if (raw === undefined || raw === null)
        return { peaks: [] };
      if (!(raw instanceof Array))
        return { error: "bad-peaks" };
      if (raw.length > MAX_PEAKS)
        return { error: "too-many-peaks" };
      var peaks = [];
      for (var i = 0; i < raw.length; i++) {
        if (num(raw[i]) === null)
          return { error: "bad-peaks" };
        peaks.push(clamp(Math.round(raw[i]), 0, 1000));
      }
      return { peaks: peaks };
    }
    // validateClip: validates the clip.
    function validateClip(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var duration = ms(raw.durationMs, 0);
      if (duration < 1) return { error: "bad-duration" };
      var p = validatePeaks(raw.peaks);
      if (p.error) return p;
      var effects = [];
      if (raw.effects instanceof Array) {
        if (raw.effects.length > MAX_EFFECTS)
          return { error: "too-many-effects" };
        for (var i = 0; i < raw.effects.length; i++) {
          if (!inList(EFFECTS, raw.effects[i]))
            return { error: "bad-effect" };
          if (effects.indexOf(raw.effects[i]) < 0)
            effects.push(raw.effects[i]);
        }
      } else if (raw.effects !== undefined) {
        return { error: "bad-effect" };
      }
      var fadeIn = ms(raw.fadeInMs, 0);
      var fadeOut = ms(raw.fadeOutMs, 0);
      if (fadeIn + fadeOut > duration)
        return { error: "bad-fade" };
      return { clip: {
        id: clean(raw.id, MAX_ID) || "clip" + (++seq),
        name: clean(raw.name, MAX_NAME) || "Clip",
        startMs: ms(raw.startMs, 0),
        durationMs: duration,
        sourceInMs: ms(raw.sourceInMs, 0),
        peaks: p.peaks,
        gainPct: clamp(Math.round(
          num(raw.gainPct) === null ? 100 : raw.gainPct),
          0, 400),
        pan: clamp(Math.round(num(raw.pan) || 0), -100, 100),
        fadeInMs: fadeIn, fadeOutMs: fadeOut,
        muted: !!raw.muted, reversed: !!raw.reversed,
        effects: effects } };
    }
    // overlaps: reports whether two ranges or rectangles overlap.
    function overlaps(track, clip, ignoreId) {
      return track.clips.some(function (c) {
        return c.id !== ignoreId &&
          clip.startMs < c.startMs + c.durationMs &&
          c.startMs < clip.startMs + clip.durationMs;
      });
    }
    // sortClips: sorts the clips.
    function sortClips(track) {
      track.clips.sort(function (a, b) {
        return a.startMs - b.startMs ||
          (a.id < b.id ? -1 : 1);
      });
    }
    // findClip: finds the clip.
    function findClip(clipId) {
      for (var i = 0; i < tracks.length; i++)
        for (var j = 0; j < tracks[i].clips.length; j++)
          if (tracks[i].clips[j].id === clipId)
            return { track: tracks[i],
              clip: tracks[i].clips[j], index: j };
      return null;
    }
    // clipPeak: returns the clip peak.
    function clipPeak(clip) {
      var peak = 0;
      clip.peaks.forEach(function (p) {
        if (p > peak) peak = p; });
      return peak;
    }
    // Effective peak after gain, permille (may exceed
    // 1000: that is exactly the clipping warning).
    function effectivePeak(clip) {
      return Math.round(clipPeak(clip) * clip.gainPct / 100);
    }
    // trackView: tracks the view.
    function trackView(t, index) {
      return { id: t.id, index: index, name: t.name,
        muted: t.muted, solo: t.solo, locked: t.locked,
        gainPct: t.gainPct, pan: t.pan,
        clips: t.clips.length,
        endMs: t.clips.reduce(function (end, c) {
          return Math.max(end, c.startMs + c.durationMs);
        }, 0) };
    }
    // editableTrack: tracks the editable.
    function editableTrack(id) {
      var t = trackById(id);
      if (!t) return { error: "unknown-track" };
      if (t.locked) return { error: "track-locked" };
      return { track: t };
    }
    // anySolo: returns the any solo.
    function anySolo() {
      return tracks.some(function (t) { return t.solo; });
    }
    // audible: returns the audible.
    function audible(t) {
      return !t.muted && (!anySolo() || t.solo);
    }

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // project: projects.
      project: function () {
        return { title: title, sampleRate: sampleRate,
          channels: channels, bitDepth: bitDepth,
          durationMs: durationMs(),
          samples: Math.round(durationMs() / 1000 *
            sampleRate) };
      },
      // setProject: sets the project.
      setProject: function (patch) {
        patch = patch || {};
        if (patch.sampleRate !== undefined &&
            !inList(SAMPLE_RATES, patch.sampleRate))
          return { ok: false, error: "bad-sample-rate" };
        if (patch.channels !== undefined &&
            !inList([1, 2], patch.channels))
          return { ok: false, error: "bad-channels" };
        if (patch.bitDepth !== undefined &&
            !inList(BIT_DEPTHS, patch.bitDepth))
          return { ok: false, error: "bad-bit-depth" };
        if (patch.title !== undefined &&
            !clean(patch.title, 200))
          return { ok: false, error: "bad-title" };
        pushUndo();
        if (patch.title !== undefined)
          title = clean(patch.title, 200);
        if (patch.sampleRate !== undefined)
          sampleRate = patch.sampleRate;
        if (patch.channels !== undefined)
          channels = patch.channels;
        if (patch.bitDepth !== undefined)
          bitDepth = patch.bitDepth;
        emit("project", null);
        return { ok: true, project: model.project() };
      },

      // ---- tracks ----
      tracks: function () { return tracks.map(trackView); },
      // track: tracks.
      track: function (id) {
        var i = trackIndex(id);
        if (i < 0) return null;
        var view = trackView(tracks[i], i);
        view.audible = audible(tracks[i]);
        view.clipList = clone(tracks[i].clips);
        return view;
      },
      // addTrack: adds the track.
      addTrack: function (raw) {
        raw = raw || {};
        if (tracks.length >= MAX_TRACKS)
          return { ok: false, error: "tracks-full" };
        var track = {
          id: clean(raw.id, MAX_ID) || "track" + (++seq),
          name: clean(raw.name, MAX_NAME) ||
            ("Track " + (tracks.length + 1)),
          muted: !!raw.muted, solo: !!raw.solo,
          locked: !!raw.locked,
          gainPct: clamp(Math.round(
            num(raw.gainPct) === null ? 100 : raw.gainPct),
            0, 400),
          pan: clamp(Math.round(num(raw.pan) || 0),
            -100, 100),
          clips: [] };
        if (trackById(track.id))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); tracks.push(track);
        emit("track", track.id);
        return { ok: true,
          track: trackView(track, tracks.length - 1) };
      },
      // updateTrack: updates the track.
      updateTrack: function (id, patch) {
        var t = trackById(id);
        if (!t) return { ok: false, error: "unknown-track" };
        patch = patch || {};
        if (patch.name !== undefined &&
            !clean(patch.name, MAX_NAME))
          return { ok: false, error: "bad-name" };
        pushUndo();
        if (patch.name !== undefined)
          t.name = clean(patch.name, MAX_NAME);
        ["muted", "solo", "locked"].forEach(function (k) {
          if (patch[k] !== undefined) t[k] = !!patch[k];
        });
        if (patch.gainPct !== undefined &&
            num(patch.gainPct) !== null)
          t.gainPct = clamp(Math.round(patch.gainPct),
            0, 400);
        if (patch.pan !== undefined && num(patch.pan) !== null)
          t.pan = clamp(Math.round(patch.pan), -100, 100);
        emit("track", id);
        return { ok: true, track: model.track(id) };
      },
      // deleteTrack: deletes the track.
      deleteTrack: function (id, confirm) {
        var i = trackIndex(id);
        if (i < 0) return { ok: false, error: "unknown-track" };
        if (tracks[i].clips.length && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo(); tracks.splice(i, 1);
        emit("track", id);
        return { ok: true };
      },
      // moveTrack: moves the track.
      moveTrack: function (id, toIndex) {
        var i = trackIndex(id);
        if (i < 0) return { ok: false, error: "unknown-track" };
        if (num(toIndex) === null)
          return { ok: false, error: "bad-index" };
        pushUndo();
        var t = tracks.splice(i, 1)[0];
        var at = clamp(Math.round(toIndex), 0, tracks.length);
        tracks.splice(at, 0, t); emit("track", id);
        return { ok: true, index: at };
      },

      // ---- clips / waveform ----
      addClip: function (trackId, raw) {
        var checked = editableTrack(trackId);
        if (checked.error)
          return { ok: false, error: checked.error };
        var v = validateClip(raw);
        if (v.error) return { ok: false, error: v.error };
        if (findClip(v.clip.id))
          return { ok: false, error: "duplicate-id" };
        if (totalClips() >= MAX_CLIPS)
          return { ok: false, error: "clips-full" };
        if (totalPeaks() + v.clip.peaks.length >
            MAX_PEAKS_TOTAL)
          return { ok: false, error: "peaks-full" };
        if (overlaps(checked.track, v.clip, null))
          return { ok: false, error: "clip-overlap" };
        pushUndo();
        checked.track.clips.push(v.clip);
        sortClips(checked.track);
        emit("clip", v.clip.id);
        return { ok: true, clip: clone(v.clip),
          trackId: trackId, durationMs: durationMs(),
          peakPermille: clipPeak(v.clip) };
      },
      // clip: returns the clip.
      clip: function (clipId) {
        var found = findClip(clipId);
        return found ? clone(found.clip) : null;
      },
      // Downsampled waveform for painting: exactly
      // `buckets` values (max per bucket, gain applied,
      // fade envelope applied at bucket centre).
      waveform: function (clipId, buckets) {
        var found = findClip(clipId);
        if (!found) return null;
        var clip = found.clip;
        var n = clamp(Math.round(num(buckets) || 100),
          1, MAX_PEAKS);
        var out = [], i, j;
        for (i = 0; i < n; i++) {
          var lo = Math.floor(i * clip.peaks.length / n);
          var hi = Math.max(lo + 1,
            Math.floor((i + 1) * clip.peaks.length / n));
          var peak = 0;
          for (j = lo; j < hi && j < clip.peaks.length; j++)
            if (clip.peaks[j] > peak) peak = clip.peaks[j];
          // centreMs: returns the centre ms.
          var centreMs = (i + 0.5) / n * clip.durationMs;
          var env = 1;
          if (clip.fadeInMs && centreMs < clip.fadeInMs)
            env = Math.min(env, centreMs / clip.fadeInMs);
          if (clip.fadeOutMs &&
              centreMs > clip.durationMs - clip.fadeOutMs)
            env = Math.min(env, (clip.durationMs - centreMs) /
              clip.fadeOutMs);
          out.push(Math.round(peak * clip.gainPct / 100 *
            env));
        }
        return out;
      },
      // peakLevel: returns the peak level.
      peakLevel: function (clipId) {
        var found = findClip(clipId);
        if (!found) return null;
        var eff = effectivePeak(found.clip);
        return { rawPermille: clipPeak(found.clip),
          effectivePermille: eff, clipping: eff > 1000 };
      },
      // Set gain so the clip peak lands on target
      // permille (default 891 ~= -1 dBFS headroom).
      normaliseClip: function (clipId, targetPermille) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        var peak = clipPeak(found.clip);
        if (!peak) return { ok: false, error: "silent-clip" };
        var target = clamp(Math.round(
          num(targetPermille) === null ? 891 :
            targetPermille), 1, 1000);
        pushUndo();
        found.clip.gainPct = clamp(
          Math.round(target / peak * 100), 0, 400);
        emit("clip", clipId);
        return { ok: true, gainPct: found.clip.gainPct,
          effectivePermille: effectivePeak(found.clip) };
      },
      // moveClip: moves the clip.
      moveClip: function (clipId, startMs, toTrackId) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        var target = toTrackId ? editableTrack(toTrackId) :
          { track: found.track };
        if (target.error)
          return { ok: false, error: target.error };
        if (num(startMs) === null)
          return { ok: false, error: "bad-start" };
        var moved = clone(found.clip);
        moved.startMs = ms(startMs, 0);
        if (overlaps(target.track, moved, clipId))
          return { ok: false, error: "clip-overlap" };
        pushUndo();
        found.track.clips.splice(found.index, 1);
        target.track.clips.push(moved);
        sortClips(target.track);
        emit("clip", clipId);
        return { ok: true, clip: clone(moved),
          trackId: target.track.id };
      },
      // trimClip: trims the clip.
      trimClip: function (clipId, edge, deltaMs) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        if (!inList(["start", "end"], edge))
          return { ok: false, error: "bad-edge" };
        if (num(deltaMs) === null)
          return { ok: false, error: "bad-delta" };
        var clip = clone(found.clip);
        var delta = Math.round(deltaMs);
        if (edge === "start") {
          var shift = clamp(delta, -clip.sourceInMs,
            clip.durationMs - 1);
          clip.startMs = Math.max(0, clip.startMs + shift);
          clip.sourceInMs += shift;
          clip.durationMs -= shift;
        } else {
          clip.durationMs = Math.max(1,
            clip.durationMs + delta);
        }
        if (clip.fadeInMs + clip.fadeOutMs > clip.durationMs)
          return { ok: false, error: "bad-fade" };
        if (overlaps(found.track, clip, clipId))
          return { ok: false, error: "clip-overlap" };
        pushUndo();
        found.track.clips[found.index] = clip;
        sortClips(found.track);
        emit("clip", clipId);
        return { ok: true, clip: clone(clip) };
      },
      // splitClip: splits the clip.
      splitClip: function (clipId, atMs) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        if (totalClips() >= MAX_CLIPS)
          return { ok: false, error: "clips-full" };
        var clip = found.clip;
        var at = atMs === undefined ? playheadMs : ms(atMs, 0);
        if (at <= clip.startMs ||
            at >= clip.startMs + clip.durationMs)
          return { ok: false, error: "split-outside-clip" };
        pushUndo();
        var right = clone(clip);
        var cut = Math.round((at - clip.startMs) /
          clip.durationMs * clip.peaks.length);
        right.id = "clip" + (++seq);
        right.startMs = at;
        right.durationMs = clip.startMs + clip.durationMs - at;
        right.sourceInMs = clip.sourceInMs +
          (at - clip.startMs);
        right.peaks = clip.peaks.slice(cut);
        right.fadeInMs = 0;
        clip.peaks = clip.peaks.slice(0, cut);
        clip.durationMs = at - clip.startMs;
        clip.fadeOutMs = 0;
        found.track.clips.push(right);
        sortClips(found.track);
        emit("clip", right.id);
        return { ok: true, left: clone(clip),
          right: clone(right) };
      },
      // duplicateClip: returns the duplicate clip.
      duplicateClip: function (clipId, startMs) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        var copy = clone(found.clip);
        copy.id = "clip" + (++seq);
        copy.startMs = startMs === undefined ?
          found.clip.startMs + found.clip.durationMs :
          ms(startMs, 0);
        return model.addClip(found.track.id, copy);
      },
      // deleteClip: deletes the clip.
      deleteClip: function (clipId, opts) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        opts = opts || {};
        pushUndo();
        var removed = found.track.clips.splice(
          found.index, 1)[0];
        if (opts.ripple) {
          found.track.clips.forEach(function (c) {
            if (c.startMs > removed.startMs)
              c.startMs = Math.max(0,
                c.startMs - removed.durationMs);
          });
          sortClips(found.track);
        }
        emit("clip", clipId);
        return { ok: true, durationMs: durationMs() };
      },
      // updateClip: updates the clip.
      updateClip: function (clipId, patch) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        patch = patch || {};
        var merged = clone(found.clip);
        ["name", "gainPct", "pan", "fadeInMs", "fadeOutMs",
          "muted", "reversed", "effects"].forEach(
          function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        var v = validateClip(merged);
        if (v.error) return { ok: false, error: v.error };
        v.clip.id = clipId;
        v.clip.startMs = found.clip.startMs;
        v.clip.durationMs = found.clip.durationMs;
        v.clip.sourceInMs = found.clip.sourceInMs;
        v.clip.peaks = found.clip.peaks;
        pushUndo();
        found.track.clips[found.index] = v.clip;
        emit("clip", clipId);
        return { ok: true, clip: clone(v.clip) };
      },
      // Replace peaks wholesale (host re-analysed a clip,
      // e.g. after recording stops).
      setPeaks: function (clipId, peaks) {
        var found = findClip(clipId);
        if (!found) return { ok: false, error: "unknown-clip" };
        if (found.track.locked)
          return { ok: false, error: "track-locked" };
        var p = validatePeaks(peaks);
        if (p.error) return { ok: false, error: p.error };
        if (totalPeaks() - found.clip.peaks.length +
            p.peaks.length > MAX_PEAKS_TOTAL)
          return { ok: false, error: "peaks-full" };
        pushUndo();
        found.clip.peaks = p.peaks;
        emit("clip", clipId);
        return { ok: true, peaks: p.peaks.length,
          peakPermille: clipPeak(found.clip) };
      },
      // clipsAt: returns the clips at.
      clipsAt: function (atMs) {
        var at = atMs === undefined ? playheadMs : ms(atMs, 0);
        var out = [];
        tracks.forEach(function (t) {
          if (!audible(t)) return;
          t.clips.forEach(function (c) {
            if (!c.muted && at >= c.startMs &&
                at < c.startMs + c.durationMs)
              out.push({ trackId: t.id, clip: clone(c),
                offsetMs: at - c.startMs });
          });
        });
        return out;
      },
      // Loudest effective peak across audible clips:
      // the mix-bus clipping check.
      mixPeak: function () {
        var peak = 0, clipId = null;
        tracks.forEach(function (t) {
          if (!audible(t)) return;
          t.clips.forEach(function (c) {
            if (c.muted) return;
            var eff = Math.round(effectivePeak(c) *
              t.gainPct / 100);
            if (eff > peak) { peak = eff; clipId = c.id; }
          });
        });
        return { effectivePermille: peak,
          clipping: peak > 1000, clipId: clipId };
      },

      // ---- selection / playhead / playback seam ----
      playhead: function () { return playheadMs; },
      // seek: seeks in.
      seek: function (atMs) {
        if (num(atMs) === null)
          return { ok: false, error: "bad-time" };
        playheadMs = clamp(ms(atMs, 0), 0,
          Math.max(0, durationMs()));
        emit("playhead", null);
        return { ok: true, playheadMs: playheadMs,
          clips: model.clipsAt(playheadMs) };
      },
      // setSelection: sets the selection.
      setSelection: function (nextIn, nextOut) {
        if (nextIn !== null && num(nextIn) === null)
          return { ok: false, error: "bad-selection" };
        if (nextOut !== null && num(nextOut) === null)
          return { ok: false, error: "bad-selection" };
        var a = nextIn === null ? null : ms(nextIn, 0);
        var b = nextOut === null ? null : ms(nextOut, 0);
        if (a !== null && b !== null && b <= a)
          return { ok: false, error: "bad-selection" };
        selInMs = a; selOutMs = b; emit("selection", null);
        return { ok: true, inMs: selInMs, outMs: selOutMs,
          selectionMs: a !== null && b !== null ? b - a : null };
      },
      // selection: returns the selection.
      selection: function () {
        return { inMs: selInMs, outMs: selOutMs,
          loop: loopSelection };
      },
      // setLoopSelection: sets the loop selection.
      setLoopSelection: function (on) {
        loopSelection = !!on;
        return { ok: true, loop: loopSelection };
      },
      // play: plays.
      play: function () {
        if (!durationMs())
          return { ok: false, error: "empty-timeline" };
        if (playheadMs >= durationMs()) playheadMs = 0;
        playing = true; emit("playback", null);
        return { ok: true, intent: { type: "audio-play",
          playheadMs: playheadMs, inMs: selInMs,
          outMs: selOutMs, loop: loopSelection } };
      },
      // pause: pauses.
      pause: function () {
        playing = false; emit("playback", null);
        return { ok: true, intent: { type: "audio-pause",
          playheadMs: playheadMs } };
      },
      // isPlaying: reports whether the playing condition holds.
      isPlaying: function () { return playing; },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (elapsedMs) {
        if (!playing) return { ok: true, playing: false,
          playheadMs: playheadMs };
        var end = selOutMs === null ? durationMs() : selOutMs;
        playheadMs += Math.max(0, Math.round(
          num(elapsedMs) || 0));
        var ended = false;
        if (playheadMs >= end) {
          if (loopSelection && selInMs !== null &&
              selOutMs !== null) {
            playheadMs = selInMs + ((playheadMs - selInMs) %
              Math.max(1, selOutMs - selInMs));
          } else {
            playheadMs = end; playing = false; ended = true;
          }
        }
        emit("playhead", null);
        return { ok: true, playing: playing, ended: ended,
          playheadMs: playheadMs };
      },

      // ---- markers / labels ----
      addMarker: function (raw) {
        raw = raw || {};
        var label = clean(raw.label, MAX_NAME);
        if (!label) return { ok: false, error: "bad-label" };
        if (markers.length >= MAX_MARKERS)
          return { ok: false, error: "markers-full" };
        var marker = { id: clean(raw.id, MAX_ID) ||
            "marker" + (++seq),
          atMs: raw.atMs === undefined ? playheadMs :
            ms(raw.atMs, 0), label: label };
        if (markers.some(function (m) {
            return m.id === marker.id; }))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); markers.push(marker);
        markers.sort(function (a, b) {
          return a.atMs - b.atMs; });
        emit("marker", marker.id);
        return { ok: true, marker: clone(marker) };
      },
      // deleteMarker: deletes the marker.
      deleteMarker: function (id) {
        var at = -1;
        markers.forEach(function (m, i) {
          if (m.id === id) at = i; });
        if (at < 0)
          return { ok: false, error: "unknown-marker" };
        pushUndo(); markers.splice(at, 1);
        emit("marker", id);
        return { ok: true };
      },
      // markers: returns the markers.
      markers: function () { return clone(markers); },
      // addLabel: adds the label.
      addLabel: function (raw) {
        raw = raw || {};
        var text = clean(raw.text, MAX_NAME);
        if (!text) return { ok: false, error: "bad-text" };
        var start = raw.startMs === undefined ?
          (selInMs === null ? playheadMs : selInMs) :
          ms(raw.startMs, 0);
        var end = raw.endMs === undefined ?
          (selOutMs === null ? start : selOutMs) :
          ms(raw.endMs, 0);
        if (end < start)
          return { ok: false, error: "bad-range" };
        if (labels.length >= MAX_LABELS)
          return { ok: false, error: "labels-full" };
        var label = { id: clean(raw.id, MAX_ID) ||
            "label" + (++seq),
          startMs: start, endMs: end, text: text };
        if (labels.some(function (l) {
            return l.id === label.id; }))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); labels.push(label);
        labels.sort(function (a, b) {
          return a.startMs - b.startMs; });
        emit("label", label.id);
        return { ok: true, label: clone(label) };
      },
      // deleteLabel: deletes the label.
      deleteLabel: function (id) {
        var at = -1;
        labels.forEach(function (l, i) {
          if (l.id === id) at = i; });
        if (at < 0)
          return { ok: false, error: "unknown-label" };
        pushUndo(); labels.splice(at, 1);
        emit("label", id);
        return { ok: true };
      },
      // labels: returns the labels.
      labels: function () { return clone(labels); },
      // labelsAt: returns the labels at.
      labelsAt: function (atMs) {
        var at = atMs === undefined ? playheadMs : ms(atMs, 0);
        return clone(labels.filter(function (l) {
          return at >= l.startMs && at <= l.endMs; }));
      },

      // ---- record / level / export seams ----
      requestRecord: function (trackId, nowMs) {
        var checked = editableTrack(trackId);
        if (checked.error)
          return { ok: false, error: checked.error };
        if (recording)
          return { ok: false, error: "already-recording" };
        recording = { trackId: trackId,
          startedMs: Math.round(num(nowMs) || 0),
          atMs: playheadMs };
        emit("record", trackId);
        return { ok: true, intent: { type: "audio-record",
          trackId: trackId, atMs: playheadMs,
          sampleRate: sampleRate, channels: channels } };
      },
      // Host stopped: hand back the recorded clip
      // (duration + peaks) and it lands on the track.
      reportRecorded: function (raw) {
        if (!recording)
          return { ok: false, error: "not-recording" };
        var trackId = recording.trackId;
        var atMs = recording.atMs;
        recording = null;
        raw = raw || {};
        if (raw.startMs === undefined) raw.startMs = atMs;
        if (!raw.name) raw.name = "Recording";
        var added = model.addClip(trackId, raw);
        emit("record", trackId);
        return added;
      },
      // cancelRecord: cancels the record.
      cancelRecord: function () {
        if (!recording)
          return { ok: false, error: "not-recording" };
        recording = null; emit("record", null);
        return { ok: true, intent: {
          type: "audio-record-cancel" } };
      },
      // isRecording: reports whether the recording condition holds.
      isRecording: function () { return !!recording; },
      // reportLevel: reports the level.
      reportLevel: function (peakPermille) {
        if (num(peakPermille) === null)
          return { ok: false, error: "bad-level" };
        var peak = clamp(Math.round(peakPermille), 0, 2000);
        level = { peakPermille: peak, clipping: peak > 1000 };
        emit("level", null);
        return { ok: true, level: clone(level) };
      },
      // level: returns the level.
      level: function () { return clone(level); },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (format, opts) {
        var f = String(format || "wav").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        if (!durationMs())
          return { ok: false, error: "empty-timeline" };
        opts = opts || {};
        if (opts.sampleRate !== undefined &&
            !inList(SAMPLE_RATES, opts.sampleRate))
          return { ok: false, error: "bad-sample-rate" };
        var from = opts.selectionOnly && selInMs !== null ?
          selInMs : 0;
        var to = opts.selectionOnly && selOutMs !== null ?
          selOutMs : durationMs();
        return { ok: true, intent: { type: "audio-export",
          format: f, title: title,
          sampleRate: opts.sampleRate || sampleRate,
          channels: channels, bitDepth: bitDepth,
          fromMs: from, toMs: to, durationMs: to - from,
          tracks: tracks.filter(audible).length,
          clips: totalClips(),
          mixPeakPermille: model.mixPeak()
            .effectivePermille } };
      },
      // reportExportProgress: reports the export progress.
      reportExportProgress: function (pct, stateName) {
        if (!inList(["exporting", "done", "failed",
            "cancelled"], stateName || "exporting"))
          return { ok: false, error: "bad-state" };
        exporting = { pct: clamp(Math.round(num(pct) || 0),
            0, 100), state: stateName || "exporting" };
        if (exporting.state === "done") exporting.pct = 100;
        emit("export", null);
        return { ok: true, export: clone(exporting) };
      },
      // exportState: exports the state.
      exportState: function () { return clone(exporting); },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "audio-save",
          title: title, tracks: tracks.length,
          clips: totalClips(), durationMs: durationMs(),
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { tracks: tracks.length,
          clips: totalClips(), peaks: totalPeaks(),
          markers: markers.length, labels: labels.length,
          durationMs: durationMs(), playheadMs: playheadMs,
          playing: playing, recording: !!recording,
          dirty: dirty, savedMs: savedMs };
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
        dirty = true; emit("undo", null);
        return { ok: true, clips: totalClips(),
          durationMs: durationMs() };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, clips: totalClips(),
          durationMs: durationMs() };
      },
      // view: builds the read-only view of the current state.
      // UI: audio editor surface descriptor/view.
      view: function () {
        return { project: model.project(),
          tracks: model.tracks(),
          playheadMs: playheadMs,
          selection: model.selection(),
          markers: clone(markers), labels: clone(labels),
          mixPeak: model.mixPeak(), stats: model.stats(),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state(); s.savedMs = savedMs; return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.tracks instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        title = clean(snap.title, 200) || title;
        sampleRate = inList(SAMPLE_RATES, snap.sampleRate) ?
          snap.sampleRate : 48000;
        channels = snap.channels === 1 ? 1 : 2;
        bitDepth = inList(BIT_DEPTHS, snap.bitDepth) ?
          snap.bitDepth : 24;
        tracks = []; markers = []; labels = [];
        playing = false; recording = null;
        exporting = null; level = null;
        if (snap.tracks.length > MAX_TRACKS)
          errors.push("tracks-full");
        snap.tracks.slice(0, MAX_TRACKS).forEach(
          function (raw, ti) {
            if (!raw || typeof raw !== "object") {
              errors.push("not-an-object:track:" + ti);
              return;
            }
            var track = {
              id: clean(raw.id, MAX_ID) || "track" + (++seq),
              name: clean(raw.name, MAX_NAME) || "Track",
              muted: !!raw.muted, solo: !!raw.solo,
              locked: !!raw.locked,
              gainPct: clamp(Math.round(
                num(raw.gainPct) === null ? 100 :
                  raw.gainPct), 0, 400),
              pan: clamp(Math.round(num(raw.pan) || 0),
                -100, 100),
              clips: [] };
            if (trackById(track.id)) {
              errors.push("duplicate-id:track:" + ti);
              return;
            }
            tracks.push(track);
            (raw.clips instanceof Array ? raw.clips : [])
              .forEach(function (rawClip, ci) {
                var v = validateClip(rawClip);
                if (v.error) {
                  errors.push(v.error + ":clip:" + ti +
                    ":" + ci);
                  return;
                }
                if (findClip(v.clip.id)) {
                  errors.push("duplicate-id:clip:" + ti +
                    ":" + ci);
                  return;
                }
                if (overlaps(track, v.clip, null)) {
                  errors.push("clip-overlap:clip:" + ti +
                    ":" + ci);
                  return;
                }
                track.clips.push(v.clip);
              });
            sortClips(track);
          });
        if (totalClips() > MAX_CLIPS)
          errors.push("clips-full");
        if (totalPeaks() > MAX_PEAKS_TOTAL)
          errors.push("peaks-full");
        (snap.markers instanceof Array ? snap.markers : [])
          .slice(0, MAX_MARKERS).forEach(function (raw) {
            var label = raw && clean(raw.label, MAX_NAME);
            if (label) markers.push({
              id: clean(raw.id, MAX_ID) || "marker" + (++seq),
              atMs: ms(raw.atMs, 0), label: label });
          });
        markers.sort(function (a, b) {
          return a.atMs - b.atMs; });
        (snap.labels instanceof Array ? snap.labels : [])
          .slice(0, MAX_LABELS).forEach(function (raw, i) {
            var text = raw && clean(raw.text, MAX_NAME);
            var start = raw ? ms(raw.startMs, 0) : 0;
            var end = raw ? ms(raw.endMs, 0) : 0;
            if (!text || end < start) {
              errors.push("bad-label:label:" + i);
              return;
            }
            labels.push({ id: clean(raw.id, MAX_ID) ||
              "label" + (++seq), startMs: start,
              endMs: end, text: text });
          });
        labels.sort(function (a, b) {
          return a.startMs - b.startMs; });
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        playheadMs = clamp(ms(snap.playheadMs, 0), 0,
          Math.max(0, durationMs()));
        selInMs = snap.selInMs === null ||
          snap.selInMs === undefined ? null :
          ms(snap.selInMs, 0);
        selOutMs = snap.selOutMs === null ||
          snap.selOutMs === undefined ? null :
          ms(snap.selOutMs, 0);
        if (selInMs !== null && selOutMs !== null &&
            selOutMs <= selInMs) {
          selInMs = null; selOutMs = null;
        }
        loopSelection = !!snap.loopSelection;
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = []; dirty = false;
        savedMs = num(snap.savedMs) === null ? null :
          Math.round(snap.savedMs);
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

    if (opts.tracks instanceof Array)
      opts.tracks.slice(0, MAX_TRACKS).forEach(function (raw) {
        model.addTrack(raw);
      });
    if (!tracks.length)
      model.addTrack({ name: "Track 1" });
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createAudioEditor: createAudioEditor,
    SAMPLE_RATES: SAMPLE_RATES.slice(0),
    EFFECTS: EFFECTS.slice(0),
    EXPORT_FORMATS: EXPORT_FORMATS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = AudioEditorModel;
if (typeof globalThis !== "undefined")
  globalThis.AudioEditorModel = AudioEditorModel;
