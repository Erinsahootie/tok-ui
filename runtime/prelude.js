// tok-ui component runtime prelude (runtime v1).
// The host (runtime.tok) evals this before the component's .js.
// It captures the __tokHost bridge in a closure and deletes the
// global, so component code only sees `services` and `ui` -- it
// cannot reach the host directly, and it never sees the
// capability token (the host holds it and frames every request).
(function () {
  var host = __tokHost;
  var pending = {};       // wire id -> {res, rej}
  var handlers = {};      // "id:event" -> [fn]
  var eventHandlers = {}; // services event name -> [fn]
  var texts = {};         // ui.setText overrides, read via ui.text
  var template = null;    // fn() -> .tui source
  var config = {};        // host-supplied, e.g. {root: "/path"}

  function rerender() {
    if (template) host(2001, 0, String(template()), "");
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
    on: function (event, fn) {
      (eventHandlers[event] = eventHandlers[event] || []).push(fn);
    },
    // process.output / files.read payloads are base64; tok-js has
    // no atob yet, so the prelude provides the decode.
    decodeText: function (b64) {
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
  };

  var ui = {
    // ui.on("run-btn", "click", function () {...})
    on: function (id, event, fn) {
      var k = id + ":" + event;
      (handlers[k] = handlers[k] || []).push(fn);
    },
    // Register the render function and render now. State change ->
    // mutate state -> ui.update() (or ui.setText) -> new draw list.
    template: function (fn) { template = fn; rerender(); },
    update: function () { rerender(); },
    // Render a .tui source string directly (no template).
    render: function (tui) { host(2001, 0, String(tui), ""); },
    // ui.setText("status", "done") + read it back in the template
    // with ui.text("status", "loading"). Triggers a re-render.
    setText: function (id, text) { texts[id] = String(text); rerender(); },
    text: function (id, fallback) {
      return Object.prototype.hasOwnProperty.call(texts, id)
        ? texts[id] : (fallback || "");
    },
    // Escape a string for a .tui "..." literal.
    esc: function (s) {
      return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')
                      .replace(/[\r\n]+/g, " ");
    },
    // Host-supplied config (never the token). ui.root() is the
    // granted files root the host was started with, if any.
    config: function () { return config; },
    root: function () { return config.root || "/"; }
  };

  // Host entry points (called by runtime.tok via jsEval).
  globalThis.__rtConfig = function (obj) { config = obj || {}; };
  globalThis.__rtReply = function (line) {
    var m;
    try { m = JSON.parse(line); } catch (e) { return; }
    if (m.type === "event") {
      var hs = eventHandlers[m.event] || [];
      for (var i = 0; i < hs.length; i++) {
        try { hs[i](m.data); }
        catch (e) { console.error("event handler: " + e); }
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
  globalThis.__rtDispatch = function (id, event) {
    var hs = handlers[id + ":" + event] || [];
    for (var i = 0; i < hs.length; i++) {
      try { hs[i](); }
      catch (e) { console.error("handler " + id + ":" + event + ": " + e); }
    }
    return hs.length;
  };

  globalThis.services = services;
  globalThis.ui = ui;
  delete globalThis.__tokHost;
})();
