// Markdown editor / preview model (tok-ui
// 0.99.65): pure JS, ES5, require()s nothing.
// NO rendering engine and no file I/O: capped
// documents, a deterministic block/inline parse
// for preview, outline, diagnostics and export.
// Raw HTML is never passed through -- it is
// escaped in HTML export and named in
// diagnostics -- and link/image URLs are limited
// to http/https/mailto/fragment/relative, so a
// javascript: or data: URL can never reach a
// preview host as a live link. Derived preview
// blocks never snapshot; document text does
// (it is the editor state being restored).
var MarkdownEditor = (function () {
  var MAX_DOCS = 16, MAX_TEXT = 262144;
  var MAX_LINES = 10000, MAX_BLOCKS = 4000;
  var MAX_LINKS = 512, MAX_UNDO = 100;
  var MAX_FRONTMATTER = 64;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var MODES = ["editor", "split", "preview"];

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // escHtml: returns the esc html.
  function escHtml(s) {
    return String(s).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  // slugify: returns the slugify.
  function slugify(text, seen) {
    var base = text.toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section";
    var slug = base, n = 2;
    while (seen[slug]) slug = base + "-" + (n++);
    seen[slug] = 1;
    return slug;
  }
  // safeUrl: returns the safe url.
  function safeUrl(url) {
    if (typeof url !== "string" || !url ||
        url.length > 2048 ||
        /[\s\u0000-\u001f\u007f"'<>]/.test(url))
      return false;
    if (url.charAt(0) === "#" ||
        url.charAt(0) === "/" ||
        url.indexOf("./") === 0 ||
        url.indexOf("../") === 0)
      return true;
    var m = /^([a-z][a-z0-9+.-]*):/i.exec(url);
    if (!m) return true; // relative path
    var scheme = m[1].toLowerCase();
    return scheme === "http" || scheme === "https" ||
      scheme === "mailto";
  }
  // Inline spans: code, image, link, bold, italic,
  // strike, plain text. Single left-to-right pass,
  // code spans win over everything inside them.
  function parseInline(text, line, links, diags) {
    var spans = [], rest = text;
    var re = new RegExp("(`[^`]+`|!\\[[^\\]]*\\]" +
      "\\([^)]*\\)|\\[[^\\]]*\\]\\([^)]*\\)|" +
      "\\*\\*[^*]+\\*\\*|__[^_]+__|\\*[^*]+\\*|" +
      "_[^_]+_|~~[^~]+~~)");
    while (rest) {
      var m = re.exec(rest);
      if (!m) {
        spans.push({ kind: "text", text: rest });
        break;
      }
      if (m.index > 0)
        spans.push({ kind: "text",
          text: rest.slice(0, m.index) });
      var tok = m[0];
      rest = rest.slice(m.index + tok.length);
      if (tok.charAt(0) === "`") {
        spans.push({ kind: "code",
          text: tok.slice(1, -1) });
      } else if (tok.indexOf("![") === 0 ||
          tok.charAt(0) === "[") {
        var image = tok.charAt(0) === "!";
        var close = tok.indexOf("](");
        var label = tok.slice(image ? 2 : 1, close);
        var url = tok.slice(close + 2, -1)
          .replace(/\s+"[^"]*"$/, "");
        var safe = safeUrl(url);
        if (!safe)
          diags.push({ code: "unsafe-url",
            line: line, detail: url.slice(0, 64) });
        if (!label)
          diags.push({ code: "empty-link-text",
            line: line, detail: null });
        if (links.length < MAX_LINKS)
          links.push({ kind: image ? "image" : "link",
            label: label, url: url, safe: safe,
            line: line });
        spans.push({ kind: image ? "image" : "link",
          text: label, url: safe ? url : null,
          safe: safe });
      } else if (tok.indexOf("**") === 0 ||
          tok.indexOf("__") === 0) {
        spans.push({ kind: "bold",
          text: tok.slice(2, -2) });
      } else if (tok.indexOf("~~") === 0) {
        spans.push({ kind: "strike",
          text: tok.slice(2, -2) });
      } else {
        spans.push({ kind: "italic",
          text: tok.slice(1, -1) });
      }
    }
    return spans;
  }
  // plainText: returns the plain text.
  function plainText(spans) {
    return spans.map(function (s) {
      return s.text;
    }).join("");
  }
  // spansHtml: returns the spans html.
  function spansHtml(spans) {
    return spans.map(function (s) {
      if (s.kind === "code")
        return "<code>" + escHtml(s.text) + "</code>";
      if (s.kind === "bold")
        return "<strong>" + escHtml(s.text) +
          "</strong>";
      if (s.kind === "italic")
        return "<em>" + escHtml(s.text) + "</em>";
      if (s.kind === "strike")
        return "<del>" + escHtml(s.text) + "</del>";
      if (s.kind === "link")
        return s.safe
          ? "<a href=\"" + escHtml(s.url) + "\">" +
            escHtml(s.text) + "</a>"
          : escHtml(s.text);
      if (s.kind === "image")
        return s.safe
          ? "<img alt=\"" + escHtml(s.text) +
            "\" src=\"" + escHtml(s.url) + "\">"
          : escHtml(s.text);
      return escHtml(s.text);
    }).join("");
  }

  // parseDocument: parses the document.
  function parseDocument(text) {
    var lines = text.split("\n");
    var blocks = [], outline = [], links = [];
    var diags = [], frontmatter = [];
    var seenSlugs = Object.create(null);
    var words = 0, tasks = { done: 0, total: 0 };
    var i = 0;
    if (lines[0] === "---") {
      var end = -1;
      for (var j = 1; j < lines.length && j < 200;
          j++)
        if (lines[j] === "---") { end = j; break; }
      if (end > 0) {
        for (var k = 1; k < end &&
            frontmatter.length < MAX_FRONTMATTER;
            k++) {
          var fm = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/
            .exec(lines[k]);
          if (fm)
            frontmatter.push({ key: fm[1],
              value: fm[2].slice(0, 256) });
          else if (lines[k])
            diags.push({ code: "bad-frontmatter",
              line: k + 1, detail: null });
        }
        i = end + 1;
      }
    }
    var prevHeading = 0;
    // addBlock: adds the block.
    function addBlock(block) {
      if (blocks.length < MAX_BLOCKS)
        blocks.push(block);
      else if (!addBlock.capped) {
        addBlock.capped = 1;
        diags.push({ code: "blocks-capped",
          line: block.line, detail: null });
      }
    }
    while (i < lines.length) {
      var line = lines[i], lineNo = i + 1;
      if (!line.replace(/\s/g, "")) { i++; continue; }
      var fence = /^```([A-Za-z0-9+-]*)\s*$/
        .exec(line);
      if (fence) {
        var body = [], closed = false;
        i++;
        while (i < lines.length) {
          if (/^```\s*$/.test(lines[i])) {
            closed = true; i++; break;
          }
          body.push(lines[i]); i++;
        }
        if (!closed)
          diags.push({ code: "unclosed-fence",
            line: lineNo, detail: null });
        addBlock({ kind: "code", line: lineNo,
          lang: fence[1] || null,
          text: body.join("\n") });
        continue;
      }
      var heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        var level = heading[1].length;
        var spans = parseInline(heading[2], lineNo,
          links, diags);
        var title = plainText(spans);
        var slug = slugify(title, seenSlugs);
        if (prevHeading && level > prevHeading + 1)
          diags.push({ code: "heading-skip",
            line: lineNo,
            detail: prevHeading + "->" + level });
        prevHeading = level;
        outline.push({ level: level, title: title,
          slug: slug, line: lineNo });
        addBlock({ kind: "heading", line: lineNo,
          level: level, slug: slug, spans: spans });
        words += title.split(/\s+/).filter(Boolean)
          .length;
        i++; continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        addBlock({ kind: "rule", line: lineNo });
        i++; continue;
      }
      if (/^\|.*\|\s*$/.test(line) && i + 1 <
          lines.length &&
          /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
        // splitRow: splits the row.
        var splitRow = function (row) {
          return row.replace(/^\||\|\s*$/g, "")
            .split("|").map(function (c) {
              return c.replace(/^\s+|\s+$/g, "");
            });
        };
        var header = splitRow(line);
        var rows = [];
        i += 2;
        while (i < lines.length &&
            /^\|.*\|\s*$/.test(lines[i]) &&
            rows.length < 512) {
          var cells = splitRow(lines[i]);
          if (cells.length !== header.length)
            diags.push({ code: "table-width",
              line: i + 1, detail: null });
          rows.push(cells.slice(0, header.length));
          i++;
        }
        addBlock({ kind: "table", line: lineNo,
          header: header, rows: rows });
        continue;
      }
      var item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
        .exec(line);
      if (item) {
        var ordered = /\d/.test(item[2]);
        var items = [];
        while (i < lines.length) {
          var it = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
            .exec(lines[i]);
          if (!it || /\d/.test(it[2]) !== ordered)
            break;
          var task = /^\[([ xX])\]\s+(.*)$/
            .exec(it[3]);
          var entry = { depth: Math.floor(
              it[1].length / 2),
            task: task ? task[1].toLowerCase() ===
              "x" : null,
            line: i + 1,
            spans: parseInline(task ? task[2] : it[3],
              i + 1, links, diags) };
          if (task) {
            tasks.total++;
            if (entry.task) tasks.done++;
          }
          words += plainText(entry.spans)
            .split(/\s+/).filter(Boolean).length;
          items.push(entry);
          i++;
          if (items.length >= 1024) break;
        }
        addBlock({ kind: "list", line: lineNo,
          ordered: ordered, items: items });
        continue;
      }
      if (/^>\s?/.test(line)) {
        var quoted = [];
        while (i < lines.length &&
            /^>\s?/.test(lines[i])) {
          quoted.push(lines[i].replace(/^>\s?/, ""));
          i++;
        }
        var qspans = parseInline(quoted.join(" "),
          lineNo, links, diags);
        addBlock({ kind: "quote", line: lineNo,
          spans: qspans });
        words += plainText(qspans).split(/\s+/)
          .filter(Boolean).length;
        continue;
      }
      if (/^\s*</.test(line))
        diags.push({ code: "raw-html", line: lineNo,
          detail: null });
      var para = [line];
      i++;
      while (i < lines.length && lines[i] &&
          !/^(#{1,6}\s|```|>\s?|\s*([-*+]|\d+[.)])\s)/
            .test(lines[i])) {
        para.push(lines[i]); i++;
      }
      var pspans = parseInline(para.join(" "),
        lineNo, links, diags);
      addBlock({ kind: "paragraph", line: lineNo,
        spans: pspans });
      words += plainText(pspans).split(/\s+/)
        .filter(Boolean).length;
    }
    return { blocks: blocks, outline: outline,
      links: links, diagnostics: diags,
      frontmatter: frontmatter, words: words,
      tasks: tasks, lines: lines.length,
      readingMinutes: Math.ceil(words / 200) };
  }
  // blocksHtml: returns the blocks html.
  function blocksHtml(parsed) {
    return parsed.blocks.map(function (b) {
      if (b.kind === "heading")
        return "<h" + b.level + " id=\"" + b.slug +
          "\">" + spansHtml(b.spans) + "</h" +
          b.level + ">";
      if (b.kind === "paragraph")
        return "<p>" + spansHtml(b.spans) + "</p>";
      if (b.kind === "code")
        return "<pre><code>" + escHtml(b.text) +
          "</code></pre>";
      if (b.kind === "quote")
        return "<blockquote>" + spansHtml(b.spans) +
          "</blockquote>";
      if (b.kind === "rule") return "<hr>";
      if (b.kind === "list") {
        var tag = b.ordered ? "ol" : "ul";
        return "<" + tag + ">" + b.items.map(
          function (it) {
            return "<li>" + (it.task === null ? "" :
              "<input type=\"checkbox\" disabled" +
              (it.task ? " checked" : "") + "> ") +
              spansHtml(it.spans) + "</li>";
          }).join("") + "</" + tag + ">";
      }
      if (b.kind === "table")
        return "<table><thead><tr>" + b.header.map(
          function (h) {
            return "<th>" + escHtml(h) + "</th>";
          }).join("") + "</tr></thead><tbody>" +
          b.rows.map(function (r) {
            return "<tr>" + r.map(function (c) {
              return "<td>" + escHtml(c) + "</td>";
            }).join("") + "</tr>";
          }).join("") + "</tbody></table>";
      return "";
    }).join("\n");
  }

  // createMarkdownEditor: creates the markdown editor model with
  // validated state and intents.
  function createMarkdownEditor(opts) {
    opts = isObj(opts) ? opts : {};
    var docs = [], docById = Object.create(null);
    var activeId = null;
    var stats = { edits: 0, previews: 0,
      exports: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "md-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // checkText: checks the text.
    function checkText(text) {
      if (typeof text !== "string") return "bad-text";
      if (text.length > MAX_TEXT) return "text-full";
      if (text.split("\n").length > MAX_LINES)
        return "lines-full";
      return null;
    }
    // openDocument: opens the document.
    function openDocument(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || ""))
        return invalid("bad-document", raw.id,
          raw.nowMs);
      var text = raw.text === undefined ? "" : raw.text;
      var bad = checkText(text);
      if (bad) return invalid(bad, raw.id, raw.nowMs);
      if (!docById[raw.id] && docs.length >= MAX_DOCS)
        return invalid("documents-full", raw.id,
          raw.nowMs);
      var mode = MODES.indexOf(raw.mode) >= 0
        ? raw.mode : "split";
      var doc = { id: raw.id,
        title: cleanText(raw.title, 80) || raw.id,
        text: text, savedText: text, mode: mode,
        cursor: clamp(Math.floor(num(raw.cursor) || 0),
          0, text.length),
        undo: [], redo: [] };
      if (docById[doc.id])
        docs[docs.indexOf(docById[doc.id])] = doc;
      else docs.push(doc);
      docById[doc.id] = doc;
      if (raw.active !== false) activeId = doc.id;
      var parsed = parseDocument(text);
      return { ok: true, documentId: doc.id,
        blocks: parsed.blocks.length,
        outline: parsed.outline,
        diagnostics: parsed.diagnostics,
        intents: [{ type: "md-document",
          documentId: doc.id, action: "open",
          mode: mode, dirty: false,
          blocks: parsed.blocks.length,
          atMs: num(raw.nowMs) }] };
    }
    // getDoc: returns the doc.
    function getDoc(raw) {
      return docById[raw.documentId || activeId] ||
        null;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo(doc) {
      doc.undo.push(doc.text);
      if (doc.undo.length > MAX_UNDO)
        doc.undo.shift();
      doc.redo = [];
    }
    // editResult: returns the edit result.
    function editResult(doc, action, nowMs) {
      stats.edits++;
      var parsed = parseDocument(doc.text);
      return { ok: true, documentId: doc.id,
        action: action, text: doc.text,
        dirty: doc.text !== doc.savedText,
        cursor: doc.cursor,
        blocks: parsed.blocks.length,
        diagnostics: parsed.diagnostics,
        intents: [{ type: "md-edit",
          documentId: doc.id, action: action,
          dirty: doc.text !== doc.savedText,
          length: doc.text.length,
          blocks: parsed.blocks.length,
          atMs: num(nowMs) }] };
    }
    // Actions: set, insert, replace, toggle-task,
    // wrap (bold/italic/code/strike), link, undo,
    // redo, save (marks saved; host writes file).
    function edit(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      var action = raw.action;
      if (action === "undo" || action === "redo") {
        var from = action === "undo" ? doc.undo
          : doc.redo;
        var to = action === "undo" ? doc.redo
          : doc.undo;
        if (!from.length)
          return invalid("nothing-to-" + action,
            doc.id, raw.nowMs);
        to.push(doc.text);
        doc.text = from.pop();
        doc.cursor = clamp(doc.cursor, 0,
          doc.text.length);
        return editResult(doc, action, raw.nowMs);
      }
      if (action === "save") {
        doc.savedText = doc.text;
        return editResult(doc, "save", raw.nowMs);
      }
      var next = null, cursor = doc.cursor;
      if (action === "set") {
        next = raw.text;
        cursor = clamp(Math.floor(
          num(raw.cursor) || 0), 0,
          typeof next === "string" ? next.length : 0);
      } else if (action === "insert" ||
          action === "replace") {
        var start = Math.floor(num(raw.start));
        var end = action === "insert" ? start
          : Math.floor(num(raw.end));
        if (num(raw.start) === null || start < 0 ||
            end < start || end > doc.text.length ||
            typeof raw.text !== "string")
          return invalid("bad-range", doc.id,
            raw.nowMs);
        next = doc.text.slice(0, start) + raw.text +
          doc.text.slice(end);
        cursor = start + raw.text.length;
      } else if (action === "toggle-task") {
        var lineNo = Math.floor(num(raw.line) || 0);
        var lines = doc.text.split("\n");
        if (lineNo < 1 || lineNo > lines.length ||
            !/^(\s*[-*+]\s+)\[([ xX])\]/
              .test(lines[lineNo - 1]))
          return invalid("not-a-task", doc.id,
            raw.nowMs);
        lines[lineNo - 1] = lines[lineNo - 1]
          .replace(/^(\s*[-*+]\s+)\[([ xX])\]/,
            function (m, pre, mark) {
              return pre + "[" +
                (mark === " " ? "x" : " ") + "]";
            });
        next = lines.join("\n");
      } else if (action === "wrap" ||
          action === "link") {
        var s = Math.floor(num(raw.start));
        var e = Math.floor(num(raw.end));
        if (num(raw.start) === null || s < 0 ||
            e <= s || e > doc.text.length)
          return invalid("bad-range", doc.id,
            raw.nowMs);
        var sel = doc.text.slice(s, e);
        var wrapped;
        if (action === "link") {
          if (!safeUrl(raw.url))
            return invalid("unsafe-url", raw.url,
              raw.nowMs);
          wrapped = "[" + sel + "](" + raw.url + ")";
        } else {
          var marks = { bold: "**", italic: "*",
            code: "`", strike: "~~" };
          if (!marks[raw.mark])
            return invalid("bad-mark", raw.mark,
              raw.nowMs);
          wrapped = marks[raw.mark] + sel +
            marks[raw.mark];
        }
        next = doc.text.slice(0, s) + wrapped +
          doc.text.slice(e);
        cursor = s + wrapped.length;
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      var badText = checkText(next);
      if (badText)
        return invalid(badText, doc.id, raw.nowMs);
      pushUndo(doc);
      doc.text = next;
      doc.cursor = clamp(cursor, 0, next.length);
      return editResult(doc, action, raw.nowMs);
    }
    // preview: previews.
    function preview(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      if (raw.mode !== undefined) {
        if (MODES.indexOf(raw.mode) < 0)
          return invalid("bad-mode", raw.mode,
            raw.nowMs);
        doc.mode = raw.mode;
      }
      var parsed = parseDocument(doc.text);
      stats.previews++;
      // Scroll sync: caller ratio -> nearest block
      // at or before that fraction of source lines.
      var ratio = clamp(num(raw.scrollRatio) || 0,
        0, 1);
      var targetLine = 1 + Math.floor(ratio *
        Math.max(0, parsed.lines - 1));
      var syncBlock = 0;
      parsed.blocks.forEach(function (b, idx) {
        if (b.line <= targetLine) syncBlock = idx;
      });
      return { ok: true, documentId: doc.id,
        mode: doc.mode, blocks: parsed.blocks,
        outline: parsed.outline,
        links: parsed.links,
        diagnostics: parsed.diagnostics,
        frontmatter: parsed.frontmatter,
        words: parsed.words, tasks: parsed.tasks,
        readingMinutes: parsed.readingMinutes,
        syncBlock: syncBlock,
        intents: [{ type: "md-preview",
          documentId: doc.id, mode: doc.mode,
          blocks: parsed.blocks.length,
          diagnostics: parsed.diagnostics.length,
          syncBlock: syncBlock,
          atMs: num(raw.nowMs) }] };
    }
    // exportDocument: exports the document.
    function exportDocument(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      var format = raw.format || "html";
      if (["html", "text", "toc"]
          .indexOf(format) < 0)
        return invalid("bad-format", format,
          raw.nowMs);
      var parsed = parseDocument(doc.text);
      var text;
      if (format === "html")
        text = blocksHtml(parsed);
      else if (format === "toc")
        text = parsed.outline.map(function (o) {
          return new Array(o.level).join("  ") +
            "- [" + o.title + "](#" + o.slug + ")";
        }).join("\n");
      else
        text = parsed.blocks.map(function (b) {
          if (b.spans) return plainText(b.spans);
          if (b.kind === "code") return b.text;
          if (b.kind === "list")
            return b.items.map(function (it) {
              return "- " + plainText(it.spans);
            }).join("\n");
          if (b.kind === "table")
            return [b.header.join(" | ")].concat(
              b.rows.map(function (r) {
                return r.join(" | ");
              })).join("\n");
          return "";
        }).filter(Boolean).join("\n\n");
      stats.exports++;
      return { ok: true, documentId: doc.id,
        format: format, text: text,
        intents: [{ type: "md-export",
          documentId: doc.id, format: format,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // navigate: navigates to a location.
    function navigate(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      var parsed = parseDocument(doc.text);
      var entry = parsed.outline.filter(
        function (o) { return o.slug === raw.slug; }
      )[0];
      if (!entry)
        return invalid("unknown-heading", raw.slug,
          raw.nowMs);
      var lines = doc.text.split("\n");
      var offset = 0;
      for (var i = 0; i < entry.line - 1; i++)
        offset += lines[i].length + 1;
      doc.cursor = offset;
      return { ok: true, documentId: doc.id,
        slug: entry.slug, line: entry.line,
        cursor: doc.cursor,
        intents: [{ type: "md-navigate",
          documentId: doc.id, slug: entry.slug,
          line: entry.line, atMs: num(raw.nowMs) }] };
    }
    // closeDocument: closes the document.
    function closeDocument(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      if (doc.text !== doc.savedText && !raw.force)
        return invalid("unsaved-changes", doc.id,
          raw.nowMs);
      docs.splice(docs.indexOf(doc), 1);
      delete docById[doc.id];
      if (activeId === doc.id)
        activeId = docs.length ? docs[0].id : null;
      return { ok: true, documentId: doc.id,
        intents: [{ type: "md-document",
          documentId: doc.id, action: "close",
          mode: doc.mode,
          dirty: doc.text !== doc.savedText,
          blocks: 0, atMs: num(raw.nowMs) }] };
    }
    (Array.isArray(opts.documents)
      ? opts.documents : []).forEach(openDocument);
    return {
      openDocument: openDocument,
      edit: edit,
      preview: preview,
      exportDocument: exportDocument,
      closeDocument: closeDocument,
      navigate: navigate,
      // view: builds the read-only view of the current state.
      // UI: markdown editor surface descriptor/view.
      view: function () {
        return { documents: docs.map(function (d) {
            var p = parseDocument(d.text);
            return { id: d.id, title: d.title,
              mode: d.mode, cursor: d.cursor,
              dirty: d.text !== d.savedText,
              length: d.text.length,
              blocks: p.blocks.length,
              words: p.words, tasks: p.tasks,
              diagnostics: p.diagnostics.length,
              canUndo: d.undo.length > 0,
              canRedo: d.redo.length > 0 };
          }),
          activeDocumentId: activeId,
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: markdown editor surface descriptor/view.
      descriptor: function () {
        var kids = docs.map(function (d) {
          return { kind: "button",
            id: "md:" + d.id,
            label: d.title +
              (d.text !== d.savedText ? " *" : ""),
            icon: "file", ghost: d.id !== activeId };
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No documents" });
        return { kind: "panel",
          id: "markdown-editor",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          documents: docs.map(function (d) {
            return { id: d.id, title: d.title,
              text: d.text, mode: d.mode,
              cursor: d.cursor };
          }),
          activeDocumentId: activeId,
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.documents))
          return { ok: false, error: "bad-snapshot" };
        docs = []; docById = Object.create(null);
        activeId = null;
        snap.documents.slice(0, MAX_DOCS)
          .forEach(function (d) {
            if (isObj(d)) openDocument(d);
          });
        if (docById[snap.activeDocumentId])
          activeId = snap.activeDocumentId;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, documents: docs.length };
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
  return { createMarkdownEditor:
    createMarkdownEditor };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MarkdownEditor;
if (typeof globalThis !== "undefined")
  globalThis.MarkdownEditor = MarkdownEditor;
