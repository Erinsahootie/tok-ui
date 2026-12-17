// tok-ui component runtime prelude (multi-component shell v1).
// The host (runtime.tok) evals this before any component's .js.
// It captures the __tokHost bridge in a closure and deletes the
// global, so component code only sees `services`, `ui` and `shell`
// -- it cannot reach the host directly, and it never sees the
// capability token (the host holds it and frames every request).
//
// Per-component contexts: the host wraps each component's source as
//   (function (services, ui, shell) { SRC })(ctx.services, ctx.ui, ctx.shell)
// where ctx = globalThis.__rtCtx(name), created on first use. Each
// ctx has its own handlers, texts, template and event handlers;
// closures capture their own ctx, so components cannot see or
// clobber each other. globalThis.services/ui/shell are the "main"
// ctx's, for single-component compat (bare `services` etc. still
// work, and mean main).
//
// Host ops used (see host_shim.c):
//   2000 services.call queue: b=method, c=params JSON -> wire id
//   2001 render: b = name + "\n" + .tui source (latest per name)
//   2002 shell action: b = ctxName + "\t" + action, c = target name
// Host -> JS entry points: __rtConfig, __rtReply, __rtDispatch,
// __rtShellState, __rtTick, __rtAdvance (test seam).
(function () {
  var host = __tokHost;
  var pending = {};    // wire id -> {res, rej} (global: ids are unique)
  var config = {};     // host-supplied, e.g. {root, clockBaseMs, image}
  var ctxs = {};       // name -> internal ctx
  var ctxOrder = [];   // ctx names in creation order (broadcast order)
  var shellState = null; // last __rtShellState, or null

  // ---- virtual clock + timers ----
  // Effective now = lastTick + advanceOffset. The host calls
  // __rtTick(elapsedMs) with monotonic ms since host start;
  // __rtAdvance(deltaMs) is a test seam that shifts a virtual
  // offset and fires due timers. setTimeout(0) does NOT fire
  // synchronously: it fires on the next tick/advance.
  var lastTick = 0;
  var advanceOffset = 0;
  var timers = {};       // id -> {id, fn, due, interval, args}
  var nextTimerId = 1;
  var firing = false;
  var TIMER_FIRE_LIMIT = 10000; // per tick/advance; rest wait for next

  function effectiveNow() { return lastTick + advanceOffset; }
  // tok-js Error objects stringify as [object Error]; prefer message.
  function errText(e) {
    return (e && e.message) ? e.message : String(e);
  }

  function schedule(fn, delay, isInterval, args) {
    if (typeof fn !== "function") {
      console.error("timer: callback is not a function");
      return 0;
    }
    delay = Number(delay);
    if (isNaN(delay) || delay < 0) delay = 0;
    if (isInterval && delay < 1) delay = 1;
    var id = nextTimerId++;
    timers[id] = {
      id: id, fn: fn, due: effectiveNow() + delay,
      interval: isInterval ? delay : 0, args: args
    };
    return id;
  }

  // Fire every due timer in due order (ties: registration order).
  // Intervals reschedule to now+interval before the callback runs
  // (no burst catch-up after a long tick gap; clearInterval inside
  // the callback still cancels). Callback errors are caught and
  // logged, never propagated. Returns how many timers fired.
  function fireDue() {
    if (firing) return 0; // re-entrant tick/advance: outer loop sees it
    firing = true;
    var fired = 0;
    try {
      while (fired < TIMER_FIRE_LIMIT) {
        var now = effectiveNow();
        var best = null;
        for (var id in timers) {
          var t = timers[id];
          if (t.due <= now &&
              (!best || t.due < best.due ||
               (t.due === best.due && t.id < best.id))) best = t;
        }
        if (!best) break;
        if (best.interval > 0) best.due = now + best.interval;
        else delete timers[best.id];
        fired++;
        try { best.fn.apply(null, best.args); }
        catch (e) { console.error("timer " + best.id + ": " + errText(e)); }
      }
      if (fired >= TIMER_FIRE_LIMIT)
        console.error("timer: fire limit hit, deferring rest to next tick");
    } finally {
      firing = false;
    }
    return fired;
  }

  globalThis.setTimeout = function (fn, delay) {
    return schedule(fn, delay, false,
                    Array.prototype.slice.call(arguments, 2));
  };
  globalThis.setInterval = function (fn, delay) {
    return schedule(fn, delay, true,
                    Array.prototype.slice.call(arguments, 2));
  };
  // clearTimeout/clearInterval are interchangeable (one registry).
  globalThis.clearTimeout = function (id) { delete timers[id]; };
  globalThis.clearInterval = function (id) { delete timers[id]; };

  // ---- shared helpers ----
  // process.output / files.read payloads are base64; tok-js has
  // no atob yet, so the prelude provides the decode.
  function decodeText(b64) {
    var tab = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out = "", acc = 0, bits = 0;
    for (var i = 0; i < b64.length; i++) {
      var ch = b64[i];
      if (ch === "=") break;
      var v = tab.indexOf(ch);
      if (v < 0) continue;
      acc = (acc << 6) | v; bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode((acc >> bits) & 255);
      }
    }
    return out;
  }

  // Inverse of decodeText: string -> base64 of its UTF-8
  // bytes (process.input payloads: keystrokes, Ctrl-C...).
  function encodeText(str) {
    var tab = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var bytes = [];
    str = String(str);
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 128) bytes.push(c);
      else if (c < 2048) {
        bytes.push(192 | (c >> 6), 128 | (c & 63));
      } else {
        bytes.push(224 | (c >> 12), 128 | ((c >> 6) & 63),
                   128 | (c & 63));
      }
    }
    var out = "";
    for (var j = 0; j < bytes.length; j += 3) {
      var b0 = bytes[j], b1 = bytes[j + 1], b2 = bytes[j + 2];
      out += tab[b0 >> 2] + tab[((b0 & 3) << 4) | (b1 >> 4)] +
        (b1 === undefined ? "=" :
          tab[((b1 & 15) << 2) | (b2 >> 6)]) +
        (b2 === undefined ? "=" : tab[b2 & 63]);
    }
    return out;
  }

  // Escape a string for a .tui "..." literal (newlines -> space).
  function esc(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
                    .replace(/[\r\n]+/g, " ");
  }
  // Like esc, but newlines survive as the .tui "\n" escape, which
  // the parser decodes back to a newline in the string value.
  // (A literal newline character is NOT allowed inside a .tui
  // string -- tokui.tok read_string fails "unterminated string" --
  // so the two-character escape is the only spelling that works;
  // a label can then split its text into per-line rows.)
  function escLines(s) {
    return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
                    .replace(/\r\n|\r|\n/g, "\\n");
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // ms since midnight: host-supplied clock base (e.g. local time
  // at host start) plus virtual elapsed, wrapped to 24h.
  function shellNow() {
    var base = Number(config.clockBaseMs) || 0;
    var ms = (base + effectiveNow()) % 86400000;
    if (ms < 0) ms += 86400000;
    return Math.floor(ms);
  }
  function shellTime() {
    var s = Math.floor(shellNow() / 1000);
    return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor(s / 60) % 60);
  }
  function shellClock() {
    var s = Math.floor(shellNow() / 1000);
    return pad2(Math.floor(s / 3600)) + ":" +
           pad2(Math.floor(s / 60) % 60) + ":" + pad2(s % 60);
  }
  function shellStateOrDefault() {
    return shellState || { open: [], focused: "", components: [] };
  }

  // ---- per-component context ----
  function makeCtx(name) {
    var ctx = {
      name: name,
      handlers: {},      // "id:event" -> [fn]
      eventHandlers: {}, // services event name -> [fn]
      texts: {},         // ui.setText overrides, read via ui.text
      template: null,    // fn() -> .tui source
      inputHandlers: [], // ui.onInput fns: fn(text)
      keyHandlers: [],   // ui.onKey fns: fn(key)
      stateHandlers: []  // shell.onState fns: fn(state)
    };

    function rerender() {
      if (!ctx.template) return;
      var src;
      try {
        src = String(ctx.template());
      } catch (e) {
        // Keep the last frame: queue nothing for a bad template.
        console.error("render " + name + ": " + errText(e));
        return;
      }
      host(2001, 0, name + "\n" + src, "");
    }

    var services = {
      // services.call("files.list", {path: ui.root()}) -> Promise
      // Resolves with the result object; rejects with
      // Error("<code>: <message>") -- e.g. "denied: ..." when the
      // connection's token lacks the grant. Denial is data, not a
      // crash: catch it and show it.
      call: function (method, params) {
        return new Promise(function (res, rej) {
          var id = host(2000, 0, String(method),
                        JSON.stringify(params || {}));
          if (id < 0) { rej(new Error("internal: host queue full")); return; }
          pending[id] = { res: res, rej: rej };
        });
      },
      // services.on("process.output", function (data) {...})
      // data: {handle, stream, data_base64}; process.exit: {handle, code}
      // Daemon events broadcast to every ctx's handlers.
      on: function (event, fn) {
        (ctx.eventHandlers[event] = ctx.eventHandlers[event] || []).push(fn);
      },
      decodeText: decodeText,
      encodeText: encodeText
    };

    var ui = {
      name: name,
      // ui.on("run-btn", "click", function (event) {...})
      // event is the dispatch payload object ({} if none).
      on: function (id, event, fn) {
        var k = id + ":" + event;
        (ctx.handlers[k] = ctx.handlers[k] || []).push(fn);
      },
      // ui.onInput(function (text) {...}) -- "input" dispatches
      onInput: function (fn) { ctx.inputHandlers.push(fn); },
      // ui.onKey(function (key) {...}) -- "key" dispatches
      onKey: function (fn) { ctx.keyHandlers.push(fn); },
      // Register the render function and render now. State change ->
      // mutate state -> ui.update() (or ui.setText) -> new draw list.
      template: function (fn) { ctx.template = fn; rerender(); },
      update: function () { rerender(); },
      // Render a .tui source string directly (no template).
      render: function (tui) {
        return host(2001, 0, name + "\n" + String(tui), "");
      },
      // ui.setText("status", "done") + read it back in the template
      // with ui.text("status", "loading"). Triggers a re-render.
      setText: function (id, text) { ctx.texts[id] = String(text); rerender(); },
      text: function (id, fallback) {
        return Object.prototype.hasOwnProperty.call(ctx.texts, id)
          ? ctx.texts[id] : (fallback || "");
      },
      // ui.action("run-btn", {label:"Run", kind:"button"}) --
      // declare a dispatchable action for the agent state
      // protocol (AGENTIC A1). kind: button|input|toggle|
      // list-item|link|menu|secret. A secret action's value is
      // never published. Undeclared scene ids still appear as
      // derived actions; declared beats derived.
      action: function (id, opts) {
        opts = opts || {};
        var clean = function (v) {
          return String(v == null ? "" : v)
            .replace(/[\t\n\r]/g, " ");
        };
        return host(2004, 0, name + "\t" + clean(id) + "\t" +
          clean(opts.label || id) + "\t" +
          clean(opts.kind || "button") + "\t" +
          (opts.kind === "secret" || opts.secret ? "1" : "0"), "");
      },
      esc: esc,
      escLines: escLines,
      // Host-supplied config (never the token). ui.root() is the
      // granted files root the host was started with, if any.
      config: function () { return config; },
      root: function () { return config.root || "/"; },
      // All granted roots (repeated --root); root() is first.
      roots: function () {
        return (config.roots && config.roots.length)
          ? config.roots.slice(0) : [config.root || "/"];
      }
    };

    function shellAction(action, target) {
      return host(2002, 0, name + "\t" + action,
                  target == null ? "" : String(target));
    }
    var shell = {
      name: name,
      // Ask the shell to open/focus/close a component by name.
      // Queued to the host; returns host result (<0 = queue full).
      open: function (target) { return shellAction("open", target); },
      focus: function (target) { return shellAction("focus", target); },
      close: function (target) { return shellAction("close", target); },
      // Window management (host-owned geometry): minimize hides
      // the window (taskbar indicator stays), restore un-minimizes
      // and focuses, maximize fills the work area above the
      // taskbar. shell.open/focus also restore a minimized window.
      minimize: function (target) {
        return shellAction("minimize", target);
      },
      restore: function (target) {
        return shellAction("restore", target);
      },
      maximize: function (target) {
        return shellAction("maximize", target);
      },
      // shell.onState(function (state) {...}) -- called on every
      // __rtShellState push. State shape:
      // {open:[names], focused:name, cursor, ghost,
      //  components:[{name, title, open, focused, z, minimized,
      //  maximized, snapped:""|"left"|"right", x, y, w, h}]}
      onState: function (fn) { ctx.stateHandlers.push(fn); },
      state: shellStateOrDefault,
      // Who is driving the desktop right now: "" (human) or an
      // agent principal name. Display only -- policy never
      // lives in components (AGENTIC 5.1).
      driver: function () {
        var st = shellStateOrDefault();
        return (st.agent && st.agent.driving) ? st.agent.principal : "";
      },
      now: shellNow,     // ms since midnight (wrapped 24h)
      time: shellTime,   // "HH:MM"
      clock: shellClock  // "HH:MM:SS"
    };

    ctx.pub = { name: name, services: services, ui: ui, shell: shell };
    return ctx;
  }

  function getCtx(name) {
    name = (name == null || name === "") ? "main" : String(name);
    if (!ctxs[name]) {
      ctxs[name] = makeCtx(name);
      ctxOrder.push(name);
    }
    return ctxs[name];
  }

  // Host entry point: per-component context, created on first use.
  // Returns the same {name, services, ui, shell} object every time.
  globalThis.__rtCtx = function (name) { return getCtx(name).pub; };

  // ---- host entry points (called by runtime.tok via jsEval) ----
  globalThis.__rtConfig = function (obj) {
    if (typeof obj === "string") {
      try { obj = JSON.parse(obj); } catch (e) { obj = {}; }
    }
    config = obj || {};
  };

  globalThis.__rtReply = function (line) {
    var m;
    try { m = JSON.parse(line); } catch (e) { return; }
    if (m.type === "event") {
      // Broadcast to every ctx that registered for this event.
      for (var c = 0; c < ctxOrder.length; c++) {
        var ctx = ctxs[ctxOrder[c]];
        var hs = ctx.eventHandlers[m.event] || [];
        for (var i = 0; i < hs.length; i++) {
          try { hs[i](m.data); }
          catch (e) {
            console.error("event handler " + ctx.name + ": " + errText(e));
          }
        }
      }
      return;
    }
    if (m.id != null && pending[m.id]) {
      var p = pending[m.id];
      delete pending[m.id];
      if (m.ok) p.res(m.result);
      else p.rej(new Error((m.error && m.error.code) + ": " +
                           (m.error && m.error.message)));
    }
  };

  // __rtShellState(jsonString): store shell state and notify every
  // ctx's shell.onState handlers. Returns handlers notified.
  globalThis.__rtShellState = function (json) {
    var state = json;
    if (typeof json === "string") {
      try { state = JSON.parse(json); }
      catch (e) { console.error("shell state: " + errText(e)); return 0; }
    }
    if (!state || typeof state !== "object") {
      console.error("shell state: not an object");
      return 0;
    }
    if (!Array.isArray(state.open)) state.open = [];
    if (typeof state.focused !== "string")
      state.focused = state.focused == null ? "" : String(state.focused);
    if (!Array.isArray(state.components)) state.components = [];
    shellState = state;
    var count = 0;
    for (var c = 0; c < ctxOrder.length; c++) {
      var ctx = ctxs[ctxOrder[c]];
      for (var i = 0; i < ctx.stateHandlers.length; i++) {
        count++;
        try { ctx.stateHandlers[i](state); }
        catch (e) {
          console.error("shell state handler " + ctx.name + ": " + errText(e));
        }
      }
    }
    return count;
  };

  function parsePayload(p) {
    if (p == null || p === "") return {};
    if (typeof p !== "string") return p;
    try {
      var v = JSON.parse(p);
      return v == null ? {} : v;
    } catch (e) {
      console.error("dispatch payload: " + errText(e));
      return {};
    }
  }

  function dispatchTo(ctx, id, event, payload) {
    var count = 0;
    var hs = ctx.handlers[id + ":" + event] || [];
    for (var i = 0; i < hs.length; i++) {
      count++;
      try { hs[i](payload); }
      catch (e) {
        console.error("handler " + ctx.name + " " + id + ":" + event +
                      ": " + errText(e));
      }
    }
    if (event === "input") {
      var text = (payload && payload.text != null) ? payload.text : "";
      for (var j = 0; j < ctx.inputHandlers.length; j++) {
        count++;
        try { ctx.inputHandlers[j](text); }
        catch (e) { console.error("input handler " + ctx.name + ": " + errText(e)); }
      }
    } else if (event === "key") {
      var key = (payload && payload.key != null) ? payload.key : "";
      for (var k = 0; k < ctx.keyHandlers.length; k++) {
        count++;
        try { ctx.keyHandlers[k](key); }
        catch (e) { console.error("key handler " + ctx.name + ": " + errText(e)); }
      }
    }
    return count;
  }

  // __rtDispatch(comp, id, event, payloadJsonString)
  // Legacy 2-arg __rtDispatch(id, event) dispatches to "main".
  // A 3-arg call whose first arg is not a known ctx and whose
  // second arg is "click" is also legacy (id, "click", payload).
  // 4-arg calls are always the new form; an unknown component
  // there logs and returns 0 (no ctx is created by dispatching).
  // Returns the number of handlers invoked (errors included).
  globalThis.__rtDispatch = function () {
    var a = arguments;
    if (a.length <= 2)
      return dispatchTo(getCtx("main"), a[0], a[1], {});
    if (a.length === 3 && !ctxs[String(a[0])] && a[1] === "click")
      return dispatchTo(getCtx("main"), a[0], a[1], parsePayload(a[2]));
    var ctx = ctxs[String(a[0])];
    if (!ctx) {
      console.error("dispatch: unknown component " + a[0]);
      return 0;
    }
    return dispatchTo(ctx, a[1], a[2], parsePayload(a[3]));
  };

  // __rtTick(elapsedMs): host monotonic clock. Backwards ticks are
  // ignored (monotonic). Fires due timers; returns count fired.
  globalThis.__rtTick = function (elapsedMs) {
    var ms = Number(elapsedMs);
    if (!isNaN(ms) && ms > lastTick) lastTick = ms;
    return fireDue();
  };
  // __rtAdvance(deltaMs): test seam -- shift the virtual offset
  // and fire due timers. Returns count fired.
  globalThis.__rtAdvance = function (deltaMs) {
    var d = Number(deltaMs);
    if (!isNaN(d)) advanceOffset += d;
    return fireDue();
  };

  var main = getCtx("main");
  globalThis.services = main.pub.services;
  globalThis.ui = main.pub.ui;
  globalThis.shell = main.pub.shell;
  delete globalThis.__tokHost;
})();
