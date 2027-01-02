// Dynamic dock model (rustos UI R1): pure JS, no host, no DOM.
//
// the maintainer's paradigm (2026-12-21): a left vertical dock owned by
// the OS whose icons are published by the active app (Pluto
// bookmarks, a paint app's brushes, risky console/debug,
// RustyIDE designer/code). Switching the active app swaps the
// whole dock content. An app that published nothing -- or a
// host with no OS dock at all -- falls back to in-app icons,
// so the same affordances exist off rustos.
//
// This file is the state machine only. It runs unchanged in
// node (tests: shell-models.test.mjs) and in tok-js (ES5:
// var/function, no classes/arrows/template literals), and is
// the contract a Rust host mirrors. Rendering lives in
// dock.js/dock.tui (self-contained mirror: components cannot
// require() this file -- the prelude has no module loader --
// so caps/ids/tooltip rules are duplicated there on purpose
// and must be kept in sync with the constants below).
//
// Ownership / host seam:
// - The OS/host owns: which app is active (focus), painting
//   the dock column + floating tooltips, edge auto-hide, and
//   routing a click intent back to the owning app.
// - An app owns its icon list; it publishes via
//   shell.publishDock(icons) (prelude.js), which queues a
//   "publish-dock" shell action carrying JSON. The current
//   runtime host does not implement that action yet: it logs
//   "unknown shell action" and drops it. Nothing here fakes
//   delivery -- publish() below is what the host runs when it
//   does implement it, and in-app fallback covers the gap.
//   runtime-host-harness.js (0.99.8) simulates that host
//   branch in the sandbox only; it is not the runtime.
// - Clicks are intents, never direct calls into the app:
//   click(id) -> {type:"dock-click", app, id,
//   dispatchId:"dock:<app>:<id>"}. The host dispatches that
//   id to the owning component (same door as __rtDispatch).
//
// Icon shape (input): {id, title, desc?, icon?, badge?,
// disabled?, active?}. `icon` must be a tok-ui fixed-set name
// (unknown names are a .tui compile error, so they are
// normalised to "star" here with an error note, never passed
// through). Validation never throws: bad entries are dropped
// with a reason in result.errors, good entries still land.
var DockModel = (function () {
  var CAPS = {
    maxIcons: 24,      // per app; excess dropped, counted
    maxApps: 32,       // published apps remembered
    maxId: 64,
    maxTitle: 48,
    maxDesc: 120,
    maxBadge: 8
  };
  // tok-ui fixed icon set (SPEC.md); unknown = compile error.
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
  var ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

  // Bright & Cool dock tokens (SPEC.md design tokens).
  var TOKENS = {
    surface: "#23232C", raised: "#2E2E38",
    titlebar: "#4B0082", active: "#3C40C6",
    hover: "#8F00FF", highlight: "#40E0D0",
    focusRing: "#2EB8A8", outline: "#737382",
    text: "#FFFFFF", muted: "#BEBEC9", danger: "#E5484D"
  };

  // Shell fallback: what the dock shows when the active app
  // published nothing. Same apps as taskbar.js.
  var DEFAULT_FALLBACK = [
    { id: "launcher", title: "Apps", desc: "Open the launcher",
      icon: "home" },
    { id: "files", title: "Files", desc: "Browse files",
      icon: "folder" },
    { id: "terminal", title: "Terminal", desc: "Shell",
      icon: "term" },
    { id: "settings", title: "Settings",
      desc: "Agents and grants", icon: "gear" }
  ];

  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    if (s.length > max) s = s.slice(0, max);
    return s;
  }
  // validId: reports whether an id is well-formed.
  function validId(id) {
    return typeof id === "string" && id.length > 0 &&
      id.length <= CAPS.maxId && ID_RE.test(id);
  }
  // isIcon: reports whether a value is a valid icon name.
  function isIcon(name) {
    for (var i = 0; i < ICONS.length; i++)
      if (ICONS[i] === name) return true;
    return false;
  }

  // Normalise one icon; returns {icon} or {error}.
  function normalizeIcon(raw) {
    if (!raw || typeof raw !== "object")
      return { error: "icon is not an object" };
    var id = typeof raw.id === "string" ? raw.id : "";
    if (!validId(id))
      return { error: "bad icon id: " + String(raw.id) };
    var title = cleanText(raw.title, CAPS.maxTitle);
    if (!title)
      return { error: "icon " + id + " has no title" };
    var icon = { id: id, title: title,
      desc: cleanText(raw.desc, CAPS.maxDesc),
      icon: "star", badge: cleanText(raw.badge, CAPS.maxBadge),
      disabled: !!raw.disabled, active: !!raw.active };
    var note = null;
    if (raw.icon != null && raw.icon !== "") {
      if (isIcon(raw.icon)) icon.icon = raw.icon;
      else note = "icon " + id + ": unknown icon name " +
        String(raw.icon) + ", using star";
    }
    return { icon: icon, error: note };
  }

  // Validate a whole published list. First duplicate wins;
  // order is the app's order (dock order is meaningful).
  function validateIcons(list, maxIcons) {
    var cap = maxIcons || CAPS.maxIcons;
    var out = { icons: [], errors: [], dropped: 0 };
    if (!Array.isArray(list)) {
      out.errors.push("icons is not a list");
      return out;
    }
    var seen = {};
    for (var i = 0; i < list.length; i++) {
      var r = normalizeIcon(list[i]);
      if (!r.icon) { out.errors.push(r.error); out.dropped++; continue; }
      if (r.error) out.errors.push(r.error);
      if (seen[r.icon.id]) {
        out.errors.push("duplicate icon id: " + r.icon.id);
        out.dropped++;
        continue;
      }
      if (out.icons.length >= cap) {
        out.dropped++;
        continue;
      }
      seen[r.icon.id] = true;
      out.icons.push(r.icon);
    }
    if (out.dropped > 0 && list.length > cap)
      out.errors.push("dock capped at " + cap + " icons (" +
        out.dropped + " dropped)");
    return out;
  }

  // tooltipFor: returns the tooltip for.
  function tooltipFor(icon) {
    if (!icon) return "";
    return icon.desc ? icon.title + " - " + icon.desc
                     : icon.title;
  }
  // copyIcon: copies the icon.
  function copyIcon(icon, app) {
    return { id: icon.id, title: icon.title, desc: icon.desc,
      icon: icon.icon, badge: icon.badge,
      disabled: icon.disabled, active: icon.active,
      tooltip: tooltipFor(icon),
      dispatchId: "dock:" + app + ":" + icon.id };
  }
  // copyList: copies the list.
  function copyList(icons, app) {
    var out = [];
    for (var i = 0; i < icons.length; i++)
      out.push(copyIcon(icons[i], app));
    return out;
  }

  // createDock: creates the dock model with validated state and intents.
  function createDock(opts) {
    opts = opts || {};
    var maxIcons = opts.maxIcons || CAPS.maxIcons;
    var maxApps = opts.maxApps || CAPS.maxApps;
    var apps = {};        // app id -> [normalised icons]
    var appOrder = [];    // publish order, for cap eviction
    var active = null;    // active app id, or null
    var editing = false;
    var osDock = opts.osDock !== false; // host has an OS dock
    var listeners = [];
    var fb = validateIcons(
      opts.fallbackIcons || DEFAULT_FALLBACK, maxIcons);
    var fallback = fb.icons;

    // emit: notifies subscribers of a state change.
    function emit(type, app, extra) {
      var ev = { type: type, app: app || null };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* listener's bug */ }
      }
    }

    var dock = {
      // Replace an app's whole icon set atomically. A bad app
      // id / non-list keeps the previous set (ok:false).
      publish: function (app, icons) {
        if (!validId(app))
          return { ok: false, errors: ["bad app id: " +
            String(app)], icons: [], dropped: 0 };
        if (!Array.isArray(icons))
          return { ok: false, errors: ["icons is not a list"],
            icons: dock.iconsFor(app), dropped: 0 };
        var r = validateIcons(icons, maxIcons);
        if (!apps[app]) {
          appOrder.push(app);
          // Cap remembered apps: evict oldest non-active.
          while (appOrder.length > maxApps) {
            var evicted = null;
            for (var i = 0; i < appOrder.length; i++) {
              if (appOrder[i] !== active &&
                  appOrder[i] !== app) {
                evicted = appOrder.splice(i, 1)[0];
                break;
              }
            }
            if (!evicted) break;
            delete apps[evicted];
            emit("evict", evicted);
          }
        }
        apps[app] = r.icons;
        emit("publish", app, { count: r.icons.length });
        return { ok: true, errors: r.errors,
          icons: copyList(r.icons, app), dropped: r.dropped };
      },
      // unpublish: returns the unpublish.
      unpublish: function (app) {
        if (!apps[app]) return false;
        delete apps[app];
        var at = appOrder.indexOf(app);
        if (at >= 0) appOrder.splice(at, 1);
        emit("unpublish", app);
        return true;
      },
      // Focus changed: dock content swaps to this app's set
      // (or fallback if it published nothing). null = desktop.
      setActive: function (app) {
        active = validId(app) ? app : null;
        editing = false; // edit mode never leaks across apps
        emit("active", active);
        return dock.view();
      },
      // activeApp: returns the active app.
      activeApp: function () { return active; },
      // publishedApps: returns the published apps.
      publishedApps: function () { return appOrder.slice(0); },
      // iconsFor: returns the icons for.
      iconsFor: function (app) {
        return apps[app] ? copyList(apps[app], app) : [];
      },
      // setFallback: sets the fallback.
      setFallback: function (icons) {
        var r = validateIcons(icons, maxIcons);
        if (Array.isArray(icons)) fallback = r.icons;
        emit("fallback", null, { count: fallback.length });
        return { ok: Array.isArray(icons),
          errors: r.errors, icons: copyList(fallback, "shell"),
          dropped: r.dropped };
      },
      // setOsDock: sets the os dock.
      setOsDock: function (present) {
        osDock = !!present;
        emit("os-dock", null, { present: osDock });
        return osDock;
      },
      // hasOsDock: reports whether it has os dock.
      hasOsDock: function () { return osDock; },

      // What the OS dock column shows right now.
      view: function () {
        if (active && apps[active])
          return { app: active, source: "app", editing: editing,
            icons: copyList(apps[active], active) };
        if (fallback.length)
          return { app: active, source: "fallback",
            editing: editing,
            icons: copyList(fallback, active || "shell") };
        return { app: active, source: "empty",
          editing: editing, icons: [] };
      },
      // What an app renders inside itself. With an OS dock
      // the app renders nothing (visible:false); without one
      // it shows its own published set, else the fallback.
      inAppView: function (app) {
        if (osDock)
          return { app: app, source: "os", visible: false,
            editing: editing, icons: [] };
        if (apps[app])
          return { app: app, source: "app", visible: true,
            editing: editing, icons: copyList(apps[app], app) };
        return { app: app, source: "fallback", visible: true,
          editing: editing,
          icons: copyList(fallback, app || "shell") };
      },

      // setEditing: sets the editing.
      setEditing: function (on) {
        editing = !!on;
        emit("editing", active, { editing: editing });
        return editing;
      },
      // editing: returns the editing.
      editing: function () { return editing; },

      // Edit-mode mutations on a named app's set (the dock
      // component edits the active app; the model does not
      // require editing mode, the view gates the buttons).
      addIcon: function (app, raw, index) {
        if (!validId(app))
          return { ok: false, errors: ["bad app id"] };
        var r = normalizeIcon(raw);
        if (!r.icon) return { ok: false, errors: [r.error] };
        var list = apps[app] || (apps[app] = [],
          appOrder.push(app), apps[app]);
        for (var i = 0; i < list.length; i++)
          if (list[i].id === r.icon.id)
            return { ok: false,
              errors: ["duplicate icon id: " + r.icon.id] };
        if (list.length >= maxIcons)
          return { ok: false,
            errors: ["dock capped at " + maxIcons + " icons"] };
        var at = (typeof index === "number" && index >= 0 &&
          index <= list.length) ? Math.floor(index)
          : list.length;
        list.splice(at, 0, r.icon);
        emit("add", app, { id: r.icon.id });
        return { ok: true, errors: r.error ? [r.error] : [],
          icons: copyList(list, app) };
      },
      // removeIcon: removes the icon.
      removeIcon: function (app, id) {
        var list = apps[app];
        if (!list) return false;
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === id) {
            list.splice(i, 1);
            emit("remove", app, { id: id });
            return true;
          }
        }
        return false;
      },
      // moveIcon: moves the icon.
      moveIcon: function (app, id, toIndex) {
        var list = apps[app];
        if (!list) return false;
        var from = -1;
        for (var i = 0; i < list.length; i++)
          if (list[i].id === id) from = i;
        if (from < 0) return false;
        var to = Math.max(0, Math.min(list.length - 1,
          Math.floor(Number(toIndex) || 0)));
        var item = list.splice(from, 1)[0];
        list.splice(to, 0, item);
        emit("move", app, { id: id, from: from, to: to });
        return true;
      },
      // updateIcon: updates the icon.
      updateIcon: function (app, id, patch) {
        var list = apps[app];
        if (!list || !patch) return { ok: false,
          errors: ["no such app or patch"] };
        for (var i = 0; i < list.length; i++) {
          if (list[i].id !== id) continue;
          var merged = { id: id,
            title: patch.title != null ? patch.title
              : list[i].title,
            desc: patch.desc != null ? patch.desc
              : list[i].desc,
            icon: patch.icon != null ? patch.icon
              : list[i].icon,
            badge: patch.badge != null ? patch.badge
              : list[i].badge,
            disabled: patch.disabled != null ? patch.disabled
              : list[i].disabled,
            active: patch.active != null ? patch.active
              : list[i].active };
          var r = normalizeIcon(merged);
          if (!r.icon) return { ok: false, errors: [r.error] };
          list[i] = r.icon;
          emit("update", app, { id: id });
          return { ok: true,
            errors: r.error ? [r.error] : [],
            icons: copyList(list, app) };
        }
        return { ok: false, errors: ["no icon: " + id] };
      },

      // Click dispatch: intent for the host to route, or null
      // (unknown / disabled / editing -- edit-mode clicks hit
      // remove/add, never the app, chrome-dock precedent).
      click: function (id) {
        if (editing) return null;
        var v = dock.view();
        for (var i = 0; i < v.icons.length; i++) {
          if (v.icons[i].id !== id) continue;
          if (v.icons[i].disabled) return null;
          var intent = { type: "dock-click", app: v.app,
            source: v.source, id: id,
            dispatchId: v.icons[i].dispatchId };
          emit("click", v.app, { id: id });
          return intent;
        }
        return null;
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var out = { active: active, editing: editing,
          osDock: osDock, apps: {},
          fallback: copyList(fallback, "shell") };
        for (var i = 0; i < appOrder.length; i++)
          out.apps[appOrder[i]] =
            copyList(apps[appOrder[i]], appOrder[i]);
        return out;
      },
      // Snapshot restore (0.99.9): replaces published
      // sets + fallback + active + osDock, re-validated
      // through the same icon rules as publish() (caps,
      // duplicate ids, unknown icons -> star). Editing
      // is transient and never restores (setActive rule).
      // Bad app ids / non-list sets are dropped and
      // counted, never thrown; snapshot tooltip/
      // dispatchId fields are recomputed, not trusted.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        var errors = [], dropped = 0;
        var nextApps = {}, nextOrder = [];
        // rawApps: returns the raw apps.
        var rawApps = (snap.apps &&
          typeof snap.apps === "object" &&
          !Array.isArray(snap.apps)) ? snap.apps : {};
        for (var app in rawApps) {
          if (!Object.prototype.hasOwnProperty.call(
              rawApps, app)) continue;
          if (!validId(app) ||
              !Array.isArray(rawApps[app])) {
            errors.push("bad app set: " + app);
            dropped++;
            continue;
          }
          if (nextOrder.length >= maxApps) {
            errors.push("dock capped at " + maxApps +
              " apps (" + app + " dropped)");
            dropped++;
            continue;
          }
          var r = validateIcons(rawApps[app], maxIcons);
          errors = errors.concat(r.errors);
          dropped += r.dropped;
          nextApps[app] = r.icons;
          nextOrder.push(app);
        }
        apps = nextApps;
        appOrder = nextOrder;
        if (Array.isArray(snap.fallback)) {
          var fb = validateIcons(snap.fallback,
            maxIcons);
          fallback = fb.icons;
          errors = errors.concat(fb.errors);
          dropped += fb.dropped;
        }
        active = validId(snap.active) ? snap.active
          : null;
        if (snap.osDock !== undefined)
          osDock = !!snap.osDock;
        editing = false;
        emit("restore", active,
          { count: appOrder.length });
        return { ok: true, apps: appOrder.length,
          dropped: dropped, errors: errors,
          snapshot: dock.snapshot(), view: dock.view() };
      }
    };
    return dock;
  }

  return { createDock: createDock,
    validateIcons: validateIcons,
    normalizeIcon: normalizeIcon, tooltipFor: tooltipFor,
    validId: validId, CAPS: CAPS, ICONS: ICONS,
    TOKENS: TOKENS, DEFAULT_FALLBACK: DEFAULT_FALLBACK };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DockModel;
if (typeof globalThis !== "undefined")
  globalThis.DockModel = DockModel;
