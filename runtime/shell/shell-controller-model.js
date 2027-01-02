// Shell controller integration model (rustos UI R9):
// pure JS, ES5. One event door for the R2/R6/R7/R8
// models so a host feeds pointer/keys/time in one place
// instead of wiring five models by hand and drifting.
//
// The host constructs the sub-models (wm-model.js,
// dock-visibility-model.js, window-switcher-model.js,
// workspaces-model.js, notifications-model.js) and hands
// the instances in -- this file require()s nothing, so it
// runs unchanged in node tests and tok-js. Any sub-model
// may be omitted; its routes then report unhandled.
//
// Contract:
//   - dispatch(event) is the unified door. Events:
//       {kind:"pointer-move"|"pointer-down"|"pointer-up"|
//             "pointer-leave"|"dblclick", x, y, nowMs}
//       {kind:"key", key:"alt-tab"|"super+2"|..., nowMs}
//       {kind:"tick", nowMs}
//       {kind:"open-window", id, rect, title, nowMs}
//       {kind:"close-window"|"focus-window", id, nowMs}
//       {kind:"notify", notification:{...}, nowMs}
//       {kind:"notification-action", id, actionId, nowMs}
//       {kind:"notification-dismiss", id, nowMs}
//     Convenience methods (pointerMove, handleKey, tick,
//     openWindow, ...) build the same events.
//   - Every call returns {handled, route, intents}.
//     route names the sub-model that took the event
//     ("wm"|"dock"|"switcher"|"workspaces"|
//     "notifications"|"controller"|null). intents are the
//     sub-models' own intent objects, unmodified, plus
//     controller sync intents the host applies:
//       {type:"apply-rect", id, rect}       tile geometry
//       {type:"workspace-visibility", active,
//        visible:[ids], hidden:[ids]}
//       {type:"dock-pointer", x, y}         host hit-tests
//                                           dock icons
//       {type:"dock-pin", pinned}
//       {type:"dnd", dnd}
//   - Key precedence is fixed: Alt-Tab switcher first
//     (and Escape cancels a running cycle), then
//     controller bindings (super+d dock pin,
//     super+shift+n DND), then workspace/tiling
//     shortcuts. Anything else is unhandled -- the
//     focused app gets it; the controller never eats
//     plain keys.
//   - Pointer precedence: a visible dock overlays
//     windows, so pointer-down inside the dock rect
//     routes to the dock, never the WM. Pointer-move
//     always feeds dock visibility AND any WM drag.
//   - Focus sync is the point: WM focus changes note
//     the switcher MRU and tell dock-visibility the
//     focused rect (overlap hide); Alt-Tab commit and
//     workspace switches focus through the WM; tile
//     intents become apply-rect for the host (wm-model
//     has no setRect, so geometry stays host-applied).
//   - Deterministic: callers pass nowMs, nothing reads
//     a clock. Validation never throws. This is a
//     routing model only -- no host, paint, input-device
//     or focus claim; the host still owns all of those.
var ShellControllerModel = (function () {
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object";
  }
  // has: reports whether it has .
  function has(model, method) {
    return isObj(model) &&
      typeof model[method] === "function";
  }

  // createShellController: creates the shell controller model with
  // validated state and intents.
  function createShellController(opts) {
    opts = opts || {};
    var wm = opts.wm || null;
    var dockVis = opts.dockVisibility || null;
    var switcher = opts.switcher || null;
    var spaces = opts.workspaces || null;
    var notify = opts.notifications || null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(ev) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // result: returns the result.
    function result(handled, route, intents) {
      var r = { handled: !!handled, route: route || null,
        intents: intents || [] };
      if (r.handled) emit({ type: "dispatch",
        route: r.route, intents: r.intents });
      return r;
    }
    // Focused window rect (or null) for overlap-hide.
    function focusedRect() {
      if (!has(wm, "focusedId") || !has(wm, "get"))
        return null;
      var id = wm.focusedId();
      if (!id) return null;
      var win = wm.get(id);
      if (!win || !win.open || win.minimized) return null;
      return { x: win.x, y: win.y, w: win.w, h: win.h };
    }
    // After any focus/geometry change: MRU + dock overlap.
    function syncFocus(nowMs, intents) {
      if (has(wm, "focusedId")) {
        var id = wm.focusedId();
        if (id && has(switcher, "noteFocus")) {
          var win = has(wm, "get") ? wm.get(id) : null;
          switcher.noteFocus(id, win ? {
            title: win.title, minimized: win.minimized
          } : null);
        }
      }
      if (has(dockVis, "setFocusedWindow"))
        dockVis.setFocusedWindow(focusedRect(), nowMs);
      return intents;
    }
    // visibilityIntent: returns the visibility intent.
    function visibilityIntent() {
      if (!has(spaces, "view")) return null;
      var v = spaces.view();
      var visible = [], hidden = [];
      for (var i = 0; i < v.windows.length; i++) {
        var w = v.windows[i];
        (w.workspace === v.active ? visible : hidden)
          .push(w.id);
      }
      return { type: "workspace-visibility",
        active: v.active, visible: visible,
        hidden: hidden };
    }
    // A workspace/tiling intent: expand into host intents
    // and keep WM focus on a visible window.
    function expandWorkspace(intent, nowMs) {
      var intents = [intent];
      if (intent.type === "window-tile" ||
          intent.type === "window-untile") {
        if (intent.rect) intents.push({
          type: "apply-rect", id: intent.id,
          rect: intent.rect });
        if (has(spaces, "setRect") && intent.rect)
          spaces.setRect(intent.id, intent.rect);
      }
      if (intent.type === "workspace-switch" ||
          intent.type === "window-move-workspace") {
        var vis = visibilityIntent();
        if (vis) intents.push(vis);
        // Focus falls to the first visible window when
        // the focused one just left the active workspace.
        if (has(wm, "focusedId") && vis &&
            vis.visible.indexOf(wm.focusedId()) < 0 &&
            vis.visible.length && has(wm, "focus"))
          wm.focus(vis.visible[0]);
      }
      return syncFocus(nowMs, intents);
    }
    // inRect: returns the in rect.
    function inRect(x, y, r) {
      return r && x >= r.x && x < r.x + r.w &&
        y >= r.y && y < r.y + r.h;
    }

    var model = {
      // ---- window lifecycle (keeps all models in sync)
      openWindow: function (id, rect, title, nowMs) {
        if (!has(wm, "open")) return result(false, null);
        var win = wm.open(id, rect, title);
        if (!win) return result(false, null);
        if (has(spaces, "register"))
          spaces.register(id, { x: win.x, y: win.y,
            w: win.w, h: win.h });
        var intents = [{ type: "window-open", id: id,
          rect: { x: win.x, y: win.y, w: win.w,
            h: win.h } }];
        return result(true, "controller",
          syncFocus(num(nowMs, 0), intents));
      },
      // closeWindow: closes the window.
      closeWindow: function (id, nowMs) {
        var ok = false;
        if (has(wm, "close")) ok = wm.close(id);
        if (has(spaces, "remove")) spaces.remove(id);
        if (has(switcher, "remove")) switcher.remove(id);
        if (!ok) return result(false, null);
        return result(true, "controller",
          syncFocus(num(nowMs, 0),
            [{ type: "window-close", id: id }]));
      },
      // focusWindow: focuses the window.
      focusWindow: function (id, nowMs) {
        if (!has(wm, "focus") || !wm.focus(id))
          return result(false, null);
        return result(true, "controller",
          syncFocus(num(nowMs, 0),
            [{ type: "focus-window", id: id,
               restore: false }]));
      },

      // ---- pointer
      pointerMove: function (x, y, nowMs) {
        var now = num(nowMs, 0), intents = [];
        var routed = null;
        if (has(dockVis, "pointerMove")) {
          dockVis.pointerMove(x, y, now);
          routed = "dock";
        }
        if (has(wm, "pointerMove")) {
          var drag = wm.pointerMove(x, y);
          if (drag) {
            intents.push(drag);
            routed = "wm";
            if (drag.rect && has(spaces, "setRect"))
              spaces.setRect(drag.id, drag.rect);
          }
        }
        if (intents.length) syncFocus(now, intents);
        return result(!!routed, routed, intents);
      },
      // pointerDown: returns the pointer down.
      pointerDown: function (x, y, nowMs) {
        var now = num(nowMs, 0);
        // Visible dock overlays windows: it wins the press.
        if (has(dockVis, "view")) {
          var dv = dockVis.view();
          if (dv.visible && inRect(x, y, dv.dockRect))
            return result(true, "dock",
              [{ type: "dock-pointer", x: x, y: y }]);
        }
        if (!has(wm, "pointerDown"))
          return result(false, null);
        var hit = wm.pointerDown(x, y);
        if (!hit) return result(false, null);
        return result(true, "wm",
          syncFocus(now, [hit]));
      },
      // pointerUp: returns the pointer up.
      pointerUp: function (x, y, nowMs) {
        var now = num(nowMs, 0);
        if (!has(wm, "pointerUp"))
          return result(false, null);
        var up = wm.pointerUp(x, y);
        if (!up) return result(false, null);
        var intents = [up];
        // A control close/minimize changes the known set.
        if (up.type === "control" && up.zone === "close") {
          if (has(spaces, "remove")) spaces.remove(up.id);
          if (has(switcher, "remove"))
            switcher.remove(up.id);
        }
        if (up.rect && has(spaces, "setRect"))
          spaces.setRect(up.id, up.rect);
        return result(true, "wm", syncFocus(now, intents));
      },
      // pointerLeave: leaves the pointer.
      pointerLeave: function (nowMs) {
        if (!has(dockVis, "pointerLeave"))
          return result(false, null);
        dockVis.pointerLeave(num(nowMs, 0));
        return result(true, "dock", []);
      },
      // dblClick: handles a click on the dbl.
      dblClick: function (x, y, nowMs) {
        if (!has(wm, "dblClick"))
          return result(false, null);
        var hit = wm.dblClick(x, y);
        if (!hit) return result(false, null);
        return result(true, "wm",
          syncFocus(num(nowMs, 0), [hit]));
      },

      // ---- keys: switcher > controller > workspaces
      handleKey: function (key, nowMs) {
        var now = num(nowMs, 0);
        if (typeof key !== "string" || !key)
          return result(false, null);
        var k = key.toLowerCase().trim();
        if (has(switcher, "handleKey") &&
            (k === "alt-tab" || k === "alt-shift-tab" ||
             k === "alt-release" ||
             (k === "escape" && has(switcher, "active") &&
              switcher.active()))) {
          var sw = switcher.handleKey(k);
          if (!sw) return result(false, null);
          var intents = [sw];
          if (sw.type === "focus-window" &&
              has(wm, "focus"))
            wm.focus(sw.id);
          return result(true, "switcher",
            syncFocus(now, intents));
        }
        if (k === "super+d" && has(dockVis, "view") &&
            has(dockVis, "setPinned")) {
          var pinned = !dockVis.view().pinned;
          dockVis.setPinned(pinned, now);
          return result(true, "controller",
            [{ type: "dock-pin", pinned: pinned }]);
        }
        if (k === "super+shift+n" &&
            has(notify, "setDnd") && has(notify, "dnd")) {
          var dnd = !notify.dnd();
          notify.setDnd(dnd, now);
          return result(true, "controller",
            [{ type: "dnd", dnd: dnd }]);
        }
        if (has(spaces, "handleShortcut")) {
          var focused = has(wm, "focusedId")
            ? wm.focusedId() : null;
          var ws = spaces.handleShortcut(k, focused);
          if (ws) return result(true, "workspaces",
            expandWorkspace(ws, now));
        }
        return result(false, null);
      },

      // ---- notifications
      notify: function (notification, nowMs) {
        if (!has(notify, "push"))
          return result(false, null);
        var r = notify.push(notification, num(nowMs, 0));
        if (!r || r.ok === false)
          return result(false, null, r ? [r] : []);
        return result(true, "notifications",
          [{ type: "notification-pushed", id: r.id }]);
      },
      // notificationAction: returns the notification action.
      notificationAction: function (id, actionId, nowMs) {
        if (!has(notify, "act"))
          return result(false, null);
        var intent = notify.act(id, actionId,
          num(nowMs, 0));
        if (!intent) return result(false, null);
        return result(true, "notifications", [intent]);
      },
      // notificationDismiss: dismisses the notification.
      notificationDismiss: function (id, nowMs) {
        if (!has(notify, "dismiss") ||
            !notify.dismiss(id, num(nowMs, 0)))
          return result(false, null);
        return result(true, "notifications",
          [{ type: "notification-dismiss", id: id }]);
      },

      // ---- time: dock deadlines + notification TTLs
      tick: function (nowMs) {
        var now = num(nowMs, 0), intents = [];
        if (has(dockVis, "tick")) {
          var before = dockVis.view().visible;
          var after = dockVis.tick(now);
          if (after.visible !== before)
            intents.push({ type: after.visible
              ? "dock-show" : "dock-hide",
              reason: after.reason });
        }
        if (has(notify, "tick")) {
          var t = notify.tick(now);
          if (t && t.expired && t.expired.length)
            intents.push({ type: "notifications-expired",
              ids: t.expired });
        }
        return result(true, "controller", intents);
      },

      // ---- unified door
      dispatch: function (event) {
        if (!isObj(event) || typeof event.kind !== "string")
          return result(false, null);
        var now = num(event.nowMs, 0);
        switch (event.kind) {
          case "pointer-move":
            return model.pointerMove(event.x, event.y, now);
          case "pointer-down":
            return model.pointerDown(event.x, event.y, now);
          case "pointer-up":
            return model.pointerUp(event.x, event.y, now);
          case "pointer-leave":
            return model.pointerLeave(now);
          case "dblclick":
            return model.dblClick(event.x, event.y, now);
          case "key":
            return model.handleKey(event.key, now);
          case "tick":
            return model.tick(now);
          case "open-window":
            return model.openWindow(event.id, event.rect,
              event.title, now);
          case "close-window":
            return model.closeWindow(event.id, now);
          case "focus-window":
            return model.focusWindow(event.id, now);
          case "notify":
            return model.notify(event.notification, now);
          case "notification-action":
            return model.notificationAction(event.id,
              event.actionId, now);
          case "notification-dismiss":
            return model.notificationDismiss(event.id, now);
          default:
            return result(false, null);
        }
      },

      // Paint-ready aggregate; each part is that model's
      // own view, null when the sub-model was omitted.
      view: function () {
        return {
          wm: has(wm, "snapshot") ? wm.snapshot() : null,
          dock: has(dockVis, "view") ? dockVis.view() : null,
          switcher: has(switcher, "view")
            ? switcher.view() : null,
          workspaces: has(spaces, "view")
            ? spaces.view() : null,
          notifications: has(notify, "view")
            ? notify.view() : null,
          focusedId: has(wm, "focusedId")
            ? wm.focusedId() : null
        };
      },
      // Snapshot/restore (0.99.5, completed 0.99.9):
      // aggregate of the sub-models' own snapshots
      // (null = omitted or no snapshot()). Restore is
      // per-sub-model and honest: only an explicit
      // {ok:true} counts as restored. wm, workspaces
      // and notifications gained snapshot restore in
      // 0.99.9 (wm.restore(snap) by argument type;
      // restore(id) is still un-minimize), so a full
      // controller snapshot now restores whole.
      snapshot: function () {
        // snap: snaps.
        function snap(m) {
          if (!has(m, "snapshot")) return null;
          try { return m.snapshot(); }
          catch (e) { return null; }
        }
        return { wm: snap(wm),
          dockVisibility: snap(dockVis),
          switcher: snap(switcher),
          workspaces: snap(spaces),
          notifications: snap(notify) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!isObj(snap) || Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        var subs = [["wm", wm],
          ["dockVisibility", dockVis],
          ["switcher", switcher],
          ["workspaces", spaces],
          ["notifications", notify]];
        var report = { ok: true, restored: [],
          skipped: [], failed: [] };
        var seen = 0;
        for (var i = 0; i < subs.length; i++) {
          var name = subs[i][0], sub = subs[i][1];
          if (!Object.prototype.hasOwnProperty.call(
              snap, name) || snap[name] === null ||
              snap[name] === undefined) continue;
          seen++;
          if (!sub) {
            report.skipped.push({ name: name,
              reason: "no-instance" });
            continue;
          }
          if (!has(sub, "restore")) {
            report.skipped.push({ name: name,
              reason: "no-restore" });
            continue;
          }
          var r;
          try { r = sub.restore(snap[name], nowMs); }
          catch (e) {
            report.failed.push({ name: name,
              reason: "restore-threw" });
            continue;
          }
          if (r && r.ok === true)
            report.restored.push(name);
          else if (r && r.ok === false)
            report.failed.push({ name: name,
              reason: r.reason || "restore-failed" });
          else
            report.skipped.push({ name: name,
              reason: "restore-no-ok" });
        }
        if (!seen)
          return { ok: false, reason: "bad-snapshot" };
        report.ok = report.failed.length === 0;
        report.snapshot = model.snapshot();
        return report;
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

  return { createShellController: createShellController };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ShellControllerModel;
if (typeof globalThis !== "undefined")
  globalThis.ShellControllerModel = ShellControllerModel;
