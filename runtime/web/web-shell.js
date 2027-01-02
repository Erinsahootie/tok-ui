// rustos web-component shell -- browser door v1 (Stage 4 seam).
//
// Pure wiring, no DOM: runs in the browser (index.html) and in
// node (web-shell.test.mjs). The desktop state machines are the
// existing shell models -- DockModel (R1), WmModel (R2),
// AppsModel (R3) -- handed in by the caller, never copied here.
//
// Services seam (the hardware door):
//   adapter = { kind: "mock"|"websocket", label, status(),
//     system:  { info() },
//     files:   { list(path) },
//     process: { run(argv, opts), input(handle, text),
//                resize(handle, cols, rows) },
//     seat:    { info() },
//     on(event, fn), call(method, params), close() }
// Every method returns a Promise; denial/failure rejects with
// Error("<code>: <message>") exactly like prelude.js
// services.call, so components show it instead of crashing.
//
// Two transports implement it:
// - createMockServices(): in-page fake, labelled MOCK in every
//   result it invents. It is NOT rust-services and says so.
// - createWebSocketServices(): NDJSON over one WebSocket,
//   speaking the rust-services shapes runtime.tok/prelude.js
//   already use on the Unix socket:
//     -> {"v":1,"type":"hello","token":"..."}        (first)
//     <- {"ok":true,"capabilities":[...], ...}        (or ok:false)
//     -> {"v":1,"id":N,"type":"request","method":"files.list",
//         "params":{...}}
//     <- {"id":N,"ok":true,"result":{...}}
//     <- {"id":N,"ok":false,"error":{"code":..,"message":..}}
//     <- {"type":"event","event":"process.output",
//         "data":{"handle":H,"stream":"stdout",
//                 "data_base64":"..."}}
//   One NDJSON line per message is what we send; inbound
//   messages may batch several lines and are split. The token
//   is supplied by the user at connect time, held only in this
//   closure until hello is sent, then dropped. It is never
//   baked in and never written to localStorage/sessionStorage.
//   There is no rust-services WebSocket door yet (rustos/Dr
//   side): connecting with no server fails visibly, by design.
var WebShell = (function () {
  "use strict";

  var DOCK_W = 64, TASKBAR_H = 56;

  // Window catalog. Launcher lists everything except itself,
  // mirroring AppsModel.DEFAULT_APPS + the launcher window.
  var APPS = [
    { name: "launcher", title: "Apps", icon: "home",
      desc: "Open an app", keywords: "launcher search apps",
      rect: { x: 88, y: 36, w: 420, h: 460 } },
    { name: "files", title: "Files", icon: "folder",
      desc: "Browse files", keywords: "folder documents",
      rect: { x: 150, y: 70, w: 560, h: 420 } },
    { name: "terminal", title: "Terminal", icon: "term",
      desc: "Shell", keywords: "console shell prompt",
      rect: { x: 210, y: 110, w: 640, h: 440 } },
    { name: "settings", title: "Settings", icon: "gear",
      desc: "Shell preferences", keywords: "settings prefs",
      rect: { x: 270, y: 60, w: 500, h: 460 } },
    { name: "sysinfo", title: "System", icon: "gear",
      desc: "Host and seat", keywords: "system cpu hostname seat",
      rect: { x: 330, y: 90, w: 480, h: 400 } }
  ];
  // appByName: returns the application entry for a name.
  function appByName(name) {
    for (var i = 0; i < APPS.length; i++)
      if (APPS[i].name === name) return APPS[i];
    return null;
  }

  // Per-app dock sets (R1 paradigm): focusing an app swaps the
  // whole left column to that app's published icons.
  var DOCK_SETS = {
    launcher: [
      { id: "search", title: "Search", desc: "Focus search",
        icon: "search" },
      { id: "open-files", title: "Files", icon: "folder" },
      { id: "open-terminal", title: "Terminal", icon: "term" }
    ],
    files: [
      { id: "up", title: "Up", desc: "Parent folder",
        icon: "arrow" },
      { id: "home", title: "Home", desc: "Granted root",
        icon: "home" },
      { id: "refresh", title: "Refresh", desc: "Re-list",
        icon: "star" },
      { id: "hidden", title: "Hidden", desc: "Toggle dotfiles",
        icon: "search" }
    ],
    terminal: [
      { id: "clear", title: "Clear", desc: "Clear scrollback",
        icon: "trash" },
      { id: "help", title: "Help", desc: "Run help",
        icon: "star" },
      { id: "open-files", title: "Files", icon: "folder" }
    ],
    settings: [
      { id: "reset", title: "Reset", desc: "Back to saved",
        icon: "arrow" },
      { id: "open-sysinfo", title: "System", icon: "gear" }
    ],
    sysinfo: [
      { id: "refresh", title: "Refresh", desc: "Re-read info",
        icon: "star" },
      { id: "open-settings", title: "Settings", icon: "gear" }
    ]
  };

  // b64encode: base64-encodes text.
  function b64encode(text) {
    var s = String(text == null ? "" : text);
    if (typeof Buffer !== "undefined")
      return Buffer.from(s, "utf8").toString("base64");
    return btoa(unescape(encodeURIComponent(s)));
  }
  // b64decode: base64-decodes text.
  function b64decode(b64) {
    var s = String(b64 == null ? "" : b64);
    if (typeof Buffer !== "undefined")
      return Buffer.from(s, "base64").toString("utf8");
    return decodeURIComponent(escape(atob(s)));
  }
  // err: builds an error result.
  function err(code, message) {
    return new Error(code + ": " + message);
  }

  // Wrap a raw call/on transport in the namespaced adapter.
  function adapt(transport) {
    // call: calls a host or service method.
    function call(method, params) {
      return transport.call(method, params || {});
    }
    return {
      kind: transport.kind,
      label: transport.label,
      // status: returns the status.
      status: function () { return transport.status(); },
      call: call,
      // on: returns the on.
      on: function (event, fn) { return transport.on(event, fn); },
      // close: closes.
      close: function () { transport.close(); },
      hello: transport.hello || null,
      system: { info: function () {
        return call("system.info", {}); } },
      files: { list: function (path) {
        return call("files.list", { path: path }); } },
      process: {
        // run: runs.
        run: function (argv, opts) {
          var p = { argv: argv };
          if (opts && opts.pty) {
            p.pty = true;
            p.cols = opts.cols; p.rows = opts.rows;
          }
          return call("process.run", p);
        },
        // input: returns the input.
        input: function (handle, text) {
          return call("process.input", { handle: handle,
            data_base64: b64encode(text) });
        },
        // resize: resizes.
        resize: function (handle, cols, rows) {
          return call("process.resize", { handle: handle,
            cols: cols, rows: rows });
        }
      },
      seat: { info: function () {
        return call("seat.info", {}); } }
    };
  }

  // ---------------- mock transport (labelled) ----------------
  var MOCK_TREE = {
    "/mock-home": [
      { name: "Documents", kind: "dir", size: null, mtime: 1 },
      { name: "Pictures", kind: "dir", size: null, mtime: 2 },
      { name: "hello.txt", kind: "file", size: 42, mtime: 3 },
      { name: ".hidden-note", kind: "file", size: 7, mtime: 4 }
    ],
    "/mock-home/Documents": [
      { name: "rustos-notes.txt", kind: "file", size: 1234,
        mtime: 5 },
      { name: "bright-and-cool.txt", kind: "file", size: 99,
        mtime: 6 }
    ],
    "/mock-home/Pictures": [
      { name: "wallpaper.png", kind: "file", size: 204800,
        mtime: 7 }
    ]
  };

  // createMockServices: creates mock services for the web shell demo.
  function createMockServices(opts) {
    opts = opts || {};
    var schedule = opts.schedule || function (fn) {
      setTimeout(fn, 0);
    };
    var handlers = {};   // event -> [fn]
    var nextHandle = 1;
    var state = "mock";
    // emit: notifies subscribers of a state change.
    function emit(event, data) {
      var hs = handlers[event] || [];
      for (var i = 0; i < hs.length; i++) {
        try { hs[i](data); } catch (e) { /* listener bug */ }
      }
    }
    // mockRun: runs the mock.
    function mockRun(argv) {
      var handle = nextHandle++;
      var cmd = argv[0] || "";
      var out = "", code = 0;
      if (cmd === "echo") out = argv.slice(1).join(" ") + "\n";
      else if (cmd === "help")
        out = "MOCK terminal. Commands: echo, help, uname, " +
          "whoami, pwd. Nothing here runs on a real machine.\n";
      else if (cmd === "uname")
        out = "rustos (MOCK -- browser door, no kernel)\n";
      else if (cmd === "whoami") out = "mock-user\n";
      else if (cmd === "pwd") out = "/mock-home\n";
      else {
        out = "mock: " + cmd + ": not a mock command " +
          "(try help)\n";
        code = 127;
      }
      schedule(function () {
        emit("process.output", { handle: handle,
          stream: code ? "stderr" : "stdout",
          data_base64: b64encode(out) });
        emit("process.exit", { handle: handle, code: code });
      });
      return { handle: handle, mock: true };
    }
    var transport = {
      kind: "mock",
      label: "MOCK services (in-page, no machine attached)",
      // status: returns the status.
      status: function () { return state; },
      // on: returns the on.
      on: function (event, fn) {
        (handlers[event] = handlers[event] || []).push(fn);
        return function () {
          var hs = handlers[event] || [];
          var at = hs.indexOf(fn);
          if (at >= 0) hs.splice(at, 1);
        };
      },
      // close: closes.
      close: function () { state = "closed"; },
      // call: calls a host or service method.
      call: function (method, params) {
        params = params || {};
        if (state === "closed")
          return Promise.reject(err("closed",
            "mock services are closed"));
        if (method === "system.info")
          return Promise.resolve({ mock: true,
            hostname: "mock-rustos", kernel: "none (MOCK)",
            cpu_count: 0,
            note: "MOCK: invented in this page" });
        if (method === "seat.info")
          return Promise.resolve({ mock: true,
            seat: "browser tab (MOCK)", displays: 1,
            note: "MOCK: no real seat" });
        if (method === "files.list") {
          var entries = MOCK_TREE[params.path];
          if (!entries)
            return Promise.reject(err("not_found",
              "MOCK: no such folder: " + params.path));
          return Promise.resolve({ mock: true,
            entries: entries.slice(0) });
        }
        if (method === "process.run") {
          if (!Array.isArray(params.argv) || !params.argv.length)
            return Promise.reject(err("invalid",
              "process.run needs argv"));
          return Promise.resolve(mockRun(params.argv));
        }
        if (method === "process.input" ||
            method === "process.resize")
          return Promise.resolve({ mock: true, ok: true });
        return Promise.reject(err("unknown_method",
          "MOCK does not implement " + method));
      }
    };
    var adapter = adapt(transport);
    adapter.root = "/mock-home";
    return adapter;
  }

  // ------------- WebSocket NDJSON transport (stub) -------------
  // Real protocol shapes, no server exists yet: connect()
  // rejects visibly when nothing answers, hello is refused, or
  // the socket drops. opts.WebSocketImpl injects a fake in tests.
  function createWebSocketServices(opts) {
    opts = opts || {};
    var url = String(opts.url || "");
    var token = opts.token == null ? "" : String(opts.token);
    var Impl = opts.WebSocketImpl ||
      (typeof WebSocket !== "undefined" ? WebSocket : null);
    var timeoutMs = opts.timeoutMs || 5000;
    var ws = null, state = "idle"; // idle|connecting|hello|ready|closed|failed
    var failure = "";
    var nextId = 1, pending = {}, handlers = {};
    var helloInfo = null, buffer = "";

    // failAll: records a failure for the all.
    function failAll(e) {
      for (var id in pending) {
        if (Object.prototype.hasOwnProperty.call(pending, id))
          pending[id].rej(e);
      }
      pending = {};
    }
    // emit: notifies subscribers of a state change.
    function emit(event, data) {
      var hs = handlers[event] || [];
      for (var i = 0; i < hs.length; i++) {
        try { hs[i](data); } catch (e) { /* listener bug */ }
      }
    }
    // handleLine: handles the line.
    // UI: web shell element events.
    function handleLine(line, helloSettle) {
      var m;
      try { m = JSON.parse(line); } catch (e) { return; }
      if (state === "hello" && helloSettle) {
        if (m && m.ok) {
          helloInfo = m;
          state = "ready";
          helloSettle.res(m);
        } else {
          // code: returns the code.
          var code = (m && m.error && m.error.code) || "denied";
          var msg = (m && m.error && m.error.message) ||
            "hello refused";
          state = "failed"; failure = code + ": " + msg;
          helloSettle.rej(err(code, msg));
        }
        return;
      }
      if (m && m.type === "event") { emit(m.event, m.data); return; }
      if (m && m.id != null && pending[m.id]) {
        var p = pending[m.id];
        delete pending[m.id];
        if (m.ok) p.res(m.result);
        else p.rej(err((m.error && m.error.code) || "error",
          (m.error && m.error.message) || "request failed"));
      }
    }

    var transport = {
      kind: "websocket",
      label: "rust-services via WebSocket (remote door)",
      // status: returns the status.
      status: function () {
        return failure ? state + ": " + failure : state;
      },
      // on: returns the on.
      on: function (event, fn) {
        (handlers[event] = handlers[event] || []).push(fn);
        return function () {
          var hs = handlers[event] || [];
          var at = hs.indexOf(fn);
          if (at >= 0) hs.splice(at, 1);
        };
      },
      // close: closes.
      close: function () {
        state = "closed";
        failAll(err("closed", "connection closed"));
        if (ws) { try { ws.close(); } catch (e) {} ws = null; }
      },
      // call: calls a host or service method.
      call: function (method, params) {
        if (state !== "ready" || !ws)
          return Promise.reject(err("not_connected",
            "WebSocket door is " + transport.status() +
            " -- no rust-services server answered"));
        var id = nextId++;
        return new Promise(function (res, rej) {
          pending[id] = { res: res, rej: rej };
          try {
            ws.send(JSON.stringify({ v: 1, id: id,
              type: "request", method: method,
              params: params || {} }) + "\n");
          } catch (e) {
            delete pending[id];
            rej(err("send_failed", String(e && e.message || e)));
          }
        });
      }
    };

    // connect: connects.
    function connect() {
      if (!Impl)
        return Promise.reject(err("unavailable",
          "no WebSocket in this environment"));
      if (!/^wss?:\/\//.test(url))
        return Promise.reject(err("invalid",
          "URL must start ws:// or wss://"));
      if (!token)
        return Promise.reject(err("invalid",
          "enter the capability token first (never stored)"));
      state = "connecting"; failure = "";
      return new Promise(function (res, rej) {
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          state = "failed";
          failure = "timed out after " + timeoutMs +
            "ms -- is a rust-services WebSocket door running?";
          try { if (ws) ws.close(); } catch (e) {}
          rej(err("timeout", failure));
        }, timeoutMs);
        var helloSettle = {
          // res: returns the res.
          res: function (m) {
            if (settled) return;
            settled = true; clearTimeout(timer); res(m);
          },
          // rej: returns the rej.
          rej: function (e) {
            if (settled) return;
            settled = true; clearTimeout(timer); rej(e);
          }
        };
        try { ws = new Impl(url); }
        catch (e) {
          clearTimeout(timer);
          state = "failed"; failure = String(e && e.message || e);
          rej(err("connect_failed", failure));
          return;
        }
        // onopen: returns the onopen.
        ws.onopen = function () {
          state = "hello";
          var hello = JSON.stringify({ v: 1, type: "hello",
            token: token }) + "\n";
          token = ""; // dropped as soon as hello is framed
          try { ws.send(hello); }
          catch (e) {
            helloSettle.rej(err("send_failed",
              String(e && e.message || e)));
          }
        };
        // onmessage: returns the onmessage.
        ws.onmessage = function (ev) {
          buffer += String(ev && ev.data != null ? ev.data : "");
          var at;
          while ((at = buffer.indexOf("\n")) >= 0) {
            var line = buffer.slice(0, at);
            buffer = buffer.slice(at + 1);
            if (line.replace(/\s/g, ""))
              handleLine(line, helloSettle);
          }
          // A peer that sends one JSON object with no trailing
          // newline still gets heard.
          var rest = buffer.replace(/^\s+|\s+$/g, "");
          if (rest && rest.charAt(0) === "{" &&
              rest.charAt(rest.length - 1) === "}") {
            buffer = "";
            handleLine(rest, helloSettle);
          }
        };
        // onerror: returns the onerror.
        ws.onerror = function () {
          if (state === "ready") return; // onclose reports it
          state = "failed";
          failure = "socket error -- nothing answered at " + url;
          helloSettle.rej(err("connect_failed", failure));
        };
        // onclose: returns the onclose.
        ws.onclose = function () {
          var wasReady = state === "ready";
          if (state !== "closed") state = "failed";
          if (!failure)
            failure = wasReady
              ? "server closed the connection"
              : "connection closed before hello -- no " +
                "rust-services WebSocket door at " + url;
          failAll(err("closed", failure));
          helloSettle.rej(err("closed", failure));
        };
      });
    }

    var adapter = adapt(transport);
    adapter.connect = connect;
    // helloInfo: returns the hello info.
    adapter.helloInfo = function () { return helloInfo; };
    adapter.root = "/";
    return adapter;
  }

  // ------------------- desktop wiring -------------------
  function createWebShell(opts) {
    opts = opts || {};
    var DockModel = opts.DockModel, WmModel = opts.WmModel,
        AppsModel = opts.AppsModel;
    if (!DockModel || !WmModel || !AppsModel)
      throw new Error("createWebShell needs DockModel, " +
        "WmModel, AppsModel (runtime/shell/*-model.js)");
    var services = opts.services || createMockServices();
    var width = opts.width || 1280, height = opts.height || 800;

    var wm = WmModel.createWM({ workArea: {
      x: DOCK_W, y: 0, w: Math.max(320, width - DOCK_W),
      h: Math.max(240, height - TASKBAR_H) } });
    var dock = DockModel.createDock({});
    var launcher = AppsModel.createLauncher(
      APPS.filter(function (a) { return a.name !== "launcher"; }));
    var terminal = AppsModel.createTerminal({});
    var files = AppsModel.createFiles({
      root: services.root || "/" });
    var settings = AppsModel.createSettings();

    var listeners = [];
    var notice = "";          // visible status line, never silent
    var systemInfo = null, systemError = "";
    var seatInfo = null, seatError = "";
    var filesError = "", filesBusy = false;
    var termHandle = null, termPending = [], termStatus =
      services.kind === "mock"
        ? "MOCK terminal -- type help"
        : "command-at-a-time via process.run";
    var settingsSavedNote = "in-page only, not persisted";

    for (var i = 0; i < APPS.length; i++)
      dock.publish(APPS[i].name, DOCK_SETS[APPS[i].name] || []);

    // emit: notifies subscribers of a state change.
    function emit() {
      for (var j = 0; j < listeners.length; j++) {
        try { listeners[j](shell.state()); }
        catch (e) { /* listener bug */ }
      }
    }
    // syncDock: returns the sync dock.
    function syncDock() {
      dock.setActive(wm.focusedId() || null);
    }
    // say: returns the say.
    function say(text) { notice = text; emit(); }

    // openApp: opens the app.
    function openApp(name) {
      var app = appByName(name);
      if (!app) { say("unknown app: " + name); return null; }
      var existing = wm.get(name);
      var win = existing && existing.open
        ? (wm.focus(name), wm.get(name))
        : wm.open(name, existing ? null : app.rect, app.title);
      syncDock();
      if (name === "files") refreshFiles();
      if (name === "sysinfo") refreshSystem();
      emit();
      return win;
    }

    // refreshFiles: refreshes the files.
    function refreshFiles() {
      filesBusy = true; filesError = ""; emit();
      return services.files.list(files.path()).then(function (r) {
        filesBusy = false;
        files.setEntries((r && r.entries) || []);
        emit();
        return r;
      }).catch(function (e) {
        filesBusy = false;
        filesError = e.message;
        files.setEntries([]);
        emit();
        return null;
      });
    }
    // refreshSystem: refreshes the system.
    function refreshSystem() {
      return Promise.all([
        services.system.info().then(function (r) {
          systemInfo = r; systemError = "";
        }).catch(function (e) {
          systemInfo = null; systemError = e.message;
        }),
        services.seat.info().then(function (r) {
          seatInfo = r; seatError = "";
        }).catch(function (e) {
          seatInfo = null; seatError = e.message;
        })
      ]).then(function () { emit(); });
    }

    // Terminal output routing, incl. events that beat the
    // process.run reply (same pending buffer terminal.js uses).
    function onTermOutput(data) {
      if (!data) return;
      if (termHandle === null) { termPending.push(data); return; }
      if (data.handle !== termHandle) return;
      terminal.feed(b64decode(data.data_base64));
      emit();
    }
    // onTermExit: returns the on term exit.
    // UI: web shell element events.
    function onTermExit(data) {
      if (!data || data.handle !== termHandle) return;
      termStatus = "exit " + data.code +
        (services.kind === "mock" ? " (MOCK)" : "");
      termHandle = null;
      emit();
    }
    services.on("process.output", onTermOutput);
    services.on("process.exit", onTermExit);

    // runTerminal: runs the terminal.
    function runTerminal(command) {
      if (command != null) terminal.setInput(command);
      var intent = terminal.submit();
      if (!intent) return Promise.resolve(null);
      terminal.pushLine("$ " + intent.command);
      termStatus = "running " + intent.argv[0] +
        (services.kind === "mock" ? " (MOCK)" : "");
      termPending = [];
      emit();
      return services.process.run(intent.argv).then(function (r) {
        termHandle = r && r.handle != null ? r.handle : null;
        var queued = termPending; termPending = [];
        for (var j = 0; j < queued.length; j++)
          onTermOutput(queued[j]);
        emit();
        return r;
      }).catch(function (e) {
        termStatus = e.message;
        terminal.pushLine(e.message);
        emit();
        return null;
      });
    }

    // dockAction: returns the dock action.
    function dockAction(app, id) {
      if (id.indexOf("open-") === 0)
        return openApp(id.slice(5));
      if (app === "launcher" && id === "search") {
        say("launcher search focused");
        return { type: "focus-search" };
      }
      if (app === "files") {
        if (id === "up") { if (files.up()) refreshFiles(); }
        else if (id === "home") {
          files.goTo(files.root()); refreshFiles();
        } else if (id === "refresh") refreshFiles();
        else if (id === "hidden")
          files.setShowHidden(!files.snapshot().showHidden);
        emit(); return { type: "files", id: id };
      }
      if (app === "terminal") {
        if (id === "clear") { terminal.clear(); emit(); }
        else if (id === "help") runTerminal("help");
        return { type: "terminal", id: id };
      }
      if (app === "settings" && id === "reset") {
        settings.reset(); say("settings reset to saved values");
      }
      if (app === "sysinfo" && id === "refresh")
        refreshSystem();
      emit();
      return { type: "dock", app: app, id: id };
    }

    var shell = {
      services: services,
      models: { wm: wm, dock: dock, launcher: launcher,
        terminal: terminal, files: files, settings: settings },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) {
        listeners.push(fn);
        return function () {
          var at = listeners.indexOf(fn);
          if (at >= 0) listeners.splice(at, 1);
        };
      },
      // setViewport: sets the viewport.
      setViewport: function (w, h) {
        width = w; height = h;
        wm.setWorkArea({ x: DOCK_W, y: 0,
          w: Math.max(320, w - DOCK_W),
          h: Math.max(240, h - TASKBAR_H) });
        emit();
      },
      openApp: openApp,
      // taskbarToggle: toggles the taskbar.
      taskbarToggle: function (name) {
        var win = wm.get(name);
        if (!win || !win.open) return openApp(name);
        wm.taskbarToggle(name);
        syncDock(); emit();
        return wm.get(name);
      },
      // control: returns the control.
      control: function (name, action) {
        if (action === "minimize") wm.minimize(name);
        else if (action === "maximize") wm.toggleMaximize(name);
        else if (action === "restore") {
          var win = wm.get(name);
          if (win && win.minimized) wm.restore(name);
          else wm.toggleMaximize(name);
        } else if (action === "close") wm.close(name);
        else if (action === "focus") wm.focus(name);
        syncDock(); emit();
        return wm.get(name);
      },
      // pointerDown: returns the pointer down.
      pointerDown: function (x, y) {
        var r = wm.pointerDown(x, y);
        syncDock(); emit(); return r;
      },
      // pointerMove: moves the pointer.
      pointerMove: function (x, y) {
        var r = wm.pointerMove(x, y);
        if (r) emit();
        return r;
      },
      // pointerUp: returns the pointer up.
      pointerUp: function (x, y) {
        var r = wm.pointerUp(x, y);
        syncDock(); emit(); return r;
      },
      // dblClick: handles a click on the dbl.
      dblClick: function (x, y) {
        var r = wm.dblClick(x, y);
        syncDock(); emit(); return r;
      },
      // dockClick: handles a click on the dock.
      dockClick: function (id) {
        var intent = dock.click(id);
        if (!intent) { say("dock: " + id + " did nothing"); return null; }
        if (intent.source === "fallback") openApp(intent.id);
        else dockAction(intent.app, intent.id);
        emit();
        return intent;
      },
      // launcherSearch: searches the launcher.
      launcherSearch: function (q) {
        launcher.setQuery(q); emit();
        return launcher.matches();
      },
      // launcherLaunch: returns the launcher launch.
      launcherLaunch: function (name) {
        var intent = launcher.launch(name);
        if (!intent) { say("launcher: no match"); return null; }
        openApp(intent.name);
        return intent;
      },
      terminalRun: runTerminal,
      // filesOpen: opens the files.
      filesOpen: function (name) {
        var intent = files.open(name);
        if (!intent) return null;
        if (intent.type === "navigate") refreshFiles();
        else say("open-file intent: " + intent.path +
          " (no opener in browser door v1)");
        emit();
        return intent;
      },
      // filesUp: returns the files up.
      filesUp: function () {
        var intent = files.up();
        if (intent) refreshFiles();
        emit(); return intent;
      },
      // filesGoTo: returns the files go to.
      filesGoTo: function (path) {
        var intent = files.goTo(path);
        refreshFiles(); emit(); return intent;
      },
      filesRefresh: refreshFiles,
      // settingsSet: sets the settings.
      settingsSet: function (id, value) {
        var r = settings.set(id, value);
        if (!r.ok) say(r.error);
        emit(); return r;
      },
      // settingsToggle: toggles the settings.
      settingsToggle: function (id) {
        var r = settings.toggle(id);
        if (!r.ok) say(r.error);
        emit(); return r;
      },
      // settingsCycle: returns the settings cycle.
      settingsCycle: function (id) {
        var r = settings.cycle(id);
        if (!r.ok) say(r.error);
        emit(); return r;
      },
      // settingsSave: saves the settings.
      settingsSave: function () {
        settings.markSaved();
        settingsSavedNote = "saved in-page only (" +
          services.label + ") -- not persisted";
        say(settingsSavedNote);
        return settings.snapshot();
      },
      refreshSystem: refreshSystem,
      // setServices: sets the services.
      setServices: function (next) {
        // Swap transport (mock -> websocket after hello, or
        // back). Models keep their state; listings re-read.
        services.close();
        services = next;
        shell.services = next;
        termHandle = null; termPending = [];
        termStatus = next.kind === "mock"
          ? "MOCK terminal -- type help"
          : "connected: " + next.label;
        next.on("process.output", onTermOutput);
        next.on("process.exit", onTermExit);
        if (next.root && next.root !== files.root()) {
          files = AppsModel.createFiles({ root: next.root });
          shell.models.files = files;
        }
        say("services: " + next.label +
          " [" + next.status() + "]");
        refreshFiles(); refreshSystem(); emit();
      },
      // state: returns the current state.
      state: function () {
        return {
          services: { kind: services.kind,
            label: services.label, status: services.status() },
          notice: notice,
          dock: dock.view(),
          windows: wm.windows(),
          focused: wm.focusedId(),
          preview: wm.dragPreview(),
          launcher: { query: launcher.query(),
            matches: launcher.matches() },
          terminal: { lines: terminal.visible(200),
            input: terminal.input(), status: termStatus },
          files: { path: files.path(), root: files.root(),
            breadcrumbs: files.breadcrumbs(),
            entries: files.list(), error: filesError,
            busy: filesBusy,
            showHidden: files.snapshot().showHidden },
          settings: { defs: settings.defs(),
            dirty: settings.dirty(), note: settingsSavedNote },
          system: { info: systemInfo, error: systemError,
            seat: seatInfo, seatError: seatError },
          apps: APPS
        };
      }
    };

    terminal.pushLine(services.kind === "mock"
      ? "rustos browser door -- MOCK terminal (type help)"
      : "rustos browser door terminal");
    openApp("launcher");
    refreshSystem();
    return shell;
  }

  return { APPS: APPS, DOCK_SETS: DOCK_SETS,
    DOCK_W: DOCK_W, TASKBAR_H: TASKBAR_H,
    createMockServices: createMockServices,
    createWebSocketServices: createWebSocketServices,
    createWebShell: createWebShell,
    b64encode: b64encode, b64decode: b64decode };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = WebShell;
if (typeof globalThis !== "undefined")
  globalThis.WebShell = WebShell;
