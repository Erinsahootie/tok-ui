// Calendar events/reminders model (rustos UI R18): pure
// JS, ES5. Events, recurrence expansion, agenda,
// conflicts, reminder firing. No sync/service claim:
// the host persists snapshot(), paints, and delivers
// {type:"reminder"} intents. Caller time only; day
// grouping uses a fixed tzOffsetMinutes (no DST rules
// -- daily/weekly steps are exact ms, monthly keeps
// the UTC day-of-month and skips short months).
// Validation never throws, caps explicit.
var CalendarModel = (function () {
  var MAX_EVENTS = 512, MAX_TITLE = 120, MAX_ID = 64;
  var MAX_REMINDERS = 4, MAX_REMIND_BEFORE = 604800000;
  var MAX_RANGE = 366 * 86400000, MAX_OCC = 366;
  var DAY = 86400000;
  var RECURS = ["none", "daily", "weekly", "monthly"];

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
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // pad: zero-pads a number to two digits.
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // dateKey: returns the date key.
  function dateKey(ms, offsetMin) {
    var d = new Date(ms + offsetMin * 60000);
    return d.getUTCFullYear() + "-" +
      pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }

  // createCalendar: creates the calendar model with validated state and
  // intents.
  function createCalendar(opts) {
    opts = opts || {};
    var offsetMin = clamp(Math.round(
      num(opts.tzOffsetMinutes) || 0), -720, 840);
    var events = {};   // id -> event
    var order = [];
    var fired = {};    // occKey -> true (reminder sent)
    var snoozed = {};  // occKey -> fireAtMs
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validate: validates.
    function validate(raw, selfId) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var title = clean(raw.title, MAX_TITLE);
      if (!id) return { error: "bad-id" };
      if (events[id] && id !== selfId)
        return { error: "duplicate-id" };
      if (!title) return { error: "bad-title" };
      var start = num(raw.startMs), end = num(raw.endMs);
      if (start === null) return { error: "bad-start" };
      var allDay = !!raw.allDay;
      if (end === null) end = start + (allDay ? DAY : 3600000);
      if (allDay ? end < start : end <= start)
        return { error: "bad-range" };
      if (end - start > 31 * DAY) return { error: "too-long" };
      var recur = raw.recur || "none";
      if (RECURS.indexOf(recur) < 0)
        return { error: "bad-recur" };
      var until = num(raw.recurUntilMs);
      if (recur !== "none" && until !== null && until < start)
        return { error: "bad-recur-until" };
      var reminders = [], seen = {}, list = raw.reminders || [];
      if (!(list instanceof Array)) list = [];
      for (var i = 0; i < list.length &&
           reminders.length < MAX_REMINDERS; i++) {
        var r = num(list[i]);
        if (r === null || r < 0 || r > MAX_REMIND_BEFORE)
          return { error: "bad-reminder" };
        r = Math.round(r);
        if (!seen[r]) { seen[r] = 1; reminders.push(r); }
      }
      reminders.sort(function (a, b) { return b - a; });
      return { event: { id: id, title: title,
        startMs: Math.round(start), endMs: Math.round(end),
        allDay: allDay, recur: recur,
        recurUntilMs: until === null ? null :
          Math.round(until),
        calendar: clean(raw.calendar, 40) || "default",
        location: clean(raw.location, MAX_TITLE) || "",
        notes: clean(raw.notes, 500) || "",
        reminders: reminders } };
    }
    // occStarts: returns the occ starts.
    function occStarts(ev, fromMs, toMs) {
      // Occurrence starts overlapping [fromMs, toMs).
      var dur = ev.endMs - ev.startMs, out = [], s, guard = 0;
      var lo = fromMs - dur;
      if (ev.recur === "none") {
        if (ev.startMs < toMs && ev.endMs > fromMs)
          out.push(ev.startMs);
        return out;
      }
      if (ev.recur === "monthly") {
        var d0 = new Date(ev.startMs);
        var y = d0.getUTCFullYear(), m = d0.getUTCMonth();
        var day = d0.getUTCDate();
        var tod = ev.startMs - Date.UTC(y, m, day);
        while (guard++ < 600 && out.length < MAX_OCC) {
          var cand = Date.UTC(y, m, day) + tod;
          var chk = new Date(cand);
          if (cand >= toMs) break;
          if (ev.recurUntilMs !== null &&
              cand > ev.recurUntilMs) break;
          // Skip months without this day (Jan 31 -> no Feb).
          if (chk.getUTCDate() === day && cand > lo)
            out.push(cand);
          if (++m > 11) { m = 0; y++; }
        }
        return out;
      }
      var step = ev.recur === "daily" ? DAY : 7 * DAY;
      s = ev.startMs;
      if (s <= lo)
        s += Math.floor((lo - s) / step + 1) * step;
      while (s < toMs && out.length < MAX_OCC &&
             guard++ < 10000) {
        if (ev.recurUntilMs !== null && s > ev.recurUntilMs)
          break;
        if (s + dur > fromMs) out.push(s);
        s += step;
      }
      return out;
    }
    // occView: returns the occ view.
    function occView(ev, start) {
      return { id: ev.id, title: ev.title, startMs: start,
        endMs: start + (ev.endMs - ev.startMs),
        allDay: ev.allDay, recur: ev.recur,
        calendar: ev.calendar, location: ev.location,
        isOccurrence: start !== ev.startMs };
    }
    // occurrences: returns the occurrences.
    function occurrences(fromMs, toMs) {
      var out = [], i, j;
      for (i = 0; i < order.length; i++) {
        var ev = events[order[i]];
        var starts = occStarts(ev, fromMs, toMs);
        for (j = 0; j < starts.length; j++)
          out.push(occView(ev, starts[j]));
      }
      out.sort(function (a, b) {
        return a.startMs - b.startMs ||
          (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
      });
      return out.slice(0, MAX_OCC * 4);
    }
    // occKey: returns the occ key.
    function occKey(id, start, before) {
      return id + "@" + start + "-" + before;
    }

    var model = {
      // add: adds.
      add: function (raw) {
        if (order.length >= MAX_EVENTS)
          return { ok: false, error: "calendar-full" };
        var v = validate(raw, null);
        if (v.error) return { ok: false, error: v.error };
        events[v.event.id] = v.event;
        order.push(v.event.id); emit("add", v.event.id);
        return { ok: true, id: v.event.id };
      },
      // update: updates.
      update: function (id, patch) {
        var cur = events[id];
        if (!cur) return { ok: false, error: "unknown-id" };
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var merged = {}, k;
        for (k in cur) merged[k] = cur[k];
        for (k in patch) merged[k] = patch[k];
        merged.id = id; // id never changes via patch
        var v = validate(merged, id);
        if (v.error) return { ok: false, error: v.error };
        events[id] = v.event; emit("update", id);
        return { ok: true, id: id };
      },
      // remove: removes.
      remove: function (id) {
        if (!events[id])
          return { ok: false, error: "unknown-id" };
        delete events[id];
        order.splice(order.indexOf(id), 1);
        emit("remove", id);
        return { ok: true };
      },
      // get: returns.
      get: function (id) {
        var ev = events[id];
        if (!ev) return null;
        var copy = {}, k;
        for (k in ev) copy[k] = ev[k] instanceof Array ?
          ev[k].slice(0) : ev[k];
        return copy;
      },
      // count: counts.
      count: function () { return order.length; },
      // eventsInRange: returns the events in range.
      eventsInRange: function (fromMs, toMs) {
        if (num(fromMs) === null || num(toMs) === null ||
            toMs <= fromMs)
          return { ok: false, error: "bad-range" };
        if (toMs - fromMs > MAX_RANGE)
          return { ok: false, error: "range-too-wide" };
        return { ok: true,
          occurrences: occurrences(fromMs, toMs) };
      },
      // agenda: returns the agenda.
      agenda: function (fromMs, days) {
        if (num(fromMs) === null)
          return { ok: false, error: "bad-time" };
        days = clamp(Math.round(num(days) || 7), 1, 31);
        var occ = occurrences(fromMs, fromMs + days * DAY);
        var groups = [], byKey = {}, i;
        for (i = 0; i < occ.length; i++) {
          var key = dateKey(occ[i].startMs, offsetMin);
          if (!byKey[key]) {
            byKey[key] = { date: key, events: [] };
            groups.push(byKey[key]);
          }
          byKey[key].events.push(occ[i]);
        }
        return { ok: true, days: groups };
      },
      // nextUp: returns the next up.
      nextUp: function (nowMs, limit) {
        if (num(nowMs) === null)
          return { ok: false, error: "bad-time" };
        limit = clamp(Math.round(num(limit) || 5), 1, 50);
        var occ = occurrences(nowMs, nowMs + 31 * DAY)
          .filter(function (o) { return o.endMs > nowMs; });
        return { ok: true, occurrences: occ.slice(0, limit) };
      },
      // conflicts: returns the conflicts.
      conflicts: function (fromMs, toMs, excludeId) {
        var r = model.eventsInRange(fromMs, toMs);
        if (!r.ok) return r;
        return { ok: true, conflicts: r.occurrences.filter(
          function (o) {
            return !o.allDay && o.id !== excludeId &&
              o.startMs < toMs && o.endMs > fromMs; }) };
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        q = q.toLowerCase();
        var scored = [], i;
        for (i = 0; i < order.length; i++) {
          var ev = events[order[i]], score = -1;
          var t = ev.title.toLowerCase();
          if (t.indexOf(q) === 0) score = 3;
          else if (t.indexOf(q) >= 0) score = 2;
          else if (ev.location.toLowerCase().indexOf(q) >= 0 ||
              ev.calendar.toLowerCase().indexOf(q) >= 0)
            score = 1;
          if (score >= 0) scored.push({ ev: ev, score: score });
        }
        scored.sort(function (a, b) {
          return b.score - a.score || a.ev.startMs - b.ev.startMs;
        });
        return scored.slice(0, 50).map(function (s) {
          return model.get(s.ev.id); });
      },
      // Fire reminders whose time has come, once each.
      // A reminder missed while off fires late on the
      // next tick, but not after the event has ended.
      tick: function (nowMs) {
        if (num(nowMs) === null)
          return { ok: false, error: "bad-time" };
        var intents = [];
        var occ = occurrences(nowMs - 7 * DAY,
          nowMs + MAX_REMIND_BEFORE + DAY);
        for (var i = 0; i < occ.length; i++) {
          var ev = events[occ[i].id];
          for (var j = 0; j < ev.reminders.length; j++) {
            var before = ev.reminders[j];
            var key = occKey(ev.id, occ[i].startMs, before);
            var fireAt = snoozed[key] !== undefined ?
              snoozed[key] : occ[i].startMs - before;
            if (fireAt <= nowMs && nowMs < occ[i].endMs &&
                !fired[key]) {
              fired[key] = 1;
              intents.push({ type: "reminder", id: ev.id,
                title: ev.title, location: ev.location,
                startMs: occ[i].startMs,
                remindBeforeMs: before, fireAtMs: fireAt,
                snoozed: snoozed[key] !== undefined });
              delete snoozed[key];
            }
          }
        }
        // Prune fired keys for long-past occurrences.
        for (var k in fired) {
          var at = Number(k.split("@")[1].split("-")[0]);
          if (at < nowMs - 31 * DAY) delete fired[k];
        }
        if (intents.length) emit("reminder", null);
        return { ok: true, intents: intents };
      },
      // snooze: snoozes.
      snooze: function (id, occStartMs, remindBeforeMs,
          minutes, nowMs) {
        var ev = events[id];
        if (!ev) return { ok: false, error: "unknown-id" };
        if (ev.reminders.indexOf(remindBeforeMs) < 0)
          return { ok: false, error: "no-reminder" };
        if (num(minutes) === null || num(nowMs) === null ||
            minutes < 1 || minutes > 1440)
          return { ok: false, error: "bad-snooze" };
        // Re-arm only the reminder that fired.
        var key = occKey(id, occStartMs, remindBeforeMs);
        var fireAt = Math.round(nowMs + minutes * 60000);
        delete fired[key]; snoozed[key] = fireAt;
        emit("snooze", id);
        return { ok: true, fireAtMs: fireAt };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { tzOffsetMinutes: offsetMin,
          events: order.map(function (id) {
            return model.get(id); }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], list = snap.events || [], i;
        events = {}; order = []; fired = {}; snoozed = {};
        if (num(snap.tzOffsetMinutes) !== null)
          offsetMin = clamp(Math.round(
            snap.tzOffsetMinutes), -720, 840);
        for (i = 0; i < list.length; i++) {
          var r = model.add(list[i]);
          if (!r.ok) errors.push(r.error + ":" + i);
        }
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

  return { createCalendar: createCalendar,
    MAX_EVENTS: MAX_EVENTS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CalendarModel;
if (typeof globalThis !== "undefined")
  globalThis.CalendarModel = CalendarModel;
