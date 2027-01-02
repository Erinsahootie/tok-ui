// Clipboard history model (rustos UI R7): pure JS, ES5.
// History only -- this does NOT read or write any OS
// clipboard. The host feeds copied text in with add()
// and performs the paste when select() returns its
// intent; persistence is the host's, via snapshot() /
// restore(). Deterministic: callers pass nowMs.
//
// Rules:
//   - Exact-text dedupe: re-copying moves the entry to
//     the front, bumps count, keeps its pin.
//   - Pinned entries list first (then recency) and are
//     never evicted or cleared unless asked. Cap
//     eviction drops the oldest unpinned; if everything
//     is pinned and the cap is hit, new text is refused
//     with a reason instead of evicting a pin.
//   - Empty/whitespace-only text is refused. Oversize
//     text truncates at maxChars with truncated:true
//     (honest, never silent). NULs are stripped.
//   - sensitive:true (password fields etc.) is refused
//     and never stored -- the host marks it, the model
//     enforces it.
//   - search(query) is case-insensitive substring over
//     the stored text, same pinned-first order.
var ClipboardModel = (function () {
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  // createClipboardHistory: creates the clipboard history model with
  // validated state and intents.
  function createClipboardHistory(opts) {
    opts = opts || {};
    var maxItems = clamp(Math.floor(num(opts.maxItems,
      50)) || 50, 1, 500);
    var maxChars = clamp(Math.floor(num(opts.maxChars,
      10000)) || 10000, 16, 1000000);
    var items = [];   // recency order, newest first
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, id) {
      var ev = { type: type, id: id || null };
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // find: finds an entry by id.
    function find(id) {
      for (var i = 0; i < items.length; i++)
        if (items[i].id === id) return i;
      return -1;
    }
    // pub: publishes a state-change notification.
    function pub(it) {
      return { id: it.id, text: it.text, app: it.app,
        pinned: it.pinned, count: it.count,
        createdAt: it.createdAt, lastUsedAt: it.lastUsedAt,
        truncated: it.truncated,
        preview: it.text.replace(/\s+/g, " ")
          .slice(0, 80) };
    }
    // ordered: returns the ordered.
    function ordered() {
      var pinned = [], rest = [];
      for (var i = 0; i < items.length; i++)
        (items[i].pinned ? pinned : rest).push(items[i]);
      return pinned.concat(rest);
    }

    var model = {
      // add: adds.
      add: function (text, addOpts) {
        addOpts = addOpts || {};
        if (addOpts.sensitive)
          return { ok: false, reason: "sensitive" };
        if (typeof text !== "string")
          return { ok: false, reason: "not-text" };
        text = text.replace(/\x00/g, "");
        if (!text.trim())
          return { ok: false, reason: "empty" };
        var truncated = text.length > maxChars;
        if (truncated) text = text.slice(0, maxChars);
        var now = num(addOpts.nowMs, 0);
        for (var i = 0; i < items.length; i++) {
          if (items[i].text === text) {
            var hit = items.splice(i, 1)[0];
            hit.count++;
            hit.lastUsedAt = now;
            if (addOpts.app) hit.app =
              String(addOpts.app).slice(0, 64);
            items.unshift(hit);
            emit("clipboard-dedupe", hit.id);
            return { ok: true, id: hit.id, deduped: true,
              count: hit.count, truncated: truncated };
          }
        }
        if (items.length >= maxItems) {
          var evict = -1;
          for (var j = items.length - 1; j >= 0; j--) {
            if (!items[j].pinned) { evict = j; break; }
          }
          if (evict < 0)
            return { ok: false, reason: "all-pinned" };
          emit("clipboard-evict", items[evict].id);
          items.splice(evict, 1);
        }
        var item = { id: "c" + (++seq), text: text,
          app: addOpts.app
            ? String(addOpts.app).slice(0, 64) : "",
          pinned: !!addOpts.pinned, count: 1,
          createdAt: now, lastUsedAt: now,
          truncated: truncated };
        items.unshift(item);
        emit("clipboard-add", item.id);
        return { ok: true, id: item.id, deduped: false,
          count: 1, truncated: truncated };
      },
      // list: builds a descriptor list node.
      list: function () {
        return ordered().map(pub);
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = typeof query === "string"
          ? query.toLowerCase() : "";
        var out = [];
        var all = ordered();
        for (var i = 0; i < all.length; i++) {
          if (!q ||
              all[i].text.toLowerCase().indexOf(q) >= 0)
            out.push(pub(all[i]));
        }
        return out;
      },
      // pin: pins.
      pin: function (id, pinned) {
        var at = find(id);
        if (at < 0) return false;
        items[at].pinned = pinned === undefined
          ? true : !!pinned;
        return true;
      },
      // remove: removes.
      remove: function (id) {
        var at = find(id);
        if (at < 0) return false;
        items.splice(at, 1);
        emit("clipboard-remove", id);
        return true;
      },
      // Default keeps pinned; {keepPinned:false} clears all.
      clear: function (clearOpts) {
        var keep = !clearOpts ||
          clearOpts.keepPinned !== false;
        var before = items.length;
        items = keep
          ? items.filter(function (it) { return it.pinned; })
          : [];
        return before - items.length;
      },
      // Paste intent for the host; using an entry makes
      // it most-recent. No OS clipboard is touched here.
      select: function (id, nowMs) {
        var at = find(id);
        if (at < 0) return null;
        var item = items.splice(at, 1)[0];
        item.count++;
        item.lastUsedAt = num(nowMs, item.lastUsedAt);
        items.unshift(item);
        emit("clipboard-select", id);
        return { type: "clipboard-paste", id: id,
          text: item.text };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          items: items.map(pub) };
      },
      // Host persistence seam: validate + load a snapshot.
      restore: function (snap) {
        if (!snap || !Array.isArray(snap.items))
          return { ok: false, reason: "bad-snapshot" };
        var loaded = [], seen = {};
        for (var i = 0; i < snap.items.length &&
             loaded.length < maxItems; i++) {
          var raw = snap.items[i] || {};
          if (typeof raw.text !== "string" ||
              !raw.text.trim() || seen[raw.text]) continue;
          seen[raw.text] = true;
          var text = raw.text.replace(/\x00/g, "")
            .slice(0, maxChars);
          loaded.push({
            id: typeof raw.id === "string" && raw.id
              ? raw.id.slice(0, 64) : "c" + (++seq),
            text: text,
            app: typeof raw.app === "string"
              ? raw.app.slice(0, 64) : "",
            pinned: !!raw.pinned,
            count: Math.max(1,
              Math.floor(num(raw.count, 1)) || 1),
            createdAt: num(raw.createdAt, 0),
            lastUsedAt: num(raw.lastUsedAt, 0),
            truncated: !!raw.truncated ||
              raw.text.length > maxChars
          });
        }
        items = loaded;
        if (num(snap.seq, 0) > seq) seq = num(snap.seq, 0);
        return { ok: true, loaded: loaded.length };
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

  return { createClipboardHistory: createClipboardHistory };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ClipboardModel;
if (typeof globalThis !== "undefined")
  globalThis.ClipboardModel = ClipboardModel;
