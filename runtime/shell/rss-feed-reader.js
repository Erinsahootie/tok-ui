// RSS / feed reader model (tok-ui 0.99.77): pure
// JS, ES5, require()s nothing. Host seam only: no
// network, no XML parser, no HTML renderer. The
// host fetches and parses RSS/Atom/JSON feeds and
// hands over entries; this model owns
// subscriptions (folders, tags, refresh cadence,
// conditional-request validators), the refresh
// plan (due feeds on the caller clock, named as a
// plan), ingest validation and dedupe (guid, then
// canonical link, then title+date), unread/star/
// archive state, retention pruning that never
// drops starred or unread entries silently,
// deterministic search/filter/sort, and OPML /
// JSON export plus capped OPML import. Feed URLs
// carrying credentials or secret query parameters
// are refused (authenticated feeds name a vault
// ref); private feeds export and snapshot as
// metadata only, restored feeds name needsUrl.
var RssFeedReader = (function () {
  var MAX_FEEDS = 256, MAX_PER_FEED = 500;
  var MAX_ENTRIES = 8192, MAX_TAGS = 16;
  var MAX_OPML = 1048576;
  var SECRET_KEYS = ["password", "passwd", "token",
    "api_key", "apikey", "key", "secret", "auth",
    "authorization", "cookie", "session", "sig",
    "signature", "access_token"];
  var TRACKING = ["utm_source", "utm_medium",
    "utm_campaign", "utm_term", "utm_content",
    "fbclid", "gclid", "mc_cid", "mc_eid"];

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
  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, cap) {
    if (typeof v !== "string") return "";
    return v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,
      " ").slice(0, cap);
  }
  // oneLine: collapses text to a single trimmed line.
  function oneLine(v, cap) {
    return cleanText(v, cap).replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(raw) {
    var keys = ["password", "passwd", "token",
      "apiKey", "api_key", "secret", "authorization",
      "cookie", "session"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // Canonical form for dedupe: lowercase scheme and
  // host, drop default port, fragment and tracking
  // parameters, sort the rest. Returns null for
  // non-http(s), credentialed or secret-bearing
  // URLs, with the reason in `why`.
  function canonUrl(raw, why) {
    var url = oneLine(raw, 2048);
    var m = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i
      .exec(url);
    if (!m) { why.code = "bad-url"; return null; }
    if (m[2].indexOf("@") >= 0) {
      why.code = "url-credentials-refused";
      return null;
    }
    var scheme = m[1].toLowerCase();
    var host = m[2].toLowerCase()
      .replace(/:(80|443)$/, function (p, port) {
        return (scheme === "http" && port === "80") ||
          (scheme === "https" && port === "443")
          ? "" : p;
      });
    if (!/^[a-z0-9.-]+(:[0-9]{1,5})?$/.test(host)) {
      why.code = "bad-url"; return null;
    }
    var path = m[3] || "/";
    if (path.length > 1)
      path = path.replace(/\/+$/, "");
    var pairs = [];
    if (m[4]) {
      var parts = m[4].slice(1).split("&");
      for (var i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        var eq = parts[i].indexOf("=");
        var k = (eq >= 0 ? parts[i].slice(0, eq)
          : parts[i]).toLowerCase();
        if (SECRET_KEYS.indexOf(k) >= 0) {
          why.code = "url-secret-refused";
          return null;
        }
        if (TRACKING.indexOf(k) < 0)
          pairs.push(parts[i]);
      }
      pairs.sort();
    }
    return scheme + "://" + host + path +
      (pairs.length ? "?" + pairs.join("&") : "");
  }
  // stripHtml: returns the strip html.
  function stripHtml(v, cap) {
    var text = cleanText(v, cap * 2)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">").replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/[ \t]+/g, " ")
      .replace(/ +\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n");
    return text.replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [], seen = Object.create(null);
    raw.forEach(function (t) {
      var tag = oneLine(t, 48).toLowerCase();
      if (tag && !seen[tag] && out.length < MAX_TAGS) {
        seen[tag] = true; out.push(tag);
      }
    });
    return out.sort();
  }
  // xmlEscape: escapes the xml.
  function xmlEscape(v) {
    return String(v).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // createRssFeedReader: creates the rss feed reader model with
  // validated state and intents.
  function createRssFeedReader(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      refreshMinutes: clamp(Math.floor(
        num(opts.refreshMinutes) || 60), 5, 10080),
      retentionPerFeed: clamp(Math.floor(
        num(opts.retentionPerFeed) || 200),
        10, MAX_PER_FEED),
      unreadOnlyDefault: !!opts.unreadOnlyDefault };
    var feeds = [], entries = [], seq = 0;
    var stats = { subscribed: 0, refreshes: 0,
      ingested: 0, readOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "feed-invalid", code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findFeed: finds the feed.
    function findFeed(id) {
      var found = null;
      feeds.forEach(function (f) {
        if (f.id === id) found = f;
      });
      return found;
    }
    // findEntry: finds the entry.
    function findEntry(id) {
      var found = null;
      entries.forEach(function (e) {
        if (e.id === id) found = e;
      });
      return found;
    }
    // unreadOf: returns the unread of.
    function unreadOf(feedId) {
      return entries.filter(function (e) {
        return e.feedId === feedId && !e.read &&
          !e.archived;
      }).length;
    }
    // publicFeed: returns the public feed.
    function publicFeed(f, withUrl) {
      var out = { id: f.id, title: f.title,
        folder: f.folder, tags: f.tags.slice(),
        refreshMinutes: f.refreshMinutes,
        isPrivate: f.isPrivate,
        vaultRef: f.vaultRef,
        needsUrl: f.isPrivate && !f.url,
        etag: f.etag, lastModified: f.lastModified,
        lastRefreshMs: f.lastRefreshMs,
        lastError: f.lastError,
        failures: f.failures,
        unread: unreadOf(f.id),
        entries: entries.filter(function (e) {
          return e.feedId === f.id;
        }).length };
      if (withUrl && !f.isPrivate) out.url = f.url;
      return out;
    }
    // publicEntry: returns the public entry.
    function publicEntry(e) {
      return { id: e.id, feedId: e.feedId,
        guid: e.guid, title: e.title, link: e.link,
        summary: e.summary, author: e.author,
        publishedMs: e.publishedMs,
        tags: e.tags.slice(), read: e.read,
        starred: e.starred, archived: e.archived };
    }
    // subscribe: subscribes a listener to state changes.
    function subscribe(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      var why = {};
      var url = canonUrl(raw.url, why);
      if (!url) return invalid(why.code, null,
        raw.nowMs);
      var dup = feeds.filter(function (f) {
        return f.url === url;
      })[0];
      if (dup)
        return invalid("duplicate-feed", dup.id,
          raw.nowMs);
      if (feeds.length >= MAX_FEEDS)
        return invalid("too-many-feeds", null,
          raw.nowMs);
      seq++;
      var feed = { id: "feed-" + seq, url: url,
        title: oneLine(raw.title, 200) ||
          url.replace(/^https?:\/\//, ""),
        folder: oneLine(raw.folder, 64) || "Inbox",
        tags: cleanTags(raw.tags),
        refreshMinutes: clamp(Math.floor(
          num(raw.refreshMinutes) ||
          settings.refreshMinutes), 5, 10080),
        isPrivate: !!raw.isPrivate,
        vaultRef: oneLine(raw.vaultRef, 128) || null,
        etag: null, lastModified: null,
        lastRefreshMs: null, lastError: null,
        failures: 0 };
      feeds.push(feed);
      stats.subscribed++;
      return { ok: true, feed: publicFeed(feed, true),
        intents: [{ type: "feed-subscribe",
          feedId: feed.id, folder: feed.folder,
          isPrivate: feed.isPrivate,
          feeds: feeds.length,
          atMs: num(raw.nowMs) }] };
    }
    // refreshPlan: refreshes the plan.
    function refreshPlan(raw) {
      raw = isObj(raw) ? raw : {};
      var now = num(raw.nowMs);
      if (now === null)
        return invalid("bad-clock", null, raw.nowMs);
      var due = feeds.filter(function (f) {
        if (raw.feedId) return f.id === raw.feedId;
        if (raw.force) return true;
        if (f.lastRefreshMs === null) return true;
        // Deterministic failure backoff: cadence
        // doubles per consecutive failure, cap 8x.
        var mult = Math.min(8,
          Math.pow(2, f.failures));
        return now >= f.lastRefreshMs +
          f.refreshMinutes * 60000 * mult;
      }).sort(function (a, b) {
        return (a.lastRefreshMs || 0) -
          (b.lastRefreshMs || 0) ||
          (a.id < b.id ? -1 : 1);
      });
      if (raw.feedId && !due.length)
        return invalid("unknown-feed", raw.feedId,
          raw.nowMs);
      stats.refreshes++;
      return { ok: true,
        // A plan for the host, named as such: this
        // model never fetches.
        plan: due.map(function (f) {
          return { feedId: f.id,
            url: f.isPrivate ? null : f.url,
            vaultRef: f.vaultRef,
            headers: {
              "If-None-Match": f.etag,
              "If-Modified-Since": f.lastModified },
            accept: "application/rss+xml, " +
              "application/atom+xml, " +
              "application/feed+json" };
        }),
        due: due.length, feeds: feeds.length,
        intents: [{ type: "feed-refresh",
          due: due.length, feeds: feeds.length,
          forced: !!raw.force, atMs: now }] };
    }
    // prune: returns the prune.
    function prune(feed) {
      var mine = entries.filter(function (e) {
        return e.feedId === feed.id;
      });
      var excess = mine.length -
        settings.retentionPerFeed;
      if (excess <= 0) return 0;
      // Oldest read, unstarred, unarchived first;
      // starred/unread are never pruned here.
      var victims = mine.filter(function (e) {
        return e.read && !e.starred;
      }).sort(function (a, b) {
        return (a.publishedMs || 0) -
          (b.publishedMs || 0);
      }).slice(0, excess);
      var ids = Object.create(null);
      victims.forEach(function (e) { ids[e.id] = 1; });
      entries = entries.filter(function (e) {
        return !ids[e.id];
      });
      return victims.length;
    }
    // ingest: returns the ingest.
    function ingest(raw) {
      raw = isObj(raw) ? raw : {};
      var feed = findFeed(raw.feedId);
      if (!feed)
        return invalid("unknown-feed", raw.feedId,
          raw.nowMs);
      if (raw.action === "fail") {
        feed.failures++;
        feed.lastError = oneLine(raw.error, 256) ||
          "host-failed";
        feed.lastRefreshMs = num(raw.nowMs);
        stats.ingested++;
        return { ok: true, feedId: feed.id,
          state: "failed", failures: feed.failures,
          intents: [{ type: "feed-ingest",
            feedId: feed.id, added: 0, updated: 0,
            pruned: 0, state: "failed",
            atMs: num(raw.nowMs) }] };
      }
      if (raw.action === "not-modified") {
        feed.failures = 0;
        feed.lastError = null;
        feed.lastRefreshMs = num(raw.nowMs);
        stats.ingested++;
        return { ok: true, feedId: feed.id,
          state: "not-modified", added: 0,
          intents: [{ type: "feed-ingest",
            feedId: feed.id, added: 0, updated: 0,
            pruned: 0, state: "not-modified",
            atMs: num(raw.nowMs) }] };
      }
      if (!Array.isArray(raw.entries) ||
          raw.entries.length > MAX_PER_FEED)
        return invalid("bad-entries", feed.id,
          raw.nowMs);
      var now = num(raw.nowMs);
      var added = 0, updated = 0, warnings = [];
      for (var i = 0; i < raw.entries.length; i++) {
        var r = raw.entries[i];
        if (!isObj(r) || !oneLine(r.title, 512)) {
          warnings.push("skipped-entry:" + i);
          continue;
        }
        var why = {};
        var link = r.link ? canonUrl(r.link, why)
          : null;
        if (r.link && !link)
          warnings.push("bad-link:" + i);
        var guid = oneLine(r.guid, 512) || link ||
          (oneLine(r.title, 512) + "|" +
            (num(r.publishedMs) || 0));
        var published = num(r.publishedMs);
        if (published !== null && now !== null &&
            published > now + 86400000)
          warnings.push("future-dated:" + i);
        var existing = entries.filter(function (e) {
          return e.feedId === feed.id &&
            e.guid === guid;
        })[0];
        var summary = stripHtml(
          r.summary || r.content || "", 8192);
        if (existing) {
          existing.title = oneLine(r.title, 512);
          existing.summary = summary;
          existing.link = link || existing.link;
          updated++;
          continue;
        }
        if (entries.length >= MAX_ENTRIES) {
          warnings.push("entry-cap");
          break;
        }
        seq++;
        entries.push({ id: "entry-" + seq,
          feedId: feed.id, guid: guid,
          title: oneLine(r.title, 512), link: link,
          summary: summary,
          author: oneLine(r.author, 200) || null,
          publishedMs: published,
          tags: cleanTags(r.tags), read: false,
          starred: false, archived: false });
        added++;
      }
      if (oneLine(raw.title, 200))
        feed.title = oneLine(raw.title, 200);
      feed.etag = oneLine(raw.etag, 256) || feed.etag;
      feed.lastModified =
        oneLine(raw.lastModified, 128) ||
        feed.lastModified;
      feed.failures = 0;
      feed.lastError = null;
      feed.lastRefreshMs = now;
      var pruned = prune(feed);
      stats.ingested++;
      return { ok: true, feedId: feed.id,
        state: "ok", added: added, updated: updated,
        pruned: pruned, warnings: warnings,
        unread: unreadOf(feed.id),
        intents: [{ type: "feed-ingest",
          feedId: feed.id, added: added,
          updated: updated, pruned: pruned,
          state: "ok", atMs: now }] };
    }
    // readOp: reads the op.
    function readOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      var affected = 0;
      if (["read", "unread", "star", "unstar",
          "archive", "unarchive"].indexOf(action) >= 0) {
        var entry = findEntry(raw.entryId);
        if (!entry)
          return invalid("unknown-entry", raw.entryId,
            raw.nowMs);
        if (action === "read") entry.read = true;
        if (action === "unread") entry.read = false;
        if (action === "star") entry.starred = true;
        if (action === "unstar") entry.starred = false;
        if (action === "archive") {
          entry.archived = true; entry.read = true;
        }
        if (action === "unarchive")
          entry.archived = false;
        affected = 1;
      } else if (action === "mark-all-read") {
        entries.forEach(function (e) {
          if ((!raw.feedId || e.feedId === raw.feedId) &&
              !e.read && !e.archived) {
            e.read = true; affected++;
          }
        });
      } else if (action !== "list" &&
          action !== "search") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var query = oneLine(raw.query, 200).toLowerCase();
      var visible = entries.filter(function (e) {
        if (raw.feedId && e.feedId !== raw.feedId)
          return false;
        if (raw.folder) {
          var f = findFeed(e.feedId);
          if (!f || f.folder !== raw.folder)
            return false;
        }
        if (raw.unreadOnly && e.read) return false;
        if (raw.starredOnly && !e.starred)
          return false;
        if (!raw.includeArchived && e.archived)
          return false;
        if (query) {
          var hay = (e.title + " " + e.summary + " " +
            (e.author || "") + " " +
            e.tags.join(" ")).toLowerCase();
          var terms = query.split(/\s+/);
          for (var i = 0; i < terms.length; i++)
            if (hay.indexOf(terms[i]) < 0) return false;
        }
        return true;
      }).sort(function (a, b) {
        if (raw.sort === "oldest")
          return (a.publishedMs || 0) -
            (b.publishedMs || 0);
        if (raw.sort === "title")
          return a.title < b.title ? -1 :
            a.title > b.title ? 1 : 0;
        return (b.publishedMs || 0) -
          (a.publishedMs || 0) ||
          (a.id < b.id ? -1 : 1);
      });
      var limit = clamp(Math.floor(
        num(raw.limit) || 100), 1, 1000);
      stats.readOps++;
      return { ok: true, action: action,
        affected: affected,
        entries: visible.slice(0, limit)
          .map(publicEntry),
        total: visible.length,
        unread: entries.filter(function (e) {
          return !e.read && !e.archived;
        }).length,
        intents: [{ type: "feed-read",
          action: action, affected: affected,
          shown: Math.min(limit, visible.length),
          total: visible.length,
          atMs: num(raw.nowMs) }] };
    }
    // organize: returns the organize.
    function organize(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      var affected = 0;
      if (action === "unsubscribe" ||
          action === "move" || action === "rename" ||
          action === "retag" ||
          action === "set-refresh") {
        var feed = findFeed(raw.feedId);
        if (!feed)
          return invalid("unknown-feed", raw.feedId,
            raw.nowMs);
        if (action === "unsubscribe") {
          if (!raw.confirm)
            return invalid("confirm-required",
              feed.id, raw.nowMs);
          feeds = feeds.filter(function (f) {
            return f.id !== feed.id;
          });
          entries = entries.filter(function (e) {
            return e.feedId !== feed.id;
          });
        } else if (action === "move") {
          feed.folder = oneLine(raw.folder, 64) ||
            "Inbox";
        } else if (action === "rename") {
          if (!oneLine(raw.title, 200))
            return invalid("bad-title", feed.id,
              raw.nowMs);
          feed.title = oneLine(raw.title, 200);
        } else if (action === "retag") {
          feed.tags = cleanTags(raw.tags);
        } else {
          feed.refreshMinutes = clamp(Math.floor(
            num(raw.refreshMinutes) ||
            settings.refreshMinutes), 5, 10080);
        }
        affected = 1;
      } else if (action === "rename-folder") {
        var from = oneLine(raw.from, 64);
        var to = oneLine(raw.to, 64);
        if (!from || !to)
          return invalid("bad-folder", from, raw.nowMs);
        feeds.forEach(function (f) {
          if (f.folder === from) {
            f.folder = to; affected++;
          }
        });
      } else if (action === "settings") {
        if (num(raw.refreshMinutes) !== null)
          settings.refreshMinutes = clamp(Math.floor(
            raw.refreshMinutes), 5, 10080);
        if (num(raw.retentionPerFeed) !== null)
          settings.retentionPerFeed = clamp(Math.floor(
            raw.retentionPerFeed), 10, MAX_PER_FEED);
        if (raw.unreadOnlyDefault !== undefined)
          settings.unreadOnlyDefault =
            !!raw.unreadOnlyDefault;
        affected = 1;
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var folders = Object.create(null);
      feeds.forEach(function (f) {
        folders[f.folder] = (folders[f.folder] || 0) +
          unreadOf(f.id);
      });
      stats.readOps++;
      return { ok: true, action: action,
        affected: affected,
        feeds: feeds.map(function (f) {
          return publicFeed(f, true);
        }),
        folders: Object.keys(folders).sort()
          .map(function (name) {
            return { name: name,
              unread: folders[name] };
          }),
        settings: clone(settings),
        intents: [{ type: "feed-organize",
          action: action, affected: affected,
          feeds: feeds.length,
          atMs: num(raw.nowMs) }] };
    }
    // exportFeeds: exports the feeds.
    function exportFeeds(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "opml";
      var text, excluded = 0;
      if (format === "opml") {
        var byFolder = Object.create(null);
        feeds.forEach(function (f) {
          if (f.isPrivate) { excluded++; return; }
          if (!byFolder[f.folder])
            byFolder[f.folder] = [];
          byFolder[f.folder].push(f);
        });
        var lines = ['<?xml version="1.0" ' +
          'encoding="UTF-8"?>',
          '<opml version="2.0"><head>' +
          '<title>tok-ui feeds</title></head><body>'];
        Object.keys(byFolder).sort().forEach(
          function (folder) {
            lines.push('<outline text="' +
              xmlEscape(folder) + '" title="' +
              xmlEscape(folder) + '">');
            byFolder[folder].forEach(function (f) {
              lines.push('<outline type="rss" text="' +
                xmlEscape(f.title) + '" title="' +
                xmlEscape(f.title) + '" xmlUrl="' +
                xmlEscape(f.url) + '"/>');
            });
            lines.push("</outline>");
          });
        lines.push("</body></opml>");
        text = lines.join("\n") + "\n";
      } else if (format === "json") {
        var starred = entries.filter(function (e) {
          return e.starred;
        }).map(publicEntry);
        text = JSON.stringify({
          feeds: feeds.map(function (f) {
            return publicFeed(f, true);
          }),
          starred: starred }, null, 2) + "\n";
        excluded = feeds.filter(function (f) {
          return f.isPrivate;
        }).length;
      } else if (format === "import-opml") {
        var src = cleanText(raw.text, MAX_OPML + 1);
        if (!src || src.length > MAX_OPML)
          return invalid("bad-opml", null, raw.nowMs);
        var re = /<outline\b[^>]*\bxmlUrl="([^"]+)"[^>]*>/gi;
        var m, imported = 0, skipped = 0;
        var titleRe = /\b(?:title|text)="([^"]*)"/;
        while ((m = re.exec(src)) !== null &&
            imported + skipped < MAX_FEEDS) {
          var t = titleRe.exec(m[0]);
          var r = subscribe({ url: m[1]
              .replace(/&amp;/g, "&"),
            title: t ? t[1] : "",
            folder: oneLine(raw.folder, 64) ||
              "Imported", nowMs: raw.nowMs });
          if (r.ok) imported++; else skipped++;
        }
        stats.exports++;
        return { ok: true, format: format,
          imported: imported, skipped: skipped,
          feeds: feeds.length,
          intents: [{ type: "feed-export",
            format: format, feeds: feeds.length,
            excluded: skipped,
            length: src.length,
            atMs: num(raw.nowMs) }] };
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        excludedPrivate: excluded,
        intents: [{ type: "feed-export",
          format: format, feeds: feeds.length,
          excluded: excluded, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      subscribe: subscribe,
      refreshPlan: refreshPlan,
      ingest: ingest,
      readOp: readOp,
      organize: organize,
      exportFeeds: exportFeeds,
      // view: builds the read-only view of the current state.
      // UI: rss feed reader surface descriptor/view.
      view: function () {
        return { feeds: feeds.map(function (f) {
            return publicFeed(f, true);
          }),
          unread: entries.filter(function (e) {
            return !e.read && !e.archived;
          }).length,
          starred: entries.filter(function (e) {
            return e.starred;
          }).length,
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: rss feed reader surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "rss-feed-reader",
          children: [{ kind: "col", children: [
            { kind: "label", label: feeds.length +
              " feeds, " + entries.filter(
                function (e) {
                  return !e.read && !e.archived;
                }).length + " unread" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          feeds: feeds.map(function (f) {
            var out = publicFeed(f, false);
            // Private feed URLs never snapshot.
            out.url = f.isPrivate ? null : f.url;
            return out;
          }),
          entries: entries.map(publicEntry),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.feeds) ||
            snap.feeds.length > MAX_FEEDS ||
            !Array.isArray(snap.entries) ||
            snap.entries.length > MAX_ENTRIES)
          return { ok: false, error: "bad-snapshot" };
        var nextFeeds = [], needsUrl = 0;
        for (var i = 0; i < snap.feeds.length; i++) {
          var f = snap.feeds[i];
          if (!isObj(f) || !oneLine(f.id, 32))
            return { ok: false,
              error: "bad-snapshot" };
          var why = {};
          var url = f.url ? canonUrl(f.url, why) : null;
          if (f.url && !url)
            return { ok: false,
              error: "bad-snapshot" };
          if (!url) needsUrl++;
          nextFeeds.push({ id: oneLine(f.id, 32),
            url: url,
            title: oneLine(f.title, 200) || "Feed",
            folder: oneLine(f.folder, 64) || "Inbox",
            tags: cleanTags(f.tags),
            refreshMinutes: clamp(Math.floor(
              num(f.refreshMinutes) || 60), 5, 10080),
            isPrivate: !!f.isPrivate || !url,
            vaultRef: oneLine(f.vaultRef, 128) || null,
            etag: oneLine(f.etag, 256) || null,
            lastModified:
              oneLine(f.lastModified, 128) || null,
            lastRefreshMs: num(f.lastRefreshMs),
            lastError: oneLine(f.lastError, 256) ||
              null,
            failures: Math.max(0, Math.floor(
              num(f.failures) || 0)) });
        }
        var known = Object.create(null);
        nextFeeds.forEach(function (f) {
          known[f.id] = true;
        });
        var nextEntries = [];
        for (var j = 0; j < snap.entries.length; j++) {
          var e = snap.entries[j];
          if (!isObj(e) || !known[e.feedId] ||
              !oneLine(e.title, 512))
            return { ok: false,
              error: "bad-snapshot" };
          var why2 = {};
          nextEntries.push({
            id: oneLine(e.id, 32) || "entry-" + (j + 1),
            feedId: e.feedId,
            guid: oneLine(e.guid, 512) || "g" + j,
            title: oneLine(e.title, 512),
            link: e.link ? canonUrl(e.link, why2)
              : null,
            summary: stripHtml(e.summary || "", 8192),
            author: oneLine(e.author, 200) || null,
            publishedMs: num(e.publishedMs),
            tags: cleanTags(e.tags),
            read: !!e.read, starred: !!e.starred,
            archived: !!e.archived });
        }
        feeds = nextFeeds; entries = nextEntries;
        if (isObj(snap.settings)) {
          settings.refreshMinutes = clamp(Math.floor(
            num(snap.settings.refreshMinutes) || 60),
            5, 10080);
          settings.retentionPerFeed = clamp(Math.floor(
            num(snap.settings.retentionPerFeed) || 200),
            10, MAX_PER_FEED);
          settings.unreadOnlyDefault =
            !!snap.settings.unreadOnlyDefault;
        }
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, feeds: feeds.length,
          entries: entries.length, needsUrl: needsUrl };
      },
      // subscribeListener: subscribes to the listener.
      subscribeListener: function (fn) {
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
  return { createRssFeedReader: createRssFeedReader };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RssFeedReader;
if (typeof globalThis !== "undefined")
  globalThis.RssFeedReader = RssFeedReader;
