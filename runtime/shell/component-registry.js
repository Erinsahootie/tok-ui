// Component registry model (rustos web-component shell v1):
// pure JS, no host, no DOM.
//
// Why: shell components are hardcoded today -- taskbar.js,
// launcher.js and dock.js each carry their own fixed app
// list, and no component declares what it may do. the maintainer's
// direction (2026-12-23) is a desktop built from web
// components hooked into hardware services, in an agentic
// OS: agent identities with capability scopes, visible
// denial, inspectable structured state/actions, tasks as
// objects. This model is the registry half of that: a
// component registers a manifest declaring its entry files
// and the capabilities it needs; launcher/taskbar/dock read
// the registry instead of a hardcoded list; an inspector
// (human or agent with shell:read) can see exactly what
// every component declared before anything runs.
//
// The registry NEVER grants. It records declarations and
// builds intents ({type:"launch", id, grants:[declared]});
// the host / approval flow (rust-services grants, the A2
// approval card) decides what is actually granted, and a
// denial stays visible in the component, as today. A
// declared capability is a request with a name, not a key.
//
// Style follows the other shell models (dock-model.js,
// apps-model.js): ES5 (var/function, no classes/arrows/
// template literals) so it runs unchanged in node (tests:
// component-registry.test.mjs) and tok-js; deterministic
// (no clock reads -- registration order is the only order);
// validation never throws, bad input is rejected or
// normalised with a reason in result.errors; caps explicit.
//
// Manifest shape (input):
//   { id, title, desc?, keywords?, icon?, version?,
//     entry: { tui?, js? },            // at least one
//     capabilities: [grant, ...],      // declared, see below
//     dock?: { icons: [dock icon] },   // dock-model shape
//     singleton?: bool,
//     defaultSize?: { w, h } }
// Unknown top-level fields are dropped (normalised copy),
// never carried through -- inspectable state stays exactly
// the documented shape.
//
// Capability vocabulary (rust-services grants; aligned to
// runtime/README.md agent door + settings.js):
//   system:read            system.info
//   files:read:<root>      files.list/read under <root>
//   files:write:<root>     file writes under <root>
//   process:list           enumerate processes
//   process:run            process.run/input/resize/kill
//   seat:read              seat.info
//   shell:read             shell state snapshot/subscribe
//   shell:act[:<comp>]     drive a component's actions
//   shell:window           open/focus/close/move windows
//   agent:approve          identity/grant/audit admin (human)
// <root> is an absolute path ("/home/erin") or "." meaning
// "the granted root the host supplies" (files.js lists
// ui.root(); the host substitutes the real root at grant
// time -- "." itself grants nothing). Unknown grants are
// rejected honestly: a manifest declaring one does not
// register, so a typo can never silently widen or narrow
// what a component asked for. Wildcards are rejected too.
var ComponentRegistry = (function () {
  var CAPS = {
    maxComponents: 128,   // registered manifests
    maxCapabilities: 16,  // declared grants per component
    maxDockIcons: 24,     // dock-model cap, kept in sync
    maxId: 64,
    maxTitle: 64,
    maxDesc: 120,
    maxKeywords: 120,
    maxVersion: 32,
    maxEntryPath: 160,
    maxGrant: 160,
    maxRoot: 128,
    maxSearchResults: 64,
    // mins are chrome-aware: taskbar is 960x56, dock
    // column ~88 wide -- these are not WM window mins.
    minW: 48, maxW: 7680,
    minH: 24, maxH: 4320
  };
  // tok-ui fixed icon set (dock-model.js); unknown = .tui
  // compile error, so unknown names normalise to "star".
  var ICONS = ["folder", "file", "term", "clock", "wifi",
    "gear", "search", "home", "star", "plus", "x", "check",
    "trash", "music", "image", "user", "bell", "power",
    "arrow",
    "documents", "downloads", "internet", "login",
    "logout", "bluetooth", "refresh", "back",
    "forward", "up", "down", "unknown",
    "tok", "stop", "pdf", "epub", "markdown",
    "play", "pause", "prev", "next", "rewind", "fastforward", "volume", "mute", "fullscreen", "repeat", "shuffle", "record",
    "exe", "bin", "deb", "rpm", "appimage",
    "flatpak", "snap", "msi", "dmg", "pkg",
    "apk", "jar", "iso", "archive", "disk",
    "torrent", "audio", "video", "image-file", "text",
    "word", "spreadsheet", "presentation", "csv", "json",
    "xml", "code", "script", "html", "css",
    "database", "font", "key", "certificate", "app",
    "library", "config", "log", "mic", "camera", "lock", "unlock", "eye", "battery", "signal", "sync", "upload", "warning", "headphones", "minimize", "maximize", "restore", "close", "launcher", "task-view", "widgets", "split-left", "split-right", "snap-layout", "pin", "ethernet", "airplane", "vpn", "saver", "sleep", "restart", "shutdown", "brightness", "moon", "quick-settings", "desktop", "pictures", "videos", "trash-full", "drive", "ssd", "usb", "optical", "network", "cloud", "new-folder", "cut", "copy", "paste", "rename", "share", "properties", "chevron", "remove", "edit", "save", "undo", "redo", "filter", "sort", "radio", "kebab", "meatball", "hamburger", "expand", "collapse", "shield", "info", "error", "success", "help", "loading", "monitor", "editor", "calculator", "calendar", "alarm", "screenshot", "browser"];;
  var ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
  var VERSION_RE =
    /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9][A-Za-z0-9.-]*)?$/;
  var ROOT_RE = /^[A-Za-z0-9._~\/-]+$/;

  // Exact grants (no qualifier allowed) + plain-words
  // summary for approval cards / inspectors. "sharp" marks
  // grants that amount to running code or administering
  // other principals; the host flags those on the card.
  var EXACT_GRANTS = {
    "system:read": { summary: "read system information" },
    "process:list": { summary: "list processes" },
    "process:run": { summary: "RUN COMMANDS", sharp: true },
    "seat:read": { summary: "read seat information" },
    "shell:read": { summary: "see shell state" },
    "shell:window": { summary: "open and move windows" },
    "agent:approve": {
      summary: "administer agents and grants (human)",
      sharp: true }
  };

  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s.length > max ? s.slice(0, max) : s;
  }
  // validId: reports whether an id is well-formed.
  function validId(id) {
    return typeof id === "string" && id.length > 0 &&
      id.length <= CAPS.maxId && ID_RE.test(id);
  }
  // isIcon: reports whether a value is a valid icon name.
  function isIcon(name) {
    for (var i = 0; i < ICONS.length; i++)
      if (ICONS[i] === name) return true;
    return false;
  }
  // copy: copies.
  function copy(v) {
    return v == null ? v : JSON.parse(JSON.stringify(v));
  }

  // ---- grant parsing -------------------------------------
  // parseGrant(str) -> {ok:true, grant, scope, action,
  //   qualifier (root/comp or null), sharp, summary}
  // or {ok:false, error}. Never throws.
  function parseGrant(raw) {
    // bad: returns the bad.
    function bad(why) {
      return { ok: false,
        error: "bad grant " + JSON.stringify(String(raw)) +
          ": " + why };
    }
    if (typeof raw !== "string") return bad("not a string");
    var s = raw.replace(/^\s+|\s+$/g, "");
    if (!s) return bad("empty");
    if (s.length > CAPS.maxGrant)
      return bad("longer than " + CAPS.maxGrant + " chars");
    if (/[\u0000-\u001f\u007f\s]/.test(s))
      return bad("contains whitespace or control chars");
    if (s.indexOf("*") >= 0)
      return bad("wildcards are not grants; name the scope");
    var parts = s.split(":");
    if (parts.length < 2 || parts.length > 3)
      return bad("want scope:action[:qualifier]");
    var scope = parts[0].toLowerCase();
    var action = parts[1].toLowerCase();
    var qualifier = parts.length === 3 ? parts[2] : null;
    var key = scope + ":" + action;

    if (Object.prototype.hasOwnProperty.call(
        EXACT_GRANTS, key)) {
      if (qualifier !== null)
        return bad(key + " takes no qualifier");
      return { ok: true, grant: key, scope: scope,
        action: action, qualifier: null,
        sharp: !!EXACT_GRANTS[key].sharp,
        summary: EXACT_GRANTS[key].summary };
    }
    if (key === "files:read" || key === "files:write") {
      if (qualifier === null || qualifier === "")
        return bad(key + " needs a root, e.g. " + key +
          ":/home/erin (or " + key + ":. for the " +
          "host-granted root)");
      var root = qualifier;
      if (root !== ".") {
        if (root.charAt(0) !== "/")
          return bad("files root must be absolute or \".\"");
        if (root.length > CAPS.maxRoot)
          return bad("files root longer than " +
            CAPS.maxRoot + " chars");
        if (!ROOT_RE.test(root))
          return bad("files root has illegal characters");
        var segs = root.split("/");
        for (var i = 0; i < segs.length; i++)
          if (segs[i] === "..")
            return bad("files root must not contain ..");
        while (root.length > 1 &&
            root.charAt(root.length - 1) === "/")
          root = root.slice(0, -1);
      }
      return { ok: true, grant: key + ":" + root,
        scope: scope, action: action, qualifier: root,
        sharp: action === "write",
        summary: (action === "read" ? "read files under "
          : "WRITE files under ") +
          (root === "." ? "the granted root" : root) };
    }
    if (key === "shell:act") {
      if (qualifier === null)
        return { ok: true, grant: key, scope: scope,
          action: action, qualifier: null, sharp: true,
          summary: "drive ANY component" };
      if (!validId(qualifier))
        return bad("shell:act qualifier must be a " +
          "component id");
      return { ok: true, grant: key + ":" + qualifier,
        scope: scope, action: action,
        qualifier: qualifier,
        // Driving the terminal/settings is running commands
        // / administering grants (README confused-deputy).
        sharp: qualifier === "terminal" ||
          qualifier === "settings",
        summary: "drive " + qualifier +
          (qualifier === "terminal" ? " = RUN COMMANDS"
            : qualifier === "settings"
              ? " (revoke stays human-only)" : "") };
    }
    return bad("unknown grant; vocabulary is system:read, " +
      "files:read:<root>, files:write:<root>, " +
      "process:list, process:run, seat:read, shell:read, " +
      "shell:act[:<component>], shell:window, agent:approve");
  }

  // Does held grant `held` cover needed grant `needed`?
  // Exact match, shell:act covers shell:act:<comp>, and a
  // files root covers paths under it (segment-boundary:
  // /home does not cover /home2). "." covers only ".".
  // Deliberately NOT encoded: shell:act:<comp> also
  // authorises window ops on that component (README agent
  // door) -- that is a host decision in context, and a
  // generic covers() claiming shell:window would overstate.
  function grantCovers(held, needed) {
    var h = parseGrant(held), n = parseGrant(needed);
    if (!h.ok || !n.ok) return false;
    if (h.grant === n.grant) return true;
    if (h.grant === "shell:act" &&
        n.scope === "shell" && n.action === "act")
      return true;
    if (h.scope === "files" && n.scope === "files" &&
        h.action === n.action &&
        h.qualifier !== "." && n.qualifier !== ".") {
      var root = h.qualifier;
      return n.qualifier === root ||
        n.qualifier.indexOf(root === "/" ? "/" :
          root + "/") === 0;
    }
    return false;
  }

  // ---- manifest validation -------------------------------
  function normalizeDockIcon(raw) {
    if (!raw || typeof raw !== "object")
      return { error: "dock icon is not an object" };
    if (!validId(raw.id))
      return { error: "bad dock icon id: " +
        String(raw.id) };
    var title = cleanText(raw.title, 48);
    if (!title)
      return { error: "dock icon " + raw.id +
        " has no title" };
    var icon = { id: raw.id, title: title,
      desc: cleanText(raw.desc, CAPS.maxDesc),
      icon: "star",
      badge: cleanText(raw.badge, 8),
      disabled: !!raw.disabled, active: !!raw.active };
    var note = null;
    if (raw.icon != null && raw.icon !== "") {
      if (isIcon(raw.icon)) icon.icon = raw.icon;
      else note = "dock icon " + raw.id +
        ": unknown icon name " + String(raw.icon) +
        ", using star";
    }
    return { icon: icon, error: note };
  }

  // validEntryPath: reports whether it is valid the entry path.
  function validEntryPath(p, ext) {
    if (typeof p !== "string" || !p) return false;
    if (p.length > CAPS.maxEntryPath) return false;
    if (/[\u0000-\u001f\u007f\s\\]/.test(p)) return false;
    if (p.charAt(0) === "/") return false; // host-relative
    var segs = p.split("/");
    for (var i = 0; i < segs.length; i++)
      if (segs[i] === ".." || segs[i] === "") return false;
    return p.slice(-ext.length) === ext;
  }

  // validateManifest(raw) -> {ok, manifest|null, errors[]}
  // errors carries fatal reasons (ok:false, manifest:null)
  // and non-fatal notes (ok:true: unknown icon -> star,
  // duplicate grant dropped, size clamped...). A declared
  // capability that does not parse is FATAL: declarations
  // are never silently edited.
  function validateManifest(raw) {
    var errors = [];
    // fatal: returns the fatal.
    function fatal(why) {
      errors.push(why);
      return { ok: false, manifest: null, errors: errors };
    }
    if (!raw || typeof raw !== "object" ||
        Array.isArray(raw))
      return fatal("manifest is not an object");
    if (!validId(raw.id))
      return fatal("bad component id: " + String(raw.id));
    var title = cleanText(raw.title, CAPS.maxTitle);
    if (!title)
      return fatal("component " + raw.id + " has no title");

    var icon = "star";
    if (raw.icon != null && raw.icon !== "") {
      if (isIcon(raw.icon)) icon = raw.icon;
      else errors.push("component " + raw.id +
        ": unknown icon name " + String(raw.icon) +
        ", using star");
    }

    var version = "0.0.0";
    if (raw.version != null && raw.version !== "") {
      var v = String(raw.version);
      if (v.length > CAPS.maxVersion ||
          !VERSION_RE.test(v))
        return fatal("component " + raw.id +
          ": bad version " + JSON.stringify(v) +
          " (want x.y.z)");
      version = v;
    }

    if (!raw.entry || typeof raw.entry !== "object" ||
        Array.isArray(raw.entry))
      return fatal("component " + raw.id +
        " has no entry {tui, js}");
    var entry = { tui: null, js: null };
    if (raw.entry.tui != null) {
      if (!validEntryPath(raw.entry.tui, ".tui"))
        return fatal("component " + raw.id +
          ": bad entry.tui " +
          JSON.stringify(String(raw.entry.tui)) +
          " (host-relative .tui path, no ..)");
      entry.tui = raw.entry.tui;
    }
    if (raw.entry.js != null) {
      if (!validEntryPath(raw.entry.js, ".js"))
        return fatal("component " + raw.id +
          ": bad entry.js " +
          JSON.stringify(String(raw.entry.js)) +
          " (host-relative .js path, no ..)");
      entry.js = raw.entry.js;
    }
    if (!entry.tui && !entry.js)
      return fatal("component " + raw.id +
        " entry names neither tui nor js");

    var capsIn = raw.capabilities == null ? []
      : raw.capabilities;
    if (!Array.isArray(capsIn))
      return fatal("component " + raw.id +
        ": capabilities is not a list");
    if (capsIn.length > CAPS.maxCapabilities)
      return fatal("component " + raw.id + " declares " +
        capsIn.length + " capabilities, cap is " +
        CAPS.maxCapabilities);
    var capabilities = [], seenCap = {};
    for (var i = 0; i < capsIn.length; i++) {
      var g = parseGrant(capsIn[i]);
      if (!g.ok)
        return fatal("component " + raw.id + ": " + g.error);
      if (seenCap[g.grant]) {
        errors.push("component " + raw.id +
          ": duplicate capability " + g.grant + " dropped");
        continue;
      }
      seenCap[g.grant] = true;
      capabilities.push(g.grant);
    }

    var dock = null;
    if (raw.dock != null) {
      if (typeof raw.dock !== "object" ||
          Array.isArray(raw.dock) ||
          !Array.isArray(raw.dock.icons))
        return fatal("component " + raw.id +
          ": dock must be {icons: [...]}");
      var icons = [], seenIcon = {}, dropped = 0;
      for (var j = 0; j < raw.dock.icons.length; j++) {
        var r = normalizeDockIcon(raw.dock.icons[j]);
        if (!r.icon) { errors.push(r.error); dropped++; continue; }
        if (r.error) errors.push(r.error);
        if (seenIcon[r.icon.id]) {
          errors.push("duplicate dock icon id: " +
            r.icon.id);
          dropped++;
          continue;
        }
        if (icons.length >= CAPS.maxDockIcons) {
          dropped++;
          continue;
        }
        seenIcon[r.icon.id] = true;
        icons.push(r.icon);
      }
      if (dropped > 0 &&
          raw.dock.icons.length > CAPS.maxDockIcons)
        errors.push("component " + raw.id +
          ": dock capped at " + CAPS.maxDockIcons +
          " icons (" + dropped + " dropped)");
      dock = { icons: icons };
    }

    var defaultSize = null;
    if (raw.defaultSize != null) {
      var ds = raw.defaultSize;
      var w = Number(ds && ds.w), h = Number(ds && ds.h);
      if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0)
        errors.push("component " + raw.id +
          ": bad defaultSize, ignoring");
      else {
        var cw = Math.max(CAPS.minW,
          Math.min(CAPS.maxW, Math.round(w)));
        var ch = Math.max(CAPS.minH,
          Math.min(CAPS.maxH, Math.round(h)));
        if (cw !== Math.round(w) || ch !== Math.round(h))
          errors.push("component " + raw.id +
            ": defaultSize clamped to " + cw + "x" + ch);
        defaultSize = { w: cw, h: ch };
      }
    }

    return { ok: true, errors: errors, manifest: {
      id: raw.id, title: title,
      desc: cleanText(raw.desc, CAPS.maxDesc),
      keywords: cleanText(raw.keywords, CAPS.maxKeywords),
      icon: icon, version: version, entry: entry,
      capabilities: capabilities, dock: dock,
      singleton: !!raw.singleton,
      defaultSize: defaultSize } };
  }

  // ---- seed manifests ------------------------------------
  // The 6 shell components + files, with capabilities read
  // off their sources (evidence per component; host wiring
  // to enforce per-component grants is still owed -- today
  // components share session scope, settings.js header).
  // version 0.0.0 = unversioned today, stated honestly.
  var SEED_COMPONENTS = [
    // taskbar.js: system.info; shell.state/time/onState;
    // shell.open/focus/minimize/restore on click.
    { id: "taskbar", title: "Taskbar", icon: "home",
      desc: "Open apps, clock, system summary",
      keywords: "bar apps clock windows",
      entry: { tui: "shell/taskbar.tui",
        js: "shell/taskbar.js" },
      capabilities: ["system:read", "shell:read",
        "shell:window"],
      singleton: true, defaultSize: { w: 960, h: 56 } },
    // launcher.js: no services.call; shell.open(name).
    // Does not list itself (apps-model DEFAULT_APPS).
    { id: "launcher", title: "Apps", icon: "home",
      desc: "Open the launcher",
      keywords: "apps search open programs",
      entry: { tui: "shell/launcher.tui",
        js: "shell/launcher.js" },
      capabilities: ["shell:window"],
      singleton: true, defaultSize: { w: 260, h: 584 } },
    // terminal.js: process.run/input/resize/kill +
    // process.output/exit events; shell.onState geometry.
    // NOTE shell:act:terminal ~= process:run for agents.
    { id: "terminal", title: "Terminal", icon: "term",
      desc: "Shell", keywords: "console shell prompt pty",
      entry: { tui: "shell/terminal.tui",
        js: "shell/terminal.js" },
      capabilities: ["process:run", "shell:read"],
      singleton: false, defaultSize: { w: 668, h: 380 } },
    // settings.js: identity.list/revoke, grant.list/
    // pending/revoke, audit.list (all agent:approve-gated;
    // audit:read exists host-side but is outside this
    // vocabulary, so it is not declared here);
    // shell.state/clock.
    { id: "settings", title: "Settings - Agents",
      icon: "gear", desc: "Principals, grants, audit",
      keywords: "agents grants audit principals approve",
      entry: { tui: "shell/settings.tui",
        js: "shell/settings.js" },
      capabilities: ["agent:approve", "shell:read"],
      singleton: true },
    // sysinfo.js: system.info + seat.info; shell.clock
    // only (no shell state), so no shell:read declared.
    { id: "sysinfo",
      title: "System information and seat", icon: "gear",
      desc: "Host and seat",
      keywords: "system cpu hostname seat kernel",
      entry: { tui: "shell/sysinfo.tui",
        js: "shell/sysinfo.js" },
      capabilities: ["system:read", "seat:read"],
      singleton: true, defaultSize: { w: 668, h: 380 } },
    // dock.js: no services.call; fallback clicks
    // shell.open(id). Its dock.icons are the fallback set
    // it renders today -- no shell component publishes
    // dock icons yet (grep: publishDock only in prelude/
    // harness), so every other seed has dock:null.
    { id: "dock", title: "Dock", icon: "star",
      desc: "Active app icons",
      keywords: "dock icons column pinned",
      entry: { tui: "shell/dock.tui", js: "shell/dock.js" },
      capabilities: ["shell:window"],
      dock: { icons: [
        { id: "launcher", title: "Apps",
          desc: "Open the launcher", icon: "home" },
        { id: "files", title: "Files",
          desc: "Browse files", icon: "folder" },
        { id: "terminal", title: "Terminal",
          desc: "Shell", icon: "term" },
        { id: "settings", title: "Settings",
          desc: "Agents and grants", icon: "gear" } ] },
      singleton: true },
    // demo/files.js: system.info; files.list(ui.root())
    // -> files:read:. (host substitutes granted root);
    // process.run /bin/echo + output/exit events.
    { id: "files", title: "Files", icon: "folder",
      desc: "Browse files",
      keywords: "folder documents browse",
      entry: { tui: "demo/files.tui", js: "demo/files.js" },
      capabilities: ["system:read", "files:read:.",
        "process:run"],
      singleton: false }
  ];

  // ---- registry ------------------------------------------
  function createRegistry(opts) {
    opts = opts || {};
    var maxComponents = opts.maxComponents ||
      CAPS.maxComponents;
    var byId = {};       // id -> normalised manifest
    var order = [];      // registration order
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, id, extra) {
      var ev = { type: type, id: id || null };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); }
        catch (e) { /* listener's bug */ }
      }
    }

    var registry = {
      // register(manifest, {replace}) ->
      // {ok, errors, component|null, replaced}
      register: function (raw, regOpts) {
        var r = validateManifest(raw);
        if (!r.ok)
          return { ok: false, errors: r.errors,
            component: null, replaced: false };
        var m = r.manifest;
        var exists = !!byId[m.id];
        if (exists && !(regOpts && regOpts.replace))
          return { ok: false,
            errors: ["component already registered: " +
              m.id + " (pass {replace:true} to replace)"],
            component: copy(byId[m.id]), replaced: false };
        if (!exists && order.length >= maxComponents)
          return { ok: false,
            errors: ["registry capped at " + maxComponents +
              " components (" + m.id + " not registered)"],
            component: null, replaced: false };
        if (!exists) order.push(m.id);
        byId[m.id] = m;
        emit(exists ? "replace" : "register", m.id,
          { count: order.length });
        return { ok: true, errors: r.errors,
          component: copy(m), replaced: exists };
      },
      // Register a list; each entry independent (one bad
      // manifest never blocks the rest). Returns counts.
      registerAll: function (list, regOpts) {
        var out = { ok: 0, failed: 0, errors: [] };
        if (!Array.isArray(list)) {
          out.errors.push("manifests is not a list");
          return out;
        }
        for (var i = 0; i < list.length; i++) {
          var r = registry.register(list[i], regOpts);
          if (r.ok) out.ok++;
          else out.failed++;
          out.errors = out.errors.concat(r.errors);
        }
        return out;
      },
      // seed: returns the seed.
      seed: function () {
        return registry.registerAll(copy(SEED_COMPONENTS));
      },
      // unregister: unregisters.
      unregister: function (id) {
        if (!byId[id]) return false;
        delete byId[id];
        var at = order.indexOf(id);
        if (at >= 0) order.splice(at, 1);
        emit("unregister", id, { count: order.length });
        return true;
      },
      // clear: clears.
      clear: function () {
        byId = {};
        order = [];
        emit("clear", null, { count: 0 });
      },
      // has: reports whether it has .
      has: function (id) { return !!byId[id]; },
      // get: returns.
      get: function (id) {
        return byId[id] ? copy(byId[id]) : null;
      },
      // count: counts.
      count: function () { return order.length; },
      // ids: returns the ids.
      ids: function () { return order.slice(0); },
      // list() registration order; list({sort:"title"|"id"})
      list: function (listOpts) {
        var out = [];
        for (var i = 0; i < order.length; i++)
          out.push(copy(byId[order[i]]));
        if (listOpts && listOpts.sort === "title")
          out.sort(function (a, b) {
            return a.title < b.title ? -1 :
              a.title > b.title ? 1 :
              a.id < b.id ? -1 : 1;
          });
        else if (listOpts && listOpts.sort === "id")
          out.sort(function (a, b) {
            return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
          });
        return out;
      },
      // Ranked multi-token search (apps-model launcher
      // scoring): every token must hit title/id/desc/
      // keywords/capabilities; title-prefix > id-prefix >
      // title substring > other. Ties keep registration
      // order. Empty query = all, registration order.
      // opts: {limit, exclude:[ids]} (launcher hides self).
      search: function (query, searchOpts) {
        searchOpts = searchOpts || {};
        var limit = searchOpts.limit > 0
          ? Math.min(Math.floor(searchOpts.limit),
              CAPS.maxSearchResults)
          : CAPS.maxSearchResults;
        var exclude = {};
        if (Array.isArray(searchOpts.exclude))
          for (var e = 0; e < searchOpts.exclude.length; e++)
            exclude[searchOpts.exclude[e]] = true;
        var tokens = String(query == null ? "" : query)
          .toLowerCase().split(/\s+/)
          .filter(function (t) { return t.length > 0; });
        var scored = [];
        for (var i = 0; i < order.length; i++) {
          var m = byId[order[i]];
          if (exclude[m.id]) continue;
          var title = m.title.toLowerCase();
          var hay = title + " " + m.id.toLowerCase() +
            " " + m.desc.toLowerCase() + " " +
            m.keywords.toLowerCase() + " " +
            m.capabilities.join(" ");
          var total = 0, miss = false;
          for (var j = 0; j < tokens.length; j++) {
            var t = tokens[j];
            if (hay.indexOf(t) < 0) { miss = true; break; }
            if (title.indexOf(t) === 0) total += 4;
            else if (m.id.toLowerCase().indexOf(t) === 0)
              total += 3;
            else if (title.indexOf(t) >= 0) total += 2;
            else total += 1;
          }
          if (!miss)
            scored.push({ m: m, s: total, i: i });
        }
        scored.sort(function (a, b) {
          return b.s - a.s || a.i - b.i;
        });
        var out = [];
        for (var k = 0; k < scored.length &&
            out.length < limit; k++)
          out.push(copy(scored[k].m));
        return out;
      },
      // Components whose DECLARED capability covers the
      // queried grant (declared files:read:/home matches
      // query files:read:/home/docs; declared shell:act
      // matches shell:act:terminal). Invalid grant -> [].
      byCapability: function (grant) {
        var q = parseGrant(grant);
        if (!q.ok) return [];
        var out = [];
        for (var i = 0; i < order.length; i++) {
          var m = byId[order[i]];
          for (var j = 0; j < m.capabilities.length; j++)
            if (grantCovers(m.capabilities[j], q.grant)) {
              out.push(copy(m));
              break;
            }
        }
        return out;
      },
      // Launch intent for the host. grants = the declared
      // capabilities being REQUESTED; decision is always
      // the host/approval flow's, never the registry's.
      // Unknown id -> null, never a guess.
      launchIntent: function (id) {
        var m = byId[id];
        if (!m) return null;
        var sharp = [];
        for (var i = 0; i < m.capabilities.length; i++)
          if (parseGrant(m.capabilities[i]).sharp)
            sharp.push(m.capabilities[i]);
        var intent = { type: "launch", id: m.id,
          title: m.title, icon: m.icon,
          entry: copy(m.entry),
          singleton: m.singleton,
          defaultSize: copy(m.defaultSize),
          grants: m.capabilities.slice(0),
          sharpGrants: sharp,
          decision: "host" };
        emit("launch-intent", m.id,
          { grants: intent.grants.slice(0) });
        return intent;
      },
      // publish-dock payload (dock-model / prelude
      // shell.publishDock shape) from the manifest's dock
      // icons. Null when unknown or the component declared
      // no dock icons -- nothing is invented.
      publishDockPayload: function (id) {
        var m = byId[id];
        if (!m || !m.dock || !m.dock.icons.length)
          return null;
        return { type: "publish-dock", app: m.id,
          icons: copy(m.dock.icons) };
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
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1, count: order.length,
          components: registry.list() };
      },
      // Replace contents from a snapshot, re-validated
      // through register() rules. Bad entries dropped and
      // counted, never thrown.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap) ||
            !Array.isArray(snap.components))
          return { ok: false, reason: "bad-snapshot",
            registered: 0, dropped: 0, errors: [] };
        byId = {};
        order = [];
        var r = registry.registerAll(snap.components);
        emit("restore", null, { count: order.length });
        return { ok: true, registered: r.ok,
          dropped: r.failed, errors: r.errors,
          snapshot: registry.snapshot() };
      }
    };
    registry.publishDock = registry.publishDockPayload;
    return registry;
  }

  // createSeededRegistry: creates the seeded registry model with
  // validated state and intents.
  function createSeededRegistry(opts) {
    var registry = createRegistry(opts);
    registry.seed();
    return registry;
  }

  return { createRegistry: createRegistry,
    createSeededRegistry: createSeededRegistry,
    validateManifest: validateManifest,
    parseGrant: parseGrant, grantCovers: grantCovers,
    validId: validId, CAPS: CAPS, ICONS: ICONS,
    EXACT_GRANTS: EXACT_GRANTS,
    SEED_COMPONENTS: SEED_COMPONENTS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = ComponentRegistry;
if (typeof globalThis !== "undefined")
  globalThis.ComponentRegistry = ComponentRegistry;
