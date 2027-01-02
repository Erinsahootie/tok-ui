// Badge / avatar / presence model
// (tok-ui 0.99.43): pure JS, ES5, require()s
// nothing. Identity chrome as data in one model:
// badges (count with 99+ style cap, dot, short
// text; zero hides unless told otherwise),
// avatars (deterministic initials + Bright & Cool
// palette colour from the id hash, image URI
// allowlist with initials fallback, size/shape),
// presence (online/away/busy/offline with
// caller-clock expiry to away then offline), and
// avatar groups (presence-ordered stack with a
// +N overflow). Presence and typing never
// snapshot; badge counts and avatar definitions
// do. The host paints images; URIs are data.
var BadgeAvatarPresence = (function () {
  var MAX_BADGES = 64, MAX_PEOPLE = 128;
  var MAX_GROUPS = 16, MAX_MEMBERS = 64;
  var MAX_COUNT = 1000000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var TONES = { neutral: 1, info: 1, success: 1,
    warning: 1, danger: 1, accent: 1 };
  var STATUSES = { online: 1, away: 1, busy: 1,
    offline: 1 };
  var STATUS_RANK = { online: 0, busy: 1, away: 2,
    offline: 3 };
  // Bright & Cool stops (blue -> indigo -> violet
  // + turquoise orbit dot), picked by id hash.
  var PALETTE = ["#0339F8", "#2B2BD6", "#5B21B6",
    "#8F00FF", "#0E7490", "#0F766E", "#1D4ED8",
    "#7C3AED"];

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
  // hashOf: returns the hash of.
  function hashOf(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++)
      h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h;
  }
  // initialsOf: returns the initials of.
  function initialsOf(name) {
    var parts = cleanText(name, 64).split(" ")
      .filter(function (p) {
        return /[A-Za-z0-9]/.test(p.charAt(0));
      });
    if (!parts.length) return "?";
    var first = parts[0].charAt(0).toUpperCase();
    if (parts.length === 1) return first;
    return first +
      parts[parts.length - 1].charAt(0).toUpperCase();
  }
  // Image URI allowlist: https, root-relative, or
  // plain relative path; image extension only; no
  // credentials, query secrets, or parent hops.
  function cleanImageUri(v) {
    if (v === undefined || v === null || v === "")
      return "";
    if (typeof v !== "string" || v.length > 512)
      return null;
    if (/[\u0000-\u0020\u007f\\]/.test(v) ||
        v.indexOf("..") >= 0 ||
        /[?&](token|key|secret|password)=/i.test(v))
      return null;
    var path = v.split(/[?#]/)[0];
    if (!/\.(png|jpe?g|webp|gif|svg)$/i.test(path))
      return null;
    if (/^https:\/\//i.test(v))
      return /^https:\/\/[^\s/@]+(:\d+)?\//i.test(v)
        ? v : null;
    if (v.charAt(0) === "/")
      return v.charAt(1) === "/" ? null : v;
    return /^[a-z0-9][a-z0-9._~\/-]*$/i.test(v)
      ? v : null;
  }

  // createBadgeAvatarPresence: creates the badge avatar presence model
  // with validated state and intents.
  function createBadgeAvatarPresence(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var badges = [], avatars = [], groups = [];
    var badgeById = Object.create(null);
    var avatarById = Object.create(null);
    var groupById = Object.create(null);
    var presence = Object.create(null);
    var awayAfterMs = clamp(Math.floor(
      num(opts.awayAfterMs) || 300000), 1000, 86400000);
    var offlineAfterMs = clamp(Math.floor(
      num(opts.offlineAfterMs) || 1800000),
      awayAfterMs, 604800000);
    var stats = { badgeChanges: 0, presenceChanges: 0,
      expiries: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "identity-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // upsert: inserts or updates an entry after validation.
    function upsert(list, byId, row) {
      if (byId[row.id]) {
        for (var i = 0; i < list.length; i++)
          if (list[i].id === row.id) list[i] = row;
      } else list.push(row);
      byId[row.id] = row;
    }

    // ---- badge ----
    function badgeDisplay(r) {
      if (r.kind === "dot") return "";
      if (r.kind === "text") return r.text;
      return r.count > r.maxDisplay
        ? r.maxDisplay + "+" : String(r.count);
    }
    // badgeVisible: reports whether it is visible the badge.
    function badgeVisible(r) {
      if (r.kind === "count")
        return r.count > 0 || r.showZero;
      if (r.kind === "text") return !!r.text;
      return true;
    }
    // defineBadge: returns the define badge.
    function defineBadge(raw) {
      raw = isObj(raw) ? raw : {};
      var kind = raw.kind === "dot" ||
          raw.kind === "text" ? raw.kind : "count";
      var maxDisplay = num(raw.maxDisplay);
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) ||
          (kind === "text" && !cleanText(raw.text, 8)))
        return invalid("bad-badge", raw.id, raw.nowMs);
      if (!badgeById[raw.id] &&
          badges.length >= MAX_BADGES)
        return invalid("badges-full", raw.id,
          raw.nowMs);
      var row = { id: raw.id, kind: kind,
        count: clamp(Math.floor(num(raw.count) || 0),
          0, MAX_COUNT),
        text: cleanText(raw.text, 8),
        maxDisplay: maxDisplay === null ? 99
          : clamp(Math.floor(maxDisplay), 1, 9999),
        tone: TONES[raw.tone] ? raw.tone : "danger",
        showZero: !!raw.showZero,
        label: cleanText(raw.label, 64) };
      upsert(badges, badgeById, row);
      return { ok: true, id: raw.id,
        display: badgeDisplay(row),
        visible: badgeVisible(row), intents: [] };
    }
    // badgeIntent: returns the badge intent.
    function badgeIntent(r, action, from, nowMs) {
      stats.badgeChanges++;
      return { type: "badge-change", id: r.id,
        action: action, count: r.count, from: from,
        display: badgeDisplay(r),
        visible: badgeVisible(r), tone: r.tone,
        atMs: num(nowMs) };
    }
    // updateBadge: updates the badge.
    function updateBadge(raw) {
      raw = isObj(raw) ? raw : {};
      var row = badgeById[raw.id];
      if (!row)
        return invalid("bad-badge", raw.id, raw.nowMs);
      var from = row.count;
      if (raw.action === "increment" ||
          raw.action === "decrement") {
        var by = num(raw.by) === null ? 1
          : clamp(Math.floor(Math.abs(raw.by)), 1,
              MAX_COUNT);
        row.count = clamp(row.count +
          (raw.action === "increment" ? by : -by),
          0, MAX_COUNT);
        if (row.kind !== "count") row.kind = "count";
      } else if (num(raw.count) !== null) {
        row.count = clamp(Math.floor(raw.count), 0,
          MAX_COUNT);
        row.kind = "count";
      } else if (typeof raw.text === "string") {
        row.text = cleanText(raw.text, 8);
        row.kind = "text";
      } else if (raw.kind === "dot") {
        row.kind = "dot";
      } else return invalid("bad-badge", raw.id,
        raw.nowMs);
      if (TONES[raw.tone]) row.tone = raw.tone;
      return { ok: true, id: row.id,
        count: row.count, display: badgeDisplay(row),
        visible: badgeVisible(row),
        intents: [badgeIntent(row,
          raw.action || "set", from, raw.nowMs)] };
    }
    // clearBadge: clears the badge.
    function clearBadge(raw) {
      raw = isObj(raw) ? raw : {};
      var row = badgeById[raw.id];
      if (!row)
        return invalid("bad-badge", raw.id, raw.nowMs);
      var from = row.count;
      row.count = 0;
      if (row.kind === "text") row.text = "";
      stats.badgeChanges++;
      return { ok: true, id: row.id, count: 0,
        display: badgeDisplay(row),
        visible: badgeVisible(row),
        intents: [{ type: "badge-clear", id: row.id,
          from: from, atMs: num(raw.nowMs) }] };
    }

    // ---- avatar ----
    function defineAvatar(raw) {
      raw = isObj(raw) ? raw : {};
      var name = cleanText(raw.name, 64);
      var image = cleanImageUri(raw.image);
      if (!ID_RE.test(raw.id || "") || !name ||
          hasSecret(raw, 0) || image === null)
        return invalid("bad-avatar", raw.id, raw.nowMs);
      if (!avatarById[raw.id] &&
          avatars.length >= MAX_PEOPLE)
        return invalid("avatars-full", raw.id,
          raw.nowMs);
      var row = { id: raw.id, name: name, image: image,
        initials: initialsOf(name),
        color: PALETTE[hashOf(raw.id) %
          PALETTE.length],
        size: ["xs", "sm", "md", "lg", "xl"]
          .indexOf(raw.size) >= 0 ? raw.size : "md",
        shape: raw.shape === "rounded" ||
            raw.shape === "square" ? raw.shape
          : "circle",
        icon: typeof raw.icon === "string" &&
            ID_RE.test(raw.icon) ? raw.icon : "" };
      upsert(avatars, avatarById, row);
      return { ok: true, id: raw.id,
        initials: row.initials, color: row.color,
        intents: [] };
    }
    // setAvatarImage: sets the avatar image.
    function setAvatarImage(raw) {
      raw = isObj(raw) ? raw : {};
      var row = avatarById[raw.id];
      if (!row)
        return invalid("bad-avatar", raw.id, raw.nowMs);
      var image = cleanImageUri(raw.image);
      if (image === null)
        return invalid("bad-image", null, raw.nowMs);
      var from = row.image;
      row.image = image;
      var fallback = image ? "image" : "initials";
      return { ok: true, id: row.id, image: image,
        fallback: fallback,
        intents: [{ type: "avatar-image", id: row.id,
          image: image, from: from,
          fallback: fallback,
          atMs: num(raw.nowMs) }] };
    }

    // ---- presence ----
    function presenceOf(id) {
      var p = presence[id];
      return p ? p : { status: "offline",
        message: "", lastSeenMs: null, typing: false };
    }
    // setPresence: sets the presence.
    function setPresence(raw) {
      raw = isObj(raw) ? raw : {};
      if (!avatarById[raw.id] || !STATUSES[raw.status])
        return invalid("bad-presence", raw.id,
          raw.nowMs);
      var now = num(raw.nowMs);
      var before = presenceOf(raw.id);
      var next = { status: raw.status,
        message: cleanText(raw.message, 80),
        lastSeenMs: raw.status === "offline"
          ? before.lastSeenMs : now,
        typing: !!raw.typing &&
          raw.status !== "offline" };
      presence[raw.id] = next;
      var intents = [];
      if (before.status !== next.status ||
          before.message !== next.message) {
        stats.presenceChanges++;
        intents.push({ type: "presence-change",
          id: raw.id, status: next.status,
          from: before.status, message: next.message,
          via: "report", atMs: now });
      }
      return { ok: true, id: raw.id,
        status: next.status, typing: next.typing,
        intents: intents };
    }
    // Expiry on the caller clock: online/busy idle
    // past awayAfter -> away; away past
    // offlineAfter -> offline. Busy never expires
    // straight to offline in one tick.
    function tick(nowMs) {
      var now = num(nowMs);
      if (now === null)
        return { ok: false, error: "bad-clock",
          intents: [] };
      var intents = [];
      Object.keys(presence).sort()
        .forEach(function (id) {
          var p = presence[id];
          if (p.status === "offline" ||
              p.lastSeenMs === null) return;
          var idle = now - p.lastSeenMs;
          var next = null;
          if ((p.status === "online" ||
                p.status === "busy") &&
              idle >= awayAfterMs) next = "away";
          else if (p.status === "away" &&
              idle >= offlineAfterMs) next = "offline";
          if (!next) return;
          var from = p.status;
          p.status = next;
          p.typing = false;
          stats.expiries++;
          stats.presenceChanges++;
          intents.push({ type: "presence-change",
            id: id, status: next, from: from,
            message: p.message, via: "expiry",
            atMs: now });
        });
      return { ok: true, intents: intents };
    }

    // ---- avatar group ----
    function defineGroup(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0) ||
          !Array.isArray(raw.memberIds) ||
          !raw.memberIds.length ||
          raw.memberIds.length > MAX_MEMBERS)
        return invalid("bad-group", raw.id, raw.nowMs);
      var seen = Object.create(null), members = [];
      for (var i = 0; i < raw.memberIds.length; i++) {
        var id = raw.memberIds[i];
        if (!avatarById[id] || seen[id])
          return invalid("bad-group", id, raw.nowMs);
        seen[id] = true;
        members.push(id);
      }
      if (!groupById[raw.id] &&
          groups.length >= MAX_GROUPS)
        return invalid("groups-full", raw.id,
          raw.nowMs);
      var maxVisible = num(raw.maxVisible);
      var row = { id: raw.id, memberIds: members,
        maxVisible: maxVisible === null ? 5
          : clamp(Math.floor(maxVisible), 1, 20),
        label: cleanText(raw.label, 64) };
      upsert(groups, groupById, row);
      return { ok: true, id: raw.id,
        members: members.length, intents: [] };
    }
    // groupView: groups the view.
    function groupView(r) {
      var ordered = r.memberIds.slice()
        .sort(function (a, b) {
          var d = STATUS_RANK[presenceOf(a).status] -
            STATUS_RANK[presenceOf(b).status];
          return d !== 0 ? d
            : r.memberIds.indexOf(a) -
              r.memberIds.indexOf(b);
        });
      var shown = ordered.slice(0, r.maxVisible);
      var overflow = ordered.length - shown.length;
      return { id: r.id, label: r.label,
        memberIds: r.memberIds.slice(),
        shownIds: shown, overflow: overflow,
        overflowText: overflow ? "+" + overflow : "",
        maxVisible: r.maxVisible };
    }

    (Array.isArray(opts.avatars) ? opts.avatars : [])
      .forEach(defineAvatar);
    (Array.isArray(opts.badges) ? opts.badges : [])
      .forEach(defineBadge);
    (Array.isArray(opts.groups) ? opts.groups : [])
      .forEach(defineGroup);

    // view: builds the read-only view of the current state.
    // UI: badge avatar presence surface descriptor/view.
    function view() {
      return {
        badges: badges.map(function (r) {
          return { id: r.id, kind: r.kind,
            count: r.count, text: r.text,
            display: badgeDisplay(r),
            visible: badgeVisible(r),
            maxDisplay: r.maxDisplay, tone: r.tone,
            showZero: r.showZero, label: r.label };
        }),
        avatars: avatars.map(function (r) {
          var p = presenceOf(r.id);
          return { id: r.id, name: r.name,
            image: r.image, initials: r.initials,
            color: r.color, size: r.size,
            shape: r.shape, icon: r.icon,
            fallback: r.image ? "image" : "initials",
            presence: p.status,
            presenceMessage: p.message,
            typing: p.typing };
        }),
        groups: groups.map(groupView),
        awayAfterMs: awayAfterMs,
        offlineAfterMs: offlineAfterMs,
        stats: { badgeChanges: stats.badgeChanges,
          presenceChanges: stats.presenceChanges,
          expiries: stats.expiries,
          invalid: stats.invalid } };
    }
    return {
      defineBadge: defineBadge,
      updateBadge: updateBadge, clearBadge: clearBadge,
      defineAvatar: defineAvatar,
      setAvatarImage: setAvatarImage,
      setPresence: setPresence,
      defineGroup: defineGroup,
      tick: tick, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: badge avatar presence surface descriptor/view.
      descriptor: function () {
        var v = view(), kids = [];
        v.badges.forEach(function (b) {
          if (b.visible)
            kids.push({ kind: "badge", id: "badge:" +
              b.id, label: b.label || b.id,
              badge: b.display || "dot" });
        });
        v.avatars.slice(0, 12).forEach(function (a) {
          kids.push({ kind: "label",
            label: a.initials + " " + a.name +
              " (" + a.presence + ")" });
        });
        v.groups.forEach(function (g) {
          kids.push({ kind: "label",
            label: (g.label || g.id) + ": " +
              g.shownIds.length + " shown" +
              (g.overflowText
                ? " " + g.overflowText : "") });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No badges/avatars" });
        return { kind: "panel",
          id: "badge-avatar-presence",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          badges: badges.map(function (r) {
            return { id: r.id, kind: r.kind,
              count: r.count, text: r.text,
              maxDisplay: r.maxDisplay, tone: r.tone,
              showZero: r.showZero, label: r.label };
          }),
          avatars: avatars.map(function (r) {
            return { id: r.id, name: r.name,
              image: r.image, size: r.size,
              shape: r.shape, icon: r.icon };
          }),
          groups: groups.map(function (r) {
            return { id: r.id,
              memberIds: r.memberIds.slice(),
              maxVisible: r.maxVisible,
              label: r.label };
          }),
          awayAfterMs: awayAfterMs,
          offlineAfterMs: offlineAfterMs,
          // presence/typing never snapshot.
          stats: view().stats };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.badges) ||
            !Array.isArray(snap.avatars) ||
            !Array.isArray(snap.groups))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createBadgeAvatarPresence({
          badges: snap.badges, avatars: snap.avatars,
          groups: snap.groups,
          awayAfterMs: snap.awayAfterMs,
          offlineAfterMs: snap.offlineAfterMs });
        var fs = fresh.snapshot();
        badges = []; avatars = []; groups = [];
        badgeById = Object.create(null);
        avatarById = Object.create(null);
        groupById = Object.create(null);
        presence = Object.create(null);
        awayAfterMs = fs.awayAfterMs;
        offlineAfterMs = fs.offlineAfterMs;
        fs.avatars.forEach(defineAvatar);
        fs.badges.forEach(defineBadge);
        fs.groups.forEach(defineGroup);
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, badges: badges.length,
          avatars: avatars.length,
          groups: groups.length };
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
  return { createBadgeAvatarPresence:
    createBadgeAvatarPresence };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = BadgeAvatarPresence;
if (typeof globalThis !== "undefined")
  globalThis.BadgeAvatarPresence =
    BadgeAvatarPresence;
