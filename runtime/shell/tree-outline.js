// Tree / outline editor model (tok-ui 0.99.30):
// pure JS, ES5, require()s nothing. A capped
// node tree with expand/collapse, visible-row
// flattening, keyboard cursor, single/range
// selection, tri-state checkboxes, ancestor-
// keeping filter, validated moves (before /
// after / inside, cycles refused by name),
// rename edit sessions, and a lazy-children
// host seam (tree-load-request out,
// reportChildren back). Deterministic: sibling
// order is insertion order unless sortChildren
// is called; no clock except caller nowMs.
// Edit sessions and pending loads never
// snapshot; nodes, expansion and selection do.
var TreeOutline = (function () {
  var MAX_NODES = 5000;
  var MAX_DEPTH = 32;
  var MAX_LABEL = 256;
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
  // text: returns display text for a value.
  function text(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap || 96);
  }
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

  // createTreeOutline: creates the tree outline model with validated
  // state and intents.
  function createTreeOutline(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var checkboxes = !!opts.checkboxes;
    var multiSelect = opts.multiSelect !== false;
    var nodes = Object.create(null);
    // id -> {id,label,parent,children[],expanded,
    //        checked,disabled,hasChildren,loaded}
    var roots = [];
    var cursor = null; // node id
    var selected = Object.create(null);
    var anchor = null;
    var filterQuery = "";
    var editing = null; // {id, draft}
    var pendingLoads = Object.create(null);
    var stats = { moves: 0, edits: 0, loads: 0,
      activations: 0 };
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // depthOf: returns the depth of.
    function depthOf(id) {
      var d = 0, cur = nodes[id];
      while (cur && cur.parent) {
        d++; cur = nodes[cur.parent];
        if (d > MAX_DEPTH + 1) break;
      }
      return d;
    }
    // isAncestor: reports whether the ancestor condition holds.
    function isAncestor(a, b) {
      // Is a an ancestor of (or equal to) b?
      var cur = b;
      while (cur) {
        if (cur === a) return true;
        cur = nodes[cur] ? nodes[cur].parent : null;
      }
      return false;
    }
    // subtreeIds: returns the subtree ids.
    function subtreeIds(id, out) {
      out.push(id);
      nodes[id].children.forEach(function (c) {
        subtreeIds(c, out);
      });
      return out;
    }
    // cloneNode: returns the clone node.
    function cloneNode(n) {
      return { id: n.id, label: n.label,
        parent: n.parent,
        children: n.children.slice(),
        expanded: n.expanded, checked: n.checked,
        disabled: n.disabled,
        hasChildren: n.hasChildren,
        loaded: n.loaded, depth: depthOf(n.id) };
    }
    // addNode: adds the node.
    function addNode(raw) {
      if (!isObj(raw) || hasSecret(raw, 0))
        return { ok: false, error: "bad-node" };
      var id = text(raw.id, 64);
      if (!/^[a-z][a-z0-9-]*$/.test(id))
        return { ok: false, error: "bad-node" };
      if (nodes[id])
        return { ok: false, error: "duplicate-id",
          id: id };
      if (Object.keys(nodes).length >= MAX_NODES)
        return { ok: false, error: "too-many-nodes",
          cap: MAX_NODES };
      var parent = raw.parent === undefined ||
          raw.parent === null ? null : raw.parent;
      if (parent !== null && !nodes[parent])
        return { ok: false, error: "unknown-parent",
          parent: parent };
      if (parent !== null &&
          depthOf(parent) + 1 > MAX_DEPTH)
        return { ok: false, error: "too-deep",
          cap: MAX_DEPTH };
      var label = text(raw.label, MAX_LABEL);
      if (!label) return { ok: false,
        error: "bad-label" };
      var node = { id: id, label: label,
        parent: parent, children: [],
        expanded: !!raw.expanded,
        checked: !!raw.checked,
        disabled: !!raw.disabled,
        hasChildren: !!raw.hasChildren,
        loaded: raw.hasChildren ? false : true };
      nodes[id] = node;
      if (parent === null) roots.push(id);
      else {
        nodes[parent].children.push(id);
        nodes[parent].hasChildren = true;
        nodes[parent].loaded = true;
      }
      if (!cursor) cursor = id;
      // Nested children seed a whole outline.
      var dropped = 0;
      if (Array.isArray(raw.children))
        raw.children.forEach(function (child) {
          var c = isObj(child) ? {
            id: child.id, label: child.label,
            parent: id, expanded: child.expanded,
            checked: child.checked,
            disabled: child.disabled,
            hasChildren: child.hasChildren,
            children: child.children } : child;
          if (!addNode(c).ok) dropped++;
        });
      return { ok: true, node: cloneNode(node),
        dropped: dropped };
    }
    // removeNode: removes the node.
    function removeNode(id) {
      if (!nodes[id])
        return { ok: false, error: "unknown-node" };
      var ids = subtreeIds(id, []);
      var parent = nodes[id].parent;
      var siblings = parent === null ? roots
        : nodes[parent].children;
      var at = siblings.indexOf(id);
      siblings.splice(at, 1);
      ids.forEach(function (x) {
        delete nodes[x];
        delete selected[x];
        delete pendingLoads[x];
      });
      if (parent !== null && nodes[parent] &&
          !nodes[parent].children.length)
        nodes[parent].hasChildren = false;
      if (editing && ids.indexOf(editing.id) >= 0)
        editing = null;
      if (cursor && ids.indexOf(cursor) >= 0)
        cursor = siblings[Math.min(at,
          siblings.length - 1)] || parent ||
          roots[0] || null;
      if (anchor && ids.indexOf(anchor) >= 0)
        anchor = null;
      return { ok: true, removed: ids.length,
        cursor: cursor };
    }
    // matchesFilter: filters the matches.
    function matchesFilter(id) {
      if (!filterQuery) return true;
      var q = filterQuery.toLowerCase();
      var found = false;
      subtreeIds(id, []).forEach(function (x) {
        if (nodes[x].label.toLowerCase()
            .indexOf(q) >= 0) found = true;
      });
      return found;
    }
    // visibleRows: reports whether it is visible the rows.
    function visibleRows() {
      var rows = [];
      // walk: walks the entry tree depth-first.
      function walk(ids, depth) {
        ids.forEach(function (id) {
          if (!matchesFilter(id)) return;
          var n = nodes[id];
          rows.push({ id: id, label: n.label,
            depth: depth, parent: n.parent,
            hasChildren: n.hasChildren ||
              n.children.length > 0,
            expanded: n.expanded,
            checked: checkState(id),
            disabled: n.disabled,
            selected: !!selected[id],
            cursor: cursor === id,
            loaded: n.loaded });
          // A filter force-shows matching
          // descendants without touching the
          // stored expansion state.
          if (n.expanded || filterQuery)
            walk(n.children, depth + 1);
        });
      }
      walk(roots, 0);
      return rows;
    }
    // checkState: checks the state.
    function checkState(id) {
      if (!checkboxes) return null;
      var n = nodes[id];
      if (!n.children.length)
        return n.checked ? "checked" : "unchecked";
      var states = n.children.map(checkState);
      var all = states.every(function (s) {
        return s === "checked";
      });
      var none = states.every(function (s) {
        return s === "unchecked";
      });
      return all ? "checked" : none ? "unchecked"
        : "mixed";
    }
    // setChecked: sets the checked.
    function setChecked(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id];
      if (!checkboxes)
        return { ok: false, error: "no-checkboxes",
          intents: [] };
      if (!n || n.disabled)
        return { ok: false, error: "unknown-node",
          intents: [] };
      var value = raw.checked === undefined
        ? checkState(raw.id) !== "checked"
        : !!raw.checked;
      subtreeIds(raw.id, []).forEach(function (x) {
        if (!nodes[x].disabled)
          nodes[x].checked = value;
      });
      return { ok: true, id: raw.id,
        checked: checkState(raw.id),
        intents: [{ type: "tree-check", id: raw.id,
          checked: checkState(raw.id),
          atMs: num(raw.nowMs) }] };
    }
    // setExpanded: sets the expanded.
    function setExpanded(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id];
      if (!n) return { ok: false,
        error: "unknown-node", intents: [] };
      var expanded = raw.expanded === undefined
        ? !n.expanded : !!raw.expanded;
      n.expanded = expanded;
      var intents = [{ type: "tree-expand",
        id: n.id, expanded: expanded,
        atMs: num(raw.nowMs) }];
      // Lazy seam: expanding an unloaded node
      // asks the host for its children once.
      if (expanded && n.hasChildren && !n.loaded &&
          !pendingLoads[n.id]) {
        pendingLoads[n.id] = true;
        stats.loads++;
        intents.push({ type: "tree-load-request",
          id: n.id, atMs: num(raw.nowMs) });
      }
      return { ok: true, id: n.id,
        expanded: expanded, intents: intents };
    }
    // reportChildren: reports the children.
    function reportChildren(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id];
      if (!n || !pendingLoads[n.id])
        return { ok: false, error: "no-pending-load",
          intents: [] };
      delete pendingLoads[n.id];
      n.loaded = true;
      var added = 0, dropped = 0;
      (Array.isArray(raw.children)
        ? raw.children : []).forEach(function (child) {
        var c = isObj(child) ? {
          id: child.id, label: child.label,
          parent: n.id, expanded: child.expanded,
          checked: child.checked,
          disabled: child.disabled,
          hasChildren: child.hasChildren,
          children: child.children } : child;
        if (addNode(c).ok) added++; else dropped++;
      });
      n.hasChildren = n.children.length > 0;
      return { ok: true, id: n.id, added: added,
        dropped: dropped, intents: [] };
    }
    // selectionIntent: returns the selection intent.
    function selectionIntent(nowMs) {
      var ids = visibleRows().filter(function (r) {
        return r.selected;
      }).map(function (r) { return r.id; });
      // Selected-but-hidden ids still count.
      Object.keys(selected).forEach(function (id) {
        if (ids.indexOf(id) < 0) ids.push(id);
      });
      return { type: "tree-selection",
        selected: ids, cursor: cursor, atMs: nowMs };
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id];
      if (!n) return { ok: false,
        error: "unknown-node", intents: [] };
      cursor = n.id;
      if (raw.range && multiSelect && anchor &&
          nodes[anchor]) {
        var rows = visibleRows();
        var a = -1, b = -1;
        rows.forEach(function (r, i) {
          if (r.id === anchor) a = i;
          if (r.id === n.id) b = i;
        });
        if (a >= 0 && b >= 0) {
          selected = Object.create(null);
          for (var i = Math.min(a, b);
              i <= Math.max(a, b); i++)
            if (!rows[i].disabled)
              selected[rows[i].id] = true;
        } else {
          selected = Object.create(null);
          selected[n.id] = true;
        }
      } else if (raw.toggle && multiSelect) {
        if (selected[n.id]) delete selected[n.id];
        else if (!n.disabled) selected[n.id] = true;
        anchor = n.id;
      } else {
        selected = Object.create(null);
        if (!n.disabled) selected[n.id] = true;
        anchor = n.id;
      }
      var intent = selectionIntent(num(raw.nowMs));
      return { ok: true, cursor: cursor,
        selected: intent.selected,
        intents: [intent] };
    }
    // moveCursor: moves the cursor by a delta, clamped to the list.
    function moveCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var rows = visibleRows();
      if (!rows.length)
        return { ok: false, error: "empty",
          intents: [] };
      var at = -1;
      rows.forEach(function (r, i) {
        if (r.id === cursor) at = i;
      });
      if (at < 0) at = 0;
      var key = text(raw.key, 32);
      var intents = [];
      if (key === "down")
        at = Math.min(rows.length - 1, at + 1);
      else if (key === "up")
        at = Math.max(0, at - 1);
      else if (key === "home") at = 0;
      else if (key === "end") at = rows.length - 1;
      else if (key === "page-down")
        at = Math.min(rows.length - 1, at + 10);
      else if (key === "page-up")
        at = Math.max(0, at - 10);
      else if (key === "right") {
        var row = rows[at];
        if (row.hasChildren && !row.expanded)
          return setExpanded({ id: row.id,
            expanded: true, nowMs: raw.nowMs });
        if (row.hasChildren && at + 1 < rows.length)
          at = at + 1;
      } else if (key === "left") {
        var row2 = rows[at];
        if (row2.hasChildren && row2.expanded &&
            !filterQuery)
          return setExpanded({ id: row2.id,
            expanded: false, nowMs: raw.nowMs });
        if (row2.parent) {
          rows.forEach(function (r, i) {
            if (r.id === row2.parent) at = i;
          });
        }
      } else if (key === "activate") {
        return activate(raw);
      } else {
        return { ok: false, error: "bad-key",
          intents: [] };
      }
      cursor = rows[at].id;
      if (!raw.extend) {
        selected = Object.create(null);
        if (!rows[at].disabled)
          selected[cursor] = true;
        anchor = cursor;
      } else if (anchor) {
        return select({ id: cursor, range: true,
          nowMs: raw.nowMs });
      }
      intents.push(selectionIntent(num(raw.nowMs)));
      return { ok: true, cursor: cursor, index: at,
        intents: intents };
    }
    // activate: activates.
    // UI: tree outline element events.
    function activate(raw) {
      raw = isObj(raw) ? raw : {};
      var id = raw.id || cursor;
      var n = nodes[id];
      if (!n || n.disabled)
        return { ok: false, error: "unknown-node",
          intents: [] };
      cursor = id;
      stats.activations++;
      return { ok: true, id: id,
        intents: [{ type: "tree-activate", id: id,
          label: n.label, atMs: num(raw.nowMs) }] };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      filterQuery = text(raw.query, 128);
      var rows = visibleRows();
      if (cursor && !rows.some(function (r) {
          return r.id === cursor;
        }))
        cursor = rows.length ? rows[0].id : null;
      return { ok: true, query: filterQuery,
        visible: rows.length, intents: [] };
    }
    // moveNode: moves the node.
    function moveNode(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id];
      var target = nodes[raw.targetId];
      var position = raw.position;
      if (!n || !target ||
          ["before", "after", "inside"]
            .indexOf(position) < 0)
        return { ok: false, error: "bad-move",
          intents: [] };
      if (raw.id === raw.targetId ||
          isAncestor(raw.id, raw.targetId))
        return { ok: false, error: "cycle",
          intents: [] };
      var newParent = position === "inside"
        ? target.id : target.parent;
      var height = 0;
      subtreeIds(raw.id, []).forEach(function (x) {
        height = Math.max(height,
          depthOf(x) - depthOf(raw.id));
      });
      var baseDepth = newParent === null ? 0
        : depthOf(newParent) + 1;
      if (baseDepth + height > MAX_DEPTH)
        return { ok: false, error: "too-deep",
          cap: MAX_DEPTH, intents: [] };
      var fromParent = n.parent;
      var fromSiblings = fromParent === null ? roots
        : nodes[fromParent].children;
      fromSiblings.splice(
        fromSiblings.indexOf(raw.id), 1);
      if (fromParent !== null && nodes[fromParent] &&
          !nodes[fromParent].children.length)
        nodes[fromParent].hasChildren = false;
      n.parent = newParent;
      if (position === "inside") {
        target.children.push(raw.id);
        target.hasChildren = true;
        target.loaded = true;
        target.expanded = true;
      } else {
        var siblings = newParent === null ? roots
          : nodes[newParent].children;
        var at = siblings.indexOf(target.id) +
          (position === "after" ? 1 : 0);
        siblings.splice(at, 0, raw.id);
        if (newParent !== null) {
          nodes[newParent].hasChildren = true;
          nodes[newParent].loaded = true;
        }
      }
      stats.moves++;
      return { ok: true, id: raw.id,
        parent: newParent, position: position,
        intents: [{ type: "tree-move", id: raw.id,
          fromParent: fromParent,
          toParent: newParent, position: position,
          targetId: target.id,
          atMs: num(raw.nowMs) }] };
    }
    // beginEdit: begins the edit.
    function beginEdit(raw) {
      raw = isObj(raw) ? raw : {};
      var n = nodes[raw.id || cursor];
      if (!n || n.disabled)
        return { ok: false, error: "unknown-node",
          intents: [] };
      editing = { id: n.id, draft: n.label };
      cursor = n.id;
      return { ok: true, id: n.id, draft: n.label,
        intents: [] };
    }
    // commitEdit: commits the edit.
    function commitEdit(raw) {
      raw = isObj(raw) ? raw : {};
      if (!editing)
        return { ok: false, error: "not-editing",
          intents: [] };
      var label = text(raw.label, MAX_LABEL);
      if (!label)
        return { ok: false, error: "bad-label",
          intents: [] };
      var n = nodes[editing.id];
      var from = n.label;
      n.label = label;
      editing = null;
      stats.edits++;
      return { ok: true, id: n.id, label: label,
        intents: [{ type: "tree-edit", id: n.id,
          from: from, to: label,
          atMs: num(raw.nowMs) }] };
    }
    // cancelEdit: cancels the edit.
    function cancelEdit() {
      var was = editing ? editing.id : null;
      editing = null;
      return { ok: true, id: was, intents: [] };
    }
    // sortChildren: sorts the children.
    function sortChildren(raw) {
      raw = isObj(raw) ? raw : {};
      var ids = raw.id ? (nodes[raw.id]
        ? nodes[raw.id].children : null) : roots;
      if (!ids) return { ok: false,
        error: "unknown-node" };
      var desc = !!raw.descending;
      ids.sort(function (a, b) {
        var la = nodes[a].label.toLowerCase();
        var lb = nodes[b].label.toLowerCase();
        if (la === lb) return a < b ? -1 : 1;
        return (la < lb ? -1 : 1) * (desc ? -1 : 1);
      });
      return { ok: true, order: ids.slice() };
    }
    // view: builds the read-only view of the current state.
    // UI: tree outline surface descriptor/view.
    function view() {
      return { checkboxes: checkboxes,
        multiSelect: multiSelect,
        nodeCount: Object.keys(nodes).length,
        roots: roots.slice(),
        rows: visibleRows(),
        cursor: cursor,
        selected: Object.keys(selected),
        filterQuery: filterQuery,
        editing: editing ? { id: editing.id,
          draft: editing.draft } : null,
        pendingLoads: Object.keys(pendingLoads),
        stats: { moves: stats.moves,
          edits: stats.edits, loads: stats.loads,
          activations: stats.activations } };
    }

    (Array.isArray(opts.nodes) ? opts.nodes : [])
      .slice(0, MAX_NODES).forEach(addNode);

    return {
      addNode: addNode,
      removeNode: removeNode,
      setExpanded: setExpanded,
      reportChildren: reportChildren,
      select: select,
      moveCursor: moveCursor,
      activate: activate,
      setChecked: setChecked,
      setFilter: setFilter,
      moveNode: moveNode,
      beginEdit: beginEdit,
      commitEdit: commitEdit,
      cancelEdit: cancelEdit,
      sortChildren: sortChildren,
      visibleRows: visibleRows,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: tree outline surface descriptor/view.
      descriptor: function () {
        var rows = visibleRows().slice(0, 12);
        var kids = rows.map(function (r) {
          var indent = "";
          for (var i = 0; i < r.depth; i++)
            indent += "  ";
          return { kind: "label",
            label: indent +
              (r.hasChildren
                ? (r.expanded ? "v " : "> ") : "  ") +
              r.label,
            dim: r.disabled };
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "Empty outline", dim: true });
        return { kind: "panel", id: "tree-outline",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          checkboxes: checkboxes,
          multiSelect: multiSelect,
          // Flat list in walk order; parents first.
          nodes: (function () {
            var out = [];
            // walk: walks the entry tree depth-first.
            function walk(ids) {
              ids.forEach(function (id) {
                var n = nodes[id];
                out.push({ id: n.id,
                  label: n.label, parent: n.parent,
                  expanded: n.expanded,
                  checked: n.checked,
                  disabled: n.disabled,
                  hasChildren: n.hasChildren &&
                    !n.loaded });
                walk(n.children);
              });
            }
            walk(roots);
            return out;
          })(),
          cursor: cursor,
          selected: Object.keys(selected),
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0))
          return { ok: false, error: "bad-snapshot" };
        checkboxes = !!snap.checkboxes;
        multiSelect = snap.multiSelect !== false;
        nodes = Object.create(null);
        roots = [];
        selected = Object.create(null);
        anchor = null;
        cursor = null;
        filterQuery = "";
        editing = null; // never restores
        pendingLoads = Object.create(null);
        var dropped = 0;
        (Array.isArray(snap.nodes) ? snap.nodes : [])
          .slice(0, MAX_NODES).forEach(function (raw) {
            if (!addNode(raw).ok) dropped++;
          });
        (Array.isArray(snap.selected)
          ? snap.selected : []).forEach(function (id) {
          if (nodes[id] && !nodes[id].disabled)
            selected[id] = true;
        });
        cursor = nodes[snap.cursor] ? snap.cursor
          : (roots[0] || null);
        anchor = cursor;
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, dropped: dropped,
          nodes: Object.keys(nodes).length };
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

  return { createTreeOutline: createTreeOutline,
    MAX_NODES: MAX_NODES, MAX_DEPTH: MAX_DEPTH };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TreeOutline;
if (typeof globalThis !== "undefined")
  globalThis.TreeOutline = TreeOutline;
