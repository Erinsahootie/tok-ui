// Files operations queue model (rustos UI R14): pure
// JS, ES5. Copy/move/trash/rename as queued intents with
// conflict handling and undo -- the model touches no
// filesystem. The host executes the intent startNext()
// hands out and reports progress/completion back; only
// then does undo become available, built from what the
// host confirmed actually happened.
//
// Rules:
//   - Paths absolute + normalised ("."/".." resolved,
//     duplicate slashes folded); with opts.root every
//     source/dest must stay inside it. Refused, never
//     clamped silently: relative path, escape, dest
//     inside its own source, move/copy onto itself,
//     duplicate sources (deduped), empty source list.
//   - Queue is sequential (one running op): queued ->
//     running -> done|failed|cancelled, plus "conflict"
//     (blocked before running) and paused queue. Caps:
//     64 queued ops, 256 sources/op, history 32.
//   - Conflicts: host passes existing dest paths at
//     enqueue (it listed the dest dir); policy decides:
//     "fail" (default: op parks in conflict until
//     resolveConflict picks per-op or per-item
//     skip/replace/rename), "skip", "replace", "rename"
//     (keep both: "name (copy)", "name (copy 2)", ...
//     avoiding existing AND other queued dests).
//     Skipped items are reported, never silently lost.
//   - Trash dest is opts.trashDir + basename (host
//     moves it there; restore is the undo). Undo stack
//     from completed ops: copy -> trash the copies,
//     move/rename -> move back, trash -> move back to
//     the original path. undo() enqueues the inverse
//     (conflict policy fail, so undo never clobbers);
//     completing an undo pushes redo. A failed/cancelled
//     op is not undoable; partial completion (host
//     reports per-item results) undoes only the items
//     that succeeded.
//   - Deterministic ids (op-1, op-2...), caller time,
//     validation never throws. snapshot() keeps queued
//     ops + undo/redo stacks; a running op restores as
//     queued (host must re-check dests: honest partial).
var FilesOpsModel = (function () {
  var OPS = ["copy", "move", "trash", "rename"];
  var POLICIES = ["fail", "skip", "replace", "rename"];
  var MAX_QUEUE = 64, MAX_SOURCES = 256, MAX_HISTORY = 32;

  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fb) {
    var n = Number(v);
    return isFinite(n) ? n : fb;
  }
  // normalize: normalises a value into the model form.
  function normalize(p) {
    if (typeof p !== "string" || p.charAt(0) !== "/")
      return null;
    if (/[\u0000-\u001f\u007f]/.test(p)) return null;
    var parts = p.split("/"), out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || s === ".") continue;
      if (s === "..") out.pop();
      else out.push(s);
    }
    return "/" + out.join("/");
  }
  // basename: returns the basename.
  function basename(p) {
    return p.slice(p.lastIndexOf("/") + 1);
  }
  // dirname: returns the dirname.
  function dirname(p) {
    var at = p.lastIndexOf("/");
    return at <= 0 ? "/" : p.slice(0, at);
  }
  // join: joins.
  function join(dir, name) {
    return dir === "/" ? "/" + name : dir + "/" + name;
  }
  // inside: reports whether it is inside.
  function inside(p, dir) {
    return dir === "/" || p === dir ||
      p.indexOf(dir + "/") === 0;
  }
  // "a.txt" -> "a (copy).txt", "a (copy 2).txt"; dotfiles
  // and extensionless names suffix at the end.
  function copyName(name, n) {
    var suffix = n <= 1 ? " (copy)" : " (copy " + n + ")";
    var dot = name.lastIndexOf(".");
    if (dot > 0)
      return name.slice(0, dot) + suffix + name.slice(dot);
    return name + suffix;
  }

  // createFileOps: creates the file ops model with validated state and
  // intents.
  function createFileOps(opts) {
    opts = opts || {};
    var root = opts.root ? normalize(opts.root) : null;
    var trashDir = normalize(opts.trashDir || "/trash") ||
      "/trash";
    var queue = [];       // ops not yet finished
    var history = [];     // finished ops, newest last
    var undoStack = [], redoStack = [];
    var paused = false;
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(ev) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host */ }
      }
    }
    // find: finds an entry by id.
    function find(id) {
      for (var i = 0; i < queue.length; i++)
        if (queue[i].id === id) return queue[i];
      return null;
    }
    // running: returns the running.
    function running() {
      for (var i = 0; i < queue.length; i++)
        if (queue[i].status === "running") return queue[i];
      return null;
    }
    // takenDests: returns the taken dests.
    function takenDests(exceptId) {
      var taken = {};
      for (var i = 0; i < queue.length; i++) {
        if (queue[i].id === exceptId) continue;
        for (var j = 0; j < queue[i].items.length; j++)
          taken[queue[i].items[j].dst] = true;
      }
      return taken;
    }
    // freeName: frees the name.
    function freeName(dst, taken) {
      if (!taken[dst]) return dst;
      var dir = dirname(dst), name = basename(dst);
      for (var n = 1; n < 1000; n++) {
        var cand = join(dir, copyName(name, n));
        if (!taken[cand]) return cand;
      }
      return dst;
    }
    // viewOp: returns the view op.
    function viewOp(op) {
      return { id: op.id, op: op.op, status: op.status,
        policy: op.policy, undoOf: op.undoOf || null,
        redoOf: op.redoOf || null,
        items: op.items.map(function (it) {
          return { src: it.src, dst: it.dst,
            action: it.action, result: it.result || null };
        }),
        conflicts: op.items.filter(function (it) {
          return it.action === "conflict";
        }).map(function (it) { return it.dst; }),
        progress: op.totalBytes > 0
          ? Math.min(1, op.doneBytes / op.totalBytes)
          : (op.status === "done" ? 1 : 0),
        doneBytes: op.doneBytes, totalBytes: op.totalBytes,
        reason: op.reason || null, createdAtMs: op.atMs };
    }
    // finish: finishes.
    function finish(op, status, reason) {
      op.status = status;
      op.reason = reason || null;
      queue.splice(queue.indexOf(op), 1);
      history.push(op);
      while (history.length > MAX_HISTORY) history.shift();
      emit({ type: "file-op-" + status, id: op.id,
        op: op.op });
      return viewOp(op);
    }
    // Inverse items from succeeded items only.
    function inverseOf(op) {
      var items = [];
      for (var i = 0; i < op.items.length; i++) {
        var it = op.items[i];
        if (it.result !== "done") continue;
        if (op.op === "copy")
          items.push({ src: it.dst,
            dst: join(trashDir, basename(it.dst)) });
        else // move / rename / trash all move back
          items.push({ src: it.dst, dst: it.src });
      }
      if (!items.length) return null;
      return { op: op.op === "copy" ? "trash" : "move",
        items: items };
    }

    var model = {
      // spec: {op, sources[], destDir (copy/move),
      // newName (rename, one source), policy, existing[]
      // (dest paths host knows exist), totalBytes, nowMs}
      enqueue: function (spec) {
        spec = spec || {};
        if (OPS.indexOf(spec.op) < 0)
          return { ok: false, reason: "bad-op" };
        if (queue.length >= MAX_QUEUE)
          return { ok: false, reason: "queue-full" };
        var policy = POLICIES.indexOf(spec.policy) >= 0
          ? spec.policy : "fail";
        var raw = spec.sources || [];
        var sources = [], seen = {};
        for (var i = 0; i < raw.length; i++) {
          var p = normalize(raw[i]);
          if (!p || p === "/")
            return { ok: false, reason: "bad-source",
              source: raw[i] };
          if (root && !inside(p, root))
            return { ok: false, reason: "outside-root",
              source: p };
          if (!seen[p]) { seen[p] = true; sources.push(p); }
        }
        if (!sources.length)
          return { ok: false, reason: "no-sources" };
        if (sources.length > MAX_SOURCES)
          return { ok: false, reason: "too-many-sources" };
        var destDir = null;
        if (spec.op === "copy" || spec.op === "move") {
          destDir = normalize(spec.destDir);
          if (!destDir)
            return { ok: false, reason: "bad-dest" };
          if (root && !inside(destDir, root))
            return { ok: false, reason: "outside-root",
              source: destDir };
        }
        if (spec.op === "rename") {
          if (sources.length !== 1)
            return { ok: false, reason: "rename-one-source" };
          var nn = String(spec.newName || "");
          if (!nn || nn.indexOf("/") >= 0 ||
              nn === "." || nn === "..")
            return { ok: false, reason: "bad-name" };
        }
        var existing = {};
        var ex = spec.existing || [];
        for (i = 0; i < ex.length; i++) {
          var ep = normalize(ex[i]);
          if (ep) existing[ep] = true;
        }
        var taken = takenDests(null);
        for (var t in existing) taken[t] = true;
        var items = [];
        for (i = 0; i < sources.length; i++) {
          var src = sources[i], dst;
          if (spec.op === "trash")
            dst = join(trashDir, basename(src));
          else if (spec.op === "rename")
            dst = join(dirname(src), String(spec.newName));
          else dst = join(destDir, basename(src));
          if (dst === src)
            return { ok: false, reason: "same-path",
              source: src };
          if ((spec.op === "copy" || spec.op === "move") &&
              inside(dst, src) && dst !== src)
            return { ok: false, reason: "dest-inside-source",
              source: src };
          var action = "run";
          if (existing[dst]) {
            if (policy === "skip") action = "skip";
            else if (policy === "replace") action = "replace";
            else if (policy === "rename") {
              dst = freeName(dst, taken);
              action = "run";
            } else action = "conflict";
          } else if (taken[dst] && policy === "rename") {
            dst = freeName(dst, taken);
          }
          taken[dst] = true;
          items.push({ src: src, dst: dst, action: action,
            result: null });
        }
        seq++;
        var op = { id: "op-" + seq, op: spec.op,
          policy: policy, items: items,
          status: items.some(function (it) {
            return it.action === "conflict";
          }) ? "conflict" : "queued",
          doneBytes: 0,
          totalBytes: Math.max(0, num(spec.totalBytes, 0)),
          atMs: num(spec.nowMs, 0),
          undoOf: spec.undoOf || null,
          redoOf: spec.redoOf || null, reason: null };
        queue.push(op);
        emit({ type: "file-op-queued", id: op.id,
          op: op.op, status: op.status });
        return { ok: true, id: op.id, status: op.status,
          conflicts: viewOp(op).conflicts,
          skipped: items.filter(function (it) {
            return it.action === "skip";
          }).map(function (it) { return it.dst; }) };
      },
      // Resolve a parked conflict op: one policy for all
      // conflicted items, or {dst: policy} per item.
      resolveConflict: function (id, choice) {
        var op = find(id);
        if (!op) return { ok: false, reason: "unknown-op" };
        if (op.status !== "conflict")
          return { ok: false, reason: "not-conflicted" };
        var taken = takenDests(id);
        for (var i = 0; i < op.items.length; i++)
          taken[op.items[i].dst] = true;
        for (i = 0; i < op.items.length; i++) {
          var it = op.items[i];
          if (it.action !== "conflict") continue;
          var pol = typeof choice === "string"
            ? choice : (choice && choice[it.dst]);
          if (pol === "skip") it.action = "skip";
          else if (pol === "replace") it.action = "replace";
          else if (pol === "rename") {
            // Original dst stays taken (it exists), so
            // freeName yields the " (copy)" variant.
            it.dst = freeName(it.dst, taken);
            taken[it.dst] = true;
            it.action = "run";
          } else {
            return { ok: false, reason: "unresolved",
              dst: it.dst };
          }
        }
        op.status = "queued";
        emit({ type: "file-op-queued", id: op.id,
          op: op.op, status: op.status });
        return { ok: true, id: id, status: op.status,
          items: viewOp(op).items };
      },
      // Hand the next runnable op to the host as an
      // intent. One running at a time; paused/conflict
      // ops are skipped over, never reordered past a
      // running op.
      startNext: function () {
        if (paused) return { ok: false, reason: "paused" };
        if (running()) return { ok: false, reason: "busy" };
        for (var i = 0; i < queue.length; i++) {
          var op = queue[i];
          if (op.status !== "queued") continue;
          op.status = "running";
          var intent = { type: "file-op", id: op.id,
            op: op.op,
            items: op.items.filter(function (it) {
              return it.action !== "skip";
            }).map(function (it) {
              return { src: it.src, dst: it.dst,
                replace: it.action === "replace" };
            }) };
          emit(intent);
          return { ok: true, intent: intent };
        }
        return { ok: false, reason: "empty" };
      },
      // progress: returns the progress.
      progress: function (id, doneBytes, totalBytes) {
        var op = find(id);
        if (!op || op.status !== "running")
          return { ok: false, reason: "not-running" };
        if (totalBytes != null)
          op.totalBytes = Math.max(0, num(totalBytes, 0));
        op.doneBytes = Math.max(op.doneBytes,
          Math.min(op.totalBytes || Infinity,
            Math.max(0, num(doneBytes, 0))));
        return { ok: true, id: id,
          progress: viewOp(op).progress };
      },
      // Host report: results {src: "done"|"failed"} or
      // omitted = every non-skipped item done.
      complete: function (id, results) {
        var op = find(id);
        if (!op || op.status !== "running")
          return { ok: false, reason: "not-running" };
        var anyDone = false, anyFailed = false;
        for (var i = 0; i < op.items.length; i++) {
          var it = op.items[i];
          if (it.action === "skip") { it.result = "skipped"; continue; }
          var r = results && results[it.src];
          it.result = r === "failed" ? "failed" : "done";
          if (it.result === "done") anyDone = true;
          else anyFailed = true;
        }
        var inv = inverseOf(op);
        var done = finish(op,
          anyFailed && !anyDone ? "failed" : "done",
          anyFailed ? "partial" : null);
        if (inv && anyDone) {
          if (op.undoOf) redoStack.push({ of: op.id, inv: inv });
          else if (op.redoOf)
            undoStack.push({ of: op.id, inv: inv });
          else undoStack.push({ of: op.id, inv: inv });
          while (undoStack.length > MAX_HISTORY)
            undoStack.shift();
          while (redoStack.length > MAX_HISTORY)
            redoStack.shift();
        }
        return { ok: true, op: done,
          canUndo: undoStack.length > 0,
          canRedo: redoStack.length > 0 };
      },
      // fail: builds a failure result with an error code.
      fail: function (id, reason) {
        var op = find(id);
        if (!op || op.status !== "running")
          return { ok: false, reason: "not-running" };
        for (var i = 0; i < op.items.length; i++)
          if (!op.items[i].result)
            op.items[i].result = "failed";
        return { ok: true,
          op: finish(op, "failed",
            String(reason || "failed").slice(0, 120)) };
      },
      // Queued/conflict: dropped. Running: cancel intent
      // for the host; op stays until host completes/fails
      // it (model cannot stop bytes already moving).
      cancel: function (id) {
        var op = find(id);
        if (!op) return { ok: false, reason: "unknown-op" };
        if (op.status === "running") {
          var intent = { type: "file-op-cancel", id: id };
          emit(intent);
          return { ok: true, intent: intent,
            status: "running" };
        }
        return { ok: true, op: finish(op, "cancelled") };
      },
      // pause: pauses.
      pause: function () { paused = true; return model.view(); },
      // resume: resumes.
      resume: function () {
        paused = false;
        return model.view();
      },
      // undo: undoes the last change.
      undo: function (nowMs) {
        var top = undoStack[undoStack.length - 1];
        if (!top) return { ok: false, reason: "nothing-to-undo" };
        var r = enqueueInverse(top, "undoOf", nowMs);
        if (r.ok) undoStack.pop();
        return r;
      },
      // redo: redoes the last undone change.
      redo: function (nowMs) {
        var top = redoStack[redoStack.length - 1];
        if (!top) return { ok: false, reason: "nothing-to-redo" };
        var r = enqueueInverse(top, "redoOf", nowMs);
        if (r.ok) redoStack.pop();
        return r;
      },
      // view: builds the read-only view of the current state.
      // UI: files ops surface descriptor/view.
      view: function () {
        return { paused: paused, trashDir: trashDir,
          queue: queue.map(viewOp),
          history: history.map(viewOp),
          canUndo: undoStack.length > 0,
          canRedo: redoStack.length > 0,
          undoDepth: undoStack.length,
          redoDepth: redoStack.length };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // pack: returns the pack.
        function pack(stack) {
          return stack.map(function (e) {
            return { of: e.of, inv: e.inv };
          });
        }
        return { seq: seq, paused: paused,
          queue: queue.map(function (op) {
            return { id: op.id, op: op.op,
              policy: op.policy, items: op.items,
              totalBytes: op.totalBytes, atMs: op.atMs,
              undoOf: op.undoOf, redoOf: op.redoOf };
          }),
          undo: pack(undoStack), redo: pack(redoStack) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        queue = []; history = [];
        undoStack = []; redoStack = [];
        paused = !!snap.paused;
        seq = Math.max(0, Math.floor(num(snap.seq, 0)));
        var errors = [];
        var qs = snap.queue || [];
        for (var i = 0; i < qs.length; i++) {
          var q = qs[i];
          if (!q || OPS.indexOf(q.op) < 0 ||
              !q.items || !q.items.length) {
            errors.push("bad-queued-op");
            continue;
          }
          var items = [], bad = false;
          for (var j = 0; j < q.items.length; j++) {
            var src = normalize(q.items[j].src);
            var dst = normalize(q.items[j].dst);
            if (!src || !dst) { bad = true; break; }
            items.push({ src: src, dst: dst,
              action: q.items[j].action === "skip"
                ? "skip" : "run", result: null });
          }
          if (bad) { errors.push("bad-queued-item"); continue; }
          queue.push({ id: String(q.id || ("op-" + (++seq))),
            op: q.op,
            policy: POLICIES.indexOf(q.policy) >= 0
              ? q.policy : "fail",
            items: items, status: "queued", doneBytes: 0,
            totalBytes: Math.max(0, num(q.totalBytes, 0)),
            atMs: num(q.atMs, 0), undoOf: q.undoOf || null,
            redoOf: q.redoOf || null, reason: null });
        }
        // unpack: returns the unpack.
        function unpack(list, stack) {
          var src2 = list || [];
          for (var k = 0; k < src2.length; k++) {
            var e = src2[k];
            if (e && e.inv && OPS.indexOf(e.inv.op) >= 0 &&
                e.inv.items && e.inv.items.length)
              stack.push(e);
            else errors.push("bad-undo-entry");
          }
        }
        unpack(snap.undo, undoStack);
        unpack(snap.redo, redoStack);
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

    // Undo/redo enqueue bypasses destDir math: items are
    // already src->dst pairs, policy fail (never clobber).
    function enqueueInverse(entry, mark, nowMs) {
      if (queue.length >= MAX_QUEUE)
        return { ok: false, reason: "queue-full" };
      seq++;
      var op = { id: "op-" + seq, op: entry.inv.op,
        policy: "fail",
        items: entry.inv.items.map(function (it) {
          return { src: it.src, dst: it.dst,
            action: "run", result: null };
        }),
        status: "queued", doneBytes: 0, totalBytes: 0,
        atMs: num(nowMs, 0), undoOf: null, redoOf: null,
        reason: null };
      op[mark] = entry.of;
      queue.push(op);
      emit({ type: "file-op-queued", id: op.id, op: op.op,
        status: op.status });
      return { ok: true, id: op.id, op: op.op,
        items: viewOp(op).items };
    }

    return model;
  }

  return { createFileOps: createFileOps,
    normalizePath: normalize, copyName: copyName };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FilesOpsModel;
if (typeof globalThis !== "undefined")
  globalThis.FilesOpsModel = FilesOpsModel;
