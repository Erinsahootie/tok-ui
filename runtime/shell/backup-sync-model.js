// Backup / sync model (rustos UI R48): pure JS,
// ES5. The host owns storage, transport, encryption
// and every byte copied: this model owns backup/sync
// job definitions (sources, destination label/mode,
// schedule, retention, include/exclude patterns,
// bandwidth/verify/compression flags), the run queue
// with host-reported progress (files/bytes, current
// file, capped errors, throughput + ETA on caller
// time), host-reported restore points with a
// retention prune plan (pinned and latest never
// pruned; deletion is a confirmed intent), sync
// conflicts with per-conflict resolution intents,
// restore intents, destination capacity reports and
// job health (last success age, stale/failed).
// Credentials never enter the model: any job,
// destination, patch or snapshot carrying a secret-
// shaped field (password, token, private key, ...)
// is refused outright -- the host credential store
// answers the backup-* intents. No storage, crypto
// or transport claim. Deterministic: callers pass
// nowMs, nothing reads a clock, validation never
// throws, caps explicit. Snapshot keeps jobs/runs/
// restore points/conflicts; a running run restores
// interrupted (host must re-check, retry is explicit),
// pending intents never restore, a bad restore rolls
// back.
var BackupSyncModel = (function () {
  var MAX_JOBS = 128, MAX_RUNS = 500;
  var MAX_SNAPSHOTS = 2000, MAX_CONFLICTS = 1000;
  var MAX_SOURCES = 64, MAX_PATTERNS = 128;
  var MAX_ERRORS = 50, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_PATH = 1024;
  var DAY_MS = 86400000;
  var MODES = ["backup", "sync", "mirror"];
  var DEST_KINDS = ["local", "removable", "network",
    "cloud", "other"];
  var RUN_STATES = ["queued", "running", "paused",
    "done", "failed", "cancelled", "interrupted"];
  var SCHEDULE_KINDS = ["manual", "interval", "daily",
    "weekly"];
  var CONFLICT_RESOLUTIONS = ["keep-local",
    "keep-remote", "keep-both", "skip"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "privatekey", "key",
    "token", "apikey", "credential", "credentials",
    "pin", "otp", "totp", "seed", "encryptionkey"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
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
  // fieldKey: returns the normalised key used to spot secret fields.
  function fieldKey(k) {
    return String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  // secretFieldIn: reports whether an object carries a secret-named
  // field.
  function secretFieldIn(raw) {
    if (!raw || typeof raw !== "object") return null;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++)
      if (SECRET_FIELDS.indexOf(fieldKey(keys[i])) >= 0 &&
          raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null)
        return keys[i];
    return null;
  }
  // normalizePath: normalises a path, resolving dot segments.
  function normalizePath(p) {
    if (typeof p !== "string" || p.charAt(0) !== "/" ||
        p.length > MAX_PATH ||
        /[\x00-\x1f\x7f]/.test(p)) return null;
    var parts = p.split("/"), out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || s === ".") continue;
      if (s === "..") out.pop();
      else out.push(s);
    }
    return "/" + out.join("/");
  }
  // inside: reports whether it is inside.
  function inside(p, dir) {
    return dir === "/" || p === dir ||
      p.indexOf(dir + "/") === 0;
  }
  // Glob-lite: * matches any run, ? one char; anchored,
  // case-sensitive. Used for include/exclude preview.
  function globMatch(pattern, value) {
    var re = "^";
    for (var i = 0; i < pattern.length; i++) {
      var c = pattern.charAt(i);
      if (c === "*") re += ".*";
      else if (c === "?") re += ".";
      else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
    return new RegExp(re + "$").test(value);
  }

  // createBackupSync: creates the backup sync model with validated state
  // and intents.
  function createBackupSync(opts) {
    opts = opts || {};
    var maxConcurrent = clamp(Math.round(
      num(opts.maxConcurrent) === null ? 1 :
        opts.maxConcurrent), 1, 8);
    var jobs = [], runs = [], snapshots = [];
    var conflicts = [], destinations = {};
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            jobs: jobs.length,
            running: runs.filter(function (r) {
              return r.state === "running";
            }).length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // state: returns the current state.
    function state() {
      return { jobs: clone(jobs), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      jobs = clone(s.jobs);
      seq = Math.max(seq, s.seq || 0);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // jobById: returns the job by id.
    function jobById(id) {
      for (var i = 0; i < jobs.length; i++)
        if (jobs[i].id === id) return jobs[i];
      return null;
    }
    // runById: runs the by id.
    function runById(id) {
      for (var i = 0; i < runs.length; i++)
        if (runs[i].id === id) return runs[i];
      return null;
    }
    // snapshotById: returns the snapshot by id.
    function snapshotById(id) {
      for (var i = 0; i < snapshots.length; i++)
        if (snapshots[i].id === id) return snapshots[i];
      return null;
    }
    // activeRunFor: returns the active run for.
    function activeRunFor(jobId) {
      for (var i = 0; i < runs.length; i++)
        if (runs[i].jobId === jobId &&
            inList(["queued", "running", "paused"],
              runs[i].state))
          return runs[i];
      return null;
    }
    // validatePatterns: validates the patterns.
    function validatePatterns(raw) {
      if (raw === undefined || raw === null)
        return { patterns: [] };
      if (!(raw instanceof Array) ||
          raw.length > MAX_PATTERNS)
        return { error: "bad-patterns" };
      var out = [];
      for (var i = 0; i < raw.length; i++) {
        var p = clean(raw[i], 240);
        if (!p) return { error: "bad-patterns" };
        if (out.indexOf(p) < 0) out.push(p);
      }
      return { patterns: out };
    }
    // validateSchedule: validates the schedule.
    function validateSchedule(raw) {
      raw = raw || {};
      var kind = raw.kind || "manual";
      if (!inList(SCHEDULE_KINDS, kind))
        return { error: "bad-schedule" };
      var intervalMs = num(raw.intervalMs);
      if (kind === "interval" &&
          (intervalMs === null || intervalMs < 60000 ||
            intervalMs > 30 * DAY_MS))
        return { error: "bad-interval" };
      var atMinute = num(raw.atMinute);
      if ((kind === "daily" || kind === "weekly") &&
          (atMinute === null || atMinute < 0 ||
            atMinute > 1439))
        return { error: "bad-schedule-time" };
      var weekday = num(raw.weekday);
      if (kind === "weekly" &&
          (weekday === null || weekday < 0 || weekday > 6))
        return { error: "bad-weekday" };
      return { schedule: { kind: kind,
        intervalMs: kind === "interval" ?
          Math.round(intervalMs) : null,
        atMinute: atMinute === null ? null :
          Math.round(atMinute),
        weekday: weekday === null ? null :
          Math.round(weekday),
        // Fixed offset minutes east of UTC; no DST claim.
        tzOffsetMinutes: clamp(Math.round(
          num(raw.tzOffsetMinutes) || 0), -720, 840),
        missedPolicy: inList(["run-once", "skip"],
          raw.missedPolicy) ? raw.missedPolicy :
          "run-once" } };
    }
    // validateJob: validates the job.
    function validateJob(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      if (raw.destination &&
          typeof raw.destination === "object") {
        var destSecret = secretFieldIn(raw.destination);
        if (destSecret)
          return { error: "secret-field-refused:" +
            destSecret };
      }
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      var mode = raw.mode || "backup";
      if (!inList(MODES, mode)) return { error: "bad-mode" };
      if (!(raw.sources instanceof Array) ||
          !raw.sources.length ||
          raw.sources.length > MAX_SOURCES)
        return { error: "bad-sources" };
      var sources = [];
      for (var i = 0; i < raw.sources.length; i++) {
        var src = normalizePath(raw.sources[i]);
        if (!src) return { error: "bad-sources" };
        if (sources.indexOf(src) < 0) sources.push(src);
      }
      var dest = raw.destination || {};
      var destKind = dest.kind || "local";
      if (!inList(DEST_KINDS, destKind))
        return { error: "bad-destination" };
      var destLabel = clean(dest.label, 240);
      var destPath = dest.path === undefined ||
        dest.path === null ? null :
        normalizePath(dest.path);
      if (dest.path !== undefined && dest.path !== null &&
          !destPath)
        return { error: "bad-destination" };
      if (!destLabel && !destPath)
        return { error: "bad-destination" };
      // A local destination inside its own source would
      // recurse forever; refuse it here.
      if (destPath) {
        for (var s = 0; s < sources.length; s++)
          if (inside(destPath, sources[s]))
            return { error: "dest-inside-source" };
      }
      var schedule = validateSchedule(raw.schedule);
      if (schedule.error) return schedule;
      var include = validatePatterns(raw.include);
      if (include.error) return include;
      var exclude = validatePatterns(raw.exclude);
      if (exclude.error) return exclude;
      var retention = raw.retention || {};
      var keepLast = num(retention.keepLast);
      var keepDays = num(retention.keepDays);
      if ((keepLast !== null &&
            (keepLast < 1 || keepLast > 10000)) ||
          (keepDays !== null &&
            (keepDays < 1 || keepDays > 36500)))
        return { error: "bad-retention" };
      return { job: {
        id: clean(raw.id, MAX_ID) || "job" + (++seq),
        name: name, mode: mode, sources: sources,
        destination: { kind: destKind,
          label: destLabel || destPath, path: destPath },
        schedule: schedule.schedule,
        include: include.patterns,
        exclude: exclude.patterns,
        retention: {
          keepLast: keepLast === null ? null :
            Math.round(keepLast),
          keepDays: keepDays === null ? null :
            Math.round(keepDays) },
        encrypted: !!raw.encrypted,
        compression: inList(["none", "fast", "best"],
          raw.compression) ? raw.compression : "fast",
        verify: raw.verify !== false,
        bandwidthKbps: num(raw.bandwidthKbps) === null ?
          null : clamp(Math.round(raw.bandwidthKbps),
            1, 10000000),
        enabled: raw.enabled !== false,
        createdMs: num(raw.createdMs) === null ?
          Math.round(num(nowMs) || 0) :
          Math.round(raw.createdMs),
        lastRunMs: num(raw.lastRunMs) === null ? null :
          Math.round(raw.lastRunMs),
        lastSuccessMs: num(raw.lastSuccessMs) === null ?
          null : Math.round(raw.lastSuccessMs),
        lastSnapshotId: clean(raw.lastSnapshotId,
          MAX_ID) || null } };
    }
    // nextDueMs: returns the next due ms.
    function nextDueMs(job, nowMs) {
      var sch = job.schedule;
      if (!job.enabled || sch.kind === "manual")
        return null;
      var now = Math.round(num(nowMs) || 0);
      if (sch.kind === "interval") {
        var base = job.lastRunMs === null ?
          job.createdMs : job.lastRunMs;
        return base + sch.intervalMs;
      }
      // Daily/weekly at atMinute in the fixed offset.
      var offsetMs = sch.tzOffsetMinutes * 60000;
      var local = new Date(now + offsetMs);
      var candidate = Date.UTC(local.getUTCFullYear(),
        local.getUTCMonth(), local.getUTCDate(),
        Math.floor(sch.atMinute / 60),
        sch.atMinute % 60) - offsetMs;
      if (sch.kind === "daily") {
        if (candidate <= now &&
            job.lastRunMs !== null &&
            job.lastRunMs >= candidate)
          candidate += DAY_MS;
        return candidate;
      }
      // dayDiff: returns the day diff.
      var dayDiff = (sch.weekday - local.getUTCDay() + 7) % 7;
      candidate += dayDiff * DAY_MS;
      if (candidate <= now && job.lastRunMs !== null &&
          job.lastRunMs >= candidate)
        candidate += 7 * DAY_MS;
      return candidate;
    }
    // jobView: returns the job view.
    function jobView(job, nowMs) {
      var active = activeRunFor(job.id);
      var due = nextDueMs(job, nowMs);
      var dest = destinations[job.id] || null;
      return { id: job.id, name: job.name, mode: job.mode,
        sources: job.sources.slice(0),
        destination: clone(job.destination),
        schedule: clone(job.schedule),
        include: job.include.slice(0),
        exclude: job.exclude.slice(0),
        retention: clone(job.retention),
        encrypted: job.encrypted,
        compression: job.compression, verify: job.verify,
        bandwidthKbps: job.bandwidthKbps,
        enabled: job.enabled, createdMs: job.createdMs,
        lastRunMs: job.lastRunMs,
        lastSuccessMs: job.lastSuccessMs,
        lastSnapshotId: job.lastSnapshotId,
        nextDueMs: due,
        due: due !== null && num(nowMs) !== null &&
          due <= nowMs && !active,
        activeRunId: active ? active.id : null,
        snapshots: snapshots.filter(function (s) {
          return s.jobId === job.id;
        }).length,
        unresolvedConflicts: conflicts.filter(
          function (c) {
            return c.jobId === job.id && !c.resolution;
          }).length,
        destinationCapacity: dest ? clone(dest) : null };
    }
    // runView: runs the view.
    function runView(run, nowMs) {
      var elapsed = run.startedMs === null ? null :
        Math.max(0, (run.finishedMs === null ?
          Math.round(num(nowMs) || run.startedMs) :
          run.finishedMs) - run.startedMs);
      var bps = elapsed && run.doneBytes ?
        Math.round(run.doneBytes / (elapsed / 1000)) : null;
      var eta = bps && run.totalBytes > run.doneBytes ?
        Math.round((run.totalBytes - run.doneBytes) / bps *
          1000) : null;
      return { id: run.id, jobId: run.jobId,
        state: run.state, trigger: run.trigger,
        queuedMs: run.queuedMs, startedMs: run.startedMs,
        finishedMs: run.finishedMs, elapsedMs: elapsed,
        doneFiles: run.doneFiles,
        totalFiles: run.totalFiles,
        doneBytes: run.doneBytes,
        totalBytes: run.totalBytes,
        percent: run.totalBytes ?
          Math.min(100, Math.floor(100 * run.doneBytes /
            run.totalBytes)) :
          (run.state === "done" ? 100 : 0),
        currentFile: run.currentFile,
        bytesPerSecond: bps, etaMs: eta,
        errors: clone(run.errors),
        error: run.error, snapshotId: run.snapshotId,
        verified: run.verified };
    }
    // snapshotView: returns the snapshot view.
    function snapshotView(s) {
      return { id: s.id, jobId: s.jobId, atMs: s.atMs,
        sizeBytes: s.sizeBytes, files: s.files,
        label: s.label, pinned: s.pinned,
        checksum: s.checksum, verified: s.verified };
    }
    // validateSnapshot: validates the snapshot.
    function validateSnapshot(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var jobId = clean(raw.jobId, MAX_ID);
      if (!id) return { error: "bad-id" };
      if (!jobId || !jobById(jobId))
        return { error: "unknown-job" };
      var atMs = num(raw.atMs);
      if (atMs === null || atMs < 0)
        return { error: "bad-time" };
      var size = num(raw.sizeBytes);
      if (size !== null && size < 0)
        return { error: "bad-size" };
      return { snapshot: { id: id, jobId: jobId,
        atMs: Math.round(atMs),
        sizeBytes: size === null ? 0 : Math.round(size),
        files: clamp(Math.round(num(raw.files) || 0),
          0, 100000000),
        label: clean(raw.label, 120) || "",
        pinned: !!raw.pinned,
        checksum: clean(raw.checksum, 128) || "",
        verified: !!raw.verified } };
    }
    // validateConflict: validates the conflict.
    function validateConflict(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var jobId = clean(raw.jobId, MAX_ID);
      if (!jobId || !jobById(jobId))
        return { error: "unknown-job" };
      var path = normalizePath(raw.path);
      if (!path) return { error: "bad-path" };
      // side: returns the side.
      function side(v) {
        v = v || {};
        return { sizeBytes: Math.round(clamp(
            num(v.sizeBytes) || 0, 0, 1125899906842624)),
          modifiedMs: num(v.modifiedMs) === null ? null :
            Math.round(v.modifiedMs),
          checksum: clean(v.checksum, 128) || "",
          deleted: !!v.deleted };
      }
      return { conflict: {
        id: clean(raw.id, MAX_ID) || "conflict" + (++seq),
        jobId: jobId, path: path,
        local: side(raw.local), remote: side(raw.remote),
        detectedMs: Math.round(num(raw.detectedMs) || 0),
        resolution: inList(CONFLICT_RESOLUTIONS,
          raw.resolution) ? raw.resolution : null } };
    }
    // prunePlan: plans the prune.
    function prunePlan(job, nowMs) {
      var mine = snapshots.filter(function (s) {
        return s.jobId === job.id;
      }).sort(function (a, b) { return b.atMs - a.atMs; });
      var now = Math.round(num(nowMs) || 0);
      var keep = {}, prune = [];
      mine.forEach(function (s, index) {
        var keepIt = s.pinned || index === 0;
        if (job.retention.keepLast !== null &&
            index < job.retention.keepLast) keepIt = true;
        if (job.retention.keepDays !== null &&
            now - s.atMs <= job.retention.keepDays * DAY_MS)
          keepIt = true;
        if (job.retention.keepLast === null &&
            job.retention.keepDays === null) keepIt = true;
        if (keepIt) keep[s.id] = true;
        else prune.push(s);
      });
      return { keep: mine.filter(function (s) {
          return keep[s.id];
        }).map(snapshotView),
        prune: prune.map(snapshotView),
        reclaimBytes: prune.reduce(function (a, s) {
          return a + s.sizeBytes;
        }, 0) };
    }
    // startIntent: starts the intent.
    function startIntent(run) {
      var job = jobById(run.jobId);
      return { type: "backup-run", runId: run.id,
        jobId: job.id, mode: job.mode,
        sources: job.sources.slice(0),
        destination: clone(job.destination),
        include: job.include.slice(0),
        exclude: job.exclude.slice(0),
        encrypted: job.encrypted,
        compression: job.compression, verify: job.verify,
        bandwidthKbps: job.bandwidthKbps };
    }
    // promoteQueued: returns the promote queued.
    function promoteQueued(nowMs) {
      var running = runs.filter(function (r) {
        return r.state === "running";
      }).length;
      var intents = [];
      for (var i = 0; i < runs.length &&
          running < maxConcurrent; i++) {
        if (runs[i].state === "queued") {
          runs[i].state = "running";
          runs[i].startedMs = Math.round(num(nowMs) || 0);
          running++;
          intents.push(startIntent(runs[i]));
        }
      }
      return intents;
    }
    // queueRun: queues the run.
    function queueRun(job, trigger, nowMs) {
      var run = { id: "run" + (++seq), jobId: job.id,
        state: "queued", trigger: trigger,
        queuedMs: Math.round(num(nowMs) || 0),
        startedMs: null, finishedMs: null,
        doneFiles: 0, totalFiles: 0,
        doneBytes: 0, totalBytes: 0, currentFile: "",
        errors: [], error: null, snapshotId: null,
        verified: false };
      runs.push(run);
      if (runs.length > MAX_RUNS) {
        // Drop oldest finished runs first.
        for (var i = 0; i < runs.length &&
            runs.length > MAX_RUNS; i++)
          if (!inList(["queued", "running", "paused"],
              runs[i].state)) {
            runs.splice(i, 1); i--;
          }
      }
      job.lastRunMs = run.queuedMs;
      var intents = promoteQueued(nowMs);
      return { run: run, intents: intents };
    }

    var model = {
      // jobs: returns the jobs.
      jobs: function (nowMs) {
        return jobs.map(function (j) {
          return jobView(j, nowMs);
        });
      },
      // job: returns the job.
      job: function (id, nowMs) {
        var j = jobById(id);
        return j ? jobView(j, nowMs) : null;
      },
      // addJob: adds the job.
      addJob: function (raw, nowMs) {
        if (jobs.length >= MAX_JOBS)
          return { ok: false, error: "jobs-full" };
        var v = validateJob(raw || {}, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (jobById(v.job.id))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); jobs.push(v.job);
        emit("job-added", v.job.id);
        return { ok: true, job: jobView(v.job, nowMs) };
      },
      // updateJob: updates the job.
      updateJob: function (id, patch, nowMs) {
        var current = jobById(id);
        if (!current) return { ok: false, error: "unknown-job" };
        if (activeRunFor(id))
          return { ok: false, error: "job-active" };
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var merged = clone(current);
        ["name", "mode", "sources", "destination",
          "schedule", "include", "exclude", "retention",
          "encrypted", "compression", "verify",
          "bandwidthKbps", "enabled"].forEach(
          function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        var v = validateJob(merged, nowMs);
        if (v.error) return { ok: false, error: v.error };
        v.job.createdMs = current.createdMs;
        v.job.lastRunMs = current.lastRunMs;
        v.job.lastSuccessMs = current.lastSuccessMs;
        v.job.lastSnapshotId = current.lastSnapshotId;
        pushUndo();
        jobs[jobs.indexOf(current)] = v.job;
        emit("job-updated", id);
        return { ok: true, job: jobView(v.job, nowMs) };
      },
      // removeJob: removes the job.
      removeJob: function (id, opts) {
        opts = opts || {};
        var job = jobById(id);
        if (!job) return { ok: false, error: "unknown-job" };
        if (activeRunFor(id))
          return { ok: false, error: "job-active" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        pushUndo();
        jobs = jobs.filter(function (j) {
          return j.id !== id;
        });
        delete destinations[id];
        emit("job-removed", id);
        return { ok: true,
          // Removing the job definition never deletes
          // backups; that is a separate confirmed intent.
          intent: null, snapshotsKept: snapshots.filter(
            function (s) { return s.jobId === id; }).length };
      },
      // matchesPatterns: returns the matches patterns.
      matchesPatterns: function (jobId, path) {
        var job = jobById(jobId);
        if (!job) return { ok: false, error: "unknown-job" };
        var p = normalizePath(path);
        if (!p) return { ok: false, error: "bad-path" };
        var included = !job.include.length ||
          job.include.some(function (pattern) {
            return globMatch(pattern, p);
          });
        var excluded = job.exclude.some(function (pattern) {
          return globMatch(pattern, p);
        });
        return { ok: true, path: p, included: included,
          excluded: excluded,
          backedUp: included && !excluded };
      },
      // requestRun: requests the run.
      requestRun: function (jobId, nowMs, trigger) {
        var job = jobById(jobId);
        if (!job) return { ok: false, error: "unknown-job" };
        if (!job.enabled)
          return { ok: false, error: "job-disabled" };
        if (activeRunFor(jobId))
          return { ok: false, error: "already-active" };
        var queued = queueRun(job,
          inList(["manual", "scheduled", "retry"],
            trigger) ? trigger : "manual", nowMs);
        emit("run-queued", queued.run.id);
        return { ok: true,
          run: runView(queued.run, nowMs),
          intents: queued.intents };
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var started = [], intents = [];
        jobs.forEach(function (job) {
          var due = nextDueMs(job, now);
          if (due === null || due > now || !job.enabled)
            return;
          if (activeRunFor(job.id)) return;
          if (job.schedule.missedPolicy === "skip" &&
              now - due > DAY_MS) {
            job.lastRunMs = now; // skip the missed slot
            return;
          }
          var queued = queueRun(job, "scheduled", now);
          started.push(runView(queued.run, now));
          intents = intents.concat(queued.intents);
        });
        if (started.length) emit("tick", null);
        return { ok: true, nowMs: now, started: started,
          intents: intents };
      },
      // reportProgress: reports the progress.
      reportProgress: function (runId, progress, nowMs) {
        var run = runById(runId);
        if (!run) return { ok: false, error: "unknown-run" };
        if (run.state !== "running" && run.state !== "paused")
          return { ok: false, error: "run-not-active" };
        progress = progress || {};
        ["doneFiles", "totalFiles", "doneBytes",
          "totalBytes"].forEach(function (k) {
            if (num(progress[k]) !== null)
              run[k] = Math.round(clamp(progress[k], 0,
                1125899906842624));
          });
        if (run.doneBytes > run.totalBytes &&
            run.totalBytes > 0)
          run.doneBytes = run.totalBytes;
        if (run.doneFiles > run.totalFiles &&
            run.totalFiles > 0)
          run.doneFiles = run.totalFiles;
        if (progress.currentFile !== undefined)
          run.currentFile =
            clean(progress.currentFile, MAX_PATH) || "";
        if (progress.errors instanceof Array) {
          progress.errors.slice(0, MAX_ERRORS).forEach(
            function (e) {
              var message = clean(
                e && e.message ? e.message : e, 300);
              if (message && run.errors.length < MAX_ERRORS)
                run.errors.push({ message: message,
                  path: e && e.path ?
                    normalizePath(e.path) : null,
                  atMs: Math.round(num(nowMs) || 0) });
            });
        }
        emit("progress", runId);
        return { ok: true, run: runView(run, nowMs) };
      },
      // requestPauseRun: requests the pause run.
      requestPauseRun: function (runId) {
        var run = runById(runId);
        if (!run) return { ok: false, error: "unknown-run" };
        if (run.state !== "running")
          return { ok: false, error: "run-not-running" };
        run.state = "paused";
        emit("run-paused", runId);
        return { ok: true, intent: {
          type: "backup-pause", runId: runId,
          jobId: run.jobId } };
      },
      // requestResumeRun: requests the resume run.
      requestResumeRun: function (runId, nowMs) {
        var run = runById(runId);
        if (!run) return { ok: false, error: "unknown-run" };
        if (run.state !== "paused" &&
            run.state !== "interrupted")
          return { ok: false, error: "run-not-paused" };
        var running = runs.filter(function (r) {
          return r.state === "running";
        }).length;
        if (running >= maxConcurrent) {
          run.state = "queued";
          emit("run-queued", runId);
          return { ok: true, run: runView(run, nowMs),
            intents: [] };
        }
        run.state = "running";
        if (run.startedMs === null)
          run.startedMs = Math.round(num(nowMs) || 0);
        emit("run-resumed", runId);
        return { ok: true, run: runView(run, nowMs),
          intents: [{ type: "backup-resume",
            runId: runId, jobId: run.jobId }] };
      },
      // requestCancelRun: requests the cancel run.
      requestCancelRun: function (runId, opts) {
        opts = opts || {};
        var run = runById(runId);
        if (!run) return { ok: false, error: "unknown-run" };
        if (!inList(["queued", "running", "paused"],
            run.state))
          return { ok: false, error: "run-not-active" };
        if (run.state === "running" &&
            opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        var wasRunning = run.state === "running";
        run.state = "cancelled";
        run.finishedMs = Math.round(num(opts.nowMs) || 0);
        var intents = wasRunning ?
          promoteQueued(opts.nowMs) : [];
        emit("run-cancelled", runId);
        return { ok: true, run: runView(run, opts.nowMs),
          intents: [{ type: "backup-cancel",
            runId: runId, jobId: run.jobId }]
            .concat(intents) };
      },
      // reportRunResult: reports the run result.
      reportRunResult: function (runId, result, nowMs) {
        var run = runById(runId);
        if (!run) return { ok: false, error: "unknown-run" };
        if (!inList(["running", "paused", "queued"],
            run.state))
          return { ok: false, error: "run-not-active" };
        result = result || {};
        var job = jobById(run.jobId);
        run.finishedMs = Math.round(num(nowMs) || 0);
        if (result.ok === false) {
          run.state = "failed";
          run.error = clean(result.error, 300) || "failed";
        } else {
          run.state = "done";
          run.error = null;
          run.verified = !!result.verified;
          if (run.totalBytes) run.doneBytes = run.totalBytes;
          if (run.totalFiles) run.doneFiles = run.totalFiles;
          if (job) {
            job.lastSuccessMs = run.finishedMs;
            if (result.snapshot) {
              var snapRaw = clone(result.snapshot);
              snapRaw.jobId = job.id;
              if (!snapRaw.atMs)
                snapRaw.atMs = run.finishedMs;
              var v = validateSnapshot(snapRaw);
              if (!v.error &&
                  !snapshotById(v.snapshot.id) &&
                  snapshots.length < MAX_SNAPSHOTS) {
                snapshots.push(v.snapshot);
                run.snapshotId = v.snapshot.id;
                job.lastSnapshotId = v.snapshot.id;
              }
            }
          }
        }
        var intents = promoteQueued(nowMs);
        emit("run-finished", runId);
        return { ok: true, run: runView(run, nowMs),
          intents: intents,
          prunePlan: job && run.state === "done" ?
            prunePlan(job, nowMs) : null };
      },
      // runs: returns the runs.
      runs: function (query, nowMs) {
        query = query || {};
        var list = runs.filter(function (r) {
          if (query.jobId && r.jobId !== query.jobId)
            return false;
          if (query.state && r.state !== query.state)
            return false;
          return true;
        }).slice(0).reverse();
        var limit = clamp(Math.round(
          num(query.limit) === null ? 50 : query.limit),
          1, MAX_RUNS);
        return { total: list.length,
          runs: list.slice(0, limit).map(function (r) {
            return runView(r, nowMs);
          }) };
      },
      // run: runs.
      run: function (id, nowMs) {
        var r = runById(id);
        return r ? runView(r, nowMs) : null;
      },
      // reportSnapshots: reports the snapshots.
      reportSnapshots: function (jobId, rawList) {
        var job = jobById(jobId);
        if (!job) return { ok: false, error: "unknown-job" };
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_SNAPSHOTS)
          return { ok: false, error: "too-many-snapshots" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var raw = clone(rawList[i] || {});
          raw.jobId = jobId;
          var v = validateSnapshot(raw);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.snapshot.id])
            return { ok: false, error: "duplicate-id:" + i };
          seen[v.snapshot.id] = true;
          next.push(v.snapshot);
        }
        snapshots = snapshots.filter(function (s) {
          return s.jobId !== jobId;
        }).concat(next);
        emit("snapshots", jobId);
        return { ok: true, snapshots: next.length };
      },
      // snapshots: returns the snapshots.
      snapshots: function (jobId) {
        return snapshots.filter(function (s) {
          return !jobId || s.jobId === jobId;
        }).sort(function (a, b) {
          return b.atMs - a.atMs;
        }).map(snapshotView);
      },
      // pinSnapshot: pins the snapshot.
      pinSnapshot: function (id, pinned) {
        var s = snapshotById(id);
        if (!s) return { ok: false, error: "unknown-snapshot" };
        s.pinned = pinned !== false;
        emit("snapshot-pinned", id);
        return { ok: true, snapshot: snapshotView(s) };
      },
      // retentionPlan: plans the retention.
      retentionPlan: function (jobId, nowMs) {
        var job = jobById(jobId);
        if (!job) return { ok: false, error: "unknown-job" };
        var plan = prunePlan(job, nowMs);
        return { ok: true, jobId: jobId, keep: plan.keep,
          prune: plan.prune,
          reclaimBytes: plan.reclaimBytes };
      },
      // requestPrune: requests the prune.
      requestPrune: function (jobId, nowMs, opts) {
        opts = opts || {};
        var job = jobById(jobId);
        if (!job) return { ok: false, error: "unknown-job" };
        var plan = prunePlan(job, nowMs);
        if (!plan.prune.length)
          return { ok: true, intent: null, prune: [],
            reclaimBytes: 0 };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required",
            prune: plan.prune,
            reclaimBytes: plan.reclaimBytes };
        emit("prune-requested", jobId);
        return { ok: true, intent: {
          type: "backup-prune", jobId: jobId,
          snapshotIds: plan.prune.map(function (s) {
            return s.id;
          }),
          reclaimBytes: plan.reclaimBytes },
          prune: plan.prune,
          reclaimBytes: plan.reclaimBytes };
      },
      // reportPruned: reports the pruned.
      reportPruned: function (jobId, snapshotIds) {
        if (!jobById(jobId))
          return { ok: false, error: "unknown-job" };
        var ids = snapshotIds instanceof Array ?
          snapshotIds : [];
        var before = snapshots.length;
        snapshots = snapshots.filter(function (s) {
          return !(s.jobId === jobId &&
            ids.indexOf(s.id) >= 0 && !s.pinned);
        });
        emit("pruned", jobId);
        return { ok: true,
          removed: before - snapshots.length };
      },
      // reportConflicts: reports the conflicts.
      reportConflicts: function (jobId, rawList, nowMs) {
        if (!jobById(jobId))
          return { ok: false, error: "unknown-job" };
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_CONFLICTS)
          return { ok: false, error: "too-many-conflicts" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var raw = clone(rawList[i] || {});
          raw.jobId = jobId;
          if (raw.detectedMs === undefined)
            raw.detectedMs = Math.round(num(nowMs) || 0);
          var v = validateConflict(raw);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.conflict.id])
            return { ok: false, error: "duplicate-id:" + i };
          seen[v.conflict.id] = true;
          next.push(v.conflict);
        }
        conflicts = conflicts.filter(function (c) {
          return c.jobId !== jobId || c.resolution;
        }).concat(next);
        emit("conflicts", jobId);
        return { ok: true, conflicts: next.length,
          unresolved: next.filter(function (c) {
            return !c.resolution;
          }).length };
      },
      // conflicts: returns the conflicts.
      conflicts: function (jobId, includeResolved) {
        return conflicts.filter(function (c) {
          if (jobId && c.jobId !== jobId) return false;
          return includeResolved || !c.resolution;
        }).map(function (c) { return clone(c); });
      },
      // resolveConflict: resolves the conflict.
      resolveConflict: function (id, resolution) {
        if (!inList(CONFLICT_RESOLUTIONS, resolution))
          return { ok: false, error: "bad-resolution" };
        for (var i = 0; i < conflicts.length; i++)
          if (conflicts[i].id === id) {
            if (conflicts[i].resolution)
              return { ok: false,
                error: "already-resolved" };
            conflicts[i].resolution = resolution;
            emit("conflict-resolved", id);
            return { ok: true,
              conflict: clone(conflicts[i]),
              intent: { type: "sync-resolve-conflict",
                conflictId: id,
                jobId: conflicts[i].jobId,
                path: conflicts[i].path,
                resolution: resolution } };
          }
        return { ok: false, error: "unknown-conflict" };
      },
      // requestRestore: requests the restore.
      requestRestore: function (snapshotId, opts) {
        opts = opts || {};
        var s = snapshotById(snapshotId);
        if (!s)
          return { ok: false, error: "unknown-snapshot" };
        var job = jobById(s.jobId);
        var target = opts.targetPath === undefined ?
          null : normalizePath(opts.targetPath);
        if (opts.targetPath !== undefined && !target)
          return { ok: false, error: "bad-target" };
        var paths = [];
        if (opts.paths !== undefined) {
          if (!(opts.paths instanceof Array) ||
              opts.paths.length > MAX_SOURCES)
            return { ok: false, error: "bad-paths" };
          for (var i = 0; i < opts.paths.length; i++) {
            var p = normalizePath(opts.paths[i]);
            if (!p) return { ok: false, error: "bad-paths" };
            paths.push(p);
          }
        }
        var policy = opts.policy || "fail";
        if (!inList(["fail", "skip", "replace", "rename"],
            policy))
          return { ok: false, error: "bad-policy" };
        if (policy === "replace" && opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        emit("restore-requested", snapshotId);
        return { ok: true, intent: {
          type: "backup-restore", snapshotId: snapshotId,
          jobId: s.jobId,
          destination: job ? clone(job.destination) : null,
          targetPath: target, paths: paths,
          policy: policy, verify: opts.verify !== false } };
      },
      // requestVerify: requests the verify.
      requestVerify: function (snapshotId) {
        var s = snapshotById(snapshotId);
        if (!s)
          return { ok: false, error: "unknown-snapshot" };
        emit("verify-requested", snapshotId);
        return { ok: true, intent: {
          type: "backup-verify", snapshotId: snapshotId,
          jobId: s.jobId, checksum: s.checksum } };
      },
      // reportVerified: reports the verified.
      reportVerified: function (snapshotId, ok) {
        var s = snapshotById(snapshotId);
        if (!s)
          return { ok: false, error: "unknown-snapshot" };
        s.verified = !!ok;
        emit("verified", snapshotId);
        return { ok: true, snapshot: snapshotView(s) };
      },
      // reportDestination: reports the destination.
      reportDestination: function (jobId, report, nowMs) {
        if (!jobById(jobId))
          return { ok: false, error: "unknown-job" };
        report = report || {};
        var total = num(report.totalBytes);
        var free = num(report.freeBytes);
        if ((total !== null && total < 0) ||
            (free !== null && (free < 0 ||
              (total !== null && free > total))))
          return { ok: false, error: "bad-capacity" };
        destinations[jobId] = {
          totalBytes: total === null ? null :
            Math.round(total),
          freeBytes: free === null ? null :
            Math.round(free),
          usedPct: total && free !== null ?
            Math.round(1000 * (total - free) / total) / 10 :
            null,
          reachable: report.reachable !== false,
          atMs: Math.round(num(nowMs) || 0) };
        emit("destination", jobId);
        return { ok: true,
          capacity: clone(destinations[jobId]) };
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var staleJobs = [], failedJobs = [];
        jobs.forEach(function (job) {
          if (!job.enabled) return;
          var last = runs.filter(function (r) {
            return r.jobId === job.id &&
              inList(["done", "failed", "cancelled",
                "interrupted"], r.state);
          }).sort(function (a, b) {
            return (b.finishedMs || 0) -
              (a.finishedMs || 0);
          })[0];
          if (last && last.state === "failed")
            failedJobs.push(job.id);
          var successAge = job.lastSuccessMs === null ?
            null : now - job.lastSuccessMs;
          var expected = job.schedule.kind === "interval" ?
            job.schedule.intervalMs * 2 :
            job.schedule.kind === "daily" ? 2 * DAY_MS :
            job.schedule.kind === "weekly" ? 14 * DAY_MS :
            null;
          if (expected !== null &&
              (successAge === null || successAge > expected))
            staleJobs.push(job.id);
        });
        var unresolved = conflicts.filter(function (c) {
          return !c.resolution;
        }).length;
        var score = 100 - failedJobs.length * 20 -
          staleJobs.length * 15 -
          Math.min(20, unresolved * 2);
        return { score: clamp(Math.round(score), 0, 100),
          jobs: jobs.length,
          enabledJobs: jobs.filter(function (j) {
            return j.enabled;
          }).length,
          running: runs.filter(function (r) {
            return r.state === "running";
          }).length,
          queued: runs.filter(function (r) {
            return r.state === "queued";
          }).length,
          staleJobs: staleJobs, failedJobs: failedJobs,
          unresolvedConflicts: unresolved,
          snapshots: snapshots.length,
          snapshotBytes: snapshots.reduce(function (a, s) {
            return a + s.sizeBytes;
          }, 0) };
      },
      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { jobs: jobs.length, runs: runs.length,
          snapshots: snapshots.length,
          conflicts: conflicts.length,
          unresolvedConflicts: conflicts.filter(
            function (c) { return !c.resolution; }).length,
          health: model.health(nowMs) };
      },
      // view: builds the read-only view of the current state.
      // UI: backup sync surface descriptor/view.
      view: function (nowMs) {
        return { jobs: model.jobs(nowMs),
          runs: model.runs({ limit: 20 }, nowMs).runs,
          snapshots: model.snapshots(),
          conflicts: model.conflicts(),
          health: model.health(nowMs),
          canUndo: model.canUndo(),
          canRedo: model.canRedo() };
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
        emit("undo", null);
        return { ok: true, jobs: jobs.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, jobs: jobs.length };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { maxConcurrent: maxConcurrent,
          jobs: clone(jobs),
          runs: runs.map(function (r) {
            var c = clone(r);
            if (c.state === "running" ||
                c.state === "paused")
              c.state = "interrupted";
            return c;
          }),
          snapshots: clone(snapshots),
          conflicts: clone(conflicts),
          destinations: clone(destinations), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.jobs instanceof Array) ||
            !(snap.runs instanceof Array) ||
            !(snap.snapshots instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        if (snap.jobs.length > MAX_JOBS)
          errors.push("jobs-full");
        if (snap.runs.length > MAX_RUNS)
          errors.push("too-many-runs");
        if (snap.snapshots.length > MAX_SNAPSHOTS)
          errors.push("too-many-snapshots");
        var priorJobs = jobs;
        var nextJobs = [], seenJobs = {};
        snap.jobs.slice(0, MAX_JOBS).forEach(
          function (raw, i) {
            var v = validateJob(raw, nowMs);
            if (v.error) {
              errors.push(v.error + ":job:" + i);
              return;
            }
            if (seenJobs[v.job.id]) {
              errors.push("duplicate-id:job:" + i);
              return;
            }
            seenJobs[v.job.id] = true;
            nextJobs.push(v.job);
          });
        // Snapshot/conflict validation reads jobById, so
        // stage the candidate jobs, roll back on error.
        jobs = nextJobs;
        var nextSnapshots = [], seenSnapshots = {};
        snap.snapshots.slice(0, MAX_SNAPSHOTS).forEach(
          function (raw, i) {
            var v = validateSnapshot(raw);
            if (v.error) {
              errors.push(v.error + ":snapshot:" + i);
              return;
            }
            if (seenSnapshots[v.snapshot.id]) {
              errors.push("duplicate-id:snapshot:" + i);
              return;
            }
            seenSnapshots[v.snapshot.id] = true;
            nextSnapshots.push(v.snapshot);
          });
        var nextConflicts = [], seenConflicts = {};
        var rawConflicts = snap.conflicts || [];
        if (!(rawConflicts instanceof Array)) {
          errors.push("bad-conflicts");
          rawConflicts = [];
        }
        if (rawConflicts.length > MAX_CONFLICTS)
          errors.push("too-many-conflicts");
        rawConflicts.slice(0, MAX_CONFLICTS).forEach(
          function (raw, i) {
            var v = validateConflict(raw);
            if (v.error) {
              errors.push(v.error + ":conflict:" + i);
              return;
            }
            if (seenConflicts[v.conflict.id]) {
              errors.push("duplicate-id:conflict:" + i);
              return;
            }
            seenConflicts[v.conflict.id] = true;
            nextConflicts.push(v.conflict);
          });
        var nextRuns = [], seenRuns = {};
        snap.runs.slice(-MAX_RUNS).forEach(
          function (raw, i) {
            if (!raw || typeof raw !== "object" ||
                !clean(raw.id, MAX_ID) ||
                !seenJobs[raw.jobId]) {
              errors.push("bad-run:" + i);
              return;
            }
            if (seenRuns[raw.id]) {
              errors.push("duplicate-id:run:" + i);
              return;
            }
            seenRuns[raw.id] = true;
            var runState = inList(RUN_STATES, raw.state) ?
              raw.state : "interrupted";
            // Live work never restores as live.
            if (runState === "running" ||
                runState === "paused" ||
                runState === "queued")
              runState = "interrupted";
            nextRuns.push({ id: raw.id, jobId: raw.jobId,
              state: runState,
              trigger: inList(["manual", "scheduled",
                "retry"], raw.trigger) ? raw.trigger :
                "manual",
              queuedMs: Math.round(num(raw.queuedMs) || 0),
              startedMs: num(raw.startedMs) === null ? null :
                Math.round(raw.startedMs),
              finishedMs: num(raw.finishedMs) === null ?
                null : Math.round(raw.finishedMs),
              doneFiles: Math.round(clamp(
                num(raw.doneFiles) || 0, 0, 100000000)),
              totalFiles: Math.round(clamp(
                num(raw.totalFiles) || 0, 0, 100000000)),
              doneBytes: Math.round(clamp(
                num(raw.doneBytes) || 0, 0,
                1125899906842624)),
              totalBytes: Math.round(clamp(
                num(raw.totalBytes) || 0, 0,
                1125899906842624)),
              currentFile: clean(raw.currentFile,
                MAX_PATH) || "",
              errors: (raw.errors instanceof Array ?
                raw.errors : []).slice(0, MAX_ERRORS)
                .map(function (e) {
                  return { message: clean(e && e.message,
                      300) || "error",
                    path: e && e.path ?
                      normalizePath(e.path) : null,
                    atMs: Math.round(num(e && e.atMs) ||
                      0) };
                }),
              error: clean(raw.error, 300),
              snapshotId: clean(raw.snapshotId, MAX_ID),
              verified: !!raw.verified });
          });
        if (errors.length) {
          jobs = priorJobs;
          return { ok: false, errors: errors };
        }
        runs = nextRuns;
        snapshots = nextSnapshots;
        conflicts = nextConflicts;
        destinations = {};
        if (snap.destinations &&
            typeof snap.destinations === "object")
          Object.keys(snap.destinations).forEach(
            function (jobId) {
              if (!seenJobs[jobId]) return;
              var d = snap.destinations[jobId] || {};
              destinations[jobId] = {
                totalBytes: num(d.totalBytes) === null ?
                  null : Math.round(d.totalBytes),
                freeBytes: num(d.freeBytes) === null ?
                  null : Math.round(d.freeBytes),
                usedPct: num(d.usedPct),
                reachable: d.reachable !== false,
                atMs: Math.round(num(d.atMs) || 0) };
            });
        if (num(snap.maxConcurrent) !== null)
          maxConcurrent = clamp(Math.round(
            snap.maxConcurrent), 1, 8);
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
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
    return model;
  }

  return { createBackupSync: createBackupSync,
    MODES: MODES.slice(0), RUN_STATES: RUN_STATES.slice(0),
    SCHEDULE_KINDS: SCHEDULE_KINDS.slice(0),
    SECRET_FIELDS: SECRET_FIELDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = BackupSyncModel;
if (typeof globalThis !== "undefined")
  globalThis.BackupSyncModel = BackupSyncModel;
