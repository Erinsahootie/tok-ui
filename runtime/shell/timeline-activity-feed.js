// Timeline / activity feed model (tok-ui
// 0.99.50): pure JS, ES5, require()s nothing.
// Feeds as data: capped entries sorted newest
// first however they arrive, day grouping and
// relative times derived from the caller clock,
// unread/pin state, one reaction per actor and
// kind, kind/actor/query filtering and cursor
// paging. The host fetches and paints; this model
// only decides order and what is still unread.
// Filter and cursor never snapshot.
var TimelineActivityFeed = (function () {
  var MAX_FEEDS = 16, MAX_ENTRIES = 500;
  var MAX_PAGE = 100;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var KINDS = { comment: 1, status: 1, commit: 1,
    mention: 1, system: 1, milestone: 1,
    assignment: 1, review: 1 };
  var REACTIONS = { like: 1, heart: 1,
    celebrate: 1 };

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
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // dayLabel: labels the day.
  function dayLabel(atMs) {
    return new Date(Math.floor(atMs / 86400000) *
      86400000).toISOString().slice(0, 10);
  }
  // relativeText: returns the relative text.
  function relativeText(atMs, nowMs) {
    if (num(nowMs) === null) return "";
    var diff = nowMs - atMs;
    if (diff < 0) return "in the future";
    if (diff < 60000) return "just now";
    if (diff < 3600000)
      return Math.floor(diff / 60000) + "m ago";
    if (diff < 86400000)
      return Math.floor(diff / 3600000) + "h ago";
    return Math.floor(diff / 86400000) + "d ago";
  }

  // createTimelineActivityFeed: creates the timeline activity feed model
  // with validated state and intents.
  function createTimelineActivityFeed(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var feeds = [];
    var feedById = Object.create(null);
    var seq = 0;
    var stats = { added: 0, duplicates: 0,
      evicted: 0, reads: 0, reactions: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "timeline-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // entryOf: returns the entry of.
    function entryOf(feed, entryId) {
      var found = null;
      feed.entries.forEach(function (e) {
        if (e.id === entryId) found = e;
      });
      return found;
    }
    // sorted: returns the sorted.
    function sorted(feed) {
      return feed.entries.slice().sort(
        function (a, b) {
          return b.atMs - a.atMs || b.seq - a.seq;
        });
    }
    // cleanEntry: returns the clean entry.
    function cleanEntry(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var kind = raw.kind !== undefined ? raw.kind
        : base.kind || "comment";
      var actorId = raw.actorId !== undefined
        ? raw.actorId : base.actorId;
      var title = raw.title !== undefined
        ? cleanText(raw.title, 160) : base.title;
      var body = raw.body !== undefined
        ? cleanText(raw.body, 1000)
        : base.body || "";
      var atMs = raw.atMs !== undefined ? raw.atMs
        : base.atMs;
      if (!ID_RE.test(id || "") || !KINDS[kind] ||
          !ID_RE.test(actorId || "") || !title ||
          num(atMs) === null)
        return null;
      return { id: id, kind: kind, actorId: actorId,
        actorLabel: cleanText(
          raw.actorLabel !== undefined
            ? raw.actorLabel : base.actorLabel, 64) ||
          actorId,
        title: title, body: body, atMs: atMs,
        read: existing ? !!existing.read
          : !!raw.read,
        pinned: existing ? !!existing.pinned
          : !!raw.pinned,
        reactions: existing
          ? clone(existing.reactions)
          : isObj(raw.reactions)
            ? clone(raw.reactions) : {},
        edited: existing ? true : !!raw.edited,
        seq: existing ? existing.seq
          : num(raw.seq) === null ? ++seq : raw.seq };
    }
    // defineFeed: returns the define feed.
    function defineFeed(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-feed", raw.id, raw.nowMs);
      if (!feedById[raw.id] &&
          feeds.length >= MAX_FEEDS)
        return invalid("feeds-full", raw.id,
          raw.nowMs);
      var feed = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        entries: [], filter: null };
      var entries = Array.isArray(raw.entries)
        ? raw.entries : [];
      if (entries.length > MAX_ENTRIES)
        return invalid("bad-feed", raw.id, raw.nowMs);
      for (var i = 0; i < entries.length; i++) {
        var entry = cleanEntry(entries[i], null);
        if (!entry || entryOf(feed, entry.id))
          return invalid("bad-entry",
            isObj(entries[i]) ? entries[i].id : null,
            raw.nowMs);
        feed.entries.push(entry);
        if (entry.seq > seq) seq = entry.seq;
      }
      if (feedById[feed.id]) {
        for (var j = 0; j < feeds.length; j++)
          if (feeds[j].id === feed.id) feeds[j] = feed;
      } else feeds.push(feed);
      feedById[feed.id] = feed;
      return { ok: true, id: feed.id,
        entries: feed.entries.length, intents: [] };
    }
    // unreadCount: counts the unread.
    function unreadCount(feed) {
      return feed.entries.filter(function (e) {
        return !e.read;
      }).length;
    }
    // addEntry: adds the entry.
    function addEntry(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      if (!feed || hasSecret(raw, 0))
        return invalid("bad-feed", raw.feedId,
          raw.nowMs);
      if (entryOf(feed, raw.id)) {
        stats.duplicates++;
        return { ok: true, duplicate: true,
          feedId: feed.id, entryId: raw.id,
          intents: [] };
      }
      var entry = cleanEntry(raw, null);
      if (!entry)
        return invalid("bad-entry", raw.id,
          raw.nowMs);
      var evictedId = null;
      if (feed.entries.length >= MAX_ENTRIES) {
        var oldest = sorted(feed).reverse()
          .filter(function (e) {
            return !e.pinned;
          })[0];
        if (!oldest)
          return invalid("feed-full", raw.id,
            raw.nowMs);
        evictedId = oldest.id;
        feed.entries.splice(
          feed.entries.indexOf(oldest), 1);
        stats.evicted++;
      }
      feed.entries.push(entry);
      stats.added++;
      return { ok: true, feedId: feed.id,
        entryId: entry.id, evictedId: evictedId,
        unread: unreadCount(feed),
        intents: [{ type: "timeline-entry",
          feedId: feed.id, entryId: entry.id,
          action: "add", kind: entry.kind,
          actorId: entry.actorId,
          evictedId: evictedId,
          unread: unreadCount(feed),
          atMs: num(raw.nowMs) }] };
    }
    // updateEntry: updates the entry.
    function updateEntry(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      var entry = feed ? entryOf(feed, raw.entryId)
        : null;
      if (!feed || !entry || hasSecret(raw, 0))
        return invalid("bad-entry", raw.entryId,
          raw.nowMs);
      var patch = clone(raw);
      patch.id = entry.id;
      var next = cleanEntry(patch, entry);
      if (!next)
        return invalid("bad-entry", raw.entryId,
          raw.nowMs);
      feed.entries[feed.entries.indexOf(entry)] = next;
      return { ok: true, feedId: feed.id,
        entryId: next.id,
        intents: [{ type: "timeline-entry",
          feedId: feed.id, entryId: next.id,
          action: "edit", kind: next.kind,
          actorId: next.actorId, evictedId: null,
          unread: unreadCount(feed),
          atMs: num(raw.nowMs) }] };
    }
    // removeEntry: removes the entry.
    function removeEntry(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      var entry = feed ? entryOf(feed, raw.entryId)
        : null;
      if (!feed || !entry)
        return invalid("bad-entry", raw.entryId,
          raw.nowMs);
      feed.entries.splice(feed.entries.indexOf(entry),
        1);
      return { ok: true, feedId: feed.id,
        entryId: entry.id,
        intents: [{ type: "timeline-entry",
          feedId: feed.id, entryId: entry.id,
          action: "remove", kind: entry.kind,
          actorId: entry.actorId, evictedId: null,
          unread: unreadCount(feed),
          atMs: num(raw.nowMs) }] };
    }
    // entryView: returns the entry view.
    function entryView(entry, nowMs) {
      var reactions = {};
      Object.keys(entry.reactions).forEach(
        function (kind) {
          reactions[kind] =
            entry.reactions[kind].length;
        });
      return { id: entry.id, kind: entry.kind,
        actorId: entry.actorId,
        actorLabel: entry.actorLabel,
        title: entry.title, body: entry.body,
        atMs: entry.atMs, day: dayLabel(entry.atMs),
        relative: relativeText(entry.atMs, nowMs),
        read: entry.read, pinned: entry.pinned,
        edited: entry.edited, reactions: reactions };
    }
    // matches: reports whether an entry matches a query.
    function matches(feed, entry, filter) {
      var f = filter || feed.filter;
      if (!f) return true;
      if (f.kind && entry.kind !== f.kind)
        return false;
      if (f.actorId && entry.actorId !== f.actorId)
        return false;
      if (f.query && (entry.title + " " + entry.body)
          .toLowerCase().indexOf(f.query) < 0)
        return false;
      if (f.unreadOnly && entry.read) return false;
      return true;
    }
    // listEntries: returns the list entries.
    function listEntries(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      if (!feed) return { ok: false,
        error: "bad-feed", entries: [], groups: [] };
      var filter = raw.kind || raw.actorId ||
          raw.query || raw.unreadOnly ? {
            kind: KINDS[raw.kind] ? raw.kind : null,
            actorId: cleanText(raw.actorId, 64) ||
              null,
            query: cleanText(raw.query, 128)
              .toLowerCase() || null,
            unreadOnly: !!raw.unreadOnly }
        : feed.filter;
      var all = sorted(feed).filter(function (e) {
        return matches(feed, e, filter);
      });
      var start = 0;
      if (raw.beforeId) {
        var at = -1;
        all.forEach(function (e, i) {
          if (e.id === raw.beforeId) at = i;
        });
        if (at < 0) return { ok: false,
          error: "bad-cursor", entries: [],
          groups: [] };
        start = at + 1;
      }
      var limit = clamp(Math.floor(
        num(raw.limit) === null ? 20 : raw.limit),
        1, MAX_PAGE);
      var page = all.slice(start, start + limit);
      var groups = [];
      page.forEach(function (e) {
        var day = dayLabel(e.atMs);
        var group = groups[groups.length - 1];
        if (!group || group.day !== day) {
          group = { day: day, entryIds: [] };
          groups.push(group);
        }
        group.entryIds.push(e.id);
      });
      return { ok: true, feedId: feed.id,
        total: all.length,
        unread: unreadCount(feed),
        entries: page.map(function (e) {
          return entryView(e, raw.nowMs);
        }),
        groups: groups,
        nextCursor: start + limit < all.length
          ? page[page.length - 1].id : null };
    }
    // markRead: reads the mark.
    function markRead(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      if (!feed)
        return invalid("bad-feed", raw.feedId,
          raw.nowMs);
      var changed = 0;
      if (raw.all) {
        feed.entries.forEach(function (e) {
          if (!e.read) { e.read = true; changed++; }
        });
      } else {
        var entry = entryOf(feed, raw.entryId);
        if (!entry)
          return invalid("bad-entry", raw.entryId,
            raw.nowMs);
        var read = raw.read !== false;
        if (entry.read !== read) {
          entry.read = read;
          changed = 1;
        }
      }
      stats.reads += changed;
      return { ok: true, feedId: feed.id,
        changed: changed, unread: unreadCount(feed),
        intents: [{ type: "timeline-read",
          feedId: feed.id,
          entryId: raw.all ? null : raw.entryId,
          all: !!raw.all, changed: changed,
          unread: unreadCount(feed),
          atMs: num(raw.nowMs) }] };
    }
    // pinEntry: pins the entry.
    function pinEntry(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      var entry = feed ? entryOf(feed, raw.entryId)
        : null;
      if (!feed || !entry)
        return invalid("bad-entry", raw.entryId,
          raw.nowMs);
      entry.pinned = raw.pinned !== false;
      return { ok: true, feedId: feed.id,
        entryId: entry.id, pinned: entry.pinned,
        intents: [{ type: "timeline-pin",
          feedId: feed.id, entryId: entry.id,
          pinned: entry.pinned,
          atMs: num(raw.nowMs) }] };
    }
    // reactEntry: returns the react entry.
    function reactEntry(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      var entry = feed ? entryOf(feed, raw.entryId)
        : null;
      var kind = raw.kind || "like";
      if (!feed || !entry || !REACTIONS[kind] ||
          !ID_RE.test(raw.actorId || ""))
        return invalid("bad-reaction", raw.entryId,
          raw.nowMs);
      var actors = entry.reactions[kind] || [];
      var at = actors.indexOf(raw.actorId);
      var reacted = at < 0;
      if (reacted) actors.push(raw.actorId);
      else actors.splice(at, 1);
      if (actors.length) entry.reactions[kind] = actors;
      else delete entry.reactions[kind];
      stats.reactions++;
      return { ok: true, feedId: feed.id,
        entryId: entry.id, kind: kind,
        reacted: reacted, count: actors.length,
        intents: [{ type: "timeline-react",
          feedId: feed.id, entryId: entry.id,
          kind: kind, actorId: raw.actorId,
          reacted: reacted, count: actors.length,
          atMs: num(raw.nowMs) }] };
    }
    // setFilter: sets the active filter.
    function setFilter(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = feedById[raw.feedId];
      if (!feed)
        return invalid("bad-feed", raw.feedId,
          raw.nowMs);
      if (raw.kind && !KINDS[raw.kind])
        return invalid("bad-filter", raw.kind,
          raw.nowMs);
      feed.filter = raw.clear ? null : {
        kind: raw.kind || null,
        actorId: cleanText(raw.actorId, 64) || null,
        query: cleanText(raw.query, 128)
          .toLowerCase() || null,
        unreadOnly: !!raw.unreadOnly };
      var listed = listEntries({ feedId: feed.id,
        limit: 1, nowMs: raw.nowMs });
      return { ok: true, feedId: feed.id,
        filter: clone(feed.filter),
        total: listed.total,
        intents: [{ type: "timeline-filter",
          feedId: feed.id,
          kind: feed.filter ? feed.filter.kind : null,
          actorId: feed.filter
            ? feed.filter.actorId : null,
          query: feed.filter ? feed.filter.query
            : null,
          unreadOnly: feed.filter
            ? feed.filter.unreadOnly : false,
          total: listed.total,
          atMs: num(raw.nowMs) }] };
    }

    (Array.isArray(opts.feeds) ? opts.feeds : [])
      .forEach(defineFeed);

    // view: builds the read-only view of the current state.
    // UI: timeline activity feed surface descriptor/view.
    function view(nowMs) {
      return { feeds: feeds.map(function (feed) {
          var page = listEntries({ feedId: feed.id,
            limit: MAX_PAGE, nowMs: nowMs });
          return { id: feed.id, label: feed.label,
            total: feed.entries.length,
            unread: unreadCount(feed),
            pinnedIds: sorted(feed).filter(
              function (e) { return e.pinned; })
              .map(function (e) { return e.id; }),
            filter: clone(feed.filter),
            entries: page.entries,
            groups: page.groups };
        }), stats: clone(stats) };
    }
    return {
      defineFeed: defineFeed, addEntry: addEntry,
      updateEntry: updateEntry,
      removeEntry: removeEntry,
      listEntries: listEntries, markRead: markRead,
      pinEntry: pinEntry, reactEntry: reactEntry,
      setFilter: setFilter, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: timeline activity feed surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().feeds.forEach(function (f) {
          kids.push({ kind: "label",
            label: f.label + ": " + f.unread +
              " unread of " + f.total });
          f.entries.slice(0, 8).forEach(
            function (e) {
              kids.push({ kind: "button",
                id: "entry:" + f.id + ":" + e.id,
                label: e.actorLabel + " " + e.title,
                icon: "star", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No activity feeds" });
        return { kind: "panel",
          id: "timeline-activity-feed",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, seq: seq,
          feeds: feeds.map(function (f) {
            return { id: f.id, label: f.label,
              entries: clone(f.entries) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.feeds))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createTimelineActivityFeed();
        snap.feeds.slice(0, MAX_FEEDS)
          .forEach(function (f) {
            if (isObj(f)) fresh.defineFeed(f);
          });
        var fs = fresh.snapshot();
        feeds = [];
        feedById = Object.create(null);
        seq = fs.seq;
        fs.feeds.forEach(function (f) {
          defineFeed(f);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, feeds: feeds.length };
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
  return { createTimelineActivityFeed:
    createTimelineActivityFeed };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = TimelineActivityFeed;
if (typeof globalThis !== "undefined")
  globalThis.TimelineActivityFeed =
    TimelineActivityFeed;
