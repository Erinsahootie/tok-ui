// Tooltip / popover model (tok-ui 0.99.39):
// pure JS, ES5, require()s nothing. Anchored
// overlays as data: tooltips are passive text
// shown after a caller-clock delay on hover or
// focus (immediately on long-press), popovers
// are interactive panels toggled by click with
// capped action buttons. One tooltip at a time;
// popovers stack to a cap and escape/outside
// closes only the top. Placement is a pure
// deterministic solver: preferred side, flip on
// viewport overflow, clamp, arrow offset kept
// inside the floating box. The host paints and
// executes popover-action. Visible/pending
// overlays never snapshot; definitions and
// delay settings do.
var TooltipPopover = (function () {
  var MAX_ANCHORS = 128, MAX_STACK = 4,
    MAX_ACTIONS = 4;
  var SIDES = ["top", "bottom", "left", "right"];
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      !Array.isArray(v);
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return typeof v === "number" && isFinite(v)
      ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // cleanAnchor: returns the clean anchor.
  function cleanAnchor(raw) {
    if (!isObj(raw) || hasSecret(raw, 0)) return null;
    var id = typeof raw.id === "string" ? raw.id : "";
    var kind = raw.kind === "popover"
      ? "popover" : "tooltip";
    var text = cleanText(raw.text,
      kind === "popover" ? 1024 : 280);
    var title = cleanText(raw.title, 96);
    if (!ID_RE.test(id) || (!text && !title))
      return null;
    var actions = [];
    var rawActions = Array.isArray(raw.actions)
      ? raw.actions : [];
    if (kind === "tooltip" && rawActions.length)
      return null; // tooltips are never interactive
    if (rawActions.length > MAX_ACTIONS) return null;
    var seen = Object.create(null);
    for (var i = 0; i < rawActions.length; i++) {
      var a = rawActions[i];
      if (!isObj(a) || !ID_RE.test(a.id || "") ||
          seen[a.id] || !cleanText(a.label, 48))
        return null;
      seen[a.id] = true;
      actions.push({ id: a.id,
        label: cleanText(a.label, 48),
        danger: !!a.danger,
        disabled: !!a.disabled });
    }
    var delay = num(raw.delayMs);
    return { id: id, kind: kind, title: title,
      text: text,
      side: SIDES.indexOf(raw.side) >= 0
        ? raw.side : "top",
      delayMs: delay === null ? null
        : clamp(Math.floor(delay), 0, 5000),
      dismissible: raw.dismissible === undefined
        ? true : !!raw.dismissible,
      actions: actions };
  }
  // cloneAnchor: returns the clone anchor.
  function cloneAnchor(a) {
    return JSON.parse(JSON.stringify(a));
  }
  // Pure placement: anchor rect + floating size +
  // viewport -> {x, y, side, flipped, arrow}.
  // Preferred side first; flip only when the
  // preferred side overflows and the opposite
  // fits better; always clamp into the viewport
  // (padding 4). Arrow points at the anchor
  // centre, kept 12px from the floating edges.
  function place(raw) {
    raw = isObj(raw) ? raw : {};
    var ax = num(raw.anchorX) || 0;
    var ay = num(raw.anchorY) || 0;
    var aw = Math.max(0, num(raw.anchorW) || 0);
    var ah = Math.max(0, num(raw.anchorH) || 0);
    var w = clamp(num(raw.w) || 200, 40, 640);
    var h = clamp(num(raw.h) || 64, 24, 640);
    var vw = num(raw.viewportW), vh = num(raw.viewportH);
    var gap = clamp(num(raw.gap) === null
      ? 8 : num(raw.gap), 0, 64);
    var side = SIDES.indexOf(raw.side) >= 0
      ? raw.side : "top";
    // coords: returns the coords.
    function coords(s) {
      if (s === "top")
        return { x: ax + aw / 2 - w / 2,
          y: ay - gap - h };
      if (s === "bottom")
        return { x: ax + aw / 2 - w / 2,
          y: ay + ah + gap };
      if (s === "left")
        return { x: ax - gap - w,
          y: ay + ah / 2 - h / 2 };
      return { x: ax + aw + gap,
        y: ay + ah / 2 - h / 2 };
    }
    // overflows: returns the overflows.
    function overflows(s) {
      var c = coords(s);
      return (vw !== null &&
          (c.x < 4 || c.x + w > vw - 4)) ||
        (vh !== null &&
          (c.y < 4 || c.y + h > vh - 4));
    }
    var opposite = { top: "bottom", bottom: "top",
      left: "right", right: "left" };
    var flipped = false;
    if (overflows(side) && !overflows(opposite[side])) {
      side = opposite[side];
      flipped = true;
    }
    var c = coords(side);
    var x = c.x, y = c.y;
    if (vw !== null)
      x = clamp(x, 4, Math.max(4, vw - w - 4));
    if (vh !== null)
      y = clamp(y, 4, Math.max(4, vh - h - 4));
    var arrow = side === "top" || side === "bottom"
      ? clamp(ax + aw / 2 - x, 12, Math.max(12, w - 12))
      : clamp(ay + ah / 2 - y, 12, Math.max(12, h - 12));
    return { x: Math.round(x), y: Math.round(y),
      w: w, h: h, side: side, flipped: flipped,
      arrow: Math.round(arrow) };
  }

  // createTooltipPopover: creates the tooltip popover model with
  // validated state and intents.
  function createTooltipPopover(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var anchors = [], byId = Object.create(null);
    var stack = []; // {id, via, placement, shownAtMs}
    var pending = null; // {id, via, showAtMs, geom}
    var hidePending = null; // {id, hideAtMs}
    var showDelayMs = clamp(
      num(opts.showDelayMs) === null
        ? 400 : Math.floor(num(opts.showDelayMs)),
      0, 5000);
    var hideDelayMs = clamp(
      num(opts.hideDelayMs) === null
        ? 150 : Math.floor(num(opts.hideDelayMs)),
      0, 5000);
    var stats = { shows: 0, hides: 0, opens: 0,
      closes: 0, actions: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "tooltip-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // define: returns the define.
    function define(raw) {
      var anchor = cleanAnchor(raw);
      if (!anchor)
        return invalid("bad-anchor",
          isObj(raw) ? raw.id : null,
          isObj(raw) ? raw.nowMs : null);
      if (!byId[anchor.id] &&
          anchors.length >= MAX_ANCHORS)
        return invalid("anchors-full", anchor.id,
          raw.nowMs);
      if (byId[anchor.id])
        anchors = anchors.map(function (a) {
          return a.id === anchor.id ? anchor : a;
        });
      else anchors.push(anchor);
      byId[anchor.id] = anchor;
      return { ok: true, id: anchor.id, intents: [] };
    }
    (Array.isArray(opts.anchors) ? opts.anchors : [])
      .forEach(function (raw) { define(raw); });

    // geomOf: returns the geom of.
    function geomOf(raw, anchor) {
      return { anchorX: raw.anchorX,
        anchorY: raw.anchorY, anchorW: raw.anchorW,
        anchorH: raw.anchorH, w: raw.w, h: raw.h,
        viewportW: raw.viewportW,
        viewportH: raw.viewportH, gap: raw.gap,
        side: SIDES.indexOf(raw.side) >= 0
          ? raw.side : anchor.side };
    }
    // showNow: shows the now.
    function showNow(anchor, via, geom, nowMs) {
      // A new tooltip replaces any visible tooltip;
      // popovers stack above, capped.
      var intents = [];
      if (anchor.kind === "tooltip") {
        stack = stack.filter(function (entry) {
          if (byId[entry.id].kind !== "tooltip")
            return true;
          stats.hides++;
          intents.push({ type: "tooltip-hide",
            id: entry.id, reason: "replaced",
            atMs: num(nowMs) });
          return false;
        });
      }
      if (stack.length >= MAX_STACK)
        return invalid("stack-full", anchor.id, nowMs);
      var placement = place(geom);
      stack.push({ id: anchor.id, via: via,
        placement: placement, shownAtMs: num(nowMs) });
      if (anchor.kind === "tooltip") {
        stats.shows++;
        intents.push({ type: "tooltip-show",
          id: anchor.id, text: anchor.text,
          via: via, placement: placement,
          atMs: num(nowMs) });
      } else {
        stats.opens++;
        intents.push({ type: "popover-open",
          id: anchor.id, title: anchor.title,
          via: via, depth: stack.length,
          placement: placement, atMs: num(nowMs) });
      }
      return { ok: true, id: anchor.id, shown: true,
        placement: placement, intents: intents };
    }
    // requestShow: requests the show.
    function requestShow(raw) {
      raw = isObj(raw) ? raw : {};
      var anchor = byId[raw.id];
      if (!anchor)
        return invalid("bad-anchor", raw.id, raw.nowMs);
      var via = ["hover", "focus", "click",
        "long-press", "program"].indexOf(raw.via) >= 0
        ? raw.via : "program";
      if (stack.some(function (e) {
            return e.id === anchor.id;
          })) {
        hidePending = null;
        return { ok: true, id: anchor.id,
          shown: true, intents: [] };
      }
      var delay = anchor.kind === "popover" ||
          via === "long-press" || via === "click"
        ? 0
        : anchor.delayMs === null
          ? showDelayMs : anchor.delayMs;
      if (!delay)
        return showNow(anchor, via,
          geomOf(raw, anchor), raw.nowMs);
      pending = { id: anchor.id, via: via,
        showAtMs: (num(raw.nowMs) || 0) + delay,
        geom: geomOf(raw, anchor) };
      return { ok: true, id: anchor.id, shown: false,
        pending: true, showAtMs: pending.showAtMs,
        intents: [] };
    }
    // hideEntry: hides the entry.
    function hideEntry(entry, reason, nowMs) {
      var anchor = byId[entry.id];
      if (anchor.kind === "tooltip") {
        stats.hides++;
        return { type: "tooltip-hide", id: entry.id,
          reason: reason, atMs: num(nowMs) };
      }
      stats.closes++;
      return { type: "popover-close", id: entry.id,
        reason: reason, depth: stack.length,
        atMs: num(nowMs) };
    }
    // hide: hides.
    function hide(raw, reason) {
      raw = isObj(raw) ? raw : {};
      if (pending && (!raw.id || pending.id === raw.id))
        pending = null;
      var intents = [];
      var kept = [];
      stack.forEach(function (entry) {
        if (!raw.id || entry.id === raw.id)
          intents.push(hideEntry(entry,
            reason || "dismiss", raw.nowMs));
        else kept.push(entry);
      });
      stack = kept;
      return { ok: true, hidden: intents.length,
        intents: intents };
    }
    // requestHide: requests the hide.
    function requestHide(raw) {
      raw = isObj(raw) ? raw : {};
      if (pending && pending.id === raw.id)
        pending = null;
      var entry = null;
      stack.forEach(function (e) {
        if (e.id === raw.id) entry = e;
      });
      if (!entry)
        return { ok: true, hidden: 0, intents: [] };
      // Popovers do not hide on hover-leave; they
      // need click/escape/outside/action.
      if (byId[entry.id].kind === "popover" &&
          (raw.via === "hover" || raw.via === "focus"))
        return { ok: true, hidden: 0, intents: [] };
      if (!hideDelayMs)
        return hide(raw, raw.via || "leave");
      hidePending = { id: raw.id,
        hideAtMs: (num(raw.nowMs) || 0) + hideDelayMs,
        via: raw.via || "leave" };
      return { ok: true, hidden: 0, pending: true,
        hideAtMs: hidePending.hideAtMs, intents: [] };
    }
    // tick: advances time-based state to the caller-supplied time.
    function tick(nowMs) {
      var now = num(nowMs);
      var intents = [];
      if (now === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      if (pending && now >= pending.showAtMs) {
        var p = pending;
        pending = null;
        var shown = showNow(byId[p.id], p.via,
          p.geom, now);
        intents = intents.concat(shown.intents);
      }
      if (hidePending && now >= hidePending.hideAtMs) {
        var hp = hidePending;
        hidePending = null;
        intents = intents.concat(
          hide({ id: hp.id, nowMs: now }, hp.via)
            .intents);
      }
      return { ok: true, intents: intents,
        visible: stack.map(function (e) {
          return e.id;
        }) };
    }
    // toggle: toggles.
    function toggle(raw) {
      raw = isObj(raw) ? raw : {};
      var anchor = byId[raw.id];
      if (!anchor)
        return invalid("bad-anchor", raw.id, raw.nowMs);
      if (stack.some(function (e) {
            return e.id === anchor.id;
          }))
        return hide(raw, "toggle");
      raw.via = "click";
      return requestShow(raw);
    }
    // escape: escapes.
    function escape(raw) {
      raw = isObj(raw) ? raw : {};
      pending = null;
      if (!stack.length)
        return { ok: true, hidden: 0, intents: [] };
      var entry = stack[stack.length - 1];
      if (!byId[entry.id].dismissible)
        return { ok: true, hidden: 0, blocked: true,
          id: entry.id, intents: [] };
      return hide({ id: entry.id, nowMs: raw.nowMs },
        "escape");
    }
    // outside: returns the outside.
    function outside(raw) {
      raw = isObj(raw) ? raw : {};
      pending = null;
      var intents = [];
      var kept = [];
      stack.forEach(function (entry) {
        if (byId[entry.id].dismissible)
          intents.push(hideEntry(entry, "outside",
            raw.nowMs));
        else kept.push(entry);
      });
      stack = kept;
      return { ok: true, hidden: intents.length,
        intents: intents };
    }
    // action: returns the action.
    function action(raw) {
      raw = isObj(raw) ? raw : {};
      var entry = stack.length
        ? stack[stack.length - 1] : null;
      if (!entry || entry.id !== raw.id ||
          byId[entry.id].kind !== "popover")
        return invalid("not-open", raw.id, raw.nowMs);
      var anchor = byId[entry.id];
      var found = null;
      anchor.actions.forEach(function (a) {
        if (a.id === raw.actionId) found = a;
      });
      if (!found || found.disabled)
        return invalid("bad-action", raw.actionId,
          raw.nowMs);
      stats.actions++;
      var intents = [{ type: "popover-action",
        id: anchor.id, actionId: found.id,
        label: found.label, danger: found.danger,
        atMs: num(raw.nowMs) }];
      if (!raw.keepOpen)
        intents = intents.concat(
          hide({ id: anchor.id, nowMs: raw.nowMs },
            "action").intents);
      return { ok: true, id: anchor.id,
        actionId: found.id, intents: intents };
    }
    // setDelays: sets the delays.
    function setDelays(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.showDelayMs !== undefined) {
        if (num(raw.showDelayMs) === null)
          return invalid("bad-delay", null, raw.nowMs);
        showDelayMs = clamp(
          Math.floor(num(raw.showDelayMs)), 0, 5000);
      }
      if (raw.hideDelayMs !== undefined) {
        if (num(raw.hideDelayMs) === null)
          return invalid("bad-delay", null, raw.nowMs);
        hideDelayMs = clamp(
          Math.floor(num(raw.hideDelayMs)), 0, 5000);
      }
      return { ok: true, showDelayMs: showDelayMs,
        hideDelayMs: hideDelayMs, intents: [] };
    }
    // view: builds the read-only view of the current state.
    // UI: tooltip popover surface descriptor/view.
    function view() {
      return { anchors: anchors.map(function (a) {
          return { id: a.id, kind: a.kind,
            title: a.title, side: a.side };
        }),
        visible: stack.map(function (entry) {
          var a = byId[entry.id];
          return { id: a.id, kind: a.kind,
            title: a.title, text: a.text,
            via: entry.via,
            placement: entry.placement,
            actions: cloneAnchor(a).actions };
        }),
        pending: pending ? { id: pending.id,
          showAtMs: pending.showAtMs } : null,
        showDelayMs: showDelayMs,
        hideDelayMs: hideDelayMs,
        stats: { shows: stats.shows,
          hides: stats.hides, opens: stats.opens,
          closes: stats.closes,
          actions: stats.actions,
          invalid: stats.invalid } };
    }
    return {
      define: define, requestShow: requestShow,
      requestHide: requestHide, hide: hide,
      toggle: toggle, tick: tick, escape: escape,
      outside: outside, action: action,
      setDelays: setDelays, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: tooltip popover surface descriptor/view.
      descriptor: function () {
        var v = view();
        var kids = [{ kind: "label",
          label: v.visible.length
            ? v.visible.map(function (o) {
                return o.kind + " " + o.id;
              }).join(", ")
            : "No tooltip/popover visible" }];
        v.visible.forEach(function (o) {
          kids.push({ kind: "label",
            label: (o.title ? o.title + ": " : "") +
              o.text });
          o.actions.forEach(function (a) {
            kids.push({ kind: "button",
              id: "popover:" + o.id + ":" + a.id,
              label: a.label,
              icon: a.danger ? "trash" : "star",
              ghost: true, disabled: a.disabled });
          });
        });
        return { kind: "panel",
          id: "tooltip-popover",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          anchors: anchors.map(cloneAnchor),
          showDelayMs: showDelayMs,
          hideDelayMs: hideDelayMs,
          // visible/pending never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.anchors))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createTooltipPopover(
          { anchors: snap.anchors,
            showDelayMs: snap.showDelayMs,
            hideDelayMs: snap.hideDelayMs });
        var fs = fresh.snapshot();
        anchors = []; byId = Object.create(null);
        stack = []; pending = null; hidePending = null;
        fs.anchors.forEach(function (raw) {
          define(raw);
        });
        showDelayMs = fs.showDelayMs;
        hideDelayMs = fs.hideDelayMs;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, anchors: anchors.length };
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
  return { createTooltipPopover: createTooltipPopover,
    place: place, SIDES: SIDES.slice() };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TooltipPopover;
if (typeof globalThis !== "undefined")
  globalThis.TooltipPopover = TooltipPopover;
