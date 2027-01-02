// Flowchart / diagram model (tok-ui 0.99.55):
// pure JS, ES5, require()s nothing. Diagrams as
// data: capped typed nodes (start/end/process/
// decision/io/document/subprocess/connector) on
// a snapped grid, labelled edges between ports,
// structural validation naming every problem at
// once (no/multiple start, unreachable, dead
// ends, unlabelled decision branches, loops with
// no exit), reachability, deterministic layered
// auto-layout and orthogonal edge routes. The
// host paints shapes; this model decides whether
// the chart means anything. Selection and drag
// never snapshot.
var FlowchartDiagram = (function () {
  var MAX_DIAGRAMS = 8, MAX_NODES = 500;
  var MAX_EDGES = 1000, GRID = 10;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var KINDS = { start: 1, end: 1, process: 1,
    decision: 1, io: 1, document: 1,
    subprocess: 1, connector: 1 };
  var PORTS = { top: 1, bottom: 1, left: 1,
    right: 1 };
  var SIZES = { start: [120, 48], end: [120, 48],
    process: [160, 64], decision: [160, 96],
    io: [160, 64], document: [160, 72],
    subprocess: [180, 64], connector: [48, 48] };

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
  // snap: snaps.
  function snap(v) {
    return Math.round(v / GRID) * GRID;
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

  // createFlowchartDiagram: creates the flowchart diagram model with
  // validated state and intents.
  function createFlowchartDiagram(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var diagrams = [];
    var byId = Object.create(null);
    var stats = { added: 0, moves: 0, edges: 0,
      removed: 0, validations: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "flow-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // nodeOf: returns the node of.
    function nodeOf(d, id) {
      var found = null;
      d.nodes.forEach(function (n) {
        if (n.id === id) found = n;
      });
      return found;
    }
    // outEdges: returns the out edges.
    function outEdges(d, id) {
      return d.edges.filter(function (e) {
        return e.fromId === id;
      });
    }
    // inEdges: returns the in edges.
    function inEdges(d, id) {
      return d.edges.filter(function (e) {
        return e.toId === id;
      });
    }
    // reachable: returns the reachable.
    function reachable(d, fromId) {
      var seen = Object.create(null);
      var stack = [fromId];
      while (stack.length) {
        var id = stack.pop();
        if (seen[id]) continue;
        seen[id] = true;
        outEdges(d, id).forEach(function (e) {
          stack.push(e.toId);
        });
      }
      return seen;
    }
    // cleanNode: returns the clean node.
    function cleanNode(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var kind = raw.kind !== undefined ? raw.kind
        : base.kind || "process";
      var label = raw.label !== undefined
        ? cleanText(raw.label, 160)
        : base.label !== undefined ? base.label
          : cleanText(kind, 160);
      if (!ID_RE.test(id || "") || !KINDS[kind] ||
          !label) return null;
      var size = SIZES[kind];
      var x = num(raw.x) !== null ? snap(raw.x)
        : base.x !== undefined ? base.x : 0;
      var y = num(raw.y) !== null ? snap(raw.y)
        : base.y !== undefined ? base.y : 0;
      var w = num(raw.w) !== null
        ? clamp(snap(raw.w), 40, 640)
        : base.w !== undefined ? base.w : size[0];
      var h = num(raw.h) !== null
        ? clamp(snap(raw.h), 32, 480)
        : base.h !== undefined ? base.h : size[1];
      return { id: id, kind: kind, label: label,
        x: clamp(x, -100000, 100000),
        y: clamp(y, -100000, 100000), w: w, h: h };
    }
    // cleanEdge: returns the clean edge.
    function cleanEdge(d, raw) {
      raw = isObj(raw) ? raw : {};
      var fromPort = raw.fromPort === undefined
        ? "bottom" : raw.fromPort;
      var toPort = raw.toPort === undefined
        ? "top" : raw.toPort;
      if (!ID_RE.test(raw.id || "") ||
          !nodeOf(d, raw.fromId) ||
          !nodeOf(d, raw.toId) ||
          !PORTS[fromPort] || !PORTS[toPort])
        return null;
      // A self-loop only means something on a
      // decision/process retry; refuse it elsewhere.
      if (raw.fromId === raw.toId &&
          nodeOf(d, raw.fromId).kind !== "decision" &&
          nodeOf(d, raw.fromId).kind !== "process")
        return null;
      var label = cleanText(raw.label, 80);
      var dup = d.edges.some(function (e) {
        return e.id === raw.id ||
          (e.fromId === raw.fromId &&
            e.toId === raw.toId &&
            e.label === label);
      });
      return dup ? null : { id: raw.id,
        fromId: raw.fromId, toId: raw.toId,
        fromPort: fromPort, toPort: toPort,
        label: label };
    }
    // defineDiagram: returns the define diagram.
    function defineDiagram(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-diagram", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          diagrams.length >= MAX_DIAGRAMS)
        return invalid("diagrams-full", raw.id,
          raw.nowMs);
      var d = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        direction: raw.direction === "right"
          ? "right" : "down",
        nodes: [], edges: [], selectedId: null,
        drag: null };
      var nodes = Array.isArray(raw.nodes)
        ? raw.nodes : [];
      var edges = Array.isArray(raw.edges)
        ? raw.edges : [];
      if (nodes.length > MAX_NODES ||
          edges.length > MAX_EDGES)
        return invalid("bad-diagram", raw.id,
          raw.nowMs);
      for (var i = 0; i < nodes.length; i++) {
        var n = cleanNode(nodes[i], null);
        if (!n || nodeOf(d, n.id))
          return invalid("bad-node",
            isObj(nodes[i]) ? nodes[i].id : null,
            raw.nowMs);
        d.nodes.push(n);
      }
      for (var j = 0; j < edges.length; j++) {
        var e = cleanEdge(d, edges[j]);
        if (!e)
          return invalid("bad-edge",
            isObj(edges[j]) ? edges[j].id : null,
            raw.nowMs);
        d.edges.push(e);
      }
      if (byId[d.id]) {
        for (var k = 0; k < diagrams.length; k++)
          if (diagrams[k].id === d.id)
            diagrams[k] = d;
      } else diagrams.push(d);
      byId[d.id] = d;
      return { ok: true, id: d.id,
        nodes: d.nodes.length, intents: [] };
    }
    // diagramOf: returns the diagram of.
    function diagramOf(raw) {
      return byId[isObj(raw) ? raw.diagramId : null];
    }
    // addNode: adds the node.
    function addNode(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d || hasSecret(raw, 0))
        return invalid("bad-diagram", raw.diagramId,
          raw.nowMs);
      var existing = nodeOf(d, raw.id);
      var n = cleanNode(raw, existing);
      if (!n) return invalid("bad-node", raw.id,
        raw.nowMs);
      if (!existing && d.nodes.length >= MAX_NODES)
        return invalid("nodes-full", raw.id,
          raw.nowMs);
      if (existing)
        d.nodes[d.nodes.indexOf(existing)] = n;
      else d.nodes.push(n);
      d.selectedId = n.id;
      stats.added++;
      return { ok: true, diagramId: d.id,
        nodeId: n.id, x: n.x, y: n.y,
        intents: [{ type: "flow-node-add",
          diagramId: d.id, nodeId: n.id,
          action: ["add", "update"][existing ? 1 : 0],
          kind: n.kind, x: n.x, y: n.y,
          atMs: num(raw.nowMs) }] };
    }
    // moveNode: moves the node.
    function moveNode(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      var n = d ? nodeOf(d, raw.nodeId) : null;
      if (!d || !n || (num(raw.x) === null &&
          num(raw.y) === null &&
          num(raw.dx) === null && num(raw.dy) === null))
        return invalid("bad-node", raw.nodeId,
          raw.nowMs);
      var from = { x: n.x, y: n.y };
      n.x = clamp(snap(num(raw.x) !== null ? raw.x
        : n.x + (num(raw.dx) || 0)), -100000, 100000);
      n.y = clamp(snap(num(raw.y) !== null ? raw.y
        : n.y + (num(raw.dy) || 0)), -100000, 100000);
      d.selectedId = n.id;
      stats.moves++;
      return { ok: true, diagramId: d.id,
        nodeId: n.id, x: n.x, y: n.y,
        intents: [{ type: "flow-node-move",
          diagramId: d.id, nodeId: n.id,
          x: n.x, y: n.y, fromX: from.x,
          fromY: from.y, via: raw.via || "program",
          atMs: num(raw.nowMs) }] };
    }
    // removeNode: removes the node.
    function removeNode(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      var n = d ? nodeOf(d, raw.nodeId) : null;
      if (!d || !n) return invalid("bad-node",
        raw.nodeId, raw.nowMs);
      var before = d.edges.length;
      d.edges = d.edges.filter(function (e) {
        return e.fromId !== n.id && e.toId !== n.id;
      });
      d.nodes.splice(d.nodes.indexOf(n), 1);
      if (d.selectedId === n.id) d.selectedId = null;
      if (d.drag && d.drag.nodeId === n.id)
        d.drag = null;
      stats.removed++;
      return { ok: true, diagramId: d.id,
        nodeId: n.id,
        removedEdges: before - d.edges.length,
        intents: [{ type: "flow-node-remove",
          diagramId: d.id, nodeId: n.id,
          kind: n.kind,
          removedEdges: before - d.edges.length,
          atMs: num(raw.nowMs) }] };
    }
    // addEdge: adds the edge.
    function addEdge(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d) return invalid("bad-diagram",
        raw.diagramId, raw.nowMs);
      var e = cleanEdge(d, raw);
      if (!e) return invalid("bad-edge", raw.id,
        raw.nowMs);
      if (d.edges.length >= MAX_EDGES)
        return invalid("edges-full", raw.id,
          raw.nowMs);
      d.edges.push(e);
      stats.edges++;
      return { ok: true, diagramId: d.id,
        edgeId: e.id,
        intents: [{ type: "flow-edge",
          diagramId: d.id, edgeId: e.id,
          action: "add", fromId: e.fromId,
          toId: e.toId, label: e.label,
          atMs: num(raw.nowMs) }] };
    }
    // removeEdge: removes the edge.
    function removeEdge(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d) return invalid("bad-diagram",
        raw.diagramId, raw.nowMs);
      var found = null;
      d.edges.forEach(function (e) {
        if (e.id === raw.edgeId) found = e;
      });
      if (!found) return invalid("bad-edge",
        raw.edgeId, raw.nowMs);
      d.edges.splice(d.edges.indexOf(found), 1);
      stats.edges++;
      return { ok: true, diagramId: d.id,
        edgeId: found.id,
        intents: [{ type: "flow-edge",
          diagramId: d.id, edgeId: found.id,
          action: "remove", fromId: found.fromId,
          toId: found.toId, label: found.label,
          atMs: num(raw.nowMs) }] };
    }
    // Every structural problem at once, named with
    // the node it belongs to; warnings never block.
    function validateDiagram(d) {
      var errors = [], warnings = [];
      var starts = d.nodes.filter(function (n) {
        return n.kind === "start";
      });
      var ends = d.nodes.filter(function (n) {
        return n.kind === "end";
      });
      if (!starts.length)
        errors.push({ code: "no-start", nodeId: null });
      if (starts.length > 1)
        starts.forEach(function (n) {
          errors.push({ code: "multiple-start",
            nodeId: n.id });
        });
      if (!ends.length)
        errors.push({ code: "no-end", nodeId: null });
      var seen = starts.length
        ? reachable(d, starts[0].id)
        : Object.create(null);
      d.nodes.forEach(function (n) {
        var out = outEdges(d, n.id);
        var into = inEdges(d, n.id);
        if (starts.length && !seen[n.id])
          errors.push({ code: "unreachable",
            nodeId: n.id });
        if (n.kind !== "end" && !out.length)
          errors.push({ code: "dead-end",
            nodeId: n.id });
        if (n.kind === "end" && out.length)
          errors.push({ code: "end-has-outgoing",
            nodeId: n.id });
        if (n.kind === "start" && into.length)
          warnings.push({ code: "start-has-incoming",
            nodeId: n.id });
        if (n.kind === "decision") {
          if (out.length < 2)
            errors.push({
              code: "decision-needs-branches",
              nodeId: n.id });
          out.forEach(function (e) {
            if (!e.label)
              errors.push({
                code: "decision-branch-unlabelled",
                nodeId: n.id, edgeId: e.id });
          });
          var labels = Object.create(null);
          out.forEach(function (e) {
            var key = e.label.toLowerCase();
            if (key && labels[key])
              warnings.push({
                code: "decision-duplicate-label",
                nodeId: n.id, edgeId: e.id });
            labels[key] = true;
          });
        }
        if (n.kind !== "decision" && out.length > 1 &&
            n.kind !== "connector")
          warnings.push({ code: "fan-out",
            nodeId: n.id });
      });
      // A cycle is fine (a loop); a cycle from
      // which no end is reachable is not.
      var canEnd = Object.create(null);
      ends.forEach(function (e) { canEnd[e.id] = true; });
      var changed = true;
      while (changed) {
        changed = false;
        d.edges.forEach(function (e) {
          if (canEnd[e.toId] && !canEnd[e.fromId]) {
            canEnd[e.fromId] = true;
            changed = true;
          }
        });
      }
      d.nodes.forEach(function (n) {
        if (seen[n.id] && !canEnd[n.id] &&
            n.kind !== "end")
          errors.push({ code: "no-path-to-end",
            nodeId: n.id });
      });
      // byCode: returns the by code.
      var byCode = function (a, b) {
        return a.code < b.code ? -1
          : a.code > b.code ? 1
          : String(a.nodeId) < String(b.nodeId)
            ? -1 : 1;
      };
      errors.sort(byCode);
      warnings.sort(byCode);
      return { ok: !errors.length, errors: errors,
        warnings: warnings };
    }
    // validate: validates.
    function validate(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d) return invalid("bad-diagram",
        raw.diagramId, raw.nowMs);
      var v = validateDiagram(d);
      stats.validations++;
      return { ok: v.ok, diagramId: d.id,
        errors: v.errors, warnings: v.warnings,
        intents: [{ type: "flow-validation",
          diagramId: d.id, ok: v.ok,
          errorCount: v.errors.length,
          warningCount: v.warnings.length,
          errors: clone(v.errors),
          atMs: num(raw.nowMs) }] };
    }
    // Layered layout: BFS depth from the start
    // (unreached nodes go last, id order), rows
    // centred. Back-edges of loops do not pull a
    // node deeper once placed.
    function autoLayout(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d) return invalid("bad-diagram",
        raw.diagramId, raw.nowMs);
      if (raw.direction === "down" ||
          raw.direction === "right")
        d.direction = raw.direction;
      var depth = Object.create(null);
      var starts = d.nodes.filter(function (n) {
        return n.kind === "start";
      });
      var queue = starts.map(function (n) {
        depth[n.id] = 0;
        return n.id;
      });
      while (queue.length) {
        var id = queue.shift();
        outEdges(d, id).forEach(function (e) {
          if (depth[e.toId] === undefined) {
            depth[e.toId] = depth[id] + 1;
            queue.push(e.toId);
          }
        });
      }
      var maxDepth = 0;
      d.nodes.forEach(function (n) {
        if (depth[n.id] !== undefined &&
            depth[n.id] > maxDepth)
          maxDepth = depth[n.id];
      });
      d.nodes.forEach(function (n) {
        if (depth[n.id] === undefined)
          depth[n.id] = maxDepth + 1;
      });
      var layers = Object.create(null);
      d.nodes.forEach(function (n) {
        if (!layers[depth[n.id]])
          layers[depth[n.id]] = [];
        layers[depth[n.id]].push(n);
      });
      Object.keys(layers).forEach(function (key) {
        var row = layers[key].sort(function (a, b) {
          return a.x - b.x || a.y - b.y ||
            (a.id < b.id ? -1 : 1);
        });
        row.forEach(function (n, i) {
          // across: returns the across.
          var across = (i - (row.length - 1) / 2) *
            220;
          var along = Number(key) * 140;
          if (d.direction === "down") {
            n.x = snap(across - n.w / 2);
            n.y = snap(along);
          } else {
            n.x = snap(along);
            n.y = snap(across - n.h / 2);
          }
        });
      });
      stats.moves++;
      var v = validateDiagram(d);
      return { ok: true, diagramId: d.id,
        direction: d.direction,
        layers: Object.keys(layers).length,
        valid: v.ok,
        intents: [{ type: "flow-validation",
          diagramId: d.id, ok: v.ok,
          errorCount: v.errors.length,
          warningCount: v.warnings.length,
          errors: clone(v.errors),
          atMs: num(raw.nowMs) }] };
    }
    // portPoint: returns the port point.
    function portPoint(n, port) {
      if (port === "top")
        return { x: n.x + n.w / 2, y: n.y };
      if (port === "left")
        return { x: n.x, y: n.y + n.h / 2 };
      if (port === "right")
        return { x: n.x + n.w, y: n.y + n.h / 2 };
      return { x: n.x + n.w / 2, y: n.y + n.h };
    }
    // route: routes.
    function route(d, e) {
      var a = portPoint(nodeOf(d, e.fromId),
        e.fromPort);
      var b = portPoint(nodeOf(d, e.toId), e.toPort);
      if (e.fromId === e.toId) {
        var n = nodeOf(d, e.fromId);
        return [a, { x: n.x + n.w + 40, y: a.y },
          { x: n.x + n.w + 40, y: n.y - 30 },
          { x: b.x, y: n.y - 30 }, b];
      }
      var midY = snap((a.y + b.y) / 2);
      if (a.x === b.x || a.y === b.y) return [a, b];
      return [a, { x: a.x, y: midY },
        { x: b.x, y: midY }, b];
    }
    // selectNode: selects the node.
    function selectNode(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d || (raw.nodeId !== null &&
          !nodeOf(d, raw.nodeId)))
        return invalid("bad-node", raw.nodeId,
          raw.nowMs);
      d.selectedId = raw.nodeId;
      return { ok: true, diagramId: d.id,
        selectedId: d.selectedId, intents: [] };
    }
    // beginDrag: begins the drag.
    function beginDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      var n = d ? nodeOf(d, raw.nodeId) : null;
      if (!d || !n) return invalid("bad-node",
        raw.nodeId, raw.nowMs);
      d.drag = { nodeId: n.id, x: n.x, y: n.y };
      return { ok: true, diagramId: d.id,
        drag: clone(d.drag), intents: [] };
    }
    // updateDrag: updates the drag.
    function updateDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d || !d.drag) return invalid("bad-node",
        raw.diagramId, raw.nowMs);
      if (num(raw.x) !== null) d.drag.x = snap(raw.x);
      if (num(raw.y) !== null) d.drag.y = snap(raw.y);
      return { ok: true, diagramId: d.id,
        drag: clone(d.drag), intents: [] };
    }
    // dropNode: handles dropping the node.
    function dropNode(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d || !d.drag) return invalid("bad-node",
        raw.diagramId, raw.nowMs);
      var drag = d.drag;
      d.drag = null;
      return moveNode({ diagramId: d.id,
        nodeId: drag.nodeId, x: drag.x, y: drag.y,
        via: "drag", nowMs: raw.nowMs });
    }
    // cancelDrag: cancels the drag.
    function cancelDrag(raw) {
      raw = isObj(raw) ? raw : {};
      var d = diagramOf(raw);
      if (!d) return invalid("bad-diagram",
        raw.diagramId, raw.nowMs);
      var had = !!d.drag;
      d.drag = null;
      return { ok: true, diagramId: d.id,
        cancelled: had, intents: [] };
    }
    // diagramView: returns the diagram view.
    function diagramView(d) {
      var v = validateDiagram(d);
      var bounds = null;
      d.nodes.forEach(function (n) {
        if (!bounds)
          bounds = { x: n.x, y: n.y,
            w: n.w, h: n.h };
        else {
          var x2 = Math.max(bounds.x + bounds.w,
            n.x + n.w);
          var y2 = Math.max(bounds.y + bounds.h,
            n.y + n.h);
          bounds.x = Math.min(bounds.x, n.x);
          bounds.y = Math.min(bounds.y, n.y);
          bounds.w = x2 - bounds.x;
          bounds.h = y2 - bounds.y;
        }
      });
      return { id: d.id, label: d.label,
        direction: d.direction,
        selectedId: d.selectedId, drag: clone(d.drag),
        totalNodes: d.nodes.length,
        totalEdges: d.edges.length, bounds: bounds,
        valid: v.ok, errors: v.errors,
        warnings: v.warnings,
        nodes: d.nodes.map(function (n) {
          return { id: n.id, kind: n.kind,
            label: n.label, x: n.x, y: n.y,
            w: n.w, h: n.h,
            selected: d.selectedId === n.id,
            inDegree: inEdges(d, n.id).length,
            outDegree: outEdges(d, n.id).length };
        }),
        edges: d.edges.map(function (e) {
          return { id: e.id, fromId: e.fromId,
            toId: e.toId, fromPort: e.fromPort,
            toPort: e.toPort, label: e.label,
            route: route(d, e) };
        }) };
    }

    (Array.isArray(opts.diagrams)
      ? opts.diagrams : []).forEach(defineDiagram);

    // view: builds the read-only view of the current state.
    // UI: flowchart diagram surface descriptor/view.
    function view() {
      return { diagrams: diagrams.map(diagramView),
        stats: clone(stats) };
    }
    return {
      defineDiagram: defineDiagram, addNode: addNode,
      updateNode: addNode, moveNode: moveNode,
      removeNode: removeNode, addEdge: addEdge,
      removeEdge: removeEdge, validate: validate,
      autoLayout: autoLayout, selectNode: selectNode,
      beginDrag: beginDrag, updateDrag: updateDrag,
      dropNode: dropNode, cancelDrag: cancelDrag,
      view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: flowchart diagram surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().diagrams.forEach(function (d) {
          kids.push({ kind: "label",
            label: d.label + ": " + d.totalNodes +
              " nodes, " + (d.valid ? "valid"
                : d.errors.length + " errors") });
          d.nodes.slice(0, 8).forEach(function (n) {
            kids.push({ kind: "button",
              id: "flow:" + d.id + ":" + n.id,
              label: n.label, icon: "star",
              ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No diagrams" });
        return { kind: "panel",
          id: "flowchart-diagram",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          diagrams: diagrams.map(function (d) {
            return { id: d.id, label: d.label,
              direction: d.direction,
              nodes: clone(d.nodes),
              edges: clone(d.edges) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.diagrams))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createFlowchartDiagram();
        snap.diagrams.slice(0, MAX_DIAGRAMS)
          .forEach(function (d) {
            if (isObj(d)) fresh.defineDiagram(d);
          });
        var fs = fresh.snapshot();
        diagrams = [];
        byId = Object.create(null);
        fs.diagrams.forEach(function (d) {
          defineDiagram(d);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          diagrams: diagrams.length };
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
  return { createFlowchartDiagram:
    createFlowchartDiagram };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = FlowchartDiagram;
if (typeof globalThis !== "undefined")
  globalThis.FlowchartDiagram = FlowchartDiagram;
