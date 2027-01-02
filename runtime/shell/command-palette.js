// Search / command palette model across the model
// registry, apps and settings (tok-ui 0.99.20):
// pure JS, ES5, require()s nothing. The launcher
// searches apps and settings-permissions searches
// settings, but one palette over everything the
// shell knows -- R1-R60 registry entries, launcher
// apps, settings, plus host-registered commands --
// had no model. This is it: sources feed plain
// entries, one ranked search covers them, and
// activating a result returns an action descriptor
// ({kind:"launch-app"|"open-setting"|
// "open-model"|"command", ...}) for the host to
// route. Nothing here launches, opens or executes.
//
// Search: every query token must match (title,
// subtitle or keywords); exact title beats prefix
// beats word-prefix beats substring beats
// subsequence, ties break by usage then title, so
// ordering is deterministic for a given usage
// history. Source prefixes narrow the field:
// "app:", "setting:", "model:", "cmd:". An empty
// query shows most-used/recent first (usage is
// recorded on activate with a caller-passed clock
// and decays by age), then source order. Disabled
// entries list dim and selection skips them.
// Selection, paging and open/close are model
// state; the query is transient and never
// restores, usage does. Secret-shaped action
// fields refuse registration. Listeners get plain
// {event:...} notices; no new intent vocabulary
// is minted here.
var CommandPalette = (function () {
  var MAX_ENTRIES = 1024;
  var MAX_RESULTS = 50;
  var MAX_USAGE = 256;
  var SOURCES = ["app", "setting", "model",
    "command"];
  var PREFIX = { "app:": "app", "apps:": "app",
    "setting:": "setting", "settings:": "setting",
    "model:": "model", "models:": "model",
    "cmd:": "command", "command:": "command",
    "commands:": "command" };
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var ICONS = ["folder", "file", "term", "clock",
    "wifi", "gear", "search", "home", "star",
    "plus", "x", "check", "trash", "music",
    "image", "user", "bell", "power", "arrow",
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

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
  }
  // dict: returns a new empty dictionary object.
  function dict() { return Object.create(null); }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 6) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // cloneAction: returns the clone action.
  function cloneAction(a) {
    var out = {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      out[k] = Array.isArray(v) ? v.slice()
        : isObj(v) ? cloneAction(v) : v;
    });
    return out;
  }
  // isSubsequence: reports whether the subsequence condition holds.
  function isSubsequence(needle, hay) {
    var at = 0;
    for (var i = 0; i < hay.length &&
        at < needle.length; i++)
      if (hay[i] === needle[at]) at++;
    return at === needle.length;
  }

  // createCommandPalette: creates the command palette model with
  // validated state and intents.
  function createCommandPalette(opts) {
    opts = isObj(opts) ? opts : {};
    var maxResults = opts.maxResults > 0
      ? Math.min(MAX_RESULTS,
          Math.floor(opts.maxResults)) : 12;
    var entries = [], byId = dict();
    var usage = dict(); // id -> {count, lastAtMs}
    var openState = false, query = "";
    var selectedId = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // normalizeEntry: normalizes the entry.
    function normalizeEntry(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return null;
      var source = SOURCES.indexOf(raw.source) >= 0
        ? raw.source : "command";
      var localId = text(raw.id, 96);
      var title = text(raw.title, 96);
      if (!localId || !title) return null;
      var id = localId.indexOf(source + ":") === 0
        ? localId : source + ":" + localId;
      var action = isObj(raw.action)
        ? cloneAction(raw.action)
        : { kind: source === "app" ? "launch-app"
            : source === "setting" ? "open-setting"
            : source === "model" ? "open-model"
            : "command", id: localId };
      if (!text(action.kind, 64)) return null;
      return { id: id, source: source, title: title,
        subtitle: text(raw.subtitle, 128),
        keywords: text(raw.keywords, 256),
        icon: ICONS.indexOf(raw.icon) >= 0
          ? raw.icon : "star",
        shortcut: text(raw.shortcut, 32) || null,
        disabled: !!raw.disabled, action: action };
    }
    // addEntries: adds the entries.
    function addEntries(list) {
      var added = 0, dropped = 0;
      (Array.isArray(list) ? list : [])
        .forEach(function (raw) {
          var entry = normalizeEntry(raw);
          if (!entry || byId[entry.id] ||
              entries.length >= MAX_ENTRIES) {
            dropped++;
            return;
          }
          entries.push(entry);
          byId[entry.id] = entry;
          added++;
        });
      return { ok: true, added: added,
        dropped: dropped, total: entries.length };
    }
    // Replace one source wholesale (apps/settings
    // catalogs change under the palette).
    function setSource(source, list) {
      if (SOURCES.indexOf(source) < 0)
        return { ok: false, error: "unknown-source" };
      entries = entries.filter(function (e) {
        return e.source !== source;
      });
      byId = dict();
      entries.forEach(function (e) {
        byId[e.id] = e;
      });
      var r = addEntries((Array.isArray(list)
        ? list : []).map(function (raw) {
          var copy = {};
          if (isObj(raw))
            Object.keys(raw).forEach(function (k) {
              copy[k] = raw[k];
            });
          copy.source = source;
          return copy;
        }));
      refreshSelection();
      return r;
    }

    // ---- source adapters (plain data in) ----
    function fromApps(apps) {
      var list = Array.isArray(apps) ? apps
        : apps && typeof apps.apps === "function"
          ? apps.apps() : [];
      return setSource("app", list.map(
        function (a) {
          a = isObj(a) ? a : {};
          return { id: a.name || a.id,
            title: a.title || a.name,
            subtitle: a.desc || "App",
            keywords: (a.keywords || "") + " app " +
              (a.name || ""),
            icon: a.icon,
            action: { kind: "launch-app",
              name: text(a.name || a.id, 64) } };
        }));
    }
    // fromSettings: returns the from settings.
    function fromSettings(settings) {
      var list = Array.isArray(settings) ? settings
        : settings &&
            typeof settings.settings === "function"
          ? settings.settings() : [];
      return setSource("setting", list.map(
        function (s) {
          s = isObj(s) ? s : {};
          return { id: s.id,
            title: s.title || s.id,
            subtitle: (s.category
              ? s.category + " - " : "") +
              (s.desc || "Setting"),
            keywords: (s.keywords || "") +
              " setting " + (s.category || "") +
              " " + (s.id || ""),
            icon: "gear",
            action: { kind: "open-setting",
              id: text(s.id, 64),
              category: text(s.category, 64) } };
        }));
    }
    // fromRegistry: returns the from registry.
    function fromRegistry(registry) {
      var list = Array.isArray(registry) ? registry
        : registry &&
            typeof registry.entries === "function"
          ? registry.entries() : [];
      return setSource("model", list.map(
        function (e) {
          e = isObj(e) ? e : {};
          var name = text(e.file, 64)
            .replace(/-model\.js$/, "")
            .replace(/\.js$/, "");
          return { id: e.file,
            title: name.replace(/-/g, " "),
            subtitle: "R" + (e.round || "?") + " " +
              (e.category || "shell") + " model, v" +
              (e.version || "?"),
            keywords: (e.file || "") + " " +
              (e.global || "") + " " +
              (e.factory || "") + " r" +
              (e.round || "") + " model",
            icon: "star",
            action: { kind: "open-model",
              file: text(e.file, 64),
              round: typeof e.round === "number"
                ? e.round : null } };
        }));
    }
    // registerCommand: registers the command.
    function registerCommand(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = normalizeEntry({
        id: raw.id, source: "command",
        title: raw.title, subtitle: raw.subtitle,
        keywords: raw.keywords, icon: raw.icon,
        shortcut: raw.shortcut,
        disabled: raw.disabled,
        action: isObj(raw.action) ? raw.action
          : { kind: "command",
              id: text(raw.id, 64) } });
      if (!entry)
        return { ok: false, error: "bad-command" };
      if (byId[entry.id])
        return { ok: false, error: "duplicate-id",
          id: entry.id };
      if (entries.length >= MAX_ENTRIES)
        return { ok: false, error: "too-many-entries" };
      entries.push(entry);
      byId[entry.id] = entry;
      emit({ event: "command-registered",
        id: entry.id });
      return { ok: true, id: entry.id };
    }

    // usageScore: prints usage for the score.
    function usageScore(id, nowMs) {
      var u = usage[id];
      if (!u) return 0;
      var ageDays = typeof nowMs === "number" &&
          nowMs > u.lastAtMs
        ? (nowMs - u.lastAtMs) / 86400000 : 0;
      // Count dominates, recency breaks toward
      // fresh use; both bounded and deterministic.
      return Math.min(u.count, 50) +
        Math.max(0, 10 - ageDays);
    }
    // parseQuery: parses the query.
    function parseQuery(raw) {
      var q = text(raw, 128);
      var source = null;
      var lower = q.toLowerCase();
      Object.keys(PREFIX).forEach(function (p) {
        if (!source && lower.indexOf(p) === 0) {
          source = PREFIX[p];
          q = q.slice(p.length).replace(/^\s+/, "");
        }
      });
      return { source: source,
        tokens: q.toLowerCase().split(/\s+/)
          .filter(function (t) { return !!t; }) };
    }
    // scoreEntry: returns the score entry.
    function scoreEntry(entry, tokens) {
      var title = entry.title.toLowerCase();
      var hay = title + " " +
        entry.subtitle.toLowerCase() + " " +
        entry.keywords.toLowerCase() + " " +
        entry.id.toLowerCase();
      var total = 0;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (title === t) total += 100;
        else if (title.indexOf(t) === 0) total += 60;
        else if ((" " + title).indexOf(" " + t) >= 0)
          total += 40;
        else if (title.indexOf(t) >= 0) total += 25;
        else if (hay.indexOf(t) >= 0) total += 10;
        else if (t.length >= 2 &&
            // Fuzzy only from a word initial, so
            // "dock" does not match "idle lock".
            (" " + title).indexOf(" " + t[0]) >= 0 &&
            isSubsequence(t, title)) total += 4;
        else return -1;
      }
      return total;
    }
    // search: searches entries by query text.
    function search(rawQuery, searchOpts) {
      searchOpts = isObj(searchOpts) ? searchOpts : {};
      var parsed = parseQuery(
        rawQuery === undefined ? query : rawQuery);
      var nowMs = searchOpts.nowMs;
      var limit = searchOpts.limit > 0
        ? Math.min(MAX_RESULTS,
            Math.floor(searchOpts.limit))
        : maxResults;
      var scored = [];
      entries.forEach(function (entry, index) {
        if (parsed.source &&
            entry.source !== parsed.source) return;
        var score = parsed.tokens.length
          ? scoreEntry(entry, parsed.tokens) : 0;
        if (score < 0) return;
        scored.push({ entry: entry, index: index,
          score: score + usageScore(entry.id, nowMs) });
      });
      scored.sort(function (a, b) {
        if (b.score !== a.score)
          return b.score - a.score;
        var byTitle = a.entry.title
          .localeCompare(b.entry.title);
        return byTitle !== 0 ? byTitle
          : a.index - b.index;
      });
      return scored.slice(0, limit).map(
        function (s) {
          return { id: s.entry.id,
            source: s.entry.source,
            title: s.entry.title,
            subtitle: s.entry.subtitle,
            icon: s.entry.icon,
            shortcut: s.entry.shortcut,
            disabled: s.entry.disabled,
            score: Math.round(s.score * 100) / 100,
            selected: s.entry.id === selectedId };
        });
    }
    // refreshSelection: refreshes the selection.
    function refreshSelection() {
      var results = search(query);
      var selectable = results.filter(
        function (r) { return !r.disabled; });
      if (!selectable.some(function (r) {
          return r.id === selectedId;
        }))
        selectedId = selectable.length
          ? selectable[0].id : null;
      return results;
    }

    // open: opens.
    function open(rawQuery) {
      openState = true;
      query = text(rawQuery, 128);
      selectedId = null;
      var results = refreshSelection();
      emit({ event: "palette-open", query: query });
      return { ok: true, query: query,
        results: results, selectedId: selectedId };
    }
    // close: closes.
    function close() {
      var was = openState;
      openState = false;
      query = "";
      selectedId = null;
      if (was) emit({ event: "palette-close" });
      return { ok: true, wasOpen: was };
    }
    // setQuery: sets the search query.
    function setQuery(rawQuery) {
      query = text(rawQuery, 128);
      selectedId = null;
      var results = refreshSelection();
      return { ok: true, query: query,
        results: results, selectedId: selectedId };
    }
    // move: moves.
    function move(delta) {
      var results = search(query).filter(
        function (r) { return !r.disabled; });
      if (!results.length)
        return { ok: false, error: "no-results" };
      var at = -1;
      results.forEach(function (r, i) {
        if (r.id === selectedId) at = i;
      });
      var nextAt = at < 0
        ? (delta < 0 ? results.length - 1 : 0)
        : ((at + delta) % results.length +
            results.length) % results.length;
      selectedId = results[nextAt].id;
      return { ok: true, selectedId: selectedId,
        index: nextAt, total: results.length };
    }
    // select: selects an entry by id.
    function select(id) {
      var entry = byId[id];
      if (!entry)
        return { ok: false, error: "unknown-id" };
      if (entry.disabled)
        return { ok: false, error: "disabled",
          id: id };
      selectedId = id;
      return { ok: true, selectedId: id };
    }
    // activate: activates.
    // UI: command palette element events.
    function activate(raw) {
      raw = isObj(raw) ? raw : {};
      var id = text(raw.id, 128) || selectedId;
      var entry = id && byId[id];
      if (!entry)
        return { ok: false,
          error: "nothing-selected" };
      if (entry.disabled)
        return { ok: false, error: "disabled",
          id: id };
      var nowMs = typeof raw.nowMs === "number" &&
        isFinite(raw.nowMs) ? raw.nowMs : 0;
      var u = usage[id] || { count: 0, lastAtMs: 0 };
      u.count = Math.min(u.count + 1, 100000);
      u.lastAtMs = Math.max(u.lastAtMs, nowMs);
      usage[id] = u;
      // Usage memory is capped; forget the stalest.
      var ids = Object.keys(usage);
      if (ids.length > MAX_USAGE) {
        ids.sort(function (a, b) {
          return usage[a].lastAtMs -
            usage[b].lastAtMs;
        });
        ids.slice(0, ids.length - MAX_USAGE)
          .forEach(function (old) {
            delete usage[old];
          });
      }
      var action = cloneAction(entry.action);
      close();
      emit({ event: "palette-activate", id: id,
        source: entry.source });
      return { ok: true, id: id,
        source: entry.source, title: entry.title,
        action: action };
    }
    // handleKey: handles the key.
    // UI: command palette element events.
    function handleKey(key, keyOpts) {
      keyOpts = isObj(keyOpts) ? keyOpts : {};
      if (!openState)
        return { handled: false, action: "none" };
      if (key === "ArrowDown")
        return { handled: true, action: "move",
          result: move(1) };
      if (key === "ArrowUp")
        return { handled: true, action: "move",
          result: move(-1) };
      if (key === "PageDown")
        return { handled: true, action: "move",
          result: move(maxResults) };
      if (key === "PageUp")
        return { handled: true, action: "move",
          result: move(-maxResults) };
      if (key === "Enter")
        return { handled: true, action: "activate",
          result: activate(
            { nowMs: keyOpts.nowMs }) };
      if (key === "Escape") {
        close();
        return { handled: true, action: "close" };
      }
      if (key === "Backspace")
        return { handled: true, action: "query",
          result: setQuery(query.slice(0, -1)) };
      if (typeof key === "string" && key.length === 1 &&
          key > " " && !keyOpts.ctrl && !keyOpts.alt &&
          !keyOpts.meta)
        return { handled: true, action: "query",
          result: setQuery(query + key) };
      return { handled: false, action: "none" };
    }

    // descriptor: builds the interface descriptor for the current state.
    // UI: command palette surface descriptor/view.
    function descriptor() {
      var results = openState ? search(query) : [];
      var kids = [{ kind: "label",
        label: openState
          ? "Search: " + (query || "everything")
          : "Command palette closed",
        dim: !openState }];
      results.forEach(function (r) {
        kids.push({ kind: "button",
          id: "palette:" + r.id, label: r.title,
          icon: r.icon, ghost: r.id !== selectedId,
          primary: r.id === selectedId,
          disabled: r.disabled,
          tooltip: r.subtitle || r.title,
          badge: r.source.slice(0, 8) });
      });
      if (openState && !results.length)
        kids.push({ kind: "label",
          label: "No matches", dim: true });
      return { kind: "panel", id: "palette",
        children: [{ kind: "col",
          children: kids }] };
    }

    return {
      addEntries: addEntries,
      setSource: setSource,
      fromApps: fromApps,
      fromSettings: fromSettings,
      fromRegistry: fromRegistry,
      registerCommand: registerCommand,
      search: search,
      open: open,
      close: close,
      setQuery: setQuery,
      move: move,
      select: select,
      activate: activate,
      handleKey: handleKey,
      // isOpen: reports whether the open condition holds.
      isOpen: function () { return openState; },
      // view: builds the read-only view of the current state.
      // UI: command palette surface descriptor/view.
      view: function () {
        return { open: openState, query: query,
          selectedId: selectedId,
          results: openState ? search(query) : [],
          total: entries.length,
          bySource: SOURCES.map(function (source) {
            return { source: source,
              count: entries.filter(function (e) {
                return e.source === source;
              }).length };
          }) };
      },
      descriptor: descriptor,
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var savedUsage = {};
        Object.keys(usage).forEach(function (id) {
          savedUsage[id] = { count: usage[id].count,
            lastAtMs: usage[id].lastAtMs };
        });
        return { version: 1, usage: savedUsage };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        usage = dict();
        var dropped = 0;
        if (isObj(snap.usage))
          Object.keys(snap.usage).slice(0, MAX_USAGE)
            .forEach(function (id) {
              var u = snap.usage[id];
              if (!byId[id] || !isObj(u) ||
                  !(u.count > 0)) {
                dropped++;
                return;
              }
              usage[id] = {
                count: Math.min(100000,
                  Math.floor(u.count)),
                lastAtMs: typeof u.lastAtMs ===
                    "number" && u.lastAtMs > 0
                  ? u.lastAtMs : 0 };
            });
        // Open state and query are transient: a
        // restored palette starts closed.
        openState = false;
        query = "";
        selectedId = null;
        return { ok: true, dropped: dropped,
          usage: Object.keys(usage).length };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        if (typeof fn !== "function")
          return function () {};
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
  }

  return { createCommandPalette: createCommandPalette,
    SOURCES: SOURCES.slice(),
    MAX_ENTRIES: MAX_ENTRIES,
    MAX_RESULTS: MAX_RESULTS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CommandPalette;
if (typeof globalThis !== "undefined")
  globalThis.CommandPalette = CommandPalette;
