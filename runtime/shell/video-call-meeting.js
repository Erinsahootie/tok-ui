// Video call / meeting model (tok-ui 0.99.79):
// pure JS, ES5, require()s nothing. Host seam
// only: no WebRTC, no camera/mic access, no
// network, no media rendering. The host owns
// signalling, devices and streams and reports
// roster/quality back; this model owns scheduling
// (recurrence expansion on the caller clock), the
// join plan (named as a plan), session state,
// the roster (roles, waiting room, raised hands,
// single screen-sharer, pin/spotlight), mute/
// video intents for the host, deterministic tile
// layout, capped chat, recording consent gating,
// and host-fed quality stats graded
// deterministically with an adaptation hint.
// Join passwords, passcodes and tokens are
// refused (vault ref only); chat snapshots only
// on keepChat opt-in, and a live session never
// restores live -- it names needsRejoin.
var VideoCallMeeting = (function () {
  var MAX_MEETINGS = 256, MAX_PARTICIPANTS = 256;
  var MAX_CHAT = 512, MAX_OCCURRENCES = 52;
  var ROLES = ["host", "cohost", "participant"];
  var LAYOUTS = ["grid", "speaker", "sidebar"];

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
    var keys = ["password", "passcode", "pin",
      "token", "apiKey", "secret", "authorization",
      "cookie", "joinToken"];
    for (var i = 0; i < keys.length; i++)
      if (raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null && raw[keys[i]] !== "")
        return keys[i];
    return null;
  }
  // checkJoinUrl: checks the join url.
  function checkJoinUrl(raw, why) {
    var url = oneLine(raw, 2048);
    var m = /^https:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i
      .exec(url);
    if (!m) { why.code = "bad-join-url"; return null; }
    if (m[1].indexOf("@") >= 0) {
      why.code = "url-credentials-refused";
      return null;
    }
    if (m[3]) {
      var parts = m[3].slice(1).split("&");
      var secret = ["password", "passcode", "token",
        "key", "secret", "auth", "pwd"];
      for (var i = 0; i < parts.length; i++) {
        var k = parts[i].split("=")[0].toLowerCase();
        if (secret.indexOf(k) >= 0) {
          why.code = "url-secret-refused";
          return null;
        }
      }
    }
    return url;
  }

  // createVideoCallMeeting: creates the video call meeting model with
  // validated state and intents.
  function createVideoCallMeeting(opts) {
    opts = isObj(opts) ? opts : {};
    var settings = {
      layout: LAYOUTS.indexOf(opts.layout) >= 0
        ? opts.layout : "grid",
      tilesPerPage: clamp(Math.floor(
        num(opts.tilesPerPage) || 12), 1, 49),
      joinMuted: opts.joinMuted !== false,
      joinVideoOff: !!opts.joinVideoOff,
      waitingRoomDefault: !!opts.waitingRoomDefault };
    var meetings = [], seq = 0;
    var session = null;
    var stats = { scheduled: 0, sessions: 0,
      rosterOps: 0, mediaOps: 0, chatOps: 0,
      invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "meeting-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findMeeting: finds the meeting.
    function findMeeting(id) {
      var found = null;
      meetings.forEach(function (m) {
        if (m.id === id) found = m;
      });
      return found;
    }
    // publicMeeting: returns the public meeting.
    function publicMeeting(m) {
      return { id: m.id, title: m.title,
        startMs: m.startMs, durationMinutes:
          m.durationMinutes, recurrence: m.recurrence,
        joinUrl: m.joinUrl, vaultRef: m.vaultRef,
        waitingRoom: m.waitingRoom, locked: m.locked,
        keepChat: m.keepChat,
        invitees: m.invitees.slice(),
        state: session && session.meetingId === m.id
          ? session.state : m.state };
    }
    // occurrences: returns the occurrences.
    function occurrences(m, fromMs, count) {
      var out = [];
      var step = m.recurrence === "daily"
        ? 86400000 : m.recurrence === "weekly"
        ? 604800000 : m.recurrence === "weekdays"
        ? 86400000 : 0;
      var t = m.startMs, guard = 0;
      while (out.length < count && guard < 1000) {
        guard++;
        var day = new Date(t).getUTCDay();
        var skip = m.recurrence === "weekdays" &&
          (day === 0 || day === 6);
        if (!skip && t >= fromMs) out.push(t);
        if (!step) break;
        t += step;
        if (out.length >= MAX_OCCURRENCES) break;
      }
      return out;
    }
    // schedule: schedules a callback on the host clock.
    function schedule(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "create";
      if (action === "list" || action === "upcoming") {
        var now = num(raw.nowMs) || 0;
        var upcoming = [];
        meetings.forEach(function (m) {
          occurrences(m, now, 4).forEach(
            function (t) {
              upcoming.push({ meetingId: m.id,
                title: m.title, startMs: t,
                durationMinutes: m.durationMinutes });
            });
        });
        upcoming.sort(function (a, b) {
          return a.startMs - b.startMs;
        });
        stats.scheduled++;
        return { ok: true, action: action,
          meetings: meetings.map(publicMeeting),
          upcoming: upcoming.slice(0, 50),
          intents: [{ type: "meeting-schedule",
            action: action, meetingId: null,
            meetings: meetings.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "cancel") {
        var victim = findMeeting(raw.meetingId);
        if (!victim)
          return invalid("unknown-meeting",
            raw.meetingId, raw.nowMs);
        if (session && session.meetingId === victim.id &&
            session.state === "live")
          return invalid("meeting-live", victim.id,
            raw.nowMs);
        meetings = meetings.filter(function (m) {
          return m.id !== victim.id;
        });
        stats.scheduled++;
        return { ok: true, action: action,
          meetingId: victim.id,
          intents: [{ type: "meeting-schedule",
            action: action, meetingId: victim.id,
            meetings: meetings.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "create")
        return invalid("bad-action", action, raw.nowMs);
      if (hasSecret(raw))
        return invalid("secret-refused", null,
          raw.nowMs);
      if (!oneLine(raw.title, 200))
        return invalid("bad-title", null, raw.nowMs);
      if (num(raw.startMs) === null)
        return invalid("bad-start", null, raw.nowMs);
      var why = {};
      var joinUrl = raw.joinUrl
        ? checkJoinUrl(raw.joinUrl, why) : null;
      if (raw.joinUrl && !joinUrl)
        return invalid(why.code, null, raw.nowMs);
      if (meetings.length >= MAX_MEETINGS)
        return invalid("too-many-meetings", null,
          raw.nowMs);
      var invitees = [];
      if (Array.isArray(raw.invitees))
        raw.invitees.slice(0, 100).forEach(
          function (v) {
            var name = oneLine(v, 200);
            if (name && invitees.indexOf(name) < 0)
              invitees.push(name);
          });
      seq++;
      var meeting = { id: "meet-" + seq,
        title: oneLine(raw.title, 200),
        startMs: Math.floor(raw.startMs),
        durationMinutes: clamp(Math.floor(
          num(raw.durationMinutes) || 60), 5, 1440),
        recurrence: ["none", "daily", "weekdays",
          "weekly"].indexOf(raw.recurrence) >= 0
          ? raw.recurrence : "none",
        joinUrl: joinUrl,
        vaultRef: oneLine(raw.vaultRef, 128) || null,
        waitingRoom: raw.waitingRoom !== undefined
          ? !!raw.waitingRoom
          : settings.waitingRoomDefault,
        locked: false, keepChat: !!raw.keepChat,
        invitees: invitees, state: "scheduled" };
      meetings.push(meeting);
      stats.scheduled++;
      return { ok: true, meeting: publicMeeting(meeting),
        occurrences: occurrences(meeting,
          meeting.startMs, 4),
        intents: [{ type: "meeting-schedule",
          action: action, meetingId: meeting.id,
          meetings: meetings.length,
          atMs: num(raw.nowMs) }] };
    }
    // newSession: returns the new session.
    function newSession(meeting, selfId, selfName) {
      return { meetingId: meeting.id, state: "joining",
        selfId: selfId, joinedAtMs: null,
        participants: [{ id: selfId, name: selfName,
          role: "host", muted: settings.joinMuted,
          videoOn: !settings.joinVideoOff,
          handRaised: false, sharing: false,
          speaking: false, pinned: false,
          admitted: true }],
        waiting: [], chat: [], sharerId: null,
        spotlightId: null, recording: false,
        recordingConsents: Object.create(null),
        quality: null, needsRejoin: false };
    }
    // findParticipant: finds the participant.
    function findParticipant(id) {
      if (!session) return null;
      var found = null;
      session.participants.forEach(function (p) {
        if (p.id === id) found = p;
      });
      return found;
    }
    // self: returns the self.
    function self() {
      return session ? findParticipant(session.selfId)
        : null;
    }
    // isModerator: reports whether the moderator condition holds.
    function isModerator(p) {
      return p && (p.role === "host" ||
        p.role === "cohost");
    }
    // sessionOp: returns the session op.
    function sessionOp(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action || "state";
      if (action === "join") {
        if (hasSecret(raw))
          return invalid("secret-refused", null,
            raw.nowMs);
        var meeting = findMeeting(raw.meetingId);
        if (!meeting)
          return invalid("unknown-meeting",
            raw.meetingId, raw.nowMs);
        if (session && session.state === "live")
          return invalid("already-in-meeting",
            session.meetingId, raw.nowMs);
        if (meeting.locked)
          return invalid("meeting-locked", meeting.id,
            raw.nowMs);
        var selfId = oneLine(raw.selfId, 64) || "self";
        session = newSession(meeting, selfId,
          oneLine(raw.selfName, 100) || "You");
        if (raw.role && ROLES.indexOf(raw.role) >= 0)
          session.participants[0].role = raw.role;
        session.state = "live";
        session.joinedAtMs = num(raw.nowMs);
        meeting.state = "live";
        stats.sessions++;
        return { ok: true, action: action,
          // A plan for the host, named as such: the
          // host runs signalling and devices.
          plan: { meetingId: meeting.id,
            joinUrl: meeting.joinUrl,
            vaultRef: meeting.vaultRef,
            joinMuted: settings.joinMuted,
            joinVideoOff: settings.joinVideoOff,
            waitingRoom: meeting.waitingRoom },
          session: sessionView(),
          intents: [{ type: "meeting-session",
            action: action, meetingId: meeting.id,
            state: "live", participants: 1,
            atMs: num(raw.nowMs) }] };
      }
      if (!session)
        return invalid("no-session", null, raw.nowMs);
      if (action === "leave" || action === "end") {
        var me = self();
        if (action === "end" && !isModerator(me))
          return invalid("not-moderator", session.selfId,
            raw.nowMs);
        var summary = summaryOf(raw.nowMs);
        var m2 = findMeeting(session.meetingId);
        if (m2) m2.state = action === "end"
          ? "ended" : "scheduled";
        session.state = action === "end"
          ? "ended" : "left";
        session.recording = false;
        stats.sessions++;
        var doneId = session.meetingId;
        var doneState = session.state;
        if (action === "leave") session = null;
        return { ok: true, action: action,
          summary: summary,
          intents: [{ type: "meeting-session",
            action: action, meetingId: doneId,
            state: doneState,
            participants: summary.participants,
            atMs: num(raw.nowMs) }] };
      }
      if (action === "summary") {
        stats.sessions++;
        return { ok: true, action: action,
          summary: summaryOf(raw.nowMs),
          session: sessionView(),
          intents: [{ type: "meeting-session",
            action: action,
            meetingId: session.meetingId,
            state: session.state,
            participants: session.participants.length,
            atMs: num(raw.nowMs) }] };
      }
      if (action !== "state")
        return invalid("bad-action", action, raw.nowMs);
      stats.sessions++;
      return { ok: true, action: action,
        session: sessionView(),
        intents: [{ type: "meeting-session",
          action: action, meetingId: session.meetingId,
          state: session.state,
          participants: session.participants.length,
          atMs: num(raw.nowMs) }] };
    }
    // summaryOf: returns the summary of.
    function summaryOf(nowMs) {
      if (!session) return null;
      return { meetingId: session.meetingId,
        participants: session.participants.length,
        waiting: session.waiting.length,
        chatMessages: session.chat.length,
        recording: session.recording,
        durationMs: session.joinedAtMs !== null &&
          num(nowMs) !== null
          ? Math.max(0, nowMs - session.joinedAtMs)
          : null,
        quality: session.quality };
    }
    // sessionView: returns the session view.
    function sessionView() {
      if (!session) return null;
      return { meetingId: session.meetingId,
        state: session.state, selfId: session.selfId,
        participants: clone(session.participants),
        waiting: clone(session.waiting),
        sharerId: session.sharerId,
        spotlightId: session.spotlightId,
        recording: session.recording,
        needsRejoin: session.needsRejoin,
        quality: session.quality,
        chat: clone(session.chat) };
    }
    // roster: returns the roster.
    function roster(raw) {
      raw = isObj(raw) ? raw : {};
      if (!session || session.state !== "live")
        return invalid("no-live-session", null,
          raw.nowMs);
      var action = raw.action || "list";
      var affected = 0;
      if (action === "host-report") {
        // Host-fed roster: validated wholesale, self
        // and roles preserved where ids match.
        if (!Array.isArray(raw.participants) ||
            raw.participants.length >
              MAX_PARTICIPANTS)
          return invalid("bad-roster", null, raw.nowMs);
        var next = [], seen = Object.create(null);
        for (var i = 0; i < raw.participants.length;
            i++) {
          var r = raw.participants[i];
          var id = isObj(r) ? oneLine(r.id, 64) : "";
          if (!id || seen[id])
            return invalid("bad-participant:" + i,
              null, raw.nowMs);
          seen[id] = true;
          var prev = findParticipant(id);
          next.push({ id: id,
            name: oneLine(r.name, 100) || id,
            role: ROLES.indexOf(r.role) >= 0
              ? r.role : prev ? prev.role
              : "participant",
            muted: r.muted !== undefined ? !!r.muted
              : prev ? prev.muted : true,
            videoOn: r.videoOn !== undefined
              ? !!r.videoOn
              : prev ? prev.videoOn : false,
            handRaised: prev ? prev.handRaised : false,
            sharing: prev ? prev.sharing : false,
            speaking: !!r.speaking,
            pinned: prev ? prev.pinned : false,
            admitted: true });
        }
        if (!seen[session.selfId])
          return invalid("self-missing-from-roster",
            session.selfId, raw.nowMs);
        session.participants = next;
        if (session.sharerId &&
            !findParticipant(session.sharerId))
          session.sharerId = null;
        affected = next.length;
      } else if (action === "knock") {
        var kid = oneLine(raw.participantId, 64);
        if (!kid || findParticipant(kid) ||
            session.waiting.filter(function (w) {
              return w.id === kid;
            }).length)
          return invalid("bad-knock", kid, raw.nowMs);
        var meeting = findMeeting(session.meetingId);
        if (meeting && meeting.locked)
          return invalid("meeting-locked", kid,
            raw.nowMs);
        if (meeting && meeting.waitingRoom) {
          session.waiting.push({ id: kid,
            name: oneLine(raw.name, 100) || kid,
            atMs: num(raw.nowMs) });
        } else {
          if (session.participants.length >=
              MAX_PARTICIPANTS)
            return invalid("meeting-full", kid,
              raw.nowMs);
          session.participants.push({ id: kid,
            name: oneLine(raw.name, 100) || kid,
            role: "participant", muted: true,
            videoOn: false, handRaised: false,
            sharing: false, speaking: false,
            pinned: false, admitted: true });
        }
        affected = 1;
      } else if (action === "admit" ||
          action === "deny") {
        if (!isModerator(self()))
          return invalid("not-moderator", session.selfId,
            raw.nowMs);
        var at = -1;
        session.waiting.forEach(function (w, i) {
          if (w.id === raw.participantId) at = i;
        });
        if (at < 0)
          return invalid("not-waiting",
            raw.participantId, raw.nowMs);
        var guest = session.waiting.splice(at, 1)[0];
        if (action === "admit") {
          if (session.participants.length >=
              MAX_PARTICIPANTS)
            return invalid("meeting-full", guest.id,
              raw.nowMs);
          session.participants.push({ id: guest.id,
            name: guest.name, role: "participant",
            muted: true, videoOn: false,
            handRaised: false, sharing: false,
            speaking: false, pinned: false,
            admitted: true });
        }
        affected = 1;
      } else if (action === "remove" ||
          action === "set-role" ||
          action === "mute-all") {
        if (!isModerator(self()))
          return invalid("not-moderator", session.selfId,
            raw.nowMs);
        if (action === "mute-all") {
          session.participants.forEach(function (p) {
            if (p.id !== session.selfId && !p.muted) {
              p.muted = true; affected++;
            }
          });
        } else {
          var target = findParticipant(
            raw.participantId);
          if (!target || target.id === session.selfId)
            return invalid("bad-participant",
              raw.participantId, raw.nowMs);
          if (action === "remove") {
            session.participants =
              session.participants.filter(function (p) {
                return p.id !== target.id;
              });
            if (session.sharerId === target.id)
              session.sharerId = null;
          } else {
            if (ROLES.indexOf(raw.role) < 0)
              return invalid("bad-role", raw.role,
                raw.nowMs);
            target.role = raw.role;
          }
          affected = 1;
        }
      } else if (action === "lock" ||
          action === "unlock") {
        if (!isModerator(self()))
          return invalid("not-moderator", session.selfId,
            raw.nowMs);
        var m3 = findMeeting(session.meetingId);
        if (m3) m3.locked = action === "lock";
        affected = 1;
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.rosterOps++;
      return { ok: true, action: action,
        affected: affected, session: sessionView(),
        intents: [{ type: "meeting-roster",
          action: action, affected: affected,
          participants: session.participants.length,
          waiting: session.waiting.length,
          atMs: num(raw.nowMs) }] };
    }
    // layoutTiles: lays out the tiles.
    function layoutTiles(page) {
      var ordered = session.participants.slice()
        .sort(function (a, b) {
          // rank: ranks.
          function rank(p) {
            if (p.id === session.sharerId) return 0;
            if (p.id === session.spotlightId) return 1;
            if (p.pinned) return 2;
            if (p.speaking) return 3;
            if (p.handRaised) return 4;
            return 5;
          }
          return rank(a) - rank(b) ||
            (a.name < b.name ? -1 :
              a.name > b.name ? 1 : 0);
        });
      var per = settings.layout === "speaker" ? 1
        : settings.tilesPerPage;
      var pages = Math.max(1,
        Math.ceil(ordered.length / per));
      var p = clamp(Math.floor(num(page) || 0), 0,
        pages - 1);
      var tiles = ordered.slice(p * per, p * per + per)
        .map(function (pt) {
          return { participantId: pt.id,
            name: pt.name, muted: pt.muted,
            videoOn: pt.videoOn,
            sharing: pt.id === session.sharerId,
            spotlight: pt.id === session.spotlightId,
            handRaised: pt.handRaised };
        });
      var cols = Math.ceil(Math.sqrt(tiles.length)) || 1;
      return { layout: settings.layout, page: p,
        pages: pages, cols: cols,
        rows: Math.ceil(tiles.length / cols) || 1,
        tiles: tiles };
    }
    // media: returns the media.
    function media(raw) {
      raw = isObj(raw) ? raw : {};
      if (!session || session.state !== "live")
        return invalid("no-live-session", null,
          raw.nowMs);
      var action = raw.action || "layout";
      var me = self();
      if (action === "mute" || action === "unmute" ||
          action === "video-on" ||
          action === "video-off" ||
          action === "raise-hand" ||
          action === "lower-hand") {
        if (action === "mute") me.muted = true;
        if (action === "unmute") me.muted = false;
        if (action === "video-on") me.videoOn = true;
        if (action === "video-off") me.videoOn = false;
        if (action === "raise-hand")
          me.handRaised = true;
        if (action === "lower-hand")
          me.handRaised = false;
      } else if (action === "share-start" ||
          action === "share-stop") {
        if (action === "share-start") {
          if (session.sharerId &&
              session.sharerId !== me.id)
            return invalid("already-sharing",
              session.sharerId, raw.nowMs);
          session.sharerId = me.id;
          me.sharing = true;
        } else {
          if (session.sharerId === me.id) {
            session.sharerId = null;
            me.sharing = false;
          }
        }
      } else if (action === "pin" ||
          action === "unpin" ||
          action === "spotlight") {
        var target = findParticipant(raw.participantId);
        if (!target)
          return invalid("unknown-participant",
            raw.participantId, raw.nowMs);
        if (action === "spotlight") {
          if (!isModerator(me))
            return invalid("not-moderator", me.id,
              raw.nowMs);
          session.spotlightId =
            session.spotlightId === target.id
              ? null : target.id;
        } else {
          target.pinned = action === "pin";
        }
      } else if (action === "set-layout") {
        if (LAYOUTS.indexOf(raw.layout) < 0)
          return invalid("bad-layout", raw.layout,
            raw.nowMs);
        settings.layout = raw.layout;
        if (num(raw.tilesPerPage) !== null)
          settings.tilesPerPage = clamp(Math.floor(
            raw.tilesPerPage), 1, 49);
      } else if (action === "record-start" ||
          action === "record-stop" ||
          action === "record-consent") {
        if (action === "record-consent") {
          var who = raw.participantId || me.id;
          if (!findParticipant(who))
            return invalid("unknown-participant", who,
              raw.nowMs);
          session.recordingConsents[who] =
            raw.consent !== false;
        } else if (action === "record-start") {
          if (!isModerator(me))
            return invalid("not-moderator", me.id,
              raw.nowMs);
          var missing = session.participants.filter(
            function (p) {
              return !session.recordingConsents[p.id];
            }).map(function (p) { return p.id; });
          if (missing.length)
            return { ok: false,
              error: "consent-missing",
              missing: missing,
              intents: [{ type: "meeting-invalid",
                code: "consent-missing",
                input: missing[0],
                atMs: num(raw.nowMs) }] };
          session.recording = true;
        } else {
          session.recording = false;
        }
      } else if (action === "quality") {
        var bitrate = num(raw.bitrateKbps);
        var loss = num(raw.packetLossPermille);
        var jitter = num(raw.jitterMs);
        var rtt = num(raw.rttMs);
        if (bitrate === null || bitrate < 0 ||
            loss === null || loss < 0 || loss > 1000 ||
            jitter === null || jitter < 0 ||
            rtt === null || rtt < 0)
          return invalid("bad-quality", null, raw.nowMs);
        // Deterministic grade: worst signal wins.
        var grade = "good";
        if (loss > 50 || jitter > 50 || rtt > 300 ||
            bitrate < 300) grade = "fair";
        if (loss > 150 || jitter > 100 || rtt > 600 ||
            bitrate < 100) grade = "poor";
        var hint = grade === "good" ? "keep"
          : grade === "fair" ? "reduce-resolution"
          : "audio-only-suggested";
        session.quality = { bitrateKbps:
            Math.floor(bitrate),
          packetLossPermille: Math.floor(loss),
          jitterMs: Math.floor(jitter),
          rttMs: Math.floor(rtt), grade: grade,
          hint: hint, atMs: num(raw.nowMs) };
      } else if (action !== "layout") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.mediaOps++;
      return { ok: true, action: action,
        layout: layoutTiles(raw.page),
        recording: session.recording,
        quality: session.quality,
        self: clone(me),
        intents: [{ type: "meeting-media",
          action: action,
          participantId: raw.participantId || me.id,
          muted: me.muted, videoOn: me.videoOn,
          sharing: session.sharerId === me.id,
          recording: session.recording,
          atMs: num(raw.nowMs) }] };
    }
    // chat: returns the chat.
    function chat(raw) {
      raw = isObj(raw) ? raw : {};
      if (!session || session.state !== "live")
        return invalid("no-live-session", null,
          raw.nowMs);
      var action = raw.action || "list";
      if (action === "send") {
        var text = cleanText(raw.text, 2000)
          .replace(/^\s+|\s+$/g, "");
        if (!text)
          return invalid("empty-message", null,
            raw.nowMs);
        if (hasSecret(raw))
          return invalid("secret-refused", null,
            raw.nowMs);
        seq++;
        session.chat.push({ id: "msg-" + seq,
          fromId: session.selfId,
          fromName: self().name, text: text,
          atMs: num(raw.nowMs) });
        if (session.chat.length > MAX_CHAT)
          session.chat = session.chat.slice(
            session.chat.length - MAX_CHAT);
      } else if (action === "host-message") {
        var sender = findParticipant(raw.fromId);
        if (!sender)
          return invalid("unknown-participant",
            raw.fromId, raw.nowMs);
        var text2 = cleanText(raw.text, 2000)
          .replace(/^\s+|\s+$/g, "");
        if (!text2)
          return invalid("empty-message", null,
            raw.nowMs);
        seq++;
        session.chat.push({ id: "msg-" + seq,
          fromId: sender.id, fromName: sender.name,
          text: text2, atMs: num(raw.nowMs) });
        if (session.chat.length > MAX_CHAT)
          session.chat = session.chat.slice(
            session.chat.length - MAX_CHAT);
      } else if (action === "react") {
        var kinds = ["thumbs-up", "clap", "heart",
          "laugh", "question"];
        if (kinds.indexOf(raw.kind) < 0)
          return invalid("bad-reaction", raw.kind,
            raw.nowMs);
        seq++;
        session.chat.push({ id: "msg-" + seq,
          fromId: session.selfId,
          fromName: self().name,
          text: "[" + raw.kind + "]",
          reaction: raw.kind, atMs: num(raw.nowMs) });
      } else if (action !== "list") {
        return invalid("bad-action", action, raw.nowMs);
      }
      stats.chatOps++;
      return { ok: true, action: action,
        messages: clone(session.chat),
        intents: [{ type: "meeting-chat",
          action: action,
          messages: session.chat.length,
          chars: action === "send"
            ? session.chat[session.chat.length - 1]
                .text.length : 0,
          atMs: num(raw.nowMs) }] };
    }
    return {
      schedule: schedule,
      sessionOp: sessionOp,
      roster: roster,
      media: media,
      chat: chat,
      // view: builds the read-only view of the current state.
      // UI: video call meeting surface descriptor/view.
      view: function () {
        return { meetings: meetings.map(publicMeeting),
          session: sessionView(),
          settings: clone(settings),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: video call meeting surface descriptor/view.
      descriptor: function () {
        return { kind: "panel",
          id: "video-call-meeting",
          children: [{ kind: "col", children: [
            { kind: "label", label: meetings.length +
              " meetings, " + (session
                ? session.state + " with " +
                  session.participants.length
                : "no session") }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var meeting = session
          ? findMeeting(session.meetingId) : null;
        return { version: 1,
          meetings: meetings.map(publicMeeting),
          // Live state never snapshots as live; chat
          // only on the meeting's keepChat opt-in.
          session: session ? {
            meetingId: session.meetingId,
            selfId: session.selfId,
            participants: clone(session.participants),
            chat: meeting && meeting.keepChat
              ? clone(session.chat) : [],
            chatKept: !!(meeting && meeting.keepChat)
          } : null,
          settings: clone(settings), seq: seq,
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.meetings) ||
            snap.meetings.length > MAX_MEETINGS)
          return { ok: false, error: "bad-snapshot" };
        var next = [];
        for (var i = 0; i < snap.meetings.length; i++) {
          var m = snap.meetings[i];
          if (!isObj(m) || !oneLine(m.id, 32) ||
              !oneLine(m.title, 200) ||
              num(m.startMs) === null)
            return { ok: false,
              error: "bad-snapshot" };
          var why = {};
          var joinUrl = m.joinUrl
            ? checkJoinUrl(m.joinUrl, why) : null;
          if (m.joinUrl && !joinUrl)
            return { ok: false,
              error: "bad-snapshot" };
          next.push({ id: oneLine(m.id, 32),
            title: oneLine(m.title, 200),
            startMs: Math.floor(m.startMs),
            durationMinutes: clamp(Math.floor(
              num(m.durationMinutes) || 60), 5, 1440),
            recurrence: ["none", "daily", "weekdays",
              "weekly"].indexOf(m.recurrence) >= 0
              ? m.recurrence : "none",
            joinUrl: joinUrl,
            vaultRef: oneLine(m.vaultRef, 128) || null,
            waitingRoom: !!m.waitingRoom,
            locked: !!m.locked,
            keepChat: !!m.keepChat,
            invitees: Array.isArray(m.invitees)
              ? m.invitees.slice(0, 100).map(
                  function (v) {
                    return oneLine(v, 200);
                  }).filter(Boolean) : [],
            state: "scheduled" });
        }
        meetings = next;
        session = null;
        var needsRejoin = false;
        if (isObj(snap.session) &&
            findMeeting(snap.session.meetingId)) {
          var m2 = findMeeting(snap.session.meetingId);
          session = newSession(m2,
            oneLine(snap.session.selfId, 64) || "self",
            "You");
          session.state = "ended";
          session.needsRejoin = true;
          needsRejoin = true;
          if (Array.isArray(snap.session.participants))
            session.participants =
              snap.session.participants.slice(0,
                MAX_PARTICIPANTS).filter(isObj).map(
                function (p) {
                  return { id: oneLine(p.id, 64),
                    name: oneLine(p.name, 100) || p.id,
                    role: ROLES.indexOf(p.role) >= 0
                      ? p.role : "participant",
                    muted: true, videoOn: false,
                    handRaised: false, sharing: false,
                    speaking: false,
                    pinned: !!p.pinned,
                    admitted: true };
                }).filter(function (p) {
                  return !!p.id;
                });
          if (m2.keepChat &&
              Array.isArray(snap.session.chat))
            session.chat = snap.session.chat.slice(
              0, MAX_CHAT).filter(isObj).map(
              function (c) {
                return { id: oneLine(c.id, 32) || "msg",
                  fromId: oneLine(c.fromId, 64),
                  fromName: oneLine(c.fromName, 100),
                  text: cleanText(c.text, 2000),
                  atMs: num(c.atMs) };
              });
        }
        if (isObj(snap.settings)) {
          settings.layout =
            LAYOUTS.indexOf(snap.settings.layout) >= 0
              ? snap.settings.layout : "grid";
          settings.tilesPerPage = clamp(Math.floor(
            num(snap.settings.tilesPerPage) || 12),
            1, 49);
          settings.joinMuted =
            snap.settings.joinMuted !== false;
          settings.joinVideoOff =
            !!snap.settings.joinVideoOff;
          settings.waitingRoomDefault =
            !!snap.settings.waitingRoomDefault;
        }
        seq = Math.max(0, Math.floor(num(snap.seq) || 0));
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, meetings: meetings.length,
          needsRejoin: needsRejoin,
          sessionState: session ? session.state : null };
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
  return { createVideoCallMeeting:
    createVideoCallMeeting };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VideoCallMeeting;
if (typeof globalThis !== "undefined")
  globalThis.VideoCallMeeting = VideoCallMeeting;
