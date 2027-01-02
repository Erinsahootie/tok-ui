// Date / time picker model (tok-ui 0.99.32):
// pure JS, ES5, require()s nothing. Civil-date
// maths only (days-from-civil algorithm): no
// Date, no timezone, no locale, so every result
// is deterministic on any host. Modes date /
// time / datetime / range; min/max bounds,
// disabled dates and weekdays, minute step,
// 12/24-hour segments, a 6x7 month grid with
// configurable week start, keyboard navigation,
// strict ISO parse/format, and range selection
// that swaps reversed picks. The host owns
// timezone conversion and paint; values here
// are civil {year,month,day,hour,minute,second}
// plus ISO strings. Open state never snapshots.
var DateTimePicker = (function () {
  var MODES = ["date", "time", "datetime",
    "range"];
  var MAX_DISABLED = 366;
  var MIN_YEAR = 1900, MAX_YEAR = 2200;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // pad2: zero-pads a number to two digits.
  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }
  // isLeap: reports whether the leap condition holds.
  function isLeap(y) {
    return y % 4 === 0 &&
      (y % 100 !== 0 || y % 400 === 0);
  }
  var MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31,
    31, 30, 31, 30, 31];
  // daysInMonth: returns the days in month.
  function daysInMonth(y, m) {
    return m === 2 && isLeap(y) ? 29
      : MONTH_DAYS[m - 1];
  }
  // Howard Hinnant's days-from-civil: days since
  // 1970-01-01, exact integer maths.
  function daysFromCivil(y, m, d) {
    var yy = m <= 2 ? y - 1 : y;
    var era = Math.floor(yy / 400);
    var yoe = yy - era * 400;
    var mp = m > 2 ? m - 3 : m + 9;
    var doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) -
      Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  // civilFromDays: converts a day count to a civil date.
  function civilFromDays(z) {
    var zz = z + 719468;
    var era = Math.floor(zz / 146097);
    var doe = zz - era * 146097;
    var yoe = Math.floor((doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe +
      Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp < 10 ? mp + 3 : mp - 9;
    return { year: m <= 2 ? y + 1 : y, month: m,
      day: d };
  }
  // weekdayOf: returns the weekday of.
  function weekdayOf(y, m, d) {
    // 1970-01-01 was a Thursday (4, Sunday=0).
    var w = (daysFromCivil(y, m, d) + 4) % 7;
    return w < 0 ? w + 7 : w;
  }
  // validDate: reports whether it is valid the date.
  function validDate(v) {
    if (!isObj(v)) return null;
    var y = num(v.year), m = num(v.month),
      d = num(v.day);
    if (y === null || m === null || d === null ||
        Math.floor(y) !== y || Math.floor(m) !== m ||
        Math.floor(d) !== d)
      return null;
    if (y < MIN_YEAR || y > MAX_YEAR ||
        m < 1 || m > 12 || d < 1 ||
        d > daysInMonth(y, m)) return null;
    return { year: y, month: m, day: d };
  }
  // validTime: reports whether it is valid the time.
  function validTime(v) {
    if (!isObj(v)) return null;
    var h = num(v.hour), mi = num(v.minute),
      s = v.second === undefined ? 0 : num(v.second);
    if (h === null || mi === null || s === null ||
        Math.floor(h) !== h || Math.floor(mi) !== mi ||
        Math.floor(s) !== s)
      return null;
    if (h < 0 || h > 23 || mi < 0 || mi > 59 ||
        s < 0 || s > 59) return null;
    return { hour: h, minute: mi, second: s };
  }
  // dateKey: returns the date key.
  function dateKey(d) {
    return d.year + "-" + pad2(d.month) + "-" +
      pad2(d.day);
  }
  // parseISO: parses the iso.
  function parseISO(str) {
    if (typeof str !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    if (m) {
      var d = validDate({ year: +m[1],
        month: +m[2], day: +m[3] });
      return d ? { date: d, time: null } : null;
    }
    m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
      .exec(str);
    if (m) {
      var d2 = validDate({ year: +m[1],
        month: +m[2], day: +m[3] });
      var t = validTime({ hour: +m[4],
        minute: +m[5],
        second: m[6] === undefined ? 0 : +m[6] });
      return d2 && t ? { date: d2, time: t } : null;
    }
    m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(str);
    if (m) {
      var t2 = validTime({ hour: +m[1],
        minute: +m[2],
        second: m[3] === undefined ? 0 : +m[3] });
      return t2 ? { date: null, time: t2 } : null;
    }
    return null;
  }
  // toISO: returns the to iso.
  function toISO(date, time, mode) {
    if (mode === "time")
      return time ? pad2(time.hour) + ":" +
        pad2(time.minute) + ":" + pad2(time.second)
        : null;
    if (!date) return null;
    var base = dateKey(date);
    if (mode === "date" || mode === "range")
      return base;
    return time ? base + "T" + pad2(time.hour) +
      ":" + pad2(time.minute) + ":" +
      pad2(time.second) : base;
  }
  // cmpDate: returns the cmp date.
  function cmpDate(a, b) {
    return daysFromCivil(a.year, a.month, a.day) -
      daysFromCivil(b.year, b.month, b.day);
  }
  // cmpValue: returns the cmp value.
  function cmpValue(a, b) {
    // {date,time} either may be null per mode.
    if (a.date && b.date) {
      var c = cmpDate(a.date, b.date);
      if (c) return c;
    }
    var ta = a.time ? a.time.hour * 3600 +
      a.time.minute * 60 + a.time.second : 0;
    var tb = b.time ? b.time.hour * 3600 +
      b.time.minute * 60 + b.time.second : 0;
    return ta - tb;
  }

  // createDateTimePicker: creates the date time picker model with
  // validated state and intents.
  function createDateTimePicker(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var mode = MODES.indexOf(opts.mode) >= 0
      ? opts.mode : "date";
    var hourCycle = opts.hourCycle === 12 ? 12 : 24;
    var minuteStep = num(opts.minuteStep);
    minuteStep = minuteStep !== null &&
      [1, 5, 10, 15, 30].indexOf(minuteStep) >= 0
      ? minuteStep : 1;
    var weekStart = num(opts.weekStart);
    weekStart = weekStart !== null &&
      Math.floor(weekStart) === weekStart &&
      weekStart >= 0 && weekStart <= 6
      ? weekStart : 1; // Monday
    var min = parseBound(opts.min);
    var max = parseBound(opts.max);
    if (min && max && cmpValue(min, max) > 0) {
      var swap = min; min = max; max = swap;
    }
    var disabledDates = Object.create(null);
    (Array.isArray(opts.disabledDates)
      ? opts.disabledDates : [])
      .slice(0, MAX_DISABLED).forEach(function (s) {
        var p = parseISO(s);
        if (p && p.date) disabledDates[dateKey(p.date)]
          = true;
      });
    var disabledWeekdays = Object.create(null);
    (Array.isArray(opts.disabledWeekdays)
      ? opts.disabledWeekdays : []).forEach(
      function (w) {
        if (num(w) !== null && w >= 0 && w <= 6 &&
            Math.floor(w) === w)
          disabledWeekdays[w] = true;
      });
    var value = null; // {date, time}
    var rangeStart = null, rangeEnd = null;
    var viewYear = 2026, viewMonth = 1;
    var cursor = { year: 2026, month: 1, day: 1 };
    var open = false;
    var stats = { changes: 0, invalid: 0,
      monthMoves: 0 };
    var listeners = [];

    // parseBound: parses the bound.
    function parseBound(raw) {
      if (typeof raw === "string") {
        var p = parseISO(raw);
        return p ? { date: p.date, time: p.time }
          : null;
      }
      if (isObj(raw)) {
        var d = validDate(raw);
        var t = validTime(raw);
        if (!d && !t) return null;
        return { date: d, time: t };
      }
      return null;
    }
    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "date-time-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // dateDisabled: reports whether it is disabled the date.
    function dateDisabled(d) {
      return !!disabledDates[dateKey(d)] ||
        !!disabledWeekdays[weekdayOf(d.year,
          d.month, d.day)];
    }
    // checkValue: checks the value.
    function checkValue(v) {
      // Returns error code or null.
      if (mode !== "time" && !v.date)
        return "missing-date";
      if ((mode === "time" || mode === "datetime") &&
          !v.time) return "missing-time";
      if (v.date && dateDisabled(v.date))
        return "disabled-date";
      if (v.time && v.time.minute % minuteStep !== 0)
        return "minute-step";
      if (min && cmpValue(v, min) < 0)
        return "before-min";
      if (max && cmpValue(v, max) > 0)
        return "after-max";
      return null;
    }
    // cloneValue: returns the clone value.
    function cloneValue(v) {
      if (!v) return null;
      return { date: v.date ? { year: v.date.year,
          month: v.date.month, day: v.date.day }
          : null,
        time: v.time ? { hour: v.time.hour,
          minute: v.time.minute,
          second: v.time.second } : null,
        iso: toISO(v.date, v.time, mode) };
    }
    // changeIntent: builds the change intent for the host.
    function changeIntent(nowMs) {
      stats.changes++;
      var v = cloneValue(value);
      return { type: "date-time-change",
        value: v, iso: v ? v.iso : null,
        mode: mode, atMs: num(nowMs) };
    }
    // setValue: sets the value.
    function setValue(raw) {
      raw = isObj(raw) ? raw : {};
      var parsed = null;
      if (typeof raw.iso === "string") {
        parsed = parseISO(raw.iso);
        if (!parsed)
          return invalid("bad-iso", raw.iso,
            raw.nowMs);
      } else if (isObj(raw.value)) {
        parsed = { date: validDate(raw.value),
          time: validTime(raw.value) };
        if ((mode !== "time" && !parsed.date) ||
            ((mode === "time" ||
              mode === "datetime") && !parsed.time))
          return invalid("bad-value", null,
            raw.nowMs);
      } else if (raw.clear) {
        value = null;
        rangeStart = rangeEnd = null;
        return { ok: true, value: null,
          intents: [changeIntent(raw.nowMs)] };
      } else {
        return invalid("bad-value", null, raw.nowMs);
      }
      var v = { date: mode === "time" ? null
          : parsed.date,
        time: mode === "date" || mode === "range"
          ? null : parsed.time };
      if (mode === "range") {
        // A single set in range mode seeds start.
        return pickDate({ date: v.date,
          nowMs: raw.nowMs });
      }
      var err = checkValue(v);
      if (err) return invalid(err, raw.iso, raw.nowMs);
      value = v;
      if (v.date) {
        cursor = { year: v.date.year,
          month: v.date.month, day: v.date.day };
        viewYear = v.date.year;
        viewMonth = v.date.month;
      }
      return { ok: true, value: cloneValue(value),
        intents: [changeIntent(raw.nowMs)] };
    }
    // pickDate: picks the date.
    function pickDate(raw) {
      raw = isObj(raw) ? raw : {};
      var d = typeof raw.iso === "string"
        ? (parseISO(raw.iso) || {}).date
        : validDate(raw.date || raw);
      if (!d) return invalid("bad-date", raw.iso,
        raw.nowMs);
      if (mode === "time")
        return invalid("wrong-mode", raw.iso,
          raw.nowMs);
      var probe = { date: d,
        time: value && value.time ? value.time
          : { hour: 0, minute: 0, second: 0 } };
      var err = checkValue(mode === "datetime"
        ? probe : { date: d, time: null });
      if (err) return invalid(err, raw.iso,
        raw.nowMs);
      cursor = { year: d.year, month: d.month,
        day: d.day };
      viewYear = d.year; viewMonth = d.month;
      if (mode === "range") {
        if (!rangeStart || (rangeStart && rangeEnd)) {
          rangeStart = d; rangeEnd = null;
          value = { date: d, time: null };
          return { ok: true, pending: true,
            start: dateKey(d),
            intents: [changeIntent(raw.nowMs)] };
        }
        rangeEnd = d;
        if (cmpDate(rangeEnd, rangeStart) < 0) {
          var t = rangeStart;
          rangeStart = rangeEnd; rangeEnd = t;
        }
        value = { date: rangeStart, time: null };
        stats.changes++;
        return { ok: true, pending: false,
          start: dateKey(rangeStart),
          end: dateKey(rangeEnd),
          intents: [{ type: "date-time-range",
            start: dateKey(rangeStart),
            end: dateKey(rangeEnd),
            nights: cmpDate(rangeEnd, rangeStart),
            atMs: num(raw.nowMs) }] };
      }
      value = { date: d,
        time: mode === "datetime"
          ? (value && value.time ? value.time
              : { hour: 0, minute: 0, second: 0 })
          : null };
      return { ok: true, value: cloneValue(value),
        intents: [changeIntent(raw.nowMs)] };
    }
    // setTime: sets the time.
    function setTime(raw) {
      raw = isObj(raw) ? raw : {};
      if (mode === "date" || mode === "range")
        return invalid("wrong-mode", null, raw.nowMs);
      var t = null;
      if (typeof raw.iso === "string") {
        var p = parseISO(raw.iso);
        t = p ? p.time : null;
      } else if (raw.segment) {
        // Segment edit: hour/minute/second/ampm
        // with wrap, for spinner-style hosts.
        var cur = value && value.time ? {
          hour: value.time.hour,
          minute: value.time.minute,
          second: value.time.second }
          : { hour: 0, minute: 0, second: 0 };
        var delta = num(raw.delta);
        delta = delta === null ? 1
          : Math.floor(delta);
        if (raw.segment === "hour") {
          var span = hourCycle;
          var h12 = cur.hour % 12;
          var pm = cur.hour >= 12;
          if (hourCycle === 12) {
            h12 = ((h12 + delta) % 12 + 12) % 12;
            cur.hour = h12 + (pm ? 12 : 0);
          } else {
            cur.hour = ((cur.hour + delta) % 24 + 24)
              % 24;
          }
          void span;
        } else if (raw.segment === "minute") {
          cur.minute = ((cur.minute +
            delta * minuteStep) % 60 + 60) % 60;
        } else if (raw.segment === "second") {
          cur.second = ((cur.second + delta) % 60 +
            60) % 60;
        } else if (raw.segment === "ampm") {
          cur.hour = (cur.hour + 12) % 24;
        } else {
          return invalid("bad-segment", null,
            raw.nowMs);
        }
        t = cur;
      } else {
        t = validTime(raw.time || raw);
      }
      if (!t) return invalid("bad-time", raw.iso,
        raw.nowMs);
      var v = { date: mode === "time" ? null
          : (value && value.date ? value.date
              : cursor),
        time: t };
      var err = checkValue(v);
      if (err) return invalid(err, raw.iso,
        raw.nowMs);
      value = v;
      return { ok: true, value: cloneValue(value),
        intents: [changeIntent(raw.nowMs)] };
    }
    // monthGrid: returns the month grid.
    function monthGrid(year, month) {
      var y = num(year) === null ? viewYear
        : Math.floor(year);
      var m = num(month) === null ? viewMonth
        : Math.floor(month);
      if (y < MIN_YEAR || y > MAX_YEAR ||
          m < 1 || m > 12)
        return { ok: false, error: "bad-month" };
      var firstWeekday = weekdayOf(y, m, 1);
      // lead: returns the lead.
      var lead = (firstWeekday - weekStart + 7) % 7;
      var startDays = daysFromCivil(y, m, 1) - lead;
      var cells = [];
      for (var i = 0; i < 42; i++) {
        var d = civilFromDays(startDays + i);
        var inMonth = d.month === m && d.year === y;
        var probe = { date: d, time: null };
        // outOfBounds: returns the out of bounds.
        var outOfBounds = (min && min.date &&
            cmpDate(d, min.date) < 0) ||
          (max && max.date && cmpDate(d, max.date) > 0);
        cells.push({ year: d.year, month: d.month,
          day: d.day, iso: dateKey(d),
          weekday: weekdayOf(d.year, d.month, d.day),
          inMonth: inMonth,
          disabled: dateDisabled(d) || !!outOfBounds,
          selected: !!((value && value.date &&
              cmpDate(d, value.date) === 0) ||
            (rangeStart && cmpDate(d, rangeStart) === 0) ||
            (rangeEnd && cmpDate(d, rangeEnd) === 0)),
          inRange: !!(rangeStart && rangeEnd &&
            cmpDate(d, rangeStart) >= 0 &&
            cmpDate(d, rangeEnd) <= 0),
          cursor: cmpDate(d, cursor) === 0 });
        void probe;
      }
      return { ok: true, year: y, month: m,
        weekStart: weekStart, cells: cells };
    }
    // moveMonth: moves the month.
    function moveMonth(raw) {
      raw = isObj(raw) ? raw : {};
      var delta = num(raw.delta);
      if (delta === null || Math.floor(delta) !== delta ||
          Math.abs(delta) > 1200)
        return { ok: false, error: "bad-delta",
          intents: [] };
      var total = viewYear * 12 + (viewMonth - 1) +
        delta;
      var y = Math.floor(total / 12);
      var m = total - y * 12 + 1;
      if (y < MIN_YEAR || y > MAX_YEAR)
        return { ok: false, error: "out-of-range",
          intents: [] };
      viewYear = y; viewMonth = m;
      stats.monthMoves++;
      return { ok: true, year: y, month: m,
        intents: [{ type: "date-time-view",
          year: y, month: m, atMs: num(raw.nowMs) }] };
    }
    // moveCursor: moves the cursor by a delta, clamped to the list.
    function moveCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var key = typeof raw.key === "string"
        ? raw.key : "";
      var days = null;
      if (key === "left") days = -1;
      else if (key === "right") days = 1;
      else if (key === "up") days = -7;
      else if (key === "down") days = 7;
      else if (key === "page-up" ||
          key === "page-down") {
        var delta = key === "page-up" ? -1 : 1;
        var total = cursor.year * 12 +
          (cursor.month - 1) + delta;
        var y = Math.floor(total / 12);
        var m = total - y * 12 + 1;
        if (y < MIN_YEAR || y > MAX_YEAR)
          return { ok: false, error: "out-of-range",
            intents: [] };
        cursor = { year: y, month: m,
          day: Math.min(cursor.day,
            daysInMonth(y, m)) };
        viewYear = y; viewMonth = m;
        return { ok: true, cursor: dateKey(cursor),
          intents: [{ type: "date-time-view",
            year: y, month: m,
            atMs: num(raw.nowMs) }] };
      } else if (key === "activate") {
        return pickDate({ date: cursor,
          nowMs: raw.nowMs });
      } else {
        return { ok: false, error: "bad-key",
          intents: [] };
      }
      var next = civilFromDays(
        daysFromCivil(cursor.year, cursor.month,
          cursor.day) + days);
      if (next.year < MIN_YEAR || next.year > MAX_YEAR)
        return { ok: false, error: "out-of-range",
          intents: [] };
      cursor = next;
      var intents = [];
      if (cursor.year !== viewYear ||
          cursor.month !== viewMonth) {
        viewYear = cursor.year;
        viewMonth = cursor.month;
        intents.push({ type: "date-time-view",
          year: viewYear, month: viewMonth,
          atMs: num(raw.nowMs) });
      }
      return { ok: true, cursor: dateKey(cursor),
        intents: intents };
    }
    // setOpen: sets whether the surface is open.
    function setOpen(raw) {
      raw = isObj(raw) ? raw : {};
      open = raw.open === undefined ? !open
        : !!raw.open;
      return { ok: true, open: open,
        intents: [{ type: "date-time-open",
          open: open, atMs: num(raw.nowMs) }] };
    }
    // formatDisplay: formats the display.
    function formatDisplay() {
      if (mode === "range") {
        if (!rangeStart) return "";
        return dateKey(rangeStart) + (rangeEnd
          ? " to " + dateKey(rangeEnd) : " to ...");
      }
      if (!value) return "";
      var parts = [];
      if (value.date) parts.push(dateKey(value.date));
      if (value.time) {
        if (hourCycle === 12) {
          var h = value.time.hour % 12;
          parts.push((h === 0 ? 12 : h) + ":" +
            pad2(value.time.minute) + " " +
            (value.time.hour >= 12 ? "PM" : "AM"));
        } else {
          parts.push(pad2(value.time.hour) + ":" +
            pad2(value.time.minute));
        }
      }
      return parts.join(" ");
    }
    // view: builds the read-only view of the current state.
    // UI: date time picker surface descriptor/view.
    function view() {
      return { mode: mode, hourCycle: hourCycle,
        minuteStep: minuteStep, weekStart: weekStart,
        open: open,
        value: cloneValue(value),
        display: formatDisplay(),
        range: mode === "range" ? {
          start: rangeStart ? dateKey(rangeStart)
            : null,
          end: rangeEnd ? dateKey(rangeEnd) : null,
          pending: !!rangeStart && !rangeEnd }
          : null,
        viewYear: viewYear, viewMonth: viewMonth,
        cursor: dateKey(cursor),
        min: min ? toISO(min.date, min.time, mode)
          : null,
        max: max ? toISO(max.date, max.time, mode)
          : null,
        stats: { changes: stats.changes,
          invalid: stats.invalid,
          monthMoves: stats.monthMoves } };
    }

    if (opts.value !== undefined || opts.iso)
      setValue({ value: opts.value, iso: opts.iso });
    if (isObj(opts.view)) {
      var vy = num(opts.view.year),
        vm = num(opts.view.month);
      if (vy !== null && vy >= MIN_YEAR &&
          vy <= MAX_YEAR) viewYear = Math.floor(vy);
      if (vm !== null && vm >= 1 && vm <= 12)
        viewMonth = Math.floor(vm);
      cursor = { year: viewYear, month: viewMonth,
        day: Math.min(cursor.day,
          daysInMonth(viewYear, viewMonth)) };
      if (value && value.date) cursor = {
        year: value.date.year,
        month: value.date.month,
        day: value.date.day };
    }

    return {
      setValue: setValue,
      pickDate: pickDate,
      setTime: setTime,
      monthGrid: monthGrid,
      moveMonth: moveMonth,
      moveCursor: moveCursor,
      setOpen: setOpen,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: date time picker surface descriptor/view.
      descriptor: function () {
        var grid = monthGrid();
        var kids = [{ kind: "label",
          label: formatDisplay() ||
            ("Pick " + mode) }];
        if (grid.ok && mode !== "time")
          kids.push({ kind: "label",
            label: grid.year + "-" + pad2(grid.month) +
              " (" + grid.cells.filter(
                function (c) {
                  return c.inMonth && !c.disabled;
                }).length + " days)",
            dim: true });
        kids.push({ kind: "button",
          id: "date-time:toggle",
          label: open ? "Close" : "Open",
          icon: "clock", ghost: true });
        return { kind: "panel", id: "date-time-picker",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, mode: mode,
          hourCycle: hourCycle,
          minuteStep: minuteStep,
          weekStart: weekStart,
          min: min ? toISO(min.date, min.time, mode)
            : null,
          max: max ? toISO(max.date, max.time, mode)
            : null,
          disabledDates: Object.keys(disabledDates)
            .sort(),
          disabledWeekdays: Object.keys(
            disabledWeekdays).map(function (k) {
              return +k;
            }).sort(),
          value: value ? toISO(value.date, value.time,
            mode) : null,
          rangeStart: rangeStart
            ? dateKey(rangeStart) : null,
          rangeEnd: rangeEnd ? dateKey(rangeEnd)
            : null,
          viewYear: viewYear, viewMonth: viewMonth,
          cursor: dateKey(cursor),
          // open never snapshots.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createDateTimePicker({
          mode: snap.mode, hourCycle: snap.hourCycle,
          minuteStep: snap.minuteStep,
          weekStart: snap.weekStart,
          min: snap.min, max: snap.max,
          disabledDates: snap.disabledDates,
          disabledWeekdays: snap.disabledWeekdays });
        // Rebuild in place from the fresh view by
        // adopting its snapshot through setters:
        // simpler and validated than field copies.
        mode = fresh.view().mode;
        hourCycle = fresh.view().hourCycle;
        minuteStep = fresh.view().minuteStep;
        weekStart = fresh.view().weekStart;
        var fs = fresh.snapshot();
        min = parseBound(fs.min);
        max = parseBound(fs.max);
        disabledDates = Object.create(null);
        fs.disabledDates.forEach(function (s) {
          disabledDates[s] = true;
        });
        disabledWeekdays = Object.create(null);
        fs.disabledWeekdays.forEach(function (w) {
          disabledWeekdays[w] = true;
        });
        value = null;
        rangeStart = rangeEnd = null;
        open = false;
        var dropped = 0;
        if (mode === "range") {
          if (snap.rangeStart) {
            if (!pickDate({ iso: snap.rangeStart })
                .ok) dropped++;
            else if (snap.rangeEnd &&
                !pickDate({ iso: snap.rangeEnd }).ok)
              dropped++;
          }
        } else if (snap.value) {
          if (!setValue({ iso: snap.value }).ok)
            dropped++;
        }
        var vy = num(snap.viewYear),
          vm = num(snap.viewMonth);
        if (vy !== null && vy >= MIN_YEAR &&
            vy <= MAX_YEAR) viewYear = Math.floor(vy);
        if (vm !== null && vm >= 1 && vm <= 12)
          viewMonth = Math.floor(vm);
        var cp = parseISO(snap.cursor);
        if (cp && cp.date) cursor = cp.date;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          value: cloneValue(value) };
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

  return { createDateTimePicker: createDateTimePicker,
    MODES: MODES.slice(), parseISO: parseISO,
    daysFromCivil: daysFromCivil,
    civilFromDays: civilFromDays,
    weekdayOf: weekdayOf,
    daysInMonth: daysInMonth };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DateTimePicker;
if (typeof globalThis !== "undefined")
  globalThis.DateTimePicker = DateTimePicker;
