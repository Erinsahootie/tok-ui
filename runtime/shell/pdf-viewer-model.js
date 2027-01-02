// PDF viewer/annotation model (rustos UI R39): pure
// JS, ES5. Document metadata + page geometry supplied
// by the host, navigation/zoom/rotation/view modes,
// outline (TOC), host-supplied page text for search,
// annotations (highlight/underline/note/ink rects in
// 0-1000 page space), bookmarks, form-field values and
// reading position. No PDF parsing, rendering, text
// extraction or file claim: the host owns the document
// and answers {type:"pdf-..."} intents; this model owns
// viewer state only. Deterministic, validation never
// throws, caps explicit. Snapshot keeps document meta,
// annotations, bookmarks and form values; undo history
// and search text never restore (host re-supplies it).
var PdfViewerModel = (function () {
  var MAX_PAGES = 5000, MAX_OUTLINE = 2000;
  var MAX_ANNOTATIONS = 5000, MAX_BOOKMARKS = 1000;
  var MAX_FIELDS = 500, MAX_PAGE_TEXT = 100000;
  var MAX_TOTAL_TEXT = 2000000, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_TITLE = 300, MAX_NOTE = 2000;
  var VIEW_MODES = ["single", "continuous", "two-page"];
  var FIT_MODES = ["custom", "fit-page", "fit-width",
    "actual-size"];
  var ANNOTATION_KINDS = ["highlight", "underline",
    "strikethrough", "note", "ink", "stamp"];
  var FIELD_KINDS = ["text", "checkbox", "choice",
    "signature"];
  var COLOURS = ["violet", "turquoise", "blue", "yellow",
    "pink", "green", "red"];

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

  // createPdfViewer: creates the pdf viewer model with validated state
  // and intents.
  function createPdfViewer(opts) {
    opts = opts || {};
    var doc = null; // {id,title,author,pageCount,pages}
    var page = 0, zoom = 100, fit = "fit-width";
    var rotation = 0, viewMode = "single";
    var outline = [], annotations = [], bookmarks = [];
    var fields = [], pageText = {}; // host seam, not saved
    var search = { query: "", hits: [], at: -1 };
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, page: page,
            pageCount: doc ? doc.pageCount : 0 });
        } catch (e) { /* host listener bug */ }
      }
    }
    // pageCount: counts the page.
    function pageCount() { return doc ? doc.pageCount : 0; }
    // clampPage: clamps the page.
    function clampPage(p) {
      return clamp(Math.round(num(p) || 0), 0,
        Math.max(0, pageCount() - 1));
    }
    // state: returns the current state.
    function state() {
      return { doc: clone(doc), page: page, zoom: zoom,
        fit: fit, rotation: rotation, viewMode: viewMode,
        outline: clone(outline),
        annotations: clone(annotations),
        bookmarks: clone(bookmarks), fields: clone(fields),
        seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      doc = clone(s.doc); page = s.page; zoom = s.zoom;
      fit = s.fit; rotation = s.rotation;
      viewMode = s.viewMode; outline = clone(s.outline);
      annotations = clone(s.annotations);
      bookmarks = clone(s.bookmarks);
      fields = clone(s.fields); seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateDocument: validates the document.
    function validateDocument(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var title = clean(raw.title, MAX_TITLE);
      if (!title) return { error: "bad-title" };
      var count = Math.round(num(raw.pageCount) || 0);
      if (count < 1) return { error: "bad-page-count" };
      if (count > MAX_PAGES) return { error: "too-many-pages" };
      var pages = [];
      for (var i = 0; i < count; i++) {
        var p = (raw.pages instanceof Array && raw.pages[i]) ||
          {};
        pages.push({
          w: clamp(Math.round(num(p.w) || 612), 36, 10000),
          h: clamp(Math.round(num(p.h) || 792), 36, 10000),
          label: clean(p.label, 32) || String(i + 1) });
      }
      return { doc: {
        id: clean(raw.id, MAX_ID) || "doc" + (++seq),
        title: title,
        author: clean(raw.author, 200) || null,
        pageCount: count, pages: pages,
        encrypted: !!raw.encrypted,
        canAnnotate: raw.canAnnotate !== false,
        canPrint: raw.canPrint !== false,
        canCopy: raw.canCopy !== false } };
    }
    // validateOutline: validates the outline.
    function validateOutline(list) {
      if (!(list instanceof Array))
        return { error: "bad-outline" };
      if (list.length > MAX_OUTLINE)
        return { error: "outline-too-large" };
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var raw = list[i] || {};
        var title = clean(raw.title, MAX_TITLE);
        if (!title) return { error: "bad-title" };
        if (num(raw.page) === null ||
            Math.round(raw.page) < 0 ||
            Math.round(raw.page) >= pageCount())
          return { error: "bad-page" };
        out.push({ title: title, page: Math.round(raw.page),
          level: clamp(Math.round(num(raw.level) || 0), 0, 6) });
      }
      return { outline: out };
    }
    // validateAnnotation: validates the annotation.
    function validateAnnotation(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (!inList(ANNOTATION_KINDS, raw.kind || "highlight"))
        return { error: "bad-kind" };
      if (raw.colour !== undefined &&
          !inList(COLOURS, raw.colour))
        return { error: "bad-colour" };
      if (num(raw.page) === null ||
          Math.round(raw.page) < 0 ||
          Math.round(raw.page) >= pageCount())
        return { error: "bad-page" };
      var rect = raw.rect || {};
      var x = clamp(Math.round(num(rect.x) || 0), 0, 999);
      var y = clamp(Math.round(num(rect.y) || 0), 0, 999);
      var w = clamp(Math.round(num(rect.w) || 1), 1, 1000 - x);
      var h = clamp(Math.round(num(rect.h) || 1), 1, 1000 - y);
      var text = typeof raw.text === "string" ?
        raw.text.replace(/\x00/g, "").slice(0, MAX_NOTE) : "";
      if ((raw.kind === "note") && !clean(text, MAX_NOTE))
        return { error: "bad-text" };
      return { annotation: {
        id: clean(raw.id, MAX_ID) || "ann" + (++seq),
        kind: raw.kind || "highlight",
        page: Math.round(raw.page),
        rect: { x: x, y: y, w: w, h: h },
        colour: raw.colour || "yellow",
        text: text,
        quote: clean(raw.quote, 500) || null,
        author: clean(raw.author, 80) || null,
        resolved: !!raw.resolved,
        createdMs: Math.round(num(raw.createdMs) || 0) } };
    }
    // validateField: validates the field.
    function validateField(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var name = clean(raw.name, 120);
      if (!name) return { error: "bad-name" };
      if (!inList(FIELD_KINDS, raw.kind || "text"))
        return { error: "bad-kind" };
      if (num(raw.page) !== null &&
          (Math.round(raw.page) < 0 ||
           Math.round(raw.page) >= pageCount()))
        return { error: "bad-page" };
      var choices = [];
      if (raw.choices instanceof Array)
        raw.choices.slice(0, 100).forEach(function (c) {
          var v = clean(c, 200);
          if (v && choices.indexOf(v) < 0) choices.push(v);
        });
      if (raw.kind === "choice" && !choices.length)
        return { error: "bad-choices" };
      var field = { name: name, kind: raw.kind || "text",
        page: num(raw.page) === null ? 0 :
          Math.round(raw.page),
        required: !!raw.required, readOnly: !!raw.readOnly,
        choices: choices, value: null };
      var v = validateFieldValue(field, raw.value);
      if (v.error) return v;
      field.value = v.value;
      return { field: field };
    }
    // validateFieldValue: validates the field value.
    function validateFieldValue(field, value) {
      if (value === null || value === undefined || value === "")
        return { value: null };
      if (field.kind === "checkbox") {
        if (typeof value !== "boolean")
          return { error: "bad-value" };
        return { value: value };
      }
      if (field.kind === "choice") {
        if (field.choices.indexOf(value) < 0)
          return { error: "bad-choice" };
        return { value: value };
      }
      if (typeof value !== "string")
        return { error: "bad-value" };
      return { value: value.replace(/\x00/g, "")
        .slice(0, 2000) };
    }
    // needDoc: returns the need doc.
    function needDoc() {
      return doc ? null : { ok: false, error: "no-document" };
    }
    // annotationIndex: indexes the annotation.
    function annotationIndex(id) {
      for (var i = 0; i < annotations.length; i++)
        if (annotations[i].id === id) return i;
      return -1;
    }

    var model = {
      // document: returns the document.
      document: function () { return clone(doc); },
      // Host parsed the file; model records what it was told.
      openDocument: function (raw, outlineList) {
        var v = validateDocument(raw);
        if (v.error) return { ok: false, error: v.error };
        var prior = state();
        doc = v.doc; page = 0; rotation = 0;
        annotations = []; bookmarks = []; fields = [];
        pageText = {}; search = { query: "", hits: [], at: -1 };
        outline = [];
        if (outlineList !== undefined) {
          var o = validateOutline(outlineList);
          if (o.error) {
            applyState(prior);
            return { ok: false, error: o.error };
          }
          outline = o.outline;
        }
        pushUndo(); dirty = false;
        emit("document", doc.id);
        return { ok: true, document: clone(doc),
          intent: { type: "pdf-open", documentId: doc.id,
            title: doc.title, pageCount: doc.pageCount } };
      },
      // closeDocument: closes the document.
      closeDocument: function (confirm) {
        var err = needDoc(); if (err) return err;
        if (dirty && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        var id = doc.id;
        doc = null; page = 0; outline = [];
        annotations = []; bookmarks = []; fields = [];
        pageText = {}; dirty = false;
        emit("document", id);
        return { ok: true };
      },
      // setOutline: sets the outline.
      setOutline: function (list) {
        var err = needDoc(); if (err) return err;
        var v = validateOutline(list);
        if (v.error) return { ok: false, error: v.error };
        outline = v.outline; emit("outline", null);
        return { ok: true, entries: outline.length };
      },
      // outline: returns the outline.
      outline: function () { return clone(outline); },

      // ---- navigation / view ----
      page: function () { return page; },
      // pageInfo: returns the page info.
      pageInfo: function (p) {
        var err = needDoc(); if (err) return null;
        var at = p === undefined ? page : clampPage(p);
        var info = clone(doc.pages[at]);
        info.page = at; info.pageCount = doc.pageCount;
        info.rotation = rotation;
        info.annotations = annotations.filter(function (a) {
          return a.page === at; }).length;
        return info;
      },
      // goToPage: returns the go to page.
      goToPage: function (p) {
        var err = needDoc(); if (err) return err;
        if (num(p) === null)
          return { ok: false, error: "bad-page" };
        page = clampPage(p); emit("page", null);
        return { ok: true, page: page,
          label: doc.pages[page].label,
          pct: Math.round((page + 1) / doc.pageCount * 100) };
      },
      // goToLabel: labels the go to.
      goToLabel: function (label) {
        var err = needDoc(); if (err) return err;
        for (var i = 0; i < doc.pages.length; i++)
          if (doc.pages[i].label === String(label))
            return model.goToPage(i);
        return { ok: false, error: "unknown-label" };
      },
      // nextPage: returns the next page.
      nextPage: function () {
        var step = viewMode === "two-page" ? 2 : 1;
        return model.goToPage(page + step);
      },
      // previousPage: returns the previous page.
      previousPage: function () {
        var step = viewMode === "two-page" ? 2 : 1;
        return model.goToPage(page - step);
      },
      // visiblePages: reports whether it is visible the pages.
      visiblePages: function () {
        if (!doc) return [];
        if (viewMode === "two-page")
          return page + 1 < doc.pageCount ?
            [page, page + 1] : [page];
        if (viewMode === "continuous") {
          var out = [];
          for (var i = Math.max(0, page - 1);
              i <= Math.min(doc.pageCount - 1, page + 1); i++)
            out.push(i);
          return out;
        }
        return [page];
      },
      // setZoom: sets the zoom.
      setZoom: function (pct) {
        if (num(pct) === null)
          return { ok: false, error: "bad-zoom" };
        zoom = clamp(Math.round(pct), 10, 800);
        fit = "custom"; emit("view", null);
        return { ok: true, zoom: zoom, fit: fit };
      },
      // zoomBy: zooms the by.
      zoomBy: function (factor) {
        if (num(factor) === null || factor <= 0)
          return { ok: false, error: "bad-zoom" };
        return model.setZoom(zoom * factor);
      },
      // setFit: sets the fit.
      setFit: function (mode, viewport) {
        if (!inList(FIT_MODES, mode))
          return { ok: false, error: "bad-fit" };
        fit = mode;
        if (mode === "actual-size") zoom = 100;
        if ((mode === "fit-page" || mode === "fit-width") &&
            doc && viewport && num(viewport.w) !== null) {
          var p = doc.pages[page];
          var scaleW = viewport.w / p.w * 100;
          var scaleH = num(viewport.h) === null ? scaleW :
            viewport.h / p.h * 100;
          zoom = clamp(Math.round(mode === "fit-width" ?
            scaleW : Math.min(scaleW, scaleH)), 10, 800);
        }
        emit("view", null);
        return { ok: true, fit: fit, zoom: zoom };
      },
      // rotate: rotates.
      rotate: function (delta) {
        if (num(delta) === null ||
            Math.round(delta) % 90 !== 0)
          return { ok: false, error: "bad-rotation" };
        rotation = ((rotation + Math.round(delta)) % 360 +
          360) % 360;
        emit("view", null);
        return { ok: true, rotation: rotation };
      },
      // setViewMode: sets the view mode.
      setViewMode: function (mode) {
        if (!inList(VIEW_MODES, mode))
          return { ok: false, error: "bad-view-mode" };
        viewMode = mode; emit("view", null);
        return { ok: true, viewMode: viewMode,
          visiblePages: model.visiblePages() };
      },
      // view: builds the read-only view of the current state.
      // UI: pdf viewer surface descriptor/view.
      view: function () {
        return { document: clone(doc), page: page,
          pageInfo: model.pageInfo(), zoom: zoom, fit: fit,
          rotation: rotation, viewMode: viewMode,
          visiblePages: model.visiblePages(),
          outline: clone(outline),
          annotations: annotations.length,
          bookmarks: clone(bookmarks),
          stats: model.stats(),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },

      // ---- search over host-supplied text ----
      setPageText: function (p, text) {
        var err = needDoc(); if (err) return err;
        if (num(p) === null || Math.round(p) < 0 ||
            Math.round(p) >= pageCount())
          return { ok: false, error: "bad-page" };
        if (typeof text !== "string")
          return { ok: false, error: "bad-text" };
        if (text.length > MAX_PAGE_TEXT)
          return { ok: false, error: "text-too-long" };
        var total = text.length;
        Object.keys(pageText).forEach(function (k) {
          if (+k !== Math.round(p)) total += pageText[k].length;
        });
        if (total > MAX_TOTAL_TEXT)
          return { ok: false, error: "text-full" };
        pageText[Math.round(p)] = text;
        return { ok: true, pagesIndexed:
          Object.keys(pageText).length };
      },
      // findAll: finds the all.
      findAll: function (query, opts) {
        var err = needDoc(); if (err) return err;
        if (typeof query !== "string" || !query)
          return { ok: false, error: "bad-query" };
        opts = opts || {};
        var hits = [];
        Object.keys(pageText).map(Number)
          .sort(function (a, b) { return a - b; })
          .forEach(function (p) {
            var text = pageText[p];
            var hay = opts.caseSensitive ? text :
              text.toLowerCase();
            var needle = opts.caseSensitive ? query :
              query.toLowerCase();
            var at = 0;
            while (hits.length < 10000) {
              var found = hay.indexOf(needle, at);
              if (found < 0) break;
              hits.push({ page: p, offset: found,
                snippet: text.slice(
                  Math.max(0, found - 30),
                  found + query.length + 30)
                  .replace(/\s+/g, " ") });
              at = found + Math.max(1, needle.length);
            }
          });
        search = { query: query, hits: hits, at: -1 };
        emit("search", null);
        return { ok: true, hits: clone(hits),
          count: hits.length };
      },
      // nextHit: returns the next hit.
      nextHit: function (delta) {
        if (!search.hits.length)
          return { ok: false, error: "no-hits" };
        var step = delta === -1 ? -1 : 1;
        search.at = (search.at + step + search.hits.length) %
          search.hits.length;
        var hit = search.hits[search.at];
        page = hit.page; emit("page", null);
        return { ok: true, index: search.at,
          total: search.hits.length, hit: clone(hit) };
      },

      // ---- annotations / bookmarks / form ----
      addAnnotation: function (raw) {
        var err = needDoc(); if (err) return err;
        if (!doc.canAnnotate)
          return { ok: false, error: "annotate-forbidden" };
        var v = validateAnnotation(raw);
        if (v.error) return { ok: false, error: v.error };
        if (annotationIndex(v.annotation.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (annotations.length >= MAX_ANNOTATIONS)
          return { ok: false, error: "annotations-full" };
        pushUndo(); annotations.push(v.annotation);
        annotations.sort(function (a, b) {
          return a.page - b.page ||
            a.rect.y - b.rect.y || a.rect.x - b.rect.x;
        });
        emit("annotation", v.annotation.id);
        return { ok: true, annotation: clone(v.annotation) };
      },
      // updateAnnotation: updates the annotation.
      updateAnnotation: function (id, patch) {
        var at = annotationIndex(id);
        if (at < 0)
          return { ok: false, error: "unknown-annotation" };
        patch = patch || {};
        if (patch.colour !== undefined &&
            !inList(COLOURS, patch.colour))
          return { ok: false, error: "bad-colour" };
        pushUndo();
        if (patch.text !== undefined)
          annotations[at].text = String(patch.text)
            .replace(/\x00/g, "").slice(0, MAX_NOTE);
        if (patch.colour !== undefined)
          annotations[at].colour = patch.colour;
        if (patch.resolved !== undefined)
          annotations[at].resolved = !!patch.resolved;
        emit("annotation", id);
        return { ok: true,
          annotation: clone(annotations[at]) };
      },
      // deleteAnnotation: deletes the annotation.
      deleteAnnotation: function (id, confirm) {
        var at = annotationIndex(id);
        if (at < 0)
          return { ok: false, error: "unknown-annotation" };
        if (annotations[at].text && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo(); annotations.splice(at, 1);
        emit("annotation", id);
        return { ok: true };
      },
      // annotations: returns the annotations.
      annotations: function (filter) {
        filter = filter || {};
        return clone(annotations.filter(function (a) {
          if (filter.page !== undefined &&
              a.page !== filter.page) return false;
          if (filter.kind && a.kind !== filter.kind)
            return false;
          if (filter.unresolvedOnly && a.resolved)
            return false;
          return true;
        }));
      },
      // exportAnnotations: exports the annotations.
      exportAnnotations: function () {
        var err = needDoc(); if (err) return err;
        return { ok: true, intent: {
          type: "pdf-export-annotations",
          documentId: doc.id, title: doc.title,
          annotations: clone(annotations) } };
      },
      // toggleBookmark: toggles the bookmark.
      toggleBookmark: function (p, label) {
        var err = needDoc(); if (err) return err;
        var at = p === undefined ? page : clampPage(p);
        var existing = -1;
        bookmarks.forEach(function (b, i) {
          if (b.page === at) existing = i; });
        pushUndo();
        if (existing >= 0) {
          bookmarks.splice(existing, 1);
          emit("bookmark", null);
          return { ok: true, page: at, bookmarked: false };
        }
        if (bookmarks.length >= MAX_BOOKMARKS)
          return { ok: false, error: "bookmarks-full" };
        bookmarks.push({ page: at,
          label: clean(label, 120) ||
            "Page " + doc.pages[at].label });
        bookmarks.sort(function (a, b) {
          return a.page - b.page; });
        emit("bookmark", null);
        return { ok: true, page: at, bookmarked: true,
          bookmarks: clone(bookmarks) };
      },
      // bookmarks: returns the bookmarks.
      bookmarks: function () { return clone(bookmarks); },
      // setFields: sets the fields.
      setFields: function (list) {
        var err = needDoc(); if (err) return err;
        if (!(list instanceof Array))
          return { ok: false, error: "bad-fields" };
        if (list.length > MAX_FIELDS)
          return { ok: false, error: "too-many-fields" };
        var out = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateField(list[i]);
          if (v.error) return { ok: false, error: v.error };
          if (seen[v.field.name])
            return { ok: false, error: "duplicate-field" };
          seen[v.field.name] = 1; out.push(v.field);
        }
        pushUndo(); fields = out; emit("form", null);
        return { ok: true, fields: fields.length };
      },
      // fields: returns the fields.
      fields: function () { return clone(fields); },
      // setFieldValue: sets the field value.
      setFieldValue: function (name, value) {
        var field = null;
        fields.forEach(function (f) {
          if (f.name === name) field = f; });
        if (!field)
          return { ok: false, error: "unknown-field" };
        if (field.readOnly)
          return { ok: false, error: "read-only" };
        var v = validateFieldValue(field, value);
        if (v.error) return { ok: false, error: v.error };
        pushUndo(); field.value = v.value;
        emit("form", null);
        return { ok: true, field: clone(field),
          missingRequired: model.missingRequired() };
      },
      // missingRequired: returns the missing required.
      missingRequired: function () {
        return fields.filter(function (f) {
          return f.required && (f.value === null ||
            f.value === false && f.kind === "signature");
        }).map(function (f) { return f.name; });
      },

      // ---- intents / stats / undo / snapshot ----
      requestPrint: function (opts) {
        var err = needDoc(); if (err) return err;
        if (!doc.canPrint)
          return { ok: false, error: "print-forbidden" };
        opts = opts || {};
        var from = opts.fromPage === undefined ? 0 :
          clampPage(opts.fromPage);
        var to = opts.toPage === undefined ?
          doc.pageCount - 1 : clampPage(opts.toPage);
        if (to < from)
          return { ok: false, error: "bad-range" };
        return { ok: true, intent: { type: "pdf-print",
          documentId: doc.id, fromPage: from, toPage: to,
          copies: clamp(Math.round(num(opts.copies) || 1),
            1, 99) } };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        var err = needDoc(); if (err) return err;
        var missing = model.missingRequired();
        return { ok: true, intent: { type: "pdf-save",
          documentId: doc.id, title: doc.title,
          annotations: annotations.length,
          bookmarks: bookmarks.length,
          formValues: fields.filter(function (f) {
            return f.value !== null; }).length,
          missingRequired: missing,
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // requestCopySelection: requests the copy selection.
      requestCopySelection: function (text) {
        var err = needDoc(); if (err) return err;
        if (!doc.canCopy)
          return { ok: false, error: "copy-forbidden" };
        var value = clean(text, 100000);
        if (!value) return { ok: false, error: "bad-text" };
        return { ok: true, intent: { type: "pdf-copy",
          documentId: doc.id, page: page, text: value } };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { pageCount: pageCount(), page: page,
          annotations: annotations.length,
          unresolved: annotations.filter(function (a) {
            return !a.resolved; }).length,
          bookmarks: bookmarks.length,
          fields: fields.length,
          missingRequired: model.missingRequired().length,
          pagesIndexed: Object.keys(pageText).length,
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
        return { ok: true, annotations: annotations.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, annotations: annotations.length };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state(); s.savedMs = savedMs; return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !snap.doc)
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        var v = validateDocument(snap.doc);
        if (v.error) {
          applyState(prior);
          return { ok: false, errors: [v.error] };
        }
        doc = v.doc;
        outline = []; annotations = []; bookmarks = [];
        fields = []; pageText = {};
        search = { query: "", hits: [], at: -1 };
        if (snap.outline !== undefined) {
          var o = validateOutline(snap.outline);
          if (o.error) errors.push(o.error);
          else outline = o.outline;
        }
        (snap.annotations instanceof Array ?
          snap.annotations : []).slice(0, MAX_ANNOTATIONS)
          .forEach(function (raw, i) {
            var a = validateAnnotation(raw);
            if (a.error) errors.push(a.error + ":ann:" + i);
            else if (annotationIndex(a.annotation.id) >= 0)
              errors.push("duplicate-id:ann:" + i);
            else annotations.push(a.annotation);
          });
        (snap.bookmarks instanceof Array ?
          snap.bookmarks : []).slice(0, MAX_BOOKMARKS)
          .forEach(function (raw) {
            if (raw && num(raw.page) !== null &&
                Math.round(raw.page) >= 0 &&
                Math.round(raw.page) < pageCount())
              bookmarks.push({ page: Math.round(raw.page),
                label: clean(raw.label, 120) ||
                  "Page " + (Math.round(raw.page) + 1) });
          });
        if (snap.fields instanceof Array &&
            snap.fields.length) {
          var seen = {}, out = [];
          snap.fields.slice(0, MAX_FIELDS).forEach(
            function (raw, i) {
              var f = validateField(raw);
              if (f.error) errors.push(f.error + ":field:" + i);
              else if (seen[f.field.name])
                errors.push("duplicate-field:field:" + i);
              else { seen[f.field.name] = 1; out.push(f.field); }
            });
          fields = out;
        }
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        page = clampPage(snap.page);
        zoom = clamp(Math.round(num(snap.zoom) || 100),
          10, 800);
        fit = inList(FIT_MODES, snap.fit) ? snap.fit :
          "fit-width";
        rotation = inList([0, 90, 180, 270], snap.rotation) ?
          snap.rotation : 0;
        viewMode = inList(VIEW_MODES, snap.viewMode) ?
          snap.viewMode : "single";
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

    if (opts.document) model.openDocument(opts.document,
      opts.outline);
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createPdfViewer: createPdfViewer,
    VIEW_MODES: VIEW_MODES.slice(0),
    ANNOTATION_KINDS: ANNOTATION_KINDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PdfViewerModel;
if (typeof globalThis !== "undefined")
  globalThis.PdfViewerModel = PdfViewerModel;
