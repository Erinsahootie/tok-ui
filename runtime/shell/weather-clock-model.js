// Weather + world clock model (rustos UI R23): pure
// JS, ES5. Locations with fixed UTC offsets, host-
// supplied forecasts (current/hourly/daily), unit
// conversion, staleness + refresh intents, world-clock
// readings, alarms and a countdown timer. Host data
// seam only: no fetch, geolocation, DST or weather
// claim — the host supplies readings and applies
// {type:"weather-refresh"} / {type:"alarm"} /
// {type:"timer-done"} intents. Caller time,
// validation never throws, caps explicit.
var WeatherClockModel = (function () {
  var MAX_LOCATIONS = 32, MAX_HOURLY = 48;
  var MAX_DAILY = 14, MAX_ALARMS = 32;
  var MAX_ID = 64, MAX_NAME = 80;
  var STALE_MS = 3 * 3600000;
  var REFRESH_THROTTLE_MS = 15 * 60000;
  var CONDITIONS = {
    clear: "Clear", partly: "Partly cloudy",
    cloudy: "Cloudy", overcast: "Overcast",
    fog: "Fog", drizzle: "Drizzle", rain: "Rain",
    heavy_rain: "Heavy rain", snow: "Snow",
    sleet: "Sleet", thunder: "Thunderstorms",
    wind: "Windy", unknown: "Unknown" };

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
  // pad2: zero-pads a number to two digits.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // Local wall-clock parts for epoch+fixed offset.
  function parts(epochMs, offsetMin) {
    var d = new Date(epochMs + offsetMin * 60000);
    return { year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1, day: d.getUTCDate(),
      hour: d.getUTCHours(), minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(), weekday: d.getUTCDay() };
  }
  // dateKey: returns the date key.
  function dateKey(p) {
    return p.year + "-" + pad2(p.month) + "-" + pad2(p.day);
  }
  // formatTime: formats the time.
  function formatTime(epochMs, offsetMin, hour12) {
    var p = parts(epochMs, offsetMin);
    if (!hour12)
      return pad2(p.hour) + ":" + pad2(p.minute);
    var h = p.hour % 12; if (h === 0) h = 12;
    return h + ":" + pad2(p.minute) +
      (p.hour < 12 ? " AM" : " PM");
  }
  // cToF: returns the c to f.
  function cToF(c) { return c * 9 / 5 + 32; }
  // fToC: returns the f to c.
  function fToC(f) { return (f - 32) * 5 / 9; }
  // conditionLabel: labels the condition.
  function conditionLabel(cond) {
    return CONDITIONS[cond] || CONDITIONS.unknown;
  }
  // validCond: reports whether it is valid the cond.
  function validCond(cond) {
    return CONDITIONS[cond] ? cond : "unknown";
  }

  // createWeatherClock: creates the weather clock model with validated
  // state and intents.
  function createWeatherClock(opts) {
    opts = opts || {};
    var units = opts.units === "imperial" ?
      "imperial" : "metric";
    var hour12 = !!opts.hour12;
    var locations = {}, locOrder = [];
    var homeId = null;
    var alarms = {}, alarmOrder = [];
    var timer = null;   // {endsMs, label, fired}
    var seq = 0;
    var lastRefreshAskMs = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // validateLocation: validates the location.
    function validateLocation(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var name = clean(raw.name, MAX_NAME);
      if (!id) return { error: "bad-id" };
      if (!name) return { error: "bad-name" };
      var off = num(raw.tzOffsetMinutes);
      if (off === null) return { error: "bad-offset" };
      var lat = num(raw.lat), lon = num(raw.lon);
      if ((lat === null) !== (lon === null) ||
          (lat !== null && (lat < -90 || lat > 90 ||
            lon < -180 || lon > 180)))
        return { error: "bad-coords" };
      var sunrise = num(raw.sunriseMin);
      var sunset = num(raw.sunsetMin);
      return { loc: { id: id, name: name,
        tzOffsetMinutes: clamp(Math.round(off), -720, 840),
        lat: lat, lon: lon,
        sunriseMin: sunrise === null ? null :
          clamp(Math.round(sunrise), 0, 1439),
        sunsetMin: sunset === null ? null :
          clamp(Math.round(sunset), 0, 1439),
        forecast: null } };
    }
    // tempOut: returns the temp out.
    function tempOut(c) {
      if (c === null) return null;
      return Math.round(units === "imperial" ? cToF(c) : c);
    }
    // windOut: returns the wind out.
    function windOut(kph) {
      if (kph === null) return null;
      return Math.round(units === "imperial" ?
        kph * 0.621371 : kph);
    }
    // readingView: returns the reading view.
    function readingView(r) {
      if (!r) return null;
      return { atMs: r.atMs, temp: tempOut(r.tempC),
        tempC: r.tempC, cond: r.cond,
        label: conditionLabel(r.cond),
        precipPct: r.precipPct };
    }
    // locationView: returns the location view.
    function locationView(loc, nowMs) {
      var f = loc.forecast;
      var now = num(nowMs);
      var age = f && now !== null ? now - f.updatedMs : null;
      return { id: loc.id, name: loc.name,
        tzOffsetMinutes: loc.tzOffsetMinutes,
        lat: loc.lat, lon: loc.lon, isHome: loc.id === homeId,
        hasForecast: !!f,
        updatedMs: f ? f.updatedMs : null,
        ageMs: age,
        stale: !f || (age !== null && age > STALE_MS),
        current: f ? { temp: tempOut(f.current.tempC),
          tempC: f.current.tempC,
          feels: tempOut(f.current.feelsC),
          cond: f.current.cond,
          label: conditionLabel(f.current.cond),
          humidityPct: f.current.humidityPct,
          wind: windOut(f.current.windKph),
          windUnit: units === "imperial" ? "mph" : "km/h",
          tempUnit: units === "imperial" ? "F" : "C" } :
          null,
        hourly: f ? f.hourly.map(readingView) : [],
        daily: f ? f.daily.map(function (d) {
          return { atMs: d.atMs, hi: tempOut(d.hiC),
            lo: tempOut(d.loC), hiC: d.hiC, loC: d.loC,
            cond: d.cond, label: conditionLabel(d.cond),
            precipPct: d.precipPct }; }) : [] };
    }
    // validateReading: validates the reading.
    function validateReading(raw, isDaily) {
      if (!raw || typeof raw !== "object") return null;
      var at = num(raw.atMs);
      if (at === null) return null;
      var precip = num(raw.precipPct);
      var base = { atMs: Math.round(at),
        cond: validCond(raw.cond),
        precipPct: precip === null ? null :
          clamp(Math.round(precip), 0, 100) };
      if (isDaily) {
        var hi = num(raw.hiC), lo = num(raw.loC);
        if (hi === null || lo === null) return null;
        base.hiC = Math.max(hi, lo);
        base.loC = Math.min(hi, lo);
      } else {
        var t = num(raw.tempC);
        if (t === null) return null;
        base.tempC = clamp(t, -90, 60);
      }
      return base;
    }
    // dedupeSort: deduplicates the sort.
    function dedupeSort(list, cap) {
      var seen = {}, out = [], i;
      list.sort(function (a, b) { return a.atMs - b.atMs; });
      for (i = 0; i < list.length && out.length < cap; i++)
        if (!seen[list[i].atMs]) {
          seen[list[i].atMs] = 1; out.push(list[i]);
        }
      return out;
    }

    var model = {
      // setUnits: sets the units.
      setUnits: function (u) {
        if (u !== "metric" && u !== "imperial")
          return { ok: false, error: "bad-units" };
        units = u; emit("units", null);
        return { ok: true, units: units };
      },
      // units: returns the units.
      units: function () { return units; },
      // setHour12: sets the hour12.
      setHour12: function (on) {
        hour12 = !!on; emit("clock", null);
        return { ok: true, hour12: hour12 };
      },
      // addLocation: adds the location.
      addLocation: function (raw) {
        var v = validateLocation(raw);
        if (v.error) return { ok: false, error: v.error };
        if (locations[v.loc.id])
          return { ok: false, error: "duplicate-id" };
        if (locOrder.length >= MAX_LOCATIONS)
          return { ok: false, error: "locations-full" };
        locations[v.loc.id] = v.loc;
        locOrder.push(v.loc.id);
        if (!homeId || (raw && raw.isHome))
          homeId = v.loc.id;
        emit("location", v.loc.id);
        return { ok: true,
          location: locationView(v.loc, null) };
      },
      // removeLocation: removes the location.
      removeLocation: function (id) {
        if (!locations[id])
          return { ok: false, error: "unknown-id" };
        delete locations[id];
        locOrder.splice(locOrder.indexOf(id), 1);
        if (homeId === id)
          homeId = locOrder.length ? locOrder[0] : null;
        emit("location", id);
        return { ok: true, homeId: homeId };
      },
      // setHome: sets the home.
      setHome: function (id) {
        if (!locations[id])
          return { ok: false, error: "unknown-id" };
        homeId = id; emit("location", id);
        return { ok: true, homeId: homeId };
      },
      // homeId: returns the home id.
      homeId: function () { return homeId; },
      // moveLocation: moves the location.
      moveLocation: function (id, toIndex) {
        var at = locOrder.indexOf(id);
        if (at < 0) return { ok: false, error: "unknown-id" };
        locOrder.splice(at, 1);
        var to = clamp(Math.round(num(toIndex) || 0), 0,
          locOrder.length);
        locOrder.splice(to, 0, id);
        emit("location", id);
        return { ok: true, order: locOrder.slice(0) };
      },
      // Host hands in a forecast; model validates,
      // sorts, dedupes and caps. Nothing is fetched.
      setForecast: function (id, raw, nowMs) {
        var loc = locations[id];
        if (!loc) return { ok: false, error: "unknown-id" };
        if (!raw || typeof raw !== "object" ||
            !raw.current ||
            num(raw.current.tempC) === null)
          return { ok: false, error: "bad-forecast" };
        var updated = num(raw.updatedMs);
        var humidity = num(raw.current.humidityPct);
        var wind = num(raw.current.windKph);
        var feels = num(raw.current.feelsC);
        var hourly = [], daily = [], dropped = 0, i, r;
        var hl = raw.hourly instanceof Array ? raw.hourly : [];
        for (i = 0; i < hl.length; i++) {
          r = validateReading(hl[i], false);
          if (r) hourly.push(r); else dropped++;
        }
        var dl = raw.daily instanceof Array ? raw.daily : [];
        for (i = 0; i < dl.length; i++) {
          r = validateReading(dl[i], true);
          if (r) daily.push(r); else dropped++;
        }
        loc.forecast = {
          updatedMs: updated === null ?
            Math.round(num(nowMs) || 0) : Math.round(updated),
          current: {
            tempC: clamp(raw.current.tempC, -90, 60),
            feelsC: feels === null ? null :
              clamp(feels, -90, 60),
            cond: validCond(raw.current.cond),
            humidityPct: humidity === null ? null :
              clamp(Math.round(humidity), 0, 100),
            windKph: wind === null ? null :
              clamp(wind, 0, 400) },
          hourly: dedupeSort(hourly, MAX_HOURLY),
          daily: dedupeSort(daily, MAX_DAILY) };
        emit("forecast", id);
        return { ok: true, dropped: dropped,
          location: locationView(loc, nowMs) };
      },
      // location: returns the location.
      location: function (id, nowMs) {
        return locations[id] ?
          locationView(locations[id], nowMs) : null;
      },
      // locations: returns the locations.
      locations: function (nowMs) {
        return locOrder.map(function (id) {
          return locationView(locations[id], nowMs); });
      },
      // Next hours from now (host data may start earlier).
      upcomingHours: function (id, nowMs, count) {
        var loc = locations[id];
        if (!loc || !loc.forecast) return [];
        var now = num(nowMs) || 0;
        var n = clamp(Math.round(num(count) || 12), 1, 48);
        return loc.forecast.hourly.filter(function (r) {
          return r.atMs >= now - 3600000; })
          .slice(0, n).map(readingView);
      },
      // staleLocations: returns the stale locations.
      staleLocations: function (nowMs) {
        var now = num(nowMs) || 0;
        return locOrder.filter(function (id) {
          var f = locations[id].forecast;
          return !f || now - f.updatedMs > STALE_MS; });
      },
      // Refresh intent, throttled so a paint loop cannot
      // spam the host's fetcher.
      requestRefresh: function (nowMs, force) {
        var now = Math.round(num(nowMs) || 0);
        var stale = model.staleLocations(now);
        if (!stale.length)
          return { ok: true, intent: null, stale: [] };
        if (!force && lastRefreshAskMs !== null &&
            now - lastRefreshAskMs < REFRESH_THROTTLE_MS)
          return { ok: true, intent: null, stale: stale,
            throttled: true };
        lastRefreshAskMs = now;
        return { ok: true, stale: stale,
          intent: { type: "weather-refresh",
            locationIds: stale, atMs: now } };
      },
      // ---- world clock ----
      timeAt: function (id, epochMs) {
        var loc = locations[id];
        if (!loc) return null;
        var epoch = num(epochMs) || 0;
        var p = parts(epoch, loc.tzOffsetMinutes);
        var home = homeId && locations[homeId] ?
          parts(epoch, locations[homeId].tzOffsetMinutes) :
          p;
        // Whole-day difference of the local dates.
        var dayMs = 86400000;
        var mine = Date.UTC(p.year, p.month - 1, p.day);
        var theirs = Date.UTC(home.year, home.month - 1,
          home.day);
        var mins = p.hour * 60 + p.minute;
        var daylight, approx = false;
        if (loc.sunriseMin !== null &&
            loc.sunsetMin !== null)
          daylight = mins >= loc.sunriseMin &&
            mins < loc.sunsetMin;
        else { daylight = p.hour >= 6 && p.hour < 18;
          approx = true; }
        return { id: id, name: loc.name,
          time: formatTime(epoch, loc.tzOffsetMinutes,
            hour12),
          date: dateKey(p), weekday: p.weekday,
          hour: p.hour, minute: p.minute,
          dayOffset: Math.round((mine - theirs) / dayMs),
          isDay: daylight, dayApprox: approx,
          offsetMinutes: loc.tzOffsetMinutes };
      },
      // worldClock: returns the world clock.
      worldClock: function (epochMs) {
        return locOrder.map(function (id) {
          return model.timeAt(id, epochMs); });
      },
      // ---- alarms (home offset) ----
      addAlarm: function (raw) {
        if (!raw || typeof raw !== "object")
          return { ok: false, error: "not-an-object" };
        var id = clean(raw.id, MAX_ID) || "a" + (++seq);
        var hour = num(raw.hour), minute = num(raw.minute);
        if (hour === null || minute === null ||
            hour < 0 || hour > 23 || minute < 0 ||
            minute > 59)
          return { ok: false, error: "bad-time" };
        if (alarms[id])
          return { ok: false, error: "duplicate-id" };
        if (alarmOrder.length >= MAX_ALARMS)
          return { ok: false, error: "alarms-full" };
        var days = [];
        if (raw.days instanceof Array) {
          var i;
          for (i = 0; i < raw.days.length; i++) {
            var d = Math.round(num(raw.days[i]));
            if (d >= 0 && d <= 6 && days.indexOf(d) < 0)
              days.push(d);
          }
          days.sort();
        }
        alarms[id] = { id: id,
          label: clean(raw.label, MAX_NAME) || "Alarm",
          hour: Math.round(hour),
          minute: Math.round(minute), days: days,
          enabled: raw.enabled !== false,
          lastFiredKey: null, snoozedUntilMs: null };
        alarmOrder.push(id); emit("alarm", id);
        return { ok: true, alarm: alarmView(alarms[id]) };
      },
      // setAlarmEnabled: sets the alarm enabled.
      setAlarmEnabled: function (id, on) {
        if (!alarms[id])
          return { ok: false, error: "unknown-id" };
        alarms[id].enabled = !!on;
        if (!on) alarms[id].snoozedUntilMs = null;
        emit("alarm", id);
        return { ok: true, alarm: alarmView(alarms[id]) };
      },
      // deleteAlarm: deletes the alarm.
      deleteAlarm: function (id) {
        if (!alarms[id])
          return { ok: false, error: "unknown-id" };
        delete alarms[id];
        alarmOrder.splice(alarmOrder.indexOf(id), 1);
        emit("alarm", id);
        return { ok: true };
      },
      // alarms: returns the alarms.
      alarms: function () {
        return alarmOrder.map(function (id) {
          return alarmView(alarms[id]); });
      },
      // Next firing epoch for one alarm at/after nowMs,
      // in the home offset. Empty days = every day.
      nextAlarmMs: function (id, nowMs) {
        var a = alarms[id];
        if (!a || !a.enabled) return null;
        var now = num(nowMs) || 0;
        if (a.snoozedUntilMs !== null &&
            a.snoozedUntilMs >= now)
          return a.snoozedUntilMs;
        var off = homeId && locations[homeId] ?
          locations[homeId].tzOffsetMinutes : 0;
        var p = parts(now, off);
        var i;
        for (i = 0; i < 8; i++) {
          var candLocal = Date.UTC(p.year, p.month - 1,
            p.day + i, a.hour, a.minute);
          var cand = candLocal - off * 60000;
          var wd = new Date(candLocal).getUTCDay();
          if (a.days.length && a.days.indexOf(wd) < 0)
            continue;
          if (cand >= now) return cand;
        }
        return null;
      },
      // nextAlarm: returns the next alarm.
      nextAlarm: function (nowMs) {
        var best = null, i;
        for (i = 0; i < alarmOrder.length; i++) {
          var at = model.nextAlarmMs(alarmOrder[i], nowMs);
          if (at !== null && (!best || at < best.atMs))
            best = { id: alarmOrder[i], atMs: at,
              label: alarms[alarmOrder[i]].label };
        }
        return best;
      },
      // snoozeAlarm: snoozes the alarm.
      snoozeAlarm: function (id, minutes, nowMs) {
        if (!alarms[id])
          return { ok: false, error: "unknown-id" };
        var mins = clamp(Math.round(num(minutes) || 9),
          1, 120);
        alarms[id].snoozedUntilMs =
          Math.round(num(nowMs) || 0) + mins * 60000;
        emit("alarm", id);
        return { ok: true,
          snoozedUntilMs: alarms[id].snoozedUntilMs };
      },
      // ---- countdown timer ----
      startTimer: function (durationMs, label, nowMs) {
        var dur = num(durationMs);
        if (dur === null || dur <= 0)
          return { ok: false, error: "bad-duration" };
        timer = { endsMs: Math.round(num(nowMs) || 0) +
            clamp(Math.round(dur), 1000, 7 * 86400000),
          label: clean(label, MAX_NAME) || "Timer",
          fired: false };
        emit("timer", null);
        return { ok: true, timer: model.timerState(nowMs) };
      },
      // cancelTimer: cancels the timer.
      cancelTimer: function () {
        timer = null; emit("timer", null);
        return { ok: true };
      },
      // timerState: returns the timer state.
      timerState: function (nowMs) {
        if (!timer) return null;
        var now = num(nowMs) || 0;
        return { label: timer.label, endsMs: timer.endsMs,
          remainingMs: Math.max(0, timer.endsMs - now),
          done: now >= timer.endsMs };
      },
      // One tick door: alarms fire once per occurrence,
      // timer fires once. Late (slept through) still
      // fires, marked lateMs.
      tick: function (nowMs) {
        var now = num(nowMs);
        if (now === null)
          return { ok: false, error: "bad-time",
            intents: [] };
        var intents = [], i;
        var off = homeId && locations[homeId] ?
          locations[homeId].tzOffsetMinutes : 0;
        var p = parts(now, off);
        for (i = 0; i < alarmOrder.length; i++) {
          var a = alarms[alarmOrder[i]];
          if (!a.enabled) continue;
          if (a.snoozedUntilMs !== null) {
            if (now >= a.snoozedUntilMs) {
              intents.push({ type: "alarm", id: a.id,
                label: a.label, snoozed: true,
                lateMs: now - a.snoozedUntilMs });
              a.snoozedUntilMs = null;
            }
            continue;
          }
          if (a.days.length &&
              a.days.indexOf(p.weekday) < 0) continue;
          var fireLocal = Date.UTC(p.year, p.month - 1,
            p.day, a.hour, a.minute);
          var fire = fireLocal - off * 60000;
          var key = dateKey(p) + " " + a.hour + ":" +
            a.minute;
          if (now >= fire && a.lastFiredKey !== key) {
            a.lastFiredKey = key;
            intents.push({ type: "alarm", id: a.id,
              label: a.label, snoozed: false,
              lateMs: now - fire });
          }
        }
        if (timer && !timer.fired && now >= timer.endsMs) {
          timer.fired = true;
          intents.push({ type: "timer-done",
            label: timer.label,
            lateMs: now - timer.endsMs });
        }
        if (intents.length) emit("tick", null);
        return { ok: true, intents: intents };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { units: units, hour12: hour12, seq: seq,
          homeId: homeId,
          locations: locOrder.map(function (id) {
            var l = locations[id];
            return { id: l.id, name: l.name,
              tzOffsetMinutes: l.tzOffsetMinutes,
              lat: l.lat, lon: l.lon,
              sunriseMin: l.sunriseMin,
              sunsetMin: l.sunsetMin,
              forecast: l.forecast }; }),
          alarms: alarmOrder.map(function (id) {
            var a = alarms[id];
            return { id: a.id, label: a.label,
              hour: a.hour, minute: a.minute,
              days: a.days.slice(0), enabled: a.enabled,
              lastFiredKey: a.lastFiredKey }; }) };
        // Timer + snoozes do not restore: a restart must
        // not fire stale alarms/timers unasked.
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        locations = {}; locOrder = []; alarms = {};
        alarmOrder = []; homeId = null; timer = null;
        lastRefreshAskMs = null;
        units = snap.units === "imperial" ?
          "imperial" : "metric";
        hour12 = !!snap.hour12;
        seq = Math.round(num(snap.seq) || 0);
        var ll = snap.locations || [];
        for (i = 0; i < ll.length; i++) {
          var raw = ll[i] || {};
          var r = model.addLocation(raw);
          if (!r.ok) {
            errors.push(r.error + ":location:" + i);
            continue;
          }
          if (raw.forecast) {
            var fr = model.setForecast(raw.id,
              raw.forecast, nowMs);
            if (!fr.ok)
              errors.push(fr.error + ":forecast:" + i);
          }
        }
        if (snap.homeId && locations[snap.homeId])
          homeId = snap.homeId;
        var al = snap.alarms || [];
        for (i = 0; i < al.length; i++) {
          var ar = model.addAlarm(al[i]);
          if (!ar.ok) {
            errors.push(ar.error + ":alarm:" + i); continue;
          }
          if (al[i] && typeof al[i].lastFiredKey ===
              "string")
            alarms[ar.alarm.id].lastFiredKey =
              al[i].lastFiredKey;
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
    // alarmView: returns the alarm view.
    function alarmView(a) {
      return { id: a.id, label: a.label, hour: a.hour,
        minute: a.minute, days: a.days.slice(0),
        enabled: a.enabled,
        time: pad2(a.hour) + ":" + pad2(a.minute),
        snoozedUntilMs: a.snoozedUntilMs };
    }
    return model;
  }

  return { createWeatherClock: createWeatherClock,
    cToF: cToF, fToC: fToC, formatTime: formatTime,
    conditionLabel: conditionLabel,
    MAX_LOCATIONS: MAX_LOCATIONS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WeatherClockModel;
if (typeof globalThis !== "undefined")
  globalThis.WeatherClockModel = WeatherClockModel;
