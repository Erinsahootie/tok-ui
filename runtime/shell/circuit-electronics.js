// Circuit/electronics simulator model
// (tok-ui 0.99.93): pure JS, ES5, require()s
// nothing. A deterministic DC toy solver: no
// renderer, no SPICE, no transient/AC analysis
// and no safety claim for real wiring. The host
// paints component/wire descriptors; the model
// owns components (battery, resistor, LED,
// switch, capacitor, inductor, lamp), node
// aliases from wires, modified nodal analysis
// with partial-pivot Gaussian elimination,
// probes, presets, warnings (short, floating,
// overcurrent, over-power) and export. An LED
// is linearised as Vf/rated-current resistance
// and a capacitor is open / inductor a near
// short at DC steady state -- stated, not
// hidden. Caps are reported, never silently
// exceeded; secrets are refused.
var CircuitElectronics = (function () {
  var MAX_COMPONENTS = 128, MAX_WIRES = 256;
  var MAX_PROBES = 64, MAX_NODES = 128;
  var KINDS = ["battery", "resistor", "led",
    "switch", "capacitor", "inductor", "lamp"];
  var PRESETS = ["led-loop", "voltage-divider",
    "parallel-lamps", "switch-lamp"];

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
  // intIn: returns an integer in an inclusive range, or null.
  function intIn(v, lo, hi, fallback) {
    var n = num(v);
    return n === null ? fallback
      : clamp(Math.floor(n), lo, hi);
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(
      /[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
      .slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // nodeName: returns the node name.
  function nodeName(v) {
    var s = oneLine(v, 32).toLowerCase()
      .replace(/[^a-z0-9_-]/g, "");
    return s;
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["apiKey", "token", "password",
      "secret", "authorization", "cookie"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // round6: rounds a number to six decimal places.
  function round6(v) {
    return Math.round(v * 1000000) / 1000000;
  }

  // createCircuitElectronics: creates the circuit electronics model with
  // validated state and intents.
  function createCircuitElectronics(opts) {
    opts = isObj(opts) ? opts : {};
    var components = [], wires = [], probes = [];
    var solution = null, seq = 0;
    var stats = { componentOps: 0, wireOps: 0,
      solveOps: 0, probeOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "circuit-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findComponent: finds the component.
    function findComponent(id) {
      var found = null;
      components.forEach(function (c) {
        if (c.id === id) found = c;
      });
      return found;
    }
    // Resistance a part presents at DC steady
    // state; null means an ideal voltage source.
    function resistanceOf(c) {
      if (c.kind === "battery") return null;
      if (c.kind === "resistor" || c.kind === "lamp")
        return c.ohms;
      if (c.kind === "led")
        return c.forwardVolts /
          (c.ratedMilliamps / 1000);
      if (c.kind === "switch")
        return c.closed ? 0.01 : 1000000000;
      if (c.kind === "capacitor") return 1000000000;
      return 0.01; // inductor
    }
    // cleanComponent: returns the clean component.
    function cleanComponent(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || { kind: "resistor",
        name: "", nodeA: "a", nodeB: "gnd",
        volts: 5, ohms: 220, forwardVolts: 2,
        ratedMilliamps: 20, ratedWatts: 0.25,
        closed: true, farads: 0.0001, henries: 0.01,
        x: 0, y: 0, rotationDeg: 0 };
      var kind = KINDS.indexOf(raw.kind) >= 0
        ? raw.kind : base.kind;
      // pick: picks.
      function pick(key, lo, hi) {
        return num(raw[key]) === null ? base[key]
          : clamp(raw[key], lo, hi);
      }
      return { id: base.id || null, kind: kind,
        name: oneLine(raw.name, 60) || base.name,
        nodeA: nodeName(raw.nodeA) || base.nodeA,
        nodeB: nodeName(raw.nodeB) || base.nodeB,
        volts: pick("volts", -48, 48),
        ohms: pick("ohms", 0.01, 1000000000),
        forwardVolts: pick("forwardVolts", 0.1, 12),
        ratedMilliamps: pick("ratedMilliamps",
          0.1, 10000),
        ratedWatts: pick("ratedWatts", 0.001, 1000),
        closed: raw.closed === undefined
          ? base.closed : !!raw.closed,
        farads: pick("farads", 0, 10),
        henries: pick("henries", 0, 100),
        x: intIn(raw.x, -4096, 8192, base.x),
        y: intIn(raw.y, -4096, 8192, base.y),
        rotationDeg: intIn(raw.rotationDeg, 0, 359,
          base.rotationDeg) };
    }
    // nodeSet: sets the node.
    function nodeSet() {
      var seen = {}, list = [];
      // note: returns the note.
      function note(n) {
        if (!seen[n]) { seen[n] = true; list.push(n); }
      }
      components.forEach(function (c) {
        note(c.nodeA); note(c.nodeB);
      });
      wires.forEach(function (w) {
        note(w.nodeA); note(w.nodeB);
      });
      probes.forEach(function (p) {
        if (p.node) note(p.node);
      });
      return list;
    }
    // Union-find over wire aliases; the canonical
    // name prefers "gnd" so ground stays ground.
    function aliases() {
      var parent = {};
      // find: finds an entry by id.
      function find(n) {
        if (parent[n] === undefined) parent[n] = n;
        var root = n;
        while (parent[root] !== root)
          root = parent[root];
        while (parent[n] !== root) {
          var next = parent[n];
          parent[n] = root; n = next;
        }
        return root;
      }
      nodeSet().forEach(find);
      wires.forEach(function (w) {
        var a = find(w.nodeA), b = find(w.nodeB);
        if (a === b) return;
        if (b === "gnd" || (a !== "gnd" && b < a))
          parent[a] = b;
        else parent[b] = a;
      });
      var map = {};
      nodeSet().forEach(function (n) {
        map[n] = find(n);
      });
      return map;
    }

    // solve: returns the solve.
    function solve() {
      var map = aliases();
      var canon = [], seen = {};
      nodeSet().forEach(function (n) {
        var c = map[n];
        if (!seen[c]) { seen[c] = true; canon.push(c); }
      });
      var warnings = [];
      var reference = null;
      if (seen.gnd) reference = "gnd";
      else {
        components.forEach(function (c) {
          if (!reference && c.kind === "battery")
            reference = map[c.nodeB];
        });
        if (reference)
          warnings.push("no-ground:reference=" +
            reference);
      }
      if (!components.length || !reference) {
        solution = { ok: false,
          error: components.length
            ? "no-reference" : "empty-circuit",
          reference: reference, nodeVolts: {},
          parts: [], warnings: warnings,
          totalPowerWatts: 0 };
        return solution;
      }
      var unknowns = canon.filter(function (n) {
        return n !== reference;
      });
      var index = {};
      unknowns.forEach(function (n, i) {
        index[n] = i;
      });
      var sources = components.filter(function (c) {
        return c.kind === "battery";
      });
      var size = unknowns.length + sources.length;
      var a = [], b = [], i, j;
      for (i = 0; i < size; i++) {
        a.push([]);
        for (j = 0; j < size; j++) a[i].push(0);
        b.push(0);
      }
      // A whisper of conductance to reference keeps
      // floating nodes finite; they are reported.
      unknowns.forEach(function (n, k) {
        a[k][k] += 1e-9;
      });
      var connected = {};
      components.forEach(function (c) {
        var na = map[c.nodeA], nb = map[c.nodeB];
        connected[na] = true; connected[nb] = true;
        var r = resistanceOf(c);
        if (r === null || na === nb) return;
        var g = 1 / r;
        var ia = index[na], ib = index[nb];
        if (ia !== undefined) a[ia][ia] += g;
        if (ib !== undefined) a[ib][ib] += g;
        if (ia !== undefined && ib !== undefined) {
          a[ia][ib] -= g; a[ib][ia] -= g;
        }
      });
      sources.forEach(function (c, k) {
        var row = unknowns.length + k;
        var ia = index[map[c.nodeA]];
        var ib = index[map[c.nodeB]];
        if (ia !== undefined) {
          a[row][ia] += 1; a[ia][row] += 1;
        }
        if (ib !== undefined) {
          a[row][ib] -= 1; a[ib][row] -= 1;
        }
        b[row] = c.volts;
      });
      // Gaussian elimination, partial pivoting.
      var singular = false;
      for (i = 0; i < size; i++) {
        var pivot = i, best = Math.abs(a[i][i]);
        for (j = i + 1; j < size; j++)
          if (Math.abs(a[j][i]) > best) {
            best = Math.abs(a[j][i]); pivot = j;
          }
        if (best < 1e-12) { singular = true; continue; }
        if (pivot !== i) {
          var ta = a[i]; a[i] = a[pivot]; a[pivot] = ta;
          var tb = b[i]; b[i] = b[pivot]; b[pivot] = tb;
        }
        for (j = i + 1; j < size; j++) {
          var factor = a[j][i] / a[i][i];
          if (!factor) continue;
          for (var k2 = i; k2 < size; k2++)
            a[j][k2] -= factor * a[i][k2];
          b[j] -= factor * b[i];
        }
      }
      var x = [];
      for (i = 0; i < size; i++) x.push(0);
      for (i = size - 1; i >= 0; i--) {
        if (Math.abs(a[i][i]) < 1e-12) continue;
        var sum = b[i];
        for (j = i + 1; j < size; j++)
          sum -= a[i][j] * x[j];
        x[i] = sum / a[i][i];
      }
      var nodeVolts = {};
      nodeVolts[reference] = 0;
      unknowns.forEach(function (n, k) {
        nodeVolts[n] = round6(x[k]);
        if (!connected[n])
          warnings.push("floating-node:" + n);
      });
      if (singular)
        warnings.push("singular:check-parallel-" +
          "voltage-sources");
      if (!sources.length)
        warnings.push("no-source");
      var sourceCurrent = {};
      sources.forEach(function (c, k) {
        sourceCurrent[c.id] =
          x[unknowns.length + k];
      });
      var totalPower = 0;
      var parts = components.map(function (c) {
        var va = nodeVolts[map[c.nodeA]] || 0;
        var vb = nodeVolts[map[c.nodeB]] || 0;
        var dv = va - vb, r = resistanceOf(c);
        var amps = r === null
          ? -(sourceCurrent[c.id] || 0) : dv / r;
        var watts = Math.abs(dv * amps);
        if (c.kind !== "battery") totalPower += watts;
        var partWarnings = [];
        if (c.kind === "battery" &&
            Math.abs(amps) > 2)
          partWarnings.push("short-circuit-risk");
        if (c.kind === "led" &&
            Math.abs(amps) * 1000 >
              c.ratedMilliamps)
          partWarnings.push("led-overcurrent");
        if ((c.kind === "resistor" ||
             c.kind === "lamp") &&
            watts > c.ratedWatts)
          partWarnings.push("over-power");
        if (map[c.nodeA] === map[c.nodeB] &&
            c.kind !== "switch")
          partWarnings.push("terminals-shorted");
        partWarnings.forEach(function (w) {
          warnings.push(w + ":" + c.id);
        });
        return { id: c.id, kind: c.kind,
          name: c.name, nodeA: map[c.nodeA],
          nodeB: map[c.nodeB],
          volts: round6(dv), amps: round6(amps),
          milliamps: round6(amps * 1000),
          watts: round6(watts),
          brightnessPermille: c.kind === "led" ||
              c.kind === "lamp"
            ? clamp(Math.round(1000 * Math.abs(amps) /
                (c.kind === "led"
                  ? c.ratedMilliamps / 1000
                  : Math.sqrt(c.ratedWatts /
                      Math.max(c.ohms, 0.01)))),
                0, 1000) : null,
          warnings: partWarnings };
      });
      solution = { ok: !singular,
        error: singular ? "singular" : null,
        reference: reference, nodeVolts: nodeVolts,
        parts: parts, warnings: warnings,
        totalPowerWatts: round6(totalPower) };
      return solution;
    }
    // probeReadings: returns the probe readings.
    function probeReadings() {
      if (!solution) solve();
      var map = aliases();
      return probes.map(function (p) {
        var reading = null, unit = null;
        if (p.node) {
          var v = solution.nodeVolts[map[p.node]];
          reading = v === undefined ? null : v;
          unit = "V";
        } else {
          solution.parts.forEach(function (part) {
            if (part.id === p.componentId) {
              reading = part.milliamps; unit = "mA";
            }
          });
        }
        return { id: p.id, name: p.name,
          node: p.node, componentId: p.componentId,
          reading: reading, unit: unit };
      });
    }
    // addComponent: adds the component.
    function addComponent(raw) {
      var c = cleanComponent(raw, null);
      seq++;
      c.id = "part-" + seq;
      if (!c.name) c.name = c.kind + " " + seq;
      components.push(c);
      return c;
    }
    // applyPreset: applies the preset.
    function applyPreset(name) {
      components = []; wires = []; probes = [];
      solution = null;
      if (name === "led-loop") {
        addComponent({ kind: "battery", name: "Cell",
          nodeA: "vcc", nodeB: "gnd", volts: 5 });
        addComponent({ kind: "resistor", name: "R1",
          nodeA: "vcc", nodeB: "led-a", ohms: 220 });
        addComponent({ kind: "led", name: "LED",
          nodeA: "led-a", nodeB: "gnd",
          forwardVolts: 2, ratedMilliamps: 20 });
      } else if (name === "voltage-divider") {
        addComponent({ kind: "battery", name: "Cell",
          nodeA: "vcc", nodeB: "gnd", volts: 9 });
        addComponent({ kind: "resistor", name: "R1",
          nodeA: "vcc", nodeB: "mid", ohms: 1000 });
        addComponent({ kind: "resistor", name: "R2",
          nodeA: "mid", nodeB: "gnd", ohms: 2000 });
        seq++;
        probes.push({ id: "probe-" + seq,
          name: "mid", node: "mid",
          componentId: null });
      } else if (name === "parallel-lamps") {
        addComponent({ kind: "battery", name: "Cell",
          nodeA: "vcc", nodeB: "gnd", volts: 6 });
        addComponent({ kind: "lamp", name: "Lamp A",
          nodeA: "vcc", nodeB: "gnd", ohms: 12,
          ratedWatts: 3 });
        addComponent({ kind: "lamp", name: "Lamp B",
          nodeA: "vcc", nodeB: "gnd", ohms: 12,
          ratedWatts: 3 });
      } else { // switch-lamp
        addComponent({ kind: "battery", name: "Cell",
          nodeA: "vcc", nodeB: "gnd", volts: 6 });
        addComponent({ kind: "switch", name: "S1",
          nodeA: "vcc", nodeB: "lamp-a",
          closed: true });
        addComponent({ kind: "lamp", name: "Lamp",
          nodeA: "lamp-a", nodeB: "gnd", ohms: 12,
          ratedWatts: 3 });
      }
    }

    // componentOp: returns the component op.
    function componentOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var part = null;
      if (action === "add") {
        if (components.length >= MAX_COMPONENTS)
          return invalid("too-many-components", null,
            raw.nowMs);
        var src = raw.component || raw;
        if (src.kind !== undefined &&
            KINDS.indexOf(src.kind) < 0)
          return invalid("bad-kind", src.kind,
            raw.nowMs);
        if (num(src.ohms) !== null && src.ohms <= 0)
          return invalid("bad-value", "ohms",
            raw.nowMs);
        part = addComponent(src);
        if (nodeSet().length > MAX_NODES) {
          components.pop();
          return invalid("too-many-nodes", null,
            raw.nowMs);
        }
      } else if (action === "update" ||
          action === "remove" || action === "toggle") {
        part = findComponent(raw.componentId);
        if (!part)
          return invalid("unknown-component",
            raw.componentId, raw.nowMs);
        if (action === "remove") {
          components = components.filter(function (c) {
            return c.id !== part.id;
          });
          probes = probes.filter(function (p) {
            return p.componentId !== part.id;
          });
        } else if (action === "toggle") {
          if (part.kind !== "switch")
            return invalid("not-a-switch", part.id,
              raw.nowMs);
          part.closed = raw.closed === undefined
            ? !part.closed : !!raw.closed;
        } else {
          var cleaned = cleanComponent(
            raw.component || raw, part);
          Object.keys(cleaned).forEach(function (k) {
            part[k] = cleaned[k];
          });
        }
      } else if (action === "preset") {
        if (PRESETS.indexOf(raw.preset) < 0)
          return invalid("unknown-preset", raw.preset,
            raw.nowMs);
        applyPreset(raw.preset);
      } else if (action === "clear") {
        components = []; wires = []; probes = [];
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      solution = null;
      stats.componentOps++;
      return { ok: true, action: action,
        component: part ? clone(part) : null,
        components: clone(components),
        presets: clone(PRESETS),
        intents: [{ type: "circuit-component",
          action: action,
          componentId: part ? part.id : null,
          components: components.length,
          nodes: nodeSet().length,
          atMs: num(raw.nowMs) }] };
    }
    // wireOp: returns the wire op.
    function wireOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var wire = null;
      if (action === "add") {
        if (wires.length >= MAX_WIRES)
          return invalid("too-many-wires", null,
            raw.nowMs);
        var a = nodeName(raw.nodeA);
        var b = nodeName(raw.nodeB);
        if (!a || !b || a === b)
          return invalid("bad-nodes", null, raw.nowMs);
        seq++;
        wire = { id: "wire-" + seq, nodeA: a,
          nodeB: b };
        wires.push(wire);
      } else if (action === "remove") {
        var before = wires.length;
        wires = wires.filter(function (w) {
          return w.id !== raw.wireId;
        });
        if (wires.length === before)
          return invalid("unknown-wire", raw.wireId,
            raw.nowMs);
      } else if (action === "clear") {
        wires = [];
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      solution = null;
      stats.wireOps++;
      return { ok: true, action: action,
        wire: wire ? clone(wire) : null,
        wires: clone(wires),
        intents: [{ type: "circuit-wire",
          action: action,
          wireId: wire ? wire.id : null,
          wires: wires.length,
          nodes: nodeSet().length,
          atMs: num(raw.nowMs) }] };
    }
    // solveOp: returns the solve op.
    function solveOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "solve";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (action !== "solve" && action !== "view")
        return invalid("bad-action", action, raw.nowMs);
      var result = solve();
      stats.solveOps++;
      return { ok: result.ok, action: action,
        error: result.error, solution: clone(result),
        probes: probeReadings(),
        intents: [{ type: "circuit-solve",
          action: action, ok: result.ok,
          components: components.length,
          warnings: result.warnings.length,
          totalPowerWatts: result.totalPowerWatts,
          atMs: num(raw.nowMs) }] };
    }
    // probeOp: returns the probe op.
    function probeOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var probe = null;
      if (action === "add") {
        if (probes.length >= MAX_PROBES)
          return invalid("too-many-probes", null,
            raw.nowMs);
        var node = nodeName(raw.node);
        var compId = oneLine(raw.componentId, 64);
        if (!node && !compId)
          return invalid("bad-probe", null, raw.nowMs);
        if (compId && !findComponent(compId))
          return invalid("unknown-component", compId,
            raw.nowMs);
        seq++;
        probe = { id: "probe-" + seq,
          name: oneLine(raw.name, 60) ||
            (node || compId),
          node: node || null,
          componentId: node ? null : compId };
        probes.push(probe);
      } else if (action === "remove") {
        var before = probes.length;
        probes = probes.filter(function (p) {
          return p.id !== raw.probeId;
        });
        if (probes.length === before)
          return invalid("unknown-probe", raw.probeId,
            raw.nowMs);
      } else if (action === "clear") {
        probes = [];
      } else if (action !== "list" &&
          action !== "read") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.probeOps++;
      return { ok: true, action: action,
        probe: probe ? clone(probe) : null,
        probes: probeReadings(),
        intents: [{ type: "circuit-probe",
          action: action,
          probeId: probe ? probe.id : null,
          probes: probes.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportCircuit: exports the circuit.
    function exportCircuit(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "summary";
      var result = solve(), text;
      if (format === "summary") {
        text = components.length + " components, " +
          wires.length + " wires, reference " +
          (result.reference || "none") + ", power " +
          result.totalPowerWatts + " W, warnings " +
          result.warnings.length + "\n";
      } else if (format === "csv") {
        text = "id,kind,name,node_a,node_b,volts," +
          "milliamps,watts\n" + result.parts.map(
          function (p) {
            return [p.id, p.kind,
              '"' + p.name.replace(/"/g, '""') + '"',
              p.nodeA, p.nodeB, p.volts,
              p.milliamps, p.watts].join(",");
          }).join("\n") + (result.parts.length
          ? "\n" : "");
      } else if (format === "netlist") {
        var map = aliases();
        text = "* tok-ui circuit (DC toy model)\n" +
          components.map(function (c) {
            var value = c.kind === "battery"
              ? "DC " + c.volts
              : String(round6(resistanceOf(c)));
            return c.id + " " + map[c.nodeA] + " " +
              map[c.nodeB] + " " + value + " ; " +
              c.kind + " " + c.name;
          }).join("\n") + "\n.end\n";
      } else if (format === "json") {
        text = JSON.stringify({ components:
          components, wires: wires, probes: probes,
          solution: result }, null, 2) + "\n";
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        intents: [{ type: "circuit-export",
          format: format,
          components: components.length,
          warnings: result.warnings.length,
          length: text.length,
          atMs: num(raw.nowMs) }] };
    }

    if (opts.preset &&
        PRESETS.indexOf(opts.preset) >= 0)
      applyPreset(opts.preset);

    return {
      componentOp: componentOp, wireOp: wireOp,
      solveOp: solveOp, probeOp: probeOp,
      exportCircuit: exportCircuit,
      // view: builds the read-only view of the current state.
      // UI: circuit electronics surface descriptor/view.
      view: function () {
        return { components: components.length,
          wires: wires.length, probes: probes.length,
          nodes: nodeSet().length,
          solution: solution ? clone(solution) : null,
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: circuit electronics surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "circuit-electronics",
          children: [{ kind: "col", children: [
            { kind: "label", label: components.length +
              " components, " + wires.length +
              " wires" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          components: clone(components),
          wires: clone(wires), probes: clone(probes),
          seq: seq, counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.components) ||
            snap.components.length > MAX_COMPONENTS ||
            !Array.isArray(snap.wires) ||
            snap.wires.length > MAX_WIRES ||
            !Array.isArray(snap.probes) ||
            snap.probes.length > MAX_PROBES)
          return { ok: false, error: "bad-snapshot" };
        components = snap.components.filter(isObj)
          .map(function (c) {
            var cleaned = cleanComponent(c, null);
            cleaned.id = oneLine(c.id, 64);
            return cleaned;
          }).filter(function (c) { return c.id; });
        wires = snap.wires.filter(isObj).map(
          function (w) {
            return { id: oneLine(w.id, 64),
              nodeA: nodeName(w.nodeA),
              nodeB: nodeName(w.nodeB) };
          }).filter(function (w) {
            return w.id && w.nodeA && w.nodeB &&
              w.nodeA !== w.nodeB;
          });
        probes = snap.probes.filter(isObj).map(
          function (p) {
            return { id: oneLine(p.id, 64),
              name: oneLine(p.name, 60),
              node: nodeName(p.node) || null,
              componentId: oneLine(p.componentId, 64) ||
                null };
          }).filter(function (p) {
            return p.id && (p.node || p.componentId);
          });
        seq = Math.max(0, Math.floor(num(snap.seq) ||
          0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        solution = null;
        var result = solve();
        return { ok: true,
          components: components.length,
          wires: wires.length, probes: probes.length,
          solved: result.ok,
          warnings: result.warnings.length };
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
  return { createCircuitElectronics:
    createCircuitElectronics };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = CircuitElectronics;
if (typeof globalThis !== "undefined")
  globalThis.CircuitElectronics = CircuitElectronics;
