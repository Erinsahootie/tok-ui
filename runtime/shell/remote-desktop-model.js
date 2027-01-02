// Remote desktop / sharing model (rustos UI R59):
// pure JS, ES5. Two sides: sharing this machine
// (enable/view-only/approval policy, incoming session
// requests approved with a permission subset that can
// never exceed what was asked, expiry and idle
// timeouts, invite seam) and connecting out (saved
// hosts, connect/disconnect/reconnect state,
// clipboard and file-transfer gates). The host owns
// the transport, capture, input injection and
// authentication: this model emits remote-* intents
// and never sees a password, pairing code, invite
// code or session key -- secret-shaped fields are
// refused outright, addresses carrying credentials
// (user@host, scheme://user:pass@) are refused, and
// invites are host-generated, only their expiry is
// tracked here. Sharing restores OFF and sessions
// never restore: a snapshot can never resurrect a
// live share. Deterministic: callers pass nowMs,
// nothing reads a clock, validation never throws,
// caps explicit. Undo/redo covers settings and saved
// hosts, never session approvals.
var RemoteDesktopModel = (function () {
  var MAX_HOSTS = 128, MAX_SESSIONS = 64;
  var MAX_HISTORY = 200, MAX_UNDO = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_ADDR = 255;
  var PROTOCOLS = ["rdp", "vnc", "spice", "ssh",
    "other"];
  var DEFAULT_PORTS = { rdp: 3389, vnc: 5900,
    spice: 5930, ssh: 22, other: 0 };
  var PERMISSIONS = ["view", "control", "clipboard",
    "file-transfer", "audio"];
  var INCOMING_STATES = ["pending", "active",
    "denied", "ended", "expired"];
  var OUTGOING_STATES = ["idle", "connecting",
    "connected", "reconnecting", "disconnected",
    "failed"];
  var QUALITIES = ["auto", "low", "balanced",
    "high", "lossless"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "sshkey", "pairingcode", "invitecode", "code",
    "token", "accesstoken", "refreshtoken",
    "sessiontoken", "sessionkey", "apikey",
    "credential", "credentials", "pin", "otp",
    "totp", "seed", "salt", "recoverycode",
    "biometric", "fingerprint"];
  var MAX_TRANSFER_BYTES = 2147483648; // 2 GiB

  // clean: returns trimmed, control-character-free text capped in
  // length, or null.
  function clean(s, cap) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\x00-\x1f\x7f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s ? s.slice(0, cap) : null;
  }
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v) {
    return (typeof v === "number" && isFinite(v)) ?
      v : null;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  // inList: reports whether a value is in an allowed list.
  function inList(list, v) {
    return list.indexOf(v) >= 0;
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // fieldKey: returns the normalised key used to spot secret fields.
  function fieldKey(k) {
    return String(k).toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  }
  // secretFieldIn: reports whether an object carries a secret-named
  // field.
  function secretFieldIn(raw, depth) {
    if (!raw || typeof raw !== "object") return null;
    depth = depth || 0;
    if (depth > 6) return null;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      var v = raw[keys[i]];
      if (SECRET_FIELDS.indexOf(fieldKey(keys[i])) >= 0 &&
          v !== undefined && v !== null)
        return keys[i];
      if (v && typeof v === "object") {
        var nested = secretFieldIn(v, depth + 1);
        if (nested) return nested;
      }
    }
    return null;
  }
  // validId: reports whether an id is well-formed.
  function validId(id) {
    return typeof id === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(id);
  }
  // Hostname, IPv4, or bracketed/bare IPv6. Anything
  // carrying credentials, a scheme, a path or spaces
  // is refused: authentication is the host's job.
  function cleanAddress(a) {
    if (typeof a !== "string") return null;
    a = a.trim();
    if (!a || a.length > MAX_ADDR) return null;
    if (/[\s\/\\@:?#]/.test(a.replace(
        /^\[[0-9A-Fa-f:]+\]$/, "")) &&
        !/^[0-9A-Fa-f:]+$/.test(a)) return null;
    if (/^[0-9A-Fa-f:]+$/.test(a) &&
        a.indexOf(":") >= 0) {
      // Bare IPv6: hex groups only, at least one :: or
      // seven colons worth of structure is the host's
      // resolver problem; shape-check lightly.
      if (!/^[0-9A-Fa-f]{0,4}(:[0-9A-Fa-f]{0,4}){2,7}$/
          .test(a)) return null;
      return a.toLowerCase();
    }
    if (/^\[[0-9A-Fa-f:]+\]$/.test(a))
      return a.slice(1, -1).toLowerCase();
    var hostRe = new RegExp("^[A-Za-z0-9]" +
      "([A-Za-z0-9-]*[A-Za-z0-9])?" +
      "(\\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)*$");
    if (!hostRe.test(a)) return null;
    return a.toLowerCase();
  }
  // cleanPermissions: returns the clean permissions.
  function cleanPermissions(raw) {
    if (!Array.isArray(raw)) return null;
    var out = [];
    raw.forEach(function (p) {
      if (inList(PERMISSIONS, p) &&
          out.indexOf(p) < 0) out.push(p);
    });
    return out;
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return { sharingEnabled: false, viewOnly: true,
      requireApproval: true, allowClipboard: false,
      allowFileTransfer: false, allowAudio: false,
      maxSessions: 2, approvalTimeoutMs: 60000,
      idleTimeoutMs: 1800000, inviteTtlMs: 600000,
      defaultQuality: "auto",
      outgoingClipboard: false };
  }
  // validateSettings: validates a settings object, returning an error or
  // null.
  function validateSettings(raw, base) {
    var s = clone(base || defaultSettings());
    var errors = [];
    if (!raw || typeof raw !== "object")
      return { settings: s, errors: ["bad-settings"] };
    if (secretFieldIn(raw))
      return { settings: s, errors: ["secret-field"] };
    var ranges = { maxSessions: [1, 16],
      approvalTimeoutMs: [5000, 3600000],
      idleTimeoutMs: [60000, 86400000],
      inviteTtlMs: [60000, 86400000] };
    Object.keys(ranges).forEach(function (k) {
      if (raw[k] === undefined) return;
      var n = num(raw[k]);
      if (n === null) { errors.push("bad-" + k); return; }
      s[k] = clamp(Math.round(n), ranges[k][0],
        ranges[k][1]);
    });
    if (raw.defaultQuality !== undefined) {
      if (!inList(QUALITIES, raw.defaultQuality))
        errors.push("bad-defaultQuality");
      else s.defaultQuality = raw.defaultQuality;
    }
    ["sharingEnabled", "viewOnly", "requireApproval",
     "allowClipboard", "allowFileTransfer",
     "allowAudio", "outgoingClipboard"]
      .forEach(function (k) {
        if (raw[k] !== undefined) s[k] = !!raw[k];
      });
    return { settings: s, errors: errors };
  }
  // validateHost: validates the host.
  function validateHost(raw, errors) {
    if (!raw || typeof raw !== "object") {
      errors.push("bad-host");
      return null;
    }
    if (secretFieldIn(raw)) {
      errors.push("secret-field");
      return null;
    }
    if (!validId(raw.id)) {
      errors.push("bad-host-id");
      return null;
    }
    var name = clean(raw.name, MAX_NAME);
    if (!name) {
      errors.push("bad-host-name:" + raw.id);
      return null;
    }
    var address = cleanAddress(raw.address);
    if (!address) {
      errors.push("bad-address:" + raw.id);
      return null;
    }
    var protocol = inList(PROTOCOLS, raw.protocol) ?
      raw.protocol : "rdp";
    var port = num(raw.port);
    if (port === null)
      port = DEFAULT_PORTS[protocol];
    if (port < 1 || port > 65535) {
      errors.push("bad-port:" + raw.id);
      return null;
    }
    var username = clean(raw.username, MAX_NAME);
    if (username && /[\s@:]/.test(username)) {
      errors.push("bad-username:" + raw.id);
      return null;
    }
    return { id: raw.id, name: name,
      address: address, protocol: protocol,
      port: Math.round(port), username: username,
      favorite: !!raw.favorite,
      viewOnly: !!raw.viewOnly,
      quality: inList(QUALITIES, raw.quality) ?
        raw.quality : "auto",
      lastConnectedMs: raw.lastConnectedMs ===
        undefined || raw.lastConnectedMs === null ?
        null : Math.round(num(raw.lastConnectedMs) || 0),
      connectCount: Math.max(0, Math.round(
        num(raw.connectCount) || 0)) };
  }

  // createRemoteDesktop: creates the remote desktop model with validated
  // state and intents.
  function createRemoteDesktop(opts) {
    opts = opts || {};
    var settings = validateSettings(
      opts.settings || {}, defaultSettings()).settings;
    var hosts = [];
    var incoming = [];
    var outgoing = null; // {hostId, state, sinceMs,
                         //  error, reconnects}
    var invite = null;   // {expiresMs} only, no code
    var history = [];
    var listeners = [];
    var undoStack = [], redoStack = [];
    var seq = 0;

    // emit: notifies subscribers of a state change.
    function emit(type, detail) {
      var ev = { type: type, detail: detail || null };
      listeners.slice(0).forEach(function (fn) {
        try { fn(ev); } catch (e) { /* listener */ }
      });
    }
    // record: records an entry or event.
    function record(action, subjectId, error, atMs) {
      history.push({ id: "hist-" + (++seq),
        action: action, subjectId: subjectId || null,
        error: clean(error, MAX_NAME),
        atMs: Math.round(num(atMs) || 0) });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    // hostById: returns the host by id.
    function hostById(id) {
      for (var i = 0; i < hosts.length; i++)
        if (hosts[i].id === id) return hosts[i];
      return null;
    }
    // sessionById: returns the session by id.
    function sessionById(id) {
      for (var i = 0; i < incoming.length; i++)
        if (incoming[i].id === id) return incoming[i];
      return null;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push({ settings: clone(settings),
        hosts: clone(hosts) });
      if (undoStack.length > MAX_UNDO)
        undoStack.shift();
      redoStack = [];
    }
    // activeIncoming: returns the active incoming.
    function activeIncoming() {
      return incoming.filter(function (s) {
        return s.state === "active";
      });
    }
    // policyPermissions: returns the policy permissions.
    function policyPermissions() {
      var perms = ["view"];
      if (!settings.viewOnly) perms.push("control");
      if (settings.allowClipboard)
        perms.push("clipboard");
      if (settings.allowFileTransfer)
        perms.push("file-transfer");
      if (settings.allowAudio) perms.push("audio");
      return perms;
    }
    // endSession: ends the session.
    function endSession(session, state, action,
        nowMs) {
      session.state = state;
      session.endedMs = Math.round(num(nowMs) || 0);
      record(action, session.id, null, nowMs);
      emit("remote-session", clone(session));
    }

    var model = {
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch, nowMs) {
        var v = validateSettings(patch || {}, settings);
        if (v.errors.length)
          return { ok: false, errors: v.errors };
        pushUndo();
        var wasEnabled = settings.sharingEnabled;
        settings = v.settings;
        var intents = [];
        if (wasEnabled && !settings.sharingEnabled) {
          // Turning sharing off ends everything and
          // kills any outstanding invite.
          incoming.forEach(function (s) {
            if (s.state === "pending" ||
                s.state === "active")
              endSession(s, "ended",
                "session-ended-sharing-off", nowMs);
          });
          invite = null;
          intents.push({ type: "remote-sharing-stop" });
        } else if (!wasEnabled &&
            settings.sharingEnabled) {
          intents.push({ type: "remote-sharing-start",
            viewOnly: settings.viewOnly,
            requireApproval: settings.requireApproval,
            permissions: policyPermissions() });
        }
        emit("remote-settings", clone(settings));
        return { ok: true, settings: clone(settings),
          intents: intents };
      },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length) return { ok: false };
        redoStack.push({ settings: clone(settings),
          hosts: clone(hosts) });
        var prev = undoStack.pop();
        settings = prev.settings;
        hosts = prev.hosts;
        // Undo never re-enables sharing by itself.
        settings.sharingEnabled = false;
        emit("remote-restore", null);
        return { ok: true };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length) return { ok: false };
        undoStack.push({ settings: clone(settings),
          hosts: clone(hosts) });
        var next = redoStack.pop();
        settings = next.settings;
        hosts = next.hosts;
        settings.sharingEnabled = false;
        emit("remote-restore", null);
        return { ok: true };
      },
      policyPermissions: policyPermissions,

      // ---- sharing (incoming) ----
      requestInvite: function (nowMs) {
        if (!settings.sharingEnabled)
          return { ok: false, error: "sharing-off" };
        var now = Math.round(num(nowMs) || 0);
        invite = { createdMs: now,
          expiresMs: now + settings.inviteTtlMs };
        record("invite-requested", null, null, nowMs);
        // The code itself is host-generated and shown
        // by the host; it never enters this model.
        return { ok: true, invite: clone(invite),
          intent: { type: "remote-invite-create",
            expiresMs: invite.expiresMs,
            permissions: policyPermissions() } };
      },
      // revokeInvite: revokes the invite.
      revokeInvite: function (nowMs) {
        if (!invite)
          return { ok: false, error: "no-invite" };
        invite = null;
        record("invite-revoked", null, null, nowMs);
        return { ok: true,
          intent: { type: "remote-invite-revoke" } };
      },
      // invite: invites.
      invite: function (nowMs) {
        if (!invite) return null;
        var now = num(nowMs);
        return { createdMs: invite.createdMs,
          expiresMs: invite.expiresMs,
          expired: now !== null &&
            now >= invite.expiresMs };
      },
      // reportIncomingRequest: reports the incoming request.
      reportIncomingRequest: function (raw, nowMs) {
        if (!raw || typeof raw !== "object" ||
            secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        if (!settings.sharingEnabled)
          return { ok: false, error: "sharing-off" };
        if (!validId(raw.id))
          return { ok: false, error: "bad-session-id" };
        if (sessionById(raw.id))
          return { ok: false,
            error: "duplicate-session" };
        if (incoming.length >= MAX_SESSIONS)
          incoming = incoming.filter(function (s) {
            return s.state === "pending" ||
              s.state === "active";
          });
        if (incoming.length >= MAX_SESSIONS)
          return { ok: false, error: "too-many" };
        var requested = cleanPermissions(
          raw.requestedPermissions);
        if (!requested || !requested.length)
          requested = ["view"];
        if (requested.indexOf("view") < 0)
          requested.unshift("view");
        var now = Math.round(num(nowMs) || 0);
        var session = { id: raw.id,
          peerName: clean(raw.peerName, MAX_NAME) ||
            "Unknown",
          device: clean(raw.device, MAX_NAME),
          requestedPermissions: requested,
          grantedPermissions: null,
          state: "pending", requestedMs: now,
          startedMs: null, endedMs: null,
          lastActivityMs: now };
        incoming.push(session);
        record("session-requested", raw.id, null,
          nowMs);
        emit("remote-session", clone(session));
        var result = { ok: true,
          session: clone(session),
          needsApproval: settings.requireApproval };
        if (!settings.requireApproval) {
          var approved = model.approveSession(raw.id,
            null, nowMs);
          result.autoApproved = approved.ok;
          result.session = approved.session ||
            result.session;
          result.intent = approved.intent || null;
          if (!approved.ok)
            result.error = approved.error;
        }
        return result;
      },
      // approveSession: approves the session.
      approveSession: function (id, granted, nowMs) {
        var s = sessionById(id);
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (s.state !== "pending")
          return { ok: false,
            error: "bad-state:" + s.state };
        if (!settings.sharingEnabled)
          return { ok: false, error: "sharing-off" };
        if (activeIncoming().length >=
            settings.maxSessions)
          return { ok: false, error: "session-limit" };
        var policy = policyPermissions();
        var want = granted === null ||
          granted === undefined ?
          s.requestedPermissions.slice(0) :
          cleanPermissions(granted);
        if (!want || !want.length)
          return { ok: false,
            error: "bad-permissions" };
        // Granted = requested n policy n chosen. A
        // permission nobody asked for, or policy
        // forbids, can never be granted here.
        var effective = want.filter(function (p) {
          return s.requestedPermissions.indexOf(p) >= 0 &&
            policy.indexOf(p) >= 0;
        });
        if (effective.indexOf("view") < 0)
          return { ok: false,
            error: "view-not-granted" };
        s.grantedPermissions = effective;
        s.state = "active";
        s.startedMs = Math.round(num(nowMs) || 0);
        s.lastActivityMs = s.startedMs;
        record("session-approved", id, null, nowMs);
        emit("remote-session", clone(s));
        return { ok: true, session: clone(s),
          intent: { type: "remote-session-approve",
            sessionId: id, permissions: effective } };
      },
      // denySession: denies the session.
      denySession: function (id, nowMs) {
        var s = sessionById(id);
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (s.state !== "pending")
          return { ok: false,
            error: "bad-state:" + s.state };
        endSession(s, "denied", "session-denied",
          nowMs);
        return { ok: true, session: clone(s),
          intent: { type: "remote-session-deny",
            sessionId: id } };
      },
      // endIncomingSession: ends the incoming session.
      endIncomingSession: function (id, nowMs) {
        var s = sessionById(id);
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (s.state !== "active" &&
            s.state !== "pending")
          return { ok: false,
            error: "bad-state:" + s.state };
        endSession(s, "ended", "session-ended", nowMs);
        return { ok: true, session: clone(s),
          intent: { type: "remote-session-end",
            sessionId: id } };
      },
      // reportSessionActivity: reports the session activity.
      reportSessionActivity: function (id, nowMs) {
        var s = sessionById(id);
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (s.state !== "active")
          return { ok: false,
            error: "bad-state:" + s.state };
        s.lastActivityMs =
          Math.round(num(nowMs) || 0);
        return { ok: true };
      },
      // incomingSessions: returns the incoming sessions.
      incomingSessions: function () {
        return clone(incoming);
      },
      // tick: advances time-based state to the caller-supplied time.
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var events = [];
        incoming.forEach(function (s) {
          if (s.state === "pending" &&
              now - s.requestedMs >=
                settings.approvalTimeoutMs) {
            endSession(s, "expired",
              "session-expired", now);
            events.push({ type: "remote-session-deny",
              sessionId: s.id, reason: "expired" });
          } else if (s.state === "active" &&
              now - s.lastActivityMs >=
                settings.idleTimeoutMs) {
            endSession(s, "ended",
              "session-idle-ended", now);
            events.push({ type: "remote-session-end",
              sessionId: s.id, reason: "idle" });
          }
        });
        if (invite && now >= invite.expiresMs) {
          invite = null;
          record("invite-expired", null, null, now);
          events.push({
            type: "remote-invite-revoke",
            reason: "expired" });
        }
        return { ok: true, intents: events };
      },

      // ---- connecting out ----
      addHost: function (raw, nowMs) {
        var errors = [];
        var h = validateHost(raw, errors);
        if (!h || errors.length)
          return { ok: false,
            error: errors[0] || "bad-host",
            errors: errors };
        if (hostById(h.id))
          return { ok: false, error: "duplicate-host" };
        if (hosts.length >= MAX_HOSTS)
          return { ok: false, error: "too-many" };
        var dupe = hosts.filter(function (x) {
          return x.address === h.address &&
            x.port === h.port &&
            x.protocol === h.protocol;
        })[0];
        if (dupe)
          return { ok: false, error: "duplicate-host",
            existingId: dupe.id };
        pushUndo();
        hosts.push(h);
        record("host-added", h.id, null, nowMs);
        emit("remote-host", clone(h));
        return { ok: true, host: clone(h) };
      },
      // patchHost: returns the patch host.
      patchHost: function (id, patch, nowMs) {
        var h = hostById(id);
        if (!h) return { ok: false,
          error: "unknown-host" };
        if (!patch || typeof patch !== "object" ||
            secretFieldIn(patch))
          return { ok: false, error: "secret-field" };
        var merged = clone(h);
        Object.keys(patch).forEach(function (k) {
          if (k !== "id") merged[k] = patch[k];
        });
        var errors = [];
        var next = validateHost(merged, errors);
        if (!next || errors.length)
          return { ok: false,
            error: errors[0] || "bad-host",
            errors: errors };
        pushUndo();
        hosts[hosts.indexOf(h)] = next;
        record("host-patched", id, null, nowMs);
        emit("remote-host", clone(next));
        return { ok: true, host: clone(next) };
      },
      // removeHost: removes the host.
      removeHost: function (id, nowMs) {
        var h = hostById(id);
        if (!h) return { ok: false,
          error: "unknown-host" };
        if (outgoing && outgoing.hostId === id &&
            (outgoing.state === "connected" ||
             outgoing.state === "connecting" ||
             outgoing.state === "reconnecting"))
          return { ok: false, error: "host-in-use" };
        pushUndo();
        hosts.splice(hosts.indexOf(h), 1);
        record("host-removed", id, null, nowMs);
        emit("remote-host", { id: id, removed: true });
        return { ok: true };
      },
      // hosts: returns the hosts.
      hosts: function (query) {
        query = query || {};
        var out = hosts.filter(function (h) {
          if (query.favorite && !h.favorite)
            return false;
          if (query.protocol &&
              h.protocol !== query.protocol)
            return false;
          if (query.text) {
            var t = String(query.text).toLowerCase();
            var hay = (h.id + " " + h.name + " " +
              h.address).toLowerCase();
            if (hay.indexOf(t) < 0) return false;
          }
          return true;
        }).map(clone);
        out.sort(function (a, b) {
          if (a.favorite !== b.favorite)
            return a.favorite ? -1 : 1;
          var la = a.lastConnectedMs || 0;
          var lb = b.lastConnectedMs || 0;
          if (la !== lb) return lb - la;
          return a.name < b.name ? -1 : 1;
        });
        return out;
      },
      // host: returns the host.
      host: function (id) {
        var h = hostById(id);
        return h ? clone(h) : null;
      },
      // requestConnect: requests the connect.
      requestConnect: function (id, nowMs) {
        var h = hostById(id);
        if (!h) return { ok: false,
          error: "unknown-host" };
        if (outgoing &&
            (outgoing.state === "connecting" ||
             outgoing.state === "connected" ||
             outgoing.state === "reconnecting"))
          return { ok: false,
            error: "already-connected",
            hostId: outgoing.hostId };
        outgoing = { hostId: id, state: "connecting",
          sinceMs: Math.round(num(nowMs) || 0),
          error: null, reconnects: 0 };
        record("connect-requested", id, null, nowMs);
        emit("remote-outgoing", clone(outgoing));
        // Authentication is a host prompt; no
        // credential is requested or stored here.
        return { ok: true, outgoing: clone(outgoing),
          intent: { type: "remote-connect",
            hostId: id, address: h.address,
            port: h.port, protocol: h.protocol,
            username: h.username,
            viewOnly: h.viewOnly,
            quality: h.quality === "auto" ?
              settings.defaultQuality : h.quality,
            clipboard: settings.outgoingClipboard,
            credentialSetup: "host-prompt" } };
      },
      // reportOutgoing: reports the outgoing.
      reportOutgoing: function (raw, nowMs) {
        raw = raw || {};
        if (secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        if (!outgoing)
          return { ok: false, error: "not-connecting" };
        if (!inList(OUTGOING_STATES, raw.state) ||
            raw.state === "idle")
          return { ok: false, error: "bad-state" };
        if (raw.state === "reconnecting")
          outgoing.reconnects++;
        outgoing.state = raw.state;
        outgoing.error = raw.state === "failed" ?
          clean(raw.error, MAX_NAME) : null;
        if (raw.state === "connected") {
          var h = hostById(outgoing.hostId);
          if (h) {
            h.lastConnectedMs =
              Math.round(num(nowMs) || 0);
            h.connectCount++;
          }
        }
        record("outgoing-" + raw.state,
          outgoing.hostId, outgoing.error, nowMs);
        emit("remote-outgoing", clone(outgoing));
        return { ok: true, outgoing: clone(outgoing) };
      },
      // requestDisconnect: requests the disconnect.
      requestDisconnect: function (nowMs) {
        if (!outgoing ||
            outgoing.state === "disconnected" ||
            outgoing.state === "failed")
          return { ok: false, error: "not-connected" };
        var hostId = outgoing.hostId;
        outgoing.state = "disconnected";
        outgoing.error = null;
        record("disconnect-requested", hostId, null,
          nowMs);
        emit("remote-outgoing", clone(outgoing));
        return { ok: true, outgoing: clone(outgoing),
          intent: { type: "remote-disconnect",
            hostId: hostId } };
      },
      // outgoing: returns the outgoing.
      outgoing: function () {
        return outgoing ? clone(outgoing) : null;
      },
      // requestClipboardSync: requests the clipboard sync.
      requestClipboardSync: function (direction,
          nowMs) {
        if (!outgoing || outgoing.state !== "connected")
          return { ok: false, error: "not-connected" };
        if (!settings.outgoingClipboard)
          return { ok: false,
            error: "clipboard-disabled" };
        if (direction !== "to-remote" &&
            direction !== "from-remote")
          return { ok: false, error: "bad-direction" };
        // Content moves host-to-host; the model only
        // authorises the direction.
        record("clipboard-sync", outgoing.hostId, null,
          nowMs);
        return { ok: true,
          intent: { type: "remote-clipboard-sync",
            hostId: outgoing.hostId,
            direction: direction } };
      },
      // requestFileTransfer: requests the file transfer.
      requestFileTransfer: function (opts, nowMs) {
        opts = opts || {};
        if (secretFieldIn(opts))
          return { ok: false, error: "secret-field" };
        if (!outgoing || outgoing.state !== "connected")
          return { ok: false, error: "not-connected" };
        var h = hostById(outgoing.hostId);
        if (h && h.viewOnly)
          return { ok: false, error: "view-only" };
        if (opts.direction !== "upload" &&
            opts.direction !== "download")
          return { ok: false, error: "bad-direction" };
        var size = num(opts.sizeBytes);
        if (size === null || size < 0)
          return { ok: false, error: "bad-size" };
        if (size > MAX_TRANSFER_BYTES)
          return { ok: false, error: "too-large",
            capBytes: MAX_TRANSFER_BYTES };
        var name = clean(opts.fileName, MAX_NAME);
        if (!name || name.indexOf("/") >= 0 ||
            name.indexOf("\\") >= 0)
          return { ok: false, error: "bad-file-name" };
        record("file-transfer-" + opts.direction,
          outgoing.hostId, null, nowMs);
        return { ok: true,
          intent: { type: "remote-file-transfer",
            hostId: outgoing.hostId,
            direction: opts.direction,
            fileName: name,
            sizeBytes: Math.round(size) } };
      },
      // requestSendKeys: requests the send keys.
      requestSendKeys: function (chord, nowMs) {
        if (!outgoing || outgoing.state !== "connected")
          return { ok: false, error: "not-connected" };
        var h = hostById(outgoing.hostId);
        if (h && h.viewOnly)
          return { ok: false, error: "view-only" };
        var allowed = ["ctrl-alt-del", "alt-tab",
          "super", "ctrl-esc", "print-screen"];
        if (!inList(allowed, chord))
          return { ok: false, error: "bad-chord" };
        record("send-keys", outgoing.hostId, null,
          nowMs);
        return { ok: true,
          intent: { type: "remote-send-keys",
            hostId: outgoing.hostId, chord: chord } };
      },

      // health: returns a health summary of the model state.
      health: function (nowMs) {
        var issues = [];
        var score = 100;
        if (settings.sharingEnabled) {
          if (!settings.requireApproval) {
            issues.push({ kind: "no-approval" });
            score -= 30;
          }
          if (!settings.viewOnly) {
            issues.push({ kind: "control-allowed" });
            score -= 15;
          }
          if (settings.allowClipboard) {
            issues.push({ kind: "clipboard-allowed" });
            score -= 10;
          }
          if (settings.allowFileTransfer) {
            issues.push({
              kind: "file-transfer-allowed" });
            score -= 10;
          }
          var active = activeIncoming().length;
          if (active) {
            issues.push({ kind: "sessions-active",
              count: active });
            score -= Math.min(20, active * 5);
          }
          if (invite && num(nowMs) !== null &&
              nowMs < invite.expiresMs) {
            issues.push({ kind: "invite-outstanding" });
            score -= 5;
          }
        }
        if (outgoing && outgoing.state === "failed") {
          issues.push({ kind: "outgoing-failed",
            error: outgoing.error });
          score -= 10;
        }
        return { score: clamp(score, 0, 100),
          issues: issues,
          sharingEnabled: settings.sharingEnabled,
          activeSessions: activeIncoming().length,
          pendingSessions: incoming.filter(
            function (s) {
              return s.state === "pending";
            }).length };
      },
      // history: returns the change history.
      history: function () { return clone(history); },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, settings: clone(settings),
          hosts: clone(hosts),
          history: clone(history), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            secretFieldIn(snap))
          return { ok: false,
            errors: ["bad-snapshot"] };
        var errors = [];
        var sv = validateSettings(snap.settings || {},
          defaultSettings());
        if (sv.errors.length)
          errors = errors.concat(sv.errors);
        var nextHosts = [];
        var seen = {};
        (Array.isArray(snap.hosts) ?
          snap.hosts.slice(0, MAX_HOSTS) : [])
          .forEach(function (raw) {
            var h = validateHost(raw, errors);
            if (!h) return;
            if (seen[h.id]) {
              errors.push("duplicate-host:" + h.id);
              return;
            }
            seen[h.id] = true;
            nextHosts.push(h);
          });
        var nextHistory = [];
        (Array.isArray(snap.history) ?
          snap.history.slice(0, MAX_HISTORY) : [])
          .forEach(function (raw, i) {
            if (!raw || !clean(raw.action, MAX_NAME)) {
              errors.push("bad-history:" + i);
              return;
            }
            nextHistory.push({
              id: validId(raw.id) ? raw.id :
                "hist-r" + i,
              action: clean(raw.action, MAX_NAME),
              subjectId: validId(raw.subjectId) ?
                raw.subjectId : null,
              error: clean(raw.error, MAX_NAME),
              atMs: Math.round(num(raw.atMs) || 0) });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        settings = sv.settings;
        // A snapshot never resurrects a live share or
        // a session: sharing restores off, sessions
        // and invites are gone.
        settings.sharingEnabled = false;
        hosts = nextHosts;
        incoming = [];
        outgoing = null;
        invite = null;
        history = nextHistory;
        seq = Math.max(seq,
          Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        record("restore", null, null, nowMs);
        emit("remote-restore", null);
        return { ok: true, errors: [] };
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

  return { createRemoteDesktop: createRemoteDesktop,
    PROTOCOLS: PROTOCOLS.slice(0),
    PERMISSIONS: PERMISSIONS.slice(0),
    QUALITIES: QUALITIES.slice(0),
    cleanAddress: cleanAddress };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = RemoteDesktopModel;
if (typeof globalThis !== "undefined")
  globalThis.RemoteDesktopModel =
    RemoteDesktopModel;
