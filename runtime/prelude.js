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
//   2004 ui.action declaration (agent state protocol)
//   2005 component file read: b=path (.tui/.js only, size-capped)
//        -> file text, or null when missing/unreadable. Only
//        ui.embed reaches it; component code cannot call the
//        host directly (the global is deleted below).
// Host -> JS entry points: __rtConfig, __rtReply, __rtDispatch,
// __rtShellState, __rtDockState, __rtTick, __rtAdvance (seam).
//
// Component imports: ui.embed("counter.tui", {key:"a", ...props})
// instantiates another component file (structure .tui plus
// optional sibling .js logic, evaluated fresh per instance with
// its own ui/services/shell scope and ui.props). The returned
// instance's render() yields .tui source to splice into the
// parent template; ids inside are namespaced per instance
// ("main--a--inc") and clicks route back to that instance.
// A declarative form works in any template source:
//   embed "counter.tui" key=a label="Apples" start=2
// expanded by the prelude before the source reaches the host.
// Cycles and missing files render a visible error panel in
// place of the instance; the parent keeps running.
//
// Round 15: scoped slots. A child passes data back into
// the parent's slot content: ui.slot("row", fallback,
// {item: name, index: i}) (or ui.slot("row", {item: name}),
// ui.slot({item: name}) for the default slot); the parent
// writes {{item}} / {{index}} / {{user.name}} placeholders
// in its children/slots source or children block. Scalars
// substitute like {{prop}} (escaped inside strings, raw
// token outside); unknown names stay visible. Call
// ui.slot during the child's template render -- each call
// is one occurrence, so a list can splice the same slot
// once per row with different scope. Slot ids still stay
// the parent's. Static .tui {{slot:name}} has no scope.
//
// Round 14: declarative children-block syntax. An embed
// node may carry a block; its top-level content is the
// default slot (children) and top-level `slot name { ... }`
// blocks are named slots -- no JS string props needed:
//   embed "card.tui" key=a title="Hi" {
//     slot header { label "H" id=head }
//     button "ping" id=ping
//   }
// Slot ids stay the parent's, exactly like ui.embed
// children/slots props (the block wins over same-named
// props). Nested embeds with their own blocks work inside.
//
// Round 10: embedded focus, slots, unmount. Clicking inside
// an instance (or instance.focus()) focuses it: typed input
// / keys (empty-id dispatches) then route to that instance's
// ui.onInput/ui.onKey, Tab cycles focusable instances then
// the root. ui.onFocus/onBlur observe it. Slots: pass
// {children: ".tui source", slots: {name: source}} to
// ui.embed; the child splices them with ui.slot()/ui.slot
// ("name", fallback) or {{slot}}/{{slot:name}} in a static
// .tui -- slot ids stay the parent's. instance.unmount()
// (or ui.unmount(key)) runs ui.onUnmount hooks children-
// first, clears the instance's timers, drops it from
// broadcasts/routing/focus; re-embedding the key is fresh.
(function () {
  var host = __tokHost;
  var pending = {};    // wire id -> {res, rej} (global: ids are unique)
  var config = {};     // host-supplied, e.g. {root, clockBaseMs, image}
  var ctxs = {};       // name -> internal ctx
  var ctxOrder = [];   // ctx names in creation order (broadcast order)
  var shellState = null; // last __rtShellState, or null
  var dockState = null;  // last __rtDockState, or null
  var fileCache = {};  // component path -> text or null (no watch)
  var instanceByPrefix = {}; // id prefix -> embedded instance ctx
  var MAX_EMBED_DEPTH = 16;
  var currentCtx = null; // ctx whose code is running (timer owner)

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

  // effectiveNow: returns the effective now.
  function effectiveNow() { return lastTick + advanceOffset; }
  // tok-js Error objects stringify as [object Error]; prefer message.
  function errText(e) {
    return (e && e.message) ? e.message : String(e);
  }

  // schedule: schedules a callback on the host clock.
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
      interval: isInterval ? delay : 0, args: args,
      owner: currentCtx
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
        var prevCtx = currentCtx;
        currentCtx = best.owner;
        try { best.fn.apply(null, best.args); }
        catch (e) { console.error("timer " + best.id + ": " + errText(e)); }
        finally { currentCtx = prevCtx; }
      }
      if (fired >= TIMER_FIRE_LIMIT)
        console.error("timer: fire limit hit, deferring rest to next tick");
    } finally {
      firing = false;
    }
    return fired;
  }

  // setTimeout: sets the timeout.
  globalThis.setTimeout = function (fn, delay) {
    return schedule(fn, delay, false,
                    Array.prototype.slice.call(arguments, 2));
  };
  // setInterval: sets the interval.
  globalThis.setInterval = function (fn, delay) {
    return schedule(fn, delay, true,
                    Array.prototype.slice.call(arguments, 2));
  };
  // clearTimeout/clearInterval are interchangeable (one registry).
  globalThis.clearTimeout = function (id) { delete timers[id]; };
  // clearInterval: clears the interval.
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

  // pad2: zero-pads a number to two digits.
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  // ms since midnight: host-supplied clock base (e.g. local time
  // at host start) plus virtual elapsed, wrapped to 24h.
  function shellNow() {
    var base = Number(config.clockBaseMs) || 0;
    var ms = (base + effectiveNow()) % 86400000;
    if (ms < 0) ms += 86400000;
    return Math.floor(ms);
  }
  // shellTime: returns the shell clock time.
  function shellTime() {
    var s = Math.floor(shellNow() / 1000);
    return pad2(Math.floor(s / 3600)) + ":" + pad2(Math.floor(s / 60) % 60);
  }
  // shellClock: returns the shell clock reading.
  function shellClock() {
    var s = Math.floor(shellNow() / 1000);
    return pad2(Math.floor(s / 3600)) + ":" +
           pad2(Math.floor(s / 60) % 60) + ":" + pad2(s % 60);
  }
  // shellStateOrDefault: returns shell state or a default when absent.
  function shellStateOrDefault() {
    return shellState || { open: [], focused: "", components: [] };
  }

  // ---- component imports (ui.embed) helpers ----
  function sanitizeKey(s) {
    var out = String(s).replace(/[^A-Za-z0-9_-]/g, "-");
    return out === "" ? "x" : out;
  }
  // dirnameOf: returns the directory part of a path.
  // UI: links to foo.
  function dirnameOf(path) {
    var i = path.lastIndexOf("/");
    return i < 0 ? "" : path.slice(0, i);
  }
  // basenameOf: returns the final component of a path.
  // UI: links to foo.
  function basenameOf(path) {
    var i = path.lastIndexOf("/");
    return i < 0 ? path : path.slice(i + 1);
  }
  // Lexical canonicalisation ("." / ".." folded, no symlink
  // resolution) -- enough for relative imports and cycle
  // detection; MAX_EMBED_DEPTH backstops symlink aliases.
  function canonicalPath(path) {
    var abs = path.charAt(0) === "/";
    var parts = path.split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p === "" || p === ".") continue;
      if (p === "..") {
        if (out.length && out[out.length - 1] !== "..") out.pop();
        else if (!abs) out.push("..");
      } else out.push(p);
    }
    return (abs ? "/" : "") + out.join("/");
  }
  // resolvePath: resolves a path against a base directory.
  // UI: links to foo.
  function resolvePath(baseDir, path) {
    path = String(path);
    if (path.charAt(0) === "/") return canonicalPath(path);
    return canonicalPath((baseDir ? baseDir + "/" : "") + path);
  }
  // stripComponentExt: strips the component file extension from a name.
  // UI: links to foo.
  function stripComponentExt(path) {
    if (path.slice(-4) === ".tui" || path.slice(-3) === ".js")
      return path.slice(0, path.lastIndexOf("."));
    return path;
  }
  // Host op 2005: read a .tui/.js component file (the shim
  // enforces extension + size). null = missing/unreadable.
  function readComponentFile(path) {
    if (Object.prototype.hasOwnProperty.call(fileCache, path))
      return fileCache[path];
    var text = host(2005, 0, path, "", true);
    if (typeof text !== "string") text = null;
    fileCache[path] = text;
    return text;
  }
  // isIdentChar: reports whether the ident char condition holds.
  // UI: links to foo.
  function isIdentChar(ch) {
    return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") ||
           (ch >= "0" && ch <= "9") || ch === "_" || ch === "-";
  }
  // Rewrite id=foo / id="foo" outside strings and comments to
  // id=<prefix>foo, so instances never collide in the scene.
  // Ids already carrying this prefix (nested instances, whose
  // render() namespaced them) are left alone.
  function namespaceIds(src, prefix) {
    var out = "", i = 0, n = src.length;
    while (i < n) {
      var ch = src.charAt(i);
      if (ch === '"') { // string literal: copy verbatim
        var j = i + 1;
        while (j < n && src.charAt(j) !== '"') {
          if (src.charAt(j) === "\\") j++;
          j++;
        }
        out += src.slice(i, Math.min(j + 1, n));
        i = j + 1;
        continue;
      }
      if (ch === "/" && src.charAt(i + 1) === "/") { // comment
        var k = src.indexOf("\n", i);
        if (k < 0) k = n;
        out += src.slice(i, k);
        i = k;
        continue;
      }
      if (src.slice(i, i + 3) === "id=" &&
          (i === 0 || !isIdentChar(src.charAt(i - 1)))) {
        var v = i + 3, quoted = src.charAt(v) === '"';
        if (quoted) v++;
        var e = v;
        while (e < n && isIdentChar(src.charAt(e))) e++;
        if (e > v) {
          var id = src.slice(v, e);
          out += "id=" + (quoted ? '"' : "") +
                 (id.indexOf(prefix) === 0 ? id : prefix + id) +
                 (quoted ? '"' : "");
          i = quoted && src.charAt(e) === '"' ? e + 1 : e;
          continue;
        }
      }
      out += ch;
      i++;
    }
    return out;
  }
  // {{name}} / {{a.b.c}} lookup: exact key first, then a
  // dotted walk through plain objects (scoped-slot data).
  function lookupValue(obj, name) {
    if (!obj || typeof obj !== "object") return { ok: false };
    if (Object.prototype.hasOwnProperty.call(obj, name))
      return { ok: true, value: obj[name] };
    var parts = name.split("."), cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (!cur || typeof cur !== "object" ||
          !Object.prototype.hasOwnProperty.call(cur, parts[i]))
        return { ok: false };
      cur = cur[parts[i]];
    }
    return { ok: true, value: cur };
  }
  // {{prop}} substitution for a static .tui (no .js template):
  // inside a string the value is escaped for the literal;
  // outside, scalars go in raw (slider {{value}}), anything
  // else as a quoted string. Unknown props stay visible as
  // {{prop}} so the author sees the typo. Functions/objects
  // are not substituted (they are for .js logic via ui.props).
  function substituteProps(src, props, ctx) {
    var out = "", i = 0, n = src.length, inStr = false;
    while (i < n) {
      var ch = src.charAt(i);
      if (inStr && ch === "\\" && i + 1 < n) {
        out += src.slice(i, i + 2); i += 2; continue;
      }
      if (ch === '"') { inStr = !inStr; out += ch; i++; continue; }
      if (!inStr && ch === "/" && src.charAt(i + 1) === "/") {
        var k = src.indexOf("\n", i);
        if (k < 0) k = n;
        out += src.slice(i, k); i = k; continue;
      }
      if (ch === "{" && src.charAt(i + 1) === "{") {
        var e = src.indexOf("}}", i + 2);
        if (e > i) {
          var name = src.slice(i + 2, e).replace(/^\s+|\s+$/g, "");
          if (ctx && (name === "slot" || name === "children" ||
                      name.slice(0, 5) === "slot:")) {
            var slotName = name.slice(0, 5) === "slot:"
              ? name.slice(5) : "";
            out += slotToken(ctx, slotName);
            i = e + 2;
            continue;
          }
          var found = lookupValue(props, name);
          if (found.ok && found.value != null &&
              typeof found.value !== "function" &&
              typeof found.value !== "object") {
            var val = String(found.value);
            if (inStr) out += esc(val);
            else if (/^[A-Za-z0-9_.-]+$/.test(val)) out += val;
            else out += '"' + esc(val) + '"';
            i = e + 2;
            continue;
          }
        }
      }
      out += ch;
      i++;
    }
    return out;
  }
  // errorPanel: reports the panel.
  function errorPanel(msg) {
    // Pre-wrap into short lines: a long label ellipsizes
    // instead of wrapping in a nested panel, and an error
    // the user cannot read is not a visible error.
    var words = String(msg).split(" "), lines = [], line = "";
    for (var i = 0; i < words.length; i++) {
      if (line && (line + " " + words[i]).length > 44) {
        lines.push(line);
        line = words[i];
      } else line = line ? line + " " + words[i] : words[i];
    }
    if (line) lines.push(line);
    var out = 'panel { col pad=4 gap=2 { ' +
              'label "component error" bold';
    for (var j = 0; j < lines.length; j++)
      out += ' label "' + esc(lines[j]) + '"';
    return out + ' } }';
  }
  // replaceProps: replaces the props.
  function replaceProps(inst, props) {
    for (var k in inst.props)
      if (!Object.prototype.hasOwnProperty.call(props, k))
        delete inst.props[k];
    for (var k2 in props) inst.props[k2] = props[k2];
  }

  // ---- slots (children projection) ----
  // ui.slot() in a child template (or {{slot}} in a static
  // .tui) emits a token; renderInstance replaces tokens
  // AFTER id-namespacing the child's own source, with the
  // parent's slot source expanded/namespaced as the
  // parent's -- so slot ids route to the parent, not the
  // child. Token carries the owning ctx name plus, for
  // scoped slots (Round 15), an index into ctx.slotScopes
  // (one entry per ui.slot call this render, reset in
  // renderInstance); expandSlots substitutes {{key}}
  // placeholders in the parent's source from that scope
  // before expanding/namespacing it as the parent's.
  function slotToken(ctx, name, scope, fallback) {
    var idx = -1;
    if ((scope && typeof scope === "object") ||
        typeof fallback === "string") {
      idx = ctx.slotScopes.length;
      ctx.slotScopes.push({ scope: scope || null,
                            fallback: fallback });
    }
    return "\u0001slot:" + ctx.name + ":" + (name || "") +
           ":" + idx + "\u0001";
  }
  // slotParentContent: returns the slot parent content.
  function slotParentContent(ctx, name) {
    var slots = ctx.props.slots;
    if (slots && typeof slots === "object" &&
        typeof slots[name] === "string") return slots[name];
    if (!name && typeof ctx.props.children === "string")
      return ctx.props.children;
    return "";
  }
  // slotContent: returns the slot content.
  function slotContent(ctx, name) {
    var raw = slotParentContent(ctx, name);
    if (raw) return raw;
    var fb = ctx.slotFallbacks && ctx.slotFallbacks[name];
    return typeof fb === "string" ? fb : "";
  }
  // expandSlots: expands the slots.
  function expandSlots(src) {
    for (var depth = 0; depth < 8; depth++) {
      var at = src.indexOf("\u0001slot:");
      if (at < 0) return src;
      var end = src.indexOf("\u0001", at + 1);
      if (end < 0) return src;
      var body = src.slice(at + 6, end); // ctx:name:scopeIdx
      var c2 = body.lastIndexOf(":");
      var c1 = body.lastIndexOf(":", c2 - 1);
      var owner = ctxs[body.slice(0, c1)];
      var name = body.slice(c1 + 1, c2);
      var scopeIdx = Number(body.slice(c2 + 1));
      var fill = "";
      if (owner && owner.parent) {
        var entry = scopeIdx >= 0
          ? owner.slotScopes[scopeIdx] : null;
        // Per-occurrence fallback beats the per-name one:
        // rows splicing one slot may each fall back with
        // their own scope.
        var raw = slotParentContent(owner, name);
        if (!raw)
          raw = entry && typeof entry.fallback === "string"
            ? entry.fallback : slotContent(owner, name);
        if (raw) {
          if (entry && entry.scope)
            raw = substituteProps(raw, entry.scope, null);
          fill = " " + namespaceIds(
            expandEmbeds(raw, owner.parent),
            owner.parent.prefix) + " ";
        }
      }
      src = src.slice(0, at) + fill + src.slice(end + 1);
    }
    return src;
  }

  // ---- embedded focus + unmount (Round 10) ----
  function runHandlers(ctx, fns, arg, what) {
    var prev = currentCtx;
    currentCtx = ctx;
    try {
      for (var i = 0; i < fns.length; i++) {
        try { fns[i](arg); }
        catch (e) {
          console.error(what + " handler " + ctx.name + ": " +
                        errText(e));
        }
      }
    } finally { currentCtx = prev; }
  }
  // Focus is per root: one embedded instance (or null =
  // the root itself). Blur fires before focus.
  function setFocus(ctx) {
    var root = ctx ? ctx.root : null;
    if (!root) return;
    var old = root.focusedCtx;
    if (old === ctx) return;
    root.focusedCtx = ctx && ctx.mounted ? ctx : null;
    if (old && old.mounted)
      runHandlers(old, old.blurHandlers, undefined, "blur");
    if (root.focusedCtx)
      runHandlers(root.focusedCtx, root.focusedCtx.focusHandlers,
                  undefined, "focus");
  }
  // clearFocus: clears the focus.
  function clearFocus(root) {
    var old = root.focusedCtx;
    root.focusedCtx = null;
    if (old && old.mounted)
      runHandlers(old, old.blurHandlers, undefined, "blur");
  }
  // Tab order: mounted embedded instances under the root
  // that listen for input/keys/focus, creation order.
  function focusableCtxs(root) {
    var out = [];
    for (var i = 0; i < ctxOrder.length; i++) {
      var c = ctxs[ctxOrder[i]];
      if (c && c.root === root && c.parent && c.mounted &&
          (c.inputHandlers.length || c.keyHandlers.length ||
           c.focusHandlers.length)) out.push(c);
    }
    return out;
  }
  // cycleFocus: focuses the cycle.
  function cycleFocus(root, backwards) {
    var list = focusableCtxs(root);
    if (!list.length) return false;
    var cur = list.indexOf(root.focusedCtx);
    // stops: instances..., then root (null), then wrap
    var stops = list.concat([null]);
    var at = cur >= 0 ? cur : stops.length - 1;
    var next = backwards
      ? stops[(at - 1 + stops.length) % stops.length]
      : stops[(at + 1) % stops.length];
    if (next) setFocus(next); else clearFocus(root);
    return true;
  }
  // Unmount an embedded instance: children first, then
  // ui.onUnmount hooks, timers owned by the instance
  // cleared, dropped from parent/routing/broadcasts/focus.
  // Idempotent; re-embedding the same key afterwards is a
  // fresh instance. The parent must also stop rendering it
  // (a declarative embed node still in the template will
  // re-create it fresh on the next render).
  function unmountInstance(inst) {
    var ctx = inst && inst._ctx;
    if (!ctx || !ctx.parent || !ctx.mounted) return false;
    ctx.mounted = false;
    var childKeys = Object.keys(ctx.instances);
    for (var i = 0; i < childKeys.length; i++)
      unmountInstance(ctx.instances[childKeys[i]]);
    if (ctx.root.focusedCtx === ctx) clearFocus(ctx.root);
    runHandlers(ctx, ctx.unmountHandlers, undefined, "unmount");
    for (var id in timers)
      if (timers[id].owner === ctx) delete timers[id];
    if (ctx.parent.instances[ctx.key] === inst)
      delete ctx.parent.instances[ctx.key];
    if (instanceByPrefix[ctx.prefix] === ctx)
      delete instanceByPrefix[ctx.prefix];
    if (ctxs[ctx.name] === ctx) delete ctxs[ctx.name];
    var at = ctxOrder.indexOf(ctx.name);
    if (at >= 0) ctxOrder.splice(at, 1);
    ctx.handlers = {};
    ctx.eventHandlers = {};
    ctx.stateHandlers = [];
    ctx.inputHandlers = [];
    ctx.keyHandlers = [];
    return true;
  }


  // ---- declarative children blocks (Round 14) ----
  // Scan a balanced { ... } starting at src[open] === '{',
  // skipping strings and // comments. Returns
  // {body, end} (end just past the closing brace) or null
  // when unclosed. {{slot}} markers balance naturally.
  function scanBlock(src, open) {
    var depth = 0, i = open, n = src.length;
    while (i < n) {
      var ch = src.charAt(i);
      if (ch === '"') {
        i++;
        while (i < n && src.charAt(i) !== '"') {
          if (src.charAt(i) === "\\") i++;
          i++;
        }
        i++;
        continue;
      }
      if (ch === "/" && src.charAt(i + 1) === "/") {
        var k = src.indexOf("\n", i);
        i = k < 0 ? n : k;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0)
          return { body: src.slice(open + 1, i), end: i + 1 };
      }
      i++;
    }
    return null;
  }
  // Split a children-block body into default-slot source
  // plus named slots: top-level `slot name { ... }` (or
  // bare `slot { ... }` for the default slot) blocks are
  // extracted; everything else, in order, is children.
  // Nested blocks (a panel, a nested embed with its own
  // children) keep their inner `slot` words untouched.
  // A repeated slot name replaces the earlier block.
  // Returns null on an unclosed slot block.
  function splitSlotBlocks(body) {
    var children = "", slots = {}, i = 0, n = body.length;
    var depth = 0;
    while (i < n) {
      var ch = body.charAt(i);
      if (ch === '"') {
        var j = i + 1;
        while (j < n && body.charAt(j) !== '"') {
          if (body.charAt(j) === "\\") j++;
          j++;
        }
        children += body.slice(i, Math.min(j + 1, n));
        i = j + 1;
        continue;
      }
      if (ch === "/" && body.charAt(i + 1) === "/") {
        var k = body.indexOf("\n", i);
        if (k < 0) k = n;
        children += body.slice(i, k);
        i = k;
        continue;
      }
      if (depth === 0 && body.slice(i, i + 4) === "slot" &&
          (i === 0 || !isIdentChar(body.charAt(i - 1))) &&
          !isIdentChar(body.charAt(i + 4))) {
        var p = i + 4;
        while (p < n && /\s/.test(body.charAt(p))) p++;
        var name = "";
        var a0 = p;
        while (p < n && isIdentChar(body.charAt(p))) p++;
        if (p > a0) name = body.slice(a0, p);
        var q = p;
        while (q < n && /\s/.test(body.charAt(q))) q++;
        if (body.charAt(q) === "{") {
          var blk = scanBlock(body, q);
          if (!blk) return null;
          if (name) slots[name] = blk.body;
          else children += " " + blk.body + " ";
          i = blk.end;
          continue;
        }
        // `slot` not followed by a block: literal text,
        // the .tui compiler will name it an unknown
        // component -- visible, not silently eaten.
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      children += ch;
      i++;
    }
    return { children: children, slots: slots };
  }

  // Expand declarative embed nodes in template source:
  //   embed "counter.tui" key=a label="Apples" start=2
  //   embed "card.tui" key=b { slot header { label "H" }
  //                             button "ping" id=ping }
  // Attrs are ident=(string|int|ident); the node ends at the
  // first token that is not an attr, or at an optional
  // children block (Round 14: top-level content = default
  // slot, `slot name { ... }` = named slots; the block
  // wins over children=/slots props of the same name, and
  // an unclosed block renders a visible error panel).
  // Instances are cached by
  // key on the embedding ctx, so state survives re-renders;
  // without a key the occurrence index is the key (explicit
  // key= is the stable choice under conditional rendering).
  function expandEmbeds(src, ctx) {
    if (src.indexOf("embed") < 0) return src;
    var out = "", i = 0, n = src.length, occurrence = 0;
    while (i < n) {
      var ch = src.charAt(i);
      if (ch === '"') {
        var j = i + 1;
        while (j < n && src.charAt(j) !== '"') {
          if (src.charAt(j) === "\\") j++;
          j++;
        }
        out += src.slice(i, Math.min(j + 1, n));
        i = j + 1;
        continue;
      }
      if (ch === "/" && src.charAt(i + 1) === "/") {
        var k = src.indexOf("\n", i);
        if (k < 0) k = n;
        out += src.slice(i, k);
        i = k;
        continue;
      }
      if (src.slice(i, i + 5) === "embed" &&
          (i === 0 || !isIdentChar(src.charAt(i - 1))) &&
          !isIdentChar(src.charAt(i + 5))) {
        var p = i + 5;
        while (p < n && /\s/.test(src.charAt(p))) p++;
        if (src.charAt(p) === '"') {
          var path = "", q = p + 1;
          while (q < n && src.charAt(q) !== '"') {
            if (src.charAt(q) === "\\" && q + 1 < n) q++;
            path += src.charAt(q);
            q++;
          }
          q++; // closing quote
          var props = {};
          for (;;) {
            var save = q;
            while (q < n && /\s/.test(src.charAt(q))) q++;
            var a0 = q;
            while (q < n && isIdentChar(src.charAt(q))) q++;
            if (q === a0) { q = save; break; }
            var attr = src.slice(a0, q);
            while (q < n && /\s/.test(src.charAt(q))) q++;
            if (src.charAt(q) !== "=") { q = save; break; }
            q++;
            while (q < n && /\s/.test(src.charAt(q))) q++;
            if (src.charAt(q) === '"') {
              var val = "", r = q + 1;
              while (r < n && src.charAt(r) !== '"') {
                if (src.charAt(r) === "\\" && r + 1 < n) {
                  r++;
                  val += src.charAt(r) === "n" ? "\n" : src.charAt(r);
                } else val += src.charAt(r);
                r++;
              }
              props[attr] = val;
              q = r + 1;
            } else {
              var b0 = q;
              while (q < n && isIdentChar(src.charAt(q))) q++;
              if (q === b0) { q = save; break; }
              var bare = src.slice(b0, q);
              if (/^-?\d+$/.test(bare)) props[attr] = Number(bare);
              else if (bare === "true") props[attr] = true;
              else if (bare === "false") props[attr] = false;
              else props[attr] = bare;
            }
          }
          // Optional children block (Round 14).
          var bp = q;
          while (bp < n && /\s/.test(src.charAt(bp))) bp++;
          if (src.charAt(bp) === "{") {
            var blk = scanBlock(src, bp);
            var parts = blk ? splitSlotBlocks(blk.body) : null;
            if (!parts) {
              console.error("embed " + ctx.name + ": " + path +
                            " unclosed children block");
              out += " " + errorPanel(
                "embed " + basenameOf(path) +
                ": unclosed children block") + " ";
              // The unclosed block ate the rest of the
              // template, parent closers included: re-close
              // whatever `out` still has open so siblings
              // and the error panel actually compile.
              var open = 0;
              for (var oi = 0; oi < out.length; oi++) {
                if (out.charAt(oi) === "{") open++;
                else if (out.charAt(oi) === "}") open--;
              }
              while (open-- > 0) out += " }";
              occurrence++;
              i = n;
              continue;
            }
            if (/\S/.test(parts.children))
              props.children = parts.children;
            var slotNames = Object.keys(parts.slots);
            if (slotNames.length) {
              if (!props.slots ||
                  typeof props.slots !== "object")
                props.slots = {};
              for (var si = 0; si < slotNames.length; si++)
                props.slots[slotNames[si]] =
                  parts.slots[slotNames[si]];
            }
            q = blk.end;
          }
          if (props.key == null && props.id != null)
            props.key = props.id;
          delete props.id;
          if (props.key == null)
            props.key = "__embed" + occurrence + "_" +
                        basenameOf(stripComponentExt(path));
          occurrence++;
          out += embedInstance(ctx, path, props).render();
          i = q;
          continue;
        }
      }
      out += ch;
      i++;
    }
    return out;
  }

  // ---- per-component context ----
  function makeCtx(name, opts) {
    opts = opts || {};
    var ctx = {
      name: name,
      handlers: {},      // "id:event" -> [fn] (raw, unnamespaced ids)
      eventHandlers: {}, // services event name -> [fn]
      texts: {},         // ui.setText overrides, read via ui.text
      template: null,    // fn() -> .tui source
      inputHandlers: [], // ui.onInput fns: fn(text)
      keyHandlers: [],   // ui.onKey fns: fn(key)
      stateHandlers: [], // shell.onState fns: fn(state)
      dockHandlers: [],  // shell.onDockClick fns: fn(intent)
      focusHandlers: [], // ui.onFocus fns
      blurHandlers: [],  // ui.onBlur fns
      unmountHandlers: [], // ui.onUnmount fns
      slotFallbacks: {}, // slot name -> fallback .tui source
      slotScopes: [],    // scoped-slot data, per render
      mounted: true,     // false after instance.unmount()
      focusedCtx: null,  // root only: focused embedded ctx
      // Embedded-instance state (ui.embed); top-level ctxs have
      // parent null and are their own root.
      parent: opts.parent || null,
      root: null,        // top-level ctx (set below)
      baseDir: opts.baseDir || "", // dir imports resolve against
      compPath: opts.compPath || "", // canonical path, no extension
      stack: opts.stack || [], // import chain, for cycle detection
      props: opts.props || {},
      key: opts.key || "",
      prefix: opts.prefix || "", // id namespace ("" at top level)
      staticTui: null,   // .tui structure when no .js template
      error: null,       // visible embed error, if any
      instances: {},     // key -> embedded instance object
      instanceSeq: 0,
      rendering: false,
      renderAgain: false
    };
    ctx.root = ctx.parent ? ctx.parent.root : ctx;

    // An embedded instance has no frame of its own: its
    // update re-renders the root, whose template splices in
    // instance.render(). The rendering guard turns update()
    // calls made during a render (e.g. a child registering
    // its template mid-expansion) into one follow-up render
    // instead of unbounded recursion.
    function rerender() {
      if (ctx.parent && !ctx.mounted) return;
      if (ctx.root !== ctx) { ctx.root.rerender(); return; }
      if (!ctx.template) return;
      if (ctx.rendering) { ctx.renderAgain = true; return; }
      ctx.rendering = true;
      try {
        do {
          ctx.renderAgain = false;
          var src;
          var prevCtx = currentCtx;
          currentCtx = ctx;
          try {
            src = String(ctx.template());
          } catch (e) {
            // Keep the last frame: queue nothing for a bad template.
            console.error("render " + name + ": " + errText(e));
            break;
          } finally { currentCtx = prevCtx; }
          host(2001, 0, name + "\n" + expandEmbeds(src, ctx), "");
        } while (ctx.renderAgain);
      } finally {
        ctx.rendering = false;
      }
    }
    ctx.rerender = rerender;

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
      // Props passed by the embedding parent ({} at top level).
      // Parent-owned: setProps/embed replace them; callbacks in
      // props are the child->parent channel (ui.props.onSave()).
      props: ctx.props,
      key: ctx.key,
      path: ctx.compPath,
      // ui.embed("counter.tui", {key:"a", label:"Apples"}) ->
      // instance {key, path, props, idPrefix, error, render(),
      // setProps(p)}. Path resolves against this component's
      // directory; the sibling .js (if any) is the logic, the
      // .tui the structure/fragment. Same key on the same
      // parent returns the same instance (props replaced), so
      // embed-in-template is safe; without a key every call is
      // a fresh instance (setup-time use). See README.
      embed: function (path, props) {
        return embedInstance(ctx, path, props || {});
      },
      // ui.instance(key) -> embedded instance or null
      // (reaches declarative embeds too). ui.unmount(key)
      // unmounts it; returns whether one was mounted.
      instance: function (key) {
        return ctx.instances[String(key)] || null;
      },
      // unmount: unmounts.
      unmount: function (key) {
        var inst = ctx.instances[String(key)];
        return inst ? unmountInstance(inst) : false;
      },
      // Slots: in an embedded component, ui.slot() /
      // ui.slot("name", fallbackSource) splices the
      // parent's children/slots source (parent ids stay
      // the parent's). ui.hasSlot(name) tests presence.
      // Scoped (Round 15): ui.slot("name", fallback, scope)
      // / ui.slot("name", scope) / ui.slot(scope) passes
      // data the parent's slot source reads as {{key}}
      // placeholders -- one occurrence per call, so lists
      // splice per row. Call during template render.
      slot: function (name, fallback, scope) {
        if (name && typeof name === "object") {
          scope = name;
          name = "";
          fallback = undefined;
        } else if (name == null) {
          name = ""; // ui.slot(null, fallback, scope)
        } else if (typeof name !== "string") {
          fallback = name;
          name = "";
        }
        if (fallback && typeof fallback === "object") {
          scope = fallback;
          fallback = undefined;
        }
        if (typeof fallback === "string")
          ctx.slotFallbacks[name] = fallback;
        return slotToken(ctx, name, scope, fallback);
      },
      // hasSlot: reports whether it has slot.
      hasSlot: function (name) {
        name = typeof name === "string" ? name : "";
        var slots = ctx.props.slots;
        return !!((slots && typeof slots[name] === "string") ||
                  (!name && typeof ctx.props.children === "string"));
      },
      // Embedded focus: ui.onFocus/onBlur, ui.focus()
      // (this instance; at top level, back to the root),
      // ui.blur(), ui.focused(). Typed input/keys route
      // to the focused instance; Tab cycles.
      onFocus: function (fn) { ctx.focusHandlers.push(fn); },
      // onBlur: blurs the on.
      // UI: prelude element events.
      onBlur: function (fn) { ctx.blurHandlers.push(fn); },
      // onUnmount: unmounts the on.
      // UI: prelude element events.
      onUnmount: function (fn) { ctx.unmountHandlers.push(fn); },
      // focus: focuses.
      focus: function () {
        if (ctx.parent) setFocus(ctx);
        else clearFocus(ctx.root);
      },
      // blur: blurs.
      blur: function () {
        if (ctx.root.focusedCtx === ctx) clearFocus(ctx.root);
      },
      // focused: returns the focused.
      focused: function () {
        return ctx.parent ? ctx.root.focusedCtx === ctx
                          : !ctx.root.focusedCtx;
      },
      // mounted: returns the mounted.
      mounted: function () { return ctx.mounted; },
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
      // update: updates.
      update: function () { rerender(); },
      // Render a .tui source string directly (no template).
      // In an embedded instance this replaces its fragment
      // and re-renders the root.
      render: function (tui) {
        if (ctx.parent) {
          ctx.template = null;
          ctx.staticTui = String(tui);
          ctx.error = null;
          rerender();
          return 0;
        }
        return host(2001, 0,
                    name + "\n" + expandEmbeds(String(tui), ctx), "");
      },
      // ui.setText("status", "done") + read it back in the template
      // with ui.text("status", "loading"). Triggers a re-render.
      setText: function (id, text) { ctx.texts[id] = String(text); rerender(); },
      // text: returns display text for a value.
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
        // clean: returns trimmed, control-character-free text capped in
        // length, or null.
        var clean = function (v) {
          return String(v == null ? "" : v)
            .replace(/[\t\n\r]/g, " ");
        };
        return host(2004, 0, ctx.root.name + "\t" +
          clean(ctx.prefix + id) + "\t" +
          clean(opts.label || id) + "\t" +
          clean(opts.kind || "button") + "\t" +
          (opts.kind === "secret" || opts.secret ? "1" : "0"), "");
      },
      esc: esc,
      escLines: escLines,
      // Host-supplied config (never the token). ui.root() is the
      // granted files root the host was started with, if any.
      config: function () { return config; },
      // root: returns the root.
      root: function () { return config.root || "/"; },
      // All granted roots (repeated --root); root() is first.
      roots: function () {
        return (config.roots && config.roots.length)
          ? config.roots.slice(0) : [config.root || "/"];
      }
    };

    // shellAction: returns the shell action.
    function shellAction(action, target) {
      return host(2002, 0, ctx.root.name + "\t" + action,
                  target == null ? "" : String(target));
    }
    var shell = {
      name: name,
      // Ask the shell to open/focus/close a component by name.
      // Queued to the host; returns host result (<0 = queue full).
      open: function (target) { return shellAction("open", target); },
      // focus: focuses.
      focus: function (target) { return shellAction("focus", target); },
      // close: closes.
      close: function (target) { return shellAction("close", target); },
      // Window management (host-owned geometry): minimize hides
      // the window (taskbar indicator stays), restore un-minimizes
      // and focuses, maximize fills the work area above the
      // taskbar. shell.open/focus also restore a minimized window.
      minimize: function (target) {
        return shellAction("minimize", target);
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (target) {
        return shellAction("restore", target);
      },
      // maximize: returns the maximize.
      maximize: function (target) {
        return shellAction("maximize", target);
      },
      // Dynamic dock (rustos R1): publish this component's
      // dock icons for when it is the active app. icons:
      // [{id, title, desc?, icon?, badge?, disabled?,
      // active?}] -- see runtime/shell/dock-model.js for the
      // validation/caps the host applies (24 icons, fixed
      // icon-name set, tooltip = title + desc). Queued as a
      // "publish-dock" shell action whose target is JSON
      // {app, icons}; the app id is this component's root
      // name, never caller-supplied, so an app cannot publish
      // over another app's dock. Returns the host queue
      // result (>= 0 queued, <0 queue full), or -2 when the
      // payload is not a list / too large to queue (the host
      // drains shell actions through a 4096-byte buffer, so
      // the JSON is capped well under it; nothing is queued
      // then, and the error is logged, not silent).
      //
      // Host routing (runtime.tok rt_dock_publish): the
      // set is stored per source component (a payload app
      // field disagreeing with the source is denied and
      // logged), validated with the dock-model caps, and
      // pushed to the dock component when this app is the
      // focused/active one; otherwise the dock shows the
      // shell fallback. Clicks route back through
      // __rtDispatch as id "dock:<app>:<icon>" (register
      // with shell.onDockClick or ui.on(that id, "click")).
      // Publishing is still fire-and-forget: the return
      // value is the queue result, no host ack exists.
      // Hosts with no dock component store the set and
      // log that nothing is painted; in-app fallback
      // icons (dock.js with no host icons) cover them.
      publishDock: function (icons) {
        if (!Array.isArray(icons)) {
          console.error("publishDock " + ctx.root.name +
            ": icons is not a list, not queued");
          return -2;
        }
        var payload;
        try {
          payload = JSON.stringify({ app: ctx.root.name,
            icons: Array.prototype.slice.call(icons, 0, 24) });
        } catch (e) {
          console.error("publishDock " + ctx.root.name +
            ": icons not serialisable, not queued");
          return -2;
        }
        if (payload.length > 3000) {
          console.error("publishDock " + ctx.root.name +
            ": payload " + payload.length +
            " bytes over 3000 cap, not queued");
          return -2;
        }
        return shellAction("publish-dock", payload);
      },
      // Withdraw this component's published dock icons; the
      // dock falls back to the shell set.
      unpublishDock: function () {
        return shellAction("unpublish-dock", ctx.root.name);
      },
      // shell.onDockClick(function (intent) {...}) --
      // intent {type:"dock-click", app, id, dispatchId,
      // source}. Fires when the host routes a dock click
      // back to this component (dispatch id
      // "dock:<app>:<icon>"); ui.on(dispatchId, "click")
      // also works for a fixed icon set.
      onDockClick: function (fn) {
        ctx.dockHandlers.push(fn);
      },
      // Dock component only: report a dock icon click to
      // the host, which validates it against the current
      // dock view and dispatches to the owning app (or
      // opens the fallback shell component). The host
      // denies this from any other component, logged.
      dockClick: function (id) {
        return shellAction("dock-click", String(id));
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

  // getCtx: returns the ctx.
  function getCtx(name) {
    name = (name == null || name === "") ? "main" : String(name);
    if (!ctxs[name]) {
      ctxs[name] = makeCtx(name);
      ctxOrder.push(name);
    }
    return ctxs[name];
  }

  // Host entry point: per-component context, created on first
  // use. jsPath (the component's .js file) sets the directory
  // ui.embed resolves against and seeds the import chain with
  // this component, so embedding itself is a detected cycle.
  // Returns the same {name, services, ui, shell} object every time.
  globalThis.__rtCtx = function (name, jsPath) {
    var ctx = getCtx(name);
    // a dock state pushed before the dock component loaded
    // applies to its props now (template registration then
    // renders the host view, not the fallback)
    if (ctx.name === "dock" && dockState) {
      ctx.props.app = dockState.app;
      ctx.props.icons = dockState.icons;
      ctx.props.source = dockState.source;
    }
    if (jsPath) {
      var base = stripComponentExt(canonicalPath(String(jsPath)));
      ctx.baseDir = dirnameOf(base);
      ctx.compPath = base;
      ctx.stack = [base];
      ctx.pub.ui.path = base;
    }
    return ctx.pub;
  };

  // Render one embedded instance to .tui source: its template
  // (or static .tui with {{prop}} substitution), declarative
  // embeds expanded against the instance, ids namespaced.
  function renderInstance(ctx) {
    if (!ctx.mounted) return " ";
    ctx.slotScopes = []; // scoped-slot occurrences, this render
    // Padded with spaces so splicing into a parent template
    // can never glue tokens ("bold" + "panel" -> "boldpanel").
    if (ctx.error) return " " + errorPanel(ctx.error) + " ";
    var src;
    if (ctx.template) {
      var prev = currentCtx;
      currentCtx = ctx;
      try {
        src = String(ctx.template());
      } catch (e) {
        console.error("render " + ctx.name + ": " + errText(e));
        return " " + errorPanel("component " + ctx.compPath +
                          " render failed: " + errText(e)) + " ";
      } finally { currentCtx = prev; }
    } else {
      src = substituteProps(ctx.staticTui || "", ctx.props, ctx);
    }
    return " " + expandSlots(
      namespaceIds(expandEmbeds(src, ctx), ctx.prefix)) + " ";
  }

  // Instantiate the component file at `path` (relative to the
  // embedding component's directory, or absolute) as a child
  // of parentCtx. Never throws: cycle / missing / bad logic
  // yield an instance whose render() is a visible error panel.
  function embedInstance(parentCtx, path, props) {
    var key = props.key != null ? String(props.key) : null;
    var cleanProps = {};
    for (var pk in props) if (pk !== "key") cleanProps[pk] = props[pk];
    var base = stripComponentExt(
      resolvePath(parentCtx.baseDir, path));
    if (key != null && parentCtx.instances[key]) {
      var existing = parentCtx.instances[key];
      if (existing.path !== base)
        console.error("embed " + parentCtx.name + ": key \"" + key +
          "\" already used for " + existing.path +
          ", ignoring " + base);
      else replaceProps(existing, cleanProps);
      return existing;
    }
    if (key == null) {
      if (parentCtx.root.rendering)
        console.error("embed " + parentCtx.name + ": " + path +
          " embedded during render without a key; state will " +
          "not survive re-renders (pass {key: ...})");
      key = basenameOf(base) + "-" + (++parentCtx.instanceSeq);
    }
    // prefix: returns the prefix.
    var prefix = (parentCtx.parent ? parentCtx.prefix
                    : sanitizeKey(parentCtx.root.name) + "--") +
                 sanitizeKey(key) + "--";
    var ctx = makeCtx(parentCtx.name + "/" + key, {
      parent: parentCtx,
      baseDir: dirnameOf(base),
      compPath: base,
      stack: parentCtx.stack.concat([base]),
      props: cleanProps,
      key: key,
      prefix: prefix
    });
    var inst = {
      key: key,
      path: base,
      props: ctx.props,
      idPrefix: prefix,
      error: null,
      _ctx: ctx,
      // render: renders the interface source for the current state.
      // UI: prelude surface descriptor/view.
      render: function () { return renderInstance(ctx); },
      // Merge new props and re-render the root; child state
      // (closures in its .js) is untouched. No-op unmounted.
      setProps: function (p) {
        if (!ctx.mounted) return inst;
        for (var k in (p || {})) ctx.props[k] = p[k];
        ctx.rerender();
        return inst;
      },
      // Focus this instance (input/keys route here),
      // blur it, test focus/mounted, unmount it (hooks,
      // timers, routing, broadcasts all dropped; the
      // parent must stop rendering it too).
      focus: function () { if (ctx.mounted) setFocus(ctx); },
      // blur: blurs.
      blur: function () {
        if (ctx.root.focusedCtx === ctx) clearFocus(ctx.root);
      },
      // focused: returns the focused.
      focused: function () { return ctx.root.focusedCtx === ctx; },
      // mounted: returns the mounted.
      mounted: function () { return ctx.mounted; },
      // unmount: unmounts.
      unmount: function () { return unmountInstance(inst); }
    };
    ctx.instance = inst;
    parentCtx.instances[key] = inst;
    instanceByPrefix[prefix] = ctx;
    // Registered like a top-level ctx so services.on and
    // shell.onState broadcasts reach embedded logic too.
    ctxs[ctx.name] = ctx;
    ctxOrder.push(ctx.name);

    // fail: builds a failure result with an error code.
    function fail(msg) {
      ctx.error = msg;
      inst.error = msg;
      console.error("embed " + parentCtx.name + ": " + msg);
      return inst;
    }
    // Error panels show basenames: full paths ellipsize into
    // unreadability in a label. Full paths stay in inst.path
    // and the console log line for a failed .js below.
    for (var s = 0; s < parentCtx.stack.length; s++) {
      if (parentCtx.stack[s] === base) {
        var chain = parentCtx.stack.concat([base]);
        for (var c = 0; c < chain.length; c++)
          chain[c] = basenameOf(chain[c]);
        return fail("component cycle: " + chain.join(" -> "));
      }
    }
    if (parentCtx.stack.length >= MAX_EMBED_DEPTH)
      return fail("component embed too deep (>" + MAX_EMBED_DEPTH +
                  "): " + basenameOf(base));
    var tuiSrc = readComponentFile(base + ".tui");
    var jsSrc = readComponentFile(base + ".js");
    if (tuiSrc == null && jsSrc == null)
      return fail("component not found: " + path + " (looked for " +
                  basenameOf(base) + ".tui and " +
                  basenameOf(base) + ".js)");
    ctx.staticTui = tuiSrc;
    if (jsSrc != null && jsSrc !== "") {
      try {
        // Function constructor: global scope plus exactly
        // (services, ui, shell) -- the prelude's closure (and
        // the host bridge in it) is not reachable from child
        // code, same isolation as a top-level component.
        var fn = new Function("services", "ui", "shell", jsSrc);
        var prevCtx = currentCtx;
        currentCtx = ctx;
        try { fn(ctx.pub.services, ctx.pub.ui, ctx.pub.shell); }
        finally { currentCtx = prevCtx; }
      } catch (e) {
        console.error("embed " + ctx.name + " (" + base +
                      ".js): " + errText(e));
        if (!ctx.template)
          return fail("component " + basenameOf(base) + " failed: " +
                      errText(e));
        inst.error = errText(e); // template kept, like top level
      }
    }
    if (!ctx.template && (ctx.staticTui == null ||
                           ctx.staticTui === ""))
      return fail("component " + basenameOf(base) +
                  " has no template or .tui structure");
    return inst;
  }

  // ---- host entry points (called by runtime.tok via jsEval) ----
  globalThis.__rtConfig = function (obj) {
    if (typeof obj === "string") {
      try { obj = JSON.parse(obj); } catch (e) { obj = {}; }
    }
    config = obj || {};
  };

  // __rtReply: returns the rt reply.
  // UI: host seam entry point.
  globalThis.__rtReply = function (line) {
    var m;
    try { m = JSON.parse(line); } catch (e) { return; }
    if (m.type === "event") {
      // Broadcast to every ctx that registered for this event.
      for (var c = 0; c < ctxOrder.length; c++) {
        var ctx = ctxs[ctxOrder[c]];
        var hs = ctx.eventHandlers[m.event] || [];
        var prevCtx = currentCtx;
        currentCtx = ctx;
        for (var i = 0; i < hs.length; i++) {
          try { hs[i](m.data); }
          catch (e) {
            console.error("event handler " + ctx.name + ": " + errText(e));
          }
        }
        currentCtx = prevCtx;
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
      var prevCtx = currentCtx;
      currentCtx = ctx;
      for (var i = 0; i < ctx.stateHandlers.length; i++) {
        count++;
        try { ctx.stateHandlers[i](state); }
        catch (e) {
          console.error("shell state handler " + ctx.name + ": " + errText(e));
        }
      }
      currentCtx = prevCtx;
    }
    return count;
  };

  // __rtDockState(jsonString): host dock view push
  // {app, source:"app"|"fallback", icons:[...]}. Sets the
  // dock component's props (app/icons/source) and
  // re-renders it; stashed so a dock component that loads
  // later starts from the host view. Returns 1 when a dock
  // ctx received it, 0 when only stashed / bad input.
  globalThis.__rtDockState = function (json) {
    var state = json;
    if (typeof json === "string") {
      try { state = JSON.parse(json); }
      catch (e) {
        console.error("dock state: " + errText(e));
        return 0;
      }
    }
    if (!state || typeof state !== "object" ||
        !Array.isArray(state.icons)) {
      console.error("dock state: not {app, source, icons[]}");
      return 0;
    }
    dockState = state;
    var ctx = ctxs.dock;
    if (!ctx) return 0;
    ctx.props.app = state.app;
    ctx.props.icons = state.icons;
    ctx.props.source = state.source;
    ctx.rerender();
    return 1;
  };

  // parsePayload: parses the payload.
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

  // dispatchTo: dispatches the to.
  // UI: prelude element events.
  function dispatchTo(ctx, id, event, payload) {
    // Embedded instances: a namespaced id ("main--a--inc",
    // nested prefixes included) routes to the owning instance
    // with its raw id. Longest prefix wins; the prefix space
    // is reserved -- a top-level id starting with an instance
    // prefix would route there too.
    if (id) {
      var best = null;
      for (var p in instanceByPrefix) {
        if (id.indexOf(p) === 0 &&
            (!best || p.length > best.length)) best = p;
      }
      if (best && instanceByPrefix[best] !== ctx &&
          instanceByPrefix[best].root === ctx.root) {
        var target = instanceByPrefix[best];
        // Interacting inside an instance focuses it, so
        // following typed input/keys land there.
        if (target.mounted &&
            (event === "click" || event === "input" ||
             event === "key"))
          setFocus(target);
        return dispatchTo(target, id.slice(best.length),
                          event, payload);
      }
    }
    if (ctx === ctx.root && ctx.parent == null) {
      // Typed input / keys carry no id: they go to the
      // focused embedded instance, else the root. Tab
      // cycles focusable instances, then the root.
      if ((event === "input" || event === "key") && !id) {
        if (event === "key" && payload &&
            (payload.key === "Tab" ||
             payload.key === "Shift+Tab")) {
          if (cycleFocus(ctx, payload.key === "Shift+Tab"))
            return 1;
        }
        var foc = ctx.focusedCtx;
        if (foc && foc.mounted && foc !== ctx)
          return dispatchTo(foc, id, event, payload);
      }
      // Clicking the root's own UI blurs the instance.
      if (event === "click" && id) clearFocus(ctx);
    }
    var count = 0;
    var prevCtx = currentCtx;
    currentCtx = ctx;
    try {
      var hs = ctx.handlers[id + ":" + event] || [];
      for (var i = 0; i < hs.length; i++) {
        count++;
        try { hs[i](payload); }
        catch (e) {
          console.error("handler " + ctx.name + " " + id + ":" + event +
                        ": " + errText(e));
        }
      }
      // dock clicks routed by the host arrive as dispatch
      // id "dock:<app>:<icon>"; shell.onDockClick handlers
      // get the intent payload without naming every icon
      if (event === "click" && typeof id === "string" &&
          id.indexOf("dock:") === 0) {
        for (var d = 0; d < ctx.dockHandlers.length; d++) {
          count++;
          try { ctx.dockHandlers[d](payload); }
          catch (e) {
            console.error("dock handler " + ctx.name + ": " +
                          errText(e));
          }
        }
      }
      if (event === "input") {
        // text: returns display text for a value.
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
    } finally { currentCtx = prevCtx; }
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
