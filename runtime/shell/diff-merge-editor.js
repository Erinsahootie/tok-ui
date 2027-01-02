// Diff / merge editor model (tok-ui 0.99.68):
// pure JS, ES5, require()s nothing. Two-way
// line diff (LCS, capped cell budget named when
// exceeded), hunks with context, word-level
// pairing inside changed lines, unified-diff
// export and strict apply (context must match
// exactly -- no fuzz, a drifted patch is refused
// by hunk), and three-way merge: non-overlapping
// changes auto-merge, overlapping ones become
// named conflicts resolved ours/theirs/base/
// custom before a merged text exists. Derived
// hunks never snapshot; texts and resolutions do.
var DiffMergeEditor = (function () {
  var MAX_TEXT = 262144, MAX_LINES = 5000;
  var MAX_CELLS = 4000000, MAX_HUNKS = 512;
  var MAX_CONFLICTS = 256;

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
  // splitLines: splits the lines.
  function splitLines(text) {
    if (text === "") return [];
    var lines = text.split("\n");
    if (lines[lines.length - 1] === "")
      lines.pop();
    return lines;
  }
  // keyOf: returns the key of.
  function keyOf(line, opts) {
    var k = line;
    if (opts.ignoreWhitespace)
      k = k.replace(/\s+/g, " ")
        .replace(/^\s+|\s+$/g, "");
    if (opts.ignoreCase) k = k.toLowerCase();
    return k;
  }
  // LCS edit script. Returns ops [{kind, a, b}]
  // kind same/del/add with 0-based line indexes,
  // or {error} when the cell budget is exceeded.
  function diffLines(aLines, bLines, opts) {
    var n = aLines.length, m = bLines.length;
    if ((n + 1) * (m + 1) > MAX_CELLS)
      return { error: "diff-too-large" };
    var aKeys = aLines.map(function (l) {
      return keyOf(l, opts);
    });
    var bKeys = bLines.map(function (l) {
      return keyOf(l, opts);
    });
    // Trim common prefix/suffix first: keeps the
    // DP small on mostly-identical files.
    var pre = 0;
    while (pre < n && pre < m &&
        aKeys[pre] === bKeys[pre]) pre++;
    var suf = 0;
    while (suf < n - pre && suf < m - pre &&
        aKeys[n - 1 - suf] === bKeys[m - 1 - suf])
      suf++;
    var an = n - pre - suf, bm = m - pre - suf;
    var dp = [];
    var i, j;
    for (i = 0; i <= an; i++) {
      var row = [];
      for (j = 0; j <= bm; j++) row.push(0);
      dp.push(row);
    }
    for (i = an - 1; i >= 0; i--)
      for (j = bm - 1; j >= 0; j--)
        dp[i][j] = aKeys[pre + i] === bKeys[pre + j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var ops = [];
    for (i = 0; i < pre; i++)
      ops.push({ kind: "same", a: i, b: i });
    i = 0; j = 0;
    while (i < an && j < bm) {
      if (aKeys[pre + i] === bKeys[pre + j]) {
        ops.push({ kind: "same", a: pre + i,
          b: pre + j });
        i++; j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ kind: "del", a: pre + i,
          b: null });
        i++;
      } else {
        ops.push({ kind: "add", a: null,
          b: pre + j });
        j++;
      }
    }
    while (i < an) {
      ops.push({ kind: "del", a: pre + i, b: null });
      i++;
    }
    while (j < bm) {
      ops.push({ kind: "add", a: null, b: pre + j });
      j++;
    }
    for (i = 0; i < suf; i++)
      ops.push({ kind: "same", a: n - suf + i,
        b: m - suf + i });
    return { ops: ops };
  }
  // wordDiff: returns the word diff.
  function wordDiff(aText, bText) {
    var a = aText.split(/(\s+)/), b = bText
      .split(/(\s+)/);
    if (a.length > 256 || b.length > 256)
      return null;
    var r = diffLines(a, b, {});
    if (r.error) return null;
    return r.ops.map(function (op) {
      return { kind: op.kind,
        text: op.kind === "add" ? b[op.b]
          : a[op.a] };
    });
  }
  // buildHunks: builds the hunks.
  function buildHunks(ops, aLines, bLines, context) {
    var hunks = [], idx = 0;
    while (idx < ops.length) {
      if (ops[idx].kind === "same") { idx++; continue; }
      var start = Math.max(0, idx - context);
      var end = idx;
      var lastChange = idx;
      while (end < ops.length) {
        if (ops[end].kind !== "same")
          lastChange = end;
        if (end - lastChange > context * 2) break;
        end++;
      }
      end = Math.min(ops.length,
        lastChange + context + 1);
      var slice = ops.slice(start, end);
      var aStart = null, bStart = null;
      var aCount = 0, bCount = 0;
      var lines = slice.map(function (op) {
        if (op.a !== null) {
          if (aStart === null) aStart = op.a;
          aCount++;
        }
        if (op.b !== null) {
          if (bStart === null) bStart = op.b;
          bCount++;
        }
        return { kind: op.kind,
          aLine: op.a === null ? null : op.a + 1,
          bLine: op.b === null ? null : op.b + 1,
          text: op.kind === "add" ? bLines[op.b]
            : aLines[op.a] };
      });
      // Word-pair consecutive del/add runs.
      var d = 0;
      while (d < lines.length) {
        if (lines[d].kind !== "del") { d++; continue; }
        var dels = [], adds = [];
        while (d < lines.length &&
            lines[d].kind === "del")
          dels.push(lines[d++]);
        while (d < lines.length &&
            lines[d].kind === "add")
          adds.push(lines[d++]);
        var pairs = Math.min(dels.length,
          adds.length);
        for (var p = 0; p < pairs; p++) {
          var wd = wordDiff(dels[p].text,
            adds[p].text);
          if (wd) {
            dels[p].words = wd.filter(
              function (w) {
                return w.kind !== "add";
              });
            adds[p].words = wd.filter(
              function (w) {
                return w.kind !== "del";
              });
          }
        }
      }
      hunks.push({ index: hunks.length,
        aStart: (aStart === null ? 0 : aStart) + 1,
        aCount: aCount,
        bStart: (bStart === null ? 0 : bStart) + 1,
        bCount: bCount, lines: lines });
      if (hunks.length >= MAX_HUNKS) break;
      idx = end;
    }
    return hunks;
  }

  // createDiffMergeEditor: creates the diff merge editor model with
  // validated state and intents.
  function createDiffMergeEditor(opts) {
    opts = isObj(opts) ? opts : {};
    var left = { label: "left", text: "" };
    var right = { label: "right", text: "" };
    var base = null, ours = null, theirs = null;
    var options = { context: 3,
      ignoreWhitespace: false, ignoreCase: false };
    var resolutions = Object.create(null);
    var cursorHunk = 0;
    var stats = { compares: 0, merges: 0,
      applies: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "diff-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // checkSide: checks the side.
    function checkSide(raw, label) {
      if (!isObj(raw) ||
          typeof raw.text !== "string" ||
          raw.text.length > MAX_TEXT ||
          splitLines(raw.text).length > MAX_LINES)
        return null;
      return { label: cleanText(raw.label, 64) ||
          label,
        text: raw.text };
    }
    // computeDiff: computes the diff.
    function computeDiff() {
      var a = splitLines(left.text);
      var b = splitLines(right.text);
      var r = diffLines(a, b, options);
      if (r.error) return r;
      var adds = 0, dels = 0, same = 0;
      r.ops.forEach(function (op) {
        if (op.kind === "add") adds++;
        else if (op.kind === "del") dels++;
        else same++;
      });
      return { ops: r.ops, aLines: a, bLines: b,
        hunks: buildHunks(r.ops, a, b,
          options.context),
        stats: { adds: adds, dels: dels,
          same: same } };
    }
    // compare: compares.
    function compare(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.left !== undefined) {
        var l = checkSide(raw.left, "left");
        if (!l) return invalid("bad-left", null,
          raw.nowMs);
        left = l;
      }
      if (raw.right !== undefined) {
        var r2 = checkSide(raw.right, "right");
        if (!r2) return invalid("bad-right", null,
          raw.nowMs);
        right = r2;
      }
      if (isObj(raw.options)) {
        if (num(raw.options.context) !== null)
          options.context = clamp(Math.floor(
            raw.options.context), 0, 10);
        options.ignoreWhitespace =
          !!raw.options.ignoreWhitespace;
        options.ignoreCase =
          !!raw.options.ignoreCase;
      }
      var diff = computeDiff();
      if (diff.error)
        return invalid(diff.error, null, raw.nowMs);
      cursorHunk = clamp(cursorHunk, 0,
        Math.max(0, diff.hunks.length - 1));
      stats.compares++;
      return { ok: true, left: left.label,
        right: right.label, hunks: diff.hunks,
        stats: diff.stats,
        identical: diff.stats.adds === 0 &&
          diff.stats.dels === 0,
        intents: [{ type: "diff-compare",
          left: left.label, right: right.label,
          hunks: diff.hunks.length,
          adds: diff.stats.adds,
          dels: diff.stats.dels,
          atMs: num(raw.nowMs) }] };
    }
    // navigate: navigates to a location.
    function navigate(raw) {
      raw = isObj(raw) ? raw : {};
      var diff = computeDiff();
      if (diff.error)
        return invalid(diff.error, null, raw.nowMs);
      if (!diff.hunks.length)
        return invalid("no-hunks", null, raw.nowMs);
      if (raw.action === "next")
        cursorHunk = Math.min(diff.hunks.length - 1,
          cursorHunk + 1);
      else if (raw.action === "prev")
        cursorHunk = Math.max(0, cursorHunk - 1);
      else if (raw.action === "goto")
        cursorHunk = clamp(Math.floor(
          num(raw.index) || 0), 0,
          diff.hunks.length - 1);
      else
        return invalid("bad-action", raw.action,
          raw.nowMs);
      var hunk = diff.hunks[cursorHunk];
      return { ok: true, index: cursorHunk,
        hunk: hunk, total: diff.hunks.length,
        intents: [{ type: "diff-hunk",
          index: cursorHunk,
          total: diff.hunks.length,
          aStart: hunk.aStart, bStart: hunk.bStart,
          atMs: num(raw.nowMs) }] };
    }
    // exportPatch: exports the patch.
    function exportPatch(raw) {
      raw = isObj(raw) ? raw : {};
      var diff = computeDiff();
      if (diff.error)
        return invalid(diff.error, null, raw.nowMs);
      var out = ["--- " + left.label,
        "+++ " + right.label];
      diff.hunks.forEach(function (h) {
        out.push("@@ -" + h.aStart + "," + h.aCount +
          " +" + h.bStart + "," + h.bCount + " @@");
        h.lines.forEach(function (l) {
          out.push((l.kind === "add" ? "+"
            : l.kind === "del" ? "-" : " ") + l.text);
        });
      });
      var text = out.join("\n") + "\n";
      return { ok: true, format: "unified",
        text: text, hunks: diff.hunks.length,
        intents: [{ type: "diff-export",
          format: "unified",
          hunks: diff.hunks.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // Strict apply: every context/deleted line
    // must match the target exactly, in order.
    function applyPatch(raw) {
      raw = isObj(raw) ? raw : {};
      if (typeof raw.patch !== "string" ||
          raw.patch.length > MAX_TEXT)
        return invalid("bad-patch", null, raw.nowMs);
      var target = typeof raw.text === "string"
        ? raw.text : left.text;
      var lines = splitLines(target);
      var patchLines = raw.patch.split("\n");
      var result = [], cursor = 0, hunkNo = 0;
      var i = 0;
      while (i < patchLines.length) {
        var m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/
          .exec(patchLines[i]);
        if (!m) { i++; continue; }
        hunkNo++;
        var aStart = +m[1];
        var copyTo = aStart === 0 ? 0 : aStart - 1;
        if (copyTo < cursor)
          return invalid("patch-overlap:" + hunkNo,
            null, raw.nowMs);
        while (cursor < copyTo)
          result.push(lines[cursor++]);
        i++;
        while (i < patchLines.length &&
            patchLines[i] &&
            "+- ".indexOf(patchLines[i].charAt(0)) >= 0 &&
            patchLines[i].slice(0, 3) !== "---" &&
            patchLines[i].slice(0, 3) !== "+++") {
          var sign = patchLines[i].charAt(0);
          var body = patchLines[i].slice(1);
          if (sign === "+") {
            result.push(body);
          } else {
            if (lines[cursor] !== body)
              return invalid("patch-context:" +
                hunkNo, body, raw.nowMs);
            if (sign === " ") result.push(body);
            cursor++;
          }
          i++;
        }
      }
      if (!hunkNo)
        return invalid("bad-patch", null, raw.nowMs);
      while (cursor < lines.length)
        result.push(lines[cursor++]);
      var text = result.join("\n") +
        (result.length ? "\n" : "");
      stats.applies++;
      if (raw.apply) {
        right = { label: right.label, text: text };
      }
      return { ok: true, text: text, hunks: hunkNo,
        applied: !!raw.apply,
        intents: [{ type: "diff-apply",
          hunks: hunkNo, applied: !!raw.apply,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    // Three-way: chunk base by both diffs; a chunk
    // changed on one side auto-merges, changed on
    // both differently conflicts.
    function mergeChunks() {
      var baseLines = splitLines(base.text);
      var ourLines = splitLines(ours.text);
      var theirLines = splitLines(theirs.text);
      // changedRanges: returns the changed ranges.
      function changedRanges(sideLines) {
        var r = diffLines(baseLines, sideLines, {});
        if (r.error) return r;
        var ranges = [], cur = null, bIdx = 0;
        r.ops.forEach(function (op) {
          if (op.kind === "same") {
            if (cur) { ranges.push(cur); cur = null; }
            bIdx = op.a + 1;
          } else {
            if (!cur)
              cur = { baseStart: op.a === null
                  ? bIdx : op.a,
                baseEnd: op.a === null ? bIdx
                  : op.a, lines: [] };
            if (op.kind === "del")
              cur.baseEnd = op.a + 1;
            else cur.lines.push(sideLines[op.b]);
          }
        });
        if (cur) ranges.push(cur);
        return { ranges: ranges };
      }
      var o = changedRanges(ourLines);
      if (o.error) return o;
      var t = changedRanges(theirLines);
      if (t.error) return t;
      var chunks = [], conflicts = [];
      var oi = 0, ti = 0, pos = 0;
      // overlaps: reports whether two ranges or rectangles overlap.
      function overlaps(a, b) {
        return a.baseStart < b.baseEnd &&
          b.baseStart < a.baseEnd ||
          a.baseStart === b.baseStart;
      }
      while (oi < o.ranges.length ||
          ti < t.ranges.length) {
        var nextO = o.ranges[oi] || null;
        var nextT = t.ranges[ti] || null;
        var start = Math.min(
          nextO ? nextO.baseStart : Infinity,
          nextT ? nextT.baseStart : Infinity);
        if (pos < start) {
          chunks.push({ kind: "same",
            lines: baseLines.slice(pos, start) });
          pos = start;
        }
        if (nextO && nextT && overlaps(nextO, nextT)) {
          var end = Math.max(nextO.baseEnd,
            nextT.baseEnd);
          // Absorb further overlapping ranges.
          var oLines = nextO.lines.slice();
          var tLines = nextT.lines.slice();
          oi++; ti++;
          var grew = true;
          while (grew) {
            grew = false;
            while (o.ranges[oi] &&
                o.ranges[oi].baseStart < end) {
              oLines = oLines.concat(
                baseLines.slice(end,
                  o.ranges[oi].baseStart),
                o.ranges[oi].lines);
              end = Math.max(end,
                o.ranges[oi].baseEnd);
              oi++; grew = true;
            }
            while (t.ranges[ti] &&
                t.ranges[ti].baseStart < end) {
              tLines = tLines.concat(
                baseLines.slice(end,
                  t.ranges[ti].baseStart),
                t.ranges[ti].lines);
              end = Math.max(end,
                t.ranges[ti].baseEnd);
              ti++; grew = true;
            }
          }
          var baseSlice = baseLines.slice(pos, end);
          if (oLines.join("\n") ===
              tLines.join("\n")) {
            chunks.push({ kind: "auto",
              lines: oLines });
          } else {
            var conflict = { id: "conflict-" +
                (conflicts.length + 1),
              baseStart: pos + 1, baseEnd: end,
              base: baseSlice, ours: oLines,
              theirs: tLines };
            conflicts.push(conflict);
            chunks.push({ kind: "conflict",
              conflictId: conflict.id });
            if (conflicts.length > MAX_CONFLICTS)
              return { error: "conflicts-full" };
          }
          pos = end;
        } else if (nextO && (!nextT ||
            nextO.baseStart <= nextT.baseStart)) {
          chunks.push({ kind: "auto",
            lines: nextO.lines });
          pos = nextO.baseEnd;
          oi++;
        } else {
          chunks.push({ kind: "auto",
            lines: nextT.lines });
          pos = nextT.baseEnd;
          ti++;
        }
      }
      if (pos < baseLines.length)
        chunks.push({ kind: "same",
          lines: baseLines.slice(pos) });
      return { chunks: chunks, conflicts: conflicts };
    }
    // mergedText: returns the merged text.
    function mergedText(merged, withMarkers) {
      var out = [], unresolved = 0;
      merged.chunks.forEach(function (chunk) {
        if (chunk.kind !== "conflict") {
          out = out.concat(chunk.lines);
          return;
        }
        var conflict = merged.conflicts.filter(
          function (c) {
            return c.id === chunk.conflictId;
          })[0];
        var res = resolutions[chunk.conflictId];
        if (!res) {
          unresolved++;
          if (withMarkers) {
            out.push("<<<<<<< " + ours.label);
            out = out.concat(conflict.ours);
            out.push("=======");
            out = out.concat(conflict.theirs);
            out.push(">>>>>>> " + theirs.label);
          }
          return;
        }
        if (res.choice === "ours")
          out = out.concat(conflict.ours);
        else if (res.choice === "theirs")
          out = out.concat(conflict.theirs);
        else if (res.choice === "base")
          out = out.concat(conflict.base);
        else out = out.concat(
          splitLines(res.text || ""));
      });
      return { text: out.join("\n") +
          (out.length ? "\n" : ""),
        unresolved: unresolved };
    }
    // merge: returns the merge.
    function merge(raw) {
      raw = isObj(raw) ? raw : {};
      var sides = [["base", raw.base],
        ["ours", raw.ours], ["theirs", raw.theirs]];
      for (var s = 0; s < sides.length; s++) {
        if (sides[s][1] !== undefined) {
          var side = checkSide(sides[s][1],
            sides[s][0]);
          if (!side)
            return invalid("bad-" + sides[s][0],
              null, raw.nowMs);
          if (sides[s][0] === "base") base = side;
          else if (sides[s][0] === "ours")
            ours = side;
          else theirs = side;
        }
      }
      if (!base || !ours || !theirs)
        return invalid("merge-needs-three-sides",
          null, raw.nowMs);
      if (raw.resetResolutions)
        resolutions = Object.create(null);
      var merged = mergeChunks();
      if (merged.error)
        return invalid(merged.error, null, raw.nowMs);
      var out = mergedText(merged, true);
      stats.merges++;
      return { ok: true,
        conflicts: merged.conflicts.map(
          function (c) {
            return { id: c.id,
              baseStart: c.baseStart,
              baseEnd: c.baseEnd, base: c.base,
              ours: c.ours, theirs: c.theirs,
              resolution: resolutions[c.id]
                ? resolutions[c.id].choice : null };
          }),
        unresolved: out.unresolved,
        text: out.text,
        clean: merged.conflicts.length === 0,
        intents: [{ type: "diff-merge",
          conflicts: merged.conflicts.length,
          unresolved: out.unresolved,
          clean: merged.conflicts.length === 0,
          atMs: num(raw.nowMs) }] };
    }
    // resolve: resolves.
    function resolve(raw) {
      raw = isObj(raw) ? raw : {};
      if (!base || !ours || !theirs)
        return invalid("merge-needs-three-sides",
          null, raw.nowMs);
      var merged = mergeChunks();
      if (merged.error)
        return invalid(merged.error, null, raw.nowMs);
      var conflict = merged.conflicts.filter(
        function (c) {
          return c.id === raw.conflictId;
        })[0];
      if (!conflict)
        return invalid("unknown-conflict",
          raw.conflictId, raw.nowMs);
      if (["ours", "theirs", "base", "custom"]
          .indexOf(raw.choice) < 0)
        return invalid("bad-choice", raw.choice,
          raw.nowMs);
      if (raw.choice === "custom" &&
          (typeof raw.text !== "string" ||
           raw.text.length > MAX_TEXT))
        return invalid("bad-custom-text",
          raw.conflictId, raw.nowMs);
      resolutions[raw.conflictId] = {
        choice: raw.choice,
        text: raw.choice === "custom"
          ? raw.text : null };
      var out = mergedText(merged, true);
      return { ok: true, conflictId: raw.conflictId,
        choice: raw.choice,
        unresolved: out.unresolved,
        text: out.unresolved === 0 ? out.text : null,
        markedText: out.text,
        intents: [{ type: "diff-resolve",
          conflictId: raw.conflictId,
          choice: raw.choice,
          unresolved: out.unresolved,
          atMs: num(raw.nowMs) }] };
    }
    if (opts.left || opts.right)
      compare(opts);
    return {
      compare: compare,
      navigate: navigate,
      exportPatch: exportPatch,
      applyPatch: applyPatch,
      merge: merge,
      resolve: resolve,
      // view: builds the read-only view of the current state.
      // UI: diff merge editor surface descriptor/view.
      view: function () {
        var diff = computeDiff();
        return { left: { label: left.label,
            lines: splitLines(left.text).length },
          right: { label: right.label,
            lines: splitLines(right.text).length },
          options: clone(options),
          hunks: diff.error ? null
            : diff.hunks.length,
          stats: diff.error ? null : diff.stats,
          mergeReady: !!(base && ours && theirs),
          resolutions: clone(resolutions),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: diff merge editor surface descriptor/view.
      descriptor: function () {
        var diff = computeDiff();
        return { kind: "panel",
          id: "diff-merge-editor",
          children: [{ kind: "col", children: [
            { kind: "label", label: left.label +
              " -> " + right.label + ": " +
              (diff.error ? diff.error
                : diff.hunks.length + " hunks, +" +
                  diff.stats.adds + " -" +
                  diff.stats.dels) }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, left: clone(left),
          right: clone(right),
          base: base ? clone(base) : null,
          ours: ours ? clone(ours) : null,
          theirs: theirs ? clone(theirs) : null,
          options: clone(options),
          resolutions: clone(resolutions),
          cursorHunk: cursorHunk,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap))
          return { ok: false, error: "bad-snapshot" };
        var l = checkSide(snap.left, "left");
        var r = checkSide(snap.right, "right");
        if (!l || !r)
          return { ok: false, error: "bad-snapshot" };
        left = l; right = r;
        base = snap.base
          ? checkSide(snap.base, "base") : null;
        ours = snap.ours
          ? checkSide(snap.ours, "ours") : null;
        theirs = snap.theirs
          ? checkSide(snap.theirs, "theirs") : null;
        if (isObj(snap.options))
          options = { context: clamp(Math.floor(
              num(snap.options.context) || 3), 0, 10),
            ignoreWhitespace:
              !!snap.options.ignoreWhitespace,
            ignoreCase: !!snap.options.ignoreCase };
        resolutions = Object.create(null);
        if (isObj(snap.resolutions))
          Object.keys(snap.resolutions)
            .slice(0, MAX_CONFLICTS)
            .forEach(function (k) {
              var v = snap.resolutions[k];
              if (isObj(v) && ["ours", "theirs",
                  "base", "custom"]
                  .indexOf(v.choice) >= 0)
                resolutions[k] = { choice: v.choice,
                  text: typeof v.text === "string"
                    ? v.text : null };
            });
        cursorHunk = Math.max(0, Math.floor(
          num(snap.cursorHunk) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, mergeReady:
          !!(base && ours && theirs) };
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
  return { createDiffMergeEditor:
    createDiffMergeEditor };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DiffMergeEditor;
if (typeof globalThis !== "undefined")
  globalThis.DiffMergeEditor = DiffMergeEditor;
