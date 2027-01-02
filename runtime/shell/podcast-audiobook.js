// Podcast / audiobook model (tok-ui 0.99.78):
// pure JS, ES5, require()s nothing. Host seam
// only: no network, no feed parsing, no audio
// decoding or output. The host fetches feeds,
// downloads media and plays audio; this model
// owns the library (shows and books, episodes and
// chapters with monotonic chapter validation),
// playback state on the caller clock (play/pause/
// seek/rate/skip, sleep timer, resume position,
// finished threshold), the up-next queue, download
// plans under a byte budget (named as plans, host
// reports progress), bookmarks, deterministic
// listening stats, and OPML/JSON/chapter export.
// Paid-feed credentials and media URLs carrying
// secrets are refused (vault ref only); private
// shows snapshot as metadata and name needsUrl,
// download progress never snapshots (restored
// downloads name needsHostCheck), and a restored
// player is always paused.
var PodcastAudiobook = (function () {
  var MAX_SHOWS = 256, MAX_EPISODES = 8192;
  var MAX_CHAPTERS = 512, MAX_QUEUE = 256;
  var MAX_BOOKMARKS = 1024;
  var SECRET_KEYS = ["password", "passwd", "token",
    "api_key", "apikey", "key", "secret", "auth",
    "authorization", "cookie", "session", "sig",
    "signature", "access_token"];
  var MIMES = ["audio/mpeg", "audio/mp4",
    "audio/x-m4a", "audio/ogg", "audio/opus",
    "audio/wav", "audio/flac", "audio/aac"];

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
      "cookie", "session", "streamKey"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // checkUrl: checks the url.
  function checkUrl(raw, why) {
    var url = oneLine(raw, 2048);
    var m = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i
      .exec(url);
    if (!m) { why.code = "bad-url"; return null; }
    if (m[2].indexOf("@") >= 0) {
      why.code = "url-credentials-refused";
      return null;
    }
    if (m[4]) {
      var parts = m[4].slice(1).split("&");
      for (var i = 0; i < parts.length; i++) {
        var k = parts[i].split("=")[0].toLowerCase();
        if (SECRET_KEYS.indexOf(k) >= 0) {
          why.code = "url-secret-refused";
          return null;
        }
      }
    }
    return url;
  }
  // fmtClock: returns the fmt clock.
  function fmtClock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var r = s % 60;
    // pad: zero-pads a number to two digits.
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return (h ? h + ":" + pad(m) : String(m)) +
      ":" + pad(r);
  }
  // xmlEscape: escapes the xml.
  function xmlEscape(v) {
    return String(v).replace(/&/g, "&amp;")
      .replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  // checkChapters: checks the chapters.
  function checkChapters(raw, durationMs) {
    if (raw === undefined) return { chapters: [] };
    if (!Array.isArray(raw) ||
        raw.length > MAX_CHAPTERS)
      return { error: "bad-chapters" };
    var chapters = [], last = -1;
    for (var i = 0; i < raw.length; i++) {
      var c = raw[i];
      if (!isObj(c) || num(c.startMs) === null ||
          !oneLine(c.title, 200))
        return { error: "bad-chapter:" + i };
      var start = Math.floor(c.startMs);
      if (start < 0 || start <= last ||
          (durationMs && start >= durationMs))
        return { error: "chapter-order:" + i };
      last = start;
      chapters.push({ startMs: start,
        title: oneLine(c.title, 200) });
    }
    return { chapters: chapters };
  }

  // createPodcastAudiobook: creates the podcast audiobook model with
  // validated state and intents.
  function createPodcastAudiobook(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      rate: clamp(num(opts.rate) || 1, 0.5, 3),
      skipBackMs: clamp(Math.floor(
        num(opts.skipBackMs) || 15000), 5000, 120000),
      skipForwardMs: clamp(Math.floor(
        num(opts.skipForwardMs) || 30000),
        5000, 180000),
      downloadBudgetBytes: clamp(Math.floor(
        num(opts.downloadBudgetBytes) || 2147483648),
        1048576, 1099511627776),
      wifiOnlyDownloads: opts.wifiOnlyDownloads !==
        false,
      autoDownloadNew: !!opts.autoDownloadNew,
      deletePlayedDownloads:
        !!opts.deletePlayedDownloads };
    var shows = [], episodes = [], queue = [];
    var bookmarks = [], seq = 0;
    var player = { episodeId: null, state: "idle",
      positionMs: 0, rate: settings.rate,
      startedAtMs: null, sleepUntilMs: null };
    var listenedMs = 0;
    var stats = { libraryOps: 0, playbackOps: 0,
      queueOps: 0, downloadOps: 0, exports: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "podcast-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findShow: finds the show.
    function findShow(id) {
      var found = null;
      shows.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // findEpisode: finds the episode.
    function findEpisode(id) {
      var found = null;
      episodes.forEach(function (e) {
        if (e.id === id) found = e;
      });
      return found;
    }
    // publicShow: shows the public.
    function publicShow(s, withUrl) {
      var mine = episodes.filter(function (e) {
        return e.showId === s.id;
      });
      var out = { id: s.id, kind: s.kind,
        title: s.title, author: s.author,
        isPrivate: s.isPrivate, vaultRef: s.vaultRef,
        needsUrl: s.isPrivate && !s.feedUrl,
        episodes: mine.length,
        unplayed: mine.filter(function (e) {
          return !e.played;
        }).length,
        totalDurationMs: mine.reduce(function (a, e) {
          return a + (e.durationMs || 0);
        }, 0) };
      if (withUrl && !s.isPrivate)
        out.feedUrl = s.feedUrl;
      return out;
    }
    // publicEpisode: returns the public episode.
    function publicEpisode(e) {
      return { id: e.id, showId: e.showId,
        guid: e.guid, title: e.title,
        publishedMs: e.publishedMs,
        durationMs: e.durationMs,
        positionMs: e.positionMs,
        remainingMs: e.durationMs !== null
          ? Math.max(0, e.durationMs - e.positionMs)
          : null,
        played: e.played, mime: e.mime,
        sizeBytes: e.sizeBytes,
        downloadState: e.downloadState,
        chapters: clone(e.chapters) };
    }
    // library: returns the library.
    function library(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "subscribe" ||
          action === "add-book") {
        if (hasSecret(raw))
          return invalid("secret-refused", null,
            raw.nowMs);
        var why = {};
        var feedUrl = raw.feedUrl
          ? checkUrl(raw.feedUrl, why) : null;
        if (raw.feedUrl && !feedUrl)
          return invalid(why.code, null, raw.nowMs);
        if (action === "subscribe" && !feedUrl)
          return invalid("bad-url", null, raw.nowMs);
        if (!oneLine(raw.title, 200))
          return invalid("bad-title", null, raw.nowMs);
        if (feedUrl && shows.filter(function (s) {
              return s.feedUrl === feedUrl;
            }).length)
          return invalid("duplicate-show", null,
            raw.nowMs);
        if (shows.length >= MAX_SHOWS)
          return invalid("too-many-shows", null,
            raw.nowMs);
        seq++;
        var show = { id: "show-" + seq,
          kind: action === "add-book"
            ? "audiobook" : "podcast",
          title: oneLine(raw.title, 200),
          author: oneLine(raw.author, 200) || null,
          feedUrl: feedUrl,
          isPrivate: !!raw.isPrivate,
          vaultRef: oneLine(raw.vaultRef, 128) ||
            null };
        shows.push(show);
        stats.libraryOps++;
        return { ok: true, show: publicShow(show, true),
          intents: [{ type: "podcast-library",
            action: action, showId: show.id,
            added: 0, updated: 0,
            shows: shows.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "ingest") {
        var target = findShow(raw.showId);
        if (!target)
          return invalid("unknown-show", raw.showId,
            raw.nowMs);
        if (!Array.isArray(raw.episodes) ||
            raw.episodes.length > 1000)
          return invalid("bad-episodes", target.id,
            raw.nowMs);
        var added = 0, updated = 0, warnings = [];
        for (var i = 0; i < raw.episodes.length; i++) {
          var r = raw.episodes[i];
          if (!isObj(r) || !oneLine(r.title, 300)) {
            warnings.push("skipped-episode:" + i);
            continue;
          }
          if (hasSecret(r)) {
            warnings.push("secret-episode:" + i);
            continue;
          }
          var why2 = {};
          var mediaUrl = r.mediaUrl
            ? checkUrl(r.mediaUrl, why2) : null;
          if (r.mediaUrl && !mediaUrl) {
            warnings.push(why2.code + ":" + i);
            continue;
          }
          var mime = r.mime === undefined
            ? "audio/mpeg" : r.mime;
          if (MIMES.indexOf(mime) < 0) {
            warnings.push("bad-mime:" + i);
            continue;
          }
          var duration = num(r.durationMs) !== null
            ? Math.floor(r.durationMs) : null;
          if (duration !== null &&
              (duration <= 0 || duration > 86400000)) {
            warnings.push("bad-duration:" + i);
            continue;
          }
          var checked = checkChapters(r.chapters,
            duration);
          if (checked.error) {
            warnings.push(checked.error);
            continue;
          }
          var guid = oneLine(r.guid, 512) || mediaUrl ||
            (oneLine(r.title, 300) + "|" +
              (num(r.publishedMs) || 0));
          var existing = episodes.filter(function (e) {
            return e.showId === target.id &&
              e.guid === guid;
          })[0];
          if (existing) {
            existing.title = oneLine(r.title, 300);
            existing.durationMs = duration ||
              existing.durationMs;
            if (checked.chapters.length)
              existing.chapters = checked.chapters;
            updated++;
            continue;
          }
          if (episodes.length >= MAX_EPISODES) {
            warnings.push("episode-cap");
            break;
          }
          seq++;
          episodes.push({ id: "ep-" + seq,
            showId: target.id, guid: guid,
            title: oneLine(r.title, 300),
            mediaUrl: mediaUrl, mime: mime,
            sizeBytes: Math.max(0, Math.floor(
              num(r.sizeBytes) || 0)),
            publishedMs: num(r.publishedMs),
            durationMs: duration, positionMs: 0,
            played: false,
            chapters: checked.chapters,
            downloadState: "none",
            downloadPermille: 0 });
          added++;
        }
        stats.libraryOps++;
        return { ok: true, showId: target.id,
          added: added, updated: updated,
          warnings: warnings,
          autoDownload: settings.autoDownloadNew
            ? added : 0,
          intents: [{ type: "podcast-library",
            action: action, showId: target.id,
            added: added, updated: updated,
            shows: shows.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "unsubscribe") {
        var victim = findShow(raw.showId);
        if (!victim)
          return invalid("unknown-show", raw.showId,
            raw.nowMs);
        if (!raw.confirm)
          return invalid("confirm-required", victim.id,
            raw.nowMs);
        shows = shows.filter(function (s) {
          return s.id !== victim.id;
        });
        var gone = Object.create(null);
        episodes = episodes.filter(function (e) {
          if (e.showId === victim.id) {
            gone[e.id] = 1; return false;
          }
          return true;
        });
        queue = queue.filter(function (id) {
          return !gone[id];
        });
        stats.libraryOps++;
        return { ok: true, action: action,
          showId: victim.id,
          intents: [{ type: "podcast-library",
            action: action, showId: victim.id,
            added: 0, updated: 0,
            shows: shows.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "list")
        return invalid("bad-action", action, raw.nowMs);
      stats.libraryOps++;
      return { ok: true, action: action,
        shows: shows.map(function (s) {
          return publicShow(s, true);
        }),
        episodes: episodes.slice(0, 200)
          .map(publicEpisode),
        intents: [{ type: "podcast-library",
          action: action, showId: null, added: 0,
          updated: 0, shows: shows.length,
          atMs: num(raw.nowMs) }] };
    }
    // currentChapter: returns the current chapter.
    function currentChapter(ep) {
      var idx = -1;
      ep.chapters.forEach(function (c, i) {
        if (player.positionMs >= c.startMs) idx = i;
      });
      return idx;
    }
    // settle: returns the settle.
    function settle(now) {
      // Advance the caller-clock position; returns
      // "ended" / "sleep" when a boundary crossed.
      if (player.state !== "playing" ||
          player.startedAtMs === null || now === null)
        return null;
      var ep = findEpisode(player.episodeId);
      if (!ep) { player.state = "idle"; return null; }
      var elapsed = Math.max(0,
        now - player.startedAtMs);
      var advanced = elapsed * player.rate;
      listenedMs += advanced;
      player.positionMs += advanced;
      player.startedAtMs = now;
      ep.positionMs = Math.floor(player.positionMs);
      if (player.sleepUntilMs !== null &&
          now >= player.sleepUntilMs) {
        player.state = "paused";
        player.sleepUntilMs = null;
        return "sleep";
      }
      if (ep.durationMs !== null &&
          player.positionMs >= ep.durationMs) {
        player.positionMs = ep.durationMs;
        ep.positionMs = ep.durationMs;
        ep.played = true;
        player.state = "ended";
        return "ended";
      }
      return null;
    }
    // playback: returns the playback.
    function playback(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "state";
      var now = num(raw.nowMs);
      var boundary = settle(now);
      if (action === "play") {
        var ep = findEpisode(raw.episodeId ||
          player.episodeId);
        if (!ep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        if (raw.rate !== undefined) {
          if (num(raw.rate) === null ||
              raw.rate < 0.5 || raw.rate > 3)
            return invalid("bad-rate", ep.id,
              raw.nowMs);
          player.rate = raw.rate;
          settings.rate = raw.rate;
        }
        player.episodeId = ep.id;
        player.positionMs = ep.played
          ? 0 : ep.positionMs;
        if (num(raw.positionMs) !== null)
          player.positionMs = clamp(
            Math.floor(raw.positionMs), 0,
            ep.durationMs || 86400000);
        player.state = "playing";
        player.startedAtMs = now;
        ep.played = false;
      } else if (action === "pause") {
        if (player.state !== "playing" &&
            boundary !== "sleep")
          return invalid("not-playing",
            player.episodeId, raw.nowMs);
        player.state = "paused";
        player.startedAtMs = null;
      } else if (action === "seek" ||
          action === "skip" ||
          action === "chapter") {
        var cur = findEpisode(player.episodeId);
        if (!cur)
          return invalid("nothing-loaded", null,
            raw.nowMs);
        var targetMs;
        if (action === "seek") {
          if (num(raw.positionMs) === null)
            return invalid("bad-position", cur.id,
              raw.nowMs);
          targetMs = raw.positionMs;
        } else if (action === "skip") {
          targetMs = player.positionMs +
            (raw.direction === "back"
              ? -settings.skipBackMs
              : settings.skipForwardMs);
        } else {
          var idx = currentChapter(cur) +
            (raw.direction === "back" ? -1 : 1);
          if (idx < 0 || idx >= cur.chapters.length)
            return invalid("no-chapter", cur.id,
              raw.nowMs);
          targetMs = cur.chapters[idx].startMs;
        }
        player.positionMs = clamp(Math.floor(targetMs),
          0, cur.durationMs || 86400000);
        cur.positionMs = player.positionMs;
        if (player.state === "ended" &&
            player.positionMs <
              (cur.durationMs || 0)) {
          player.state = "paused";
          cur.played = false;
        }
      } else if (action === "rate") {
        if (num(raw.rate) === null || raw.rate < 0.5 ||
            raw.rate > 3)
          return invalid("bad-rate", null, raw.nowMs);
        player.rate = raw.rate;
        settings.rate = raw.rate;
      } else if (action === "sleep") {
        if (now === null)
          return invalid("bad-clock", null, raw.nowMs);
        var minutes = clamp(Math.floor(
          num(raw.minutes) || 0), 0, 720);
        player.sleepUntilMs = minutes
          ? now + minutes * 60000 : null;
      } else if (action === "bookmark") {
        var bep = findEpisode(player.episodeId);
        if (!bep)
          return invalid("nothing-loaded", null,
            raw.nowMs);
        if (bookmarks.length >= MAX_BOOKMARKS)
          return invalid("too-many-bookmarks", bep.id,
            raw.nowMs);
        seq++;
        bookmarks.push({ id: "bm-" + seq,
          episodeId: bep.id,
          positionMs: Math.floor(player.positionMs),
          note: oneLine(raw.note, 200) || null,
          atMs: now });
      } else if (action === "mark-played" ||
          action === "mark-unplayed") {
        var mep = findEpisode(raw.episodeId);
        if (!mep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        mep.played = action === "mark-played";
        if (mep.played && mep.durationMs)
          mep.positionMs = mep.durationMs;
        if (!mep.played) mep.positionMs = 0;
      } else if (action === "settings") {
        if (num(raw.skipBackMs) !== null)
          settings.skipBackMs = clamp(Math.floor(
            raw.skipBackMs), 5000, 120000);
        if (num(raw.skipForwardMs) !== null)
          settings.skipForwardMs = clamp(Math.floor(
            raw.skipForwardMs), 5000, 180000);
        if (raw.wifiOnlyDownloads !== undefined)
          settings.wifiOnlyDownloads =
            !!raw.wifiOnlyDownloads;
        if (raw.autoDownloadNew !== undefined)
          settings.autoDownloadNew =
            !!raw.autoDownloadNew;
        if (raw.deletePlayedDownloads !== undefined)
          settings.deletePlayedDownloads =
            !!raw.deletePlayedDownloads;
      } else if (action !== "state" &&
          action !== "tick") {
        return invalid("bad-action", action, raw.nowMs);
      }
      var current = findEpisode(player.episodeId);
      // Finished threshold: last 30s or 97% counts
      // as played once paused/ended there.
      if (current && current.durationMs &&
          player.state !== "playing" &&
          (current.durationMs - player.positionMs <=
              30000 ||
           player.positionMs >=
              current.durationMs * 0.97) &&
          player.positionMs > 0)
        current.played = true;
      var nextId = null;
      if (boundary === "ended" && queue.length) {
        nextId = queue[0];
        queue = queue.slice(1);
      }
      stats.playbackOps++;
      return { ok: true, action: action,
        boundary: boundary, nextEpisodeId: nextId,
        player: { episodeId: player.episodeId,
          state: player.state,
          positionMs: Math.floor(player.positionMs),
          positionClock: fmtClock(player.positionMs),
          rate: player.rate,
          chapter: current
            ? currentChapter(current) : -1,
          sleepUntilMs: player.sleepUntilMs },
        episode: current ? publicEpisode(current)
          : null,
        listenedMs: Math.floor(listenedMs),
        bookmarks: clone(bookmarks),
        intents: [{ type: "podcast-playback",
          action: action,
          episodeId: player.episodeId,
          state: player.state,
          positionMs: Math.floor(player.positionMs),
          rate: player.rate, atMs: now }] };
    }
    // queueOp: queues the op.
    function queueOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "list";
      if (action === "add" || action === "play-next") {
        var ep = findEpisode(raw.episodeId);
        if (!ep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        if (queue.indexOf(ep.id) >= 0)
          return invalid("already-queued", ep.id,
            raw.nowMs);
        if (queue.length >= MAX_QUEUE)
          return invalid("queue-full", ep.id,
            raw.nowMs);
        if (action === "play-next")
          queue.unshift(ep.id);
        else queue.push(ep.id);
      } else if (action === "remove") {
        var at = queue.indexOf(raw.episodeId);
        if (at < 0)
          return invalid("not-queued", raw.episodeId,
            raw.nowMs);
        queue.splice(at, 1);
      } else if (action === "move") {
        var from = queue.indexOf(raw.episodeId);
        var to = clamp(Math.floor(num(raw.to) || 0),
          0, Math.max(0, queue.length - 1));
        if (from < 0)
          return invalid("not-queued", raw.episodeId,
            raw.nowMs);
        queue.splice(from, 1);
        queue.splice(to, 0, raw.episodeId);
      } else if (action === "clear") {
        queue = [];
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.queueOps++;
      return { ok: true, action: action,
        queue: queue.map(function (id) {
          var e = findEpisode(id);
          return e ? publicEpisode(e) : null;
        }).filter(Boolean),
        totalRemainingMs: queue.reduce(
          function (a, id) {
            var e = findEpisode(id);
            return a + (e && e.durationMs
              ? Math.max(0,
                  e.durationMs - e.positionMs) : 0);
          }, 0),
        intents: [{ type: "podcast-queue",
          action: action, queued: queue.length,
          episodeId: raw.episodeId || null,
          atMs: num(raw.nowMs) }] };
    }
    // downloads: returns the downloads.
    function downloads(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "plan";
      var used = episodes.reduce(function (a, e) {
        return a + (e.downloadState === "done" ||
          e.downloadState === "downloading"
          ? e.sizeBytes : 0);
      }, 0);
      if (action === "plan" || action === "start") {
        var wanted = Array.isArray(raw.episodeIds)
          ? raw.episodeIds.slice(0, MAX_QUEUE)
          : episodes.filter(function (e) {
              return !e.played &&
                e.downloadState === "none";
            }).slice(0, 20).map(function (e) {
              return e.id;
            });
        var plan = [], skipped = [], bytes = used;
        wanted.forEach(function (id) {
          var e = findEpisode(id);
          if (!e) { skipped.push(id + ":unknown"); return; }
          if (!e.mediaUrl) {
            skipped.push(id + ":no-media-url"); return;
          }
          if (bytes + e.sizeBytes >
              settings.downloadBudgetBytes) {
            skipped.push(id + ":over-budget"); return;
          }
          bytes += e.sizeBytes;
          plan.push({ episodeId: e.id,
            mediaUrl: e.mediaUrl, mime: e.mime,
            sizeBytes: e.sizeBytes,
            wifiOnly: settings.wifiOnlyDownloads });
          if (action === "start") {
            e.downloadState = "downloading";
            e.downloadPermille = 0;
          }
        });
        stats.downloadOps++;
        return { ok: true, action: action,
          // A plan for the host, named as such.
          plan: plan, skipped: skipped,
          usedBytes: used, plannedBytes: bytes,
          budgetBytes: settings.downloadBudgetBytes,
          intents: [{ type: "podcast-download",
            action: action, planned: plan.length,
            skipped: skipped.length,
            bytes: bytes, atMs: num(raw.nowMs) }] };
      }
      if (action === "report") {
        var ep = findEpisode(raw.episodeId);
        if (!ep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        if (raw.state === "done") {
          ep.downloadState = "done";
          ep.downloadPermille = 1000;
          if (num(raw.sizeBytes) !== null)
            ep.sizeBytes = Math.max(0,
              Math.floor(raw.sizeBytes));
        } else if (raw.state === "failed") {
          ep.downloadState = "failed";
        } else if (raw.state === "progress") {
          var permille = clamp(Math.floor(
            num(raw.progressPermille) || 0), 0, 1000);
          if (permille < ep.downloadPermille)
            return invalid("progress-regressed", ep.id,
              raw.nowMs);
          ep.downloadState = "downloading";
          ep.downloadPermille = permille;
        } else {
          return invalid("bad-state", raw.state,
            raw.nowMs);
        }
        stats.downloadOps++;
        return { ok: true, action: action,
          episode: publicEpisode(ep),
          intents: [{ type: "podcast-download",
            action: action, planned: 0, skipped: 0,
            bytes: ep.sizeBytes,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "delete") {
        var dep = findEpisode(raw.episodeId);
        if (!dep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        dep.downloadState = "none";
        dep.downloadPermille = 0;
        stats.downloadOps++;
        return { ok: true, action: action,
          episode: publicEpisode(dep),
          intents: [{ type: "podcast-download",
            action: action, planned: 0, skipped: 0,
            bytes: 0, atMs: num(raw.nowMs) }] };
      }
      if (action === "cleanup") {
        var freed = 0, removed = 0;
        episodes.forEach(function (e) {
          if (e.played && e.downloadState === "done" &&
              settings.deletePlayedDownloads) {
            freed += e.sizeBytes;
            e.downloadState = "none";
            e.downloadPermille = 0;
            removed++;
          }
        });
        stats.downloadOps++;
        return { ok: true, action: action,
          removed: removed, freedBytes: freed,
          intents: [{ type: "podcast-download",
            action: action, planned: 0, skipped: 0,
            bytes: freed, atMs: num(raw.nowMs) }] };
      }
      return invalid("bad-action", action, raw.nowMs);
    }
    // exportLibrary: exports the library.
    function exportLibrary(raw) {
      raw = isObj(raw) ? raw : {};
      var format = raw.format || "opml";
      var text, excluded = 0;
      if (format === "opml") {
        var lines = ['<?xml version="1.0" ' +
          'encoding="UTF-8"?>',
          '<opml version="2.0"><head>' +
          '<title>tok-ui podcasts</title></head>' +
          '<body>'];
        shows.forEach(function (s) {
          if (s.isPrivate || !s.feedUrl) {
            excluded++; return;
          }
          lines.push('<outline type="rss" text="' +
            xmlEscape(s.title) + '" title="' +
            xmlEscape(s.title) + '" xmlUrl="' +
            xmlEscape(s.feedUrl) + '"/>');
        });
        lines.push("</body></opml>");
        text = lines.join("\n") + "\n";
      } else if (format === "json") {
        text = JSON.stringify({
          shows: shows.map(function (s) {
            return publicShow(s, true);
          }),
          inProgress: episodes.filter(function (e) {
            return e.positionMs > 0 && !e.played;
          }).map(publicEpisode),
          bookmarks: bookmarks,
          listenedMs: Math.floor(listenedMs) },
          null, 2) + "\n";
        excluded = shows.filter(function (s) {
          return s.isPrivate;
        }).length;
      } else if (format === "chapters") {
        var ep = findEpisode(raw.episodeId);
        if (!ep)
          return invalid("unknown-episode",
            raw.episodeId, raw.nowMs);
        text = ep.chapters.map(function (c) {
          return fmtClock(c.startMs) + " " + c.title;
        }).join("\n") + (ep.chapters.length ? "\n" : "");
      } else {
        return invalid("bad-format", format, raw.nowMs);
      }
      stats.exports++;
      return { ok: true, format: format, text: text,
        excludedPrivate: excluded,
        intents: [{ type: "podcast-export",
          format: format, shows: shows.length,
          excluded: excluded, length: text.length,
          atMs: num(raw.nowMs) }] };
    }
    return {
      library: library,
      playback: playback,
      queueOp: queueOp,
      downloads: downloads,
      exportLibrary: exportLibrary,
      // view: builds the read-only view of the current state.
      // UI: podcast audiobook surface descriptor/view.
      view: function () {
        return { shows: shows.map(function (s) {
            return publicShow(s, true);
          }),
          player: { episodeId: player.episodeId,
            state: player.state,
            positionMs: Math.floor(
              player.positionMs),
            rate: player.rate },
          queued: queue.length,
          bookmarks: bookmarks.length,
          listenedMs: Math.floor(listenedMs),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: podcast audiobook surface descriptor/view.
      descriptor: function () {
        return { kind: "panel", id: "podcast-audiobook",
          children: [{ kind: "col", children: [
            { kind: "label", label: shows.length +
              " shows/books, player " +
              player.state }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          shows: shows.map(function (s) {
            var out = publicShow(s, false);
            out.feedUrl = s.isPrivate
              ? null : s.feedUrl;
            return out;
          }),
          episodes: episodes.map(function (e) {
            var out = publicEpisode(e);
            out.mediaUrl = e.mediaUrl;
            // Progress never snapshots: a restored
            // in-flight download needs a host check.
            if (out.downloadState === "downloading")
              out.downloadState = "unknown";
            return out;
          }),
          queue: queue.slice(),
          bookmarks: clone(bookmarks),
          player: { episodeId: player.episodeId,
            positionMs: Math.floor(
              player.positionMs),
            rate: player.rate },
          listenedMs: Math.floor(listenedMs),
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || !Array.isArray(snap.shows) ||
            snap.shows.length > MAX_SHOWS ||
            !Array.isArray(snap.episodes) ||
            snap.episodes.length > MAX_EPISODES)
          return { ok: false, error: "bad-snapshot" };
        var nextShows = [], needsUrl = 0;
        for (var i = 0; i < snap.shows.length; i++) {
          var s = snap.shows[i];
          if (!isObj(s) || !oneLine(s.id, 32) ||
              !oneLine(s.title, 200))
            return { ok: false,
              error: "bad-snapshot" };
          var why = {};
          var feedUrl = s.feedUrl
            ? checkUrl(s.feedUrl, why) : null;
          if (s.feedUrl && !feedUrl)
            return { ok: false,
              error: "bad-snapshot" };
          if (s.isPrivate && !feedUrl) needsUrl++;
          nextShows.push({ id: oneLine(s.id, 32),
            kind: s.kind === "audiobook"
              ? "audiobook" : "podcast",
            title: oneLine(s.title, 200),
            author: oneLine(s.author, 200) || null,
            feedUrl: feedUrl,
            isPrivate: !!s.isPrivate,
            vaultRef: oneLine(s.vaultRef, 128) ||
              null });
        }
        var known = Object.create(null);
        nextShows.forEach(function (s) {
          known[s.id] = true;
        });
        var nextEpisodes = [], needsHostCheck = 0;
        for (var j = 0; j < snap.episodes.length; j++) {
          var e = snap.episodes[j];
          if (!isObj(e) || !known[e.showId] ||
              !oneLine(e.title, 300))
            return { ok: false,
              error: "bad-snapshot" };
          var why2 = {};
          var mediaUrl = e.mediaUrl
            ? checkUrl(e.mediaUrl, why2) : null;
          var duration = num(e.durationMs);
          var checked = checkChapters(e.chapters,
            duration);
          if (checked.error)
            return { ok: false,
              error: "bad-snapshot" };
          var state = ["none", "done", "failed",
            "unknown"].indexOf(e.downloadState) >= 0
            ? e.downloadState : "none";
          if (state === "unknown") needsHostCheck++;
          nextEpisodes.push({
            id: oneLine(e.id, 32) || "ep-" + (j + 1),
            showId: e.showId,
            guid: oneLine(e.guid, 512) || "g" + j,
            title: oneLine(e.title, 300),
            mediaUrl: mediaUrl,
            mime: MIMES.indexOf(e.mime) >= 0
              ? e.mime : "audio/mpeg",
            sizeBytes: Math.max(0, Math.floor(
              num(e.sizeBytes) || 0)),
            publishedMs: num(e.publishedMs),
            durationMs: duration,
            positionMs: clamp(Math.floor(
              num(e.positionMs) || 0), 0,
              duration || 86400000),
            played: !!e.played,
            chapters: checked.chapters,
            downloadState: state,
            downloadPermille: state === "done"
              ? 1000 : 0 });
        }
        shows = nextShows; episodes = nextEpisodes;
        var epKnown = Object.create(null);
        episodes.forEach(function (e) {
          epKnown[e.id] = true;
        });
        queue = Array.isArray(snap.queue)
          ? snap.queue.filter(function (id) {
              return epKnown[id];
            }).slice(0, MAX_QUEUE) : [];
        bookmarks = Array.isArray(snap.bookmarks)
          ? snap.bookmarks.filter(function (b) {
              return isObj(b) && epKnown[b.episodeId];
            }).slice(0, MAX_BOOKMARKS).map(
            function (b) {
              return { id: oneLine(b.id, 32) || "bm",
                episodeId: b.episodeId,
                positionMs: Math.max(0, Math.floor(
                  num(b.positionMs) || 0)),
                note: oneLine(b.note, 200) || null,
                atMs: num(b.atMs) };
            }) : [];
        // A restored player is always paused.
        player = { episodeId: isObj(snap.player) &&
            epKnown[snap.player.episodeId]
            ? snap.player.episodeId : null,
          state: isObj(snap.player) &&
            epKnown[snap.player.episodeId]
            ? "paused" : "idle",
          positionMs: isObj(snap.player)
            ? Math.max(0, Math.floor(
                num(snap.player.positionMs) || 0)) : 0,
          rate: clamp(isObj(snap.player)
            ? num(snap.player.rate) || 1 : 1, 0.5, 3),
          startedAtMs: null, sleepUntilMs: null };
        listenedMs = Math.max(0, Math.floor(
          num(snap.listenedMs) || 0));
        if (isObj(snap.settings)) {
          settings.rate = clamp(
            num(snap.settings.rate) || 1, 0.5, 3);
          settings.downloadBudgetBytes = clamp(
            Math.floor(num(
              snap.settings.downloadBudgetBytes) ||
              2147483648), 1048576, 1099511627776);
          settings.wifiOnlyDownloads =
            snap.settings.wifiOnlyDownloads !== false;
          settings.autoDownloadNew =
            !!snap.settings.autoDownloadNew;
          settings.deletePlayedDownloads =
            !!snap.settings.deletePlayedDownloads;
        }
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, shows: shows.length,
          episodes: episodes.length,
          needsUrl: needsUrl,
          needsHostCheck: needsHostCheck,
          playerState: player.state };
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
  return { createPodcastAudiobook:
    createPodcastAudiobook };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PodcastAudiobook;
if (typeof globalThis !== "undefined")
  globalThis.PodcastAudiobook = PodcastAudiobook;
