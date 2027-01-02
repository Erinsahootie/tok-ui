// Code editor model (rustos UI R37): pure JS, ES5.
// Open files/tabs with per-file cursor+selection, text
// edits (insert/delete/indent/comment/duplicate/move
// lines), plain find/replace, host-supplied diagnostics,
// derived outline symbols, breakpoints/bookmarks and
// editor settings. No file, LSP, compiler or run claim:
// the host owns disk/language servers and answers
// {type:"code-..."} intents; this model owns text state
// only. Deterministic, validation never throws, caps
// explicit. Snapshot keeps files/settings; undo history
// never restores.
var CodeEditorModel = (function () {
  var MAX_FILES = 32, MAX_CHARS = 200000;
  var MAX_TOTAL_CHARS = 1000000, MAX_LINES = 20000;
  var MAX_DIAGNOSTICS = 1000, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_PATH = 512;
  var LANGUAGES = ["tok", "rust", "javascript",
    "typescript", "python", "c", "cpp", "html", "css",
    "json", "markdown", "shell", "text"];
  var EXT_LANG = { tok: "tok", rs: "rust", js: "javascript",
    mjs: "javascript", ts: "typescript", py: "python",
    c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp",
    html: "html", htm: "html", css: "css", json: "json",
    md: "markdown", sh: "shell", txt: "text" };
  var COMMENT = { tok: "//", rust: "//", javascript: "//",
    typescript: "//", c: "//", cpp: "//", python: "#",
    shell: "#", css: "/*", html: "<!--" };
  var SEVERITIES = ["error", "warning", "info", "hint"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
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
  // languageForPath: returns the language for path.
  function languageForPath(path) {
    var m = /\.([A-Za-z0-9]+)$/.exec(path || "");
    return m && EXT_LANG[m[1].toLowerCase()] ?
      EXT_LANG[m[1].toLowerCase()] : "text";
  }
  // normaliseText: normalises the text.
  function normaliseText(text) {
    return String(text).replace(/\r\n?/g, "\n")
      .replace(/\x00/g, "");
  }

  // createEditor: creates the editor model with validated state and
  // intents.
  function createEditor(opts) {
    opts = opts || {};
    var files = [], activeId = null, seq = 0;
    var settings = { tabSize: 2, insertSpaces: true,
      wordWrap: false, lineNumbers: true, minimap: true,
      fontSize: 13, theme: "bright-cool" };
    var dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, activeId: activeId });
        } catch (e) { /* host listener bug */ }
      }
    }
    // fileIndex: indexes the file.
    function fileIndex(id) {
      for (var i = 0; i < files.length; i++)
        if (files[i].id === id) return i;
      return -1;
    }
    // fileById: returns the file by id.
    function fileById(id) {
      var i = fileIndex(id);
      return i < 0 ? null : files[i];
    }
    // activeFile: returns the active file.
    function activeFile() { return fileById(activeId); }
    // linesOf: returns the lines of.
    function linesOf(f) { return f.text.split("\n"); }
    // totalChars: returns the total chars.
    function totalChars() {
      var n = 0;
      files.forEach(function (f) { n += f.text.length; });
      return n;
    }
    // clampCursor: clamps the cursor.
    function clampCursor(f, line, col) {
      var lines = linesOf(f);
      var l = clamp(Math.round(num(line) || 0), 0,
        lines.length - 1);
      return { line: l, col: clamp(Math.round(num(col) || 0),
        0, lines[l].length) };
    }
    // offsetOf: returns the offset of.
    function offsetOf(f, pos) {
      var lines = linesOf(f), n = 0;
      for (var i = 0; i < pos.line; i++)
        n += lines[i].length + 1;
      return n + pos.col;
    }
    // posOf: returns the pos of.
    function posOf(f, offset) {
      var lines = linesOf(f), n = clamp(offset, 0,
        f.text.length);
      for (var i = 0; i < lines.length; i++) {
        if (n <= lines[i].length) return { line: i, col: n };
        n -= lines[i].length + 1;
      }
      return { line: lines.length - 1,
        col: lines[lines.length - 1].length };
    }
    // state: returns the current state.
    function state() {
      return { files: clone(files), activeId: activeId,
        settings: clone(settings), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      files = clone(s.files); activeId = s.activeId;
      settings = clone(s.settings); seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // validateFile: validates the file.
    function validateFile(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var path = clean(raw.path, MAX_PATH);
      if (!path) return { error: "bad-path" };
      if (raw.language !== undefined &&
          !inList(LANGUAGES, raw.language))
        return { error: "bad-language" };
      var text = raw.text === undefined ? "" :
        normaliseText(raw.text);
      if (typeof raw.text !== "undefined" &&
          typeof raw.text !== "string")
        return { error: "bad-text" };
      if (text.length > MAX_CHARS)
        return { error: "file-too-large" };
      if (text.split("\n").length > MAX_LINES)
        return { error: "too-many-lines" };
      var f = { id: clean(raw.id, MAX_ID) ||
          "file" + (++seq),
        path: path,
        language: raw.language || languageForPath(path),
        text: text, readOnly: !!raw.readOnly,
        dirty: !!raw.dirty,
        cursor: { line: 0, col: 0 },
        anchor: { line: 0, col: 0 },
        diagnostics: [], breakpoints: [],
        bookmarks: [] };
      if (raw.cursor) {
        f.cursor = clampCursor(f, raw.cursor.line,
          raw.cursor.col);
        f.anchor = raw.anchor ?
          clampCursor(f, raw.anchor.line, raw.anchor.col) :
          clone(f.cursor);
      }
      if (raw.diagnostics instanceof Array) {
        var d = validateDiagnostics(f, raw.diagnostics);
        if (d.error) return d;
        f.diagnostics = d.diagnostics;
      }
      ["breakpoints", "bookmarks"].forEach(function (key) {
        if (raw[key] instanceof Array) {
          var seen = {};
          raw[key].forEach(function (line) {
            var l = clamp(Math.round(num(line) || 0), 0,
              f.text.split("\n").length - 1);
            if (!seen[l]) { seen[l] = 1; f[key].push(l); }
          });
          f[key].sort(function (a, b) { return a - b; });
        }
      });
      return { file: f };
    }
    // validateDiagnostics: validates the diagnostics.
    function validateDiagnostics(f, list) {
      if (!(list instanceof Array))
        return { error: "bad-diagnostics" };
      if (list.length > MAX_DIAGNOSTICS)
        return { error: "too-many-diagnostics" };
      var out = [], lines = linesOf(f);
      for (var i = 0; i < list.length; i++) {
        var raw = list[i] || {};
        if (!inList(SEVERITIES, raw.severity || "error"))
          return { error: "bad-severity" };
        var message = clean(raw.message, 500);
        if (!message) return { error: "bad-message" };
        var line = clamp(Math.round(num(raw.line) || 0), 0,
          lines.length - 1);
        out.push({ line: line,
          col: clamp(Math.round(num(raw.col) || 0), 0,
            lines[line].length),
          severity: raw.severity || "error",
          message: message,
          source: clean(raw.source, 64) || "host",
          code: clean(raw.code, 64) || null });
      }
      out.sort(function (a, b) {
        return a.line - b.line || a.col - b.col ||
          (a.message < b.message ? -1 : 1);
      });
      return { diagnostics: out };
    }
    // fileView: returns the file view.
    function fileView(f, index) {
      var lines = linesOf(f);
      return { id: f.id, index: index, path: f.path,
        name: f.path.split("/").pop(),
        language: f.language, readOnly: f.readOnly,
        dirty: f.dirty, lines: lines.length,
        chars: f.text.length, cursor: clone(f.cursor),
        anchor: clone(f.anchor),
        diagnostics: f.diagnostics.length,
        errors: f.diagnostics.filter(function (d) {
          return d.severity === "error"; }).length,
        active: f.id === activeId };
    }
    // editable: returns the editable.
    function editable(id) {
      var f = id ? fileById(id) : activeFile();
      if (!f) return { error: "unknown-file" };
      if (f.readOnly) return { error: "read-only" };
      return { file: f };
    }
    // selectionRange: returns the selection range.
    function selectionRange(f) {
      var a = offsetOf(f, f.anchor), b = offsetOf(f, f.cursor);
      return a <= b ? { start: a, end: b } :
        { start: b, end: a };
    }
    // setText: sets the text.
    function setText(f, text, cursorOffset) {
      f.text = text; f.dirty = true;
      f.cursor = posOf(f, cursorOffset);
      f.anchor = clone(f.cursor);
      // Diagnostics/breakpoints past the new end clamp in.
      var last = linesOf(f).length - 1;
      f.diagnostics = f.diagnostics.filter(function (d) {
        return d.line <= last; });
      f.breakpoints = f.breakpoints.filter(function (l) {
        return l <= last; });
      f.bookmarks = f.bookmarks.filter(function (l) {
        return l <= last; });
    }

    var model = {
      // files: returns the files.
      files: function () { return files.map(fileView); },
      // file: returns the file.
      file: function (id) {
        var i = fileIndex(id);
        if (i < 0) return null;
        var view = fileView(files[i], i);
        view.text = files[i].text;
        view.diagnosticList = clone(files[i].diagnostics);
        view.breakpoints = files[i].breakpoints.slice(0);
        view.bookmarks = files[i].bookmarks.slice(0);
        return view;
      },
      // activeFile: returns the active file.
      activeFile: function () {
        var f = activeFile();
        return f ? fileView(f, fileIndex(f.id)) : null;
      },
      // openFile: opens the file.
      openFile: function (raw) {
        var v = validateFile(raw);
        if (v.error) return { ok: false, error: v.error };
        var existing = null;
        files.forEach(function (f) {
          if (f.path === v.file.path) existing = f; });
        if (existing) {
          activeId = existing.id; emit("file", existing.id);
          return { ok: true, alreadyOpen: true,
            file: fileView(existing, fileIndex(existing.id)) };
        }
        if (fileIndex(v.file.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (files.length >= MAX_FILES)
          return { ok: false, error: "files-full" };
        if (totalChars() + v.file.text.length >
            MAX_TOTAL_CHARS)
          return { ok: false, error: "workspace-full" };
        pushUndo(); files.push(v.file);
        activeId = v.file.id; emit("file", v.file.id);
        return { ok: true,
          file: fileView(v.file, files.length - 1) };
      },
      // closeFile: closes the file.
      closeFile: function (id, confirm) {
        var i = fileIndex(id);
        if (i < 0) return { ok: false, error: "unknown-file" };
        if (files[i].dirty && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo(); files.splice(i, 1);
        if (activeId === id)
          activeId = files.length ?
            files[Math.min(i, files.length - 1)].id : null;
        emit("file", id);
        return { ok: true, activeId: activeId };
      },
      // setActiveFile: sets the active file.
      setActiveFile: function (id) {
        if (!fileById(id))
          return { ok: false, error: "unknown-file" };
        activeId = id; emit("file", id);
        return { ok: true, file: model.activeFile() };
      },
      // moveFile: moves the file.
      moveFile: function (id, toIndex) {
        var i = fileIndex(id);
        if (i < 0) return { ok: false, error: "unknown-file" };
        if (num(toIndex) === null)
          return { ok: false, error: "bad-index" };
        pushUndo();
        var f = files.splice(i, 1)[0];
        var at = clamp(Math.round(toIndex), 0, files.length);
        files.splice(at, 0, f); emit("file", id);
        return { ok: true, index: at };
      },
      // setLanguage: sets the language.
      setLanguage: function (id, language) {
        var f = fileById(id);
        if (!f) return { ok: false, error: "unknown-file" };
        if (!inList(LANGUAGES, language))
          return { ok: false, error: "bad-language" };
        pushUndo(); f.language = language; emit("file", id);
        return { ok: true, language: language };
      },

      // ---- cursor / selection / edits ----
      setCursor: function (line, col, extend, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        f.cursor = clampCursor(f, line, col);
        if (!extend) f.anchor = clone(f.cursor);
        emit("cursor", f.id);
        return { ok: true, cursor: clone(f.cursor),
          selection: model.selectionText(f.id) };
      },
      // selectRange: selects the range.
      selectRange: function (startLine, startCol, endLine,
          endCol, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        f.anchor = clampCursor(f, startLine, startCol);
        f.cursor = clampCursor(f, endLine, endCol);
        emit("cursor", f.id);
        return { ok: true, cursor: clone(f.cursor),
          anchor: clone(f.anchor),
          selection: model.selectionText(f.id) };
      },
      // selectionText: returns the selection text.
      selectionText: function (id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return "";
        var r = selectionRange(f);
        return f.text.slice(r.start, r.end);
      },
      // insertText: inserts the text.
      insertText: function (text, id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        if (typeof text !== "string")
          return { ok: false, error: "bad-text" };
        var f = checked.file, r = selectionRange(f);
        var insert = normaliseText(text);
        var next = f.text.slice(0, r.start) + insert +
          f.text.slice(r.end);
        if (next.length > MAX_CHARS)
          return { ok: false, error: "file-too-large" };
        if (next.split("\n").length > MAX_LINES)
          return { ok: false, error: "too-many-lines" };
        pushUndo();
        setText(f, next, r.start + insert.length);
        emit("edit", f.id);
        return { ok: true, cursor: clone(f.cursor),
          chars: f.text.length };
      },
      // deleteSelection: deletes the selection.
      deleteSelection: function (id) {
        if (!model.selectionText(id))
          return { ok: false, error: "no-selection" };
        return model.insertText("", id);
      },
      // indentLines: returns the indent lines.
      indentLines: function (outdent, id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        var f = checked.file, lines = linesOf(f);
        var lo = Math.min(f.anchor.line, f.cursor.line);
        var hi = Math.max(f.anchor.line, f.cursor.line);
        var unit = settings.insertSpaces ?
          new Array(settings.tabSize + 1).join(" ") : "\t";
        pushUndo();
        for (var i = lo; i <= hi; i++) {
          if (outdent) {
            if (lines[i].indexOf("\t") === 0)
              lines[i] = lines[i].slice(1);
            else {
              var strip = 0;
              while (strip < settings.tabSize &&
                  lines[i].charAt(strip) === " ") strip++;
              lines[i] = lines[i].slice(strip);
            }
          } else if (lines[i].length) lines[i] = unit + lines[i];
        }
        var keepLine = f.cursor.line;
        setText(f, lines.join("\n"), 0);
        f.cursor = clampCursor(f, keepLine, 0);
        f.anchor = { line: lo, col: 0 };
        emit("edit", f.id);
        return { ok: true, lines: hi - lo + 1 };
      },
      // toggleComment: toggles the comment.
      toggleComment: function (id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        var f = checked.file, prefix = COMMENT[f.language];
        if (!prefix) return { ok: false, error: "no-comment" };
        var lines = linesOf(f);
        var lo = Math.min(f.anchor.line, f.cursor.line);
        var hi = Math.max(f.anchor.line, f.cursor.line);
        var allCommented = true, i;
        for (i = lo; i <= hi; i++) {
          var trimmed = lines[i].replace(/^\s+/, "");
          if (trimmed && trimmed.indexOf(prefix) !== 0)
            allCommented = false;
        }
        pushUndo();
        for (i = lo; i <= hi; i++) {
          if (!lines[i].replace(/\s/g, "")) continue;
          if (allCommented) {
            var at = lines[i].indexOf(prefix);
            lines[i] = lines[i].slice(0, at) +
              lines[i].slice(at + prefix.length)
                .replace(/^ /, "");
          } else {
            var indent = /^\s*/.exec(lines[i])[0];
            lines[i] = indent + prefix + " " +
              lines[i].slice(indent.length);
          }
        }
        var keepLine = f.cursor.line;
        setText(f, lines.join("\n"), 0);
        f.cursor = clampCursor(f, keepLine, 0);
        f.anchor = clone(f.cursor);
        emit("edit", f.id);
        return { ok: true, commented: !allCommented };
      },
      // duplicateLine: returns the duplicate line.
      duplicateLine: function (id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        var f = checked.file, lines = linesOf(f);
        if (lines.length >= MAX_LINES)
          return { ok: false, error: "too-many-lines" };
        pushUndo();
        lines.splice(f.cursor.line + 1, 0,
          lines[f.cursor.line]);
        var line = f.cursor.line + 1, col = f.cursor.col;
        setText(f, lines.join("\n"), 0);
        f.cursor = clampCursor(f, line, col);
        f.anchor = clone(f.cursor);
        emit("edit", f.id);
        return { ok: true, cursor: clone(f.cursor) };
      },
      // moveLine: moves the line.
      moveLine: function (delta, id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        if (delta !== -1 && delta !== 1)
          return { ok: false, error: "bad-delta" };
        var f = checked.file, lines = linesOf(f);
        var from = f.cursor.line, to = from + delta;
        if (to < 0 || to >= lines.length)
          return { ok: false, error: "at-boundary" };
        pushUndo();
        var moved = lines.splice(from, 1)[0];
        lines.splice(to, 0, moved);
        var col = f.cursor.col;
        setText(f, lines.join("\n"), 0);
        f.cursor = clampCursor(f, to, col);
        f.anchor = clone(f.cursor);
        emit("edit", f.id);
        return { ok: true, cursor: clone(f.cursor) };
      },

      // ---- find / replace (plain text, deterministic) ----
      findAll: function (query, opts, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        if (typeof query !== "string" || !query)
          return { ok: false, error: "bad-query" };
        opts = opts || {};
        var hay = opts.caseSensitive ? f.text :
          f.text.toLowerCase();
        var needle = opts.caseSensitive ? query :
          query.toLowerCase();
        var hits = [], at = 0;
        while (hits.length < 10000) {
          var found = hay.indexOf(needle, at);
          if (found < 0) break;
          var before = found ? hay.charAt(found - 1) : "";
          var after = hay.charAt(found + needle.length);
          if (!opts.wholeWord ||
              (!/[A-Za-z0-9_]/.test(before) &&
               !/[A-Za-z0-9_]/.test(after))) {
            var pos = posOf(f, found);
            hits.push({ offset: found, line: pos.line,
              col: pos.col, length: query.length });
          }
          at = found + Math.max(1, needle.length);
        }
        return { ok: true, hits: hits, count: hits.length };
      },
      // replaceAll: replaces the all.
      replaceAll: function (query, replacement, opts, id) {
        var checked = editable(id);
        if (checked.error)
          return { ok: false, error: checked.error };
        if (typeof replacement !== "string")
          return { ok: false, error: "bad-text" };
        var found = model.findAll(query, opts,
          checked.file.id);
        if (!found.ok) return found;
        if (!found.count) return { ok: true, replaced: 0 };
        var f = checked.file, out = "", last = 0;
        found.hits.forEach(function (hit) {
          out += f.text.slice(last, hit.offset) + replacement;
          last = hit.offset + hit.length;
        });
        out += f.text.slice(last);
        if (out.length > MAX_CHARS)
          return { ok: false, error: "file-too-large" };
        pushUndo();
        setText(f, out, found.hits[0].offset);
        emit("edit", f.id);
        return { ok: true, replaced: found.count };
      },

      // ---- diagnostics / outline / marks ----
      setDiagnostics: function (list, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        var v = validateDiagnostics(f, list);
        if (v.error) return { ok: false, error: v.error };
        f.diagnostics = v.diagnostics;
        emit("diagnostics", f.id);
        return { ok: true,
          counts: model.diagnosticCounts(f.id) };
      },
      // diagnostics: returns the diagnostics.
      diagnostics: function (id) {
        var f = id ? fileById(id) : activeFile();
        return f ? clone(f.diagnostics) : [];
      },
      // diagnosticCounts: returns the diagnostic counts.
      diagnosticCounts: function (id) {
        var counts = { error: 0, warning: 0, info: 0,
          hint: 0, total: 0 };
        model.diagnostics(id).forEach(function (d) {
          counts[d.severity]++; counts.total++;
        });
        return counts;
      },
      // nextDiagnostic: returns the next diagnostic.
      nextDiagnostic: function (severity, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        if (severity && !inList(SEVERITIES, severity))
          return { ok: false, error: "bad-severity" };
        var list = f.diagnostics.filter(function (d) {
          return !severity || d.severity === severity; });
        if (!list.length)
          return { ok: false, error: "no-diagnostics" };
        var next = list[0];
        for (var i = 0; i < list.length; i++) {
          if (list[i].line > f.cursor.line ||
              (list[i].line === f.cursor.line &&
               list[i].col > f.cursor.col)) {
            next = list[i]; break;
          }
        }
        model.setCursor(next.line, next.col, false, f.id);
        return { ok: true, diagnostic: clone(next) };
      },
      // outline: returns the outline.
      outline: function (id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return [];
        var out = [], lines = linesOf(f);
        var re = /^\s*(?:pub\s+)?(?:fn|function|class|struct|enum|trait|impl|def|interface)\s+([A-Za-z_][A-Za-z0-9_]*)/;
        lines.forEach(function (line, i) {
          var m = re.exec(line);
          if (m && out.length < 2000)
            out.push({ name: m[1], line: i,
              kind: line.replace(/^\s*(pub\s+)?/, "")
                .split(/\s/)[0] });
        });
        return out;
      },
      // toggleMark: toggles the mark.
      toggleMark: function (kind, line, id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        if (!inList(["breakpoints", "bookmarks"], kind))
          return { ok: false, error: "bad-kind" };
        var l = clamp(Math.round(num(line) === null ?
          f.cursor.line : line), 0, linesOf(f).length - 1);
        var at = f[kind].indexOf(l), on;
        if (at >= 0) { f[kind].splice(at, 1); on = false; }
        else {
          f[kind].push(l);
          f[kind].sort(function (a, b) { return a - b; });
          on = true;
        }
        emit("marks", f.id);
        return { ok: true, line: l, on: on,
          marks: f[kind].slice(0) };
      },

      // ---- settings / intents / stats ----
      settings: function () { return clone(settings); },
      // updateSettings: updates the settings.
      updateSettings: function (patch) {
        patch = patch || {};
        if (patch.theme !== undefined &&
            !clean(patch.theme, 64))
          return { ok: false, error: "bad-theme" };
        if (patch.tabSize !== undefined &&
            num(patch.tabSize) !== null)
          settings.tabSize = clamp(Math.round(patch.tabSize),
            1, 8);
        if (patch.fontSize !== undefined &&
            num(patch.fontSize) !== null)
          settings.fontSize = clamp(
            Math.round(patch.fontSize), 8, 32);
        ["insertSpaces", "wordWrap", "lineNumbers",
          "minimap"].forEach(function (key) {
          if (patch[key] !== undefined)
            settings[key] = !!patch[key];
        });
        if (patch.theme !== undefined)
          settings.theme = clean(patch.theme, 64);
        emit("settings", null);
        return { ok: true, settings: clone(settings) };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs, id) {
        var list = id ? [fileById(id)] :
          files.filter(function (f) { return f.dirty; });
        if (id && !list[0])
          return { ok: false, error: "unknown-file" };
        return { ok: true, intent: { type: "code-save",
          files: list.map(function (f) {
            return { id: f.id, path: f.path,
              chars: f.text.length }; }),
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs, id) {
        files.forEach(function (f) {
          if (!id || f.id === id) f.dirty = false; });
        dirty = files.some(function (f) { return f.dirty; });
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", id || null);
        return { ok: true, savedMs: savedMs, dirty: dirty };
      },
      // requestFormat: requests the format.
      requestFormat: function (id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        return { ok: true, intent: { type: "code-format",
          fileId: f.id, path: f.path, language: f.language,
          tabSize: settings.tabSize } };
      },
      // requestDefinition: requests the definition.
      requestDefinition: function (id) {
        var f = id ? fileById(id) : activeFile();
        if (!f) return { ok: false, error: "unknown-file" };
        var line = linesOf(f)[f.cursor.line];
        var word = "", i = f.cursor.col;
        while (i > 0 && /[A-Za-z0-9_]/.test(line.charAt(i - 1)))
          i--;
        var start = i;
        while (i < line.length &&
            /[A-Za-z0-9_]/.test(line.charAt(i))) i++;
        word = line.slice(start, i);
        if (!word) return { ok: false, error: "no-symbol" };
        return { ok: true, intent: {
          type: "code-goto-definition", fileId: f.id,
          path: f.path, symbol: word,
          line: f.cursor.line, col: start } };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var lines = 0, words = 0;
        files.forEach(function (f) {
          lines += linesOf(f).length;
          words += f.text.split(/\s+/).filter(function (w) {
            return !!w; }).length;
        });
        return { files: files.length, lines: lines,
          chars: totalChars(), words: words,
          dirtyFiles: files.filter(function (f) {
            return f.dirty; }).length,
          diagnostics: files.reduce(function (n, f) {
            return n + f.diagnostics.length; }, 0),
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
        return { ok: true, files: files.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, files: files.length };
      },
      // view: builds the read-only view of the current state.
      // UI: code editor surface descriptor/view.
      view: function () {
        return { files: model.files(),
          activeFile: model.activeFile(),
          settings: clone(settings), stats: model.stats(),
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
            !(snap.files instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [], next = [];
        if (snap.files.length > MAX_FILES)
          errors.push("files-full");
        snap.files.slice(0, MAX_FILES).forEach(
          function (raw, i) {
            var v = validateFile(raw);
            if (v.error) {
              errors.push(v.error + ":file:" + i); return;
            }
            if (next.some(function (f) {
                return f.id === v.file.id ||
                  f.path === v.file.path; }))
              errors.push("duplicate-id:file:" + i);
            else next.push(v.file);
          });
        var chars = next.reduce(function (n, f) {
          return n + f.text.length; }, 0);
        if (chars > MAX_TOTAL_CHARS)
          errors.push("workspace-full");
        if (errors.length) {
          applyState(prior);
          return { ok: false, errors: errors };
        }
        files = next;
        activeId = fileById(snap.activeId) ? snap.activeId :
          (files.length ? files[0].id : null);
        if (snap.settings) model.updateSettings(snap.settings);
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        dirty = files.some(function (f) { return f.dirty; });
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

    if (opts.settings) model.updateSettings(opts.settings);
    if (opts.files instanceof Array)
      opts.files.slice(0, MAX_FILES).forEach(function (raw) {
        var v = validateFile(raw);
        if (v.file && fileIndex(v.file.id) < 0)
          files.push(v.file);
      });
    activeId = files.length ? files[0].id : null;
    undoStack = []; redoStack = [];
    dirty = files.some(function (f) { return f.dirty; });
    return model;
  }

  return { createEditor: createEditor,
    languageForPath: languageForPath,
    LANGUAGES: LANGUAGES.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CodeEditorModel;
if (typeof globalThis !== "undefined")
  globalThis.CodeEditorModel = CodeEditorModel;
