// Global shell undo history model
// (tok-ui 0.99.19): pure JS, ES5, require()s
// nothing. Individual models already undo their
// own edits (files-ops, theme editor, the editor
// models); the shell had no one history a global
// Ctrl+Z could walk, so undo meant whatever the
// focused app felt like. This is that history:
// owners record serializable undo/redo payload
// descriptors (plain data the host routes back to
// the owner -- never closures, so the history
// snapshots and survives a restart), and undo/redo
// hand the payload out in strict global order.
//
// Rules: recording truncates the redo branch and
// says how much it dropped; a group (transaction)
// undoes as one step, payloads in reverse order,
// and nested groups refuse rather than flatten
// silently; coalescing merges rapid same-key
// records (typing, slider drags) keeping the
// original undo payload; the cap evicts oldest
// first and counts evictions; undoing one owner
// out of order refuses and names the newer entries
// blocking it, because undoing under another app's
// later edit is how state corrupts. A checkpoint
// marks the saved point for dirty tracking; if
// eviction passes it, dirty stays honestly true.
// Secret-shaped keys anywhere in a payload refuse
// the record outright. The host executes payloads;
// this model claims no edit was applied.
// Listeners get plain {event:...} notices; no new
// intent vocabulary is minted here.
var UndoHistory = (function () {
  var MAX_ENTRIES = 200;
  var MAX_GROUP = 64;
  var COALESCE_MS = 1000;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // Deep-copy a payload if it is plain JSON-shaped
  // data; null when it carries functions, cycles,
  // secret-shaped keys, or runs past the caps.
  function cleanPayload(v, depth, seen) {
    if (v === null || typeof v === "boolean")
      return v;
    if (typeof v === "number")
      return isFinite(v) ? v : null;
    if (typeof v === "string")
      return v.slice(0, 4096);
    if (typeof v !== "object" || depth > 8)
      return undefined;
    if (seen.indexOf(v) >= 0) return undefined;
    seen.push(v);
    var out, i, keys;
    if (Array.isArray(v)) {
      if (v.length > 256) return undefined;
      out = [];
      for (i = 0; i < v.length; i++) {
        var item = cleanPayload(v[i], depth + 1, seen);
        if (item === undefined) return undefined;
        out.push(item);
      }
      return out;
    }
    keys = Object.keys(v);
    if (keys.length > 64) return undefined;
    out = {};
    for (i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return undefined;
      var val = cleanPayload(v[keys[i]], depth + 1,
        seen);
      if (val === undefined) return undefined;
      out[keys[i]] = val;
    }
    return out;
  }
  // payload: returns the payload.
  function payload(v) {
    if (!isObj(v)) return undefined;
    return cleanPayload(v, 0, []);
  }

  // createUndoHistory: creates the undo history model with validated
  // state and intents.
  function createUndoHistory(opts) {
    opts = isObj(opts) ? opts : {};
    var cap = opts.cap > 0
      ? Math.min(MAX_ENTRIES, Math.floor(opts.cap))
      : 100;
    var coalesceMs = opts.coalesceMs >= 0
      ? Math.floor(opts.coalesceMs) : COALESCE_MS;
    var entries = []; // {id, owner, label, undo,
                      //  redo, coalesceKey, atMs,
                      //  merges, group:[...]|null}
    var pointer = 0; // entries[0..pointer) applied
    var checkpoint = 0; // pointer value at save
    var checkpointLost = false;
    var evicted = 0;
    var seq = 0;
    var openGroup = null; // {label, owner, items:[]}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(event) {
      listeners.slice().forEach(function (fn) {
        try { fn(event); } catch (e) { /* host bug */ }
      });
    }
    // summarize: summarizes.
    function summarize(e) {
      return { id: e.id, owner: e.owner,
        label: e.label, atMs: e.atMs,
        merges: e.merges,
        groupSize: e.group ? e.group.length : 1 };
    }
    // evict: evicts.
    function evict() {
      while (entries.length > cap) {
        entries.shift();
        evicted++;
        if (pointer > 0) pointer--;
        if (checkpoint > 0) checkpoint--;
        else checkpointLost = true;
      }
    }
    // normalizeRecord: normalizes the record.
    function normalizeRecord(raw) {
      if (!isObj(raw)) return null;
      var owner = text(raw.owner, 64);
      var label = text(raw.label, 96);
      var undo = payload(raw.undo);
      var redo = payload(raw.redo);
      if (!owner || !label ||
          undo === undefined || redo === undefined)
        return null;
      return { owner: owner, label: label,
        undo: undo, redo: redo,
        coalesceKey: text(raw.coalesceKey, 64) || null,
        atMs: typeof raw.nowMs === "number" &&
          isFinite(raw.nowMs) ? raw.nowMs
          : typeof raw.atMs === "number" &&
            isFinite(raw.atMs) ? raw.atMs : 0 };
    }

    // record: records an entry or event.
    function record(raw) {
      var rec = normalizeRecord(raw);
      if (!rec)
        return { ok: false, error: "bad-record" };
      if (openGroup) {
        if (openGroup.items.length >= MAX_GROUP)
          return { ok: false, error: "group-full" };
        openGroup.items.push(rec);
        return { ok: true, grouped: true,
          groupSize: openGroup.items.length };
      }
      // Coalesce into the top applied entry when
      // the key, owner and clock all agree and no
      // redo branch is in the way.
      var top = pointer > 0 ? entries[pointer - 1]
        : null;
      if (rec.coalesceKey && top && !top.group &&
          pointer === entries.length &&
          top.owner === rec.owner &&
          top.coalesceKey === rec.coalesceKey &&
          rec.atMs - top.atMs <= coalesceMs &&
          rec.atMs >= top.atMs) {
        top.redo = rec.redo;
        top.label = rec.label;
        top.atMs = rec.atMs;
        top.merges++;
        emit({ event: "record-coalesced",
          id: top.id, merges: top.merges });
        return { ok: true, id: top.id,
          coalesced: true, merges: top.merges,
          droppedRedo: 0 };
      }
      var droppedRedo = entries.length - pointer;
      entries = entries.slice(0, pointer);
      var entry = { id: "undo-" + (++seq),
        owner: rec.owner, label: rec.label,
        undo: rec.undo, redo: rec.redo,
        coalesceKey: rec.coalesceKey,
        atMs: rec.atMs, merges: 0, group: null };
      entries.push(entry);
      pointer = entries.length;
      evict();
      emit({ event: "record", id: entry.id,
        owner: entry.owner, label: entry.label });
      return { ok: true, id: entry.id,
        coalesced: false, droppedRedo: droppedRedo };
    }

    // beginGroup: begins the group.
    function beginGroup(raw) {
      raw = isObj(raw) ? raw : {};
      if (openGroup)
        return { ok: false, error: "group-already-open",
          label: openGroup.label };
      var label = text(raw.label, 96);
      if (!label)
        return { ok: false, error: "bad-label" };
      openGroup = { label: label,
        owner: text(raw.owner, 64) || "shell",
        items: [] };
      return { ok: true, label: label };
    }
    // endGroup: ends the group.
    function endGroup(raw) {
      raw = isObj(raw) ? raw : {};
      if (!openGroup)
        return { ok: false, error: "no-open-group" };
      var group = openGroup;
      openGroup = null;
      if (!group.items.length)
        return { ok: true, id: null, groupSize: 0,
          droppedRedo: 0 };
      var droppedRedo = entries.length - pointer;
      entries = entries.slice(0, pointer);
      var entry = { id: "undo-" + (++seq),
        owner: group.owner, label: group.label,
        undo: null, redo: null, coalesceKey: null,
        atMs: typeof raw.nowMs === "number"
          ? raw.nowMs
          : group.items[group.items.length - 1].atMs,
        merges: 0, group: group.items };
      entries.push(entry);
      pointer = entries.length;
      evict();
      emit({ event: "record-group", id: entry.id,
        label: entry.label,
        groupSize: group.items.length });
      return { ok: true, id: entry.id,
        groupSize: group.items.length,
        droppedRedo: droppedRedo };
    }
    // cancelGroup: cancels the group.
    function cancelGroup() {
      if (!openGroup)
        return { ok: false, error: "no-open-group" };
      var size = openGroup.items.length;
      openGroup = null;
      return { ok: true, discarded: size };
    }

    // step: steps.
    function step(direction) {
      if (openGroup)
        return { ok: false, error: "group-open" };
      if (direction < 0 && pointer <= 0)
        return { ok: false, error: "nothing-to-undo" };
      if (direction > 0 && pointer >= entries.length)
        return { ok: false, error: "nothing-to-redo" };
      var entry = direction < 0
        ? entries[pointer - 1] : entries[pointer];
      pointer += direction;
      var steps;
      if (entry.group) {
        var items = direction < 0
          ? entry.group.slice().reverse()
          : entry.group;
        steps = items.map(function (item) {
          return { owner: item.owner,
            label: item.label,
            payload: direction < 0 ? item.undo
              : item.redo };
        });
      } else {
        steps = [{ owner: entry.owner,
          label: entry.label,
          payload: direction < 0 ? entry.undo
            : entry.redo }];
      }
      emit({ event: direction < 0 ? "undo" : "redo",
        id: entry.id, label: entry.label });
      return { ok: true,
        direction: direction < 0 ? "undo" : "redo",
        id: entry.id, owner: entry.owner,
        label: entry.label, steps: steps,
        canUndo: pointer > 0,
        canRedo: pointer < entries.length };
    }
    // Undo only when the newest applied entry is
    // this owner's; otherwise name the blockers.
    function undoFor(owner) {
      owner = text(owner, 64);
      if (!owner || pointer <= 0)
        return { ok: false, error: "nothing-to-undo" };
      if (entries[pointer - 1].owner === owner)
        return step(-1);
      var blockers = [];
      for (var i = pointer - 1; i >= 0; i--) {
        if (entries[i].owner === owner) break;
        blockers.push(summarize(entries[i]));
      }
      if (blockers.length === pointer)
        return { ok: false,
          error: "owner-has-no-undo", owner: owner };
      return { ok: false, error: "blocked-by-newer",
        owner: owner, blockers: blockers };
    }

    // descriptor: builds the interface descriptor for the current state.
    // UI: undo history surface descriptor/view.
    function descriptor() {
      var undoEntry = pointer > 0
        ? entries[pointer - 1] : null;
      var redoEntry = pointer < entries.length
        ? entries[pointer] : null;
      return { kind: "panel", id: "undohistory",
        children: [{ kind: "col", children: [
          { kind: "label",
            label: entries.length
              ? pointer + " of " + entries.length +
                " changes applied"
              : "No changes yet",
            dim: !entries.length },
          { kind: "row", children: [
            { kind: "button", id: "undo:undo",
              label: undoEntry
                ? "Undo " + undoEntry.label : "Undo",
              ghost: true, disabled: !undoEntry },
            { kind: "button", id: "undo:redo",
              label: redoEntry
                ? "Redo " + redoEntry.label : "Redo",
              ghost: true, disabled: !redoEntry } ] }
          ] } ] };
    }

    return {
      record: record,
      beginGroup: beginGroup,
      endGroup: endGroup,
      cancelGroup: cancelGroup,
      // undo: undoes the last change.
      undo: function () { return step(-1); },
      // redo: redoes the last undone change.
      redo: function () { return step(1); },
      undoFor: undoFor,
      // canUndo: reports whether undo is available.
      canUndo: function () {
        return !openGroup && pointer > 0;
      },
      // canRedo: reports whether redo is available.
      canRedo: function () {
        return !openGroup && pointer < entries.length;
      },
      // peekUndo: undoes the peek.
      peekUndo: function () {
        return pointer > 0
          ? summarize(entries[pointer - 1]) : null;
      },
      // peekRedo: redoes the peek.
      peekRedo: function () {
        return pointer < entries.length
          ? summarize(entries[pointer]) : null;
      },
      // list: builds a descriptor list node.
      list: function (owner) {
        return entries.map(function (e, i) {
          var s = summarize(e);
          s.applied = i < pointer;
          return s;
        }).filter(function (s) {
          return !owner || s.owner === owner;
        });
      },
      // markCheckpoint: returns the mark checkpoint.
      markCheckpoint: function () {
        checkpoint = pointer;
        checkpointLost = false;
        return { ok: true, checkpoint: checkpoint };
      },
      // isDirty: reports whether the dirty condition holds.
      isDirty: function () {
        return checkpointLost || pointer !== checkpoint;
      },
      // clear: clears.
      clear: function (owner) {
        if (openGroup)
          return { ok: false, error: "group-open" };
        if (!owner) {
          var n = entries.length;
          entries = [];
          pointer = 0;
          checkpoint = 0;
          checkpointLost = false;
          emit({ event: "clear", removed: n });
          return { ok: true, removed: n };
        }
        // Clearing one owner out of the middle would
        // break global order; only its redo branch
        // or a fully-applied tail can go. Refuse
        // honestly otherwise.
        var mine = entries.filter(function (e) {
          return e.owner === owner;
        });
        if (!mine.length)
          return { ok: true, removed: 0 };
        return { ok: false,
          error: "owner-clear-would-break-order",
          owner: owner, entries: mine.length };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { entries: entries.length,
          pointer: pointer, cap: cap,
          evicted: evicted,
          checkpointLost: checkpointLost,
          groupOpen: !!openGroup };
      },
      descriptor: descriptor,
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, cap: cap,
          pointer: pointer, checkpoint: checkpoint,
          checkpointLost: checkpointLost,
          evicted: evicted, seq: seq,
          entries: entries.map(function (e) {
            return { id: e.id, owner: e.owner,
              label: e.label, undo: e.undo,
              redo: e.redo,
              coalesceKey: e.coalesceKey,
              atMs: e.atMs, merges: e.merges,
              group: e.group };
          }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap))
          return { ok: false, error: "bad-snapshot" };
        var next = [], dropped = 0;
        (Array.isArray(snap.entries)
          ? snap.entries : []).slice(-cap)
          .forEach(function (raw) {
            if (!isObj(raw) ||
                !text(raw.owner, 64) ||
                !text(raw.label, 96)) {
              dropped++;
              return;
            }
            var entry = { id: text(raw.id, 64) ||
                "undo-r" + next.length,
              owner: text(raw.owner, 64),
              label: text(raw.label, 96),
              undo: null, redo: null,
              coalesceKey: text(raw.coalesceKey, 64) ||
                null,
              atMs: typeof raw.atMs === "number"
                ? raw.atMs : 0,
              merges: raw.merges > 0
                ? Math.floor(raw.merges) : 0,
              group: null };
            if (Array.isArray(raw.group) &&
                raw.group.length) {
              var items = raw.group
                .slice(0, MAX_GROUP)
                .map(normalizeRecord)
                .filter(function (r) { return !!r; });
              if (items.length !==
                  Math.min(raw.group.length,
                    MAX_GROUP)) {
                dropped++;
                return;
              }
              entry.group = items;
            } else {
              entry.undo = payload(raw.undo);
              entry.redo = payload(raw.redo);
              if (entry.undo === undefined ||
                  entry.redo === undefined) {
                dropped++;
                return;
              }
            }
            next.push(entry);
          });
        entries = next;
        pointer = Math.max(0, Math.min(entries.length,
          Math.floor(snap.pointer) || 0));
        checkpoint = Math.max(0,
          Math.min(entries.length,
            Math.floor(snap.checkpoint) || 0));
        checkpointLost = !!snap.checkpointLost;
        evicted = snap.evicted > 0
          ? Math.floor(snap.evicted) : 0;
        seq = Math.max(seq,
          Math.floor(snap.seq) || 0);
        openGroup = null; // never restores open
        return { ok: true, dropped: dropped,
          entries: entries.length,
          pointer: pointer };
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

  return { createUndoHistory: createUndoHistory,
    MAX_ENTRIES: MAX_ENTRIES,
    COALESCE_MS: COALESCE_MS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = UndoHistory;
if (typeof globalThis !== "undefined")
  globalThis.UndoHistory = UndoHistory;
