// Keyboard navigation / focus order model for view
// descriptors (tok-ui 0.99.17): pure JS, ES5,
// require()s nothing. descriptor-a11y-audit.js
// (0.99.14) reports the enabled-button focus order
// of a descriptor tree; nothing owned moving
// through it. This is that state machine: a host
// feeds it the same descriptor tree (or named
// surface map) it paints, forwards key names, and
// applies the returned focus/activate decisions.
// It paints no focus ring and routes no clicks --
// Enter/Space return the focused id and the host
// dispatches it exactly like a pointer click.
//
// Rules: depth-first paint order is tab order
// (positive tabIndex is reported, never honoured --
// reordering tab order away from paint order is how
// keyboard users get lost); disabled and id-less
// buttons are unreachable and named in diagnostics;
// duplicate ids keep the first and name the rest.
// Tab wraps by default, a trap (dialog) confines
// Tab to one surface/id set and release restores
// the pre-trap focus, each surface remembers its
// last focused id, and when a repaint removes the
// focused button focus lands on the nearest
// survivor instead of vanishing. Typeahead cycles
// labels by first letter with a caller-passed clock.
// Listeners get plain {event:...} notices; no new
// intent vocabulary is minted here.
var KeyboardNavigation = (function () {
  var MAX_FOCUSABLE = 512;
  var MAX_DEPTH = 12;
  var TYPEAHEAD_MS = 800;
  var PAGE_JUMP = 5;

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

  // Walk one descriptor tree, collecting focusable
  // entries and diagnostics. Never throws.
  function collect(tree, surface, out, diag) {
    var seenNodes = [];
    // walk: walks the entry tree depth-first.
    function walk(node, path, depth) {
      if (!isObj(node)) return;
      if (seenNodes.indexOf(node) >= 0) {
        diag.push({ rule: "cycle", surface: surface,
          path: path });
        return;
      }
      seenNodes.push(node);
      if (depth > MAX_DEPTH) {
        diag.push({ rule: "too-deep",
          surface: surface, path: path });
        return;
      }
      if (node.kind === "button") {
        var id = text(node.id, 128);
        if (!id)
          diag.push({ rule: "button-no-id",
            surface: surface, path: path });
        else if (node.disabled)
          diag.push({ rule: "disabled-skipped",
            id: id, surface: surface, path: path });
        else if (typeof node.tabIndex === "number" &&
            node.tabIndex < 0)
          diag.push({ rule: "tabindex-negative",
            id: id, surface: surface, path: path });
        else if (out.byId[id])
          diag.push({ rule: "duplicate-id", id: id,
            surface: surface, path: path });
        else if (out.entries.length >= MAX_FOCUSABLE)
          diag.push({ rule: "focus-cap", id: id,
            surface: surface, path: path });
        else {
          if (typeof node.tabIndex === "number" &&
              node.tabIndex > 0)
            diag.push({ rule: "tabindex-positive-" +
              "ignored", id: id, surface: surface,
              path: path });
          var entry = { id: id,
            label: text(node.label, 96) ||
              text(node.tooltip, 96) || id,
            surface: surface, path: path,
            index: out.entries.length };
          out.entries.push(entry);
          out.byId[id] = entry;
        }
      }
      var kids = Array.isArray(node.children)
        ? node.children : [];
      kids.forEach(function (kid, i) {
        walk(kid, path + "/" +
          (isObj(kid) && kid.kind || "?") +
          "[" + i + "]", depth + 1);
      });
    }
    walk(tree, "/" + (isObj(tree) && tree.kind || "?"),
      0);
  }

  // createKeyboardNav: creates the keyboard nav model with validated
  // state and intents.
  function createKeyboardNav(opts) {
    opts = isObj(opts) ? opts : {};
    var wrap = opts.wrap !== false;
    var entries = [], byId = dict(), diagnostics = [];
    var surfaceOrder = [];
    var currentId = null;
    var memory = dict(); // surface -> last focused id
    var trap = null; // {ids:[], restoreId}
    var typeBuffer = "", typeAtMs = null;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // current: returns the current.
    function current() {
      return currentId && byId[currentId]
        ? cloneEntry(byId[currentId]) : null;
    }
    // cloneEntry: returns the clone entry.
    function cloneEntry(e) {
      return { id: e.id, label: e.label,
        surface: e.surface, path: e.path,
        index: e.index };
    }
    // setFocus: sets the focus.
    function setFocus(id, why) {
      var prev = currentId;
      currentId = id;
      if (id && byId[id])
        memory[byId[id].surface] = id;
      if (prev !== id)
        emit({ event: "focus", id: id,
          previousId: prev, why: why || "focus" });
      return { ok: !!id, id: id, previousId: prev };
    }
    // Entries Tab may land on right now (trap-aware).
    function reachable() {
      if (!trap) return entries;
      return entries.filter(function (e) {
        return trap.ids.indexOf(e.id) >= 0;
      });
    }

    // setSurfaces: sets the surfaces.
    function setSurfaces(surfaces) {
      var oldEntries = entries;
      var oldIndex = currentId && byId[currentId]
        ? byId[currentId].index : -1;
      var out = { entries: [], byId: dict() };
      var diag = [];
      surfaceOrder = [];
      if (isObj(surfaces)) {
        // Caller order is paint order; keep it.
        Object.keys(surfaces).forEach(function (name) {
          surfaceOrder.push(name);
          collect(surfaces[name], name, out, diag);
        });
      }
      entries = out.entries;
      byId = out.byId;
      diagnostics = diag;
      // Drop memory/trap ids that no longer exist.
      Object.keys(memory).forEach(function (name) {
        if (!byId[memory[name]]) delete memory[name];
      });
      if (trap)
        trap.ids = trap.ids.filter(function (id) {
          return !!byId[id];
        });
      var movedFrom = null;
      if (currentId && !byId[currentId]) {
        movedFrom = currentId;
        // Nearest survivor: first old entry at/after
        // the old position that still exists, else
        // the last surviving one before it.
        var next = null, i;
        for (i = oldIndex; i < oldEntries.length; i++)
          if (byId[oldEntries[i].id]) {
            next = oldEntries[i].id; break;
          }
        if (!next)
          for (i = oldIndex - 1; i >= 0; i--)
            if (byId[oldEntries[i].id]) {
              next = oldEntries[i].id; break;
            }
        currentId = null;
        if (next) setFocus(next, "reconcile");
        else emit({ event: "focus-lost",
          id: movedFrom });
      }
      return { ok: true, focusable: entries.length,
        diagnostics: diagnostics.slice(),
        movedFrom: movedFrom, current: current() };
    }

    // focus: focuses.
    function focus(id) {
      if (!byId[id])
        return { ok: false, error: "unknown-id",
          id: id || null };
      if (trap && trap.ids.indexOf(id) < 0)
        return { ok: false, error: "outside-trap",
          id: id };
      var r = setFocus(id, "focus");
      r.ok = true;
      return r;
    }
    // focusSurface: focuses the surface.
    function focusSurface(name) {
      var remembered = memory[name];
      if (remembered && byId[remembered] &&
          (!trap || trap.ids.indexOf(remembered) >= 0))
        return focus(remembered);
      var first = reachable().filter(function (e) {
        return e.surface === name;
      })[0];
      if (!first)
        return { ok: false,
          error: "surface-has-no-focusable",
          surface: name || null };
      return focus(first.id);
    }
    // move: moves.
    function move(delta) {
      var list = reachable();
      if (!list.length)
        return { ok: false, error: "no-focusable" };
      var at = -1;
      list.forEach(function (e, i) {
        if (e.id === currentId) at = i;
      });
      var nextAt;
      if (at < 0)
        nextAt = delta < 0 ? list.length - 1 : 0;
      else {
        nextAt = at + delta;
        if (wrap)
          nextAt = ((nextAt % list.length) +
            list.length) % list.length;
        else
          nextAt = Math.max(0,
            Math.min(list.length - 1, nextAt));
      }
      var r = setFocus(list[nextAt].id,
        delta < 0 ? "prev" : "next");
      r.ok = true;
      r.wrapped = at >= 0 &&
        ((delta > 0 && nextAt < at) ||
         (delta < 0 && nextAt > at));
      r.atEdge = !wrap && at >= 0 &&
        nextAt === at;
      return r;
    }
    // first: returns the first.
    function first() {
      var list = reachable();
      return list.length ? focus(list[0].id)
        : { ok: false, error: "no-focusable" };
    }
    // last: returns the last.
    function last() {
      var list = reachable();
      return list.length
        ? focus(list[list.length - 1].id)
        : { ok: false, error: "no-focusable" };
    }
    // typeahead: returns the typeahead.
    function typeahead(ch, nowMs) {
      var now = typeof nowMs === "number" &&
        isFinite(nowMs) ? nowMs : 0;
      if (typeAtMs === null ||
          now - typeAtMs > TYPEAHEAD_MS)
        typeBuffer = "";
      typeAtMs = now;
      typeBuffer = (typeBuffer + ch.toLowerCase())
        .slice(0, 32);
      var list = reachable();
      if (!list.length)
        return { ok: false, error: "no-focusable" };
      var at = -1;
      list.forEach(function (e, i) {
        if (e.id === currentId) at = i;
      });
      // Single repeated letter cycles; a growing
      // buffer searches from the current entry.
      var repeated = typeBuffer.length > 1 &&
        typeBuffer.split("").every(function (c) {
          return c === typeBuffer[0];
        });
      var needle = repeated ? typeBuffer[0]
        : typeBuffer;
      var start = repeated || typeBuffer.length === 1
        ? at + 1 : Math.max(at, 0);
      for (var step = 0; step < list.length; step++) {
        var e = list[(start + step) % list.length];
        if (e.label.toLowerCase()
            .indexOf(needle) === 0) {
          var r = setFocus(e.id, "typeahead");
          r.ok = true;
          r.buffer = typeBuffer;
          return r;
        }
      }
      return { ok: false, error: "no-match",
        buffer: typeBuffer, id: currentId };
    }

    // One key door. Returns what the host should do:
    // {handled, action:"focus"|"activate"|"escape"|
    //  "none", id}. Unhandled keys pass through.
    function handleKey(key, keyOpts) {
      keyOpts = isObj(keyOpts) ? keyOpts : {};
      var k = typeof key === "string" ? key : "";
      // done: returns the done.
      var done = function (action, r) {
        return { handled: true, action: action,
          id: r && r.id !== undefined ? r.id
            : currentId,
          ok: !r || r.ok !== false,
          error: r && r.error || null,
          wrapped: !!(r && r.wrapped) };
      };
      if (k === "Tab")
        return done("focus",
          move(keyOpts.shift ? -1 : 1));
      if (k === "ArrowDown" || k === "ArrowRight")
        return done("focus", move(1));
      if (k === "ArrowUp" || k === "ArrowLeft")
        return done("focus", move(-1));
      if (k === "Home") return done("focus", first());
      if (k === "End") return done("focus", last());
      if (k === "PageDown")
        return done("focus", move(PAGE_JUMP));
      if (k === "PageUp")
        return done("focus", move(-PAGE_JUMP));
      if (k === "Enter" || k === " " ||
          k === "Spacebar") {
        if (!currentId)
          return { handled: false, action: "none",
            id: null, ok: false,
            error: "nothing-focused" };
        emit({ event: "activate", id: currentId });
        return done("activate", { ok: true,
          id: currentId });
      }
      if (k === "Escape") {
        if (trap) {
          var released = releaseTrap();
          return done("escape", released);
        }
        var prev = currentId;
        currentId = null;
        typeBuffer = "";
        emit({ event: "blur", id: prev });
        return { handled: !!prev, action: "escape",
          id: null, previousId: prev, ok: true };
      }
      if (k.length === 1 && !keyOpts.ctrl &&
          !keyOpts.alt && !keyOpts.meta &&
          k > " ")
        return done("focus",
          typeahead(k, keyOpts.nowMs));
      return { handled: false, action: "none",
        id: currentId, ok: true };
    }

    // setTrap: sets the trap.
    function setTrap(target) {
      var ids;
      if (Array.isArray(target))
        ids = target.filter(function (id) {
          return !!byId[id];
        });
      else
        ids = entries.filter(function (e) {
          return e.surface === target;
        }).map(function (e) { return e.id; });
      if (!ids.length)
        return { ok: false,
          error: "trap-has-no-focusable" };
      trap = { ids: ids.slice(0, MAX_FOCUSABLE),
        restoreId: currentId };
      emit({ event: "trap", ids: trap.ids.slice() });
      if (!currentId ||
          trap.ids.indexOf(currentId) < 0)
        setFocus(trap.ids[0], "trap");
      return { ok: true, ids: trap.ids.slice(),
        id: currentId };
    }
    // releaseTrap: releases the trap.
    function releaseTrap() {
      if (!trap)
        return { ok: false, error: "no-trap",
          id: currentId };
      var restoreId = trap.restoreId;
      trap = null;
      emit({ event: "trap-release",
        restoreId: restoreId });
      if (restoreId && byId[restoreId]) {
        var r = setFocus(restoreId, "trap-release");
        r.ok = true;
        return r;
      }
      return { ok: true, id: currentId };
    }

    // descriptor: builds the interface descriptor for the current state.
    // UI: keyboard navigation surface descriptor/view.
    function descriptor() {
      var cur = current();
      return { kind: "panel", id: "keyboard",
        children: [{ kind: "col", children: [
          { kind: "label",
            label: cur ? "Focused: " + cur.label
              : "Nothing focused", dim: !cur },
          { kind: "row", children: [
            { kind: "button", id: "keyboard:prev",
              label: "Previous", ghost: true,
              disabled: !entries.length },
            { kind: "button", id: "keyboard:next",
              label: "Next", ghost: true,
              disabled: !entries.length },
            { kind: "button",
              id: "keyboard:activate",
              label: "Activate", primary: !!cur,
              disabled: !cur } ] } ] } ] };
    }

    return {
      setSurfaces: setSurfaces,
      // setTree: sets the tree.
      setTree: function (tree, surface) {
        var map = {};
        map[text(surface, 64) || "surface"] = tree;
        return setSurfaces(map);
      },
      // focusOrder: focuses the order.
      focusOrder: function () {
        return entries.map(function (e) {
          return e.id;
        });
      },
      // entries: returns the entries.
      entries: function () {
        return entries.map(cloneEntry);
      },
      // diagnostics: returns the diagnostics.
      diagnostics: function () {
        return diagnostics.slice();
      },
      // surfaces: returns the surfaces.
      surfaces: function () {
        return surfaceOrder.slice();
      },
      current: current,
      focus: focus,
      focusSurface: focusSurface,
      // next: returns the next entry.
      next: function () { return move(1); },
      // prev: returns the prev.
      prev: function () { return move(-1); },
      move: move,
      first: first,
      last: last,
      handleKey: handleKey,
      setTrap: setTrap,
      releaseTrap: releaseTrap,
      // trapped: returns the trapped.
      trapped: function () {
        return trap ? trap.ids.slice() : null;
      },
      descriptor: descriptor,
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var mem = {};
        Object.keys(memory).forEach(function (name) {
          mem[name] = memory[name];
        });
        return { version: 1, currentId: currentId,
          memory: mem };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap))
          return { ok: false, error: "bad-snapshot" };
        var dropped = 0;
        memory = dict();
        if (isObj(snap.memory))
          Object.keys(snap.memory)
            .slice(0, 64).forEach(function (name) {
              var id = snap.memory[name];
              if (byId[id] &&
                  byId[id].surface === name)
                memory[name] = id;
              else dropped++;
            });
        // A trap is transient dialog state: it never
        // restores, and restore clears any live one.
        trap = null;
        if (snap.currentId && byId[snap.currentId])
          setFocus(snap.currentId, "restore");
        else {
          if (snap.currentId) dropped++;
          currentId = null;
        }
        return { ok: true, dropped: dropped,
          current: current() };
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

  return { createKeyboardNav: createKeyboardNav,
    MAX_FOCUSABLE: MAX_FOCUSABLE,
    TYPEAHEAD_MS: TYPEAHEAD_MS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = KeyboardNavigation;
if (typeof globalThis !== "undefined")
  globalThis.KeyboardNavigation = KeyboardNavigation;
