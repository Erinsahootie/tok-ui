// Browser chrome prototype seam (Round 17, 0.21.0).
//
// This is a tok-ui demo/seam, NOT Pluto implementation:
// the bookmark dock is mockup-only in real Pluto until
// Alpha says otherwise (2026-12-21), and nothing here
// touches the Pluto tree, fetches a page, or owns any
// browser state. It proves the shape a host (Pluto
// later, if Alpha orders it; rustos shell; a test host)
// would drive:
//
//   host owns: tabs, history, bookmarks, page, loading
//   chrome owns: nothing but ephemeral view state
//     (dock open/edit, address draft while typing)
//   props in:  tabs [{title,url}], active (index),
//     bookmarks [{title,desc,url}], address (string),
//     loading (0 idle, 1..100 percent), canBack,
//     canForward, starred (bool)
//   intents out (callback props, all optional):
//     onTab(i) onCloseTab(i) onNewTab()
//     onNavigate(url) onBookmark(i) onAddBookmark()
//     onRemoveBookmark(i) onNav("back"|"forward"|
//     "reload") onStar()
//   The host answers an intent by mutating its state and
//   calling instance.setProps({...}); chrome re-renders.
//   See docs/chrome-seam.md for the full contract and
//   chrome-demo.js for a host simulation.
//
// Layout follows the maintainer's settled mockup spec: tabs
// horizontal; bookmarks a vertical floating dock of
// icon-only buttons (initial-letter badge here -- no
// favicon fetch in a seam), tooltip = title + desc,
// auto-hide simulated by the Hide/Show toggle (edge
// hover is a host pointer seam), first star button is
// Bookmarks (edit)/(save), edit mode adds a remove
// button per bookmark and a + Add bookmark at the end.
// Loading is a bottom label + progress (the real
// text-width semi-transparent overlay is host-composited
// over the page; a component cannot float over host
// pixels it does not own).
//
// Address editing: click the address field, type (the
// draft starts from props.address), Backspace edits,
// Enter or Go emits onNavigate(draft). Typing only
// lands while this instance is focused and editing, so
// tab/bookmark clicks never leak keystrokes into it.
// Caps: handlers are pre-registered for 12 tabs and 12
// bookmarks; extra entries render but do not dispatch
// (a host seam cap, stated, not silent truncation of
// the host's list -- the host still owns all of them).

var MAX_TABS = 12;
var MAX_BOOKMARKS = 12;
var dockOpen = true;
var editingBookmarks = false;
var editingAddress = false;
var draft = null; // null = show props.address

// tabs: returns the open tabs.
function tabs() { return ui.props.tabs || []; }
// bookmarks: returns the bookmarks.
function bookmarks() { return ui.props.bookmarks || []; }
// active: returns the active entry.
function active() {
  var a = Number(ui.props.active) || 0;
  if (a < 0) a = 0;
  if (a >= tabs().length) a = tabs().length - 1;
  return a;
}
// call: calls a host or service method.
function call(name, arg) {
  var fn = ui.props[name];
  if (typeof fn === "function") fn(arg);
  ui.update();
}
// short: returns the short display name.
function short(s, n) {
  s = String(s == null ? "" : s);
  return s.length > n ? s.slice(0, n - 1) + "~" : s;
}
// initial: returns the initial letter for an avatar.
function initial(title) {
  var s = String(title || "?").replace(/^\s+/, "");
  return (s.charAt(0) || "?").toUpperCase();
}
// navigate: navigates to a location.
function navigate() {
  var url = draft == null ? String(ui.props.address || "")
                          : draft;
  draft = null;
  editingAddress = false;
  call("onNavigate", url);
}

for (var ti = 0; ti < MAX_TABS; ti++) {
  (function (i) {
    ui.on("tab-" + i, "click", function () {
      editingAddress = false;
      if (i < tabs().length) call("onTab", i);
    });
    ui.on("close-" + i, "click", function () {
      editingAddress = false;
      if (i < tabs().length) call("onCloseTab", i);
    });
  })(ti);
}
for (var bi = 0; bi < MAX_BOOKMARKS; bi++) {
  (function (i) {
    ui.on("bm-" + i, "click", function () {
      editingAddress = false;
      if (i < bookmarks().length && !editingBookmarks)
        call("onBookmark", i);
    });
    ui.on("bm-del-" + i, "click", function () {
      if (i < bookmarks().length)
        call("onRemoveBookmark", i);
    });
  })(bi);
}
ui.on("new-tab", "click", function () {
  editingAddress = false;
  call("onNewTab");
});
ui.on("back", "click", function () {
  editingAddress = false;
  if (ui.props.canBack) call("onNav", "back");
});
ui.on("forward", "click", function () {
  editingAddress = false;
  if (ui.props.canForward) call("onNav", "forward");
});
ui.on("reload", "click", function () {
  editingAddress = false;
  call("onNav", "reload");
});
ui.on("star", "click", function () {
  editingAddress = false;
  call("onStar");
});
ui.on("go", "click", navigate);
ui.on("address", "click", function () {
  editingAddress = true;
  if (draft == null)
    draft = String(ui.props.address || "");
  ui.update();
});
ui.on("dock-toggle", "click", function () {
  dockOpen = !dockOpen;
  if (!dockOpen) editingBookmarks = false;
  ui.update();
});
ui.on("dock-edit", "click", function () {
  editingBookmarks = !editingBookmarks;
  ui.update();
});
ui.on("bm-add", "click", function () {
  if (editingBookmarks) call("onAddBookmark");
});
ui.onInput(function (t) {
  if (!editingAddress) return;
  if (draft == null)
    draft = String(ui.props.address || "");
  draft += t;
  ui.update();
});
ui.onKey(function (key) {
  if (!editingAddress) return;
  if (key === "Backspace") {
    if (draft == null)
      draft = String(ui.props.address || "");
    draft = draft.slice(0, -1);
    ui.update();
  } else if (key === "Enter") {
    navigate();
  } else if (key === "Escape") {
    draft = null;
    editingAddress = false;
    ui.update();
  }
});

ui.template(function () {
  var ts = tabs();
  var bs = bookmarks();
  var act = active();
  var loading = Number(ui.props.loading) || 0;
  var addr = draft == null
    ? String(ui.props.address || "") : draft;
  var out = 'col gap=2 pad=2 { tabs {';
  if (!ts.length)
    out += ' tab "No tabs" disabled id=tab-none';
  for (var i = 0; i < ts.length; i++) {
    out += ' tab "' + ui.esc(short(ts[i].title, 18)) + '"' +
      (i === act ? " sel" : "") + " id=tab-" + i;
    out += ' button "x" ghost id=close-' + i;
  }
  out += ' button "+" id=new-tab }';
  out += ' row gap=2 { button "<" id=back' +
    (ui.props.canBack ? "" : " disabled") +
    ' button ">" id=forward' +
    (ui.props.canForward ? "" : " disabled") +
    ' button "Reload" id=reload' +
    ' input placeholder="Address" value="' +
    ui.esc(addr) + '" id=address grow=1' +
    ' button "Go" primary id=go' +
    ' button "' + (ui.props.starred ? "Starred" : "Star") +
    '" id=star }';
  out += ' row gap=2 grow=1 {';
  if (dockOpen) {
    out += ' col gap=2 w=88 { tooltip "Bookmarks (' +
      (editingBookmarks ? "save" : "edit") + ')" delay=600 {' +
      ' button "Star" id=dock-edit }';
    for (var j = 0; j < bs.length; j++) {
      var tip = String(bs[j].title || "") +
        (bs[j].desc ? " - " + bs[j].desc : "");
      out += ' tooltip "' + ui.esc(short(tip, 48)) +
        '" delay=600 { button "' + ui.esc(initial(bs[j].title)) +
        '" id=bm-' + j + " }";
      if (editingBookmarks)
        out += ' button "x" danger id=bm-del-' + j;
    }
    if (editingBookmarks)
      out += ' tooltip "Add bookmark" delay=600 {' +
        ' button "+" id=bm-add }';
    out += ' button "Hide" ghost id=dock-toggle }';
  } else {
    out += ' col gap=2 w=88 {' +
      ' button "Show" ghost id=dock-toggle }';
  }
  out += ' panel grow=1 { col pad=3 gap=2 {' +
    ui.slot("page",
      'label "page slot: host paints here" dim id=page-slot') +
    ' } } }';
  if (loading > 0) {
    if (loading > 100) loading = 100;
    out += ' label "Loading ' + loading + '%" dim id=loading' +
      ' progress ' + loading;
  }
  return out + " }";
});
