// JSON/XML viewer-editor model (tok-ui
// 0.99.67): pure JS, ES5, require()s nothing.
// Capped documents with own parsers (positions,
// duplicate-key and mismatched-tag errors by
// line/col), a tree view, path edits with undo,
// deterministic format/minify, JSONPath/XPath
// subset queries, schema-lite validation and
// JSON<->XML conversion with losses named.
//
// XXE REFUSAL is the point for XML: DOCTYPE
// entity declarations are refused outright and
// only the five predefined entities plus numeric
// character references decode, so no external or
// expanded entity can ever enter the tree.
// Derived trees never snapshot; document text
// and expanded paths do.
var JsonXmlEditor = (function () {
  var MAX_DOCS = 16, MAX_TEXT = 262144;
  var MAX_NODES = 20000, MAX_DEPTH = 64;
  var MAX_RESULTS = 512, MAX_UNDO = 100;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var NAME_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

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
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // lineCol: returns the line col.
  function lineCol(text, at) {
    var before = text.slice(0, at);
    return { line: before.split("\n").length,
      col: at - (before.lastIndexOf("\n") + 1) + 1 };
  }
  // escXml: returns the esc xml.
  function escXml(s, attr) {
    var out = String(s).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return attr ? out.replace(/"/g, "&quot;") : out;
  }

  // ---- JSON parser: values + positions + dup keys
  function parseJson(text) {
    var i = 0, nodes = 0;
    // fail: builds a failure result with an error code.
    function fail(code) {
      var lc = lineCol(text, i);
      throw { code: code, line: lc.line,
        col: lc.col };
    }
    // ws: returns the ws.
    function ws() {
      while (i < text.length &&
          " \t\n\r".indexOf(text.charAt(i)) >= 0) i++;
    }
    // value: returns the value.
    function value(depth) {
      if (depth > MAX_DEPTH) fail("too-deep");
      if (++nodes > MAX_NODES) fail("too-many-nodes");
      ws();
      var c = text.charAt(i);
      if (c === "{") {
        i++; var obj = {}, seen = {};
        ws();
        if (text.charAt(i) === "}") { i++; return obj; }
        while (true) {
          ws();
          if (text.charAt(i) !== "\"")
            fail("expected-key");
          var key = string();
          if (seen[key]) fail("duplicate-key:" + key);
          seen[key] = 1;
          ws();
          if (text.charAt(i) !== ":")
            fail("expected-colon");
          i++;
          obj[key] = value(depth + 1);
          ws();
          if (text.charAt(i) === ",") { i++; continue; }
          if (text.charAt(i) === "}") { i++; return obj; }
          fail("expected-comma");
        }
      }
      if (c === "[") {
        i++; var arr = [];
        ws();
        if (text.charAt(i) === "]") { i++; return arr; }
        while (true) {
          arr.push(value(depth + 1));
          ws();
          if (text.charAt(i) === ",") { i++; continue; }
          if (text.charAt(i) === "]") { i++; return arr; }
          fail("expected-comma");
        }
      }
      if (c === "\"") return string();
      if (text.slice(i, i + 4) === "true") {
        i += 4; return true;
      }
      if (text.slice(i, i + 5) === "false") {
        i += 5; return false;
      }
      if (text.slice(i, i + 4) === "null") {
        i += 4; return null;
      }
      var m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/
        .exec(text.slice(i));
      if (m) { i += m[0].length; return +m[0]; }
      fail("unexpected-char");
    }
    // string: returns the string.
    function string() {
      var start = i;
      i++;
      var out = "";
      while (i < text.length) {
        var c = text.charAt(i);
        if (c === "\"") { i++; return out; }
        if (c === "\\") {
          var e = text.charAt(i + 1);
          var map = { "\"": "\"", "\\": "\\",
            "/": "/", b: "\b", f: "\f", n: "\n",
            r: "\r", t: "\t" };
          if (e === "u") {
            var hex = text.slice(i + 2, i + 6);
            if (!/^[0-9a-fA-F]{4}$/.test(hex))
              fail("bad-unicode-escape");
            out += String.fromCharCode(
              parseInt(hex, 16));
            i += 6;
          } else if (map[e] !== undefined) {
            out += map[e]; i += 2;
          } else fail("bad-escape");
        } else if (c < " ") {
          fail("control-in-string");
        } else { out += c; i++; }
      }
      i = start;
      fail("unterminated-string");
    }
    try {
      var root = value(0);
      ws();
      if (i < text.length) fail("trailing-content");
      return { ok: true, root: root, nodes: nodes };
    } catch (e) {
      if (e && e.code)
        return { ok: false, error: e.code,
          line: e.line, col: e.col };
      throw e;
    }
  }

  // ---- XML parser: elements/attrs/text/cdata,
  // comments and PIs skipped, DOCTYPE entities
  // refused, predefined+numeric entities only.
  function decodeEntities(s, text, base) {
    var bad = null;
    var out = s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g,
      function (m, body) {
        var map = { amp: "&", lt: "<", gt: ">",
          quot: "\"", apos: "'" };
        if (map[body]) return map[body];
        if (body.charAt(0) === "#") {
          var code = body.charAt(1) === "x"
            ? parseInt(body.slice(2), 16)
            : parseInt(body.slice(1), 10);
          if (code > 0 && code < 0x110000 &&
              !(code >= 0xd800 && code <= 0xdfff))
            return String.fromCharCode(code);
        }
        bad = body;
        return m;
      });
    if (bad) {
      var lc = lineCol(text, base);
      throw { code: "unknown-entity:" + bad,
        line: lc.line, col: lc.col };
    }
    if (/&(?!(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);)/.test(s)) {
      var lc2 = lineCol(text, base);
      throw { code: "bare-ampersand",
        line: lc2.line, col: lc2.col };
    }
    return out;
  }
  // parseXml: parses the xml.
  function parseXml(text) {
    var i = 0, nodes = 0;
    // fail: builds a failure result with an error code.
    function fail(code, at) {
      var lc = lineCol(text, at === undefined ? i : at);
      throw { code: code, line: lc.line,
        col: lc.col };
    }
    // skipMisc: returns the skip misc.
    function skipMisc() {
      while (true) {
        while (i < text.length &&
            " \t\n\r".indexOf(text.charAt(i)) >= 0) i++;
        if (text.slice(i, i + 4) === "<!--") {
          var end = text.indexOf("-->", i + 4);
          if (end < 0) fail("unterminated-comment");
          i = end + 3;
        } else if (text.slice(i, i + 2) === "<?") {
          var end2 = text.indexOf("?>", i + 2);
          if (end2 < 0) fail("unterminated-pi");
          i = end2 + 2;
        } else if (text.slice(i, i + 9) ===
            "<!DOCTYPE") {
          var end3 = text.indexOf(">", i + 9);
          var decl = text.slice(i,
            end3 < 0 ? text.length : end3);
          if (/<!ENTITY|SYSTEM|PUBLIC|\[/.test(decl))
            fail("doctype-entity-refused");
          if (end3 < 0) fail("unterminated-doctype");
          i = end3 + 1;
        } else return;
      }
    }
    // element: returns the element.
    function element(depth) {
      if (depth > MAX_DEPTH) fail("too-deep");
      if (++nodes > MAX_NODES)
        fail("too-many-nodes");
      var start = i;
      var m = /^<([A-Za-z_][A-Za-z0-9_.:-]*)/
        .exec(text.slice(i));
      if (!m) fail("expected-element", start);
      var node = { name: m[1], attrs: {},
        children: [], text: "" };
      i += m[0].length;
      while (true) {
        while (i < text.length &&
            " \t\n\r".indexOf(text.charAt(i)) >= 0) i++;
        if (text.slice(i, i + 2) === "/>") {
          i += 2; return node;
        }
        if (text.charAt(i) === ">") { i++; break; }
        var am = /^([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*"([^"]*)"/
          .exec(text.slice(i)) ||
          /^([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*'([^']*)'/
            .exec(text.slice(i));
        if (!am) fail("bad-attribute");
        if (node.attrs[am[1]] !== undefined)
          fail("duplicate-attribute:" + am[1]);
        node.attrs[am[1]] = decodeEntities(am[2],
          text, i);
        i += am[0].length;
      }
      while (true) {
        if (i >= text.length)
          fail("unterminated-element:" + node.name,
            start);
        if (text.slice(i, i + 2) === "</") {
          var cm = /^<\/([A-Za-z_][A-Za-z0-9_.:-]*)\s*>/
            .exec(text.slice(i));
          if (!cm) fail("bad-close-tag");
          if (cm[1] !== node.name)
            fail("mismatched-tag:" + cm[1] +
              "-for-" + node.name);
          i += cm[0].length;
          node.text = node.text.replace(
            /^\s+|\s+$/g, "");
          return node;
        }
        if (text.slice(i, i + 9) === "<![CDATA[") {
          var cend = text.indexOf("]]>", i + 9);
          if (cend < 0) fail("unterminated-cdata");
          node.text += text.slice(i + 9, cend);
          i = cend + 3;
        } else if (text.slice(i, i + 4) === "<!--" ||
            text.slice(i, i + 2) === "<?") {
          skipMisc();
        } else if (text.charAt(i) === "<") {
          node.children.push(element(depth + 1));
        } else {
          var next = text.indexOf("<", i);
          if (next < 0) next = text.length;
          node.text += decodeEntities(
            text.slice(i, next), text, i);
          i = next;
        }
      }
    }
    try {
      skipMisc();
      var root = element(0);
      skipMisc();
      if (i < text.length) fail("trailing-content");
      return { ok: true, root: root, nodes: nodes };
    } catch (e) {
      if (e && e.code)
        return { ok: false, error: e.code,
          line: e.line, col: e.col };
      throw e;
    }
  }
  // xmlToJson: returns the xml to json.
  function xmlToJson(node) {
    var out = {};
    Object.keys(node.attrs).sort().forEach(
      function (k) { out["@" + k] = node.attrs[k]; });
    node.children.forEach(function (child) {
      var v = xmlToJson(child);
      if (out[child.name] === undefined)
        out[child.name] = v;
      else if (Array.isArray(out[child.name]))
        out[child.name].push(v);
      else out[child.name] = [out[child.name], v];
    });
    if (node.text) {
      if (!Object.keys(out).length) return node.text;
      out["#text"] = node.text;
    }
    return out;
  }
  // jsonToXml: returns the json to xml.
  function jsonToXml(name, value, indent, losses) {
    var pad = indent;
    if (value === null || typeof value !== "object")
      return pad + "<" + name + ">" +
        escXml(value === null ? "" : value) +
        "</" + name + ">";
    if (Array.isArray(value)) {
      losses.push("array-flattened:" + name);
      return value.map(function (v) {
        return jsonToXml(name, v, indent, losses);
      }).join("\n");
    }
    var attrs = "", kids = [], text = "";
    Object.keys(value).forEach(function (k) {
      if (k.charAt(0) === "@")
        attrs += " " + k.slice(1) + "=\"" +
          escXml(value[k], true) + "\"";
      else if (k === "#text") text = String(value[k]);
      else if (NAME_RE.test(k))
        kids.push(jsonToXml(k, value[k],
          indent + "  ", losses));
      else losses.push("bad-element-name:" + k);
    });
    if (!kids.length)
      return pad + "<" + name + attrs + ">" +
        escXml(text) + "</" + name + ">";
    return pad + "<" + name + attrs + ">\n" +
      (text ? indent + "  " + escXml(text) + "\n"
        : "") + kids.join("\n") + "\n" + pad +
      "</" + name + ">";
  }
  // formatXml: formats the xml.
  function formatXml(node, indentUnit, depth) {
    var pad = "";
    for (var d = 0; d < depth; d++) pad += indentUnit;
    var attrs = Object.keys(node.attrs).sort()
      .map(function (k) {
        return " " + k + "=\"" +
          escXml(node.attrs[k], true) + "\"";
      }).join("");
    if (!node.children.length)
      return pad + "<" + node.name + attrs + ">" +
        escXml(node.text) + "</" + node.name + ">";
    var lines = [pad + "<" + node.name + attrs + ">"];
    if (node.text)
      lines.push(pad + indentUnit +
        escXml(node.text));
    node.children.forEach(function (c) {
      lines.push(formatXml(c, indentUnit, depth + 1));
    });
    lines.push(pad + "</" + node.name + ">");
    return lines.join("\n");
  }
  // sortKeys: sorts the keys.
  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (isObj(v)) {
      var out = {};
      Object.keys(v).sort().forEach(function (k) {
        out[k] = sortKeys(v[k]);
      });
      return out;
    }
    return v;
  }
  // treeOf: returns the tree of.
  function treeOf(doc, parsed) {
    var rows = [];
    // walkJson: returns the walk json.
    function walkJson(v, path, depth) {
      if (rows.length >= MAX_RESULTS) return;
      var kind = v === null ? "null"
        : Array.isArray(v) ? "array" : typeof v;
      rows.push({ path: path, depth: depth,
        kind: kind,
        preview: kind === "object"
          ? Object.keys(v).length + " keys"
          : kind === "array" ? v.length + " items"
          : String(v).slice(0, 64) });
      if (Array.isArray(v))
        v.forEach(function (item, idx) {
          walkJson(item, path + "[" + idx + "]",
            depth + 1);
        });
      else if (isObj(v))
        Object.keys(v).forEach(function (k) {
          walkJson(v[k], path + "." + k, depth + 1);
        });
    }
    // walkXml: returns the walk xml.
    function walkXml(node, path, depth) {
      if (rows.length >= MAX_RESULTS) return;
      rows.push({ path: path, depth: depth,
        kind: "element", preview: node.name +
          (node.text ? ": " +
            node.text.slice(0, 48) : "") });
      Object.keys(node.attrs).sort().forEach(
        function (k) {
          rows.push({ path: path + "/@" + k,
            depth: depth + 1, kind: "attribute",
            preview: node.attrs[k].slice(0, 64) });
        });
      var counts = {};
      node.children.forEach(function (c) {
        counts[c.name] = (counts[c.name] || 0) + 1;
        walkXml(c, path + "/" + c.name + "[" +
          counts[c.name] + "]", depth + 1);
      });
    }
    if (doc.format === "json")
      walkJson(parsed.root, "$", 0);
    else walkXml(parsed.root,
      "/" + parsed.root.name, 0);
    return rows;
  }

  // createJsonXmlEditor: creates the json xml editor model with
  // validated state and intents.
  function createJsonXmlEditor(opts) {
    opts = isObj(opts) ? opts : {};
    var docs = [], docById = Object.create(null);
    var activeId = null;
    var stats = { edits: 0, queries: 0,
      formats: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs, extra) {
      stats.invalid++;
      var out = { ok: false, error: code,
        intents: [{ type: "data-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
      if (extra) {
        out.line = extra.line; out.col = extra.col;
      }
      return out;
    }
    // parse: parses.
    function parse(doc) {
      return doc.format === "json"
        ? parseJson(doc.text) : parseXml(doc.text);
    }
    // openDocument: opens the document.
    function openDocument(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || ""))
        return invalid("bad-document", raw.id,
          raw.nowMs);
      var format = raw.format;
      if (format !== "json" && format !== "xml")
        format = typeof raw.text === "string" &&
          raw.text.replace(/^\s+/, "")
            .charAt(0) === "<" ? "xml" : "json";
      if (typeof raw.text !== "string" ||
          raw.text.length > MAX_TEXT)
        return invalid("text-full", raw.id,
          raw.nowMs);
      if (!docById[raw.id] && docs.length >= MAX_DOCS)
        return invalid("documents-full", raw.id,
          raw.nowMs);
      var doc = { id: raw.id,
        title: cleanText(raw.title, 80) || raw.id,
        format: format, text: raw.text,
        savedText: raw.text, undo: [], redo: [],
        expanded: Array.isArray(raw.expanded)
          ? raw.expanded.slice(0, 512)
            .filter(function (p) {
              return typeof p === "string";
            }) : [] };
      var parsed = parse(doc);
      if (!parsed.ok)
        return invalid(parsed.error, raw.id,
          raw.nowMs, parsed);
      if (docById[doc.id])
        docs[docs.indexOf(docById[doc.id])] = doc;
      else docs.push(doc);
      docById[doc.id] = doc;
      if (raw.active !== false) activeId = doc.id;
      return { ok: true, documentId: doc.id,
        format: format, nodes: parsed.nodes,
        tree: treeOf(doc, parsed),
        intents: [{ type: "data-document",
          documentId: doc.id, action: "open",
          format: format, nodes: parsed.nodes,
          dirty: false, atMs: num(raw.nowMs) }] };
    }
    // getDoc: returns the doc.
    function getDoc(raw) {
      return docById[raw.documentId || activeId] ||
        null;
    }
    // setText: sets the text.
    function setText(doc, text, action, nowMs) {
      var probe = { format: doc.format, text: text };
      var parsed = parse(probe);
      if (!parsed.ok)
        return invalid(parsed.error, doc.id, nowMs,
          parsed);
      doc.undo.push(doc.text);
      if (doc.undo.length > MAX_UNDO)
        doc.undo.shift();
      doc.redo = [];
      doc.text = text;
      stats.edits++;
      return { ok: true, documentId: doc.id,
        action: action, text: doc.text,
        nodes: parsed.nodes,
        dirty: doc.text !== doc.savedText,
        tree: treeOf(doc, parsed),
        intents: [{ type: "data-edit",
          documentId: doc.id, action: action,
          path: null, nodes: parsed.nodes,
          dirty: doc.text !== doc.savedText,
          atMs: num(nowMs) }] };
    }
    // JSON path edits: $.a.b[0]; actions set, add
    // (object key), remove. XML edits go through
    // set-text / convert so the tree stays honest.
    function edit(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      if (raw.action === "undo" ||
          raw.action === "redo") {
        var from = raw.action === "undo"
          ? doc.undo : doc.redo;
        var to = raw.action === "undo"
          ? doc.redo : doc.undo;
        if (!from.length)
          return invalid("nothing-to-" + raw.action,
            doc.id, raw.nowMs);
        to.push(doc.text);
        doc.text = from.pop();
        stats.edits++;
        var parsed = parse(doc);
        return { ok: true, documentId: doc.id,
          action: raw.action, text: doc.text,
          nodes: parsed.nodes,
          dirty: doc.text !== doc.savedText,
          intents: [{ type: "data-edit",
            documentId: doc.id, action: raw.action,
            path: null, nodes: parsed.nodes,
            dirty: doc.text !== doc.savedText,
            atMs: num(raw.nowMs) }] };
      }
      if (raw.action === "save") {
        doc.savedText = doc.text;
        return { ok: true, documentId: doc.id,
          action: "save", dirty: false,
          intents: [{ type: "data-edit",
            documentId: doc.id, action: "save",
            path: null, nodes: parse(doc).nodes,
            dirty: false, atMs: num(raw.nowMs) }] };
      }
      if (raw.action === "set-text") {
        if (typeof raw.text !== "string" ||
            raw.text.length > MAX_TEXT)
          return invalid("text-full", doc.id,
            raw.nowMs);
        return setText(doc, raw.text, "set-text",
          raw.nowMs);
      }
      if (doc.format !== "json")
        return invalid("xml-path-edit-unsupported",
          doc.id, raw.nowMs);
      var parsed2 = parseJson(doc.text);
      var root = parsed2.root;
      var parts = String(raw.path || "")
        .replace(/^\$/, "")
        .match(/\.([A-Za-z_$][A-Za-z0-9_$]*)|\[(\d+)\]/g);
      if (!parts && raw.path !== "$")
        return invalid("bad-path", raw.path,
          raw.nowMs);
      // keys: returns the keys.
      var keys = (parts || []).map(function (p) {
        return p.charAt(0) === "."
          ? p.slice(1) : +p.slice(1, -1);
      });
      if (raw.action === "set" && !keys.length) {
        if (raw.value === undefined)
          return invalid("bad-value", doc.id,
            raw.nowMs);
        return setText(doc, JSON.stringify(raw.value,
          null, 2), "set", raw.nowMs);
      }
      var parent = root;
      for (var i = 0; i < keys.length - 1; i++) {
        parent = parent[keys[i]];
        if (parent === null ||
            typeof parent !== "object")
          return invalid("bad-path", raw.path,
            raw.nowMs);
      }
      var last = keys[keys.length - 1];
      if (raw.action === "set") {
        if (parent[last] === undefined &&
            !Array.isArray(parent))
          return invalid("bad-path", raw.path,
            raw.nowMs);
        if (raw.value === undefined)
          return invalid("bad-value", doc.id,
            raw.nowMs);
        parent[last] = raw.value;
      } else if (raw.action === "add") {
        var target = keys.length
          ? keys.reduce(function (v, k) {
              return v && v[k];
            }, root) : root;
        if (Array.isArray(target))
          target.push(raw.value);
        else if (isObj(target) &&
            typeof raw.key === "string" &&
            target[raw.key] === undefined)
          target[raw.key] = raw.value;
        else return invalid("bad-add", raw.path,
          raw.nowMs);
      } else if (raw.action === "remove") {
        if (Array.isArray(parent))
          parent.splice(last, 1);
        else if (isObj(parent) &&
            parent[last] !== undefined)
          delete parent[last];
        else return invalid("bad-path", raw.path,
          raw.nowMs);
      } else {
        return invalid("bad-action", raw.action,
          raw.nowMs);
      }
      var result = setText(doc,
        JSON.stringify(root, null, 2), raw.action,
        raw.nowMs);
      if (result.ok)
        result.intents[0].path = raw.path;
      return result;
    }
    // query: returns the query.
    function query(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      if (typeof raw.query !== "string" ||
          !raw.query || raw.query.length > 512)
        return invalid("bad-query", raw.query,
          raw.nowMs);
      var parsed = parse(doc);
      var results = [];
      if (doc.format === "json") {
        // $.a.b[0], $.a[*], $..name, $.a.*
        var q = raw.query;
        if (q.charAt(0) !== "$")
          return invalid("bad-query", q, raw.nowMs);
        var steps = q.slice(1)
          .match(/\.\.([A-Za-z_$][A-Za-z0-9_$]*)|\.([A-Za-z_$][A-Za-z0-9_$]*|\*)|\[(\d+|\*)\]/g) || [];
        var consumed = "$" + steps.join("");
        if (consumed !== q)
          return invalid("bad-query", q, raw.nowMs);
        var current = [{ path: "$",
          value: parsed.root }];
        steps.forEach(function (step) {
          var next = [];
          current.forEach(function (entry) {
            if (next.length >= MAX_RESULTS) return;
            if (step.indexOf("..") === 0) {
              var name = step.slice(2);
              (function walk(v, path) {
                if (next.length >= MAX_RESULTS ||
                    v === null ||
                    typeof v !== "object") return;
                Object.keys(v).forEach(
                  function (k) {
                    var p = Array.isArray(v)
                      ? path + "[" + k + "]"
                      : path + "." + k;
                    if (k === name)
                      next.push({ path: p,
                        value: v[k] });
                    walk(v[k], p);
                  });
              })(entry.value, entry.path);
            } else {
              var key = step.charAt(0) === "."
                ? step.slice(1)
                : step.slice(1, -1);
              var v = entry.value;
              if (key === "*") {
                if (v && typeof v === "object")
                  Object.keys(v).forEach(
                    function (k) {
                      next.push({ path: entry.path +
                        (Array.isArray(v)
                          ? "[" + k + "]"
                          : "." + k), value: v[k] });
                    });
              } else if (v && typeof v === "object" &&
                  v[key] !== undefined) {
                next.push({ path: entry.path +
                  (step.charAt(0) === "."
                    ? "." + key : "[" + key + "]"),
                  value: v[key] });
              }
            }
          });
          current = next;
        });
        results = current.slice(0, MAX_RESULTS)
          .map(function (e) {
            return { path: e.path,
              value: clone(e.value) };
          });
      } else {
        // /root/item, /root/item[2], //item,
        // /root/item[@id='x'], .../text(), /@attr
        var steps2 = raw.query.split("/")
          .filter(Boolean);
        var recursiveFirst =
          raw.query.indexOf("//") === 0;
        var current2 = [{ path: "",
          node: { name: "", attrs: {},
            children: [parsed.root], text: "" } }];
        var badQuery = false;
        steps2.forEach(function (step, si) {
          var next = [];
          var m = /^([A-Za-z_][A-Za-z0-9_.:-]*|\*)(\[(\d+|@[A-Za-z_][A-Za-z0-9_.:-]*='[^']*')\])?$/
            .exec(step);
          current2.forEach(function (entry) {
            if (step === "text()") {
              next.push({ path: entry.path +
                "/text()", value: entry.node.text });
              return;
            }
            if (step.charAt(0) === "@") {
              var attr = step.slice(1);
              if (entry.node.attrs[attr] !== undefined)
                next.push({ path: entry.path +
                  "/@" + attr,
                  value: entry.node.attrs[attr] });
              return;
            }
            if (!m) { badQuery = true; return; }
            var pool = [];
            if (si === 0 && recursiveFirst) {
              (function walk(n, path) {
                pool.push({ node: n, path: path });
                var counts = {};
                n.children.forEach(function (c) {
                  counts[c.name] =
                    (counts[c.name] || 0) + 1;
                  walk(c, path + "/" + c.name +
                    "[" + counts[c.name] + "]");
                });
              })(parsed.root, "/" + parsed.root.name);
              pool = pool.filter(function (e) {
                return m[1] === "*" ||
                  e.node.name === m[1];
              });
            } else {
              var counts2 = {};
              entry.node.children.forEach(
                function (c) {
                  counts2[c.name] =
                    (counts2[c.name] || 0) + 1;
                  if (m[1] === "*" ||
                      c.name === m[1])
                    pool.push({ node: c,
                      path: si === 0
                        ? "/" + c.name
                        : entry.path + "/" +
                          c.name + "[" +
                          counts2[c.name] + "]",
                      index: counts2[c.name] });
                });
            }
            if (m[3] && /^\d+$/.test(m[3]))
              pool = pool.filter(function (e) {
                return e.index === +m[3] ||
                  pool.indexOf(e) === +m[3] - 1;
              });
            else if (m[3]) {
              var am = /^@([^=]+)='([^']*)'$/
                .exec(m[3]);
              pool = pool.filter(function (e) {
                return e.node.attrs[am[1]] ===
                  am[2];
              });
            }
            pool.forEach(function (e) {
              if (next.length < MAX_RESULTS)
                next.push(e);
            });
          });
          current2 = next;
        });
        if (badQuery)
          return invalid("bad-query", raw.query,
            raw.nowMs);
        results = current2.slice(0, MAX_RESULTS)
          .map(function (e) {
            return { path: e.path,
              value: e.value !== undefined
                ? e.value : xmlToJson(e.node) };
          });
      }
      stats.queries++;
      return { ok: true, documentId: doc.id,
        query: raw.query, results: results,
        intents: [{ type: "data-query",
          documentId: doc.id, query: raw.query,
          results: results.length,
          atMs: num(raw.nowMs) }] };
    }
    // format: formats a value for display.
    function format(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      var action = raw.action || "pretty";
      var parsed = parse(doc);
      var indent = raw.indent === "tab" ? "\t"
        : raw.indent === 4 ? "    " : "  ";
      var text, losses = [];
      if (action === "pretty" || action === "minify") {
        if (doc.format === "json") {
          var value = raw.sortKeys
            ? sortKeys(parsed.root) : parsed.root;
          text = action === "minify"
            ? JSON.stringify(value)
            : JSON.stringify(value, null, indent);
        } else {
          text = action === "minify"
            ? formatXml(parsed.root, "", 0)
              .replace(/\n\s*/g, "")
            : formatXml(parsed.root, indent, 0);
        }
      } else if (action === "convert") {
        if (doc.format === "json") {
          var rootName = NAME_RE.test(raw.rootName ||
              "") ? raw.rootName : "root";
          text = jsonToXml(rootName, parsed.root,
            "", losses);
        } else {
          text = JSON.stringify(
            sortKeys(xmlToJson(parsed.root)),
            null, indent);
          losses.push("attributes-prefixed-@");
        }
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      stats.formats++;
      var applied = false;
      if (raw.apply && action !== "convert") {
        var set = setText(doc, text, action,
          raw.nowMs);
        if (!set.ok) return set;
        applied = true;
      }
      return { ok: true, documentId: doc.id,
        action: action, text: text, losses: losses,
        applied: applied,
        intents: [{ type: "data-format",
          documentId: doc.id, action: action,
          length: text.length, applied: applied,
          losses: losses.length,
          atMs: num(raw.nowMs) }] };
    }
    // Schema-lite: {required:[], properties:
    // {k:{kind,enum,min,max,pattern}}, items:{...}}
    // for JSON; {root, requiredElements,
    // requiredAttrs} for XML.
    function validate(raw) {
      raw = isObj(raw) ? raw : {};
      var doc = getDoc(raw);
      if (!doc)
        return invalid("unknown-document",
          raw.documentId, raw.nowMs);
      if (!isObj(raw.schema))
        return invalid("bad-schema", doc.id,
          raw.nowMs);
      var parsed = parse(doc);
      var errors = [];
      if (doc.format === "json") {
        (function check(v, schema, path) {
          if (errors.length >= 128) return;
          if (schema.kind) {
            var kind = v === null ? "null"
              : Array.isArray(v) ? "array"
              : typeof v;
            if (kind !== schema.kind) {
              errors.push({ path: path,
                code: "kind:" + schema.kind +
                  "-got-" + kind });
              return;
            }
          }
          if (schema.enum &&
              schema.enum.indexOf(v) < 0)
            errors.push({ path: path, code: "enum" });
          if (typeof v === "number") {
            if (num(schema.min) !== null &&
                v < schema.min)
              errors.push({ path: path, code: "min" });
            if (num(schema.max) !== null &&
                v > schema.max)
              errors.push({ path: path, code: "max" });
          }
          if (typeof v === "string" &&
              typeof schema.pattern === "string") {
            var re = null;
            try { re = new RegExp(schema.pattern); }
            catch (e) { re = null; }
            if (!re || !re.test(v))
              errors.push({ path: path,
                code: "pattern" });
          }
          if (isObj(v)) {
            (Array.isArray(schema.required)
              ? schema.required : []).forEach(
              function (k) {
                if (v[k] === undefined)
                  errors.push({ path: path + "." + k,
                    code: "required" });
              });
            if (isObj(schema.properties))
              Object.keys(schema.properties)
                .forEach(function (k) {
                  if (v[k] !== undefined)
                    check(v[k],
                      schema.properties[k],
                      path + "." + k);
                });
          }
          if (Array.isArray(v) && isObj(schema.items))
            v.forEach(function (item, idx) {
              check(item, schema.items,
                path + "[" + idx + "]");
            });
        })(parsed.root, raw.schema, "$");
      } else {
        var root = parsed.root;
        if (raw.schema.root &&
            root.name !== raw.schema.root)
          errors.push({ path: "/" + root.name,
            code: "root:" + raw.schema.root });
        (Array.isArray(raw.schema.requiredElements)
          ? raw.schema.requiredElements : [])
          .forEach(function (name) {
            if (!root.children.some(function (c) {
                return c.name === name;
              }))
              errors.push({ path: "/" + root.name +
                "/" + name, code: "required" });
          });
        (Array.isArray(raw.schema.requiredAttrs)
          ? raw.schema.requiredAttrs : [])
          .forEach(function (name) {
            if (root.attrs[name] === undefined)
              errors.push({ path: "/" + root.name +
                "/@" + name, code: "required" });
          });
      }
      return { ok: true, documentId: doc.id,
        valid: errors.length === 0, errors: errors,
        intents: [{ type: "data-validate",
          documentId: doc.id,
          valid: errors.length === 0,
          errors: errors.length,
          atMs: num(raw.nowMs) }] };
    }
    (Array.isArray(opts.documents)
      ? opts.documents : []).forEach(openDocument);
    return {
      openDocument: openDocument,
      edit: edit,
      query: query,
      format: format,
      validate: validate,
      // view: builds the read-only view of the current state.
      // UI: json xml editor surface descriptor/view.
      view: function () {
        return { documents: docs.map(function (d) {
            var p = parse(d);
            return { id: d.id, title: d.title,
              format: d.format,
              dirty: d.text !== d.savedText,
              length: d.text.length,
              nodes: p.ok ? p.nodes : null,
              expanded: d.expanded.slice(),
              canUndo: d.undo.length > 0,
              canRedo: d.redo.length > 0 };
          }),
          activeDocumentId: activeId,
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: json xml editor surface descriptor/view.
      descriptor: function () {
        var kids = docs.map(function (d) {
          return { kind: "button", id: "data:" + d.id,
            label: d.title + " (" + d.format + ")",
            icon: "file", ghost: d.id !== activeId };
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No documents" });
        return { kind: "panel",
          id: "json-xml-editor",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          documents: docs.map(function (d) {
            return { id: d.id, title: d.title,
              format: d.format, text: d.text,
              expanded: d.expanded.slice() };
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
  return { createJsonXmlEditor:
    createJsonXmlEditor };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = JsonXmlEditor;
if (typeof globalThis !== "undefined")
  globalThis.JsonXmlEditor = JsonXmlEditor;
