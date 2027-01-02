// Launcher ("Apps"): shell v1 app picker (260x584 left region).
// Search input + a 2-column grid of app cards; click a card's
// Open button (or press Enter for the first match) to
// shell.open() it. Typing filters by substring, Backspace
// deletes, Escape clears. An optional image thumb shows when
// the host config supplies one (ui.config().image, an absolute
// PPM path); without it the image is omitted entirely, never a
// broken src.
//
// Honest seams:
// - The app list is fixed below; there is no app discovery /
//   .desktop-style registry service yet. The launcher does not
//   list itself.
// - Keyboard input only reaches this component while the host
//   routes it here (presumably while focused); there is no
//   focus API to grab it with.
// - The search "input" is display-only structure: the query
//   lives in JS state and is re-rendered into the input's text
//   (placeholder "Search apps" when empty). No caret/selection.
var APPS = [
  { name: "files", title: "Files", icon: "folder" },
  { name: "terminal", title: "Terminal", icon: "term" },
  // Deliberately long label: wraps inside its card instead of
  // overflowing the narrow 260px region.
  { name: "sysinfo", title: "System information and seat", icon: "gear" },
  { name: "settings", title: "Settings - Agents", icon: "gear" }
];

var state = { query: "" };

// matches: reports whether an entry matches a query.
// UI: links to search-input, launch-, no-matches.
function matches() {
  var q = state.query.toLowerCase();
  var out = [];
  for (var i = 0; i < APPS.length; i++) {
    var app = APPS[i];
    if (!q ||
        app.title.toLowerCase().indexOf(q) >= 0 ||
        app.name.toLowerCase().indexOf(q) >= 0) {
      out.push(app);
    }
  }
  return out;
}

// configImage: returns the configured image for an application.
// UI: links to search-input, launch-, no-matches.
function configImage() {
  try {
    var cfg = ui.config();
    if (cfg && cfg.image) return cfg.image;
  } catch (e) { /* no config: no image, by design */ }
  return null;
}

// render: renders the interface source for the current state.
// UI: links to search-input, launch-, no-matches.
function render() {
  var found = matches();
  var out = 'window "Apps" {\n  col gap=2 pad=1 grow=1 {\n';
  out += '    input "' +
    ui.esc(state.query || "Search apps") +
    '" icon=search id=search-input\n';
  if (found.length) {
    out += '    grid cols=2 gap=1 {\n';
    for (var i = 0; i < found.length; i++) {
      var app = found[i];
      // Icon gets its own row: at 260px wide a grid card is
      // ~108px, and icon+text on one line ellipsizes even
      // "Terminal" / "Open" (12px/char mono). Label and button
      // each get the full card width.
      out += '      card gap=1 pad=1 {\n' +
        '        icon ' + app.icon + '\n' +
        '        label "' + ui.esc(app.title) + '" bold wrap\n' +
        '        button "Open" ghost id=launch-' + app.name + '\n' +
        '      }\n';
    }
    out += '    }\n';
  } else {
    out += '    label "No apps match \'' + ui.esc(state.query) +
      '\'" wrap id=no-matches\n';
  }
  var image = configImage();
  if (image) {
    out += '    row justify=center {\n' +
      '      image "Pluto sunset" src="' + ui.esc(image) +
        '" w=196 h=110 fit=cover\n' +
      '    }\n';
  }
  out += '    spacer\n' +
    '    label "Type, Enter opens" dim wrap\n' +
    '  }\n}\n';
  return out;
}

ui.action("search-input", { label: "Search apps", kind: "input" });
for (var ai = 0; ai < APPS.length; ai++)
  ui.action("launch-" + APPS[ai].name,
            { label: "Open " + APPS[ai].title, kind: "button" });
ui.template(render);

// launchClick: handles a launcher icon click.
function launchClick(name) {
  return function () { shell.open(name); };
}
for (var i = 0; i < APPS.length; i++) {
  ui.on("launch-" + APPS[i].name, "click", launchClick(APPS[i].name));
}

// Typing appends (onInput may deliver more than one char).
ui.onInput(function (text) {
  if (!text) return;
  state.query += text;
  ui.update();
});

ui.onKey(function (key) {
  if (key === "Backspace") {
    if (state.query.length) {
      state.query = state.query.slice(0, state.query.length - 1);
      ui.update();
    }
  } else if (key === "Escape") {
    if (state.query) {
      state.query = "";
      ui.update();
    }
  } else if (key === "Enter") {
    var found = matches();
    if (found.length) shell.open(found[0].name);
  }
});
