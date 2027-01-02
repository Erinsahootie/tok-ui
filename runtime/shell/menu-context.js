// Menu / context-menu model (tok-ui 0.99.37):
// pure JS, ES5, require()s nothing. Menu trees as
// data -- actions, toggles, radio groups,
// separators, headers and submenus to a capped
// depth -- with one open path at a time, keyboard
// navigation that skips disabled/separator/header
// rows, typeahead, and deterministic placement
// clamped into a caller viewport. Context menus
// are the same tree opened against a target id.
// The host paints and executes menu-activate /
// menu-check; this model never runs a command.
// Open path, active row and typeahead buffer
// never snapshot; definitions and checked state do.
var MenuContext = (function () {
  var MAX_MENUS = 32, MAX_ITEMS = 64, MAX_DEPTH = 4,
    MAX_TOTAL = 512;
  var KINDS = ["action", "toggle", "radio",
    "separator", "header", "submenu"];
  var OPEN_KINDS = ["menu", "context", "menubar"];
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
  // Returns {items, total} or null. Ids must be
  // unique across the whole tree so an activate
  // intent names exactly one row.
  function cleanItems(raw, depth, seen) {
    if (!Array.isArray(raw) || !raw.length ||
        raw.length > MAX_ITEMS || depth > MAX_DEPTH)
      return null;
    var out = [], total = 0;
    for (var i = 0; i < raw.length; i++) {
      var r = raw[i];
      if (!isObj(r) || hasSecret(r, 0)) return null;
      var kind = KINDS.indexOf(r.kind) >= 0
        ? r.kind : "action";
      if (kind === "separator") {
        out.push({ id: null, kind: kind, label: "",
          disabled: true, checked: false,
          shortcut: "", icon: "", badge: "",
          danger: false, group: null, children: null });
        total++;
        continue;
      }
      var id = typeof r.id === "string" ? r.id : "";
      var label = cleanText(r.label, 64);
      if (!ID_RE.test(id) || !label || seen[id])
        return null;
      seen[id] = true;
      var item = { id: id, kind: kind, label: label,
        disabled: !!r.disabled,
        checked: kind === "toggle" || kind === "radio"
          ? !!r.checked : false,
        shortcut: cleanText(r.shortcut, 24),
        icon: typeof r.icon === "string" &&
          ID_RE.test(r.icon) ? r.icon : "",
        badge: cleanText(r.badge, 8),
        danger: !!r.danger,
        group: kind === "radio" &&
          typeof r.group === "string" &&
          ID_RE.test(r.group) ? r.group : null,
        children: null };
      if (kind === "radio" && !item.group)
        return null;
      if (kind === "submenu") {
        var sub = cleanItems(r.children, depth + 1,
          seen);
        if (!sub) return null;
        item.children = sub.items;
        total += sub.total;
      }
      out.push(item);
      total++;
      if (total > MAX_TOTAL) return null;
    }
    // One checked radio per group per level: first
    // checked wins, the rest are coerced off.
    var groups = Object.create(null);
    out.forEach(function (item) {
      if (item.kind === "radio" && item.checked) {
        if (groups[item.group]) item.checked = false;
        else groups[item.group] = true;
      }
    });
    return { items: out, total: total };
  }
  // cloneItems: returns the clone items.
  function cloneItems(items) {
    return items.map(function (item) {
      return { id: item.id, kind: item.kind,
        label: item.label, disabled: item.disabled,
        checked: item.checked,
        shortcut: item.shortcut, icon: item.icon,
        badge: item.badge, danger: item.danger,
        group: item.group,
        children: item.children
          ? cloneItems(item.children) : null };
    });
  }
  // findItem: finds the item.
  function findItem(items, id, path) {
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id)
        return { item: items[i], siblings: items,
          path: path.concat([id]) };
      if (items[i].children) {
        var hit = findItem(items[i].children, id,
          path.concat([items[i].id]));
        if (hit) return hit;
      }
    }
    return null;
  }
  // focusable: returns the focusable.
  function focusable(item) {
    return !!item && !item.disabled &&
      item.kind !== "separator" &&
      item.kind !== "header";
  }
  // Deterministic placement: prefer below-right of
  // the anchor point, flip when the estimated menu
  // box would leave the viewport, then clamp.
  function place(raw) {
    raw = isObj(raw) ? raw : {};
    var x = num(raw.x) || 0, y = num(raw.y) || 0;
    var w = clamp(num(raw.w) || 220, 80, 640);
    var h = clamp(num(raw.h) || 280, 40, 900);
    var vw = num(raw.viewportW), vh = num(raw.viewportH);
    var flippedX = false, flippedY = false;
    if (vw !== null && x + w > vw && x - w >= 0) {
      x = x - w; flippedX = true;
    }
    if (vh !== null && y + h > vh && y - h >= 0) {
      y = y - h; flippedY = true;
    }
    if (vw !== null) x = clamp(x, 0, Math.max(0, vw - w));
    if (vh !== null) y = clamp(y, 0, Math.max(0, vh - h));
    return { x: Math.round(x), y: Math.round(y),
      w: w, h: h, flippedX: flippedX,
      flippedY: flippedY };
  }

  // createMenuContext: creates the menu context model with validated
  // state and intents.
  function createMenuContext(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var menus = [], byId = Object.create(null);
    var openState = null; // {menuId, kind, targetId,
    // path:[submenu ids], activeId, placement}
    var typeahead = "", typeaheadAt = null;
    var stats = { opens: 0, closes: 0,
      activates: 0, checks: 0, invalid: 0 };
    var listeners = [];

    // define: returns the define.
    function define(raw) {
      raw = isObj(raw) ? raw : {};
      var id = typeof raw.id === "string" ? raw.id : "";
      var cleaned = ID_RE.test(id) && !hasSecret(raw, 0)
        ? cleanItems(raw.items, 1, Object.create(null))
        : null;
      if (!cleaned)
        return invalid("bad-menu", id, raw.nowMs);
      if (!byId[id] && menus.length >= MAX_MENUS)
        return invalid("menus-full", id, raw.nowMs);
      var menu = { id: id,
        label: cleanText(raw.label, 64) || id,
        items: cleaned.items, total: cleaned.total };
      if (byId[id]) {
        menus = menus.map(function (m) {
          return m.id === id ? menu : m;
        });
        if (openState && openState.menuId === id)
          openState = null;
      } else menus.push(menu);
      byId[id] = menu;
      return { ok: true, id: id, total: menu.total,
        intents: [] };
    }
    (Array.isArray(opts.menus) ? opts.menus : [])
      .forEach(function (raw) { define(raw); });

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "menu-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // levelItems: returns the level items.
    function levelItems() {
      if (!openState) return null;
      var items = byId[openState.menuId].items;
      for (var i = 0; i < openState.path.length; i++) {
        var hit = findItem(items, openState.path[i], []);
        if (!hit || !hit.item.children) return null;
        items = hit.item.children;
      }
      return items;
    }
    // firstFocusable: returns the first focusable.
    function firstFocusable(items, fromEnd) {
      var order = fromEnd
        ? items.slice().reverse() : items;
      for (var i = 0; i < order.length; i++)
        if (focusable(order[i])) return order[i].id;
      return null;
    }
    // open: opens.
    function open(raw) {
      raw = isObj(raw) ? raw : {};
      var menu = byId[raw.menuId];
      if (!menu)
        return invalid("bad-menu", raw.menuId,
          raw.nowMs);
      var kind = OPEN_KINDS.indexOf(raw.kind) >= 0
        ? raw.kind : "menu";
      if (kind === "context" &&
          !(typeof raw.targetId === "string" &&
            raw.targetId && raw.targetId.length <= 128))
        return invalid("bad-target", raw.targetId,
          raw.nowMs);
      var placement = place(raw);
      openState = { menuId: menu.id, kind: kind,
        targetId: kind === "context"
          ? raw.targetId : null,
        path: [],
        activeId: firstFocusable(menu.items, false),
        placement: placement };
      typeahead = ""; typeaheadAt = null;
      stats.opens++;
      return { ok: true, menuId: menu.id, kind: kind,
        activeId: openState.activeId,
        placement: placement,
        intents: [{ type: "menu-open",
          menuId: menu.id, kind: kind,
          targetId: openState.targetId,
          depth: 1, placement: placement,
          atMs: num(raw.nowMs) }] };
    }
    // close: closes.
    function close(raw, reason) {
      raw = isObj(raw) ? raw : {};
      if (!openState)
        return { ok: true, closed: false, intents: [] };
      var was = openState;
      openState = null;
      typeahead = ""; typeaheadAt = null;
      stats.closes++;
      return { ok: true, closed: true,
        menuId: was.menuId,
        intents: [{ type: "menu-close",
          menuId: was.menuId, kind: was.kind,
          targetId: was.targetId,
          reason: reason || "dismiss",
          atMs: num(raw.nowMs) }] };
    }
    // activate: activates.
    // UI: menu context element events.
    function activate(raw) {
      raw = isObj(raw) ? raw : {};
      if (!openState)
        return invalid("not-open", raw.id, raw.nowMs);
      var menu = byId[openState.menuId];
      var hit = findItem(menu.items,
        raw.id || openState.activeId, []);
      if (!hit || !focusable(hit.item))
        return invalid("bad-item", raw.id, raw.nowMs);
      var item = hit.item;
      if (item.kind === "submenu") {
        // Path is the submenu chain above this row
        // plus the row itself.
        openState.path = hit.path.slice();
        openState.activeId =
          firstFocusable(item.children, false);
        stats.opens++;
        return { ok: true, opened: item.id,
          activeId: openState.activeId,
          depth: openState.path.length + 1,
          intents: [{ type: "menu-open",
            menuId: menu.id, kind: openState.kind,
            targetId: openState.targetId,
            submenuId: item.id,
            depth: openState.path.length + 1,
            placement: openState.placement,
            atMs: num(raw.nowMs) }] };
      }
      var intents = [];
      if (item.kind === "toggle" ||
          item.kind === "radio") {
        if (item.kind === "toggle")
          item.checked = !item.checked;
        else {
          hit.siblings.forEach(function (sib) {
            if (sib.kind === "radio" &&
                sib.group === item.group)
              sib.checked = sib === item;
          });
        }
        stats.checks++;
        intents.push({ type: "menu-check",
          menuId: menu.id, id: item.id,
          kind: item.kind, group: item.group,
          checked: item.checked,
          targetId: openState.targetId,
          atMs: num(raw.nowMs) });
      } else {
        stats.activates++;
        intents.push({ type: "menu-activate",
          menuId: menu.id, id: item.id,
          label: item.label, danger: item.danger,
          targetId: openState.targetId,
          path: hit.path.slice(),
          atMs: num(raw.nowMs) });
      }
      var result = { ok: true, id: item.id,
        kind: item.kind, checked: item.checked,
        intents: intents };
      if (!raw.keepOpen) {
        var closed = close(raw, "activate");
        result.intents = intents.concat(closed.intents);
        result.closed = true;
      } else {
        openState.activeId = item.id;
        result.closed = false;
      }
      return result;
    }
    // moveActive: moves the active.
    function moveActive(delta) {
      var items = levelItems();
      if (!items) return null;
      var rows = items.filter(focusable);
      if (!rows.length) return null;
      var at = -1;
      rows.forEach(function (row, i) {
        if (row.id === openState.activeId) at = i;
      });
      var next = at < 0
        ? (delta > 0 ? 0 : rows.length - 1)
        : (at + delta + rows.length) % rows.length;
      openState.activeId = rows[next].id;
      return openState.activeId;
    }
    // key: returns the key.
    function key(raw) {
      raw = isObj(raw) ? raw : {};
      if (!openState)
        return invalid("not-open", raw.key, raw.nowMs);
      var k = typeof raw.key === "string"
        ? raw.key : "";
      var items = levelItems();
      if (k === "down" || k === "up")
        return { ok: true,
          activeId: moveActive(k === "down" ? 1 : -1),
          intents: [] };
      if (k === "home" || k === "end") {
        openState.activeId =
          firstFocusable(items, k === "end");
        return { ok: true,
          activeId: openState.activeId, intents: [] };
      }
      if (k === "right") {
        var hit = findItem(
          byId[openState.menuId].items,
          openState.activeId, []);
        if (hit && hit.item.kind === "submenu" &&
            focusable(hit.item))
          return activate({ id: hit.item.id,
            nowMs: raw.nowMs });
        return { ok: true,
          activeId: openState.activeId, intents: [] };
      }
      if (k === "left") {
        if (openState.path.length) {
          var parent = openState.path.pop();
          openState.activeId = parent;
          return { ok: true, activeId: parent,
            depth: openState.path.length + 1,
            intents: [] };
        }
        return close(raw, "escape");
      }
      if (k === "escape") {
        if (openState.path.length) {
          var up = openState.path.pop();
          openState.activeId = up;
          return { ok: true, activeId: up,
            depth: openState.path.length + 1,
            intents: [] };
        }
        return close(raw, "escape");
      }
      if (k === "enter" || k === "space")
        return activate({ nowMs: raw.nowMs,
          keepOpen: raw.keepOpen });
      if (k.length === 1) {
        // Typeahead: buffer resets after 800ms on
        // the caller clock; repeated same letter
        // cycles through matches.
        var now = num(raw.nowMs);
        if (now === null || typeaheadAt === null ||
            now - typeaheadAt > 800 ||
            typeahead === k.toLowerCase())
          typeahead = k.toLowerCase();
        else typeahead =
          (typeahead + k.toLowerCase()).slice(0, 16);
        typeaheadAt = now;
        var rows = items.filter(focusable);
        var start = 0;
        rows.forEach(function (row, i) {
          if (row.id === openState.activeId)
            start = i + 1;
        });
        for (var i = 0; i < rows.length; i++) {
          var row = rows[(start + i) % rows.length];
          if (row.label.toLowerCase()
              .indexOf(typeahead) === 0) {
            openState.activeId = row.id;
            break;
          }
        }
        return { ok: true,
          activeId: openState.activeId,
          typeahead: typeahead, intents: [] };
      }
      return invalid("bad-key", k, raw.nowMs);
    }
    // hover: handles hover over.
    function hover(raw) {
      raw = isObj(raw) ? raw : {};
      if (!openState)
        return invalid("not-open", raw.id, raw.nowMs);
      var hit = findItem(byId[openState.menuId].items,
        raw.id, []);
      if (!hit || !focusable(hit.item))
        return invalid("bad-item", raw.id, raw.nowMs);
      openState.path = hit.path.slice(0, -1);
      openState.activeId = hit.item.id;
      return { ok: true, activeId: hit.item.id,
        depth: openState.path.length + 1,
        intents: [] };
    }
    // setChecked: sets the checked.
    function setChecked(raw) {
      raw = isObj(raw) ? raw : {};
      var menu = byId[raw.menuId];
      var hit = menu
        ? findItem(menu.items, raw.id, []) : null;
      if (!hit || (hit.item.kind !== "toggle" &&
          hit.item.kind !== "radio"))
        return invalid("bad-item", raw.id, raw.nowMs);
      var item = hit.item;
      if (item.kind === "radio" && raw.checked)
        hit.siblings.forEach(function (sib) {
          if (sib.kind === "radio" &&
              sib.group === item.group)
            sib.checked = sib === item;
        });
      else item.checked = !!raw.checked;
      stats.checks++;
      return { ok: true, id: item.id,
        checked: item.checked,
        intents: [{ type: "menu-check",
          menuId: menu.id, id: item.id,
          kind: item.kind, group: item.group,
          checked: item.checked, targetId: null,
          atMs: num(raw.nowMs) }] };
    }
    // setDisabled: sets the disabled.
    function setDisabled(raw) {
      raw = isObj(raw) ? raw : {};
      var menu = byId[raw.menuId];
      var hit = menu
        ? findItem(menu.items, raw.id, []) : null;
      if (!hit || hit.item.kind === "separator" ||
          hit.item.kind === "header")
        return invalid("bad-item", raw.id, raw.nowMs);
      hit.item.disabled = !!raw.disabled;
      if (openState && openState.menuId === menu.id &&
          openState.activeId === hit.item.id &&
          hit.item.disabled)
        openState.activeId =
          firstFocusable(levelItems() || [], false);
      return { ok: true, id: hit.item.id,
        disabled: hit.item.disabled, intents: [] };
    }
    // view: builds the read-only view of the current state.
    // UI: menu context surface descriptor/view.
    function view() {
      var items = levelItems();
      return { menus: menus.map(function (m) {
          return { id: m.id, label: m.label,
            total: m.total };
        }),
        open: openState ? {
          menuId: openState.menuId,
          kind: openState.kind,
          targetId: openState.targetId,
          path: openState.path.slice(),
          depth: openState.path.length + 1,
          activeId: openState.activeId,
          placement: openState.placement,
          items: items ? cloneItems(items) : []
        } : null,
        stats: { opens: stats.opens,
          closes: stats.closes,
          activates: stats.activates,
          checks: stats.checks,
          invalid: stats.invalid } };
    }
    return {
      define: define, open: open,
      // openContext: opens the context.
      openContext: function (raw) {
        raw = isObj(raw) ? raw : {};
        raw.kind = "context"; return open(raw);
      },
      // close: closes.
      close: function (raw) {
        return close(raw, isObj(raw) && raw.reason
          ? cleanText(raw.reason, 32) : "dismiss");
      },
      // outsideClick: handles a click on the outside.
      outsideClick: function (raw) {
        return close(raw, "outside");
      },
      activate: activate, key: key, hover: hover,
      setChecked: setChecked,
      setDisabled: setDisabled, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: menu context surface descriptor/view.
      descriptor: function () {
        var v = view();
        var kids = [{ kind: "label",
          label: v.open
            ? "Menu " + v.open.menuId + " (" +
              v.open.kind + ")"
            : "Menu closed" }];
        if (v.open)
          v.open.items.slice(0, 16).forEach(
            function (item) {
              if (item.kind === "separator" ||
                  item.kind === "header") {
                kids.push({ kind: "label",
                  label: item.label || "---" });
              } else {
                kids.push({ kind: "button",
                  id: "menu:" + item.id,
                  label: (item.checked ? "[x] " : "") +
                    item.label +
                    (item.kind === "submenu"
                      ? " >" : "") +
                    (item.shortcut
                      ? "  " + item.shortcut : ""),
                  icon: item.icon || "star",
                  ghost: true,
                  disabled: item.disabled });
              }
            });
        return { kind: "panel", id: "menu-context",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          menus: menus.map(function (m) {
            return { id: m.id, label: m.label,
              items: cloneItems(m.items) };
          }),
          // open path/active/typeahead never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.menus))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createMenuContext(
          { menus: snap.menus });
        var fs = fresh.snapshot();
        menus = []; byId = Object.create(null);
        fs.menus.forEach(function (raw) {
          define(raw);
        });
        openState = null;
        typeahead = ""; typeaheadAt = null;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, menus: menus.length };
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
  return { createMenuContext: createMenuContext,
    place: place, KINDS: KINDS.slice(),
    MAX_DEPTH: MAX_DEPTH };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MenuContext;
if (typeof globalThis !== "undefined")
  globalThis.MenuContext = MenuContext;
