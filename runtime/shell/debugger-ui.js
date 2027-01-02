// Debugger UI model + host seam (tok-ui
// 0.99.59): pure JS, ES5, require()s nothing.
// NO DEBUGGER: this is the local state machine a
// host adapter (DAP/gdb/lldb) would sit behind --
// sessions with a checked state machine, threads
// and stack frames the host reports, breakpoints
// (condition, hit count, logpoint), watches and
// evaluations correlated by request id, variable
// trees, and control intents (continue/step/...)
// the host fulfils. Invalid transitions are
// refused by name, stale host replies dropped by
// name, pending requests expire on the caller
// clock. Breakpoints, watches and launch config
// (env NAMES only, never values) snapshot;
// threads, frames, variables and pending
// requests are host-owned and never do.
var DebuggerUi = (function () {
  var MAX_SESSIONS = 4, MAX_THREADS = 64;
  var MAX_FRAMES = 256, MAX_BREAKPOINTS = 200;
  var MAX_WATCHES = 64, MAX_VARS = 512;
  var MAX_PENDING = 64, PENDING_MS = 30000;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var ENV_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");
  var STATES = { idle: 1, launching: 1,
    running: 1, paused: 1, terminated: 1 };
  var STOP_REASONS = { breakpoint: 1, step: 1,
    exception: 1, pause: 1, entry: 1,
    "function-breakpoint": 1,
    "data-breakpoint": 1 };
  var CONTROLS = { "continue": 1, pause: 1,
    "step-over": 1, "step-into": 1,
    "step-out": 1, "run-to-cursor": 1,
    restart: 1 };
  var BP_KINDS = { line: 1, function: 1, data: 1,
    exception: 1 };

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
  // hasSecret: reports whether a value contains a secret-named field, to
  // a bounded depth.
  function hasSecret(v, depth) {
    if (!isObj(v) && !Array.isArray(v)) return false;
    if (depth > 8) return true;
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) {
      if (SECRET_KEY.test(keys[i])) return true;
      if (hasSecret(v[keys[i]], depth + 1))
        return true;
    }
    return false;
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
  // cleanPath: returns a normalised path, or null when unsafe.
  function cleanPath(v) {
    if (typeof v !== "string") return null;
    var p = v.replace(/[\u0000-\u001f\u007f]/g, "")
      .slice(0, 512);
    return p || null;
  }
  // cleanLocation: returns the clean location.
  function cleanLocation(raw) {
    raw = isObj(raw) ? raw : {};
    var path = cleanPath(raw.path);
    var line = num(raw.line);
    if (!path || line === null || line < 1)
      return null;
    return { path: path, line: Math.floor(line),
      col: clamp(Math.floor(num(raw.col) || 1),
        1, 100000) };
  }

  // createDebuggerUi: creates the debugger ui model with validated state
  // and intents.
  function createDebuggerUi(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var sessions = [];
    var byId = Object.create(null);
    var stats = { launches: 0, controls: 0,
      breakpoints: 0, evaluations: 0, stale: 0,
      expired: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "debug-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // sessionOf: returns the session of.
    function sessionOf(raw) {
      return byId[isObj(raw) ? raw.sessionId : null];
    }
    // cleanConfig: returns the clean config.
    function cleanConfig(raw) {
      raw = isObj(raw) ? raw : {};
      var envNames = [];
      (Array.isArray(raw.envNames)
        ? raw.envNames : []).forEach(function (n) {
        if (ENV_RE.test(n || "") &&
            envNames.indexOf(n) < 0 &&
            envNames.length < 64)
          envNames.push(n);
      });
      return { program: cleanPath(raw.program),
        args: (Array.isArray(raw.args)
          ? raw.args : []).slice(0, 64)
          .map(function (a) {
            return cleanText(String(a), 256);
          }),
        cwd: cleanPath(raw.cwd),
        stopOnEntry: raw.stopOnEntry === true,
        envNames: envNames };
    }
    // defineSession: returns the define session.
    function defineSession(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          hasSecret(raw, 0))
        return invalid("bad-session", raw.id,
          raw.nowMs);
      if (!byId[raw.id] &&
          sessions.length >= MAX_SESSIONS)
        return invalid("sessions-full", raw.id,
          raw.nowMs);
      var s = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        adapter: cleanText(raw.adapter, 32) || null,
        config: cleanConfig(raw.config),
        state: "idle", stopReason: null,
        exception: null, threads: [],
        activeThreadId: null, activeFrameId: null,
        breakpoints: [], watches: [],
        pending: Object.create(null),
        nextRequest: 1, exitCode: null };
      var bps = Array.isArray(raw.breakpoints)
        ? raw.breakpoints : [];
      var watches = Array.isArray(raw.watches)
        ? raw.watches : [];
      if (bps.length > MAX_BREAKPOINTS ||
          watches.length > MAX_WATCHES)
        return invalid("bad-session", raw.id,
          raw.nowMs);
      for (var i = 0; i < bps.length; i++) {
        var bp = cleanBreakpoint(bps[i]);
        if (!bp || breakpointOf(s, bp.id))
          return invalid("bad-breakpoint",
            isObj(bps[i]) ? bps[i].id : null,
            raw.nowMs);
        s.breakpoints.push(bp);
      }
      for (var j = 0; j < watches.length; j++) {
        var watch = cleanWatch(watches[j]);
        if (!watch || watchOf(s, watch.id))
          return invalid("bad-watch",
            isObj(watches[j]) ? watches[j].id : null,
            raw.nowMs);
        s.watches.push(watch);
      }
      if (byId[s.id]) {
        for (var m = 0; m < sessions.length; m++)
          if (sessions[m].id === s.id)
            sessions[m] = s;
      } else sessions.push(s);
      byId[s.id] = s;
      return { ok: true, sessionId: s.id,
        state: s.state, intents: [] };
    }
    // breakpointOf: returns the breakpoint of.
    function breakpointOf(s, id) {
      var found = null;
      s.breakpoints.forEach(function (b) {
        if (b.id === id) found = b;
      });
      return found;
    }
    // watchOf: watches the of.
    function watchOf(s, id) {
      var found = null;
      s.watches.forEach(function (w) {
        if (w.id === id) found = w;
      });
      return found;
    }
    // cleanBreakpoint: returns the clean breakpoint.
    function cleanBreakpoint(raw) {
      raw = isObj(raw) ? raw : {};
      if (!ID_RE.test(raw.id || "") ||
          !BP_KINDS[raw.kind || "line"])
        return null;
      var kind = raw.kind || "line";
      var loc = kind === "line"
        ? cleanLocation(raw) : null;
      if (kind === "line" && !loc) return null;
      var target = cleanText(raw.target, 256);
      if (kind !== "line" && !target) return null;
      return { id: raw.id, kind: kind,
        path: loc ? loc.path : null,
        line: loc ? loc.line : null,
        col: loc ? loc.col : null,
        target: target || null,
        condition: cleanText(raw.condition, 256) ||
          null,
        hitCondition: cleanText(raw.hitCondition,
          64) || null,
        logMessage: cleanText(raw.logMessage, 256) ||
          null,
        enabled: raw.enabled !== false,
        verified: raw.verified === true,
        hitCount: clamp(Math.floor(
          num(raw.hitCount) || 0), 0, 1000000000) };
    }
    // cleanWatch: watches the clean.
    function cleanWatch(raw) {
      raw = isObj(raw) ? raw : {};
      var expr = cleanText(raw.expression, 256);
      if (!ID_RE.test(raw.id || "") || !expr)
        return null;
      return { id: raw.id, expression: expr,
        value: null, error: null, stale: true };
    }
    // Session lifecycle: the model asks, the host
    // confirms via applyHostEvent. Launch/attach
    // from idle or terminated only.
    function sessionAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      if (action === "launch" || action === "attach") {
        if (s.state !== "idle" &&
            s.state !== "terminated")
          return invalid("bad-state:" + s.state,
            action, raw.nowMs);
        if (action === "launch" && !s.config.program)
          return invalid("no-program", s.id, raw.nowMs);
        s.state = "launching";
        s.stopReason = null;
        s.exception = null;
        s.exitCode = null;
        stats.launches++;
      } else if (action === "detach" ||
          action === "terminate") {
        if (s.state === "idle" ||
            s.state === "terminated")
          return invalid("bad-state:" + s.state,
            action, raw.nowMs);
        // Host confirms termination; until then the
        // session stays in its state, named pending.
        s.pendingTerminate = action;
      } else if (action === "remove") {
        if (s.state !== "idle" &&
            s.state !== "terminated")
          return invalid("bad-state:" + s.state,
            action, raw.nowMs);
        sessions.splice(sessions.indexOf(s), 1);
        delete byId[s.id];
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        action: action, state: s.state,
        intents: [{ type: "debug-session",
          sessionId: s.id, action: action,
          state: s.state,
          program: action === "launch"
            ? s.config.program : null,
          stopOnEntry: s.config.stopOnEntry,
          envNames: s.config.envNames.slice(),
          atMs: num(raw.nowMs) }] };
    }
    // control: returns the control.
    function control(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s || !CONTROLS[raw.action])
        return invalid("bad-control", raw.action,
          raw.nowMs);
      var action = raw.action;
      var needsPaused = action !== "pause" &&
        action !== "restart";
      if (needsPaused && s.state !== "paused")
        return invalid("bad-state:" + s.state, action,
          raw.nowMs);
      if (action === "pause" && s.state !== "running")
        return invalid("bad-state:" + s.state, action,
          raw.nowMs);
      if (action === "restart" &&
          s.state !== "paused" && s.state !== "running")
        return invalid("bad-state:" + s.state, action,
          raw.nowMs);
      var loc = null;
      if (action === "run-to-cursor") {
        loc = cleanLocation(raw);
        if (!loc)
          return invalid("bad-location", raw.path,
            raw.nowMs);
      }
      if (action !== "pause") {
        s.state = "running";
        s.stopReason = null;
        s.exception = null;
        s.watches.forEach(function (w) {
          w.stale = true;
        });
      }
      stats.controls++;
      return { ok: true, sessionId: s.id,
        action: action, state: s.state,
        intents: [{ type: "debug-control",
          sessionId: s.id, action: action,
          threadId: raw.threadId !== undefined
            ? raw.threadId : s.activeThreadId,
          path: loc ? loc.path : null,
          line: loc ? loc.line : null,
          atMs: num(raw.nowMs) }] };
    }
    // breakpointAction: returns the breakpoint action.
    function breakpointAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      var bp = breakpointOf(s, raw.breakpointId ||
        raw.id);
      if (action === "add" || action === "update") {
        var cleaned = cleanBreakpoint(raw);
        if (!cleaned)
          return invalid("bad-breakpoint", raw.id,
            raw.nowMs);
        if (!bp && s.breakpoints.length >=
            MAX_BREAKPOINTS)
          return invalid("breakpoints-full", raw.id,
            raw.nowMs);
        if (bp)
          s.breakpoints[s.breakpoints.indexOf(bp)] =
            cleaned;
        else s.breakpoints.push(cleaned);
        bp = cleaned;
      } else if (!bp) {
        return invalid("bad-breakpoint",
          raw.breakpointId, raw.nowMs);
      } else if (action === "remove") {
        s.breakpoints.splice(
          s.breakpoints.indexOf(bp), 1);
      } else if (action === "toggle") {
        bp.enabled = !bp.enabled;
      } else if (action === "enable") {
        bp.enabled = true;
      } else if (action === "disable") {
        bp.enabled = false;
      } else return invalid("bad-action", action,
        raw.nowMs);
      stats.breakpoints++;
      return { ok: true, sessionId: s.id,
        breakpointId: bp.id, action: action,
        enabled: bp.enabled,
        intents: [{ type: "debug-breakpoint",
          sessionId: s.id, breakpointId: bp.id,
          action: action, kind: bp.kind,
          path: bp.path, line: bp.line,
          target: bp.target, enabled: bp.enabled,
          condition: bp.condition,
          logMessage: bp.logMessage,
          atMs: num(raw.nowMs) }] };
    }
    // threadOf: returns the thread of.
    function threadOf(s, threadId) {
      var found = null;
      s.threads.forEach(function (t) {
        if (t.id === threadId) found = t;
      });
      return found;
    }
    // cleanFrames: returns the clean frames.
    function cleanFrames(rawFrames) {
      var frames = [];
      (Array.isArray(rawFrames)
        ? rawFrames : []).slice(0, MAX_FRAMES)
        .forEach(function (raw, i) {
          raw = isObj(raw) ? raw : {};
          var loc = cleanLocation(raw);
          frames.push({
            id: typeof raw.id === "string" ||
              typeof raw.id === "number"
              ? raw.id : i,
            name: cleanText(raw.name, 128) ||
              "(unknown)",
            path: loc ? loc.path : null,
            line: loc ? loc.line : null,
            col: loc ? loc.col : null,
            scopes: [] });
        });
      return frames;
    }
    // Host -> model. Every event is validated
    // against the state machine; a reply to an
    // unknown/expired request is stale, dropped.
    function applyHostEvent(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var event = raw.event;
      if (event === "started") {
        if (s.state !== "launching")
          return invalid("bad-state:" + s.state,
            event, raw.nowMs);
        s.state = s.config.stopOnEntry
          ? "paused" : "running";
        s.stopReason = s.config.stopOnEntry
          ? "entry" : null;
      } else if (event === "stopped") {
        if (s.state !== "running" &&
            s.state !== "launching" &&
            s.state !== "paused")
          return invalid("bad-state:" + s.state,
            event, raw.nowMs);
        if (!STOP_REASONS[raw.reason])
          return invalid("bad-reason", raw.reason,
            raw.nowMs);
        s.state = "paused";
        s.stopReason = raw.reason;
        s.exception = raw.reason === "exception"
          ? cleanText(raw.exception, 512) || null
          : null;
        if (Array.isArray(raw.threads)) {
          s.threads = raw.threads.slice(0,
            MAX_THREADS).map(function (t) {
            t = isObj(t) ? t : {};
            return { id: t.id,
              name: cleanText(t.name, 64) ||
                String(t.id),
              frames: cleanFrames(t.frames) };
          }).filter(function (t) {
            return typeof t.id === "string" ||
              typeof t.id === "number";
          });
        }
        if (raw.threadId !== undefined &&
            threadOf(s, raw.threadId))
          s.activeThreadId = raw.threadId;
        else if (s.threads.length &&
            !threadOf(s, s.activeThreadId))
          s.activeThreadId = s.threads[0].id;
        var active = threadOf(s, s.activeThreadId);
        s.activeFrameId = active && active.frames.length
          ? active.frames[0].id : null;
        (Array.isArray(raw.hitBreakpointIds)
          ? raw.hitBreakpointIds : [])
          .forEach(function (id) {
            var bp = breakpointOf(s, id);
            if (bp) bp.hitCount++;
          });
        s.watches.forEach(function (w) {
          w.stale = true;
        });
      } else if (event === "continued") {
        if (s.state !== "paused")
          return invalid("bad-state:" + s.state,
            event, raw.nowMs);
        s.state = "running";
        s.stopReason = null;
      } else if (event === "terminated" ||
          event === "exited") {
        s.state = "terminated";
        s.exitCode = num(raw.exitCode) === null
          ? null : Math.floor(raw.exitCode);
        s.threads = [];
        s.activeThreadId = null;
        s.activeFrameId = null;
        s.pending = Object.create(null);
        s.pendingTerminate = null;
      } else if (event === "breakpoint-verified") {
        var bp = breakpointOf(s, raw.breakpointId);
        if (!bp)
          return invalid("bad-breakpoint",
            raw.breakpointId, raw.nowMs);
        bp.verified = raw.verified !== false;
        if (num(raw.line) !== null && raw.line >= 1)
          bp.line = Math.floor(raw.line);
      } else if (event === "evaluate-result" ||
          event === "variables-result") {
        var req = s.pending[raw.requestId];
        if (!req) {
          stats.stale++;
          return { ok: true, sessionId: s.id,
            stale: true, requestId: raw.requestId,
            intents: [] };
        }
        delete s.pending[raw.requestId];
        if (req.watchId) {
          var watch = watchOf(s, req.watchId);
          if (watch) {
            watch.value = raw.error ? null
              : cleanText(String(
                  raw.value === undefined ? ""
                    : raw.value), 512);
            watch.error = raw.error
              ? cleanText(raw.error, 256) : null;
            watch.stale = false;
          }
        }
        return { ok: true, sessionId: s.id,
          requestId: raw.requestId,
          value: raw.error ? null : raw.value,
          variables: event === "variables-result"
            ? cleanVariables(raw.variables) : null,
          intents: [] };
      } else return invalid("bad-event", event,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        event: event, state: s.state,
        stopReason: s.stopReason, intents: [] };
    }
    // cleanVariables: returns the clean variables.
    function cleanVariables(rawVars) {
      var out = [];
      var budget = { left: MAX_VARS };
      // walk: walks the entry tree depth-first.
      function walk(list, depth) {
        var result = [];
        (Array.isArray(list) ? list : [])
          .forEach(function (raw) {
            if (budget.left <= 0 || depth > 16)
              return;
            budget.left--;
            raw = isObj(raw) ? raw : {};
            result.push({
              name: cleanText(raw.name, 128) ||
                "(unnamed)",
              value: cleanText(String(
                raw.value === undefined ? ""
                  : raw.value), 512),
              varKind: cleanText(raw.varKind, 64) ||
                null,
              expandable: Array.isArray(raw.children) &&
                raw.children.length > 0,
              children: walk(raw.children,
                depth + 1) });
          });
        return result;
      }
      out = walk(rawVars, 0);
      return out;
    }
    // nextRequestId: returns the next request id.
    function nextRequestId(s) {
      return "req-" + (s.nextRequest++);
    }
    // evaluate: evaluates the current state or expression.
    function evaluate(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var expression = cleanText(raw.expression, 256);
      var watch = raw.watchId
        ? watchOf(s, raw.watchId) : null;
      if (raw.watchId && !watch)
        return invalid("bad-watch", raw.watchId,
          raw.nowMs);
      if (watch) expression = watch.expression;
      if (!expression)
        return invalid("bad-expression", null,
          raw.nowMs);
      if (s.state !== "paused")
        return invalid("bad-state:" + s.state,
          "evaluate", raw.nowMs);
      if (Object.keys(s.pending).length >=
          MAX_PENDING)
        return invalid("pending-full", s.id,
          raw.nowMs);
      var requestId = nextRequestId(s);
      s.pending[requestId] = {
        kind: "evaluate",
        watchId: watch ? watch.id : null,
        expression: expression,
        atMs: num(raw.nowMs) };
      stats.evaluations++;
      return { ok: true, sessionId: s.id,
        requestId: requestId,
        intents: [{ type: "debug-evaluate",
          sessionId: s.id, requestId: requestId,
          expression: expression,
          watchId: watch ? watch.id : null,
          frameId: s.activeFrameId,
          atMs: num(raw.nowMs) }] };
    }
    // watchAction: watches the action.
    function watchAction(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      var watch = watchOf(s, raw.watchId || raw.id);
      if (action === "add" || action === "update") {
        var cleaned = cleanWatch(raw);
        if (!cleaned)
          return invalid("bad-watch", raw.id,
            raw.nowMs);
        if (!watch && s.watches.length >= MAX_WATCHES)
          return invalid("watches-full", raw.id,
            raw.nowMs);
        if (watch)
          s.watches[s.watches.indexOf(watch)] =
            cleaned;
        else s.watches.push(cleaned);
        watch = cleaned;
      } else if (!watch) {
        return invalid("bad-watch", raw.watchId,
          raw.nowMs);
      } else if (action === "remove") {
        s.watches.splice(s.watches.indexOf(watch), 1);
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        watchId: watch.id, action: action,
        intents: [{ type: "debug-inspect",
          sessionId: s.id, action: "watch-" + action,
          threadId: s.activeThreadId,
          frameId: s.activeFrameId, requestId: null,
          watchId: watch.id,
          expression: watch.expression,
          atMs: num(raw.nowMs) }] };
    }
    // inspect: inspects.
    function inspect(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      if (!s) return invalid("bad-session",
        raw.sessionId, raw.nowMs);
      var action = raw.action;
      if (action === "select-thread") {
        var thread = threadOf(s, raw.threadId);
        if (!thread)
          return invalid("bad-thread", raw.threadId,
            raw.nowMs);
        s.activeThreadId = thread.id;
        s.activeFrameId = thread.frames.length
          ? thread.frames[0].id : null;
      } else if (action === "select-frame") {
        var active = threadOf(s, s.activeThreadId);
        var frame = null;
        if (active) active.frames.forEach(function (f) {
          if (f.id === raw.frameId) frame = f;
        });
        if (!frame)
          return invalid("bad-frame", raw.frameId,
            raw.nowMs);
        s.activeFrameId = frame.id;
        s.watches.forEach(function (w) {
          w.stale = true;
        });
      } else if (action === "variables") {
        if (s.state !== "paused")
          return invalid("bad-state:" + s.state,
            action, raw.nowMs);
        if (Object.keys(s.pending).length >=
            MAX_PENDING)
          return invalid("pending-full", s.id,
            raw.nowMs);
        var requestId = nextRequestId(s);
        s.pending[requestId] = { kind: "variables",
          frameId: s.activeFrameId,
          atMs: num(raw.nowMs) };
        return { ok: true, sessionId: s.id,
          requestId: requestId,
          intents: [{ type: "debug-inspect",
            sessionId: s.id, action: action,
            threadId: s.activeThreadId,
            frameId: s.activeFrameId,
            requestId: requestId,
            atMs: num(raw.nowMs) }] };
      } else return invalid("bad-action", action,
        raw.nowMs);
      return { ok: true, sessionId: s.id,
        action: action,
        activeThreadId: s.activeThreadId,
        activeFrameId: s.activeFrameId,
        intents: [{ type: "debug-inspect",
          sessionId: s.id, action: action,
          threadId: s.activeThreadId,
          frameId: s.activeFrameId, requestId: null,
          atMs: num(raw.nowMs) }] };
    }
    // Caller clock expires pending host requests;
    // a late reply then reads as stale, by name.
    function tick(raw) {
      raw = isObj(raw) ? raw : {};
      var s = sessionOf(raw);
      var now = num(raw.nowMs);
      if (!s || now === null)
        return invalid("bad-session", raw.sessionId,
          raw.nowMs);
      var expired = [];
      Object.keys(s.pending).forEach(function (id) {
        var req = s.pending[id];
        if (req.atMs !== null &&
            now - req.atMs >= PENDING_MS) {
          expired.push(id);
          delete s.pending[id];
        }
      });
      stats.expired += expired.length;
      return { ok: true, sessionId: s.id,
        expired: expired, intents: [] };
    }
    // sessionView: returns the session view.
    function sessionView(s) {
      return { id: s.id, label: s.label,
        adapter: s.adapter, state: s.state,
        stopReason: s.stopReason,
        exception: s.exception,
        exitCode: s.exitCode,
        pendingTerminate: s.pendingTerminate || null,
        config: clone(s.config),
        activeThreadId: s.activeThreadId,
        activeFrameId: s.activeFrameId,
        threads: clone(s.threads),
        breakpoints: clone(s.breakpoints),
        watches: clone(s.watches),
        pending: Object.keys(s.pending).sort() };
    }

    (Array.isArray(opts.sessions)
      ? opts.sessions : []).forEach(defineSession);

    // view: builds the read-only view of the current state.
    // UI: debugger ui surface descriptor/view.
    function view() {
      return { sessions: sessions.map(sessionView),
        stats: clone(stats) };
    }
    return {
      defineSession: defineSession,
      sessionAction: sessionAction,
      control: control,
      breakpointAction: breakpointAction,
      applyHostEvent: applyHostEvent,
      evaluate: evaluate, watchAction: watchAction,
      inspect: inspect, tick: tick, view: view,
      // descriptor: builds the interface descriptor for the current state.
      // UI: debugger ui surface descriptor/view.
      descriptor: function () {
        var kids = [];
        view().sessions.forEach(function (s) {
          kids.push({ kind: "label",
            label: s.label + ": " + s.state +
              (s.stopReason
                ? " (" + s.stopReason + ")" : "") });
          s.breakpoints.slice(0, 8)
            .forEach(function (b) {
              kids.push({ kind: "button",
                id: "debug:" + s.id + ":" + b.id,
                label: (b.enabled ? "● " : "○ ") +
                  (b.path
                    ? b.path.split("/").pop() + ":" +
                      b.line
                    : b.target),
                icon: "bug", ghost: true });
            });
        });
        if (!kids.length)
          kids.push({ kind: "label",
            label: "No debug sessions" });
        return { kind: "panel", id: "debugger-ui",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sessions: sessions.map(function (s) {
            return { id: s.id, label: s.label,
              adapter: s.adapter,
              config: clone(s.config),
              breakpoints: s.breakpoints.map(
                function (b) {
                  var copy = clone(b);
                  copy.verified = false;
                  return copy;
                }),
              watches: s.watches.map(function (w) {
                return { id: w.id,
                  expression: w.expression };
              }) };
          }), stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.sessions))
          return { ok: false, error: "bad-snapshot" };
        var fresh = createDebuggerUi();
        snap.sessions.slice(0, MAX_SESSIONS)
          .forEach(function (s) {
            if (isObj(s)) fresh.defineSession(s);
          });
        var fs = fresh.snapshot();
        sessions = [];
        byId = Object.create(null);
        fs.sessions.forEach(function (s) {
          defineSession(s);
        });
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true, sessions: sessions.length };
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
  return { createDebuggerUi: createDebuggerUi };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = DebuggerUi;
if (typeof globalThis !== "undefined")
  globalThis.DebuggerUi = DebuggerUi;
