// Whiteboard collaboration cursor model (tok-ui
// 0.99.56): pure JS, ES5, require()s nothing.
// NO SERVICE: this is the local state machine a
// host would feed from its own transport --
// participants/presence on the caller clock,
// per-participant cursors with sequence numbers
// (stale remote updates dropped by name),
// coalesced local cursor intents for the host to
// broadcast, follow mode, pan/zoom viewport,
// capped strokes/objects and short-lived object
// locks. Cursors, presence and follow never
// snapshot; strokes/objects/viewport do.
var WhiteboardCollaboration = (function () {
  var MAX_BOARDS = 4, MAX_PEOPLE = 32;
  var MAX_OBJECTS = 500, MAX_STROKES = 500;
  var MAX_POINTS = 1000, IDLE_MS = 30000;
  var AWAY_MS = 120000, LOCK_MS = 15000;
  var COALESCE_MS = 16;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var TOOLS = { select: 1, pen: 1, eraser: 1,
    sticky: 1, shape: 1, text: 1, laser: 1 };
  var OBJECT_KINDS = { sticky: 1, rect: 1,
    ellipse: 1, text: 1, line: 1, image: 1 };
  var PALETTE = ["#0339F8", "#8F00FF", "#00C2A8",
    "#FF8A00", "#E91E63", "#2E7D32", "#6A1B9A",
    "#00838F"];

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
  // round2: rounds a number to two decimal places.
  function round2(v) {
    return Math.round(v * 100) / 100;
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
  // colorFor: returns the color for.
  function colorFor(id) {
    var hash = 0;
    for (var i = 0; i < id.length; i++)
      hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
    return PALETTE[hash % PALETTE.length];
  }

  // createWhiteboardCollaboration: creates the whiteboard collaboration
  // model with validated state and intents.
  function createWhiteboardCollaboration(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var boards = [];
    var byId = Object.create(null);
    var stats = { joins: 0, cursors: 0,
      coalesced: 0, stale: 0, strokes: 0,
      objects: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "whiteboard-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // personOf: returns the person of.
    function personOf(b, id) {
      var found = null;
      b.people.forEach(function (p) {
        if (p.id === id) found = p;
      });
      return found;
    }
    // objectOf: returns the object of.
    function objectOf(b, id) {
      var found = null;
      b.objects.forEach(function (o) {
        if (o.id === id) found = o;
      });
      return found;
    }
    // strokeOf: returns the stroke of.
    function strokeOf(b, id) {
      var found = null;
      b.strokes.forEach(function (s) {
        if (s.id === id) found = s;
      });
      return found;
    }
    // cleanObject: returns the clean object.
    function cleanObject(raw, existing) {
      raw = isObj(raw) ? raw : {};
      var base = existing || {};
      var id = raw.id !== undefined ? raw.id : base.id;
      var kind = raw.kind !== undefined ? raw.kind
        : base.kind || "sticky";
      if (!ID_RE.test(id || "") ||
          !OBJECT_KINDS[kind]) return null;
      var x = num(raw.x) !== null ? raw.x
        : base.x !== undefined ? base.x : 0;
      var y = num(raw.y) !== null ? raw.y
        : base.y !== undefined ? base.y : 0;
      var w = num(raw.w) !== null ? raw.w
        : base.w !== undefined ? base.w : 160;
      var h = num(raw.h) !== null ? raw.h
        : base.h !== undefined ? base.h : 120;
      return { id: id, kind: kind,
        x: round2(clamp(x, -100000, 100000)),
        y: round2(clamp(y, -100000, 100000)),
        w: round2(clamp(w, 8, 4000)),
        h: round2(clamp(h, 8, 4000)),
        text: cleanText(raw.text !== undefined
          ? raw.text : base.text, 500),
        color: /^#[0-9a-fA-F]{6}$/.test(
          raw.color || "") ? raw.color.toUpperCase()
          : base.color || "#0339F8",
        authorId: ID_RE.test(raw.authorId || "")
          ? raw.authorId : base.authorId || null };
    }
    // cleanStroke: returns the clean stroke.
    function cleanStroke(b, raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          !Array.isArray(raw.points) ||
          !raw.points.length ||
          raw.points.length > MAX_POINTS) return null;
      var points = [];
      for (var i = 0; i < raw.points.length; i++) {
        var pt = raw.points[i];
        var x = Array.isArray(pt) ? num(pt[0])
          : isObj(pt) ? num(pt.x) : null;
        var y = Array.isArray(pt) ? num(pt[1])
          : isObj(pt) ? num(pt.y) : null;
        if (x === null || y === null) return null;
        var last = points[points.length - 1];
        // Drop exact repeats: a still pen is one
        // point, not a thousand.
        if (!last || last[0] !== round2(x) ||
            last[1] !== round2(y))
          points.push([round2(clamp(x, -100000,
            100000)), round2(clamp(y, -100000,
            100000))]);
      }
      var bounds = null;
      points.forEach(function (pt) {
        if (!bounds)
          bounds = { x: pt[0], y: pt[1], w: 0, h: 0 };
        else {
          var x2 = Math.max(bounds.x + bounds.w, pt[0]);
          var y2 = Math.max(bounds.y + bounds.h, pt[1]);
          bounds.x = Math.min(bounds.x, pt[0]);
          bounds.y = Math.min(bounds.y, pt[1]);
          bounds.w = round2(x2 - bounds.x);
          bounds.h = round2(y2 - bounds.y);
        }
      });
      return { id: raw.id, points: points,
        bounds: bounds,
        color: /^#[0-9a-fA-F]{6}$/.test(
          raw.color || "") ? raw.color.toUpperCase()
          : "#0339F8",
        width: clamp(num(raw.width) === null ? 3
          : raw.width, 1, 64),
        authorId: ID_RE.test(raw.authorId || "")
          ? raw.authorId : null };
    }
    // defineBoard: returns the define board.
    function defineBoard(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-board", raw.id, raw.nowMs);
      if (!byId[raw.id] && boards.length >= MAX_BOARDS)
        return invalid("boards-full", raw.id,
          raw.nowMs);
      var vp = isObj(raw.viewport) ? raw.viewport : {};
      var b = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        localId: ID_RE.test(raw.localId || "")
          ? raw.localId : null,
        people: [], objects: [], strokes: [],
        locks: Object.create(null),
        viewport: {
          x: round2(clamp(num(vp.x) || 0,
            -100000, 100000)),
          y: round2(clamp(num(vp.y) || 0,
            -100000, 100000)),
          zoom: clamp(num(vp.zoom) === null ? 1
            : vp.zoom, 0.1, 8) },
        followId: null, lastCursorAtMs: null };
      var objects = Array.isArray(raw.objects)
        ? raw.objects : [];
      var strokes = Array.isArray(raw.strokes)
        ? raw.strokes : [];
      if (objects.length > MAX_OBJECTS ||
          strokes.length > MAX_STROKES)
        return invalid("bad-board", raw.id, raw.nowMs);
      for (var i = 0; i < objects.length; i++) {
        var o = cleanObject(objects[i], null);
        if (!o || objectOf(b, o.id))
          return invalid("bad-object",
            isObj(objects[i]) ? objects[i].id : null,
            raw.nowMs);
        b.objects.push(o);
      }
      for (var j = 0; j < strokes.length; j++) {
        var s = cleanStroke(b, strokes[j]);
        if (!s || strokeOf(b, s.id))
          return invalid("bad-stroke",
            isObj(strokes[j]) ? strokes[j].id : null,
            raw.nowMs);
        b.strokes.push(s);
      }
      if (byId[b.id]) {
        for (var k = 0; k < boards.length; k++)
          if (boards[k].id === b.id) boards[k] = b;
      } else boards.push(b);
      byId[b.id] = b;
      return { ok: true, id: b.id,
        objects: b.objects.length, intents: [] };
    }
    // boardOf: returns the board of.
    function boardOf(raw) {
      return byId[isObj(raw) ? raw.boardId : null];
    }
    // presenceIntent: returns the presence intent.
    function presenceIntent(b, p, action, nowMs) {
      return { type: "whiteboard-presence",
        boardId: b.id, participantId: p.id,
        action: action, status: p.status,
        color: p.color, atMs: num(nowMs) };
    }
    // join: joins.
    function join(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      if (!b || !ID_RE.test(raw.participantId || "") ||
          hasSecret(raw, 0))
        return invalid("bad-participant",
          raw.participantId, raw.nowMs);
      var existing = personOf(b, raw.participantId);
      if (!existing && b.people.length >= MAX_PEOPLE)
        return invalid("board-full",
          raw.participantId, raw.nowMs);
      var p = existing || { id: raw.participantId,
        cursor: null, seq: 0, tool: "select" };
      p.name = cleanText(raw.name, 64) || p.id;
      p.color = /^#[0-9a-fA-F]{6}$/.test(
        raw.color || "") ? raw.color.toUpperCase()
        : p.color || colorFor(p.id);
      p.status = "active";
      p.lastSeenMs = num(raw.nowMs);
      if (!existing) b.people.push(p);
      if (raw.local) b.localId = p.id;
      stats.joins++;
      return { ok: true, boardId: b.id,
        participantId: p.id, color: p.color,
        intents: [presenceIntent(b, p,
          ["join", "rejoin"][existing ? 1 : 0], raw.nowMs)] };
    }
    // leave: leaves.
    function leave(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var p = b ? personOf(b, raw.participantId)
        : null;
      if (!b || !p) return invalid("bad-participant",
        raw.participantId, raw.nowMs);
      b.people.splice(b.people.indexOf(p), 1);
      Object.keys(b.locks).forEach(function (id) {
        if (b.locks[id].participantId === p.id)
          delete b.locks[id];
      });
      if (b.followId === p.id) b.followId = null;
      p.status = "left";
      return { ok: true, boardId: b.id,
        participantId: p.id,
        intents: [presenceIntent(b, p, "leave",
          raw.nowMs)] };
    }
    // Caller clock drives idle/away + lock expiry;
    // transitions are intents, silence is not.
    function tick(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var now = num(raw.nowMs);
      if (!b || now === null)
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var intents = [];
      b.people.forEach(function (p) {
        if (p.lastSeenMs === null) return;
        var idleFor = now - p.lastSeenMs;
        var status = idleFor >= AWAY_MS ? "away"
          : idleFor >= IDLE_MS ? "idle" : "active";
        if (status !== p.status) {
          p.status = status;
          intents.push(presenceIntent(b, p, status,
            now));
        }
      });
      Object.keys(b.locks).forEach(function (id) {
        if (b.locks[id].expiresMs <= now)
          delete b.locks[id];
      });
      return { ok: true, boardId: b.id,
        intents: intents };
    }
    // moveCursor: moves the cursor by a delta, clamped to the list.
    function moveCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var p = b ? personOf(b, raw.participantId)
        : null;
      if (!b || !p || num(raw.x) === null ||
          num(raw.y) === null)
        return invalid("bad-cursor",
          raw.participantId, raw.nowMs);
      var tool = TOOLS[raw.tool] ? raw.tool : p.tool;
      var x = round2(clamp(raw.x, -100000, 100000));
      var y = round2(clamp(raw.y, -100000, 100000));
      var now = num(raw.nowMs);
      // Remote updates carry the sender's sequence;
      // anything not newer is stale and dropped.
      if (num(raw.seq) !== null) {
        if (raw.seq <= p.seq) {
          stats.stale++;
          return { ok: true, boardId: b.id,
            participantId: p.id, stale: true,
            seq: p.seq, intents: [] };
        }
        p.seq = Math.floor(raw.seq);
      } else p.seq++;
      var prev = p.cursor;
      // Local cursor intents coalesce: a host
      // broadcasting at pointer rate would flood
      // its transport for sub-pixel moves.
      var isLocal = b.localId === p.id &&
        raw.remote !== true;
      if (isLocal && prev && now !== null &&
          b.lastCursorAtMs !== null &&
          now - b.lastCursorAtMs < COALESCE_MS &&
          Math.abs(x - prev.x) < 2 &&
          Math.abs(y - prev.y) < 2 &&
          tool === p.tool) {
        stats.coalesced++;
        p.cursor = { x: x, y: y };
        return { ok: true, boardId: b.id,
          participantId: p.id, coalesced: true,
          seq: p.seq, intents: [] };
      }
      p.cursor = { x: x, y: y };
      p.tool = tool;
      p.status = "active";
      if (now !== null) p.lastSeenMs = now;
      if (isLocal) b.lastCursorAtMs = now;
      stats.cursors++;
      // Following centres the viewport on them.
      if (b.followId === p.id && !isLocal) {
        b.viewport.x = round2(x);
        b.viewport.y = round2(y);
      }
      return { ok: true, boardId: b.id,
        participantId: p.id, x: x, y: y,
        seq: p.seq,
        intents: [{ type: "whiteboard-cursor",
          boardId: b.id, participantId: p.id,
          x: x, y: y, tool: tool, seq: p.seq,
          atMs: now }] };
    }
    // One smoothing step toward the reported cursor
    // for paint; pure maths, mutates nothing.
    function smoothedCursor(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var p = b ? personOf(b, raw.participantId)
        : null;
      if (!p || !p.cursor || num(raw.fromX) === null ||
          num(raw.fromY) === null)
        return { ok: false, error: "bad-cursor" };
      var t = clamp(num(raw.t) === null ? 0.35
        : raw.t, 0, 1);
      return { ok: true,
        x: round2(raw.fromX +
          (p.cursor.x - raw.fromX) * t),
        y: round2(raw.fromY +
          (p.cursor.y - raw.fromY) * t) };
    }
    // setViewport: sets the viewport.
    function setViewport(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      if (!b) return invalid("bad-board", raw.boardId,
        raw.nowMs);
      if (num(raw.x) !== null)
        b.viewport.x = round2(clamp(raw.x,
          -100000, 100000));
      if (num(raw.y) !== null)
        b.viewport.y = round2(clamp(raw.y,
          -100000, 100000));
      if (num(raw.zoom) !== null)
        b.viewport.zoom = clamp(raw.zoom, 0.1, 8);
      if (raw.followId !== undefined) {
        if (raw.followId !== null &&
            !personOf(b, raw.followId))
          return invalid("bad-participant",
            raw.followId, raw.nowMs);
        b.followId = raw.followId;
        var followed = personOf(b, b.followId);
        if (followed && followed.cursor) {
          b.viewport.x = followed.cursor.x;
          b.viewport.y = followed.cursor.y;
        }
      }
      return { ok: true, boardId: b.id,
        viewport: clone(b.viewport),
        followId: b.followId,
        intents: [{ type: "whiteboard-viewport",
          boardId: b.id, x: b.viewport.x,
          y: b.viewport.y, zoom: b.viewport.zoom,
          followId: b.followId,
          atMs: num(raw.nowMs) }] };
    }
    // lockObject: locks the object.
    function lockObject(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var o = b ? objectOf(b, raw.objectId) : null;
      var now = num(raw.nowMs);
      if (!b || !o || !personOf(b, raw.participantId))
        return invalid("bad-object", raw.objectId,
          raw.nowMs);
      var held = b.locks[o.id];
      if (held && held.participantId !==
            raw.participantId &&
          (now === null || held.expiresMs > now))
        return { ok: false, blocked: true,
          error: "locked", boardId: b.id,
          objectId: o.id,
          lockedBy: held.participantId,
          intents: [{ type: "whiteboard-object",
            boardId: b.id, objectId: o.id,
            action: "lock-blocked", kind: o.kind,
            participantId: raw.participantId,
            atMs: now }] };
      b.locks[o.id] = {
        participantId: raw.participantId,
        expiresMs: now === null ? LOCK_MS
          : now + LOCK_MS };
      return { ok: true, boardId: b.id,
        objectId: o.id,
        expiresMs: b.locks[o.id].expiresMs,
        intents: [{ type: "whiteboard-object",
          boardId: b.id, objectId: o.id,
          action: "lock", kind: o.kind,
          participantId: raw.participantId,
          atMs: now }] };
    }
    // unlockObject: unlocks the object.
    function unlockObject(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var o = b ? objectOf(b, raw.objectId) : null;
      if (!b || !o) return invalid("bad-object",
        raw.objectId, raw.nowMs);
      var held = b.locks[o.id];
      if (held && held.participantId !==
          raw.participantId)
        return { ok: false, blocked: true,
          error: "locked", boardId: b.id,
          objectId: o.id,
          lockedBy: held.participantId, intents: [] };
      delete b.locks[o.id];
      return { ok: true, boardId: b.id,
        objectId: o.id,
        intents: [{ type: "whiteboard-object",
          boardId: b.id, objectId: o.id,
          action: "unlock", kind: o.kind,
          participantId: raw.participantId || null,
          atMs: num(raw.nowMs) }] };
    }
    // addObject: adds the object.
    function addObject(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      if (!b || hasSecret(raw, 0))
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var existing = objectOf(b, raw.id);
      var o = cleanObject(raw, existing);
      if (!o) return invalid("bad-object", raw.id,
        raw.nowMs);
      if (!existing &&
          b.objects.length >= MAX_OBJECTS)
        return invalid("objects-full", raw.id,
          raw.nowMs);
      var held = b.locks[o.id];
      var now = num(raw.nowMs);
      if (existing && held && raw.participantId &&
          held.participantId !== raw.participantId &&
          (now === null || held.expiresMs > now))
        return { ok: false, blocked: true,
          error: "locked", boardId: b.id,
          objectId: o.id,
          lockedBy: held.participantId,
          intents: [{ type: "whiteboard-object",
            boardId: b.id, objectId: o.id,
            action: "lock-blocked", kind: o.kind,
            participantId: raw.participantId,
            atMs: now }] };
      if (existing)
        b.objects[b.objects.indexOf(existing)] = o;
      else b.objects.push(o);
      stats.objects++;
      return { ok: true, boardId: b.id,
        objectId: o.id, x: o.x, y: o.y,
        intents: [{ type: "whiteboard-object",
          boardId: b.id, objectId: o.id,
          action: ["add", "update"][existing ? 1 : 0],
          kind: o.kind,
          participantId: raw.participantId || null,
          atMs: now }] };
    }
    // removeObject: removes the object.
    function removeObject(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var o = b ? objectOf(b, raw.objectId) : null;
      if (!b || !o) return invalid("bad-object",
        raw.objectId, raw.nowMs);
      b.objects.splice(b.objects.indexOf(o), 1);
      delete b.locks[o.id];
      stats.objects++;
      return { ok: true, boardId: b.id,
        objectId: o.id,
        intents: [{ type: "whiteboard-object",
          boardId: b.id, objectId: o.id,
          action: "remove", kind: o.kind,
          participantId: raw.participantId || null,
          atMs: num(raw.nowMs) }] };
    }
    // addStroke: adds the stroke.
    function addStroke(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      if (!b || hasSecret(raw, 0))
        return invalid("bad-board", raw.boardId,
          raw.nowMs);
      var s = cleanStroke(b, raw);
      if (!s || strokeOf(b, s.id))
        return invalid("bad-stroke", raw.id,
          raw.nowMs);
      if (b.strokes.length >= MAX_STROKES)
        return invalid("strokes-full", raw.id,
          raw.nowMs);
      b.strokes.push(s);
      stats.strokes++;
      return { ok: true, boardId: b.id,
        strokeId: s.id, points: s.points.length,
        bounds: clone(s.bounds),
        intents: [{ type: "whiteboard-stroke",
          boardId: b.id, strokeId: s.id,
          action: "add", points: s.points.length,
          bounds: clone(s.bounds),
          participantId: s.authorId,
          atMs: num(raw.nowMs) }] };
    }
    // removeStroke: removes the stroke.
    function removeStroke(raw) {
      raw = isObj(raw) ? raw : {};
      var b = boardOf(raw);
      var s = b ? strokeOf(b, raw.strokeId) : null;
      if (!b || !s) return invalid("bad-stroke",
        raw.strokeId, raw.nowMs);
      b.strokes.splice(b.strokes.indexOf(s), 1);
      stats.strokes++;
      return { ok: true, boardId: b.id,
        strokeId: s.id,
        intents: [{ type: "whiteboard-stroke",
          boardId: b.id, strokeId: s.id,
          action: "remove", points: s.points.length,
          bounds: clone(s.bounds),
          participantId: raw.participantId || null,
          atMs: num(raw.nowMs) }] };
    }
    // boardView: returns the board view.
    function boardView(b) {
      return { id: b.id, label: b.label,
        localId: b.localId, followId: b.followId,
        viewport: clone(b.viewport),
        people: b.people.map(function (p) {
          return { id: p.id, name: p.name,
            color: p.color, status: p.status,
            tool: p.tool, seq: p.seq,
            cursor: clone(p.cursor),
            lastSeenMs: p.lastSeenMs,
            local: b.localId === p.id };
        }).sort(function (a, c) {
          return a.id < c.id ? -1 : 1;
        }),
        objects: b.objects.map(function (o) {
          var copy = clone(o);
          copy.lockedBy = b.locks[o.id]
            ? b.locks[o.id].participantId : null;
          return copy;
        }),
        strokes: clone(b.strokes),
        totalObjects: b.objects.length,
        totalStrokes: b.strokes.length };
    }

    (Array.isArray(opts.boards)
      ? opts.boards : []).forEach(defineBoard);

    // view: builds the read-only view of the current state.
    // UI: whiteboard collaboration surface descriptor/view.
    function view() {
      return { boards: boards.map(boardView),
        stats: clone(stats) };
    }
    return {
      defineBoard: defineBoard, join: join,
      leave: leave, tick: tick,
      moveCursor: moveCursor,
      smoothedCursor: smoothedCursor,
      setViewport: setViewport,
      lockObject: lockObject,
      unlockObject: unlockObject,
      addObject: addObject,
      updateObject: addObject,
      removeObject: removeObject,
      addStroke: addStroke,
      removeStroke: removeStroke, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: whiteboard collaboration surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().boards.forEach(function (b) {
          kids.push({ kind: "label",
            label: b.label + ": " + b.people.length +
              " here, " + b.totalObjects +
              " objects" });
          b.people.slice(0, 8).forEach(function (p) {
            kids.push({ kind: "button",
              id: "person:" + b.id + ":" + p.id,
              label: p.name + " (" + p.status + ")",
              icon: "star", ghost: true });
          });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No boards" });
        return { kind: "panel",
          id: "whiteboard-collaboration",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          boards: boards.map(function (b) {
            return { id: b.id, label: b.label,
              localId: b.localId,
              viewport: clone(b.viewport),
              objects: clone(b.objects),
              strokes: clone(b.strokes) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.boards))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createWhiteboardCollaboration();
        snap.boards.slice(0, MAX_BOARDS)
          .forEach(function (b) {
            if (isObj(b)) fresh.defineBoard(b);
          });
        var fs = fresh.snapshot();
        boards = [];
        byId = Object.create(null);
        fs.boards.forEach(function (b) {
          defineBoard(b);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, boards: boards.length };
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
  return { createWhiteboardCollaboration:
    createWhiteboardCollaboration };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WhiteboardCollaboration;
if (typeof globalThis !== "undefined")
  globalThis.WhiteboardCollaboration =
    WhiteboardCollaboration;
