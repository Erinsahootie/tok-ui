// Chrome seam host simulation (Round 17): this file
// plays the host (the role Pluto would play later, if
// Alpha orders the dock/chrome into real Pluto -- today
// the dock is mockup-only there and this demo touches
// no Pluto code). The host owns tabs, bookmarks,
// history and the fake page; chrome.tui/chrome.js is a
// pure view that emits intents. Every intent below
// mutates host state, then setProps pushes the new
// truth back into chrome. Status line names the last
// intent so a click never feels dead.
var tabs = [
  { title: "Example", url: "https://example.org/" },
  { title: "Tok", url: "https://example.org/tok" },
  { title: "News", url: "https://example.org/news" }
];
var bookmarks = [
  { title: "Example", desc: "demo bookmark",
    url: "https://example.org/" },
  { title: "Tok docs", desc: "language reference",
    url: "https://example.org/tok" }
];
var active = 0;
var history = [tabs[0].url];
var histAt = 0;
var starred = false;
var status = "intent: none";

// sync: synchronises the view with current state.
function sync() {
  chrome.setProps({
    tabs: tabs, active: active, bookmarks: bookmarks,
    address: tabs.length ? tabs[active].url : "",
    loading: 0, canBack: histAt > 0,
    canForward: histAt < history.length - 1,
    starred: starred
  });
  ui.update();
}
// go: navigates to a target.
function go(url) {
  if (!tabs.length) {
    tabs.push({ title: "New tab", url: url });
    active = 0;
  } else {
    tabs[active].url = url;
    tabs[active].title = url.replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "") || "Page";
  }
  history = history.slice(0, histAt + 1);
  history.push(url);
  histAt = history.length - 1;
}

var chrome = ui.embed("chrome.tui", {
  key: "chrome",
  tabs: tabs, active: active, bookmarks: bookmarks,
  address: tabs[0].url, loading: 0,
  canBack: false, canForward: false, starred: false,
  // onTab: returns the on tab.
  // UI: chrome demo element events.
  onTab: function (i) {
    active = i;
    status = "intent: select tab " + i;
    sync();
  },
  // onCloseTab: returns the on close tab.
  // UI: chrome demo element events.
  onCloseTab: function (i) {
    status = "intent: close tab " + i;
    tabs.splice(i, 1);
    if (active >= tabs.length) active = tabs.length - 1;
    if (active < 0) active = 0;
    sync();
  },
  // onNewTab: returns the on new tab.
  // UI: chrome demo element events.
  onNewTab: function () {
    tabs.push({ title: "New tab",
                url: "https://example.org/new" });
    active = tabs.length - 1;
    status = "intent: new tab " + active;
    sync();
  },
  // onNavigate: navigates to the on.
  // UI: links to status, host-page.
  onNavigate: function (url) {
    status = "intent: navigate " + url;
    go(url);
    sync();
  },
  // onBookmark: bookmarks the on.
  // UI: links to status, host-page.
  onBookmark: function (i) {
    status = "intent: bookmark " + i;
    go(bookmarks[i].url);
    sync();
  },
  // onAddBookmark: bookmarks the on add.
  // UI: links to status, host-page.
  onAddBookmark: function () {
    if (tabs.length)
      bookmarks.push({ title: tabs[active].title,
        desc: "added in edit mode",
        url: tabs[active].url });
    status = "intent: add bookmark " +
      (bookmarks.length - 1);
    sync();
  },
  // onRemoveBookmark: bookmarks the on remove.
  // UI: links to status, host-page.
  onRemoveBookmark: function (i) {
    status = "intent: remove bookmark " + i;
    bookmarks.splice(i, 1);
    sync();
  },
  // onNav: returns the on nav.
  // UI: links to status, host-page.
  onNav: function (what) {
    status = "intent: " + what;
    if (what === "back" && histAt > 0) histAt--;
    if (what === "forward" &&
        histAt < history.length - 1) histAt++;
    if (tabs.length &&
        (what === "back" || what === "forward"))
      tabs[active].url = history[histAt];
    sync();
  },
  // onStar: stars the on.
  // UI: links to status, host-page.
  onStar: function () {
    starred = !starred;
    status = "intent: star " + (starred ? "on" : "off");
    sync();
  }
});

ui.template(function () {
  var page = tabs.length
    ? tabs[active].title + " " + tabs[active].url
    : "no tabs";
  return 'window "Chrome seam demo" { col pad=4 gap=3 {' +
    ' label "' + ui.esc(status) + '" bold id=status' +
    chrome.render() +
    ' label "host page: ' + ui.esc(page) +
    '" dim id=host-page' +
    ' } }';
});
