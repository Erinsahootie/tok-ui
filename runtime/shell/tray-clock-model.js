// Tray/status + clock/calendar popover model (rustos
// UI R10): pure JS, ES5. The top/right status area and
// the clock popover, as decisions only: the host feeds
// battery/network/volume readings and epoch time in,
// paints view() out, and performs any change itself.
//
// Rules:
//   - Status items: setItem({id, kind, label, priority,
//     state, badge}) upserts; kinds battery|network|
//     volume|custom. Cap 12 stored; view shows the top
//     maxVisible (default 6) by priority (higher first,
//     insertion order breaks ties) and counts the rest
//     as overflow -- nothing silently vanishes.
//     setBattery/setNetwork/setVolume maintain their
//     built-in items (priorities 30/20/10) so the tray
//     and the readings can never disagree.
//   - Battery: percent validated 0..100 (clamped,
//     rounded; non-numeric refused), charging/present
//     booleans. Derived state: absent|critical (<=10,
//     not charging)|low (<=20)|charging|full (>=99)|
//     discharging; level bucket 0..4 for the glyph.
//   - Network: state offline|connecting|limited|online
//     (anything else refused), ssid cleaned/capped 32
//     and cleared while offline, signal 0..100 clamped
//     with bucket 0..4 (0 while offline).
//   - Volume: percent 0..100 clamped, muted flag;
//     derived muted|low (<34)|medium (<67)|high.
//     stepVolume(delta) clamps and unmutes on a raise.
//     Returns a {type:"set-volume"} intent -- the model
//     never touches a mixer.
//   - Clock: formatClock(epochMs, tzOffsetMin) is pure
//     arithmetic on caller-passed time (no clock read,
//     no host timezone): 24h default, hour12 and
//     seconds optional. dateLabel gives "Tue 2026-12-22"
//     style text from the same inputs.
//   - Calendar: monthGrid(year, month, opts) returns a
//     fixed 6x7 grid honouring weekStart (0=Sunday..
//     6=Saturday), leap years exact, cells flagged
//     inMonth/isToday (today passed in, never read).
//     The popover holds a shown month + selected day;
//     nextMonth/prevMonth wrap years; selectDay only
//     accepts real dates.
//   - Popover: one open at a time ("calendar" or a
//     status item id); toggle/open/close, Escape and
//     outside-click close, opening an unknown id is
//     refused. Removing the open item closes it.
//   - Validation never throws; snapshot()/restore()
//     cover display prefs only (weekStart, hour12,
//     seconds) -- readings are host truth, not saved.
var TrayClockModel = (function () {
  var MAX_ITEMS = 12;
  var KINDS = { battery: 1, network: 1, volume: 1,
    custom: 1 };
  var NET_STATES = { offline: 1, connecting: 1,
    limited: 1, online: 1 };
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri",
    "Sat"];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May",
    "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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
    return v.replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, cap);
  }
  // cleanId: returns the clean id.
  function cleanId(v) {
    var s = clean(v, 64).trim();
    return s ? s : null;
  }
  // pad2: zero-pads a number to two digits.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // daysInMonth: returns the days in month.
  function daysInMonth(y, m) { // m 1..12
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }
  // validDate: reports whether it is valid the date.
  function validDate(y, m, d) {
    return y >= 1970 && y <= 2100 && m >= 1 && m <= 12 &&
      d >= 1 && d <= daysInMonth(y, m);
  }
  // Epoch ms + fixed offset -> civil parts, no host TZ.
  function parts(epochMs, tzOffsetMin) {
    var t = num(epochMs, 0) +
      clamp(num(tzOffsetMin, 0), -840, 840) * 60000;
    var d = new Date(t);
    return { year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1, day: d.getUTCDate(),
      weekday: d.getUTCDay(), hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds() };
  }

  // createTrayClock: creates the tray clock model with validated state
  // and intents.
  function createTrayClock(opts) {
    opts = opts || {};
    var maxVisible = clamp(Math.floor(
      num(opts.maxVisible, 6)) || 6, 1, MAX_ITEMS);
    var weekStart = clamp(Math.floor(
      num(opts.weekStart, 0)) || 0, 0, 6);
    var hour12 = !!opts.hour12;
    var showSeconds = !!opts.seconds;
    var items = {};   // id -> item
    var order = [];   // insertion order of ids
    var battery = { present: false, percent: null,
      charging: false, state: "absent", level: 0 };
    var network = { state: "offline", ssid: "",
      signal: 0, level: 0 };
    var volume = { percent: 50, muted: false,
      state: "medium" };
    var popover = null; // "calendar" | item id | null
    var cal = null;     // {year, month, selected}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, extra) {
      var ev = { type: type };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // sortedItems: returns the sorted items.
    function sortedItems() {
      return order.map(function (id) { return items[id]; })
        .sort(function (a, b) {
          return b.priority - a.priority ||
            a.seq - b.seq;
        });
    }
    var seq = 0;
    // upsert: inserts or updates an entry after validation.
    function upsert(item) {
      var existing = items[item.id];
      if (existing) {
        item.seq = existing.seq;
      } else {
        if (order.length >= MAX_ITEMS)
          return { ok: false, reason: "tray-full" };
        item.seq = seq++;
        order.push(item.id);
      }
      items[item.id] = item;
      return { ok: true, id: item.id };
    }
    // pubItem: returns the pub item.
    function pubItem(it) {
      return { id: it.id, kind: it.kind, label: it.label,
        state: it.state, priority: it.priority,
        badge: it.badge };
    }

    var model = {
      // ---- status items
      setItem: function (input) {
        input = input || {};
        var id = cleanId(input.id);
        if (!id) return { ok: false, reason: "bad-id" };
        var kind = KINDS[input.kind] ? input.kind
          : "custom";
        var r = upsert({ id: id, kind: kind,
          label: clean(input.label, 48) || id,
          state: clean(input.state, 32),
          priority: clamp(Math.floor(
            num(input.priority, 0)), -100, 100),
          badge: clean(input.badge, 8) });
        if (r.ok) emit("tray-item", { id: id });
        return r;
      },
      // removeItem: removes the item.
      removeItem: function (id) {
        id = cleanId(id);
        if (!id || !items[id]) return false;
        delete items[id];
        order.splice(order.indexOf(id), 1);
        if (popover === id) popover = null;
        emit("tray-remove", { id: id });
        return true;
      },

      // ---- readings (host truth in, derived state out)
      setBattery: function (input) {
        input = input || {};
        if (input.present === false) {
          battery = { present: false, percent: null,
            charging: false, state: "absent", level: 0 };
          model.removeItem("battery");
          return { ok: true, battery: model.battery() };
        }
        var pct = Number(input.percent);
        if (!isFinite(pct))
          return { ok: false, reason: "bad-percent" };
        pct = clamp(Math.round(pct), 0, 100);
        var charging = !!input.charging;
        var state = pct >= 99 && charging ? "full"
          : charging ? "charging"
          : pct <= 10 ? "critical"
          : pct <= 20 ? "low" : "discharging";
        battery = { present: true, percent: pct,
          charging: charging, state: state,
          level: clamp(Math.floor(pct / 25), 0, 4) };
        upsert({ id: "battery", kind: "battery",
          label: pct + "%", state: state, priority: 30,
          badge: charging ? "+" : "" });
        emit("battery", { state: state });
        return { ok: true, battery: model.battery() };
      },
      // battery: returns the battery.
      battery: function () {
        return { present: battery.present,
          percent: battery.percent,
          charging: battery.charging,
          state: battery.state, level: battery.level };
      },
      // setNetwork: sets the network.
      setNetwork: function (input) {
        input = input || {};
        if (!NET_STATES[input.state])
          return { ok: false, reason: "bad-state" };
        var signal = clamp(Math.round(
          num(input.signal, 0)), 0, 100);
        network = { state: input.state,
          ssid: input.state === "offline" ? ""
            : clean(input.ssid, 32),
          signal: input.state === "offline" ? 0 : signal,
          level: input.state === "offline" ? 0
            : clamp(Math.ceil(signal / 25), 0, 4) };
        upsert({ id: "network", kind: "network",
          label: network.ssid || network.state,
          state: network.state, priority: 20, badge: "" });
        emit("network", { state: network.state });
        return { ok: true, network: model.network() };
      },
      // network: returns the network.
      network: function () {
        return { state: network.state,
          ssid: network.ssid, signal: network.signal,
          level: network.level };
      },
      // setVolume: sets the volume.
      setVolume: function (input) {
        input = input || {};
        var pct = input.percent === undefined
          ? volume.percent : Number(input.percent);
        if (!isFinite(pct))
          return { ok: false, reason: "bad-percent" };
        pct = clamp(Math.round(pct), 0, 100);
        var muted = input.muted === undefined
          ? volume.muted : !!input.muted;
        volume = { percent: pct, muted: muted,
          state: muted || pct === 0 ? "muted"
            : pct < 34 ? "low"
            : pct < 67 ? "medium" : "high" };
        upsert({ id: "volume", kind: "volume",
          label: muted ? "muted" : pct + "%",
          state: volume.state, priority: 10, badge: "" });
        emit("volume", { state: volume.state });
        return { ok: true, volume: model.volume(),
          intent: { type: "set-volume", percent: pct,
            muted: muted } };
      },
      // volume: returns the volume.
      volume: function () {
        return { percent: volume.percent,
          muted: volume.muted, state: volume.state };
      },
      // stepVolume: steps the volume.
      stepVolume: function (delta) {
        var d = clamp(Math.round(num(delta, 0)),
          -100, 100);
        return model.setVolume({
          percent: volume.percent + d,
          muted: d > 0 ? false : volume.muted });
      },

      // ---- clock (caller time only)
      formatClock: function (epochMs, tzOffsetMin) {
        var p = parts(epochMs, tzOffsetMin);
        var h = p.hour, suffix = "";
        if (hour12) {
          suffix = h < 12 ? " AM" : " PM";
          h = h % 12 || 12;
        }
        return (hour12 ? h : pad2(h)) + ":" +
          pad2(p.minute) +
          (showSeconds ? ":" + pad2(p.second) : "") +
          suffix;
      },
      // dateLabel: labels the date.
      dateLabel: function (epochMs, tzOffsetMin) {
        var p = parts(epochMs, tzOffsetMin);
        return DAYS[p.weekday] + " " + p.year + "-" +
          pad2(p.month) + "-" + pad2(p.day);
      },
      // setClockPrefs: sets the clock prefs.
      setClockPrefs: function (prefs) {
        prefs = prefs || {};
        if (prefs.hour12 !== undefined)
          hour12 = !!prefs.hour12;
        if (prefs.seconds !== undefined)
          showSeconds = !!prefs.seconds;
        if (prefs.weekStart !== undefined)
          weekStart = clamp(Math.floor(
            num(prefs.weekStart, weekStart)), 0, 6);
        return model.snapshot();
      },

      // ---- calendar
      monthGrid: function (year, month, gridOpts) {
        gridOpts = gridOpts || {};
        var y = Math.floor(num(year, 0));
        var m = Math.floor(num(month, 0));
        if (y < 1970 || y > 2100 || m < 1 || m > 12)
          return null;
        var ws = gridOpts.weekStart === undefined
          ? weekStart
          : clamp(Math.floor(num(gridOpts.weekStart, 0)),
              0, 6);
        var today = gridOpts.today || null;
        var firstWeekday =
          new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
        // lead: returns the lead.
        var lead = (firstWeekday - ws + 7) % 7;
        var cells = [];
        for (var i = 0; i < 42; i++) {
          var d = new Date(Date.UTC(y, m - 1,
            1 - lead + i));
          var cy = d.getUTCFullYear();
          var cm = d.getUTCMonth() + 1;
          var cd = d.getUTCDate();
          cells.push({ year: cy, month: cm, day: cd,
            weekday: d.getUTCDay(), inMonth: cm === m,
            isToday: !!today && today.year === cy &&
              today.month === cm && today.day === cd });
        }
        var rows = [];
        for (var r = 0; r < 6; r++)
          rows.push(cells.slice(r * 7, r * 7 + 7));
        return { year: y, month: m,
          monthName: MONTHS[m - 1], weekStart: ws,
          weekdayNames: DAYS.slice(ws).concat(
            DAYS.slice(0, ws)),
          rows: rows };
      },
      // Open/show a month in the popover; defaults to
      // the month containing epochMs (caller time).
      showMonth: function (year, month) {
        var y = Math.floor(num(year, 0));
        var m = Math.floor(num(month, 0));
        if (y < 1970 || y > 2100 || m < 1 || m > 12)
          return null;
        cal = { year: y, month: m,
          selected: cal ? cal.selected : null };
        return model.calendarView();
      },
      // stepMonth: steps the month.
      stepMonth: function (delta) {
        if (!cal) return null;
        var d = delta < 0 ? -1 : 1;
        var m = cal.month + d, y = cal.year;
        if (m < 1) { m = 12; y--; }
        if (m > 12) { m = 1; y++; }
        if (y < 1970 || y > 2100) return null;
        cal.year = y; cal.month = m;
        return model.calendarView();
      },
      // selectDay: selects the day.
      selectDay: function (year, month, day) {
        var y = Math.floor(num(year, 0));
        var m = Math.floor(num(month, 0));
        var d = Math.floor(num(day, 0));
        if (!validDate(y, m, d))
          return { ok: false, reason: "bad-date" };
        if (!cal) cal = { year: y, month: m,
          selected: null };
        cal.selected = { year: y, month: m, day: d };
        emit("calendar-select", { selected: cal.selected });
        return { ok: true, selected: cal.selected,
          intent: { type: "calendar-select",
            year: y, month: m, day: d } };
      },
      // calendarView: returns the calendar view.
      calendarView: function (today) {
        if (!cal) return null;
        var grid = model.monthGrid(cal.year, cal.month,
          { today: today });
        grid.selected = cal.selected;
        return grid;
      },

      // ---- popover (one at a time)
      openPopover: function (id, epochMs, tzOffsetMin) {
        if (id === "calendar") {
          if (!cal) {
            var p = parts(epochMs, tzOffsetMin);
            cal = { year: p.year, month: p.month,
              selected: null };
          }
        } else if (!items[cleanId(id) || ""]) {
          return { ok: false, reason: "unknown-popover" };
        } else {
          id = cleanId(id);
        }
        popover = id;
        emit("popover-open", { id: id });
        return { ok: true, popover: popover };
      },
      // togglePopover: toggles the popover.
      togglePopover: function (id, epochMs, tzOffsetMin) {
        if (popover === id) return model.closePopover();
        return model.openPopover(id, epochMs, tzOffsetMin);
      },
      // closePopover: closes the popover.
      closePopover: function () {
        var was = popover;
        popover = null;
        if (was) emit("popover-close", { id: was });
        return { ok: true, popover: null, was: was };
      },
      // Escape / click elsewhere: close if open.
      handleKey: function (key) {
        if (key === "escape" && popover)
          return model.closePopover();
        return null;
      },
      // outsideClick: handles a click on the outside.
      outsideClick: function () {
        return popover ? model.closePopover() : null;
      },

      // view: builds the read-only view of the current state.
      // UI: tray clock surface descriptor/view.
      view: function (epochMs, tzOffsetMin) {
        var sorted = sortedItems();
        return {
          items: sorted.slice(0, maxVisible)
            .map(pubItem),
          overflow: Math.max(0,
            sorted.length - maxVisible),
          battery: model.battery(),
          network: model.network(),
          volume: model.volume(),
          clock: epochMs === undefined ? null
            : model.formatClock(epochMs, tzOffsetMin),
          date: epochMs === undefined ? null
            : model.dateLabel(epochMs, tzOffsetMin),
          popover: popover,
          calendar: popover === "calendar"
            ? model.calendarView(epochMs === undefined
                ? null : parts(epochMs, tzOffsetMin))
            : null
        };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { weekStart: weekStart, hour12: hour12,
          seconds: showSeconds };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, reason: "bad-snapshot" };
        model.setClockPrefs(snap);
        return { ok: true, snapshot: model.snapshot() };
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

  return { createTrayClock: createTrayClock,
    MAX_ITEMS: MAX_ITEMS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TrayClockModel;
if (typeof globalThis !== "undefined")
  globalThis.TrayClockModel = TrayClockModel;
