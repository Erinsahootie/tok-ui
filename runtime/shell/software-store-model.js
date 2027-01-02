// Software store/update model (rustos UI R20): pure
// JS, ES5. Catalog, install/update/uninstall intent
// queue (one active), progress, held updates, and a
// rollback seam (previous version kept). No network,
// package or signature claim: the host fetches/verifies
// and applies {type:"store-job"} intents, reporting
// progress/complete/fail back. A failed job leaves the
// installed version untouched. Caller time, validation
// never throws, caps explicit.
var SoftwareStoreModel = (function () {
  var MAX_APPS = 512, MAX_QUEUE = 32, MAX_HISTORY = 32;
  var MAX_TITLE = 80, MAX_ID = 64, MAX_DEPS = 16;
  var PHASES = ["downloading", "installing", "verifying"];

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "").replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // parseVersion: parses a dotted version into numeric parts.
  function parseVersion(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.replace(/^\s+|\s+$/g, ""));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] :
      null;
  }
  // compareVersions: compares two dotted versions.
  function compareVersions(a, b) {
    var pa = parseVersion(a), pb = parseVersion(b), i;
    if (!pa || !pb) return null;
    for (i = 0; i < 3; i++)
      if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
    return 0;
  }

  // createSoftwareStore: creates the software store model with validated
  // state and intents.
  function createSoftwareStore() {
    var apps = {};       // id -> catalog entry + install state
    var order = [];
    var jobs = [];       // queued + active, in order
    var history = [];
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validateApp: validates the app.
    function validateApp(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var title = clean(raw.title, MAX_TITLE);
      if (!id) return { error: "bad-id" };
      if (!title) return { error: "bad-title" };
      if (!parseVersion(raw.version))
        return { error: "bad-version" };
      if (raw.installedVersion !== undefined &&
          raw.installedVersion !== null &&
          !parseVersion(raw.installedVersion))
        return { error: "bad-installed-version" };
      var size = num(raw.sizeBytes);
      if (size === null || size < 0)
        return { error: "bad-size" };
      var deps = [], list = raw.requires || [], i;
      if (!(list instanceof Array)) list = [];
      for (i = 0; i < list.length && i < MAX_DEPS; i++) {
        var d = clean(list[i], MAX_ID);
        if (!d || d === id) return { error: "bad-dependency" };
        if (deps.indexOf(d) < 0) deps.push(d);
      }
      var rating = num(raw.rating);
      return { app: { id: id, title: title,
        version: raw.version, sizeBytes: Math.round(size),
        category: clean(raw.category, 40) || "misc",
        desc: clean(raw.desc, 300) || "",
        channel: raw.channel === "beta" ? "beta" : "stable",
        rating: rating === null ? null :
          Math.max(0, Math.min(5, rating)),
        requires: deps,
        installedVersion: raw.installedVersion || null,
        previousVersion: null, held: false } };
    }
    // appView: returns the app view.
    function appView(a) {
      var update = a.installedVersion &&
        compareVersions(a.version, a.installedVersion) > 0;
      return { id: a.id, title: a.title, version: a.version,
        installedVersion: a.installedVersion,
        previousVersion: a.previousVersion,
        sizeBytes: a.sizeBytes, category: a.category,
        desc: a.desc, channel: a.channel, rating: a.rating,
        requires: a.requires.slice(0), held: a.held,
        installed: !!a.installedVersion,
        updateAvailable: !!update,
        canRollback: !!a.previousVersion &&
          a.previousVersion !== a.installedVersion };
    }
    // jobView: returns the job view.
    function jobView(j) {
      return { id: j.id, appId: j.appId, action: j.action,
        fromVersion: j.fromVersion, toVersion: j.toVersion,
        state: j.state, phase: j.phase,
        progressBytes: j.progressBytes,
        totalBytes: j.totalBytes,
        percent: j.totalBytes ?
          Math.floor(100 * j.progressBytes / j.totalBytes) :
          (j.state === "done" ? 100 : 0),
        error: j.error || null };
    }
    // activeJob: returns the active job.
    function activeJob() {
      for (var i = 0; i < jobs.length; i++)
        if (jobs[i].state === "active" ||
            jobs[i].state === "cancelling") return jobs[i];
      return null;
    }
    // queuedFor: returns the queued for.
    function queuedFor(appId) {
      for (var i = 0; i < jobs.length; i++)
        if (jobs[i].appId === appId) return jobs[i];
      return null;
    }
    // finish: finishes.
    function finish(job, state, error) {
      job.state = state; job.error = error || null;
      jobs.splice(jobs.indexOf(job), 1);
      history.push(jobView(job));
      if (history.length > MAX_HISTORY) history.shift();
      emit("job", job.appId);
    }
    // enqueue: returns the enqueue.
    function enqueue(app, action, toVersion, nowMs) {
      if (jobs.length >= MAX_QUEUE)
        return { ok: false, error: "queue-full" };
      var job = { id: "j" + (++seq), appId: app.id,
        action: action,
        fromVersion: app.installedVersion,
        toVersion: toVersion, state: "queued",
        phase: null, progressBytes: 0,
        totalBytes: action === "uninstall" ? 0 :
          app.sizeBytes, error: null,
        queuedAtMs: Math.round(num(nowMs) || 0) };
      jobs.push(job); emit("job", app.id);
      return { ok: true, job: jobView(job) };
    }
    // Queue missing dependencies first (depth-capped,
    // cycle-safe). Returns error string or null.
    function queueDeps(app, nowMs, seen, depth) {
      if (depth > 8) return "dependency-too-deep";
      for (var i = 0; i < app.requires.length; i++) {
        var dep = apps[app.requires[i]];
        if (!dep) return "unknown-dependency:" +
          app.requires[i];
        if (seen[dep.id]) return "dependency-cycle";
        if (dep.installedVersion || queuedFor(dep.id))
          continue;
        seen[dep.id] = 1;
        var err = queueDeps(dep, nowMs, seen, depth + 1);
        if (err) return err;
        var r = enqueue(dep, "install", dep.version, nowMs);
        if (!r.ok) return r.error;
      }
      return null;
    }

    var model = {
      // setCatalog: sets the catalog.
      setCatalog: function (list) {
        if (!(list instanceof Array))
          return { ok: false, errors: ["not-an-array"] };
        var errors = [], i;
        for (i = 0; i < list.length; i++) {
          var v = validateApp(list[i]);
          if (v.error) { errors.push(v.error + ":" + i); continue; }
          var cur = apps[v.app.id];
          if (cur) {
            // Refresh catalog fields; install state is
            // the model's, never overwritten by a listing.
            v.app.installedVersion = cur.installedVersion;
            v.app.previousVersion = cur.previousVersion;
            v.app.held = cur.held;
          } else {
            if (order.length >= MAX_APPS) {
              errors.push("catalog-full:" + i); continue;
            }
            order.push(v.app.id);
          }
          apps[v.app.id] = v.app;
        }
        emit("catalog", null);
        return { ok: errors.length === 0, errors: errors,
          count: order.length };
      },
      // app: returns the app.
      app: function (id) {
        return apps[id] ? appView(apps[id]) : null;
      },
      // browse: returns the browse.
      browse: function (category, sort) {
        var out = order.map(function (id) {
          return appView(apps[id]); });
        if (category)
          out = out.filter(function (a) {
            return a.category === category; });
        out.sort(function (a, b) {
          if (sort === "rating")
            return (b.rating || 0) - (a.rating || 0);
          if (sort === "size") return a.sizeBytes - b.sizeBytes;
          return a.title.toLowerCase() < b.title.toLowerCase() ?
            -1 : 1;
        });
        return out;
      },
      // categories: returns the categories.
      categories: function () {
        var seen = {}, out = [], i;
        for (i = 0; i < order.length; i++) {
          var c = apps[order[i]].category;
          if (!seen[c]) { seen[c] = 1; out.push(c); }
        }
        return out.sort();
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.browse();
        q = q.toLowerCase();
        var scored = [], i;
        for (i = 0; i < order.length; i++) {
          var a = apps[order[i]], score = -1;
          var t = a.title.toLowerCase();
          if (t.indexOf(q) === 0) score = 3;
          else if (t.indexOf(q) >= 0) score = 2;
          else if (a.desc.toLowerCase().indexOf(q) >= 0 ||
              a.category.toLowerCase().indexOf(q) >= 0)
            score = 1;
          if (score >= 0) scored.push({ a: a, score: score });
        }
        scored.sort(function (x, y) {
          return y.score - x.score ||
            (x.a.title < y.a.title ? -1 : 1); });
        return scored.slice(0, 50).map(function (s) {
          return appView(s.a); });
      },
      // updatesAvailable: returns the updates available.
      updatesAvailable: function () {
        return order.map(function (id) {
          return appView(apps[id]); })
          .filter(function (a) { return a.updateAvailable; });
      },
      // holdUpdate: updates the hold.
      holdUpdate: function (id, held) {
        if (!apps[id]) return { ok: false, error: "unknown-id" };
        apps[id].held = !!held; emit("app", id);
        return { ok: true, held: apps[id].held };
      },
      // install: returns the install.
      install: function (id, nowMs) {
        var a = apps[id];
        if (!a) return { ok: false, error: "unknown-id" };
        if (a.installedVersion)
          return { ok: false, error: "already-installed" };
        if (queuedFor(id))
          return { ok: false, error: "already-queued" };
        var seen = {}; seen[id] = 1;
        var err = queueDeps(a, nowMs, seen, 0);
        if (err) return { ok: false, error: err };
        return enqueue(a, "install", a.version, nowMs);
      },
      // update: updates.
      update: function (id, nowMs) {
        var a = apps[id];
        if (!a) return { ok: false, error: "unknown-id" };
        if (!a.installedVersion)
          return { ok: false, error: "not-installed" };
        if (compareVersions(a.version,
            a.installedVersion) <= 0)
          return { ok: false, error: "no-update" };
        if (queuedFor(id))
          return { ok: false, error: "already-queued" };
        var seen = {}; seen[id] = 1;
        var err = queueDeps(a, nowMs, seen, 0);
        if (err) return { ok: false, error: err };
        return enqueue(a, "update", a.version, nowMs);
      },
      // updateAll: updates the all.
      updateAll: function (nowMs) {
        var queued = [], skippedHeld = [], i;
        var ups = model.updatesAvailable();
        for (i = 0; i < ups.length; i++) {
          if (ups[i].held) { skippedHeld.push(ups[i].id); continue; }
          var r = model.update(ups[i].id, nowMs);
          if (r.ok) queued.push(r.job.id);
        }
        return { ok: true, queued: queued,
          skippedHeld: skippedHeld,
          totalBytes: model.queuedBytes() };
      },
      // uninstall: returns the uninstall.
      uninstall: function (id, nowMs) {
        var a = apps[id];
        if (!a) return { ok: false, error: "unknown-id" };
        if (!a.installedVersion)
          return { ok: false, error: "not-installed" };
        if (queuedFor(id))
          return { ok: false, error: "already-queued" };
        // Refuse while an installed app needs this one.
        for (var i = 0; i < order.length; i++) {
          var other = apps[order[i]];
          if (other.id !== id && other.installedVersion &&
              other.requires.indexOf(id) >= 0)
            return { ok: false, error: "required-by",
              by: other.id };
        }
        return enqueue(a, "uninstall", null, nowMs);
      },
      // rollback: returns the rollback.
      rollback: function (id, nowMs) {
        var a = apps[id];
        if (!a) return { ok: false, error: "unknown-id" };
        if (!a.previousVersion ||
            a.previousVersion === a.installedVersion)
          return { ok: false, error: "no-rollback" };
        if (queuedFor(id))
          return { ok: false, error: "already-queued" };
        return enqueue(a, "rollback", a.previousVersion,
          nowMs);
      },
      // queuedBytes: returns the queued bytes.
      queuedBytes: function () {
        var n = 0, i;
        for (i = 0; i < jobs.length; i++)
          n += Math.max(0, jobs[i].totalBytes -
            jobs[i].progressBytes);
        return n;
      },
      // jobs: returns the jobs.
      jobs: function () {
        return jobs.map(jobView);
      },
      // history: returns the change history.
      history: function () {
        return history.map(function (h) {
          var copy = {}, k;
          for (k in h) copy[k] = h[k];
          return copy; });
      },
      // startNext: starts the next.
      startNext: function () {
        if (activeJob())
          return { ok: false, error: "job-active" };
        for (var i = 0; i < jobs.length; i++) {
          if (jobs[i].state === "queued") {
            var j = jobs[i];
            j.state = "active"; j.phase = "downloading";
            emit("job", j.appId);
            return { ok: true, job: jobView(j),
              intent: { type: "store-job", jobId: j.id,
                appId: j.appId, action: j.action,
                fromVersion: j.fromVersion,
                toVersion: j.toVersion,
                totalBytes: j.totalBytes } };
          }
        }
        return { ok: false, error: "queue-empty" };
      },
      // progress: returns the progress.
      progress: function (jobId, phase, bytes) {
        var j = activeJob();
        if (!j || j.id !== jobId)
          return { ok: false, error: "not-active" };
        if (PHASES.indexOf(phase) < 0)
          return { ok: false, error: "bad-phase" };
        if (num(bytes) === null)
          return { ok: false, error: "bad-bytes" };
        j.phase = phase;
        // Progress never goes backwards within a job.
        j.progressBytes = Math.max(j.progressBytes,
          Math.min(j.totalBytes, Math.round(bytes)));
        emit("job", j.appId);
        return { ok: true, job: jobView(j) };
      },
      // complete: completes.
      complete: function (jobId) {
        var j = activeJob();
        if (!j || j.id !== jobId)
          return { ok: false, error: "not-active" };
        var a = apps[j.appId];
        if (a) {
          if (j.action === "uninstall") {
            a.previousVersion = a.installedVersion;
            a.installedVersion = null;
          } else {
            // Keep the outgoing version: rollback seam.
            // Completing a rollback swaps, so rolling
            // back again rolls forward.
            a.previousVersion = a.installedVersion;
            a.installedVersion = j.toVersion;
          }
        }
        j.progressBytes = j.totalBytes;
        var view = jobView(j);
        finish(j, "done", null);
        view.state = "done"; view.percent = 100;
        return { ok: true, job: view,
          app: a ? appView(a) : null };
      },
      // fail: builds a failure result with an error code.
      fail: function (jobId, reason) {
        var j = activeJob();
        if (!j || j.id !== jobId)
          return { ok: false, error: "not-active" };
        // Installed version untouched on failure.
        finish(j, "failed", clean(reason, 120) || "failed");
        return { ok: true };
      },
      // cancel: cancels.
      cancel: function (jobId) {
        for (var i = 0; i < jobs.length; i++) {
          if (jobs[i].id !== jobId) continue;
          var j = jobs[i];
          if (j.state === "queued") {
            finish(j, "cancelled", null);
            return { ok: true, cancelled: true };
          }
          if (j.state === "active") {
            j.state = "cancelling"; emit("job", j.appId);
            return { ok: true, cancelling: true,
              intent: { type: "store-cancel", jobId: j.id,
                appId: j.appId } };
          }
          return { ok: false, error: "already-cancelling" };
        }
        return { ok: false, error: "unknown-job" };
      },
      // noteCancelled: returns the note cancelled.
      noteCancelled: function (jobId) {
        var j = activeJob();
        if (!j || j.id !== jobId || j.state !== "cancelling")
          return { ok: false, error: "not-cancelling" };
        finish(j, "cancelled", null);
        return { ok: true };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq,
          apps: order.map(function (id) {
            var a = apps[id];
            return { id: a.id, title: a.title,
              version: a.version, sizeBytes: a.sizeBytes,
              category: a.category, desc: a.desc,
              channel: a.channel, rating: a.rating,
              requires: a.requires.slice(0),
              installedVersion: a.installedVersion,
              previousVersion: a.previousVersion,
              held: a.held }; }),
          jobs: jobs.map(function (j) {
            return { appId: j.appId, action: j.action,
              toVersion: j.toVersion }; }),
          history: model.history() };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        apps = {}; order = []; jobs = []; history = [];
        seq = Math.round(num(snap.seq) || 0);
        var list = snap.apps || [];
        for (i = 0; i < list.length; i++) {
          var raw = list[i] || {};
          var v = validateApp(raw);
          if (v.error) {
            errors.push(v.error + ":app:" + i); continue;
          }
          if (parseVersion(raw.previousVersion))
            v.app.previousVersion = raw.previousVersion;
          v.app.held = !!raw.held;
          if (apps[v.app.id]) {
            errors.push("duplicate-id:app:" + i); continue;
          }
          apps[v.app.id] = v.app; order.push(v.app.id);
        }
        // Active jobs restore as queued, never mid-flight.
        var jl = snap.jobs || [];
        for (i = 0; i < jl.length; i++) {
          var jr = jl[i] || {}, a = apps[jr.appId];
          if (!a || ["install", "update", "uninstall",
              "rollback"].indexOf(jr.action) < 0 ||
              queuedFor(jr.appId)) {
            errors.push("bad-job:" + i); continue;
          }
          var to = jr.action === "uninstall" ? null :
            (parseVersion(jr.toVersion) ? jr.toVersion :
              a.version);
          var r = enqueue(a, jr.action, to, 0);
          if (!r.ok) errors.push(r.error + ":job:" + i);
        }
        var hl = snap.history || [];
        for (i = 0; i < hl.length && i < MAX_HISTORY; i++)
          if (hl[i] && typeof hl[i] === "object")
            history.push(hl[i]);
        emit("restore", null);
        return { ok: errors.length === 0, errors: errors };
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

  return { createSoftwareStore: createSoftwareStore,
    compareVersions: compareVersions, MAX_APPS: MAX_APPS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SoftwareStoreModel;
if (typeof globalThis !== "undefined")
  globalThis.SoftwareStoreModel = SoftwareStoreModel;
