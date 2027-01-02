// Drag-and-drop between shell surfaces model
// (tok-ui 0.99.18): pure JS, ES5, require()s
// nothing. Window dragging exists (wm-model) and
// files-ops queues copy/move intents, but dragging
// a thing from one shell surface to another -- a
// file onto the dock, a clipboard entry into a
// note, a launcher app onto a workspace -- had no
// shared rules. This is the negotiation state
// machine: surfaces declare what they accept,
// a drag session carries typed items, hover asks
// "would this drop work, with which effect", and
// drop returns a transfer plan the host executes.
// Nothing here moves a file or paints a ghost.
//
// Rules: effects are copy/move/link and negotiate
// to the intersection (requested first, else
// move > copy > link); item types match exactly,
// by "text/*" prefix, or "*/*"; a surface may
// accept a subset and the plan names accepted and
// rejected items separately, never silently
// dropping one; self-drops refuse unless the
// surface allows reorder; per-surface item/byte
// caps refuse the whole hover with the reason;
// secret-shaped fields and sensitive items are
// refused at pickup, not carried. A keyboard path
// (pick up, cycle target, drop) reaches the same
// plan for users who cannot drag. Sessions expire
// on a caller-passed clock; an active session
// never restores from a snapshot. Listeners get
// plain {event:...} notices; no new intent
// vocabulary is minted here.
var DragDropSurfaces = (function () {
  var MAX_SURFACES = 64;
  var MAX_ITEMS = 64;
  var MAX_HISTORY = 50;
  var SESSION_MS = 60000;
  var EFFECTS = ["copy", "move", "link"];
  var EFFECT_PREF = ["move", "copy", "link"];
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // typeMatches: returns the type matches.
  function typeMatches(accept, type) {
    if (accept === "*/*" || accept === type)
      return true;
    if (accept.slice(-2) === "/*")
      return type.indexOf(accept.slice(0, -1)) === 0;
    return false;
  }
  // validType: reports whether it is valid the type.
  function validType(t) {
    return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/
      .test(t) || t === "*/*" ||
      /^[a-z0-9][a-z0-9.+-]*\/\*$/.test(t);
  }

  // createDragDrop: creates the drag drop model with validated state and
  // intents.
  function createDragDrop(opts) {
    opts = isObj(opts) ? opts : {};
    var sessionMs = opts.sessionMs > 0
      ? Math.floor(opts.sessionMs) : SESSION_MS;
    var surfaces = dict(), surfaceOrder = [];
    var session = null; // active drag, transient
    var history = [];
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // cloneSurface: returns the clone surface.
    function cloneSurface(s) {
      return { id: s.id, label: s.label,
        accepts: s.accepts.slice(),
        effects: s.effects.slice(),
        maxItems: s.maxItems, maxBytes: s.maxBytes,
        allowSelf: s.allowSelf };
    }
    // normalizeSurface: normalizes the surface.
    function normalizeSurface(raw) {
      if (!isObj(raw)) return null;
      var id = text(raw.id, 64);
      if (!id || hasSecret(raw, 0)) return null;
      // accepts: returns the accepts.
      var accepts = (Array.isArray(raw.accepts)
        ? raw.accepts : []).map(function (t) {
          return text(t, 64).toLowerCase();
        }).filter(validType).slice(0, 32);
      if (!accepts.length) return null;
      // effects: returns the effects.
      var effects = (Array.isArray(raw.effects)
        ? raw.effects : EFFECTS).filter(
        function (e) {
          return EFFECTS.indexOf(e) >= 0;
        });
      if (!effects.length) effects = ["copy"];
      return { id: id,
        label: text(raw.label, 64) || id,
        accepts: accepts,
        effects: effects.filter(function (e, i) {
          return effects.indexOf(e) === i;
        }),
        maxItems: raw.maxItems > 0
          ? Math.min(MAX_ITEMS,
              Math.floor(raw.maxItems)) : MAX_ITEMS,
        maxBytes: raw.maxBytes > 0
          ? Math.floor(raw.maxBytes) : null,
        allowSelf: !!raw.allowSelf };
    }
    // registerSurface: registers the surface.
    function registerSurface(raw) {
      var s = normalizeSurface(raw);
      if (!s)
        return { ok: false, error: "bad-surface" };
      if (!surfaces[s.id] &&
          surfaceOrder.length >= MAX_SURFACES)
        return { ok: false, error: "too-many-surfaces" };
      if (!surfaces[s.id]) surfaceOrder.push(s.id);
      surfaces[s.id] = s;
      emit({ event: "surface-registered", id: s.id });
      return { ok: true, surface: cloneSurface(s) };
    }
    // unregisterSurface: unregisters the surface.
    function unregisterSurface(id) {
      if (!surfaces[id])
        return { ok: false, error: "unknown-surface" };
      delete surfaces[id];
      surfaceOrder = surfaceOrder.filter(
        function (x) { return x !== id; });
      if (session && (session.source === id ||
          session.target === id))
        cancel("surface-removed");
      return { ok: true, id: id };
    }

    // normalizeItems: normalizes the items.
    function normalizeItems(rawItems) {
      var items = [], rejected = [], seen = dict();
      (Array.isArray(rawItems) ? rawItems : [])
        .slice(0, MAX_ITEMS * 2)
        .forEach(function (raw) {
          if (items.length >= MAX_ITEMS) {
            rejected.push({ id: text(
              isObj(raw) && raw.id, 64) || null,
              error: "item-cap" });
            return;
          }
          if (!isObj(raw) || !text(raw.id, 64)) {
            rejected.push({ id: null,
              error: "bad-item" });
            return;
          }
          var id = text(raw.id, 64);
          var type = text(raw.type, 64).toLowerCase();
          if (seen[id]) {
            rejected.push({ id: id,
              error: "duplicate-item" });
            return;
          }
          if (!validType(type) || type === "*/*" ||
              type.slice(-2) === "/*") {
            rejected.push({ id: id,
              error: "bad-type" });
            return;
          }
          if (raw.sensitive || hasSecret(raw, 0)) {
            rejected.push({ id: id,
              error: "sensitive-refused" });
            return;
          }
          seen[id] = true;
          items.push({ id: id, type: type,
            label: text(raw.label, 96) || id,
            size: raw.size > 0
              ? Math.floor(raw.size) : 0 });
        });
      return { items: items, rejected: rejected };
    }

    // begin: begins.
    function begin(raw) {
      raw = isObj(raw) ? raw : {};
      if (session)
        return { ok: false, error: "drag-in-progress",
          sessionId: session.id };
      var source = text(raw.source, 64);
      if (!surfaces[source])
        return { ok: false, error: "unknown-source",
          source: source || null };
      var norm = normalizeItems(raw.items);
      if (!norm.items.length)
        return { ok: false, error: "no-items",
          rejected: norm.rejected };
      // allowed: returns the allowed.
      var allowed = (Array.isArray(raw.effectAllowed)
        ? raw.effectAllowed : EFFECTS).filter(
        function (e) {
          return EFFECTS.indexOf(e) >= 0;
        });
      if (!allowed.length) allowed = ["copy"];
      session = { id: "drag-" + (++seq),
        source: source, items: norm.items,
        rejectedAtPickup: norm.rejected,
        effectAllowed: allowed,
        keyboard: !!raw.keyboard,
        target: null, effect: null, insertIndex: null,
        startedAtMs: typeof raw.nowMs === "number"
          ? raw.nowMs : 0,
        lastAtMs: typeof raw.nowMs === "number"
          ? raw.nowMs : 0 };
      emit({ event: "drag-begin", id: session.id,
        source: source, items: norm.items.length,
        keyboard: session.keyboard });
      return { ok: true, sessionId: session.id,
        items: norm.items.slice(),
        rejected: norm.rejected };
    }

    // Would a drop on target work right now?
    function evaluate(targetId, requestedEffect) {
      var target = surfaces[targetId];
      if (!target)
        return { ok: false, error: "unknown-target",
          target: targetId || null };
      if (targetId === session.source &&
          !target.allowSelf)
        return { ok: false, error: "self-drop",
          target: targetId };
      var accepted = [], rejected = [];
      session.items.forEach(function (item) {
        var ok = target.accepts.some(function (a) {
          return typeMatches(a, item.type);
        });
        if (ok) accepted.push(item);
        else rejected.push({ id: item.id,
          type: item.type, error: "type-not-accepted" });
      });
      if (!accepted.length)
        return { ok: false, error: "nothing-accepted",
          target: targetId, rejected: rejected };
      if (accepted.length > target.maxItems)
        return { ok: false, error: "too-many-items",
          target: targetId, maxItems: target.maxItems,
          accepted: accepted.length };
      var bytes = accepted.reduce(function (sum, i) {
        return sum + i.size;
      }, 0);
      if (target.maxBytes !== null &&
          bytes > target.maxBytes)
        return { ok: false, error: "too-large",
          target: targetId, bytes: bytes,
          maxBytes: target.maxBytes };
      var common = EFFECT_PREF.filter(function (e) {
        return session.effectAllowed.indexOf(e) >= 0 &&
          target.effects.indexOf(e) >= 0;
      });
      if (!common.length)
        return { ok: false, error: "no-common-effect",
          target: targetId,
          effectAllowed: session.effectAllowed.slice(),
          targetEffects: target.effects.slice() };
      var effect = common.indexOf(requestedEffect) >= 0
        ? requestedEffect : common[0];
      return { ok: true, target: targetId,
        effect: effect, effects: common,
        accepted: accepted, rejected: rejected,
        bytes: bytes };
    }

    // hover: handles hover over.
    function hover(raw) {
      raw = isObj(raw) ? raw : {};
      if (!session)
        return { ok: false, error: "no-drag" };
      if (expired(raw.nowMs)) {
        cancel("expired");
        return { ok: false, error: "drag-expired" };
      }
      if (typeof raw.nowMs === "number")
        session.lastAtMs = raw.nowMs;
      var targetId = text(raw.target, 64);
      if (!targetId) {
        session.target = null;
        session.effect = null;
        return { ok: true, target: null,
          effect: null };
      }
      var r = evaluate(targetId, raw.effect);
      session.target = r.ok ? targetId : null;
      session.effect = r.ok ? r.effect : null;
      session.insertIndex =
        typeof raw.insertIndex === "number" &&
        raw.insertIndex >= 0
          ? Math.floor(raw.insertIndex) : null;
      session.hoverResult = r;
      emit({ event: "drag-hover", target: targetId,
        ok: r.ok, effect: r.effect || null });
      return r;
    }

    // drop: handles dropping.
    function drop(raw) {
      raw = isObj(raw) ? raw : {};
      if (!session)
        return { ok: false, error: "no-drag" };
      if (expired(raw.nowMs)) {
        cancel("expired");
        return { ok: false, error: "drag-expired" };
      }
      // A drop may name its target directly (host
      // pointer-up) or use the last hover.
      var targetId = text(raw.target, 64) ||
        session.target;
      if (!targetId)
        return { ok: false, error: "no-target" };
      var r = evaluate(targetId,
        raw.effect || session.effect);
      if (!r.ok) return r; // session stays live
      var plan = { ok: true,
        sessionId: session.id,
        source: session.source, target: targetId,
        effect: r.effect,
        items: r.accepted.map(function (i) {
          return { id: i.id, type: i.type,
            label: i.label, size: i.size };
        }),
        rejected: r.rejected,
        rejectedAtPickup: session.rejectedAtPickup,
        bytes: r.bytes,
        insertIndex: typeof raw.insertIndex ===
            "number" && raw.insertIndex >= 0
          ? Math.floor(raw.insertIndex)
          : session.insertIndex,
        removeFromSource: r.effect === "move",
        keyboard: session.keyboard,
        // What undoing this transfer would mean, as
        // data for the global undo history; the host
        // still executes both directions.
        inverse: { source: targetId,
          target: session.source,
          effect: r.effect === "link" ? "unlink"
            : "move",
          itemIds: r.accepted.map(function (i) {
            return i.id;
          }) } };
      history.push({ sessionId: plan.sessionId,
        source: plan.source, target: plan.target,
        effect: plan.effect,
        items: plan.items.length,
        atMs: typeof raw.nowMs === "number"
          ? raw.nowMs : session.lastAtMs });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
      session = null;
      emit({ event: "drop", target: targetId,
        effect: plan.effect,
        items: plan.items.length });
      return plan;
    }
    // cancel: cancels.
    function cancel(reason) {
      if (!session)
        return { ok: false, error: "no-drag" };
      var id = session.id;
      session = null;
      emit({ event: "drag-cancel", id: id,
        reason: text(reason, 64) || "cancelled" });
      return { ok: true, sessionId: id,
        reason: text(reason, 64) || "cancelled" };
    }
    // expired: returns the expired.
    function expired(nowMs) {
      return typeof nowMs === "number" &&
        nowMs - session.lastAtMs > sessionMs;
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      if (session && expired(nowMs))
        return cancel("expired");
      return { ok: true, active: !!session };
    }

    // Keyboard path: pick up, cycle the target
    // through surfaces that would accept, drop.
    function pickUp(raw) {
      raw = isObj(raw) ? raw : {};
      raw.keyboard = true;
      return begin(raw);
    }
    // cycleTarget: returns the cycle target.
    function cycleTarget(delta, nowMs) {
      if (!session)
        return { ok: false, error: "no-drag" };
      var candidates = surfaceOrder.filter(
        function (id) {
          return evaluate(id, null).ok;
        });
      if (!candidates.length)
        return { ok: false,
          error: "no-accepting-surface" };
      var at = candidates.indexOf(session.target);
      var step = delta < 0 ? -1 : 1;
      var next = at < 0
        ? (step > 0 ? candidates[0]
            : candidates[candidates.length - 1])
        : candidates[((at + step) %
            candidates.length + candidates.length) %
            candidates.length];
      return hover({ target: next, nowMs: nowMs });
    }

    // descriptor: builds the interface descriptor for the current state.
    // UI: drag drop surfaces surface descriptor/view.
    function descriptor() {
      var label = !session ? "No drag in progress"
        : "Dragging " + session.items.length +
          " from " + session.source +
          (session.target
            ? " to " + session.target + " (" +
              session.effect + ")"
            : " -- choose a target");
      return { kind: "panel", id: "dragdrop",
        children: [{ kind: "col", children: [
          { kind: "label", label: label,
            dim: !session },
          { kind: "row", children: [
            { kind: "button", id: "dragdrop:drop",
              label: "Drop", primary: !!session &&
                !!session.target,
              disabled: !session || !session.target },
            { kind: "button", id: "dragdrop:cancel",
              label: "Cancel drag", ghost: true,
              disabled: !session } ] } ] } ] };
    }

    return {
      registerSurface: registerSurface,
      unregisterSurface: unregisterSurface,
      // surfaces: returns the surfaces.
      surfaces: function () {
        return surfaceOrder.map(function (id) {
          return cloneSurface(surfaces[id]);
        });
      },
      begin: begin,
      hover: hover,
      drop: drop,
      cancel: cancel,
      tick: tick,
      pickUp: pickUp,
      cycleTarget: cycleTarget,
      // active: returns the active entry.
      active: function () {
        if (!session) return null;
        return { sessionId: session.id,
          source: session.source,
          target: session.target,
          effect: session.effect,
          keyboard: session.keyboard,
          items: session.items.map(function (i) {
            return { id: i.id, type: i.type,
              label: i.label, size: i.size };
          }) };
      },
      // history: returns the change history.
      history: function () {
        return history.map(function (h) {
          return { sessionId: h.sessionId,
            source: h.source, target: h.target,
            effect: h.effect, items: h.items,
            atMs: h.atMs };
        });
      },
      descriptor: descriptor,
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          surfaces: surfaceOrder.map(function (id) {
            return cloneSurface(surfaces[id]);
          }),
          history: history.slice() };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        var nextSurfaces = dict(), nextOrder = [];
        var dropped = 0;
        (Array.isArray(snap.surfaces)
          ? snap.surfaces : []).slice(0, MAX_SURFACES)
          .forEach(function (raw) {
            var s = normalizeSurface(raw);
            if (!s || nextSurfaces[s.id]) {
              dropped++;
              return;
            }
            nextSurfaces[s.id] = s;
            nextOrder.push(s.id);
          });
        surfaces = nextSurfaces;
        surfaceOrder = nextOrder;
        history = (Array.isArray(snap.history)
          ? snap.history : []).slice(-MAX_HISTORY)
          .filter(isObj).map(function (h) {
            return { sessionId: text(h.sessionId, 64),
              source: text(h.source, 64),
              target: text(h.target, 64),
              effect: EFFECTS.indexOf(h.effect) >= 0
                ? h.effect : "copy",
              items: h.items > 0
                ? Math.floor(h.items) : 0,
              atMs: typeof h.atMs === "number"
                ? h.atMs : 0 };
          });
        // An active drag is transient pointer state:
        // it never restores, and restore ends one.
        session = null;
        return { ok: true, dropped: dropped,
          surfaces: surfaceOrder.length };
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

  return { createDragDrop: createDragDrop,
    EFFECTS: EFFECTS.slice(),
    MAX_ITEMS: MAX_ITEMS, SESSION_MS: SESSION_MS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DragDropSurfaces;
if (typeof globalThis !== "undefined")
  globalThis.DragDropSurfaces = DragDropSurfaces;
