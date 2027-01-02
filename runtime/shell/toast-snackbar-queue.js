// Toast / snackbar queue model (tok-ui 0.99.45):
// pure JS, ES5, require()s nothing. Transient
// messages as data: a capped visible stack plus a
// capped queue behind it, priority-ordered
// promotion, dedupe-key coalescing with a repeat
// count, per-kind default durations on the caller
// clock, hover/focus pause that freezes the
// remaining time, one optional action per toast,
// and overflow that drops the lowest-priority
// oldest queued item by name. Snackbar mode is
// the same queue with one visible slot. The host
// paints and announces; this model only decides
// what is showing. Pause/hover never snapshots;
// remaining time snapshots relative to the last
// caller-clock reading.
var ToastSnackbarQueue = (function () {
  var MAX_VISIBLE = 5, MAX_QUEUE = 32;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var KINDS = { info: 1, success: 1, warning: 1,
    error: 1 };
  var PRIORITIES = { low: 0, normal: 1, high: 2,
    critical: 3 };
  var POSITIONS = { "bottom-left": 1,
    "bottom-center": 1, "bottom-right": 1,
    "top-left": 1, "top-center": 1, "top-right": 1 };
  var DEFAULT_MS = { info: 4000, success: 4000,
    warning: 6000, error: 8000 };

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
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // createToastSnackbarQueue: creates the toast snackbar queue model
  // with validated state and intents.
  function createToastSnackbarQueue(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var mode = opts.mode === "snackbar"
      ? "snackbar" : "toast";
    var maxVisible = mode === "snackbar" ? 1
      : clamp(Math.floor(num(opts.maxVisible) === null
          ? 3 : opts.maxVisible), 1, MAX_VISIBLE);
    var maxQueue = clamp(Math.floor(
      num(opts.maxQueue) === null ? MAX_QUEUE
        : opts.maxQueue), 0, MAX_QUEUE);
    var position = POSITIONS[opts.position]
      ? opts.position : "bottom-right";
    var pauseOnHover = opts.pauseOnHover !== false;
    var items = []; // visible + queued, seq order
    var seq = 0, lastNow = null;
    var stats = { shown: 0, queued: 0, coalesced: 0,
      dismissed: 0, expired: 0, actions: 0,
      dropped: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "toast-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // find: finds an entry by id.
    function find(id) {
      for (var i = 0; i < items.length; i++)
        if (items[i].id === id) return items[i];
      return null;
    }
    // visibleItems: reports whether it is visible the items.
    function visibleItems() {
      return items.filter(function (t) {
        return t.state === "visible";
      }).sort(function (a, b) {
        return b.priority - a.priority ||
          a.seq - b.seq;
      });
    }
    // queuedItems: returns the queued items.
    function queuedItems() {
      return items.filter(function (t) {
        return t.state === "queued";
      }).sort(function (a, b) {
        return b.priority - a.priority ||
          a.seq - b.seq;
      });
    }
    // showIntent: shows the intent.
    function showIntent(t, nowMs) {
      return { type: "toast-show", id: t.id,
        kind: t.kind, message: t.message,
        title: t.title, priority: t.priorityName,
        count: t.count, durationMs: t.durationMs,
        actionId: t.action ? t.action.id : null,
        position: position, mode: mode,
        atMs: num(nowMs) };
    }
    // Fill free visible slots from the queue head
    // (highest priority, then oldest). Returns the
    // toast-show intents for what was promoted.
    function promote(nowMs) {
      var out = [];
      while (visibleItems().length < maxVisible) {
        var q = queuedItems();
        if (!q.length) break;
        var t = q[0];
        t.state = "visible";
        t.shownAtMs = num(nowMs);
        t.expiresAtMs = t.durationMs > 0 &&
            num(nowMs) !== null
          ? nowMs + t.durationMs : null;
        stats.shown++;
        out.push(showIntent(t, nowMs));
      }
      return out;
    }
    // remove: removes.
    function remove(t) {
      items = items.filter(function (x) {
        return x !== t;
      });
    }

    // push: pushes.
    function push(raw) {
      raw = isObj(raw) ? raw : {};
      var message = cleanText(raw.message, 240);
      var kind = KINDS[raw.kind] ? raw.kind : "info";
      if (hasSecret(raw, 0) || !message ||
          (raw.id !== undefined &&
            !ID_RE.test(raw.id || "")) ||
          (raw.action !== undefined &&
            (!isObj(raw.action) ||
              !ID_RE.test(raw.action.id || "") ||
              !cleanText(raw.action.label, 32))))
        return invalid("bad-toast", raw.id, raw.nowMs);
      if (num(raw.nowMs) !== null) lastNow = raw.nowMs;
      var dedupeKey = cleanText(raw.dedupeKey, 64);
      if (dedupeKey) {
        for (var i = 0; i < items.length; i++) {
          if (items[i].dedupeKey === dedupeKey) {
            var hit = items[i];
            hit.count++;
            hit.message = message;
            hit.kind = kind;
            // A repeat restarts a visible timer.
            if (hit.state === "visible" &&
                hit.durationMs > 0 &&
                num(raw.nowMs) !== null &&
                !hit.paused)
              hit.expiresAtMs =
                raw.nowMs + hit.durationMs;
            stats.coalesced++;
            return { ok: true, id: hit.id,
              coalesced: true, count: hit.count,
              state: hit.state,
              intents: [showIntent(hit, raw.nowMs)] };
          }
        }
      }
      var priorityName = PRIORITIES[raw.priority]
          !== undefined ? raw.priority : "normal";
      var durationMs = num(raw.durationMs) === null
        ? DEFAULT_MS[kind]
        : raw.durationMs <= 0 ? 0
        : clamp(Math.floor(raw.durationMs),
            1000, 30000);
      var intents = [], droppedId = null;
      if (items.length >= maxVisible + maxQueue) {
        // Overflow: drop the lowest-priority oldest
        // queued item; if the newcomer is itself the
        // lowest, it is the one refused by name.
        var q = queuedItems();
        var victim = q.length ? q[q.length - 1]
          : null;
        if (!victim ||
            PRIORITIES[priorityName] <
              victim.priority) {
          stats.dropped++;
          return { ok: true, id: null,
            dropped: true, state: "dropped",
            intents: [{ type: "toast-dismiss",
              id: raw.id || null, reason: "overflow",
              count: 1, atMs: num(raw.nowMs) }] };
        }
        droppedId = victim.id;
        remove(victim);
        stats.dropped++;
        intents.push({ type: "toast-dismiss",
          id: victim.id, reason: "overflow",
          count: victim.count,
          atMs: num(raw.nowMs) });
      }
      seq++;
      var t = { id: raw.id || "toast-" + seq,
        kind: kind, title: cleanText(raw.title, 80),
        message: message,
        priority: PRIORITIES[priorityName],
        priorityName: priorityName,
        durationMs: durationMs,
        dismissible: raw.dismissible !== false,
        action: raw.action ? { id: raw.action.id,
          label: cleanText(raw.action.label, 32),
          keepOpen: !!raw.action.keepOpen } : null,
        dedupeKey: dedupeKey, count: 1, seq: seq,
        state: "queued", shownAtMs: null,
        expiresAtMs: null, paused: false,
        remainingMs: durationMs };
      if (find(t.id))
        return invalid("bad-toast", t.id, raw.nowMs);
      items.push(t);
      var promoted = promote(raw.nowMs);
      intents = intents.concat(promoted);
      if (t.state === "queued") {
        stats.queued++;
        intents.push({ type: "toast-queued",
          id: t.id, kind: kind,
          priority: priorityName,
          queueLength: queuedItems().length,
          atMs: num(raw.nowMs) });
      }
      return { ok: true, id: t.id, state: t.state,
        count: 1, droppedId: droppedId,
        intents: intents };
    }

    // dismiss: dismisses.
    function dismiss(raw) {
      raw = isObj(raw) ? raw : {};
      var t = find(raw.id);
      if (!t)
        return invalid("bad-toast", raw.id, raw.nowMs);
      if (!t.dismissible && raw.force !== true)
        return { ok: true, id: t.id, blocked: true,
          reason: "not-dismissible", intents: [] };
      if (num(raw.nowMs) !== null) lastNow = raw.nowMs;
      var wasVisible = t.state === "visible";
      remove(t);
      stats.dismissed++;
      var intents = [{ type: "toast-dismiss",
        id: t.id, reason: cleanText(raw.reason, 32) ||
          "dismissed",
        count: t.count, atMs: num(raw.nowMs) }];
      if (wasVisible)
        intents = intents.concat(promote(raw.nowMs));
      return { ok: true, id: t.id, intents: intents };
    }

    // act: returns the act.
    function act(raw) {
      raw = isObj(raw) ? raw : {};
      var t = find(raw.id);
      if (!t || t.state !== "visible" || !t.action ||
          (raw.actionId !== undefined &&
            raw.actionId !== t.action.id))
        return invalid("bad-action", raw.id, raw.nowMs);
      if (num(raw.nowMs) !== null) lastNow = raw.nowMs;
      stats.actions++;
      var intents = [{ type: "toast-action",
        id: t.id, actionId: t.action.id,
        label: t.action.label, count: t.count,
        atMs: num(raw.nowMs) }];
      if (!t.action.keepOpen) {
        remove(t);
        intents = intents.concat(promote(raw.nowMs));
      }
      return { ok: true, id: t.id,
        actionId: t.action.id, intents: intents };
    }

    // Hover/focus pause: freeze remaining time;
    // resume re-arms expiry from the caller clock.
    function setPaused(raw) {
      raw = isObj(raw) ? raw : {};
      var t = find(raw.id);
      if (!t || t.state !== "visible")
        return invalid("bad-toast", raw.id, raw.nowMs);
      if (!pauseOnHover && raw.via === "hover")
        return { ok: true, id: t.id,
          paused: t.paused, intents: [] };
      var want = !!raw.paused;
      if (want === t.paused)
        return { ok: true, id: t.id, paused: want,
          intents: [] };
      if (num(raw.nowMs) !== null) lastNow = raw.nowMs;
      if (want) {
        t.remainingMs = t.expiresAtMs !== null &&
            num(raw.nowMs) !== null
          ? Math.max(0, t.expiresAtMs - raw.nowMs)
          : t.durationMs;
        t.expiresAtMs = null;
      } else if (t.durationMs > 0 &&
          num(raw.nowMs) !== null) {
        t.expiresAtMs = raw.nowMs +
          (t.remainingMs || t.durationMs);
      }
      t.paused = want;
      return { ok: true, id: t.id, paused: want,
        remainingMs: t.remainingMs, intents: [] };
    }

    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      if (num(nowMs) === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      lastNow = nowMs;
      var intents = [];
      // Expire in deterministic order: earliest
      // expiry, then sequence. Persistent (0) and
      // paused toasts never expire.
      var due = visibleItems().filter(function (t) {
        return !t.paused && t.expiresAtMs !== null &&
          t.expiresAtMs <= nowMs;
      }).sort(function (a, b) {
        return a.expiresAtMs - b.expiresAtMs ||
          a.seq - b.seq;
      });
      due.forEach(function (t) {
        remove(t);
        stats.expired++;
        intents.push({ type: "toast-expire",
          id: t.id, kind: t.kind, count: t.count,
          atMs: nowMs });
      });
      if (due.length)
        intents = intents.concat(promote(nowMs));
      return { ok: true, expired: due.length,
        intents: intents };
    }

    // clear: clears.
    function clear(raw) {
      raw = isObj(raw) ? raw : {};
      var n = items.length;
      items = [];
      return { ok: true, cleared: n,
        intents: n ? [{ type: "toast-dismiss",
          id: null, reason: "clear", count: n,
          atMs: num(raw.nowMs) }] : [] };
    }

    // itemView: returns the item view.
    function itemView(t, nowMs) {
      var remaining = t.paused ? t.remainingMs
        : t.expiresAtMs !== null &&
            num(nowMs) !== null
          ? Math.max(0, t.expiresAtMs - nowMs)
          : t.durationMs;
      return { id: t.id, kind: t.kind,
        title: t.title, message: t.message,
        priority: t.priorityName, count: t.count,
        state: t.state, durationMs: t.durationMs,
        remainingMs: t.durationMs === 0 ? null
          : remaining,
        dismissible: t.dismissible, paused: t.paused,
        action: t.action ? clone(t.action) : null,
        dedupeKey: t.dedupeKey };
    }
    // view: builds the read-only view of the current state.
    // UI: toast snackbar queue surface descriptor/view.
    function view(nowMs) {
      return { mode: mode, position: position,
        maxVisible: maxVisible, maxQueue: maxQueue,
        visible: visibleItems().map(function (t) {
          return itemView(t, nowMs);
        }),
        queued: queuedItems().map(function (t) {
          return itemView(t, nowMs);
        }),
        stats: clone(stats) };
    }

    return {
      push: push, show: push, dismiss: dismiss,
      act: act, setPaused: setPaused, tick: tick,
      clear: clear, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: toast snackbar queue surface descriptor/view.
      descriptor: function () {
        var v = view(lastNow), kids = [];
        v.visible.forEach(function (t) {
          kids.push({ kind: "label",
            label: t.kind + ": " + t.message +
              (t.count > 1 ? " x" + t.count : "") });
          if (t.action)
            kids.push({ kind: "button",
              id: "toast:" + t.id + ":" + t.action.id,
              label: t.action.label, icon: "star",
              ghost: true, disabled: false });
          if (t.dismissible)
            kids.push({ kind: "button",
              id: "toast-dismiss:" + t.id,
              label: "Dismiss", icon: "star",
              ghost: true, disabled: false });
        });
        if (v.queued.length)
          kids.push({ kind: "label",
            label: "+" + v.queued.length + " queued" });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No toasts" });
        return { kind: "panel",
          id: "toast-snackbar-queue",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, mode: mode,
          position: position, maxVisible: maxVisible,
          maxQueue: maxQueue, seq: seq,
          items: items.map(function (t) {
            var v = itemView(t, lastNow);
            v.seq = t.seq;
            delete v.paused;
            return v;
          }),
          stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.items) ||
            snap.items.length > MAX_VISIBLE + MAX_QUEUE)
          return { ok: false, error: "bad-snapshot" };
        var fresh = createToastSnackbarQueue({
          mode: snap.mode, position: snap.position,
          maxVisible: snap.maxVisible,
          maxQueue: snap.maxQueue });
        // Rebuild through push() so caps/validation
        // re-apply; remaining time re-arms from 0 on
        // the caller's restarted clock.
        var rows = snap.items.slice().sort(
          function (a, b) {
            return (num(a.seq) || 0) -
              (num(b.seq) || 0);
          });
        rows.forEach(function (r) {
          if (!isObj(r)) return;
          var res = fresh.push({ id: r.id,
            kind: r.kind, title: r.title,
            message: r.message,
            priority: r.priority,
            durationMs: r.remainingMs === null ? 0
              : r.remainingMs,
            dismissible: r.dismissible,
            action: r.action || undefined,
            dedupeKey: r.dedupeKey || undefined,
            nowMs: 0 });
          void res;
        });
        var fs = fresh.snapshot();
        items = []; seq = num(snap.seq) || fs.seq;
        // Adopt the rebuilt items wholesale via a
        // second restore-shaped pass: replay counts.
        var counts = {};
        rows.forEach(function (r) {
          if (isObj(r)) counts[r.id] =
            clamp(Math.floor(num(r.count) || 1),
              1, 9999);
        });
        fs.items.forEach(function (r) {
          seq++;
          items.push({ id: r.id, kind: r.kind,
            title: r.title, message: r.message,
            priority: PRIORITIES[r.priority],
            priorityName: r.priority,
            durationMs: r.durationMs,
            dismissible: r.dismissible,
            action: r.action, dedupeKey: r.dedupeKey,
            count: counts[r.id] || 1, seq: seq,
            state: "queued", shownAtMs: null,
            expiresAtMs: null, paused: false,
            remainingMs: r.durationMs });
        });
        promote(0);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, items: items.length,
          visible: visibleItems().length,
          queued: queuedItems().length };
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
  return { createToastSnackbarQueue:
    createToastSnackbarQueue };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ToastSnackbarQueue;
if (typeof globalThis !== "undefined")
  globalThis.ToastSnackbarQueue = ToastSnackbarQueue;
