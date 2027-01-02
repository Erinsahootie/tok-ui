// Calendar scheduler drag model (tok-ui
// 0.99.52): pure JS, ES5, require()s nothing.
// Schedulers as data: capped resource lanes and
// events snapped to a slot grid, day/week ranges,
// daily/weekly repeat expansion inside the range,
// overlap conflicts named per resource, and drag
// move/resize previews apart from the committed
// event. The host paints the grid; this model
// only decides where an event may land. Drag
// state never snapshots.
var CalendarSchedulerDrag = (function () {
  var MAX_SCHEDULERS = 8, MAX_RESOURCES = 16;
  var MAX_EVENTS = 500, MAX_REPEAT = 52;
  var DAY_MS = 86400000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var SLOTS = { 5: 1, 15: 1, 30: 1, 60: 1 };
  var FREQS = { daily: 1, weekly: 1 };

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
  // dayStart: starts the day.
  function dayStart(ms) {
    return Math.floor(ms / DAY_MS) * DAY_MS;
  }

  // createCalendarSchedulerDrag: creates the calendar scheduler drag
  // model with validated state and intents.
  function createCalendarSchedulerDrag(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var schedulers = [];
    var byId = Object.create(null);
    var stats = { added: 0, moves: 0, resizes: 0,
      conflicts: 0, removed: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "schedule-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // resourceOf: returns the resource of.
    function resourceOf(sched, resourceId) {
      var found = null;
      sched.resources.forEach(function (r) {
        if (r.id === resourceId) found = r;
      });
      return found;
    }
    // eventOf: returns the event of.
    function eventOf(sched, eventId) {
      var found = null;
      sched.events.forEach(function (e) {
        if (e.id === eventId) found = e;
      });
      return found;
    }
    // slotMs: returns the slot ms.
    function slotMs(sched) {
      return sched.slotMinutes * 60000;
    }
    // snapDown: snaps the down.
    function snapDown(sched, ms) {
      return Math.floor(ms / slotMs(sched)) *
        slotMs(sched);
    }
    // snapUp: snaps the up.
    function snapUp(sched, ms) {
      return Math.ceil(ms / slotMs(sched)) *
        slotMs(sched);
    }
    // cleanResources: returns the clean resources.
    function cleanResources(raw) {
      if (raw === undefined)
        return [{ id: "main", label: "Main" }];
      if (!Array.isArray(raw) || !raw.length ||
          raw.length > MAX_RESOURCES) return null;
      var out = [], seen = Object.create(null);
      for (var i = 0; i < raw.length; i++) {
        var r = raw[i];
        var id = isObj(r) ? r.id : r;
        if (!ID_RE.test(id || "") || seen[id])
          return null;
        seen[id] = true;
        out.push({ id: id,
          label: cleanText(isObj(r) ? r.label : r,
            64) || id });
      }
      return out;
    }
    // cleanRepeat: repeats the clean.
    function cleanRepeat(raw) {
      if (raw === undefined || raw === null)
        return null;
      if (!isObj(raw) || !FREQS[raw.freq] ||
          num(raw.count) === null || raw.count < 1 ||
          raw.count > MAX_REPEAT ||
          Math.floor(raw.count) !== raw.count)
        return undefined;
      return { freq: raw.freq, count: raw.count };
    }
    // cleanEvent: returns the clean event.
    function cleanEvent(sched, raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var title = raw.title !== undefined
        ? cleanText(raw.title, 160) : base.title;
      var resourceId = raw.resourceId !== undefined
        ? raw.resourceId
        : base.resourceId || sched.resources[0].id;
      var allDay = raw.allDay !== undefined
        ? !!raw.allDay : !!base.allDay;
      var startMs = raw.startMs !== undefined
        ? raw.startMs : base.startMs;
      var endMs = raw.endMs !== undefined
        ? raw.endMs : base.endMs;
      var repeat = raw.repeat !== undefined
        ? cleanRepeat(raw.repeat)
        : base.repeat || null;
      if (!ID_RE.test(id || "") || !title ||
          !resourceOf(sched, resourceId) ||
          num(startMs) === null ||
          num(endMs) === null || repeat === undefined)
        return null;
      if (allDay) {
        startMs = dayStart(startMs);
        endMs = Math.max(startMs + DAY_MS,
          dayStart(endMs) +
            (endMs > dayStart(endMs) ? DAY_MS : 0));
      } else {
        startMs = snapDown(sched, startMs);
        endMs = snapUp(sched, endMs);
        if (endMs <= startMs)
          endMs = startMs + slotMs(sched);
      }
      if (endMs - startMs > 31 * DAY_MS) return null;
      return { id: id, title: title,
        resourceId: resourceId, startMs: startMs,
        endMs: endMs, allDay: allDay,
        repeat: repeat };
    }
    // occurrences: returns the occurrences.
    function occurrences(event, fromMs, toMs) {
      var out = [];
      var step = event.repeat
        ? (event.repeat.freq === "weekly" ? 7 : 1) *
            DAY_MS
        : 0;
      var count = event.repeat ? event.repeat.count
        : 1;
      for (var i = 0; i < count; i++) {
        var start = event.startMs + i * step;
        var end = event.endMs + i * step;
        if (end > fromMs && start < toMs)
          out.push({ eventId: event.id,
            occurrence: i, title: event.title,
            resourceId: event.resourceId,
            startMs: start, endMs: end,
            allDay: event.allDay,
            repeat: clone(event.repeat) });
      }
      return out;
    }
    // conflicts: returns the conflicts.
    function conflicts(sched, candidate, ignoreId) {
      var found = [];
      var span = candidate.repeat
        ? candidate.repeat.count *
            (candidate.repeat.freq === "weekly"
              ? 7 : 1) * DAY_MS
        : 0;
      var mine = occurrences(candidate,
        candidate.startMs - DAY_MS,
        candidate.endMs + span + DAY_MS);
      sched.events.forEach(function (other) {
        if (other.id === ignoreId ||
            other.resourceId !== candidate.resourceId)
          return;
        var theirs = occurrences(other,
          candidate.startMs - DAY_MS,
          candidate.endMs + span + DAY_MS);
        var hit = mine.some(function (a) {
          return theirs.some(function (b) {
            return a.startMs < b.endMs &&
              b.startMs < a.endMs;
          });
        });
        if (hit) found.push(other.id);
      });
      return found;
    }
    // conflictResult: returns the conflict result.
    function conflictResult(sched, event, action,
        hits, nowMs) {
      stats.conflicts++;
      return { ok: false, blocked: true,
        error: "conflict", schedulerId: sched.id,
        eventId: event.id, conflicts: hits,
        intents: [{ type: "schedule-conflict",
          schedulerId: sched.id, eventId: event.id,
          action: action, resourceId: event.resourceId,
          startMs: event.startMs, endMs: event.endMs,
          conflicts: hits.slice(),
          atMs: num(nowMs) }] };
    }
    // rangeOf: returns the range of.
    function rangeOf(sched) {
      var days = sched.viewMode === "week" ? 7 : 1;
      return { startMs: sched.rangeStartMs,
        endMs: sched.rangeStartMs + days * DAY_MS,
        days: days };
    }
    // defineScheduler: returns the define scheduler.
    function defineScheduler(raw) {
      raw = isObj(raw) ? raw : {};
      var resources = cleanResources(raw.resources);
      var slot = raw.slotMinutes === undefined
        ? 30 : raw.slotMinutes;
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) || !resources ||
          !SLOTS[slot])
        return invalid("bad-scheduler", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          schedulers.length >= MAX_SCHEDULERS)
        return invalid("schedulers-full", raw.id,
          raw.nowMs);
      var sched = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        slotMinutes: slot,
        allowOverlap: !!raw.allowOverlap,
        resources: resources, events: [],
        viewMode: raw.viewMode === "week"
          ? "week" : "day",
        rangeStartMs: dayStart(
          num(raw.rangeStartMs) === null ? 0
            : raw.rangeStartMs),
        drag: null };
      var events = Array.isArray(raw.events)
        ? raw.events : [];
      if (events.length > MAX_EVENTS)
        return invalid("bad-scheduler", raw.id,
          raw.nowMs);
      for (var i = 0; i < events.length; i++) {
        var event = cleanEvent(sched, events[i], null);
        if (!event || eventOf(sched, event.id))
          return invalid("bad-event",
            isObj(events[i]) ? events[i].id : null,
            raw.nowMs);
        sched.events.push(event);
      }
      if (byId[sched.id]) {
        for (var j = 0; j < schedulers.length; j++)
          if (schedulers[j].id === sched.id)
            schedulers[j] = sched;
      } else schedulers.push(sched);
      byId[sched.id] = sched;
      return { ok: true, id: sched.id,
        events: sched.events.length, intents: [] };
    }
    // addEvent: adds the event.
    function addEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched || hasSecret(raw, 0))
        return invalid("bad-scheduler",
          raw.schedulerId, raw.nowMs);
      var existing = eventOf(sched, raw.id);
      var event = cleanEvent(sched, raw, existing);
      if (!event)
        return invalid("bad-event", raw.id,
          raw.nowMs);
      if (!existing &&
          sched.events.length >= MAX_EVENTS)
        return invalid("events-full", raw.id,
          raw.nowMs);
      var hits = conflicts(sched, event,
        existing ? event.id : null);
      if (hits.length && !sched.allowOverlap)
        return conflictResult(sched, event,
          existing ? "update" : "add", hits,
          raw.nowMs);
      if (existing)
        sched.events[sched.events.indexOf(existing)] =
          event;
      else sched.events.push(event);
      var action = existing ? "update" : "add";
      stats.added++;
      return { ok: true, schedulerId: sched.id,
        eventId: event.id, startMs: event.startMs,
        endMs: event.endMs, conflicts: hits,
        intents: [{ type: "schedule-event-add",
          schedulerId: sched.id, eventId: event.id,
          action: action,
          resourceId: event.resourceId,
          startMs: event.startMs, endMs: event.endMs,
          allDay: event.allDay, conflicts: hits,
          atMs: num(raw.nowMs) }] };
    }
    // moveEvent: moves the event.
    function moveEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      var event = sched ? eventOf(sched, raw.eventId)
        : null;
      if (!sched || !event ||
          num(raw.startMs) === null)
        return invalid("bad-event", raw.eventId,
          raw.nowMs);
      var duration = event.endMs - event.startMs;
      var start = event.allDay
        ? dayStart(raw.startMs)
        : snapDown(sched, raw.startMs);
      var candidate = clone(event);
      candidate.startMs = start;
      candidate.endMs = start + duration;
      if (raw.resourceId !== undefined) {
        if (!resourceOf(sched, raw.resourceId))
          return invalid("bad-resource",
            raw.resourceId, raw.nowMs);
        candidate.resourceId = raw.resourceId;
      }
      var hits = conflicts(sched, candidate, event.id);
      if (hits.length && !sched.allowOverlap)
        return conflictResult(sched, candidate,
          "move", hits, raw.nowMs);
      var from = { startMs: event.startMs,
        endMs: event.endMs,
        resourceId: event.resourceId };
      sched.events[sched.events.indexOf(event)] =
        candidate;
      stats.moves++;
      return { ok: true, schedulerId: sched.id,
        eventId: event.id, startMs: start,
        endMs: candidate.endMs,
        resourceId: candidate.resourceId,
        conflicts: hits,
        intents: [{ type: "schedule-event-move",
          schedulerId: sched.id, eventId: event.id,
          resourceId: candidate.resourceId,
          fromResourceId: from.resourceId,
          startMs: start, endMs: candidate.endMs,
          fromStartMs: from.startMs,
          fromEndMs: from.endMs, conflicts: hits,
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // resizeEvent: resizes the event.
    function resizeEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      var event = sched ? eventOf(sched, raw.eventId)
        : null;
      var edge = raw.edge === "start" ? "start"
        : raw.edge === "end" ? "end" : null;
      if (!sched || !event || !edge ||
          num(raw.atMs) === null)
        return invalid("bad-event", raw.eventId,
          raw.nowMs);
      var candidate = clone(event);
      var minMs = event.allDay ? DAY_MS
        : slotMs(sched);
      if (edge === "start") {
        candidate.startMs = event.allDay
          ? dayStart(raw.atMs)
          : snapDown(sched, raw.atMs);
        if (candidate.endMs - candidate.startMs <
            minMs)
          candidate.startMs = candidate.endMs - minMs;
      } else {
        candidate.endMs = event.allDay
          ? dayStart(raw.atMs) + DAY_MS
          : snapUp(sched, raw.atMs);
        if (candidate.endMs - candidate.startMs <
            minMs)
          candidate.endMs = candidate.startMs + minMs;
      }
      var hits = conflicts(sched, candidate, event.id);
      if (hits.length && !sched.allowOverlap)
        return conflictResult(sched, candidate,
          "resize", hits, raw.nowMs);
      var from = { startMs: event.startMs,
        endMs: event.endMs };
      sched.events[sched.events.indexOf(event)] =
        candidate;
      stats.resizes++;
      return { ok: true, schedulerId: sched.id,
        eventId: event.id, edge: edge,
        startMs: candidate.startMs,
        endMs: candidate.endMs, conflicts: hits,
        intents: [{ type: "schedule-event-resize",
          schedulerId: sched.id, eventId: event.id,
          resourceId: candidate.resourceId,
          edge: edge, startMs: candidate.startMs,
          endMs: candidate.endMs,
          fromStartMs: from.startMs,
          fromEndMs: from.endMs, conflicts: hits,
          via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // beginDrag: begins the drag.
    function beginDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      var event = sched ? eventOf(sched, raw.eventId)
        : null;
      var mode = raw.mode === "resize-start" ||
          raw.mode === "resize-end" ? raw.mode
        : "move";
      if (!sched || !event)
        return invalid("bad-event", raw.eventId,
          raw.nowMs);
      sched.drag = { eventId: event.id, mode: mode,
        startMs: event.startMs, endMs: event.endMs,
        resourceId: event.resourceId, conflicts: [] };
      return { ok: true, schedulerId: sched.id,
        drag: clone(sched.drag), intents: [] };
    }
    // updateDrag: updates the drag.
    function updateDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched || !sched.drag)
        return invalid("bad-event", raw.schedulerId,
          raw.nowMs);
      var event = eventOf(sched, sched.drag.eventId);
      var drag = sched.drag;
      if (drag.mode === "move" &&
          num(raw.startMs) !== null) {
        var duration = event.endMs - event.startMs;
        drag.startMs = event.allDay
          ? dayStart(raw.startMs)
          : snapDown(sched, raw.startMs);
        drag.endMs = drag.startMs + duration;
      } else if (drag.mode === "resize-start" &&
          num(raw.atMs) !== null) {
        drag.startMs = Math.min(
          event.allDay ? dayStart(raw.atMs)
            : snapDown(sched, raw.atMs),
          drag.endMs - (event.allDay ? DAY_MS
            : slotMs(sched)));
      } else if (drag.mode === "resize-end" &&
          num(raw.atMs) !== null) {
        drag.endMs = Math.max(
          event.allDay ? dayStart(raw.atMs) + DAY_MS
            : snapUp(sched, raw.atMs),
          drag.startMs + (event.allDay ? DAY_MS
            : slotMs(sched)));
      }
      if (raw.resourceId !== undefined) {
        if (!resourceOf(sched, raw.resourceId))
          return invalid("bad-resource",
            raw.resourceId, raw.nowMs);
        drag.resourceId = raw.resourceId;
      }
      var candidate = clone(event);
      candidate.startMs = drag.startMs;
      candidate.endMs = drag.endMs;
      candidate.resourceId = drag.resourceId;
      drag.conflicts = conflicts(sched, candidate,
        event.id);
      return { ok: true, schedulerId: sched.id,
        drag: clone(drag),
        wouldBlock: drag.conflicts.length > 0 &&
          !sched.allowOverlap,
        intents: [] };
    }
    // dropEvent: handles dropping the event.
    function dropEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched || !sched.drag)
        return invalid("bad-event", raw.schedulerId,
          raw.nowMs);
      var drag = sched.drag;
      sched.drag = null;
      if (drag.mode === "move")
        return moveEvent({ schedulerId: sched.id,
          eventId: drag.eventId,
          startMs: drag.startMs,
          resourceId: drag.resourceId, via: "drag",
          nowMs: raw.nowMs });
      return resizeEvent({ schedulerId: sched.id,
        eventId: drag.eventId,
        edge: drag.mode === "resize-start"
          ? "start" : "end",
        atMs: drag.mode === "resize-start"
          ? drag.startMs : drag.endMs,
        via: "drag", nowMs: raw.nowMs });
    }
    // cancelDrag: cancels the drag.
    function cancelDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched)
        return invalid("bad-scheduler",
          raw.schedulerId, raw.nowMs);
      var had = !!sched.drag;
      sched.drag = null;
      return { ok: true, schedulerId: sched.id,
        cancelled: had, intents: [] };
    }
    // removeEvent: removes the event.
    function removeEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      var event = sched ? eventOf(sched, raw.eventId)
        : null;
      if (!sched || !event)
        return invalid("bad-event", raw.eventId,
          raw.nowMs);
      sched.events.splice(
        sched.events.indexOf(event), 1);
      if (sched.drag &&
          sched.drag.eventId === event.id)
        sched.drag = null;
      stats.removed++;
      return { ok: true, schedulerId: sched.id,
        eventId: event.id,
        intents: [{ type: "schedule-event-remove",
          schedulerId: sched.id, eventId: event.id,
          resourceId: event.resourceId,
          startMs: event.startMs, endMs: event.endMs,
          atMs: num(raw.nowMs) }] };
    }
    // setRange: sets the range.
    function setRange(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched)
        return invalid("bad-scheduler",
          raw.schedulerId, raw.nowMs);
      if (num(raw.rangeStartMs) !== null)
        sched.rangeStartMs = dayStart(
          raw.rangeStartMs);
      if (raw.viewMode === "day" ||
          raw.viewMode === "week")
        sched.viewMode = raw.viewMode;
      if (num(raw.shiftDays) !== null)
        sched.rangeStartMs +=
          Math.floor(raw.shiftDays) * DAY_MS;
      var range = rangeOf(sched);
      return { ok: true, schedulerId: sched.id,
        viewMode: sched.viewMode,
        rangeStartMs: range.startMs,
        rangeEndMs: range.endMs, intents: [] };
    }
    // listEvents: returns the list events.
    function listEvents(raw) {
      raw = isObj(raw) ? raw : {};
      var sched = byId[raw.schedulerId];
      if (!sched) return { ok: false,
        error: "bad-scheduler", events: [] };
      var range = rangeOf(sched);
      var from = num(raw.fromMs) === null
        ? range.startMs : raw.fromMs;
      var to = num(raw.toMs) === null
        ? range.endMs : raw.toMs;
      var out = [];
      sched.events.forEach(function (e) {
        if (raw.resourceId &&
            e.resourceId !== raw.resourceId) return;
        out = out.concat(occurrences(e, from, to));
      });
      out.sort(function (a, b) {
        return a.startMs - b.startMs ||
          a.endMs - b.endMs ||
          (a.eventId < b.eventId ? -1
            : a.eventId > b.eventId ? 1 : 0);
      });
      return { ok: true, schedulerId: sched.id,
        fromMs: from, toMs: to,
        events: out.slice(0, MAX_EVENTS * 4) };
    }

    (Array.isArray(opts.schedulers)
      ? opts.schedulers : []).forEach(defineScheduler);

    // view: builds the read-only view of the current state.
    // UI: calendar scheduler drag surface descriptor/view.
    function view() {
      return { schedulers: schedulers.map(
          function (sched) {
            var range = rangeOf(sched);
            return { id: sched.id, label: sched.label,
              slotMinutes: sched.slotMinutes,
              slotsPerDay: 1440 / sched.slotMinutes,
              allowOverlap: sched.allowOverlap,
              viewMode: sched.viewMode,
              rangeStartMs: range.startMs,
              rangeEndMs: range.endMs,
              resources: clone(sched.resources),
              totalEvents: sched.events.length,
              events: listEvents({
                schedulerId: sched.id }).events,
              drag: clone(sched.drag) };
          }), stats: clone(stats) };
    }
    return {
      defineScheduler: defineScheduler,
      addEvent: addEvent, updateEvent: addEvent,
      moveEvent: moveEvent,
      resizeEvent: resizeEvent,
      beginDrag: beginDrag, updateDrag: updateDrag,
      dropEvent: dropEvent, cancelDrag: cancelDrag,
      removeEvent: removeEvent, setRange: setRange,
      listEvents: listEvents, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: calendar scheduler drag surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().schedulers.forEach(function (s) {
          kids.push({ kind: "label",
            label: s.label + ": " + s.events.length +
              " events in " + s.viewMode + " view" });
          s.events.slice(0, 8).forEach(
            function (e) {
              kids.push({ kind: "button",
                id: "event:" + s.id + ":" + e.eventId,
                label: e.title, icon: "star",
                ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No schedulers" });
        return { kind: "panel",
          id: "calendar-scheduler-drag",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          schedulers: schedulers.map(function (s) {
            return { id: s.id, label: s.label,
              slotMinutes: s.slotMinutes,
              allowOverlap: s.allowOverlap,
              resources: clone(s.resources),
              viewMode: s.viewMode,
              rangeStartMs: s.rangeStartMs,
              events: clone(s.events) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.schedulers))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createCalendarSchedulerDrag();
        snap.schedulers.slice(0, MAX_SCHEDULERS)
          .forEach(function (s) {
            if (isObj(s)) fresh.defineScheduler(s);
          });
        var fs = fresh.snapshot();
        schedulers = [];
        byId = Object.create(null);
        fs.schedulers.forEach(function (s) {
          defineScheduler(s);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          schedulers: schedulers.length };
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
  return { createCalendarSchedulerDrag:
    createCalendarSchedulerDrag };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CalendarSchedulerDrag;
if (typeof globalThis !== "undefined")
  globalThis.CalendarSchedulerDrag =
    CalendarSchedulerDrag;
