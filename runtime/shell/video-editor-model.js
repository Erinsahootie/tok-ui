// Video editor timeline model (rustos UI R40): pure
// JS, ES5. Project (fps/resolution), media assets,
// tracks (video/audio/text/overlay) and clips on an
// integer-millisecond timeline: place/move/trim/split/
// duplicate with per-track overlap refusal, snapping,
// playhead + in/out range + deterministic playback tick,
// transitions, clip effects/volume/opacity/speed,
// markers/chapters, subtitle cues and an export/render
// intent seam with host progress reports. No codec,
// decode, render or file claim: the host owns media
// and answers {type:"video-..."} intents; this model
// owns timeline geometry only. Deterministic,
// validation never throws, caps explicit. Snapshot
// keeps project/tracks/clips; undo history and live
// playback/render progress never restore.
var VideoEditorModel = (function () {
  var MAX_TRACKS = 16, MAX_CLIPS = 1000;
  var MAX_ASSETS = 500, MAX_MARKERS = 1000;
  var MAX_CUES = 5000, MAX_EFFECTS = 16;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var MAX_DURATION_MS = 24 * 60 * 60 * 1000;
  var TRACK_KINDS = ["video", "audio", "text", "overlay"];
  var TRANSITIONS = ["cut", "crossfade", "fade-black",
    "fade-white", "slide", "wipe"];
  var EFFECTS = ["brightness", "contrast", "saturation",
    "blur", "sharpen", "grayscale", "sepia", "invert",
    "denoise", "stabilise", "chroma-key", "speed-ramp"];
  var EXPORT_FORMATS = ["mp4", "webm", "mov", "mkv",
    "gif"];
  var FPS_CHOICES = [12, 24, 25, 30, 50, 60];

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

  // createVideoEditor: creates the video editor model with validated
  // state and intents.
  function createVideoEditor(opts) {
    opts = opts || {};
    var title = clean(opts.title, 200) || "Untitled video";
    var fps = inList(FPS_CHOICES, opts.fps) ? opts.fps : 30;
    var width = clamp(Math.round(num(opts.width) || 1920),
      16, 7680);
    var height = clamp(Math.round(num(opts.height) || 1080),
      16, 4320);
    var assets = [], tracks = [], markers = [], cues = [];
    var playheadMs = 0, inMs = null, outMs = null;
    var playing = false, loopRange = false, snapMs = 250;
    var render = null; // {format,pct,state} host-reported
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
    // assetById: returns the asset by id.
    function assetById(id) {
      var found = null;
      assets.forEach(function (a) {
        if (a.id === id) found = a; });
      return found;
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
      return { title: title, fps: fps, width: width,
        height: height, assets: clone(assets),
        tracks: clone(tracks), markers: clone(markers),
        cues: clone(cues), playheadMs: playheadMs,
        inMs: inMs, outMs: outMs, loopRange: loopRange,
        snapMs: snapMs, seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; fps = s.fps; width = s.width;
      height = s.height; assets = clone(s.assets);
      tracks = clone(s.tracks); markers = clone(s.markers);
      cues = clone(s.cues); playheadMs = s.playheadMs;
      inMs = s.inMs; outMs = s.outMs;
      loopRange = s.loopRange; snapMs = s.snapMs;
      seq = s.seq || seq; playing = false;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateAsset: validates the asset.
    function validateAsset(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var assetName = clean(raw.name, MAX_NAME);
      if (!assetName) return { error: "bad-name" };
      if (!inList(["video", "audio", "image", "text"],
          raw.kind || "video"))
        return { error: "bad-kind" };
      var duration = ms(raw.durationMs, 0);
      if ((raw.kind || "video") !== "image" && duration < 1)
        return { error: "bad-duration" };
      return { asset: {
        id: clean(raw.id, MAX_ID) || "asset" + (++seq),
        name: assetName, kind: raw.kind || "video",
        durationMs: duration,
        width: raw.width === undefined ? null :
          clamp(Math.round(num(raw.width) || 0), 0, 7680),
        height: raw.height === undefined ? null :
          clamp(Math.round(num(raw.height) || 0), 0, 4320) } };
    }
    // validateClip: validates the clip.
    function validateClip(raw, track) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var asset = raw.assetId ? assetById(raw.assetId) : null;
      if (raw.assetId && !asset)
        return { error: "unknown-asset" };
      if (asset && track && asset.kind !== "image" &&
          asset.kind !== "text" &&
          inList(["video", "audio"], track.kind) &&
          asset.kind !== track.kind &&
          !(track.kind === "video" && asset.kind === "video"))
        return { error: "asset-track-mismatch" };
      var duration = ms(raw.durationMs, 0);
      if (duration < 1) return { error: "bad-duration" };
      var sourceIn = ms(raw.sourceInMs, 0);
      if (asset && asset.durationMs &&
          sourceIn + duration > asset.durationMs &&
          asset.kind !== "image")
        return { error: "past-asset-end" };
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
      }
      if (raw.transitionIn !== undefined &&
          !inList(TRANSITIONS, raw.transitionIn))
        return { error: "bad-transition" };
      return { clip: {
        id: clean(raw.id, MAX_ID) || "clip" + (++seq),
        assetId: asset ? asset.id : null,
        name: clean(raw.name, MAX_NAME) ||
          (asset ? asset.name : "Clip"),
        startMs: ms(raw.startMs, 0),
        durationMs: duration,
        sourceInMs: sourceIn,
        speedPct: clamp(Math.round(num(raw.speedPct) || 100),
          10, 800),
        volumePct: clamp(Math.round(
          num(raw.volumePct) === null ? 100 : raw.volumePct),
          0, 200),
        opacityPct: clamp(Math.round(
          num(raw.opacityPct) === null ? 100 : raw.opacityPct),
          0, 100),
        muted: !!raw.muted,
        transitionIn: raw.transitionIn || "cut",
        transitionMs: clamp(Math.round(
          num(raw.transitionMs) || 0), 0, 10000),
        effects: effects,
        text: typeof raw.text === "string" ?
          raw.text.replace(/\x00/g, "").slice(0, 1000) : "" } };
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
    // trackView: tracks the view.
    function trackView(t, index) {
      return { id: t.id, index: index, name: t.name,
        kind: t.kind, muted: t.muted, locked: t.locked,
        hidden: t.hidden, clips: t.clips.length,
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

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // project: projects.
      project: function () {
        return { title: title, fps: fps, width: width,
          height: height, durationMs: durationMs(),
          frames: Math.round(durationMs() / 1000 * fps) };
      },
      // setProject: sets the project.
      setProject: function (patch) {
        patch = patch || {};
        if (patch.fps !== undefined &&
            !inList(FPS_CHOICES, patch.fps))
          return { ok: false, error: "bad-fps" };
        if (patch.title !== undefined &&
            !clean(patch.title, 200))
          return { ok: false, error: "bad-title" };
        pushUndo();
        if (patch.title !== undefined)
          title = clean(patch.title, 200);
        if (patch.fps !== undefined) fps = patch.fps;
        if (patch.width !== undefined &&
            num(patch.width) !== null)
          width = clamp(Math.round(patch.width), 16, 7680);
        if (patch.height !== undefined &&
            num(patch.height) !== null)
          height = clamp(Math.round(patch.height), 16, 4320);
        emit("project", null);
        return { ok: true, project: model.project() };
      },
      // frameMs: returns the frame ms.
      frameMs: function () { return 1000 / fps; },
      // snap: snaps.
      snap: function (atMs) {
        var target = ms(atMs, 0), best = target;
        var bestDist = snapMs + 1;
        var candidates = [playheadMs];
        tracks.forEach(function (t) {
          t.clips.forEach(function (c) {
            candidates.push(c.startMs,
              c.startMs + c.durationMs);
          });
        });
        markers.forEach(function (m) {
          candidates.push(m.atMs); });
        candidates.forEach(function (c) {
          var dist = Math.abs(c - target);
          if (dist <= snapMs && dist < bestDist) {
            best = c; bestDist = dist;
          }
        });
        return best;
      },
      // setSnapMs: sets the snap ms.
      setSnapMs: function (value) {
        snapMs = clamp(Math.round(num(value) || 0), 0, 5000);
        return { ok: true, snapMs: snapMs };
      },

      // ---- assets / tracks ----
      assets: function () { return clone(assets); },
      // addAsset: adds the asset.
      addAsset: function (raw) {
        var v = validateAsset(raw);
        if (v.error) return { ok: false, error: v.error };
        if (assetById(v.asset.id))
          return { ok: false, error: "duplicate-id" };
        if (assets.length >= MAX_ASSETS)
          return { ok: false, error: "assets-full" };
        pushUndo(); assets.push(v.asset);
        emit("asset", v.asset.id);
        return { ok: true, asset: clone(v.asset) };
      },
      // removeAsset: removes the asset.
      removeAsset: function (id, confirm) {
        var asset = assetById(id);
        if (!asset) return { ok: false, error: "unknown-asset" };
        var used = tracks.some(function (t) {
          return t.clips.some(function (c) {
            return c.assetId === id; });
        });
        if (used) return { ok: false, error: "asset-in-use" };
        if (confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        assets = assets.filter(function (a) {
          return a.id !== id; });
        emit("asset", id);
        return { ok: true };
      },
      // tracks: returns the tracks.
      tracks: function () { return tracks.map(trackView); },
      // track: tracks.
      track: function (id) {
        var i = trackIndex(id);
        if (i < 0) return null;
        var view = trackView(tracks[i], i);
        view.clipList = clone(tracks[i].clips);
        return view;
      },
      // addTrack: adds the track.
      addTrack: function (raw) {
        raw = raw || {};
        if (raw.kind !== undefined &&
            !inList(TRACK_KINDS, raw.kind))
          return { ok: false, error: "bad-kind" };
        if (tracks.length >= MAX_TRACKS)
          return { ok: false, error: "tracks-full" };
        var track = {
          id: clean(raw.id, MAX_ID) || "track" + (++seq),
          name: clean(raw.name, MAX_NAME) ||
            ((raw.kind || "video") + " " + (tracks.length + 1)),
          kind: raw.kind || "video",
          muted: !!raw.muted, locked: !!raw.locked,
          hidden: !!raw.hidden, clips: [] };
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
        ["muted", "locked", "hidden"].forEach(function (k) {
          if (patch[k] !== undefined) t[k] = !!patch[k];
        });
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

      // ---- clips ----
      addClip: function (trackId, raw, opts) {
        var checked = editableTrack(trackId);
        if (checked.error)
          return { ok: false, error: checked.error };
        var v = validateClip(raw, checked.track);
        if (v.error) return { ok: false, error: v.error };
        if (findClip(v.clip.id))
          return { ok: false, error: "duplicate-id" };
        if (totalClips() >= MAX_CLIPS)
          return { ok: false, error: "clips-full" };
        opts = opts || {};
        if (opts.snap) v.clip.startMs = model.snap(
          v.clip.startMs);
        if (overlaps(checked.track, v.clip, null))
          return { ok: false, error: "clip-overlap" };
        pushUndo();
        checked.track.clips.push(v.clip);
        sortClips(checked.track);
        emit("clip", v.clip.id);
        return { ok: true, clip: clone(v.clip),
          trackId: trackId, durationMs: durationMs() };
      },
      // clip: returns the clip.
      clip: function (clipId) {
        var found = findClip(clipId);
        return found ? clone(found.clip) : null;
      },
      // moveClip: moves the clip.
      moveClip: function (clipId, startMs, toTrackId, opts) {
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
        opts = opts || {};
        if (opts.snap) moved.startMs = model.snap(moved.startMs);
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
          var asset = clip.assetId ?
            assetById(clip.assetId) : null;
          if (asset && asset.durationMs &&
              asset.kind !== "image" &&
              clip.sourceInMs + clip.durationMs >
                asset.durationMs)
            return { ok: false, error: "past-asset-end" };
        }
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
        right.id = "clip" + (++seq);
        right.startMs = at;
        right.durationMs = clip.startMs + clip.durationMs - at;
        right.sourceInMs = clip.sourceInMs +
          (at - clip.startMs);
        right.transitionIn = "cut"; right.transitionMs = 0;
        clip.durationMs = at - clip.startMs;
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
        ["name", "speedPct", "volumePct", "opacityPct",
          "muted", "transitionIn", "transitionMs", "effects",
          "text"].forEach(function (k) {
          if (patch[k] !== undefined) merged[k] = patch[k];
        });
        merged.assetId = found.clip.assetId;
        merged.startMs = found.clip.startMs;
        merged.durationMs = found.clip.durationMs;
        merged.sourceInMs = found.clip.sourceInMs;
        var v = validateClip(merged, found.track);
        if (v.error) return { ok: false, error: v.error };
        v.clip.id = clipId;
        pushUndo();
        found.track.clips[found.index] = v.clip;
        emit("clip", clipId);
        return { ok: true, clip: clone(v.clip) };
      },
      // clipsAt: returns the clips at.
      clipsAt: function (atMs) {
        var at = atMs === undefined ? playheadMs : ms(atMs, 0);
        var out = [];
        tracks.forEach(function (t) {
          if (t.hidden) return;
          t.clips.forEach(function (c) {
            if (at >= c.startMs &&
                at < c.startMs + c.durationMs)
              out.push({ trackId: t.id, trackKind: t.kind,
                clip: clone(c),
                offsetMs: at - c.startMs });
          });
        });
        return out;
      },
      // gaps: returns the gaps.
      gaps: function (trackId) {
        var checked = trackById(trackId);
        if (!checked) return null;
        var out = [], cursor = 0;
        checked.clips.forEach(function (c) {
          if (c.startMs > cursor)
            out.push({ startMs: cursor,
              durationMs: c.startMs - cursor });
          cursor = Math.max(cursor, c.startMs + c.durationMs);
        });
        return out;
      },

      // ---- playhead / range / playback seam ----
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
      // setRange: sets the range.
      setRange: function (nextIn, nextOut) {
        if (nextIn !== null && num(nextIn) === null)
          return { ok: false, error: "bad-range" };
        if (nextOut !== null && num(nextOut) === null)
          return { ok: false, error: "bad-range" };
        var a = nextIn === null ? null : ms(nextIn, 0);
        var b = nextOut === null ? null : ms(nextOut, 0);
        if (a !== null && b !== null && b <= a)
          return { ok: false, error: "bad-range" };
        inMs = a; outMs = b; emit("range", null);
        return { ok: true, inMs: inMs, outMs: outMs,
          rangeMs: a !== null && b !== null ? b - a : null };
      },
      // range: returns the range.
      range: function () {
        return { inMs: inMs, outMs: outMs, loop: loopRange };
      },
      // setLoopRange: sets the loop range.
      setLoopRange: function (on) {
        loopRange = !!on;
        return { ok: true, loop: loopRange };
      },
      // play: plays.
      play: function () {
        if (!durationMs())
          return { ok: false, error: "empty-timeline" };
        if (playheadMs >= durationMs()) playheadMs = 0;
        playing = true; emit("playback", null);
        return { ok: true, intent: { type: "video-play",
          playheadMs: playheadMs, inMs: inMs, outMs: outMs,
          loop: loopRange } };
      },
      // pause: pauses.
      pause: function () {
        playing = false; emit("playback", null);
        return { ok: true, intent: { type: "video-pause",
          playheadMs: playheadMs } };
      },
      // isPlaying: reports whether the playing condition holds.
      isPlaying: function () { return playing; },
      // Caller-driven clock: advance by elapsed ms.
      tick: function (elapsedMs) {
        if (!playing) return { ok: true, playing: false,
          playheadMs: playheadMs };
        var end = outMs === null ? durationMs() : outMs;
        playheadMs += Math.max(0, Math.round(
          num(elapsedMs) || 0));
        var ended = false;
        if (playheadMs >= end) {
          if (loopRange && inMs !== null && outMs !== null) {
            playheadMs = inMs +
              ((playheadMs - inMs) % Math.max(1, outMs - inMs));
          } else {
            playheadMs = end; playing = false; ended = true;
          }
        }
        emit("playhead", null);
        return { ok: true, playing: playing, ended: ended,
          playheadMs: playheadMs };
      },

      // ---- markers / subtitles ----
      addMarker: function (raw) {
        raw = raw || {};
        var label = clean(raw.label, MAX_NAME);
        if (!label) return { ok: false, error: "bad-label" };
        if (markers.length >= MAX_MARKERS)
          return { ok: false, error: "markers-full" };
        var marker = { id: clean(raw.id, MAX_ID) ||
            "marker" + (++seq),
          atMs: raw.atMs === undefined ? playheadMs :
            ms(raw.atMs, 0),
          label: label, chapter: !!raw.chapter };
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
      markers: function (chaptersOnly) {
        return clone(markers.filter(function (m) {
          return !chaptersOnly || m.chapter; }));
      },
      // addCue: adds the cue.
      addCue: function (raw) {
        raw = raw || {};
        var text = clean(raw.text, 500);
        if (!text) return { ok: false, error: "bad-text" };
        var start = ms(raw.startMs, 0);
        var end = ms(raw.endMs, 0);
        if (end <= start)
          return { ok: false, error: "bad-range" };
        if (cues.length >= MAX_CUES)
          return { ok: false, error: "cues-full" };
        var overlap = cues.some(function (c) {
          return start < c.endMs && c.startMs < end; });
        if (overlap) return { ok: false, error: "cue-overlap" };
        var cue = { id: clean(raw.id, MAX_ID) ||
            "cue" + (++seq),
          startMs: start, endMs: end, text: text };
        if (cues.some(function (c) { return c.id === cue.id; }))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); cues.push(cue);
        cues.sort(function (a, b) {
          return a.startMs - b.startMs; });
        emit("cue", cue.id);
        return { ok: true, cue: clone(cue) };
      },
      // deleteCue: deletes the cue.
      deleteCue: function (id) {
        var at = -1;
        cues.forEach(function (c, i) {
          if (c.id === id) at = i; });
        if (at < 0) return { ok: false, error: "unknown-cue" };
        pushUndo(); cues.splice(at, 1); emit("cue", id);
        return { ok: true };
      },
      // cues: returns the cues.
      cues: function () { return clone(cues); },
      // cueAt: returns the cue at.
      cueAt: function (atMs) {
        var at = atMs === undefined ? playheadMs : ms(atMs, 0);
        var found = null;
        cues.forEach(function (c) {
          if (at >= c.startMs && at < c.endMs) found = c; });
        return clone(found);
      },

      // ---- export/render seam, stats, undo, snapshot ----
      requestExport: function (format, opts) {
        var f = String(format || "mp4").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        if (!durationMs())
          return { ok: false, error: "empty-timeline" };
        opts = opts || {};
        var from = opts.rangeOnly && inMs !== null ? inMs : 0;
        var to = opts.rangeOnly && outMs !== null ? outMs :
          durationMs();
        return { ok: true, intent: { type: "video-export",
          format: f, title: title, fps: fps, width: width,
          height: height, fromMs: from, toMs: to,
          durationMs: to - from, tracks: tracks.length,
          clips: totalClips(), chapters: model.markers(true)
            .length, cues: cues.length } };
      },
      // reportRenderProgress: reports the render progress.
      reportRenderProgress: function (pct, stateName) {
        if (!inList(["rendering", "done", "failed",
            "cancelled"], stateName || "rendering"))
          return { ok: false, error: "bad-state" };
        render = { pct: clamp(Math.round(num(pct) || 0),
            0, 100),
          state: stateName || "rendering" };
        if (render.state === "done") render.pct = 100;
        emit("render", null);
        return { ok: true, render: clone(render) };
      },
      // renderState: renders the state.
      renderState: function () { return clone(render); },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "video-save",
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
        return { assets: assets.length, tracks: tracks.length,
          clips: totalClips(), markers: markers.length,
          chapters: markers.filter(function (m) {
            return m.chapter; }).length,
          cues: cues.length, durationMs: durationMs(),
          playheadMs: playheadMs, playing: playing,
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
      // UI: video editor surface descriptor/view.
      view: function () {
        return { project: model.project(),
          tracks: model.tracks(), assets: clone(assets),
          playheadMs: playheadMs, range: model.range(),
          markers: clone(markers), cues: clone(cues),
          stats: model.stats(),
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
        fps = inList(FPS_CHOICES, snap.fps) ? snap.fps : 30;
        width = clamp(Math.round(num(snap.width) || 1920),
          16, 7680);
        height = clamp(Math.round(num(snap.height) || 1080),
          16, 4320);
        assets = []; tracks = []; markers = []; cues = [];
        playing = false; render = null;
        (snap.assets instanceof Array ? snap.assets : [])
          .slice(0, MAX_ASSETS).forEach(function (raw, i) {
            var v = validateAsset(raw);
            if (v.error) errors.push(v.error + ":asset:" + i);
            else if (assetById(v.asset.id))
              errors.push("duplicate-id:asset:" + i);
            else assets.push(v.asset);
          });
        if (snap.tracks.length > MAX_TRACKS)
          errors.push("tracks-full");
        snap.tracks.slice(0, MAX_TRACKS).forEach(
          function (raw, ti) {
            if (!raw || !inList(TRACK_KINDS, raw.kind || "video")) {
              errors.push("bad-kind:track:" + ti); return;
            }
            var track = {
              id: clean(raw.id, MAX_ID) || "track" + (++seq),
              name: clean(raw.name, MAX_NAME) || "Track",
              kind: raw.kind || "video", muted: !!raw.muted,
              locked: !!raw.locked, hidden: !!raw.hidden,
              clips: [] };
            if (trackById(track.id)) {
              errors.push("duplicate-id:track:" + ti); return;
            }
            tracks.push(track);
            (raw.clips instanceof Array ? raw.clips : [])
              .forEach(function (rawClip, ci) {
                var v = validateClip(rawClip, track);
                if (v.error) {
                  errors.push(v.error + ":clip:" + ti + ":" + ci);
                  return;
                }
                if (findClip(v.clip.id)) {
                  errors.push("duplicate-id:clip:" + ti + ":" +
                    ci); return;
                }
                if (overlaps(track, v.clip, null)) {
                  errors.push("clip-overlap:clip:" + ti + ":" +
                    ci); return;
                }
                track.clips.push(v.clip);
              });
            sortClips(track);
          });
        if (totalClips() > MAX_CLIPS) errors.push("clips-full");
        (snap.markers instanceof Array ? snap.markers : [])
          .slice(0, MAX_MARKERS).forEach(function (raw) {
            var label = raw && clean(raw.label, MAX_NAME);
            if (label) markers.push({
              id: clean(raw.id, MAX_ID) || "marker" + (++seq),
              atMs: ms(raw.atMs, 0), label: label,
              chapter: !!raw.chapter });
          });
        markers.sort(function (a, b) {
          return a.atMs - b.atMs; });
        (snap.cues instanceof Array ? snap.cues : [])
          .slice(0, MAX_CUES).forEach(function (raw, i) {
            var text = raw && clean(raw.text, 500);
            var start = raw ? ms(raw.startMs, 0) : 0;
            var end = raw ? ms(raw.endMs, 0) : 0;
            if (!text || end <= start) {
              errors.push("bad-cue:cue:" + i); return;
            }
            if (cues.some(function (c) {
                return start < c.endMs && c.startMs < end; })) {
              errors.push("cue-overlap:cue:" + i); return;
            }
            cues.push({ id: clean(raw.id, MAX_ID) ||
              "cue" + (++seq), startMs: start, endMs: end,
              text: text });
          });
        cues.sort(function (a, b) {
          return a.startMs - b.startMs; });
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        playheadMs = clamp(ms(snap.playheadMs, 0), 0,
          Math.max(0, durationMs()));
        inMs = snap.inMs === null || snap.inMs === undefined ?
          null : ms(snap.inMs, 0);
        outMs = snap.outMs === null ||
          snap.outMs === undefined ? null : ms(snap.outMs, 0);
        if (inMs !== null && outMs !== null && outMs <= inMs) {
          inMs = null; outMs = null;
        }
        loopRange = !!snap.loopRange;
        snapMs = clamp(Math.round(num(snap.snapMs) || 250),
          0, 5000);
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

    if (opts.assets instanceof Array)
      opts.assets.slice(0, MAX_ASSETS).forEach(function (raw) {
        var v = validateAsset(raw);
        if (v.asset && !assetById(v.asset.id))
          assets.push(v.asset);
      });
    if (opts.tracks instanceof Array)
      opts.tracks.slice(0, MAX_TRACKS).forEach(function (raw) {
        model.addTrack(raw);
      });
    if (!tracks.length) {
      model.addTrack({ name: "Video 1", kind: "video" });
      model.addTrack({ name: "Audio 1", kind: "audio" });
    }
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createVideoEditor: createVideoEditor,
    TRACK_KINDS: TRACK_KINDS.slice(0),
    TRANSITIONS: TRANSITIONS.slice(0),
    EFFECTS: EFFECTS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VideoEditorModel;
if (typeof globalThis !== "undefined")
  globalThis.VideoEditorModel = VideoEditorModel;
