// System info: shell v1 system/seat panel (~668x380 region).
// Shows whatever system.info returns (hostname/kernel/cpus
// first, then any other fields present), attempts seat.info,
// and a live HH:MM:SS clock. Refresh re-calls both services.
//
// Honest seams:
// - Field sets are daemon-defined and may change: known fields
//   are ordered first, unknown scalar fields are shown as-is,
//   nested values are JSON-stringified, and each panel caps
//   how many fields it renders ("+N more" when truncated) so
//   a chatty daemon cannot blow up the layout.
// - seat.info may be capability-denied (or the seat may not
//   exist): that is shown as visible text in the Seat panel,
//   never a crash, and Refresh retries it.
// - Values are a snapshot from the last call, not a live feed;
//   only the clock ticks (1s interval).
var MAX_SYS_FIELDS = 6;
var MAX_SEAT_FIELDS = 3;
var KNOWN_FIRST = ["hostname", "kernel", "cpu_count", "cpus",
                   "os", "arch", "uptime", "memory"];

var state = {
  sys: null,        // system.info result object, or null
  sysError: "",
  seat: null,       // seat.info result object, or null
  seatError: "",
  status: "loading",
  clock: shell.clock(),
  pending: 0
};

// fmtValue: formats a value for display.
function fmtValue(v) {
  if (v === null || v === undefined) return "(none)";
  if (typeof v === "object") {
    try {
      if (typeof JSON !== "undefined" && JSON.stringify) {
        return JSON.stringify(v);
      }
    } catch (e) { /* fall through to String() */ }
  }
  return String(v);
}

// Ordered [key, value] pairs: known fields first (in
// KNOWN_FIRST order), then the rest in enumeration order.
function fieldPairs(obj) {
  var pairs = [];
  var seen = {};
  var i, k;
  if (!obj || typeof obj !== "object") return pairs;
  for (i = 0; i < KNOWN_FIRST.length; i++) {
    k = KNOWN_FIRST[i];
    if (obj[k] !== undefined) {
      pairs.push([k, obj[k]]);
      seen[k] = true;
    }
  }
  for (var kk in obj) { k = kk;
    if (!seen[k] && obj[k] !== undefined &&
        typeof obj[k] !== "function") {
      pairs.push([k, obj[k]]);
      seen[k] = true;
    }
  }
  return pairs;
}

// panelLines: builds the display lines for a panel.
// UI: links to refresh-btn, sys-status, sys-clock.
function panelLines(title, obj, error, maxFields, grow) {
  var out = '    panel' + (grow ? ' grow=1' : '') + ' {\n' +
    '      label "' + title + '" bold\n';
  if (error) {
    out += '      label "' + ui.esc(error) + '" wrap\n';
  } else if (!obj) {
    out += '      label "loading..." dim wrap\n';
  } else {
    var pairs = fieldPairs(obj);
    if (!pairs.length) {
      out += '      label "(no fields reported)" dim wrap\n';
    }
    var shown = pairs.length < maxFields ? pairs.length : maxFields;
    for (var i = 0; i < shown; i++) {
      out += '      row gap=2 {\n' +
        '        label "' + ui.esc(pairs[i][0]) +
          '" dim nowrap shrink=0 w=144\n' +
        '        label "' + ui.esc(fmtValue(pairs[i][1])) +
          '" wrap grow=1\n' +
        '      }\n';
    }
    if (pairs.length > shown) {
      out += '      label "+' + (pairs.length - shown) +
        ' more" dim wrap\n';
    }
  }
  out += '    }\n';
  return out;
}

// render: renders the interface source for the current state.
// UI: links to refresh-btn, sys-status, sys-clock.
function render() {
  return 'window "System" {\n  col gap=2 pad=2 grow=1 {\n' +
    panelLines("System", state.sys, state.sysError, MAX_SYS_FIELDS, true) +
    panelLines("Seat", state.seat, state.seatError, MAX_SEAT_FIELDS, false) +
    '    row gap=2 align=center {\n' +
    '      button "Refresh" icon=gear primary shrink=0 id=refresh-btn\n' +
    '      label "' + ui.esc(state.status) +
      '" dim nowrap shrink=1 id=sys-status\n' +
    '      spacer\n' +
    '      label "' + ui.esc(state.clock) +
      '" icon=clock nowrap shrink=0 id=sys-clock\n' +
    '    }\n  }\n}\n';
}

ui.action("refresh-btn", { label: "Refresh system info",
                           kind: "button" });
ui.template(render);

// settled: reports whether pending work has settled.
function settled() {
  state.pending--;
  if (state.pending <= 0) {
    state.pending = 0;
    state.status = state.sysError || state.seatError
      ? "loaded with errors"
      : "loaded " + shell.clock();
  }
  ui.update();
}

// load: loads state from the host or a snapshot.
function load() {
  state.status = "loading...";
  state.pending = 2;
  ui.update();

  services.call("system.info", {}).then(function (info) {
    state.sys = info || {};
    state.sysError = "";
    settled();
  }).catch(function (e) {
    state.sys = null;
    state.sysError = "system.info: " +
      (e && e.message ? e.message : "failed");
    settled();
  });

  services.call("seat.info", {}).then(function (info) {
    state.seat = info || {};
    state.seatError = "";
    settled();
  }).catch(function (e) {
    // Denial/failure is panel text, not a crash.
    state.seat = null;
    state.seatError = "seat.info: " +
      (e && e.message ? e.message : "failed");
    settled();
  });
}

ui.on("refresh-btn", "click", load);

// Clock with seconds: repaint every second.
setInterval(function () {
  state.clock = shell.clock();
  ui.update();
}, 1000);

load();
