// Virtual machines / containers model (rustos UI
// R58): pure JS, ES5. Host-reported capacity
// (cores, RAM, hardware acceleration) and guests --
// VMs and containers -- with resource accounting and
// overcommit policy, a start/stop/pause/resume/
// suspend/reset state machine, port-forward and
// shared-folder validation with conflict refusal,
// snapshots, autostart planning and health. The host
// owns the hypervisor/container runtime: this model
// emits vm-* / container-* intents and stores only
// host-reported state and stats, never claiming a
// guest is running on its own say-so. Guest
// passwords, SSH keys and registry credentials are
// refused outright; anything credential-shaped moves
// through a host prompt. Deterministic: callers pass
// nowMs, nothing reads a clock, validation never
// throws, caps explicit. Snapshot keeps guest
// definitions/settings/history; live state never
// restores (running guests come back stopped, stats
// cleared, host capacity stale), a bad restore rolls
// back. Undo/redo covers settings and guest edits.
var VirtualizationModel = (function () {
  var MAX_GUESTS = 128, MAX_SNAPSHOTS = 64;
  var MAX_PORTS = 64, MAX_SHARES = 32;
  var MAX_HISTORY = 200, MAX_UNDO = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_PATH = 512;
  var KINDS = ["vm", "container"];
  var STATES = ["stopped", "starting", "running",
    "paused", "stopping", "suspended", "error"];
  var LIVE_STATES = ["starting", "running", "paused",
    "stopping"];
  var ACCEL = ["kvm", "hvf", "whpx", "xen", "none",
    "unknown"];
  var NET_MODES = ["nat", "bridged", "host-only",
    "none"];
  var PROTOCOLS = ["tcp", "udp"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "sshkey", "token", "accesstoken", "refreshtoken",
    "sessiontoken", "apikey", "credential",
    "credentials", "pin", "otp", "totp", "seed",
    "salt", "recoverycode", "biometric",
    "fingerprint"];
  var MIB = 1048576;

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
  // cleanPath: returns a normalised path, or null when unsafe.
  function cleanPath(p) {
    if (typeof p !== "string") return null;
    p = p.replace(/[\x00-\x1f\x7f]/g, "").trim();
    if (!p || p.length > MAX_PATH) return null;
    if (p.charAt(0) !== "/") return null;
    if (p.indexOf("..") >= 0) return null;
    return p;
  }
  // bytes: returns the bytes.
  function bytes(v) {
    var n = num(v);
    return n === null ? null :
      Math.max(0, Math.round(n));
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return { cpuOvercommit: 2, ramReserveBytes:
        1024 * MIB, allowSoftwareVm: false,
      confirmForceStop: true, confirmDelete: true,
      defaultNetwork: "nat", snapshotWarnDays: 30 };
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
    if (raw.cpuOvercommit !== undefined) {
      var oc = num(raw.cpuOvercommit);
      if (oc === null) errors.push("bad-cpuOvercommit");
      else s.cpuOvercommit =
        clamp(Math.round(oc * 10) / 10, 1, 16);
    }
    if (raw.ramReserveBytes !== undefined) {
      var rr = bytes(raw.ramReserveBytes);
      if (rr === null)
        errors.push("bad-ramReserveBytes");
      else s.ramReserveBytes = rr;
    }
    if (raw.snapshotWarnDays !== undefined) {
      var sw = num(raw.snapshotWarnDays);
      if (sw === null)
        errors.push("bad-snapshotWarnDays");
      else s.snapshotWarnDays =
        clamp(Math.round(sw), 1, 3650);
    }
    if (raw.defaultNetwork !== undefined) {
      if (!inList(NET_MODES, raw.defaultNetwork))
        errors.push("bad-defaultNetwork");
      else s.defaultNetwork = raw.defaultNetwork;
    }
    ["allowSoftwareVm", "confirmForceStop",
     "confirmDelete"].forEach(function (k) {
      if (raw[k] !== undefined) s[k] = !!raw[k];
    });
    return { settings: s, errors: errors };
  }
  // validatePorts: validates the ports.
  function validatePorts(raw, errors, guestId) {
    var ports = [];
    var seen = {};
    (Array.isArray(raw) ? raw.slice(0, MAX_PORTS) : [])
      .forEach(function (rp) {
        if (!rp || typeof rp !== "object") {
          errors.push("bad-port:" + guestId);
          return;
        }
        var host = num(rp.host), guest = num(rp.guest);
        var proto = inList(PROTOCOLS, rp.protocol) ?
          rp.protocol : "tcp";
        if (host === null || guest === null ||
            host < 1 || host > 65535 ||
            guest < 1 || guest > 65535) {
          errors.push("bad-port:" + guestId);
          return;
        }
        host = Math.round(host);
        guest = Math.round(guest);
        var key = proto + ":" + host;
        if (seen[key]) {
          errors.push("duplicate-port:" + key);
          return;
        }
        seen[key] = true;
        ports.push({ host: host, guest: guest,
          protocol: proto });
      });
    return ports;
  }
  // validateShares: validates the shares.
  function validateShares(raw, errors, guestId) {
    var shares = [];
    var seen = {};
    (Array.isArray(raw) ? raw.slice(0, MAX_SHARES) : [])
      .forEach(function (rs) {
        if (!rs || typeof rs !== "object") {
          errors.push("bad-share:" + guestId);
          return;
        }
        var hp = cleanPath(rs.hostPath);
        var gp = cleanPath(rs.guestPath);
        if (!hp || !gp) {
          errors.push("bad-share-path:" + guestId);
          return;
        }
        if (seen[gp]) {
          errors.push("duplicate-share:" + gp);
          return;
        }
        seen[gp] = true;
        shares.push({ hostPath: hp, guestPath: gp,
          readonly: !!rs.readonly });
      });
    return shares;
  }
  // validateGuest: validates the guest.
  function validateGuest(raw, errors) {
    if (!raw || typeof raw !== "object") {
      errors.push("bad-guest");
      return null;
    }
    if (secretFieldIn(raw)) {
      errors.push("secret-field");
      return null;
    }
    if (!validId(raw.id)) {
      errors.push("bad-guest-id");
      return null;
    }
    var name = clean(raw.name, MAX_NAME);
    if (!name) {
      errors.push("bad-guest-name:" + raw.id);
      return null;
    }
    var kind = inList(KINDS, raw.kind) ? raw.kind :
      null;
    if (!kind) {
      errors.push("bad-guest-kind:" + raw.id);
      return null;
    }
    var vcpus = num(raw.vcpus);
    if (vcpus === null || vcpus < 1 || vcpus > 256) {
      errors.push("bad-vcpus:" + raw.id);
      return null;
    }
    var ram = bytes(raw.ramBytes);
    if (ram === null || ram < 16 * MIB) {
      errors.push("bad-ram:" + raw.id);
      return null;
    }
    var disk = bytes(raw.diskBytes);
    var snapshots = [];
    var snapSeen = {};
    (Array.isArray(raw.snapshots) ?
      raw.snapshots.slice(0, MAX_SNAPSHOTS) : [])
      .forEach(function (rs) {
        if (!rs || !validId(rs.id)) {
          errors.push("bad-snapshot:" + raw.id);
          return;
        }
        if (snapSeen[rs.id]) {
          errors.push("duplicate-snapshot:" + rs.id);
          return;
        }
        snapSeen[rs.id] = true;
        snapshots.push({ id: rs.id,
          name: clean(rs.name, MAX_NAME) || rs.id,
          createdMs: Math.round(num(rs.createdMs) || 0),
          sizeBytes: bytes(rs.sizeBytes) });
      });
    return { id: raw.id, name: name, kind: kind,
      image: clean(raw.image, MAX_NAME),
      os: clean(raw.os, MAX_NAME),
      state: inList(STATES, raw.state) ? raw.state :
        "stopped",
      vcpus: Math.round(vcpus), ramBytes: ram,
      diskBytes: disk,
      network: inList(NET_MODES, raw.network) ?
        raw.network : "nat",
      autostart: !!raw.autostart,
      ports: validatePorts(raw.ports, errors, raw.id),
      sharedFolders: validateShares(
        raw.sharedFolders, errors, raw.id),
      snapshots: snapshots,
      createdMs: raw.createdMs === undefined ||
        raw.createdMs === null ? null :
        Math.round(num(raw.createdMs) || 0),
      lastStartedMs: raw.lastStartedMs === undefined ||
        raw.lastStartedMs === null ? null :
        Math.round(num(raw.lastStartedMs) || 0),
      error: clean(raw.error, MAX_NAME),
      stats: null };
  }

  // createVirtualization: creates the virtualization model with
  // validated state and intents.
  function createVirtualization(opts) {
    opts = opts || {};
    var settings = validateSettings(
      opts.settings || {}, defaultSettings()).settings;
    var host = null;
    var guests = [];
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
    function record(action, guestId, error, atMs) {
      history.push({ id: "hist-" + (++seq),
        action: action, guestId: guestId || null,
        error: clean(error, MAX_NAME),
        atMs: Math.round(num(atMs) || 0) });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    // guestById: returns the guest by id.
    function guestById(id) {
      for (var i = 0; i < guests.length; i++)
        if (guests[i].id === id) return guests[i];
      return null;
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push({ settings: clone(settings),
        guests: clone(guests) });
      if (undoStack.length > MAX_UNDO)
        undoStack.shift();
      redoStack = [];
    }
    // allocated: returns the allocated.
    function allocated(excludeId) {
      var cpu = 0, ram = 0, disk = 0, live = 0;
      guests.forEach(function (g) {
        if (g.id === excludeId) return;
        if (inList(LIVE_STATES, g.state) ||
            g.state === "suspended") {
          cpu += g.vcpus;
          ram += g.ramBytes;
          live++;
        }
        disk += g.diskBytes || 0;
      });
      return { vcpus: cpu, ramBytes: ram,
        diskBytes: disk, live: live };
    }
    // portConflicts: returns the port conflicts.
    function portConflicts(candidate, excludeId,
      includeAutostart) {
      var conflicts = [];
      var mine = {};
      candidate.ports.forEach(function (p) {
        mine[p.protocol + ":" + p.host] = true;
      });
      guests.forEach(function (g) {
        if (g.id === excludeId) return;
        if (!inList(LIVE_STATES, g.state) &&
            !(includeAutostart && g.autostart))
          return;
        g.ports.forEach(function (p) {
          var key = p.protocol + ":" + p.host;
          if (mine[key])
            conflicts.push({ port: key,
              guestId: g.id });
        });
      });
      return conflicts;
    }
    // capacityCheck: checks the capacity.
    function capacityCheck(guest) {
      if (!host)
        return { ok: false, error: "host-unknown" };
      if (guest.kind === "vm" &&
          (host.accel === "none" ||
           host.accel === "unknown") &&
          !settings.allowSoftwareVm)
        return { ok: false,
          error: "no-acceleration" };
      var alloc = allocated(guest.id);
      var cpuCap = Math.floor(
        host.cpuCores * settings.cpuOvercommit);
      if (alloc.vcpus + guest.vcpus > cpuCap)
        return { ok: false, error: "cpu-overcommit",
          allocated: alloc.vcpus, cap: cpuCap };
      var ramCap = Math.max(0,
        host.ramBytes - settings.ramReserveBytes);
      if (alloc.ramBytes + guest.ramBytes > ramCap)
        return { ok: false, error: "ram-exceeded",
          allocated: alloc.ramBytes, cap: ramCap };
      var conflicts = portConflicts(guest, guest.id);
      if (conflicts.length)
        return { ok: false, error: "port-conflict",
          conflicts: conflicts };
      return { ok: true };
    }
    // intentFor: returns the intent for.
    function intentFor(guest, action, extra) {
      var intent = { type: (guest.kind === "vm" ?
          "vm-" : "container-") + action,
        guestId: guest.id, kind: guest.kind };
      if (extra) Object.keys(extra).forEach(
        function (k) { intent[k] = extra[k]; });
      return intent;
    }
    // transition: transitions.
    function transition(guest, to, action, nowMs,
        extra) {
      guest.state = to;
      guest.error = null;
      if (to === "starting")
        guest.lastStartedMs =
          Math.round(num(nowMs) || 0);
      record(action + "-requested", guest.id, null,
        nowMs);
      emit("virtualization-guest", clone(guest));
      return { ok: true, guest: clone(guest),
        intent: intentFor(guest, action, extra) };
    }

    var model = {
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        var v = validateSettings(patch || {}, settings);
        if (v.errors.length)
          return { ok: false, errors: v.errors };
        pushUndo();
        settings = v.settings;
        emit("virtualization-settings",
          clone(settings));
        return { ok: true, settings: clone(settings) };
      },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length) return { ok: false };
        redoStack.push({ settings: clone(settings),
          guests: clone(guests) });
        var prev = undoStack.pop();
        settings = prev.settings;
        guests = prev.guests;
        emit("virtualization-restore", null);
        return { ok: true };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length) return { ok: false };
        undoStack.push({ settings: clone(settings),
          guests: clone(guests) });
        var next = redoStack.pop();
        settings = next.settings;
        guests = next.guests;
        emit("virtualization-restore", null);
        return { ok: true };
      },

      // reportHost: reports the host.
      reportHost: function (raw, nowMs) {
        if (!raw || typeof raw !== "object" ||
            secretFieldIn(raw))
          return { ok: false, errors: ["bad-host"] };
        var cores = num(raw.cpuCores);
        var ram = bytes(raw.ramBytes);
        if (cores === null || cores < 1 ||
            ram === null || ram === 0)
          return { ok: false, errors: ["bad-host"] };
        host = { cpuCores: Math.round(cores),
          ramBytes: ram,
          accel: inList(ACCEL, raw.accel) ? raw.accel :
            "unknown",
          nested: !!raw.nested,
          storageFreeBytes: bytes(
            raw.storageFreeBytes),
          reportedMs: Math.round(num(nowMs) || 0),
          stale: false };
        emit("virtualization-host", clone(host));
        return { ok: true, host: clone(host) };
      },
      // host: returns the host.
      host: function () {
        return host ? clone(host) : null;
      },
      // reportGuests: reports the guests.
      reportGuests: function (rawList, nowMs) {
        if (!Array.isArray(rawList))
          return { ok: false, errors: ["bad-guests"] };
        var errors = [];
        var next = [];
        var seen = {};
        rawList.slice(0, MAX_GUESTS)
          .forEach(function (raw) {
            var g = validateGuest(raw, errors);
            if (!g) return;
            if (seen[g.id]) {
              errors.push("duplicate-guest:" + g.id);
              return;
            }
            seen[g.id] = true;
            var prev = guestById(g.id);
            if (prev) g.stats = prev.stats;
            next.push(g);
          });
        if (errors.length)
          return { ok: false, errors: errors };
        guests = next;
        emit("virtualization-guests",
          { count: guests.length });
        return { ok: true, count: guests.length };
      },
      // guests: returns the guests.
      guests: function (query) {
        query = query || {};
        var out = guests.filter(function (g) {
          if (query.kind && g.kind !== query.kind)
            return false;
          if (query.state && g.state !== query.state)
            return false;
          if (query.text) {
            var t = String(query.text).toLowerCase();
            var hay = (g.id + " " + g.name + " " +
              (g.image || "") + " " +
              (g.os || "")).toLowerCase();
            if (hay.indexOf(t) < 0) return false;
          }
          return true;
        }).map(clone);
        out.sort(function (a, b) {
          return a.name < b.name ? -1 :
            a.name > b.name ? 1 : 0;
        });
        return out;
      },
      // guest: returns the guest.
      guest: function (id) {
        var g = guestById(id);
        return g ? clone(g) : null;
      },
      // capacity: returns the capacity.
      capacity: function () {
        var alloc = allocated(null);
        if (!host)
          return { hostKnown: false,
            allocated: alloc, guests: guests.length };
        return { hostKnown: true, stale: host.stale,
          cpuCores: host.cpuCores,
          cpuCap: Math.floor(host.cpuCores *
            settings.cpuOvercommit),
          ramBytes: host.ramBytes,
          ramCap: Math.max(0, host.ramBytes -
            settings.ramReserveBytes),
          accel: host.accel, allocated: alloc,
          guests: guests.length,
          running: guests.filter(function (g) {
            return g.state === "running";
          }).length };
      },
      // autostartPlan: plans the autostart.
      autostartPlan: function () {
        // Deterministic order; each entry checked
        // against the guests planned before it.
        var planned = [];
        var skipped = [];
        var cpu = 0, ram = 0;
        var ports = {};
        guests.filter(function (g) {
          return g.autostart &&
            g.state === "stopped";
        }).sort(function (a, b) {
          return a.name < b.name ? -1 : 1;
        }).forEach(function (g) {
          var why = null;
          if (!host) why = "host-unknown";
          else if (g.kind === "vm" &&
              (host.accel === "none" ||
               host.accel === "unknown") &&
              !settings.allowSoftwareVm)
            why = "no-acceleration";
          else if (cpu + g.vcpus > Math.floor(
              host.cpuCores * settings.cpuOvercommit))
            why = "cpu-overcommit";
          else if (ram + g.ramBytes > Math.max(0,
              host.ramBytes -
                settings.ramReserveBytes))
            why = "ram-exceeded";
          else {
            for (var i = 0; i < g.ports.length; i++) {
              var key = g.ports[i].protocol + ":" +
                g.ports[i].host;
              if (ports[key]) {
                why = "port-conflict";
                break;
              }
            }
          }
          if (why) {
            skipped.push({ guestId: g.id,
              error: why });
            return;
          }
          cpu += g.vcpus;
          ram += g.ramBytes;
          g.ports.forEach(function (p) {
            ports[p.protocol + ":" + p.host] = true;
          });
          planned.push(g.id);
        });
        return { planned: planned, skipped: skipped };
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        var issues = [];
        var score = 100;
        if (!host) {
          issues.push({ kind: "host-unknown" });
          score -= 20;
        } else {
          if (host.stale) {
            issues.push({ kind: "host-stale" });
            score -= 5;
          }
          if (host.accel === "none" ||
              host.accel === "unknown") {
            var vms = guests.filter(function (g) {
              return g.kind === "vm";
            }).length;
            if (vms) {
              issues.push({ kind: "no-acceleration",
                vms: vms });
              score -= 15;
            }
          }
          var alloc = allocated(null);
          if (alloc.ramBytes > Math.max(0,
              host.ramBytes -
                settings.ramReserveBytes)) {
            issues.push({ kind: "ram-pressure" });
            score -= 15;
          }
        }
        var now = num(nowMs);
        guests.forEach(function (g) {
          if (g.state === "error") {
            issues.push({ guestId: g.id,
              kind: "guest-error", error: g.error });
            score -= 15;
          }
          if (now !== null && g.snapshots.length) {
            var newest = Math.max.apply(null,
              g.snapshots.map(function (s) {
                return s.createdMs;
              }));
            // ageDays: returns the age days.
            var ageDays = (now - newest) / 86400000;
            if (ageDays > settings.snapshotWarnDays) {
              issues.push({ guestId: g.id,
                kind: "snapshot-old",
                ageDays: Math.floor(ageDays) });
              score -= 5;
            }
          }
        });
        return { score: clamp(score, 0, 100),
          issues: issues };
      },

      // requestCreate: requests the create.
      requestCreate: function (raw, nowMs) {
        if (!raw || typeof raw !== "object" ||
            secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        var errors = [];
        var g = validateGuest(raw, errors);
        if (!g || errors.length)
          return { ok: false,
            error: errors[0] || "bad-guest",
            errors: errors };
        if (guestById(g.id))
          return { ok: false, error: "duplicate-guest" };
        if (guests.length >= MAX_GUESTS)
          return { ok: false, error: "too-many" };
        if (!g.image)
          return { ok: false, error: "image-required" };
        if (host && g.diskBytes !== null &&
            host.storageFreeBytes !== null &&
            g.diskBytes > host.storageFreeBytes)
          return { ok: false,
            error: "insufficient-storage" };
        var conflicts = portConflicts(g, g.id, true);
        if (conflicts.length && g.autostart)
          return { ok: false, error: "port-conflict",
            conflicts: conflicts };
        pushUndo();
        g.state = "stopped";
        g.createdMs = Math.round(num(nowMs) || 0);
        guests.push(g);
        record("create-requested", g.id, null, nowMs);
        emit("virtualization-guest", clone(g));
        return { ok: true, guest: clone(g),
          intent: intentFor(g, "create",
            { image: g.image, vcpus: g.vcpus,
              ramBytes: g.ramBytes,
              diskBytes: g.diskBytes,
              network: g.network,
              credentialSetup: "host-prompt" }) };
      },
      // patchGuest: returns the patch guest.
      patchGuest: function (id, patch, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (!patch || typeof patch !== "object" ||
            secretFieldIn(patch))
          return { ok: false, error: "secret-field" };
        var merged = clone(g);
        delete merged.stats;
        Object.keys(patch).forEach(function (k) {
          if (k !== "id" && k !== "state" &&
              k !== "snapshots")
            merged[k] = patch[k];
        });
        var errors = [];
        var next = validateGuest(merged, errors);
        if (!next || errors.length)
          return { ok: false,
            error: errors[0] || "bad-guest",
            errors: errors };
        var resourceChange =
          next.vcpus !== g.vcpus ||
          next.ramBytes !== g.ramBytes ||
          next.diskBytes !== g.diskBytes ||
          next.network !== g.network;
        if (resourceChange &&
            inList(LIVE_STATES, g.state))
          return { ok: false,
            error: "guest-live" };
        if (next.autostart &&
            (patch.autostart !== undefined ||
             patch.ports !== undefined)) {
          var conflicts = portConflicts(next, id,
            true);
          if (conflicts.length)
            return { ok: false,
              error: "port-conflict",
              conflicts: conflicts };
        }
        pushUndo();
        next.state = g.state;
        next.snapshots = g.snapshots;
        next.stats = g.stats;
        guests[guests.indexOf(g)] = next;
        record("patched", id, null, nowMs);
        emit("virtualization-guest", clone(next));
        return { ok: true, guest: clone(next) };
      },
      // requestClone: requests the clone.
      requestClone: function (id, newId, newName,
          nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (!validId(newId) || guestById(newId))
          return { ok: false, error: "bad-new-id" };
        if (guests.length >= MAX_GUESTS)
          return { ok: false, error: "too-many" };
        pushUndo();
        var copy = clone(g);
        copy.id = newId;
        copy.name = clean(newName, MAX_NAME) ||
          (g.name + " copy");
        copy.state = "stopped";
        copy.snapshots = [];
        copy.stats = null;
        copy.autostart = false;
        copy.error = null;
        copy.createdMs = Math.round(num(nowMs) || 0);
        guests.push(copy);
        record("clone-requested", newId, null, nowMs);
        emit("virtualization-guest", clone(copy));
        return { ok: true, guest: clone(copy),
          intent: intentFor(copy, "clone",
            { fromGuestId: id }) };
      },
      // requestDelete: requests the delete.
      requestDelete: function (id, opts, nowMs) {
        opts = opts || {};
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (inList(LIVE_STATES, g.state))
          return { ok: false, error: "guest-live" };
        if (settings.confirmDelete && !opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        pushUndo();
        guests.splice(guests.indexOf(g), 1);
        record("delete-requested", id, null, nowMs);
        emit("virtualization-guest",
          { id: id, deleted: true });
        return { ok: true,
          intent: intentFor(g, "delete",
            { deleteDisks: !!opts.deleteDisks }) };
      },

      // requestStart: requests the start.
      requestStart: function (id, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.state !== "stopped" &&
            g.state !== "error" &&
            g.state !== "suspended")
          return { ok: false,
            error: "bad-state:" + g.state };
        var cap = capacityCheck(g);
        if (!cap.ok) return cap;
        return transition(g, "starting", "start",
          nowMs, { resume: g.state === "suspended" });
      },
      // requestStop: requests the stop.
      requestStop: function (id, opts, nowMs) {
        opts = opts || {};
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (!inList(["running", "paused", "starting"],
            g.state))
          return { ok: false,
            error: "bad-state:" + g.state };
        if (opts.force && settings.confirmForceStop &&
            !opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        return transition(g, "stopping", "stop", nowMs,
          { force: !!opts.force });
      },
      // requestPause: requests the pause.
      requestPause: function (id, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.state !== "running")
          return { ok: false,
            error: "bad-state:" + g.state };
        return transition(g, "paused", "pause", nowMs);
      },
      // requestResume: requests the resume.
      requestResume: function (id, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.state !== "paused" &&
            g.state !== "suspended")
          return { ok: false,
            error: "bad-state:" + g.state };
        if (g.state === "suspended") {
          var cap = capacityCheck(g);
          if (!cap.ok) return cap;
        }
        return transition(g, "starting", "resume",
          nowMs);
      },
      // requestSuspend: requests the suspend.
      requestSuspend: function (id, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.kind !== "vm")
          return { ok: false,
            error: "containers-cannot-suspend" };
        if (g.state !== "running" &&
            g.state !== "paused")
          return { ok: false,
            error: "bad-state:" + g.state };
        return transition(g, "stopping", "suspend",
          nowMs);
      },
      // requestReset: requests the reset.
      requestReset: function (id, opts, nowMs) {
        opts = opts || {};
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.state !== "running" &&
            g.state !== "paused")
          return { ok: false,
            error: "bad-state:" + g.state };
        if (!opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        return transition(g, "starting", "reset",
          nowMs);
      },
      // reportState: reports the state.
      reportState: function (id, raw, nowMs) {
        raw = raw || {};
        if (secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (!inList(STATES, raw.state))
          return { ok: false, error: "bad-state" };
        g.state = raw.state;
        g.error = raw.state === "error" ?
          clean(raw.error, MAX_NAME) : null;
        if (raw.state === "stopped" ||
            raw.state === "error")
          g.stats = null;
        record("state-" + raw.state, id, g.error,
          nowMs);
        emit("virtualization-guest", clone(g));
        return { ok: true, guest: clone(g) };
      },
      // reportStats: reports the stats.
      reportStats: function (id, raw, nowMs) {
        raw = raw || {};
        if (secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.state !== "running" &&
            g.state !== "paused")
          return { ok: false,
            error: "bad-state:" + g.state };
        var cpu = num(raw.cpuPct);
        g.stats = {
          cpuPct: cpu === null ? null :
            clamp(Math.round(cpu * 10) / 10, 0,
              g.vcpus * 100),
          ramUsedBytes: bytes(raw.ramUsedBytes),
          diskUsedBytes: bytes(raw.diskUsedBytes),
          uptimeMs: bytes(raw.uptimeMs),
          atMs: Math.round(num(nowMs) || 0) };
        return { ok: true, stats: clone(g.stats) };
      },

      // requestSnapshot: requests the snapshot.
      requestSnapshot: function (id, name, nowMs) {
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        if (g.snapshots.length >= MAX_SNAPSHOTS)
          return { ok: false, error: "too-many" };
        var snap = { id: "snap-" + (++seq),
          name: clean(name, MAX_NAME) ||
            ("Snapshot " + seq),
          createdMs: Math.round(num(nowMs) || 0),
          sizeBytes: null };
        g.snapshots.push(snap);
        record("snapshot-requested", id, null, nowMs);
        emit("virtualization-guest", clone(g));
        return { ok: true, snapshot: clone(snap),
          intent: intentFor(g, "snapshot-create",
            { snapshotId: snap.id,
              live: g.state === "running" }) };
      },
      // requestSnapshotRestore: requests the snapshot restore.
      requestSnapshotRestore: function (id,
          snapshotId, opts, nowMs) {
        opts = opts || {};
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        var found = null;
        g.snapshots.forEach(function (s) {
          if (s.id === snapshotId) found = s;
        });
        if (!found) return { ok: false,
          error: "unknown-snapshot" };
        if (inList(LIVE_STATES, g.state))
          return { ok: false, error: "guest-live" };
        if (!opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        record("snapshot-restore-requested", id, null,
          nowMs);
        return { ok: true,
          intent: intentFor(g, "snapshot-restore",
            { snapshotId: snapshotId }) };
      },
      // requestSnapshotDelete: requests the snapshot delete.
      requestSnapshotDelete: function (id,
          snapshotId, opts, nowMs) {
        opts = opts || {};
        var g = guestById(id);
        if (!g) return { ok: false,
          error: "unknown-guest" };
        var at = -1;
        g.snapshots.forEach(function (s, i) {
          if (s.id === snapshotId) at = i;
        });
        if (at < 0) return { ok: false,
          error: "unknown-snapshot" };
        if (!opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        g.snapshots.splice(at, 1);
        record("snapshot-delete-requested", id, null,
          nowMs);
        emit("virtualization-guest", clone(g));
        return { ok: true,
          intent: intentFor(g, "snapshot-delete",
            { snapshotId: snapshotId }) };
      },
      // history: returns the change history.
      history: function () { return clone(history); },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, settings: clone(settings),
          host: host ? clone(host) : null,
          guests: clone(guests),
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
        var nextGuests = [];
        var seen = {};
        (Array.isArray(snap.guests) ?
          snap.guests.slice(0, MAX_GUESTS) : [])
          .forEach(function (raw) {
            var g = validateGuest(raw, errors);
            if (!g) return;
            if (seen[g.id]) {
              errors.push("duplicate-guest:" + g.id);
              return;
            }
            seen[g.id] = true;
            // Live state never restores.
            g.state = "stopped";
            g.stats = null;
            g.error = null;
            nextGuests.push(g);
          });
        var nextHost = null;
        if (snap.host && typeof snap.host ===
            "object") {
          var cores = num(snap.host.cpuCores);
          var ram = bytes(snap.host.ramBytes);
          if (cores === null || ram === null)
            errors.push("bad-host");
          else nextHost = {
            cpuCores: Math.round(cores),
            ramBytes: ram,
            accel: inList(ACCEL, snap.host.accel) ?
              snap.host.accel : "unknown",
            nested: !!snap.host.nested,
            storageFreeBytes: bytes(
              snap.host.storageFreeBytes),
            reportedMs: Math.round(
              num(snap.host.reportedMs) || 0),
            stale: true };
        }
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
              guestId: validId(raw.guestId) ?
                raw.guestId : null,
              error: clean(raw.error, MAX_NAME),
              atMs: Math.round(num(raw.atMs) || 0) });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        settings = sv.settings;
        guests = nextGuests;
        host = nextHost;
        history = nextHistory;
        seq = Math.max(seq,
          Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        record("restore", null, null, nowMs);
        emit("virtualization-restore", null);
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

  return { createVirtualization: createVirtualization,
    KINDS: KINDS.slice(0), STATES: STATES.slice(0),
    ACCEL: ACCEL.slice(0),
    NET_MODES: NET_MODES.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = VirtualizationModel;
if (typeof globalThis !== "undefined")
  globalThis.VirtualizationModel =
    VirtualizationModel;
