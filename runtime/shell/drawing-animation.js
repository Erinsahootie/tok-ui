// Drawing animation model (tok-ui 0.99.90):
// pure JS, ES5, require()s nothing. Frame-by-
// frame (flipbook) animation state only: no
// rasteriser, encoder or file format here --
// the host paints strokes and encodes exports
// from the frame plan. The model owns projects
// (canvas size, fps, loop mode), layers
// (visible/locked/opacity/blend, reorder),
// frames with hold durations and capped vector
// strokes, onion-skin neighbours, deterministic
// caller-clock playback (loop / ping-pong /
// once, seek by frame or time), and export
// plans. A live playback snapshots paused at
// its frame; strokes are caller geometry, never
// pixels, and a locked layer refuses strokes.
var DrawingAnimation = (function () {
  var MAX_PROJECTS = 32, MAX_FRAMES = 512;
  var MAX_LAYERS = 32, MAX_STROKES = 4096;
  var MAX_POINTS = 1024, MAX_UNDO = 64;
  var LOOP_MODES = ["loop", "pingpong", "once"];
  var BLENDS = ["normal", "multiply", "screen",
    "overlay", "darken", "lighten"];
  var TOOLS = ["pen", "pencil", "brush", "eraser",
    "line", "rect", "ellipse", "fill"];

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
  // cleanColor: returns the clean color.
  function cleanColor(v, fallback) {
    return typeof v === "string" &&
      /^#[0-9a-fA-F]{6}$/.test(v)
      ? v.toUpperCase() : fallback;
  }

  // createDrawingAnimation: creates the drawing animation model with
  // validated state and intents.
  function createDrawingAnimation(opts) {
    opts = isObj(opts) ? opts : {};
    var projects = [], activeId = null;
    var playback = { state: "stopped", frameIndex: 0,
      direction: 1, startedAtMs: null,
      frameStartedAtMs: null, loops: 0 };
    var undoStack = [], seq = 0;
    var stats = { projectOps: 0, frameOps: 0,
      layerOps: 0, playbackOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "drawanim-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findProject: finds the project.
    function findProject(id) {
      var found = null;
      projects.forEach(function (p) {
        if (p.id === id) found = p;
      });
      return found;
    }
    // active: returns the active entry.
    function active() {
      return activeId ? findProject(activeId) : null;
    }
    // totalStrokes: returns the total strokes.
    function totalStrokes(project) {
      return project.frames.reduce(function (n, f) {
        return n + f.strokes.length;
      }, 0);
    }
    // frameDurationMs: returns the frame duration ms.
    function frameDurationMs(project, frame) {
      return frame.hold * 1000 / project.fps;
    }
    // totalDurationMs: returns the total duration ms.
    function totalDurationMs(project) {
      return project.frames.reduce(function (n, f) {
        return n + frameDurationMs(project, f);
      }, 0);
    }
    // projectView: projects the view.
    function projectView(p) {
      var copy = clone(p);
      copy.totalDurationMs = Math.round(
        totalDurationMs(p));
      copy.totalStrokes = totalStrokes(p);
      return copy;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo(project) {
      undoStack.push({ projectId: project.id,
        frames: clone(project.frames) });
      while (undoStack.length > MAX_UNDO)
        undoStack.shift();
    }

    // projectOp: projects the op.
    function projectOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create") {
        var title = oneLine(raw.title, 120);
        if (!title)
          return invalid("bad-title", null, raw.nowMs);
        if (projects.length >= MAX_PROJECTS)
          return invalid("too-many-projects", null,
            raw.nowMs);
        seq++;
        var project = { id: "anim-" + seq,
          title: title,
          width: intIn(raw.width, 16, 4096, 640),
          height: intIn(raw.height, 16, 4096, 480),
          fps: intIn(raw.fps, 1, 60, 12),
          loopMode: LOOP_MODES.indexOf(raw.loopMode)
            >= 0 ? raw.loopMode : "loop",
          background: cleanColor(raw.background,
            "#FFFFFF"),
          onionBefore: intIn(raw.onionBefore, 0, 4,
            1),
          onionAfter: intIn(raw.onionAfter, 0, 4, 1),
          layers: [{ id: "layer-" + seq,
            name: "Layer 1", visible: true,
            locked: false, opacityPermille: 1000,
            blend: "normal" }],
          frames: [] };
        seq++;
        project.frames.push({ id: "frame-" + seq,
          name: "Frame 1", hold: 1, strokes: [] });
        projects.push(project);
        activeId = project.id;
        playback = { state: "stopped", frameIndex: 0,
          direction: 1, startedAtMs: null,
          frameStartedAtMs: null, loops: 0 };
        stats.projectOps++;
        return { ok: true, action: action,
          project: projectView(project),
          intents: [{ type: "drawanim-project",
            action: action, projectId: project.id,
            projects: projects.length,
            frames: project.frames.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "open" || action === "update" ||
          action === "delete") {
        var target = findProject(raw.projectId);
        if (!target)
          return invalid("unknown-project",
            raw.projectId, raw.nowMs);
        if (action === "open") {
          activeId = target.id;
          playback.state = "stopped";
          playback.frameIndex = 0;
          playback.direction = 1;
          playback.loops = 0;
        } else if (action === "delete") {
          if (raw.confirm !== true)
            return invalid("confirm-required",
              target.id, raw.nowMs);
          projects = projects.filter(function (p) {
            return p.id !== target.id;
          });
          if (activeId === target.id)
            activeId = projects.length
              ? projects[0].id : null;
        } else {
          if (oneLine(raw.title, 120))
            target.title = oneLine(raw.title, 120);
          if (raw.fps !== undefined)
            target.fps = intIn(raw.fps, 1, 60,
              target.fps);
          if (LOOP_MODES.indexOf(raw.loopMode) >= 0)
            target.loopMode = raw.loopMode;
          if (raw.background !== undefined)
            target.background = cleanColor(
              raw.background, target.background);
          if (raw.onionBefore !== undefined)
            target.onionBefore = intIn(
              raw.onionBefore, 0, 4,
              target.onionBefore);
          if (raw.onionAfter !== undefined)
            target.onionAfter = intIn(raw.onionAfter,
              0, 4, target.onionAfter);
        }
        stats.projectOps++;
        return { ok: true, action: action,
          project: action === "delete" ? null
            : projectView(target),
          activeId: activeId,
          intents: [{ type: "drawanim-project",
            action: action, projectId: target.id,
            projects: projects.length,
            frames: target.frames.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.projectOps++;
      return { ok: true, action: action,
        projects: projects.map(projectView),
        activeId: activeId,
        intents: [{ type: "drawanim-project",
          action: action, projectId: activeId,
          projects: projects.length,
          frames: active() ? active().frames.length
            : 0,
          atMs: num(raw.nowMs) }] };
    }

    // cleanStroke: returns the clean stroke.
    function cleanStroke(raw, project) {
      raw = isObj(raw) ? raw : {};
      var layer = null;
      project.layers.forEach(function (l) {
        if (l.id === raw.layerId) layer = l;
      });
      if (!layer) layer = project.layers[0];
      if (!layer) return { error: "no-layer" };
      if (layer.locked) return { error: "layer-locked" };
      if (!Array.isArray(raw.points) ||
          !raw.points.length ||
          raw.points.length > MAX_POINTS)
        return { error: "bad-points" };
      var points = [];
      for (var i = 0; i < raw.points.length; i++) {
        var p = raw.points[i];
        var x = Array.isArray(p) ? num(p[0])
          : isObj(p) ? num(p.x) : null;
        var y = Array.isArray(p) ? num(p[1])
          : isObj(p) ? num(p.y) : null;
        if (x === null || y === null)
          return { error: "bad-points" };
        points.push([clamp(Math.round(x), -4096,
          8192), clamp(Math.round(y), -4096, 8192)]);
      }
      seq++;
      return { stroke: { id: "stroke-" + seq,
        layerId: layer.id,
        tool: TOOLS.indexOf(raw.tool) >= 0 ? raw.tool
          : "pen",
        color: cleanColor(raw.color, "#101014"),
        width: intIn(raw.width, 1, 128, 3),
        opacityPermille: intIn(raw.opacityPermille,
          0, 1000, 1000),
        points: points } };
    }
    // frameAt: returns the frame at.
    function frameAt(project, raw) {
      var at = raw.frameIndex !== undefined
        ? intIn(raw.frameIndex, -1, MAX_FRAMES, -1)
        : playback.frameIndex;
      return at >= 0 && at < project.frames.length
        ? at : -1;
    }
    // frameOp: returns the frame op.
    function frameOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var project = raw.projectId
        ? findProject(raw.projectId) : active();
      if (!project)
        return invalid("no-project", raw.projectId,
          raw.nowMs);
      var at = frameAt(project, raw);
      if (action === "add" || action === "duplicate") {
        if (project.frames.length >= MAX_FRAMES)
          return invalid("too-many-frames", null,
            raw.nowMs);
        pushUndo(project);
        seq++;
        var insertAt = action === "duplicate"
          ? (at < 0 ? project.frames.length - 1 : at)
          : intIn(raw.afterIndex, -1, MAX_FRAMES,
              project.frames.length - 1);
        var source = action === "duplicate"
          ? project.frames[insertAt] : null;
        var frame = { id: "frame-" + seq,
          name: oneLine(raw.name, 80) ||
            ("Frame " + (insertAt + 2)),
          hold: intIn(raw.hold, 1, 240,
            source ? source.hold : 1),
          strokes: source && raw.copyStrokes !== false
            ? clone(source.strokes) : [] };
        if (totalStrokes(project) +
            frame.strokes.length > MAX_STROKES)
          return invalid("too-many-strokes", null,
            raw.nowMs);
        project.frames.splice(insertAt + 1, 0, frame);
        playback.frameIndex = insertAt + 1;
      } else if (action === "delete") {
        if (at < 0)
          return invalid("unknown-frame", null,
            raw.nowMs);
        if (project.frames.length <= 1)
          return invalid("last-frame", null, raw.nowMs);
        pushUndo(project);
        project.frames.splice(at, 1);
        playback.frameIndex = clamp(
          playback.frameIndex, 0,
          project.frames.length - 1);
      } else if (action === "move") {
        var to = intIn(raw.toIndex, -1, MAX_FRAMES,
          -1);
        if (at < 0 || to < 0 ||
            to >= project.frames.length)
          return invalid("unknown-frame", null,
            raw.nowMs);
        pushUndo(project);
        var moved = project.frames.splice(at, 1)[0];
        project.frames.splice(to, 0, moved);
        playback.frameIndex = to;
      } else if (action === "set-hold" ||
          action === "rename") {
        if (at < 0)
          return invalid("unknown-frame", null,
            raw.nowMs);
        if (action === "set-hold")
          project.frames[at].hold = intIn(raw.hold,
            1, 240, project.frames[at].hold);
        else if (oneLine(raw.name, 80))
          project.frames[at].name = oneLine(raw.name,
            80);
      } else if (action === "add-stroke") {
        if (at < 0)
          return invalid("unknown-frame", null,
            raw.nowMs);
        if (totalStrokes(project) >= MAX_STROKES)
          return invalid("too-many-strokes", null,
            raw.nowMs);
        var cleaned = cleanStroke(raw.stroke, project);
        if (cleaned.error)
          return invalid(cleaned.error, null,
            raw.nowMs);
        pushUndo(project);
        project.frames[at].strokes.push(
          cleaned.stroke);
      } else if (action === "clear") {
        if (at < 0)
          return invalid("unknown-frame", null,
            raw.nowMs);
        pushUndo(project);
        project.frames[at].strokes = raw.layerId
          ? project.frames[at].strokes.filter(
              function (s) {
                return s.layerId !== raw.layerId;
              }) : [];
      } else if (action === "undo") {
        var entry = null;
        for (var i = undoStack.length - 1; i >= 0;
            i--) {
          if (undoStack[i].projectId === project.id) {
            entry = undoStack.splice(i, 1)[0];
            break;
          }
        }
        if (!entry)
          return invalid("nothing-to-undo", null,
            raw.nowMs);
        project.frames = entry.frames;
        playback.frameIndex = clamp(
          playback.frameIndex, 0,
          project.frames.length - 1);
      } else if (action !== "view" &&
          action !== "onion") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var current = clamp(playback.frameIndex, 0,
        project.frames.length - 1);
      var onion = { before: [], after: [] };
      var k;
      for (k = 1; k <= project.onionBefore; k++)
        if (current - k >= 0)
          onion.before.push(current - k);
      for (k = 1; k <= project.onionAfter; k++)
        if (current + k < project.frames.length)
          onion.after.push(current + k);
      stats.frameOps++;
      return { ok: true, action: action,
        projectId: project.id,
        frames: project.frames.map(function (f, i) {
          return { index: i, id: f.id, name: f.name,
            hold: f.hold,
            durationMs: Math.round(
              frameDurationMs(project, f)),
            strokes: f.strokes.length };
        }),
        currentIndex: current,
        current: clone(project.frames[current]),
        onion: onion,
        totalDurationMs: Math.round(
          totalDurationMs(project)),
        intents: [{ type: "drawanim-frame",
          action: action, projectId: project.id,
          frames: project.frames.length,
          currentIndex: current,
          strokes: totalStrokes(project),
          atMs: num(raw.nowMs) }] };
    }

    // layerOp: returns the layer op.
    function layerOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var project = raw.projectId
        ? findProject(raw.projectId) : active();
      if (!project)
        return invalid("no-project", raw.projectId,
          raw.nowMs);
      var layer = null;
      project.layers.forEach(function (l) {
        if (l.id === raw.layerId) layer = l;
      });
      if (action === "add") {
        if (project.layers.length >= MAX_LAYERS)
          return invalid("too-many-layers", null,
            raw.nowMs);
        seq++;
        layer = { id: "layer-" + seq,
          name: oneLine(raw.name, 80) ||
            ("Layer " + (project.layers.length + 1)),
          visible: true, locked: false,
          opacityPermille: intIn(raw.opacityPermille,
            0, 1000, 1000),
          blend: BLENDS.indexOf(raw.blend) >= 0
            ? raw.blend : "normal" };
        project.layers.push(layer);
      } else if (action === "update" ||
          action === "delete" || action === "move") {
        if (!layer)
          return invalid("unknown-layer", raw.layerId,
            raw.nowMs);
        if (action === "update") {
          if (oneLine(raw.name, 80))
            layer.name = oneLine(raw.name, 80);
          if (raw.visible !== undefined)
            layer.visible = !!raw.visible;
          if (raw.locked !== undefined)
            layer.locked = !!raw.locked;
          if (raw.opacityPermille !== undefined)
            layer.opacityPermille = intIn(
              raw.opacityPermille, 0, 1000,
              layer.opacityPermille);
          if (BLENDS.indexOf(raw.blend) >= 0)
            layer.blend = raw.blend;
        } else if (action === "delete") {
          if (project.layers.length <= 1)
            return invalid("last-layer", null,
              raw.nowMs);
          var used = project.frames.some(function (f) {
            return f.strokes.some(function (s) {
              return s.layerId === layer.id;
            });
          });
          if (used && raw.cascade !== true)
            return invalid("layer-has-strokes",
              layer.id, raw.nowMs);
          pushUndo(project);
          project.frames.forEach(function (f) {
            f.strokes = f.strokes.filter(function (s) {
              return s.layerId !== layer.id;
            });
          });
          project.layers = project.layers.filter(
            function (l) { return l.id !== layer.id; });
        } else {
          var from = project.layers.indexOf(layer);
          var to = intIn(raw.toIndex, -1, MAX_LAYERS,
            -1);
          if (to < 0 || to >= project.layers.length)
            return invalid("unknown-layer", null,
              raw.nowMs);
          project.layers.splice(from, 1);
          project.layers.splice(to, 0, layer);
        }
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.layerOps++;
      return { ok: true, action: action,
        projectId: project.id,
        layers: clone(project.layers),
        intents: [{ type: "drawanim-layer",
          action: action, projectId: project.id,
          layers: project.layers.length,
          layerId: layer ? layer.id : null,
          atMs: num(raw.nowMs) }] };
    }

    // playbackView: returns the playback view.
    function playbackView(project) {
      return { state: playback.state,
        frameIndex: playback.frameIndex,
        frameId: project && project.frames[
          playback.frameIndex]
          ? project.frames[playback.frameIndex].id
          : null,
        direction: playback.direction,
        loops: playback.loops,
        totalDurationMs: project ? Math.round(
          totalDurationMs(project)) : 0 };
    }
    // advance: advances.
    function advance(project, steps) {
      var ended = false;
      for (var i = 0; i < steps; i++) {
        var next = playback.frameIndex +
          playback.direction;
        if (next >= project.frames.length ||
            next < 0) {
          if (project.loopMode === "once") {
            playback.frameIndex = clamp(
              playback.frameIndex, 0,
              project.frames.length - 1);
            playback.state = "ended";
            ended = true;
            break;
          } else if (project.loopMode ===
              "pingpong" && project.frames.length > 1) {
            playback.direction = -playback.direction;
            playback.loops++;
            next = playback.frameIndex +
              playback.direction;
          } else {
            playback.loops++;
            next = 0;
          }
        }
        playback.frameIndex = clamp(next, 0,
          project.frames.length - 1);
      }
      return ended;
    }
    // playbackOp: returns the playback op.
    function playbackOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "view";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var project = active();
      if (!project)
        return invalid("no-project", null, raw.nowMs);
      if (action === "play" || action === "resume") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        if (playback.state === "ended") {
          playback.frameIndex = 0;
          playback.direction = 1;
        }
        playback.state = "playing";
        playback.frameStartedAtMs = Math.floor(
          raw.nowMs);
      } else if (action === "pause") {
        if (playback.state === "playing")
          playback.state = "paused";
        playback.frameStartedAtMs = null;
      } else if (action === "stop") {
        playback.state = "stopped";
        playback.frameIndex = 0;
        playback.direction = 1;
        playback.loops = 0;
        playback.frameStartedAtMs = null;
      } else if (action === "seek") {
        var at = raw.frameIndex !== undefined
          ? intIn(raw.frameIndex, -1, MAX_FRAMES, -1)
          : null;
        if (at === null && num(raw.atMsInTimeline) !==
            null) {
          var target = clamp(raw.atMsInTimeline, 0,
            totalDurationMs(project));
          var acc = 0;
          at = project.frames.length - 1;
          for (var i = 0; i < project.frames.length;
              i++) {
            var dur = frameDurationMs(project,
              project.frames[i]);
            if (target < acc + dur) { at = i; break; }
            acc += dur;
          }
        }
        if (at === null || at < 0 ||
            at >= project.frames.length)
          return invalid("unknown-frame", null,
            raw.nowMs);
        playback.frameIndex = at;
        if (playback.state === "ended")
          playback.state = "paused";
        if (num(raw.nowMs) !== null)
          playback.frameStartedAtMs = Math.floor(
            raw.nowMs);
      } else if (action === "step") {
        var steps = intIn(raw.steps, -64, 64, 1);
        if (steps >= 0) advance(project, steps);
        else playback.frameIndex = clamp(
          playback.frameIndex + steps, 0,
          project.frames.length - 1);
        if (playback.state === "playing")
          playback.state = "paused";
      } else if (action === "tick") {
        if (num(raw.nowMs) === null)
          return invalid("bad-clock", null, raw.nowMs);
        if (playback.state === "playing") {
          var now = Math.floor(raw.nowMs);
          var guard = 0;
          while (playback.state === "playing" &&
              guard < MAX_FRAMES * 4) {
            var frame = project.frames[
              playback.frameIndex];
            var dur = frameDurationMs(project, frame);
            if (now - playback.frameStartedAtMs < dur)
              break;
            playback.frameStartedAtMs += dur;
            advance(project, 1);
            guard++;
          }
          if (guard >= MAX_FRAMES * 4)
            playback.frameStartedAtMs = now;
        }
      } else if (action !== "view") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.playbackOps++;
      return { ok: true, action: action,
        playback: playbackView(project),
        current: clone(project.frames[
          playback.frameIndex]),
        intents: [{ type: "drawanim-playback",
          action: action, projectId: project.id,
          state: playback.state,
          frameIndex: playback.frameIndex,
          loops: playback.loops,
          atMs: num(raw.nowMs) }] };
    }

    // exportAnimation: exports the animation.
    function exportAnimation(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var project = raw.projectId
        ? findProject(raw.projectId) : active();
      if (!project)
        return invalid("no-project", raw.projectId,
          raw.nowMs);
      var text;
      if (format === "summary") {
        text = project.title + ": " +
          project.frames.length + " frames at " +
          project.fps + " fps, " +
          Math.round(totalDurationMs(project)) +
          " ms, " + project.layers.length +
          " layers, " + totalStrokes(project) +
          " strokes (" + project.loopMode + ")\n";
      } else if (format === "csv") {
        text = "index,frame,hold,duration_ms,strokes\n" +
          project.frames.map(function (f, i) {
            return [i, f.name.replace(/,/g, " "),
              f.hold, Math.round(frameDurationMs(
                project, f)), f.strokes.length]
              .join(",");
          }).join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify(projectView(project),
          null, 2) + "\n";
      } else if (format === "render-plan") {
        // Host encodes; plan names every frame in
        // playback order for one pass.
        text = JSON.stringify({ projectId: project.id,
          width: project.width, height: project.height,
          fps: project.fps, loopMode: project.loopMode,
          background: project.background,
          frames: project.frames.map(function (f, i) {
            return { index: i, id: f.id, hold: f.hold,
              durationMs: Math.round(
                frameDurationMs(project, f)),
              layers: project.layers.filter(
                function (l) { return l.visible; })
                .map(function (l) { return l.id; }),
              strokes: f.strokes.length };
          }) }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "drawanim-export",
          format: format, projectId: project.id,
          frames: project.frames.length,
          length: text.length, atMs: num(raw.nowMs) }] };
    }

    return {
      projectOp: projectOp, frameOp: frameOp,
      layerOp: layerOp, playbackOp: playbackOp,
      exportAnimation: exportAnimation,
      // view: builds the read-only view of the current state.
      // UI: drawing animation surface descriptor/view.
      view: function () {
        var p = active();
        return { projects: projects.length,
          activeId: activeId,
          frames: p ? p.frames.length : 0,
          layers: p ? p.layers.length : 0,
          playback: playbackView(p),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: drawing animation surface descriptor/view.
      descriptor: function () {
        var p = active();
        return { kind: "panel",
          id: "drawing-animation",
          children: [{ kind: "col", children: [
            { kind: "label", label: p ? p.title +
              ": frame " + (playback.frameIndex + 1) +
              "/" + p.frames.length + " (" +
              playback.state + ")" : "no project" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var snapPlayback = clone(playback);
        if (snapPlayback.state === "playing")
          snapPlayback.state = "paused";
        snapPlayback.frameStartedAtMs = null;
        snapPlayback.startedAtMs = null;
        return { version: 1, projects: clone(projects),
          activeId: activeId, playback: snapPlayback,
          seq: seq, counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.projects) ||
            snap.projects.length > MAX_PROJECTS)
          return { ok: false, error: "bad-snapshot" };
        projects = snap.projects.filter(isObj).map(
          function (p) {
            var layers = Array.isArray(p.layers)
              ? p.layers.slice(0, MAX_LAYERS)
                  .filter(isObj).map(function (l) {
                    return { id: oneLine(l.id, 64),
                      name: oneLine(l.name, 80),
                      visible: l.visible !== false,
                      locked: !!l.locked,
                      opacityPermille: intIn(
                        l.opacityPermille, 0, 1000,
                        1000),
                      blend: BLENDS.indexOf(l.blend) >= 0
                        ? l.blend : "normal" };
                  }).filter(function (l) {
                    return l.id;
                  }) : [];
            if (!layers.length)
              layers = [{ id: "layer-restored",
                name: "Layer 1", visible: true,
                locked: false, opacityPermille: 1000,
                blend: "normal" }];
            var frames = Array.isArray(p.frames)
              ? p.frames.slice(0, MAX_FRAMES)
                  .filter(isObj).map(function (f) {
                    return { id: oneLine(f.id, 64),
                      name: oneLine(f.name, 80),
                      hold: intIn(f.hold, 1, 240, 1),
                      strokes: Array.isArray(f.strokes)
                        ? clone(f.strokes.slice(0,
                            MAX_STROKES)) : [] };
                  }).filter(function (f) {
                    return f.id;
                  }) : [];
            if (!frames.length)
              frames = [{ id: "frame-restored",
                name: "Frame 1", hold: 1, strokes: [] }];
            return { id: oneLine(p.id, 64),
              title: oneLine(p.title, 120),
              width: intIn(p.width, 16, 4096, 640),
              height: intIn(p.height, 16, 4096, 480),
              fps: intIn(p.fps, 1, 60, 12),
              loopMode: LOOP_MODES.indexOf(p.loopMode)
                >= 0 ? p.loopMode : "loop",
              background: cleanColor(p.background,
                "#FFFFFF"),
              onionBefore: intIn(p.onionBefore, 0, 4,
                1),
              onionAfter: intIn(p.onionAfter, 0, 4, 1),
              layers: layers, frames: frames };
          }).filter(function (p) {
            return p.id && p.title;
          });
        activeId = findProject(snap.activeId)
          ? snap.activeId
          : (projects.length ? projects[0].id : null);
        var paused = false;
        playback = { state: "stopped", frameIndex: 0,
          direction: 1, startedAtMs: null,
          frameStartedAtMs: null, loops: 0 };
        if (isObj(snap.playback) && active()) {
          playback.frameIndex = clamp(intIn(
            snap.playback.frameIndex, 0, MAX_FRAMES,
            0), 0, active().frames.length - 1);
          playback.direction =
            snap.playback.direction === -1 ? -1 : 1;
          playback.loops = intIn(snap.playback.loops,
            0, 100000, 0);
          playback.state = snap.playback.state ===
              "paused" || snap.playback.state ===
              "playing" ? "paused"
            : snap.playback.state === "ended"
              ? "ended" : "stopped";
          paused = playback.state === "paused";
        }
        undoStack = [];
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, projects: projects.length,
          activeId: activeId, playbackPaused: paused };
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
  return { createDrawingAnimation:
    createDrawingAnimation };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DrawingAnimation;
if (typeof globalThis !== "undefined")
  globalThis.DrawingAnimation = DrawingAnimation;
