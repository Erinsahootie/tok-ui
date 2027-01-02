// Pluto chrome adapter (Alpha priority 2026-12-23:
// tabs/toolbar first, canvas later). Pure JS, ES5.
//
// Wires the two pieces that already existed unwired:
//   BrowserModel (shell/browser-model.js) — host truth:
//     tabs, per-tab history stacks, bookmarks, loading
//   chrome component (runtime/demo/chrome.{tui,js}) —
//     view only, emits index-based intents
// This adapter is the host side of docs/chrome-seam.md:
// props() shapes model truth into chrome props, and the
// on* handlers answer chrome intents by mutating the
// model and forwarding any page-load intent to the real
// host (Pluto later) via opts.onIntent. It never fetches
// a page, never touches the Pluto tree, and does not
// implement the bookmark dock in Pluto — Alpha ruled the
// dock mockup-only there (2026-12-21); bookmarks here are
// just model data the seam already carried.
//
// Every handler returns {ok, ...} and failures are
// visible: lastError/status() name the refusal (unsafe
// scheme, unknown tab, tabs-full) instead of a silent
// nothing. Chrome pre-registers handlers for 12 tabs /
// 12 bookmarks; props().overflow counts entries beyond
// that dispatch cap so the host can say so, not hide it.
var PlutoChrome = (function () {
  var CHROME_DISPATCH_CAP = 12;

  // createPlutoChrome: creates the pluto chrome model with validated
  // state and intents.
  function createPlutoChrome(opts) {
    opts = opts || {};
    var browser = opts.browser;
    if (!browser || typeof browser.tabs !== "function")
      throw new Error("pluto-chrome: opts.browser " +
        "(BrowserModel.createBrowser()) required");
    var now = typeof opts.now === "function" ?
      opts.now : function () { return 0; };
    var onIntent = typeof opts.onIntent === "function" ?
      opts.onIntent : null;
    var lastError = null;
    var lastStatus = "ready";

    // fail: builds a failure result with an error code.
    function fail(error) {
      lastError = error;
      lastStatus = "refused: " + error;
      return { ok: false, error: error };
    }
    // succeed: returns the succeed.
    function succeed(status, extra) {
      lastError = null;
      lastStatus = status;
      var out = { ok: true };
      if (extra) for (var k in extra) out[k] = extra[k];
      if (out.intent && onIntent) onIntent(out.intent);
      return out;
    }
    // tabAt: returns the tab at.
    function tabAt(i) {
      var ts = browser.tabs();
      i = Math.round(Number(i));
      return (i >= 0 && i < ts.length) ? ts[i] : null;
    }
    // bookmarkAt: bookmarks the at.
    function bookmarkAt(i) {
      var bs = browser.bookmarks();
      i = Math.round(Number(i));
      return (i >= 0 && i < bs.length) ? bs[i] : null;
    }

    var adapter = {
      browser: browser,
      // status: returns the status.
      status: function () { return lastStatus; },
      // lastError: reports the last.
      lastError: function () { return lastError; },

      // Model truth -> chrome props (chrome-seam.md).
      props: function () {
        var ts = browser.tabs();
        var bs = browser.bookmarks();
        var act = browser.activeTab();
        var active = -1;
        for (var i = 0; i < ts.length; i++)
          if (act && ts[i].id === act.id) active = i;
        return {
          tabs: ts.map(function (t) {
            return { id: t.id, title: t.title, url: t.url,
              pinned: t.pinned, private: t.private,
              loading: t.loading };
          }),
          active: active,
          bookmarks: bs.map(function (b) {
            return { id: b.id, title: b.title,
              desc: b.url, url: b.url };
          }),
          address: act ? act.url : "",
          // Chrome loading: 0 idle, 1..100 percent. A
          // loading tab at progress 0 still shows 1 so
          // the indicator is visible, never silent.
          loading: act && act.loading ?
            Math.max(1, Math.min(100, act.progress)) : 0,
          canBack: !!(act && act.canBack),
          canForward: !!(act && act.canForward),
          starred: !!(act && act.url !== "about:blank" &&
            browser.isBookmarked(act.url)),
          overflow: {
            tabs: Math.max(0,
              ts.length - CHROME_DISPATCH_CAP),
            bookmarks: Math.max(0,
              bs.length - CHROME_DISPATCH_CAP)
          },
          status: lastStatus
        };
      },

      // Chrome intents (index-based) -> model + host.
      onTab: function (i) {
        var t = tabAt(i);
        if (!t) return fail("unknown-tab");
        var r = browser.activateTab(t.id, now());
        return r.ok ? succeed("tab " + i + ": " + t.title)
                    : fail(r.error);
      },
      // onCloseTab: returns the on close tab.
      // UI: pluto chrome element events.
      onCloseTab: function (i) {
        var t = tabAt(i);
        if (!t) return fail("unknown-tab");
        var r = browser.closeTab(t.id);
        if (!r.ok) return fail(r.error);
        // Closing the last tab leaves chrome with no
        // active tab; host decides, status says so.
        return succeed(browser.activeTab() ?
          "closed tab: " + t.title :
          "closed last tab (no active tab)");
      },
      // onNewTab: returns the on new tab.
      // UI: pluto chrome element events.
      onNewTab: function () {
        var r = browser.openTab(null, now());
        return r.ok ? succeed("new tab", { tab: r.tab })
                    : fail(r.error);
      },
      // onNavigate: navigates to the on.
      // UI: pluto chrome element events.
      onNavigate: function (url) {
        var act = browser.activeTab();
        if (!act) return fail("no-active-tab");
        var r = browser.navigate(act.id, url, now());
        return r.ok ?
          succeed("navigate: " + r.intent.url,
            { intent: r.intent }) :
          fail(r.error);
      },
      // onNav: returns the on nav.
      // UI: pluto chrome element events.
      onNav: function (which) {
        var act = browser.activeTab();
        if (!act) return fail("no-active-tab");
        var r = which === "back" ? browser.back(act.id) :
          which === "forward" ? browser.forward(act.id) :
          which === "reload" ? browser.reload(act.id) :
          which === "stop" ? browser.stop(act.id) :
          { ok: false, error: "unknown-nav" };
        return r.ok ?
          succeed(which + ": " +
            (r.intent ? r.intent.url || act.url : act.url),
            { intent: r.intent }) :
          fail(r.error);
      },
      // onBookmark: bookmarks the on.
      // UI: pluto chrome element events.
      onBookmark: function (i) {
        var b = bookmarkAt(i);
        if (!b) return fail("unknown-bookmark");
        return adapter.onNavigate(b.url);
      },
      // onAddBookmark: bookmarks the on add.
      // UI: pluto chrome element events.
      onAddBookmark: function () {
        var act = browser.activeTab();
        if (!act || act.url === "about:blank")
          return fail("nothing-to-bookmark");
        var r = browser.bookmarkTab(act.id, null, now());
        return r.ok ?
          succeed("bookmarked: " + act.title) :
          fail(r.error);
      },
      // onRemoveBookmark: bookmarks the on remove.
      // UI: pluto chrome element events.
      onRemoveBookmark: function (i) {
        var b = bookmarkAt(i);
        if (!b) return fail("unknown-bookmark");
        var r = browser.removeBookmark(b.id);
        return r.ok ?
          succeed("removed bookmark: " + b.title) :
          fail(r.error);
      },
      // onStar: stars the on.
      // UI: pluto chrome element events.
      onStar: function () {
        var act = browser.activeTab();
        if (!act || act.url === "about:blank")
          return fail("nothing-to-bookmark");
        if (!browser.isBookmarked(act.url))
          return adapter.onAddBookmark();
        var bs = browser.bookmarks();
        for (var i = 0; i < bs.length; i++)
          if (bs[i].url === act.url)
            return adapter.onRemoveBookmark(i);
        return fail("unknown-bookmark");
      },

      // Host (Pluto) reports page state back; chrome
      // re-reads props() — title/loading are host truth.
      reportLoad: function (tabId, report) {
        var r = browser.reportLoad(tabId, report);
        return r.ok ? succeed("load: " + r.tab.title) :
                      fail(r.error);
      },
      // Keyboard seams the toolbar host owns.
      cycleTab: function (delta) {
        var r = browser.cycleTab(delta, now());
        return r.ok ?
          succeed("tab: " + r.tab.title) : fail(r.error);
      },
      // reopenClosed: reopens the closed.
      reopenClosed: function () {
        var r = browser.reopenClosed(now());
        return r.ok ?
          succeed("reopened: " + r.tab.title,
            { intent: r.intent }) :
          fail(r.error);
      }
    };
    return adapter;
  }

  return { createPlutoChrome: createPlutoChrome,
    CHROME_DISPATCH_CAP: CHROME_DISPATCH_CAP };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PlutoChrome;
if (typeof globalThis !== "undefined")
  globalThis.PlutoChrome = PlutoChrome;
