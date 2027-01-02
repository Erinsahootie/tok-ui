// Persistence adapter (tok-ui 0.99.2): pure JS, ES5.
// Models expose snapshot() (and most restore()); until
// now every host invented its own envelope, versioning
// and corruption handling. This is the one stated seam:
// a versioned envelope over a tiny storage contract,
// with migration and honest per-model restore reports.
//
// Storage contract (host-owned bytes, e.g. a file, a
// settings key, localStorage-shaped shim):
//   { get(key) -> string|null, set(key, string),
//     remove(key) }
// createMemoryStorage() is the fake for tests/demos.
//
// Envelope v2 (current):
//   { format: "tok-ui-snapshot", version: 2,
//     savedAtMs, models: { name: snapshot, ... } }
// v1 (legacy, migrated on load): a bare
//   { version: 1, models: {...} } or a bare models map
//   { name: snapshot, ... } with no envelope at all.
// A newer-than-known version is refused, never guessed
// at: downgrading a snapshot silently loses state.
// Rules: validation never throws; corrupt JSON, wrong
// format and oversize payloads report {ok:false,
// reason}; a snapshot containing a secret-shaped key
// (password/token/secret/credential/api-key, any depth)
// is refused on save AND on load, so persistence can
// never become the place a secret leaks into. Restore
// reports per model: restored / skipped-no-restore
// (a model with no restore(); the last snapshot-only
// models -- apps/dock/notifications/workspaces/wm --
// gained restore in 0.99.9) / failed with
// the model's own errors. Nothing is half-applied
// silently: the report is the result.
var PersistenceAdapter = (function () {
  var FORMAT = "tok-ui-snapshot";
  var VERSION = 2;
  var MAX_BYTES = 1048576; // 1 MiB envelope cap
  var MAX_MODELS = 128;
  var SECRET_KEY = /(pass(word|phrase)?|token|secret|credential|api[-_]?key|private[-_]?key|session[-_]?key)/i;

  // isObj: reports whether a value is a plain object (not null, not an
  // array).
  function isObj(v) {
    return !!v && typeof v === "object" &&
      Object.prototype.toString.call(v) !==
        "[object Array]";
  }
  // findSecret: finds the secret.
  function findSecret(v, depth) {
    if (!v || typeof v !== "object" || depth > 12)
      return null;
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k))
        continue;
      if (SECRET_KEY.test(k)) return k;
      var hit = findSecret(v[k], depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  // validName: reports whether it is valid the name.
  function validName(name) {
    return typeof name === "string" &&
      /^[a-z][a-z0-9-]{0,63}$/.test(name);
  }

  // createMemoryStorage: creates the memory storage model with validated
  // state and intents.
  function createMemoryStorage() {
    var data = {};
    return {
      // get: returns.
      get: function (key) {
        return Object.prototype.hasOwnProperty.call(
          data, key) ? data[key] : null;
      },
      // set: sets.
      set: function (key, value) {
        data[key] = String(value);
      },
      // remove: removes.
      remove: function (key) { delete data[key]; },
      // dump: returns the dump.
      dump: function () {
        var out = {};
        for (var k in data) out[k] = data[k];
        return out;
      }
    };
  }

  // Pure envelope migration, exported for hosts/tests.
  function migrate(raw) {
    if (!isObj(raw))
      return { ok: false, reason: "not-an-object" };
    if (raw.format !== undefined &&
        raw.format !== FORMAT)
      return { ok: false, reason: "bad-format" };
    var version = raw.version;
    var models = null, from = null;
    if (version === VERSION && isObj(raw.models)) {
      models = raw.models; from = 2;
    } else if (version === 1 && isObj(raw.models)) {
      models = raw.models; from = 1;
    } else if (version === undefined &&
        raw.format === undefined) {
      models = raw; from = 1; // bare models map
    } else if (typeof version === "number" &&
        version > VERSION) {
      return { ok: false,
        reason: "version-too-new", version: version };
    } else {
      return { ok: false, reason: "bad-envelope" };
    }
    var names = Object.keys(models);
    if (names.length > MAX_MODELS)
      return { ok: false, reason: "too-many-models" };
    for (var i = 0; i < names.length; i++)
      if (!validName(names[i]))
        return { ok: false,
          reason: "bad-model-name", name: names[i] };
    var secret = findSecret(models, 0);
    if (secret)
      return { ok: false, reason: "secret-key",
        key: secret };
    return { ok: true, migratedFrom: from,
      envelope: { format: FORMAT, version: VERSION,
        savedAtMs: typeof raw.savedAtMs === "number"
          ? raw.savedAtMs : null,
        models: models } };
  }

  // createSnapshotStore: creates the snapshot store model with validated
  // state and intents.
  function createSnapshotStore(opts) {
    opts = opts || {};
    var storage = opts.storage || createMemoryStorage();
    var key = typeof opts.key === "string" && opts.key
      ? opts.key : "tok-ui/shell-snapshot";
    var maxBytes = typeof opts.maxBytes === "number" &&
      opts.maxBytes > 0 ? opts.maxBytes : MAX_BYTES;

    // models: { name: instance-with-snapshot() |
    //           plain snapshot object }
    function save(models, nowMs) {
      if (!isObj(models))
        return { ok: false, reason: "not-an-object" };
      var names = Object.keys(models);
      if (names.length > MAX_MODELS)
        return { ok: false, reason: "too-many-models" };
      var snaps = {}, saved = [], skipped = [];
      for (var i = 0; i < names.length; i++) {
        var name = names[i];
        if (!validName(name))
          return { ok: false,
            reason: "bad-model-name", name: name };
        var m = models[name];
        var snap = null;
        try {
          snap = m && typeof m.snapshot === "function"
            ? m.snapshot() : m;
        } catch (e) {
          skipped.push({ name: name,
            reason: "snapshot-threw" });
          continue;
        }
        if (!isObj(snap)) {
          skipped.push({ name: name,
            reason: "no-snapshot" });
          continue;
        }
        snaps[name] = snap;
        saved.push(name);
      }
      var secret = findSecret(snaps, 0);
      if (secret)
        return { ok: false, reason: "secret-key",
          key: secret };
      var envelope = { format: FORMAT,
        version: VERSION,
        savedAtMs: typeof nowMs === "number"
          ? nowMs : null,
        models: snaps };
      var text;
      try {
        text = JSON.stringify(envelope);
      } catch (e) {
        return { ok: false, reason: "not-json-safe" };
      }
      if (text.length > maxBytes)
        return { ok: false, reason: "too-large",
          bytes: text.length, maxBytes: maxBytes };
      try {
        storage.set(key, text);
      } catch (e) {
        return { ok: false, reason: "storage-failed",
          message: String(e && e.message || e) };
      }
      return { ok: true, saved: saved,
        skipped: skipped, bytes: text.length,
        version: VERSION };
    }

    // load: loads state from the host or a snapshot.
    function load() {
      var text;
      try {
        text = storage.get(key);
      } catch (e) {
        return { ok: false, reason: "storage-failed",
          message: String(e && e.message || e) };
      }
      if (text === null || text === undefined)
        return { ok: false, reason: "empty" };
      if (typeof text !== "string" ||
          text.length > maxBytes)
        return { ok: false, reason: "too-large" };
      var raw;
      try {
        raw = JSON.parse(text);
      } catch (e) {
        return { ok: false, reason: "corrupt-json" };
      }
      var mig = migrate(raw);
      if (!mig.ok) return mig;
      return { ok: true, envelope: mig.envelope,
        migratedFrom: mig.migratedFrom,
        models: Object.keys(mig.envelope.models) };
    }

    // instances: { name: instance } -- restore where the
    // model supports it, report the rest by name.
    function restoreInto(instances, nowMs) {
      var loaded = load();
      if (!loaded.ok) return loaded;
      var report = { ok: true,
        migratedFrom: loaded.migratedFrom,
        restored: [], skipped: [], failed: [] };
      var snaps = loaded.envelope.models;
      for (var name in snaps) {
        if (!Object.prototype.hasOwnProperty.call(
            snaps, name)) continue;
        var inst = instances && instances[name];
        if (!inst ||
            typeof inst.restore !== "function") {
          report.skipped.push({ name: name,
            reason: inst ? "no-restore"
              : "no-instance" });
          continue;
        }
        var r;
        try {
          r = inst.restore(snaps[name], nowMs);
        } catch (e) {
          report.failed.push({ name: name,
            reason: "restore-threw" });
          continue;
        }
        // Only an explicit {ok:true} counts: a bare
        // boolean (wm restore(id) un-minimize shape)
        // must never read as snapshot-restored.
        if (r && r.ok === true)
          report.restored.push(name);
        else
          report.failed.push({ name: name,
            reason: (r && r.reason) ||
              "restore-no-ok",
            errors: (r && r.errors) || null });
      }
      report.ok = report.failed.length === 0;
      return report;
    }

    return { save: save, load: load,
      restoreInto: restoreInto,
      // clear: clears.
      clear: function () {
        try { storage.remove(key); }
        catch (e) { /* clear is best-effort */ }
        return { ok: true };
      },
      // key: returns the key.
      key: function () { return key; } };
  }

  return { createSnapshotStore: createSnapshotStore,
    createMemoryStorage: createMemoryStorage,
    migrate: migrate, FORMAT: FORMAT,
    VERSION: VERSION, MAX_BYTES: MAX_BYTES };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PersistenceAdapter;
if (typeof globalThis !== "undefined")
  globalThis.PersistenceAdapter = PersistenceAdapter;
