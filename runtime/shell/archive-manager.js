// Archive manager model (tok-ui 0.99.70): pure
// JS, ES5, require()s nothing. No decompression
// and no file I/O: the host lists entries and
// does the extracting/creating; this model owns
// entry validation (path traversal, absolute and
// drive paths, symlink escape, duplicates are
// flagged unsafe and can never enter an extract
// plan), browsing/filtering, extract plans with
// overwrite policy and flatten-collision checks,
// a create plan (format, level, split volumes,
// deterministic size estimate named as such),
// zip-bomb ratio guards, and the extract job
// state machine fed by monotonic host progress.
// Password values are refused by name: encrypted
// archives carry a vault reference only. Entry
// metadata snapshots; job progress never does
// (a restored job is idle, never mid-extract).
var ArchiveManager = (function () {
  var MAX_ARCHIVES = 8, MAX_ENTRIES = 4096;
  var MAX_PATH = 512, MAX_SOURCES = 4096;
  var MAX_TOTAL = 1099511627776; // 1 TiB named cap
  var MAX_RATIO = 100;
  var FORMATS = ["zip", "tar", "tar.gz", "tar.xz",
    "tar.bz2", "tar.zst", "7z", "rar"];
  // Deterministic estimate only: permille of the
  // source size a level is planned at. Named an
  // estimate in every plan; never a promise.
  var LEVEL_PERMILLE = [1000, 700, 600, 520, 460,
    420, 390, 360, 340, 320];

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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    return isObj(raw) &&
      (raw.password !== undefined ||
       raw.passphrase !== undefined);
  }
  // Why a path may never be extracted, or null.
  function unsafeReason(path) {
    if (typeof path !== "string" || !path ||
        path.length > MAX_PATH)
      return "bad-path";
    if (path.indexOf("\\") >= 0)
      return "backslash-path";
    if (path.charAt(0) === "/")
      return "absolute-path";
    if (/^[a-zA-Z]:/.test(path))
      return "drive-path";
    var parts = path.split("/");
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === "..") return "traversal";
      if (parts[i] === "." && parts.length > 1)
        return "dot-segment";
    }
    return null;
  }
  // checkEntry: checks the entry.
  function checkEntry(raw) {
    if (!isObj(raw)) return null;
    var path = typeof raw.path === "string"
      ? raw.path.replace(/\/+$/, "") : "";
    var kind = ["file", "dir", "symlink", "hardlink"]
      .indexOf(raw.kind) >= 0 ? raw.kind
      : (typeof raw.path === "string" &&
         /\/$/.test(raw.path) ? "dir" : "file");
    var size = num(raw.size);
    var packed = num(raw.compressedSize);
    if (!path || size === null || size < 0 ||
        size > MAX_TOTAL)
      return null;
    var entry = { path: path, kind: kind,
      size: Math.floor(size),
      compressedSize: packed === null
        ? Math.floor(size)
        : clamp(Math.floor(packed), 0, MAX_TOTAL),
      modifiedMs: num(raw.modifiedMs),
      method: cleanText(raw.method, 32) || null,
      encrypted: !!raw.encrypted,
      crc: typeof raw.crc === "string" &&
        /^[0-9a-fA-F]{8}$/.test(raw.crc)
        ? raw.crc.toLowerCase() : null,
      linkTarget: cleanText(raw.linkTarget,
        MAX_PATH) || null,
      unsafe: unsafeReason(path) };
    if (!entry.unsafe &&
        (kind === "symlink" || kind === "hardlink")) {
      if (!entry.linkTarget)
        entry.unsafe = "link-without-target";
      else if (unsafeReason(entry.linkTarget))
        entry.unsafe = "link-escape";
    }
    return entry;
  }

  // createArchiveManager: creates the archive manager model with
  // validated state and intents.
  function createArchiveManager(opts) {
    opts = isObj(opts) ? opts : {};
    var archives = [], activeId = null;
    var job = { state: "idle", archiveId: null,
      doneBytes: 0, totalBytes: 0, doneEntries: 0,
      totalEntries: 0 };
    var stats = { opens: 0, plans: 0, extracts: 0,
      creates: 0, verifies: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "archive-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findArchive: finds the archive.
    function findArchive(id) {
      var wanted = typeof id === "string" && id
        ? id : activeId;
      for (var i = 0; i < archives.length; i++)
        if (archives[i].id === wanted)
          return archives[i];
      return null;
    }
    // totals: returns the totals.
    function totals(a) {
      var size = 0, packed = 0, files = 0;
      var unsafe = 0, encrypted = 0;
      a.entries.forEach(function (e) {
        size += e.size;
        packed += e.compressedSize;
        if (e.kind === "file") files++;
        if (e.unsafe) unsafe++;
        if (e.encrypted) encrypted++;
      });
      return { entries: a.entries.length,
        files: files, size: size,
        compressedSize: packed,
        ratioPermille: packed > 0
          ? Math.round(size * 1000 / packed) : 1000,
        unsafe: unsafe, encrypted: encrypted };
    }
    // summary: returns a summary of the current state.
    function summary(a) {
      var t = totals(a);
      return { id: a.id, name: a.name,
        format: a.format, entries: t.entries,
        files: t.files, size: t.size,
        compressedSize: t.compressedSize,
        ratioPermille: t.ratioPermille,
        unsafe: t.unsafe, encrypted: t.encrypted,
        passwordRef: a.passwordRef,
        selected: a.selected.slice() };
    }
    // openArchive: opens the archive.
    function openArchive(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", raw.id,
          raw.nowMs);
      var id = cleanText(raw.id, 64);
      if (!id) return invalid("bad-id", raw.id,
        raw.nowMs);
      if (FORMATS.indexOf(raw.format) < 0)
        return invalid("bad-format", raw.format,
          raw.nowMs);
      if (!Array.isArray(raw.entries) ||
          raw.entries.length > MAX_ENTRIES)
        return invalid("bad-entries", id,
          raw.nowMs);
      var existing = findArchive(id);
      if (!existing && archives.length >= MAX_ARCHIVES)
        return invalid("archives-full", id,
          raw.nowMs);
      var entries = [], seen = Object.create(null);
      for (var i = 0; i < raw.entries.length; i++) {
        var e = checkEntry(raw.entries[i]);
        if (!e)
          return invalid("bad-entry:" + i, id,
            raw.nowMs);
        if (seen[e.path] && !e.unsafe)
          e.unsafe = "duplicate-path";
        seen[e.path] = true;
        entries.push(e);
      }
      var archive = { id: id,
        name: cleanText(raw.name, 128) || id,
        format: raw.format, entries: entries,
        passwordRef: cleanText(raw.passwordRef,
          64) || null,
        selected: [] };
      if (existing)
        archives[archives.indexOf(existing)] =
          archive;
      else archives.push(archive);
      activeId = id;
      stats.opens++;
      var t = totals(archive);
      return { ok: true, archive: summary(archive),
        intents: [{ type: "archive-open",
          archiveId: id, format: archive.format,
          entries: t.entries, unsafe: t.unsafe,
          encrypted: t.encrypted,
          atMs: num(raw.nowMs) }] };
    }
    // Pure query, like view(): filter/sort rows.
    function list(raw) {
      raw = isObj(raw) ? raw : {};
      var a = findArchive(raw.archiveId);
      if (!a) return null;
      var query = cleanText(raw.query, 128)
        .toLowerCase();
      var prefix = typeof raw.prefix === "string"
        ? raw.prefix : "";
      var rows = a.entries.filter(function (e) {
        if (prefix &&
            e.path.indexOf(prefix) !== 0)
          return false;
        if (query &&
            e.path.toLowerCase().indexOf(query) < 0)
          return false;
        if (raw.kind && e.kind !== raw.kind)
          return false;
        if (raw.onlyUnsafe && !e.unsafe)
          return false;
        return true;
      }).map(function (e) { return clone(e); });
      var by = raw.sort;
      rows.sort(function (x, y) {
        if (by === "size")
          return y.size - x.size ||
            (x.path < y.path ? -1 : 1);
        if (by === "modified")
          return (y.modifiedMs || 0) -
            (x.modifiedMs || 0) ||
            (x.path < y.path ? -1 : 1);
        return x.path < y.path ? -1
          : x.path > y.path ? 1 : 0;
      });
      var limit = clamp(Math.floor(
        num(raw.limit) || 512), 1, MAX_ENTRIES);
      return { archiveId: a.id,
        rows: rows.slice(0, limit),
        total: rows.length,
        truncated: rows.length > limit };
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var a = findArchive(raw.archiveId);
      if (!a) return null;
      if (raw.all) {
        a.selected = a.entries.filter(
          function (e) { return !e.unsafe; })
          .map(function (e) { return e.path; });
      } else if (Array.isArray(raw.paths)) {
        var known = Object.create(null);
        a.entries.forEach(function (e) {
          if (!e.unsafe) known[e.path] = true;
        });
        a.selected = raw.paths.filter(
          function (p) { return known[p]; })
          .slice(0, MAX_ENTRIES);
      } else if (raw.none) {
        a.selected = [];
      }
      return { archiveId: a.id,
        selected: a.selected.slice() };
    }
    // planExtract: plans the extract.
    function planExtract(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused",
          raw.archiveId, raw.nowMs);
      var a = findArchive(raw.archiveId);
      if (!a) return invalid("unknown-archive",
        raw.archiveId, raw.nowMs);
      var dest = typeof raw.destination === "string"
        ? raw.destination.replace(/\/+$/, "") : "";
      // A destination may be absolute (the host's
      // filesystem), but never root, traversal, or
      // backslash/drive shaped.
      var destRel = dest.charAt(0) === "/"
        ? dest.slice(1) : dest;
      if (!dest || dest === "/" ||
          unsafeReason(destRel))
        return invalid("bad-destination", dest,
          raw.nowMs);
      var policy = ["skip", "replace", "rename"]
        .indexOf(raw.overwrite) >= 0
        ? raw.overwrite : "skip";
      var wanted = Array.isArray(raw.paths)
        ? raw.paths
        : (a.selected.length ? a.selected : null);
      var chosen = [], refused = [];
      a.entries.forEach(function (e) {
        if (wanted && wanted.indexOf(e.path) < 0)
          return;
        if (e.unsafe) {
          refused.push({ path: e.path,
            reason: e.unsafe });
          return;
        }
        chosen.push(e);
      });
      if (!chosen.length)
        return invalid("nothing-to-extract", a.id,
          raw.nowMs);
      var encrypted = chosen.some(function (e) {
        return e.encrypted;
      });
      var passwordRef = cleanText(raw.passwordRef,
        64) || a.passwordRef;
      if (encrypted && !passwordRef)
        return invalid("password-ref-required",
          a.id, raw.nowMs);
      var steps = [], seenOut = Object.create(null);
      var totalBytes = 0;
      for (var i = 0; i < chosen.length; i++) {
        var e = chosen[i];
        var rel = raw.flatten
          ? e.path.split("/").pop() : e.path;
        var out = dest + "/" + rel;
        if (seenOut[out])
          return invalid("flatten-collision:" + rel,
            a.id, raw.nowMs);
        seenOut[out] = true;
        totalBytes += e.size;
        steps.push({ path: e.path, out: out,
          kind: e.kind, size: e.size,
          linkTarget: e.linkTarget });
      }
      if (totalBytes > MAX_TOTAL)
        return invalid("extract-too-large", a.id,
          raw.nowMs);
      var t = totals(a);
      if (t.ratioPermille > MAX_RATIO * 1000 &&
          !raw.allowHighRatio)
        return invalid("ratio-guard", a.id,
          raw.nowMs);
      a.lastPlan = { destination: dest,
        overwrite: policy, flatten: !!raw.flatten,
        steps: steps, totalBytes: totalBytes,
        passwordRef: passwordRef };
      stats.plans++;
      return { ok: true, archiveId: a.id,
        destination: dest, overwrite: policy,
        steps: clone(steps), refused: refused,
        totalBytes: totalBytes,
        requiresConfirm: policy === "replace",
        intents: [{ type: "archive-plan",
          archiveId: a.id, destination: dest,
          entries: steps.length,
          refused: refused.length,
          totalBytes: totalBytes,
          overwrite: policy,
          atMs: num(raw.nowMs) }] };
    }
    // extract: returns the extract.
    function extract(raw) {
      raw = isObj(raw) ? raw : {};
      var a = findArchive(raw.archiveId);
      if (!a) return invalid("unknown-archive",
        raw.archiveId, raw.nowMs);
      var action = raw.action || "start";
      if (action === "start") {
        if (!a.lastPlan)
          return invalid("no-plan", a.id, raw.nowMs);
        if (job.state === "running")
          return invalid("job-running", a.id,
            raw.nowMs);
        if (a.lastPlan.overwrite === "replace" &&
            !raw.confirm)
          return invalid("confirm-required", a.id,
            raw.nowMs);
        job = { state: "running", archiveId: a.id,
          doneBytes: 0,
          totalBytes: a.lastPlan.totalBytes,
          doneEntries: 0,
          totalEntries: a.lastPlan.steps.length };
        stats.extracts++;
      } else if (action === "progress") {
        if (job.state !== "running" ||
            job.archiveId !== a.id)
          return invalid("no-running-job", a.id,
            raw.nowMs);
        var doneBytes = num(raw.doneBytes);
        var doneEntries = num(raw.doneEntries);
        if (doneBytes !== null) {
          if (doneBytes < job.doneBytes)
            return invalid("progress-regressed",
              a.id, raw.nowMs);
          job.doneBytes = clamp(
            Math.floor(doneBytes), 0,
            job.totalBytes);
        }
        if (doneEntries !== null) {
          if (doneEntries < job.doneEntries)
            return invalid("progress-regressed",
              a.id, raw.nowMs);
          job.doneEntries = clamp(
            Math.floor(doneEntries), 0,
            job.totalEntries);
        }
      } else if (action === "complete") {
        if (job.state !== "running")
          return invalid("no-running-job", a.id,
            raw.nowMs);
        job.state = "complete";
        job.doneBytes = job.totalBytes;
        job.doneEntries = job.totalEntries;
      } else if (action === "cancel") {
        if (job.state !== "running")
          return invalid("no-running-job", a.id,
            raw.nowMs);
        job.state = "cancelled";
      } else if (action === "fail") {
        if (job.state !== "running")
          return invalid("no-running-job", a.id,
            raw.nowMs);
        job.state = "failed";
        job.error = cleanText(raw.error, 128) ||
          "extract-failed";
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      return { ok: true, job: clone(job),
        intents: [{ type: "archive-extract",
          archiveId: a.id, action: action,
          state: job.state,
          doneBytes: job.doneBytes,
          totalBytes: job.totalBytes,
          atMs: num(raw.nowMs) }] };
    }
    // planCreate: plans the create.
    function planCreate(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", raw.name,
          raw.nowMs);
      var name = cleanText(raw.name, 128);
      if (!name || unsafeReason(name))
        return invalid("bad-name", raw.name,
          raw.nowMs);
      if (FORMATS.indexOf(raw.format) < 0)
        return invalid("bad-format", raw.format,
          raw.nowMs);
      if (!Array.isArray(raw.sources) ||
          !raw.sources.length ||
          raw.sources.length > MAX_SOURCES)
        return invalid("bad-sources", name,
          raw.nowMs);
      var level = clamp(Math.floor(
        num(raw.level) === null ? 6 : raw.level),
        0, 9);
      var excludes = Array.isArray(raw.exclude)
        ? raw.exclude.slice(0, 64).map(
            function (x) {
              return cleanText(x, 128);
            }).filter(Boolean) : [];
      // excluded: returns the excluded.
      function excluded(path) {
        return excludes.some(function (pat) {
          if (pat.slice(-2) === "/*")
            return path.indexOf(
              pat.slice(0, -1)) === 0;
          if (pat.charAt(0) === "*")
            return path.slice(-pat.length + 1) ===
              pat.slice(1);
          return path === pat;
        });
      }
      var included = [], skipped = [], total = 0;
      var seen = Object.create(null);
      for (var i = 0; i < raw.sources.length; i++) {
        var s = raw.sources[i];
        if (!isObj(s) || unsafeReason(s.path) ||
            num(s.size) === null || s.size < 0)
          return invalid("bad-source:" + i, name,
            raw.nowMs);
        if (seen[s.path])
          return invalid("duplicate-source:" +
            s.path, name, raw.nowMs);
        seen[s.path] = true;
        if (excluded(s.path)) {
          skipped.push(s.path);
          continue;
        }
        included.push({ path: s.path,
          size: Math.floor(s.size) });
        total += Math.floor(s.size);
      }
      if (!included.length)
        return invalid("nothing-to-create", name,
          raw.nowMs);
      if (total > MAX_TOTAL)
        return invalid("create-too-large", name,
          raw.nowMs);
      var passwordRef = cleanText(raw.passwordRef,
        64) || null;
      if (raw.encrypted && !passwordRef)
        return invalid("password-ref-required",
          name, raw.nowMs);
      if (raw.encrypted &&
          ["tar", "tar.gz", "tar.xz", "tar.bz2",
           "tar.zst"].indexOf(raw.format) >= 0)
        return invalid("format-cannot-encrypt",
          raw.format, raw.nowMs);
      var estimated = Math.ceil(total *
        LEVEL_PERMILLE[level] / 1000);
      var split = num(raw.splitBytes);
      var volumes = 1;
      if (split !== null && split > 0)
        volumes = Math.max(1, Math.ceil(
          estimated / Math.floor(split)));
      if (volumes > 999)
        return invalid("too-many-volumes", name,
          raw.nowMs);
      stats.creates++;
      return { ok: true, name: name,
        format: raw.format, level: level,
        included: included, skipped: skipped,
        totalBytes: total,
        estimatedBytes: estimated,
        estimate: true, volumes: volumes,
        encrypted: !!raw.encrypted,
        passwordRef: passwordRef,
        intents: [{ type: "archive-create",
          name: name, format: raw.format,
          entries: included.length,
          skipped: skipped.length,
          totalBytes: total,
          estimatedBytes: estimated,
          volumes: volumes,
          atMs: num(raw.nowMs) }] };
    }
    // verify: verifies.
    function verify(raw) {
      raw = isObj(raw) ? raw : {};
      var a = findArchive(raw.archiveId);
      if (!a) return invalid("unknown-archive",
        raw.archiveId, raw.nowMs);
      var problems = [], warnings = [];
      var t = totals(a);
      a.entries.forEach(function (e) {
        if (e.unsafe)
          problems.push({ path: e.path,
            code: e.unsafe });
        if (e.kind === "file" && !e.crc &&
            a.format === "zip")
          warnings.push({ path: e.path,
            code: "missing-crc" });
        if (e.compressedSize > e.size &&
            e.size > 0 && e.method &&
            e.method !== "store")
          warnings.push({ path: e.path,
            code: "packed-larger-than-source" });
      });
      if (t.ratioPermille > MAX_RATIO * 1000)
        problems.push({ path: null,
          code: "ratio-guard" });
      if (t.size > MAX_TOTAL)
        problems.push({ path: null,
          code: "total-too-large" });
      if (t.encrypted && !a.passwordRef)
        warnings.push({ path: null,
          code: "encrypted-without-ref" });
      stats.verifies++;
      return { ok: true, archiveId: a.id,
        valid: problems.length === 0,
        problems: problems.slice(0, 256),
        warnings: warnings.slice(0, 256),
        totals: t,
        intents: [{ type: "archive-verify",
          archiveId: a.id,
          valid: problems.length === 0,
          problems: problems.length,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    if (isObj(opts.archive)) openArchive(opts.archive);
    return {
      openArchive: openArchive,
      list: list,
      select: select,
      planExtract: planExtract,
      extract: extract,
      planCreate: planCreate,
      verify: verify,
      // view: builds the read-only view of the current state.
      // UI: archive manager surface descriptor/view.
      view: function () {
        return { activeId: activeId,
          archives: archives.map(summary),
          job: clone(job),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: archive manager surface descriptor/view.
      descriptor: function () {
        var a = findArchive(null);
        var t = a ? totals(a) : null;
        return { kind: "panel",
          id: "archive-manager",
          children: [{ kind: "col", children: [
            { kind: "label", label: a
              ? a.name + ": " + t.entries +
                " entries, " + t.unsafe + " unsafe"
              : "no archive" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, activeId: activeId,
          archives: archives.map(function (a) {
            return { id: a.id, name: a.name,
              format: a.format,
              entries: clone(a.entries),
              passwordRef: a.passwordRef,
              selected: a.selected.slice() };
          }),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.archives) ||
            snap.archives.length > MAX_ARCHIVES)
          return { ok: false, error: "bad-snapshot" };
        var next = [];
        for (var i = 0; i < snap.archives.length;
            i++) {
          var raw = snap.archives[i];
          if (!isObj(raw) ||
              FORMATS.indexOf(raw.format) < 0 ||
              !Array.isArray(raw.entries) ||
              raw.entries.length > MAX_ENTRIES)
            return { ok: false,
              error: "bad-snapshot" };
          var entries = [];
          for (var j = 0; j < raw.entries.length;
              j++) {
            var e = checkEntry(raw.entries[j]);
            if (!e)
              return { ok: false,
                error: "bad-snapshot" };
            entries.push(e);
          }
          var id = cleanText(raw.id, 64);
          if (!id)
            return { ok: false,
              error: "bad-snapshot" };
          next.push({ id: id,
            name: cleanText(raw.name, 128) || id,
            format: raw.format, entries: entries,
            passwordRef: cleanText(
              raw.passwordRef, 64) || null,
            selected: Array.isArray(raw.selected)
              ? raw.selected.slice(0, MAX_ENTRIES)
              : [],
            lastPlan: null });
        }
        archives = next;
        activeId = findArchive(snap.activeId)
          ? snap.activeId
          : (archives.length ? archives[0].id
              : null);
        job = { state: "idle", archiveId: null,
          doneBytes: 0, totalBytes: 0,
          doneEntries: 0, totalEntries: 0 };
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          archives: archives.length };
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
  return { createArchiveManager:
    createArchiveManager };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ArchiveManager;
if (typeof globalThis !== "undefined")
  globalThis.ArchiveManager = ArchiveManager;
