// Workspaces + tiling shortcuts model (rustos UI R8):
// pure JS, ES5. The host WM owns windows; this owns which
// workspace each window is on and tile geometry,
// deterministically (no clock/DOM), so node tests and
// tok-js agree. It composes with wm-model.js: the host
// applies rects this returns to the WM.
//
// Rules:
//   - 1..9 workspaces (default 4), named, one active.
//     switchTo(index|name), next/prev wrap. Removing a
//     workspace moves its windows to the nearest survivor
//     and never removes the last one. Adding is capped.
//   - Windows register with a floating rect and a
//     workspace (default active). moveWindow(id, target,
//     {follow}) reassigns; follow also switches. Only
//     active-workspace windows are visible in view().
//   - tile(id, zone): left/right/top/bottom halves,
//     top-left/top-right/bottom-left/bottom-right
//     quarters (aliases tl/tr/bl/br), center (60%x70%),
//     maximize/full. First tile saves the floating rect
//     as restoreRect; re-tiling keeps the original.
//     untile()/restore() returns to it. Gap (default 8)
//     insets every tile; halves/quarters split the work
//     area exactly (right/bottom absorb rounding).
//   - setWorkArea() recomputes tiled rects and clamps
//     floating rects inside.
//   - handleShortcut(str, focusedId) is the key seam:
//       super+1..9            switch workspace
//       super+shift+1..9      move focused there
//       ctrl+alt+left/right   prev/next workspace
//       super+shift+left/right move focused prev/next
//       super+left/right      tile half
//       super+up              maximize
//       super+down            restore floating
//       super+u/i/j/k         quarters tl/tr/bl/br
//       super+c               center
//     Unknown/unbound returns null (not ours). Results
//     are intents the host applies: {type, ...}.
//   - Validation never throws: bad ids/zones/targets
//     return false/null, rects clamp to >= 40x40.
var WorkspacesModel = (function () {
  var MAX_WORKSPACES = 9;
  var ZONES = {
    left: "left", right: "right", top: "top",
    bottom: "bottom", center: "center",
    maximize: "maximize", full: "maximize",
    "top-left": "top-left", tl: "top-left",
    "top-right": "top-right", tr: "top-right",
    "bottom-left": "bottom-left", bl: "bottom-left",
    "bottom-right": "bottom-right", br: "bottom-right"
  };
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // cleanId: returns the clean id.
  function cleanId(v) {
    if (typeof v !== "string") return null;
    var s = v.replace(/[\x00-\x1f\x7f]/g, "").trim();
    return s && s.length <= 64 ? s : null;
  }
  // copyRect: copies the rect.
  function copyRect(r) {
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  }

  // createWorkspaces: creates the workspaces model with validated state
  // and intents.
  function createWorkspaces(opts) {
    opts = opts || {};
    var gap = clamp(Math.floor(num(opts.gap, 8)), 0, 64);
    var work = {
      x: num(opts.workArea && opts.workArea.x, 0),
      y: num(opts.workArea && opts.workArea.y, 0),
      w: Math.max(200, num(opts.workArea && opts.workArea.w,
        1280)),
      h: Math.max(200, num(opts.workArea && opts.workArea.h,
        800))
    };
    var names = [];
    if (Array.isArray(opts.names)) {
      for (var i = 0; i < opts.names.length &&
           names.length < MAX_WORKSPACES; i++) {
        var n = cleanId(String(opts.names[i]));
        if (n && names.indexOf(n) < 0) names.push(n);
      }
    }
    var count = clamp(Math.floor(num(opts.count,
      names.length || 4)) || 4, 1, MAX_WORKSPACES);
    while (names.length < count)
      names.push(String(names.length + 1));
    names = names.slice(0, count);

    var active = clamp(Math.floor(num(opts.active, 0)) || 0,
      0, names.length - 1);
    var wins = {};    // id -> record
    var order = [];   // registration order
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, extra) {
      var ev = { type: type, active: active };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // resolve: resolves.
    function resolve(target) {
      if (typeof target === "number") {
        var idx = Math.floor(target);
        return idx >= 0 && idx < names.length ? idx : -1;
      }
      if (typeof target === "string") {
        var at = names.indexOf(target);
        if (at >= 0) return at;
        var n = parseInt(target, 10);
        if (String(n) === target.trim() &&
            n >= 1 && n <= names.length) return n - 1;
      }
      return -1;
    }
    // clampRect: clamps the rect.
    function clampRect(r) {
      var w = clamp(Math.round(num(r.w, 480)), 40,
        Math.max(40, work.w));
      var h = clamp(Math.round(num(r.h, 320)), 40,
        Math.max(40, work.h));
      return {
        x: clamp(Math.round(num(r.x, work.x)),
          work.x, work.x + Math.max(0, work.w - w)),
        y: clamp(Math.round(num(r.y, work.y)),
          work.y, work.y + Math.max(0, work.h - h)),
        w: w, h: h
      };
    }
    // Tile rect for a zone in the current work area.
    function tileRect(zone) {
      var x = work.x, y = work.y, w = work.w, h = work.h;
      var halfW = Math.floor((w - gap * 3) / 2);
      var halfH = Math.floor((h - gap * 3) / 2);
      var rightX = x + gap * 2 + halfW;
      var rightW = w - gap * 3 - halfW;
      var bottomY = y + gap * 2 + halfH;
      var bottomH = h - gap * 3 - halfH;
      switch (zone) {
        case "left":
          return { x: x + gap, y: y + gap, w: halfW,
            h: h - gap * 2 };
        case "right":
          return { x: rightX, y: y + gap, w: rightW,
            h: h - gap * 2 };
        case "top":
          return { x: x + gap, y: y + gap,
            w: w - gap * 2, h: halfH };
        case "bottom":
          return { x: x + gap, y: bottomY,
            w: w - gap * 2, h: bottomH };
        case "top-left":
          return { x: x + gap, y: y + gap, w: halfW,
            h: halfH };
        case "top-right":
          return { x: rightX, y: y + gap, w: rightW,
            h: halfH };
        case "bottom-left":
          return { x: x + gap, y: bottomY, w: halfW,
            h: bottomH };
        case "bottom-right":
          return { x: rightX, y: bottomY, w: rightW,
            h: bottomH };
        case "center": {
          var cw = Math.floor(w * 0.6);
          var ch = Math.floor(h * 0.7);
          return { x: x + Math.floor((w - cw) / 2),
            y: y + Math.floor((h - ch) / 2),
            w: cw, h: ch };
        }
        default: // maximize
          return { x: x + gap, y: y + gap,
            w: w - gap * 2, h: h - gap * 2 };
      }
    }
    // pub: publishes a state-change notification.
    function pub(win) {
      return { id: win.id, title: win.title,
        workspace: win.workspace,
        visible: win.workspace === active,
        rect: copyRect(win.rect), tiled: win.tiled,
        restoreRect: win.restoreRect
          ? copyRect(win.restoreRect) : null };
    }

    var model = {
      // activeIndex: indexes the active.
      activeIndex: function () { return active; },
      // workspaceNames: returns the workspace names.
      workspaceNames: function () { return names.slice(); },
      // workArea: returns the work area.
      workArea: function () { return copyRect(work); },
      // tileRect: returns the tile rect.
      tileRect: function (zone) {
        var z = ZONES[zone];
        return z ? tileRect(z) : null;
      },

      // addWorkspace: adds the workspace.
      addWorkspace: function (name) {
        if (names.length >= MAX_WORKSPACES) return -1;
        var n = cleanId(name) ||
          String(names.length + 1);
        if (names.indexOf(n) >= 0) return -1;
        names.push(n);
        emit("workspace-add", { index: names.length - 1 });
        return names.length - 1;
      },
      // removeWorkspace: removes the workspace.
      removeWorkspace: function (target) {
        var idx = resolve(target);
        if (idx < 0 || names.length <= 1) return false;
        names.splice(idx, 1);
        var fallback = Math.min(idx, names.length - 1);
        for (var i = 0; i < order.length; i++) {
          var win = wins[order[i]];
          if (win.workspace === idx)
            win.workspace = fallback;
          else if (win.workspace > idx)
            win.workspace--;
        }
        if (active === idx) active = fallback;
        else if (active > idx) active--;
        emit("workspace-remove", { index: idx });
        return true;
      },
      // renameWorkspace: renames the workspace.
      renameWorkspace: function (target, name) {
        var idx = resolve(target);
        var n = cleanId(name);
        if (idx < 0 || !n) return false;
        var clash = names.indexOf(n);
        if (clash >= 0 && clash !== idx) return false;
        names[idx] = n;
        return true;
      },
      // switchTo: returns the switch to.
      switchTo: function (target) {
        var idx = resolve(target);
        if (idx < 0) return null;
        var from = active;
        active = idx;
        emit("workspace-switch", { from: from, to: idx });
        return { type: "workspace-switch", from: from,
          to: idx, name: names[idx] };
      },
      // next: returns the next entry.
      next: function () {
        return model.switchTo((active + 1) % names.length);
      },
      // prev: returns the prev.
      prev: function () {
        return model.switchTo(
          (active - 1 + names.length) % names.length);
      },

      // register: registers.
      register: function (id, rect, regOpts) {
        id = cleanId(id);
        if (!id) return null;
        regOpts = regOpts || {};
        var ws = regOpts.workspace !== undefined
          ? resolve(regOpts.workspace) : active;
        if (ws < 0) ws = active;
        var win = wins[id];
        if (!win) {
          win = { id: id, title: id, workspace: ws,
            rect: clampRect(rect || {}), tiled: "",
            restoreRect: null };
          wins[id] = win;
          order.push(id);
        } else {
          if (rect && !win.tiled)
            win.rect = clampRect(rect);
          win.workspace = ws;
        }
        if (typeof regOpts.title === "string" &&
            regOpts.title)
          win.title = regOpts.title
            .replace(/[\x00-\x1f\x7f]/g, "").slice(0, 80);
        return pub(win);
      },
      // remove: removes.
      remove: function (id) {
        id = cleanId(id);
        if (!id || !wins[id]) return false;
        delete wins[id];
        order.splice(order.indexOf(id), 1);
        return true;
      },
      // get: returns.
      get: function (id) {
        return wins[id] ? pub(wins[id]) : null;
      },
      // moveWindow: moves the window.
      moveWindow: function (id, target, moveOpts) {
        var win = wins[cleanId(id) || ""];
        var idx = resolve(target);
        if (!win || idx < 0) return null;
        var from = win.workspace;
        win.workspace = idx;
        var followed = !!(moveOpts && moveOpts.follow);
        if (followed) active = idx;
        emit("window-move-workspace",
          { id: win.id, from: from, to: idx });
        return { type: "window-move-workspace",
          id: win.id, from: from, to: idx,
          followed: followed };
      },
      // windowsOn: returns the windows on.
      windowsOn: function (target) {
        var idx = target === undefined
          ? active : resolve(target);
        if (idx < 0) return [];
        var out = [];
        for (var i = 0; i < order.length; i++) {
          var win = wins[order[i]];
          if (win.workspace === idx) out.push(pub(win));
        }
        return out;
      },

      // tile: returns the tile.
      tile: function (id, zone) {
        var win = wins[cleanId(id) || ""];
        var z = ZONES[zone];
        if (!win || !z) return null;
        if (!win.tiled) win.restoreRect = copyRect(win.rect);
        win.tiled = z;
        win.rect = tileRect(z);
        emit("window-tile", { id: win.id, zone: z });
        return { type: "window-tile", id: win.id,
          zone: z, rect: copyRect(win.rect),
          restoreRect: copyRect(win.restoreRect) };
      },
      // untile: returns the untile.
      untile: function (id) {
        var win = wins[cleanId(id) || ""];
        if (!win || !win.tiled) return null;
        win.tiled = "";
        if (win.restoreRect)
          win.rect = clampRect(win.restoreRect);
        win.restoreRect = null;
        emit("window-untile", { id: win.id });
        return { type: "window-untile", id: win.id,
          rect: copyRect(win.rect) };
      },
      // Host moved a floating window: track its rect
      // (tiled windows ignore until untiled).
      setRect: function (id, rect) {
        var win = wins[cleanId(id) || ""];
        if (!win || win.tiled || !rect) return false;
        win.rect = clampRect(rect);
        return true;
      },
      // setWorkArea: sets the work area.
      setWorkArea: function (rect) {
        if (!rect) return copyRect(work);
        work = {
          x: num(rect.x, work.x), y: num(rect.y, work.y),
          w: Math.max(200, num(rect.w, work.w)),
          h: Math.max(200, num(rect.h, work.h))
        };
        for (var i = 0; i < order.length; i++) {
          var win = wins[order[i]];
          win.rect = win.tiled
            ? tileRect(win.tiled) : clampRect(win.rect);
          if (win.restoreRect)
            win.restoreRect = clampRect(win.restoreRect);
        }
        emit("work-area", {});
        return copyRect(work);
      },

      // handleShortcut: handles the shortcut.
      // UI: workspaces element events.
      handleShortcut: function (shortcut, focusedId) {
        if (typeof shortcut !== "string") return null;
        var s = shortcut.toLowerCase().trim();
        var m = s.match(/^super\+([1-9])$/);
        if (m) return model.switchTo(Number(m[1]) - 1);
        m = s.match(/^super\+shift\+([1-9])$/);
        if (m) return model.moveWindow(focusedId,
          Number(m[1]) - 1);
        if (s === "ctrl+alt+right") return model.next();
        if (s === "ctrl+alt+left") return model.prev();
        if (s === "super+shift+right" ||
            s === "super+shift+left") {
          var win = wins[cleanId(focusedId) || ""];
          if (!win) return null;
          var dir = s === "super+shift+right" ? 1 : -1;
          // target: returns the target.
          var target = (win.workspace + dir +
            names.length) % names.length;
          return model.moveWindow(focusedId, target);
        }
        var tileKeys = {
          "super+left": "left", "super+right": "right",
          "super+up": "maximize", "super+c": "center",
          "super+u": "top-left", "super+i": "top-right",
          "super+j": "bottom-left",
          "super+k": "bottom-right"
        };
        if (tileKeys[s])
          return model.tile(focusedId, tileKeys[s]);
        if (s === "super+down")
          return model.untile(focusedId);
        return null;
      },
      // view: builds the read-only view of the current state.
      // UI: workspaces surface descriptor/view.
      view: function () {
        var spaces = [];
        for (var i = 0; i < names.length; i++) {
          spaces.push({ index: i, name: names[i],
            active: i === active,
            windows: model.windowsOn(i)
              .map(function (w) { return w.id; }) });
        }
        return { active: active, workspaces: spaces,
          windows: order.map(function (id) {
            return pub(wins[id]);
          }) };
      },
      // Snapshot (0.99.9 enriched, additive): view()
      // plus gap/workArea so restore rebuilds tile
      // geometry in the same area.
      snapshot: function () {
        var out = model.view();
        out.gap = gap;
        out.workArea = copyRect(work);
        return out;
      },
      // Snapshot restore (0.99.9): replaces names,
      // active index and window assignments,
      // re-validated (names cleaned/deduped/capped at
      // 9, duplicate window ids first wins, unknown
      // tile zones become floating, rects clamped,
      // tiled rects recomputed from the zone -- the
      // stored rect is never trusted over geometry).
      // A window naming a workspace past the restored
      // names lands on the active workspace. Note:
      // untile()/restoreRect semantics are untouched;
      // this restore(snap) is the persistence door.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        var dropped = 0;
        if (snap.gap !== undefined)
          gap = clamp(Math.floor(num(snap.gap, gap)),
            0, 64);
        if (snap.workArea &&
            typeof snap.workArea === "object") {
          work = {
            x: num(snap.workArea.x, work.x),
            y: num(snap.workArea.y, work.y),
            w: Math.max(200, num(snap.workArea.w,
              work.w)),
            h: Math.max(200, num(snap.workArea.h,
              work.h)) };
        }
        var nextNames = [];
        var rawSpaces = Array.isArray(snap.workspaces)
          ? snap.workspaces : [];
        for (var i = 0; i < rawSpaces.length &&
             nextNames.length < MAX_WORKSPACES; i++) {
          var entry = rawSpaces[i];
          var nm = cleanId(String(entry &&
            entry.name !== undefined ? entry.name
            : entry));
          if (nm && nextNames.indexOf(nm) < 0)
            nextNames.push(nm);
          else dropped++;
        }
        if (!nextNames.length) nextNames = names.slice();
        names = nextNames;
        active = clamp(Math.floor(num(snap.active, 0))
          || 0, 0, names.length - 1);
        var nextWins = {}, nextOrder = [];
        var rawWins = Array.isArray(snap.windows)
          ? snap.windows : [];
        for (var j = 0; j < rawWins.length; j++) {
          var raw = rawWins[j] || {};
          var id = cleanId(raw.id);
          if (!id || nextWins[id] ||
              nextOrder.length >= 512) {
            dropped++;
            continue;
          }
          var ws = Math.floor(num(raw.workspace,
            active));
          if (!(ws >= 0 && ws < names.length))
            ws = active;
          var zone = ZONES[raw.tiled] || "";
          var win = { id: id,
            title: typeof raw.title === "string" &&
              raw.title
              ? raw.title.replace(/[\x00-\x1f\x7f]/g, "")
                  .slice(0, 80) : id,
            workspace: ws,
            rect: clampRect(raw.rect || {}),
            tiled: zone,
            restoreRect: raw.restoreRect &&
              typeof raw.restoreRect === "object"
              ? clampRect(raw.restoreRect) : null };
          if (zone) {
            if (!win.restoreRect)
              win.restoreRect = copyRect(win.rect);
            win.rect = tileRect(zone);
          }
          nextWins[id] = win;
          nextOrder.push(id);
        }
        wins = nextWins;
        order = nextOrder;
        emit("workspace-restore", {});
        return { ok: true, workspaces: names.length,
          windows: nextOrder.length, dropped: dropped,
          snapshot: model.snapshot(),
          view: model.view() };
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

  return { createWorkspaces: createWorkspaces,
    MAX_WORKSPACES: MAX_WORKSPACES, ZONES: ZONES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WorkspacesModel;
if (typeof globalThis !== "undefined")
  globalThis.WorkspacesModel = WorkspacesModel;
