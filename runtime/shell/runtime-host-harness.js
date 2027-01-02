// Runtime host wiring, sandbox harness (tok-ui
// 0.99.8): pure JS, ES5. Simulates the HOST side of
// the prelude shell-action queue so publishDock
// routing is exercised end-to-end in the sandbox:
//   component shell.publishDock(icons)   (prelude.js)
//     -> queued host action op 2002,
//        b = "<app>\tpublish-dock",
//        c = JSON {app, icons}
//     -> this harness (the branch a real runtime host
//        still owes in rt_shell_action)
//     -> dock-model publish/unpublish/setActive
//     -> dock click intent dispatchId
//        "dock:<app>:<icon>" routed back to the owning
//        component via onDispatch (the __rtDispatch
//        door, simulated).
//
// Honest seam: this is a simulation for tests/demos,
// NOT the runtime host. runtime.tok still logs
// "unknown shell action" for publish-dock and drops
// it; nothing here changes that, and no on-box or
// real-host claim follows from this file passing.
// What it does pin down is the routing contract the
// real branch must implement, including the security
// rule the prelude implies: the payload's app field
// is never trusted over the queue's source app -- a
// component cannot publish over another app's dock,
// and unpublish only withdraws its own set.
// Unknown actions are counted unrouted, never dropped
// silently. Validation never throws.
var RuntimeHostHarness = (function () {
  var SHELL_ACTIONS = { open: 1, focus: 1, close: 1,
    minimize: 1, restore: 1, maximize: 1,
    "publish-dock": 1, "unpublish-dock": 1 };
  var APP_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object";
  }

  // opts: {dock (dock-model instance, required for
  //   publish/click routing), onDispatch(app,
  //   dispatchId, intent), onShellAction(source,
  //   action, target), activateOnPublish}
  function createRuntimeHostHarness(opts) {
    opts = opts || {};
    var dock = opts.dock || null;
    var onDispatch = typeof opts.onDispatch ===
      "function" ? opts.onDispatch : null;
    var onShellAction = typeof opts.onShellAction ===
      "function" ? opts.onShellAction : null;
    var activateOnPublish = !!opts.activateOnPublish;
    var log = [];
    var stats = { actions: 0, published: 0,
      unpublished: 0, refused: 0, unrouted: 0,
      clicks: 0, dispatched: 0, errors: 0 };

    // refuse: returns the refuse.
    function refuse(source, action, reason) {
      stats.refused++;
      log.push({ source: source, action: action,
        ok: false, reason: reason });
      return { ok: false, source: source,
        action: action, reason: reason };
    }
    // accept: accepts.
    function accept(source, action, extra) {
      var r = { ok: true, source: source,
        action: action };
      if (extra)
        for (var k in extra) r[k] = extra[k];
      log.push(r);
      return r;
    }

    // handleShellAction: handles the shell action.
    // UI: runtime host harness element events.
    function handleShellAction(source, action, target) {
      stats.actions++;
      if (typeof source !== "string" ||
          !APP_RE.test(source))
        return refuse(source, action, "bad-source");
      if (!SHELL_ACTIONS[action]) {
        stats.unrouted++;
        log.push({ source: source, action: action,
          ok: false, reason: "unknown-action" });
        return { ok: false, source: source,
          action: action, reason: "unknown-action",
          unrouted: true };
      }
      if (action === "publish-dock") {
        if (!dock || typeof dock.publish !== "function")
          return refuse(source, action, "no-dock");
        var payload;
        try { payload = JSON.parse(String(target)); }
        catch (e) {
          return refuse(source, action, "bad-json");
        }
        if (!isObj(payload) ||
            !Array.isArray(payload.icons))
          return refuse(source, action, "bad-payload");
        // Source app is host truth; payload app is a
        // claim. Mismatch = spoof attempt, refused.
        if (payload.app !== source)
          return refuse(source, action, "app-mismatch");
        var pub = dock.publish(source, payload.icons);
        if (!pub.ok)
          return refuse(source, action,
            (pub.errors && pub.errors[0]) ||
              "publish-refused");
        stats.published++;
        if (activateOnPublish &&
            typeof dock.setActive === "function")
          dock.setActive(source);
        return accept(source, action,
          { icons: pub.icons.length,
            errors: pub.errors, dropped: pub.dropped,
            view: dock.view() });
      }
      if (action === "unpublish-dock") {
        if (!dock ||
            typeof dock.unpublish !== "function")
          return refuse(source, action, "no-dock");
        if (String(target) !== source)
          return refuse(source, action, "app-mismatch");
        var removed = dock.unpublish(source);
        if (removed) stats.unpublished++;
        return accept(source, action,
          { removed: removed, view: dock.view() });
      }
      // open/focus/close/minimize/restore/maximize:
      // recorded + callback; geometry/focus execution
      // is the real host's, simulated here as a record.
      if (onShellAction) {
        try { onShellAction(source, action, target); }
        catch (e) { stats.errors++; }
      }
      return accept(source, action,
        { target: target == null ? "" : String(target),
          routed: "recorded" });
    }

    // One queued prelude host call: {op, b, c} with
    // op 2002 and b "<app>\t<action>".
    function handleQueued(entry) {
      if (!isObj(entry) || entry.op !== 2002 ||
          typeof entry.b !== "string")
        return refuse(null, null, "bad-queue-entry");
      var tab = entry.b.indexOf("\t");
      if (tab < 0)
        return refuse(null, null, "bad-queue-entry");
      return handleShellAction(
        entry.b.slice(0, tab), entry.b.slice(tab + 1),
        entry.c);
    }
    // drain: drains.
    function drain(queue) {
      var out = [];
      if (!Array.isArray(queue)) return out;
      for (var i = 0; i < queue.length; i++)
        out.push(handleQueued(queue[i]));
      return out;
    }

    // Dock icon click -> intent -> dispatch back to
    // the owning component. Fallback (shell) icons
    // dispatch to "shell"; the real host opens the
    // named app instead -- onDispatch sees the same
    // shape either way and decides.
    function clickDock(id) {
      stats.clicks++;
      if (!dock || typeof dock.click !== "function")
        return { ok: false, reason: "no-dock" };
      var intent = dock.click(id);
      if (!intent)
        return { ok: false, reason: "no-such-icon",
          id: id };
      var delivered = false;
      if (onDispatch) {
        try {
          onDispatch(intent.app, intent.dispatchId,
            intent);
          delivered = true;
          stats.dispatched++;
        } catch (e) {
          stats.errors++;
          return { ok: false, reason: "dispatch-threw",
            intent: intent,
            message: String(e && e.message || e) };
        }
      }
      return { ok: true, intent: intent,
        dispatchId: intent.dispatchId,
        delivered: delivered };
    }

    return {
      handleShellAction: handleShellAction,
      handleQueued: handleQueued,
      drain: drain,
      clickDock: clickDock,
      // setActive: sets the active.
      setActive: function (app) {
        return dock && dock.setActive
          ? dock.setActive(app) : null;
      },
      // view: builds the read-only view of the current state.
      // UI: runtime host harness surface descriptor/view.
      view: function () {
        return dock && dock.view ? dock.view() : null;
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var out = {};
        for (var k in stats) out[k] = stats[k];
        return out;
      },
      // log: logs.
      log: function () { return log.slice(0); }
    };
  }

  return { createRuntimeHostHarness:
      createRuntimeHostHarness,
    SHELL_ACTIONS: Object.keys(SHELL_ACTIONS) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RuntimeHostHarness;
if (typeof globalThis !== "undefined")
  globalThis.RuntimeHostHarness = RuntimeHostHarness;
