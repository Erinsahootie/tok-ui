// Printers / scanners model (rustos UI R51): pure
// JS, ES5. The host owns drivers, spooling and every
// page: this model owns host-reported printers
// (state, capabilities, trays, supplies) and
// scanners (state, sources, resolutions), the
// default printer and per-printer defaults, print
// jobs validated against capabilities (duplex/
// colour/paper the printer cannot do is refused,
// never silently dropped) with queue order,
// priority, hold/release/cancel and host page
// progress, and scan jobs with validated settings
// and host-reported output paths. Network-printer
// credentials never enter the model: secret-shaped
// fields are refused outright. No driver, spooler
// or colour-management claim. Deterministic:
// callers pass nowMs, nothing reads a clock,
// validation never throws, caps explicit. Snapshot
// keeps devices/defaults/jobs; printing/scanning
// jobs restore interrupted, queued jobs restore
// held (host queue state is unknown), a bad restore
// rolls back. Undo/redo covers defaults/settings.
var PrintersScannersModel = (function () {
  var MAX_PRINTERS = 64, MAX_SCANNERS = 64;
  var MAX_JOBS = 500, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120, MAX_PATH = 1024;
  var PRINTER_STATES = ["idle", "printing", "paused",
    "error", "offline", "unknown"];
  var SCANNER_STATES = ["idle", "scanning", "busy",
    "error", "offline", "unknown"];
  var JOB_STATES = ["queued", "held", "printing",
    "scanning", "done", "failed", "cancelled",
    "interrupted"];
  var PAPERS = ["a4", "a5", "letter", "legal",
    "tabloid", "photo-4x6", "photo-5x7", "envelope",
    "other"];
  var QUALITIES = ["draft", "normal", "high"];
  var COLOR_MODES = ["color", "grayscale", "mono"];
  var SCAN_SOURCES = ["flatbed", "adf", "adf-duplex"];
  var SCAN_FORMATS = ["pdf", "png", "jpeg", "tiff"];
  var SUPPLY_KINDS = ["ink-black", "ink-cyan",
    "ink-magenta", "ink-yellow", "toner-black",
    "toner-cyan", "toner-magenta", "toner-yellow",
    "drum", "waste", "other"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "privatekey", "key",
    "token", "apikey", "credential", "credentials",
    "pin", "otp", "totp", "seed"];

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
  // secretFieldIn: reports whether an object carries a secret-named
  // field.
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
  // normalizePath: normalises a path, resolving dot segments.
  function normalizePath(p) {
    if (typeof p !== "string" || p.charAt(0) !== "/" ||
        p.length > MAX_PATH ||
        /[\x00-\x1f\x7f]/.test(p)) return null;
    var parts = p.split("/"), out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || s === ".") continue;
      if (s === "..") out.pop();
      else out.push(s);
    }
    return "/" + out.join("/");
  }
  // validateList: validates the list.
  function validateList(raw, allowed, cap) {
    if (raw === undefined || raw === null)
      return { list: [] };
    if (!(raw instanceof Array) || raw.length > cap)
      return null;
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      if (!inList(allowed, raw[i])) return null;
      if (out.indexOf(raw[i]) < 0) out.push(raw[i]);
    }
    return { list: out };
  }
  // validateDpiList: validates the dpi list.
  function validateDpiList(raw) {
    if (raw === undefined || raw === null)
      return { list: [] };
    if (!(raw instanceof Array) || raw.length > 32)
      return null;
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var d = num(raw[i]);
      if (d === null || d < 50 || d > 9600) return null;
      d = Math.round(d);
      if (out.indexOf(d) < 0) out.push(d);
    }
    out.sort(function (a, b) { return a - b; });
    return { list: out };
  }

  // createPrintScan: creates the print scan model with validated state
  // and intents.
  function createPrintScan(opts) {
    opts = opts || {};
    var lowSupplyPct = clamp(Math.round(
      num(opts.lowSupplyPct) === null ? 15 :
        opts.lowSupplyPct), 1, 50);
    var printers = [], scanners = [], jobs = [];
    var defaultPrinterId = null;
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            printers: printers.length,
            scanners: scanners.length,
            activeJobs: jobs.filter(function (j) {
              return inList(["queued", "printing",
                "scanning"], j.state);
            }).length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // defaultsState: returns the defaults state.
    function defaultsState() {
      return { defaultPrinterId: defaultPrinterId,
        defaults: printers.map(function (p) {
          return { id: p.id,
            defaults: clone(p.defaults) };
        }) };
    }
    // applyDefaults: applies the defaults.
    function applyDefaults(s) {
      defaultPrinterId = s.defaultPrinterId;
      s.defaults.forEach(function (d) {
        var p = printerById(d.id);
        if (p) p.defaults = clone(d.defaults);
      });
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(defaultsState());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // printerById: returns the printer by id.
    function printerById(id) {
      for (var i = 0; i < printers.length; i++)
        if (printers[i].id === id) return printers[i];
      return null;
    }
    // scannerById: returns the scanner by id.
    function scannerById(id) {
      for (var i = 0; i < scanners.length; i++)
        if (scanners[i].id === id) return scanners[i];
      return null;
    }
    // jobById: returns the job by id.
    function jobById(id) {
      for (var i = 0; i < jobs.length; i++)
        if (jobs[i].id === id) return jobs[i];
      return null;
    }
    // validatePrintSettings: validates the print settings.
    function validatePrintSettings(raw, printer) {
      raw = raw || {};
      var d = printer ? printer.defaults : {};
      var paper = raw.paper || d.paper || "a4";
      var quality = raw.quality || d.quality ||
        "normal";
      var colorMode = raw.colorMode || d.colorMode ||
        "color";
      var duplex = raw.duplex === undefined ?
        !!d.duplex : !!raw.duplex;
      var copies = num(raw.copies);
      copies = copies === null ?
        (num(d.copies) || 1) : copies;
      if (!inList(PAPERS, paper))
        return { error: "bad-paper" };
      if (!inList(QUALITIES, quality))
        return { error: "bad-quality" };
      if (!inList(COLOR_MODES, colorMode))
        return { error: "bad-color-mode" };
      if (copies < 1 || copies > 999)
        return { error: "bad-copies" };
      if (printer) {
        var caps = printer.capabilities;
        if (caps.papers.length &&
            caps.papers.indexOf(paper) < 0)
          return { error: "paper-not-supported" };
        if (duplex && !caps.duplex)
          return { error: "duplex-not-supported" };
        if (colorMode === "color" && !caps.color)
          return { error: "color-not-supported" };
      }
      return { settings: { paper: paper,
        quality: quality, colorMode: colorMode,
        duplex: duplex, copies: Math.round(copies) } };
    }
    // validatePrinter: validates the printer.
    function validatePrinter(raw, prior) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var id = clean(raw.id, MAX_ID);
      if (!id) return { error: "bad-id" };
      var state = raw.state ||
        (prior && prior.state) || "unknown";
      if (!inList(PRINTER_STATES, state))
        return { error: "bad-state" };
      var capsRaw = raw.capabilities ||
        (prior && prior.capabilities) || {};
      var papers = validateList(capsRaw.papers,
        PAPERS, PAPERS.length);
      if (!papers) return { error: "bad-papers" };
      var trays = [];
      var rawTrays = raw.trays === undefined ?
        (prior ? prior.trays : []) : raw.trays;
      if (!(rawTrays instanceof Array) ||
          rawTrays.length > 16)
        return { error: "bad-trays" };
      for (var i = 0; i < rawTrays.length; i++) {
        var t = rawTrays[i] || {};
        var trayId = clean(t.id, MAX_ID);
        var level = num(t.levelPct);
        if (!trayId ||
            (t.paper && !inList(PAPERS, t.paper)) ||
            (level !== null && (level < 0 || level > 100)))
          return { error: "bad-trays" };
        trays.push({ id: trayId,
          paper: t.paper || null,
          levelPct: level === null ? null :
            Math.round(level) });
      }
      var supplies = [];
      var rawSupplies = raw.supplies === undefined ?
        (prior ? prior.supplies : []) : raw.supplies;
      if (!(rawSupplies instanceof Array) ||
          rawSupplies.length > 16)
        return { error: "bad-supplies" };
      for (var j = 0; j < rawSupplies.length; j++) {
        var s = rawSupplies[j] || {};
        var sLevel = num(s.levelPct);
        if (!inList(SUPPLY_KINDS, s.kind) ||
            (sLevel !== null &&
              (sLevel < 0 || sLevel > 100)))
          return { error: "bad-supplies" };
        supplies.push({ kind: s.kind,
          levelPct: sLevel === null ? null :
            Math.round(sLevel) });
      }
      var printer = { id: id,
        name: clean(raw.name, MAX_NAME) ||
          (prior && prior.name) || id,
        kind: inList(["printer", "mfp"], raw.kind) ?
          raw.kind : (prior ? prior.kind : "printer"),
        connection: inList(["usb", "network",
            "virtual", "other"], raw.connection) ?
          raw.connection :
          (prior ? prior.connection : "other"),
        location: clean(raw.location, MAX_NAME) ||
          (prior && prior.location) || null,
        state: state,
        stateMessage: clean(raw.stateMessage, 200) ||
          null,
        capabilities: { color: !!capsRaw.color,
          duplex: !!capsRaw.duplex,
          papers: papers.list,
          maxDpi: clamp(Math.round(
            num(capsRaw.maxDpi) || 600), 50, 9600) },
        trays: trays, supplies: supplies,
        defaults: prior ? clone(prior.defaults) :
          { paper: "a4", quality: "normal",
            colorMode: capsRaw.color ? "color" :
              "grayscale", duplex: false,
            copies: 1 } };
      if (raw.defaults !== undefined) {
        var v = validatePrintSettings(raw.defaults,
          printer);
        if (v.error) return v;
        printer.defaults = v.settings;
      }
      return { printer: printer };
    }
    // validateScanner: validates the scanner.
    function validateScanner(raw, prior) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var id = clean(raw.id, MAX_ID);
      if (!id) return { error: "bad-id" };
      var state = raw.state ||
        (prior && prior.state) || "unknown";
      if (!inList(SCANNER_STATES, state))
        return { error: "bad-state" };
      var capsRaw = raw.capabilities ||
        (prior && prior.capabilities) || {};
      var sources = validateList(capsRaw.sources,
        SCAN_SOURCES, SCAN_SOURCES.length);
      if (!sources) return { error: "bad-sources" };
      var dpis = validateDpiList(capsRaw.dpis);
      if (!dpis) return { error: "bad-dpis" };
      return { scanner: { id: id,
        name: clean(raw.name, MAX_NAME) ||
          (prior && prior.name) || id,
        connection: inList(["usb", "network",
            "virtual", "other"], raw.connection) ?
          raw.connection :
          (prior ? prior.connection : "other"),
        state: state,
        stateMessage: clean(raw.stateMessage, 200) ||
          null,
        capabilities: {
          sources: sources.list.length ? sources.list :
            ["flatbed"],
          dpis: dpis.list,
          color: capsRaw.color !== false,
          duplex: !!capsRaw.duplex } } };
    }
    // printerView: returns the printer view.
    function printerView(p) {
      var v = clone(p);
      v.isDefault = p.id === defaultPrinterId;
      v.queuedJobs = jobs.filter(function (j) {
        return j.kind === "print" &&
          j.deviceId === p.id &&
          inList(["queued", "held", "printing"],
            j.state);
      }).length;
      v.lowSupplies = p.supplies.filter(function (s) {
        return s.levelPct !== null &&
          s.levelPct <= lowSupplyPct;
      }).map(function (s) { return s.kind; });
      v.emptyTrays = p.trays.filter(function (t) {
        return t.levelPct === 0;
      }).map(function (t) { return t.id; });
      v.ready = p.state === "idle" ||
        p.state === "printing";
      return v;
    }
    // scannerView: returns the scanner view.
    function scannerView(s) {
      var v = clone(s);
      v.ready = s.state === "idle";
      return v;
    }
    // jobView: returns the job view.
    function jobView(j) {
      var v = clone(j);
      v.percent = j.totalPages > 0 ?
        clamp(Math.round(100 * j.donePages /
          j.totalPages), 0, 100) : null;
      return v;
    }
    // queueOrder: queues the order.
    function queueOrder() {
      // Priority first (higher wins), then FIFO.
      return jobs.filter(function (j) {
        return j.state === "queued";
      }).sort(function (a, b) {
        return b.priority - a.priority ||
          a.queuedMs - b.queuedMs ||
          (a.id < b.id ? -1 : 1);
      });
    }

    var model = {
      // reportPrinters: reports the printers.
      reportPrinters: function (rawList, nowMs) {
        if (!(rawList instanceof Array) ||
            rawList.length > MAX_PRINTERS)
          return { ok: false, error: "bad-printers" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var id = rawList[i] &&
            clean(rawList[i].id, MAX_ID);
          var v = validatePrinter(rawList[i],
            id ? printerById(id) : null);
          if (v.error)
            return { ok: false, error: v.error,
              index: i };
          if (seen[v.printer.id])
            return { ok: false, error: "duplicate-id",
              index: i };
          seen[v.printer.id] = true;
          next.push(v.printer);
        }
        printers = next;
        if (defaultPrinterId &&
            !printerById(defaultPrinterId))
          defaultPrinterId = printers.length ?
            printers[0].id : null;
        if (!defaultPrinterId && printers.length)
          defaultPrinterId = printers[0].id;
        emit("printers", null);
        return { ok: true, printers: model.printers() };
      },
      // reportScanners: reports the scanners.
      reportScanners: function (rawList, nowMs) {
        if (!(rawList instanceof Array) ||
            rawList.length > MAX_SCANNERS)
          return { ok: false, error: "bad-scanners" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var id = rawList[i] &&
            clean(rawList[i].id, MAX_ID);
          var v = validateScanner(rawList[i],
            id ? scannerById(id) : null);
          if (v.error)
            return { ok: false, error: v.error,
              index: i };
          if (seen[v.scanner.id])
            return { ok: false, error: "duplicate-id",
              index: i };
          seen[v.scanner.id] = true;
          next.push(v.scanner);
        }
        scanners = next;
        emit("scanners", null);
        return { ok: true, scanners: model.scanners() };
      },
      // printers: returns the printers.
      printers: function () {
        return printers.map(printerView);
      },
      // scanners: returns the scanners.
      scanners: function () {
        return scanners.map(scannerView);
      },
      // printer: returns the printer.
      printer: function (id) {
        var p = printerById(clean(id, MAX_ID) || "");
        return p ? printerView(p) : null;
      },
      // scanner: returns the scanner.
      scanner: function (id) {
        var s = scannerById(clean(id, MAX_ID) || "");
        return s ? scannerView(s) : null;
      },
      // defaultPrinter: returns the default printer.
      defaultPrinter: function () {
        return defaultPrinterId ?
          model.printer(defaultPrinterId) : null;
      },
      // setDefaultPrinter: sets the default printer.
      setDefaultPrinter: function (id) {
        var p = printerById(clean(id, MAX_ID) || "");
        if (!p) return { ok: false,
          error: "unknown-printer" };
        pushUndo();
        defaultPrinterId = p.id;
        emit("default-printer", p.id);
        return { ok: true, printer: printerView(p),
          intent: { type: "printer-set-default",
            printerId: p.id } };
      },
      // setPrinterDefaults: sets the printer defaults.
      setPrinterDefaults: function (id, patch) {
        var p = printerById(clean(id, MAX_ID) || "");
        if (!p) return { ok: false,
          error: "unknown-printer" };
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var merged = clone(p.defaults);
        Object.keys(patch).forEach(function (k) {
          merged[k] = patch[k];
        });
        var v = validatePrintSettings(merged, p);
        if (v.error)
          return { ok: false, error: v.error };
        pushUndo();
        p.defaults = v.settings;
        emit("printer-defaults", p.id);
        return { ok: true, printer: printerView(p) };
      },
      // submitPrint: prints the submit.
      submitPrint: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var p = printerById(clean(
          raw.printerId || defaultPrinterId,
          MAX_ID) || "");
        if (!p) return { ok: false,
          error: "unknown-printer" };
        var title = clean(raw.title, MAX_NAME);
        if (!title) return { ok: false,
          error: "bad-title" };
        var pages = num(raw.pages);
        if (pages === null || pages < 1 ||
            pages > 10000)
          return { ok: false, error: "bad-pages" };
        var v = validatePrintSettings(raw.settings, p);
        if (v.error)
          return { ok: false, error: v.error };
        var priority = num(raw.priority);
        if (priority !== null &&
            (priority < -10 || priority > 10))
          return { ok: false, error: "bad-priority" };
        if (jobs.filter(function (j) {
            return inList(["queued", "held",
              "printing", "scanning"], j.state);
          }).length >= MAX_JOBS)
          return { ok: false, error: "jobs-full" };
        var now = Math.round(num(nowMs) || 0);
        seq++;
        var job = { id: "print-" + seq, kind: "print",
          deviceId: p.id, title: title,
          state: raw.hold ? "held" : "queued",
          settings: v.settings,
          totalPages: Math.round(pages) *
            v.settings.copies,
          donePages: 0,
          priority: Math.round(priority || 0),
          queuedMs: now, startedMs: null,
          finishedMs: null, error: null,
          outputPath: null };
        jobs.push(job);
        emit("print-submit", job.id);
        return { ok: true, job: jobView(job),
          intent: { type: "printer-print",
            jobId: job.id, printerId: p.id,
            title: title, settings: clone(v.settings),
            pages: Math.round(pages) } };
      },
      // submitScan: scans the submit.
      submitScan: function (raw, nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var s = scannerById(clean(raw.scannerId,
          MAX_ID) || "");
        if (!s) return { ok: false,
          error: "unknown-scanner" };
        var settingsRaw = raw.settings || {};
        var source = settingsRaw.source || "flatbed";
        var format = settingsRaw.format || "pdf";
        var colorMode = settingsRaw.colorMode ||
          "color";
        var dpi = num(settingsRaw.dpi);
        dpi = dpi === null ? 300 : dpi;
        if (!inList(SCAN_SOURCES, source))
          return { ok: false, error: "bad-source" };
        if (s.capabilities.sources.indexOf(source) < 0)
          return { ok: false,
            error: "source-not-supported" };
        if (!inList(SCAN_FORMATS, format))
          return { ok: false, error: "bad-format" };
        if (!inList(COLOR_MODES, colorMode))
          return { ok: false, error: "bad-color-mode" };
        if (colorMode === "color" &&
            !s.capabilities.color)
          return { ok: false,
            error: "color-not-supported" };
        if (dpi < 50 || dpi > 9600 ||
            (s.capabilities.dpis.length &&
              s.capabilities.dpis.indexOf(
                Math.round(dpi)) < 0))
          return { ok: false, error: "bad-dpi" };
        var pages = num(raw.pages);
        if (pages !== null && (pages < 1 ||
            pages > 1000))
          return { ok: false, error: "bad-pages" };
        var now = Math.round(num(nowMs) || 0);
        seq++;
        var job = { id: "scan-" + seq, kind: "scan",
          deviceId: s.id,
          title: clean(raw.title, MAX_NAME) || "Scan",
          state: "queued",
          settings: { source: source, format: format,
            colorMode: colorMode,
            dpi: Math.round(dpi) },
          totalPages: pages === null ? 0 :
            Math.round(pages),
          donePages: 0, priority: 0,
          queuedMs: now, startedMs: null,
          finishedMs: null, error: null,
          outputPath: null };
        jobs.push(job);
        emit("scan-submit", job.id);
        return { ok: true, job: jobView(job),
          intent: { type: "scanner-scan",
            jobId: job.id, scannerId: s.id,
            settings: clone(job.settings) } };
      },
      // jobs: returns the jobs.
      jobs: function (filter) {
        var list = jobs.slice(0);
        if (filter && filter.deviceId)
          list = list.filter(function (j) {
            return j.deviceId === filter.deviceId;
          });
        if (filter && filter.state)
          list = list.filter(function (j) {
            return j.state === filter.state;
          });
        list.sort(function (a, b) {
          return b.queuedMs - a.queuedMs ||
            (a.id < b.id ? 1 : -1);
        });
        return list.slice(0, filter &&
          num(filter.limit) !== null ?
          clamp(Math.round(filter.limit), 1, MAX_JOBS) :
          100).map(jobView);
      },
      // job: returns the job.
      job: function (id) {
        var j = jobById(clean(id, MAX_ID) || "");
        return j ? jobView(j) : null;
      },
      // queue: queues.
      queue: function () {
        return queueOrder().map(jobView);
      },
      // holdJob: returns the hold job.
      holdJob: function (id) {
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.state !== "queued")
          return { ok: false, error: "not-queued" };
        j.state = "held";
        emit("job-hold", j.id);
        return { ok: true, job: jobView(j),
          intent: { type: "print-job-hold",
            jobId: j.id } };
      },
      // releaseJob: releases the job.
      releaseJob: function (id) {
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.state !== "held" &&
            j.state !== "interrupted")
          return { ok: false, error: "not-held" };
        j.state = "queued";
        j.donePages = 0;
        j.error = null;
        emit("job-release", j.id);
        return { ok: true, job: jobView(j),
          intent: { type: j.kind === "scan" ?
              "scanner-scan" : "printer-print",
            jobId: j.id, deviceId: j.deviceId } };
      },
      // cancelJob: cancels the job.
      cancelJob: function (id, opts) {
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (inList(["done", "failed", "cancelled"],
            j.state))
          return { ok: false, error: "already-finished" };
        if ((j.state === "printing" ||
            j.state === "scanning") &&
            (!opts || opts.confirmed !== true))
          return { ok: false,
            error: "confirm-required" };
        j.state = "cancelled";
        emit("job-cancel", j.id);
        return { ok: true, job: jobView(j),
          intent: { type: "print-job-cancel",
            jobId: j.id } };
      },
      // setJobPriority: sets the job priority.
      setJobPriority: function (id, priority) {
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.state !== "queued" && j.state !== "held")
          return { ok: false, error: "not-queued" };
        var v = num(priority);
        if (v === null || v < -10 || v > 10)
          return { ok: false, error: "bad-priority" };
        j.priority = Math.round(v);
        emit("job-priority", j.id);
        return { ok: true, job: jobView(j) };
      },
      // reportJobProgress: reports the job progress.
      reportJobProgress: function (id, progress,
          nowMs) {
        progress = progress || {};
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (inList(["done", "failed", "cancelled"],
            j.state))
          return { ok: false, error: "already-finished" };
        var done = num(progress.donePages);
        if (done !== null) {
          if (done < 0 ||
              (j.totalPages > 0 && done > j.totalPages))
            return { ok: false, error: "bad-progress" };
          j.donePages = Math.max(j.donePages,
            Math.round(done));
        }
        var total = num(progress.totalPages);
        if (total !== null && total >= 0 &&
            total <= 10000)
          j.totalPages = Math.round(total);
        if (j.state === "queued" || j.state === "held") {
          j.state = j.kind === "scan" ? "scanning" :
            "printing";
          j.startedMs = Math.round(num(nowMs) || 0);
        }
        emit("job-progress", j.id);
        return { ok: true, job: jobView(j) };
      },
      // reportJobResult: reports the job result.
      reportJobResult: function (id, result, nowMs) {
        result = result || {};
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (inList(["done", "failed", "cancelled"],
            j.state))
          return { ok: false, error: "already-finished" };
        var now = Math.round(num(nowMs) || 0);
        j.finishedMs = now;
        if (result.ok) {
          j.state = "done";
          j.error = null;
          if (j.totalPages > 0)
            j.donePages = j.totalPages;
          if (j.kind === "scan" && result.outputPath) {
            var path = normalizePath(result.outputPath);
            if (!path)
              return { ok: false,
                error: "bad-output-path" };
            j.outputPath = path;
          }
        } else {
          j.state = "failed";
          j.error = clean(result.error, 200) ||
            "job-failed";
        }
        emit("job-result", j.id);
        return { ok: true, job: jobView(j) };
      },
      // retryJob: returns the retry job.
      retryJob: function (id, nowMs) {
        var j = jobById(clean(id, MAX_ID) || "");
        if (!j) return { ok: false,
          error: "unknown-job" };
        if (j.state !== "failed" &&
            j.state !== "interrupted")
          return { ok: false, error: "not-retryable" };
        j.state = "queued";
        j.donePages = 0;
        j.error = null;
        j.finishedMs = null;
        j.queuedMs = Math.round(num(nowMs) || 0);
        emit("job-retry", j.id);
        return { ok: true, job: jobView(j),
          intent: { type: j.kind === "scan" ?
              "scanner-scan" : "printer-print",
            jobId: j.id, deviceId: j.deviceId } };
      },
      // requestTestPage: requests the test page.
      requestTestPage: function (id) {
        var p = printerById(clean(id, MAX_ID) || "");
        if (!p) return { ok: false,
          error: "unknown-printer" };
        return { ok: true, intent: {
          type: "printer-test-page", printerId: p.id } };
      },
      // health: returns a health summary of the model state.
      health: function () {
        var low = [], offline = [], errors = [];
        printers.forEach(function (p) {
          var v = printerView(p);
          if (v.lowSupplies.length) low.push(p.id);
          if (p.state === "offline") offline.push(p.id);
          if (p.state === "error") errors.push(p.id);
        });
        scanners.forEach(function (s) {
          if (s.state === "offline") offline.push(s.id);
          if (s.state === "error") errors.push(s.id);
        });
        var failed = jobs.filter(function (j) {
          return j.state === "failed";
        }).length;
        var score = 100 - errors.length * 20 -
          offline.length * 10 - low.length * 5 -
          Math.min(20, failed * 5);
        return { score: clamp(Math.round(score), 0, 100),
          printers: printers.length,
          scanners: scanners.length,
          defaultPrinterId: defaultPrinterId,
          queued: jobs.filter(function (j) {
            return j.state === "queued";
          }).length,
          active: jobs.filter(function (j) {
            return inList(["printing", "scanning"],
              j.state);
          }).length,
          failedJobs: failed,
          lowSupplyPrinters: low,
          offlineDevices: offline,
          errorDevices: errors };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        return { health: model.health(),
          jobs: jobs.length };
      },
      // view: builds the read-only view of the current state.
      // UI: printers scanners surface descriptor/view.
      view: function () {
        return { printers: model.printers(),
          scanners: model.scanners(),
          defaultPrinterId: defaultPrinterId,
          queue: model.queue(),
          jobs: model.jobs({ limit: 20 }),
          health: model.health(),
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
        redoStack.push(defaultsState());
        applyDefaults(undoStack.pop());
        emit("undo", null);
        return { ok: true,
          defaultPrinterId: defaultPrinterId };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(defaultsState());
        applyDefaults(redoStack.pop());
        emit("redo", null);
        return { ok: true,
          defaultPrinterId: defaultPrinterId };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { printers: clone(printers),
          scanners: clone(scanners),
          defaultPrinterId: defaultPrinterId,
          jobs: jobs.map(function (j) {
            var c = clone(j);
            if (c.state === "printing" ||
                c.state === "scanning")
              c.state = "interrupted";
            else if (c.state === "queued")
              c.state = "held";
            return c;
          }),
          seq: seq, lowSupplyPct: lowSupplyPct };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.printers instanceof Array) ||
            !(snap.scanners instanceof Array) ||
            !(snap.jobs instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        if (snap.printers.length > MAX_PRINTERS)
          errors.push("too-many-printers");
        if (snap.scanners.length > MAX_SCANNERS)
          errors.push("too-many-scanners");
        if (snap.jobs.length > MAX_JOBS)
          errors.push("too-many-jobs");
        var nextPrinters = [], seenPrinters = {};
        snap.printers.slice(0, MAX_PRINTERS).forEach(
          function (raw, i) {
            var v = validatePrinter(raw, null);
            if (v.error) {
              errors.push(v.error + ":printer:" + i);
              return;
            }
            if (seenPrinters[v.printer.id]) {
              errors.push("duplicate-id:printer:" + i);
              return;
            }
            seenPrinters[v.printer.id] = true;
            if (raw.defaults !== undefined) {
              var dv = validatePrintSettings(
                raw.defaults, v.printer);
              if (dv.error)
                errors.push(dv.error + ":printer:" + i);
              else v.printer.defaults = dv.settings;
            }
            nextPrinters.push(v.printer);
          });
        var nextScanners = [], seenScanners = {};
        snap.scanners.slice(0, MAX_SCANNERS).forEach(
          function (raw, i) {
            var v = validateScanner(raw, null);
            if (v.error) {
              errors.push(v.error + ":scanner:" + i);
              return;
            }
            if (seenScanners[v.scanner.id]) {
              errors.push("duplicate-id:scanner:" + i);
              return;
            }
            seenScanners[v.scanner.id] = true;
            nextScanners.push(v.scanner);
          });
        var nextJobs = [], seenJobs = {};
        snap.jobs.slice(-MAX_JOBS).forEach(
          function (raw, i) {
            if (!raw || typeof raw !== "object" ||
                !clean(raw.id, MAX_ID) ||
                !inList(["print", "scan"], raw.kind) ||
                !(raw.kind === "print" ?
                  seenPrinters[raw.deviceId] :
                  seenScanners[raw.deviceId])) {
              errors.push("bad-job:" + i);
              return;
            }
            if (seenJobs[raw.id]) {
              errors.push("duplicate-id:job:" + i);
              return;
            }
            seenJobs[raw.id] = true;
            var state = inList(JOB_STATES, raw.state) ?
              raw.state : "interrupted";
            if (state === "printing" ||
                state === "scanning")
              state = "interrupted";
            else if (state === "queued")
              state = "held";
            nextJobs.push({ id: raw.id, kind: raw.kind,
              deviceId: raw.deviceId,
              title: clean(raw.title, MAX_NAME) ||
                "Job",
              state: state,
              settings: (raw.settings &&
                typeof raw.settings === "object") ?
                clone(raw.settings) : {},
              totalPages: Math.round(clamp(
                num(raw.totalPages) || 0, 0, 100000)),
              donePages: Math.round(clamp(
                num(raw.donePages) || 0, 0, 100000)),
              priority: Math.round(clamp(
                num(raw.priority) || 0, -10, 10)),
              queuedMs: Math.round(num(raw.queuedMs) ||
                0),
              startedMs: num(raw.startedMs) === null ?
                null : Math.round(raw.startedMs),
              finishedMs: num(raw.finishedMs) === null ?
                null : Math.round(raw.finishedMs),
              error: clean(raw.error, 200),
              outputPath: raw.outputPath ?
                normalizePath(raw.outputPath) : null });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        printers = nextPrinters;
        scanners = nextScanners;
        jobs = nextJobs;
        defaultPrinterId =
          seenPrinters[snap.defaultPrinterId] ?
            snap.defaultPrinterId :
            (printers.length ? printers[0].id : null);
        seq = Math.max(seq, Math.round(num(snap.seq) ||
          0));
        if (num(snap.lowSupplyPct) !== null)
          lowSupplyPct = clamp(Math.round(
            snap.lowSupplyPct), 1, 50);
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

  return { createPrintScan: createPrintScan,
    PRINTER_STATES: PRINTER_STATES.slice(0),
    SCANNER_STATES: SCANNER_STATES.slice(0),
    JOB_STATES: JOB_STATES.slice(0),
    PAPERS: PAPERS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PrintersScannersModel;
if (typeof globalThis !== "undefined")
  globalThis.PrintersScannersModel =
    PrintersScannersModel;
