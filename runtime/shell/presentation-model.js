// Presentation model (rustos UI R35): pure JS, ES5.
// Decks of slides and placed elements (title/text/
// bullets/image/shape/chart placeholder), layouts,
// themes, notes, hidden slides, transitions and a
// presenter session (next/prev skipping hidden, timed
// auto-advance via caller tick). No rendering or file
// claim: the host paints/presents and answers
// {type:"presentation-..."} intents. Coordinates are a
// fixed 1000-wide slide space. Caller time, validation
// never throws, caps explicit. Snapshot keeps the deck;
// a live presentation and undo history never restore.
var PresentationModel = (function () {
  var MAX_SLIDES = 200, MAX_ELEMENTS = 100;
  var MAX_ID = 64, MAX_TITLE = 200, MAX_TEXT = 4000;
  var MAX_NOTES = 4000, MAX_BULLETS = 50;
  var MAX_HISTORY = 100, SLIDE_W = 1000;
  var SIZES = { "16:9": 562, "4:3": 750, "16:10": 625 };
  var KINDS = ["title", "text", "bullets", "image",
    "shape", "chart"];
  var SHAPES = ["rect", "ellipse", "line", "arrow",
    "triangle"];
  var LAYOUTS = ["title", "title-body", "two-column",
    "image", "blank"];
  var TRANSITIONS = ["none", "fade", "slide", "zoom"];
  var EXPORT_FORMATS = ["pdf", "pptx", "odp", "html"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(s, cap) {
    if (typeof s !== "string") return "";
    return s.replace(/\x00/g, "").slice(0, cap);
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
  // cleanColour: returns the clean colour.
  function cleanColour(v) {
    if (typeof v !== "string") return null;
    var s = v.replace(/^\s+|\s+$/g, "");
    return /^#[0-9a-fA-F]{6}$/.test(s) ?
      s.toUpperCase() : null;
  }
  // countWords: counts the words.
  function countWords(text) {
    var m = String(text || "").match(/\S+/g);
    return m ? m.length : 0;
  }

  // createPresentation: creates the presentation model with validated
  // state and intents.
  function createPresentation(opts) {
    opts = opts || {};
    var title = clean(opts.title, MAX_TITLE) || "Untitled deck";
    var size = SIZES[opts.size] ? opts.size : "16:9";
    var theme = { background: "#101014", foreground: "#FFFFFF",
      accent: "#8F00FF", accent2: "#40E0D0" };
    if (opts.theme) applyTheme(opts.theme);
    var slides = [], seq = 0;
    var dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];
    var presenting = null; // {index, startedMs, slideSinceMs}

    // slideH: slides the h.
    function slideH() { return SIZES[size]; }
    // applyTheme: applies the theme.
    function applyTheme(raw) {
      ["background", "foreground", "accent", "accent2"]
        .forEach(function (k) {
          var c = cleanColour(raw && raw[k]);
          if (c) theme[k] = c;
        });
    }
    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty,
            presenting: !!presenting });
        } catch (e) { /* host listener bug */ }
      }
    }
    // slideIndex: slides the index.
    function slideIndex(id) {
      for (var i = 0; i < slides.length; i++)
        if (slides[i].id === id) return i;
      return -1;
    }
    // state: returns the current state.
    function state() {
      return { title: title, size: size, theme: clone(theme),
        slides: clone(slides), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; size = s.size; theme = clone(s.theme);
      slides = clone(s.slides); seq = s.seq || seq;
      presenting = null;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateElement: validates the element.
    function validateElement(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (raw.kind !== undefined && !inList(KINDS, raw.kind))
        return { error: "bad-kind" };
      var kind = inList(KINDS, raw.kind) ? raw.kind : "text";
      if (kind === "image" && raw.uri !== undefined &&
          raw.uri !== null && !clean(raw.uri, 1000))
        return { error: "bad-uri" };
      if (raw.shape !== undefined &&
          !inList(SHAPES, raw.shape))
        return { error: "bad-shape" };
      var bullets = [];
      if (raw.bullets instanceof Array) {
        raw.bullets.slice(0, MAX_BULLETS).forEach(
          function (b) {
            var t = cleanText(b, 500);
            if (t) bullets.push(t);
          });
      }
      var w = clamp(Math.round(num(raw.w) === null ? 400 :
        raw.w), 10, SLIDE_W);
      var h = clamp(Math.round(num(raw.h) === null ? 100 :
        raw.h), 10, slideH());
      return { element: {
        id: clean(raw.id, MAX_ID) || "el" + (++seq),
        kind: kind,
        x: clamp(Math.round(num(raw.x) || 0), 0,
          SLIDE_W - 10),
        y: clamp(Math.round(num(raw.y) || 0), 0,
          slideH() - 10),
        w: w, h: h,
        rotation: clamp(Math.round(num(raw.rotation) || 0),
          -180, 180),
        text: cleanText(raw.text, MAX_TEXT),
        bullets: bullets,
        uri: kind === "image" ? clean(raw.uri, 1000) : null,
        alt: clean(raw.alt, 300) || "",
        shape: inList(SHAPES, raw.shape) ? raw.shape :
          "rect",
        fill: cleanColour(raw.fill),
        fontSize: clamp(Math.round(num(raw.fontSize) ||
          (kind === "title" ? 44 : 24)), 8, 120),
        bold: kind === "title" ? raw.bold !== false :
          !!raw.bold,
        align: inList(["left", "center", "right"],
          raw.align) ? raw.align :
          (kind === "title" ? "center" : "left") } };
    }
    // layoutElements: lays out the elements.
    function layoutElements(layout, heading, body) {
      var els = [];
      // el: returns the el.
      function el(raw) {
        var v = validateElement(raw);
        if (v.element) els.push(v.element);
      }
      if (layout === "title") {
        el({ kind: "title", x: 100, y: 180, w: 800, h: 120,
          text: heading || title });
        if (body) el({ kind: "text", x: 200, y: 320, w: 600,
          h: 60, text: body, align: "center" });
      } else if (layout === "title-body") {
        el({ kind: "title", x: 60, y: 40, w: 880, h: 80,
          text: heading || "", align: "left" });
        el({ kind: "bullets", x: 80, y: 150, w: 840,
          h: slideH() - 190,
          bullets: body ? String(body).split("\n") : [] });
      } else if (layout === "two-column") {
        el({ kind: "title", x: 60, y: 40, w: 880, h: 80,
          text: heading || "", align: "left" });
        el({ kind: "bullets", x: 60, y: 150, w: 420,
          h: slideH() - 190,
          bullets: body ? String(body).split("\n") : [] });
        el({ kind: "text", x: 520, y: 150, w: 420,
          h: slideH() - 190, text: "" });
      } else if (layout === "image") {
        el({ kind: "title", x: 60, y: 40, w: 880, h: 80,
          text: heading || "", align: "left" });
        el({ kind: "image", x: 150, y: 140, w: 700,
          h: slideH() - 180, uri: body || null,
          alt: heading || "" });
      }
      return els;
    }
    // validateSlide: validates the slide.
    function validateSlide(raw) {
      raw = raw || {};
      if (typeof raw !== "object")
        return { error: "not-an-object" };
      if (raw.layout !== undefined &&
          !inList(LAYOUTS, raw.layout))
        return { error: "bad-layout" };
      if (raw.transition !== undefined &&
          !inList(TRANSITIONS, raw.transition))
        return { error: "bad-transition" };
      var layout = inList(LAYOUTS, raw.layout) ? raw.layout :
        "title-body";
      var elements = [];
      if (raw.elements instanceof Array) {
        for (var i = 0; i < raw.elements.length &&
            elements.length < MAX_ELEMENTS; i++) {
          var v = validateElement(raw.elements[i]);
          if (v.error) return v;
          if (elements.some(function (e) {
              return e.id === v.element.id; }))
            v.element.id = "el" + (++seq);
          elements.push(v.element);
        }
      } else {
        elements = layoutElements(layout,
          cleanText(raw.title, MAX_TITLE),
          typeof raw.body === "string" ? raw.body : "");
      }
      return { slide: {
        id: clean(raw.id, MAX_ID) || "slide" + (++seq),
        layout: layout, elements: elements,
        notes: cleanText(raw.notes, MAX_NOTES),
        hidden: !!raw.hidden,
        transition: inList(TRANSITIONS, raw.transition) ?
          raw.transition : "fade",
        durationMs: clamp(Math.round(num(raw.durationMs) ||
          0), 0, 3600000),
        background: cleanColour(raw.background) } };
    }
    // slideTitle: slides the title.
    function slideTitle(s) {
      for (var i = 0; i < s.elements.length; i++)
        if (s.elements[i].kind === "title" &&
            s.elements[i].text)
          return s.elements[i].text;
      for (var j = 0; j < s.elements.length; j++)
        if (s.elements[j].text)
          return s.elements[j].text.split("\n")[0]
            .slice(0, 80);
      return "Untitled slide";
    }
    // slideView: slides the view.
    function slideView(s, index) {
      return { id: s.id, index: index, layout: s.layout,
        title: slideTitle(s), hidden: s.hidden,
        notes: s.notes, transition: s.transition,
        durationMs: s.durationMs,
        background: s.background || theme.background,
        elements: clone(s.elements) };
    }
    // visibleIndexes: reports whether it is visible the indexes.
    function visibleIndexes() {
      var out = [];
      slides.forEach(function (s, i) {
        if (!s.hidden) out.push(i); });
      return out;
    }

    var model = {
      // title: returns the title.
      title: function () { return title; },
      // setTitle: sets the title.
      setTitle: function (next) {
        var t = clean(next, MAX_TITLE);
        if (!t) return { ok: false, error: "bad-title" };
        pushUndo(); title = t; emit("title", null);
        return { ok: true, title: title };
      },
      // size: returns the size.
      size: function () {
        return { name: size, w: SLIDE_W, h: slideH() };
      },
      // setSize: sets the size.
      setSize: function (next) {
        if (!SIZES[next])
          return { ok: false, error: "bad-size" };
        pushUndo(); size = next;
        slides.forEach(function (s) {
          s.elements.forEach(function (e) {
            e.y = clamp(e.y, 0, slideH() - 10);
            e.h = clamp(e.h, 10, slideH());
          });
        });
        emit("size", null);
        return { ok: true, size: model.size() };
      },
      // theme: returns the theme.
      theme: function () { return clone(theme); },
      // setTheme: sets the theme.
      setTheme: function (patch) {
        patch = patch || {};
        var keys = ["background", "foreground", "accent",
          "accent2"], bad = false;
        keys.forEach(function (k) {
          if (patch[k] !== undefined &&
              !cleanColour(patch[k])) bad = true;
        });
        if (bad) return { ok: false, error: "bad-colour" };
        pushUndo(); applyTheme(patch); emit("theme", null);
        return { ok: true, theme: clone(theme) };
      },
      // slides: returns the slides.
      slides: function () {
        return slides.map(slideView);
      },
      // slide: slides.
      slide: function (id) {
        var i = slideIndex(id);
        return i < 0 ? null : slideView(slides[i], i);
      },
      // addSlide: adds the slide.
      addSlide: function (raw, atIndex) {
        var v = validateSlide(raw || {});
        if (v.error) return { ok: false, error: v.error };
        if (slideIndex(v.slide.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (slides.length >= MAX_SLIDES)
          return { ok: false, error: "deck-full" };
        pushUndo();
        var at = num(atIndex) === null ? slides.length :
          clamp(Math.round(atIndex), 0, slides.length);
        slides.splice(at, 0, v.slide);
        emit("slide", v.slide.id);
        return { ok: true, slide: slideView(v.slide, at) };
      },
      // updateSlide: updates the slide.
      updateSlide: function (id, patch) {
        var i = slideIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        if (patch.transition !== undefined &&
            !inList(TRANSITIONS, patch.transition))
          return { ok: false, error: "bad-transition" };
        if (patch.background !== undefined &&
            patch.background !== null &&
            !cleanColour(patch.background))
          return { ok: false, error: "bad-colour" };
        pushUndo();
        var s = slides[i];
        if (patch.notes !== undefined)
          s.notes = cleanText(patch.notes, MAX_NOTES);
        if (patch.hidden !== undefined)
          s.hidden = !!patch.hidden;
        if (patch.transition !== undefined)
          s.transition = patch.transition;
        if (patch.durationMs !== undefined)
          s.durationMs = clamp(Math.round(
            num(patch.durationMs) || 0), 0, 3600000);
        if (patch.background !== undefined)
          s.background = cleanColour(patch.background);
        if (typeof patch.title === "string") {
          var found = null;
          s.elements.forEach(function (e) {
            if (!found && e.kind === "title") found = e; });
          if (found) found.text = cleanText(patch.title,
            MAX_TITLE);
          else if (s.elements.length < MAX_ELEMENTS)
            s.elements.unshift(validateElement({
              kind: "title", x: 60, y: 40, w: 880, h: 80,
              text: patch.title }).element);
        }
        emit("slide", id);
        return { ok: true, slide: slideView(s, i) };
      },
      // deleteSlide: deletes the slide.
      deleteSlide: function (id) {
        var i = slideIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        if (slides.length <= 1)
          return { ok: false, error: "last-slide" };
        pushUndo(); slides.splice(i, 1);
        if (presenting && presenting.index >= slides.length)
          presenting.index = slides.length - 1;
        emit("slide", id);
        return { ok: true };
      },
      // duplicateSlide: slides the duplicate.
      duplicateSlide: function (id) {
        var i = slideIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var copy = clone(slides[i]);
        copy.id = "slide" + (++seq);
        copy.elements.forEach(function (e) {
          e.id = "el" + (++seq); });
        return model.addSlide(copy, i + 1);
      },
      // moveSlide: moves the slide.
      moveSlide: function (id, toIndex) {
        var i = slideIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        if (num(toIndex) === null)
          return { ok: false, error: "bad-index" };
        pushUndo();
        var s = slides.splice(i, 1)[0];
        var at = clamp(Math.round(toIndex), 0, slides.length);
        slides.splice(at, 0, s);
        emit("slide", id);
        return { ok: true, index: at };
      },

      // ---- elements ----
      addElement: function (slideId, raw) {
        var i = slideIndex(slideId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var v = validateElement(raw || {});
        if (v.error) return { ok: false, error: v.error };
        if (slides[i].elements.length >= MAX_ELEMENTS)
          return { ok: false, error: "slide-full" };
        if (slides[i].elements.some(function (e) {
            return e.id === v.element.id; }))
          return { ok: false, error: "duplicate-id" };
        pushUndo();
        slides[i].elements.push(v.element);
        emit("element", v.element.id);
        return { ok: true, element: clone(v.element),
          z: slides[i].elements.length - 1 };
      },
      // updateElement: updates the element.
      updateElement: function (slideId, elementId, patch) {
        var i = slideIndex(slideId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var el = null;
        slides[i].elements.forEach(function (e) {
          if (e.id === elementId) el = e; });
        if (!el) return { ok: false, error: "unknown-element" };
        patch = patch || {};
        var merged = clone(el);
        ["x", "y", "w", "h", "rotation", "text", "bullets",
         "uri", "alt", "shape", "fill", "fontSize", "bold",
         "align"].forEach(function (k) {
          if (patch[k] !== undefined) merged[k] = patch[k];
        });
        merged.id = el.id; merged.kind = el.kind;
        var v = validateElement(merged);
        if (v.error) return { ok: false, error: v.error };
        pushUndo();
        var at = slides[i].elements.indexOf(el);
        slides[i].elements[at] = v.element;
        emit("element", elementId);
        return { ok: true, element: clone(v.element) };
      },
      // deleteElement: deletes the element.
      deleteElement: function (slideId, elementId) {
        var i = slideIndex(slideId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var at = -1;
        slides[i].elements.forEach(function (e, j) {
          if (e.id === elementId) at = j; });
        if (at < 0)
          return { ok: false, error: "unknown-element" };
        pushUndo();
        slides[i].elements.splice(at, 1);
        emit("element", elementId);
        return { ok: true };
      },
      // reorderElement: returns the reorder element.
      reorderElement: function (slideId, elementId,
          direction) {
        var i = slideIndex(slideId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var els = slides[i].elements, at = -1;
        els.forEach(function (e, j) {
          if (e.id === elementId) at = j; });
        if (at < 0)
          return { ok: false, error: "unknown-element" };
        var to = direction === "back" ? 0 :
          direction === "front" ? els.length - 1 :
          direction === "backward" ? Math.max(0, at - 1) :
          Math.min(els.length - 1, at + 1);
        pushUndo();
        var el = els.splice(at, 1)[0];
        els.splice(to, 0, el);
        emit("element", elementId);
        return { ok: true, z: to };
      },
      // alignElements: aligns the elements.
      alignElements: function (slideId, ids, mode) {
        var i = slideIndex(slideId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        if (!inList(["left", "center", "right", "top",
            "middle", "bottom"], mode))
          return { ok: false, error: "bad-align" };
        var els = slides[i].elements.filter(function (e) {
          return (ids instanceof Array) &&
            ids.indexOf(e.id) >= 0; });
        if (els.length < 2)
          return { ok: false, error: "need-two" };
        pushUndo();
        var minX = Math.min.apply(null, els.map(
          function (e) { return e.x; }));
        var maxX = Math.max.apply(null, els.map(
          function (e) { return e.x + e.w; }));
        var minY = Math.min.apply(null, els.map(
          function (e) { return e.y; }));
        var maxY = Math.max.apply(null, els.map(
          function (e) { return e.y + e.h; }));
        els.forEach(function (e) {
          if (mode === "left") e.x = minX;
          if (mode === "right") e.x = maxX - e.w;
          if (mode === "center")
            e.x = Math.round((minX + maxX) / 2 - e.w / 2);
          if (mode === "top") e.y = minY;
          if (mode === "bottom") e.y = maxY - e.h;
          if (mode === "middle")
            e.y = Math.round((minY + maxY) / 2 - e.h / 2);
          e.x = clamp(e.x, 0, SLIDE_W - 10);
          e.y = clamp(e.y, 0, slideH() - 10);
        });
        emit("element", null);
        return { ok: true, aligned: els.length };
      },

      // outline: returns the outline.
      outline: function () {
        return slides.map(function (s, i) {
          return { id: s.id, index: i, title: slideTitle(s),
            hidden: s.hidden, notes: !!s.notes }; });
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, 200);
        if (!q) return [];
        var needle = q.toLowerCase(), out = [];
        slides.forEach(function (s, i) {
          var hay = (slideTitle(s) + " " + s.notes + " " +
            s.elements.map(function (e) {
              return e.text + " " + e.bullets.join(" ");
            }).join(" ")).toLowerCase();
          if (hay.indexOf(needle) >= 0)
            out.push({ id: s.id, index: i,
              title: slideTitle(s) });
        });
        return out;
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var words = 0, elements = 0, hidden = 0, timed = 0;
        slides.forEach(function (s) {
          if (s.hidden) hidden++;
          timed += s.durationMs;
          s.elements.forEach(function (e) {
            elements++;
            words += countWords(e.text) +
              countWords(e.bullets.join(" "));
          });
        });
        return { slides: slides.length, hidden: hidden,
          visible: slides.length - hidden,
          elements: elements, words: words,
          timedMs: timed, dirty: dirty, savedMs: savedMs };
      },

      // ---- presenter ----
      startPresenting: function (fromIndex, nowMs) {
        var visible = visibleIndexes();
        if (!visible.length)
          return { ok: false, error: "no-visible-slides" };
        var start = num(fromIndex) === null ? visible[0] :
          clamp(Math.round(fromIndex), 0, slides.length - 1);
        if (slides[start].hidden) {
          var next = visible.filter(function (i) {
            return i >= start; });
          start = next.length ? next[0] : visible[0];
        }
        var now = Math.round(num(nowMs) || 0);
        presenting = { index: start, startedMs: now,
          slideSinceMs: now };
        emit("present", slides[start].id);
        return { ok: true, intent: {
            type: "presentation-start", title: title,
            index: start, total: visible.length },
          view: model.presenterView(now) };
      },
      // presenterView: returns the presenter view.
      presenterView: function (nowMs) {
        if (!presenting) return null;
        var visible = visibleIndexes();
        var pos = visible.indexOf(presenting.index);
        var nextIndex = pos >= 0 && pos + 1 < visible.length ?
          visible[pos + 1] : null;
        var now = Math.round(num(nowMs) || 0);
        return { index: presenting.index,
          position: pos + 1, total: visible.length,
          current: slideView(slides[presenting.index],
            presenting.index),
          next: nextIndex === null ? null :
            slideView(slides[nextIndex], nextIndex),
          notes: slides[presenting.index].notes,
          elapsedMs: Math.max(0, now - presenting.startedMs),
          slideElapsedMs: Math.max(0,
            now - presenting.slideSinceMs),
          isLast: nextIndex === null };
      },
      // nextSlide: slides the next.
      nextSlide: function (nowMs) {
        if (!presenting)
          return { ok: false, error: "not-presenting" };
        var visible = visibleIndexes();
        var pos = visible.indexOf(presenting.index);
        if (pos < 0 || pos + 1 >= visible.length)
          return { ok: true, moved: false, ended: true,
            view: model.presenterView(nowMs) };
        presenting.index = visible[pos + 1];
        presenting.slideSinceMs = Math.round(num(nowMs) || 0);
        emit("present", slides[presenting.index].id);
        return { ok: true, moved: true,
          intent: { type: "presentation-slide",
            index: presenting.index,
            transition: slides[presenting.index].transition },
          view: model.presenterView(nowMs) };
      },
      // previousSlide: slides the previous.
      previousSlide: function (nowMs) {
        if (!presenting)
          return { ok: false, error: "not-presenting" };
        var visible = visibleIndexes();
        var pos = visible.indexOf(presenting.index);
        if (pos <= 0)
          return { ok: true, moved: false,
            view: model.presenterView(nowMs) };
        presenting.index = visible[pos - 1];
        presenting.slideSinceMs = Math.round(num(nowMs) || 0);
        emit("present", slides[presenting.index].id);
        return { ok: true, moved: true,
          view: model.presenterView(nowMs) };
      },
      // goToSlide: slides the go to.
      goToSlide: function (index, nowMs) {
        if (!presenting)
          return { ok: false, error: "not-presenting" };
        var at = Math.round(num(index) === null ? -1 : index);
        if (at < 0 || at >= slides.length ||
            slides[at].hidden)
          return { ok: false, error: "bad-index" };
        presenting.index = at;
        presenting.slideSinceMs = Math.round(num(nowMs) || 0);
        emit("present", slides[at].id);
        return { ok: true, moved: true,
          view: model.presenterView(nowMs) };
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        if (!presenting) return { ok: true, advanced: false };
        var duration = slides[presenting.index].durationMs;
        var now = Math.round(num(nowMs) || 0);
        if (duration > 0 &&
            now - presenting.slideSinceMs >= duration) {
          var r = model.nextSlide(now);
          return { ok: true, advanced: !!r.moved,
            ended: !!r.ended, view: r.view };
        }
        return { ok: true, advanced: false,
          view: model.presenterView(now) };
      },
      // endPresenting: ends the presenting.
      endPresenting: function (nowMs) {
        if (!presenting)
          return { ok: false, error: "not-presenting" };
        var elapsed = Math.max(0, Math.round(num(nowMs) || 0) -
          presenting.startedMs);
        presenting = null;
        emit("present", null);
        return { ok: true, elapsedMs: elapsed,
          intent: { type: "presentation-end",
            elapsedMs: elapsed } };
      },
      // isPresenting: reports whether the presenting condition holds.
      isPresenting: function () { return !!presenting; },

      // ---- save seam / undo / snapshot ----
      requestSave: function (nowMs) {
        return { ok: true, intent: {
          type: "presentation-save", title: title,
          slides: slides.length,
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
        var f = String(format || "pdf").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        return { ok: true, intent: {
          type: "presentation-export", format: f,
          title: title, slides: model.stats().visible } };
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
        return { ok: true, slides: slides.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, slides: slides.length };
      },
      // view: builds the read-only view of the current state.
      // UI: presentation surface descriptor/view.
      view: function () {
        return { title: title, size: model.size(),
          theme: clone(theme), slides: model.slides(),
          outline: model.outline(), stats: model.stats(),
          presenting: !!presenting,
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
            !(snap.slides instanceof Array) ||
            !snap.slides.length)
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [], next = [];
        var nextSize = SIZES[snap.size] ? snap.size : size;
        var keepSize = size; size = nextSize;
        snap.slides.slice(0, MAX_SLIDES).forEach(
          function (raw, i) {
            var v = validateSlide(raw);
            if (v.error) {
              errors.push(v.error + ":slide:" + i); return;
            }
            if (next.some(function (s) {
                return s.id === v.slide.id; }))
              v.slide.id = "slide" + (++seq);
            next.push(v.slide);
          });
        if (errors.length || !next.length) {
          size = keepSize; applyState(prior);
          return { ok: false, errors: errors.length ?
            errors : ["no-slides"] };
        }
        title = clean(snap.title, MAX_TITLE) || title;
        theme = { background: "#101014",
          foreground: "#FFFFFF", accent: "#8F00FF",
          accent2: "#40E0D0" };
        if (snap.theme) applyTheme(snap.theme);
        slides = next; presenting = null;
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

    var initial = opts.slides instanceof Array &&
      opts.slides.length ? opts.slides :
      [{ layout: "title", title: title }];
    initial.slice(0, MAX_SLIDES).forEach(function (raw) {
      var v = validateSlide(raw);
      if (v.slide) slides.push(v.slide);
    });
    if (!slides.length)
      slides.push(validateSlide({ layout: "title" }).slide);
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createPresentation: createPresentation,
    cleanColour: cleanColour, LAYOUTS: LAYOUTS.slice(0),
    KINDS: KINDS.slice(0),
    TRANSITIONS: TRANSITIONS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PresentationModel;
if (typeof globalThis !== "undefined")
  globalThis.PresentationModel = PresentationModel;
