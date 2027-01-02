// Rich text input / IME model (tok-ui 0.99.31):
// pure JS, ES5, require()s nothing. A document
// is normalized runs of text with marks (bold,
// italic, underline, code, link); selection is
// anchor/focus offsets over the plain text.
// Insert/delete, mark toggling (over a range or
// as pending marks at a caret), word/line
// movement, capped undo/redo with insert
// coalescing, plain-text copy/paste seams, and
// an IME composition session (start/update/
// commit/cancel) whose preedit never snapshots
// and never enters undo until committed. Link
// hrefs are scheme-allowlisted. Deterministic,
// caller clock only; the host paints and owns
// the real clipboard / IME window.
var RichTextInput = (function () {
  var MAX_CHARS = 100000;
  var MAX_RUNS = 4096;
  var MAX_UNDO = 100;
  var MAX_INSERT = 16384;
  var MARKS = ["bold", "italic", "underline",
    "code"];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    // Keep \n and \t; drop other controls.
    return v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,
      "").slice(0, cap);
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
  // validHref: reports whether it is valid the href.
  function validHref(href) {
    if (typeof href !== "string" || href.length > 2048)
      return null;
    var h = href.replace(/^\s+|\s+$/g, "");
    if (/^(https?:\/\/|mailto:)/i.test(h) &&
        !/[\s\x00-\x1f]/.test(h)) return h;
    return null;
  }
  // marksKey: returns the marks key.
  function marksKey(m) {
    return (m.bold ? "b" : "") + (m.italic ? "i" : "") +
      (m.underline ? "u" : "") + (m.code ? "c" : "") +
      "|" + (m.link || "");
  }
  // cloneMarks: returns the clone marks.
  function cloneMarks(m) {
    return { bold: !!m.bold, italic: !!m.italic,
      underline: !!m.underline, code: !!m.code,
      link: m.link || null };
  }
  // normalizeMarks: normalizes the marks.
  function normalizeMarks(raw) {
    var m = { bold: false, italic: false,
      underline: false, code: false, link: null };
    if (!isObj(raw)) return m;
    MARKS.forEach(function (k) { m[k] = !!raw[k]; });
    if (raw.link !== undefined && raw.link !== null)
      m.link = validHref(raw.link);
    return m;
  }

  // createRichTextInput: creates the rich text input model with
  // validated state and intents.
  function createRichTextInput(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var runs = []; // {text, marks}
    var anchor = 0, focus = 0;
    var pendingMarks = null; // at caret, or null
    var composition = null; // {text, start}
    var undoStack = [], redoStack = [];
    var lastOp = "";
    var stats = { edits: 0, undos: 0, redos: 0,
      compositions: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // plainText: returns the plain text.
    function plainText() {
      return runs.map(function (r) {
        return r.text;
      }).join("");
    }
    // length: returns the length.
    function length() { return plainText().length; }
    // selRange: returns the sel range.
    function selRange() {
      return { start: Math.min(anchor, focus),
        end: Math.max(anchor, focus) };
    }
    // normalize: normalises a value into the model form.
    function normalize() {
      var out = [];
      runs.forEach(function (r) {
        if (!r.text) return;
        var last = out[out.length - 1];
        if (last && marksKey(last.marks) ===
            marksKey(r.marks))
          last.text += r.text;
        else out.push({ text: r.text,
          marks: cloneMarks(r.marks) });
      });
      runs = out.slice(0, MAX_RUNS);
    }
    // marksAt: returns the marks at.
    function marksAt(offset) {
      // Marks of the char before the caret (or
      // after, at document start).
      var pos = 0;
      for (var i = 0; i < runs.length; i++) {
        var end = pos + runs[i].text.length;
        if (offset > pos && offset <= end)
          return cloneMarks(runs[i].marks);
        pos = end;
      }
      if (runs.length && offset === 0)
        return cloneMarks(runs[0].marks);
      return { bold: false, italic: false,
        underline: false, code: false, link: null };
    }
    // splitAt: splits the at.
    function splitAt(offset) {
      // Ensure a run boundary at offset.
      var pos = 0;
      for (var i = 0; i < runs.length; i++) {
        var len = runs[i].text.length;
        if (offset > pos && offset < pos + len) {
          var cut = offset - pos;
          var right = { text: runs[i].text.slice(cut),
            marks: cloneMarks(runs[i].marks) };
          runs[i] = { text: runs[i].text.slice(0, cut),
            marks: runs[i].marks };
          runs.splice(i + 1, 0, right);
          return;
        }
        pos += len;
      }
    }
    // snapshotState: returns the snapshot state.
    function snapshotState() {
      return { runs: runs.map(function (r) {
          return { text: r.text,
            marks: cloneMarks(r.marks) };
        }), anchor: anchor, focus: focus };
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo(op) {
      // Consecutive single inserts coalesce into
      // one undo step (typing a word, not a letter).
      if (op === "insert" && lastOp === "insert" &&
          undoStack.length) { lastOp = op; return; }
      undoStack.push(snapshotState());
      if (undoStack.length > MAX_UNDO)
        undoStack.shift();
      redoStack = [];
      lastOp = op;
    }
    // applyState: applies a validated state object.
    function applyState(state) {
      runs = state.runs.map(function (r) {
        return { text: r.text,
          marks: cloneMarks(r.marks) };
      });
      anchor = state.anchor;
      focus = state.focus;
      pendingMarks = null;
      normalize();
    }
    // changeIntent: builds the change intent for the host.
    function changeIntent(op, nowMs) {
      stats.edits++;
      return { type: "rich-text-change", op: op,
        length: length(), caret: focus,
        selectionStart: selRange().start,
        selectionEnd: selRange().end, atMs: nowMs };
    }
    // deleteRange: deletes the range.
    function deleteRange(start, end) {
      if (end <= start) return;
      splitAt(start);
      splitAt(end);
      var pos = 0, kept = [];
      runs.forEach(function (r) {
        var rEnd = pos + r.text.length;
        if (rEnd <= start || pos >= end) kept.push(r);
        pos = rEnd;
      });
      runs = kept;
      normalize();
    }
    // insertAt: inserts the at.
    function insertAt(offset, text, marks) {
      splitAt(offset);
      var pos = 0, at = runs.length;
      for (var i = 0; i < runs.length; i++) {
        if (pos === offset) { at = i; break; }
        pos += runs[i].text.length;
        if (pos === offset) { at = i + 1; break; }
      }
      runs.splice(at, 0, { text: text,
        marks: cloneMarks(marks) });
      normalize();
    }
    // setDocument: sets the document.
    function setDocument(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw, 0))
        return { ok: false, error: "bad-document",
          intents: [] };
      var next = [];
      if (Array.isArray(raw.runs)) {
        if (raw.runs.length > MAX_RUNS)
          return { ok: false, error: "too-many-runs",
            cap: MAX_RUNS, intents: [] };
        var total = 0;
        for (var i = 0; i < raw.runs.length; i++) {
          var r = raw.runs[i];
          if (!isObj(r) || typeof r.text !== "string")
            return { ok: false, error: "bad-run",
              intents: [] };
          var marks = normalizeMarks(r.marks);
          if (isObj(r.marks) && r.marks.link &&
              !marks.link)
            return { ok: false, error: "bad-link",
              intents: [] };
          var t = cleanText(r.text, MAX_CHARS);
          total += t.length;
          if (total > MAX_CHARS)
            return { ok: false, error: "too-long",
              cap: MAX_CHARS, intents: [] };
          next.push({ text: t, marks: marks });
        }
      } else if (typeof raw.text === "string") {
        if (raw.text.length > MAX_CHARS)
          return { ok: false, error: "too-long",
            cap: MAX_CHARS, intents: [] };
        next.push({ text: cleanText(raw.text,
          MAX_CHARS), marks: normalizeMarks(raw.marks) });
      } else {
        return { ok: false, error: "bad-document",
          intents: [] };
      }
      runs = next;
      normalize();
      anchor = focus = 0;
      pendingMarks = null;
      composition = null;
      undoStack = []; redoStack = []; lastOp = "";
      return { ok: true, length: length(),
        runs: runs.length,
        intents: [changeIntent("set-document",
          num(raw.nowMs))] };
    }
    // setSelection: sets the selection.
    function setSelection(raw) {
      raw = isObj(raw) ? raw : {};
      var a = num(raw.anchor), f = num(raw.focus);
      if (a === null) a = num(raw.caret);
      if (f === null) f = a;
      if (a === null)
        return { ok: false, error: "bad-selection",
          intents: [] };
      var len = length();
      anchor = Math.max(0, Math.min(len,
        Math.floor(a)));
      focus = Math.max(0, Math.min(len,
        Math.floor(f)));
      pendingMarks = null;
      lastOp = "";
      return { ok: true, anchor: anchor, focus: focus,
        intents: [{ type: "rich-text-selection",
          anchor: anchor, focus: focus,
          selectionStart: selRange().start,
          selectionEnd: selRange().end,
          atMs: num(raw.nowMs) }] };
    }
    // insertText: inserts the text.
    function insertText(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "composing",
          intents: [] };
      var text = cleanText(raw.text, MAX_INSERT);
      if (!text)
        return { ok: false, error: "empty-insert",
          intents: [] };
      var range = selRange();
      if (length() - (range.end - range.start) +
          text.length > MAX_CHARS)
        return { ok: false, error: "too-long",
          cap: MAX_CHARS, intents: [] };
      pushUndo("insert");
      var marks = pendingMarks ||
        marksAt(range.start);
      deleteRange(range.start, range.end);
      insertAt(range.start, text, marks);
      anchor = focus = range.start + text.length;
      // Pending marks persist while typing.
      return { ok: true, caret: focus,
        intents: [changeIntent("insert",
          num(raw.nowMs))] };
    }
    // deleteSelection: deletes the selection.
    function deleteSelection(op, nowMs) {
      var range = selRange();
      if (range.end <= range.start)
        return { ok: false, error: "empty-selection",
          intents: [] };
      pushUndo(op);
      deleteRange(range.start, range.end);
      anchor = focus = range.start;
      pendingMarks = null;
      return { ok: true, caret: focus,
        intents: [changeIntent(op, nowMs)] };
    }
    // backspace: returns the backspace.
    function backspace(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "composing",
          intents: [] };
      var range = selRange();
      if (range.end > range.start)
        return deleteSelection("delete",
          num(raw.nowMs));
      if (focus === 0)
        return { ok: false, error: "at-start",
          intents: [] };
      pushUndo("backspace");
      deleteRange(focus - 1, focus);
      anchor = focus = focus - 1;
      pendingMarks = null;
      return { ok: true, caret: focus,
        intents: [changeIntent("backspace",
          num(raw.nowMs))] };
    }
    // deleteForward: deletes the forward.
    function deleteForward(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "composing",
          intents: [] };
      var range = selRange();
      if (range.end > range.start)
        return deleteSelection("delete",
          num(raw.nowMs));
      if (focus >= length())
        return { ok: false, error: "at-end",
          intents: [] };
      pushUndo("delete-forward");
      deleteRange(focus, focus + 1);
      anchor = focus;
      pendingMarks = null;
      return { ok: true, caret: focus,
        intents: [changeIntent("delete-forward",
          num(raw.nowMs))] };
    }
    // toggleMark: toggles the mark.
    function toggleMark(raw) {
      raw = isObj(raw) ? raw : {};
      var mark = raw.mark;
      if (MARKS.indexOf(mark) < 0 && mark !== "link")
        return { ok: false, error: "bad-mark",
          intents: [] };
      var href = null;
      if (mark === "link" && raw.href) {
        href = validHref(raw.href);
        if (!href)
          return { ok: false, error: "bad-link",
            intents: [] };
      }
      var range = selRange();
      if (range.end <= range.start) {
        // Caret: pending marks for next insert.
        var base = pendingMarks || marksAt(focus);
        if (mark === "link") base.link = href;
        else base[mark] = !base[mark];
        pendingMarks = base;
        return { ok: true, pending: cloneMarks(base),
          intents: [{ type: "rich-text-format",
            mark: mark, pending: true,
            selectionStart: range.start,
            selectionEnd: range.end,
            atMs: num(raw.nowMs) }] };
      }
      pushUndo("format");
      splitAt(range.start);
      splitAt(range.end);
      var pos = 0;
      // Toggle off only if every run in range has
      // it; otherwise set it on all (editor rule).
      var allHave = true;
      runs.forEach(function (r) {
        var rEnd = pos + r.text.length;
        if (pos >= range.start && rEnd <= range.end) {
          if (mark === "link") {
            if (r.marks.link !== href) allHave = false;
          } else if (!r.marks[mark]) allHave = false;
        }
        pos = rEnd;
      });
      pos = 0;
      runs.forEach(function (r) {
        var rEnd = pos + r.text.length;
        if (pos >= range.start && rEnd <= range.end) {
          if (mark === "link")
            r.marks.link = allHave ? null : href;
          else r.marks[mark] = !allHave;
        }
        pos = rEnd;
      });
      normalize();
      return { ok: true, mark: mark,
        applied: mark === "link" ? !!href && !allHave
          : !allHave,
        intents: [{ type: "rich-text-format",
          mark: mark, pending: false,
          selectionStart: range.start,
          selectionEnd: range.end,
          atMs: num(raw.nowMs) }] };
    }
    // moveCaret: moves the caret.
    function moveCaret(raw) {
      raw = isObj(raw) ? raw : {};
      var key = typeof raw.key === "string"
        ? raw.key : "";
      var text = plainText();
      var range = selRange();
      var next = focus;
      if (key === "left")
        next = !raw.extend && range.end > range.start
          ? range.start : Math.max(0, focus - 1);
      else if (key === "right")
        next = !raw.extend && range.end > range.start
          ? range.end
          : Math.min(text.length, focus + 1);
      else if (key === "word-left") {
        next = focus;
        while (next > 0 && /\s/.test(text[next - 1]))
          next--;
        while (next > 0 && !/\s/.test(text[next - 1]))
          next--;
      } else if (key === "word-right") {
        next = focus;
        while (next < text.length &&
            !/\s/.test(text[next])) next++;
        while (next < text.length &&
            /\s/.test(text[next])) next++;
      } else if (key === "line-start") {
        next = text.lastIndexOf("\n", focus - 1) + 1;
      } else if (key === "line-end") {
        var nl = text.indexOf("\n", focus);
        next = nl < 0 ? text.length : nl;
      } else if (key === "doc-start") next = 0;
      else if (key === "doc-end") next = text.length;
      else if (key === "select-all") {
        anchor = 0; focus = text.length;
        return setSelection({ anchor: 0,
          focus: text.length, nowMs: raw.nowMs });
      } else {
        return { ok: false, error: "bad-key",
          intents: [] };
      }
      if (raw.extend) focus = next;
      else anchor = focus = next;
      pendingMarks = null;
      lastOp = "";
      return { ok: true, anchor: anchor, focus: focus,
        intents: [{ type: "rich-text-selection",
          anchor: anchor, focus: focus,
          selectionStart: selRange().start,
          selectionEnd: selRange().end,
          atMs: num(raw.nowMs) }] };
    }
    // undo: undoes the last change.
    function undo(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "composing",
          intents: [] };
      if (!undoStack.length)
        return { ok: false, error: "nothing-to-undo",
          intents: [] };
      redoStack.push(snapshotState());
      applyState(undoStack.pop());
      lastOp = "";
      stats.undos++;
      return { ok: true, caret: focus,
        intents: [changeIntent("undo",
          num(raw.nowMs))] };
    }
    // redo: redoes the last undone change.
    function redo(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "composing",
          intents: [] };
      if (!redoStack.length)
        return { ok: false, error: "nothing-to-redo",
          intents: [] };
      undoStack.push(snapshotState());
      applyState(redoStack.pop());
      lastOp = "";
      stats.redos++;
      return { ok: true, caret: focus,
        intents: [changeIntent("redo",
          num(raw.nowMs))] };
    }
    // IME composition: preedit is display state
    // only. Commit inserts as one undoable edit;
    // cancel drops it without touching the doc.
    function compositionStart(raw) {
      raw = isObj(raw) ? raw : {};
      if (composition)
        return { ok: false, error: "already-composing",
          intents: [] };
      composition = { text: "",
        start: selRange().start };
      stats.compositions++;
      return { ok: true,
        intents: [{ type: "rich-text-ime",
          phase: "start", text: "", caret: focus,
          atMs: num(raw.nowMs) }] };
    }
    // compositionUpdate: updates the composition.
    function compositionUpdate(raw) {
      raw = isObj(raw) ? raw : {};
      if (!composition)
        return { ok: false, error: "not-composing",
          intents: [] };
      composition.text = cleanText(raw.text, 1024);
      return { ok: true, text: composition.text,
        intents: [{ type: "rich-text-ime",
          phase: "update", text: composition.text,
          caret: composition.start +
            composition.text.length,
          atMs: num(raw.nowMs) }] };
    }
    // compositionCommit: commits the composition.
    function compositionCommit(raw) {
      raw = isObj(raw) ? raw : {};
      if (!composition)
        return { ok: false, error: "not-composing",
          intents: [] };
      var text = raw.text === undefined
        ? composition.text
        : cleanText(raw.text, MAX_INSERT);
      composition = null;
      var intents = [{ type: "rich-text-ime",
        phase: "commit", text: text, caret: focus,
        atMs: num(raw.nowMs) }];
      if (text) {
        var r = insertText({ text: text,
          nowMs: raw.nowMs });
        if (!r.ok) return { ok: false,
          error: r.error, intents: intents };
        intents = intents.concat(r.intents);
        intents[0].caret = focus;
      }
      return { ok: true, caret: focus,
        intents: intents };
    }
    // compositionCancel: cancels the composition.
    function compositionCancel(raw) {
      raw = isObj(raw) ? raw : {};
      if (!composition)
        return { ok: false, error: "not-composing",
          intents: [] };
      var dropped = composition.text;
      composition = null;
      return { ok: true, dropped: dropped,
        intents: [{ type: "rich-text-ime",
          phase: "cancel", text: "", caret: focus,
          atMs: num(raw.nowMs) }] };
    }
    // copySelection: copies the selection.
    function copySelection(raw) {
      raw = isObj(raw) ? raw : {};
      var range = selRange();
      var text = plainText()
        .slice(range.start, range.end);
      return { ok: true, text: text,
        intents: [{ type: "rich-text-copy",
          text: text, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: rich text input surface descriptor/view.
    function view() {
      var range = selRange();
      return { text: plainText(),
        length: length(),
        runs: runs.map(function (r) {
          return { text: r.text,
            marks: cloneMarks(r.marks) };
        }),
        anchor: anchor, focus: focus,
        selectionStart: range.start,
        selectionEnd: range.end,
        caretMarks: pendingMarks
          ? cloneMarks(pendingMarks)
          : marksAt(focus),
        pendingMarks: !!pendingMarks,
        composition: composition
          ? { text: composition.text,
              start: composition.start } : null,
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0,
        stats: { edits: stats.edits,
          undos: stats.undos, redos: stats.redos,
          compositions: stats.compositions } };
    }

    if (opts.runs || opts.text !== undefined)
      setDocument(opts);

    return {
      setDocument: setDocument,
      setSelection: setSelection,
      insertText: insertText,
      backspace: backspace,
      deleteForward: deleteForward,
      toggleMark: toggleMark,
      moveCaret: moveCaret,
      undo: undo,
      redo: redo,
      compositionStart: compositionStart,
      compositionUpdate: compositionUpdate,
      compositionCommit: compositionCommit,
      compositionCancel: compositionCancel,
      copySelection: copySelection,
      plainText: plainText,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: rich text input surface descriptor/view.
      descriptor: function () {
        var text = plainText();
        var preview = text.length > 80
          ? text.slice(0, 80) + "..." : text;
        return { kind: "panel", id: "rich-text-input",
          children: [{ kind: "col", children: [
            { kind: "label",
              label: preview || "(empty)",
              dim: !text },
            { kind: "label",
              label: length() + " chars, caret " +
                focus + (composition
                  ? ", composing" : ""),
              dim: true }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          runs: runs.map(function (r) {
            return { text: r.text,
              marks: cloneMarks(r.marks) };
          }),
          anchor: anchor, focus: focus,
          // Composition, pending marks and undo
          // history never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var r = setDocument({ runs:
          Array.isArray(snap.runs) ? snap.runs : [] });
        if (!r.ok) return { ok: false,
          error: r.error };
        var len = length();
        anchor = Math.max(0, Math.min(len,
          Math.floor(num(snap.anchor) || 0)));
        focus = Math.max(0, Math.min(len,
          Math.floor(num(snap.focus) || 0)));
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, length: len,
          runs: runs.length };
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

  return { createRichTextInput: createRichTextInput,
    MARKS: MARKS.slice(), MAX_CHARS: MAX_CHARS,
    MAX_RUNS: MAX_RUNS, validHref: validHref };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RichTextInput;
if (typeof globalThis !== "undefined")
  globalThis.RichTextInput = RichTextInput;
