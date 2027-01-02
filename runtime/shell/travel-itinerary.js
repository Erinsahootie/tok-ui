// Travel / itinerary model (tok-ui 0.99.82):
// pure JS, ES5, require()s nothing. Host seam
// only: no booking, no maps, no network. The
// host books and reports live status; this model
// owns trips and segments (flight/train/ferry/
// car/hotel/activity) with overlap, gap and
// layover validation, deterministic day grouping
// at a caller-stated UTC offset (no DST claim),
// a check-in/alert plan, per-trip budgets in
// integer cents, packing/document checklists and
// text/JSON/ICS export. Passport numbers,
// payment cards and passwords are refused;
// booking references snapshot only on keepRefs
// opt-in, and host-fed live status restores as
// needsHostCheck, never as current.
var TravelItinerary = (function () {
  var MAX_TRIPS = 64, MAX_SEGMENTS = 256;
  var MAX_CHECKLIST = 256, MAX_EXPENSES = 512;
  var SEGMENT_KINDS = ["flight", "train", "bus",
    "ferry", "car", "hotel", "activity", "other"];
  var EXPENSE_KINDS = ["transport", "lodging",
    "food", "activity", "shopping", "fees",
    "other"];
  var STATUSES = ["planned", "booked",
    "checked-in", "delayed", "cancelled",
    "completed"];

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
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["passport", "passportNumber",
      "cardNumber", "cvv", "password", "passcode",
      "token", "apiKey", "secret", "authorization",
      "cookie", "pin"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // pad: zero-pads a number to two digits.
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // dayKey: returns the day key.
  function dayKey(ms, offsetMinutes) {
    var d = new Date(ms + offsetMinutes * 60000);
    return d.getUTCFullYear() + "-" +
      pad(d.getUTCMonth() + 1) + "-" +
      pad(d.getUTCDate());
  }
  // clock: returns the clock.
  function clock(ms, offsetMinutes) {
    var d = new Date(ms + offsetMinutes * 60000);
    return pad(d.getUTCHours()) + ":" +
      pad(d.getUTCMinutes());
  }
  // icsStamp: returns the ics stamp.
  function icsStamp(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() +
      pad(d.getUTCMonth() + 1) +
      pad(d.getUTCDate()) + "T" +
      pad(d.getUTCHours()) + pad(d.getUTCMinutes()) +
      pad(d.getUTCSeconds()) + "Z";
  }
  // icsEscape: escapes the ics.
  function icsEscape(v) {
    return String(v).replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;").replace(/,/g, "\\,")
      .replace(/\n/g, "\\n");
  }

  // createTravelItinerary: creates the travel itinerary model with
  // validated state and intents.
  function createTravelItinerary(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      utcOffsetMinutes: clamp(Math.floor(
        num(opts.utcOffsetMinutes) || 0), -720, 840),
      tightLayoverMinutes: clamp(Math.floor(
        num(opts.tightLayoverMinutes) || 45),
        0, 1440),
      currency: /^[A-Z]{3}$/.test(opts.currency || "")
        ? opts.currency : "USD",
      keepRefs: !!opts.keepRefs };
    var trips = [], segments = [], checklist = [];
    var expenses = [], seq = 0;
    var stats = { tripOps: 0, segmentOps: 0,
      bookingOps: 0, checklistOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "travel-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findTrip: finds the trip.
    function findTrip(id) {
      var found = null;
      trips.forEach(function (t) {
        if (t.id === id) found = t;
      });
      return found;
    }
    // findSegment: finds the segment.
    function findSegment(id) {
      var found = null;
      segments.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // tripSegments: returns the trip segments.
    function tripSegments(tripId) {
      return segments.filter(function (s) {
        return s.tripId === tripId;
      }).sort(function (a, b) {
        return a.startMs - b.startMs ||
          (a.id < b.id ? -1 : 1);
      });
    }
    // segmentWarnings: returns the segment warnings.
    function segmentWarnings(tripId) {
      var list = tripSegments(tripId)
        .filter(function (s) {
          return s.status !== "cancelled";
        });
      var warnings = [];
      for (var i = 1; i < list.length; i++) {
        var prev = list[i - 1], cur = list[i];
        if (cur.startMs < prev.endMs &&
            prev.kind !== "hotel" &&
            cur.kind !== "hotel")
          warnings.push("overlap:" + prev.id + "/" +
            cur.id);
        var gapMin = Math.floor((cur.startMs -
          prev.endMs) / 60000);
        if (prev.kind === "flight" &&
            cur.kind === "flight" && gapMin >= 0 &&
            gapMin < settings.tightLayoverMinutes)
          warnings.push("tight-layover:" + prev.id +
            "/" + cur.id + ":" + gapMin + "m");
        if (prev.to && cur.from &&
            prev.to !== cur.from &&
            prev.kind !== "hotel" &&
            cur.kind !== "hotel" &&
            gapMin >= 0 && gapMin < 120)
          warnings.push("place-change:" + prev.to +
            ">" + cur.from);
      }
      list.forEach(function (s) {
        if (s.status === "planned" &&
            (s.kind === "flight" || s.kind === "hotel"))
          warnings.push("unbooked:" + s.id);
      });
      return warnings;
    }
    // budgetOf: budgets the of.
    function budgetOf(tripId) {
      var trip = findTrip(tripId);
      var byKind = {}, spent = 0;
      EXPENSE_KINDS.forEach(function (k) {
        byKind[k] = 0;
      });
      expenses.filter(function (e) {
        return e.tripId === tripId;
      }).forEach(function (e) {
        byKind[e.kind] += e.amountCents;
        spent += e.amountCents;
      });
      var budget = trip ? trip.budgetCents : 0;
      return { budgetCents: budget,
        spentCents: spent,
        remainingCents: budget - spent,
        overBudget: budget > 0 && spent > budget,
        spentPermille: budget > 0
          ? Math.floor(spent * 1000 / budget) : null,
        byKind: byKind, currency: settings.currency };
    }
    // tripOp: returns the trip op.
    function tripOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "create") {
        var title = oneLine(raw.title, 200);
        var start = num(raw.startMs);
        var end = num(raw.endMs);
        if (!title || start === null || end === null ||
            end < start)
          return invalid("bad-trip", title, raw.nowMs);
        if (trips.length >= MAX_TRIPS)
          return invalid("too-many-trips", null,
            raw.nowMs);
        seq++;
        var trip = { id: "trip-" + seq, title: title,
          destination: oneLine(raw.destination, 200),
          startMs: Math.floor(start),
          endMs: Math.floor(end),
          budgetCents: Math.max(0, Math.floor(
            num(raw.budgetCents) || 0)),
          travellers: clamp(Math.floor(
            num(raw.travellers) || 1), 1, 64),
          notes: cleanText(raw.notes, 2000) };
        trips.push(trip);
        stats.tripOps++;
        return { ok: true, action: action,
          trip: clone(trip),
          nights: Math.max(0, Math.floor(
            (trip.endMs - trip.startMs) / 86400000)),
          intents: [{ type: "travel-trip",
            action: action, tripId: trip.id,
            trips: trips.length,
            segments: tripSegments(trip.id).length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var victim = findTrip(raw.tripId);
        if (!victim)
          return invalid("unknown-trip", raw.tripId,
            raw.nowMs);
        if (raw.confirm !== true)
          return invalid("confirm-required",
            victim.id, raw.nowMs);
        trips = trips.filter(function (t) {
          return t.id !== victim.id;
        });
        segments = segments.filter(function (s) {
          return s.tripId !== victim.id;
        });
        checklist = checklist.filter(function (c) {
          return c.tripId !== victim.id;
        });
        expenses = expenses.filter(function (e) {
          return e.tripId !== victim.id;
        });
        stats.tripOps++;
        return { ok: true, action: action,
          tripId: victim.id,
          intents: [{ type: "travel-trip",
            action: action, tripId: victim.id,
            trips: trips.length, segments: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "budget") {
        var bt = findTrip(raw.tripId);
        if (!bt)
          return invalid("unknown-trip", raw.tripId,
            raw.nowMs);
        if (num(raw.budgetCents) !== null)
          bt.budgetCents = Math.max(0, Math.floor(
            raw.budgetCents));
        stats.tripOps++;
        return { ok: true, action: action,
          budget: budgetOf(bt.id),
          intents: [{ type: "travel-trip",
            action: action, tripId: bt.id,
            trips: trips.length,
            segments: tripSegments(bt.id).length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.tripOps++;
      return { ok: true, action: action,
        trips: clone(trips),
        intents: [{ type: "travel-trip",
          action: action, tripId: null,
          trips: trips.length,
          segments: segments.length,
          atMs: num(raw.nowMs) }] };
    }
    // segmentOp: returns the segment op.
    function segmentOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "add") {
        var trip = findTrip(raw.tripId);
        if (!trip)
          return invalid("unknown-trip", raw.tripId,
            raw.nowMs);
        if (SEGMENT_KINDS.indexOf(raw.kind) < 0)
          return invalid("bad-kind", raw.kind,
            raw.nowMs);
        var start = num(raw.startMs);
        var end = num(raw.endMs);
        if (start === null || end === null ||
            end <= start)
          return invalid("bad-times", null, raw.nowMs);
        if (segments.length >= MAX_SEGMENTS)
          return invalid("too-many-segments", null,
            raw.nowMs);
        seq++;
        var seg = { id: "seg-" + seq,
          tripId: trip.id, kind: raw.kind,
          title: oneLine(raw.title, 200) ||
            raw.kind,
          from: oneLine(raw.from, 100) || null,
          to: oneLine(raw.to, 100) || null,
          carrier: oneLine(raw.carrier, 100) || null,
          service: oneLine(raw.service, 40) || null,
          startMs: Math.floor(start),
          endMs: Math.floor(end),
          status: STATUSES.indexOf(raw.status) >= 0
            ? raw.status : "planned",
          bookingRef: oneLine(raw.bookingRef, 64) ||
            null,
          seat: oneLine(raw.seat, 20) || null,
          costCents: Math.max(0, Math.floor(
            num(raw.costCents) || 0)),
          liveNote: null };
        segments.push(seg);
        stats.segmentOps++;
        return { ok: true, action: action,
          segment: clone(seg),
          warnings: segmentWarnings(trip.id),
          intents: [{ type: "travel-segment",
            action: action, tripId: trip.id,
            segmentId: seg.id,
            segments: tripSegments(trip.id).length,
            warnings: segmentWarnings(trip.id).length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var victim = findSegment(raw.segmentId);
        if (!victim)
          return invalid("unknown-segment",
            raw.segmentId, raw.nowMs);
        segments = segments.filter(function (s) {
          return s.id !== victim.id;
        });
        stats.segmentOps++;
        return { ok: true, action: action,
          segmentId: victim.id,
          warnings: segmentWarnings(victim.tripId),
          intents: [{ type: "travel-segment",
            action: action, tripId: victim.tripId,
            segmentId: victim.id,
            segments: tripSegments(victim.tripId)
              .length,
            warnings: segmentWarnings(victim.tripId)
              .length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list" && action !== "days")
        return invalid("bad-action", action, raw.nowMs);
      var listTrip = findTrip(raw.tripId) ||
        trips[0] || null;
      if (!listTrip)
        return invalid("no-trip", raw.tripId,
          raw.nowMs);
      var list = tripSegments(listTrip.id);
      var days = {};
      list.forEach(function (s) {
        var key = dayKey(s.startMs,
          settings.utcOffsetMinutes);
        if (!days[key]) days[key] = [];
        days[key].push(clone(s));
      });
      stats.segmentOps++;
      return { ok: true, action: action,
        trip: clone(listTrip), segments: clone(list),
        days: days,
        warnings: segmentWarnings(listTrip.id),
        budget: budgetOf(listTrip.id),
        intents: [{ type: "travel-segment",
          action: action, tripId: listTrip.id,
          segmentId: null, segments: list.length,
          warnings: segmentWarnings(listTrip.id)
            .length,
          atMs: num(raw.nowMs) }] };
    }
    // bookingOp: returns the booking op.
    function bookingOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "alerts";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action === "host-report") {
        var seg = findSegment(raw.segmentId);
        if (!seg)
          return invalid("unknown-segment",
            raw.segmentId, raw.nowMs);
        if (STATUSES.indexOf(raw.status) < 0)
          return invalid("bad-status", raw.status,
            raw.nowMs);
        seg.status = raw.status;
        if (oneLine(raw.bookingRef, 64))
          seg.bookingRef = oneLine(raw.bookingRef, 64);
        if (oneLine(raw.seat, 20))
          seg.seat = oneLine(raw.seat, 20);
        if (num(raw.delayMinutes) !== null)
          seg.liveNote = "delayed " + clamp(
            Math.floor(raw.delayMinutes), 0, 10080) +
            "m";
        else if (raw.status !== "delayed")
          seg.liveNote = null;
        stats.bookingOps++;
        return { ok: true, action: action,
          segment: clone(seg),
          intents: [{ type: "travel-booking",
            action: action, tripId: seg.tripId,
            segmentId: seg.id, status: seg.status,
            alerts: 0, atMs: num(raw.nowMs) }] };
      }
      if (action === "expense") {
        var trip = findTrip(raw.tripId);
        if (!trip)
          return invalid("unknown-trip", raw.tripId,
            raw.nowMs);
        var amount = num(raw.amountCents);
        if (amount === null || amount === 0 ||
            Math.abs(amount) > 100000000)
          return invalid("bad-amount", null, raw.nowMs);
        if (expenses.length >= MAX_EXPENSES)
          return invalid("too-many-expenses", null,
            raw.nowMs);
        seq++;
        var expense = { id: "exp-" + seq,
          tripId: trip.id,
          kind: EXPENSE_KINDS.indexOf(raw.kind) >= 0
            ? raw.kind : "other",
          label: oneLine(raw.label, 200) || "expense",
          amountCents: Math.floor(amount),
          atMs: num(raw.nowMs) };
        expenses.push(expense);
        stats.bookingOps++;
        return { ok: true, action: action,
          expense: clone(expense),
          budget: budgetOf(trip.id),
          intents: [{ type: "travel-booking",
            action: action, tripId: trip.id,
            segmentId: null, status: null, alerts: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "alerts")
        return invalid("bad-action", action, raw.nowMs);
      var now = num(raw.nowMs);
      if (now === null)
        return invalid("bad-clock", null, raw.nowMs);
      var alerts = [];
      segments.filter(function (s) {
        return s.status !== "cancelled" &&
          s.status !== "completed";
      }).forEach(function (s) {
        if (s.kind === "flight" &&
            s.status !== "checked-in") {
          var opens = s.startMs - 86400000;
          if (now >= opens && now < s.startMs)
            alerts.push({ segmentId: s.id,
              kind: "check-in-open",
              atMs: opens, dueMs: s.startMs });
          else if (opens > now)
            alerts.push({ segmentId: s.id,
              kind: "check-in-opens",
              atMs: opens, dueMs: s.startMs });
        }
        var leaveBy = s.startMs -
          (s.kind === "flight" ? 7200000 : 1800000);
        if (now < s.startMs && leaveBy - now <=
            86400000)
          alerts.push({ segmentId: s.id,
            kind: "leave-by", atMs: leaveBy,
            dueMs: s.startMs });
        if (s.kind === "hotel" &&
            s.status === "planned")
          alerts.push({ segmentId: s.id,
            kind: "hotel-unbooked", atMs: now,
            dueMs: s.startMs });
      });
      alerts.sort(function (a, b) {
        return a.atMs - b.atMs ||
          (a.segmentId < b.segmentId ? -1 : 1);
      });
      stats.bookingOps++;
      return { ok: true, action: action,
        alerts: alerts,
        intents: [{ type: "travel-booking",
          action: action, tripId: null,
          segmentId: null, status: null,
          alerts: alerts.length, atMs: now }] };
    }
    // checklistOp: returns the checklist op.
    function checklistOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      var trip = findTrip(raw.tripId) || trips[0] ||
        null;
      if (action === "template") {
        if (!trip)
          return invalid("no-trip", raw.tripId,
            raw.nowMs);
        var base = ["passport-or-id", "payment-card",
          "phone-charger", "medications",
          "change-of-clothes", "toiletries"];
        var kinds = {};
        tripSegments(trip.id).forEach(function (s) {
          kinds[s.kind] = true;
        });
        if (kinds.flight) base.push("boarding-pass",
          "headphones", "neck-pillow");
        if (kinds.hotel) base.push("hotel-confirmation");
        if (kinds.car) base.push("driving-licence",
          "car-charger");
        if (kinds.activity) base.push("activity-tickets",
          "comfortable-shoes");
        var added = 0;
        base.forEach(function (label) {
          var exists = checklist.some(function (c) {
            return c.tripId === trip.id &&
              c.label === label;
          });
          if (!exists &&
              checklist.length < MAX_CHECKLIST) {
            seq++;
            checklist.push({ id: "chk-" + seq,
              tripId: trip.id, label: label,
              category: label.indexOf("passport") === 0
                || label.indexOf("licence") >= 0
                ? "documents" : "packing",
              done: false });
            added++;
          }
        });
        stats.checklistOps++;
        return { ok: true, action: action,
          added: added,
          items: clone(checklist.filter(
            function (c) {
              return c.tripId === trip.id;
            })),
          intents: [{ type: "travel-checklist",
            action: action, tripId: trip.id,
            done: 0, total: checklist.filter(
              function (c) {
                return c.tripId === trip.id;
              }).length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "add") {
        if (!trip)
          return invalid("no-trip", raw.tripId,
            raw.nowMs);
        var label = oneLine(raw.label, 200);
        if (!label)
          return invalid("bad-label", null, raw.nowMs);
        if (checklist.length >= MAX_CHECKLIST)
          return invalid("checklist-full", label,
            raw.nowMs);
        seq++;
        checklist.push({ id: "chk-" + seq,
          tripId: trip.id, label: label,
          category: oneLine(raw.category, 40) ||
            "packing", done: false });
      } else if (action === "toggle" ||
          action === "remove") {
        var item = null;
        checklist.forEach(function (c) {
          if (c.id === raw.itemId) item = c;
        });
        if (!item)
          return invalid("unknown-item", raw.itemId,
            raw.nowMs);
        trip = findTrip(item.tripId);
        if (action === "toggle")
          item.done = raw.done !== undefined
            ? !!raw.done : !item.done;
        else checklist = checklist.filter(
          function (c) { return c.id !== item.id; });
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var items = trip ? checklist.filter(
        function (c) { return c.tripId === trip.id; })
        : [];
      var done = items.filter(function (c) {
        return c.done;
      }).length;
      stats.checklistOps++;
      return { ok: true, action: action,
        items: clone(items), done: done,
        total: items.length,
        intents: [{ type: "travel-checklist",
          action: action,
          tripId: trip ? trip.id : null,
          done: done, total: items.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportTravel: exports the travel.
    function exportTravel(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "text";
      var trip = findTrip(raw.tripId) || trips[0] ||
        null;
      if (!trip && format !== "json")
        return invalid("no-trip", raw.tripId,
          raw.nowMs);
      var list = trip ? tripSegments(trip.id) : [];
      var text;
      if (format === "text") {
        text = trip.title + " -- " +
          trip.destination + "\n" + list.map(
          function (s) {
            return dayKey(s.startMs,
              settings.utcOffsetMinutes) + " " +
              clock(s.startMs,
                settings.utcOffsetMinutes) + "-" +
              clock(s.endMs,
                settings.utcOffsetMinutes) + " " +
              s.kind + " " + s.title +
              (s.from ? " " + s.from + ">" + s.to
                : "") + " [" + s.status + "]";
          }).join("\n") + (list.length ? "\n" : "");
      } else if (format === "ics") {
        text = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" +
          "PRODID:-//tok-ui//travel//EN\r\n" +
          list.map(function (s) {
            return "BEGIN:VEVENT\r\nUID:" + s.id +
              "@tok-ui\r\nDTSTAMP:" +
              icsStamp(s.startMs) + "\r\nDTSTART:" +
              icsStamp(s.startMs) + "\r\nDTEND:" +
              icsStamp(s.endMs) + "\r\nSUMMARY:" +
              icsEscape(s.title) + "\r\nEND:VEVENT";
          }).join("\r\n") +
          (list.length ? "\r\n" : "") +
          "END:VCALENDAR\r\n";
      } else if (format === "json") {
        text = JSON.stringify({ trips: trips,
          segments: segments.map(function (s) {
            var copy = clone(s);
            if (!settings.keepRefs)
              copy.bookingRef = null;
            return copy;
          }),
          checklist: checklist,
          expenses: expenses }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "travel-export",
          format: format,
          tripId: trip ? trip.id : null,
          segments: list.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      tripOp: tripOp, segmentOp: segmentOp,
      bookingOp: bookingOp,
      checklistOp: checklistOp,
      exportTravel: exportTravel,
      // view: builds the read-only view of the current state.
      // UI: travel itinerary surface descriptor/view.
      view: function () {
        return { trips: clone(trips),
          segments: segments.length,
          checklist: clone(checklist),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: travel itinerary surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "travel-itinerary",
          children: [{ kind: "col", children: [
            { kind: "label", label: trips.length +
              " trips, " + segments.length +
              " segments" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, trips: clone(trips),
          segments: segments.map(function (s) {
            var copy = clone(s);
            if (!settings.keepRefs)
              copy.bookingRef = null;
            // Live status is host-fed and stale
            // the moment it is stored.
            copy.liveNote = null;
            copy.hadLiveStatus =
              s.status === "delayed" ||
              s.status === "checked-in";
            return copy;
          }),
          checklist: clone(checklist),
          expenses: clone(expenses),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.trips) ||
            snap.trips.length > MAX_TRIPS ||
            !Array.isArray(snap.segments) ||
            snap.segments.length > MAX_SEGMENTS)
          return { ok: false, error: "bad-snapshot" };
        trips = snap.trips.filter(isObj).map(
          function (t) {
            return { id: oneLine(t.id, 32) || "trip",
              title: oneLine(t.title, 200),
              destination: oneLine(t.destination,
                200),
              startMs: Math.floor(num(t.startMs)
                || 0),
              endMs: Math.floor(num(t.endMs) || 0),
              budgetCents: Math.max(0, Math.floor(
                num(t.budgetCents) || 0)),
              travellers: clamp(Math.floor(
                num(t.travellers) || 1), 1, 64),
              notes: cleanText(t.notes, 2000) };
          }).filter(function (t) { return t.title; });
        var needsHostCheck = 0;
        segments = snap.segments.filter(isObj).map(
          function (s) {
            if (s.hadLiveStatus) needsHostCheck++;
            return { id: oneLine(s.id, 32) || "seg",
              tripId: oneLine(s.tripId, 32),
              kind: SEGMENT_KINDS.indexOf(s.kind) >= 0
                ? s.kind : "other",
              title: oneLine(s.title, 200) || s.kind,
              from: oneLine(s.from, 100) || null,
              to: oneLine(s.to, 100) || null,
              carrier: oneLine(s.carrier, 100) ||
                null,
              service: oneLine(s.service, 40) ||
                null,
              startMs: Math.floor(num(s.startMs)
                || 0),
              endMs: Math.floor(num(s.endMs) || 0),
              status: s.status === "delayed" ||
                  s.status === "checked-in"
                ? "booked"
                : STATUSES.indexOf(s.status) >= 0
                  ? s.status : "planned",
              bookingRef: oneLine(s.bookingRef, 64) ||
                null,
              seat: oneLine(s.seat, 20) || null,
              costCents: Math.max(0, Math.floor(
                num(s.costCents) || 0)),
              liveNote: null };
          }).filter(function (s) {
            return findTrip(s.tripId) &&
              s.endMs > s.startMs;
          });
        checklist = Array.isArray(snap.checklist)
          ? snap.checklist.slice(0, MAX_CHECKLIST)
              .filter(isObj).map(function (c) {
                return { id: oneLine(c.id, 32),
                  tripId: oneLine(c.tripId, 32),
                  label: oneLine(c.label, 200),
                  category: oneLine(c.category, 40),
                  done: !!c.done };
              }).filter(function (c) {
                return c.id && c.label;
              }) : [];
        expenses = Array.isArray(snap.expenses)
          ? snap.expenses.slice(0, MAX_EXPENSES)
              .filter(isObj).map(function (e) {
                return { id: oneLine(e.id, 32),
                  tripId: oneLine(e.tripId, 32),
                  kind: EXPENSE_KINDS.indexOf(e.kind)
                    >= 0 ? e.kind : "other",
                  label: oneLine(e.label, 200),
                  amountCents: Math.floor(
                    num(e.amountCents) || 0),
                  atMs: num(e.atMs) };
              }) : [];
        if (isObj(snap.settings)) {
          settings.utcOffsetMinutes = clamp(
            Math.floor(num(
              snap.settings.utcOffsetMinutes) || 0),
            -720, 840);
          settings.keepRefs = !!snap.settings.keepRefs;
        }
        seq = Math.max(0, Math.floor(num(snap.seq)
          || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, trips: trips.length,
          segments: segments.length,
          needsHostCheck: needsHostCheck };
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
  return { createTravelItinerary:
    createTravelItinerary };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TravelItinerary;
if (typeof globalThis !== "undefined")
  globalThis.TravelItinerary = TravelItinerary;
