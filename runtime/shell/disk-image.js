// Disk image / ISO model (tok-ui 0.99.71): pure
// JS, ES5, require()s nothing. No mounting, no
// burning, no block devices: the host reports
// image metadata and does the privileged work;
// this model owns partition-table validation
// (bounds, overlap, 1 MiB alignment, scheme),
// partition change plans that are dry-run only
// and confirm-gated when destructive (boot and
// system partitions can never be deleted or
// formatted in a plan), ISO9660 volume-label and
// boot-catalog checks, mount/eject state (ISO is
// always read-only), and a write/burn job state
// machine that refuses system targets and
// undersized media and is fed monotonic host
// progress. Metadata snapshots; mount and burn
// state never do (a restored image is unmounted
// and idle, never mid-burn).
var DiskImageModel = (function () {
  var MAX_IMAGES = 8, MAX_PARTITIONS = 128;
  var MAX_FILES = 4096, MAX_SIZE = 17592186044416;
  var FORMATS = ["iso", "img", "raw", "qcow2",
    "vmdk", "vhd", "vhdx", "dmg"];
  var SECTORS = [512, 2048, 4096];
  var FILESYSTEMS = ["fat32", "exfat", "ntfs",
    "ext2", "ext3", "ext4", "btrfs", "xfs",
    "f2fs", "swap", "iso9660", "udf", "hfsplus",
    "apfs", "efi", "unknown"];
  var ALIGN = 1048576; // 1 MiB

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
    return v.replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^\s+|\s+$/g, "").slice(0, cap);
  }
  // clone: deep-clones a plain data value.
  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }
  // checkPartition: checks the partition.
  function checkPartition(raw, sectorSize) {
    if (!isObj(raw)) return null;
    var start = num(raw.startSector);
    var count = num(raw.sectors);
    if (start === null || count === null ||
        start < 0 || count <= 0)
      return null;
    var fs = FILESYSTEMS.indexOf(raw.fs) >= 0
      ? raw.fs : "unknown";
    var used = num(raw.usedBytes);
    return { id: cleanText(raw.id, 64) ||
        ("part-" + Math.floor(start)),
      number: clamp(Math.floor(
        num(raw.number) || 0), 0, MAX_PARTITIONS),
      startSector: Math.floor(start),
      sectors: Math.floor(count),
      startBytes: Math.floor(start) * sectorSize,
      sizeBytes: Math.floor(count) * sectorSize,
      fs: fs,
      label: cleanText(raw.label, 64) || null,
      flags: Array.isArray(raw.flags)
        ? raw.flags.slice(0, 16).map(
            function (f) {
              return cleanText(f, 32);
            }).filter(Boolean) : [],
      usedBytes: used === null ? null
        : clamp(Math.floor(used), 0, MAX_SIZE) };
  }
  // partitionProblems: returns the partition problems.
  function partitionProblems(image) {
    var problems = [], warnings = [];
    var totalSectors = Math.floor(
      image.sizeBytes / image.sectorSize);
    var sorted = image.partitions.slice().sort(
      function (a, b) {
        return a.startSector - b.startSector;
      });
    var prevEnd = 0;
    sorted.forEach(function (p) {
      if (p.startSector + p.sectors > totalSectors)
        problems.push({ partitionId: p.id,
          code: "partition-out-of-bounds" });
      if (p.startSector < prevEnd)
        problems.push({ partitionId: p.id,
          code: "partition-overlap" });
      prevEnd = Math.max(prevEnd,
        p.startSector + p.sectors);
      if (image.format !== "iso" &&
          p.startBytes % ALIGN !== 0 &&
          p.startSector !== 0)
        warnings.push({ partitionId: p.id,
          code: "partition-unaligned" });
      if (p.usedBytes !== null &&
          p.usedBytes > p.sizeBytes)
        problems.push({ partitionId: p.id,
          code: "used-exceeds-size" });
    });
    if (image.scheme === "mbr" &&
        image.partitions.length > 4 &&
        !image.partitions.some(function (p) {
          return p.flags.indexOf("extended") >= 0;
        }))
      warnings.push({ partitionId: null,
        code: "mbr-over-four-primary" });
    return { problems: problems,
      warnings: warnings, sorted: sorted };
  }

  // createDiskImageModel: creates the disk image model model with
  // validated state and intents.
  function createDiskImageModel(opts) {
    opts = isObj(opts) ? opts : {};
    var images = [], activeId = null;
    var mounts = Object.create(null);
    var job = { state: "idle", imageId: null,
      targetId: null, doneBytes: 0, totalBytes: 0 };
    var stats = { opens: 0, plans: 0, mounts: 0,
      burns: 0, verifies: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "disk-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // findImage: finds the image.
    function findImage(id) {
      var wanted = typeof id === "string" && id
        ? id : activeId;
      for (var i = 0; i < images.length; i++)
        if (images[i].id === wanted)
          return images[i];
      return null;
    }
    // summary: returns a summary of the current state.
    function summary(im) {
      return { id: im.id, name: im.name,
        format: im.format, sizeBytes: im.sizeBytes,
        sectorSize: im.sectorSize,
        scheme: im.scheme, label: im.label,
        bootable: im.bootable,
        partitions: im.partitions.length,
        files: im.files.length,
        mounted: !!mounts[im.id],
        readOnly: im.format === "iso" };
    }
    // openImage: opens the image.
    function openImage(raw) {
      raw = isObj(raw) ? raw : {};
      var id = cleanText(raw.id, 64);
      if (!id) return invalid("bad-id", raw.id,
        raw.nowMs);
      if (FORMATS.indexOf(raw.format) < 0)
        return invalid("bad-format", raw.format,
          raw.nowMs);
      var size = num(raw.sizeBytes);
      if (size === null || size <= 0 ||
          size > MAX_SIZE)
        return invalid("bad-size", id, raw.nowMs);
      var sectorSize = SECTORS.indexOf(
        raw.sectorSize) >= 0 ? raw.sectorSize
        : (raw.format === "iso" ? 2048 : 512);
      if (Math.floor(size) % sectorSize !== 0 &&
          raw.format === "iso")
        return invalid("iso-size-not-sector-multiple",
          id, raw.nowMs);
      var partsRaw = Array.isArray(raw.partitions)
        ? raw.partitions : [];
      if (partsRaw.length > MAX_PARTITIONS)
        return invalid("too-many-partitions", id,
          raw.nowMs);
      var partitions = [], seen = Object.create(null);
      for (var i = 0; i < partsRaw.length; i++) {
        var p = checkPartition(partsRaw[i],
          sectorSize);
        if (!p)
          return invalid("bad-partition:" + i, id,
            raw.nowMs);
        if (seen[p.id])
          return invalid("duplicate-partition:" +
            p.id, id, raw.nowMs);
        seen[p.id] = true;
        partitions.push(p);
      }
      var filesRaw = Array.isArray(raw.files)
        ? raw.files : [];
      if (filesRaw.length > MAX_FILES)
        return invalid("too-many-files", id,
          raw.nowMs);
      var files = [];
      for (i = 0; i < filesRaw.length; i++) {
        var f = filesRaw[i];
        if (!isObj(f) ||
            typeof f.path !== "string" ||
            !f.path || f.path.length > 512 ||
            f.path.split("/").indexOf("..") >= 0)
          return invalid("bad-file:" + i, id,
            raw.nowMs);
        files.push({ path: f.path,
          size: clamp(Math.floor(
            num(f.size) || 0), 0, MAX_SIZE),
          kind: f.kind === "dir" ? "dir" : "file" });
      }
      var existing = findImage(id);
      if (!existing && images.length >= MAX_IMAGES)
        return invalid("images-full", id, raw.nowMs);
      var image = { id: id,
        name: cleanText(raw.name, 128) || id,
        format: raw.format,
        sizeBytes: Math.floor(size),
        sectorSize: sectorSize,
        scheme: ["gpt", "mbr", "none"].indexOf(
          raw.scheme) >= 0 ? raw.scheme : "none",
        label: cleanText(raw.label, 64) || null,
        bootable: !!raw.bootable,
        bootCatalog: !!raw.bootCatalog,
        checksum: typeof raw.checksum === "string" &&
          /^[0-9a-fA-F]{16,128}$/.test(raw.checksum)
          ? raw.checksum.toLowerCase() : null,
        partitions: partitions, files: files };
      if (existing)
        images[images.indexOf(existing)] = image;
      else images.push(image);
      activeId = id;
      stats.opens++;
      var check = partitionProblems(image);
      return { ok: true, image: summary(image),
        problems: check.problems,
        warnings: check.warnings,
        intents: [{ type: "disk-open",
          imageId: id, format: image.format,
          sizeBytes: image.sizeBytes,
          partitions: partitions.length,
          problems: check.problems.length,
          atMs: num(raw.nowMs) }] };
    }
    // Free extents between/around partitions,
    // aligned to 1 MiB, deterministic.
    function freeSpace(raw) {
      raw = isObj(raw) ? raw : {};
      var im = findImage(raw.imageId);
      if (!im) return null;
      var sorted = im.partitions.slice().sort(
        function (a, b) {
          return a.startBytes - b.startBytes;
        });
      var extents = [], cursor = ALIGN;
      sorted.forEach(function (p) {
        if (p.startBytes > cursor)
          extents.push({ startBytes: cursor,
            sizeBytes: p.startBytes - cursor });
        cursor = Math.max(cursor,
          Math.ceil((p.startBytes + p.sizeBytes) /
            ALIGN) * ALIGN);
      });
      if (im.sizeBytes > cursor)
        extents.push({ startBytes: cursor,
          sizeBytes: im.sizeBytes - cursor });
      var total = 0;
      extents.forEach(function (e) {
        total += e.sizeBytes;
      });
      return { imageId: im.id, extents: extents,
        totalFreeBytes: total };
    }
    // planPartition: plans the partition.
    function planPartition(raw) {
      raw = isObj(raw) ? raw : {};
      var im = findImage(raw.imageId);
      if (!im) return invalid("unknown-image",
        raw.imageId, raw.nowMs);
      if (im.format === "iso")
        return invalid("iso-read-only", im.id,
          raw.nowMs);
      if (mounts[im.id] && !raw.allowMounted)
        return invalid("image-mounted", im.id,
          raw.nowMs);
      var action = raw.action;
      var steps = [], destructive = false;
      var target = null;
      if (["resize", "delete", "format"]
          .indexOf(action) >= 0) {
        target = im.partitions.filter(
          function (p) {
            return p.id === raw.partitionId;
          })[0] || null;
        if (!target)
          return invalid("unknown-partition",
            raw.partitionId, raw.nowMs);
      }
      if (action === "create") {
        var size = num(raw.sizeBytes);
        if (size === null || size < ALIGN)
          return invalid("bad-size", im.id,
            raw.nowMs);
        var aligned = Math.ceil(size / ALIGN) *
          ALIGN;
        var free = freeSpace({ imageId: im.id });
        var slot = free.extents.filter(
          function (e) {
            return e.sizeBytes >= aligned;
          })[0];
        if (!slot)
          return invalid("no-free-space", im.id,
            raw.nowMs);
        if (FILESYSTEMS.indexOf(raw.fs) < 0)
          return invalid("bad-filesystem", raw.fs,
            raw.nowMs);
        steps.push({ op: "create-partition",
          startBytes: slot.startBytes,
          sizeBytes: aligned, fs: raw.fs,
          label: cleanText(raw.label, 64) || null });
        steps.push({ op: "format",
          fs: raw.fs, destructive: false });
      } else if (action === "resize") {
        var newSize = num(raw.sizeBytes);
        if (newSize === null || newSize < ALIGN)
          return invalid("bad-size", im.id,
            raw.nowMs);
        var alignedNew = Math.ceil(newSize / ALIGN) *
          ALIGN;
        if (target.usedBytes !== null &&
            alignedNew < target.usedBytes)
          return invalid("shrink-below-used",
            target.id, raw.nowMs);
        var end = target.startBytes + alignedNew;
        var clash = im.partitions.some(
          function (p) {
            return p.id !== target.id &&
              p.startBytes < end &&
              target.startBytes <
                p.startBytes + p.sizeBytes;
          });
        if (clash || end > im.sizeBytes)
          return invalid("resize-overlap",
            target.id, raw.nowMs);
        destructive = alignedNew <
          target.sizeBytes;
        steps.push({ op: "resize-partition",
          partitionId: target.id,
          fromBytes: target.sizeBytes,
          toBytes: alignedNew });
        steps.push({ op: "resize-filesystem",
          partitionId: target.id, fs: target.fs });
      } else if (action === "delete" ||
          action === "format") {
        if (target.flags.indexOf("boot") >= 0 ||
            target.flags.indexOf("system") >= 0 ||
            target.flags.indexOf("esp") >= 0)
          return invalid("protected-partition",
            target.id, raw.nowMs);
        destructive = true;
        if (action === "delete")
          steps.push({ op: "delete-partition",
            partitionId: target.id,
            sizeBytes: target.sizeBytes });
        else {
          if (FILESYSTEMS.indexOf(raw.fs) < 0)
            return invalid("bad-filesystem",
              raw.fs, raw.nowMs);
          steps.push({ op: "format",
            partitionId: target.id, fs: raw.fs,
            label: cleanText(raw.label, 64) ||
              null, destructive: true });
        }
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      stats.plans++;
      return { ok: true, imageId: im.id,
        action: action, dryRun: true,
        destructive: destructive,
        requiresConfirm: destructive,
        steps: steps,
        intents: [{ type: "disk-partition",
          imageId: im.id, action: action,
          destructive: destructive,
          steps: steps.length,
          atMs: num(raw.nowMs) }] };
    }
    // mount: mounts.
    function mount(raw) {
      raw = isObj(raw) ? raw : {};
      var im = findImage(raw.imageId);
      if (!im) return invalid("unknown-image",
        raw.imageId, raw.nowMs);
      var action = raw.action || "mount";
      if (action === "mount") {
        if (mounts[im.id])
          return invalid("already-mounted", im.id,
            raw.nowMs);
        if (job.state === "running" &&
            job.imageId === im.id)
          return invalid("image-busy", im.id,
            raw.nowMs);
        var point = cleanText(raw.mountPoint, 256);
        if (!point || point.charAt(0) !== "/" ||
            point === "/" ||
            point.split("/").indexOf("..") >= 0)
          return invalid("bad-mount-point", point,
            raw.nowMs);
        var readOnly = im.format === "iso"
          ? true : !!raw.readOnly;
        if (im.format === "iso" &&
            raw.readOnly === false)
          return invalid("iso-read-only", im.id,
            raw.nowMs);
        mounts[im.id] = { mountPoint: point,
          readOnly: readOnly };
        stats.mounts++;
      } else if (action === "unmount" ||
          action === "eject") {
        if (!mounts[im.id])
          return invalid("not-mounted", im.id,
            raw.nowMs);
        if (raw.busy && !raw.force)
          return invalid("mount-busy", im.id,
            raw.nowMs);
        delete mounts[im.id];
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      var m = mounts[im.id] || null;
      return { ok: true, imageId: im.id,
        action: action, mounted: !!m,
        mountPoint: m ? m.mountPoint : null,
        readOnly: m ? m.readOnly : null,
        intents: [{ type: "disk-mount",
          imageId: im.id, action: action,
          mountPoint: m ? m.mountPoint : null,
          readOnly: m ? m.readOnly : null,
          atMs: num(raw.nowMs) }] };
    }
    // burn: returns the burn.
    function burn(raw) {
      raw = isObj(raw) ? raw : {};
      var im = findImage(raw.imageId);
      if (!im) return invalid("unknown-image",
        raw.imageId, raw.nowMs);
      var action = raw.action || "plan";
      if (action === "plan" || action === "start") {
        if (mounts[im.id])
          return invalid("image-mounted", im.id,
            raw.nowMs);
        var target = isObj(raw.target)
          ? raw.target : {};
        var targetId = cleanText(target.id, 64);
        if (!targetId)
          return invalid("bad-target", null,
            raw.nowMs);
        if (target.system)
          return invalid("system-target-refused",
            targetId, raw.nowMs);
        var capacity = num(target.capacityBytes);
        if (capacity === null ||
            capacity < im.sizeBytes)
          return invalid("target-too-small",
            targetId, raw.nowMs);
        var speed = clamp(Math.floor(
          num(raw.speed) || 0), 0, 64);
        if (action === "plan") {
          stats.plans++;
          return { ok: true, imageId: im.id,
            action: action, dryRun: true,
            targetId: targetId,
            sizeBytes: im.sizeBytes,
            capacityBytes: Math.floor(capacity),
            verifyAfter: raw.verifyAfter !== false,
            speed: speed,
            requiresConfirm: true,
            steps: [{ op: "write-image",
                bytes: im.sizeBytes },
              { op: "verify-checksum",
                checksum: im.checksum }],
            intents: [{ type: "disk-burn",
              imageId: im.id, action: action,
              targetId: targetId,
              sizeBytes: im.sizeBytes,
              state: job.state,
              atMs: num(raw.nowMs) }] };
        }
        if (!raw.confirm)
          return invalid("confirm-required", im.id,
            raw.nowMs);
        if (job.state === "running")
          return invalid("job-running", im.id,
            raw.nowMs);
        job = { state: "running", imageId: im.id,
          targetId: targetId, doneBytes: 0,
          totalBytes: im.sizeBytes,
          verifyAfter: raw.verifyAfter !== false };
        stats.burns++;
      } else if (action === "progress") {
        if (job.state !== "running" ||
            job.imageId !== im.id)
          return invalid("no-running-job", im.id,
            raw.nowMs);
        var done = num(raw.doneBytes);
        if (done === null || done < job.doneBytes)
          return invalid("progress-regressed",
            im.id, raw.nowMs);
        job.doneBytes = clamp(Math.floor(done), 0,
          job.totalBytes);
      } else if (action === "complete") {
        if (job.state !== "running")
          return invalid("no-running-job", im.id,
            raw.nowMs);
        if (job.verifyAfter &&
            typeof raw.checksum === "string" &&
            im.checksum &&
            raw.checksum.toLowerCase() !==
              im.checksum)
          return invalid("checksum-mismatch",
            im.id, raw.nowMs);
        job.state = "complete";
        job.doneBytes = job.totalBytes;
      } else if (action === "cancel" ||
          action === "fail") {
        if (job.state !== "running")
          return invalid("no-running-job", im.id,
            raw.nowMs);
        job.state = action === "cancel"
          ? "cancelled" : "failed";
        if (action === "fail")
          job.error = cleanText(raw.error, 128) ||
            "burn-failed";
      } else {
        return invalid("bad-action", action,
          raw.nowMs);
      }
      return { ok: true, job: clone(job),
        intents: [{ type: "disk-burn",
          imageId: im.id, action: action,
          targetId: job.targetId,
          sizeBytes: im.sizeBytes,
          state: job.state,
          atMs: num(raw.nowMs) }] };
    }
    // verify: verifies.
    function verify(raw) {
      raw = isObj(raw) ? raw : {};
      var im = findImage(raw.imageId);
      if (!im) return invalid("unknown-image",
        raw.imageId, raw.nowMs);
      var check = partitionProblems(im);
      var problems = check.problems.slice();
      var warnings = check.warnings.slice();
      if (im.sizeBytes % im.sectorSize !== 0)
        warnings.push({ partitionId: null,
          code: "size-not-sector-multiple" });
      if (im.format === "iso") {
        if (im.label &&
            !/^[A-Z0-9_ ]{1,32}$/.test(im.label))
          warnings.push({ partitionId: null,
            code: "iso-label-not-iso9660" });
        if (im.bootable && !im.bootCatalog)
          problems.push({ partitionId: null,
            code: "bootable-without-catalog" });
        var fileBytes = 0;
        im.files.forEach(function (f) {
          fileBytes += f.size;
        });
        if (fileBytes > im.sizeBytes)
          problems.push({ partitionId: null,
            code: "files-exceed-image" });
      }
      var checksumMatch = null;
      if (typeof raw.checksum === "string" &&
          im.checksum) {
        checksumMatch = raw.checksum.toLowerCase() ===
          im.checksum;
        if (!checksumMatch)
          problems.push({ partitionId: null,
            code: "checksum-mismatch" });
      }
      stats.verifies++;
      return { ok: true, imageId: im.id,
        valid: problems.length === 0,
        problems: problems, warnings: warnings,
        checksumMatch: checksumMatch,
        free: freeSpace({ imageId: im.id }),
        intents: [{ type: "disk-verify",
          imageId: im.id,
          valid: problems.length === 0,
          problems: problems.length,
          warnings: warnings.length,
          atMs: num(raw.nowMs) }] };
    }
    if (isObj(opts.image)) openImage(opts.image);
    return {
      openImage: openImage,
      freeSpace: freeSpace,
      planPartition: planPartition,
      mount: mount,
      burn: burn,
      verify: verify,
      // view: builds the read-only view of the current state.
      // UI: disk image surface descriptor/view.
      view: function () {
        return { activeId: activeId,
          images: images.map(summary),
          mounts: clone(mounts), job: clone(job),
          counters: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: disk image surface descriptor/view.
      descriptor: function () {
        var im = findImage(null);
        return { kind: "panel",
          id: "disk-image",
          children: [{ kind: "col", children: [
            { kind: "label", label: im
              ? im.name + ": " + im.format + ", " +
                im.partitions.length +
                " partitions"
              : "no image" }] }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, activeId: activeId,
          images: images.map(function (im) {
            return clone(im);
          }),
          counters: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) ||
            !Array.isArray(snap.images) ||
            snap.images.length > MAX_IMAGES)
          return { ok: false, error: "bad-snapshot" };
        var saved = images, savedActive = activeId;
        images = []; activeId = null;
        for (var i = 0; i < snap.images.length;
            i++) {
          var r = openImage(snap.images[i]);
          if (!r.ok) {
            images = saved;
            activeId = savedActive;
            return { ok: false,
              error: "bad-snapshot" };
          }
        }
        activeId = findImage(snap.activeId)
          ? snap.activeId
          : (images.length ? images[0].id : null);
        mounts = Object.create(null);
        job = { state: "idle", imageId: null,
          targetId: null, doneBytes: 0,
          totalBytes: 0 };
        if (isObj(snap.counters))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.counters[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, images: images.length };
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
  return { createDiskImageModel:
    createDiskImageModel };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DiskImageModel;
if (typeof globalThis !== "undefined")
  globalThis.DiskImageModel = DiskImageModel;
