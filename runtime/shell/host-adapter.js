// Host adapter contract + fake host (tok-ui 0.99.1):
// pure JS, ES5. The 1.0 blocker "host wiring" needs one
// stated seam between the shell models and a real host
// (rustos shell, wgpu example, tok-js prelude). Models
// emit intents; this adapter is the only place that
// turns intents into host calls, so a host implements
// the small method set below instead of learning every
// model's intent vocabulary, and drift shows up as an
// "unrouted" report instead of a silent no-op.
//
// Contract (host object, all methods optional except
// the REQUIRED set; validateHost names what is missing):
//   applyRect(id, rect)        tile/geometry intent
//   setVisibility(active, visible, hidden)
//   focusWindow(id)            dock/switcher focus ask
//   dockClick(app, id, dispatchId)
//   notificationAction(app, id, actionId)
//   setDockPinned(pinned)      super+d
//   setDnd(dnd)                super+shift+n
//   repaint(reason)            any handled event
//   onIntent(intent)           catch-all for intents
//                              with no dedicated method
// Adapter:
//   createHostAdapter({host, controller, dock,
//     onUnrouted}) -> {dispatch(event), handleIntents
//     (intents), clickDock(id), stats(), validate()}
//   dispatch feeds the shell controller, executes every
//   returned intent through the host, then repaint().
//   Host exceptions are caught and reported, never
//   thrown into the event loop. Unknown intent types go
//   to host.onIntent if present, else onUnrouted / the
//   result's unrouted list -- counted, never dropped
//   silently.
// Fake host: createFakeHost() records calls and keeps
// the minimal window/visibility/focus state a real host
// would, so wiring is testable end-to-end in node/tok-js
// with no display. It proves the seam, NOT a real host:
// on-box proof stays owed (see docs/api-stability-
// audit.md and hosts/proof/CHECKLISTS.md).
var HostAdapter = (function () {
  var REQUIRED = ["applyRect", "setVisibility",
    "focusWindow", "repaint"];
  var OPTIONAL = ["dockClick", "notificationAction",
    "setDockPinned", "setDnd", "onIntent"];
  // intent type -> [host method, args(intent)]
  var ROUTES = {
    "apply-rect": ["applyRect", function (i) {
      return [i.id, i.rect]; }],
    "window-tile": ["applyRect", function (i) {
      return [i.id, i.rect]; }],
    "workspace-visibility": ["setVisibility",
      function (i) {
        return [i.active, i.visible || [],
          i.hidden || []]; }],
    "focus-window": ["focusWindow", function (i) {
      return [i.id]; }],
    "dock-click": ["dockClick", function (i) {
      return [i.app, i.id, i.dispatchId]; }],
    "notification-action": ["notificationAction",
      function (i) {
        return [i.app, i.id, i.actionId]; }],
    "dock-pin": ["setDockPinned", function (i) {
      return [!!i.pinned]; }],
    "dnd": ["setDnd", function (i) {
      return [!!i.dnd]; }]
  };

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object";
  }
  // validateHost: validates the host.
  function validateHost(host) {
    var missing = [], present = [];
    var all = REQUIRED.concat(OPTIONAL);
    for (var i = 0; i < all.length; i++) {
      if (isObj(host) &&
          typeof host[all[i]] === "function")
        present.push(all[i]);
      else if (REQUIRED.indexOf(all[i]) >= 0)
        missing.push(all[i]);
    }
    return { ok: missing.length === 0,
      missing: missing, present: present,
      required: REQUIRED.slice(0),
      optional: OPTIONAL.slice(0) };
  }

  // createHostAdapter: creates the host adapter model with validated
  // state and intents.
  function createHostAdapter(opts) {
    opts = opts || {};
    var host = isObj(opts.host) ? opts.host : {};
    var controller = opts.controller || null;
    var dock = opts.dock || null;
    var onUnrouted =
      typeof opts.onUnrouted === "function"
        ? opts.onUnrouted : null;
    var stats = { dispatched: 0, handled: 0,
      intents: 0, routed: 0, unrouted: 0, errors: 0 };

    // callHost: returns the call host.
    function callHost(method, args, errors) {
      if (typeof host[method] !== "function")
        return false;
      try {
        host[method].apply(host, args);
        return true;
      } catch (e) {
        stats.errors++;
        errors.push({ method: method,
          message: String(e && e.message || e) });
        return false;
      }
    }

    // handleIntents: handles the intents.
    // UI: host adapter element events.
    function handleIntents(intents) {
      var out = { routed: [], unrouted: [],
        errors: [] };
      if (!intents || !intents.length) return out;
      for (var i = 0; i < intents.length; i++) {
        var intent = intents[i];
        stats.intents++;
        if (!isObj(intent) ||
            typeof intent.type !== "string") {
          stats.unrouted++;
          out.unrouted.push(intent);
          if (onUnrouted) onUnrouted(intent);
          continue;
        }
        var route = ROUTES[intent.type];
        var done = false;
        if (route)
          done = callHost(route[0], route[1](intent),
            out.errors);
        if (!done && typeof host.onIntent ===
            "function")
          done = callHost("onIntent", [intent],
            out.errors);
        if (done) {
          stats.routed++;
          out.routed.push(intent.type);
        } else {
          stats.unrouted++;
          out.unrouted.push(intent);
          if (onUnrouted) onUnrouted(intent);
        }
      }
      return out;
    }

    // finish: finishes.
    function finish(result, reason) {
      var exec = handleIntents(result.intents);
      if (result.handled)
        callHost("repaint", [reason], exec.errors);
      return { handled: !!result.handled,
        route: result.route || null,
        intents: result.intents || [],
        routed: exec.routed,
        unrouted: exec.unrouted,
        errors: exec.errors };
    }

    return {
      // validate: validates.
      validate: function () {
        return validateHost(host);
      },
      // dispatch: dispatches.
      // UI: host adapter element events.
      dispatch: function (event) {
        stats.dispatched++;
        if (!controller ||
            typeof controller.dispatch !== "function")
          return { handled: false, route: null,
            intents: [], routed: [], unrouted: [],
            errors: [{ method: "dispatch",
              message: "no-controller" }] };
        var result;
        try {
          result = controller.dispatch(event) || {};
        } catch (e) {
          stats.errors++;
          return { handled: false, route: null,
            intents: [], routed: [], unrouted: [],
            errors: [{ method: "dispatch",
              message: String(e && e.message || e) }] };
        }
        if (result.handled) stats.handled++;
        return finish(result,
          event && event.kind || "event");
      },
      // Dock clicks bypass the controller (the dock model
      // is not one of its sub-models): same intent door.
      clickDock: function (id) {
        if (!dock || typeof dock.click !== "function")
          return { handled: false, route: "dock",
            intents: [], routed: [], unrouted: [],
            errors: [{ method: "clickDock",
              message: "no-dock" }] };
        var intent = dock.click(id);
        if (!intent)
          return { handled: false, route: "dock",
            intents: [], routed: [], unrouted: [],
            errors: [] };
        stats.handled++;
        return finish({ handled: true, route: "dock",
          intents: [intent] }, "dock-click");
      },
      handleIntents: handleIntents,
      // stats: returns counts summarising the model state.
      stats: function () {
        return { dispatched: stats.dispatched,
          handled: stats.handled,
          intents: stats.intents,
          routed: stats.routed,
          unrouted: stats.unrouted,
          errors: stats.errors };
      }
    };
  }

  // Recording host for tests/demos: same contract, no
  // display, no claim about a real compositor.
  function createFakeHost() {
    var calls = [];
    var state = { rects: {}, activeWorkspace: null,
      visible: [], hidden: [], focused: null,
      dockClicks: [], notificationActions: [],
      dockPinned: null, dnd: null, repaints: 0,
      otherIntents: [] };
    // rec: returns the rec.
    function rec(name, args) {
      calls.push({ method: name, args: args });
    }
    return {
      calls: calls, state: state,
      // applyRect: applies the rect.
      applyRect: function (id, rect) {
        rec("applyRect", [id, rect]);
        if (id && rect) state.rects[id] = rect;
      },
      // setVisibility: sets the visibility.
      setVisibility: function (active, visible,
          hidden) {
        rec("setVisibility", [active, visible, hidden]);
        state.activeWorkspace = active;
        state.visible = visible.slice(0);
        state.hidden = hidden.slice(0);
      },
      // focusWindow: focuses the window.
      focusWindow: function (id) {
        rec("focusWindow", [id]);
        state.focused = id;
      },
      // dockClick: handles a click on the dock.
      dockClick: function (app, id, dispatchId) {
        rec("dockClick", [app, id, dispatchId]);
        state.dockClicks.push({ app: app, id: id,
          dispatchId: dispatchId });
      },
      // notificationAction: returns the notification action.
      notificationAction: function (app, id,
          actionId) {
        rec("notificationAction", [app, id, actionId]);
        state.notificationActions.push({ app: app,
          id: id, actionId: actionId });
      },
      // setDockPinned: sets the dock pinned.
      setDockPinned: function (pinned) {
        rec("setDockPinned", [pinned]);
        state.dockPinned = pinned;
      },
      // setDnd: sets the dnd.
      setDnd: function (dnd) {
        rec("setDnd", [dnd]);
        state.dnd = dnd;
      },
      // repaint: returns the repaint.
      repaint: function (reason) {
        rec("repaint", [reason]);
        state.repaints++;
      },
      // onIntent: returns the on intent.
      // UI: host adapter element events.
      onIntent: function (intent) {
        rec("onIntent", [intent]);
        state.otherIntents.push(intent);
      }
    };
  }

  return { createHostAdapter: createHostAdapter,
    createFakeHost: createFakeHost,
    validateHost: validateHost,
    REQUIRED: REQUIRED, OPTIONAL: OPTIONAL,
    ROUTED_TYPES: Object.keys(ROUTES) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = HostAdapter;
if (typeof globalThis !== "undefined")
  globalThis.HostAdapter = HostAdapter;
