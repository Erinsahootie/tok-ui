// Translator / dictionary model (tok-ui
// 0.99.74): pure JS, ES5, require()s nothing.
// Host seam only: no network, no translation
// engine, no invented translations. The host
// runs translation and reports results back;
// this model owns language/pair validation,
// script-based detection hints (named heuristic,
// never a claim), sentence segmentation,
// placeholder/number/URL preservation checks on
// host results, glossary enforcement warnings,
// pending-request queue with timeout/cancel/
// retry on the caller clock, host-fed offline
// dictionary packs with exact/prefix/fuzzy
// lookup, history/favorites, and glossary
// export. Pending source text never snapshots;
// sensitive text never enters history.
var TranslatorDictionary = (function () {
  var MAX_TEXT = 8192, MAX_PENDING = 32;
  var MAX_HISTORY = 200, MAX_GLOSSARY = 512;
  var MAX_PACKS = 32, MAX_ENTRIES = 8192;
  var MAX_ALTERNATIVES = 8, MAX_SEGMENTS = 128;
  var LANG_RE = /^[a-z]{2,3}(-[a-z]{4})?(-[a-z]{2}|-[0-9]{3})?$/;
  var POS = ["noun", "verb", "adjective", "adverb",
    "pronoun", "preposition", "conjunction",
    "interjection", "phrase", "other"];
  var SCRIPTS = [
    ["latin", 65, 591], ["greek", 880, 1023],
    ["cyrillic", 1024, 1279],
    ["hebrew", 1424, 1535], ["arabic", 1536, 1791],
    ["devanagari", 2304, 2431],
    ["thai", 3584, 3711],
    ["hangul", 44032, 55215],
    ["cjk", 19968, 40959],
    ["hiragana", 12352, 12447],
    ["katakana", 12448, 12543]];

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
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // checkLang: checks the lang.
  function checkLang(v) {
    var lang = oneLine(v, 16).toLowerCase();
    return LANG_RE.test(lang) ? lang : null;
  }
  // placeholders: returns the placeholders.
  function placeholders(text) {
    var out = [], seen = Object.create(null);
    var re = /\{[a-zA-Z0-9_]+\}|%[0-9]*\$?[sdif]|https?:\/\/[^\s]+|[0-9]+(?:[.,][0-9]+)?/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (!seen[m[0]]) {
        seen[m[0]] = true;
        out.push(m[0]);
      }
      if (out.length >= 64) break;
    }
    return out;
  }
  // editDistance: returns the edit distance.
  function editDistance(a, b, cap) {
    if (Math.abs(a.length - b.length) > cap)
      return cap + 1;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i], best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1,
          prev[j - 1] +
            (a.charAt(i - 1) === b.charAt(j - 1)
              ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // checkEntry: checks the entry.
  function checkEntry(raw) {
    if (!isObj(raw)) return null;
    var term = oneLine(raw.term, 128);
    if (!term || !Array.isArray(raw.senses) ||
        !raw.senses.length || raw.senses.length > 16)
      return null;
    var senses = [];
    for (var i = 0; i < raw.senses.length; i++) {
      var s = raw.senses[i];
      if (!isObj(s)) return null;
      var def = oneLine(s.definition, 512);
      if (!def) return null;
      senses.push({
        pos: POS.indexOf(s.pos) >= 0 ? s.pos : "other",
        definition: def,
        example: oneLine(s.example, 256) || null,
        synonyms: Array.isArray(s.synonyms)
          ? s.synonyms.slice(0, 16)
              .map(function (x) {
                return oneLine(x, 64);
              }).filter(Boolean) : [] });
    }
    return { term: term, senses: senses,
      pronunciation: oneLine(raw.pronunciation, 128)
        || null,
      frequency: clamp(Math.floor(
        num(raw.frequency) || 0), 0, 1000000) };
  }

  // createTranslatorDictionary: creates the translator dictionary model
  // with validated state and intents.
  function createTranslatorDictionary(opts) {
    opts = isObj(opts) ? opts : {};
    var historyEnabled = opts.history !== false;
    var pending = [], history = [], glossary = [];
    var packs = [], seq = 0;
    var settings = {
      sourceLang: checkLang(opts.sourceLang) || "auto",
      targetLang: checkLang(opts.targetLang) || "en",
      timeoutMs: clamp(Math.floor(
        num(opts.timeoutMs) || 30000), 1000, 600000) };
    var stats = { requests: 0, results: 0,
      lookups: 0, historyOps: 0, glossaryOps: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "translate-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // detectScript: detects the script.
    function detectScript(text) {
      var counts = {}, total = 0, i, j;
      for (i = 0; i < text.length; i++) {
        var cp = text.charCodeAt(i);
        for (j = 0; j < SCRIPTS.length; j++) {
          if (cp >= SCRIPTS[j][1] &&
              cp <= SCRIPTS[j][2]) {
            counts[SCRIPTS[j][0]] =
              (counts[SCRIPTS[j][0]] || 0) + 1;
            total++;
            break;
          }
        }
      }
      var best = null, bestCount = 0;
      Object.keys(counts).sort().forEach(function (k) {
        if (counts[k] > bestCount) {
          best = k; bestCount = counts[k];
        }
      });
      return { script: best, letters: total,
        sharePermille: total
          ? Math.round(bestCount * 1000 / total) : 0,
        heuristic: true };
    }
    // segments: returns the segments.
    function segments(text) {
      var flat = text.replace(/\r\n/g, "\n");
      var parts = [], start = 0, i;
      for (i = 0; i < flat.length; i++) {
        var ch = flat.charAt(i);
        var ender = ".!?。！？".indexOf(ch) >= 0;
        var para = ch === "\n" &&
          flat.charAt(i + 1) === "\n";
        if ((ender && /\s/.test(
              flat.charAt(i + 1) || " ")) || para) {
          parts.push(flat.slice(start,
            para ? i : i + 1));
          start = para ? i + 2 : i + 1;
          if (para) i++;
        }
      }
      parts.push(flat.slice(start));
      return parts.map(function (s) {
        return s.replace(/^\s+|\s+$/g, "");
      }).filter(Boolean).slice(0, MAX_SEGMENTS);
    }
    // glossaryFor: returns the glossary for.
    function glossaryFor(source, target) {
      return glossary.filter(function (g) {
        return g.sourceLang === source &&
          g.targetLang === target;
      });
    }
    // request: requests.
    function request(raw) {
      raw = isObj(raw) ? raw : {};
      var text = cleanText(raw.text, MAX_TEXT + 1);
      if (!text.replace(/\s/g, ""))
        return invalid("empty-text", null, raw.nowMs);
      if (text.length > MAX_TEXT)
        return invalid("text-too-long", null,
          raw.nowMs);
      var source = raw.sourceLang === "auto" ||
          raw.sourceLang === undefined
        ? settings.sourceLang
        : checkLang(raw.sourceLang);
      if (source !== "auto" && !source)
        return invalid("bad-source-lang",
          raw.sourceLang, raw.nowMs);
      var target = raw.targetLang === undefined
        ? settings.targetLang
        : checkLang(raw.targetLang);
      if (!target)
        return invalid("bad-target-lang",
          raw.targetLang, raw.nowMs);
      if (source !== "auto" && source === target)
        return invalid("same-language", source,
          raw.nowMs);
      if (pending.length >= MAX_PENDING)
        return invalid("queue-full", null, raw.nowMs);
      var detected = detectScript(text);
      var segs = segments(text);
      seq++;
      var job = { id: "tr-" + seq, text: text,
        sourceLang: source, targetLang: target,
        sensitive: !!raw.sensitive,
        attempts: 1,
        deadlineMs: num(raw.nowMs) !== null
          ? raw.nowMs + settings.timeoutMs : null,
        placeholders: placeholders(text),
        segments: segs.length };
      pending.push(job);
      stats.requests++;
      return { ok: true, requestId: job.id,
        detected: detected, segments: segs,
        placeholders: job.placeholders,
        glossary: glossaryFor(
          source === "auto" ? "" : source, target)
          .filter(function (g) {
            return text.toLowerCase()
              .indexOf(g.source.toLowerCase()) >= 0;
          }),
        intents: [{ type: "translate-request",
          requestId: job.id, sourceLang: source,
          targetLang: target, chars: text.length,
          segments: segs.length,
          script: detected.script,
          sensitive: job.sensitive,
          atMs: num(raw.nowMs) }] };
    }
    // report: reports.
    function report(raw) {
      raw = isObj(raw) ? raw : {};
      var at = -1;
      pending.forEach(function (p, i) {
        if (p.id === raw.requestId) at = i;
      });
      if (at < 0)
        return invalid("unknown-request",
          raw.requestId, raw.nowMs);
      var job = pending[at];
      if (raw.action === "cancel" ||
          raw.action === "timeout") {
        pending.splice(at, 1);
        stats.results++;
        return { ok: true, requestId: job.id,
          state: raw.action === "cancel"
            ? "cancelled" : "timed-out",
          intents: [{ type: "translate-result",
            requestId: job.id,
            state: raw.action === "cancel"
              ? "cancelled" : "timed-out",
            targetLang: job.targetLang,
            warnings: 0, atMs: num(raw.nowMs) }] };
      }
      if (raw.action === "fail") {
        if (job.attempts < 3 && raw.retry) {
          job.attempts++;
          job.deadlineMs = num(raw.nowMs) !== null
            ? raw.nowMs + settings.timeoutMs : null;
          stats.results++;
          return { ok: true, requestId: job.id,
            state: "retry", attempts: job.attempts,
            intents: [{ type: "translate-request",
              requestId: job.id,
              sourceLang: job.sourceLang,
              targetLang: job.targetLang,
              chars: job.text.length,
              segments: job.segments,
              script: null,
              sensitive: job.sensitive,
              atMs: num(raw.nowMs) }] };
        }
        pending.splice(at, 1);
        stats.results++;
        return { ok: true, requestId: job.id,
          state: "failed",
          error: oneLine(raw.error, 128) ||
            "host-failed",
          intents: [{ type: "translate-result",
            requestId: job.id, state: "failed",
            targetLang: job.targetLang, warnings: 0,
            atMs: num(raw.nowMs) }] };
      }
      var translated = cleanText(raw.translated,
        MAX_TEXT * 2);
      if (!translated.replace(/\s/g, ""))
        return invalid("empty-translation", job.id,
          raw.nowMs);
      var confidence = num(raw.confidence);
      if (confidence !== null &&
          (confidence < 0 || confidence > 1))
        return invalid("bad-confidence", job.id,
          raw.nowMs);
      var alternatives = Array.isArray(raw.alternatives)
        ? raw.alternatives.slice(0, MAX_ALTERNATIVES)
            .map(function (a) {
              return cleanText(a, MAX_TEXT);
            }).filter(function (a) {
              return !!a.replace(/\s/g, "");
            }) : [];
      var warnings = [];
      job.placeholders.forEach(function (ph) {
        if (translated.indexOf(ph) < 0)
          warnings.push({ code: "placeholder-lost",
            placeholder: ph });
      });
      glossaryFor(job.sourceLang, job.targetLang)
        .forEach(function (g) {
          if (job.text.toLowerCase()
                .indexOf(g.source.toLowerCase()) >= 0 &&
              translated.toLowerCase()
                .indexOf(g.target.toLowerCase()) < 0)
            warnings.push({ code: "glossary-missed",
              source: g.source, target: g.target });
        });
      if (confidence !== null && confidence < 0.5)
        warnings.push({ code: "low-confidence",
          confidence: confidence });
      pending.splice(at, 1);
      var entry = null;
      if (historyEnabled && !job.sensitive) {
        seq++;
        entry = { id: "trh-" + seq,
          sourceLang: job.sourceLang,
          targetLang: job.targetLang,
          source: job.text, translated: translated,
          favorite: false, atMs: num(raw.nowMs) };
        history.unshift(entry);
        if (history.length > MAX_HISTORY)
          history.splice(MAX_HISTORY);
      }
      stats.results++;
      return { ok: true, requestId: job.id,
        state: "done", translated: translated,
        alternatives: alternatives,
        detectedLang: checkLang(raw.detectedLang),
        confidence: confidence, warnings: warnings,
        historyId: entry ? entry.id : null,
        intents: [{ type: "translate-result",
          requestId: job.id, state: "done",
          targetLang: job.targetLang,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(raw) {
      raw = isObj(raw) ? raw : {};
      var now = num(raw.nowMs);
      if (now === null)
        return invalid("bad-clock", null, raw.nowMs);
      var expired = pending.filter(function (p) {
        return p.deadlineMs !== null &&
          now >= p.deadlineMs;
      });
      expired.forEach(function (p) {
        pending.splice(pending.indexOf(p), 1);
      });
      return { ok: true, expired: expired.map(
          function (p) { return p.id; }),
        pending: pending.length,
        intents: expired.map(function (p) {
          return { type: "translate-result",
            requestId: p.id, state: "timed-out",
            targetLang: p.targetLang, warnings: 0,
            atMs: now };
        }) };
    }
    // dictionary: returns the dictionary.
    function dictionary(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "lookup";
      if (action === "add-pack") {
        var lang = checkLang(raw.lang);
        if (!lang || !Array.isArray(raw.entries) ||
            raw.entries.length > MAX_ENTRIES)
          return invalid("bad-pack", raw.lang,
            raw.nowMs);
        if (packs.length >= MAX_PACKS)
          return invalid("packs-full", lang, raw.nowMs);
        var entries = [], seen = Object.create(null);
        for (var i = 0; i < raw.entries.length; i++) {
          var e = checkEntry(raw.entries[i]);
          if (!e)
            return invalid("bad-entry:" + i, lang,
              raw.nowMs);
          var key = e.term.toLowerCase();
          if (seen[key])
            return invalid("duplicate-term:" + e.term,
              e.term, raw.nowMs);
          seen[key] = true;
          entries.push(e);
        }
        var pack = { id: oneLine(raw.id, 64) ||
            "pack-" + (packs.length + 1),
          lang: lang,
          name: oneLine(raw.name, 96) || lang,
          license: oneLine(raw.license, 64) ||
            "unknown",
          entries: entries };
        if (packs.some(function (p) {
              return p.id === pack.id;
            }))
          return invalid("duplicate-pack", pack.id,
            raw.nowMs);
        packs.push(pack);
        stats.lookups++;
        return { ok: true, action: action,
          packId: pack.id, lang: lang,
          entries: entries.length,
          intents: [{ type: "dictionary-lookup",
            action: action, lang: lang,
            query: null, results: entries.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "remove-pack") {
        var before = packs.length;
        packs = packs.filter(function (p) {
          return p.id !== raw.id;
        });
        if (packs.length === before)
          return invalid("unknown-pack", raw.id,
            raw.nowMs);
        stats.lookups++;
        return { ok: true, action: action,
          packId: raw.id, packs: packs.length,
          intents: [{ type: "dictionary-lookup",
            action: action, lang: null, query: null,
            results: 0, atMs: num(raw.nowMs) }] };
      }
      if (action !== "lookup")
        return invalid("bad-action", action, raw.nowMs);
      var query = oneLine(raw.query, 128);
      if (!query)
        return invalid("empty-query", null, raw.nowMs);
      var wantLang = raw.lang ? checkLang(raw.lang)
        : null;
      if (raw.lang && !wantLang)
        return invalid("bad-lang", raw.lang, raw.nowMs);
      var q = query.toLowerCase(), results = [];
      packs.forEach(function (p) {
        if (wantLang && p.lang !== wantLang) return;
        p.entries.forEach(function (e) {
          var term = e.term.toLowerCase();
          var kind = null, distance = 0;
          if (term === q) kind = "exact";
          else if (term.indexOf(q) === 0 &&
              q.length >= 2) kind = "prefix";
          else if (q.length >= 4) {
            distance = editDistance(q, term, 2);
            if (distance <= 2) kind = "fuzzy";
          }
          if (kind)
            results.push({ packId: p.id, lang: p.lang,
              match: kind, distance: distance,
              entry: clone(e) });
        });
      });
      var rank = { exact: 0, prefix: 1, fuzzy: 2 };
      results.sort(function (a, b) {
        return rank[a.match] - rank[b.match] ||
          a.distance - b.distance ||
          b.entry.frequency - a.entry.frequency ||
          (a.entry.term < b.entry.term ? -1 : 1);
      });
      results = results.slice(0, clamp(Math.floor(
        num(raw.limit) || 20), 1, 100));
      stats.lookups++;
      return { ok: true, action: action, query: query,
        results: results,
        intents: [{ type: "dictionary-lookup",
          action: action, lang: wantLang,
          query: query, results: results.length,
          atMs: num(raw.nowMs) }] };
    }
    // historyOp: returns the history op.
    function historyOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "clear") {
        if (!raw.confirm)
          return invalid("confirm-required", action,
            raw.nowMs);
        history = history.filter(function (h) {
          return h.favorite && !raw.includeFavorites;
        });
      } else if (action === "favorite" ||
          action === "remove") {
        var at = -1;
        history.forEach(function (h, i) {
          if (h.id === raw.id) at = i;
        });
        if (at < 0)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        if (action === "favorite")
          history[at].favorite =
            !history[at].favorite;
        else history.splice(at, 1);
      } else if (action === "settings") {
        if (raw.sourceLang === "auto" ||
            checkLang(raw.sourceLang))
          settings.sourceLang = raw.sourceLang === "auto"
            ? "auto" : checkLang(raw.sourceLang);
        if (checkLang(raw.targetLang))
          settings.targetLang =
            checkLang(raw.targetLang);
        if (typeof raw.history === "boolean")
          historyEnabled = raw.history;
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var query = oneLine(raw.query, 128).toLowerCase();
      var entries = history.filter(function (h) {
        return !query ||
          h.source.toLowerCase().indexOf(query) >= 0 ||
          h.translated.toLowerCase()
            .indexOf(query) >= 0;
      });
      stats.historyOps++;
      return { ok: true, action: action,
        entries: clone(entries),
        total: history.length,
        settings: clone(settings),
        historyEnabled: historyEnabled,
        intents: [{ type: "translate-history",
          action: action, entries: history.length,
          favorites: history.filter(function (h) {
            return h.favorite;
          }).length,
          atMs: num(raw.nowMs) }] };
    }
    // glossaryOp: returns the glossary op.
    function glossaryOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "add") {
        var sourceLang = checkLang(raw.sourceLang);
        var targetLang = checkLang(raw.targetLang);
        var source = oneLine(raw.source, 128);
        var target = oneLine(raw.target, 128);
        if (!sourceLang || !targetLang || !source ||
            !target || sourceLang === targetLang)
          return invalid("bad-glossary-entry", source,
            raw.nowMs);
        if (glossary.length >= MAX_GLOSSARY)
          return invalid("glossary-full", source,
            raw.nowMs);
        var dup = glossary.some(function (g) {
          return g.sourceLang === sourceLang &&
            g.targetLang === targetLang &&
            g.source.toLowerCase() ===
              source.toLowerCase();
        });
        if (dup)
          return invalid("duplicate-glossary", source,
            raw.nowMs);
        glossary.push({ sourceLang: sourceLang,
          targetLang: targetLang, source: source,
          target: target,
          note: oneLine(raw.note, 256) || null });
        glossary.sort(function (a, b) {
          return a.sourceLang < b.sourceLang ? -1
            : a.sourceLang > b.sourceLang ? 1
            : (a.source < b.source ? -1 : 1);
        });
      } else if (action === "remove") {
        var before = glossary.length;
        glossary = glossary.filter(function (g) {
          return !(g.sourceLang === raw.sourceLang &&
            g.targetLang === raw.targetLang &&
            g.source === raw.source);
        });
        if (glossary.length === before)
          return invalid("unknown-glossary",
            raw.source, raw.nowMs);
      } else if (action === "export") {
        var format = raw.format || "tsv";
        var text;
        if (format === "tsv") {
          text = glossary.map(function (g) {
            return [g.sourceLang, g.targetLang,
              g.source, g.target].join("\t");
          }).join("\n") + (glossary.length ? "\n" : "");
        } else if (format === "json") {
          text = JSON.stringify(glossary, null, 2) +
            "\n";
        } else {
          return invalid("bad-format", format,
            raw.nowMs);
        }
        stats.glossaryOps++;
        return { ok: true, action: action,
          format: format, text: text,
          entries: glossary.length,
          intents: [{ type: "translate-glossary",
            action: action, entries: glossary.length,
            length: text.length,
            atMs: num(raw.nowMs) }] };
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.glossaryOps++;
      return { ok: true, action: action,
        entries: clone(glossary),
        intents: [{ type: "translate-glossary",
          action: action, entries: glossary.length,
          length: 0, atMs: num(raw.nowMs) }] };
    }
    return {
      request: request,
      report: report,
      tick: tick,
      dictionary: dictionary,
      historyOp: historyOp,
      glossaryOp: glossaryOp,
      detectScript: detectScript,
      // view: builds the read-only view of the current state.
      // UI: translator dictionary surface descriptor/view.
      view: function () {
        return { pending: pending.map(function (p) {
            return { id: p.id,
              sourceLang: p.sourceLang,
              targetLang: p.targetLang,
              chars: p.text.length,
              attempts: p.attempts,
              deadlineMs: p.deadlineMs };
          }),
          history: clone(history),
          glossary: clone(glossary),
          packs: packs.map(function (p) {
            return { id: p.id, lang: p.lang,
              name: p.name, license: p.license,
              entries: p.entries.length };
          }),
          settings: clone(settings),
          historyEnabled: historyEnabled,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: translator dictionary surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "translator-dictionary",
          children: [{ kind: "col", children: [
            { kind: "label", label: settings.sourceLang +
              " -> " + settings.targetLang + ", " +
              pending.length + " pending, " +
              packs.length + " dictionary packs" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // Packs are host-fed data: metadata only, the
        // host re-feeds entries (needsPacks). Pending
        // source text never snapshots.
        return { version: 1, history: clone(history),
          glossary: clone(glossary),
          packMeta: packs.map(function (p) {
            return { id: p.id, lang: p.lang,
              name: p.name, license: p.license,
              entries: p.entries.length };
          }),
          settings: clone(settings),
          historyEnabled: historyEnabled, seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.history) ||
            snap.history.length > MAX_HISTORY ||
            !Array.isArray(snap.glossary) ||
            snap.glossary.length > MAX_GLOSSARY)
          return { ok: false, error: "bad-snapshot" };
        var nextHistory = [], i;
        for (i = 0; i < snap.history.length; i++) {
          var h = snap.history[i];
          if (!isObj(h) ||
              typeof h.source !== "string" ||
              typeof h.translated !== "string")
            return { ok: false,
              error: "bad-snapshot" };
          nextHistory.push({ id: oneLine(h.id, 32) ||
              "trh-" + (i + 1),
            sourceLang: checkLang(h.sourceLang) ||
              "auto",
            targetLang: checkLang(h.targetLang) || "en",
            source: cleanText(h.source, MAX_TEXT),
            translated: cleanText(h.translated,
              MAX_TEXT * 2),
            favorite: !!h.favorite,
            atMs: num(h.atMs) });
        }
        var nextGlossary = [];
        for (i = 0; i < snap.glossary.length; i++) {
          var g = snap.glossary[i];
          if (!isObj(g) || !checkLang(g.sourceLang) ||
              !checkLang(g.targetLang) ||
              !oneLine(g.source, 128) ||
              !oneLine(g.target, 128))
            return { ok: false,
              error: "bad-snapshot" };
          nextGlossary.push({
            sourceLang: checkLang(g.sourceLang),
            targetLang: checkLang(g.targetLang),
            source: oneLine(g.source, 128),
            target: oneLine(g.target, 128),
            note: oneLine(g.note, 256) || null });
        }
        history = nextHistory;
        glossary = nextGlossary;
        pending = [];
        packs = [];
        if (isObj(snap.settings)) {
          settings.sourceLang =
            snap.settings.sourceLang === "auto"
              ? "auto"
              : checkLang(snap.settings.sourceLang) ||
                "auto";
          settings.targetLang =
            checkLang(snap.settings.targetLang) || "en";
          settings.timeoutMs = clamp(Math.floor(
            num(snap.settings.timeoutMs) || 30000),
            1000, 600000);
        }
        historyEnabled = snap.historyEnabled !== false;
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, entries: history.length,
          needsPacks: Array.isArray(snap.packMeta)
            ? snap.packMeta.length : 0 };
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
  return { createTranslatorDictionary:
    createTranslatorDictionary };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TranslatorDictionary;
if (typeof globalThis !== "undefined")
  globalThis.TranslatorDictionary =
    TranslatorDictionary;
