// Drawing/paint layers model (rustos UI R36): pure JS,
// ES5. Canvas, layer stack (visible/locked/opacity/blend,
// merge-down), brush strokes and placed shapes/text with
// bounding boxes and topmost hit-testing, palette, tool
// settings, selection move/resize and a flatten view
// description. No raster or file claim: the host paints
// pixels and answers {type:"drawing-..."} intents; this
// model owns geometry and layer order only. Deterministic,
// validation never throws, caps explicit. Snapshot keeps
// canvas + layers; undo history never restores.
var DrawingPaintModel = (function () {
  var MAX_LAYERS = 64, MAX_ELEMENTS = 5000;
  var MAX_POINTS = 2000, MAX_TOTAL_POINTS = 200000;
  var MAX_PALETTE = 32, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 80, MAX_TEXT = 500;
  var MAX_CANVAS = 8192;
  var BLENDS = ["normal", "multiply", "screen",
    "overlay", "darken", "lighten"];
  var TOOLS = ["brush", "pencil", "eraser", "fill",
    "eyedropper", "select"];
  var SHAPES = ["rect", "ellipse", "line", "arrow",
    "triangle", "text"];
  var EXPORT_FORMATS = ["png", "svg", "jpg", "webp"];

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
  // #RRGGBB or #RRGGBBAA, normalised uppercase.
  function cleanColour(v) {
    if (typeof v !== "string") return null;
    var s = v.replace(/^\s+|\s+$/g, "");
    return /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(s) ?
      s.toUpperCase() : null;
  }

  // createDrawing: creates the drawing model with validated state and
  // intents.
  function createDrawing(opts) {
    opts = opts || {};
    var title = clean(opts.title, 200) || "Untitled drawing";
    var canvas = {
      w: clamp(Math.round(num(opts.w) || 1280), 16,
        MAX_CANVAS),
      h: clamp(Math.round(num(opts.h) || 800), 16,
        MAX_CANVAS),
      background: cleanColour(opts.background) || "#FFFFFF" };
    var layers = [], activeLayerId = null;
    var tool = { name: "brush", colour: "#8F00FF",
      width: 6, opacity: 100 };
    var palette = ["#8F00FF", "#4B0082", "#40E0D0",
      "#0339F8", "#3C40C6", "#101014", "#FFFFFF",
      "#FF3355"];
    var selection = null; // {layerId, elementId}
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, activeLayerId: activeLayerId });
        } catch (e) { /* host listener bug */ }
      }
    }
    // layerIndex: indexes the layer.
    function layerIndex(id) {
      for (var i = 0; i < layers.length; i++)
        if (layers[i].id === id) return i;
      return -1;
    }
    // layerById: returns the layer by id.
    function layerById(id) {
      var i = layerIndex(id);
      return i < 0 ? null : layers[i];
    }
    // activeLayer: returns the active layer.
    function activeLayer() { return layerById(activeLayerId); }
    // totalElements: returns the total elements.
    function totalElements() {
      var n = 0;
      layers.forEach(function (l) {
        n += l.elements.length; });
      return n;
    }
    // totalPoints: returns the total points.
    function totalPoints() {
      var n = 0;
      layers.forEach(function (l) {
        l.elements.forEach(function (e) {
          n += e.points ? e.points.length : 0; });
      });
      return n;
    }
    // state: returns the current state.
    function state() {
      return { title: title, canvas: clone(canvas),
        layers: clone(layers), activeLayerId: activeLayerId,
        tool: clone(tool), palette: palette.slice(0),
        selection: clone(selection), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; canvas = clone(s.canvas);
      layers = clone(s.layers);
      activeLayerId = s.activeLayerId;
      tool = clone(s.tool); palette = s.palette.slice(0);
      selection = clone(s.selection); seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = []; dirty = true;
    }
    // clampPoint: clamps the point.
    function clampPoint(p) {
      if (!p || typeof p !== "object" ||
          num(p.x) === null || num(p.y) === null)
        return null;
      return { x: clamp(Math.round(p.x), 0, canvas.w),
        y: clamp(Math.round(p.y), 0, canvas.h) };
    }
    // boundsOf: returns the bounds of.
    function boundsOf(el) {
      if (el.points && el.points.length) {
        var xs = el.points.map(function (p) { return p.x; });
        var ys = el.points.map(function (p) { return p.y; });
        var pad = Math.ceil((el.width || 1) / 2);
        return { x: Math.min.apply(null, xs) - pad,
          y: Math.min.apply(null, ys) - pad,
          w: Math.max.apply(null, xs) -
            Math.min.apply(null, xs) + pad * 2,
          h: Math.max.apply(null, ys) -
            Math.min.apply(null, ys) + pad * 2 };
      }
      return { x: el.x, y: el.y, w: el.w, h: el.h };
    }
    // validateElement: validates the element.
    function validateElement(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var kind = raw.kind === "shape" ? "shape" : "stroke";
      if (raw.kind !== undefined &&
          !inList(["stroke", "shape"], raw.kind))
        return { error: "bad-kind" };
      var colour = raw.colour === undefined ? tool.colour :
        cleanColour(raw.colour);
      if (!colour) return { error: "bad-colour" };
      var fill = raw.fill === undefined || raw.fill === null ?
        null : cleanColour(raw.fill);
      if (raw.fill && !fill) return { error: "bad-colour" };
      var base = { id: clean(raw.id, MAX_ID) ||
          "el" + (++seq),
        kind: kind, colour: colour, fill: fill,
        width: clamp(Math.round(num(raw.width) === null ?
          tool.width : raw.width), 1, 200),
        opacity: clamp(Math.round(num(raw.opacity) === null ?
          100 : raw.opacity), 1, 100) };
      if (kind === "stroke") {
        var strokeTool = inList(["brush", "pencil", "eraser"],
          raw.tool) ? raw.tool : "brush";
        if (!(raw.points instanceof Array) ||
            !raw.points.length)
          return { error: "bad-points" };
        if (raw.points.length > MAX_POINTS)
          return { error: "too-many-points" };
        var points = [];
        for (var i = 0; i < raw.points.length; i++) {
          var p = clampPoint(raw.points[i]);
          if (!p) return { error: "bad-points" };
          // Drop consecutive duplicates (deterministic
          // thinning; host may smooth further when painting).
          var last = points[points.length - 1];
          if (!last || last.x !== p.x || last.y !== p.y)
            points.push(p);
        }
        base.tool = strokeTool;
        base.points = points;
        base.shape = null; base.text = "";
        base.x = 0; base.y = 0; base.w = 0; base.h = 0;
      } else {
        if (raw.shape !== undefined &&
            !inList(SHAPES, raw.shape))
          return { error: "bad-shape" };
        base.shape = inList(SHAPES, raw.shape) ? raw.shape :
          "rect";
        base.tool = null; base.points = null;
        base.text = typeof raw.text === "string" ?
          raw.text.replace(/\x00/g, "").slice(0, MAX_TEXT) :
          "";
        if (base.shape === "text" && !base.text)
          return { error: "bad-text" };
        base.w = clamp(Math.round(num(raw.w) === null ? 100 :
          raw.w), 1, canvas.w);
        base.h = clamp(Math.round(num(raw.h) === null ? 100 :
          raw.h), 1, canvas.h);
        base.x = clamp(Math.round(num(raw.x) || 0), 0,
          canvas.w - 1);
        base.y = clamp(Math.round(num(raw.y) || 0), 0,
          canvas.h - 1);
      }
      base.bounds = boundsOf(base);
      return { element: base };
    }
    // validateLayer: validates the layer.
    function validateLayer(raw) {
      raw = raw || {};
      if (typeof raw !== "object")
        return { error: "not-an-object" };
      if (raw.blend !== undefined &&
          !inList(BLENDS, raw.blend))
        return { error: "bad-blend" };
      var elements = [];
      if (raw.elements instanceof Array) {
        for (var i = 0; i < raw.elements.length; i++) {
          var v = validateElement(raw.elements[i]);
          if (v.error) return v;
          if (elements.some(function (e) {
              return e.id === v.element.id; }))
            v.element.id = "el" + (++seq);
          elements.push(v.element);
        }
      }
      return { layer: {
        id: clean(raw.id, MAX_ID) || "layer" + (++seq),
        name: clean(raw.name, MAX_NAME) ||
          "Layer " + (layers.length + 1),
        visible: raw.visible !== false,
        locked: !!raw.locked,
        opacity: clamp(Math.round(num(raw.opacity) === null ?
          100 : raw.opacity), 0, 100),
        blend: inList(BLENDS, raw.blend) ? raw.blend :
          "normal",
        elements: elements } };
    }
    // layerView: returns the layer view.
    function layerView(l, index) {
      return { id: l.id, index: index, name: l.name,
        visible: l.visible, locked: l.locked,
        opacity: l.opacity, blend: l.blend,
        elements: l.elements.length,
        active: l.id === activeLayerId };
    }
    // editableLayer: returns the editable layer.
    function editableLayer(id) {
      var l = id ? layerById(id) : activeLayer();
      if (!l) return { error: "unknown-layer" };
      if (l.locked) return { error: "layer-locked" };
      return { layer: l };
    }

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // setTitle: sets the title.
      setTitle: function (next) {
        var t = clean(next, 200);
        if (!t) return { ok: false, error: "bad-title" };
        pushUndo(); title = t; emit("title", null);
        return { ok: true, title: title };
      },
      // canvas: returns the canvas.
      canvas: function () { return clone(canvas); },
      // resizeCanvas: resizes the canvas.
      resizeCanvas: function (w, h, background) {
        if (num(w) === null || num(h) === null)
          return { ok: false, error: "bad-size" };
        if (background !== undefined &&
            !cleanColour(background))
          return { ok: false, error: "bad-colour" };
        pushUndo();
        canvas.w = clamp(Math.round(w), 16, MAX_CANVAS);
        canvas.h = clamp(Math.round(h), 16, MAX_CANVAS);
        if (background !== undefined)
          canvas.background = cleanColour(background);
        emit("canvas", null);
        return { ok: true, canvas: clone(canvas) };
      },
      // layers: returns the layers.
      layers: function () { return layers.map(layerView); },
      // layer: returns the layer.
      layer: function (id) {
        var i = layerIndex(id);
        if (i < 0) return null;
        var view = layerView(layers[i], i);
        view.elementList = clone(layers[i].elements);
        return view;
      },
      // activeLayer: returns the active layer.
      activeLayer: function () {
        var l = activeLayer();
        return l ? layerView(l, layerIndex(l.id)) : null;
      },
      // setActiveLayer: sets the active layer.
      setActiveLayer: function (id) {
        if (!layerById(id))
          return { ok: false, error: "unknown-layer" };
        activeLayerId = id; emit("layer", id);
        return { ok: true, layer: model.activeLayer() };
      },
      // addLayer: adds the layer.
      addLayer: function (raw, atIndex) {
        var v = validateLayer(raw || {});
        if (v.error) return { ok: false, error: v.error };
        if (layerIndex(v.layer.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (layers.length >= MAX_LAYERS)
          return { ok: false, error: "layers-full" };
        if (totalElements() + v.layer.elements.length >
            MAX_ELEMENTS)
          return { ok: false, error: "elements-full" };
        pushUndo();
        var at = num(atIndex) === null ? layers.length :
          clamp(Math.round(atIndex), 0, layers.length);
        layers.splice(at, 0, v.layer);
        activeLayerId = v.layer.id;
        emit("layer", v.layer.id);
        return { ok: true, layer: layerView(v.layer, at) };
      },
      // updateLayer: updates the layer.
      updateLayer: function (id, patch) {
        var l = layerById(id);
        if (!l) return { ok: false, error: "unknown-layer" };
        patch = patch || {};
        if (patch.blend !== undefined &&
            !inList(BLENDS, patch.blend))
          return { ok: false, error: "bad-blend" };
        if (patch.name !== undefined &&
            !clean(patch.name, MAX_NAME))
          return { ok: false, error: "bad-name" };
        pushUndo();
        if (patch.name !== undefined)
          l.name = clean(patch.name, MAX_NAME);
        if (patch.visible !== undefined)
          l.visible = !!patch.visible;
        if (patch.locked !== undefined)
          l.locked = !!patch.locked;
        if (patch.opacity !== undefined &&
            num(patch.opacity) !== null)
          l.opacity = clamp(Math.round(patch.opacity), 0, 100);
        if (patch.blend !== undefined) l.blend = patch.blend;
        emit("layer", id);
        return { ok: true,
          layer: layerView(l, layerIndex(id)) };
      },
      // deleteLayer: deletes the layer.
      deleteLayer: function (id, confirm) {
        var i = layerIndex(id);
        if (i < 0) return { ok: false, error: "unknown-layer" };
        if (layers.length <= 1)
          return { ok: false, error: "last-layer" };
        if (layers[i].elements.length && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo(); layers.splice(i, 1);
        if (activeLayerId === id)
          activeLayerId = layers[Math.min(i,
            layers.length - 1)].id;
        if (selection && selection.layerId === id)
          selection = null;
        emit("layer", id);
        return { ok: true };
      },
      // duplicateLayer: returns the duplicate layer.
      duplicateLayer: function (id) {
        var i = layerIndex(id);
        if (i < 0) return { ok: false, error: "unknown-layer" };
        var copy = clone(layers[i]);
        copy.id = "layer" + (++seq);
        copy.name = (layers[i].name + " copy").slice(0,
          MAX_NAME);
        copy.locked = false;
        copy.elements.forEach(function (e) {
          e.id = "el" + (++seq); });
        return model.addLayer(copy, i + 1);
      },
      // moveLayer: moves the layer.
      moveLayer: function (id, toIndex) {
        var i = layerIndex(id);
        if (i < 0) return { ok: false, error: "unknown-layer" };
        if (num(toIndex) === null)
          return { ok: false, error: "bad-index" };
        pushUndo();
        var l = layers.splice(i, 1)[0];
        var at = clamp(Math.round(toIndex), 0, layers.length);
        layers.splice(at, 0, l);
        emit("layer", id);
        return { ok: true, index: at };
      },
      // mergeDown: returns the merge down.
      mergeDown: function (id) {
        var i = layerIndex(id);
        if (i < 0) return { ok: false, error: "unknown-layer" };
        if (i === 0)
          return { ok: false, error: "no-layer-below" };
        var top = layers[i], below = layers[i - 1];
        if (top.locked || below.locked)
          return { ok: false, error: "layer-locked" };
        pushUndo();
        // Effective opacity is baked into merged elements
        // so the flatten view does not change brightness.
        var factor = top.opacity / 100;
        top.elements.forEach(function (e) {
          var copy = clone(e);
          copy.id = "el" + (++seq);
          copy.opacity = clamp(Math.round(e.opacity * factor),
            1, 100);
          below.elements.push(copy);
        });
        layers.splice(i, 1);
        activeLayerId = below.id;
        emit("layer", below.id);
        return { ok: true,
          layer: layerView(below, i - 1),
          merged: top.elements.length };
      },
      // clearLayer: clears the layer.
      clearLayer: function (id, confirm) {
        var checked = editableLayer(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        if (checked.layer.elements.length && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        var removed = checked.layer.elements.length;
        checked.layer.elements = [];
        if (selection &&
            selection.layerId === checked.layer.id)
          selection = null;
        emit("layer", checked.layer.id);
        return { ok: true, removed: removed };
      },

      // ---- elements ----
      addStroke: function (raw, layerId) {
        raw = raw || {};
        raw.kind = "stroke";
        return addElement(raw, layerId);
      },
      // addShape: adds the shape.
      addShape: function (raw, layerId) {
        raw = raw || {};
        raw.kind = "shape";
        return addElement(raw, layerId);
      },
      // deleteElement: deletes the element.
      deleteElement: function (layerId, elementId) {
        var checked = editableLayer(layerId);
        if (checked.error)
          return { ok: false, error: checked.error };
        var els = checked.layer.elements, at = -1;
        els.forEach(function (e, i) {
          if (e.id === elementId) at = i; });
        if (at < 0)
          return { ok: false, error: "unknown-element" };
        pushUndo(); els.splice(at, 1);
        if (selection && selection.elementId === elementId)
          selection = null;
        emit("element", elementId);
        return { ok: true };
      },
      // moveElement: moves the element.
      moveElement: function (layerId, elementId, dx, dy) {
        var found = findElement(layerId, elementId);
        if (found.error) return { ok: false,
          error: found.error };
        if (num(dx) === null || num(dy) === null)
          return { ok: false, error: "bad-delta" };
        pushUndo();
        var el = found.element;
        var mx = Math.round(dx), my = Math.round(dy);
        if (el.points) {
          el.points = el.points.map(function (p) {
            return { x: clamp(p.x + mx, 0, canvas.w),
              y: clamp(p.y + my, 0, canvas.h) }; });
        } else {
          el.x = clamp(el.x + mx, 0, canvas.w - 1);
          el.y = clamp(el.y + my, 0, canvas.h - 1);
        }
        el.bounds = boundsOf(el);
        emit("element", elementId);
        return { ok: true, element: clone(el) };
      },
      // resizeElement: resizes the element.
      resizeElement: function (layerId, elementId, w, h) {
        var found = findElement(layerId, elementId);
        if (found.error) return { ok: false,
          error: found.error };
        if (found.element.kind !== "shape")
          return { ok: false, error: "not-a-shape" };
        if (num(w) === null || num(h) === null)
          return { ok: false, error: "bad-size" };
        pushUndo();
        found.element.w = clamp(Math.round(w), 1, canvas.w);
        found.element.h = clamp(Math.round(h), 1, canvas.h);
        found.element.bounds = boundsOf(found.element);
        emit("element", elementId);
        return { ok: true, element: clone(found.element) };
      },
      // selectAt: selects the at.
      selectAt: function (x, y) {
        if (num(x) === null || num(y) === null)
          return { ok: false, error: "bad-point" };
        // Topmost visible layer, last element first.
        for (var i = layers.length - 1; i >= 0; i--) {
          var l = layers[i];
          if (!l.visible || l.opacity === 0) continue;
          for (var j = l.elements.length - 1; j >= 0; j--) {
            var e = l.elements[j], b = e.bounds;
            if (x >= b.x && x <= b.x + b.w &&
                y >= b.y && y <= b.y + b.h) {
              selection = { layerId: l.id, elementId: e.id };
              activeLayerId = l.id;
              emit("selection", e.id);
              return { ok: true, selection: clone(selection),
                element: clone(e) };
            }
          }
        }
        selection = null;
        emit("selection", null);
        return { ok: true, selection: null };
      },
      // selection: returns the selection.
      selection: function () { return clone(selection); },
      // clearSelection: clears the selection.
      clearSelection: function () {
        selection = null; emit("selection", null);
        return { ok: true };
      },

      // ---- tool + palette ----
      tool: function () { return clone(tool); },
      // setTool: sets the tool.
      setTool: function (patch) {
        patch = patch || {};
        if (patch.name !== undefined &&
            !inList(TOOLS, patch.name))
          return { ok: false, error: "bad-tool" };
        if (patch.colour !== undefined &&
            !cleanColour(patch.colour))
          return { ok: false, error: "bad-colour" };
        if (patch.name !== undefined) tool.name = patch.name;
        if (patch.colour !== undefined)
          tool.colour = cleanColour(patch.colour);
        if (patch.width !== undefined &&
            num(patch.width) !== null)
          tool.width = clamp(Math.round(patch.width), 1, 200);
        if (patch.opacity !== undefined &&
            num(patch.opacity) !== null)
          tool.opacity = clamp(Math.round(patch.opacity),
            1, 100);
        emit("tool", null);
        return { ok: true, tool: clone(tool) };
      },
      // palette: returns the palette.
      palette: function () { return palette.slice(0); },
      // addPaletteColour: adds the palette colour.
      addPaletteColour: function (colour) {
        var c = cleanColour(colour);
        if (!c) return { ok: false, error: "bad-colour" };
        if (palette.indexOf(c) >= 0)
          return { ok: true, palette: palette.slice(0),
            added: false };
        if (palette.length >= MAX_PALETTE)
          return { ok: false, error: "palette-full" };
        palette.push(c); emit("palette", null);
        return { ok: true, palette: palette.slice(0),
          added: true };
      },
      // pickColourAt: picks the colour at.
      pickColourAt: function (x, y) {
        var hit = model.selectAt(x, y);
        if (!hit.selection)
          return { ok: true, colour: canvas.background,
            source: "background" };
        tool.colour = hit.element.fill || hit.element.colour;
        tool.name = "eyedropper";
        emit("tool", null);
        return { ok: true, colour: tool.colour,
          source: hit.element.id };
      },

      // Flatten description for the host painter: visible
      // layers bottom-to-top, effective opacity per element.
      flatten: function () {
        var out = [];
        layers.forEach(function (l) {
          if (!l.visible || l.opacity === 0) return;
          l.elements.forEach(function (e) {
            var copy = clone(e);
            copy.layerId = l.id;
            copy.blend = l.blend;
            copy.effectiveOpacity = Math.round(
              e.opacity * l.opacity / 100);
            out.push(copy);
          });
        });
        return { canvas: clone(canvas), elements: out };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { layers: layers.length,
          visibleLayers: layers.filter(function (l) {
            return l.visible; }).length,
          elements: totalElements(),
          points: totalPoints(),
          palette: palette.length,
          dirty: dirty, savedMs: savedMs };
      },

      // ---- save seam / undo / snapshot ----
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "drawing-save",
          title: title, layers: layers.length,
          elements: totalElements(),
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (format) {
        var f = String(format || "png").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        return { ok: true, intent: {
          type: "drawing-export", format: f, title: title,
          canvas: clone(canvas),
          elements: model.flatten().elements.length } };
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
        return { ok: true, layers: layers.length,
          elements: totalElements() };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, layers: layers.length,
          elements: totalElements() };
      },
      // view: builds the read-only view of the current state.
      // UI: drawing paint surface descriptor/view.
      view: function () {
        return { title: title, canvas: clone(canvas),
          layers: model.layers(),
          activeLayer: model.activeLayer(),
          tool: clone(tool), palette: palette.slice(0),
          selection: clone(selection), stats: model.stats(),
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
            !(snap.layers instanceof Array) ||
            !snap.layers.length)
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [], next = [];
        if (snap.canvas) {
          canvas = { w: clamp(Math.round(
              num(snap.canvas.w) || canvas.w), 16, MAX_CANVAS),
            h: clamp(Math.round(num(snap.canvas.h) ||
              canvas.h), 16, MAX_CANVAS),
            background: cleanColour(snap.canvas.background) ||
              "#FFFFFF" };
        }
        snap.layers.slice(0, MAX_LAYERS).forEach(
          function (raw, i) {
            var v = validateLayer(raw);
            if (v.error) {
              errors.push(v.error + ":layer:" + i); return;
            }
            if (next.some(function (l) {
                return l.id === v.layer.id; }))
              v.layer.id = "layer" + (++seq);
            next.push(v.layer);
          });
        if (errors.length || !next.length) {
          applyState(prior);
          return { ok: false, errors: errors.length ?
            errors : ["no-layers"] };
        }
        title = clean(snap.title, 200) || title;
        layers = next;
        activeLayerId = layerById(snap.activeLayerId) ?
          snap.activeLayerId : layers[layers.length - 1].id;
        if (snap.tool) model.setTool(snap.tool);
        if (snap.palette instanceof Array) {
          var cleanPalette = [];
          snap.palette.forEach(function (c) {
            var colour = cleanColour(c);
            if (colour && cleanPalette.length < MAX_PALETTE &&
                cleanPalette.indexOf(colour) < 0)
              cleanPalette.push(colour);
          });
          if (cleanPalette.length) palette = cleanPalette;
        }
        selection = null;
        if (snap.selection &&
            layerById(snap.selection.layerId)) {
          var l = layerById(snap.selection.layerId);
          if (l.elements.some(function (e) {
              return e.id === snap.selection.elementId; }))
            selection = clone(snap.selection);
        }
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

    // addElement: adds the element.
    function addElement(raw, layerId) {
      var checked = editableLayer(layerId);
      if (checked.error)
        return { ok: false, error: checked.error };
      var v = validateElement(raw);
      if (v.error) return { ok: false, error: v.error };
      if (totalElements() >= MAX_ELEMENTS)
        return { ok: false, error: "elements-full" };
      if (v.element.points &&
          totalPoints() + v.element.points.length >
            MAX_TOTAL_POINTS)
        return { ok: false, error: "points-full" };
      if (checked.layer.elements.some(function (e) {
          return e.id === v.element.id; }))
        return { ok: false, error: "duplicate-id" };
      pushUndo();
      checked.layer.elements.push(v.element);
      selection = { layerId: checked.layer.id,
        elementId: v.element.id };
      emit("element", v.element.id);
      return { ok: true, element: clone(v.element),
        layerId: checked.layer.id };
    }
    // findElement: finds the element.
    function findElement(layerId, elementId) {
      var checked = editableLayer(layerId);
      if (checked.error) return checked;
      var found = null;
      checked.layer.elements.forEach(function (e) {
        if (e.id === elementId) found = e; });
      if (!found) return { error: "unknown-element" };
      return { layer: checked.layer, element: found };
    }

    var initial = opts.layers instanceof Array &&
      opts.layers.length ? opts.layers : [{ name: "Layer 1" }];
    initial.slice(0, MAX_LAYERS).forEach(function (raw) {
      var v = validateLayer(raw);
      if (v.layer) layers.push(v.layer);
    });
    if (!layers.length)
      layers.push(validateLayer({ name: "Layer 1" }).layer);
    activeLayerId = layers[layers.length - 1].id;
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createDrawing: createDrawing,
    cleanColour: cleanColour, BLENDS: BLENDS.slice(0),
    TOOLS: TOOLS.slice(0), SHAPES: SHAPES.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DrawingPaintModel;
if (typeof globalThis !== "undefined")
  globalThis.DrawingPaintModel = DrawingPaintModel;
