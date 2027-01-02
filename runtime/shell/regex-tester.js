// Regex tester model (tok-ui 0.99.66): pure
// JS, ES5, require()s nothing. Pattern/subject
// state, match/group inspection, replace and
// split previews, saved library, assertion cases
// and literal export for JS/Python/Rust.
//
// SAFETY is the point: a host JS engine cannot
// interrupt a running RegExp, so catastrophic
// shapes are refused BEFORE compile -- nested
// quantifiers ((a+)+, (.*)*), quantified groups
// whose alternation branches share a prefix, and
// backreferences -- each refused by name. Caps:
// pattern, subject, matches (named when cut),
// library and cases. Subject and results never
// snapshot; pattern/flags/library/cases do.
var RegexTester = (function () {
  var MAX_PATTERN = 512, MAX_SUBJECT = 65536;
  var MAX_MATCHES = 1000, MAX_LIBRARY = 64;
  var MAX_CASES = 64, MAX_HISTORY = 32;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var FLAG_RE = /^[imsu]*$/;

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
  // cleanFlags: returns the clean flags.
  function cleanFlags(raw) {
    if (raw === undefined || raw === null)
      return "";
    if (typeof raw !== "string" ||
        !FLAG_RE.test(raw))
      return null;
    var seen = {}, out = "";
    // Canonical order i,m,s,u; duplicates dropped.
    "imsu".split("").forEach(function (f) {
      if (raw.indexOf(f) >= 0 && !seen[f]) {
        seen[f] = 1; out += f;
      }
    });
    return out;
  }
  // Preflight: name the dangerous shape instead of
  // hanging the host. Conservative on purpose --
  // a refused pattern can be rewritten; a hung
  // shell cannot be un-hung from inside JS.
  function dangerIn(pattern) {
    if (/\\[1-9]|\\k</.test(pattern))
      return "backreference";
    // Quantified group whose body ends in a
    // quantifier: (a+)+, (\w*)*, ([a-z]+){2,}
    if (/\((?:\?[:=!<][^)]*)?[^)]*[+*](?:\?)?\)[+*{]/
        .test(pattern))
      return "nested-quantifier";
    // (.*)+ / (.+)* anywhere.
    if (/\(\.[+*]\)[+*]/.test(pattern))
      return "nested-quantifier";
    // Quantified alternation sharing a first
    // literal char: (a|ab)+, (foo|foobar)*
    var alt = /\((?:\?:)?([A-Za-z0-9]+)\|([A-Za-z0-9]+)(?:\|[^)]*)?\)[+*{]/
      .exec(pattern);
    if (alt && (alt[1].indexOf(alt[2]) === 0 ||
        alt[2].indexOf(alt[1]) === 0))
      return "overlapping-alternation";
    // Adjacent unbounded wildcards: .*.* or .+.+
    if (/\.[+*]\??\.[+*]/.test(pattern))
      return "adjacent-wildcards";
    return null;
  }
  // Token explanation: enough to teach, capped.
  function explain(pattern) {
    var tokens = [], i = 0;
    // push: pushes.
    function push(kind, text, note) {
      if (tokens.length < 128)
        tokens.push({ kind: kind, text: text,
          note: note });
    }
    while (i < pattern.length) {
      var c = pattern.charAt(i);
      if (c === "\\" && i + 1 < pattern.length) {
        var e = pattern.slice(i, i + 2);
        var notes = { "\\d": "digit", "\\D": "non-digit",
          "\\w": "word char", "\\W": "non-word char",
          "\\s": "whitespace", "\\S": "non-whitespace",
          "\\b": "word boundary", "\\B": "non-boundary",
          "\\n": "newline", "\\t": "tab" };
        push("escape", e, notes[e] || "escaped " +
          pattern.charAt(i + 1));
        i += 2;
      } else if (c === "[") {
        var close = pattern.indexOf("]", i + 1);
        if (close < 0) close = pattern.length - 1;
        push("class", pattern.slice(i, close + 1),
          pattern.charAt(i + 1) === "^"
            ? "negated character class"
            : "character class");
        i = close + 1;
      } else if (c === "(") {
        var named = /^\(\?<([A-Za-z][A-Za-z0-9_]*)>/
          .exec(pattern.slice(i));
        if (named) {
          push("group", named[0],
            "named capture " + named[1]);
          i += named[0].length;
        } else if (pattern.slice(i, i + 3) === "(?:") {
          push("group", "(?:", "non-capturing group");
          i += 3;
        } else if (pattern.slice(i, i + 3) === "(?=") {
          push("group", "(?=", "lookahead");
          i += 3;
        } else if (pattern.slice(i, i + 3) === "(?!") {
          push("group", "(?!", "negative lookahead");
          i += 3;
        } else {
          push("group", "(", "capturing group");
          i++;
        }
      } else if (c === ")") {
        push("group-end", ")", "end group"); i++;
      } else if (c === "|") {
        push("alternation", "|", "or"); i++;
      } else if (c === "^" || c === "$") {
        push("anchor", c, c === "^"
          ? "start (line with m)" : "end (line with m)");
        i++;
      } else if (c === ".") {
        push("any", ".", "any char (newline with s)");
        i++;
      } else if ("+*?".indexOf(c) >= 0) {
        var lazy = pattern.charAt(i + 1) === "?";
        push("quantifier", c + (lazy ? "?" : ""),
          (c === "+" ? "one or more"
            : c === "*" ? "zero or more" : "optional") +
            (lazy ? ", lazy" : ", greedy"));
        i += lazy ? 2 : 1;
      } else if (c === "{") {
        var q = /^\{\d+(,\d*)?\}\??/
          .exec(pattern.slice(i));
        if (q) {
          push("quantifier", q[0], "bounded repeat");
          i += q[0].length;
        } else {
          push("literal", c, "literal {"); i++;
        }
      } else {
        push("literal", c, "literal " + c); i++;
      }
    }
    return tokens;
  }
  // groupNames: groups the names.
  function groupNames(pattern) {
    var names = [], re = /\(\?<([A-Za-z][A-Za-z0-9_]*)>/g;
    var m;
    while ((m = re.exec(pattern)) !== null)
      names.push(m[1]);
    return names;
  }
  // compile: compiles.
  function compile(pattern, flags) {
    try {
      return { re: new RegExp(pattern,
        flags + "g") };
    } catch (e) {
      return { error: "bad-pattern" };
    }
  }
  // runMatches: runs the matches.
  function runMatches(pattern, flags, subject) {
    var built = compile(pattern, flags);
    if (built.error) return built;
    var re = built.re, matches = [], m;
    var truncated = false;
    while ((m = re.exec(subject)) !== null) {
      if (matches.length >= MAX_MATCHES) {
        truncated = true; break;
      }
      var before = subject.slice(0, m.index);
      var line = before.split("\n").length;
      var col = m.index -
        (before.lastIndexOf("\n") + 1) + 1;
      var groups = [];
      for (var g = 1; g < m.length; g++)
        groups.push(m[g] === undefined
          ? null : m[g]);
      var named = {};
      if (m.groups)
        Object.keys(m.groups).forEach(function (k) {
          named[k] = m.groups[k] === undefined
            ? null : m.groups[k];
        });
      matches.push({ index: m.index,
        end: m.index + m[0].length,
        text: m[0], line: line, col: col,
        groups: groups, named: named });
      if (m[0].length === 0) re.lastIndex++;
      if (re.lastIndex > subject.length) break;
    }
    return { matches: matches,
      truncated: truncated };
  }

  // createRegexTester: creates the regex tester model with validated
  // state and intents.
  function createRegexTester(opts) {
    opts = isObj(opts) ? opts : {};
    var pattern = "", flags = "", subject = "";
    var library = [], libById = Object.create(null);
    var cases = [], history = [];
    var lastResult = null;
    var stats = { tests: 0, replaces: 0,
      refusals: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      if (code.indexOf("dangerous") === 0)
        stats.refusals++;
      return { ok: false, error: code,
        intents: [{ type: "regex-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // checkPattern: checks the pattern.
    function checkPattern(p, f) {
      if (typeof p !== "string" || !p)
        return "bad-pattern";
      if (p.length > MAX_PATTERN)
        return "pattern-full";
      if (f === null) return "bad-flags";
      var danger = dangerIn(p);
      if (danger) return "dangerous-" + danger;
      var built = compile(p, f);
      if (built.error) return built.error;
      return null;
    }
    // setPattern: sets the pattern.
    function setPattern(raw) {
      raw = isObj(raw) ? raw : {};
      var p = raw.pattern === undefined
        ? pattern : raw.pattern;
      var f = raw.flags === undefined
        ? flags : cleanFlags(raw.flags);
      var bad = checkPattern(p, f);
      if (bad) return invalid(bad, p, raw.nowMs);
      if (raw.subject !== undefined) {
        if (typeof raw.subject !== "string" ||
            raw.subject.length > MAX_SUBJECT)
          return invalid("subject-full", null,
            raw.nowMs);
        subject = raw.subject;
      }
      pattern = p; flags = f;
      history.unshift({ pattern: pattern,
        flags: flags });
      if (history.length > MAX_HISTORY)
        history.length = MAX_HISTORY;
      return { ok: true, pattern: pattern,
        flags: flags, explain: explain(pattern),
        groupNames: groupNames(pattern),
        intents: [{ type: "regex-pattern",
          pattern: pattern, flags: flags,
          groups: groupNames(pattern).length,
          atMs: num(raw.nowMs) }] };
    }
    // test: returns the test.
    function test(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.pattern !== undefined ||
          raw.flags !== undefined ||
          raw.subject !== undefined) {
        var set = setPattern(raw);
        if (!set.ok) return set;
      }
      if (!pattern)
        return invalid("bad-pattern", null,
          raw.nowMs);
      var subj = raw.subject === undefined
        ? subject : raw.subject;
      var result = runMatches(pattern, flags, subj);
      if (result.error)
        return invalid(result.error, pattern,
          raw.nowMs);
      lastResult = result;
      stats.tests++;
      var caseResults = cases.map(function (c) {
        var r = runMatches(pattern, flags, c.subject);
        var count = r.matches ? r.matches.length : 0;
        var pass = c.expect === "match"
          ? count > 0
          : c.expect === "no-match" ? count === 0
          : count === c.count;
        return { id: c.id, pass: pass, count: count };
      });
      return { ok: true, pattern: pattern,
        flags: flags, matches: result.matches,
        truncated: result.truncated,
        cases: caseResults,
        casesPassed: caseResults.filter(
          function (c) { return c.pass; }).length,
        intents: [{ type: "regex-test",
          pattern: pattern, flags: flags,
          matches: result.matches.length,
          truncated: result.truncated,
          casesPassed: caseResults.filter(
            function (c) { return c.pass; }).length,
          cases: caseResults.length,
          atMs: num(raw.nowMs) }] };
    }
    // replace: replaces.
    function replace(raw) {
      raw = isObj(raw) ? raw : {};
      if (typeof raw.replacement !== "string" ||
          raw.replacement.length > 4096)
        return invalid("bad-replacement", null,
          raw.nowMs);
      if (!pattern)
        return invalid("bad-pattern", null,
          raw.nowMs);
      // $n / $<name> must name a real group.
      var probe = compile(pattern, flags);
      var groupCount = new RegExp(pattern + "|")
        .exec("").length - 1;
      var names = groupNames(pattern);
      var refRe = /\$(\d+|<([A-Za-z][A-Za-z0-9_]*)>)/g;
      var rm;
      while ((rm = refRe.exec(raw.replacement)) !==
          null) {
        if (rm[2] && names.indexOf(rm[2]) < 0)
          return invalid("unknown-group:" + rm[2],
            raw.replacement, raw.nowMs);
        if (!rm[2] && +rm[1] > groupCount)
          return invalid("unknown-group:" + rm[1],
            raw.replacement, raw.nowMs);
      }
      var subj = typeof raw.subject === "string"
        ? raw.subject.slice(0, MAX_SUBJECT)
        : subject;
      var count = runMatches(pattern, flags, subj)
        .matches.length;
      var text = subj.replace(
        compile(pattern, flags).re, raw.replacement);
      var split = subj.split(
        compile(pattern, flags).re).slice(0, 512);
      stats.replaces++;
      return { ok: true, text: text, count: count,
        split: split,
        intents: [{ type: "regex-replace",
          pattern: pattern, flags: flags,
          count: count, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // libraryAction: returns the library action.
    function libraryAction(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action;
      if (action === "save") {
        if (!ID_RE.test(raw.id || ""))
          return invalid("bad-entry", raw.id,
            raw.nowMs);
        var p = raw.pattern === undefined
          ? pattern : raw.pattern;
        var f = raw.flags === undefined
          ? flags : cleanFlags(raw.flags);
        var bad = checkPattern(p, f);
        if (bad) return invalid(bad, p, raw.nowMs);
        if (!libById[raw.id] &&
            library.length >= MAX_LIBRARY)
          return invalid("library-full", raw.id,
            raw.nowMs);
        var entry = { id: raw.id,
          label: cleanText(raw.label, 64) || raw.id,
          pattern: p, flags: f };
        if (libById[entry.id])
          library[library.indexOf(
            libById[entry.id])] = entry;
        else library.push(entry);
        libById[entry.id] = entry;
        return { ok: true, entry: clone(entry),
          intents: [{ type: "regex-library",
            entryId: entry.id, action: "save",
            entries: library.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "load") {
        var found = libById[raw.id];
        if (!found)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        pattern = found.pattern;
        flags = found.flags;
        return { ok: true, entry: clone(found),
          pattern: pattern, flags: flags,
          intents: [{ type: "regex-library",
            entryId: found.id, action: "load",
            entries: library.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "remove") {
        var gone = libById[raw.id];
        if (!gone)
          return invalid("unknown-entry", raw.id,
            raw.nowMs);
        library.splice(library.indexOf(gone), 1);
        delete libById[raw.id];
        return { ok: true, entryId: raw.id,
          intents: [{ type: "regex-library",
            entryId: raw.id, action: "remove",
            entries: library.length,
            atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }
    // caseAction: returns the case action.
    function caseAction(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.action === "clear") {
        cases = [];
        return { ok: true, cases: 0,
          intents: [{ type: "regex-case",
            caseId: null, action: "clear", cases: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (!ID_RE.test(raw.id || "") ||
          typeof raw.subject !== "string" ||
          raw.subject.length > 4096 ||
          ["match", "no-match", "count"]
            .indexOf(raw.expect) < 0)
        return invalid("bad-case", raw.id, raw.nowMs);
      var existing = -1;
      cases.forEach(function (c, i) {
        if (c.id === raw.id) existing = i;
      });
      if (existing < 0 && cases.length >= MAX_CASES)
        return invalid("cases-full", raw.id,
          raw.nowMs);
      var entry = { id: raw.id, subject: raw.subject,
        expect: raw.expect,
        count: Math.max(0, Math.floor(
          num(raw.count) || 0)) };
      if (existing >= 0) cases[existing] = entry;
      else cases.push(entry);
      return { ok: true, caseId: entry.id,
        cases: cases.length,
        intents: [{ type: "regex-case",
          caseId: entry.id, action: "upsert",
          cases: cases.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportLiteral: exports the literal.
    function exportLiteral(raw) {
      raw = isObj(raw) ? raw : {};
      if (!pattern)
        return invalid("bad-pattern", null,
          raw.nowMs);
      var target = raw.target || "js";
      if (["js", "python", "rust"]
          .indexOf(target) < 0)
        return invalid("bad-target", target,
          raw.nowMs);
      var text, notes = [];
      if (target === "js") {
        text = "/" + pattern.replace(/\//g, "\\/") +
          "/" + flags + "g";
      } else if (target === "python") {
        var pyFlags = flags.split("").map(
          function (f) {
            return { i: "re.IGNORECASE",
              m: "re.MULTILINE", s: "re.DOTALL",
              u: null }[f];
          }).filter(Boolean);
        if (flags.indexOf("u") >= 0)
          notes.push("u flag is Python default");
        text = "re.compile(r\"" +
          pattern.replace(/"/g, "\\\"") + "\"" +
          (pyFlags.length
            ? ", " + pyFlags.join(" | ") : "") + ")";
      } else {
        var inline = flags.replace("u", "");
        if (flags.indexOf("u") >= 0)
          notes.push("u flag is Rust default");
        text = "Regex::new(r\"" +
          (inline ? "(?" + inline + ")" : "") +
          pattern.replace(/"/g, "\\\"") + "\")";
        if (/\(\?<?[=!]/.test(pattern))
          notes.push("lookahead unsupported in " +
            "Rust regex crate");
      }
      return { ok: true, target: target, text: text,
        notes: notes,
        intents: [{ type: "regex-export",
          target: target, pattern: pattern,
          flags: flags, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    if (opts.pattern !== undefined)
      setPattern(opts);
    (Array.isArray(opts.library)
      ? opts.library : []).forEach(function (e) {
        if (isObj(e))
          libraryAction({ action: "save", id: e.id,
            label: e.label, pattern: e.pattern,
            flags: e.flags });
      });
    return {
      setPattern: setPattern,
      test: test,
      replace: replace,
      libraryAction: libraryAction,
      caseAction: caseAction,
      exportLiteral: exportLiteral,
      // view: builds the read-only view of the current state.
      // UI: regex tester surface descriptor/view.
      view: function () {
        return { pattern: pattern, flags: flags,
          subjectLength: subject.length,
          explain: pattern ? explain(pattern) : [],
          groupNames: groupNames(pattern),
          library: clone(library),
          cases: clone(cases),
          history: clone(history),
          lastMatches: lastResult
            ? lastResult.matches.length : null,
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: regex tester surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: pattern
            ? "/" + pattern + "/" + flags
            : "No pattern" }];
        library.slice(0, 8).forEach(function (e) {
          kids.push({ kind: "button",
            id: "regex:" + e.id, label: e.label,
            icon: "search", ghost: true });
        });
        return { kind: "panel", id: "regex-tester",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // Subject/results/history subjects never
        // snapshot: pattern state only.
        return { version: 1, pattern: pattern,
          flags: flags, library: clone(library),
          cases: clone(cases), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap))
          return { ok: false, error: "bad-snapshot" };
        pattern = ""; flags = ""; subject = "";
        library = []; libById = Object.create(null);
        cases = []; history = []; lastResult = null;
        (Array.isArray(snap.library)
          ? snap.library : []).slice(0, MAX_LIBRARY)
          .forEach(function (e) {
            if (isObj(e))
              libraryAction({ action: "save",
                id: e.id, label: e.label,
                pattern: e.pattern, flags: e.flags });
          });
        (Array.isArray(snap.cases)
          ? snap.cases : []).slice(0, MAX_CASES)
          .forEach(function (c) {
            if (isObj(c)) caseAction(c);
          });
        if (snap.pattern)
          setPattern({ pattern: snap.pattern,
            flags: snap.flags });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          library: library.length,
          cases: cases.length };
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
  return { createRegexTester: createRegexTester };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RegexTester;
if (typeof globalThis !== "undefined")
  globalThis.RegexTester = RegexTester;
