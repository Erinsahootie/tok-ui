// Notifications model (rustos UI R7): pure JS, ES5.
// The host owns paint, sound and app routing; this owns
// queueing, priority, expiry and do-not-disturb,
// deterministically: callers pass nowMs, nothing reads a
// clock, so node tests and tok-js agree exactly.
//
// Rules:
//   - push({id?, app, title, body?, priority?, ttlMs?,
//     actions?, dedupeKey?}, nowMs). Priority is
//     "low"|"normal"|"high"|"critical" (or 0..3).
//     Title required; lengths capped, control chars
//     stripped, actions capped at 4 with unique ids --
//     validation drops/coerces, never throws.
//   - At most maxVisible shown, ordered priority desc
//     then oldest first; the rest queue in the same
//     order and promote as slots free. A higher-priority
//     arrival takes a visible slot from the lowest
//     visible one (which returns to the queue, its TTL
//     paused with the remainder kept).
//   - TTL counts only while visible. ttlMs 0 = sticky
//     (never expires; critical defaults sticky). tick()
//     expires and promotes. Queued/held items never
//     expire unseen.
//   - DND: only critical shows; everything else is held
//     (queued, TTL not started). Turning DND off releases
//     held items in priority order.
//   - Same id or dedupeKey replaces/coalesces in place:
//     fields update, count increments, TTL restarts if
//     visible. Queue cap: overflow drops the lowest-
//     priority oldest queued item (or the arrival itself
//     if it is the lowest); critical evicts low first.
//   - act(id, actionId) returns a notification-action
//     intent for the host and dismisses unless the
//     action has keepOpen. dismiss/clear are explicit.
var NotificationsModel = (function () {
  var PRIORITIES = { low: 0, normal: 1, high: 2,
    critical: 3 };
  var PRIORITY_NAMES = ["low", "normal", "high",
    "critical"];
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
      .slice(0, cap);
  }
  // priorityOf: returns the priority of.
  function priorityOf(v) {
    if (typeof v === "string" &&
        PRIORITIES[v] !== undefined) return PRIORITIES[v];
    var n = Math.floor(Number(v));
    return isFinite(n) ? clamp(n, 0, 3) : 1;
  }

  // createNotifications: creates the notifications model with validated
  // state and intents.
  function createNotifications(opts) {
    opts = opts || {};
    var maxVisible = clamp(Math.floor(num(opts.maxVisible,
      4)) || 4, 1, 10);
    var maxQueue = clamp(Math.floor(num(opts.maxQueue,
      50)) || 50, 1, 500);
    var defaultTtlMs = clamp(num(opts.defaultTtlMs, 6000),
      0, 3600000);
    var dnd = !!opts.dnd;
    var items = {};   // id -> record
    var order = [];   // ids, arrival order
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, id) {
      var ev = { type: type, id: id || null };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // sorted: returns the sorted.
    function sorted() {
      var out = [];
      for (var i = 0; i < order.length; i++)
        if (items[order[i]]) out.push(items[order[i]]);
      out.sort(function (a, b) {
        return b.priority - a.priority || a.seq - b.seq;
      });
      return out;
    }
    // canShow: reports whether show is currently possible.
    function canShow(item) {
      return !dnd || item.priority >= 3;
    }
    // Recompute visible/queued/held placement at `now`.
    // Visible items get expiresAt from remaining TTL;
    // demoted items bank their remaining TTL.
    function settle(now) {
      var list = sorted();
      var shown = 0;
      for (var i = 0; i < list.length; i++) {
        var it = list[i];
        var want = canShow(it) && shown < maxVisible;
        if (want) shown++;
        if (want && it.state !== "visible") {
          it.state = "visible";
          it.visibleSince = now;
          it.expiresAt = it.sticky
            ? null : now + it.remainingMs;
          emit("notification-show", it.id);
        } else if (!want && it.state === "visible") {
          it.remainingMs = it.sticky ? 0
            : Math.max(0, it.expiresAt - now);
          it.expiresAt = null;
          it.visibleSince = null;
          it.state = canShow(it) ? "queued" : "held";
        } else if (!want) {
          it.state = canShow(it) ? "queued" : "held";
        }
      }
    }
    // remove: removes.
    function remove(id) {
      if (!items[id]) return false;
      delete items[id];
      var at = order.indexOf(id);
      if (at >= 0) order.splice(at, 1);
      return true;
    }
    // pub: publishes a state-change notification.
    function pub(it) {
      return { id: it.id, app: it.app, title: it.title,
        body: it.body,
        priority: PRIORITY_NAMES[it.priority],
        state: it.state, count: it.count,
        createdAt: it.createdAt,
        expiresAt: it.expiresAt,
        actions: it.actions.map(function (a) {
          return { id: a.id, label: a.label,
            keepOpen: a.keepOpen };
        }) };
    }
    // cleanActions: returns the clean actions.
    function cleanActions(list) {
      var out = [], seen = {};
      if (!Array.isArray(list))
        return out;
      for (var i = 0; i < list.length && out.length < 4;
           i++) {
        var a = list[i] || {};
        var id = clean(a.id, 48).trim();
        if (!id || seen[id]) continue;
        seen[id] = true;
        out.push({ id: id,
          label: clean(a.label, 48) || id,
          keepOpen: !!a.keepOpen });
      }
      return out;
    }

    var model = {
      // push: pushes.
      push: function (input, nowMs) {
        var now = num(nowMs, 0);
        input = input || {};
        var title = clean(input.title, 120).trim();
        if (!title)
          return { ok: false, reason: "title-required" };
        var priority = priorityOf(input.priority);
        var ttl = input.ttlMs !== undefined
          ? clamp(num(input.ttlMs, defaultTtlMs), 0, 3600000)
          : (priority >= 3 ? 0 : defaultTtlMs);
        var id = clean(input.id, 64).trim();
        var dedupeKey = clean(input.dedupeKey, 128).trim();
        var existing = null;
        if (id && items[id]) existing = items[id];
        if (!existing && dedupeKey) {
          for (var i = 0; i < order.length; i++) {
            var cand = items[order[i]];
            if (cand && cand.dedupeKey === dedupeKey) {
              existing = cand;
              break;
            }
          }
        }
        if (existing) {
          // Coalesce: fields the update omits are kept
          // (a bare re-push must not wipe actions/body).
          existing.title = title;
          if (input.body !== undefined)
            existing.body = clean(input.body, 500);
          existing.app = clean(input.app, 64) || existing.app;
          existing.priority = priority;
          if (input.actions !== undefined)
            existing.actions = cleanActions(input.actions);
          existing.count++;
          existing.remainingMs = ttl;
          existing.sticky = ttl === 0;
          if (existing.state === "visible")
            existing.expiresAt = ttl > 0 ? now + ttl : null;
          settle(now);
          emit("notification-update", existing.id);
          return { ok: true, id: existing.id,
            state: existing.state, coalesced: true,
            count: existing.count };
        }
        if (!id) id = "n" + (++seq);
        else seq++;
        var item = {
          id: id, app: clean(input.app, 64), title: title,
          body: clean(input.body, 500), priority: priority,
          actions: cleanActions(input.actions),
          dedupeKey: dedupeKey, count: 1, seq: seq,
          createdAt: now, state: "queued",
          remainingMs: ttl, sticky: ttl === 0,
          expiresAt: null,
          visibleSince: null
        };
        items[id] = item;
        order.push(id);
        // Queue cap over total stored: drop lowest
        // priority, oldest first, among non-visible --
        // which may be the arrival itself.
        var dropped = null;
        settle(now);
        while (order.length > maxQueue + maxVisible) {
          var list = sorted();
          var victim = null;
          for (var j = list.length - 1; j >= 0; j--) {
            if (list[j].state !== "visible") {
              victim = list[j];
              break;
            }
          }
          if (!victim) break;
          dropped = victim.id;
          remove(victim.id);
          emit("notification-drop", dropped);
          settle(now);
        }
        if (!items[id])
          return { ok: false, id: id, state: "dropped",
            reason: "queue-full" };
        emit("notification-push", id);
        return { ok: true, id: id, state: item.state,
          coalesced: false, count: 1,
          dropped: dropped };
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        var now = num(nowMs, 0);
        var expired = [];
        var list = sorted();
        for (var i = 0; i < list.length; i++) {
          var it = list[i];
          if (it.state === "visible" &&
              it.expiresAt !== null && now >= it.expiresAt) {
            expired.push(it.id);
            remove(it.id);
            emit("notification-expire", it.id);
          }
        }
        if (expired.length) settle(now);
        return { expired: expired, view: model.view() };
      },
      // dismiss: dismisses.
      dismiss: function (id, nowMs) {
        if (!remove(id)) return false;
        emit("notification-dismiss", id);
        settle(num(nowMs, 0));
        return true;
      },
      // clear: clears.
      clear: function (app, nowMs) {
        var removed = 0;
        for (var i = order.length - 1; i >= 0; i--) {
          var it = items[order[i]];
          if (it && (!app || it.app === app)) {
            remove(it.id);
            removed++;
          }
        }
        settle(num(nowMs, 0));
        return removed;
      },
      // act: returns the act.
      act: function (id, actionId, nowMs) {
        var it = items[id];
        if (!it) return null;
        var action = null;
        for (var i = 0; i < it.actions.length; i++)
          if (it.actions[i].id === actionId)
            action = it.actions[i];
        if (!action) return null;
        var intent = { type: "notification-action",
          id: id, app: it.app, actionId: actionId };
        if (!action.keepOpen) model.dismiss(id, nowMs);
        return intent;
      },
      // setDnd: sets the dnd.
      setDnd: function (value, nowMs) {
        dnd = !!value;
        settle(num(nowMs, 0));
        emit(dnd ? "dnd-on" : "dnd-off", null);
        return model.view();
      },
      // dnd: returns the dnd.
      dnd: function () { return dnd; },
      // view: builds the read-only view of the current state.
      // UI: notifications surface descriptor/view.
      view: function () {
        var list = sorted();
        var visible = [], queued = 0, held = 0;
        for (var i = 0; i < list.length; i++) {
          if (list[i].state === "visible")
            visible.push(pub(list[i]));
          else if (list[i].state === "held") held++;
          else queued++;
        }
        return { dnd: dnd, visible: visible,
          queued: queued, held: held,
          total: list.length };
      },
      // Snapshot (0.99.9 enriched, additive): pub()
      // fields plus dedupeKey/sticky/remainingMs so a
      // restore can rebuild TTL state. remainingMs is
      // exact when nowMs is passed (visible items count
      // down from expiresAt); without it, the banked
      // remainder is stored and expiresAt still rides
      // along for the restore-time expiry check.
      snapshot: function (nowMs) {
        var now = nowMs === undefined ? null
          : num(nowMs, 0);
        return { dnd: dnd, seq: seq,
          items: sorted().map(function (it) {
            var out = pub(it);
            out.dedupeKey = it.dedupeKey;
            out.sticky = it.sticky;
            out.remainingMs = it.sticky ? 0
              : (it.state === "visible" &&
                 it.expiresAt !== null && now !== null
                 ? Math.max(0, it.expiresAt - now)
                 : it.remainingMs);
            return out;
          }) };
      },
      // Snapshot restore (0.99.9): replaces the queue,
      // re-validated (title required, caps, action
      // cleaning, duplicate id/dedupeKey first wins).
      // Placement is recomputed by settle() at nowMs:
      // visible/queued/held in the snapshot is a hint,
      // never trusted over priority + DND. A visible
      // item whose expiresAt already passed by nowMs
      // expired while away: dropped and counted, not
      // resurrected. Sticky items never expire.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap) ||
            !Array.isArray(snap.items))
          return { ok: false, reason: "bad-snapshot" };
        var now = num(nowMs, 0);
        var cap = maxQueue + maxVisible;
        var nextItems = {}, nextOrder = [];
        var seenKeys = {}, dropped = 0, expired = 0;
        var maxSeq = Math.max(0,
          Math.floor(num(snap.seq, 0)) || 0);
        for (var i = 0; i < snap.items.length; i++) {
          var raw = snap.items[i] || {};
          var title = clean(raw.title, 120).trim();
          var id = clean(raw.id, 64).trim();
          var dedupeKey = clean(raw.dedupeKey, 128)
            .trim();
          if (!title || !id || nextItems[id] ||
              (dedupeKey && seenKeys[dedupeKey])) {
            dropped++;
            continue;
          }
          if (nextOrder.length >= cap) {
            dropped++;
            continue;
          }
          var priority = priorityOf(raw.priority);
          var sticky = raw.sticky !== undefined
            ? !!raw.sticky
            : (raw.state === "visible" &&
               raw.expiresAt === null);
          var remaining;
          if (sticky) remaining = 0;
          else if (raw.remainingMs !== undefined)
            remaining = clamp(num(raw.remainingMs,
              defaultTtlMs), 0, 3600000);
          else if (typeof raw.expiresAt === "number" &&
                   isFinite(raw.expiresAt))
            remaining = raw.expiresAt - now;
          else remaining = defaultTtlMs;
          if (!sticky && raw.state === "visible" &&
              typeof raw.expiresAt === "number" &&
              isFinite(raw.expiresAt) &&
              raw.expiresAt <= now &&
              raw.remainingMs === undefined) {
            expired++;
            continue;
          }
          if (remaining <= 0 && !sticky)
            remaining = defaultTtlMs;
          var m = /^n([0-9]+)$/.exec(id);
          if (m) maxSeq = Math.max(maxSeq,
            Number(m[1]));
          nextItems[id] = {
            id: id, app: clean(raw.app, 64),
            title: title, body: clean(raw.body, 500),
            priority: priority,
            actions: cleanActions(raw.actions),
            dedupeKey: dedupeKey,
            count: clamp(Math.floor(num(raw.count, 1))
              || 1, 1, 1000000),
            seq: nextOrder.length + 1,
            createdAt: num(raw.createdAt, now),
            state: "queued", remainingMs: remaining,
            sticky: sticky, expiresAt: null,
            visibleSince: null };
          if (dedupeKey) seenKeys[dedupeKey] = true;
          nextOrder.push(id);
        }
        // Arrival order = snapshot order reversed:
        // snapshot items are priority-sorted, so seq
        // above preserves that order as the tiebreak.
        items = nextItems;
        order = nextOrder;
        seq = Math.max(seq, maxSeq, nextOrder.length);
        dnd = !!snap.dnd;
        settle(now);
        emit("notification-restore", null);
        return { ok: true, loaded: nextOrder.length,
          dropped: dropped, expired: expired,
          snapshot: model.snapshot(now),
          view: model.view() };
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

  return { createNotifications: createNotifications,
    PRIORITY_NAMES: PRIORITY_NAMES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = NotificationsModel;
if (typeof globalThis !== "undefined")
  globalThis.NotificationsModel = NotificationsModel;
