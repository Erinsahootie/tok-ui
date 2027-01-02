// Password vault model (rustos UI R44): pure JS,
// ES5. METADATA ONLY. This model never accepts,
// stores, snapshots or returns a secret: any entry,
// patch, import row or snapshot carrying a
// secret-shaped field (password, secret, totp seed,
// private key, recovery code, card number, note
// body, ...) is refused outright, not stripped.
// What it owns: entry metadata (title, origin,
// username label, folder, tags, favourite, created /
// changed timestamps, host-reported strength / reuse
// / breach flags, has-TOTP flag), folders, search,
// password-age and expiry views, lock state with
// caller-time auto-lock, an audit log (action +
// entry id + time, never a value), and intents for
// the host crypto seam: unlock verification, secret
// reveal/copy, password generation, import/export
// and sync all happen host-side; the host answers
// {type:"vault-..."} intents and reports back only
// metadata. No crypto, storage or autofill claim.
// Deterministic: callers pass nowMs, nothing reads a
// clock, validation never throws, caps explicit.
// Snapshot keeps metadata/folders/audit; it always
// restores LOCKED -- an unlocked session never
// restores, and undo history never restores.
var PasswordVaultModel = (function () {
  var MAX_ENTRIES = 2000, MAX_FOLDERS = 200;
  var MAX_TAGS = 16, MAX_AUDIT = 500;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var DAY_MS = 86400000;
  var KINDS = ["login", "card", "identity", "note",
    "ssh-key", "api-token", "wifi", "other"];
  // Fields that must never enter this model. Presence
  // (any case, separators ignored) refuses the whole
  // record so a host bug cannot smuggle a secret into
  // a snapshot.
  var SECRET_FIELDS = ["password", "passwd", "secret",
    "totp", "totpseed", "otpseed", "seed", "privatekey",
    "recoverycode", "recoverycodes", "cardnumber",
    "cvv", "cvc", "pin", "passphrase", "masterpassword",
    "apikey", "token", "credential", "credentials",
    "note", "notes", "body", "value", "key"];
  var AUDIT_ACTIONS = ["unlock-requested", "unlocked",
    "unlock-failed", "locked", "auto-locked",
    "reveal-requested", "copy-requested",
    "generate-requested", "entry-added", "entry-updated",
    "entry-trashed", "entry-restored", "entry-deleted",
    "export-requested", "import-requested",
    "sync-requested"];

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
  // clone: deep-clones a plain data value.
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  // fieldKey: returns the normalised key used to spot secret fields.
  function fieldKey(k) {
    return String(k).toLowerCase().replace(/[^a-z0-9]/g, "");
  }
  // Name of the first secret-shaped field present in
  // a plain object, or null. hasTotp / totpChangedMs
  // style metadata is fine; only exact secret field
  // names refuse.
  function secretFieldIn(raw) {
    if (!raw || typeof raw !== "object") return null;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++)
      if (SECRET_FIELDS.indexOf(fieldKey(keys[i])) >= 0 &&
          raw[keys[i]] !== undefined &&
          raw[keys[i]] !== null)
        return keys[i];
    return null;
  }
  // origin: returns the origin.
  function origin(v) {
    if (v === undefined || v === null || v === "")
      return "";
    if (typeof v !== "string") return null;
    v = v.replace(/^\s+|\s+$/g, "");
    // Web origins or app ids; no credentials in URL,
    // no whitespace, bounded.
    if (v.length > 300 || /\s/.test(v) ||
        v.indexOf("@") >= 0 && v.indexOf("://") >= 0 &&
        v.indexOf("@") < v.indexOf("/", v.indexOf("://")))
      return null;
    if (/^https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?(\/\S*)?$/i
        .test(v))
      return v;
    if (/^[a-z][a-z0-9+.-]*:[a-z0-9._/-]+$/i.test(v))
      return v; // app:com.example / ssh:host style
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v))
      return "https://" + v.toLowerCase();
    return null;
  }

  // createPasswordVault: creates the password vault model with validated
  // state and intents.
  function createPasswordVault(opts) {
    opts = opts || {};
    var name = clean(opts.name, MAX_NAME) || "Vault";
    var autoLockMs = clamp(Math.round(
      num(opts.autoLockMs) === null ? 5 * 60000 :
        opts.autoLockMs), 0, 86400000);
    var clipboardClearMs = clamp(Math.round(
      num(opts.clipboardClearMs) === null ? 30000 :
        opts.clipboardClearMs), 0, 600000);
    var entries = [], folders = [], audit = [];
    var locked = true; // always starts locked
    var unlockExpiresMs = null, lastActivityMs = null;
    var unlockFailures = 0, lockedUntilMs = null;
    var syncState = null; // host-reported, metadata only
    var seq = 0, dirty = false, savedMs = null;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            dirty: dirty, locked: locked,
            entries: entries.length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // entryById: returns the entry by id.
    function entryById(id) {
      for (var i = 0; i < entries.length; i++)
        if (entries[i].id === id) return entries[i];
      return null;
    }
    // folderById: returns the folder by id.
    function folderById(id) {
      for (var i = 0; i < folders.length; i++)
        if (folders[i].id === id) return folders[i];
      return null;
    }
    // logAudit: logs the audit.
    function logAudit(action, entryId, nowMs) {
      audit.push({ action: action, entryId: entryId || null,
        atMs: Math.round(num(nowMs) || 0) });
      if (audit.length > MAX_AUDIT)
        audit.splice(0, audit.length - MAX_AUDIT);
    }
    // state: returns the current state.
    function state() {
      return { name: name, autoLockMs: autoLockMs,
        clipboardClearMs: clipboardClearMs,
        entries: clone(entries), folders: clone(folders),
        seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      name = s.name; autoLockMs = s.autoLockMs;
      clipboardClearMs = s.clipboardClearMs;
      entries = clone(s.entries);
      folders = clone(s.folders);
      seq = s.seq || seq;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = []; dirty = true;
    }
    // touch: returns the touch.
    function touch(nowMs) {
      if (num(nowMs) !== null) {
        lastActivityMs = Math.round(nowMs);
        if (!locked && autoLockMs > 0)
          unlockExpiresMs = lastActivityMs + autoLockMs;
      }
    }
    // validateEntry: validates the entry.
    function validateEntry(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var title = clean(raw.title, MAX_NAME);
      if (!title) return { error: "bad-title" };
      var kind = raw.kind || "login";
      if (!inList(KINDS, kind)) return { error: "bad-kind" };
      var org = origin(raw.origin);
      if (org === null) return { error: "bad-origin" };
      var folderId = raw.folderId || null;
      if (folderId && !folderById(folderId))
        return { error: "unknown-folder" };
      var tags = [];
      if (raw.tags instanceof Array) {
        if (raw.tags.length > MAX_TAGS)
          return { error: "too-many-tags" };
        for (var i = 0; i < raw.tags.length; i++) {
          var tag = clean(raw.tags[i], 40);
          if (!tag) return { error: "bad-tag" };
          tag = tag.toLowerCase();
          if (tags.indexOf(tag) < 0) tags.push(tag);
        }
      } else if (raw.tags !== undefined) {
        return { error: "bad-tag" };
      }
      var now = Math.round(num(nowMs) || 0);
      var created = num(raw.createdMs) === null ? now :
        Math.round(raw.createdMs);
      var changed = num(raw.passwordChangedMs) === null ?
        created : Math.round(raw.passwordChangedMs);
      return { entry: {
        id: clean(raw.id, MAX_ID) || "entry" + (++seq),
        title: title, kind: kind, origin: org,
        // Username is a label the user types to find
        // the entry; the secret itself never lands.
        username: clean(raw.username, 200) || "",
        folderId: folderId, tags: tags,
        favourite: !!raw.favourite,
        hasTotp: !!raw.hasTotp,
        // Host-reported health metadata only.
        strengthScore: raw.strengthScore === undefined ||
          raw.strengthScore === null ? null :
          clamp(Math.round(num(raw.strengthScore) || 0),
            0, 100),
        reused: !!raw.reused,
        breached: !!raw.breached,
        createdMs: created,
        updatedMs: num(raw.updatedMs) === null ? now :
          Math.round(raw.updatedMs),
        passwordChangedMs: changed,
        expiresMs: num(raw.expiresMs) === null ? null :
          Math.round(raw.expiresMs),
        lastUsedMs: num(raw.lastUsedMs) === null ? null :
          Math.round(raw.lastUsedMs),
        trashed: !!raw.trashed } };
    }
    // strengthBucket: returns the strength bucket.
    function strengthBucket(score) {
      if (score === null) return "unknown";
      if (score < 40) return "weak";
      if (score < 70) return "fair";
      if (score < 90) return "strong";
      return "excellent";
    }
    // entryView: returns the entry view.
    function entryView(e, nowMs) {
      var view = clone(e);
      var now = num(nowMs) === null ? null :
        Math.round(nowMs);
      view.strength = strengthBucket(e.strengthScore);
      view.passwordAgeDays = now === null ? null :
        Math.max(0, Math.floor(
          (now - e.passwordChangedMs) / DAY_MS));
      view.expired = e.expiresMs !== null && now !== null &&
        now >= e.expiresMs;
      view.folderName = e.folderId && folderById(e.folderId) ?
        folderById(e.folderId).name : null;
      return view;
    }
    // requireUnlocked: requires the unlocked.
    function requireUnlocked() {
      return locked ? { ok: false, error: "vault-locked" } :
        null;
    }

    var model = {
      // name: returns the name.
      name: function () { return name; },
      // isLocked: reports whether the locked condition holds.
      isLocked: function () { return locked; },
      // settings: returns the current settings.
      settings: function () {
        return { name: name, autoLockMs: autoLockMs,
          clipboardClearMs: clipboardClearMs,
          locked: locked,
          unlockExpiresMs: unlockExpiresMs,
          unlockFailures: unlockFailures,
          lockedUntilMs: lockedUntilMs };
      },
      // setSettings: applies validated settings.
      setSettings: function (patch, nowMs) {
        patch = patch || {};
        if (patch.name !== undefined &&
            !clean(patch.name, MAX_NAME))
          return { ok: false, error: "bad-name" };
        pushUndo();
        if (patch.name !== undefined)
          name = clean(patch.name, MAX_NAME);
        if (patch.autoLockMs !== undefined &&
            num(patch.autoLockMs) !== null)
          autoLockMs = clamp(Math.round(patch.autoLockMs),
            0, 86400000);
        if (patch.clipboardClearMs !== undefined &&
            num(patch.clipboardClearMs) !== null)
          clipboardClearMs = clamp(Math.round(
            patch.clipboardClearMs), 0, 600000);
        touch(nowMs);
        emit("settings", null);
        return { ok: true, settings: model.settings() };
      },

      // ---- lock seam (host verifies; model never
      // sees a master password or any secret) ----
      requestUnlock: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        if (!locked) return { ok: false,
          error: "already-unlocked" };
        if (lockedUntilMs !== null && now < lockedUntilMs)
          return { ok: false, error: "unlock-backoff",
            retryAfterMs: lockedUntilMs - now };
        logAudit("unlock-requested", null, now);
        emit("lock", null);
        return { ok: true, intent: { type: "vault-unlock",
          vault: name, atMs: now } };
      },
      // reportUnlocked: reports the unlocked.
      reportUnlocked: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        locked = false;
        unlockFailures = 0; lockedUntilMs = null;
        lastActivityMs = now;
        unlockExpiresMs = autoLockMs > 0 ?
          now + autoLockMs : null;
        logAudit("unlocked", null, now);
        emit("lock", null);
        return { ok: true, locked: false,
          unlockExpiresMs: unlockExpiresMs };
      },
      // reportUnlockFailed: reports the unlock failed.
      reportUnlockFailed: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        locked = true;
        unlockFailures++;
        // Deterministic backoff: 1s,2s,4s,... cap 5min
        // after the third failure.
        if (unlockFailures >= 3)
          lockedUntilMs = now + Math.min(300000,
            1000 * Math.pow(2, unlockFailures - 3));
        logAudit("unlock-failed", null, now);
        emit("lock", null);
        return { ok: true, locked: true,
          failures: unlockFailures,
          lockedUntilMs: lockedUntilMs };
      },
      // lock: locks.
      lock: function (nowMs) {
        var was = locked;
        locked = true; unlockExpiresMs = null;
        logAudit("locked", null, nowMs);
        emit("lock", null);
        return { ok: true, locked: true, wasLocked: was,
          intent: { type: "vault-lock", vault: name } };
      },
      // Caller-driven clock: auto-lock on expiry.
      tick: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        if (!locked && unlockExpiresMs !== null &&
            now >= unlockExpiresMs) {
          locked = true; unlockExpiresMs = null;
          logAudit("auto-locked", null, now);
          emit("lock", null);
          return { ok: true, locked: true,
            autoLocked: true };
        }
        return { ok: true, locked: locked,
          autoLocked: false,
          unlockExpiresMs: unlockExpiresMs };
      },
      // activity: returns the activity.
      activity: function (nowMs) {
        touch(nowMs);
        return { ok: true, locked: locked,
          unlockExpiresMs: unlockExpiresMs };
      },

      // ---- folders ----
      folders: function () {
        return folders.map(function (f) {
          return { id: f.id, name: f.name,
            entries: entries.filter(function (e) {
              return e.folderId === f.id && !e.trashed;
            }).length };
        });
      },
      // addFolder: adds the folder.
      addFolder: function (raw, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var folderName = clean(raw.name, MAX_NAME);
        if (!folderName)
          return { ok: false, error: "bad-name" };
        if (folders.length >= MAX_FOLDERS)
          return { ok: false, error: "folders-full" };
        var folder = { id: clean(raw.id, MAX_ID) ||
          "folder" + (++seq), name: folderName };
        if (folderById(folder.id))
          return { ok: false, error: "duplicate-id" };
        pushUndo(); folders.push(folder); touch(nowMs);
        emit("folder", folder.id);
        return { ok: true, folder: clone(folder) };
      },
      // renameFolder: renames the folder.
      renameFolder: function (id, nextName, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var f = folderById(id);
        if (!f) return { ok: false, error: "unknown-folder" };
        if (!clean(nextName, MAX_NAME))
          return { ok: false, error: "bad-name" };
        pushUndo();
        f.name = clean(nextName, MAX_NAME); touch(nowMs);
        emit("folder", id);
        return { ok: true, folder: clone(f) };
      },
      // deleteFolder: deletes the folder.
      deleteFolder: function (id, confirm, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var f = folderById(id);
        if (!f) return { ok: false, error: "unknown-folder" };
        var used = entries.some(function (e) {
          return e.folderId === id; });
        if (used && confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        folders = folders.filter(function (x) {
          return x.id !== id; });
        entries.forEach(function (e) {
          if (e.folderId === id) e.folderId = null; });
        touch(nowMs); emit("folder", id);
        return { ok: true };
      },

      // ---- entries (metadata only) ----
      entries: function (opts, nowMs) {
        opts = opts || {};
        var list = entries.filter(function (e) {
          if (opts.trashedOnly) { if (!e.trashed) return false; }
          else if (e.trashed && !opts.includeTrashed)
            return false;
          if (opts.folderId !== undefined &&
              e.folderId !== opts.folderId) return false;
          if (opts.kind && e.kind !== opts.kind) return false;
          if (opts.favouriteOnly && !e.favourite)
            return false;
          if (opts.tag && e.tags.indexOf(
              String(opts.tag).toLowerCase()) < 0)
            return false;
          if (opts.search) {
            var q = String(opts.search).toLowerCase();
            var hay = (e.title + " " + e.origin + " " +
              e.username + " " + e.tags.join(" "))
              .toLowerCase();
            if (hay.indexOf(q) < 0) return false;
          }
          return true;
        });
        var sort = opts.sort || "title";
        if (sort === "recent") {
          list.sort(function (a, b) {
            return (b.lastUsedMs || 0) - (a.lastUsedMs || 0) ||
              b.updatedMs - a.updatedMs;
          });
        } else if (sort === "oldest-password") {
          list.sort(function (a, b) {
            return a.passwordChangedMs -
              b.passwordChangedMs;
          });
        } else {
          list.sort(function (a, b) {
            return (b.favourite - a.favourite) ||
              (a.title.toLowerCase() <
                b.title.toLowerCase() ? -1 : 1);
          });
        }
        var total = list.length;
        var offset = clamp(Math.round(num(opts.offset) || 0),
          0, total);
        var limit = clamp(Math.round(num(opts.limit) || 100),
          1, 500);
        return { entries: list.slice(offset, offset + limit)
            .map(function (e) {
              return entryView(e, nowMs); }),
          total: total, offset: offset,
          hasMore: offset + limit < total,
          locked: locked };
      },
      // entry: returns the entry.
      entry: function (id, nowMs) {
        var e = entryById(id);
        return e ? entryView(e, nowMs) : null;
      },
      // While locked, only counts/titles-for-unlock-
      // screen style metadata the caller explicitly
      // asks for; edits and secret intents refuse.
      addEntry: function (raw, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        if (entries.length >= MAX_ENTRIES)
          return { ok: false, error: "entries-full" };
        var v = validateEntry(raw, nowMs);
        if (v.error) return { ok: false, error: v.error };
        if (entryById(v.entry.id))
          return { ok: false, error: "duplicate-id" };
        var dupe = entries.some(function (e) {
          return !e.trashed && e.origin &&
            e.origin === v.entry.origin &&
            e.username === v.entry.username &&
            e.kind === v.entry.kind;
        });
        pushUndo(); entries.push(v.entry); touch(nowMs);
        logAudit("entry-added", v.entry.id, nowMs);
        emit("entry", v.entry.id);
        return { ok: true, entry: entryView(v.entry, nowMs),
          duplicateWarning: dupe,
          intent: { type: "vault-entry-create",
            entryId: v.entry.id, kind: v.entry.kind,
            origin: v.entry.origin } };
      },
      // updateEntry: updates the entry.
      updateEntry: function (id, patch, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var merged = clone(e);
        ["title", "kind", "origin", "username", "folderId",
          "tags", "favourite", "hasTotp", "strengthScore",
          "reused", "breached", "passwordChangedMs",
          "expiresMs", "lastUsedMs"].forEach(function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        merged.updatedMs = Math.round(num(nowMs) || 0);
        var v = validateEntry(merged, nowMs);
        if (v.error) return { ok: false, error: v.error };
        v.entry.id = id;
        v.entry.createdMs = e.createdMs;
        v.entry.trashed = e.trashed;
        pushUndo();
        entries[entries.indexOf(e)] = v.entry;
        touch(nowMs);
        logAudit("entry-updated", id, nowMs);
        emit("entry", id);
        return { ok: true, entry: entryView(v.entry, nowMs) };
      },
      // trashEntry: returns the trash entry.
      trashEntry: function (id, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        pushUndo(); e.trashed = true; touch(nowMs);
        logAudit("entry-trashed", id, nowMs);
        emit("entry", id);
        return { ok: true, entry: entryView(e, nowMs) };
      },
      // restoreEntry: restores the entry.
      restoreEntry: function (id, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        pushUndo(); e.trashed = false; touch(nowMs);
        logAudit("entry-restored", id, nowMs);
        emit("entry", id);
        return { ok: true, entry: entryView(e, nowMs) };
      },
      // deleteEntry: deletes the entry.
      deleteEntry: function (id, confirm, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        if (!e.trashed)
          return { ok: false, error: "trash-first" };
        if (confirm !== true)
          return { ok: false, error: "needs-confirm" };
        pushUndo();
        entries = entries.filter(function (x) {
          return x.id !== id; });
        touch(nowMs);
        logAudit("entry-deleted", id, nowMs);
        emit("entry", id);
        return { ok: true,
          intent: { type: "vault-entry-delete",
            entryId: id } };
      },
      // Host reports it stored a new secret for this
      // entry: metadata refresh only, no value passes.
      reportSecretChanged: function (id, meta, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        meta = meta || {};
        var secret = secretFieldIn(meta);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        pushUndo();
        e.passwordChangedMs = Math.round(num(nowMs) || 0);
        e.updatedMs = e.passwordChangedMs;
        if (meta.strengthScore !== undefined)
          e.strengthScore = meta.strengthScore === null ?
            null : clamp(Math.round(
              num(meta.strengthScore) || 0), 0, 100);
        if (meta.reused !== undefined)
          e.reused = !!meta.reused;
        if (meta.breached !== undefined)
          e.breached = !!meta.breached;
        if (meta.hasTotp !== undefined)
          e.hasTotp = !!meta.hasTotp;
        touch(nowMs);
        logAudit("entry-updated", id, nowMs);
        emit("entry", id);
        return { ok: true, entry: entryView(e, nowMs) };
      },

      // ---- secret intents (host crypto seam) ----
      // The model emits an intent naming the entry and
      // field; the host decrypts and reveals/copies.
      // Nothing secret ever comes back through here.
      requestReveal: function (id, field, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        if (!entryById(id))
          return { ok: false, error: "unknown-entry" };
        var f = field || "password";
        if (!inList(["password", "totp", "note", "card",
            "key"], f))
          return { ok: false, error: "bad-field" };
        touch(nowMs);
        logAudit("reveal-requested", id, nowMs);
        emit("secret-intent", id);
        return { ok: true, intent: {
          type: "vault-reveal", entryId: id, field: f,
          hideAfterMs: clipboardClearMs } };
      },
      // requestCopy: requests the copy.
      requestCopy: function (id, field, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var e = entryById(id);
        if (!e) return { ok: false, error: "unknown-entry" };
        var f = field || "password";
        if (!inList(["username", "password", "totp",
            "origin"], f))
          return { ok: false, error: "bad-field" };
        touch(nowMs);
        if (f === "password" || f === "totp")
          logAudit("copy-requested", id, nowMs);
        emit("secret-intent", id);
        // Non-secret fields may be copied by value;
        // secret fields are intent-only.
        if (f === "username")
          return { ok: true, value: e.username,
            intent: { type: "vault-copy", entryId: id,
              field: f, clearAfterMs: 0 } };
        if (f === "origin")
          return { ok: true, value: e.origin,
            intent: { type: "vault-copy", entryId: id,
              field: f, clearAfterMs: 0 } };
        return { ok: true, intent: { type: "vault-copy",
          entryId: id, field: f,
          clearAfterMs: clipboardClearMs } };
      },
      // requestGenerate: requests the generate.
      requestGenerate: function (policy, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        policy = policy || {};
        var secret = secretFieldIn(policy);
        if (secret) return { ok: false,
          error: "secret-field-refused:" + secret };
        var length = clamp(Math.round(
          num(policy.length) || 20), 8, 128);
        var classes = {
          lower: policy.lower !== false,
          upper: policy.upper !== false,
          digits: policy.digits !== false,
          symbols: policy.symbols !== false };
        if (!classes.lower && !classes.upper &&
            !classes.digits && !classes.symbols)
          return { ok: false, error: "bad-policy" };
        touch(nowMs);
        logAudit("generate-requested",
          clean(policy.entryId, MAX_ID) || null, nowMs);
        emit("secret-intent", null);
        // Host generates AND stores; it reports back
        // via reportSecretChanged with strength only.
        return { ok: true, intent: {
          type: "vault-generate",
          entryId: clean(policy.entryId, MAX_ID) || null,
          length: length, classes: classes,
          passphraseWords: policy.passphraseWords ?
            clamp(Math.round(policy.passphraseWords), 3, 12) :
            null } };
      },

      // ---- health views (metadata only) ----
      health: function (nowMs) {
        var now = Math.round(num(nowMs) || 0);
        var live = entries.filter(function (e) {
          return !e.trashed; });
        // ids: returns the ids.
        function ids(list) {
          return list.map(function (e) { return e.id; });
        }
        return {
          total: live.length,
          weak: ids(live.filter(function (e) {
            return e.strengthScore !== null &&
              e.strengthScore < 40; })),
          reused: ids(live.filter(function (e) {
            return e.reused; })),
          breached: ids(live.filter(function (e) {
            return e.breached; })),
          expired: ids(live.filter(function (e) {
            return e.expiresMs !== null &&
              now >= e.expiresMs; })),
          expiringSoon: ids(live.filter(function (e) {
            return e.expiresMs !== null &&
              e.expiresMs > now &&
              e.expiresMs - now <= 30 * DAY_MS; })),
          stale: ids(live.filter(function (e) {
            return now - e.passwordChangedMs >
              365 * DAY_MS; })),
          noTotp: ids(live.filter(function (e) {
            return e.kind === "login" && !e.hasTotp; })),
          score: live.length ? Math.round(100 *
            live.filter(function (e) {
              return !e.breached && !e.reused &&
                (e.strengthScore === null ||
                 e.strengthScore >= 40);
            }).length / live.length) : 100 };
      },
      // auditLog: audits the log.
      auditLog: function () { return clone(audit); },

      // ---- import / export / sync seams ----
      // Metadata import is atomic and refuses any row
      // carrying a secret field; real credential
      // import is a host-crypto job (intent below).
      importMetadata: function (rows, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        if (!(rows instanceof Array))
          return { ok: false, error: "not-an-array" };
        if (entries.length + rows.length > MAX_ENTRIES)
          return { ok: false, error: "entries-full" };
        var validated = [], i, v;
        for (i = 0; i < rows.length; i++) {
          v = validateEntry(rows[i], nowMs);
          if (v.error)
            return { ok: false, error: v.error, index: i };
          if (entryById(v.entry.id) || validated.some(
              function (x) { return x.id === v.entry.id; }))
            return { ok: false, error: "duplicate-id",
              index: i };
          validated.push(v.entry);
        }
        pushUndo();
        validated.forEach(function (e) { entries.push(e); });
        touch(nowMs); emit("entry", null);
        return { ok: true, imported: validated.length };
      },
      // requestImport: requests the import.
      requestImport: function (format, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var f = String(format || "").toLowerCase();
        if (!inList(["csv", "json", "kdbx", "1pux",
            "bitwarden"], f))
          return { ok: false, error: "bad-format" };
        logAudit("import-requested", null, nowMs);
        touch(nowMs);
        return { ok: true, intent: { type: "vault-import",
          format: f } };
      },
      // requestExport: asks the host to export data via an intent.
      requestExport: function (format, opts, nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        var f = String(format || "json").toLowerCase();
        if (!inList(["json", "csv", "kdbx"], f))
          return { ok: false, error: "bad-format" };
        opts = opts || {};
        logAudit("export-requested", null, nowMs);
        touch(nowMs);
        // Metadata export can be produced here; a full
        // credential export is host-crypto only and is
        // never materialised in this model.
        if (opts.metadataOnly)
          return { ok: true,
            metadata: entries.filter(function (e) {
              return !e.trashed; }).map(function (e) {
                return entryView(e, nowMs); }),
            intent: { type: "vault-export", format: f,
              metadataOnly: true,
              entries: entries.length } };
        return { ok: true, intent: { type: "vault-export",
          format: f, metadataOnly: false,
          entries: entries.length,
          warning: "host-encrypts-export" } };
      },
      // requestSync: requests the sync.
      requestSync: function (nowMs) {
        var denied = requireUnlocked();
        if (denied) return denied;
        logAudit("sync-requested", null, nowMs);
        touch(nowMs);
        return { ok: true, intent: { type: "vault-sync",
          vault: name, entries: entries.length } };
      },
      // reportSync: reports the sync.
      reportSync: function (stateName, nowMs) {
        if (!inList(["syncing", "synced", "failed",
            "conflict"], stateName || "synced"))
          return { ok: false, error: "bad-state" };
        syncState = { state: stateName || "synced",
          atMs: Math.round(num(nowMs) || 0) };
        emit("sync", null);
        return { ok: true, sync: clone(syncState) };
      },
      // syncState: returns the sync state.
      syncState: function () { return clone(syncState); },

      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { entries: entries.filter(function (e) {
            return !e.trashed; }).length,
          trashed: entries.filter(function (e) {
            return e.trashed; }).length,
          folders: folders.length,
          favourites: entries.filter(function (e) {
            return e.favourite && !e.trashed; }).length,
          locked: locked,
          healthScore: model.health(nowMs).score,
          audit: audit.length, dirty: dirty,
          savedMs: savedMs };
      },
      // requestSave: asks the host to persist a snapshot via an intent.
      requestSave: function (nowMs) {
        return { ok: true, intent: { type: "vault-save",
          vault: name, entries: entries.length,
          folders: folders.length,
          atMs: Math.round(num(nowMs) || 0) } };
      },
      // reportSaved: records that the host persisted a snapshot.
      reportSaved: function (nowMs) {
        dirty = false;
        savedMs = Math.round(num(nowMs) || 0);
        emit("saved", null);
        return { ok: true, savedMs: savedMs };
      },
      // canUndo: reports whether undo is available.
      canUndo: function () { return undoStack.length > 0; },
      // canRedo: reports whether redo is available.
      canRedo: function () { return redoStack.length > 0; },
      // undo: undoes the last change.
      undo: function () {
        var denied = requireUnlocked();
        if (denied) return denied;
        if (!undoStack.length)
          return { ok: false, error: "nothing-to-undo" };
        redoStack.push(state());
        applyState(undoStack.pop());
        dirty = true; emit("undo", null);
        return { ok: true, entries: entries.length };
      },
      // redo: redoes the last undone change.
      redo: function () {
        var denied = requireUnlocked();
        if (denied) return denied;
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        dirty = true; emit("redo", null);
        return { ok: true, entries: entries.length };
      },
      // view: builds the read-only view of the current state.
      // UI: password vault surface descriptor/view.
      view: function (nowMs) {
        return { settings: model.settings(),
          folders: model.folders(),
          entries: model.entries({}, nowMs),
          health: model.health(nowMs),
          stats: model.stats(nowMs),
          canUndo: model.canUndo(), canRedo: model.canRedo() };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var s = state();
        s.audit = clone(audit);
        s.savedMs = savedMs;
        // Deliberately no locked/session fields: a
        // snapshot can never resurrect an unlocked
        // vault.
        return s;
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.entries instanceof Array) ||
            !(snap.folders instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false,
            errors: ["secret-field-refused:" + topSecret] };
        var prior = state(), priorAudit = clone(audit);
        var errors = [];
        name = clean(snap.name, MAX_NAME) || name;
        autoLockMs = clamp(Math.round(
          num(snap.autoLockMs) === null ? autoLockMs :
            snap.autoLockMs), 0, 86400000);
        clipboardClearMs = clamp(Math.round(
          num(snap.clipboardClearMs) === null ?
            clipboardClearMs : snap.clipboardClearMs),
          0, 600000);
        folders = []; entries = [];
        if (snap.folders.length > MAX_FOLDERS)
          errors.push("folders-full");
        snap.folders.slice(0, MAX_FOLDERS).forEach(
          function (raw, i) {
            var secret = secretFieldIn(raw);
            if (secret) {
              errors.push("secret-field-refused:" + secret +
                ":folder:" + i);
              return;
            }
            var folderName = raw && clean(raw.name, MAX_NAME);
            if (!folderName) {
              errors.push("bad-name:folder:" + i); return;
            }
            var folder = { id: clean(raw.id, MAX_ID) ||
              "folder" + (++seq), name: folderName };
            if (folderById(folder.id)) {
              errors.push("duplicate-id:folder:" + i);
              return;
            }
            folders.push(folder);
          });
        if (snap.entries.length > MAX_ENTRIES)
          errors.push("entries-full");
        snap.entries.slice(0, MAX_ENTRIES).forEach(
          function (raw, i) {
            var v = validateEntry(raw, nowMs);
            if (v.error) {
              errors.push(v.error + ":entry:" + i); return;
            }
            if (entryById(v.entry.id)) {
              errors.push("duplicate-id:entry:" + i);
              return;
            }
            entries.push(v.entry);
          });
        if (errors.length) {
          applyState(prior);
          audit = priorAudit;
          return { ok: false, errors: errors };
        }
        audit = (snap.audit instanceof Array ? snap.audit : [])
          .slice(-MAX_AUDIT).filter(function (a) {
            return a && inList(AUDIT_ACTIONS, a.action);
          }).map(function (a) {
            return { action: a.action,
              entryId: clean(a.entryId, MAX_ID) || null,
              atMs: Math.round(num(a.atMs) || 0) };
          });
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = []; dirty = false;
        savedMs = num(snap.savedMs) === null ? null :
          Math.round(snap.savedMs);
        // Always locked after restore, whatever the
        // snapshot claimed.
        locked = true; unlockExpiresMs = null;
        unlockFailures = 0; lockedUntilMs = null;
        syncState = null;
        emit("restore", null);
        return { ok: true, errors: [], locked: true };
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

    undoStack = []; redoStack = []; dirty = false;
    return model;
  }

  return { createPasswordVault: createPasswordVault,
    KINDS: KINDS.slice(0),
    SECRET_FIELDS: SECRET_FIELDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PasswordVaultModel;
if (typeof globalThis !== "undefined")
  globalThis.PasswordVaultModel = PasswordVaultModel;
