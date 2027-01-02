// Games library model (rustos UI R32): pure JS, ES5.
// Library, collections, install/update seam, play
// sessions, achievements and personal-best scores.
// No store or game claim: the host installs/launches
// and answers {type:"game-..."} intents; it reports
// install progress, session end and achievement
// progress. Caller time, validation never throws, caps
// explicit. Snapshot keeps library + achievements +
// scores; installing restores failed/retryable and a
// running session never restores.
var GamesLibraryModel = (function () {
  var MAX_GAMES = 1000, MAX_COLLECTIONS = 64;
  var MAX_ACHIEVEMENTS_PER_GAME = 200;
  var MAX_ACHIEVEMENTS = 10000, MAX_SCORES = 2000;
  var MAX_TAGS = 16, MAX_ID = 64, MAX_TITLE = 160;
  var MAX_TEXT = 300;
  var PLATFORMS = ["linux", "windows", "macos",
    "android", "web", "riscv"];
  var INSTALL_STATES = ["not-installed", "installing",
    "installed", "update-available", "failed"];
  var AGE_RATINGS = ["everyone", "teen", "mature",
    "unrated"];
  var SYNC_THROTTLE_MS = 60000;

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, "")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ? v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) { return list.indexOf(v) >= 0; }
  // cleanTags: returns a cleaned, capped tag list.
  function cleanTags(raw) {
    var out = [], seen = {};
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_TAGS;
        i++) {
      var t = clean(raw[i], 40);
      if (t && !seen[t.toLowerCase()]) {
        seen[t.toLowerCase()] = 1; out.push(t);
      }
    }
    return out;
  }
  // cleanPlatforms: returns the clean platforms.
  function cleanPlatforms(raw) {
    var out = [];
    if (!(raw instanceof Array)) return out;
    for (var i = 0; i < raw.length; i++) {
      var p = typeof raw[i] === "string" ?
        raw[i].toLowerCase() : "";
      if (inList(PLATFORMS, p) && !inList(out, p))
        out.push(p);
    }
    return out;
  }
  // "1.2.3" style, 1-4 numeric parts; null if bad.
  function cleanVersion(v) {
    var s = clean(v, 32);
    if (!s || !/^\d+(\.\d+){0,3}$/.test(s)) return null;
    return s;
  }
  // compareVersions: compares two dotted versions.
  function compareVersions(a, b) {
    var pa = String(a || "0").split(".");
    var pb = String(b || "0").split(".");
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var d = (+pa[i] || 0) - (+pb[i] || 0);
      if (d) return d < 0 ? -1 : 1;
    }
    return 0;
  }
  // formatPlaytime: formats the playtime.
  function formatPlaytime(minutes) {
    var m = Math.max(0, Math.round(num(minutes) || 0));
    if (m < 60) return m + "m";
    var h = Math.floor(m / 60);
    return m % 60 ? h + "h " + (m % 60) + "m" : h + "h";
  }

  // createGamesLibrary: creates the games library model with validated
  // state and intents.
  function createGamesLibrary(opts) {
    opts = opts || {};
    var games = {}, order = [];
    var collections = {}, collectionOrder = [];
    var achievements = {}; // "gameId\0achId" -> ach
    var achievementOrder = [];
    var scores = [];       // {id, gameId, board, score, atMs}
    var nowPlaying = null; // {gameId, startedMs}
    var lastSyncAskMs = null;
    var seq = 0;
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++)
        listeners[i]({ kind: kind, id: id || null,
          nowPlayingId: nowPlaying ? nowPlaying.gameId :
            null });
    }
    // achKey: returns the ach key.
    function achKey(gameId, achId) {
      return gameId + "\x00" + achId;
    }
    // validateGame: validates the game.
    function validateGame(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var title = clean(raw.title, MAX_TITLE);
      if (!title) return { error: "bad-title" };
      var rating = num(raw.rating);
      if (rating !== null && (rating < 0 || rating > 5))
        return { error: "bad-rating" };
      var year = num(raw.year);
      if (year !== null && (year < 1950 || year > 2100))
        return { error: "bad-year" };
      var version = raw.version === undefined ? null :
        cleanVersion(raw.version);
      if (raw.version !== undefined && raw.version !== null &&
          !version) return { error: "bad-version" };
      var latest = raw.latestVersion === undefined ? null :
        cleanVersion(raw.latestVersion);
      if (raw.latestVersion !== undefined &&
          raw.latestVersion !== null && !latest)
        return { error: "bad-version" };
      var state = inList(INSTALL_STATES, raw.installState) ?
        raw.installState : "not-installed";
      if (state === "installed" && version && latest &&
          compareVersions(latest, version) > 0)
        state = "update-available";
      return { game: {
        id: clean(raw.id, MAX_ID) || "game" + (++seq),
        title: title,
        developer: clean(raw.developer, MAX_TITLE) || "",
        publisher: clean(raw.publisher, MAX_TITLE) || "",
        genres: cleanTags(raw.genres),
        tags: cleanTags(raw.tags),
        platforms: cleanPlatforms(raw.platforms),
        year: year === null ? null : Math.round(year),
        rating: rating === null ? 0 :
          Math.round(rating * 2) / 2,
        favourite: !!raw.favourite,
        ageRating: inList(AGE_RATINGS, raw.ageRating) ?
          raw.ageRating : "unrated",
        installState: state,
        installPct: state === "installed" ||
          state === "update-available" ? 100 :
          clamp(Math.round(num(raw.installPct) || 0), 0, 99),
        sizeBytes: clamp(Math.round(num(raw.sizeBytes) || 0),
          0, 1099511627776),
        version: version, latestVersion: latest,
        addedMs: Math.round(num(raw.addedMs) === null ?
          (num(nowMs) || 0) : raw.addedMs),
        lastPlayedMs: num(raw.lastPlayedMs) === null ? null :
          Math.round(raw.lastPlayedMs),
        playtimeMinutes: clamp(Math.round(
          num(raw.playtimeMinutes) || 0), 0, 10000000),
        sessions: clamp(Math.round(num(raw.sessions) || 0),
          0, 1000000),
        externalId: clean(raw.externalId, MAX_ID) || null,
        collectionIds: [] } };
    }
    // gameAchievements: returns the game achievements.
    function gameAchievements(gameId) {
      return achievementOrder.map(function (k) {
        return achievements[k];
      }).filter(function (a) { return a.gameId === gameId; });
    }
    // gameView: returns the game view.
    function gameView(g) {
      var achs = gameAchievements(g.id);
      var unlocked = achs.filter(function (a) {
        return a.unlockedMs !== null; }).length;
      return { id: g.id, title: g.title,
        developer: g.developer, publisher: g.publisher,
        genres: g.genres.slice(0), tags: g.tags.slice(0),
        platforms: g.platforms.slice(0), year: g.year,
        rating: g.rating, favourite: g.favourite,
        ageRating: g.ageRating,
        installState: g.installState,
        installPct: g.installPct, sizeBytes: g.sizeBytes,
        version: g.version, latestVersion: g.latestVersion,
        updateAvailable: g.installState === "update-available",
        addedMs: g.addedMs, lastPlayedMs: g.lastPlayedMs,
        playtimeMinutes: g.playtimeMinutes,
        playtime: formatPlaytime(g.playtimeMinutes),
        sessions: g.sessions,
        collectionIds: g.collectionIds.slice(0),
        achievements: { total: achs.length,
          unlocked: unlocked,
          pct: achs.length ?
            Math.round(unlocked / achs.length * 100) : 0,
          points: achs.reduce(function (sum, a) {
            return sum + (a.unlockedMs !== null ?
              a.points : 0); }, 0) },
        playing: !!(nowPlaying &&
          nowPlaying.gameId === g.id) };
    }
    // achView: returns the ach view.
    function achView(a) {
      var lockedSecret = a.secret && a.unlockedMs === null;
      return { id: a.id, gameId: a.gameId,
        title: lockedSecret ? "Secret achievement" : a.title,
        desc: lockedSecret ? "" : a.desc,
        points: a.points, secret: a.secret,
        progress: a.progress, target: a.target,
        pct: a.target > 0 ? clamp(Math.round(
          a.progress / a.target * 100), 0, 100) :
          (a.unlockedMs !== null ? 100 : 0),
        unlocked: a.unlockedMs !== null,
        unlockedMs: a.unlockedMs };
    }

    var model = {
      // ---- library ----
      addGame: function (raw, nowMs) {
        var v = validateGame(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (games[v.game.id])
          return { ok: false, error: "duplicate-id" };
        if (order.length >= MAX_GAMES)
          return { ok: false, error: "library-full" };
        games[v.game.id] = v.game;
        order.push(v.game.id);
        emit("library", v.game.id);
        return { ok: true, game: gameView(v.game) };
      },
      // importGames: imports the games.
      importGames: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var added = 0, duplicates = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var ext = clean(list[i] && list[i].externalId,
            MAX_ID);
          var dup = false;
          if (ext) order.forEach(function (id) {
            if (games[id].externalId === ext) dup = true;
          });
          if (dup) { duplicates++; continue; }
          var r = model.addGame(list[i], nowMs);
          if (r.ok) added++;
          else errors.push(r.error + ":" + i);
        }
        return { ok: errors.length === 0, added: added,
          duplicates: duplicates, errors: errors };
      },
      // game: returns the game.
      game: function (id) {
        return games[id] ? gameView(games[id]) : null;
      },
      // removeGame: removes the game.
      removeGame: function (id) {
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (nowPlaying && nowPlaying.gameId === id)
          return { ok: false, error: "playing" };
        delete games[id];
        order.splice(order.indexOf(id), 1);
        achievementOrder = achievementOrder.filter(
          function (k) {
            if (achievements[k].gameId === id) {
              delete achievements[k]; return false;
            }
            return true;
          });
        scores = scores.filter(function (s) {
          return s.gameId !== id; });
        emit("library", id);
        return { ok: true, removed: id };
      },
      // updateGame: updates the game.
      updateGame: function (id, patch) {
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        patch = patch || {};
        var errors = [];
        if (patch.favourite !== undefined)
          g.favourite = !!patch.favourite;
        if (patch.rating !== undefined) {
          if (num(patch.rating) !== null &&
              patch.rating >= 0 && patch.rating <= 5)
            g.rating = Math.round(patch.rating * 2) / 2;
          else errors.push("bad-rating");
        }
        if (patch.tags !== undefined)
          g.tags = cleanTags(patch.tags);
        if (patch.latestVersion !== undefined) {
          var latest = cleanVersion(patch.latestVersion);
          if (latest) {
            g.latestVersion = latest;
            if ((g.installState === "installed") && g.version &&
                compareVersions(latest, g.version) > 0)
              g.installState = "update-available";
          } else errors.push("bad-version");
        }
        emit("library", id);
        return { ok: errors.length === 0, errors: errors,
          game: gameView(g) };
      },
      // list: builds a descriptor list node.
      list: function (opts) {
        opts = opts || {};
        var out = order.map(function (id) {
          return games[id]; }).filter(function (g) {
          if (opts.installed &&
              g.installState !== "installed" &&
              g.installState !== "update-available")
            return false;
          if (opts.installState &&
              g.installState !== opts.installState)
            return false;
          if (opts.favourite && !g.favourite) return false;
          if (opts.collectionId &&
              !inList(g.collectionIds, opts.collectionId))
            return false;
          if (opts.platform &&
              !inList(g.platforms,
                String(opts.platform).toLowerCase()))
            return false;
          if (opts.genre && !inList(g.genres.map(
              function (t) { return t.toLowerCase(); }),
              String(opts.genre).toLowerCase())) return false;
          return true;
        });
        var sort = opts.sort || "recent";
        out.sort(function (a, b) {
          if (sort === "title")
            return a.title.toLowerCase() <
              b.title.toLowerCase() ? -1 : 1;
          if (sort === "playtime")
            return b.playtimeMinutes - a.playtimeMinutes ||
              (a.title < b.title ? -1 : 1);
          if (sort === "rating")
            return b.rating - a.rating ||
              (a.title < b.title ? -1 : 1);
          if (sort === "size")
            return b.sizeBytes - a.sizeBytes;
          return (b.lastPlayedMs || b.addedMs) -
            (a.lastPlayedMs || a.addedMs) ||
            (a.id < b.id ? -1 : 1);
        });
        var limit = clamp(Math.round(num(opts.limit) ||
          out.length), 0, MAX_GAMES);
        return out.slice(0, limit).map(gameView);
      },
      // search: searches entries by query text.
      search: function (query) {
        var q = clean(query, MAX_TITLE);
        if (!q) return [];
        var tokens = q.toLowerCase().split(/\s+/);
        var scored = [];
        order.forEach(function (id) {
          var g = games[id];
          var hay = (g.title + " " + g.developer + " " +
            g.publisher + " " + g.genres.join(" ") + " " +
            g.tags.join(" ")).toLowerCase();
          var score = 0, all = true;
          tokens.forEach(function (tok) {
            if (g.title.toLowerCase().indexOf(tok) === 0)
              score += 4;
            else if (hay.indexOf(tok) >= 0) score += 2;
            else all = false;
          });
          if (all && score) scored.push({ g: g, score: score });
        });
        scored.sort(function (a, b) {
          return b.score - a.score ||
            (a.g.title < b.g.title ? -1 : 1); });
        return scored.map(function (s) {
          var v = gameView(s.g); v.score = s.score; return v; });
      },
      // recentlyPlayed: returns the recently played.
      recentlyPlayed: function (limit) {
        return order.map(function (id) { return games[id]; })
          .filter(function (g) {
            return g.lastPlayedMs !== null; })
          .sort(function (a, b) {
            return b.lastPlayedMs - a.lastPlayedMs; })
          .slice(0, clamp(Math.round(num(limit) || 10), 0,
            MAX_GAMES)).map(gameView);
      },

      // ---- collections ----
      createCollection: function (id, name) {
        var cid = clean(id, MAX_ID);
        var cname = clean(name, MAX_TITLE);
        if (!cid) return { ok: false, error: "bad-id" };
        if (!cname) return { ok: false, error: "bad-name" };
        if (collections[cid])
          return { ok: false, error: "duplicate-id" };
        if (collectionOrder.length >= MAX_COLLECTIONS)
          return { ok: false, error: "collections-full" };
        collections[cid] = { id: cid, name: cname };
        collectionOrder.push(cid);
        emit("collections", cid);
        return { ok: true,
          collection: model.collection(cid) };
      },
      // collection: returns the collection.
      collection: function (id) {
        var c = collections[id];
        if (!c) return null;
        var members = order.filter(function (gid) {
          return inList(games[gid].collectionIds, id); });
        return { id: c.id, name: c.name,
          count: members.length, gameIds: members };
      },
      // collections: returns the collections.
      collections: function () {
        return collectionOrder.map(function (id) {
          return model.collection(id); });
      },
      // deleteCollection: deletes the collection.
      deleteCollection: function (id) {
        if (!collections[id])
          return { ok: false, error: "unknown-id" };
        delete collections[id];
        collectionOrder.splice(collectionOrder.indexOf(id), 1);
        order.forEach(function (gid) {
          var at = games[gid].collectionIds.indexOf(id);
          if (at >= 0) games[gid].collectionIds.splice(at, 1);
        });
        emit("collections", id);
        return { ok: true, deleted: id };
      },
      // addToCollection: adds the to collection.
      addToCollection: function (collectionId, gameId) {
        if (!collections[collectionId])
          return { ok: false, error: "unknown-collection" };
        var g = games[gameId];
        if (!g) return { ok: false, error: "unknown-id" };
        if (!inList(g.collectionIds, collectionId))
          g.collectionIds.push(collectionId);
        emit("collections", collectionId);
        return { ok: true, game: gameView(g) };
      },
      // removeFromCollection: removes the from collection.
      removeFromCollection: function (collectionId, gameId) {
        var g = games[gameId];
        if (!g) return { ok: false, error: "unknown-id" };
        var at = g.collectionIds.indexOf(collectionId);
        if (at >= 0) g.collectionIds.splice(at, 1);
        emit("collections", collectionId);
        return { ok: true, game: gameView(g) };
      },

      // ---- install / update / uninstall seam ----
      requestInstall: function (id) {
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (g.installState === "installed")
          return { ok: false, error: "already-installed" };
        if (g.installState === "installing")
          return { ok: false, error: "already-installing" };
        var update = g.installState === "update-available";
        g.installState = "installing"; g.installPct = 0;
        emit("install", id);
        return { ok: true, game: gameView(g),
          intent: { type: update ? "game-update" :
              "game-install",
            id: id, fromVersion: g.version,
            toVersion: g.latestVersion || g.version,
            sizeBytes: g.sizeBytes } };
      },
      // reportInstall: reports the install.
      reportInstall: function (id, raw) {
        raw = raw || {};
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (raw.state === "failed") {
          g.installState = "failed"; g.installPct = 0;
        } else if (raw.state === "installed" ||
            raw.pct >= 100) {
          g.installState = "installed"; g.installPct = 100;
          var version = cleanVersion(raw.version) ||
            g.latestVersion || g.version;
          g.version = version;
          if (num(raw.sizeBytes) !== null)
            g.sizeBytes = clamp(Math.round(raw.sizeBytes),
              0, 1099511627776);
        } else if (num(raw.pct) !== null) {
          g.installState = "installing";
          g.installPct = clamp(Math.round(raw.pct), 0, 99);
        } else return { ok: false, error: "bad-report" };
        emit("install", id);
        return { ok: true, game: gameView(g) };
      },
      // requestUninstall: requests the uninstall.
      requestUninstall: function (id, confirmed) {
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (g.installState !== "installed" &&
            g.installState !== "update-available" &&
            g.installState !== "failed")
          return { ok: false, error: "not-installed" };
        if (nowPlaying && nowPlaying.gameId === id)
          return { ok: false, error: "playing" };
        if (!confirmed)
          return { ok: false, error: "needs-confirm",
            game: gameView(g) };
        g.installState = "not-installed"; g.installPct = 0;
        emit("install", id);
        return { ok: true, game: gameView(g),
          intent: { type: "game-uninstall", id: id,
            keepSaves: true } };
      },

      // ---- play sessions ----
      launch: function (id, nowMs) {
        var g = games[id];
        if (!g) return { ok: false, error: "unknown-id" };
        if (g.installState !== "installed" &&
            g.installState !== "update-available")
          return { ok: false, error: "not-installed",
            installState: g.installState };
        if (nowPlaying)
          return { ok: false, error: "already-playing",
            id: nowPlaying.gameId };
        var now = Math.round(num(nowMs) || 0);
        nowPlaying = { gameId: id, startedMs: now };
        g.lastPlayedMs = now; g.sessions++;
        emit("play", id);
        return { ok: true, game: gameView(g),
          intent: { type: "game-launch", id: id,
            version: g.version, atMs: now } };
      },
      // Host reports the game exited. Playtime is whole
      // minutes, minimum 1 for a real session.
      reportSessionEnd: function (id, nowMs) {
        if (!nowPlaying || nowPlaying.gameId !== id)
          return { ok: false, error: "not-playing" };
        var now = Math.round(num(nowMs) || 0);
        var g = games[id];
        var minutes = Math.max(1, Math.round(
          (now - nowPlaying.startedMs) / 60000));
        if (g) {
          g.playtimeMinutes += minutes;
          g.lastPlayedMs = now;
        }
        nowPlaying = null;
        emit("play", id);
        return { ok: true, id: id, sessionMinutes: minutes,
          session: formatPlaytime(minutes),
          game: g ? gameView(g) : null };
      },
      // nowPlaying: returns the now playing.
      nowPlaying: function (nowMs) {
        if (!nowPlaying) return null;
        var now = Math.round(num(nowMs) || 0);
        return { gameId: nowPlaying.gameId,
          startedMs: nowPlaying.startedMs,
          elapsedMinutes: Math.max(0, Math.round(
            (now - nowPlaying.startedMs) / 60000)),
          game: games[nowPlaying.gameId] ?
            gameView(games[nowPlaying.gameId]) : null };
      },

      // ---- achievements ----
      defineAchievement: function (gameId, raw) {
        raw = raw || {};
        if (!games[gameId])
          return { ok: false, error: "unknown-id" };
        var id = clean(raw.id, MAX_ID);
        var title = clean(raw.title, MAX_TITLE);
        if (!id) return { ok: false, error: "bad-id" };
        if (!title) return { ok: false, error: "bad-title" };
        var key = achKey(gameId, id);
        if (achievements[key])
          return { ok: false, error: "duplicate-id" };
        if (gameAchievements(gameId).length >=
            MAX_ACHIEVEMENTS_PER_GAME)
          return { ok: false, error: "achievements-full" };
        if (achievementOrder.length >= MAX_ACHIEVEMENTS)
          return { ok: false, error: "achievements-full" };
        var points = num(raw.points);
        if (points !== null && (points < 0 || points > 1000))
          return { ok: false, error: "bad-points" };
        var target = num(raw.target);
        if (target !== null && (target < 1 || target > 1000000))
          return { ok: false, error: "bad-target" };
        achievements[key] = { id: id, gameId: gameId,
          title: title, desc: clean(raw.desc, MAX_TEXT) || "",
          points: points === null ? 10 : Math.round(points),
          secret: !!raw.secret,
          target: target === null ? 1 : Math.round(target),
          progress: 0, unlockedMs: null };
        achievementOrder.push(key);
        emit("achievements", gameId);
        return { ok: true,
          achievement: achView(achievements[key]) };
      },
      // defineAchievements: returns the define achievements.
      defineAchievements: function (gameId, list) {
        if (!(list instanceof Array))
          return { ok: false, error: "bad-list" };
        var added = 0, errors = [];
        for (var i = 0; i < list.length; i++) {
          var r = model.defineAchievement(gameId, list[i]);
          if (r.ok) added++;
          else errors.push(r.error + ":" + i);
        }
        return { ok: errors.length === 0, added: added,
          errors: errors };
      },
      // achievements: returns the achievements.
      achievements: function (gameId, opts) {
        opts = opts || {};
        return achievementOrder.map(function (k) {
          return achievements[k];
        }).filter(function (a) {
          if (gameId && a.gameId !== gameId) return false;
          if (opts.unlocked !== undefined &&
              (a.unlockedMs !== null) !== !!opts.unlocked)
            return false;
          return true;
        }).sort(function (a, b) {
          var au = a.unlockedMs !== null ? 0 : 1;
          var bu = b.unlockedMs !== null ? 0 : 1;
          return au - bu ||
            (b.unlockedMs || 0) - (a.unlockedMs || 0) ||
            (a.title < b.title ? -1 : 1);
        }).map(achView);
      },
      // Progress only moves forward; reaching the target
      // unlocks exactly once.
      reportAchievementProgress: function (gameId, achId,
          progress, nowMs) {
        var a = achievements[achKey(gameId, achId)];
        if (!a) return { ok: false, error: "unknown-id" };
        if (num(progress) === null || progress < 0)
          return { ok: false, error: "bad-progress" };
        var wasUnlocked = a.unlockedMs !== null;
        a.progress = clamp(Math.max(a.progress,
          Math.round(progress)), 0, a.target);
        var justUnlocked = false;
        if (!wasUnlocked && a.progress >= a.target) {
          a.unlockedMs = Math.round(num(nowMs) || 0);
          justUnlocked = true;
        }
        emit("achievements", gameId);
        return { ok: true, achievement: achView(a),
          justUnlocked: justUnlocked,
          intent: justUnlocked ?
            { type: "game-achievement-unlocked",
              gameId: gameId, id: achId, title: a.title,
              points: a.points } : null };
      },
      // unlockAchievement: unlocks the achievement.
      unlockAchievement: function (gameId, achId, nowMs) {
        var a = achievements[achKey(gameId, achId)];
        if (!a) return { ok: false, error: "unknown-id" };
        return model.reportAchievementProgress(gameId, achId,
          a.target, nowMs);
      },
      // recentUnlocks: returns the recent unlocks.
      recentUnlocks: function (limit) {
        return achievementOrder.map(function (k) {
          return achievements[k];
        }).filter(function (a) {
          return a.unlockedMs !== null; })
          .sort(function (a, b) {
            return b.unlockedMs - a.unlockedMs; })
          .slice(0, clamp(Math.round(num(limit) || 10), 0,
            MAX_ACHIEVEMENTS)).map(function (a) {
            var v = achView(a);
            v.gameTitle = games[a.gameId] ?
              games[a.gameId].title : "";
            return v;
          });
      },

      // ---- scores / personal bests ----
      reportScore: function (gameId, board, score, nowMs) {
        if (!games[gameId])
          return { ok: false, error: "unknown-id" };
        var name = clean(board, MAX_ID) || "default";
        if (num(score) === null || score < 0 ||
            score > 1000000000)
          return { ok: false, error: "bad-score" };
        var value = Math.round(score);
        var best = model.personalBest(gameId, name);
        var entry = { id: "score" + (++seq), gameId: gameId,
          board: name, score: value,
          atMs: Math.round(num(nowMs) || 0) };
        scores.push(entry);
        if (scores.length > MAX_SCORES)
          scores.splice(0, scores.length - MAX_SCORES);
        emit("scores", gameId);
        return { ok: true, entry: entry,
          personalBest: !best || value > best.score,
          best: Math.max(value, best ? best.score : 0) };
      },
      // personalBest: returns the personal best.
      personalBest: function (gameId, board) {
        var name = clean(board, MAX_ID) || "default";
        var best = null;
        scores.forEach(function (s) {
          if (s.gameId === gameId && s.board === name &&
              (!best || s.score > best.score)) best = s;
        });
        return best ? { id: best.id, gameId: best.gameId,
          board: best.board, score: best.score,
          atMs: best.atMs } : null;
      },
      // scoreHistory: returns the score history.
      scoreHistory: function (gameId, board, limit) {
        var name = board ? clean(board, MAX_ID) : null;
        return scores.filter(function (s) {
          return s.gameId === gameId &&
            (!name || s.board === name);
        }).sort(function (a, b) {
          return b.score - a.score || b.atMs - a.atMs;
        }).slice(0, clamp(Math.round(num(limit) || 10), 0,
          MAX_SCORES)).map(function (s) {
          return { id: s.id, gameId: s.gameId,
            board: s.board, score: s.score, atMs: s.atMs };
        });
      },

      // ---- cloud-save sync seam (throttled) ----
      requestSync: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        if (lastSyncAskMs !== null &&
            now - lastSyncAskMs < SYNC_THROTTLE_MS)
          return { ok: true, throttled: true,
            retryAfterMs: SYNC_THROTTLE_MS -
              (now - lastSyncAskMs) };
        lastSyncAskMs = now;
        return { ok: true, throttled: false,
          intent: { type: "game-save-sync",
            gameIds: order.filter(function (id) {
              return games[id].installState === "installed" ||
                games[id].installState ===
                  "update-available"; }),
            atMs: now } };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var installed = 0, playtime = 0, bytes = 0;
        order.forEach(function (id) {
          var g = games[id];
          if (g.installState === "installed" ||
              g.installState === "update-available") {
            installed++; bytes += g.sizeBytes;
          }
          playtime += g.playtimeMinutes;
        });
        var unlocked = 0, points = 0;
        achievementOrder.forEach(function (k) {
          var a = achievements[k];
          if (a.unlockedMs !== null) {
            unlocked++; points += a.points;
          }
        });
        return { games: order.length, installed: installed,
          installedBytes: bytes,
          playtimeMinutes: playtime,
          playtime: formatPlaytime(playtime),
          achievements: { total: achievementOrder.length,
            unlocked: unlocked, points: points,
            pct: achievementOrder.length ? Math.round(
              unlocked / achievementOrder.length * 100) : 0 },
          scores: scores.length };
      },
      // view: builds the read-only view of the current state.
      // UI: games library surface descriptor/view.
      view: function (nowMs) {
        return { nowPlaying: model.nowPlaying(nowMs),
          recentlyPlayed: model.recentlyPlayed(5),
          recentUnlocks: model.recentUnlocks(5),
          stats: model.stats() };
      },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { seq: seq,
          games: order.map(function (id) {
            var g = games[id];
            return { id: g.id, title: g.title,
              developer: g.developer, publisher: g.publisher,
              genres: g.genres, tags: g.tags,
              platforms: g.platforms, year: g.year,
              rating: g.rating, favourite: g.favourite,
              ageRating: g.ageRating,
              installState: g.installState === "installing" ?
                "failed" : g.installState,
              installPct: g.installState === "installed" ||
                g.installState === "update-available" ?
                100 : 0,
              sizeBytes: g.sizeBytes, version: g.version,
              latestVersion: g.latestVersion,
              addedMs: g.addedMs,
              lastPlayedMs: g.lastPlayedMs,
              playtimeMinutes: g.playtimeMinutes,
              sessions: g.sessions,
              externalId: g.externalId,
              collectionIds: g.collectionIds }; }),
          collections: collectionOrder.map(function (id) {
            return { id: id, name: collections[id].name }; }),
          achievements: achievementOrder.map(function (k) {
            var a = achievements[k];
            return { id: a.id, gameId: a.gameId,
              title: a.title, desc: a.desc,
              points: a.points, secret: a.secret,
              target: a.target, progress: a.progress,
              unlockedMs: a.unlockedMs }; }),
          scores: scores.slice(0) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var errors = [], i;
        games = {}; order = []; collections = {};
        collectionOrder = []; achievements = {};
        achievementOrder = []; scores = [];
        nowPlaying = null; lastSyncAskMs = null;
        seq = Math.round(num(snap.seq) || 0);
        var cl = snap.collections instanceof Array ?
          snap.collections : [];
        for (i = 0; i < cl.length; i++) {
          var cr = model.createCollection(cl[i] && cl[i].id,
            cl[i] && cl[i].name);
          if (!cr.ok)
            errors.push(cr.error + ":collection:" + i);
        }
        var gl = snap.games instanceof Array ? snap.games : [];
        for (i = 0; i < gl.length; i++) {
          var gr = model.addGame(gl[i]);
          if (!gr.ok) {
            errors.push(gr.error + ":game:" + i); continue;
          }
          var ids = gl[i].collectionIds instanceof Array ?
            gl[i].collectionIds : [];
          ids.forEach(function (cid) {
            if (collections[cid])
              games[gr.game.id].collectionIds.push(cid);
          });
        }
        var al = snap.achievements instanceof Array ?
          snap.achievements : [];
        for (i = 0; i < al.length; i++) {
          var raw = al[i] || {};
          var ar = model.defineAchievement(raw.gameId, raw);
          if (!ar.ok) {
            errors.push(ar.error + ":achievement:" + i);
            continue;
          }
          var a = achievements[achKey(raw.gameId,
            ar.achievement.id)];
          a.progress = clamp(Math.round(num(raw.progress) ||
            0), 0, a.target);
          a.unlockedMs = num(raw.unlockedMs) === null ? null :
            Math.round(raw.unlockedMs);
          if (a.unlockedMs !== null) a.progress = a.target;
        }
        var sl = snap.scores instanceof Array ? snap.scores :
          [];
        for (i = 0; i < sl.length &&
            scores.length < MAX_SCORES; i++) {
          var s = sl[i] || {};
          if (!games[s.gameId] || num(s.score) === null ||
              s.score < 0) {
            errors.push("bad-score:" + i); continue;
          }
          scores.push({ id: clean(s.id, MAX_ID) ||
              "score" + (++seq),
            gameId: s.gameId,
            board: clean(s.board, MAX_ID) || "default",
            score: Math.round(s.score),
            atMs: Math.round(num(s.atMs) || 0) });
        }
        emit("restore", null);
        return { ok: errors.length === 0, errors: errors };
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

  return { createGamesLibrary: createGamesLibrary,
    compareVersions: compareVersions,
    formatPlaytime: formatPlaytime,
    PLATFORMS: PLATFORMS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = GamesLibraryModel;
if (typeof globalThis !== "undefined")
  globalThis.GamesLibraryModel = GamesLibraryModel;
