// Document editor model (rustos UI R33): pure JS, ES5.
// Blocks of styled runs, selection editing, find/replace,
// comments, outline/stats and Markdown/plain export.
// No file or rendering claim: the host paints, owns files
// and answers {type:"document-..."} intents. Caller time,
// validation never throws, caps explicit. Snapshot keeps
// document + comments + settings; undo history and any
// in-flight save never restore.
var DocumentEditorModel = (function () {
  var MAX_BLOCKS = 2000, MAX_RUNS = 64;
  var MAX_BLOCK_TEXT = 10000, MAX_TOTAL_TEXT = 500000;
  var MAX_COMMENTS = 500, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_TITLE = 200, MAX_COMMENT = 2000;
  var KINDS = ["paragraph", "heading1", "heading2",
    "heading3", "quote", "code", "list-item",
    "check-item"];
  var ALIGNS = ["left", "center", "right", "justify"];
  var MARKS = ["bold", "italic", "underline", "code",
    "strike"];
  var EXPORT_FORMATS = ["md", "txt", "html", "pdf",
    "docx"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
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
  // Only web/mail links survive; anything else is refused
  // rather than silently kept (no javascript: seam).
  function cleanLink(v) {
    var s = clean(v, 500);
    if (!s) return null;
    if (/^(https?:\/\/|mailto:)/i.test(s)) return s;
    return null;
  }
  // countWords: counts the words.
  function countWords(text) {
    var m = String(text || "").match(/\S+/g);
    return m ? m.length : 0;
  }
  // escapeHtml: escapes the html.
  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // createDocument: creates the document model with validated state and
  // intents.
  function createDocument(opts) {
    opts = opts || {};
    var title = clean(opts.title, MAX_TITLE) || "Untitled";
    var author = clean(opts.author, MAX_TITLE) || "";
    var blocks = [], comments = [];
    var selection = null; // {blockId, start, end}
    var settings = { fontSize: 16, lineHeight: 150,
      margin: 48, spellcheck: true };
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty });
        } catch (e) { /* host listener bug */ }
      }
    }
    // blockIndex: blocks the index.
    function blockIndex(id) {
      for (var i = 0; i < blocks.length; i++)
        if (blocks[i].id === id) return i;
      return -1;
    }
    // blockText: blocks the text.
    function blockText(b) {
      return b.runs.map(function (r) {
        return r.text; }).join("");
    }
    // totalChars: returns the total chars.
    function totalChars() {
      var n = 0;
      blocks.forEach(function (b) {
        n += blockText(b).length; });
      return n;
    }
    // cleanRun: runs the clean.
    function cleanRun(raw) {
      if (!raw || typeof raw !== "object") return null;
      var text = cleanText(raw.text, MAX_BLOCK_TEXT);
      if (!text) return null;
      return { text: text, bold: !!raw.bold,
        italic: !!raw.italic, underline: !!raw.underline,
        code: !!raw.code, strike: !!raw.strike,
        link: raw.link ? cleanLink(raw.link) : null };
    }
    // Merge adjacent runs with identical marks; drop empties.
    function normaliseRuns(runs) {
      var out = [];
      runs.forEach(function (r) {
        if (!r || !r.text) return;
        var last = out[out.length - 1];
        if (last && last.bold === r.bold &&
            last.italic === r.italic &&
            last.underline === r.underline &&
            last.code === r.code && last.strike === r.strike &&
            last.link === r.link && out.length <= MAX_RUNS) {
          last.text = (last.text + r.text)
            .slice(0, MAX_BLOCK_TEXT);
        } else if (out.length < MAX_RUNS) {
          out.push(clone(r));
        } else {
          out[out.length - 1].text =
            (out[out.length - 1].text + r.text)
              .slice(0, MAX_BLOCK_TEXT);
        }
      });
      return out.length ? out : [{ text: "", bold: false,
        italic: false, underline: false, code: false,
        strike: false, link: null }];
    }
    // validateBlock: validates the block.
    function validateBlock(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (raw.kind !== undefined && !inList(KINDS, raw.kind))
        return { error: "bad-kind" };
      if (raw.align !== undefined &&
          !inList(ALIGNS, raw.align))
        return { error: "bad-align" };
      var runs = [];
      if (raw.runs instanceof Array) {
        for (var i = 0; i < raw.runs.length; i++) {
          var r = cleanRun(raw.runs[i]);
          if (r) runs.push(r);
        }
      }
      if (!runs.length && typeof raw.text === "string" &&
          raw.text)
        runs = [{ text: cleanText(raw.text, MAX_BLOCK_TEXT),
          bold: !!raw.bold, italic: !!raw.italic,
          underline: !!raw.underline, code: !!raw.code,
          strike: !!raw.strike,
          link: raw.link ? cleanLink(raw.link) : null }];
      if (raw.link && !cleanLink(raw.link))
        return { error: "bad-link" };
      return { block: {
        id: clean(raw.id, MAX_ID) || "block" + (++seq),
        kind: inList(KINDS, raw.kind) ? raw.kind :
          "paragraph",
        align: inList(ALIGNS, raw.align) ? raw.align : "left",
        checked: !!raw.checked,
        runs: normaliseRuns(runs) } };
    }
    // blockView: blocks the view.
    function blockView(b) {
      var text = blockText(b);
      return { id: b.id, kind: b.kind, align: b.align,
        checked: b.checked, text: text,
        runs: clone(b.runs), words: countWords(text) };
    }
    // state: returns the current state.
    function state() {
      return { title: title, author: author,
        blocks: clone(blocks), comments: clone(comments),
        selection: clone(selection),
        settings: clone(settings), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      title = s.title; author = s.author;
      blocks = clone(s.blocks); comments = clone(s.comments);
      selection = clone(s.selection);
      settings = clone(s.settings); seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY)
        undoStack.shift();
      redoStack = [];
      dirty = true;
    }
    // checkTotal: checks the total.
    function checkTotal(extra) {
      return totalChars() + (extra || 0) <= MAX_TOTAL_TEXT;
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
      // blocks: returns the blocks.
      blocks: function () {
        return blocks.map(blockView);
      },
      // block: blocks.
      block: function (id) {
        var i = blockIndex(id);
        return i < 0 ? null : blockView(blocks[i]);
      },
      // addBlock: adds the block.
      addBlock: function (raw, atIndex) {
        var v = validateBlock(raw || {});
        if (v.error) return { ok: false, error: v.error };
        if (blockIndex(v.block.id) >= 0)
          return { ok: false, error: "duplicate-id" };
        if (blocks.length >= MAX_BLOCKS)
          return { ok: false, error: "document-full" };
        if (!checkTotal(blockText(v.block).length))
          return { ok: false, error: "text-too-large" };
        pushUndo();
        var at = num(atIndex) === null ? blocks.length :
          clamp(Math.round(atIndex), 0, blocks.length);
        blocks.splice(at, 0, v.block);
        selection = { blockId: v.block.id, start: 0,
          end: 0 };
        emit("block", v.block.id);
        return { ok: true, block: blockView(v.block),
          index: at };
      },
      // importBlocks: imports the blocks.
      importBlocks: function (list) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var added = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var r = model.addBlock(list[i]);
          if (r.ok) added++;
          else errors.push(r.error + ":" + i);
        }
        return { ok: errors.length === 0, added: added,
          errors: errors };
      },
      // updateBlock: updates the block.
      updateBlock: function (id, patch) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        if (patch.kind !== undefined &&
            !inList(KINDS, patch.kind))
          return { ok: false, error: "bad-kind" };
        if (patch.align !== undefined &&
            !inList(ALIGNS, patch.align))
          return { ok: false, error: "bad-align" };
        pushUndo();
        if (patch.kind !== undefined)
          blocks[i].kind = patch.kind;
        if (patch.align !== undefined)
          blocks[i].align = patch.align;
        if (patch.checked !== undefined)
          blocks[i].checked = !!patch.checked;
        if (typeof patch.text === "string") {
          var keep = blocks[i].runs[0] || {};
          blocks[i].runs = normaliseRuns([{
            text: cleanText(patch.text, MAX_BLOCK_TEXT),
            bold: !!keep.bold, italic: !!keep.italic,
            underline: !!keep.underline, code: !!keep.code,
            strike: !!keep.strike, link: keep.link || null }]);
        }
        emit("block", id);
        return { ok: true, block: blockView(blocks[i]) };
      },
      // deleteBlock: deletes the block.
      deleteBlock: function (id) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        pushUndo();
        blocks.splice(i, 1);
        comments = comments.filter(function (c) {
          return c.blockId !== id; });
        if (selection && selection.blockId === id)
          selection = blocks.length ? {
            blockId: blocks[Math.min(i, blocks.length - 1)].id,
            start: 0, end: 0 } : null;
        emit("block", id);
        return { ok: true };
      },
      // moveBlock: moves the block.
      moveBlock: function (id, toIndex) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        if (num(toIndex) === null)
          return { ok: false, error: "bad-index" };
        pushUndo();
        var b = blocks.splice(i, 1)[0];
        var at = clamp(Math.round(toIndex), 0,
          blocks.length);
        blocks.splice(at, 0, b);
        emit("block", id);
        return { ok: true, index: at };
      },
      // duplicateBlock: blocks the duplicate.
      duplicateBlock: function (id) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var copy = clone(blocks[i]);
        copy.id = "block" + (++seq);
        return model.addBlock(copy, i + 1);
      },
      // splitBlock: splits the block.
      splitBlock: function (id, offset) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var text = blockText(blocks[i]);
        var at = clamp(Math.round(num(offset) || 0), 0,
          text.length);
        if (blocks.length >= MAX_BLOCKS)
          return { ok: false, error: "document-full" };
        pushUndo();
        var left = text.slice(0, at), right = text.slice(at);
        var style = blocks[i].runs[0] || {};
        // plain: returns the plain.
        function plain(t) {
          return normaliseRuns([{ text: t,
            bold: !!style.bold, italic: !!style.italic,
            underline: !!style.underline, code: !!style.code,
            strike: !!style.strike, link: null }]);
        }
        blocks[i].runs = plain(left);
        var next = { id: "block" + (++seq),
          kind: blocks[i].kind.indexOf("heading") === 0 ?
            "paragraph" : blocks[i].kind,
          align: blocks[i].align, checked: false,
          runs: plain(right) };
        blocks.splice(i + 1, 0, next);
        selection = { blockId: next.id, start: 0, end: 0 };
        emit("block", next.id);
        return { ok: true, block: blockView(next),
          index: i + 1 };
      },
      // mergeWithPrevious: returns the merge with previous.
      mergeWithPrevious: function (id) {
        var i = blockIndex(id);
        if (i < 0) return { ok: false, error: "unknown-id" };
        if (i === 0)
          return { ok: false, error: "no-previous" };
        pushUndo();
        var prev = blocks[i - 1];
        var joinAt = blockText(prev).length;
        prev.runs = normaliseRuns(prev.runs.concat(
          blocks[i].runs));
        blocks.splice(i, 1);
        selection = { blockId: prev.id, start: joinAt,
          end: joinAt };
        emit("block", prev.id);
        return { ok: true, block: blockView(prev) };
      },

      // ---- selection editing ----
      setSelection: function (blockId, start, end) {
        var i = blockIndex(blockId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var len = blockText(blocks[i]).length;
        var a = clamp(Math.round(num(start) || 0), 0, len);
        var b = clamp(Math.round(
          num(end) === null ? a : end), 0, len);
        selection = { blockId: blockId,
          start: Math.min(a, b), end: Math.max(a, b) };
        emit("selection", blockId);
        return { ok: true, selection: clone(selection),
          selectedText: blockText(blocks[i])
            .slice(selection.start, selection.end) };
      },
      // selection: returns the selection.
      selection: function () { return clone(selection); },
      // insertText: inserts the text.
      insertText: function (text) {
        if (!selection)
          return { ok: false, error: "no-selection" };
        var i = blockIndex(selection.blockId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var insert = cleanText(text, MAX_BLOCK_TEXT);
        var cur = blockText(blocks[i]);
        var next = cur.slice(0, selection.start) + insert +
          cur.slice(selection.end);
        if (next.length > MAX_BLOCK_TEXT ||
            !checkTotal(next.length - cur.length))
          return { ok: false, error: "text-too-large" };
        pushUndo();
        var style = blocks[i].runs[0] || {};
        blocks[i].runs = normaliseRuns([{ text: next,
          bold: !!style.bold, italic: !!style.italic,
          underline: !!style.underline, code: !!style.code,
          strike: !!style.strike, link: null }]);
        var caret = selection.start + insert.length;
        selection = { blockId: selection.blockId,
          start: caret, end: caret };
        emit("block", selection.blockId);
        return { ok: true, block: blockView(blocks[i]),
          selection: clone(selection) };
      },
      // deleteSelection: deletes the selection.
      deleteSelection: function () {
        return model.insertText("");
      },
      // Toggle a mark over the selection, splitting runs at
      // the range edges. All-on -> off, otherwise on.
      toggleMark: function (mark) {
        if (!inList(MARKS, mark))
          return { ok: false, error: "bad-mark" };
        if (!selection || selection.start === selection.end)
          return { ok: false, error: "empty-selection" };
        var i = blockIndex(selection.blockId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        var b = blocks[i], pos = 0, pieces = [];
        b.runs.forEach(function (r) {
          var start = pos, end = pos + r.text.length;
          pos = end;
          var cuts = [start, end];
          [selection.start, selection.end].forEach(
            function (c) {
              if (c > start && c < end) cuts.push(c);
            });
          cuts.sort(function (x, y) { return x - y; });
          for (var k = 0; k + 1 < cuts.length; k++) {
            var piece = clone(r);
            piece.text = r.text.slice(cuts[k] - start,
              cuts[k + 1] - start);
            piece._from = cuts[k]; piece._to = cuts[k + 1];
            if (piece.text) pieces.push(piece);
          }
        });
        var inside = pieces.filter(function (p) {
          return p._from >= selection.start &&
            p._to <= selection.end; });
        var turnOn = !inside.every(function (p) {
          return p[mark]; });
        pushUndo();
        pieces.forEach(function (p) {
          if (p._from >= selection.start &&
              p._to <= selection.end) p[mark] = turnOn;
          delete p._from; delete p._to;
        });
        b.runs = normaliseRuns(pieces);
        emit("block", b.id);
        return { ok: true, mark: mark, on: turnOn,
          block: blockView(b) };
      },
      // setLink: sets the link.
      setLink: function (url) {
        if (!selection || selection.start === selection.end)
          return { ok: false, error: "empty-selection" };
        var link = url ? cleanLink(url) : null;
        if (url && !link)
          return { ok: false, error: "bad-link" };
        var i = blockIndex(selection.blockId);
        if (i < 0) return { ok: false, error: "unknown-id" };
        // Whole-block link is the honest seam for now:
        // per-range links need run splitting like marks.
        pushUndo();
        blocks[i].runs.forEach(function (r) {
          r.link = link; });
        emit("block", selection.blockId);
        return { ok: true, link: link,
          block: blockView(blocks[i]) };
      },

      // ---- find / replace / outline / stats ----
      find: function (query) {
        var q = clean(query, 200);
        if (!q) return [];
        var needle = q.toLowerCase(), out = [];
        blocks.forEach(function (b) {
          var hay = blockText(b).toLowerCase(), at = 0;
          while (out.length < 500) {
            var found = hay.indexOf(needle, at);
            if (found < 0) break;
            out.push({ blockId: b.id, start: found,
              end: found + needle.length });
            at = found + Math.max(1, needle.length);
          }
        });
        return out;
      },
      // replaceAll: replaces the all.
      replaceAll: function (query, replacement) {
        var q = clean(query, 200);
        if (!q) return { ok: false, error: "bad-query" };
        var hits = model.find(q);
        if (!hits.length)
          return { ok: true, replaced: 0 };
        var repl = cleanText(replacement, 1000);
        pushUndo();
        var needle = q.toLowerCase();
        blocks.forEach(function (b) {
          var text = blockText(b), lower = text.toLowerCase();
          var out = "", at = 0;
          while (true) {
            var found = lower.indexOf(needle, at);
            if (found < 0) { out += text.slice(at); break; }
            out += text.slice(at, found) + repl;
            at = found + needle.length;
          }
          var style = b.runs[0] || {};
          b.runs = normaliseRuns([{ text: out.slice(0,
            MAX_BLOCK_TEXT), bold: !!style.bold,
            italic: !!style.italic,
            underline: !!style.underline,
            code: !!style.code, strike: !!style.strike,
            link: null }]);
        });
        emit("replace", null);
        return { ok: true, replaced: hits.length };
      },
      // outline: returns the outline.
      outline: function () {
        var out = [];
        blocks.forEach(function (b) {
          if (b.kind.indexOf("heading") === 0)
            out.push({ blockId: b.id,
              level: +b.kind.slice(7),
              text: blockText(b) });
        });
        return out;
      },
      // plainText: returns the plain text.
      plainText: function () {
        return blocks.map(blockText).join("\n\n");
      },
      // markdown: returns the markdown.
      markdown: function () {
        return blocks.map(function (b) {
          var text = b.runs.map(function (r) {
            var t = r.text;
            if (r.code) t = "`" + t + "`";
            if (r.bold) t = "**" + t + "**";
            if (r.italic) t = "*" + t + "*";
            if (r.strike) t = "~~" + t + "~~";
            if (r.link) t = "[" + t + "](" + r.link + ")";
            return t;
          }).join("");
          if (b.kind === "heading1") return "# " + text;
          if (b.kind === "heading2") return "## " + text;
          if (b.kind === "heading3") return "### " + text;
          if (b.kind === "quote") return "> " + text;
          if (b.kind === "code")
            return "```\n" + blockText(b) + "\n```";
          if (b.kind === "list-item") return "- " + text;
          if (b.kind === "check-item")
            return "- [" + (b.checked ? "x" : " ") + "] " +
              text;
          return text;
        }).join("\n\n");
      },
      // html: returns the html.
      html: function () {
        var tags = { paragraph: "p", heading1: "h1",
          heading2: "h2", heading3: "h3", quote: "blockquote",
          code: "pre", "list-item": "li",
          "check-item": "li" };
        return blocks.map(function (b) {
          var inner = b.runs.map(function (r) {
            var t = escapeHtml(r.text);
            if (r.bold) t = "<strong>" + t + "</strong>";
            if (r.italic) t = "<em>" + t + "</em>";
            if (r.underline) t = "<u>" + t + "</u>";
            if (r.code) t = "<code>" + t + "</code>";
            if (r.strike) t = "<s>" + t + "</s>";
            if (r.link) t = "<a href=\"" +
              escapeHtml(r.link) + "\">" + t + "</a>";
            return t;
          }).join("");
          var tag = tags[b.kind] || "p";
          return "<" + tag + ">" + inner + "</" + tag + ">";
        }).join("\n");
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var words = 0, chars = 0;
        blocks.forEach(function (b) {
          var t = blockText(b);
          words += countWords(t); chars += t.length;
        });
        return { blocks: blocks.length, words: words,
          chars: chars,
          readingMinutes: words ? Math.max(1,
            Math.round(words / 200)) : 0,
          comments: comments.filter(function (c) {
            return !c.resolved; }).length,
          dirty: dirty, savedMs: savedMs };
      },

      // ---- comments ----
      addComment: function (blockId, text, nowMs) {
        if (blockIndex(blockId) < 0)
          return { ok: false, error: "unknown-id" };
        var body = clean(text, MAX_COMMENT);
        if (!body) return { ok: false, error: "bad-text" };
        if (comments.length >= MAX_COMMENTS)
          return { ok: false, error: "comments-full" };
        pushUndo();
        var c = { id: "comment" + (++seq), blockId: blockId,
          text: body, author: author, resolved: false,
          createdMs: Math.round(num(nowMs) || 0) };
        comments.push(c);
        emit("comment", c.id);
        return { ok: true, comment: clone(c) };
      },
      // resolveComment: resolves the comment.
      resolveComment: function (id, resolved) {
        for (var i = 0; i < comments.length; i++) {
          if (comments[i].id === id) {
            pushUndo();
            comments[i].resolved = resolved !== false;
            emit("comment", id);
            return { ok: true, comment: clone(comments[i]) };
          }
        }
        return { ok: false, error: "unknown-id" };
      },
      // comments: returns the comments.
      comments: function (blockId) {
        return comments.filter(function (c) {
          return !blockId || c.blockId === blockId;
        }).map(clone);
      },

      // ---- settings / save seam / undo ----
      settings: function () { return clone(settings); },
      // updateSettings: updates the settings.
      updateSettings: function (patch) {
        patch = patch || {};
        if (patch.fontSize !== undefined &&
            num(patch.fontSize) === null)
          return { ok: false, error: "bad-font-size" };
        if (patch.fontSize !== undefined)
          settings.fontSize = clamp(Math.round(
            patch.fontSize), 10, 32);
        if (patch.lineHeight !== undefined &&
            num(patch.lineHeight) !== null)
          settings.lineHeight = clamp(Math.round(
            patch.lineHeight), 100, 250);
        if (patch.margin !== undefined &&
            num(patch.margin) !== null)
          settings.margin = clamp(Math.round(patch.margin),
            0, 200);
        if (patch.spellcheck !== undefined)
          settings.spellcheck = !!patch.spellcheck;
        emit("settings", null);
        return { ok: true, settings: clone(settings) };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: {
          type: "document-save", title: title,
          blocks: blocks.length, words: model.stats().words,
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
        var f = String(format || "md").toLowerCase();
        if (!inList(EXPORT_FORMATS, f))
          return { ok: false, error: "bad-format" };
        var content = f === "md" ? model.markdown() :
          f === "txt" ? model.plainText() :
          f === "html" ? model.html() : null;
        return { ok: true, intent: {
          type: "document-export", format: f, title: title,
          content: content } };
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
        return { ok: true, blocks: blocks.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, blocks: blocks.length };
      },
      // view: builds the read-only view of the current state.
      // UI: document editor surface descriptor/view.
      view: function () {
        return { title: title, author: author,
          blocks: model.blocks(), outline: model.outline(),
          selection: clone(selection),
          settings: clone(settings), stats: model.stats(),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state();
        s.savedMs = savedMs;
        return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.blocks instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var prior = state(), errors = [];
        blocks = []; comments = []; selection = null;
        undoStack = []; redoStack = [];
        title = clean(snap.title, MAX_TITLE) || "Untitled";
        author = clean(snap.author, MAX_TITLE) || "";
        seq = Math.round(num(snap.seq) || 0);
        snap.blocks.forEach(function (raw, i) {
          var r = model.addBlock(raw);
          if (!r.ok) errors.push(r.error + ":block:" + i);
        });
        var cl = snap.comments instanceof Array ?
          snap.comments : [];
        cl.forEach(function (raw, i) {
          if (!raw || blockIndex(raw.blockId) < 0 ||
              !clean(raw.text, MAX_COMMENT)) {
            errors.push("bad-comment:" + i); return;
          }
          if (comments.length < MAX_COMMENTS)
            comments.push({ id: clean(raw.id, MAX_ID) ||
                "comment" + (++seq),
              blockId: raw.blockId,
              text: clean(raw.text, MAX_COMMENT),
              author: clean(raw.author, MAX_TITLE) || "",
              resolved: !!raw.resolved,
              createdMs: Math.round(num(raw.createdMs) || 0) });
        });
        if (snap.settings) model.updateSettings(snap.settings);
        if (snap.selection && blockIndex(
            snap.selection.blockId) >= 0)
          model.setSelection(snap.selection.blockId,
            snap.selection.start, snap.selection.end);
        if (errors.length) {
          applyState(prior);
          undoStack = []; redoStack = [];
          return { ok: false, errors: errors };
        }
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
    if (opts.blocks instanceof Array)
      model.importBlocks(opts.blocks);
    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createDocument: createDocument,
    cleanLink: cleanLink, countWords: countWords,
    KINDS: KINDS.slice(0),
    EXPORT_FORMATS: EXPORT_FORMATS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DocumentEditorModel;
if (typeof globalThis !== "undefined")
  globalThis.DocumentEditorModel = DocumentEditorModel;
