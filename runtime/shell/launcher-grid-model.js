// Launcher grid model (rustos UI R13): pure JS, ES5.
// Frecency/recent ranking + app-grid folders on top of
// the R3 launcher app list. Decisions only: launching
// is an intent ({type:"launch", name, title, via});
// the host opens the app. Deterministic: callers pass
// nowMs, nothing reads a clock, validation never throws.
//
// Rules:
//   - Apps validated/deduped like R3 (cap 128, unknown
//     icon -> "star"). recordLaunch(name, nowMs) keeps
//     a capped event log (512); frecency score at time
//     t = sum over events of 0.5^((t-event)/halfLife)
//     (default half-life 7 days), so frequent AND recent
//     wins, and old habits fade instead of pinning the
//     grid forever. Future events (clock skew) count 1.
//   - recent(limit): last-launched first. frequent():
//     score first, ties by last launch then title.
//     suggested(): pinned first (pin order), then
//     frecency, then never-launched in list order.
//   - Folders: named groups (cap 32, 64 apps each, an
//     app lives in at most one folder). Top-level grid
//     order is explicit: unfiled apps and folders in
//     one list, moveItem() reorders it, filing an app
//     removes it from the top level, unfiling appends
//     it back, deleting a folder returns its apps.
//   - view(nowMs, cols, rowsPerPage): top-level items
//     paged row-major; openFolder()/folderView() for
//     the folder page. search(q, nowMs): multi-token
//     ranked like R3 plus a small frecency boost, and
//     a folder-title match surfaces its apps.
//   - snapshot()/restore(): events, pins, folders and
//     order (host persists); restore validates and
//     drops unknowns with errors, never throws.
var LauncherGridModel = (function () {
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
  var MAX_APPS = 128, MAX_EVENTS = 512, MAX_FOLDERS = 32;
  var MAX_PER_FOLDER = 64;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s.length > max ? s.slice(0, max) : s;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fb) {
    var n = Number(v);
    return isFinite(n) ? n : fb;
  }
  // isIcon: reports whether a value is a valid icon name.
  function isIcon(n) {
    for (var i = 0; i < ICONS.length; i++)
      if (ICONS[i] === n) return true;
    return false;
  }

  // createLauncherGrid: creates the launcher grid model with validated
  // state and intents.
  function createLauncherGrid(opts) {
    opts = opts || {};
    var halfLife = Math.max(1000,
      num(opts.halfLifeMs, 7 * 24 * 3600 * 1000));
    var apps = [], byName = {};
    var src = opts.apps || [];
    for (var i = 0; i < src.length && apps.length < MAX_APPS;
         i++) {
      var a = src[i];
      if (!a || typeof a.name !== "string" || !a.name ||
          byName[a.name]) continue;
      var app = { name: a.name,
        title: clean(a.title || a.name, 64),
        desc: clean(a.desc, 120),
        keywords: clean(a.keywords, 120),
        icon: isIcon(a.icon) ? a.icon : "star" };
      byName[app.name] = app;
      apps.push(app);
    }
    var events = [];      // {name, atMs} oldest first
    var counts = {}, lastAt = {};
    var pins = [];        // app names, pin order
    var folders = [], folderById = {};
    var order = [];       // top level: {kind, id}
    var openId = null;
    var listeners = [];
    for (var j = 0; j < apps.length; j++)
      order.push({ kind: "app", id: apps[j].name });

    // emit: notifies subscribers of a state change.
    function emit(ev) {
      for (var k = 0; k < listeners.length; k++) {
        try { listeners[k](ev); } catch (e) { /* host */ }
      }
    }
    // folderOf: returns the folder of.
    function folderOf(name) {
      for (var k = 0; k < folders.length; k++)
        if (folders[k].apps.indexOf(name) >= 0)
          return folders[k];
      return null;
    }
    // score: returns the score.
    function score(name, nowMs) {
      var s = 0;
      for (var k = 0; k < events.length; k++) {
        if (events[k].name !== name) continue;
        var age = Math.max(0, nowMs - events[k].atMs);
        s += Math.pow(0.5, age / halfLife);
      }
      return s;
    }
    // decorate: returns the decorate.
    function decorate(app, nowMs) {
      return { kind: "app", name: app.name,
        title: app.title, desc: app.desc, icon: app.icon,
        pinned: pins.indexOf(app.name) >= 0,
        launches: counts[app.name] || 0,
        lastAtMs: lastAt[app.name] == null
          ? null : lastAt[app.name],
        score: Math.round(score(app.name, nowMs) * 1000) /
          1000,
        folderId: folderOf(app.name)
          ? folderOf(app.name).id : null };
    }
    // ranked: returns the ranked.
    function ranked(nowMs, mode) {
      var out = [];
      for (var k = 0; k < apps.length; k++) {
        if ((counts[apps[k].name] || 0) > 0)
          out.push(decorate(apps[k], nowMs));
      }
      out.sort(function (x, y) {
        if (mode === "recent") {
          if (y.lastAtMs !== x.lastAtMs)
            return y.lastAtMs - x.lastAtMs;
        } else if (y.score !== x.score) {
          return y.score - x.score;
        } else if (y.lastAtMs !== x.lastAtMs) {
          return y.lastAtMs - x.lastAtMs;
        }
        return x.title < y.title ? -1 :
          (x.title > y.title ? 1 : 0);
      });
      return out;
    }
    // topItems: returns the top items.
    function topItems(nowMs) {
      var out = [];
      for (var k = 0; k < order.length; k++) {
        var it = order[k];
        if (it.kind === "app" && byName[it.id]) {
          out.push(decorate(byName[it.id], nowMs));
        } else if (it.kind === "folder" &&
                   folderById[it.id]) {
          var f = folderById[it.id];
          out.push({ kind: "folder", id: f.id,
            title: f.title, icon: "folder",
            count: f.apps.length,
            preview: f.apps.slice(0, 4).map(
              function (n) {
                return { name: n, title: byName[n].title,
                  icon: byName[n].icon };
              }) });
        }
      }
      return out;
    }
    // removeFromOrder: removes the from order.
    function removeFromOrder(kind, id) {
      for (var k = 0; k < order.length; k++) {
        if (order[k].kind === kind && order[k].id === id) {
          order.splice(k, 1);
          return;
        }
      }
    }

    var model = {
      // apps: returns the apps.
      apps: function (nowMs) {
        return apps.map(function (a) {
          return decorate(a, num(nowMs, 0));
        });
      },
      // Record + return the launch intent. Unknown app:
      // refused, nothing recorded (never guess).
      recordLaunch: function (name, nowMs, via) {
        if (!byName[name])
          return { ok: false, reason: "unknown-app" };
        var at = num(nowMs, 0);
        events.push({ name: name, atMs: at });
        while (events.length > MAX_EVENTS) events.shift();
        counts[name] = (counts[name] || 0) + 1;
        if (lastAt[name] == null || at > lastAt[name])
          lastAt[name] = at;
        var intent = { type: "launch", name: name,
          title: byName[name].title,
          via: clean(via || "grid", 32) };
        emit(intent);
        return { ok: true, intent: intent,
          launches: counts[name] };
      },
      // score: returns the score.
      score: function (name, nowMs) {
        return byName[name]
          ? Math.round(score(name, num(nowMs, 0)) * 1000) /
            1000
          : null;
      },
      // recent: returns the recent.
      recent: function (limit, nowMs) {
        var n = Math.max(0, Math.floor(num(limit, 8)));
        return ranked(num(nowMs, 0), "recent").slice(0, n);
      },
      // frequent: returns the frequent.
      frequent: function (limit, nowMs) {
        var n = Math.max(0, Math.floor(num(limit, 8)));
        return ranked(num(nowMs, 0), "frequent").slice(0, n);
      },
      // suggested: returns the suggested.
      suggested: function (limit, nowMs) {
        var at = num(nowMs, 0);
        var seen = {}, out = [];
        var i2, d;
        for (i2 = 0; i2 < pins.length; i2++) {
          if (byName[pins[i2]] && !seen[pins[i2]]) {
            seen[pins[i2]] = true;
            out.push(decorate(byName[pins[i2]], at));
          }
        }
        var freq = ranked(at, "frequent");
        for (i2 = 0; i2 < freq.length; i2++) {
          if (!seen[freq[i2].name]) {
            seen[freq[i2].name] = true;
            out.push(freq[i2]);
          }
        }
        for (i2 = 0; i2 < apps.length; i2++) {
          if (!seen[apps[i2].name]) {
            seen[apps[i2].name] = true;
            d = decorate(apps[i2], at);
            out.push(d);
          }
        }
        return out.slice(0,
          Math.max(0, Math.floor(num(limit, 8))));
      },
      // pin: pins.
      pin: function (name) {
        if (!byName[name])
          return { ok: false, reason: "unknown-app" };
        if (pins.indexOf(name) < 0) pins.push(name);
        return { ok: true, pins: pins.slice(0) };
      },
      // unpin: unpins.
      unpin: function (name) {
        var at = pins.indexOf(name);
        if (at >= 0) pins.splice(at, 1);
        return { ok: true, pins: pins.slice(0) };
      },
      // createFolder: creates the folder model with validated state and
      // intents.
      createFolder: function (id, title, appNames) {
        id = clean(id, 48);
        if (!id) return { ok: false, reason: "bad-id" };
        if (folderById[id])
          return { ok: false, reason: "duplicate-folder" };
        if (folders.length >= MAX_FOLDERS)
          return { ok: false, reason: "folder-cap" };
        var f = { id: id,
          title: clean(title || id, 48), apps: [] };
        folders.push(f);
        folderById[id] = f;
        order.push({ kind: "folder", id: id });
        var skipped = [];
        var names = appNames || [];
        for (var k = 0; k < names.length; k++) {
          var r = model.moveToFolder(names[k], id);
          if (!r.ok) skipped.push(names[k]);
        }
        emit({ type: "folder-created", id: id });
        return { ok: true, folder: model.folderView(id, 0),
          skipped: skipped };
      },
      // renameFolder: renames the folder.
      renameFolder: function (id, title) {
        var f = folderById[id];
        if (!f) return { ok: false, reason: "unknown-folder" };
        var t = clean(title, 48);
        if (!t) return { ok: false, reason: "bad-title" };
        f.title = t;
        return { ok: true, id: id, title: t };
      },
      // deleteFolder: deletes the folder.
      deleteFolder: function (id) {
        var f = folderById[id];
        if (!f) return { ok: false, reason: "unknown-folder" };
        var freed = f.apps.slice(0);
        folders.splice(folders.indexOf(f), 1);
        delete folderById[id];
        removeFromOrder("folder", id);
        for (var k = 0; k < freed.length; k++)
          order.push({ kind: "app", id: freed[k] });
        if (openId === id) openId = null;
        emit({ type: "folder-deleted", id: id });
        return { ok: true, freed: freed };
      },
      // folderId null unfiles (app returns to top level).
      moveToFolder: function (name, folderId) {
        if (!byName[name])
          return { ok: false, reason: "unknown-app" };
        var cur = folderOf(name);
        if (folderId == null) {
          if (!cur) return { ok: true, folderId: null };
          cur.apps.splice(cur.apps.indexOf(name), 1);
          order.push({ kind: "app", id: name });
          return { ok: true, folderId: null };
        }
        var f = folderById[folderId];
        if (!f) return { ok: false, reason: "unknown-folder" };
        if (cur === f) return { ok: true, folderId: folderId };
        if (f.apps.length >= MAX_PER_FOLDER)
          return { ok: false, reason: "folder-full" };
        if (cur) cur.apps.splice(cur.apps.indexOf(name), 1);
        else removeFromOrder("app", name);
        f.apps.push(name);
        return { ok: true, folderId: folderId };
      },
      // Reorder within a folder (host drag).
      moveInFolder: function (folderId, name, toIndex) {
        var f = folderById[folderId];
        if (!f) return { ok: false, reason: "unknown-folder" };
        var from = f.apps.indexOf(name);
        if (from < 0) return { ok: false, reason: "not-in-folder" };
        f.apps.splice(from, 1);
        var to = Math.max(0, Math.min(f.apps.length,
          Math.floor(num(toIndex, f.apps.length))));
        f.apps.splice(to, 0, name);
        return { ok: true, apps: f.apps.slice(0) };
      },
      // Reorder the top-level grid (apps + folders).
      moveItem: function (kind, id, toIndex) {
        var from = -1;
        for (var k = 0; k < order.length; k++)
          if (order[k].kind === kind && order[k].id === id)
            from = k;
        if (from < 0) return { ok: false, reason: "unknown-item" };
        var it = order.splice(from, 1)[0];
        var to = Math.max(0, Math.min(order.length,
          Math.floor(num(toIndex, order.length))));
        order.splice(to, 0, it);
        return { ok: true,
          order: order.map(function (o) {
            return o.kind + ":" + o.id;
          }) };
      },
      // openFolder: opens the folder.
      openFolder: function (id) {
        if (!folderById[id])
          return { ok: false, reason: "unknown-folder" };
        openId = id;
        return { ok: true, folder: model.folderView(id, 0) };
      },
      // closeFolder: closes the folder.
      closeFolder: function () {
        var was = openId;
        openId = null;
        return { ok: true, closed: was };
      },
      // folderView: returns the folder view.
      folderView: function (id, nowMs) {
        var f = folderById[id];
        if (!f) return null;
        return { kind: "folder", id: f.id, title: f.title,
          open: openId === id,
          apps: f.apps.map(function (n) {
            return decorate(byName[n], num(nowMs, 0));
          }) };
      },
      // folders: returns the folders.
      folders: function () {
        return folders.map(function (f) {
          return { id: f.id, title: f.title,
            apps: f.apps.slice(0) };
        });
      },
      // Paged top-level grid, row-major.
      view: function (nowMs, cols, rowsPerPage) {
        var c = Math.max(1, Math.min(12,
          Math.floor(num(cols, 6)) || 6));
        var rows = Math.max(1, Math.min(12,
          Math.floor(num(rowsPerPage, 4)) || 4));
        var items = topItems(num(nowMs, 0));
        var per = c * rows, pages = [];
        for (var k = 0; k < items.length; k += per)
          pages.push(items.slice(k, k + per));
        if (!pages.length) pages.push([]);
        return { cols: c, rowsPerPage: rows, perPage: per,
          pageCount: pages.length, pages: pages,
          openFolder: openId
            ? model.folderView(openId, nowMs) : null };
      },
      // Multi-token search (R3 ranking) + frecency boost;
      // folder title match surfaces the folder's apps.
      search: function (query, nowMs) {
        var at = num(nowMs, 0);
        var tokens = clean(query, 128).toLowerCase()
          .split(/\s+/).filter(function (t) {
            return t.length > 0;
          });
        if (!tokens.length) return model.suggested(12, at);
        var out = [];
        for (var k = 0; k < apps.length; k++) {
          var a = apps[k];
          var f = folderOf(a.name);
          var title = a.title.toLowerCase();
          var hay = title + " " + a.name.toLowerCase() +
            " " + a.desc.toLowerCase() + " " +
            a.keywords.toLowerCase() + " " +
            (f ? f.title.toLowerCase() : "");
          var s = 0, ok = true;
          for (var t = 0; t < tokens.length; t++) {
            if (hay.indexOf(tokens[t]) < 0) { ok = false; break; }
            if (title.indexOf(tokens[t]) === 0) s += 4;
            else if (a.name.toLowerCase()
                       .indexOf(tokens[t]) === 0) s += 3;
            else if (title.indexOf(tokens[t]) >= 0) s += 2;
            else s += 1;
          }
          if (ok) {
            var d = decorate(a, at);
            d.rank = s + Math.min(2, d.score / 4);
            out.push(d);
          }
        }
        out.sort(function (x, y) {
          return y.rank - x.rank ||
            (x.title < y.title ? -1 :
             (x.title > y.title ? 1 : 0));
        });
        return out;
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { events: events.slice(0), pins: pins.slice(0),
          folders: model.folders(),
          order: order.map(function (o) {
            return { kind: o.kind, id: o.id };
          }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [];
        events = []; counts = {}; lastAt = {};
        pins = []; folders = []; folderById = {};
        order = []; openId = null;
        var evs = snap.events || [];
        for (var k = 0; k < evs.length; k++) {
          var e = evs[k];
          if (!e || !byName[e.name] ||
              !isFinite(Number(e.atMs))) {
            errors.push("bad-event");
            continue;
          }
          events.push({ name: e.name, atMs: Number(e.atMs) });
          counts[e.name] = (counts[e.name] || 0) + 1;
          if (lastAt[e.name] == null ||
              Number(e.atMs) > lastAt[e.name])
            lastAt[e.name] = Number(e.atMs);
        }
        while (events.length > MAX_EVENTS) events.shift();
        var ps = snap.pins || [];
        for (k = 0; k < ps.length; k++) {
          if (byName[ps[k]] && pins.indexOf(ps[k]) < 0)
            pins.push(ps[k]);
          else errors.push("bad-pin:" + ps[k]);
        }
        var fs = snap.folders || [];
        for (k = 0; k < fs.length; k++) {
          var r = model.createFolder(fs[k] && fs[k].id,
            fs[k] && fs[k].title, []);
          if (!r.ok) { errors.push("bad-folder"); continue; }
          // names: returns the names.
          var names = (fs[k] && fs[k].apps) || [];
          for (var m = 0; m < names.length; m++) {
            if (!model.moveToFolder(names[m], fs[k].id).ok)
              errors.push("bad-folder-app:" + names[m]);
          }
        }
        // Saved order wins where still valid; anything it
        // missed (new app/folder) appends in current order.
        var saved = snap.order || [], placed = {};
        var next = [];
        for (k = 0; k < saved.length; k++) {
          var o = saved[k];
          var key = o && o.kind + ":" + o.id;
          var valid = o && ((o.kind === "app" &&
              byName[o.id] && !folderOf(o.id)) ||
            (o.kind === "folder" && folderById[o.id]));
          if (valid && !placed[key]) {
            placed[key] = true;
            next.push({ kind: o.kind, id: o.id });
          } else if (o) errors.push("bad-order:" + key);
        }
        for (k = 0; k < order.length; k++) {
          var key2 = order[k].kind + ":" + order[k].id;
          if (!placed[key2]) next.push(order[k]);
        }
        for (k = 0; k < apps.length; k++) {
          if (!folderOf(apps[k].name) &&
              !placed["app:" + apps[k].name])
            next.push({ kind: "app", id: apps[k].name });
        }
        order = next;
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
    return model;
  }

  return { createLauncherGrid: createLauncherGrid };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = LauncherGridModel;
if (typeof globalThis !== "undefined")
  globalThis.LauncherGridModel = LauncherGridModel;
