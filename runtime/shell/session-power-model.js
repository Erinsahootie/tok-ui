// Lock/session/power model (rustos UI R11): pure JS,
// ES5. Session state decisions only -- this model
// authenticates nobody and powers nothing off.
//
// Honest seams:
//   - No auth claim. The host owns credential checking
//     (PAM, keyring, rustos identity service, ...).
//     Either pass opts.verify(credential) -> boolean
//     and requestUnlock() consults it, or call
//     requestUnlock() with no verifier: it returns a
//     {type:"verify-credential"} intent and the host
//     answers with unlockVerified()/unlockFailed().
//     Credentials are never stored, logged or snapshotted.
//   - Power actions are intents: {type:"power",
//     action:"sleep"|"restart"|"shutdown"|"logout"}.
//     The host performs (or refuses) them.
//   - Deterministic: callers pass nowMs everywhere,
//     nothing reads a clock; tick(nowMs) applies idle
//     and confirm-expiry deadlines.
//
// Rules:
//   - lock() from active -> locked, intent
//     {type:"lock-session"}. Locking while a power
//     confirm is pending cancels the confirm.
//   - Unlock attempts: failures count; the first two
//     are free, then backoff doubles from 1s, capped
//     30s (fail 3 -> 1s, 4 -> 2s, 5 -> 4s, ...).
//     During backoff attempts are refused with
//     retryAt and do not reach the verifier. Success
//     resets the counter. Attempts while not locked
//     are refused ("not-locked").
//   - Idle: idleTimeoutMs (0 = off, else clamped
//     30s..4h), noteActivity(nowMs) resets the clock,
//     tick() at/after the deadline fires once:
//     idleAction "lock" (default) locks, "suspend"
//     emits a sleep power intent and re-arms on next
//     activity. warnBeforeMs (default 30s, < timeout)
//     puts view().idleState at "warning" first so the
//     host can show a countdown. Idle never fires
//     while already locked.
//   - Power: sleep is immediate (also while locked).
//     restart/shutdown/logout need confirmation:
//     requestPower() arms pending {action, expiresAt}
//     for confirmTimeoutMs (default 30s, clamped
//     5s..120s); confirmPower() inside the window
//     emits the intent, cancelPower() drops it, tick()
//     expires it. A second request replaces the first.
//   - Validation never throws; snapshot() holds prefs
//     only (idle timeout/action, confirm timeout) --
//     never lock state or attempt counts, so a restore
//     cannot unlock anything.
var SessionPowerModel = (function () {
  var ACTIONS = { sleep: 1, restart: 1, shutdown: 1,
    logout: 1 };
  var CONFIRM_ACTIONS = { restart: 1, shutdown: 1,
    logout: 1 };
  // num: returns a finite number value, or null when not a finite
  // number.
  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) ? n : fallback;
  }
  // clamp: clamps a number to an inclusive range.
  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }
  // clampIdle: clamps the idle.
  function clampIdle(v, fallback) {
    var n = num(v, fallback);
    if (n <= 0) return 0;
    return clamp(Math.floor(n), 30000, 4 * 3600000);
  }

  // createSessionPower: creates the session power model with validated
  // state and intents.
  function createSessionPower(opts) {
    opts = opts || {};
    var verify = typeof opts.verify === "function"
      ? opts.verify : null;
    var idleTimeoutMs = clampIdle(opts.idleTimeoutMs,
      5 * 60000);
    var idleAction = opts.idleAction === "suspend"
      ? "suspend" : "lock";
    var warnBeforeMs = clamp(Math.floor(
      num(opts.warnBeforeMs, 30000)), 0, 600000);
    var confirmTimeoutMs = clamp(Math.floor(
      num(opts.confirmTimeoutMs, 30000)), 5000, 120000);

    var locked = !!opts.locked;
    var failures = 0;
    var backoffUntil = 0;    // epoch ms, caller time
    var lastActivity = null; // null until first note/tick
    var idleFired = false;
    var pending = null;      // {action, expiresAt}
    var listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(type, extra) {
      var ev = { type: type, locked: locked };
      if (extra) for (var k in extra) ev[k] = extra[k];
      for (var i = 0; i < listeners.length; i++) {
        try { listeners[i](ev); } catch (e) { /* host bug */ }
      }
    }
    // backoffFor: returns the backoff for.
    function backoffFor(fails) {
      if (fails < 3) return 0;
      return Math.min(30000,
        1000 * Math.pow(2, fails - 3));
    }
    // doLock: locks the do.
    function doLock(now, why) {
      locked = true;
      pending = null;
      emit("lock", { why: why });
      return { ok: true, locked: true,
        intent: { type: "lock-session", why: why } };
    }
    // doUnlock: unlocks the do.
    function doUnlock(now) {
      locked = false;
      failures = 0;
      backoffUntil = 0;
      lastActivity = now;
      idleFired = false;
      emit("unlock", {});
      return { ok: true, locked: false,
        intent: { type: "unlock-session" } };
    }
    // doFail: records a failure for the do.
    function doFail(now) {
      failures++;
      var wait = backoffFor(failures);
      backoffUntil = wait ? now + wait : 0;
      emit("unlock-failed", { failures: failures });
      return { ok: false, reason: "bad-credential",
        failures: failures, retryAt: backoffUntil || null,
        backoffMs: wait };
    }

    var model = {
      // locked: returns the locked.
      locked: function () { return locked; },
      // lock: locks.
      lock: function (nowMs) {
        if (locked)
          return { ok: false, reason: "already-locked" };
        return doLock(num(nowMs, 0), "manual");
      },
      // Host-verifier seam (see header). With a verifier,
      // the credential is checked here and only here;
      // without one, the host checks and answers back.
      requestUnlock: function (credential, nowMs) {
        var now = num(nowMs, 0);
        if (!locked)
          return { ok: false, reason: "not-locked" };
        if (now < backoffUntil)
          return { ok: false, reason: "backoff",
            retryAt: backoffUntil,
            failures: failures };
        if (!verify)
          return { ok: false, reason: "no-verifier",
            intent: { type: "verify-credential" } };
        var ok = false;
        try { ok = !!verify(credential); }
        catch (e) { ok = false; }
        return ok ? doUnlock(now) : doFail(now);
      },
      // unlockVerified: unlocks the verified.
      unlockVerified: function (nowMs) {
        if (!locked)
          return { ok: false, reason: "not-locked" };
        return doUnlock(num(nowMs, 0));
      },
      // unlockFailed: unlocks the failed.
      unlockFailed: function (nowMs) {
        if (!locked)
          return { ok: false, reason: "not-locked" };
        return doFail(num(nowMs, 0));
      },

      // ---- idle
      noteActivity: function (nowMs) {
        lastActivity = num(nowMs, 0);
        idleFired = false;
        return model.view(lastActivity);
      },
      // setIdle: sets the idle.
      setIdle: function (prefs) {
        prefs = prefs || {};
        if (prefs.idleTimeoutMs !== undefined)
          idleTimeoutMs = clampIdle(prefs.idleTimeoutMs,
            idleTimeoutMs);
        if (prefs.idleAction !== undefined)
          idleAction = prefs.idleAction === "suspend"
            ? "suspend" : "lock";
        if (prefs.warnBeforeMs !== undefined)
          warnBeforeMs = clamp(Math.floor(
            num(prefs.warnBeforeMs, warnBeforeMs)),
            0, 600000);
        return model.snapshot();
      },

      // ---- power intents
      requestPower: function (action, nowMs) {
        var now = num(nowMs, 0);
        if (!ACTIONS[action])
          return { ok: false, reason: "bad-action" };
        if (!CONFIRM_ACTIONS[action]) {
          emit("power", { action: action });
          return { ok: true,
            intent: { type: "power", action: action } };
        }
        pending = { action: action,
          expiresAt: now + confirmTimeoutMs };
        emit("power-confirm-pending", { action: action });
        return { ok: true, needsConfirm: true,
          pending: { action: action,
            expiresAt: pending.expiresAt },
          intent: { type: "confirm-power",
            action: action,
            expiresAt: pending.expiresAt } };
      },
      // confirmPower: confirms the power.
      confirmPower: function (nowMs) {
        var now = num(nowMs, 0);
        if (!pending)
          return { ok: false, reason: "no-pending" };
        if (now >= pending.expiresAt) {
          var expired = pending.action;
          pending = null;
          return { ok: false, reason: "confirm-expired",
            action: expired };
        }
        var action = pending.action;
        pending = null;
        emit("power", { action: action });
        return { ok: true,
          intent: { type: "power", action: action } };
      },
      // cancelPower: cancels the power.
      cancelPower: function () {
        if (!pending)
          return { ok: false, reason: "no-pending" };
        var action = pending.action;
        pending = null;
        emit("power-cancel", { action: action });
        return { ok: true, cancelled: action };
      },

      // Apply idle + confirm deadlines at caller time.
      tick: function (nowMs) {
        var now = num(nowMs, 0);
        var intents = [];
        if (lastActivity === null) lastActivity = now;
        if (pending && now >= pending.expiresAt) {
          intents.push({ type: "power-confirm-expired",
            action: pending.action });
          pending = null;
        }
        if (!locked && idleTimeoutMs > 0 && !idleFired &&
            now - lastActivity >= idleTimeoutMs) {
          idleFired = true;
          if (idleAction === "suspend") {
            emit("idle-suspend", {});
            intents.push({ type: "power",
              action: "sleep", why: "idle" });
          } else {
            intents.push(doLock(now, "idle").intent);
          }
        }
        return { intents: intents, view: model.view(now) };
      },

      // view: builds the read-only view of the current state.
      // UI: session power surface descriptor/view.
      view: function (nowMs) {
        var now = num(nowMs,
          lastActivity === null ? 0 : lastActivity);
        var idleMs = lastActivity === null ? 0
          : Math.max(0, now - lastActivity);
        var idleState = locked ? "locked"
          : idleTimeoutMs <= 0 ? "off"
          : idleMs >= idleTimeoutMs ? "due"
          : warnBeforeMs > 0 &&
              idleMs >= idleTimeoutMs - warnBeforeMs
            ? "warning" : "active";
        return {
          locked: locked,
          failures: failures,
          backoffUntil: backoffUntil > now
            ? backoffUntil : null,
          idleState: idleState,
          idleMs: idleMs,
          idleTimeoutMs: idleTimeoutMs,
          idleAction: idleAction,
          pendingPower: pending ? {
            action: pending.action,
            expiresAt: pending.expiresAt } : null
        };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { idleTimeoutMs: idleTimeoutMs,
          idleAction: idleAction,
          warnBeforeMs: warnBeforeMs,
          confirmTimeoutMs: confirmTimeoutMs };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object")
          return { ok: false, reason: "bad-snapshot" };
        model.setIdle(snap);
        if (snap.confirmTimeoutMs !== undefined)
          confirmTimeoutMs = clamp(Math.floor(
            num(snap.confirmTimeoutMs, confirmTimeoutMs)),
            5000, 120000);
        return { ok: true, snapshot: model.snapshot() };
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

  return { createSessionPower: createSessionPower };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SessionPowerModel;
if (typeof globalThis !== "undefined")
  globalThis.SessionPowerModel = SessionPowerModel;
