// Keyboard window switching / Alt-Tab model (rustos UI
// R6): pure JS, ES5. The host owns keys and focus; this
// owns MRU order and the cycle session, deterministically
// (no clock, no DOM), so node tests and tok-js agree.
//
// Contract:
//   - Host reports real focus with noteFocus(id, meta)
//     (or syncs the whole set with setWindows(list)).
//     MRU order is most-recently-focused first. Closed
//     windows (open:false) are dropped; minimized windows
//     stay (Alt-Tab restores them -- commit intent says
//     restore:true when the pick was minimized).
//   - begin(dir) snapshots the MRU list and selects the
//     previous window (dir +1) or the last (dir -1), the
//     classic Alt-Tab first step. cycle(dir) wraps.
//     Windows closing mid-cycle are removed from the
//     snapshot and selection clamps; new windows do not
//     join a running cycle.
//   - commit() ends the cycle, moves the pick to MRU
//     front, returns {type:"focus-window", id, restore}.
//     cancel() ends it, MRU untouched, returns
//     {type:"switch-cancel", id: originalId}.
//   - handleKey(name) is the host key seam:
//     "alt-tab" / "alt-shift-tab" begin-or-cycle,
//     "alt-release" commits, "escape" cancels. Anything
//     else returns null (not ours).
// Caps: 32 windows remembered; ids/titles validated and
// truncated, never throws.
var WindowSwitcherModel = (function () {
  var MAX_WINDOWS = 32;
  // cleanId: returns the clean id.
  function cleanId(v) {
    if (typeof v !== "string") return null;
    var s = v.replace(/[\x00-\x1f\x7f]/g, "").trim();
    return s && s.length <= 64 ? s : null;
  }
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\x00-\x1f\x7f]/g, "")
      .slice(0, cap);
  }

  // createWindowSwitcher: creates the window switcher model with
  // validated state and intents.
  function createWindowSwitcher(opts) {
    opts = opts || {};
    var maxWindows = Math.max(1, Math.min(MAX_WINDOWS,
      Math.floor(Number(opts.maxWindows)) || MAX_WINDOWS));
    var wins = {};    // id -> {id,title,app,minimized}
    var mru = [];     // ids, most recent first
    var cycle = null; // {items:[ids], index, originalId}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, id) {
      var ev = { type: type, id: id || null };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // meta: returns the meta.
    function meta(id, m) {
      m = m || {};
      var prev = wins[id] || {};
      wins[id] = {
        id: id,
        title: cleanText(m.title, 80) || prev.title || id,
        app: cleanText(m.app, 64) || prev.app || "",
        minimized: m.minimized !== undefined
          ? !!m.minimized : !!prev.minimized
      };
    }
    // drop: handles dropping.
    function drop(id) {
      delete wins[id];
      var at = mru.indexOf(id);
      if (at >= 0) mru.splice(at, 1);
      if (cycle) {
        var ci = cycle.items.indexOf(id);
        if (ci >= 0) {
          cycle.items.splice(ci, 1);
          if (cycle.index >= cycle.items.length)
            cycle.index = cycle.items.length - 1;
          if (cycle.items.length === 0) cycle = null;
        }
      }
    }
    // trim: trims.
    function trim() {
      while (mru.length > maxWindows)
        drop(mru[mru.length - 1]);
    }
    // pub: publishes a state-change notification.
    function pub(id, selected) {
      var w = wins[id];
      return { id: id, title: w ? w.title : id,
        app: w ? w.app : "",
        minimized: w ? w.minimized : false,
        selected: !!selected };
    }

    var model = {
      // Real focus happened (host truth): MRU front.
      noteFocus: function (id, m) {
        id = cleanId(id);
        if (!id) return false;
        if (m && m.open === false) { drop(id); return false; }
        meta(id, m);
        var at = mru.indexOf(id);
        if (at >= 0) mru.splice(at, 1);
        mru.unshift(id);
        trim();
        return true;
      },
      // Sync the known set (e.g. from shell.state()):
      // known windows keep MRU order, new ones append in
      // list order, missing/closed ones drop. The first
      // focused entry, if any, is noted as focused.
      setWindows: function (list) {
        if (!Array.isArray(list))
          return false;
        var seen = {}, focusedId = null;
        for (var i = 0; i < list.length; i++) {
          var item = list[i] || {};
          var id = cleanId(item.id || item.name);
          if (!id || item.open === false) continue;
          seen[id] = true;
          meta(id, item);
          if (mru.indexOf(id) < 0) mru.push(id);
          if (item.focused) focusedId = id;
        }
        for (var j = mru.length - 1; j >= 0; j--)
          if (!seen[mru[j]]) drop(mru[j]);
        trim();
        if (focusedId && wins[focusedId])
          model.noteFocus(focusedId);
        return true;
      },
      // remove: removes.
      remove: function (id) {
        id = cleanId(id);
        if (!id || !wins[id]) return false;
        drop(id);
        return true;
      },
      // setMinimized: sets the minimized.
      setMinimized: function (id, minimized) {
        id = cleanId(id);
        if (!id || !wins[id]) return false;
        wins[id].minimized = !!minimized;
        return true;
      },
      // mru: returns the mru.
      mru: function () { return mru.slice(); },
      // currentId: returns the current id.
      currentId: function () {
        return mru.length ? mru[0] : null;
      },

      // begin: begins.
      begin: function (dir) {
        if (cycle) return model.cycle(dir);
        if (mru.length === 0) return null;
        var items = mru.slice();
        var index = items.length === 1 ? 0
          : (dir && dir < 0 ? items.length - 1 : 1);
        cycle = { items: items, index: index,
          originalId: items[0] };
        emit("switch-begin", items[index]);
        return model.view();
      },
      // cycle: returns the cycle.
      cycle: function (dir) {
        if (!cycle) return model.begin(dir);
        var n = cycle.items.length;
        if (n > 0)
          cycle.index = ((cycle.index + (dir < 0 ? -1 : 1))
            % n + n) % n;
        emit("switch-cycle",
          cycle.items[cycle.index] || null);
        return model.view();
      },
      // selectedId: returns the selected id.
      selectedId: function () {
        return cycle && cycle.items.length
          ? cycle.items[cycle.index] : null;
      },
      // commit: commits.
      commit: function () {
        if (!cycle) return null;
        var id = model.selectedId();
        cycle = null;
        if (!id || !wins[id]) return null;
        var restore = !!wins[id].minimized;
        model.noteFocus(id);
        wins[id].minimized = false;
        emit("switch-commit", id);
        return { type: "focus-window", id: id,
          restore: restore };
      },
      // cancel: cancels.
      cancel: function () {
        if (!cycle) return null;
        var originalId = cycle.originalId;
        cycle = null;
        emit("switch-cancel", originalId);
        return { type: "switch-cancel", id: originalId };
      },
      // active: returns the active entry.
      active: function () { return !!cycle; },
      // view: builds the read-only view of the current state.
      // UI: window switcher surface descriptor/view.
      view: function () {
        var items = cycle ? cycle.items : mru;
        var out = [];
        for (var i = 0; i < items.length; i++)
          out.push(pub(items[i],
            cycle ? i === cycle.index : i === 0));
        return {
          active: !!cycle,
          selectedId: cycle ? model.selectedId()
            : model.currentId(),
          originalId: cycle ? cycle.originalId
            : model.currentId(),
          index: cycle ? cycle.index : 0,
          items: out
        };
      },
      // handleKey: handles the key.
      // UI: window switcher element events.
      handleKey: function (name) {
        if (name === "alt-tab")
          return cycle ? model.cycle(1) : model.begin(1);
        if (name === "alt-shift-tab")
          return cycle ? model.cycle(-1) : model.begin(-1);
        if (name === "alt-release")
          return cycle ? model.commit() : null;
        if (name === "escape")
          return cycle ? model.cancel() : null;
        return null;
      },
      // Snapshot/restore (0.99.5): MRU order + window
      // metadata. A running Alt-Tab cycle never
      // restores -- it is a held-key session, not state.
      snapshot: function () {
        var list = [];
        for (var i = 0; i < mru.length; i++) {
          var w = wins[mru[i]];
          if (w) list.push({ id: w.id, title: w.title,
            app: w.app, minimized: w.minimized });
        }
        return { maxWindows: maxWindows,
          mru: mru.slice(), windows: list };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap) ||
            !Array.isArray(snap.windows))
          return { ok: false, reason: "bad-snapshot" };
        if (snap.maxWindows !== undefined)
          maxWindows = Math.max(1, Math.min(
            MAX_WINDOWS,
            Math.floor(Number(snap.maxWindows)) ||
              maxWindows));
        wins = {};
        mru = [];
        cycle = null;
        var order = Array.isArray(snap.mru)
          ? snap.mru : null;
        var byId = {};
        for (var i = 0; i < snap.windows.length; i++) {
          var item = snap.windows[i] || {};
          var id = cleanId(item.id);
          if (id && !byId[id]) byId[id] = item;
        }
        var ids = order || snap.windows.map(
          function (w) { return w && w.id; });
        for (var j = 0; j < ids.length; j++) {
          var wid = cleanId(ids[j]);
          if (!wid || !byId[wid] ||
              mru.indexOf(wid) >= 0) continue;
          meta(wid, byId[wid]);
          mru.push(wid);
          if (mru.length >= maxWindows) break;
        }
        return { ok: true, snapshot: model.snapshot(),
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

  return { createWindowSwitcher: createWindowSwitcher,
    MAX_WINDOWS: MAX_WINDOWS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WindowSwitcherModel;
if (typeof globalThis !== "undefined")
  globalThis.WindowSwitcherModel = WindowSwitcherModel;
