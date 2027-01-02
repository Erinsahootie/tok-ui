// Users / accounts model (rustos UI R55): pure JS,
// ES5. METADATA ONLY, NO CREDENTIALS, ever: this
// model holds host-reported account metadata
// (username, display name, kind, groups, auth
// methods present, password set/age flags, 2FA
// flag, lock/disabled state), live sessions,
// account policy, and an audit log of model actions.
// Secret-shaped fields -- password, password hash,
// PIN, token, biometric template, recovery code,
// anything credential-shaped -- are refused outright
// on every door, including snapshot restore, so a
// secret can never enter, be stored, or be echoed.
// Creating an account or changing a password is an
// intent with credentialSetup:"host-prompt": the
// host collects secrets itself, behind its own
// verifier (R11 seam), and reports back only
// success/metadata. The model never authenticates
// anyone and never claims to. Deterministic:
// callers pass nowMs, nothing reads a clock,
// validation never throws, caps explicit. Snapshot
// keeps users/groups/policy/audit; sessions and
// pending operations never restore, a bad restore
// rolls back. Undo/redo covers policy only --
// account operations are host actions, not undoable
// here, and the model says so.
var UsersAccountsModel = (function () {
  var MAX_USERS = 64, MAX_GROUPS = 64;
  var MAX_SESSIONS = 32, MAX_AUDIT = 200;
  var MAX_PENDING = 16, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120;
  var KINDS = ["admin", "standard", "guest", "system"];
  var AUTH_METHODS = ["password", "pin", "biometric",
    "smartcard", "security-key"];
  var SESSION_STATES = ["active", "locked", "idle"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "passhash", "newpassword", "oldpassword",
    "currentpassword", "secret", "secretkey",
    "privatekey", "key", "token", "accesstoken",
    "refreshtoken", "sessiontoken", "apikey",
    "credential", "credentials", "pin", "otp",
    "totp", "seed", "salt", "recoverycode",
    "biometric", "biometrictemplate", "fingerprint",
    "fingerprinttemplate", "facetemplate",
    "answer", "securityanswer"];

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
  // validUsername: reports whether it is valid the username.
  function validUsername(name) {
    return typeof name === "string" &&
      /^[a-z_][a-z0-9_-]{0,31}$/.test(name);
  }
  // defaultPolicy: returns the default policy.
  function defaultPolicy() {
    return { guestEnabled: false,
      autologinUserId: null,
      passwordMinLength: 12,
      passwordExpiryDays: 0, // 0 = never expires
      lockoutThreshold: 5,
      lockoutMinutes: 15,
      sessionIdleLockMinutes: 15,
      requireTwoFactorForAdmins: false };
  }
  // validatePolicy: validates the policy.
  function validatePolicy(raw, prior, users) {
    raw = raw || {};
    var next = clone(prior);
    ["guestEnabled", "requireTwoFactorForAdmins"]
      .forEach(function (k) {
        if (raw[k] !== undefined) next[k] = !!raw[k];
      });
    if (raw.autologinUserId !== undefined) {
      if (raw.autologinUserId === null)
        next.autologinUserId = null;
      else {
        var target = null;
        (users || []).forEach(function (u) {
          if (u.id === raw.autologinUserId) target = u;
        });
        if (!target)
          return { error: "unknown-autologin-user" };
        if (target.disabled || target.locked)
          return { error: "autologin-user-unavailable" };
        if (target.kind === "system")
          return { error: "autologin-system-user" };
        next.autologinUserId = target.id;
      }
    }
    var ranges = [["passwordMinLength", 8, 128],
      ["passwordExpiryDays", 0, 3650],
      ["lockoutThreshold", 0, 100],
      ["lockoutMinutes", 0, 10080],
      ["sessionIdleLockMinutes", 0, 10080]];
    for (var i = 0; i < ranges.length; i++) {
      var k = ranges[i][0];
      if (raw[k] !== undefined) {
        var v = num(raw[k]);
        if (v === null || v < ranges[i][1] ||
            v > ranges[i][2])
          return { error: "bad-" + k };
        next[k] = Math.round(v);
      }
    }
    return { policy: next };
  }

  // createUsers: creates the users model with validated state and
  // intents.
  function createUsers(opts) {
    opts = opts || {};
    var users = []; // host-reported metadata
    var groups = []; // host-reported
    var sessions = []; // host-reported, ephemeral
    var currentUserId = null;
    var policy = defaultPolicy();
    var pending = []; // create/delete awaiting host
    var audit = [];
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            users: users.length,
            sessions: sessions.length,
            currentUserId: currentUserId });
        } catch (e) { /* host listener bug */ }
      }
    }
    // userById: returns the user by id.
    function userById(id) {
      var found = null;
      users.forEach(function (u) {
        if (u.id === id) found = u;
      });
      return found;
    }
    // userByName: returns the user by name.
    function userByName(username) {
      var found = null;
      users.forEach(function (u) {
        if (u.username === username) found = u;
      });
      return found;
    }
    // groupById: groups the by id.
    function groupById(id) {
      var found = null;
      groups.forEach(function (g) {
        if (g.id === id) found = g;
      });
      return found;
    }
    // admins: returns the admins.
    function admins() {
      return users.filter(function (u) {
        return u.kind === "admin" && !u.disabled;
      });
    }
    // logAudit: logs the audit.
    function logAudit(action, userId, nowMs, detail) {
      seq++;
      audit.push({ id: "audit-" + seq, action: action,
        userId: userId || null,
        detail: clean(detail, MAX_NAME),
        atMs: Math.round(num(nowMs) || 0) });
      if (audit.length > MAX_AUDIT)
        audit = audit.slice(-MAX_AUDIT);
    }
    // userView: returns the user view.
    function userView(u, nowMs) {
      var v = clone(u);
      v.isCurrent = u.id === currentUserId;
      v.hasSession = sessions.some(function (s) {
        return s.userId === u.id;
      });
      v.passwordExpired = policy.passwordExpiryDays > 0 &&
        u.passwordAgeDays !== null &&
        u.passwordAgeDays > policy.passwordExpiryDays;
      v.needsTwoFactor = policy
        .requireTwoFactorForAdmins &&
        u.kind === "admin" && !u.twoFactorEnabled;
      return v;
    }
    // validateUser: validates the user.
    function validateUser(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      if (!validUsername(raw.username))
        return { error: "bad-username" };
      var display = clean(raw.displayName, MAX_NAME) ||
        raw.username;
      if (!inList(KINDS, raw.kind))
        return { error: "bad-kind" };
      var uid = raw.uid === undefined || raw.uid === null ?
        null : num(raw.uid);
      if (raw.uid !== undefined && raw.uid !== null &&
          (uid === null || uid < 0 || uid > 4294967295))
        return { error: "bad-uid" };
      var methods = [];
      var rawMethods = raw.authMethods || [];
      if (!(rawMethods instanceof Array) ||
          rawMethods.length > AUTH_METHODS.length)
        return { error: "bad-auth-methods" };
      for (var i = 0; i < rawMethods.length; i++) {
        if (!inList(AUTH_METHODS, rawMethods[i]))
          return { error: "bad-auth-methods" };
        if (methods.indexOf(rawMethods[i]) < 0)
          methods.push(rawMethods[i]);
      }
      var userGroups = [];
      var rawGroups = raw.groups || [];
      if (!(rawGroups instanceof Array) ||
          rawGroups.length > MAX_GROUPS)
        return { error: "bad-groups" };
      for (var g = 0; g < rawGroups.length; g++) {
        if (!validId(rawGroups[g]))
          return { error: "bad-groups" };
        if (userGroups.indexOf(rawGroups[g]) < 0)
          userGroups.push(rawGroups[g]);
      }
      var age = raw.passwordAgeDays === undefined ||
        raw.passwordAgeDays === null ? null :
        num(raw.passwordAgeDays);
      if (raw.passwordAgeDays !== undefined &&
          raw.passwordAgeDays !== null &&
          (age === null || age < 0 || age > 36500))
        return { error: "bad-password-age" };
      return { user: { id: raw.id,
        username: raw.username, displayName: display,
        kind: raw.kind,
        uid: uid === null ? null : Math.round(uid),
        home: clean(raw.home, 256),
        shell: clean(raw.shell, 128),
        avatarId: raw.avatarId === undefined ||
          raw.avatarId === null ? null :
          (validId(raw.avatarId) ? raw.avatarId : null),
        accent: clean(raw.accent, 32),
        groups: userGroups,
        authMethods: methods,
        passwordSet: !!raw.passwordSet,
        passwordAgeDays: age === null ? null :
          Math.round(age),
        twoFactorEnabled: !!raw.twoFactorEnabled,
        locked: !!raw.locked,
        disabled: !!raw.disabled,
        createdMs: Math.round(num(raw.createdMs) || 0),
        lastLoginMs: raw.lastLoginMs === undefined ||
          raw.lastLoginMs === null ? null :
          Math.round(num(raw.lastLoginMs) || 0) } };
    }
    // validateGroup: validates the group.
    function validateGroup(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      var gid = raw.gid === undefined || raw.gid === null ?
        null : num(raw.gid);
      if (raw.gid !== undefined && raw.gid !== null &&
          (gid === null || gid < 0 || gid > 4294967295))
        return { error: "bad-gid" };
      return { group: { id: raw.id, name: name,
        gid: gid === null ? null : Math.round(gid),
        system: !!raw.system,
        description: clean(raw.description, MAX_NAME) } };
    }
    // validateSession: validates the session.
    function validateSession(raw) {
      raw = raw || {};
      if (!validId(raw.id)) return { error: "bad-id" };
      if (!userById(raw.userId))
        return { error: "unknown-user" };
      var state = raw.state || "active";
      if (!inList(SESSION_STATES, state))
        return { error: "bad-state" };
      var kind = raw.kind || "local";
      if (!inList(["local", "remote"], kind))
        return { error: "bad-kind" };
      return { session: { id: raw.id,
        userId: raw.userId, kind: kind, state: state,
        seat: clean(raw.seat, 32) || "seat0",
        startedMs: Math.round(num(raw.startedMs) || 0),
        idleSinceMs: raw.idleSinceMs === undefined ||
          raw.idleSinceMs === null ? null :
          Math.round(num(raw.idleSinceMs) || 0) } };
    }

    var model = {
      // reportUsers: reports the users.
      reportUsers: function (list, nowMs) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_USERS)
          return { ok: false, error: "too-many-users" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {}, seenNames = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateUser(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.user.id] ||
              seenNames[v.user.username])
            return { ok: false,
              error: "duplicate-user:" + i };
          seen[v.user.id] = true;
          seenNames[v.user.username] = true;
          next.push(v.user);
        }
        users = next;
        if (currentUserId && !userById(currentUserId))
          currentUserId = null;
        if (policy.autologinUserId &&
            !userById(policy.autologinUserId))
          policy.autologinUserId = null;
        sessions = sessions.filter(function (s) {
          return !!userById(s.userId);
        });
        emit("users", null);
        return { ok: true, users: users.length,
          admins: admins().length };
      },
      // reportGroups: reports the groups.
      reportGroups: function (list) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_GROUPS)
          return { ok: false, error: "too-many-groups" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateGroup(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.group.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.group.id] = true;
          next.push(v.group);
        }
        groups = next;
        emit("groups", null);
        return { ok: true, groups: groups.length };
      },
      // users: returns the users.
      users: function (kind) {
        return users.filter(function (u) {
          return !kind || u.kind === kind;
        }).map(function (u) { return userView(u); });
      },
      // user: returns the user.
      user: function (id) {
        var u = userById(id) || userByName(id);
        return u ? userView(u) : null;
      },
      // groups: returns the groups.
      groups: function () {
        return groups.map(function (g) {
          var v = clone(g);
          v.members = users.filter(function (u) {
            return u.groups.indexOf(g.id) >= 0;
          }).map(function (u) { return u.id; });
          v.memberCount = v.members.length;
          return v;
        });
      },
      // searchUsers: searches the users.
      searchUsers: function (query) {
        var q = (clean(query, MAX_NAME) || "")
          .toLowerCase();
        return users.filter(function (u) {
          return !q ||
            u.username.indexOf(q) >= 0 ||
            u.displayName.toLowerCase().indexOf(q) >= 0;
        }).map(function (u) { return userView(u); });
      },
      // Create is an intent: metadata + host prompt
      // for any credential. A secret field in the
      // request is refused before anything else.
      requestCreateUser: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        if (!validUsername(raw.username))
          return { ok: false, error: "bad-username" };
        if (userByName(raw.username))
          return { ok: false, error: "username-taken" };
        if (pending.some(function (p) {
            return p.username === raw.username;
          }))
          return { ok: false, error: "create-pending" };
        var kind = raw.kind || "standard";
        if (!inList(["admin", "standard"], kind))
          return { ok: false, error: "bad-kind" };
        var display = clean(raw.displayName, MAX_NAME) ||
          raw.username;
        var userGroups = [];
        var rawGroups = raw.groups || [];
        if (!(rawGroups instanceof Array) ||
            rawGroups.length > MAX_GROUPS)
          return { ok: false, error: "bad-groups" };
        for (var i = 0; i < rawGroups.length; i++) {
          if (!groupById(rawGroups[i]))
            return { ok: false,
              error: "unknown-group:" + rawGroups[i] };
          if (userGroups.indexOf(rawGroups[i]) < 0)
            userGroups.push(rawGroups[i]);
        }
        if (pending.length >= MAX_PENDING)
          return { ok: false, error: "too-many-pending" };
        seq++;
        var op = { id: "op-" + seq, kind: "create",
          username: raw.username, displayName: display,
          accountKind: kind, groups: userGroups,
          atMs: Math.round(num(nowMs) || 0) };
        pending.push(op);
        logAudit("user-create-requested", null, nowMs,
          raw.username);
        emit("create-request", op.id);
        return { ok: true, pending: clone(op),
          intent: { type: "user-create",
            operationId: op.id, username: raw.username,
            displayName: display, accountKind: kind,
            groups: userGroups.slice(0),
            credentialSetup: "host-prompt" } };
      },
      // reportCreateResult: reports the create result.
      reportCreateResult: function (operationId, result,
          nowMs) {
        result = result || {};
        var secret = secretFieldIn(result);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var op = null;
        pending.forEach(function (p) {
          if (p.id === operationId) op = p;
        });
        if (!op || op.kind !== "create")
          return { ok: false, error: "unknown-operation" };
        pending = pending.filter(function (p) {
          return p !== op;
        });
        if (result.ok === false) {
          logAudit("user-create-failed", null, nowMs,
            op.username);
          emit("create-failed", op.id);
          return { ok: true, created: false,
            error: clean(result.error, MAX_NAME) ||
              "host-refused" };
        }
        // Host may include the new user's metadata;
        // it goes through the same validation (and
        // secret refusal) as any report.
        if (result.user) {
          var v = validateUser(result.user);
          if (v.error) return { ok: false,
            error: v.error };
          if (userById(v.user.id) ||
              userByName(v.user.username))
            return { ok: false, error: "duplicate-user" };
          users.push(v.user);
        }
        logAudit("user-created", null, nowMs, op.username);
        emit("created", op.id);
        return { ok: true, created: true,
          user: userByName(op.username) ?
            userView(userByName(op.username)) : null };
      },
      // requestDeleteUser: requests the delete user.
      requestDeleteUser: function (id, opts, nowMs) {
        opts = opts || {};
        var secret = secretFieldIn(opts);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = userById(id);
        if (!u) return { ok: false, error: "unknown-user" };
        if (u.kind === "system")
          return { ok: false, error: "system-user" };
        if (u.id === currentUserId)
          return { ok: false, error: "current-user" };
        if (u.kind === "admin" && admins().length <= 1)
          return { ok: false, error: "last-admin" };
        if (sessions.some(function (s) {
            return s.userId === u.id;
          }))
          return { ok: false, error: "user-has-session" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        if (opts.removeHome === true &&
            opts.removeHomeConfirmed !== true)
          return { ok: false,
            error: "confirm-remove-home-required" };
        if (pending.length >= MAX_PENDING)
          return { ok: false, error: "too-many-pending" };
        seq++;
        var op = { id: "op-" + seq, kind: "delete",
          userId: u.id, username: u.username,
          removeHome: opts.removeHome === true,
          atMs: Math.round(num(nowMs) || 0) };
        pending.push(op);
        logAudit("user-delete-requested", u.id, nowMs,
          u.username);
        emit("delete-request", op.id);
        return { ok: true, pending: clone(op),
          intent: { type: "user-delete",
            operationId: op.id, userId: u.id,
            username: u.username,
            removeHome: op.removeHome } };
      },
      // reportDeleteResult: reports the delete result.
      reportDeleteResult: function (operationId, result,
          nowMs) {
        result = result || {};
        var op = null;
        pending.forEach(function (p) {
          if (p.id === operationId) op = p;
        });
        if (!op || op.kind !== "delete")
          return { ok: false, error: "unknown-operation" };
        pending = pending.filter(function (p) {
          return p !== op;
        });
        if (result.ok === false) {
          logAudit("user-delete-failed", op.userId,
            nowMs, op.username);
          return { ok: true, deleted: false,
            error: clean(result.error, MAX_NAME) ||
              "host-refused" };
        }
        users = users.filter(function (u) {
          return u.id !== op.userId;
        });
        if (policy.autologinUserId === op.userId)
          policy.autologinUserId = null;
        logAudit("user-deleted", op.userId, nowMs,
          op.username);
        emit("deleted", op.id);
        return { ok: true, deleted: true };
      },
      // pendingOperations: returns the pending operations.
      pendingOperations: function () {
        return clone(pending);
      },
      // Metadata edits are intents; the local view
      // updates optimistically only where the host
      // cannot disagree (display name/avatar/accent).
      // Kind/disabled/locked wait for host re-report
      // via reportUserPatchResult -- no: simpler and
      // honest, they are intents and the view changes
      // when the host re-reports users.
      requestUserPatch: function (id, patch, nowMs) {
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = userById(id);
        if (!u) return { ok: false, error: "unknown-user" };
        if (u.kind === "system" &&
            (patch.kind !== undefined ||
              patch.disabled !== undefined))
          return { ok: false, error: "system-user" };
        var cleanPatch = {};
        if (patch.displayName !== undefined) {
          var display = clean(patch.displayName,
            MAX_NAME);
          if (!display)
            return { ok: false, error: "bad-display-name" };
          cleanPatch.displayName = display;
        }
        if (patch.avatarId !== undefined) {
          if (patch.avatarId !== null &&
              !validId(patch.avatarId))
            return { ok: false, error: "bad-avatar" };
          cleanPatch.avatarId = patch.avatarId;
        }
        if (patch.accent !== undefined)
          cleanPatch.accent = clean(patch.accent, 32);
        if (patch.kind !== undefined) {
          if (!inList(["admin", "standard"], patch.kind))
            return { ok: false, error: "bad-kind" };
          if (u.kind === "admin" &&
              patch.kind !== "admin" &&
              admins().length <= 1)
            return { ok: false, error: "last-admin" };
          cleanPatch.kind = patch.kind;
        }
        if (patch.disabled !== undefined) {
          if (patch.disabled && u.id === currentUserId)
            return { ok: false, error: "current-user" };
          if (patch.disabled && u.kind === "admin" &&
              admins().length <= 1)
            return { ok: false, error: "last-admin" };
          cleanPatch.disabled = !!patch.disabled;
        }
        if (patch.locked !== undefined)
          cleanPatch.locked = !!patch.locked;
        if (patch.groups !== undefined) {
          if (!(patch.groups instanceof Array) ||
              patch.groups.length > MAX_GROUPS)
            return { ok: false, error: "bad-groups" };
          var nextGroups = [];
          for (var i = 0; i < patch.groups.length; i++) {
            if (!groupById(patch.groups[i]))
              return { ok: false,
                error: "unknown-group:" +
                  patch.groups[i] };
            if (nextGroups.indexOf(patch.groups[i]) < 0)
              nextGroups.push(patch.groups[i]);
          }
          cleanPatch.groups = nextGroups;
        }
        if (!Object.keys(cleanPatch).length)
          return { ok: false, error: "empty-patch" };
        logAudit("user-patch-requested", u.id, nowMs,
          Object.keys(cleanPatch).join(","));
        emit("user-patch", u.id);
        return { ok: true, intent: {
          type: "user-patch", userId: u.id,
          patch: clone(cleanPatch) } };
      },
      // Password change: intent only. Any old/new
      // password field is a secret and refused.
      requestPasswordChange: function (id, opts, nowMs) {
        opts = opts || {};
        var secret = secretFieldIn(opts);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var u = userById(id);
        if (!u) return { ok: false, error: "unknown-user" };
        if (u.kind === "system" || u.kind === "guest")
          return { ok: false, error: "no-password-user" };
        logAudit("password-change-requested", u.id,
          nowMs, u.username);
        return { ok: true, intent: {
          type: "user-password-change", userId: u.id,
          username: u.username,
          credentialSetup: "host-prompt",
          minLength: policy.passwordMinLength } };
      },
      // reportSessions: reports the sessions.
      reportSessions: function (list, currentId) {
        if (!(list instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (list.length > MAX_SESSIONS)
          return { ok: false,
            error: "too-many-sessions" };
        var secret = secretFieldIn(list);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var next = [], seen = {};
        for (var i = 0; i < list.length; i++) {
          var v = validateSession(list[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.session.id])
            return { ok: false,
              error: "duplicate-id:" + i };
          seen[v.session.id] = true;
          next.push(v.session);
        }
        if (currentId !== undefined &&
            currentId !== null && !userById(currentId))
          return { ok: false, error: "unknown-user" };
        sessions = next;
        if (currentId !== undefined)
          currentUserId = currentId;
        emit("sessions", null);
        return { ok: true, sessions: sessions.length,
          currentUserId: currentUserId };
      },
      // sessions: returns the sessions.
      sessions: function () {
        return sessions.map(function (s) {
          var v = clone(s);
          var u = userById(s.userId);
          v.username = u ? u.username : null;
          v.isCurrent = s.userId === currentUserId;
          return v;
        });
      },
      // currentUser: returns the current user.
      currentUser: function () {
        var u = currentUserId ?
          userById(currentUserId) : null;
        return u ? userView(u) : null;
      },
      // Switch/lock/logout are intents; the host
      // verifier (R11) decides authentication.
      requestSwitchUser: function (id, nowMs) {
        var u = userById(id);
        if (!u) return { ok: false, error: "unknown-user" };
        if (u.disabled)
          return { ok: false, error: "user-disabled" };
        if (u.kind === "guest" && !policy.guestEnabled)
          return { ok: false, error: "guest-disabled" };
        if (u.id === currentUserId)
          return { ok: false, error: "already-current" };
        logAudit("user-switch-requested", u.id, nowMs,
          u.username);
        return { ok: true, intent: {
          type: "user-switch", userId: u.id,
          username: u.username,
          existingSession: sessions.some(function (s) {
            return s.userId === u.id;
          }) } };
      },
      // requestLockSession: requests the lock session.
      requestLockSession: function (sessionId) {
        var s = null;
        sessions.forEach(function (x) {
          if (x.id === sessionId) s = x;
        });
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (s.state === "locked")
          return { ok: false, error: "already-locked" };
        return { ok: true, intent: {
          type: "session-lock", sessionId: s.id,
          userId: s.userId } };
      },
      // requestLogout: requests the logout.
      requestLogout: function (sessionId, opts) {
        opts = opts || {};
        var s = null;
        sessions.forEach(function (x) {
          if (x.id === sessionId) s = x;
        });
        if (!s) return { ok: false,
          error: "unknown-session" };
        if (opts.unsavedWork === true &&
            opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        return { ok: true, intent: {
          type: "session-logout", sessionId: s.id,
          userId: s.userId } };
      },
      // policy: returns the policy.
      policy: function () { return clone(policy); },
      // setPolicy: sets the policy.
      setPolicy: function (patch, nowMs) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var v = validatePolicy(patch, policy, users);
        if (v.error) return { ok: false, error: v.error };
        undoStack.push(clone(policy));
        if (undoStack.length > MAX_HISTORY)
          undoStack.shift();
        redoStack = [];
        policy = v.policy;
        logAudit("policy-changed", null, nowMs,
          Object.keys(patch).join(","));
        emit("policy", null);
        return { ok: true, policy: clone(policy),
          intent: { type: "user-policy",
            policy: clone(policy) } };
      },
      // Account-health view from metadata only.
      accountHealth: function () {
        var issues = [];
        users.forEach(function (u) {
          if (u.kind === "system") return;
          var v = userView(u);
          if (!u.passwordSet && u.kind !== "guest")
            issues.push({ userId: u.id,
              issue: "no-password-set" });
          if (v.passwordExpired)
            issues.push({ userId: u.id,
              issue: "password-expired" });
          if (v.needsTwoFactor)
            issues.push({ userId: u.id,
              issue: "admin-without-2fa" });
          if (u.locked)
            issues.push({ userId: u.id,
              issue: "locked" });
        });
        if (!admins().length)
          issues.push({ userId: null, issue: "no-admin" });
        var score = 100 - Math.min(60, issues.length * 10);
        return { score: clamp(Math.round(score), 0, 100),
          users: users.length, admins: admins().length,
          sessions: sessions.length,
          guestEnabled: policy.guestEnabled,
          autologinUserId: policy.autologinUserId,
          issues: issues };
      },
      // auditLog: audits the log.
      auditLog: function (limit) {
        var n = num(limit) === null ? 50 :
          clamp(Math.round(limit), 1, MAX_AUDIT);
        return clone(audit.slice(-n).reverse());
      },
      // health: returns a health summary of the model state.
      health: function () { return model.accountHealth(); },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { health: model.accountHealth(),
          policy: clone(policy) };
      },
      // view: builds the read-only view of the current state.
      // UI: users accounts surface descriptor/view.
      view: function () {
        return { users: model.users(),
          groups: model.groups(),
          sessions: model.sessions(),
          currentUserId: currentUserId,
          policy: clone(policy),
          pending: clone(pending),
          health: model.accountHealth(),
          canUndo: model.canUndo(),
          canRedo: model.canRedo() };
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(clone(policy));
        policy = undoStack.pop();
        emit("undo", null);
        return { ok: true, policy: clone(policy) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(clone(policy));
        policy = redoStack.pop();
        emit("redo", null);
        return { ok: true, policy: clone(policy) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { users: clone(users),
          groups: clone(groups), policy: clone(policy),
          audit: clone(audit), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object")
          return { ok: false, errors: ["not-an-object"] };
        var secret = secretFieldIn(snap);
        if (secret) return { ok: false, errors: [
          "secret-field-refused:" + secret] };
        var errors = [];
        var nextUsers = [], seen = {}, seenNames = {};
        var rawUsers = snap.users || [];
        if (!(rawUsers instanceof Array) ||
            rawUsers.length > MAX_USERS)
          errors.push("bad-users");
        else rawUsers.forEach(function (raw, i) {
          var v = validateUser(raw);
          if (v.error || seen[raw && raw.id] ||
              seenNames[raw && raw.username]) {
            errors.push((v.error || "duplicate-user") +
              ":" + i);
            return;
          }
          seen[v.user.id] = true;
          seenNames[v.user.username] = true;
          nextUsers.push(v.user);
        });
        var nextGroups = [], seenGroups = {};
        var rawGroups = snap.groups || [];
        if (!(rawGroups instanceof Array) ||
            rawGroups.length > MAX_GROUPS)
          errors.push("bad-groups");
        else rawGroups.forEach(function (raw, i) {
          var v = validateGroup(raw);
          if (v.error || seenGroups[raw && raw.id]) {
            errors.push((v.error || "duplicate-id") +
              ":" + i);
            return;
          }
          seenGroups[v.group.id] = true;
          nextGroups.push(v.group);
        });
        var pv = validatePolicy(snap.policy || {},
          defaultPolicy(), nextUsers);
        if (pv.error) errors.push(pv.error);
        var nextAudit = [];
        var rawAudit = snap.audit || [];
        if (!(rawAudit instanceof Array) ||
            rawAudit.length > MAX_AUDIT)
          errors.push("bad-audit");
        else rawAudit.forEach(function (raw, i) {
          raw = raw || {};
          var action = clean(raw.action, 64);
          if (!action) {
            errors.push("bad-audit:" + i);
            return;
          }
          nextAudit.push({
            id: clean(raw.id, MAX_ID) || "audit-0",
            action: action,
            userId: raw.userId === undefined ||
              raw.userId === null ? null :
              (validId(raw.userId) ? raw.userId : null),
            detail: clean(raw.detail, MAX_NAME),
            atMs: Math.round(num(raw.atMs) || 0) });
        });
        if (errors.length)
          return { ok: false, errors: errors };
        users = nextUsers;
        groups = nextGroups;
        policy = pv.policy;
        audit = nextAudit;
        // Sessions, current user and pending host
        // operations never restore.
        sessions = [];
        currentUserId = null;
        pending = [];
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        emit("restore", null);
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

  return { createUsers: createUsers,
    KINDS: KINDS.slice(0),
    AUTH_METHODS: AUTH_METHODS.slice(0),
    validUsername: validUsername };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = UsersAccountsModel;
if (typeof globalThis !== "undefined")
  globalThis.UsersAccountsModel = UsersAccountsModel;
