// Log viewer model (tok-ui 0.99.63): pure JS,
// ES5, require()s nothing. NO LOG SOURCE: a host
// tails journald/files/services and feeds lines
// in; this is the viewing layer -- capped ring
// buffer with eviction counted by name, level/
// source/query/time filtering, follow-tail with
// pause, bookmarks, per-level/source stats, a
// time histogram and filtered export. Lines are
// parsed (JSON lines, "LEVEL message", syslog-
// ish, bare text) deterministically; stack-trace
// continuations attach to the previous entry.
// Secret-looking values (token=, password=,
// Bearer ...) are redacted on ingest, and
// entries never snapshot -- only sources,
// filters and bookmark ids do.
var LogViewer = (function () {
  var MAX_SOURCES = 16, MAX_ENTRIES = 10000;
  var MAX_BATCH = 2000, MAX_LINE = 4000;
  var MAX_BOOKMARKS = 200, MAX_EXPORT = 5000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var LEVELS = ["trace", "debug", "info", "warn",
    "error", "fatal"];
  var LEVEL_ALIAS = { warning: "warn",
    err: "error", critical: "fatal", crit: "fatal",
    notice: "info", verbose: "debug" };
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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
        " ").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // levelOf: returns the level of.
  function levelOf(v) {
    if (typeof v !== "string") return null;
    var l = v.toLowerCase();
    if (LEVELS.indexOf(l) >= 0) return l;
    return LEVEL_ALIAS[l] || null;
  }
  // Redact secret-looking values in free text.
  // The key name stays (it is diagnostic), the
  // value never reaches the buffer or export.
  function redact(text) {
    var hits = 0;
    var out = text
      .replace(/\b(password|passwd|secret|token|api[-_]?key|authorization|cookie)\s*[:=]\s*\S+/gi,
        function (m, key) {
          hits++;
          return key + "=[redacted]";
        })
      .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+/g,
        function () {
          hits++;
          return "Bearer [redacted]";
        });
    return { text: out, redactions: hits };
  }

  // createLogViewer: creates the log viewer model with validated state
  // and intents.
  function createLogViewer(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var maxEntries = clamp(Math.floor(
      num(opts.maxEntries) || MAX_ENTRIES),
      100, MAX_ENTRIES);
    var sources = [];
    var sourceById = Object.create(null);
    var entries = [];
    var nextId = 1;
    var evicted = 0, redactions = 0;
    var parseErrors = 0;
    var filter = { minLevel: "trace",
      sourceId: null, query: "", regex: false,
      fromMs: null, toMs: null };
    var follow = true, pausedAt = null;
    var bookmarks = Object.create(null);
    var stats = { ingests: 0, lines: 0,
      exports: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "log-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // defineSource: returns the define source.
    function defineSource(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-source", raw.id,
          raw.nowMs);
      if (!sourceById[raw.id] &&
          sources.length >= MAX_SOURCES)
        return invalid("sources-full", raw.id,
          raw.nowMs);
      var src = { id: raw.id,
        label: cleanText(raw.label, 64)
          .replace(/\s+/g, " ") || raw.id,
        kind: ["journal", "file", "service",
          "container", "app"].indexOf(raw.kind) >= 0
          ? raw.kind : "app",
        path: typeof raw.path === "string"
          ? raw.path.slice(0, 512) : null,
        enabled: raw.enabled !== false };
      if (sourceById[src.id])
        sources[sources.indexOf(
          sourceById[src.id])] = src;
      else sources.push(src);
      sourceById[src.id] = src;
      return { ok: true, sourceId: src.id,
        intents: [] };
    }
    // One raw line -> entry fields, or a
    // continuation of the previous entry.
    function parseLine(line, sourceId, atMs) {
      var text = line.replace(/\r$/, "");
      if (/^\s+/.test(text) ||
          /^\s*(at\s|Caused by:|\.\.\.)/.test(text))
        return { continuation: text.slice(0,
          MAX_LINE) };
      var trimmed = text.replace(/^\s+|\s+$/g, "");
      if (trimmed.charAt(0) === "{") {
        try {
          var obj = JSON.parse(trimmed);
          if (isObj(obj)) {
            var fields = {};
            Object.keys(obj).slice(0, 32)
              .forEach(function (k) {
                if (["level", "msg", "message",
                    "time", "ts", "timestamp"]
                    .indexOf(k) >= 0)
                  return;
                fields[k] = SECRET_KEY.test(k)
                  ? "[redacted]"
                  : cleanText(String(obj[k]), 200);
              });
            return { level: levelOf(obj.level) ||
                "info",
              message: cleanText(String(
                obj.msg || obj.message || ""),
                MAX_LINE),
              atMs: num(obj.time) !== null
                ? obj.time
                : num(obj.ts) !== null ? obj.ts
                : num(obj.timestamp) !== null
                ? obj.timestamp : atMs,
              fields: fields };
          }
        } catch (e) {
          parseErrors++;
        }
      }
      var m = /^(?:(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+)?\[?(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|ERR|FATAL|CRITICAL)\]?\s*[:\-]?\s+(.*)$/i
        .exec(trimmed);
      if (m)
        return { level: levelOf(m[2]),
          message: m[3].slice(0, MAX_LINE),
          atMs: m[1] ? Date.parse(
            m[1].replace(" ", "T")) : atMs,
          fields: {} };
      var sys = /^\S+\s+\d+\s+\d{2}:\d{2}:\d{2}\s+\S+\s+([A-Za-z0-9._-]+)(?:\[\d+\])?:\s+(.*)$/
        .exec(trimmed);
      if (sys)
        return { level: "info",
          message: sys[2].slice(0, MAX_LINE),
          atMs: atMs,
          fields: { unit: sys[1] } };
      return { level: "info",
        message: trimmed.slice(0, MAX_LINE),
        atMs: atMs, fields: {} };
    }
    // ingest: returns the ingest.
    function ingest(raw) {
      raw = isObj(raw) ? raw : {};
      var src = sourceById[raw.sourceId];
      if (!src)
        return invalid("bad-source", raw.sourceId,
          raw.nowMs);
      var lines;
      if (typeof raw.text === "string")
        lines = raw.text.split("\n");
      else if (Array.isArray(raw.lines))
        lines = raw.lines;
      else if (Array.isArray(raw.entries))
        lines = null;
      else
        return invalid("bad-lines", src.id,
          raw.nowMs);
      var batch = lines ? lines.length
        : raw.entries.length;
      if (batch > MAX_BATCH)
        return invalid("batch-too-large", src.id,
          raw.nowMs);
      var added = 0, continued = 0, redactedHere = 0;
      var atMs = num(raw.nowMs);
      // push: pushes.
      function push(level, message, when, fields) {
        var r = redact(message);
        redactedHere += r.redactions;
        entries.push({ id: nextId++,
          sourceId: src.id, level: level,
          message: r.text, atMs: when,
          fields: fields || {},
          continuation: [] });
        added++;
      }
      if (lines) {
        lines.forEach(function (line) {
          if (typeof line !== "string" ||
              !line.replace(/\s/g, ""))
            return;
          if (line.length > MAX_LINE * 2) {
            parseErrors++;
            line = line.slice(0, MAX_LINE * 2);
          }
          var parsed = parseLine(line, src.id,
            atMs);
          if (parsed.continuation !== undefined) {
            var last = entries[entries.length - 1];
            if (last && last.sourceId === src.id &&
                last.continuation.length < 100) {
              var r = redact(parsed.continuation);
              redactedHere += r.redactions;
              last.continuation.push(r.text);
              continued++;
              return;
            }
            parsed = { level: "info",
              message: parsed.continuation
                .replace(/^\s+/, ""),
              atMs: atMs, fields: {} };
          }
          push(parsed.level, parsed.message,
            parsed.atMs, parsed.fields);
        });
      } else {
        for (var i = 0; i < raw.entries.length;
            i++) {
          var e = isObj(raw.entries[i])
            ? raw.entries[i] : {};
          var level = levelOf(e.level) || "info";
          if (typeof e.message !== "string")
            return invalid("bad-entry", src.id,
              raw.nowMs);
          push(level, e.message.slice(0, MAX_LINE),
            num(e.atMs) !== null ? e.atMs : atMs,
            {});
        }
      }
      redactions += redactedHere;
      var droppedNow = 0;
      while (entries.length > maxEntries) {
        var gone = entries.shift();
        delete bookmarks[gone.id];
        evicted++;
        droppedNow++;
      }
      stats.ingests++;
      stats.lines += added;
      var errors = entries.filter(function (e) {
        return LEVELS.indexOf(e.level) >=
          LEVELS.indexOf("error");
      }).length;
      return { ok: true, sourceId: src.id,
        added: added, continued: continued,
        evicted: droppedNow,
        redactions: redactedHere,
        total: entries.length,
        intents: [{ type: "log-ingest",
          sourceId: src.id, added: added,
          total: entries.length,
          evicted: droppedNow, errors: errors,
          atMs: atMs }] };
    }
    // compiledQuery: returns the compiled query.
    function compiledQuery() {
      if (!filter.query) return null;
      if (!filter.regex)
        return { test: function (s) {
          return s.toLowerCase().indexOf(
            filter.query.toLowerCase()) >= 0;
        } };
      try {
        var re = new RegExp(filter.query, "i");
        return { test: function (s) {
          return re.test(s);
        } };
      } catch (e) {
        return null;
      }
    }
    // visibleEntries: reports whether it is visible the entries.
    function visibleEntries() {
      var min = LEVELS.indexOf(filter.minLevel);
      var q = compiledQuery();
      return entries.filter(function (e) {
        if (LEVELS.indexOf(e.level) < min)
          return false;
        if (filter.sourceId &&
            e.sourceId !== filter.sourceId)
          return false;
        if (filter.fromMs !== null &&
            (e.atMs === null || e.atMs < filter.fromMs))
          return false;
        if (filter.toMs !== null &&
            (e.atMs === null || e.atMs > filter.toMs))
          return false;
        if (q && !q.test(e.message) &&
            !q.test(e.continuation.join("\n")))
          return false;
        return true;
      });
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var next = clone(filter);
      if (raw.minLevel !== undefined) {
        if (!levelOf(raw.minLevel))
          return invalid("bad-level", raw.minLevel,
            raw.nowMs);
        next.minLevel = levelOf(raw.minLevel);
      }
      if (raw.sourceId !== undefined) {
        if (raw.sourceId !== null &&
            !sourceById[raw.sourceId])
          return invalid("bad-source",
            raw.sourceId, raw.nowMs);
        next.sourceId = raw.sourceId;
      }
      if (raw.query !== undefined)
        next.query = cleanText(raw.query, 256)
          .replace(/\s+/g, " ")
          .replace(/^\s+|\s+$/g, "");
      if (raw.regex !== undefined)
        next.regex = !!raw.regex;
      if (raw.fromMs !== undefined)
        next.fromMs = num(raw.fromMs);
      if (raw.toMs !== undefined)
        next.toMs = num(raw.toMs);
      if (next.regex && next.query) {
        try {
          new RegExp(next.query, "i");
        } catch (e) {
          return invalid("bad-regex", next.query,
            raw.nowMs);
        }
      }
      filter = next;
      return { ok: true, filter: clone(filter),
        visible: visibleEntries().length,
        intents: [{ type: "log-filter",
          minLevel: filter.minLevel,
          sourceId: filter.sourceId,
          query: filter.query,
          regex: filter.regex,
          visible: visibleEntries().length,
          atMs: num(raw.nowMs) }] };
    }
    // followAction: follows the action.
    function followAction(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.action === "pause") {
        follow = false;
        pausedAt = entries.length
          ? entries[entries.length - 1].id : null;
      } else if (raw.action === "resume" ||
          raw.action === "follow") {
        follow = true;
        pausedAt = null;
      } else if (raw.action === "clear") {
        entries = [];
        bookmarks = Object.create(null);
      } else
        return invalid("bad-action", raw.action,
          raw.nowMs);
      return { ok: true, action: raw.action,
        follow: follow,
        intents: [{ type: "log-follow",
          action: raw.action, follow: follow,
          total: entries.length,
          atMs: num(raw.nowMs) }] };
    }
    // bookmarkAction: bookmarks the action.
    function bookmarkAction(raw) {
      raw = isObj(raw) ? raw : {};
      var id = Math.floor(num(raw.entryId) || 0);
      var exists = entries.some(function (e) {
        return e.id === id;
      });
      if (!exists)
        return invalid("unknown-entry", null,
          raw.nowMs);
      if (raw.action === "remove")
        delete bookmarks[id];
      else if (raw.action === "add" ||
          raw.action === "toggle") {
        if (bookmarks[id] &&
            raw.action === "toggle")
          delete bookmarks[id];
        else {
          if (!bookmarks[id] &&
              Object.keys(bookmarks).length >=
                MAX_BOOKMARKS)
            return invalid("bookmarks-full", null,
              raw.nowMs);
          bookmarks[id] = cleanText(raw.note, 120)
            .replace(/\s+/g, " ") || true;
        }
      } else
        return invalid("bad-action", raw.action,
          raw.nowMs);
      return { ok: true, entryId: id,
        bookmarked: !!bookmarks[id],
        bookmarks: Object.keys(bookmarks).length,
        intents: [{ type: "log-bookmark",
          entryId: id, action: raw.action,
          bookmarked: !!bookmarks[id],
          atMs: num(raw.nowMs) }] };
    }
    // histogram: returns the histogram.
    function histogram(bucketMs) {
      var size = clamp(Math.floor(
        num(bucketMs) || 60000), 1000, 86400000);
      var buckets = Object.create(null);
      visibleEntries().forEach(function (e) {
        if (e.atMs === null) return;
        var start = Math.floor(e.atMs / size) * size;
        if (!buckets[start])
          buckets[start] = { startMs: start,
            total: 0, errors: 0 };
        buckets[start].total++;
        if (LEVELS.indexOf(e.level) >=
            LEVELS.indexOf("error"))
          buckets[start].errors++;
      });
      return Object.keys(buckets)
        .map(function (k) { return buckets[k]; })
        .sort(function (a, b) {
          return a.startMs - b.startMs;
        }).slice(-120);
    }
    // exportLog: exports the log.
    function exportLog(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format === "json"
        ? "json" : "text";
      var visible = visibleEntries();
      var cut = visible.length > MAX_EXPORT;
      var slice = cut
        ? visible.slice(visible.length - MAX_EXPORT)
        : visible;
      var text = format === "json"
        ? JSON.stringify(slice.map(function (e) {
            return { id: e.id, sourceId: e.sourceId,
              level: e.level, atMs: e.atMs,
              message: e.message,
              continuation: e.continuation };
          }))
        : slice.map(function (e) {
            // head: returns the head.
            var head = (e.atMs === null ? "-"
              : new Date(e.atMs).toISOString()) +
              " " + e.level.toUpperCase() + " [" +
              e.sourceId + "] " + e.message;
            return e.continuation.length
              ? head + "\n" +
                e.continuation.join("\n")
              : head;
          }).join("\n");
      stats.exports++;
      return { ok: true, format: format,
        lines: slice.length, truncated: cut,
        text: text,
        intents: [{ type: "log-export",
          format: format, lines: slice.length,
          truncated: cut,
          atMs: num(raw.nowMs) }] };
    }
    // view: builds the read-only view of the current state.
    // UI: log viewer surface descriptor/view.
    function view(raw) {
      raw = isObj(raw) ? raw : {};
      var visible = visibleEntries();
      var limit = clamp(Math.floor(
        num(raw.limit) || 200), 1, 2000);
      var byLevel = {}, bySource = {};
      LEVELS.forEach(function (l) {
        byLevel[l] = 0;
      });
      entries.forEach(function (e) {
        byLevel[e.level]++;
        bySource[e.sourceId] =
          (bySource[e.sourceId] || 0) + 1;
      });
      var unseen = follow || pausedAt === null
        ? 0 : entries.filter(function (e) {
            return e.id > pausedAt;
          }).length;
      return { sources: clone(sources),
        filter: clone(filter), follow: follow,
        unseen: unseen,
        total: entries.length,
        visible: visible.length,
        evicted: evicted, redactions: redactions,
        parseErrors: parseErrors,
        byLevel: byLevel, bySource: bySource,
        histogram: histogram(raw.bucketMs),
        bookmarks: Object.keys(bookmarks)
          .map(Number).sort(function (a, b) {
            return a - b;
          }),
        entries: visible
          .slice(visible.length - limit)
          .map(function (e) {
            var v = clone(e);
            v.bookmarked = !!bookmarks[e.id];
            return v;
          }),
        stats: clone(stats) };
    }
    (Array.isArray(opts.sources) ? opts.sources : [])
      .forEach(defineSource);
    return {
      defineSource: defineSource, ingest: ingest,
      setFilter: setFilter,
      followAction: followAction,
      bookmarkAction: bookmarkAction,
      exportLog: exportLog, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: log viewer surface descriptor/view.
      descriptor: function () {
        var v = view({ limit: 12 });
        var kids = [{ kind: "label",
          label: v.total + " entries, " +
            v.byLevel.error + " errors" }];
        v.entries.forEach(function (e) {
          kids.push({ kind: "button",
            id: "log:" + e.id,
            label: e.level + " " +
              e.message.slice(0, 60),
            icon: "list", ghost: true });
        });
        return { kind: "panel", id: "log-viewer",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sources: clone(sources),
          filter: clone(filter), follow: follow,
          bookmarks: clone(bookmarks),
          maxEntries: maxEntries,
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.sources))
          return { ok: false, error: "bad-snapshot" };
        sources = [];
        sourceById = Object.create(null);
        snap.sources.slice(0, MAX_SOURCES)
          .forEach(function (s) {
            if (isObj(s)) defineSource(s);
          });
        entries = [];
        bookmarks = Object.create(null);
        if (isObj(snap.bookmarks))
          Object.keys(snap.bookmarks)
            .slice(0, MAX_BOOKMARKS)
            .forEach(function (id) {
              if (/^\d+$/.test(id))
                bookmarks[id] = snap.bookmarks[id];
            });
        follow = snap.follow !== false;
        pausedAt = null;
        if (isObj(snap.filter))
          setFilter(snap.filter);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          sources: sources.length };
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
  return { createLogViewer: createLogViewer };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = LogViewer;
if (typeof globalThis !== "undefined")
  globalThis.LogViewer = LogViewer;
