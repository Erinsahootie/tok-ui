// Terminal multiplexer panes model (tok-ui
// 0.99.58): pure JS, ES5, require()s nothing.
// Beside terminal-tabs-model (tabs in one
// terminal): this is the tmux-shaped layer --
// capped sessions, windows and panes, a binary
// split tree per window with clamped ratios,
// deterministic pane rects for a caller grid,
// directional focus by rect adjacency, layout
// presets, zoom, sync-panes broadcast and
// activity/bell flags. HOST SEAM: the model never
// spawns or writes to a PTY; split/close/send
// return intents the host fulfils, and the host
// reports activity/exit back. Sessions, windows,
// trees and focus snapshot; activity, bell and
// zoom do not.
var TerminalMultiplexerPanes = (function () {
  var MAX_SESSIONS = 8, MAX_WINDOWS = 16;
  var MAX_PANES = 16, MAX_SEND = 512;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var LAYOUTS = { "even-h": 1, "even-v": 1,
    "main-h": 1, "main-v": 1, tiled: 1 };
  var KEYS = { enter: 1, escape: 1, tab: 1,
    "ctrl-c": 1, "ctrl-d": 1, "ctrl-z": 1,
    "ctrl-l": 1, up: 1, down: 1, left: 1,
    right: 1, home: 1, end: 1, pageup: 1,
    pagedown: 1, backspace: 1, space: 1 };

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
  // round4: rounds a number to four decimal places.
  function round4(v) {
    return Math.round(v * 10000) / 10000;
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
  // Paths are labels for the host to spawn in;
  // control characters and secret-shaped segments
  // never ride along.
  function cleanPath(v) {
    if (typeof v !== "string") return null;
    var p = v.replace(/[\u0000-\u001f\u007f]/g, "")
      .slice(0, 256);
    if (!p || SECRET_KEY.test(p)) return null;
    return p;
  }

  // createTerminalMultiplexerPanes: creates the terminal multiplexer
  // panes model with validated state and intents.
  function createTerminalMultiplexerPanes(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var sessions = [];
    var byId = Object.create(null);
    var stats = { sessions: 0, windows: 0,
      splits: 0, closes: 0, sends: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "mux-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // sessionOf: returns the session of.
    function sessionOf(raw) {
      return byId[isObj(raw) ? raw.sessionId : null];
    }
    // windowOf: returns the window of.
    function windowOf(s, windowId) {
      var found = null;
      if (s) s.windows.forEach(function (w) {
        if (w.id === windowId) found = w;
      });
      return found;
    }
    // paneIds: returns the pane ids.
    function paneIds(node, out) {
      out = out || [];
      if (!node) return out;
      if (node.kind === "pane") out.push(node.paneId);
      else {
        paneIds(node.first, out);
        paneIds(node.second, out);
      }
      return out;
    }
    // paneOf: returns the pane of.
    function paneOf(w, paneId) {
      var found = null;
      if (w) w.panes.forEach(function (p) {
        if (p.id === paneId) found = p;
      });
      return found;
    }
    // cleanPane: returns the clean pane.
    function cleanPane(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "")) return null;
      return { id: raw.id,
        title: cleanText(raw.title, 64) || raw.id,
        cwd: cleanPath(raw.cwd),
        command: cleanText(raw.command, 128) || null,
        activity: false, bell: false,
        exited: false, exitCode: null };
    }
    // cleanTree: returns the clean tree.
    function cleanTree(raw, w, depth) {
      if (!isObj(raw) || depth > 16) return null;
      if (raw.kind === "pane")
        return paneOf(w, raw.paneId)
          ? { kind: "pane", paneId: raw.paneId }
          : null;
      if (raw.kind !== "split" ||
          (raw.dir !== "h" && raw.dir !== "v"))
        return null;
      var first = cleanTree(raw.first, w, depth + 1);
      var second = cleanTree(raw.second, w,
        depth + 1);
      if (!first || !second) return null;
      return { kind: "split", dir: raw.dir,
        ratio: round4(clamp(
          num(raw.ratio) === null ? 0.5 : raw.ratio,
          0.1, 0.9)),
        first: first, second: second };
    }
    // defineSession: returns the define session.
    function defineSession(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-session", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          sessions.length >= MAX_SESSIONS)
        return invalid("sessions-full", raw.id,
          raw.nowMs);
      var rawWindows = Array.isArray(raw.windows)
        ? raw.windows : [];
      if (rawWindows.length > MAX_WINDOWS)
        return invalid("bad-session", raw.id,
          raw.nowMs);
      var s = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        attached: raw.attached === true,
        activeWindowId: null, windows: [] };
      for (var i = 0; i < rawWindows.length; i++) {
        var rw = isObj(rawWindows[i])
          ? rawWindows[i] : {};
        if (!ID_RE.test(rw.id || "") ||
            windowOf(s, rw.id))
          return invalid("bad-window", rw.id,
            raw.nowMs);
        var rawPanes = Array.isArray(rw.panes)
          ? rw.panes : [];
        if (!rawPanes.length ||
            rawPanes.length > MAX_PANES)
          return invalid("bad-window", rw.id,
            raw.nowMs);
        var w = { id: rw.id,
          label: cleanText(rw.label, 64) || rw.id,
          panes: [], tree: null,
          activePaneId: null, zoomPaneId: null,
          syncPanes: rw.syncPanes === true };
        for (var j = 0; j < rawPanes.length; j++) {
          var pane = cleanPane(rawPanes[j]);
          if (!pane || paneOf(w, pane.id))
            return invalid("bad-pane",
              isObj(rawPanes[j]) ? rawPanes[j].id
                : null, raw.nowMs);
          w.panes.push(pane);
        }
        w.tree = rw.tree ? cleanTree(rw.tree, w, 0)
          : { kind: "pane", paneId: w.panes[0].id };
        if (!w.tree ||
            paneIds(w.tree).length !== w.panes.length)
          return invalid("bad-tree", rw.id, raw.nowMs);
        var seen = Object.create(null);
        var dup = false;
        paneIds(w.tree).forEach(function (id) {
          if (seen[id]) dup = true;
          seen[id] = 1;
        });
        if (dup)
          return invalid("bad-tree", rw.id, raw.nowMs);
        w.activePaneId = paneOf(w, rw.activePaneId)
          ? rw.activePaneId : w.panes[0].id;
        s.windows.push(w);
      }
      if (!s.windows.length) {
        var first = { id: "main", label: "main",
          panes: [{ id: "pane-1", title: "pane-1",
            cwd: null, command: null,
            activity: false, bell: false,
            exited: false, exitCode: null }],
          tree: { kind: "pane", paneId: "pane-1" },
          activePaneId: "pane-1", zoomPaneId: null,
          syncPanes: false };
        s.windows.push(first);
      }
      s.activeWindowId = windowOf(s,
        raw.activeWindowId) ? raw.activeWindowId
        : s.windows[0].id;
      if (byId[s.id]) {
        for (var m = 0; m < sessions.length; m++)
          if (sessions[m].id === s.id)
            sessions[m] = s;
      } else sessions.push(s);
      byId[s.id] = s;
      stats.sessions++;
      return { ok: true, sessionId: s.id,
        windows: s.windows.length,
        intents: [{ type: "mux-session",
          sessionId: s.id, action: "define",
          attached: s.attached,
          windows: s.windows.length,
          atMs: num(raw.nowMs) }] };
    }
    // sessionAction: returns the session action.
    function sessionAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      if (action === "attach") s.attached = true;
      else if (action === "detach")
        s.attached = false;
      else if (action === "rename")
        s.label = cleanText(raw.label, 64) || s.label;
      else if (action === "remove") {
        sessions.splice(sessions.indexOf(s), 1);
        delete byId[s.id];
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        action: action, attached: s.attached,
        intents: [{ type: "mux-session",
          sessionId: s.id, action: action,
          attached: s.attached,
          windows: s.windows.length,
          atMs: num(raw.nowMs) }] };
    }
    // windowAction: returns the window action.
    function windowAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      var w = windowOf(s, raw.windowId);
      if (action === "add") {
        if (!ID_RE.test(raw.windowId || "") || w)
          return invalid("bad-window", raw.windowId,
            raw.nowMs);
        if (s.windows.length >= MAX_WINDOWS)
          return invalid("windows-full", raw.windowId,
            raw.nowMs);
        var pane = cleanPane({ id: raw.paneId ||
          "pane-1", title: raw.title,
          cwd: raw.cwd, command: raw.command });
        if (!pane)
          return invalid("bad-pane", raw.paneId,
            raw.nowMs);
        w = { id: raw.windowId,
          label: cleanText(raw.label, 64) ||
            raw.windowId,
          panes: [pane],
          tree: { kind: "pane", paneId: pane.id },
          activePaneId: pane.id, zoomPaneId: null,
          syncPanes: false };
        s.windows.push(w);
        s.activeWindowId = w.id;
        stats.windows++;
      } else if (!w) {
        return invalid("bad-window", raw.windowId,
          raw.nowMs);
      } else if (action === "select") {
        s.activeWindowId = w.id;
        w.panes.forEach(function (p) {
          p.activity = false;
          p.bell = false;
        });
      } else if (action === "rename") {
        w.label = cleanText(raw.label, 64) || w.label;
      } else if (action === "remove") {
        if (s.windows.length <= 1)
          return invalid("last-window", w.id,
            raw.nowMs);
        s.windows.splice(s.windows.indexOf(w), 1);
        if (s.activeWindowId === w.id)
          s.activeWindowId = s.windows[0].id;
      } else if (action === "sync") {
        w.syncPanes = raw.syncPanes === true;
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        windowId: w.id, action: action,
        activeWindowId: s.activeWindowId,
        intents: [{ type: "mux-window",
          sessionId: s.id, windowId: w.id,
          action: action,
          activeWindowId: s.activeWindowId,
          panes: w.panes.length,
          atMs: num(raw.nowMs) }] };
    }
    // Rects for a caller grid. A zoomed pane takes
    // the whole grid; the tree is untouched.
    function rectsFor(w, cols, rows) {
      cols = clamp(Math.floor(num(cols) || 80),
        10, 1000);
      rows = clamp(Math.floor(num(rows) || 24),
        3, 500);
      var out = Object.create(null);
      if (w.zoomPaneId && paneOf(w, w.zoomPaneId)) {
        out[w.zoomPaneId] = { x: 0, y: 0,
          w: cols, h: rows };
        return out;
      }
      // walk: walks the entry tree depth-first.
      function walk(node, x, y, cw, ch) {
        if (node.kind === "pane") {
          out[node.paneId] = { x: x, y: y,
            w: cw, h: ch };
          return;
        }
        if (node.dir === "h") {
          var fw = clamp(Math.round(cw * node.ratio),
            1, Math.max(1, cw - 1));
          walk(node.first, x, y, fw, ch);
          walk(node.second, x + fw, y, cw - fw, ch);
        } else {
          var fh = clamp(Math.round(ch * node.ratio),
            1, Math.max(1, ch - 1));
          walk(node.first, x, y, cw, fh);
          walk(node.second, x, y + fh, cw, ch - fh);
        }
      }
      walk(w.tree, 0, 0, cols, rows);
      return out;
    }
    // replaceLeaf: replaces the leaf.
    function replaceLeaf(node, paneId, replacement) {
      if (node.kind === "pane")
        return node.paneId === paneId
          ? replacement : node;
      node.first = replaceLeaf(node.first, paneId,
        replacement);
      node.second = replaceLeaf(node.second, paneId,
        replacement);
      return node;
    }
    // removeLeaf: removes the leaf.
    function removeLeaf(node, paneId) {
      if (node.kind === "pane")
        return node.paneId === paneId ? null : node;
      var first = removeLeaf(node.first, paneId);
      var second = removeLeaf(node.second, paneId);
      if (!first) return second;
      if (!second) return first;
      node.first = first;
      node.second = second;
      return node;
    }
    // splitParent: splits the parent.
    function splitParent(node, paneId) {
      if (node.kind !== "split") return null;
      if ((node.first.kind === "pane" &&
            node.first.paneId === paneId) ||
          (node.second.kind === "pane" &&
            node.second.paneId === paneId))
        return node;
      return splitParent(node.first, paneId) ||
        splitParent(node.second, paneId);
    }
    // paneAction: returns the pane action.
    function paneAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      var w = s ? windowOf(s, raw.windowId ||
        s.activeWindowId) : null;
      if (!s || !w) return invalid("bad-window",
        raw.windowId, raw.nowMs);
      var action = raw.action;
      var pane = paneOf(w, raw.paneId ||
        w.activePaneId);
      var intent = { type: "mux-pane",
        sessionId: s.id, windowId: w.id,
        paneId: raw.paneId || w.activePaneId,
        action: action, dir: raw.dir || null,
        cwd: null, command: null,
        atMs: num(raw.nowMs) };
      if (action === "split") {
        if (!pane || (raw.dir !== "h" &&
            raw.dir !== "v"))
          return invalid("bad-pane", raw.paneId,
            raw.nowMs);
        if (w.panes.length >= MAX_PANES)
          return invalid("panes-full", raw.newPaneId,
            raw.nowMs);
        var fresh = cleanPane({ id: raw.newPaneId,
          title: raw.title,
          cwd: raw.cwd !== undefined ? raw.cwd
            : pane.cwd,
          command: raw.command });
        if (!fresh || paneOf(w, fresh.id))
          return invalid("bad-pane", raw.newPaneId,
            raw.nowMs);
        w.panes.push(fresh);
        w.tree = replaceLeaf(w.tree, pane.id, {
          kind: "split", dir: raw.dir,
          ratio: round4(clamp(
            num(raw.ratio) === null ? 0.5 : raw.ratio,
            0.1, 0.9)),
          first: { kind: "pane", paneId: pane.id },
          second: { kind: "pane",
            paneId: fresh.id } });
        w.activePaneId = fresh.id;
        w.zoomPaneId = null;
        stats.splits++;
        intent.paneId = fresh.id;
        intent.cwd = fresh.cwd;
        intent.command = fresh.command;
      } else if (!pane) {
        return invalid("bad-pane", raw.paneId,
          raw.nowMs);
      } else if (action === "close") {
        if (w.panes.length <= 1)
          return invalid("last-pane", pane.id,
            raw.nowMs);
        w.panes.splice(w.panes.indexOf(pane), 1);
        w.tree = removeLeaf(w.tree, pane.id);
        if (w.activePaneId === pane.id)
          w.activePaneId = paneIds(w.tree)[0];
        if (w.zoomPaneId === pane.id)
          w.zoomPaneId = null;
        stats.closes++;
      } else if (action === "select") {
        w.activePaneId = pane.id;
        pane.activity = false;
        pane.bell = false;
        s.activeWindowId = w.id;
      } else if (action === "zoom") {
        w.zoomPaneId = w.zoomPaneId === pane.id
          ? null : pane.id;
        w.activePaneId = pane.id;
      } else if (action === "resize") {
        var parent = splitParent(w.tree, pane.id);
        if (!parent)
          return invalid("no-split", pane.id,
            raw.nowMs);
        var delta = clamp(num(raw.delta) || 0,
          -0.5, 0.5);
        var sign = parent.first.kind === "pane" &&
          parent.first.paneId === pane.id ? 1 : -1;
        parent.ratio = round4(clamp(
          parent.ratio + sign * delta, 0.1, 0.9));
        intent.dir = parent.dir;
      } else if (action === "swap") {
        var other = paneOf(w, raw.otherPaneId);
        if (!other || other.id === pane.id)
          return invalid("bad-pane", raw.otherPaneId,
            raw.nowMs);
        w.tree = replaceLeaf(w.tree, pane.id,
          { kind: "pane", paneId: "__swap__" });
        w.tree = replaceLeaf(w.tree, other.id,
          { kind: "pane", paneId: pane.id });
        w.tree = replaceLeaf(w.tree, "__swap__",
          { kind: "pane", paneId: other.id });
        w.activePaneId = other.id;
      } else if (action === "rename") {
        pane.title = cleanText(raw.title, 64) ||
          pane.title;
      } else if (action === "activity" ||
          action === "bell") {
        if (w.activePaneId !== pane.id ||
            s.activeWindowId !== w.id)
          pane[action] = true;
      } else if (action === "exit") {
        pane.exited = true;
        pane.exitCode = num(raw.exitCode) === null
          ? null : Math.floor(raw.exitCode);
        if (w.activePaneId !== pane.id)
          pane.activity = true;
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        windowId: w.id, action: action,
        activePaneId: w.activePaneId,
        zoomPaneId: w.zoomPaneId,
        panes: w.panes.length, intents: [intent] };
    }
    // Directional focus: nearest pane centre in
    // that direction, ties broken by pane id.
    function focusDirection(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      var w = s ? windowOf(s, raw.windowId ||
        s.activeWindowId) : null;
      var dirs = { left: [-1, 0], right: [1, 0],
        up: [0, -1], down: [0, 1] };
      if (!s || !w || !dirs[raw.dir])
        return invalid("bad-direction", raw.dir,
          raw.nowMs);
      var rects = rectsFor(w, raw.cols, raw.rows);
      var from = rects[w.activePaneId];
      if (!from)
        return invalid("bad-pane", w.activePaneId,
          raw.nowMs);
      var cx = from.x + from.w / 2;
      var cy = from.y + from.h / 2;
      var best = null, bestScore = null;
      Object.keys(rects).forEach(function (id) {
        if (id === w.activePaneId) return;
        var r = rects[id];
        var dx = r.x + r.w / 2 - cx;
        var dy = r.y + r.h / 2 - cy;
        var along = dx * dirs[raw.dir][0] +
          dy * dirs[raw.dir][1];
        if (along <= 0) return;
        var across = Math.abs(dx * dirs[raw.dir][1] -
          dy * dirs[raw.dir][0]);
        var score = along + across * 2;
        if (bestScore === null || score < bestScore ||
            (score === bestScore && id < best)) {
          best = id;
          bestScore = score;
        }
      });
      if (!best)
        return { ok: true, sessionId: s.id,
          windowId: w.id, moved: false,
          activePaneId: w.activePaneId,
          intents: [] };
      return paneAction({ sessionId: s.id,
        windowId: w.id, paneId: best,
        action: "select", nowMs: raw.nowMs });
    }
    // chain: returns the chain.
    function chain(ids, dir) {
      if (ids.length === 1)
        return { kind: "pane", paneId: ids[0] };
      return { kind: "split", dir: dir,
        ratio: round4(1 / ids.length),
        first: { kind: "pane", paneId: ids[0] },
        second: chain(ids.slice(1), dir) };
    }
    // applyLayout: applies the layout.
    function applyLayout(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      var w = s ? windowOf(s, raw.windowId ||
        s.activeWindowId) : null;
      if (!s || !w || !LAYOUTS[raw.layout])
        return invalid("bad-layout", raw.layout,
          raw.nowMs);
      var ids = paneIds(w.tree);
      if (raw.layout === "even-h")
        w.tree = chain(ids, "h");
      else if (raw.layout === "even-v")
        w.tree = chain(ids, "v");
      else if (raw.layout === "main-h" ||
          raw.layout === "main-v") {
        var dir = raw.layout === "main-h" ? "h" : "v";
        var restDir = dir === "h" ? "v" : "h";
        w.tree = ids.length === 1
          ? { kind: "pane", paneId: ids[0] }
          : { kind: "split", dir: dir, ratio: 0.6,
              first: { kind: "pane",
                paneId: ids[0] },
              second: chain(ids.slice(1), restDir) };
      } else {
        // Tiled: split the longer side of the
        // remaining count until one pane is left.
        var build = function (list, dir) {
          if (list.length === 1)
            return { kind: "pane", paneId: list[0] };
          var half = Math.ceil(list.length / 2);
          return { kind: "split", dir: dir,
            ratio: round4(half / list.length),
            first: build(list.slice(0, half),
              dir === "h" ? "v" : "h"),
            second: build(list.slice(half),
              dir === "h" ? "v" : "h") };
        };
        w.tree = build(ids, "h");
      }
      w.zoomPaneId = null;
      return { ok: true, sessionId: s.id,
        windowId: w.id, layout: raw.layout,
        rects: rectsFor(w, raw.cols, raw.rows),
        intents: [{ type: "mux-layout",
          sessionId: s.id, windowId: w.id,
          layout: raw.layout, panes: ids.length,
          atMs: num(raw.nowMs) }] };
    }
    // Send-keys is an intent for the host PTY, not
    // an execution: text is capped, named keys are
    // allow-listed, sync-panes fans out by name.
    function sendKeys(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      var w = s ? windowOf(s, raw.windowId ||
        s.activeWindowId) : null;
      var pane = w ? paneOf(w, raw.paneId ||
        w.activePaneId) : null;
      if (!s || !w || !pane || hasSecret(raw, 0))
        return invalid("bad-pane", raw.paneId,
          raw.nowMs);
      var text = typeof raw.text === "string"
        ? raw.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
          .slice(0, MAX_SEND) : "";
      var keys = Array.isArray(raw.keys)
        ? raw.keys.filter(function (k) {
            return KEYS[k];
          }).slice(0, 16) : [];
      if (!text && !keys.length)
        return invalid("empty-send", pane.id,
          raw.nowMs);
      var targets = w.syncPanes
        ? paneIds(w.tree) : [pane.id];
      stats.sends++;
      return { ok: true, sessionId: s.id,
        windowId: w.id, targets: targets,
        intents: targets.map(function (id) {
          return { type: "mux-send",
            sessionId: s.id, windowId: w.id,
            paneId: id, text: text, keys: keys,
            broadcast: targets.length > 1,
            atMs: num(raw.nowMs) };
        }) };
    }
    // windowView: returns the window view.
    function windowView(s, w, cols, rows) {
      var rects = rectsFor(w, cols, rows);
      return { id: w.id, label: w.label,
        active: s.activeWindowId === w.id,
        activePaneId: w.activePaneId,
        zoomPaneId: w.zoomPaneId,
        syncPanes: w.syncPanes,
        tree: clone(w.tree),
        panes: paneIds(w.tree).map(function (id) {
          var p = paneOf(w, id);
          return { id: p.id, title: p.title,
            cwd: p.cwd, command: p.command,
            activity: p.activity, bell: p.bell,
            exited: p.exited, exitCode: p.exitCode,
            active: w.activePaneId === p.id,
            rect: rects[p.id] || null };
        }) };
    }

    (Array.isArray(opts.sessions)
      ? opts.sessions : []).forEach(defineSession);

    // view: builds the read-only view of the current state.
    // UI: terminal multiplexer panes surface descriptor/view.
    function view(cols, rows) {
      return { sessions: sessions.map(function (s) {
        return { id: s.id, label: s.label,
          attached: s.attached,
          activeWindowId: s.activeWindowId,
          windows: s.windows.map(function (w) {
            return windowView(s, w, cols, rows);
          }) };
      }), stats: clone(stats) };
    }
    return {
      defineSession: defineSession,
      sessionAction: sessionAction,
      windowAction: windowAction,
      paneAction: paneAction,
      focusDirection: focusDirection,
      applyLayout: applyLayout,
      sendKeys: sendKeys, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: terminal multiplexer panes surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().sessions.forEach(function (s) {
          kids.push({ kind: "label",
            label: s.label + (s.attached
              ? " (attached)" : "") });
          s.windows.forEach(function (w) {
            w.panes.slice(0, 8).forEach(function (p) {
              kids.push({ kind: "button",
                id: "mux:" + s.id + ":" + w.id +
                  ":" + p.id,
                label: p.title +
                  (p.bell ? " !" : "") +
                  (p.activity ? " *" : ""),
                icon: "terminal", ghost: true });
            });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No sessions" });
        return { kind: "panel",
          id: "terminal-multiplexer-panes",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sessions: sessions.map(function (s) {
            return { id: s.id, label: s.label,
              attached: s.attached,
              activeWindowId: s.activeWindowId,
              windows: s.windows.map(function (w) {
                return { id: w.id, label: w.label,
                  syncPanes: w.syncPanes,
                  activePaneId: w.activePaneId,
                  tree: clone(w.tree),
                  panes: w.panes.map(function (p) {
                    return { id: p.id,
                      title: p.title, cwd: p.cwd,
                      command: p.command };
                  }) };
              }) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.sessions))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createTerminalMultiplexerPanes();
        snap.sessions.slice(0, MAX_SESSIONS)
          .forEach(function (s) {
            if (isObj(s)) fresh.defineSession(s);
          });
        var fs = fresh.snapshot();
        sessions = [];
        byId = Object.create(null);
        fs.sessions.forEach(function (s) {
          defineSession(s);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, sessions: sessions.length };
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
  return { createTerminalMultiplexerPanes:
    createTerminalMultiplexerPanes };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TerminalMultiplexerPanes;
if (typeof globalThis !== "undefined")
  globalThis.TerminalMultiplexerPanes =
    TerminalMultiplexerPanes;
