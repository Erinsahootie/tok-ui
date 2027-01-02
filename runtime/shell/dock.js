// Dynamic dock component (rustos UI R1): left vertical
// column of icon buttons published by the active app.
//
// Contract (model: dock-model.js -- this file is a
// self-contained mirror of its caps/validation/tooltip
// rules because components cannot require() a sibling; keep
// MAX_ICONS / ICONS / tooltip shape in sync):
//
//   ui.embed("dock.tui", {
//     key: "dock",
//     app: "pluto",                 // owning app id
//     icons: [{id, title, desc, icon, badge, disabled,
//              active}, ...],      // app-published set
//     editing: false,
//     onDockClick: function (intent) {},  // {type:"dock-click",
//                                         //  app, id, dispatchId}
//     onRemove: function (id) {},   // edit mode
//     onAdd: function () {},        // edit mode
//     onEditChange: function (on) {}
//   })
//
// The host swaps `icons` when the active app changes
// (runtime host: __rtDockState prop push on publish /
// unpublish / focus; embedders: setProps); that swap IS
// the dynamic dock. With no icons prop (standalone embed,
// host with no OS dock) it shows the shell fallback set
// and clicks shell.open() those apps -- the in-app
// fallback. With host icons and no onDockClick prop, a
// click reports shell.dockClick(id) to the host, which
// validates it against the current view and dispatches
// "dock:<app>:<id>" to the owning app (fallback icons
// open the shell component). If that queue is full the
// status line says so -- a silent dead click is a bug.
//
// Edit mode (star button, chrome-dock precedent): remove
// "x" per icon + trailing "+" add; icon buttons do not
// dispatch while editing. Host-owned icons are never
// mutated here -- remove/add are intents; only the local
// fallback set edits in place. Auto-hide on edge hover and
// floating tooltips are host paint (a component cannot
// float over pixels it does not own); tooltip text is
// title + desc, delay=600, and may ellipsize in-column.
var MAX_ICONS = 24;
var ICONS = ["folder", "file", "term", "clock", "wifi",
  "gear", "search", "home", "star", "plus", "x", "check",
  "trash", "music", "image", "user", "bell", "power",
  "arrow",
  "documents", "downloads", "internet", "login",
  "logout", "bluetooth", "refresh", "back",
  "forward", "up", "down", "unknown",
  "tok", "stop", "pdf", "epub", "markdown",
    "play", "pause", "prev", "next", "rewind", "fastforward", "volume", "mute", "fullscreen", "repeat", "shuffle", "record",
    "exe", "bin", "deb", "rpm", "appimage",
    "flatpak", "snap", "msi", "dmg", "pkg",
    "apk", "jar", "iso", "archive", "disk",
    "torrent", "audio", "video", "image-file", "text",
    "word", "spreadsheet", "presentation", "csv", "json",
    "xml", "code", "script", "html", "css",
    "database", "font", "key", "certificate", "app",
    "library", "config", "log", "mic", "camera", "lock", "unlock", "eye", "battery", "signal", "sync", "upload", "warning", "headphones", "minimize", "maximize", "restore", "close", "launcher", "task-view", "widgets", "split-left", "split-right", "snap-layout", "pin", "ethernet", "airplane", "vpn", "saver", "sleep", "restart", "shutdown", "brightness", "moon", "quick-settings", "desktop", "pictures", "videos", "trash-full", "drive", "ssd", "usb", "optical", "network", "cloud", "new-folder", "cut", "copy", "paste", "rename", "share", "properties", "chevron", "remove", "edit", "save", "undo", "redo", "filter", "sort", "radio", "kebab", "meatball", "hamburger", "expand", "collapse", "shield", "info", "error", "success", "help", "loading", "monitor", "editor", "calculator", "calendar", "alarm", "screenshot", "browser"];;
var FALLBACK = [
  { id: "launcher", title: "Apps", desc: "Open the launcher",
    icon: "home" },
  { id: "files", title: "Files", desc: "Browse files",
    icon: "folder" },
  { id: "terminal", title: "Terminal", desc: "Shell",
    icon: "term" },
  { id: "settings", title: "Settings",
    desc: "Agents and grants", icon: "gear" }
];

var editing = null; // null = follow props.editing
var status = "";
var lastViewKey = null; // app+source last rendered
var localIcons = null; // edited copy of FALLBACK, if any
var addSeq = 0;

// isIcon: reports whether a value is a valid icon name.
function isIcon(name) {
  for (var i = 0; i < ICONS.length; i++)
    if (ICONS[i] === name) return true;
  return false;
}
// clean: returns trimmed, control-character-free text capped in
// length, or null.
function clean(v, max) {
  var s = String(v == null ? "" : v)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/^\s+|\s+$/g, "");
  return s.length > max ? s.slice(0, max) : s;
}
// Mirror of DockModel.validateIcons: bad entries dropped,
// first duplicate wins, unknown icon name -> star, cap 24.
function normalize(list) {
  var out = [], seen = {};
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length && out.length < MAX_ICONS;
       i++) {
    var raw = list[i];
    if (!raw || typeof raw.id !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(raw.id) ||
        raw.id.length > 64 || seen[raw.id]) continue;
    var title = clean(raw.title, 48);
    if (!title) continue;
    seen[raw.id] = true;
    out.push({ id: raw.id, title: title,
      desc: clean(raw.desc, 120),
      icon: isIcon(raw.icon) ? raw.icon : "star",
      badge: clean(raw.badge, 8),
      disabled: !!raw.disabled, active: !!raw.active });
  }
  return out;
}
// hostIcons: returns the host icons.
// UI: links to dock-edit, dock-app.
function hostIcons() {
  return ui.props.icons ? normalize(ui.props.icons) : null;
}
// icons: returns the icons.
// UI: links to dock-edit, dock-app, dock-.
function icons() {
  var host = hostIcons();
  if (host) return host;
  return normalize(localIcons || FALLBACK);
}
// isEditing: reports whether the editing condition holds.
// UI: links to dock-edit, dock-app, dock-, dock-del-.
function isEditing() {
  return editing === null ? !!ui.props.editing : editing;
}
// tooltip: returns the tooltip.
// UI: links to dock-edit, dock-app, dock-, dock-del-, dock-empty.
function tooltip(icon) {
  return icon.desc ? icon.title + " - " + icon.desc
                   : icon.title;
}
// initial: returns the initial letter for an avatar.
// UI: links to dock-edit, dock-app, dock-, dock-del-, dock-empty, dock-add.
function initial(title) {
  var s = String(title || "?").replace(/^\s+/, "");
  return (s.charAt(0) || "?").toUpperCase();
}
// appId: returns the app id.
// UI: links to dock-edit, dock-app, dock-, dock-del-, dock-empty, dock-add.
function appId() {
  return typeof ui.props.app === "string" && ui.props.app
    ? ui.props.app : "shell";
}

// render: renders the interface source for the current state.
// UI: links to dock-edit, dock-app, dock-, dock-del-, dock-empty, dock-add.
function render() {
  // App/source swap (focus change, publish, unpublish):
  // status and edit mode belong to the previous view and
  // must not leak into the new one (dock-model setActive
  // clears editing the same way).
  var viewKey = appId() + "|" + (ui.props.source || "");
  if (lastViewKey !== null && viewKey !== lastViewKey) {
    status = "";
    editing = null;
  }
  lastViewKey = viewKey;
  var list = icons();
  var edit = isEditing();
  var out = 'panel pad=2 { col gap=2 w=88 {\n';
  out += '  tooltip "Dock (' + (edit ? "save" : "edit") +
    ')" delay=600 { button "Star" icon=star' +
    (edit ? " primary" : " ghost") + ' id=dock-edit }\n';
  out += '  label "' + ui.esc(appId()) +
    '" dim nowrap shrink=1 id=dock-app\n';
  for (var i = 0; i < list.length; i++) {
    var icon = list[i];
    var label = initial(icon.title) +
      (icon.badge ? " " + icon.badge : "");
    out += '  tooltip "' + ui.esc(tooltip(icon)) +
      '" delay=600 { button "' + ui.esc(label) +
      '" icon=' + icon.icon +
      (icon.active ? " primary" : " ghost") +
      (icon.disabled ? " disabled" : "") +
      ' id=dock-' + i + ' }\n';
    if (edit)
      out += '  button "x" icon=x danger id=dock-del-' + i +
        '\n';
  }
  if (!list.length)
    out += '  label "no icons" dim wrap id=dock-empty\n';
  if (edit)
    out += '  tooltip "Add icon" delay=600 {' +
      ' button "+" icon=plus id=dock-add }\n';
  out += '  spacer\n';
  out += '  label "' + ui.esc(status ||
    (ui.props.source === "fallback" || !hostIcons()
      ? "fallback dock" : "app dock")) +
    '" dim wrap id=dock-status\n';
  out += '} }\n';
  return out;
}

ui.action("dock-edit", { label: "Edit dock", kind: "button" });
for (var ai = 0; ai < MAX_ICONS; ai++)
  ui.action("dock-" + ai, { label: "Dock icon", kind: "button" });
ui.template(render);

// clickIcon: handles a click on the icon.
// UI: dock element events.
function clickIcon(index) {
  return function () {
    if (isEditing()) return;
    var list = icons();
    var icon = list[index];
    if (!icon || icon.disabled) return;
    var intent = { type: "dock-click", app: appId(),
      source: ui.props.source ||
        (hostIcons() ? "app" : "fallback"), id: icon.id,
      dispatchId: "dock:" + appId() + ":" + icon.id };
    if (typeof ui.props.onDockClick === "function") {
      ui.props.onDockClick(intent);
      status = icon.title;
    } else if (hostIcons() &&
               typeof shell.dockClick === "function") {
      // Host-driven dock: host validates + routes to the
      // owning app, or opens the fallback component.
      var r = shell.dockClick(icon.id);
      status = r < 0 ? "dock click queue full " +
        intent.dispatchId : icon.title;
    } else if (!hostIcons()) {
      // Standalone fallback set: shell components.
      shell.open(icon.id);
      status = "open " + icon.title;
    } else {
      // No host door at all: say so, visibly.
      status = "unrouted " + intent.dispatchId;
    }
    ui.update();
  };
}
// removeIcon: removes the icon.
function removeIcon(index) {
  return function () {
    var list = icons();
    var icon = list[index];
    if (!icon) return;
    if (hostIcons()) {
      if (typeof ui.props.onRemove === "function")
        ui.props.onRemove(icon.id);
      else status = "unrouted remove " + icon.id;
    } else {
      localIcons = list.slice(0);
      localIcons.splice(index, 1);
      status = "removed " + icon.title;
    }
    ui.update();
  };
}
for (var i = 0; i < MAX_ICONS; i++) {
  ui.on("dock-" + i, "click", clickIcon(i));
  ui.on("dock-del-" + i, "click", removeIcon(i));
}
ui.on("dock-edit", "click", function () {
  editing = !isEditing();
  status = editing ? "editing dock" : "";
  if (typeof ui.props.onEditChange === "function")
    ui.props.onEditChange(editing);
  ui.update();
});
ui.on("dock-add", "click", function () {
  if (!isEditing()) return;
  if (hostIcons()) {
    if (typeof ui.props.onAdd === "function") ui.props.onAdd();
    else status = "unrouted add";
  } else {
    var list = icons();
    if (list.length >= MAX_ICONS) {
      status = "dock full (" + MAX_ICONS + ")";
    } else {
      addSeq++;
      localIcons = list.concat([{ id: "new-" + addSeq,
        title: "New", desc: "Added in edit mode",
        icon: "star" }]);
      status = "added New";
    }
  }
  ui.update();
});
