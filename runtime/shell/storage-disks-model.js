// Storage / disks model (rustos UI R57): pure JS,
// ES5. Host-reported disks and partitions with usage
// and health views, mount/unmount/eject intents,
// format and partition-plan requests behind explicit
// confirmation, filesystem-check / TRIM / unlock
// seams, and a job queue the host reports progress
// on. The host owns block devices, mounting,
// formatting, partitioning and encryption: this model
// emits storage-* intents, never touches a device,
// and refuses secret-shaped fields outright (an
// encryption passphrase only ever moves through a
// host prompt, never through here). System/boot
// partitions cannot be unmounted, formatted or
// deleted from this panel, and a running format or
// partition job cannot be cancelled. Deterministic:
// callers pass nowMs, nothing reads a clock,
// validation never throws, caps explicit. Snapshot
// keeps settings/history and the last disk report as
// stale (devices restore unavailable, mounts cleared,
// jobs interrupted); a bad restore rolls back.
// Undo/redo covers settings only.
var StorageDisksModel = (function () {
  var MAX_DISKS = 64, MAX_PARTITIONS = 64;
  var MAX_JOBS = 128, MAX_HISTORY = 200;
  var MAX_SETTINGS_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_PATH = 512;
  var DISK_KINDS = ["hdd", "ssd", "nvme", "usb",
    "sd", "optical", "virtual", "raid", "other"];
  var FILESYSTEMS = ["ext4", "btrfs", "xfs", "fat32",
    "exfat", "ntfs", "swap", "efi", "luks", "other",
    "unknown", "none"];
  var SMART_STATES = ["ok", "warn", "fail", "unknown"];
  var JOB_KINDS = ["format", "partition-create",
    "partition-delete", "partition-resize", "check",
    "trim", "unlock", "mount", "unmount", "eject"];
  var JOB_PHASES = ["queued", "running", "done",
    "failed", "cancelled", "interrupted"];
  var NO_CANCEL_KINDS = ["format",
    "partition-create", "partition-delete",
    "partition-resize"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "passwordhash", "hashedpassword",
    "secret", "secretkey", "privatekey", "key",
    "encryptionkey", "lukskey", "token", "accesstoken",
    "refreshtoken", "sessiontoken", "apikey",
    "credential", "credentials", "pin", "otp",
    "totp", "seed", "salt", "recoverycode",
    "recoverykey", "biometric", "fingerprint"];
  var MIN_PARTITION_BYTES = 1048576; // 1 MiB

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
  // pct: returns the pct.
  function pct(used, size) {
    if (!size) return 0;
    return Math.round(1000 * used / size) / 10;
  }
  // defaultSettings: returns the default settings.
  function defaultSettings() {
    return { warnPct: 90, criticalPct: 97,
      autoMountRemovable: true, showSystem: true,
      confirmFormat: true, smartWarnTempC: 70,
      wearWarnPct: 90 };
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
    var ranges = { warnPct: [50, 99],
      criticalPct: [51, 100],
      smartWarnTempC: [30, 110],
      wearWarnPct: [50, 100] };
    Object.keys(ranges).forEach(function (k) {
      if (raw[k] === undefined) return;
      var n = num(raw[k]);
      if (n === null) { errors.push("bad-" + k); return; }
      s[k] = clamp(Math.round(n), ranges[k][0],
        ranges[k][1]);
    });
    ["autoMountRemovable", "showSystem",
     "confirmFormat"].forEach(function (k) {
      if (raw[k] !== undefined) s[k] = !!raw[k];
    });
    if (s.criticalPct <= s.warnPct)
      s.criticalPct = Math.min(100, s.warnPct + 1);
    return { settings: s, errors: errors };
  }
  // validatePartition: validates the partition.
  function validatePartition(raw, diskId, errors) {
    if (!raw || typeof raw !== "object") {
      errors.push("bad-partition");
      return null;
    }
    if (secretFieldIn(raw)) {
      errors.push("secret-field");
      return null;
    }
    if (!validId(raw.id)) {
      errors.push("bad-partition-id");
      return null;
    }
    var size = bytes(raw.sizeBytes);
    if (size === null) {
      errors.push("bad-partition-size:" + raw.id);
      return null;
    }
    var used = bytes(raw.usedBytes);
    if (used !== null && used > size) {
      errors.push("used-over-size:" + raw.id);
      return null;
    }
    var fs = inList(FILESYSTEMS, raw.filesystem) ?
      raw.filesystem : "unknown";
    var mount = raw.mountPoint === undefined ||
      raw.mountPoint === null ? null :
      cleanPath(raw.mountPoint);
    if (raw.mountPoint && !mount) {
      errors.push("bad-mount-point:" + raw.id);
      return null;
    }
    var offset = bytes(raw.offsetBytes);
    return { id: raw.id, diskId: diskId,
      label: clean(raw.label, MAX_NAME),
      filesystem: fs, sizeBytes: size,
      usedBytes: used, mountPoint: mount,
      offsetBytes: offset,
      encrypted: !!raw.encrypted || fs === "luks",
      unlocked: !!raw.unlocked,
      boot: !!raw.boot, system: !!raw.system,
      readonly: !!raw.readonly,
      percent: used === null ? null : pct(used, size) };
  }
  // validateDisk: validates the disk.
  function validateDisk(raw, errors) {
    if (!raw || typeof raw !== "object") {
      errors.push("bad-disk");
      return null;
    }
    if (secretFieldIn(raw)) {
      errors.push("secret-field");
      return null;
    }
    if (!validId(raw.id)) {
      errors.push("bad-disk-id");
      return null;
    }
    var size = bytes(raw.sizeBytes);
    if (size === null || size === 0) {
      errors.push("bad-disk-size:" + raw.id);
      return null;
    }
    var parts = [];
    var seen = {};
    var mounts = {};
    var partBytes = 0;
    var rawParts = Array.isArray(raw.partitions) ?
      raw.partitions.slice(0, MAX_PARTITIONS) : [];
    rawParts.forEach(function (rp) {
      var p = validatePartition(rp, raw.id, errors);
      if (!p) return;
      if (seen[p.id]) {
        errors.push("duplicate-partition:" + p.id);
        return;
      }
      seen[p.id] = true;
      if (p.mountPoint) {
        if (mounts[p.mountPoint]) {
          errors.push("duplicate-mount:" +
            p.mountPoint);
          return;
        }
        mounts[p.mountPoint] = true;
      }
      if (p.offsetBytes !== null &&
          p.offsetBytes + p.sizeBytes > size) {
        errors.push("partition-past-disk:" + p.id);
        return;
      }
      partBytes += p.sizeBytes;
      parts.push(p);
    });
    if (partBytes > size) {
      errors.push("partitions-over-disk:" + raw.id);
      return null;
    }
    // Overlap check where offsets are known.
    var placed = parts.filter(function (p) {
      return p.offsetBytes !== null;
    }).sort(function (a, b) {
      return a.offsetBytes - b.offsetBytes;
    });
    for (var i = 1; i < placed.length; i++) {
      var prev = placed[i - 1];
      if (placed[i].offsetBytes <
          prev.offsetBytes + prev.sizeBytes) {
        errors.push("partition-overlap:" +
          placed[i].id);
        return null;
      }
    }
    var temp = num(raw.temperatureC);
    var wear = num(raw.wearPct);
    return { id: raw.id,
      name: clean(raw.name, MAX_NAME) || raw.id,
      kind: inList(DISK_KINDS, raw.kind) ? raw.kind :
        "other",
      model: clean(raw.model, MAX_NAME),
      sizeBytes: size,
      removable: !!raw.removable,
      system: !!raw.system,
      readonly: !!raw.readonly,
      available: raw.available !== false,
      smart: inList(SMART_STATES, raw.smart) ?
        raw.smart : "unknown",
      temperatureC: temp === null ? null :
        clamp(Math.round(temp), -20, 150),
      powerOnHours: bytes(raw.powerOnHours),
      wearPct: wear === null ? null :
        clamp(Math.round(wear), 0, 100),
      partitions: parts,
      partitionedBytes: partBytes,
      unallocatedBytes: size - partBytes };
  }

  // createStorage: creates the storage model with validated state and
  // intents.
  function createStorage(opts) {
    opts = opts || {};
    var settings = validateSettings(
      opts.settings || {}, defaultSettings()).settings;
    var disks = [];
    var jobs = [];
    var history = [];
    var listeners = [];
    var undoStack = [], redoStack = [];
    var seq = 0;
    var reportedMs = null;

    // emit: notifies subscribers of a state change.
    function emit(type, detail) {
      var ev = { type: type, detail: detail || null };
      listeners.slice(0).forEach(function (fn) {
        try { fn(ev); } catch (e) { /* listener */ }
      });
    }
    // record: records an entry or event.
    function record(action, diskId, partitionId,
        error, atMs) {
      history.push({ id: "hist-" + (++seq),
        action: action, diskId: diskId || null,
        partitionId: partitionId || null,
        error: clean(error, MAX_NAME),
        atMs: Math.round(num(atMs) || 0) });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    // diskById: returns the disk by id.
    function diskById(id) {
      for (var i = 0; i < disks.length; i++)
        if (disks[i].id === id) return disks[i];
      return null;
    }
    // findPartition: finds the partition.
    function findPartition(id) {
      for (var i = 0; i < disks.length; i++) {
        var parts = disks[i].partitions;
        for (var j = 0; j < parts.length; j++)
          if (parts[j].id === id)
            return { disk: disks[i],
              partition: parts[j] };
      }
      return null;
    }
    // jobById: returns the job by id.
    function jobById(id) {
      for (var i = 0; i < jobs.length; i++)
        if (jobs[i].id === id) return jobs[i];
      return null;
    }
    // activeJobFor: returns the active job for.
    function activeJobFor(partitionId, diskId) {
      for (var i = 0; i < jobs.length; i++) {
        var j = jobs[i];
        if (j.phase !== "queued" &&
            j.phase !== "running") continue;
        if (partitionId && j.partitionId === partitionId)
          return j;
        if (!partitionId && diskId &&
            j.diskId === diskId) return j;
      }
      return null;
    }
    // queueJob: queues the job.
    function queueJob(kind, diskId, partitionId,
        intent, nowMs) {
      var job = { id: "job-" + (++seq), kind: kind,
        diskId: diskId || null,
        partitionId: partitionId || null,
        phase: "queued", percent: 0, error: null,
        createdMs: Math.round(num(nowMs) || 0),
        updatedMs: Math.round(num(nowMs) || 0) };
      jobs.push(job);
      if (jobs.length > MAX_JOBS)
        jobs = jobs.slice(-MAX_JOBS);
      record(kind + "-requested", diskId, partitionId,
        null, nowMs);
      emit("storage-job", clone(job));
      return { ok: true, job: clone(job),
        intent: intent };
    }
    // guardPartition: guards the partition.
    function guardPartition(id) {
      var found = findPartition(id);
      if (!found)
        return { error: "unknown-partition" };
      if (!found.disk.available)
        return { error: "disk-unavailable" };
      return found;
    }

    var model = {
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        var v = validateSettings(patch || {}, settings);
        if (v.errors.length)
          return { ok: false, errors: v.errors };
        undoStack.push(clone(settings));
        if (undoStack.length > MAX_SETTINGS_HISTORY)
          undoStack.shift();
        redoStack = [];
        settings = v.settings;
        emit("storage-settings", clone(settings));
        return { ok: true, settings: clone(settings) };
      },
      // undo: undoes the last change.
      undo: function () {
        if (!undoStack.length) return { ok: false };
        redoStack.push(clone(settings));
        settings = undoStack.pop();
        emit("storage-settings", clone(settings));
        return { ok: true, settings: clone(settings) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length) return { ok: false };
        undoStack.push(clone(settings));
        settings = redoStack.pop();
        emit("storage-settings", clone(settings));
        return { ok: true, settings: clone(settings) };
      },

      // reportDisks: reports the disks.
      reportDisks: function (rawList, nowMs) {
        if (!Array.isArray(rawList))
          return { ok: false, errors: ["bad-disks"] };
        var errors = [];
        var next = [];
        var seen = {};
        var mounts = {};
        rawList.slice(0, MAX_DISKS)
          .forEach(function (raw) {
            var d = validateDisk(raw, errors);
            if (!d) return;
            if (seen[d.id]) {
              errors.push("duplicate-disk:" + d.id);
              return;
            }
            seen[d.id] = true;
            for (var i = 0; i < d.partitions.length;
                i++) {
              var mp = d.partitions[i].mountPoint;
              if (mp && mounts[mp]) {
                errors.push("duplicate-mount:" + mp);
                return;
              }
              if (mp) mounts[mp] = true;
            }
            next.push(d);
          });
        if (errors.length)
          return { ok: false, errors: errors };
        disks = next;
        reportedMs = Math.round(num(nowMs) || 0);
        emit("storage-disks", { count: disks.length });
        return { ok: true, count: disks.length };
      },
      // disks: returns the disks.
      disks: function (query) {
        query = query || {};
        var out = disks.filter(function (d) {
          if (!settings.showSystem && d.system &&
              !query.includeSystem) return false;
          if (query.kind && d.kind !== query.kind)
            return false;
          if (query.removable !== undefined &&
              d.removable !== !!query.removable)
            return false;
          if (query.text) {
            var t = String(query.text).toLowerCase();
            var hay = (d.id + " " + d.name + " " +
              (d.model || "")).toLowerCase();
            if (hay.indexOf(t) < 0) return false;
          }
          return true;
        }).map(clone);
        var sort = query.sort || "name";
        out.sort(function (a, b) {
          if (sort === "size")
            return b.sizeBytes - a.sizeBytes;
          if (sort === "free")
            return b.unallocatedBytes -
              a.unallocatedBytes;
          return a.name < b.name ? -1 :
            a.name > b.name ? 1 : 0;
        });
        return out;
      },
      // disk: returns the disk.
      disk: function (id) {
        var d = diskById(id);
        return d ? clone(d) : null;
      },
      // partition: returns the partition.
      partition: function (id) {
        var f = findPartition(id);
        return f ? clone(f.partition) : null;
      },
      // usage: prints usage for.
      usage: function () {
        var total = 0, used = 0, known = 0;
        var partitions = [];
        disks.forEach(function (d) {
          d.partitions.forEach(function (p) {
            total += p.sizeBytes;
            if (p.usedBytes !== null) {
              used += p.usedBytes;
              known += p.sizeBytes;
            }
            partitions.push({ id: p.id,
              diskId: d.id, label: p.label,
              mountPoint: p.mountPoint,
              sizeBytes: p.sizeBytes,
              usedBytes: p.usedBytes,
              freeBytes: p.usedBytes === null ? null :
                p.sizeBytes - p.usedBytes,
              percent: p.percent,
              level: p.percent === null ? "unknown" :
                p.percent >= settings.criticalPct ?
                  "critical" :
                p.percent >= settings.warnPct ?
                  "warn" : "ok" });
          });
        });
        partitions.sort(function (a, b) {
          return (b.percent || 0) - (a.percent || 0);
        });
        return { totalBytes: total, usedBytes: used,
          freeBytes: known - used,
          knownBytes: known,
          percent: known ? pct(used, known) : null,
          diskBytes: disks.reduce(function (a, d) {
            return a + d.sizeBytes;
          }, 0),
          unallocatedBytes: disks.reduce(
            function (a, d) {
              return a + d.unallocatedBytes;
            }, 0),
          partitions: partitions,
          lowSpace: partitions.filter(function (p) {
            return p.level === "warn" ||
              p.level === "critical";
          }).map(function (p) { return p.id; }) };
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        var issues = [];
        var score = 100;
        disks.forEach(function (d) {
          if (!d.available) {
            issues.push({ diskId: d.id,
              kind: "unavailable" });
            score -= 5;
          }
          if (d.smart === "fail") {
            issues.push({ diskId: d.id,
              kind: "smart-fail" });
            score -= 40;
          } else if (d.smart === "warn") {
            issues.push({ diskId: d.id,
              kind: "smart-warn" });
            score -= 15;
          }
          if (d.temperatureC !== null &&
              d.temperatureC >=
                settings.smartWarnTempC) {
            issues.push({ diskId: d.id, kind: "hot",
              temperatureC: d.temperatureC });
            score -= 10;
          }
          if (d.wearPct !== null &&
              d.wearPct >= settings.wearWarnPct) {
            issues.push({ diskId: d.id, kind: "worn",
              wearPct: d.wearPct });
            score -= 15;
          }
          d.partitions.forEach(function (p) {
            if (p.percent !== null &&
                p.percent >= settings.criticalPct) {
              issues.push({ diskId: d.id,
                partitionId: p.id,
                kind: "space-critical",
                percent: p.percent });
              score -= 15;
            } else if (p.percent !== null &&
                p.percent >= settings.warnPct) {
              issues.push({ diskId: d.id,
                partitionId: p.id, kind: "space-warn",
                percent: p.percent });
              score -= 5;
            }
          });
        });
        var failed = jobs.filter(function (j) {
          return j.phase === "failed" ||
            j.phase === "interrupted";
        }).length;
        if (failed) score -= Math.min(20, failed * 5);
        return { score: clamp(score, 0, 100),
          issues: issues, failedJobs: failed,
          reportedMs: reportedMs,
          stale: reportedMs === null ||
            (num(nowMs) !== null &&
             nowMs - reportedMs > 3600000) };
      },

      // requestMount: requests the mount.
      requestMount: function (partitionId, mountPoint,
          nowMs) {
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        var p = f.partition;
        if (p.mountPoint)
          return { ok: false, error: "already-mounted" };
        if (p.filesystem === "swap" ||
            p.filesystem === "none" ||
            p.filesystem === "unknown")
          return { ok: false,
            error: "not-mountable" };
        if (p.encrypted && !p.unlocked)
          return { ok: false, error: "locked" };
        var mp = mountPoint === undefined ||
          mountPoint === null ? null :
          cleanPath(mountPoint);
        if (mountPoint && !mp)
          return { ok: false, error: "bad-mount-point" };
        if (mp && findPartitionByMount(mp))
          return { ok: false, error: "mount-in-use" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("mount", f.disk.id, partitionId,
          { type: "storage-mount",
            partitionId: partitionId, mountPoint: mp,
            readonly: p.readonly }, nowMs);
      },
      // requestUnmount: requests the unmount.
      requestUnmount: function (partitionId, opts,
          nowMs) {
        opts = opts || {};
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        var p = f.partition;
        if (!p.mountPoint)
          return { ok: false, error: "not-mounted" };
        if (p.system || p.boot ||
            p.mountPoint === "/")
          return { ok: false,
            error: "system-partition" };
        if (opts.force && !opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("unmount", f.disk.id,
          partitionId,
          { type: "storage-unmount",
            partitionId: partitionId,
            mountPoint: p.mountPoint,
            force: !!opts.force }, nowMs);
      },
      // requestEject: requests the eject.
      requestEject: function (diskId, nowMs) {
        var d = diskById(diskId);
        if (!d) return { ok: false,
          error: "unknown-disk" };
        if (!d.available) return { ok: false,
          error: "disk-unavailable" };
        if (!d.removable) return { ok: false,
          error: "not-removable" };
        if (d.system) return { ok: false,
          error: "system-disk" };
        var mounted = d.partitions.filter(
          function (p) { return !!p.mountPoint; })
          .map(function (p) { return p.id; });
        if (activeJobFor(null, diskId))
          return { ok: false, error: "job-active" };
        return queueJob("eject", diskId, null,
          { type: "storage-eject", diskId: diskId,
            unmountFirst: mounted }, nowMs);
      },
      // requestUnlock: requests the unlock.
      requestUnlock: function (partitionId, nowMs) {
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        if (!f.partition.encrypted)
          return { ok: false, error: "not-encrypted" };
        if (f.partition.unlocked)
          return { ok: false, error: "already-unlocked" };
        // The passphrase is collected by a host prompt;
        // it never enters this model.
        return queueJob("unlock", f.disk.id,
          partitionId,
          { type: "storage-unlock",
            partitionId: partitionId,
            credentialSetup: "host-prompt" }, nowMs);
      },
      // requestFormat: requests the format.
      requestFormat: function (partitionId, opts,
          nowMs) {
        opts = opts || {};
        if (secretFieldIn(opts))
          return { ok: false, error: "secret-field" };
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        var p = f.partition;
        if (p.system || p.boot || f.disk.system)
          return { ok: false,
            error: "system-partition" };
        if (p.mountPoint)
          return { ok: false, error: "still-mounted" };
        if (f.disk.readonly || p.readonly)
          return { ok: false, error: "readonly" };
        var fs = opts.filesystem;
        if (!inList(FILESYSTEMS, fs) || fs === "none" ||
            fs === "unknown" || fs === "efi")
          return { ok: false, error: "bad-filesystem" };
        if (settings.confirmFormat &&
            (!opts.confirmed ||
             opts.confirmName !== (p.label || p.id)))
          return { ok: false,
            error: "confirm-required" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("format", f.disk.id,
          partitionId,
          { type: "storage-format",
            partitionId: partitionId, filesystem: fs,
            label: clean(opts.label, MAX_NAME),
            encrypt: !!opts.encrypt,
            credentialSetup: opts.encrypt ?
              "host-prompt" : null }, nowMs);
      },
      // planPartitionCreate: plans the partition create.
      planPartitionCreate: function (diskId, opts) {
        opts = opts || {};
        var d = diskById(diskId);
        if (!d) return { ok: false,
          error: "unknown-disk" };
        var size = bytes(opts.sizeBytes);
        if (size === null || size < MIN_PARTITION_BYTES)
          return { ok: false, error: "bad-size" };
        if (size > d.unallocatedBytes)
          return { ok: false,
            error: "insufficient-unallocated",
            unallocatedBytes: d.unallocatedBytes };
        if (d.partitions.length >= MAX_PARTITIONS)
          return { ok: false, error: "too-many" };
        var fs = opts.filesystem || "ext4";
        if (!inList(FILESYSTEMS, fs) || fs === "none" ||
            fs === "unknown")
          return { ok: false, error: "bad-filesystem" };
        return { ok: true, plan: { diskId: diskId,
          sizeBytes: size, filesystem: fs,
          label: clean(opts.label, MAX_NAME),
          encrypt: !!opts.encrypt,
          unallocatedAfter: d.unallocatedBytes - size } };
      },
      // requestPartitionCreate: requests the partition create.
      requestPartitionCreate: function (diskId, opts,
          nowMs) {
        opts = opts || {};
        if (secretFieldIn(opts))
          return { ok: false, error: "secret-field" };
        var plan = model.planPartitionCreate(diskId,
          opts);
        if (!plan.ok) return plan;
        var d = diskById(diskId);
        if (!d.available) return { ok: false,
          error: "disk-unavailable" };
        if (d.readonly) return { ok: false,
          error: "readonly" };
        if (!opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        if (activeJobFor(null, diskId))
          return { ok: false, error: "job-active" };
        return queueJob("partition-create", diskId,
          null, { type: "storage-partition-create",
            plan: plan.plan,
            credentialSetup: plan.plan.encrypt ?
              "host-prompt" : null }, nowMs);
      },
      // requestPartitionDelete: requests the partition delete.
      requestPartitionDelete: function (partitionId,
          opts, nowMs) {
        opts = opts || {};
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        var p = f.partition;
        if (p.system || p.boot || f.disk.system)
          return { ok: false,
            error: "system-partition" };
        if (p.mountPoint)
          return { ok: false, error: "still-mounted" };
        if (!opts.confirmed ||
            opts.confirmName !== (p.label || p.id))
          return { ok: false,
            error: "confirm-required" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("partition-delete", f.disk.id,
          partitionId,
          { type: "storage-partition-delete",
            partitionId: partitionId }, nowMs);
      },
      // planPartitionResize: plans the partition resize.
      planPartitionResize: function (partitionId,
          newSizeBytes) {
        var f = findPartition(partitionId);
        if (!f) return { ok: false,
          error: "unknown-partition" };
        var size = bytes(newSizeBytes);
        if (size === null || size < MIN_PARTITION_BYTES)
          return { ok: false, error: "bad-size" };
        var p = f.partition;
        var floor = p.usedBytes === null ? 0 :
          p.usedBytes;
        if (size < floor)
          return { ok: false, error: "below-used",
            usedBytes: floor };
        var grow = size - p.sizeBytes;
        if (grow > f.disk.unallocatedBytes)
          return { ok: false,
            error: "insufficient-unallocated",
            unallocatedBytes:
              f.disk.unallocatedBytes };
        return { ok: true, plan: {
          partitionId: partitionId,
          fromBytes: p.sizeBytes, toBytes: size,
          deltaBytes: grow,
          shrink: grow < 0 } };
      },
      // requestPartitionResize: requests the partition resize.
      requestPartitionResize: function (partitionId,
          opts, nowMs) {
        opts = opts || {};
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        if (f.partition.system || f.partition.boot)
          return { ok: false,
            error: "system-partition" };
        var plan = model.planPartitionResize(
          partitionId, opts.sizeBytes);
        if (!plan.ok) return plan;
        if (plan.plan.shrink && f.partition.mountPoint &&
            !opts.allowMountedShrink)
          return { ok: false, error: "still-mounted" };
        if (!opts.confirmed)
          return { ok: false,
            error: "confirm-required" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("partition-resize", f.disk.id,
          partitionId,
          { type: "storage-partition-resize",
            plan: plan.plan }, nowMs);
      },
      // requestCheck: requests the check.
      requestCheck: function (partitionId, nowMs) {
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        if (f.partition.mountPoint &&
            !f.partition.readonly)
          return { ok: false, error: "still-mounted" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("check", f.disk.id,
          partitionId,
          { type: "storage-check",
            partitionId: partitionId,
            filesystem: f.partition.filesystem },
          nowMs);
      },
      // requestTrim: requests the trim.
      requestTrim: function (partitionId, nowMs) {
        var f = guardPartition(partitionId);
        if (f.error) return { ok: false, error: f.error };
        if (f.disk.kind !== "ssd" &&
            f.disk.kind !== "nvme")
          return { ok: false, error: "not-solid-state" };
        if (!f.partition.mountPoint)
          return { ok: false, error: "not-mounted" };
        if (activeJobFor(partitionId))
          return { ok: false, error: "job-active" };
        return queueJob("trim", f.disk.id, partitionId,
          { type: "storage-trim",
            partitionId: partitionId,
            mountPoint: f.partition.mountPoint },
          nowMs);
      },

      // jobs: returns the jobs.
      jobs: function () { return clone(jobs); },
      // job: returns the job.
      job: function (id) {
        var j = jobById(id);
        return j ? clone(j) : null;
      },
      // reportJob: reports the job.
      reportJob: function (jobId, raw, nowMs) {
        raw = raw || {};
        if (secretFieldIn(raw))
          return { ok: false, error: "secret-field" };
        var j = jobById(jobId);
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.phase === "done" ||
            j.phase === "failed" ||
            j.phase === "cancelled")
          return { ok: false, error: "job-finished" };
        if (raw.phase !== undefined) {
          if (!inList(JOB_PHASES, raw.phase) ||
              raw.phase === "interrupted" ||
              raw.phase === "cancelled")
            return { ok: false, error: "bad-phase" };
          j.phase = raw.phase;
        } else if (j.phase === "queued") {
          j.phase = "running";
        }
        var pctIn = num(raw.percent);
        if (pctIn !== null)
          j.percent = clamp(Math.round(pctIn), 0, 100);
        if (j.phase === "done") j.percent = 100;
        if (raw.error !== undefined)
          j.error = clean(raw.error, MAX_NAME);
        j.updatedMs = Math.round(num(nowMs) || 0);
        if (j.phase === "done" || j.phase === "failed")
          record(j.kind + "-" + j.phase, j.diskId,
            j.partitionId, j.error, nowMs);
        emit("storage-job", clone(j));
        return { ok: true, job: clone(j) };
      },
      // cancelJob: cancels the job.
      cancelJob: function (jobId, nowMs) {
        var j = jobById(jobId);
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.phase !== "queued" &&
            j.phase !== "running")
          return { ok: false, error: "job-finished" };
        if (j.phase === "running" &&
            inList(NO_CANCEL_KINDS, j.kind))
          return { ok: false,
            error: "cannot-cancel-" + j.kind };
        j.phase = "cancelled";
        j.updatedMs = Math.round(num(nowMs) || 0);
        record(j.kind + "-cancelled", j.diskId,
          j.partitionId, null, nowMs);
        emit("storage-job", clone(j));
        return { ok: true, job: clone(j),
          intent: { type: "storage-cancel",
            jobId: jobId } };
      },
      // history: returns the change history.
      history: function () { return clone(history); },

      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, settings: clone(settings),
          disks: clone(disks), jobs: clone(jobs),
          history: clone(history), seq: seq,
          reportedMs: reportedMs };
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
        var nextDisks = [];
        var seen = {};
        (Array.isArray(snap.disks) ?
          snap.disks.slice(0, MAX_DISKS) : [])
          .forEach(function (raw) {
            var d = validateDisk(raw, errors);
            if (!d) return;
            if (seen[d.id]) {
              errors.push("duplicate-disk:" + d.id);
              return;
            }
            seen[d.id] = true;
            // Hardware state is never restored as
            // live: unavailable until the host
            // reports again, mounts cleared.
            d.available = false;
            d.partitions.forEach(function (p) {
              p.mountPoint = null;
              p.unlocked = false;
            });
            nextDisks.push(d);
          });
        var nextJobs = [];
        (Array.isArray(snap.jobs) ?
          snap.jobs.slice(0, MAX_JOBS) : [])
          .forEach(function (raw, i) {
            if (!raw || !inList(JOB_KINDS, raw.kind) ||
                !inList(JOB_PHASES, raw.phase)) {
              errors.push("bad-job:" + i);
              return;
            }
            var phase = raw.phase;
            if (phase === "queued" ||
                phase === "running")
              phase = "interrupted";
            nextJobs.push({
              id: validId(raw.id) ? raw.id :
                "job-r" + i,
              kind: raw.kind,
              diskId: validId(raw.diskId) ?
                raw.diskId : null,
              partitionId: validId(raw.partitionId) ?
                raw.partitionId : null,
              phase: phase,
              percent: clamp(Math.round(
                num(raw.percent) || 0), 0, 100),
              error: clean(raw.error, MAX_NAME),
              createdMs: Math.round(
                num(raw.createdMs) || 0),
              updatedMs: Math.round(
                num(raw.updatedMs) || 0) });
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
              diskId: validId(raw.diskId) ?
                raw.diskId : null,
              partitionId: validId(raw.partitionId) ?
                raw.partitionId : null,
              error: clean(raw.error, MAX_NAME),
              atMs: Math.round(num(raw.atMs) || 0) });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        settings = sv.settings;
        disks = nextDisks;
        jobs = nextJobs;
        history = nextHistory;
        reportedMs = null; // stale until re-reported
        seq = Math.max(seq,
          Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        record("restore", null, null, null, nowMs);
        emit("storage-restore", null);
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
    // findPartitionByMount: finds the partition by mount.
    function findPartitionByMount(mp) {
      for (var i = 0; i < disks.length; i++) {
        var parts = disks[i].partitions;
        for (var j = 0; j < parts.length; j++)
          if (parts[j].mountPoint === mp)
            return parts[j];
      }
      return null;
    }
    return model;
  }

  return { createStorage: createStorage,
    DISK_KINDS: DISK_KINDS.slice(0),
    FILESYSTEMS: FILESYSTEMS.slice(0),
    JOB_KINDS: JOB_KINDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = StorageDisksModel;
if (typeof globalThis !== "undefined")
  globalThis.StorageDisksModel = StorageDisksModel;
