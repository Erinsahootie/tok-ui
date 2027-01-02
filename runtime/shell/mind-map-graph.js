// Mind map / graph editor model (tok-ui
// 0.99.54): pure JS, ES5, require()s nothing.
// Maps as data: one rooted tree of capped nodes
// (reparent cycles refused by name), collapse,
// sibling order, cross-links between branches,
// deterministic tidy layout (depth x, leaf-order
// y, branch side), keyboard navigation and
// search highlighting. The host paints curves;
// this model decides structure and positions.
// Search and editing never snapshot.
var MindMapGraph = (function () {
  var MAX_MAPS = 8, MAX_NODES = 500;
  var MAX_LINKS = 200, MAX_DEPTH = 12;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var COLORS = { blue: 1, violet: 1, turquoise: 1,
    green: 1, amber: 1, red: 1, pink: 1, grey: 1 };
  var SIDES = { left: 1, right: 1, auto: 1 };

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
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // createMindMapGraph: creates the mind map graph model with validated
  // state and intents.
  function createMindMapGraph(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var maps = [];
    var byId = Object.create(null);
    var stats = { added: 0, moves: 0, links: 0,
      removed: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "mindmap-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // nodeOf: returns the node of.
    function nodeOf(m, id) {
      var found = null;
      m.nodes.forEach(function (n) {
        if (n.id === id) found = n;
      });
      return found;
    }
    // childrenOf: returns the children of.
    function childrenOf(m, id) {
      return m.nodes.filter(function (n) {
        return n.parentId === id;
      }).sort(function (a, b) {
        return a.order - b.order ||
          (a.id < b.id ? -1 : 1);
      });
    }
    // depthOf: returns the depth of.
    function depthOf(m, id) {
      var depth = 0, n = nodeOf(m, id);
      while (n && n.parentId) {
        depth++;
        n = nodeOf(m, n.parentId);
        if (depth > MAX_DEPTH + 1) break;
      }
      return depth;
    }
    // subtreeIds: returns the subtree ids.
    function subtreeIds(m, id) {
      var out = [], stack = [id];
      while (stack.length) {
        var cur = stack.pop();
        out.push(cur);
        childrenOf(m, cur).forEach(function (c) {
          stack.push(c.id);
        });
      }
      return out;
    }
    // isDescendant: reports whether the descendant condition holds.
    function isDescendant(m, id, ancestorId) {
      return subtreeIds(m, ancestorId)
        .indexOf(id) >= 0;
    }
    // sideOf: returns the side of.
    function sideOf(m, node) {
      if (node.parentId === null) return "root";
      var n = node;
      while (n.parentId !== null &&
          nodeOf(m, n.parentId).parentId !== null)
        n = nodeOf(m, n.parentId);
      if (n.side !== "auto") return n.side;
      var roots = childrenOf(m, m.rootId);
      return roots.indexOf(n) % 2 === 0
        ? "right" : "left";
    }
    // Tidy layout: visible leaves take successive
    // rows per side; a parent centres on its
    // visible children. Deterministic for a given
    // tree/collapse state.
    function layout(m) {
      var pos = Object.create(null);
      var row = { left: 0, right: 0 };
      // place: places.
      function place(id) {
        var n = nodeOf(m, id);
        var kids = n.collapsed ? []
          : childrenOf(m, id);
        var side = sideOf(m, n);
        var y;
        if (!kids.length) {
          if (side === "root") y = 0;
          else y = row[side]++;
        } else {
          var ys = kids.map(function (c) {
            return place(c.id);
          });
          y = (ys[0] + ys[ys.length - 1]) / 2;
          if (side === "root") {
            // Centre root between both sides.
            var span = Math.max(row.left, row.right);
            y = Math.max(0, (span - 1) / 2);
          }
        }
        var depth = depthOf(m, id);
        var sign = side === "left" ? -1 : 1;
        pos[id] = { x: sign * depth * 180,
          y: y * 56, depth: depth, side: side,
          visible: true };
        return y;
      }
      if (m.rootId) place(m.rootId);
      m.nodes.forEach(function (n) {
        if (!pos[n.id])
          pos[n.id] = { x: 0, y: 0,
            depth: depthOf(m, n.id),
            side: sideOf(m, n), visible: false };
      });
      return pos;
    }
    // cleanNode: returns the clean node.
    function cleanNode(m, raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var text = raw.text !== undefined
        ? cleanText(raw.text, 200) : base.text;
      var parentId = raw.parentId !== undefined
        ? raw.parentId
        : base.parentId !== undefined
          ? base.parentId : m.rootId;
      var color = raw.color !== undefined
        ? raw.color : base.color || "blue";
      var side = raw.side !== undefined ? raw.side
        : base.side || "auto";
      if (!ID_RE.test(id || "") || !text ||
          !COLORS[color] || !SIDES[side])
        return null;
      if (parentId !== null && !nodeOf(m, parentId))
        return null;
      if (parentId === id) return null;
      var order = num(raw.order) !== null
        ? Math.floor(raw.order)
        : base.order !== undefined ? base.order
          : childrenOf(m, parentId).length;
      return { id: id, text: text,
        parentId: parentId, order: order,
        color: color, side: side,
        collapsed: raw.collapsed !== undefined
          ? !!raw.collapsed : !!base.collapsed,
        note: cleanText(raw.note !== undefined
          ? raw.note : base.note, 500) };
    }
    // defineMap: returns the define map.
    function defineMap(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-map", raw.id, raw.nowMs);
      if (!byId[raw.id] && maps.length >= MAX_MAPS)
        return invalid("maps-full", raw.id,
          raw.nowMs);
      var m = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        rootId: null, nodes: [], links: [],
        selectedId: null, search: "", editingId: null };
      var nodes = Array.isArray(raw.nodes)
        ? raw.nodes : [];
      if (!nodes.length || nodes.length > MAX_NODES)
        return invalid("bad-map", raw.id, raw.nowMs);
      // Parents may arrive after children: add in
      // passes until no progress, then refuse.
      var pending = nodes.slice(), guard = 0;
      while (pending.length && guard++ <= nodes.length) {
        var next = [], progressed = false;
        pending.forEach(function (rawNode) {
          var isRoot = isObj(rawNode) &&
            (rawNode.parentId === null ||
              rawNode.parentId === undefined) &&
            m.rootId === null;
          var probe = clone(isObj(rawNode)
            ? rawNode : {});
          if (isRoot) probe.parentId = null;
          var n = cleanNode(m, probe, null);
          if (n && !nodeOf(m, n.id) &&
              (n.parentId === null ||
                nodeOf(m, n.parentId))) {
            if (n.parentId === null) {
              if (m.rootId) { next.push(rawNode); return; }
              m.rootId = n.id;
            }
            if (depthOf(m, n.id) > MAX_DEPTH &&
                n.parentId !== null) {
              next.push(rawNode);
              return;
            }
            m.nodes.push(n);
            progressed = true;
          } else next.push(rawNode);
        });
        if (!progressed) break;
        pending = next;
      }
      if (pending.length || !m.rootId)
        return invalid("bad-node",
          isObj(pending[0]) ? pending[0].id : raw.id,
          raw.nowMs);
      // Depth re-check now the tree is whole.
      var tooDeep = m.nodes.some(function (n) {
        return depthOf(m, n.id) > MAX_DEPTH;
      });
      if (tooDeep)
        return invalid("too-deep", raw.id, raw.nowMs);
      var links = Array.isArray(raw.links)
        ? raw.links : [];
      if (links.length > MAX_LINKS)
        return invalid("bad-map", raw.id, raw.nowMs);
      for (var i = 0; i < links.length; i++) {
        var link = cleanLink(m, links[i]);
        if (!link)
          return invalid("bad-link",
            isObj(links[i]) ? links[i].id : null,
            raw.nowMs);
        m.links.push(link);
      }
      if (nodeOf(m, raw.selectedId))
        m.selectedId = raw.selectedId;
      else m.selectedId = m.rootId;
      if (byId[m.id]) {
        for (var k = 0; k < maps.length; k++)
          if (maps[k].id === m.id) maps[k] = m;
      } else maps.push(m);
      byId[m.id] = m;
      return { ok: true, id: m.id,
        nodes: m.nodes.length, intents: [] };
    }
    // cleanLink: links the clean.
    function cleanLink(m, raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          !nodeOf(m, raw.fromId) ||
          !nodeOf(m, raw.toId) ||
          raw.fromId === raw.toId) return null;
      var dup = m.links.some(function (l) {
        return l.id === raw.id ||
          (l.fromId === raw.fromId &&
            l.toId === raw.toId);
      });
      return dup ? null : { id: raw.id,
        fromId: raw.fromId, toId: raw.toId,
        label: cleanText(raw.label, 80) };
    }
    // mapOf: returns the map of.
    function mapOf(raw) {
      return byId[isObj(raw) ? raw.mapId : null];
    }
    // addNode: adds the node.
    function addNode(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m || hasSecret(raw, 0))
        return invalid("bad-map", raw.mapId,
          raw.nowMs);
      var existing = nodeOf(m, raw.id);
      var n = cleanNode(m, raw, existing);
      if (!n || n.parentId === null)
        return invalid("bad-node", raw.id, raw.nowMs);
      if (!existing && m.nodes.length >= MAX_NODES)
        return invalid("nodes-full", raw.id,
          raw.nowMs);
      if (existing) {
        if (existing.id === m.rootId &&
            n.parentId !== null)
          return invalid("bad-node", raw.id,
            raw.nowMs);
        if (isDescendant(m, n.parentId, n.id))
          return invalid("node-cycle", raw.id,
            raw.nowMs);
        m.nodes[m.nodes.indexOf(existing)] = n;
      } else {
        if (depthOf(m, n.parentId) + 1 > MAX_DEPTH)
          return invalid("too-deep", raw.id,
            raw.nowMs);
        m.nodes.push(n);
      }
      var parent = nodeOf(m, n.parentId);
      if (parent) parent.collapsed = false;
      m.selectedId = n.id;
      stats.added++;
      return { ok: true, mapId: m.id, nodeId: n.id,
        parentId: n.parentId,
        depth: depthOf(m, n.id),
        intents: [{ type: "mindmap-node-add",
          mapId: m.id, nodeId: n.id,
          action: ["add", "update"][existing ? 1 : 0],
          parentId: n.parentId,
          depth: depthOf(m, n.id),
          atMs: num(raw.nowMs) }] };
    }
    // addChild: adds the child.
    function addChild(raw) {
      raw = isObj(raw) ? raw : {};
      return addNode({ mapId: raw.mapId, id: raw.id,
        text: raw.text, parentId: raw.parentId,
        color: raw.color, side: raw.side,
        nowMs: raw.nowMs });
    }
    // addSibling: adds the sibling.
    function addSibling(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var sib = m ? nodeOf(m, raw.siblingId) : null;
      if (!m || !sib || sib.parentId === null)
        return invalid("bad-node", raw.siblingId,
          raw.nowMs);
      return addNode({ mapId: m.id, id: raw.id,
        text: raw.text, parentId: sib.parentId,
        order: sib.order + 1, color: sib.color,
        nowMs: raw.nowMs });
    }
    // moveNode: moves the node.
    function moveNode(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var n = m ? nodeOf(m, raw.nodeId) : null;
      if (!m || !n || n.id === m.rootId)
        return invalid("bad-node", raw.nodeId,
          raw.nowMs);
      var fromParent = n.parentId;
      if (raw.parentId !== undefined) {
        if (!nodeOf(m, raw.parentId))
          return invalid("bad-node", raw.parentId,
            raw.nowMs);
        if (isDescendant(m, raw.parentId, n.id))
          return invalid("node-cycle", n.id,
            raw.nowMs);
        var height = 0;
        subtreeIds(m, n.id).forEach(function (id) {
          var d = depthOf(m, id) - depthOf(m, n.id);
          if (d > height) height = d;
        });
        if (depthOf(m, raw.parentId) + 1 + height >
            MAX_DEPTH)
          return invalid("too-deep", n.id, raw.nowMs);
        n.parentId = raw.parentId;
        n.order = childrenOf(m, n.parentId).length;
      }
      if (raw.direction === "up" ||
          raw.direction === "down") {
        var sibs = childrenOf(m, n.parentId);
        var at = sibs.indexOf(n);
        var swap = raw.direction === "up" ? at - 1
          : at + 1;
        if (swap >= 0 && swap < sibs.length) {
          var other = sibs[swap];
          var keep = n.order;
          n.order = other.order;
          other.order = keep;
          if (n.order === other.order)
            n.order += raw.direction === "up" ? -1 : 1;
        }
      }
      if (SIDES[raw.side]) n.side = raw.side;
      m.selectedId = n.id;
      stats.moves++;
      return { ok: true, mapId: m.id, nodeId: n.id,
        parentId: n.parentId,
        intents: [{ type: "mindmap-node-move",
          mapId: m.id, nodeId: n.id,
          parentId: n.parentId,
          fromParentId: fromParent, order: n.order,
          side: sideOf(m, n), atMs: num(raw.nowMs) }] };
    }
    // removeNode: removes the node.
    function removeNode(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var n = m ? nodeOf(m, raw.nodeId) : null;
      if (!m || !n || n.id === m.rootId)
        return invalid("bad-node", raw.nodeId,
          raw.nowMs);
      var gone = subtreeIds(m, n.id);
      var parentId = n.parentId;
      m.nodes = m.nodes.filter(function (x) {
        return gone.indexOf(x.id) < 0;
      });
      var linksBefore = m.links.length;
      m.links = m.links.filter(function (l) {
        return gone.indexOf(l.fromId) < 0 &&
          gone.indexOf(l.toId) < 0;
      });
      m.selectedId = parentId;
      stats.removed += gone.length;
      return { ok: true, mapId: m.id, nodeId: n.id,
        removed: gone.length,
        removedLinks: linksBefore - m.links.length,
        intents: [{ type: "mindmap-node-remove",
          mapId: m.id, nodeId: n.id,
          parentId: parentId, removed: gone.length,
          removedLinks: linksBefore - m.links.length,
          atMs: num(raw.nowMs) }] };
    }
    // addLink: adds the link.
    function addLink(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m) return invalid("bad-map", raw.mapId,
        raw.nowMs);
      var link = cleanLink(m, raw);
      if (!link) return invalid("bad-link", raw.id,
        raw.nowMs);
      if (m.links.length >= MAX_LINKS)
        return invalid("links-full", raw.id,
          raw.nowMs);
      m.links.push(link);
      stats.links++;
      return { ok: true, mapId: m.id,
        linkId: link.id,
        intents: [{ type: "mindmap-link",
          mapId: m.id, linkId: link.id,
          action: "add", fromId: link.fromId,
          toId: link.toId, atMs: num(raw.nowMs) }] };
    }
    // removeLink: removes the link.
    function removeLink(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m) return invalid("bad-map", raw.mapId,
        raw.nowMs);
      var found = null;
      m.links.forEach(function (l) {
        if (l.id === raw.linkId) found = l;
      });
      if (!found) return invalid("bad-link",
        raw.linkId, raw.nowMs);
      m.links.splice(m.links.indexOf(found), 1);
      stats.links++;
      return { ok: true, mapId: m.id,
        linkId: found.id,
        intents: [{ type: "mindmap-link",
          mapId: m.id, linkId: found.id,
          action: "remove", fromId: found.fromId,
          toId: found.toId, atMs: num(raw.nowMs) }] };
    }
    // setCollapsed: sets the collapsed.
    function setCollapsed(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var n = m ? nodeOf(m, raw.nodeId) : null;
      if (!m || !n) return invalid("bad-node",
        raw.nodeId, raw.nowMs);
      n.collapsed = raw.collapsed !== undefined
        ? !!raw.collapsed : !n.collapsed;
      var visible = m.nodes.filter(function (x) {
        return layout(m)[x.id].visible;
      }).length;
      return { ok: true, mapId: m.id, nodeId: n.id,
        collapsed: n.collapsed, visible: visible,
        intents: [{ type: "mindmap-view",
          mapId: m.id, nodeId: n.id,
          action: ["expand", "collapse"][n.collapsed ? 1 : 0],
          selectedId: m.selectedId, visible: visible,
          atMs: num(raw.nowMs) }] };
    }
    // selectNode: selects the node.
    function selectNode(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var n = m ? nodeOf(m, raw.nodeId) : null;
      if (!m || !n) return invalid("bad-node",
        raw.nodeId, raw.nowMs);
      // Selecting a hidden node opens its ancestors.
      var p = nodeOf(m, n.parentId);
      while (p) {
        p.collapsed = false;
        p = nodeOf(m, p.parentId);
      }
      var from = m.selectedId;
      m.selectedId = n.id;
      return { ok: true, mapId: m.id, nodeId: n.id,
        intents: [{ type: "mindmap-view",
          mapId: m.id, nodeId: n.id,
          action: "select", selectedId: n.id,
          from: from, visible: m.nodes.filter(
            function (x) {
              return layout(m)[x.id].visible;
            }).length,
          atMs: num(raw.nowMs) }] };
    }
    // navigate: navigates to a location.
    function navigate(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m) return invalid("bad-map", raw.mapId,
        raw.nowMs);
      var cur = nodeOf(m, m.selectedId) ||
        nodeOf(m, m.rootId);
      var target = null;
      if (raw.direction === "parent")
        target = nodeOf(m, cur.parentId);
      else if (raw.direction === "child") {
        cur.collapsed = false;
        target = childrenOf(m, cur.id)[0] || null;
      } else if (raw.direction === "next" ||
          raw.direction === "prev") {
        var sibs = cur.parentId
          ? childrenOf(m, cur.parentId) : [cur];
        var at = sibs.indexOf(cur) +
          (raw.direction === "next" ? 1 : -1);
        target = sibs[at] || null;
      }
      if (!target)
        return { ok: true, mapId: m.id,
          nodeId: cur.id, moved: false, intents: [] };
      var r = selectNode({ mapId: m.id,
        nodeId: target.id, nowMs: raw.nowMs });
      r.moved = true;
      return r;
    }
    // setSearch: sets the search.
    function setSearch(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m) return invalid("bad-map", raw.mapId,
        raw.nowMs);
      m.search = cleanText(raw.query, 64)
        .toLowerCase();
      var hits = m.search ? m.nodes.filter(
        function (n) {
          return n.text.toLowerCase()
            .indexOf(m.search) >= 0;
        }).map(function (n) { return n.id; }) : [];
      return { ok: true, mapId: m.id,
        query: m.search, hits: hits, intents: [] };
    }
    // beginEdit: begins the edit.
    function beginEdit(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      var n = m ? nodeOf(m, raw.nodeId) : null;
      if (!m || !n) return invalid("bad-node",
        raw.nodeId, raw.nowMs);
      m.editingId = n.id;
      return { ok: true, mapId: m.id, nodeId: n.id,
        text: n.text, intents: [] };
    }
    // commitEdit: commits the edit.
    function commitEdit(raw) {
      raw = isObj(raw) ? raw : {};
      var m = mapOf(raw);
      if (!m || !m.editingId)
        return invalid("bad-node", raw.mapId,
          raw.nowMs);
      var id = m.editingId;
      m.editingId = null;
      var n = nodeOf(m, id);
      return addNode({ mapId: m.id, id: id,
        text: raw.text, parentId: n.parentId,
        nowMs: raw.nowMs });
    }
    // mapView: returns the map view.
    function mapView(m) {
      var pos = layout(m);
      var maxDepth = 0;
      var nodes = m.nodes.map(function (n) {
        var d = depthOf(m, n.id);
        if (d > maxDepth) maxDepth = d;
        return { id: n.id, text: n.text,
          parentId: n.parentId, order: n.order,
          color: n.color, side: pos[n.id].side,
          collapsed: n.collapsed, note: n.note,
          depth: d, x: pos[n.id].x, y: pos[n.id].y,
          visible: pos[n.id].visible,
          childCount: childrenOf(m, n.id).length,
          selected: m.selectedId === n.id,
          match: !!m.search && n.text.toLowerCase()
            .indexOf(m.search) >= 0 };
      }).sort(function (a, b) {
        return a.depth - b.depth || a.y - b.y ||
          (a.id < b.id ? -1 : 1);
      });
      return { id: m.id, label: m.label,
        rootId: m.rootId, selectedId: m.selectedId,
        editingId: m.editingId, search: m.search,
        totalNodes: m.nodes.length,
        visibleNodes: nodes.filter(function (n) {
          return n.visible;
        }).length,
        maxDepth: maxDepth, nodes: nodes,
        links: clone(m.links) };
    }

    (Array.isArray(opts.maps)
      ? opts.maps : []).forEach(defineMap);

    // view: builds the read-only view of the current state.
    // UI: mind map graph surface descriptor/view.
    function view() {
      return { maps: maps.map(mapView),
        stats: clone(stats) };
    }
    return {
      defineMap: defineMap, addNode: addNode,
      updateNode: addNode, addChild: addChild,
      addSibling: addSibling, moveNode: moveNode,
      removeNode: removeNode, addLink: addLink,
      removeLink: removeLink,
      setCollapsed: setCollapsed,
      selectNode: selectNode, navigate: navigate,
      setSearch: setSearch, beginEdit: beginEdit,
      commitEdit: commitEdit, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: mind map graph surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().maps.forEach(function (m) {
          kids.push({ kind: "label",
            label: m.label + ": " + m.visibleNodes +
              " of " + m.totalNodes + " nodes" });
          m.nodes.filter(function (n) {
            return n.visible;
          }).slice(0, 8).forEach(function (n) {
            kids.push({ kind: "button",
              id: "node:" + m.id + ":" + n.id,
              label: n.text, icon: "star",
              ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No maps" });
        return { kind: "panel", id: "mind-map-graph",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          maps: maps.map(function (m) {
            return { id: m.id, label: m.label,
              selectedId: m.selectedId,
              nodes: clone(m.nodes),
              links: clone(m.links) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.maps))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createMindMapGraph();
        snap.maps.slice(0, MAX_MAPS)
          .forEach(function (m) {
            if (isObj(m)) fresh.defineMap(m);
          });
        var fs = fresh.snapshot();
        maps = [];
        byId = Object.create(null);
        fs.maps.forEach(function (m) {
          defineMap(m);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, maps: maps.length };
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
  return { createMindMapGraph: createMindMapGraph };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = MindMapGraph;
if (typeof globalThis !== "undefined")
  globalThis.MindMapGraph = MindMapGraph;
