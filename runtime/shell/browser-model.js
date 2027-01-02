// Browser tabs/bookmarks/history model (rustos UI
// R24): pure JS, ES5. Generic tok-ui browser chrome
// state — tabs with per-tab back/forward stacks,
// pinned tabs, closed-tab reopen, bookmarks in
// folders, global history with visit counts, omnibox
// suggestions, and URL normalisation with an unsafe-
// scheme refusal. Not a Pluto implementation and no
// engine/network claim: the host loads pages and
// applies {type:"browser-navigate"} intents, reporting
// title/loading back. Private tabs never enter
// history or snapshots. Caller time, validation
// never throws, caps explicit.
var BrowserModel = (function () {
  var MAX_TABS = 64, MAX_STACK = 100;
  var MAX_BOOKMARKS = 1000, MAX_FOLDERS = 64;
  var MAX_HISTORY = 1000, MAX_CLOSED = 25;
  var MAX_ID = 64, MAX_TITLE = 200, MAX_URL = 2048;
  var DAY = 86400000;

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
  // Normalise omnibox input. Returns {url, kind} where
  // kind is "url" | "search", or {error}. Only http,
  // https and about:blank are navigable; script/data/
  // file schemes are refused, never passed through.
  function normalizeUrl(input, searchTemplate) {
    var s = clean(input, MAX_URL);
    if (!s) return { error: "empty" };
    if (s === "about:blank")
      return { url: "about:blank", kind: "url" };
    // host:port (localhost:8080) is not a scheme.
    var scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
    if (scheme && /^[^\s\/]+:\d+(\/|$)/.test(s))
      scheme = null;
    if (scheme) {
      var name = scheme[1].toLowerCase();
      if (name === "http" || name === "https") {
        if (!/^https?:\/\/[^\s/]+/i.test(s))
          return { error: "bad-url" };
        return { url: s, kind: "url" };
      }
      return { error: "unsafe-scheme" };
    }
    if (/\s/.test(s) || (s.indexOf(".") < 0 &&
        !/^(localhost|\[::1\])(:|\/|$)/i.test(s) &&
        !/^[a-z0-9-]+:\d+(\/|$)/i.test(s))) {
      var tpl = clean(searchTemplate, MAX_URL) ||
        "https://duckduckgo.com/?q={q}";
      if (tpl.indexOf("{q}") < 0)
        tpl = "https://duckduckgo.com/?q={q}";
      return { url: tpl.split("{q}").join(
          encodeURIComponent(s)),
        kind: "search", query: s };
    }
    // Bare host[/path]: default to https. localhost and
    // host:port stay http so local dev servers work.
    var local = /^(localhost|127\.0\.0\.1|\[::1\])(\b|:|\/)/i
      .test(s);
    return { url: (local ? "http://" : "https://") + s,
      kind: "url" };
  }
  // hostOf: returns the host of.
  function hostOf(url) {
    var m = /^https?:\/\/([^\/?#:]+)/i.exec(url || "");
    return m ? m[1].toLowerCase() : "";
  }

  // createBrowser: creates the browser model with validated state and
  // intents.
  function createBrowser(opts) {
    opts = opts || {};
    var searchTemplate = opts.searchTemplate || null;
    var tabs = {}, tabOrder = [];
    var activeId = null;
    var closed = [];        // reopen stack, newest last
    var folders = {}, folderOrder = [];
    var bookmarks = {}, bookmarkOrder = [];
    var history = {};       // url -> entry
    var historyOrder = [];  // urls, most recent last
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null });
    }
    // tabView: returns the tab view.
    function tabView(t) {
      var cur = t.stack[t.index] || null;
      return { id: t.id, title: cur ? cur.title : "New tab",
        url: cur ? cur.url : "about:blank",
        pinned: t.pinned, private: t.private,
        loading: t.loading, progress: t.progress,
        muted: t.muted, zoom: t.zoom,
        canBack: t.index > 0,
        canForward: t.index < t.stack.length - 1,
        stackLength: t.stack.length, index: t.index,
        lastActiveMs: t.lastActiveMs,
        active: t.id === activeId };
    }
    // recordHistory: records the history.
    function recordHistory(url, title, nowMs) {
      if (!url || url === "about:blank") return;
      var now = Math.round(num(nowMs) || 0);
      var e = history[url];
      if (e) {
        e.visits++; e.lastVisitMs = now;
        if (title) e.title = title;
        historyOrder.splice(historyOrder.indexOf(url), 1);
      } else {
        e = { url: url, title: title || hostOf(url) || url,
          visits: 1, lastVisitMs: now };
        history[url] = e;
      }
      historyOrder.push(url);
      while (historyOrder.length > MAX_HISTORY) {
        var gone = historyOrder.shift();
        delete history[gone];
      }
    }
    // navigateIntent: navigates to the intent.
    function navigateIntent(t, url, kind) {
      return { type: "browser-navigate", tabId: t.id,
        url: url, kind: kind || "url",
        private: t.private };
    }
    // pushEntry: pushes the entry.
    function pushEntry(t, url, title, nowMs) {
      t.stack = t.stack.slice(0, t.index + 1);
      t.stack.push({ url: url,
        title: clean(title, MAX_TITLE) || hostOf(url) || url,
        atMs: Math.round(num(nowMs) || 0) });
      if (t.stack.length > MAX_STACK)
        t.stack.splice(0, t.stack.length - MAX_STACK);
      t.index = t.stack.length - 1;
      t.loading = true; t.progress = 0;
      if (!t.private) recordHistory(url, title, nowMs);
    }

    var model = {
      // normalizeUrl: normalizes the url.
      normalizeUrl: function (input) {
        return normalizeUrl(input, searchTemplate);
      },
      // setSearchTemplate: sets the search template.
      setSearchTemplate: function (tpl) {
        var t = clean(tpl, MAX_URL);
        if (!t || t.indexOf("{q}") < 0 ||
            !/^https?:\/\//i.test(t))
          return { ok: false, error: "bad-template" };
        searchTemplate = t; emit("settings", null);
        return { ok: true, searchTemplate: t };
      },
      // ---- tabs ----
      openTab: function (input, nowMs, tabOpts) {
        tabOpts = tabOpts || {};
        if (tabOrder.length >= MAX_TABS)
          return { ok: false, error: "tabs-full" };
        var url = "about:blank", kind = "url";
        if (input !== undefined && input !== null &&
            input !== "") {
          var n = normalizeUrl(input, searchTemplate);
          if (n.error) return { ok: false, error: n.error };
          url = n.url; kind = n.kind;
        }
        var id = clean(tabOpts.id, MAX_ID) || "tab" + (++seq);
        if (tabs[id])
          return { ok: false, error: "duplicate-id" };
        var t = { id: id, stack: [], index: -1,
          pinned: !!tabOpts.pinned,
          private: !!tabOpts.private, muted: false,
          loading: false, progress: 0, zoom: 1,
          lastActiveMs: Math.round(num(nowMs) || 0) };
        tabs[id] = t;
        // Pinned tabs cluster at the front.
        if (t.pinned) {
          var at = 0;
          while (at < tabOrder.length &&
              tabs[tabOrder[at]].pinned) at++;
          tabOrder.splice(at, 0, id);
        } else tabOrder.push(id);
        pushEntry(t, url, tabOpts.title, nowMs);
        if (url === "about:blank") {
          t.loading = false; t.progress = 100;
        }
        if (tabOpts.background !== true) activeId = id;
        emit("tab", id);
        return { ok: true, tab: tabView(t),
          intent: url === "about:blank" ? null :
            navigateIntent(t, url, kind) };
      },
      // tab: returns the tab.
      tab: function (id) {
        return tabs[id] ? tabView(tabs[id]) : null;
      },
      // tabs: returns the open tabs.
      tabs: function () {
        return tabOrder.map(function (id) {
          return tabView(tabs[id]); });
      },
      // activeTab: returns the active tab.
      activeTab: function () {
        return activeId && tabs[activeId] ?
          tabView(tabs[activeId]) : null;
      },
      // activateTab: activates the tab.
      // UI: browser element events.
      activateTab: function (id, nowMs) {
        if (!tabs[id])
          return { ok: false, error: "unknown-id" };
        activeId = id;
        tabs[id].lastActiveMs =
          Math.round(num(nowMs) || tabs[id].lastActiveMs);
        emit("tab", id);
        return { ok: true, tab: tabView(tabs[id]) };
      },
      // cycleTab: returns the cycle tab.
      cycleTab: function (delta, nowMs) {
        if (!tabOrder.length)
          return { ok: false, error: "no-tabs" };
        var at = tabOrder.indexOf(activeId);
        var n = tabOrder.length;
        var to = ((at + (num(delta) || 1)) % n + n) % n;
        return model.activateTab(tabOrder[to], nowMs);
      },
      // moveTab: moves the tab.
      moveTab: function (id, toIndex) {
        var at = tabOrder.indexOf(id);
        if (at < 0) return { ok: false, error: "unknown-id" };
        tabOrder.splice(at, 1);
        var to = clamp(Math.round(num(toIndex) || 0), 0,
          tabOrder.length);
        // A pinned tab cannot leave the pinned cluster,
        // and an unpinned one cannot enter it.
        var pinnedCount = tabOrder.filter(function (x) {
          return tabs[x].pinned; }).length;
        if (tabs[id].pinned) to = Math.min(to, pinnedCount);
        else to = Math.max(to, pinnedCount);
        tabOrder.splice(to, 0, id);
        emit("tab", id);
        return { ok: true, order: tabOrder.slice(0) };
      },
      // setPinned: sets the pinned.
      setPinned: function (id, pinned) {
        var t = tabs[id];
        if (!t) return { ok: false, error: "unknown-id" };
        t.pinned = !!pinned;
        tabOrder.splice(tabOrder.indexOf(id), 1);
        if (t.pinned) {
          var at = 0;
          while (at < tabOrder.length &&
              tabs[tabOrder[at]].pinned) at++;
          tabOrder.splice(at, 0, id);
        } else {
          var pc = tabOrder.filter(function (x) {
            return tabs[x].pinned; }).length;
          tabOrder.splice(pc, 0, id);
        }
        emit("tab", id);
        return { ok: true, tab: tabView(t),
          order: tabOrder.slice(0) };
      },
      // closeTab: closes the tab.
      closeTab: function (id) {
        var t = tabs[id];
        if (!t) return { ok: false, error: "unknown-id" };
        var at = tabOrder.indexOf(id);
        tabOrder.splice(at, 1);
        delete tabs[id];
        if (!t.private) {
          closed.push({ stack: t.stack, index: t.index,
            pinned: t.pinned, zoom: t.zoom });
          if (closed.length > MAX_CLOSED) closed.shift();
        }
        if (activeId === id) {
          // Neighbour right, else left, else none.
          activeId = tabOrder[Math.min(at,
            tabOrder.length - 1)] || null;
        }
        emit("tab", id);
        return { ok: true, activeId: activeId,
          closedCount: closed.length };
      },
      // closeOthers: closes the others.
      closeOthers: function (keepId) {
        if (!tabs[keepId])
          return { ok: false, error: "unknown-id" };
        var ids = tabOrder.filter(function (id) {
          return id !== keepId && !tabs[id].pinned; });
        var i;
        for (i = 0; i < ids.length; i++)
          model.closeTab(ids[i]);
        activeId = keepId; emit("tab", keepId);
        return { ok: true, closed: ids.length };
      },
      // reopenClosed: reopens the closed.
      reopenClosed: function (nowMs) {
        var entry = closed.pop();
        if (!entry)
          return { ok: false, error: "nothing-closed" };
        if (tabOrder.length >= MAX_TABS) {
          closed.push(entry);
          return { ok: false, error: "tabs-full" };
        }
        var id = "tab" + (++seq);
        var t = { id: id, stack: entry.stack,
          index: entry.index, pinned: entry.pinned,
          private: false, muted: false, loading: true,
          progress: 0, zoom: entry.zoom || 1,
          lastActiveMs: Math.round(num(nowMs) || 0) };
        tabs[id] = t;
        if (t.pinned) {
          var at = 0;
          while (at < tabOrder.length &&
              tabs[tabOrder[at]].pinned) at++;
          tabOrder.splice(at, 0, id);
        } else tabOrder.push(id);
        activeId = id; emit("tab", id);
        var cur = t.stack[t.index];
        return { ok: true, tab: tabView(t),
          intent: cur ? navigateIntent(t, cur.url) : null };
      },
      // ---- navigation ----
      navigate: function (id, input, nowMs) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        var n = normalizeUrl(input, searchTemplate);
        if (n.error) return { ok: false, error: n.error };
        var cur = t.stack[t.index];
        if (cur && cur.url === n.url)
          return model.reload(t.id);
        pushEntry(t, n.url, null, nowMs);
        emit("tab", t.id);
        return { ok: true, tab: tabView(t),
          intent: navigateIntent(t, n.url, n.kind) };
      },
      // back: returns the back.
      back: function (id) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.index <= 0)
          return { ok: false, error: "no-back" };
        t.index--; t.loading = true; t.progress = 0;
        emit("tab", t.id);
        return { ok: true, tab: tabView(t),
          intent: navigateIntent(t,
            t.stack[t.index].url, "history") };
      },
      // forward: returns the forward.
      forward: function (id) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.index >= t.stack.length - 1)
          return { ok: false, error: "no-forward" };
        t.index++; t.loading = true; t.progress = 0;
        emit("tab", t.id);
        return { ok: true, tab: tabView(t),
          intent: navigateIntent(t,
            t.stack[t.index].url, "history") };
      },
      // reload: reloads.
      reload: function (id) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        var cur = t.stack[t.index];
        t.loading = true; t.progress = 0;
        emit("tab", t.id);
        return { ok: true, tab: tabView(t),
          intent: cur ? navigateIntent(t, cur.url,
            "reload") : null };
      },
      // stop: stops.
      stop: function (id) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        t.loading = false; emit("tab", t.id);
        return { ok: true, tab: tabView(t),
          intent: { type: "browser-stop", tabId: t.id } };
      },
      // Host reports back: title, progress, done, mute.
      reportLoad: function (id, report) {
        var t = tabs[id];
        if (!t) return { ok: false, error: "unknown-id" };
        report = report || {};
        var cur = t.stack[t.index];
        if (report.title !== undefined && cur) {
          var title = clean(report.title, MAX_TITLE);
          if (title) {
            cur.title = title;
            if (!t.private && history[cur.url])
              history[cur.url].title = title;
          }
        }
        if (num(report.progress) !== null)
          t.progress = clamp(Math.round(report.progress),
            0, 100);
        if (report.done) {
          t.loading = false; t.progress = 100;
        }
        if (report.muted !== undefined)
          t.muted = !!report.muted;
        emit("tab", id);
        return { ok: true, tab: tabView(t) };
      },
      // setZoom: sets the zoom.
      setZoom: function (id, zoom) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        if (num(zoom) === null)
          return { ok: false, error: "bad-zoom" };
        t.zoom = clamp(Math.round(zoom * 20) / 20, 0.25, 5);
        emit("tab", t.id);
        return { ok: true, zoom: t.zoom };
      },
      // ---- bookmarks ----
      addFolder: function (id, title) {
        var fid = clean(id, MAX_ID);
        var t = clean(title, MAX_TITLE);
        if (!fid) return { ok: false, error: "bad-id" };
        if (!t) return { ok: false, error: "bad-title" };
        if (folders[fid])
          return { ok: false, error: "duplicate-id" };
        if (folderOrder.length >= MAX_FOLDERS)
          return { ok: false, error: "folders-full" };
        folders[fid] = { id: fid, title: t };
        folderOrder.push(fid); emit("bookmark", fid);
        return { ok: true, folder: { id: fid, title: t } };
      },
      // deleteFolder: deletes the folder.
      deleteFolder: function (id, moveTo) {
        if (!folders[id])
          return { ok: false, error: "unknown-id" };
        var dest = moveTo && folders[moveTo] &&
          moveTo !== id ? moveTo : null;
        var i;
        for (i = 0; i < bookmarkOrder.length; i++)
          if (bookmarks[bookmarkOrder[i]].folderId === id)
            bookmarks[bookmarkOrder[i]].folderId = dest;
        delete folders[id];
        folderOrder.splice(folderOrder.indexOf(id), 1);
        emit("bookmark", id);
        return { ok: true };
      },
      // folders: returns the folders.
      folders: function () {
        return folderOrder.map(function (id) {
          return { id: id, title: folders[id].title,
            count: bookmarkOrder.filter(function (b) {
              return bookmarks[b].folderId === id;
            }).length }; });
      },
      // addBookmark: adds the bookmark.
      addBookmark: function (raw, nowMs) {
        raw = raw || {};
        var n = normalizeUrl(raw.url, searchTemplate);
        if (n.error || n.kind === "search")
          return { ok: false, error: "bad-url" };
        var folderId = raw.folderId || null;
        if (folderId && !folders[folderId])
          return { ok: false, error: "unknown-folder" };
        var i;
        for (i = 0; i < bookmarkOrder.length; i++) {
          var b = bookmarks[bookmarkOrder[i]];
          if (b.url === n.url && b.folderId === folderId)
            return { ok: false, error: "already-bookmarked",
              bookmark: bookmarkView(b) };
        }
        if (bookmarkOrder.length >= MAX_BOOKMARKS)
          return { ok: false, error: "bookmarks-full" };
        var id = clean(raw.id, MAX_ID) || "bm" + (++seq);
        if (bookmarks[id])
          return { ok: false, error: "duplicate-id" };
        bookmarks[id] = { id: id, url: n.url,
          title: clean(raw.title, MAX_TITLE) ||
            hostOf(n.url) || n.url,
          folderId: folderId,
          addedMs: Math.round(num(nowMs) || 0) };
        bookmarkOrder.push(id); emit("bookmark", id);
        return { ok: true,
          bookmark: bookmarkView(bookmarks[id]) };
      },
      // bookmarkTab: bookmarks the tab.
      bookmarkTab: function (id, folderId, nowMs) {
        var t = tabs[id || activeId];
        if (!t) return { ok: false, error: "unknown-id" };
        if (t.private)
          return { ok: false, error: "private-tab" };
        var cur = t.stack[t.index];
        if (!cur || cur.url === "about:blank")
          return { ok: false, error: "nothing-to-bookmark" };
        return model.addBookmark({ url: cur.url,
          title: cur.title, folderId: folderId }, nowMs);
      },
      // removeBookmark: removes the bookmark.
      removeBookmark: function (id) {
        if (!bookmarks[id])
          return { ok: false, error: "unknown-id" };
        delete bookmarks[id];
        bookmarkOrder.splice(bookmarkOrder.indexOf(id), 1);
        emit("bookmark", id);
        return { ok: true };
      },
      // moveBookmark: moves the bookmark.
      moveBookmark: function (id, folderId) {
        if (!bookmarks[id])
          return { ok: false, error: "unknown-id" };
        if (folderId && !folders[folderId])
          return { ok: false, error: "unknown-folder" };
        bookmarks[id].folderId = folderId || null;
        emit("bookmark", id);
        return { ok: true,
          bookmark: bookmarkView(bookmarks[id]) };
      },
      // bookmarks: returns the bookmarks.
      bookmarks: function (folderId) {
        return bookmarkOrder.filter(function (id) {
          return folderId === undefined ||
            bookmarks[id].folderId === (folderId || null);
        }).map(function (id) {
          return bookmarkView(bookmarks[id]); });
      },
      // isBookmarked: reports whether the bookmarked condition holds.
      isBookmarked: function (url) {
        var n = normalizeUrl(url, searchTemplate);
        if (n.error) return false;
        var i;
        for (i = 0; i < bookmarkOrder.length; i++)
          if (bookmarks[bookmarkOrder[i]].url === n.url)
            return true;
        return false;
      },
      // searchBookmarks: searches the bookmarks.
      searchBookmarks: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.bookmarks();
        q = q.toLowerCase();
        return model.bookmarks().filter(function (b) {
          return b.title.toLowerCase().indexOf(q) >= 0 ||
            b.url.toLowerCase().indexOf(q) >= 0; });
      },
      // ---- history ----
      history: function (limit) {
        var n = clamp(Math.round(num(limit) || 100), 1,
          MAX_HISTORY);
        return historyOrder.slice(-n).reverse().map(
          function (url) { return historyView(history[url]); });
      },
      // searchHistory: searches the history.
      searchHistory: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return model.history(100);
        q = q.toLowerCase();
        return model.history(MAX_HISTORY).filter(
          function (h) {
            return h.title.toLowerCase().indexOf(q) >= 0 ||
              h.url.toLowerCase().indexOf(q) >= 0; })
          .slice(0, 100);
      },
      // mostVisited: returns the most visited.
      mostVisited: function (nowMs, limit) {
        var now = num(nowMs) || 0;
        var n = clamp(Math.round(num(limit) || 8), 1, 50);
        return historyOrder.map(function (url) {
          var e = history[url];
          var ageDays = Math.max(0,
            (now - e.lastVisitMs) / DAY);
          // Visits decay with a 7-day half-life, like
          // the R13 launcher frecency.
          var score = e.visits *
            Math.pow(0.5, ageDays / 7);
          var v = historyView(e); v.score = score;
          return v;
        }).sort(function (a, b) {
          return b.score - a.score ||
            b.lastVisitMs - a.lastVisitMs; }).slice(0, n);
      },
      // clearHistory: clears the history.
      clearHistory: function (sinceMs) {
        var since = num(sinceMs);
        var gone = historyOrder.filter(function (url) {
          return since === null ||
            history[url].lastVisitMs >= since; });
        var i;
        for (i = 0; i < gone.length; i++) {
          delete history[gone[i]];
          historyOrder.splice(historyOrder.indexOf(gone[i]),
            1);
        }
        emit("history", null);
        return { ok: true, removed: gone.length };
      },
      // Omnibox: bookmarks first, then history, prefix
      // beats substring, visits break ties.
      suggestions: function (query, limit) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        q = q.toLowerCase();
        var n = clamp(Math.round(num(limit) || 8), 1, 20);
        var scored = [], seen = {}, i;
        // consider: returns the consider.
        function consider(url, title, source, visits) {
          if (seen[url]) return;
          var score = -1;
          var host = hostOf(url);
          if (host.indexOf(q) === 0 ||
              title.toLowerCase().indexOf(q) === 0)
            score = 3;
          else if (url.toLowerCase().indexOf(q) >= 0 ||
              title.toLowerCase().indexOf(q) >= 0)
            score = 2;
          if (score < 0) return;
          seen[url] = 1;
          scored.push({ url: url, title: title,
            source: source, score: score +
              (source === "bookmark" ? 0.5 : 0),
            visits: visits || 0 });
        }
        for (i = 0; i < bookmarkOrder.length; i++) {
          var b = bookmarks[bookmarkOrder[i]];
          consider(b.url, b.title, "bookmark", 0);
        }
        for (i = 0; i < historyOrder.length; i++) {
          var h = history[historyOrder[i]];
          consider(h.url, h.title, "history", h.visits);
        }
        scored.sort(function (x, y) {
          return y.score - x.score ||
            y.visits - x.visits; });
        return scored.slice(0, n).map(function (s) {
          return { url: s.url, title: s.title,
            source: s.source }; });
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq, searchTemplate: searchTemplate,
          activeIndex: tabOrder.filter(function (id) {
              return !tabs[id].private; })
            .indexOf(activeId),
          tabs: tabOrder.filter(function (id) {
              return !tabs[id].private; })
            .map(function (id) {
              var t = tabs[id];
              return { stack: t.stack, index: t.index,
                pinned: t.pinned, zoom: t.zoom }; }),
          folders: folderOrder.map(function (id) {
            return { id: id, title: folders[id].title }; }),
          bookmarks: bookmarkOrder.map(function (id) {
            var b = bookmarks[id];
            return { id: b.id, url: b.url, title: b.title,
              folderId: b.folderId, addedMs: b.addedMs }; }),
          history: historyOrder.map(function (url) {
            var e = history[url];
            return { url: e.url, title: e.title,
              visits: e.visits,
              lastVisitMs: e.lastVisitMs }; }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i, j;
        tabs = {}; tabOrder = []; activeId = null;
        closed = []; folders = {}; folderOrder = [];
        bookmarks = {}; bookmarkOrder = [];
        history = {}; historyOrder = [];
        seq = Math.round(num(snap.seq) || 0);
        if (snap.searchTemplate)
          model.setSearchTemplate(snap.searchTemplate);
        var fl = snap.folders || [];
        for (i = 0; i < fl.length; i++) {
          var fr = model.addFolder(fl[i] && fl[i].id,
            fl[i] && fl[i].title);
          if (!fr.ok) errors.push(fr.error + ":folder:" + i);
        }
        var bl = snap.bookmarks || [];
        for (i = 0; i < bl.length; i++) {
          var br = model.addBookmark(bl[i],
            bl[i] && bl[i].addedMs);
          if (!br.ok && br.error !== "already-bookmarked")
            errors.push(br.error + ":bookmark:" + i);
        }
        var hl = snap.history || [];
        for (i = 0; i < hl.length; i++) {
          var raw = hl[i] || {};
          var n = normalizeUrl(raw.url, searchTemplate);
          if (n.error || n.kind === "search" ||
              n.url === "about:blank") {
            errors.push("bad-url:history:" + i); continue;
          }
          if (!history[n.url])
            historyOrder.push(n.url);
          history[n.url] = { url: n.url,
            title: clean(raw.title, MAX_TITLE) ||
              hostOf(n.url) || n.url,
            visits: Math.max(1,
              Math.round(num(raw.visits) || 1)),
            lastVisitMs: Math.round(
              num(raw.lastVisitMs) || 0) };
        }
        while (historyOrder.length > MAX_HISTORY) {
          var gone = historyOrder.shift();
          delete history[gone];
        }
        var tl = snap.tabs || [];
        for (i = 0; i < tl.length; i++) {
          var rt = tl[i] || {};
          if (tabOrder.length >= MAX_TABS) {
            errors.push("tabs-full:tab:" + i); continue;
          }
          var stack = [];
          var sl = rt.stack instanceof Array ? rt.stack : [];
          for (j = 0; j < sl.length &&
              stack.length < MAX_STACK; j++) {
            var e = sl[j] || {};
            var en = normalizeUrl(e.url, searchTemplate);
            if (en.error || en.kind === "search") continue;
            stack.push({ url: en.url,
              title: clean(e.title, MAX_TITLE) ||
                hostOf(en.url) || en.url,
              atMs: Math.round(num(e.atMs) || 0) });
          }
          if (!stack.length)
            stack = [{ url: "about:blank",
              title: "New tab", atMs: 0 }];
          var id = "tab" + (++seq);
          var idx = clamp(Math.round(num(rt.index) || 0),
            0, stack.length - 1);
          tabs[id] = { id: id, stack: stack, index: idx,
            pinned: !!rt.pinned, private: false,
            muted: false, loading: false, progress: 100,
            zoom: clamp(num(rt.zoom) || 1, 0.25, 5),
            lastActiveMs: 0 };
          tabOrder.push(id);
        }
        // Re-cluster pinned first, stable.
        tabOrder.sort(function (x, y) {
          return (tabs[y].pinned ? 1 : 0) -
            (tabs[x].pinned ? 1 : 0); });
        var ai = Math.round(num(snap.activeIndex) || 0);
        activeId = tabOrder[clamp(ai, 0,
          Math.max(0, tabOrder.length - 1))] || null;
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
    // bookmarkView: bookmarks the view.
    function bookmarkView(b) {
      return { id: b.id, url: b.url, title: b.title,
        folderId: b.folderId, addedMs: b.addedMs };
    }
    // historyView: returns the history view.
    function historyView(e) {
      return { url: e.url, title: e.title,
        visits: e.visits, lastVisitMs: e.lastVisitMs };
    }
    return model;
  }

  return { createBrowser: createBrowser,
    normalizeUrl: normalizeUrl, hostOf: hostOf,
    MAX_TABS: MAX_TABS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = BrowserModel;
if (typeof globalThis !== "undefined")
  globalThis.BrowserModel = BrowserModel;
