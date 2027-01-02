// Habit / streak model (tok-ui 0.99.86):
// pure JS, ES5, require()s nothing. No
// notifications and no clock: the caller
// states dates, the model owns habit
// definitions (build/quit, scheduled weekdays,
// a per-day target, grace days), check-ins
// (record/undo/skip/freeze), deterministic
// streak and completion maths as of a stated
// date, a reminder plan the host delivers
// (quiet hours honoured in the plan, delivery
// never claimed), and export. Notes are capped
// caller text; nothing here judges health.
var HabitStreak = (function () {
  var MAX_HABITS = 64, MAX_CHECKINS = 4096;
  var MAX_REMINDERS = 128;
  var KINDS = ["build", "quit"];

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
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap);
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
  // daysFromCivil: returns the days from civil.
  function daysFromCivil(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor((y >= 0 ? y : y - 399) /
      400);
    var yoe = y - era * 400;
    var mp = (m + 9) % 12;
    var doy = Math.floor((153 * mp + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) -
      Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  // civilFromDays: converts a day count to a civil date.
  function civilFromDays(z) {
    z += 719468;
    var era = Math.floor((z >= 0 ? z : z - 146096) /
      146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe +
      Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp + (mp < 10 ? 3 : -9);
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }
  // pad: zero-pads a number to two digits.
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = "0" + s;
    return s;
  }
  // parseDate: parses the date.
  function parseDate(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31)
      return null;
    var days = daysFromCivil(y, mo, d);
    var back = civilFromDays(days);
    if (back.y !== y || back.m !== mo || back.d !== d)
      return null;
    return days;
  }
  // formatDate: formats the date.
  function formatDate(days) {
    var c = civilFromDays(days);
    return pad(c.y, 4) + "-" + pad(c.m, 2) + "-" +
      pad(c.d, 2);
  }
  // 1970-01-01 was a Thursday; weekday 0 = Monday.
  function weekdayOf(days) {
    return ((days + 3) % 7 + 7) % 7;
  }

  // createHabitStreak: creates the habit streak model with validated
  // state and intents.
  function createHabitStreak(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      quietStartMinutes: intIn(
        opts.quietStartMinutes, 0, 1439, 1320),
      quietEndMinutes: intIn(opts.quietEndMinutes,
        0, 1439, 420) };
    var habits = [], checkins = [], reminders = [];
    var seq = 0;
    var stats = { habitOps: 0, checkinOps: 0,
      streakOps: 0, reminderOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "habit-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findHabit: finds the habit.
    function findHabit(id) {
      var found = null;
      habits.forEach(function (h) {
        if (h.id === id) found = h;
      });
      return found;
    }
    // cleanWeekdays: returns the clean weekdays.
    function cleanWeekdays(raw) {
      if (!Array.isArray(raw) || !raw.length)
        return [0, 1, 2, 3, 4, 5, 6];
      var seen = Object.create(null), out = [];
      raw.slice(0, 7).forEach(function (d) {
        var day = intIn(d, -1, 6, -1);
        if (day >= 0 && !seen[day]) {
          seen[day] = true;
          out.push(day);
        }
      });
      out.sort(function (a, b) { return a - b; });
      return out.length ? out : [0, 1, 2, 3, 4, 5, 6];
    }
    // cleanHabit: returns the clean habit.
    function cleanHabit(raw) {
      raw = isObj(raw) ? raw : {};
      var name = oneLine(raw.name, 100);
      if (!name) return { error: "bad-habit" };
      var start = raw.startDate || null;
      if (start !== null && parseDate(start) === null)
        return { error: "bad-date" };
      return { habit: {
        name: name,
        kind: KINDS.indexOf(raw.kind) >= 0
          ? raw.kind : "build",
        weekdays: cleanWeekdays(raw.weekdays),
        targetPerDay: intIn(raw.targetPerDay, 1,
          100000, 1),
        unit: oneLine(raw.unit, 30),
        cue: oneLine(raw.cue, 200),
        graceDays: intIn(raw.graceDays, 0, 7, 0),
        startDate: start,
        archived: !!raw.archived,
        colour: oneLine(raw.colour, 30) } };
    }
    // habitOp: returns the habit op.
    function habitOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "create" || action === "update") {
        var cleaned = cleanHabit(raw.habit);
        if (cleaned.error)
          return invalid(cleaned.error, null,
            raw.nowMs);
        var habit;
        if (action === "create") {
          if (habits.length >= MAX_HABITS)
            return invalid("too-many-habits", null,
              raw.nowMs);
          seq++;
          habit = cleaned.habit;
          habit.id = "habit-" + seq;
          habits.push(habit);
        } else {
          habit = findHabit(raw.habitId);
          if (!habit)
            return invalid("unknown-habit", raw.habitId,
              raw.nowMs);
          Object.keys(cleaned.habit).forEach(
            function (k) {
              habit[k] = cleaned.habit[k];
            });
        }
        stats.habitOps++;
        return { ok: true, action: action,
          habit: clone(habit),
          intents: [{ type: "habit-define",
            action: action, habitId: habit.id,
            habits: habits.length, atMs: num(raw.nowMs) }] };
      }
      if (action === "archive") {
        var target = findHabit(raw.habitId);
        if (!target)
          return invalid("unknown-habit", raw.habitId,
            raw.nowMs);
        target.archived = raw.archived !== false;
        stats.habitOps++;
        return { ok: true, action: action,
          habit: clone(target),
          intents: [{ type: "habit-define",
            action: action, habitId: target.id,
            habits: habits.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      var shown = habits.filter(function (h) {
        return raw.includeArchived || !h.archived;
      });
      stats.habitOps++;
      return { ok: true, action: action,
        habits: clone(shown),
        intents: [{ type: "habit-define",
          action: action, habitId: null,
          habits: shown.length,
          atMs: num(raw.nowMs) }] };
    }

    // entryFor: returns the entry for.
    function entryFor(habitId, date) {
      var found = null;
      checkins.forEach(function (c) {
        if (c.habitId === habitId && c.date === date)
          found = c;
      });
      return found;
    }
    // isDone: reports whether the done condition holds.
    function isDone(habit, entry) {
      if (!entry) return false;
      if (entry.state === "done") return true;
      return entry.state === "partial" &&
        entry.amount >= habit.targetPerDay;
    }
    // checkinOp: returns the checkin op.
    function checkinOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "record";
      var habit = findHabit(raw.habitId);
      if (action === "list") {
        var shown = checkins.filter(function (c) {
          return !raw.habitId ||
            c.habitId === raw.habitId;
        }).slice(-128);
        stats.checkinOps++;
        return { ok: true, action: action,
          checkins: clone(shown),
          intents: [{ type: "habit-checkin",
            action: action,
            habitId: raw.habitId || null,
            date: null, state: null,
            checkins: checkins.length,
            atMs: num(raw.nowMs) }] };
      }
      if (!habit)
        return invalid("unknown-habit", raw.habitId,
          raw.nowMs);
      var days = parseDate(raw.date);
      if (days === null)
        return invalid("bad-date", raw.date, raw.nowMs);
      var entry = entryFor(habit.id, raw.date);
      if (action === "undo") {
        if (!entry)
          return invalid("no-checkin", raw.date,
            raw.nowMs);
        checkins = checkins.filter(function (c) {
          return c !== entry;
        });
        stats.checkinOps++;
        return { ok: true, action: action,
          habitId: habit.id, date: raw.date,
          intents: [{ type: "habit-checkin",
            action: action, habitId: habit.id,
            date: raw.date, state: null,
            checkins: checkins.length,
            atMs: num(raw.nowMs) }] };
      }
      if (["record", "skip", "freeze"]
          .indexOf(action) < 0)
        return invalid("bad-action", action, raw.nowMs);
      if (!entry) {
        if (checkins.length >= MAX_CHECKINS)
          return invalid("too-many-checkins", null,
            raw.nowMs);
        entry = { habitId: habit.id, date: raw.date,
          amount: 0, state: "partial", note: "" };
        checkins.push(entry);
      }
      if (action === "record") {
        var amount = intIn(raw.amount, 0, 100000,
          habit.targetPerDay);
        // Same-day records add up; an explicit
        // replace sets the day's total instead.
        entry.amount = raw.replace ? amount
          : clamp(entry.amount + amount, 0, 100000);
        entry.state = entry.amount >=
          habit.targetPerDay ? "done" : "partial";
        if (raw.note !== undefined)
          entry.note = oneLine(raw.note, 500);
      } else {
        entry.state = action === "skip"
          ? "skipped" : "frozen";
        if (raw.note !== undefined)
          entry.note = oneLine(raw.note, 500);
      }
      checkins.sort(function (a, b) {
        return a.date < b.date ? -1 :
          a.date > b.date ? 1 :
          a.habitId < b.habitId ? -1 : 1;
      });
      stats.checkinOps++;
      return { ok: true, action: action,
        checkin: clone(entry),
        done: isDone(habit, entry),
        intents: [{ type: "habit-checkin",
          action: action, habitId: habit.id,
          date: raw.date, state: entry.state,
          checkins: checkins.length,
          atMs: num(raw.nowMs) }] };
    }

    // scheduled: returns the scheduled.
    function scheduled(habit, days) {
      if (habit.weekdays.indexOf(weekdayOf(days)) < 0)
        return false;
      if (habit.startDate &&
          days < parseDate(habit.startDate))
        return false;
      return true;
    }
    // streakFor: returns the streak for.
    function streakFor(habit, asOfDays) {
      // Walk back over scheduled days. Today
      // pending does not break a streak; skipped
      // and frozen days preserve without counting;
      // a missed day consumes grace, then breaks.
      var current = 0, graceUsed = 0, atRisk = false;
      var day = asOfDays;
      var guard = 0;
      while (guard++ < 3660) {
        if (!scheduled(habit, day)) {
          day--;
          if (habit.startDate &&
              day < parseDate(habit.startDate)) break;
          continue;
        }
        var entry = entryFor(habit.id,
          formatDate(day));
        if (isDone(habit, entry)) {
          current++;
        } else if (entry && (entry.state ===
            "skipped" || entry.state === "frozen")) {
          // preserved, not counted
        } else if (day === asOfDays) {
          atRisk = true;
        } else if (graceUsed < habit.graceDays) {
          graceUsed++;
        } else {
          break;
        }
        day--;
        if (habit.startDate &&
            day < parseDate(habit.startDate)) break;
        if (!habit.startDate && current === 0 &&
            !atRisk && graceUsed === 0 &&
            asOfDays - day > 366)
          break;
      }
      // Longest run and completion over the last
      // 28 scheduled days, same rules forward.
      var longest = 0, run = 0, graceRun = 0;
      var from = habit.startDate
        ? parseDate(habit.startDate)
        : asOfDays - 729;
      if (from < asOfDays - 3650)
        from = asOfDays - 3650;
      for (var d = from; d <= asOfDays; d++) {
        if (!scheduled(habit, d)) continue;
        var e = entryFor(habit.id, formatDate(d));
        if (isDone(habit, e)) {
          run++;
          graceRun = 0;
          if (run > longest) longest = run;
        } else if (e && (e.state === "skipped" ||
            e.state === "frozen")) {
          // preserved
        } else if (d === asOfDays) {
          // pending
        } else if (graceRun < habit.graceDays) {
          graceRun++;
        } else {
          run = 0;
          graceRun = 0;
        }
      }
      var windowDone = 0, windowScheduled = 0;
      var back = asOfDays;
      while (windowScheduled < 28 &&
          back > asOfDays - 366) {
        if (scheduled(habit, back) &&
            back !== asOfDays) {
          windowScheduled++;
          if (isDone(habit, entryFor(habit.id,
              formatDate(back))))
            windowDone++;
        }
        back--;
      }
      var milestones = [7, 14, 30, 60, 100, 180, 365];
      var next = null;
      milestones.forEach(function (m) {
        if (next === null && current < m) next = m;
      });
      var todayEntry = entryFor(habit.id,
        formatDate(asOfDays));
      return { habitId: habit.id, name: habit.name,
        currentStreak: current,
        longestStreak: Math.max(longest, current),
        graceUsed: graceUsed, atRisk: atRisk,
        todayState: !scheduled(habit, asOfDays)
          ? "not-scheduled"
          : todayEntry ? todayEntry.state : "pending",
        completionPermille: windowScheduled
          ? Math.round(windowDone * 1000 /
              windowScheduled) : null,
        windowDone: windowDone,
        windowScheduled: windowScheduled,
        nextMilestone: next };
    }
    // streakOp: returns the streak op.
    function streakOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "summary";
      if (action !== "summary")
        return invalid("bad-action", action, raw.nowMs);
      var asOf = parseDate(raw.asOfDate);
      if (asOf === null)
        return invalid("bad-date", raw.asOfDate,
          raw.nowMs);
      var targets = raw.habitId
        ? [findHabit(raw.habitId)]
        : habits.filter(function (h) {
            return !h.archived;
          });
      if (raw.habitId && !targets[0])
        return invalid("unknown-habit", raw.habitId,
          raw.nowMs);
      var summaries = targets.map(function (h) {
        return streakFor(h, asOf);
      });
      stats.streakOps++;
      return { ok: true, action: action,
        asOfDate: raw.asOfDate, summaries: summaries,
        intents: [{ type: "habit-streak",
          action: action,
          habitId: raw.habitId || null,
          habits: summaries.length,
          atRisk: summaries.filter(function (s) {
            return s.atRisk;
          }).length,
          atMs: num(raw.nowMs) }] };
    }

    // inQuiet: returns the in quiet.
    function inQuiet(minutes) {
      var start = settings.quietStartMinutes;
      var end = settings.quietEndMinutes;
      if (start === end) return false;
      if (start < end)
        return minutes >= start && minutes < end;
      return minutes >= start || minutes < end;
    }
    // reminderOp: returns the reminder op.
    function reminderOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "create") {
        var habit = findHabit(raw.habitId);
        if (!habit)
          return invalid("unknown-habit", raw.habitId,
            raw.nowMs);
        if (reminders.length >= MAX_REMINDERS)
          return invalid("too-many-reminders", null,
            raw.nowMs);
        seq++;
        var reminder = { id: "reminder-" + seq,
          habitId: habit.id,
          minutes: intIn(raw.minutes, 0, 1439, 540),
          weekdays: cleanWeekdays(raw.weekdays ||
            habit.weekdays),
          enabled: raw.enabled !== false,
          message: oneLine(raw.message, 200) ||
            habit.name };
        reminders.push(reminder);
        stats.reminderOps++;
        return { ok: true, action: action,
          reminder: clone(reminder),
          intents: [{ type: "habit-reminder",
            action: action, habitId: habit.id,
            reminders: reminders.length, planned: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete" || action === "toggle") {
        var target = null;
        reminders.forEach(function (r) {
          if (r.id === raw.reminderId) target = r;
        });
        if (!target)
          return invalid("unknown-reminder",
            raw.reminderId, raw.nowMs);
        if (action === "delete")
          reminders = reminders.filter(function (r) {
            return r.id !== target.id;
          });
        else target.enabled = raw.enabled !==
          undefined ? !!raw.enabled : !target.enabled;
        stats.reminderOps++;
        return { ok: true, action: action,
          reminderId: target.id,
          intents: [{ type: "habit-reminder",
            action: action, habitId: target.habitId,
            reminders: reminders.length, planned: 0,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "plan") {
        var days = parseDate(raw.date);
        if (days === null)
          return invalid("bad-date", raw.date,
            raw.nowMs);
        var nowMinutes = intIn(raw.nowMinutes, 0,
          1439, 0);
        var plan = [];
        reminders.forEach(function (r) {
          if (!r.enabled) return;
          var habit2 = findHabit(r.habitId);
          if (!habit2 || habit2.archived) return;
          if (r.weekdays.indexOf(weekdayOf(days)) < 0)
            return;
          if (!scheduled(habit2, days)) return;
          var entry = entryFor(habit2.id, raw.date);
          if (isDone(habit2, entry)) return;
          var at = r.minutes, deferred = false;
          if (inQuiet(at)) {
            at = settings.quietEndMinutes;
            deferred = true;
          }
          plan.push({ reminderId: r.id,
            habitId: r.habitId, date: raw.date,
            atMinutes: at, deferredForQuiet: deferred,
            due: at <= nowMinutes,
            message: r.message,
            delivery: "host" });
        });
        plan.sort(function (a, b) {
          return a.atMinutes - b.atMinutes;
        });
        stats.reminderOps++;
        return { ok: true, action: action, plan: plan,
          intents: [{ type: "habit-reminder",
            action: action, habitId: null,
            reminders: reminders.length,
            planned: plan.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.reminderOps++;
      return { ok: true, action: action,
        reminders: clone(reminders),
        settings: clone(settings),
        intents: [{ type: "habit-reminder",
          action: action, habitId: null,
          reminders: reminders.length, planned: 0,
          atMs: num(raw.nowMs) }] };
    }

    // exportHabits: exports the habits.
    function exportHabits(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var text;
      if (format === "summary") {
        var asOf = raw.asOfDate
          ? parseDate(raw.asOfDate) : null;
        text = habits.map(function (h) {
          var line = h.name + " (" + h.kind +
            ", target " + h.targetPerDay +
            (h.unit ? " " + h.unit : "") + ")";
          if (asOf !== null)
            line += " streak " +
              streakFor(h, asOf).currentStreak;
          return line;
        }).join("\n") + (habits.length ? "\n" : "");
      } else if (format === "csv") {
        text = "date,habit,amount,state\n" +
          checkins.map(function (c) {
            var habit = findHabit(c.habitId);
            return [c.date,
              "\"" + (habit ? habit.name : c.habitId)
                .replace(/"/g, "\"\"") + "\"",
              c.amount, c.state].join(",");
          }).join("\n") + (checkins.length ? "\n" : "");
      } else if (format === "json") {
        text = JSON.stringify({ habits: habits,
          checkins: checkins, reminders: reminders },
          null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "habit-export",
          format: format, habits: habits.length,
          checkins: checkins.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    return {
      habitOp: habitOp, checkinOp: checkinOp,
      streakOp: streakOp, reminderOp: reminderOp,
      exportHabits: exportHabits,
      // view: builds the read-only view of the current state.
      // UI: habit streak surface descriptor/view.
      view: function () {
        return { habits: clone(habits),
          checkins: checkins.length,
          reminders: reminders.length,
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: habit streak surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "habit-streak",
          children: [{ kind: "col", children: [
            { kind: "label", label: habits.length +
              " habits, " + checkins.length +
              " check-ins" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, habits: clone(habits),
          checkins: clone(checkins),
          reminders: clone(reminders),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.habits) ||
            snap.habits.length > MAX_HABITS ||
            !Array.isArray(snap.checkins) ||
            snap.checkins.length > MAX_CHECKINS ||
            !Array.isArray(snap.reminders) ||
            snap.reminders.length > MAX_REMINDERS)
          return { ok: false, error: "bad-snapshot" };
        habits = [];
        snap.habits.filter(isObj).forEach(function (raw) {
          var cleaned = cleanHabit(raw);
          if (!cleaned.error && oneLine(raw.id, 64)) {
            cleaned.habit.id = oneLine(raw.id, 64);
            habits.push(cleaned.habit);
          }
        });
        var seen = Object.create(null);
        checkins = snap.checkins.filter(isObj)
          .map(function (c) {
            return { habitId: oneLine(c.habitId, 64),
              date: c.date,
              amount: intIn(c.amount, 0, 100000, 0),
              state: ["done", "partial", "skipped",
                "frozen"].indexOf(c.state) >= 0
                ? c.state : "partial",
              note: oneLine(c.note, 500) };
          }).filter(function (c) {
            var key = c.habitId + "|" + c.date;
            if (!findHabit(c.habitId) ||
                parseDate(c.date) === null || seen[key])
              return false;
            seen[key] = true;
            return true;
          });
        reminders = snap.reminders.filter(isObj)
          .map(function (r) {
            return { id: oneLine(r.id, 64),
              habitId: oneLine(r.habitId, 64),
              minutes: intIn(r.minutes, 0, 1439, 540),
              weekdays: cleanWeekdays(r.weekdays),
              enabled: r.enabled !== false,
              message: oneLine(r.message, 200) };
          }).filter(function (r) {
            return r.id && findHabit(r.habitId);
          });
        if (isObj(snap.settings)) {
          settings.quietStartMinutes = intIn(
            snap.settings.quietStartMinutes, 0, 1439,
            settings.quietStartMinutes);
          settings.quietEndMinutes = intIn(
            snap.settings.quietEndMinutes, 0, 1439,
            settings.quietEndMinutes);
        }
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, habits: habits.length,
          checkins: checkins.length,
          reminders: reminders.length };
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
  return { createHabitStreak: createHabitStreak };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HabitStreak;
if (typeof globalThis !== "undefined")
  globalThis.HabitStreak = HabitStreak;
