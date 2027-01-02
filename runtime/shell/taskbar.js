// Taskbar: shell v1 bottom bar (960x56 region).
// App buttons open/focus shell components; the focused app is
// primary, an open-but-unfocused app gets a " *" suffix, a closed
// app is ghost. Right side: a one-line system summary
// (hostname + cpus from system.info) and the clock (HH:MM).
//
// Honest seams:
// - Window management is host-owned (drag/resize/minimize/
//   maximize/snap by pointer); this bar only reflects state
//   and toggles: click focused app = minimize, minimized app
//   = restore, open app = focus, closed app = open. Labels:
//   primary = focused, " *" = open, " -" = minimized.
// - The app list is fixed in this file; there is no app
//   discovery service yet.
// - system.info is best-effort decoration: a denial/failure
//   shows short text in the summary slot and the bar keeps
//   working. The clock is minute-resolution (shell.time());
//   we tick every second but only repaint when the minute
//   actually changes (or shell state changes).
var APPS = [
  { name: "launcher", title: "Apps", icon: "home" },
  { name: "files", title: "Files", icon: "folder" },
  { name: "terminal", title: "Terminal", icon: "term" },
  { name: "sysinfo", title: "System", icon: "gear" },
  { name: "settings", title: "Agents", icon: "gear" }
];

var state = {
  sys: "loading",
  clock: shell.time()
};

// shellState: returns the current shell state.
// UI: links to app-.
function shellState() {
  try {
    return shell.state() || {};
  } catch (e) {
    return {};
  }
}

// Is `name` open / focused, per shell.state()? Reads both the
// components[] list and the flat open[]/focused fields, so a
// host that only fills one shape still works.
function appFlags(st, name) {
  var flags = { open: false, focused: false, minimized: false };
  var i, c;
  if (st.components) {
    for (i = 0; i < st.components.length; i++) {
      c = st.components[i];
      if (c && c.name === name) {
        flags.open = !!c.open;
        flags.focused = !!c.focused;
        flags.minimized = !!c.minimized;
      }
    }
  }
  if (st.open) {
    for (i = 0; i < st.open.length; i++) {
      if (st.open[i] === name) flags.open = true;
    }
  }
  if (st.focused === name) {
    flags.focused = true;
    flags.open = true;
  }
  return flags;
}

// render: renders the interface source for the current state.
// UI: links to app-, sys-summary, clock.
function render() {
  var st = shellState();
  var out = 'panel grow=1 pad=2 {\n  row gap=2 align=center {\n';
  for (var i = 0; i < APPS.length; i++) {
    var app = APPS[i];
    var flags = appFlags(st, app.name);
    var label = app.title;
    if (flags.minimized) label += " -";
    else if (flags.open && !flags.focused) label += " *";
    out += '    button "' + ui.esc(label) + '" icon=' + app.icon +
           (flags.focused ? " primary" : " ghost") +
           " shrink=0 id=app-" + app.name + "\n";
  }
  out += '    spacer\n' +
    '    label "' + ui.esc(state.sys) +
      '" dim nowrap shrink=1 id=sys-summary\n' +
    '    label "' + ui.esc(state.clock) +
      '" icon=clock nowrap shrink=0 id=clock\n' +
    '  }\n}\n';
  return out;
}

for (var ai = 0; ai < APPS.length; ai++)
  ui.action("app-" + APPS[ai].name,
            { label: APPS[ai].title + " taskbar button",
              kind: "button" });
ui.template(render);

// Click toggles like a real taskbar: closed -> open,
// minimized -> restore, focused -> minimize, open -> focus.
// State is read at click time, not render time, so a stale
// frame cannot toggle the wrong way.
function appClick(name) {
  return function () {
    var flags = appFlags(shellState(), name);
    if (!flags.open) shell.open(name);
    else if (flags.minimized) shell.restore(name);
    else if (flags.focused) shell.minimize(name);
    else shell.focus(name);
  };
}
for (var i = 0; i < APPS.length; i++) {
  ui.on("app-" + APPS[i].name, "click", appClick(APPS[i].name));
}

// Re-render on open/focus changes (primary button + " *" move).
shell.onState(function () {
  state.clock = shell.time();
  ui.update();
});

// Clock: check every second, repaint only on a minute change.
setInterval(function () {
  var now = shell.time();
  if (now !== state.clock) {
    state.clock = now;
    ui.update();
  }
}, 1000);

// System summary: hostname + cpus, defensive about field names
// (daemon says cpu_count; accept cpus/cpuCount too).
services.call("system.info", {}).then(function (info) {
  info = info || {};
  var host = info.hostname || info.host || "unknown host";
  var cpus = info.cpu_count;
  if (cpus === undefined) cpus = info.cpus;
  if (cpus === undefined) cpus = info.cpuCount;
  state.sys = (cpus === undefined ? "" : "cpus " + cpus + " ") +
    String(host).slice(0, 8);
  ui.update();
}).catch(function (e) {
  // Denial/failure is visible, short, and never fatal.
  state.sys = "system: " + (e && e.message ? e.message : "unavailable");
  ui.update();
});
