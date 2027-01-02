// 3D scene editor model (rustos UI R42): pure JS,
// ES5. A scene graph of objects (mesh primitives /
// group / light / camera markers) with validated
// transforms (position, rotation degrees, non-zero
// scale), parent hierarchy with cycle and depth
// refusal, materials, selection (single/multi),
// grid/angle snapping, duplicate/delete subtrees,
// deterministic camera orbit/pan/zoom, keyframe
// animation sampled by linear interpolation, and
// import/export/render intents for the host. World
// transform is the documented simple composition
// (ancestor positions summed, rotations summed,
// scales multiplied) -- enough for editor readouts
// and bounds; the host renderer owns real matrices.
// No geometry, GPU or file claim: the host owns
// meshes and answers {type:"scene-..."} intents.
// Deterministic, validation never throws, caps
// explicit. Snapshot keeps scene/objects/keyframes;
// undo, live animation playback and render progress
// never restore.
var SceneEditorModel = (function () {
  var MAX_OBJECTS = 2000, MAX_DEPTH = 32;
  var MAX_KEYFRAMES = 10000, MAX_LIGHTS = 64;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var MAX_COORD = 1000000;
  var KINDS = ["group", "box", "sphere", "cylinder",
    "cone", "plane", "mesh", "light", "camera", "empty"];
  var LIGHT_KINDS = ["point", "directional", "spot",
    "ambient"];
  var ANIM_PROPS = ["position", "rotation", "scale"];
  var EXPORT_FORMATS = ["gltf", "glb", "obj", "stl",
    "fbx"];
  var EASINGS = ["linear", "step", "ease-in", "ease-out",
    "ease-in-out"];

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
  // round3: rounds a number to three decimal places.
  function round3(v) { return Math.round(v * 1000) / 1000; }
  // colour: returns the colour.
  function colour(v, fallback) {
    if (typeof v !== "string") return fallback;
    v = v.replace(/^\s+|\s+$/g, "");
    return /^#[0-9a-fA-F]{6}$/.test(v) ?
      v.toUpperCase() : null;
  }
  // {x,y,z} with per-axis fallback; null when a
  // supplied axis is not a finite number.
  function vec(raw, fallback) {
    if (raw === undefined || raw === null)
      return clone(fallback);
    if (typeof raw !== "object") return null;
    var out = {}, axes = ["x", "y", "z"], i, v;
    for (i = 0; i < 3; i++) {
      v = raw[axes[i]];
      if (v === undefined) out[axes[i]] = fallback[axes[i]];
      else if (num(v) === null) return null;
      else out[axes[i]] = clamp(round3(v),
        -MAX_COORD, MAX_COORD);
    }
    return out;
  }
  // wrapDeg: wraps the deg.
  function wrapDeg(v) {
    v = v % 360;
    if (v > 180) v -= 360;
    if (v < -180) v += 360;
    return round3(v);
  }

  // createSceneEditor: creates the scene editor model with validated
  // state and intents.
  function createSceneEditor(opts) {
    opts = opts || {};
    var title = clean(opts.title, 200) || "Untitled scene";
    var background = colour(opts.background, "#101014") ||
      "#101014";
    var fog = null; // {colour,near,far} or null
    var gridSize = clamp(num(opts.gridSize) || 1, 0.01, 1000);
    var snapEnabled = opts.snap !== false;
    var angleSnapDeg = clamp(Math.round(
      num(opts.angleSnapDeg) || 15), 1, 90);
    var objects = []; // flat, parentId links
    var selection = []; // object ids, order kept
    var camera = {
      position: { x: 8, y: 6, z: 8 },
      target: { x: 0, y: 0, z: 0 },
      fovDeg: 50, near: 0.1, far: 1000 };
    var durationMs = clamp(Math.round(
      num(opts.durationMs) || 10000), 100, 3600000);
    var playheadMs = 0, playing = false, loopAnim = true;
    var rendering = null; // host-reported progress
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, objects: objects.length,
            selection: selection.slice(0) });
        } catch (e) { /* host listener bug */ }
      }
    }
    // byId: returns the by id.
    function byId(id) {
      for (var i = 0; i < objects.length; i++)
        if (objects[i].id === id) return objects[i];
      return null;
    }
    // childrenOf: returns the children of.
    function childrenOf(id) {
      return objects.filter(function (o) {
        return o.parentId === id; });
    }
    // depthOf: returns the depth of.
    function depthOf(obj) {
      var depth = 0, cur = obj, guard = 0;
      while (cur && cur.parentId && guard++ <= MAX_DEPTH) {
        cur = byId(cur.parentId);
        depth++;
      }
      return depth;
    }
    // isDescendant: reports whether the descendant condition holds.
    function isDescendant(maybeChildId, ancestorId) {
      var cur = byId(maybeChildId), guard = 0;
      while (cur && guard++ <= MAX_OBJECTS) {
        if (cur.id === ancestorId) return true;
        cur = cur.parentId ? byId(cur.parentId) : null;
      }
      return false;
    }
    // subtreeIds: returns the subtree ids.
    function subtreeIds(id) {
      var out = [id], i;
      for (i = 0; i < out.length; i++)
        childrenOf(out[i]).forEach(function (c) {
          out.push(c.id); });
      return out;
    }
    // state: returns the current state.
    function state() {
      return { title: title, background: background,
        fog: clone(fog), gridSize: gridSize,
        snapEnabled: snapEnabled,
        angleSnapDeg: angleSnapDeg,
        objects: clone(objects),
        selection: selection.slice(0),
        camera: clone(camera), durationMs: durationMs,
        playheadMs: playheadMs, loopAnim: loopAnim,
        seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; background = s.background;
      fog = clone(s.fog); gridSize = s.gridSize;
      snapEnabled = s.snapEnabled;
      angleSnapDeg = s.angleSnapDeg;
      objects = clone(s.objects);
      selection = s.selection.slice(0);
      camera = clone(s.camera);
      durationMs = s.durationMs;
      playheadMs = s.playheadMs; loopAnim = s.loopAnim;
      seq = s.seq || seq; playing = false;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // totalKeyframes: returns the total keyframes.
    function totalKeyframes() {
      var n = 0;
      objects.forEach(function (o) {
        ANIM_PROPS.forEach(function (p) {
          n += o.keyframes[p].length; });
      });
      return n;
    }
    // validateObject: validates the object.
    function validateObject(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var kind = raw.kind || "box";
      if (!inList(KINDS, kind)) return { error: "bad-kind" };
      var position = vec(raw.position, { x: 0, y: 0, z: 0 });
      var rotation = vec(raw.rotation, { x: 0, y: 0, z: 0 });
      var scale = vec(raw.scale, { x: 1, y: 1, z: 1 });
      if (!position || !rotation || !scale)
        return { error: "bad-transform" };
      if (!scale.x || !scale.y || !scale.z)
        return { error: "bad-scale" };
      rotation = { x: wrapDeg(rotation.x),
        y: wrapDeg(rotation.y), z: wrapDeg(rotation.z) };
      var mat = raw.material || {};
      var matColour = colour(mat.colour, "#8F00FF");
      if (!matColour) return { error: "bad-colour" };
      var light = null;
      if (kind === "light") {
        var lk = (raw.light && raw.light.kind) || "point";
        if (!inList(LIGHT_KINDS, lk))
          return { error: "bad-light" };
        var lightColour = colour(
          raw.light && raw.light.colour, "#FFFFFF");
        if (!lightColour) return { error: "bad-colour" };
        light = { kind: lk, colour: lightColour,
          intensityPct: clamp(Math.round(num(
            raw.light && raw.light.intensityPct) === null ?
            100 : raw.light.intensityPct), 0, 1000),
          range: clamp(round3(num(
            raw.light && raw.light.range) || 10), 0, MAX_COORD) };
      }
      var keyframes = { position: [], rotation: [],
        scale: [] };
      if (raw.keyframes !== undefined) {
        if (typeof raw.keyframes !== "object" ||
            raw.keyframes === null)
          return { error: "bad-keyframes" };
        for (var pi = 0; pi < ANIM_PROPS.length; pi++) {
          var prop = ANIM_PROPS[pi];
          var list = raw.keyframes[prop];
          if (list === undefined) continue;
          if (!(list instanceof Array))
            return { error: "bad-keyframes" };
          for (var ki = 0; ki < list.length; ki++) {
            var kf = validateKeyframe(list[ki], prop);
            if (kf.error) return kf;
            keyframes[prop].push(kf.keyframe);
          }
          keyframes[prop].sort(function (a, b) {
            return a.atMs - b.atMs; });
        }
      }
      return { object: {
        id: clean(raw.id, MAX_ID) || "obj" + (++seq),
        name: clean(raw.name, MAX_NAME) ||
          (kind + " " + (objects.length + 1)),
        kind: kind,
        parentId: clean(raw.parentId, MAX_ID) || null,
        position: position, rotation: rotation,
        scale: scale,
        visible: raw.visible !== false,
        locked: !!raw.locked,
        radius: clamp(round3(num(raw.radius) || 0.5),
          0, MAX_COORD),
        material: { colour: matColour,
          opacityPct: clamp(Math.round(
            num(mat.opacityPct) === null ? 100 :
              mat.opacityPct), 0, 100),
          roughnessPct: clamp(Math.round(
            num(mat.roughnessPct) === null ? 50 :
              mat.roughnessPct), 0, 100),
          metalnessPct: clamp(Math.round(
            num(mat.metalnessPct) || 0), 0, 100),
          emissive: colour(mat.emissive, "#000000") ||
            "#000000" },
        light: light,
        meshRef: kind === "mesh" ?
          (clean(raw.meshRef, 200) || null) : null,
        keyframes: keyframes } };
    }
    // validateKeyframe: validates the keyframe.
    function validateKeyframe(raw, prop) {
      if (!raw || typeof raw !== "object")
        return { error: "bad-keyframe" };
      if (num(raw.atMs) === null || raw.atMs < 0)
        return { error: "bad-keyframe" };
      var fallback = prop === "scale" ?
        { x: 1, y: 1, z: 1 } : { x: 0, y: 0, z: 0 };
      var value = vec(raw.value, fallback);
      if (!value) return { error: "bad-keyframe" };
      if (prop === "scale" &&
          (!value.x || !value.y || !value.z))
        return { error: "bad-scale" };
      if (prop === "rotation")
        value = { x: wrapDeg(value.x), y: wrapDeg(value.y),
          z: wrapDeg(value.z) };
      var easing = raw.easing || "linear";
      if (!inList(EASINGS, easing))
        return { error: "bad-easing" };
      return { keyframe: {
        atMs: clamp(Math.round(raw.atMs), 0, 3600000),
        value: value, easing: easing } };
    }
    // objectView: returns the object view.
    function objectView(o) {
      var view = clone(o);
      view.depth = depthOf(o);
      view.children = childrenOf(o.id).length;
      view.selected = selection.indexOf(o.id) >= 0;
      return view;
    }
    // snapValue: snaps the value.
    function snapValue(v) {
      return snapEnabled ?
        round3(Math.round(v / gridSize) * gridSize) : v;
    }
    // snapAngle: snaps the angle.
    function snapAngle(v) {
      return snapEnabled ? wrapDeg(
        Math.round(v / angleSnapDeg) * angleSnapDeg) :
        wrapDeg(v);
    }
    // ease: eases.
    function ease(name, t) {
      if (name === "step") return 0;
      if (name === "ease-in") return t * t;
      if (name === "ease-out") return 1 - (1 - t) * (1 - t);
      if (name === "ease-in-out")
        return t < 0.5 ? 2 * t * t :
          1 - Math.pow(-2 * t + 2, 2) / 2;
      return t;
    }

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // scene: returns the scene.
      scene: function () {
        return { title: title, background: background,
          fog: clone(fog), gridSize: gridSize,
          snapEnabled: snapEnabled,
          angleSnapDeg: angleSnapDeg,
          objects: objects.length,
          lights: objects.filter(function (o) {
            return o.kind === "light"; }).length,
          durationMs: durationMs, playheadMs: playheadMs };
      },
      // setScene: sets the scene.
      setScene: function (patch) {
        patch = patch || {};
        if (patch.title !== undefined &&
            !clean(patch.title, 200))
          return { ok: false, error: "bad-title" };
        if (patch.background !== undefined &&
            !colour(patch.background, null))
          return { ok: false, error: "bad-colour" };
        if (patch.fog !== undefined && patch.fog !== null) {
          var f = patch.fog;
          if (!colour(f.colour, null) ||
              num(f.near) === null || num(f.far) === null ||
              f.far <= f.near || f.near < 0)
            return { ok: false, error: "bad-fog" };
        }
        pushUndo();
        if (patch.title !== undefined)
          title = clean(patch.title, 200);
        if (patch.background !== undefined)
          background = colour(patch.background, background);
        if (patch.fog !== undefined)
          fog = patch.fog === null ? null : {
            colour: colour(patch.fog.colour, "#101014"),
            near: round3(patch.fog.near),
            far: round3(patch.fog.far) };
        if (patch.gridSize !== undefined &&
            num(patch.gridSize) !== null)
          gridSize = clamp(patch.gridSize, 0.01, 1000);
        if (patch.snap !== undefined)
          snapEnabled = !!patch.snap;
        if (patch.angleSnapDeg !== undefined &&
            num(patch.angleSnapDeg) !== null)
          angleSnapDeg = clamp(Math.round(
            patch.angleSnapDeg), 1, 90);
        if (patch.durationMs !== undefined &&
            num(patch.durationMs) !== null)
          durationMs = clamp(Math.round(patch.durationMs),
            100, 3600000);
        emit("scene", null);
        return { ok: true, scene: model.scene() };
      },

      // ---- objects / hierarchy ----
      objects: function () {
        return objects.map(objectView);
      },
      // object: returns the object.
      object: function (id) {
        var o = byId(id);
        return o ? objectView(o) : null;
      },
      // roots: returns the roots.
      roots: function () {
        return childrenOf(null).map(objectView);
      },
      // children: returns the children.
      children: function (id) {
        return childrenOf(id).map(objectView);
      },
      // addObject: adds the object.
      addObject: function (raw) {
        var v = validateObject(raw);
        if (v.error) return { ok: false, error: v.error };
        var obj = v.object;
        if (byId(obj.id))
          return { ok: false, error: "duplicate-id" };
        if (objects.length >= MAX_OBJECTS)
          return { ok: false, error: "objects-full" };
        if (obj.kind === "light" && objects.filter(
            function (o) { return o.kind === "light"; })
            .length >= MAX_LIGHTS)
          return { ok: false, error: "lights-full" };
        if (obj.parentId) {
          var parent = byId(obj.parentId);
          if (!parent)
            return { ok: false, error: "unknown-parent" };
          if (depthOf(parent) + 1 > MAX_DEPTH)
            return { ok: false, error: "too-deep" };
        }
        if (totalKeyframes() + ANIM_PROPS.reduce(
            function (n, p) {
              return n + obj.keyframes[p].length; }, 0) >
            MAX_KEYFRAMES)
          return { ok: false, error: "keyframes-full" };
        pushUndo(); objects.push(obj);
        emit("object", obj.id);
        return { ok: true, object: objectView(obj) };
      },
      // updateObject: updates the object.
      updateObject: function (id, patch) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        if (o.locked)
          return { ok: false, error: "object-locked" };
        patch = patch || {};
        var merged = clone(o);
        ["name", "visible", "locked", "radius", "meshRef"]
          .forEach(function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        if (patch.material !== undefined) {
          merged.material = clone(o.material);
          ["colour", "opacityPct", "roughnessPct",
            "metalnessPct", "emissive"].forEach(function (k) {
              if (patch.material[k] !== undefined)
                merged.material[k] = patch.material[k];
            });
        }
        if (patch.light !== undefined) merged.light =
          patch.light;
        var v = validateObject(merged);
        if (v.error) return { ok: false, error: v.error };
        v.object.id = id;
        v.object.parentId = o.parentId;
        v.object.position = o.position;
        v.object.rotation = o.rotation;
        v.object.scale = o.scale;
        v.object.keyframes = o.keyframes;
        pushUndo();
        objects[objects.indexOf(o)] = v.object;
        emit("object", id);
        return { ok: true, object: objectView(v.object) };
      },
      // setTransform: sets the transform.
      setTransform: function (id, patch) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        if (o.locked)
          return { ok: false, error: "object-locked" };
        patch = patch || {};
        var position = patch.position === undefined ?
          o.position : vec(patch.position, o.position);
        var rotation = patch.rotation === undefined ?
          o.rotation : vec(patch.rotation, o.rotation);
        var scale = patch.scale === undefined ?
          o.scale : vec(patch.scale, o.scale);
        if (!position || !rotation || !scale)
          return { ok: false, error: "bad-transform" };
        if (!scale.x || !scale.y || !scale.z)
          return { ok: false, error: "bad-scale" };
        pushUndo();
        o.position = position;
        o.rotation = { x: wrapDeg(rotation.x),
          y: wrapDeg(rotation.y), z: wrapDeg(rotation.z) };
        o.scale = scale;
        emit("transform", id);
        return { ok: true, object: objectView(o),
          world: model.worldTransform(id) };
      },
      // Move/rotate/scale the whole selection by a
      // delta, honouring snap when enabled.
      transformSelection: function (delta) {
        if (!selection.length)
          return { ok: false, error: "empty-selection" };
        delta = delta || {};
        var move = vec(delta.move, { x: 0, y: 0, z: 0 });
        var rotate = vec(delta.rotate, { x: 0, y: 0, z: 0 });
        var scaleBy = vec(delta.scaleBy, { x: 1, y: 1, z: 1 });
        if (!move || !rotate || !scaleBy)
          return { ok: false, error: "bad-transform" };
        if (!scaleBy.x || !scaleBy.y || !scaleBy.z)
          return { ok: false, error: "bad-scale" };
        var targets = selection.map(byId).filter(
          function (o) { return o && !o.locked; });
        if (!targets.length)
          return { ok: false, error: "object-locked" };
        pushUndo();
        targets.forEach(function (o) {
          o.position = {
            x: snapValue(round3(o.position.x + move.x)),
            y: snapValue(round3(o.position.y + move.y)),
            z: snapValue(round3(o.position.z + move.z)) };
          o.rotation = {
            x: snapAngle(o.rotation.x + rotate.x),
            y: snapAngle(o.rotation.y + rotate.y),
            z: snapAngle(o.rotation.z + rotate.z) };
          o.scale = {
            x: round3(o.scale.x * scaleBy.x),
            y: round3(o.scale.y * scaleBy.y),
            z: round3(o.scale.z * scaleBy.z) };
        });
        emit("transform", null);
        return { ok: true, moved: targets.length,
          objects: targets.map(objectView) };
      },
      // reparent: returns the reparent.
      reparent: function (id, parentId) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        if (parentId !== null && parentId !== undefined) {
          if (!byId(parentId))
            return { ok: false, error: "unknown-parent" };
          if (isDescendant(parentId, id))
            return { ok: false, error: "parent-cycle" };
          var extra = 0;
          subtreeIds(id).forEach(function (sid) {
            extra = Math.max(extra,
              depthOf(byId(sid)) - depthOf(o)); });
          if (depthOf(byId(parentId)) + 1 + extra > MAX_DEPTH)
            return { ok: false, error: "too-deep" };
        }
        pushUndo();
        o.parentId = parentId || null;
        emit("object", id);
        return { ok: true, object: objectView(o) };
      },
      // duplicateObject: returns the duplicate object.
      duplicateObject: function (id) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        var ids = subtreeIds(id);
        if (objects.length + ids.length > MAX_OBJECTS)
          return { ok: false, error: "objects-full" };
        pushUndo();
        var idMap = {};
        ids.forEach(function (sid) {
          idMap[sid] = "obj" + (++seq); });
        var copies = ids.map(function (sid) {
          var copy = clone(byId(sid));
          copy.id = idMap[sid];
          copy.parentId = sid === id ? o.parentId :
            idMap[byId(sid).parentId];
          if (sid === id) {
            copy.name = (copy.name + " copy").slice(0, MAX_NAME);
            copy.position.x = round3(copy.position.x +
              gridSize);
          }
          return copy;
        });
        copies.forEach(function (c) { objects.push(c); });
        selection = [idMap[id]];
        emit("object", idMap[id]);
        return { ok: true, object: objectView(copies[0]),
          copied: copies.length };
      },
      // deleteObject: deletes the object.
      deleteObject: function (id, confirm) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        var ids = subtreeIds(id);
        if (ids.length > 1 && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        objects = objects.filter(function (x) {
          return ids.indexOf(x.id) < 0; });
        selection = selection.filter(function (sid) {
          return ids.indexOf(sid) < 0; });
        emit("object", id);
        return { ok: true, deleted: ids.length };
      },
      // Simple documented composition (see header).
      worldTransform: function (id) {
        var o = byId(id);
        if (!o) return null;
        var position = clone(o.position);
        var rotation = clone(o.rotation);
        var scale = clone(o.scale);
        var visible = o.visible;
        var cur = o.parentId ? byId(o.parentId) : null;
        var guard = 0;
        while (cur && guard++ <= MAX_DEPTH) {
          position.x = round3(cur.position.x +
            position.x * cur.scale.x);
          position.y = round3(cur.position.y +
            position.y * cur.scale.y);
          position.z = round3(cur.position.z +
            position.z * cur.scale.z);
          rotation.x = wrapDeg(rotation.x + cur.rotation.x);
          rotation.y = wrapDeg(rotation.y + cur.rotation.y);
          rotation.z = wrapDeg(rotation.z + cur.rotation.z);
          scale.x = round3(scale.x * cur.scale.x);
          scale.y = round3(scale.y * cur.scale.y);
          scale.z = round3(scale.z * cur.scale.z);
          if (!cur.visible) visible = false;
          cur = cur.parentId ? byId(cur.parentId) : null;
        }
        var maxScale = Math.max(Math.abs(scale.x),
          Math.abs(scale.y), Math.abs(scale.z));
        return { position: position, rotation: rotation,
          scale: scale, visible: visible,
          worldRadius: round3(o.radius * maxScale) };
      },
      // Whole-scene bounds from world positions/radii.
      bounds: function () {
        if (!objects.length) return null;
        var min = null, max = null;
        objects.forEach(function (o) {
          var w = model.worldTransform(o.id);
          if (!min) {
            min = { x: w.position.x - w.worldRadius,
              y: w.position.y - w.worldRadius,
              z: w.position.z - w.worldRadius };
            max = { x: w.position.x + w.worldRadius,
              y: w.position.y + w.worldRadius,
              z: w.position.z + w.worldRadius };
          } else {
            ["x", "y", "z"].forEach(function (axis) {
              min[axis] = Math.min(min[axis],
                w.position[axis] - w.worldRadius);
              max[axis] = Math.max(max[axis],
                w.position[axis] + w.worldRadius);
            });
          }
        });
        return { min: min, max: max,
          centre: { x: round3((min.x + max.x) / 2),
            y: round3((min.y + max.y) / 2),
            z: round3((min.z + max.z) / 2) },
          size: { x: round3(max.x - min.x),
            y: round3(max.y - min.y),
            z: round3(max.z - min.z) } };
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_NAME);
        if (!q) return [];
        q = q.toLowerCase();
        return objects.filter(function (o) {
          return o.name.toLowerCase().indexOf(q) >= 0 ||
            o.kind.indexOf(q) >= 0;
        }).map(objectView);
      },

      // ---- selection ----
      select: function (id, opts) {
        if (!byId(id))
          return { ok: false, error: "unknown-object" };
        opts = opts || {};
        if (opts.toggle && selection.indexOf(id) >= 0)
          selection = selection.filter(function (sid) {
            return sid !== id; });
        else if (opts.add) {
          if (selection.indexOf(id) < 0) selection.push(id);
        } else selection = [id];
        emit("selection", id);
        return { ok: true, selection: selection.slice(0) };
      },
      // selectAll: selects the all.
      selectAll: function () {
        selection = objects.filter(function (o) {
          return o.visible && !o.locked;
        }).map(function (o) { return o.id; });
        emit("selection", null);
        return { ok: true, selection: selection.slice(0) };
      },
      // clearSelection: clears the selection.
      clearSelection: function () {
        selection = []; emit("selection", null);
        return { ok: true, selection: [] };
      },
      // selection: returns the selection.
      selection: function () { return selection.slice(0); },
      // selectedObjects: returns the selected objects.
      selectedObjects: function () {
        return selection.map(byId).filter(function (o) {
          return !!o; }).map(objectView);
      },

      // ---- camera ----
      camera: function () { return clone(camera); },
      // setCamera: sets the camera.
      setCamera: function (patch) {
        patch = patch || {};
        var position = patch.position === undefined ?
          camera.position : vec(patch.position,
            camera.position);
        var target = patch.target === undefined ?
          camera.target : vec(patch.target, camera.target);
        if (!position || !target)
          return { ok: false, error: "bad-transform" };
        if (patch.fovDeg !== undefined &&
            (num(patch.fovDeg) === null ||
             patch.fovDeg < 10 || patch.fovDeg > 170))
          return { ok: false, error: "bad-fov" };
        var near = patch.near === undefined ? camera.near :
          num(patch.near);
        var far = patch.far === undefined ? camera.far :
          num(patch.far);
        if (near === null || far === null || near <= 0 ||
            far <= near)
          return { ok: false, error: "bad-clip-planes" };
        camera = { position: position, target: target,
          fovDeg: patch.fovDeg === undefined ?
            camera.fovDeg : Math.round(patch.fovDeg),
          near: round3(near), far: round3(far) };
        emit("camera", null);
        return { ok: true, camera: clone(camera),
          distance: model.cameraDistance() };
      },
      // cameraDistance: returns the camera distance.
      cameraDistance: function () {
        var dx = camera.position.x - camera.target.x;
        var dy = camera.position.y - camera.target.y;
        var dz = camera.position.z - camera.target.z;
        return round3(Math.sqrt(dx * dx + dy * dy + dz * dz));
      },
      // Orbit around target: yaw/pitch degrees, pitch
      // clamped away from the poles.
      orbitCamera: function (yawDeg, pitchDeg) {
        if (num(yawDeg) === null || num(pitchDeg) === null)
          return { ok: false, error: "bad-angle" };
        var dx = camera.position.x - camera.target.x;
        var dy = camera.position.y - camera.target.y;
        var dz = camera.position.z - camera.target.z;
        var dist = Math.max(0.001,
          Math.sqrt(dx * dx + dy * dy + dz * dz));
        var yaw = Math.atan2(dx, dz) + yawDeg * Math.PI / 180;
        var pitch = Math.asin(clamp(dy / dist, -1, 1)) +
          pitchDeg * Math.PI / 180;
        pitch = clamp(pitch, -1.45, 1.45);
        camera.position = {
          x: round3(camera.target.x +
            dist * Math.cos(pitch) * Math.sin(yaw)),
          y: round3(camera.target.y +
            dist * Math.sin(pitch)),
          z: round3(camera.target.z +
            dist * Math.cos(pitch) * Math.cos(yaw)) };
        emit("camera", null);
        return { ok: true, camera: clone(camera),
          distance: model.cameraDistance() };
      },
      // zoomCamera: zooms the camera.
      zoomCamera: function (factor) {
        if (num(factor) === null || factor <= 0)
          return { ok: false, error: "bad-factor" };
        var f = clamp(factor, 0.01, 100);
        ["x", "y", "z"].forEach(function (axis) {
          camera.position[axis] = round3(camera.target[axis] +
            (camera.position[axis] - camera.target[axis]) /
            f);
        });
        if (model.cameraDistance() < camera.near)
          return model.zoomCamera(0.5);
        emit("camera", null);
        return { ok: true, camera: clone(camera),
          distance: model.cameraDistance() };
      },
      // frameSelection: returns the frame selection.
      frameSelection: function () {
        var targets = selection.length ?
          selection.map(byId).filter(function (o) {
            return !!o; }) : objects;
        if (!targets.length)
          return { ok: false, error: "empty-scene" };
        var centre = { x: 0, y: 0, z: 0 }, radius = 0.5;
        targets.forEach(function (o) {
          var w = model.worldTransform(o.id);
          centre.x += w.position.x / targets.length;
          centre.y += w.position.y / targets.length;
          centre.z += w.position.z / targets.length;
          radius = Math.max(radius, w.worldRadius);
        });
        centre = { x: round3(centre.x), y: round3(centre.y),
          z: round3(centre.z) };
        var dist = Math.max(1, radius * 4);
        camera.target = centre;
        camera.position = { x: round3(centre.x + dist * 0.7),
          y: round3(centre.y + dist * 0.5),
          z: round3(centre.z + dist * 0.7) };
        emit("camera", null);
        return { ok: true, camera: clone(camera),
          distance: model.cameraDistance() };
      },

      // ---- keyframe animation ----
      addKeyframe: function (id, prop, raw) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        if (o.locked)
          return { ok: false, error: "object-locked" };
        if (!inList(ANIM_PROPS, prop))
          return { ok: false, error: "bad-property" };
        raw = raw || {};
        if (raw.value === undefined)
          raw.value = clone(o[prop]);
        if (raw.atMs === undefined) raw.atMs = playheadMs;
        var v = validateKeyframe(raw, prop);
        if (v.error) return { ok: false, error: v.error };
        if (totalKeyframes() >= MAX_KEYFRAMES)
          return { ok: false, error: "keyframes-full" };
        pushUndo();
        var list = o.keyframes[prop].filter(function (kf) {
          return kf.atMs !== v.keyframe.atMs; });
        list.push(v.keyframe);
        list.sort(function (a, b) { return a.atMs - b.atMs; });
        o.keyframes[prop] = list;
        emit("keyframe", id);
        return { ok: true, keyframe: clone(v.keyframe),
          count: list.length };
      },
      // deleteKeyframe: deletes the keyframe.
      deleteKeyframe: function (id, prop, atMs) {
        var o = byId(id);
        if (!o) return { ok: false, error: "unknown-object" };
        if (!inList(ANIM_PROPS, prop))
          return { ok: false, error: "bad-property" };
        var before = o.keyframes[prop].length;
        var list = o.keyframes[prop].filter(function (kf) {
          return kf.atMs !== Math.round(num(atMs) || -1); });
        if (list.length === before)
          return { ok: false, error: "unknown-keyframe" };
        pushUndo();
        o.keyframes[prop] = list;
        emit("keyframe", id);
        return { ok: true, count: list.length };
      },
      // keyframes: returns the keyframes.
      keyframes: function (id) {
        var o = byId(id);
        return o ? clone(o.keyframes) : null;
      },
      // Interpolated transform at a time; properties
      // without keyframes keep the object's own value.
      sampleAt: function (id, atMs) {
        var o = byId(id);
        if (!o) return null;
        var at = clamp(Math.round(num(atMs) === null ?
          playheadMs : atMs), 0, durationMs);
        var out = { position: clone(o.position),
          rotation: clone(o.rotation),
          scale: clone(o.scale), atMs: at };
        ANIM_PROPS.forEach(function (prop) {
          var list = o.keyframes[prop];
          if (!list.length) return;
          if (at <= list[0].atMs) {
            out[prop] = clone(list[0].value); return;
          }
          if (at >= list[list.length - 1].atMs) {
            out[prop] = clone(list[list.length - 1].value);
            return;
          }
          for (var i = 0; i + 1 < list.length; i++) {
            var a = list[i], b = list[i + 1];
            if (at >= a.atMs && at < b.atMs) {
              var t = ease(a.easing,
                (at - a.atMs) / (b.atMs - a.atMs));
              out[prop] = {
                x: round3(a.value.x +
                  (b.value.x - a.value.x) * t),
                y: round3(a.value.y +
                  (b.value.y - a.value.y) * t),
                z: round3(a.value.z +
                  (b.value.z - a.value.z) * t) };
              return;
            }
          }
        });
        return out;
      },
      // seek: seeks in.
      seek: function (atMs) {
        if (num(atMs) === null)
          return { ok: false, error: "bad-time" };
        playheadMs = clamp(Math.round(atMs), 0, durationMs);
        emit("playhead", null);
        return { ok: true, playheadMs: playheadMs };
      },
      // playhead: returns the playhead.
      playhead: function () { return playheadMs; },
      // setLoop: sets the loop.
      setLoop: function (on) {
        loopAnim = !!on;
        return { ok: true, loop: loopAnim };
      },
      // play: plays.
      play: function () {
        playing = true; emit("playback", null);
        return { ok: true, intent: { type: "scene-play",
          playheadMs: playheadMs, durationMs: durationMs,
          loop: loopAnim } };
      },
      // pause: pauses.
      pause: function () {
        playing = false; emit("playback", null);
        return { ok: true, intent: { type: "scene-pause",
          playheadMs: playheadMs } };
      },
      // isPlaying: reports whether the playing condition holds.
      isPlaying: function () { return playing; },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (elapsedMs) {
        if (!playing) return { ok: true, playing: false,
          playheadMs: playheadMs };
        playheadMs += Math.max(0, Math.round(
          num(elapsedMs) || 0));
        var ended = false;
        if (playheadMs >= durationMs) {
          if (loopAnim) playheadMs %= durationMs;
          else {
            playheadMs = durationMs;
            playing = false; ended = true;
          }
        }
        emit("playhead", null);
        return { ok: true, playing: playing, ended: ended,
          playheadMs: playheadMs };
      },

      // ---- import / export / render seams ----
      requestImport: function (format, name) {
        var f = String(format || "").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        return { ok: true, intent: { type: "scene-import",
          format: f, name: clean(name, MAX_NAME) } };
      },
      // Host parsed a file: hand back plain objects.
      reportImported: function (rawObjects) {
        if (!(rawObjects instanceof Array))
          return { ok: false, error: "not-an-array" };
        if (objects.length + rawObjects.length > MAX_OBJECTS)
          return { ok: false, error: "objects-full" };
        var validated = [], i, v;
        for (i = 0; i < rawObjects.length; i++) {
          v = validateObject(rawObjects[i]);
          if (v.error)
            return { ok: false, error: v.error, index: i };
          if (byId(v.object.id) || validated.some(
              function (x) { return x.id === v.object.id; }))
            return { ok: false, error: "duplicate-id",
              index: i };
          validated.push(v.object);
        }
        // Parents must exist in scene or in this batch.
        for (i = 0; i < validated.length; i++) {
          var pid = validated[i].parentId;
          if (pid && !byId(pid) && !validated.some(
              function (x) { return x.id === pid; }))
            return { ok: false, error: "unknown-parent",
              index: i };
        }
        pushUndo();
        validated.forEach(function (o) { objects.push(o); });
        emit("object", null);
        return { ok: true, imported: validated.length };
      },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (format, opts) {
        var f = String(format || "gltf").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        if (!objects.length)
          return { ok: false, error: "empty-scene" };
        opts = opts || {};
        var count = opts.selectionOnly && selection.length ?
          selection.length : objects.length;
        return { ok: true, intent: { type: "scene-export",
          format: f, title: title, objects: count,
          keyframes: totalKeyframes(),
          includeAnimation: opts.includeAnimation !== false,
          bounds: model.bounds() } };
      },
      // requestRender: requests the render.
      requestRender: function (opts) {
        if (!objects.length)
          return { ok: false, error: "empty-scene" };
        opts = opts || {};
        return { ok: true, intent: { type: "scene-render",
          title: title,
          width: clamp(Math.round(num(opts.width) || 1920),
            16, 7680),
          height: clamp(Math.round(num(opts.height) || 1080),
            16, 4320),
          camera: clone(camera), background: background,
          atMs: playheadMs } };
      },
      // reportRenderProgress: reports the render progress.
      reportRenderProgress: function (pct, stateName) {
        if (!inList(["rendering", "done", "failed",
            "cancelled"], stateName || "rendering"))
          return { ok: false, error: "bad-state" };
        rendering = { pct: clamp(Math.round(num(pct) || 0),
            0, 100), state: stateName || "rendering" };
        if (rendering.state === "done") rendering.pct = 100;
        emit("render", null);
        return { ok: true, render: clone(rendering) };
      },
      // renderState: renders the state.
      renderState: function () { return clone(rendering); },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "scene-save",
          title: title, objects: objects.length,
          keyframes: totalKeyframes(),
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
        return { objects: objects.length,
          roots: childrenOf(null).length,
          lights: objects.filter(function (o) {
            return o.kind === "light"; }).length,
          selected: selection.length,
          keyframes: totalKeyframes(),
          durationMs: durationMs, playheadMs: playheadMs,
          playing: playing, dirty: dirty,
          savedMs: savedMs };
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
        return { ok: true, objects: objects.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, objects: objects.length };
      },
      // view: builds the read-only view of the current state.
      // UI: scene editor surface descriptor/view.
      view: function () {
        return { scene: model.scene(),
          objects: model.objects(),
          selection: selection.slice(0),
          camera: clone(camera), bounds: model.bounds(),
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
            !(snap.objects instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        title = clean(snap.title, 200) || title;
        background = colour(snap.background, "#101014") ||
          "#101014";
        fog = null;
        if (snap.fog && colour(snap.fog.colour, null) &&
            num(snap.fog.near) !== null &&
            num(snap.fog.far) !== null &&
            snap.fog.far > snap.fog.near)
          fog = { colour: colour(snap.fog.colour, "#101014"),
            near: round3(snap.fog.near),
            far: round3(snap.fog.far) };
        gridSize = clamp(num(snap.gridSize) || 1, 0.01, 1000);
        snapEnabled = snap.snapEnabled !== false;
        angleSnapDeg = clamp(Math.round(
          num(snap.angleSnapDeg) || 15), 1, 90);
        durationMs = clamp(Math.round(
          num(snap.durationMs) || 10000), 100, 3600000);
        objects = []; selection = [];
        playing = false; rendering = null;
        if (snap.objects.length > MAX_OBJECTS)
          errors.push("objects-full");
        snap.objects.slice(0, MAX_OBJECTS).forEach(
          function (raw, i) {
            var v = validateObject(raw);
            if (v.error) {
              errors.push(v.error + ":object:" + i);
              return;
            }
            if (byId(v.object.id)) {
              errors.push("duplicate-id:object:" + i);
              return;
            }
            objects.push(v.object);
          });
        // Parent links + cycles + depth, after all ids
        // are known.
        objects.forEach(function (o, i) {
          if (o.parentId && !byId(o.parentId))
            errors.push("unknown-parent:object:" + i);
          else if (o.parentId && isDescendant(o.parentId,
              o.id))
            errors.push("parent-cycle:object:" + i);
          else if (depthOf(o) > MAX_DEPTH)
            errors.push("too-deep:object:" + i);
        });
        if (totalKeyframes() > MAX_KEYFRAMES)
          errors.push("keyframes-full");
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        selection = (snap.selection instanceof Array ?
          snap.selection : []).filter(function (id) {
            return !!byId(id); });
        if (snap.camera && typeof snap.camera === "object") {
          var pos = vec(snap.camera.position, camera.position);
          var tgt = vec(snap.camera.target, camera.target);
          if (pos && tgt) camera = { position: pos,
            target: tgt,
            fovDeg: clamp(Math.round(
              num(snap.camera.fovDeg) || 50), 10, 170),
            near: clamp(round3(num(snap.camera.near) || 0.1),
              0.001, 10000),
            far: clamp(round3(num(snap.camera.far) || 1000),
              0.01, MAX_COORD) };
          if (camera.far <= camera.near)
            camera.far = camera.near + 1;
        }
        playheadMs = clamp(Math.round(
          num(snap.playheadMs) || 0), 0, durationMs);
        loopAnim = snap.loopAnim !== false;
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

    if (opts.objects instanceof Array)
      opts.objects.slice(0, MAX_OBJECTS).forEach(
        function (raw) { model.addObject(raw); });
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createSceneEditor: createSceneEditor,
    KINDS: KINDS.slice(0), LIGHT_KINDS: LIGHT_KINDS.slice(0),
    ANIM_PROPS: ANIM_PROPS.slice(0),
    EXPORT_FORMATS: EXPORT_FORMATS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SceneEditorModel;
if (typeof globalThis !== "undefined")
  globalThis.SceneEditorModel = SceneEditorModel;
