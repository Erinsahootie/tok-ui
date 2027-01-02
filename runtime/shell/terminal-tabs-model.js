// Terminal tabs/splits/search model (rustos UI R15):
// pure JS, ES5. Tab and split-pane structure, focus,
// geometry and scrollback search decisions only --
// spawning/killing a shell is an intent
// ({type:"terminal-spawn"|"terminal-close", tabId,
// paneId}); the host owns PTYs (R3 terminal model owns
// per-pane rendering/history). Deterministic, caller
// time, validation never throws.
//
// Rules:
//   - Tabs (cap 16) each hold a split tree: leaf panes
//     or {dir:"row"|"col", ratio, a, b} splits (cap 8
//     panes/tab). split() replaces a leaf, new pane
//     takes focus; closePane() collapses the split so
//     the sibling expands; closing the last pane closes
//     the tab; closing the last tab leaves none (host
//     decides whether to respawn or close the window).
//   - layout(tabId, w, h): pane rects + divider rects
//     from the tree (ratio clamped 0.1..0.9, divider
//     4px, integer rects that tile exactly).
//     resizeSplit(splitId, ratio) and focusDirection()
//     (nearest pane centre in that direction, from the
//     last layout size) are geometry, not paint.
//   - Scrollback lines per pane (cap 500, matching R3)
//     fed by the host via feedLines(); search() is
//     plain-text (no regex surprises), case-insensitive
//     by default, optional whole-word, across the
//     active tab or all tabs; matches carry line/col/
//     length, nextMatch()/prevMatch() walk them with
//     wrap and focus the owning pane.
//   - Activity/bell/exit flags per pane: noteActivity
//     marks unfocused panes, bell sticks until focused,
//     exited panes keep scrollback for search until
//     closed. snapshot() keeps structure/titles/cwd/
//     ratios, NOT scrollback (host/PTY truth).
var TerminalTabsModel = (function () {
  var MAX_TABS = 16, MAX_PANES = 8, MAX_LINES = 500;
  var DIVIDER = 4;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s.length > max ? s.slice(0, max) : s;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fb) {
    var n = Number(v);
    return isFinite(n) ? n : fb;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // createTerminalTabs: creates the terminal tabs model with validated
  // state and intents.
  function createTerminalTabs(opts) {
    opts = opts || {};
    var maxLines = clamp(Math.floor(
      num(opts.maxLines, MAX_LINES)) || MAX_LINES, 10, 5000);
    var tabs = [];        // {id, title, root, focusPaneId}
    var activeId = null;
    var tabSeq = 0, paneSeq = 0, splitSeq = 0;
    var lastSize = { w: 960, h: 640 };
    var searchState = null; // {query, matches, index}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(ev) {
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host */ }
      }
    }
    // newPane: returns the new pane.
    function newPane(title, cwd) {
      paneSeq++;
      return { kind: "pane", id: "pane-" + paneSeq,
        title: clean(title || "shell", 64),
        cwd: clean(cwd || "", 256), lines: [],
        activity: false, bell: false, exited: null };
    }
    // findTab: finds the tab.
    function findTab(id) {
      for (var i = 0; i < tabs.length; i++)
        if (tabs[i].id === id) return tabs[i];
      return null;
    }
    // leaves: returns the leaves.
    function leaves(node, out) {
      out = out || [];
      if (node.kind === "pane") out.push(node);
      else { leaves(node.a, out); leaves(node.b, out); }
      return out;
    }
    // findPane: finds the pane.
    function findPane(paneId) {
      for (var i = 0; i < tabs.length; i++) {
        var ls = leaves(tabs[i].root);
        for (var j = 0; j < ls.length; j++)
          if (ls[j].id === paneId)
            return { tab: tabs[i], pane: ls[j] };
      }
      return null;
    }
    // Replace target node in its tab tree (root or child).
    function replaceNode(tab, targetId, replacement) {
      if (tab.root.id === targetId) {
        tab.root = replacement;
        return true;
      }
      var stack = [tab.root];
      while (stack.length) {
        var n = stack.pop();
        if (n.kind !== "split") continue;
        if (n.a.id === targetId) { n.a = replacement; return true; }
        if (n.b.id === targetId) { n.b = replacement; return true; }
        stack.push(n.a, n.b);
      }
      return false;
    }
    // findSplit: finds the split.
    function findSplit(tab, splitId) {
      var stack = [tab.root];
      while (stack.length) {
        var n = stack.pop();
        if (n.kind !== "split") continue;
        if (n.id === splitId) return n;
        stack.push(n.a, n.b);
      }
      return null;
    }
    // parentSplit: splits the parent.
    function parentSplit(tab, paneId) {
      var stack = [tab.root];
      while (stack.length) {
        var n = stack.pop();
        if (n.kind !== "split") continue;
        if (n.a.id === paneId || n.b.id === paneId) return n;
        stack.push(n.a, n.b);
      }
      return null;
    }
    // layoutNode: lays out the node.
    function layoutNode(node, x, y, w, h, panes, dividers) {
      if (node.kind === "pane") {
        panes.push({ paneId: node.id, x: x, y: y, w: w, h: h,
          title: node.title, cwd: node.cwd,
          activity: node.activity, bell: node.bell,
          exited: node.exited });
        return;
      }
      if (node.dir === "row") {
        var aw = Math.max(0, Math.round(
          (w - DIVIDER) * node.ratio));
        dividers.push({ splitId: node.id, dir: "row",
          x: x + aw, y: y, w: DIVIDER, h: h,
          ratio: node.ratio });
        layoutNode(node.a, x, y, aw, h, panes, dividers);
        layoutNode(node.b, x + aw + DIVIDER, y,
          w - aw - DIVIDER, h, panes, dividers);
      } else {
        var ah = Math.max(0, Math.round(
          (h - DIVIDER) * node.ratio));
        dividers.push({ splitId: node.id, dir: "col",
          x: x, y: y + ah, w: w, h: DIVIDER,
          ratio: node.ratio });
        layoutNode(node.a, x, y, w, ah, panes, dividers);
        layoutNode(node.b, x, y + ah + DIVIDER, w,
          h - ah - DIVIDER, panes, dividers);
      }
    }
    // tabView: returns the tab view.
    function tabView(tab) {
      var ls = leaves(tab.root);
      return { id: tab.id, title: tab.title,
        active: tab.id === activeId,
        focusPaneId: tab.focusPaneId,
        paneCount: ls.length,
        activity: ls.some(function (p) {
          return p.activity || p.bell;
        }),
        panes: ls.map(function (p) {
          return { paneId: p.id, title: p.title,
            cwd: p.cwd, focused: p.id === tab.focusPaneId,
            activity: p.activity, bell: p.bell,
            exited: p.exited, lineCount: p.lines.length };
        }) };
    }
    // focusPane: focuses the pane.
    function focusPane(tab, paneId) {
      tab.focusPaneId = paneId;
      var found = findPane(paneId);
      if (found) {
        found.pane.activity = false;
        found.pane.bell = false;
      }
    }

    var model = {
      // openTab: opens the tab.
      openTab: function (title, cwd) {
        if (tabs.length >= MAX_TABS)
          return { ok: false, reason: "tab-cap" };
        tabSeq++;
        var pane = newPane(title, cwd);
        var tab = { id: "tab-" + tabSeq,
          title: clean(title || ("Terminal " + tabSeq), 64),
          root: pane, focusPaneId: pane.id };
        tabs.push(tab);
        activeId = tab.id;
        var intent = { type: "terminal-spawn",
          tabId: tab.id, paneId: pane.id, cwd: pane.cwd };
        emit(intent);
        return { ok: true, tab: tabView(tab), intent: intent };
      },
      // closeTab: closes the tab.
      closeTab: function (id) {
        var tab = findTab(id || activeId);
        if (!tab) return { ok: false, reason: "unknown-tab" };
        var at = tabs.indexOf(tab);
        var intents = leaves(tab.root).map(function (p) {
          return { type: "terminal-close", tabId: tab.id,
            paneId: p.id };
        });
        tabs.splice(at, 1);
        if (activeId === tab.id)
          activeId = tabs.length
            ? tabs[Math.min(at, tabs.length - 1)].id : null;
        searchState = null;
        intents.forEach(emit);
        return { ok: true, closed: tab.id,
          activeId: activeId, intents: intents };
      },
      // selectTab: selects the tab.
      selectTab: function (id) {
        var tab = findTab(id);
        if (!tab) return { ok: false, reason: "unknown-tab" };
        activeId = id;
        focusPane(tab, tab.focusPaneId);
        return { ok: true, tab: tabView(tab) };
      },
      // nextTab: returns the next tab.
      nextTab: function (delta) {
        if (!tabs.length) return null;
        var at = 0;
        for (var i = 0; i < tabs.length; i++)
          if (tabs[i].id === activeId) at = i;
        var step = delta == null ? 1 : (delta < 0 ? -1 : 1);
        at = ((at + step) % tabs.length + tabs.length) %
          tabs.length;
        return model.selectTab(tabs[at].id).tab;
      },
      // moveTab: moves the tab.
      moveTab: function (id, toIndex) {
        var tab = findTab(id);
        if (!tab) return { ok: false, reason: "unknown-tab" };
        tabs.splice(tabs.indexOf(tab), 1);
        var to = clamp(Math.floor(num(toIndex, tabs.length)),
          0, tabs.length);
        tabs.splice(to, 0, tab);
        return { ok: true,
          order: tabs.map(function (t) { return t.id; }) };
      },
      // renameTab: renames the tab.
      renameTab: function (id, title) {
        var tab = findTab(id);
        if (!tab) return { ok: false, reason: "unknown-tab" };
        var t = clean(title, 64);
        if (!t) return { ok: false, reason: "bad-title" };
        tab.title = t;
        return { ok: true, tab: tabView(tab) };
      },
      // Split a pane (default: active tab's focused).
      // dir "row" = side by side, "col" = stacked.
      split: function (paneId, dir, ratio, title, cwd) {
        var found = paneId ? findPane(paneId)
          : (findTab(activeId)
             ? findPane(findTab(activeId).focusPaneId)
             : null);
        if (!found) return { ok: false, reason: "unknown-pane" };
        if (dir !== "row" && dir !== "col")
          return { ok: false, reason: "bad-dir" };
        if (leaves(found.tab.root).length >= MAX_PANES)
          return { ok: false, reason: "pane-cap" };
        var fresh = newPane(title || found.pane.title,
          cwd == null ? found.pane.cwd : cwd);
        splitSeq++;
        var node = { kind: "split", id: "split-" + splitSeq,
          dir: dir,
          ratio: clamp(num(ratio, 0.5), 0.1, 0.9),
          a: found.pane, b: fresh };
        replaceNode(found.tab, found.pane.id, node);
        activeId = found.tab.id;
        focusPane(found.tab, fresh.id);
        var intent = { type: "terminal-spawn",
          tabId: found.tab.id, paneId: fresh.id,
          cwd: fresh.cwd };
        emit(intent);
        return { ok: true, splitId: node.id,
          paneId: fresh.id, intent: intent,
          tab: tabView(found.tab) };
      },
      // closePane: closes the pane.
      closePane: function (paneId) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        var tab = found.tab;
        var intent = { type: "terminal-close",
          tabId: tab.id, paneId: paneId };
        if (tab.root.id === paneId) {
          var r = model.closeTab(tab.id);
          return { ok: true, closedTab: r.closed,
            activeId: activeId, intents: r.intents };
        }
        var parent = parentSplit(tab, paneId);
        var sibling = parent.a.id === paneId
          ? parent.b : parent.a;
        replaceNode(tab, parent.id, sibling);
        if (tab.focusPaneId === paneId)
          focusPane(tab, leaves(sibling)[0].id);
        searchState = null;
        emit(intent);
        return { ok: true, closed: paneId,
          focusPaneId: tab.focusPaneId, intents: [intent],
          tab: tabView(tab) };
      },
      // resizeSplit: resizes the split.
      resizeSplit: function (splitId, ratio) {
        for (var i = 0; i < tabs.length; i++) {
          var node = findSplit(tabs[i], splitId);
          if (node) {
            node.ratio = clamp(num(ratio, node.ratio),
              0.1, 0.9);
            return { ok: true, splitId: splitId,
              ratio: node.ratio };
          }
        }
        return { ok: false, reason: "unknown-split" };
      },
      // focusPane: focuses the pane.
      focusPane: function (paneId) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        activeId = found.tab.id;
        focusPane(found.tab, paneId);
        return { ok: true, tabId: found.tab.id,
          paneId: paneId };
      },
      // layout: lays out.
      layout: function (tabId, w, h) {
        var tab = findTab(tabId || activeId);
        if (!tab) return null;
        lastSize = { w: Math.max(40, num(w, lastSize.w)),
          h: Math.max(40, num(h, lastSize.h)) };
        var panes = [], dividers = [];
        layoutNode(tab.root, 0, 0, lastSize.w, lastSize.h,
          panes, dividers);
        for (var i = 0; i < panes.length; i++)
          panes[i].focused =
            panes[i].paneId === tab.focusPaneId;
        return { tabId: tab.id, w: lastSize.w,
          h: lastSize.h, panes: panes, dividers: dividers };
      },
      // Nearest pane centre strictly in that direction.
      focusDirection: function (dir) {
        var tab = findTab(activeId);
        if (!tab) return { ok: false, reason: "no-tab" };
        var lay = model.layout(tab.id, lastSize.w, lastSize.h);
        var cur = null, i;
        for (i = 0; i < lay.panes.length; i++)
          if (lay.panes[i].focused) cur = lay.panes[i];
        if (!cur) return { ok: false, reason: "no-focus" };
        var cx = cur.x + cur.w / 2, cy = cur.y + cur.h / 2;
        var best = null, bestScore = Infinity;
        for (i = 0; i < lay.panes.length; i++) {
          var p = lay.panes[i];
          if (p.paneId === cur.paneId) continue;
          var dx = (p.x + p.w / 2) - cx;
          var dy = (p.y + p.h / 2) - cy;
          var primary, secondary;
          if (dir === "left") { primary = -dx; secondary = Math.abs(dy); }
          else if (dir === "right") { primary = dx; secondary = Math.abs(dy); }
          else if (dir === "up") { primary = -dy; secondary = Math.abs(dx); }
          else if (dir === "down") { primary = dy; secondary = Math.abs(dx); }
          else return { ok: false, reason: "bad-dir" };
          if (primary <= 0) continue;
          var score = primary + secondary * 2;
          if (score < bestScore) {
            bestScore = score;
            best = p;
          }
        }
        if (!best) return { ok: false, reason: "no-neighbour" };
        return model.focusPane(best.paneId);
      },
      // setPaneTitle: sets the pane title.
      setPaneTitle: function (paneId, title, cwd) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        if (title != null)
          found.pane.title = clean(title, 64) ||
            found.pane.title;
        if (cwd != null) found.pane.cwd = clean(cwd, 256);
        return { ok: true, paneId: paneId,
          title: found.pane.title, cwd: found.pane.cwd };
      },
      // noteActivity: returns the note activity.
      noteActivity: function (paneId, bell) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        var focused = found.tab.id === activeId &&
          found.tab.focusPaneId === paneId;
        if (!focused) found.pane.activity = true;
        if (bell && !focused) found.pane.bell = true;
        return { ok: true, activity: found.pane.activity,
          bell: found.pane.bell };
      },
      // noteExit: returns the note exit.
      noteExit: function (paneId, code) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        found.pane.exited = Math.floor(num(code, 0));
        found.pane.activity = true;
        return { ok: true, paneId: paneId,
          exited: found.pane.exited };
      },
      // feedLines: returns the feed lines.
      feedLines: function (paneId, lines) {
        var found = findPane(paneId);
        if (!found) return { ok: false, reason: "unknown-pane" };
        var src = Array.isArray(lines) ? lines
          : String(lines == null ? "" : lines).split("\n");
        for (var i = 0; i < src.length; i++)
          found.pane.lines.push(
            String(src[i]).slice(0, 2000));
        while (found.pane.lines.length > maxLines)
          found.pane.lines.shift();
        return { ok: true, lineCount: found.pane.lines.length };
      },
      // Plain-text search. opts: {caseSensitive,
      // wholeWord, allTabs}. Resets the match cursor.
      search: function (query, opts) {
        opts = opts || {};
        var q = String(query == null ? "" : query)
          .slice(0, 256);
        if (!q) {
          searchState = null;
          return { ok: true, query: q, matches: [],
            index: -1 };
        }
        var needle = opts.caseSensitive ? q : q.toLowerCase();
        var scope = opts.allTabs ? tabs
          : (findTab(activeId) ? [findTab(activeId)] : []);
        var matches = [];
        for (var t = 0; t < scope.length; t++) {
          var ls = leaves(scope[t].root);
          for (var p = 0; p < ls.length; p++) {
            for (var ln = 0; ln < ls[p].lines.length; ln++) {
              var line = ls[p].lines[ln];
              var hay = opts.caseSensitive
                ? line : line.toLowerCase();
              var at = 0;
              while (true) {
                var col = hay.indexOf(needle, at);
                if (col < 0) break;
                if (opts.wholeWord) {
                  var before = col > 0 ? hay.charAt(col - 1) : " ";
                  var after = hay.charAt(col + needle.length) || " ";
                  if (/\w/.test(before) || /\w/.test(after)) {
                    at = col + 1;
                    continue;
                  }
                }
                matches.push({ tabId: scope[t].id,
                  paneId: ls[p].id, line: ln, col: col,
                  length: q.length, text: line });
                at = col + Math.max(1, needle.length);
                if (matches.length >= 1000) break;
              }
              if (matches.length >= 1000) break;
            }
          }
        }
        searchState = { query: q, matches: matches,
          index: matches.length ? 0 : -1 };
        if (matches.length)
          model.focusPane(matches[0].paneId);
        return { ok: true, query: q, matches: matches,
          index: searchState.index,
          current: matches[0] || null };
      },
      // stepMatch: steps the match.
      stepMatch: function (delta) {
        if (!searchState || !searchState.matches.length)
          return { ok: false, reason: "no-matches" };
        var n = searchState.matches.length;
        var step = delta == null ? 1 : (delta < 0 ? -1 : 1);
        searchState.index =
          ((searchState.index + step) % n + n) % n;
        var cur = searchState.matches[searchState.index];
        model.focusPane(cur.paneId);
        return { ok: true, index: searchState.index,
          count: n, current: cur };
      },
      // clearSearch: clears the search.
      clearSearch: function () {
        searchState = null;
        return { ok: true };
      },
      // view: builds the read-only view of the current state.
      // UI: terminal tabs surface descriptor/view.
      view: function () {
        return { activeId: activeId,
          tabs: tabs.map(tabView),
          search: searchState ? {
            query: searchState.query,
            count: searchState.matches.length,
            index: searchState.index } : null };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        // pack: returns the pack.
        function pack(node) {
          if (node.kind === "pane")
            return { kind: "pane", title: node.title,
              cwd: node.cwd };
          return { kind: "split", dir: node.dir,
            ratio: node.ratio, a: pack(node.a),
            b: pack(node.b) };
        }
        var ai = -1;
        for (var i = 0; i < tabs.length; i++)
          if (tabs[i].id === activeId) ai = i;
        return { activeIndex: ai,
          tabs: tabs.map(function (t) {
            return { title: t.title, root: pack(t.root) };
          }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !Array.isArray(snap.tabs))
          return { ok: false, errors: ["not-an-object"] };
        tabs = []; activeId = null; searchState = null;
        var errors = [];
        // unpack: returns the unpack.
        function unpack(node, depth) {
          if (!node || depth > 8) return null;
          if (node.kind === "pane")
            return newPane(node.title, node.cwd);
          if (node.kind === "split" &&
              (node.dir === "row" || node.dir === "col")) {
            var a = unpack(node.a, depth + 1);
            var b = unpack(node.b, depth + 1);
            if (!a || !b) return a || b;
            splitSeq++;
            return { kind: "split",
              id: "split-" + splitSeq, dir: node.dir,
              ratio: clamp(num(node.ratio, 0.5), 0.1, 0.9),
              a: a, b: b };
          }
          return null;
        }
        for (var i = 0; i < snap.tabs.length &&
             tabs.length < MAX_TABS; i++) {
          var root = unpack(snap.tabs[i].root, 0);
          if (!root) { errors.push("bad-tab"); continue; }
          if (leaves(root).length > MAX_PANES) {
            errors.push("too-many-panes");
            continue;
          }
          tabSeq++;
          var tab = { id: "tab-" + tabSeq,
            title: clean(snap.tabs[i].title ||
              ("Terminal " + tabSeq), 64),
            root: root,
            focusPaneId: leaves(root)[0].id };
          tabs.push(tab);
        }
        var ai = clamp(Math.floor(num(snap.activeIndex, 0)),
          0, Math.max(0, tabs.length - 1));
        activeId = tabs.length ? tabs[ai].id : null;
        return { ok: errors.length === 0, errors: errors,
          view: model.view() };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      }
    };
    return model;
  }

  return { createTerminalTabs: createTerminalTabs };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TerminalTabsModel;
if (typeof globalThis !== "undefined")
  globalThis.TerminalTabsModel = TerminalTabsModel;
