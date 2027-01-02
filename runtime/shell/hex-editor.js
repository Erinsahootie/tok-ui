// Hex editor model (tok-ui 0.99.69): pure JS,
// ES5, require()s nothing. Capped documents of
// bytes (array, hex string, or latin-1 text in),
// offset/hex/ASCII rows, overwrite/insert/delete/
// fill/xor edits with undo+redo (resize edits
// refused unless the document opted in), byte and
// text search, a data inspector (integers both
// endians, float32, entropy, CRC32/FNV-1a,
// printable strings), bookmarks, and hexdump /
// hex / C-array / base64 export. No file I/O:
// the host owns reading and writing; export is
// the save seam. Derived rows, search hits and
// inspector values never snapshot; bytes do
// (as hex), because they are the document.
var HexEditor = (function () {
  var MAX_DOCS = 8, MAX_BYTES = 65536;
  var MAX_UNDO = 64, MAX_BOOKMARKS = 64;
  var MAX_HITS = 512, MAX_ROWS = 256;
  var MAX_EXPORT = 262144;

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
  // hex2: returns the hex2.
  function hex2(b) {
    var s = b.toString(16);
    return s.length < 2 ? "0" + s : s;
  }
  // bytesToHex: returns the bytes to hex.
  function bytesToHex(bytes) {
    var out = [];
    for (var i = 0; i < bytes.length; i++)
      out.push(hex2(bytes[i]));
    return out.join("");
  }
  // Returns {bytes} or {error}. Accepts a byte
  // array, an even-length hex string (spaces and
  // 0x prefixes tolerated), or latin-1 text.
  function parseBytes(raw) {
    var i, b;
    if (Array.isArray(raw.bytes)) {
      if (raw.bytes.length > MAX_BYTES)
        return { error: "bytes-too-large" };
      var arr = [];
      for (i = 0; i < raw.bytes.length; i++) {
        b = raw.bytes[i];
        if (typeof b !== "number" ||
            Math.floor(b) !== b || b < 0 || b > 255)
          return { error: "bad-byte:" + i };
        arr.push(b);
      }
      return { bytes: arr };
    }
    if (typeof raw.hex === "string") {
      var h = raw.hex.replace(/0x/gi, "")
        .replace(/[\s,;:_-]/g, "");
      if (h.length % 2 !== 0)
        return { error: "odd-hex-length" };
      if (!/^[0-9a-fA-F]*$/.test(h))
        return { error: "bad-hex" };
      if (h.length / 2 > MAX_BYTES)
        return { error: "bytes-too-large" };
      var out = [];
      for (i = 0; i < h.length; i += 2)
        out.push(parseInt(h.slice(i, i + 2), 16));
      return { bytes: out };
    }
    if (typeof raw.text === "string") {
      if (raw.text.length > MAX_BYTES)
        return { error: "bytes-too-large" };
      var t = [];
      for (i = 0; i < raw.text.length; i++) {
        b = raw.text.charCodeAt(i);
        if (b > 255)
          return { error: "text-not-latin1:" + i };
        t.push(b);
      }
      return { bytes: t };
    }
    return { error: "bad-bytes" };
  }
  var CRC_TABLE = null;
  // crc32: returns the crc32.
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++)
          c = c & 1 ? 0xedb88320 ^ (c >>> 1)
            : c >>> 1;
        CRC_TABLE.push(c >>> 0);
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++)
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^
        (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  // fnv1a: returns the fnv1a.
  function fnv1a(bytes) {
    var h = 0x811c9dc5;
    for (var i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      // 32-bit multiply in ES5 arithmetic.
      var lo = (h & 0xffff) * 0x0193;
      var hi = ((h >>> 16) * 0x0193 +
        (h & 0xffff) * 0x0100) & 0xffff;
      h = ((hi << 16) + lo) >>> 0;
    }
    return h >>> 0;
  }
  // entropy: returns the entropy.
  function entropy(bytes) {
    if (!bytes.length) return 0;
    var counts = [], i;
    for (i = 0; i < 256; i++) counts.push(0);
    for (i = 0; i < bytes.length; i++)
      counts[bytes[i]]++;
    var e = 0;
    for (i = 0; i < 256; i++) {
      if (!counts[i]) continue;
      var p = counts[i] / bytes.length;
      e -= p * (Math.log(p) / Math.LN2);
    }
    return Math.round(e * 10000) / 10000;
  }
  // printable: returns the printable.
  function printable(b) {
    return b >= 32 && b < 127;
  }

  // createHexEditor: creates the hex editor model with validated state
  // and intents.
  function createHexEditor(opts) {
    opts = isObj(opts) ? opts : {};
    var docs = [], activeId = null;
    var stats = { opens: 0, edits: 0, searches: 0,
      inspects: 0, exports: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "hex-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findDoc: finds the doc.
    function findDoc(id) {
      var wanted = typeof id === "string" && id
        ? id : activeId;
      for (var i = 0; i < docs.length; i++)
        if (docs[i].id === wanted) return docs[i];
      return null;
    }
    // docSummary: returns the doc summary.
    function docSummary(d) {
      return { id: d.id, name: d.name,
        length: d.bytes.length, dirty: d.dirty,
        allowResize: d.allowResize,
        cursor: d.cursor,
        selection: clone(d.selection),
        bookmarks: clone(d.bookmarks),
        undoDepth: d.undo.length,
        redoDepth: d.redo.length,
        crc32: crc32(d.bytes).toString(16) };
    }
    // openDocument: opens the document.
    function openDocument(raw) {
      raw = isObj(raw) ? raw : {};
      var id = cleanText(raw.id, 64);
      if (!id) return invalid("bad-id", raw.id,
        raw.nowMs);
      var existing = findDoc(id);
      if (existing && existing.dirty &&
          !raw.discardDirty)
        return invalid("dirty-document", id,
          raw.nowMs);
      if (!existing && docs.length >= MAX_DOCS)
        return invalid("documents-full", id,
          raw.nowMs);
      var parsed = parseBytes(raw);
      if (parsed.error)
        return invalid(parsed.error, id, raw.nowMs);
      var perRow = [8, 16, 32].indexOf(
        raw.bytesPerRow) >= 0 ? raw.bytesPerRow : 16;
      var doc = { id: id,
        name: cleanText(raw.name, 128) || id,
        bytes: parsed.bytes, dirty: false,
        allowResize: !!raw.allowResize,
        bytesPerRow: perRow, cursor: 0,
        selection: null, bookmarks: [],
        undo: [], redo: [] };
      if (existing)
        docs[docs.indexOf(existing)] = doc;
      else docs.push(doc);
      activeId = id;
      stats.opens++;
      return { ok: true, document: docSummary(doc),
        intents: [{ type: "hex-open",
          documentId: id, length: doc.bytes.length,
          allowResize: doc.allowResize,
          atMs: num(raw.nowMs) }] };
    }
    // Derived rows: offset, hex cells, ASCII.
    function rows(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = findDoc(raw.documentId);
      if (!doc) return null;
      var perRow = [8, 16, 32].indexOf(
        raw.bytesPerRow) >= 0
        ? raw.bytesPerRow : doc.bytesPerRow;
      var start = clamp(Math.floor(
        num(raw.offset) || 0), 0,
        Math.max(0, doc.bytes.length - 1));
      start -= start % perRow;
      var count = clamp(Math.floor(
        num(raw.count) || 16), 1, MAX_ROWS);
      var out = [];
      for (var r = 0; r < count; r++) {
        var off = start + r * perRow;
        if (off >= doc.bytes.length && r > 0) break;
        var cells = [], ascii = "";
        for (var i = 0; i < perRow; i++) {
          var at = off + i;
          if (at < doc.bytes.length) {
            cells.push(hex2(doc.bytes[at]));
            ascii += printable(doc.bytes[at])
              ? String.fromCharCode(doc.bytes[at])
              : ".";
          } else {
            cells.push(null);
            ascii += " ";
          }
        }
        out.push({ offset: off, cells: cells,
          ascii: ascii });
        if (off + perRow >= doc.bytes.length) break;
      }
      return { documentId: doc.id, bytesPerRow: perRow,
        rows: out, totalRows: Math.ceil(
          doc.bytes.length / perRow) };
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo(doc) {
      doc.undo.push({ bytes: doc.bytes.slice(),
        cursor: doc.cursor });
      if (doc.undo.length > MAX_UNDO)
        doc.undo.shift();
      doc.redo = [];
    }
    // edit: returns the edit.
    function edit(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = findDoc(raw.documentId);
      if (!doc) return invalid("unknown-document",
        raw.documentId, raw.nowMs);
      var action = raw.action;
      if (action === "undo" || action === "redo") {
        var from = action === "undo"
          ? doc.undo : doc.redo;
        var to = action === "undo"
          ? doc.redo : doc.undo;
        if (!from.length)
          return invalid("nothing-to-" + action,
            doc.id, raw.nowMs);
        to.push({ bytes: doc.bytes.slice(),
          cursor: doc.cursor });
        var prev = from.pop();
        doc.bytes = prev.bytes;
        doc.cursor = clamp(prev.cursor, 0,
          Math.max(0, doc.bytes.length - 1));
        doc.dirty = true;
        stats.edits++;
        return { ok: true, action: action,
          document: docSummary(doc),
          intents: [{ type: "hex-edit",
            documentId: doc.id, action: action,
            offset: doc.cursor,
            length: doc.bytes.length,
            dirty: true, atMs: num(raw.nowMs) }] };
      }
      if (action === "bookmark") {
        var at = Math.floor(num(raw.offset) || 0);
        if (at < 0 || at >= doc.bytes.length)
          return invalid("offset-out-of-range",
            doc.id, raw.nowMs);
        var label = cleanText(raw.label, 64) ||
          ("offset-" + at);
        var kept = doc.bookmarks.filter(
          function (b) { return b.offset !== at; });
        if (kept.length >= MAX_BOOKMARKS)
          return invalid("bookmarks-full", doc.id,
            raw.nowMs);
        kept.push({ offset: at, label: label });
        kept.sort(function (a, b) {
          return a.offset - b.offset;
        });
        doc.bookmarks = kept;
        return { ok: true, action: action,
          bookmarks: clone(doc.bookmarks),
          intents: [{ type: "hex-edit",
            documentId: doc.id, action: action,
            offset: at, length: doc.bytes.length,
            dirty: doc.dirty,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "select") {
        var s = Math.floor(num(raw.offset) || 0);
        var e = Math.floor(num(raw.end) || s);
        if (s < 0 || e < s ||
            e > doc.bytes.length)
          return invalid("bad-selection", doc.id,
            raw.nowMs);
        doc.selection = { start: s, end: e };
        doc.cursor = s;
        return { ok: true, action: action,
          selection: clone(doc.selection),
          intents: [{ type: "hex-edit",
            documentId: doc.id, action: action,
            offset: s, length: e - s,
            dirty: doc.dirty,
            atMs: num(raw.nowMs) }] };
      }
      if (["overwrite", "insert", "delete",
          "fill", "xor"].indexOf(action) < 0)
        return invalid("bad-action", action,
          raw.nowMs);
      var offset = Math.floor(num(raw.offset) || 0);
      if (offset < 0 || offset > doc.bytes.length)
        return invalid("offset-out-of-range",
          doc.id, raw.nowMs);
      var payload = [];
      if (action === "overwrite" ||
          action === "insert") {
        var parsed = parseBytes(raw);
        if (parsed.error || !parsed.bytes.length)
          return invalid(parsed.error ||
            "empty-payload", doc.id, raw.nowMs);
        payload = parsed.bytes;
      }
      var length = Math.floor(num(raw.length) || 0);
      if (action === "delete" || action === "fill" ||
          action === "xor") {
        if (length <= 0 ||
            offset + length > doc.bytes.length)
          return invalid("bad-length", doc.id,
            raw.nowMs);
      }
      if ((action === "insert" ||
          action === "delete") && !doc.allowResize)
        return invalid("resize-refused", doc.id,
          raw.nowMs);
      if (action === "overwrite" &&
          offset + payload.length > doc.bytes.length)
        return invalid("overwrite-past-eof",
          doc.id, raw.nowMs);
      if (action === "insert" &&
          doc.bytes.length + payload.length >
            MAX_BYTES)
        return invalid("bytes-too-large", doc.id,
          raw.nowMs);
      var value = Math.floor(num(raw.value) || 0);
      if ((action === "fill" || action === "xor") &&
          (value < 0 || value > 255))
        return invalid("bad-value", doc.id,
          raw.nowMs);
      pushUndo(doc);
      var i;
      if (action === "overwrite")
        for (i = 0; i < payload.length; i++)
          doc.bytes[offset + i] = payload[i];
      else if (action === "insert")
        doc.bytes = doc.bytes.slice(0, offset)
          .concat(payload,
            doc.bytes.slice(offset));
      else if (action === "delete")
        doc.bytes = doc.bytes.slice(0, offset)
          .concat(doc.bytes.slice(offset + length));
      else if (action === "fill")
        for (i = 0; i < length; i++)
          doc.bytes[offset + i] = value;
      else
        for (i = 0; i < length; i++)
          doc.bytes[offset + i] ^= value;
      doc.cursor = clamp(offset, 0,
        Math.max(0, doc.bytes.length - 1));
      doc.dirty = true;
      stats.edits++;
      return { ok: true, action: action,
        document: docSummary(doc),
        intents: [{ type: "hex-edit",
          documentId: doc.id, action: action,
          offset: offset,
          length: doc.bytes.length, dirty: true,
          atMs: num(raw.nowMs) }] };
    }
    // search: searches entries by query text.
    function search(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = findDoc(raw.documentId);
      if (!doc) return invalid("unknown-document",
        raw.documentId, raw.nowMs);
      var parsed = parseBytes(raw);
      if (parsed.error || !parsed.bytes.length)
        return invalid(parsed.error ||
          "empty-pattern", doc.id, raw.nowMs);
      var pat = parsed.bytes;
      if (pat.length > 1024)
        return invalid("pattern-too-large", doc.id,
          raw.nowMs);
      var fold = !!raw.caseInsensitive;
      // eq: returns the eq.
      function eq(a, b) {
        if (a === b) return true;
        if (!fold) return false;
        var la = a >= 65 && a <= 90 ? a + 32 : a;
        var lb = b >= 65 && b <= 90 ? b + 32 : b;
        return la === lb;
      }
      var hits = [], truncated = false;
      for (var i = 0;
          i + pat.length <= doc.bytes.length; i++) {
        var ok = true;
        for (var j = 0; j < pat.length; j++)
          if (!eq(doc.bytes[i + j], pat[j])) {
            ok = false; break;
          }
        if (ok) {
          if (hits.length >= MAX_HITS) {
            truncated = true; break;
          }
          hits.push(i);
          if (!raw.overlapping)
            i += pat.length - 1;
        }
      }
      stats.searches++;
      return { ok: true, hits: hits,
        truncated: truncated,
        intents: [{ type: "hex-search",
          documentId: doc.id,
          patternLength: pat.length,
          hits: hits.length, truncated: truncated,
          atMs: num(raw.nowMs) }] };
    }
    // inspect: inspects.
    function inspect(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = findDoc(raw.documentId);
      if (!doc) return invalid("unknown-document",
        raw.documentId, raw.nowMs);
      var offset = clamp(Math.floor(
        num(raw.offset) || 0), 0,
        Math.max(0, doc.bytes.length - 1));
      var b = doc.bytes;
      // u: returns the u.
      function u(at, n, bigEndian) {
        if (at + n > b.length) return null;
        var v = 0;
        for (var i = 0; i < n; i++) {
          var idx = bigEndian ? at + i
            : at + n - 1 - i;
          v = v * 256 + b[idx];
        }
        return v;
      }
      // signed: returns the signed.
      function signed(v, bits) {
        if (v === null) return null;
        var sign = Math.pow(2, bits - 1);
        return v >= sign ? v - sign * 2 : v;
      }
      // f32: returns the f32.
      function f32(at, bigEndian) {
        var bits = u(at, 4, bigEndian);
        if (bits === null) return null;
        var sign = bits >= 2147483648 ? -1 : 1;
        var exp = Math.floor(bits / 8388608) % 256;
        var frac = bits % 8388608;
        if (exp === 255)
          return frac ? "nan" : (sign < 0
            ? "-inf" : "inf");
        if (exp === 0)
          return sign * (frac / 8388608) *
            Math.pow(2, -126);
        return sign * (1 + frac / 8388608) *
          Math.pow(2, exp - 127);
      }
      var minLen = clamp(Math.floor(
        num(raw.minString) || 4), 2, 64);
      var strings = [], run = [], runStart = 0;
      for (var i = 0; i <= b.length; i++) {
        if (i < b.length && printable(b[i])) {
          if (!run.length) runStart = i;
          run.push(String.fromCharCode(b[i]));
        } else {
          if (run.length >= minLen &&
              strings.length < 128)
            strings.push({ offset: runStart,
              text: run.join("").slice(0, 128) });
          run = [];
        }
      }
      var hist = [], k;
      for (k = 0; k < 256; k++) hist.push(0);
      for (k = 0; k < b.length; k++) hist[b[k]]++;
      var top = hist.map(function (count, byte) {
        return { byte: byte, count: count };
      }).filter(function (h) { return h.count > 0; })
        .sort(function (a, c) {
          return c.count - a.count ||
            a.byte - c.byte;
        }).slice(0, 8);
      stats.inspects++;
      var values = {
        u8: u(offset, 1, false),
        i8: signed(u(offset, 1, false), 8),
        u16le: u(offset, 2, false),
        u16be: u(offset, 2, true),
        i16le: signed(u(offset, 2, false), 16),
        u32le: u(offset, 4, false),
        u32be: u(offset, 4, true),
        i32le: signed(u(offset, 4, false), 32),
        f32le: f32(offset, false),
        f32be: f32(offset, true) };
      return { ok: true, offset: offset,
        values: values, strings: strings, top: top,
        entropy: entropy(b),
        crc32: crc32(b).toString(16),
        fnv1a: fnv1a(b).toString(16),
        intents: [{ type: "hex-inspect",
          documentId: doc.id, offset: offset,
          strings: strings.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportDocument: exports the document.
    function exportDocument(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = findDoc(raw.documentId);
      if (!doc) return invalid("unknown-document",
        raw.documentId, raw.nowMs);
      var format = raw.format || "hexdump";
      var start = clamp(Math.floor(
        num(raw.offset) || 0), 0, doc.bytes.length);
      var length = num(raw.length) === null
        ? doc.bytes.length - start
        : clamp(Math.floor(raw.length), 0,
            doc.bytes.length - start);
      var slice = doc.bytes.slice(start,
        start + length);
      var text, i;
      if (format === "hex") {
        text = bytesToHex(slice);
      } else if (format === "c-array") {
        var parts = slice.map(function (x) {
          return "0x" + hex2(x);
        });
        text = "unsigned char data[" +
          slice.length + "] = {\n";
        for (i = 0; i < parts.length; i += 12)
          text += "  " +
            parts.slice(i, i + 12).join(", ") +
            (i + 12 < parts.length ? "," : "") +
            "\n";
        text += "};\n";
      } else if (format === "base64") {
        var alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ" +
          "abcdefghijklmnopqrstuvwxyz0123456789+/";
        text = "";
        for (i = 0; i < slice.length; i += 3) {
          var a = slice[i];
          var c2 = i + 1 < slice.length
            ? slice[i + 1] : 0;
          var c3 = i + 2 < slice.length
            ? slice[i + 2] : 0;
          text += alpha.charAt(a >> 2) +
            alpha.charAt(((a & 3) << 4) | (c2 >> 4)) +
            (i + 1 < slice.length
              ? alpha.charAt(((c2 & 15) << 2) |
                  (c3 >> 6)) : "=") +
            (i + 2 < slice.length
              ? alpha.charAt(c3 & 63) : "=");
        }
      } else if (format === "hexdump") {
        var lines = [];
        for (i = 0; i < slice.length; i += 16) {
          var chunk = slice.slice(i, i + 16);
          var hexPart = chunk.map(hex2).join(" ");
          while (hexPart.length < 47)
            hexPart += " ";
          var ascii = chunk.map(function (x) {
            return printable(x)
              ? String.fromCharCode(x) : ".";
          }).join("");
          var off = (start + i).toString(16);
          while (off.length < 8) off = "0" + off;
          lines.push(off + "  " + hexPart +
            "  |" + ascii + "|");
        }
        text = lines.join("\n") +
          (lines.length ? "\n" : "");
      } else {
        return invalid("bad-format", format,
          raw.nowMs);
      }
      if (text.length > MAX_EXPORT)
        return invalid("export-too-large", doc.id,
          raw.nowMs);
      stats.exports++;
      if (raw.markSaved) doc.dirty = false;
      return { ok: true, format: format, text: text,
        crc32: crc32(slice).toString(16),
        intents: [{ type: "hex-export",
          documentId: doc.id, format: format,
          length: text.length,
          bytes: slice.length,
          atMs: num(raw.nowMs) }] };
    }
    if (isObj(opts.document))
      openDocument(opts.document);
    return {
      openDocument: openDocument,
      rows: rows,
      edit: edit,
      search: search,
      inspect: inspect,
      exportDocument: exportDocument,
      // view: builds the read-only view of the current state.
      // UI: hex editor surface descriptor/view.
      view: function () {
        return { activeId: activeId,
          documents: docs.map(docSummary),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: hex editor surface descriptor/view.
      descriptor: function () {
        var doc = findDoc(null);
        return { kind: "panel", id: "hex-editor",
          children: [{ kind: "col", children: [
            { kind: "label", label: doc
              ? doc.name + ": " + doc.bytes.length +
                " bytes" + (doc.dirty ? " (dirty)"
                  : "")
              : "no document" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, activeId: activeId,
          documents: docs.map(function (d) {
            return { id: d.id, name: d.name,
              hex: bytesToHex(d.bytes),
              dirty: d.dirty,
              allowResize: d.allowResize,
              bytesPerRow: d.bytesPerRow,
              cursor: d.cursor,
              selection: clone(d.selection),
              bookmarks: clone(d.bookmarks) };
          }),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.documents) ||
            snap.documents.length > MAX_DOCS)
          return { ok: false, error: "bad-snapshot" };
        var next = [];
        for (var i = 0; i < snap.documents.length;
            i++) {
          var raw = snap.documents[i];
          if (!isObj(raw)) 
            return { ok: false,
              error: "bad-snapshot" };
          var parsed = parseBytes(raw);
          var id = cleanText(raw.id, 64);
          if (!id || parsed.error)
            return { ok: false,
              error: "bad-snapshot" };
          next.push({ id: id,
            name: cleanText(raw.name, 128) || id,
            bytes: parsed.bytes,
            dirty: !!raw.dirty,
            allowResize: !!raw.allowResize,
            bytesPerRow: [8, 16, 32].indexOf(
              raw.bytesPerRow) >= 0
              ? raw.bytesPerRow : 16,
            cursor: clamp(Math.floor(
              num(raw.cursor) || 0), 0,
              Math.max(0, parsed.bytes.length - 1)),
            selection: isObj(raw.selection)
              ? clone(raw.selection) : null,
            bookmarks: Array.isArray(raw.bookmarks)
              ? clone(raw.bookmarks)
                  .slice(0, MAX_BOOKMARKS) : [],
            undo: [], redo: [] });
        }
        docs = next;
        activeId = findDoc(snap.activeId)
          ? snap.activeId
          : (docs.length ? docs[0].id : null);
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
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
  return { createHexEditor: createHexEditor };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HexEditor;
if (typeof globalThis !== "undefined")
  globalThis.HexEditor = HexEditor;
