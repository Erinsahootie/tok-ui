// Health/activity model (rustos UI R27): pure JS,
// ES5. Daily activity aggregates, workouts, sleep,
// vitals, goals/streaks and a host sync seam. No
// sensor, medical or service claim: the host supplies
// readings (reportDay/reportWorkout/reportSleep/
// reportVital) and answers {type:"health-sync"}
// intents; this model validates ranges, aggregates
// deterministically at a fixed UTC offset (no DST)
// and never diagnoses anything. Caller time,
// validation never throws, caps explicit.
var HealthActivityModel = (function () {
  var MAX_DAYS = 730, MAX_WORKOUTS = 1000;
  var MAX_SLEEPS = 730, MAX_VITALS = 2000;
  var MAX_ID = 64, MAX_NAME = 120;
  var DAY = 86400000;
  var WORKOUTS = ["walk", "run", "bike", "swim",
    "strength", "yoga", "sport", "other"];
  // Plausible-range validation only, not medical advice.
  var VITALS = {
    heartRate: { min: 20, max: 250, unit: "bpm" },
    restingHeartRate: { min: 20, max: 200, unit: "bpm" },
    weightKg: { min: 1, max: 500, unit: "kg" },
    systolic: { min: 40, max: 300, unit: "mmHg" },
    diastolic: { min: 20, max: 200, unit: "mmHg" },
    spo2Pct: { min: 50, max: 100, unit: "%" },
    tempC: { min: 25, max: 45, unit: "C" }
  };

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
  // round: rounds a number to the model precision.
  function round(v, places) {
    var f = Math.pow(10, places || 0);
    return Math.round(v * f) / f;
  }
  // pad: zero-pads a number to two digits.
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  // Day key at a fixed offset, arithmetic only.
  function dayKey(epochMs, offsetMin) {
    var d = new Date(epochMs + offsetMin * 60000);
    return d.getUTCFullYear() + "-" +
      pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
  }
  // keyToMs: returns the key to ms.
  function keyToMs(key, offsetMin) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
    if (!m) return null;
    var ms = Date.UTC(+m[1], +m[2] - 1, +m[3]) -
      offsetMin * 60000;
    // Reject unreal dates (2026-02-31 rolls over).
    return dayKey(ms, offsetMin) === key ? ms : null;
  }
  // shiftKey: returns the shift key.
  function shiftKey(key, days, offsetMin) {
    var ms = keyToMs(key, offsetMin);
    return ms === null ? null :
      dayKey(ms + days * DAY, offsetMin);
  }
  // formatDuration: formats the duration.
  function formatDuration(minutes) {
    var m = Math.max(0, Math.round(num(minutes) || 0));
    if (m < 60) return m + "m";
    return Math.floor(m / 60) + "h " + pad(m % 60) + "m";
  }

  // createHealthActivity: creates the health activity model with
  // validated state and intents.
  function createHealthActivity(opts) {
    opts = opts || {};
    var offsetMin = clamp(Math.round(
      num(opts.tzOffsetMinutes) || 0), -720, 840);
    var imperial = opts.units === "imperial";
    var goals = { steps: 10000, distanceM: 8000,
      activeMinutes: 30, sleepMinutes: 480 };
    var days = {};          // dayKey -> aggregate
    var workouts = {}, workoutOrder = [];
    var sleeps = {}, sleepOrder = [];
    var vitals = [];        // {kind,value,atMs}
    var seq = 0;
    var lastSyncAskMs = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // emptyDay: returns the empty day.
    function emptyDay(key) {
      return { date: key, steps: 0, distanceM: 0,
        activeMinutes: 0, caloriesKcal: 0,
        floors: 0, waterMl: 0, reportedMs: 0 };
    }
    // dayView: returns the day view.
    function dayView(d) {
      var sleepMin = sleepMinutesFor(d.date);
      return { date: d.date, steps: d.steps,
        distanceM: d.distanceM,
        distance: imperial ?
          round(d.distanceM / 1609.344, 2) + " mi" :
          round(d.distanceM / 1000, 2) + " km",
        activeMinutes: d.activeMinutes,
        caloriesKcal: d.caloriesKcal, floors: d.floors,
        waterMl: d.waterMl, sleepMinutes: sleepMin,
        sleep: formatDuration(sleepMin),
        goals: {
          steps: goalView(d.steps, goals.steps),
          distanceM: goalView(d.distanceM,
            goals.distanceM),
          activeMinutes: goalView(d.activeMinutes,
            goals.activeMinutes),
          sleepMinutes: goalView(sleepMin,
            goals.sleepMinutes) },
        reportedMs: d.reportedMs };
    }
    // goalView: returns the goal view.
    function goalView(value, goal) {
      return { value: value, goal: goal,
        pct: goal > 0 ? clamp(Math.round(
          value / goal * 100), 0, 999) : 0,
        met: goal > 0 && value >= goal };
    }
    // sleepMinutesFor: returns the sleep minutes for.
    function sleepMinutesFor(dateKey) {
      var total = 0;
      sleepOrder.forEach(function (id) {
        var s = sleeps[id];
        if (dayKey(s.endMs, offsetMin) === dateKey)
          total += s.minutes;
      });
      return total;
    }
    // workoutView: returns the workout view.
    function workoutView(w) {
      return { id: w.id, kind: w.kind, startMs: w.startMs,
        endMs: w.endMs,
        minutes: Math.round((w.endMs - w.startMs) /
          60000),
        distanceM: w.distanceM, caloriesKcal:
          w.caloriesKcal, avgHeartRate: w.avgHeartRate,
        maxHeartRate: w.maxHeartRate, note: w.note,
        date: dayKey(w.startMs, offsetMin) };
    }
    // sleepView: returns the sleep view.
    function sleepView(s) {
      return { id: s.id, startMs: s.startMs,
        endMs: s.endMs, minutes: s.minutes,
        duration: formatDuration(s.minutes),
        deepMinutes: s.deepMinutes,
        remMinutes: s.remMinutes,
        awakeMinutes: s.awakeMinutes,
        efficiencyPct: s.efficiencyPct,
        date: dayKey(s.endMs, offsetMin) };
    }
    // pruneDays: returns the prune days.
    function pruneDays() {
      var keys = [];
      for (var k in days) keys.push(k);
      keys.sort();
      while (keys.length > MAX_DAYS)
        delete days[keys.shift()];
    }

    var model = {
      // setUnits: sets the units.
      setUnits: function (units) {
        if (units !== "metric" && units !== "imperial")
          return { ok: false, error: "bad-units" };
        imperial = units === "imperial";
        emit("settings", null);
        return { ok: true, units: units };
      },
      // setGoals: sets the goals.
      setGoals: function (patch) {
        patch = patch || {};
        var limits = { steps: 100000, distanceM: 200000,
          activeMinutes: 1440, sleepMinutes: 1440 };
        for (var k in limits) {
          if (patch[k] !== undefined) {
            if (num(patch[k]) === null || patch[k] < 0)
              return { ok: false, error: "bad-goal" };
            goals[k] = clamp(Math.round(patch[k]), 0,
              limits[k]);
          }
        }
        emit("settings", null);
        return { ok: true, goals: model.goals() };
      },
      // goals: returns the goals.
      goals: function () {
        return { steps: goals.steps,
          distanceM: goals.distanceM,
          activeMinutes: goals.activeMinutes,
          sleepMinutes: goals.sleepMinutes };
      },
      // ---- daily aggregates (host seam) ----
      // Totals replace, not add: the host owns counting,
      // re-reporting a day is idempotent.
      reportDay: function (raw, nowMs) {
        raw = raw || {};
        var key = raw.date ||
          (num(raw.atMs) !== null ?
            dayKey(raw.atMs, offsetMin) : null);
        if (!key || keyToMs(key, offsetMin) === null)
          return { ok: false, error: "bad-date" };
        var fields = { steps: 200000,
          distanceM: 500000, activeMinutes: 1440,
          caloriesKcal: 20000, floors: 1000,
          waterMl: 20000 };
        var d = days[key] || emptyDay(key);
        for (var k in fields) {
          if (raw[k] !== undefined) {
            if (num(raw[k]) === null || raw[k] < 0)
              return { ok: false, error: "bad-value" };
            d[k] = clamp(Math.round(raw[k]), 0,
              fields[k]);
          }
        }
        d.reportedMs = Math.round(num(nowMs) ||
          d.reportedMs);
        days[key] = d; pruneDays();
        emit("day", key);
        return { ok: true, day: dayView(d) };
      },
      // addWater: adds the water.
      addWater: function (ml, nowMs) {
        if (num(ml) === null || ml <= 0 || ml > 5000)
          return { ok: false, error: "bad-value" };
        var key = dayKey(Math.round(num(nowMs) || 0),
          offsetMin);
        var d = days[key] || emptyDay(key);
        d.waterMl = clamp(d.waterMl + Math.round(ml), 0,
          20000);
        days[key] = d; emit("day", key);
        return { ok: true, day: dayView(d) };
      },
      // day: returns the day.
      day: function (dateKey) {
        var key = dateKey ||
          dayKey(0, offsetMin);
        if (keyToMs(key, offsetMin) === null) return null;
        return dayView(days[key] || emptyDay(key));
      },
      // today: returns the today.
      today: function (nowMs) {
        return model.day(dayKey(Math.round(num(nowMs) || 0),
          offsetMin));
      },
      // Last n days ending at endKey (or today), oldest
      // first, gaps as zero days.
      history: function (n, endKey, nowMs) {
        var count = clamp(Math.round(num(n) || 7), 1, 366);
        var end = endKey || dayKey(
          Math.round(num(nowMs) || 0), offsetMin);
        if (keyToMs(end, offsetMin) === null)
          return { ok: false, error: "bad-date" };
        var out = [];
        for (var i = count - 1; i >= 0; i--) {
          var key = shiftKey(end, -i, offsetMin);
          out.push(dayView(days[key] || emptyDay(key)));
        }
        return { ok: true, days: out };
      },
      // averages: returns the averages.
      averages: function (n, endKey, nowMs) {
        var h = model.history(n, endKey, nowMs);
        if (!h.ok) return h;
        var totals = { steps: 0, distanceM: 0,
          activeMinutes: 0, caloriesKcal: 0,
          sleepMinutes: 0 };
        h.days.forEach(function (d) {
          totals.steps += d.steps;
          totals.distanceM += d.distanceM;
          totals.activeMinutes += d.activeMinutes;
          totals.caloriesKcal += d.caloriesKcal;
          totals.sleepMinutes += d.sleepMinutes;
        });
        var out = { days: h.days.length };
        for (var k in totals)
          out[k] = Math.round(totals[k] / h.days.length);
        return { ok: true, averages: out };
      },
      // Consecutive goal-met days ending today/yesterday
      // (today not yet met does not break the streak).
      streak: function (metric, nowMs) {
        if (["steps", "distanceM", "activeMinutes",
            "sleepMinutes"].indexOf(metric) < 0)
          return { ok: false, error: "bad-metric" };
        var todayKey = dayKey(Math.round(num(nowMs) || 0),
          offsetMin);
        // met: returns the met.
        function met(key) {
          var d = days[key] || emptyDay(key);
          var value = metric === "sleepMinutes" ?
            sleepMinutesFor(key) : d[metric];
          return goals[metric] > 0 &&
            value >= goals[metric];
        }
        var start = met(todayKey) ? todayKey :
          shiftKey(todayKey, -1, offsetMin);
        var count = 0, key = start;
        while (key && met(key) && count < MAX_DAYS) {
          count++;
          key = shiftKey(key, -1, offsetMin);
        }
        return { ok: true, metric: metric, days: count,
          todayMet: met(todayKey) };
      },
      // ---- workouts ----
      reportWorkout: function (raw) {
        raw = raw || {};
        if (WORKOUTS.indexOf(raw.kind) < 0)
          return { ok: false, error: "bad-kind" };
        if (num(raw.startMs) === null ||
            num(raw.endMs) === null ||
            raw.endMs <= raw.startMs ||
            raw.endMs - raw.startMs > DAY)
          return { ok: false, error: "bad-times" };
        if (workoutOrder.length >= MAX_WORKOUTS)
          return { ok: false, error: "workouts-full" };
        var id = clean(raw.id, MAX_ID) ||
          "workout" + (++seq);
        if (workouts[id])
          return { ok: false, error: "duplicate-id" };
        // opt: returns the opt.
        function opt(v, hi) {
          return num(v) === null ? null :
            clamp(Math.round(v), 0, hi);
        }
        workouts[id] = { id: id, kind: raw.kind,
          startMs: Math.round(raw.startMs),
          endMs: Math.round(raw.endMs),
          distanceM: opt(raw.distanceM, 500000),
          caloriesKcal: opt(raw.caloriesKcal, 20000),
          avgHeartRate: opt(raw.avgHeartRate, 250),
          maxHeartRate: opt(raw.maxHeartRate, 250),
          note: clean(raw.note, MAX_NAME) };
        workoutOrder.push(id); emit("workout", id);
        return { ok: true,
          workout: workoutView(workouts[id]) };
      },
      // removeWorkout: removes the workout.
      removeWorkout: function (id) {
        if (!workouts[id])
          return { ok: false, error: "unknown-id" };
        delete workouts[id];
        workoutOrder.splice(workoutOrder.indexOf(id), 1);
        emit("workout", id);
        return { ok: true };
      },
      // workouts: returns the workouts.
      workouts: function (limit) {
        var n = clamp(Math.round(num(limit) || 50), 1,
          500);
        return workoutOrder.map(function (id) {
          return workouts[id];
        }).sort(function (a, b) {
          return b.startMs - a.startMs;
        }).slice(0, n).map(workoutView);
      },
      // workoutSummary: returns the workout summary.
      workoutSummary: function (daysBack, nowMs) {
        var span = clamp(Math.round(num(daysBack) || 7),
          1, 366) * DAY;
        var now = Math.round(num(nowMs) || 0);
        var out = { count: 0, minutes: 0, distanceM: 0,
          caloriesKcal: 0, byKind: {} };
        workoutOrder.forEach(function (id) {
          var w = workouts[id];
          if (w.startMs < now - span || w.startMs > now)
            return;
          out.count++;
          out.minutes += Math.round(
            (w.endMs - w.startMs) / 60000);
          out.distanceM += w.distanceM || 0;
          out.caloriesKcal += w.caloriesKcal || 0;
          out.byKind[w.kind] =
            (out.byKind[w.kind] || 0) + 1;
        });
        return out;
      },
      // ---- sleep ----
      reportSleep: function (raw) {
        raw = raw || {};
        if (num(raw.startMs) === null ||
            num(raw.endMs) === null ||
            raw.endMs <= raw.startMs ||
            raw.endMs - raw.startMs > DAY)
          return { ok: false, error: "bad-times" };
        if (sleepOrder.length >= MAX_SLEEPS)
          return { ok: false, error: "sleeps-full" };
        var id = clean(raw.id, MAX_ID) ||
          "sleep" + (++seq);
        if (sleeps[id])
          return { ok: false, error: "duplicate-id" };
        var inBed = Math.round(
          (raw.endMs - raw.startMs) / 60000);
        // stage: stages.
        function stage(v) {
          return num(v) === null ? null :
            clamp(Math.round(v), 0, inBed);
        }
        var awake = stage(raw.awakeMinutes) || 0;
        var minutes = num(raw.minutes) === null ?
          inBed - awake :
          clamp(Math.round(raw.minutes), 0, inBed);
        sleeps[id] = { id: id,
          startMs: Math.round(raw.startMs),
          endMs: Math.round(raw.endMs), minutes: minutes,
          deepMinutes: stage(raw.deepMinutes),
          remMinutes: stage(raw.remMinutes),
          awakeMinutes: awake,
          efficiencyPct: inBed > 0 ? Math.round(
            minutes / inBed * 100) : 0 };
        sleepOrder.push(id); emit("sleep", id);
        return { ok: true, sleep: sleepView(sleeps[id]) };
      },
      // sleeps: returns the sleeps.
      sleeps: function (limit) {
        var n = clamp(Math.round(num(limit) || 30), 1,
          366);
        return sleepOrder.map(function (id) {
          return sleeps[id];
        }).sort(function (a, b) {
          return b.endMs - a.endMs;
        }).slice(0, n).map(sleepView);
      },
      // ---- vitals ----
      reportVital: function (kind, value, atMs) {
        var spec = VITALS[kind];
        if (!spec) return { ok: false, error: "bad-kind" };
        if (num(value) === null || value < spec.min ||
            value > spec.max)
          return { ok: false, error: "out-of-range",
            min: spec.min, max: spec.max };
        var entry = { kind: kind, value: round(value, 1),
          unit: spec.unit,
          atMs: Math.round(num(atMs) || 0) };
        vitals.push(entry);
        vitals.sort(function (a, b) {
          return a.atMs - b.atMs; });
        while (vitals.length > MAX_VITALS) vitals.shift();
        emit("vital", kind);
        return { ok: true, vital: entry };
      },
      // latestVital: returns the latest vital.
      latestVital: function (kind) {
        for (var i = vitals.length - 1; i >= 0; i--)
          if (vitals[i].kind === kind) return vitals[i];
        return null;
      },
      // vitalTrend: returns the vital trend.
      vitalTrend: function (kind, daysBack, nowMs) {
        if (!VITALS[kind])
          return { ok: false, error: "bad-kind" };
        var span = clamp(Math.round(num(daysBack) || 7),
          1, 366) * DAY;
        var now = Math.round(num(nowMs) || 0);
        var recent = vitals.filter(function (v) {
          return v.kind === kind && v.atMs > now - span &&
            v.atMs <= now;
        });
        var prior = vitals.filter(function (v) {
          return v.kind === kind &&
            v.atMs > now - 2 * span && v.atMs <= now - span;
        });
        // avg: returns the avg.
        function avg(list) {
          if (!list.length) return null;
          var sum = 0;
          list.forEach(function (v) { sum += v.value; });
          return round(sum / list.length, 1);
        }
        var a = avg(recent), b = avg(prior);
        return { ok: true, kind: kind, unit:
          VITALS[kind].unit, count: recent.length,
          average: a, priorAverage: b,
          delta: a === null || b === null ? null :
            round(a - b, 1),
          latest: model.latestVital(kind) };
      },
      // ---- host sync seam ----
      requestSync: function (nowMs, force) {
        var now = Math.round(num(nowMs) || 0);
        if (!force && lastSyncAskMs !== null &&
            now - lastSyncAskMs < 900000)
          return { ok: true, throttled: true,
            intent: null };
        lastSyncAskMs = now;
        return { ok: true, throttled: false,
          intent: { type: "health-sync", atMs: now,
            sinceMs: now - 7 * DAY } };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var dayList = [];
        for (var k in days) dayList.push(days[k]);
        dayList.sort(function (a, b) {
          return a.date < b.date ? -1 : 1; });
        return { seq: seq, tzOffsetMinutes: offsetMin,
          units: imperial ? "imperial" : "metric",
          goals: model.goals(),
          days: dayList.map(function (d) {
            return { date: d.date, steps: d.steps,
              distanceM: d.distanceM,
              activeMinutes: d.activeMinutes,
              caloriesKcal: d.caloriesKcal,
              floors: d.floors, waterMl: d.waterMl,
              reportedMs: d.reportedMs }; }),
          workouts: workoutOrder.map(function (id) {
            var w = workouts[id];
            return { id: w.id, kind: w.kind,
              startMs: w.startMs, endMs: w.endMs,
              distanceM: w.distanceM,
              caloriesKcal: w.caloriesKcal,
              avgHeartRate: w.avgHeartRate,
              maxHeartRate: w.maxHeartRate,
              note: w.note }; }),
          sleeps: sleepOrder.map(function (id) {
            var s = sleeps[id];
            return { id: s.id, startMs: s.startMs,
              endMs: s.endMs, minutes: s.minutes,
              deepMinutes: s.deepMinutes,
              remMinutes: s.remMinutes,
              awakeMinutes: s.awakeMinutes }; }),
          vitals: vitals.slice(0) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        days = {}; workouts = {}; workoutOrder = [];
        sleeps = {}; sleepOrder = []; vitals = [];
        seq = Math.round(num(snap.seq) || 0);
        if (num(snap.tzOffsetMinutes) !== null)
          offsetMin = clamp(Math.round(
            snap.tzOffsetMinutes), -720, 840);
        if (snap.units) model.setUnits(snap.units);
        if (snap.goals) model.setGoals(snap.goals);
        var dl = snap.days || [];
        for (i = 0; i < dl.length; i++) {
          var dr = model.reportDay(dl[i],
            dl[i] && dl[i].reportedMs);
          if (!dr.ok)
            errors.push(dr.error + ":day:" + i);
        }
        var wl = snap.workouts || [];
        for (i = 0; i < wl.length; i++) {
          var wr = model.reportWorkout(wl[i]);
          if (!wr.ok)
            errors.push(wr.error + ":workout:" + i);
        }
        var sl = snap.sleeps || [];
        for (i = 0; i < sl.length; i++) {
          var sr = model.reportSleep(sl[i]);
          if (!sr.ok)
            errors.push(sr.error + ":sleep:" + i);
        }
        var vl = snap.vitals || [];
        for (i = 0; i < vl.length; i++) {
          var vr = model.reportVital(vl[i] && vl[i].kind,
            vl[i] && vl[i].value, vl[i] && vl[i].atMs);
          if (!vr.ok)
            errors.push(vr.error + ":vital:" + i);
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

  return { createHealthActivity: createHealthActivity,
    dayKey: dayKey, formatDuration: formatDuration,
    WORKOUT_KINDS: WORKOUTS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HealthActivityModel;
if (typeof globalThis !== "undefined")
  globalThis.HealthActivityModel = HealthActivityModel;
