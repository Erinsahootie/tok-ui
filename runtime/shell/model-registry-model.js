// Model registry / integration audit (rustos UI
// R60): pure JS, ES5. The index of every shell model
// (R1-R60: file, global, factory, category, version,
// secret-refusal / snapshot / subscribe flags) plus
// consistency checks and a 1.0 release-readiness
// checklist. The registry does no I/O: callers (the
// test suite, a host, a release script) pass what
// they observed -- file list, sources, documented
// rounds, version, test counts, host-wiring and
// on-box proof state -- and get back pass/fail per
// check with the gaps named. Readiness is honest by
// construction: 1.0 requires every blocker clear,
// including host wiring and on-box proof, which a
// model round cannot claim for itself. The packed
// version encoding (major*10000 + minor*100 + patch)
// cannot represent a minor past 99, so the round
// after 0.99.0 is 1.0.0 or nothing -- that is a
// release decision, not a numbering trick.
// Deterministic, validation never throws, caps
// explicit. Snapshot keeps custom registrations;
// the built-in catalog is code, not state.
var ModelRegistryModel = (function () {
  var MAX_ENTRIES = 512, MAX_HISTORY = 200;
  var MAX_ID = 64, MAX_NAME = 160;
  var CATEGORIES = ["shell", "apps", "productivity",
    "system"];
  // Rounds that landed without a *-model.js file.
  var NON_MODEL_ROUNDS = [
    { round: 4, title: "GPU shell demo",
      version: "0.44.0",
      where: "crates/tokui-wgpu/examples/" +
        "rustos_shell.rs" },
    { round: 5, title: "settled window controls",
      version: "0.45.0",
      where: "wm-model.js controlRects/" +
        "controlAnimation + native/HTML paint" } ];
  var CATALOG = [
    { round: 1, file: "dock-model.js", global: "DockModel",
      factory: "createDock", category: "shell",
      version: "0.41.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 2, file: "wm-model.js", global: "WmModel",
      factory: "createWM", category: "shell",
      version: "0.42.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 3, file: "apps-model.js", global: "AppsModel",
      factory: "createLauncher", category: "shell",
      version: "0.43.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 6, file: "dock-visibility-model.js", global: "DockVisibilityModel",
      factory: "createDockVisibility", category: "shell",
      version: "0.46.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 6, file: "window-switcher-model.js", global: "WindowSwitcherModel",
      factory: "createWindowSwitcher", category: "shell",
      version: "0.46.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 7, file: "clipboard-model.js", global: "ClipboardModel",
      factory: "createClipboardHistory", category: "shell",
      version: "0.47.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 7, file: "notifications-model.js", global: "NotificationsModel",
      factory: "createNotifications", category: "shell",
      version: "0.47.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 8, file: "workspaces-model.js", global: "WorkspacesModel",
      factory: "createWorkspaces", category: "shell",
      version: "0.48.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 9, file: "shell-controller-model.js", global: "ShellControllerModel",
      factory: "createShellController", category: "shell",
      version: "0.49.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 10, file: "tray-clock-model.js", global: "TrayClockModel",
      factory: "createTrayClock", category: "shell",
      version: "0.50.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 11, file: "session-power-model.js", global: "SessionPowerModel",
      factory: "createSessionPower", category: "shell",
      version: "0.51.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 12, file: "a11y-model.js", global: "A11yModel",
      factory: "createA11ySettings", category: "shell",
      version: "0.52.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 12, file: "screenshot-model.js", global: "ScreenshotModel",
      factory: "createScreenshot", category: "shell",
      version: "0.52.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 13, file: "launcher-grid-model.js", global: "LauncherGridModel",
      factory: "createLauncherGrid", category: "shell",
      version: "0.53.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 14, file: "files-ops-model.js", global: "FilesOpsModel",
      factory: "createFileOps", category: "shell",
      version: "0.54.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 15, file: "terminal-tabs-model.js", global: "TerminalTabsModel",
      factory: "createTerminalTabs", category: "shell",
      version: "0.55.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 16, file: "settings-permissions-model.js", global: "SettingsPermissionsModel",
      factory: "createSettingsPermissions", category: "shell",
      version: "0.56.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 17, file: "media-player-model.js", global: "MediaPlayerModel",
      factory: "createMediaPlayer", category: "apps",
      version: "0.57.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 18, file: "calendar-model.js", global: "CalendarModel",
      factory: "createCalendar", category: "apps",
      version: "0.58.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 19, file: "contacts-messages-model.js", global: "ContactsMessagesModel",
      factory: "createContactsMessages", category: "apps",
      version: "0.59.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 20, file: "software-store-model.js", global: "SoftwareStoreModel",
      factory: "createSoftwareStore", category: "apps",
      version: "0.60.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 21, file: "gallery-model.js", global: "GalleryModel",
      factory: "createGallery", category: "apps",
      version: "0.61.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 22, file: "notes-tasks-model.js", global: "NotesTasksModel",
      factory: "createNotesTasks", category: "apps",
      version: "0.62.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 23, file: "weather-clock-model.js", global: "WeatherClockModel",
      factory: "createWeatherClock", category: "apps",
      version: "0.63.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 24, file: "browser-model.js", global: "BrowserModel",
      factory: "createBrowser", category: "apps",
      version: "0.64.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 25, file: "maps-places-model.js", global: "MapsPlacesModel",
      factory: "createMapsPlaces", category: "apps",
      version: "0.65.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 26, file: "mail-model.js", global: "MailModel",
      factory: "createMail", category: "apps",
      version: "0.66.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 27, file: "health-activity-model.js", global: "HealthActivityModel",
      factory: "createHealthActivity", category: "apps",
      version: "0.67.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 28, file: "finance-budget-model.js", global: "FinanceBudgetModel",
      factory: "createFinanceBudget", category: "apps",
      version: "0.68.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 29, file: "camera-capture-model.js", global: "CameraCaptureModel",
      factory: "createCameraCapture", category: "apps",
      version: "0.69.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 30, file: "voice-recorder-model.js", global: "VoiceRecorderModel",
      factory: "createVoiceRecorder", category: "apps",
      version: "0.70.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 31, file: "ebook-library-model.js", global: "EbookLibraryModel",
      factory: "createEbookLibrary", category: "apps",
      version: "0.71.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 32, file: "games-library-model.js", global: "GamesLibraryModel",
      factory: "createGamesLibrary", category: "apps",
      version: "0.72.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 33, file: "document-editor-model.js", global: "DocumentEditorModel",
      factory: "createDocument", category: "productivity",
      version: "0.73.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 34, file: "spreadsheet-model.js", global: "SpreadsheetModel",
      factory: "createSpreadsheet", category: "productivity",
      version: "0.74.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 35, file: "presentation-model.js", global: "PresentationModel",
      factory: "createPresentation", category: "productivity",
      version: "0.75.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 36, file: "drawing-paint-model.js", global: "DrawingPaintModel",
      factory: "createDrawing", category: "productivity",
      version: "0.76.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 37, file: "code-editor-model.js", global: "CodeEditorModel",
      factory: "createEditor", category: "productivity",
      version: "0.77.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 38, file: "database-table-model.js", global: "DatabaseTableModel",
      factory: "createDatabase", category: "productivity",
      version: "0.78.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 39, file: "pdf-viewer-model.js", global: "PdfViewerModel",
      factory: "createPdfViewer", category: "productivity",
      version: "0.79.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 40, file: "video-editor-model.js", global: "VideoEditorModel",
      factory: "createVideoEditor", category: "productivity",
      version: "0.80.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 41, file: "audio-editor-model.js", global: "AudioEditorModel",
      factory: "createAudioEditor", category: "productivity",
      version: "0.81.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 42, file: "scene-editor-model.js", global: "SceneEditorModel",
      factory: "createSceneEditor", category: "productivity",
      version: "0.82.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 43, file: "chat-feed-model.js", global: "ChatFeedModel",
      factory: "createChatFeed", category: "productivity",
      version: "0.83.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 44, file: "password-vault-model.js", global: "PasswordVaultModel",
      factory: "createPasswordVault", category: "productivity",
      version: "0.84.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 45, file: "file-manager-model.js", global: "FileManagerModel",
      factory: "createFileManager", category: "system",
      version: "0.85.0", secretRefusal: false,
      snapshot: true, subscribe: true },
    { round: 46, file: "system-monitor-model.js", global: "SystemMonitorModel",
      factory: "createSystemMonitor", category: "system",
      version: "0.86.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 47, file: "network-wifi-vpn-model.js", global: "NetworkWifiVpnModel",
      factory: "createNetwork", category: "system",
      version: "0.87.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 48, file: "backup-sync-model.js", global: "BackupSyncModel",
      factory: "createBackupSync", category: "system",
      version: "0.88.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 49, file: "bluetooth-devices-model.js", global: "BluetoothDevicesModel",
      factory: "createBluetooth", category: "system",
      version: "0.89.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 50, file: "display-monitors-model.js", global: "DisplayMonitorsModel",
      factory: "createDisplay", category: "system",
      version: "0.90.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 51, file: "printers-scanners-model.js", global: "PrintersScannersModel",
      factory: "createPrintScan", category: "system",
      version: "0.91.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 52, file: "a11y-assist-model.js", global: "AccessibilityAssistModel",
      factory: "createAssist", category: "system",
      version: "0.92.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 53, file: "input-devices-model.js", global: "InputDevicesModel",
      factory: "createInput", category: "system",
      version: "0.93.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 54, file: "sound-audio-model.js", global: "SoundAudioModel",
      factory: "createSound", category: "system",
      version: "0.94.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 55, file: "users-accounts-model.js", global: "UsersAccountsModel",
      factory: "createUsers", category: "system",
      version: "0.95.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 56, file: "updates-firmware-model.js", global: "UpdatesFirmwareModel",
      factory: "createUpdates", category: "system",
      version: "0.96.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 57, file: "storage-disks-model.js", global: "StorageDisksModel",
      factory: "createStorage", category: "system",
      version: "0.97.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 58, file: "virtualization-model.js", global: "VirtualizationModel",
      factory: "createVirtualization", category: "system",
      version: "0.98.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 59, file: "remote-desktop-model.js", global: "RemoteDesktopModel",
      factory: "createRemoteDesktop", category: "system",
      version: "0.99.0", secretRefusal: true,
      snapshot: true, subscribe: true },
    { round: 60, file: "model-registry-model.js", global: "ModelRegistryModel",
      factory: "createRegistry", category: "system",
      version: "0.99.0", secretRefusal: true,
      snapshot: true, subscribe: true },
  ];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "secretkey",
    "privatekey", "token", "accesstoken", "apikey",
    "credential", "credentials", "pin", "otp"];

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
  // parseVersion: parses a dotted version into numeric parts.
  function parseVersion(v) {
    if (typeof v !== "string") return null;
    var m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
    if (!m) return null;
    return { major: +m[1], minor: +m[2],
      patch: +m[3] };
  }
  // packedVersion: returns the packed version.
  function packedVersion(v) {
    var p = parseVersion(v);
    if (!p) return null;
    // The shipped encoding; minor > 99 collides with
    // the next major, which is exactly the R60
    // finding: there is no 0.100.0 in this scheme.
    return p.major * 10000 + p.minor * 100 + p.patch;
  }
  // validateEntry: validates the entry.
  function validateEntry(raw, errors) {
    if (!raw || typeof raw !== "object") {
      errors.push("bad-entry");
      return null;
    }
    if (secretFieldIn(raw)) {
      errors.push("secret-field");
      return null;
    }
    var round = num(raw.round);
    if (round === null || round < 1 || round > 999) {
      errors.push("bad-round");
      return null;
    }
    var file = clean(raw.file, MAX_NAME);
    if (!file || !/^[a-z0-9-]+\.js$/.test(file)) {
      errors.push("bad-file");
      return null;
    }
    var globalName = clean(raw.global, MAX_ID);
    var factory = clean(raw.factory, MAX_ID);
    if (!globalName || !/^[A-Za-z]\w*$/.test(globalName) ||
        !factory || !/^create[A-Z]\w*$/.test(factory)) {
      errors.push("bad-global-or-factory:" + file);
      return null;
    }
    if (!parseVersion(raw.version)) {
      errors.push("bad-version:" + file);
      return null;
    }
    return { round: Math.round(round), file: file,
      global: globalName, factory: factory,
      category: inList(CATEGORIES, raw.category) ?
        raw.category : "system",
      version: raw.version.trim(),
      secretRefusal: !!raw.secretRefusal,
      snapshot: !!raw.snapshot,
      subscribe: !!raw.subscribe };
  }
  // Heuristic source scan, stated as such: comments
  // are stripped line-wise, so a backtick or arrow in
  // prose does not fail a model, and a string literal
  // containing one is a known blind spot.
  function scanSource(source) {
    var problems = [];
    if (typeof source !== "string")
      return ["missing-source"];
    var code = source.split("\n").filter(
      function (line) {
        return line.replace(/^\s+/, "")
          .indexOf("//") !== 0;
      }).join("\n");
    if (code.indexOf("=" + ">") >= 0)
      problems.push("arrow");
    if (/^\s*(let|const|class)\s/m.test(code))
      problems.push("let-const-class");
    if (/Date\.now\s*\(/.test(code))
      problems.push("Date.now");
    if (/Math\.random\s*\(/.test(code))
      problems.push("Math.random");
    if (!/module\.exports/.test(code))
      problems.push("no-module-exports");
    if (!/globalThis\./.test(code))
      problems.push("no-global");
    return problems;
  }
  // auditEntries: audits the entries.
  function auditEntries(entries, observations) {
    observations = observations || {};
    var checks = [];
    // check: checks.
    function check(id, ok, detail) {
      checks.push({ id: id, ok: !!ok,
        detail: detail || null });
    }
    var files = {};
    var globals = {};
    var dupFiles = [], dupGlobals = [];
    entries.forEach(function (e) {
      if (files[e.file]) dupFiles.push(e.file);
      files[e.file] = true;
      if (globals[e.global]) dupGlobals.push(e.global);
      globals[e.global] = true;
    });
    check("catalog-files-unique", !dupFiles.length,
      dupFiles);
    check("catalog-globals-unique", !dupGlobals.length,
      dupGlobals);
    var rounds = {};
    entries.forEach(function (e) {
      rounds[e.round] = true;
    });
    NON_MODEL_ROUNDS.forEach(function (r) {
      rounds[r.round] = true;
    });
    var maxRound = Math.max.apply(null,
      Object.keys(rounds).map(Number));
    var missingRounds = [];
    for (var r = 1; r <= maxRound; r++)
      if (!rounds[r]) missingRounds.push(r);
    check("rounds-contiguous", !missingRounds.length,
      missingRounds);
    // Version rule: R1 = 0.41.0, one minor per round,
    // until the packed-encoding ceiling at 0.99.0;
    // R60 shares 0.99.0 pending the 1.0 decision.
    var versionErrors = entries.filter(
      function (e) {
        var expected = e.round <= 59 ?
          "0." + (40 + e.round) + ".0" : "0.99.0";
        return e.version !== expected;
      }).map(function (e) { return e.file; });
    check("round-version-rule", !versionErrors.length,
      versionErrors);
    if (Array.isArray(observations.files)) {
      var observed = {};
      observations.files.forEach(function (f) {
        observed[f] = true;
      });
      var missing = entries.filter(function (e) {
        return !observed[e.file];
      }).map(function (e) { return e.file; });
      var extra = observations.files.filter(
        function (f) { return !files[f]; });
      check("files-match-catalog",
        !missing.length && !extra.length,
        { missing: missing, extra: extra });
    }
    if (observations.sources &&
        typeof observations.sources === "object") {
      var scanProblems = {};
      var flagProblems = [];
      entries.forEach(function (e) {
        var src = observations.sources[e.file];
        var problems = scanSource(src);
        if (problems.length)
          scanProblems[e.file] = problems;
        if (typeof src === "string") {
          var hasSecret = /SECRET_FIELDS|secret/i
            .test(src);
          var hasSnapshot = /snapshot/.test(src);
          var hasSubscribe = /subscribe/.test(src);
          if (hasSecret !== e.secretRefusal ||
              hasSnapshot !== e.snapshot ||
              hasSubscribe !== e.subscribe)
            flagProblems.push(e.file);
          if (src.indexOf("globalThis." + e.global) < 0)
            flagProblems.push(e.file + ":global");
        }
      });
      check("sources-es5-deterministic",
        !Object.keys(scanProblems).length,
        scanProblems);
      check("catalog-flags-match-sources",
        !flagProblems.length, flagProblems);
    }
    if (Array.isArray(observations.docsRounds)) {
      var documented = {};
      observations.docsRounds.forEach(function (d) {
        documented[d] = true;
      });
      var undocumented = [];
      for (var d = 1; d <= maxRound; d++)
        if (!documented[d]) undocumented.push(d);
      check("docs-cover-rounds", !undocumented.length,
        undocumented);
    }
    if (observations.version !== undefined) {
      var parsed = parseVersion(observations.version);
      check("version-parses", !!parsed,
        observations.version);
      if (parsed)
        check("packed-version-unambiguous",
          parsed.minor <= 99, {
            version: observations.version,
            packed: packedVersion(
              observations.version) });
    }
    var failed = checks.filter(function (c) {
      return !c.ok;
    });
    return { ok: !failed.length, checks: checks,
      failed: failed.map(function (c) { return c.id; }),
      entries: entries.length, maxRound: maxRound,
      categories: CATEGORIES.map(function (cat) {
        return { category: cat,
          count: entries.filter(function (e) {
            return e.category === cat;
          }).length };
      }) };
  }
  // readiness: returns the readiness.
  function readiness(entries, observations) {
    observations = observations || {};
    var audit = auditEntries(entries, observations);
    var items = [];
    // item: returns the item.
    function item(id, status, detail) {
      items.push({ id: id, status: status,
        detail: detail || null });
    }
    item("catalog-consistent",
      audit.ok ? "pass" : "blocked", audit.failed);
    item("shell-tests",
      num(observations.shellTestsPassed) !== null &&
      observations.shellTestsPassed ===
        observations.shellTestsTotal &&
      observations.shellTestsTotal > 0 ?
        "pass" : "blocked",
      { passed: observations.shellTestsPassed || null,
        total: observations.shellTestsTotal || null });
    item("core-tests",
      num(observations.coreTestsPassed) !== null &&
      observations.coreTestsPassed ===
        observations.coreTestsTotal &&
      observations.coreTestsTotal > 0 ?
        "pass" : "blocked",
      { passed: observations.coreTestsPassed || null,
        total: observations.coreTestsTotal || null });
    item("docs-complete",
      observations.docsComplete ? "pass" : "blocked",
      "README/CHANGELOG/llms.txt/SPEC/docs sweep");
    item("version-sweep",
      observations.versionSweepClean ? "pass" :
        "blocked",
      "no stale version strings outside history");
    // The two a model round cannot grant itself.
    item("host-wiring",
      observations.hostWired ? "pass" : "owed",
      "models driven by a real host, intents " +
      "executed, not just emitted");
    item("on-box-proof",
      observations.onBoxProof ? "pass" : "owed",
      "seen working on the reference machine's box (HD 4600), " +
      "the maintainer's verdict");
    item("api-stability-commitment",
      observations.apiFrozen ? "pass" : "owed",
      "1.0 means the public API is frozen for 1.x; " +
      "that promise is the maintainer's to make");
    var blockers = items.filter(function (i) {
      return i.status !== "pass";
    });
    return { readyFor1_0: !blockers.length,
      verdict: blockers.length ?
        "not-ready" : "ready",
      items: items,
      blockers: blockers.map(function (i) {
        return i.id;
      }),
      audit: audit,
      nextVersionNote: "packed encoding " +
        "(major*10000+minor*100+patch) cannot " +
        "represent 0.100.0; after 0.99.0 the next " +
        "minor is 1.0.0 or the encoding changes " +
        "(itself a breaking change)" };
  }

  // createRegistry: creates the registry model with validated state and
  // intents.
  function createRegistry(opts) {
    opts = opts || {};
    var entries = CATALOG.map(clone);
    var custom = [];
    var history = [];
    var listeners = [];
    var seq = 0;
    // emit: notifies subscribers of a state change.
    function emit(type, detail) {
      var ev = { type: type, detail: detail || null };
      listeners.slice(0).forEach(function (fn) {
        try { fn(ev); } catch (e) { /* listener */ }
      });
    }
    // record: records an entry or event.
    function record(action, subject, atMs) {
      history.push({ id: "hist-" + (++seq),
        action: action, subject: subject || null,
        atMs: Math.round(num(atMs) || 0) });
      if (history.length > MAX_HISTORY)
        history = history.slice(-MAX_HISTORY);
    }
    var model = {
      // entries: returns the entries.
      entries: function () { return clone(entries); },
      // byRound: returns the by round.
      byRound: function (round) {
        return clone(entries.filter(function (e) {
          return e.round === round;
        }));
      },
      // byFile: returns the by file.
      byFile: function (file) {
        var found = entries.filter(function (e) {
          return e.file === file;
        })[0];
        return found ? clone(found) : null;
      },
      // byCategory: returns the by category.
      byCategory: function (category) {
        return clone(entries.filter(function (e) {
          return e.category === category;
        }));
      },
      // search: searches entries by query text.
      search: function (text) {
        var t = String(text || "").toLowerCase();
        if (!t) return clone(entries);
        return clone(entries.filter(function (e) {
          var hay = (e.file + " " + e.global + " " +
            e.factory + " " + e.category + " r" +
            e.round).toLowerCase();
          return hay.indexOf(t) >= 0;
        }));
      },
      // register: registers.
      register: function (raw, nowMs) {
        var errors = [];
        var entry = validateEntry(raw, errors);
        if (!entry || errors.length)
          return { ok: false,
            error: errors[0] || "bad-entry",
            errors: errors };
        if (entries.length >= MAX_ENTRIES)
          return { ok: false, error: "too-many" };
        var dupe = entries.filter(function (e) {
          return e.file === entry.file ||
            e.global === entry.global;
        })[0];
        if (dupe)
          return { ok: false, error: "duplicate-entry",
            existing: dupe.file };
        entries.push(entry);
        custom.push(clone(entry));
        record("registered", entry.file, nowMs);
        emit("registry-entry", clone(entry));
        return { ok: true, entry: clone(entry) };
      },
      // audit: audits.
      audit: function (observations) {
        return auditEntries(entries, observations);
      },
      // readiness: returns the readiness.
      readiness: function (observations) {
        return readiness(entries, observations);
      },
      // history: returns the change history.
      history: function () { return clone(history); },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, custom: clone(custom),
          history: clone(history), seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            secretFieldIn(snap))
          return { ok: false,
            errors: ["bad-snapshot"] };
        var errors = [];
        var nextCustom = [];
        var seen = {};
        CATALOG.forEach(function (e) {
          seen[e.file] = true;
          seen[e.global] = true;
        });
        (Array.isArray(snap.custom) ?
          snap.custom.slice(0, MAX_ENTRIES) : [])
          .forEach(function (raw) {
            var entry = validateEntry(raw, errors);
            if (!entry) return;
            if (seen[entry.file] ||
                seen[entry.global]) {
              errors.push("duplicate-entry:" +
                entry.file);
              return;
            }
            seen[entry.file] = true;
            seen[entry.global] = true;
            nextCustom.push(entry);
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
              id: clean(raw.id, MAX_ID) || "hist-r" + i,
              action: clean(raw.action, MAX_NAME),
              subject: clean(raw.subject, MAX_NAME),
              atMs: Math.round(num(raw.atMs) || 0) });
          });
        if (errors.length)
          return { ok: false, errors: errors };
        custom = nextCustom;
        entries = CATALOG.map(clone).concat(
          clone(custom));
        history = nextHistory;
        seq = Math.max(seq,
          Math.round(num(snap.seq) || 0));
        record("restore", null, nowMs);
        emit("registry-restore", null);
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

  return { createRegistry: createRegistry,
    CATALOG: CATALOG.map(clone),
    NON_MODEL_ROUNDS: clone(NON_MODEL_ROUNDS),
    CATEGORIES: CATEGORIES.slice(0),
    // auditCatalog: audits the catalog.
    auditCatalog: function (observations) {
      return auditEntries(CATALOG, observations);
    },
    // readiness: returns the readiness.
    readiness: function (observations) {
      return readiness(CATALOG, observations);
    },
    scanSource: scanSource,
    parseVersion: parseVersion,
    packedVersion: packedVersion };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ModelRegistryModel;
if (typeof globalThis !== "undefined")
  globalThis.ModelRegistryModel =
    ModelRegistryModel;
