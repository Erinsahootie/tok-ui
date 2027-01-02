// Bluetooth / devices model (rustos UI R49): pure
// JS, ES5. The host owns radios, pairing crypto and
// every link: this model owns adapter/device state
// as host-reported (address, kind, paired/connected/
// trusted/blocked, RSSI, battery, services), the
// discovery scan session, pairing state with a
// numeric-comparison confirmation the user accepts
// or rejects, per-device alias/trust/auto-connect
// preferences, and connect/disconnect/forget intents
// for the host to answer. Pairing secrets never
// enter the model: any input carrying a secret-
// shaped field (pin, passkey, link key, password,
// ...) is refused outright -- the host prompts for
// those itself. The numeric-comparison display code
// is shown to the user by design and is not a
// secret; it expires and never restores. No radio,
// profile or audio claim. Deterministic: callers
// pass nowMs, nothing reads a clock, validation
// never throws, caps explicit. Snapshot keeps
// adapters/devices/preferences; connections restore
// disconnected, discovery and pending pairing never
// restore, a bad restore rolls back. Undo/redo
// covers preferences (alias/trust/auto-connect/
// blocked) and adapter settings.
var BluetoothDevicesModel = (function () {
  var MAX_ADAPTERS = 8, MAX_DEVICES = 256;
  var MAX_SERVICES = 32, MAX_HISTORY = 100;
  var MAX_ID = 64, MAX_NAME = 120;
  var KINDS = ["audio", "headphones", "speaker",
    "keyboard", "mouse", "gamepad", "phone",
    "computer", "printer", "health", "wearable",
    "other"];
  var PAIR_STATES = ["unpaired", "pairing",
    "confirming", "paired", "failed"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "secret", "privatekey", "key",
    "token", "apikey", "credential", "credentials",
    "pin", "passkey", "linkkey", "ltk", "irk",
    "otp", "totp", "seed"];
  var SERVICE_RE =
    /^[0-9a-f]{4}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  // "aa-bb-cc-dd-ee-ff" / "aabbccddeeff" / colon form
  // all normalise to "AA:BB:CC:DD:EE:FF"; else null.
  function normalizeAddress(a) {
    if (typeof a !== "string") return null;
    var hex = a.replace(/[:\-\s]/g, "").toLowerCase();
    if (!/^[0-9a-f]{12}$/.test(hex)) return null;
    var out = [];
    for (var i = 0; i < 12; i += 2)
      out.push(hex.slice(i, i + 2).toUpperCase());
    return out.join(":");
  }
  // validateServices: validates the services.
  function validateServices(raw) {
    if (raw === undefined || raw === null)
      return { services: [] };
    if (!(raw instanceof Array) ||
        raw.length > MAX_SERVICES)
      return { error: "bad-services" };
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var s = clean(raw[i], 64);
      if (!s) return { error: "bad-services" };
      s = s.toLowerCase();
      if (!SERVICE_RE.test(s) &&
          !/^[a-z][a-z0-9\-]{1,40}$/.test(s))
        return { error: "bad-services" };
      if (out.indexOf(s) < 0) out.push(s);
    }
    return { services: out };
  }

  // createBluetooth: creates the bluetooth model with validated state
  // and intents.
  function createBluetooth(opts) {
    opts = opts || {};
    var scanTimeoutMs = clamp(Math.round(
      num(opts.scanTimeoutMs) === null ? 30000 :
        opts.scanTimeoutMs), 5000, 120000);
    var confirmTimeoutMs = clamp(Math.round(
      num(opts.confirmTimeoutMs) === null ? 30000 :
        opts.confirmTimeoutMs), 5000, 120000);
    var adapters = [], devices = [];
    var settings = { discoverable: false,
      discoverableTimeoutMs: 180000, pairable: true };
    var scan = null; // {adapterId, startedMs, deadlineMs}
    var pendingConfirm = null;
    // {address, displayCode, method, deadlineMs}
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            devices: devices.length,
            connected: devices.filter(function (d) {
              return d.connected;
            }).length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // prefsState: returns the prefs state.
    function prefsState() {
      return { settings: clone(settings),
        prefs: devices.map(function (d) {
          return { address: d.address, alias: d.alias,
            trusted: d.trusted, blocked: d.blocked,
            autoConnect: d.autoConnect };
        }) };
    }
    // applyPrefs: applies the prefs.
    function applyPrefs(s) {
      settings = clone(s.settings);
      s.prefs.forEach(function (p) {
        var d = deviceByAddress(p.address);
        if (!d) return;
        d.alias = p.alias; d.trusted = p.trusted;
        d.blocked = p.blocked;
        d.autoConnect = p.autoConnect;
      });
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(prefsState());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // adapterById: returns the adapter by id.
    function adapterById(id) {
      for (var i = 0; i < adapters.length; i++)
        if (adapters[i].id === id) return adapters[i];
      return null;
    }
    // deviceByAddress: returns the device by address.
    function deviceByAddress(address) {
      for (var i = 0; i < devices.length; i++)
        if (devices[i].address === address)
          return devices[i];
      return null;
    }
    // anyPowered: returns the any powered.
    function anyPowered() {
      return adapters.some(function (a) {
        return a.powered;
      });
    }
    // validateAdapter: validates the adapter.
    function validateAdapter(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var id = clean(raw.id, MAX_ID);
      var address = normalizeAddress(raw.address);
      if (!id) return { error: "bad-id" };
      if (!address) return { error: "bad-address" };
      return { adapter: { id: id, address: address,
        name: clean(raw.name, MAX_NAME) || id,
        powered: raw.powered !== false,
        discovering: !!raw.discovering } };
    }
    // validateDevice: validates the device.
    function validateDevice(raw, nowMs, prior) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var address = normalizeAddress(raw.address);
      if (!address) return { error: "bad-address" };
      var kind = raw.kind || (prior && prior.kind) ||
        "other";
      if (!inList(KINDS, kind))
        return { error: "bad-kind" };
      var svc = validateServices(raw.services);
      if (svc.error) return svc;
      var rssi = num(raw.rssi);
      if (rssi !== null && (rssi < -127 || rssi > 20))
        return { error: "bad-rssi" };
      var battery = num(raw.batteryPct);
      if (battery !== null &&
          (battery < 0 || battery > 100))
        return { error: "bad-battery" };
      var pairState = raw.pairState ||
        (raw.paired ? "paired" :
          (prior ? prior.pairState : "unpaired"));
      if (!inList(PAIR_STATES, pairState))
        return { error: "bad-pair-state" };
      var now = Math.round(num(nowMs) || 0);
      return { device: { address: address,
        name: clean(raw.name, MAX_NAME) ||
          (prior && prior.name) || address,
        alias: prior ? prior.alias :
          clean(raw.alias, MAX_NAME),
        kind: kind,
        adapterId: clean(raw.adapterId, MAX_ID) ||
          (prior && prior.adapterId) || null,
        pairState: pairState,
        paired: pairState === "paired",
        connected: !!raw.connected &&
          pairState === "paired",
        trusted: prior ? prior.trusted : !!raw.trusted,
        blocked: prior ? prior.blocked : !!raw.blocked,
        autoConnect: prior ? prior.autoConnect :
          raw.autoConnect !== false,
        rssi: rssi === null ?
          (prior ? prior.rssi : null) : Math.round(rssi),
        batteryPct: battery === null ?
          (prior ? prior.batteryPct : null) :
          Math.round(battery),
        services: raw.services === undefined && prior ?
          prior.services.slice(0) : svc.services,
        firstSeenMs: prior ? prior.firstSeenMs :
          Math.round(num(raw.firstSeenMs) === null ?
            now : raw.firstSeenMs),
        lastSeenMs: now,
        lastConnectedMs: raw.connected ? now :
          (prior ? prior.lastConnectedMs : null),
        pairError: clean(raw.pairError, 200) ||
          (pairState === "failed" && prior ?
            prior.pairError : null) } };
    }
    // deviceView: returns the device view.
    function deviceView(d, nowMs) {
      var v = clone(d);
      v.displayName = d.alias || d.name;
      v.signalPct = d.rssi === null ? null :
        clamp(Math.round((d.rssi + 100) * 2), 0, 100);
      v.batteryLow = d.batteryPct !== null &&
        d.batteryPct <= 15;
      v.seenAgeMs = num(nowMs) === null ? null :
        Math.max(0, Math.round(nowMs) - d.lastSeenMs);
      v.stale = !d.connected && !d.paired &&
        v.seenAgeMs !== null && v.seenAgeMs > 300000;
      return v;
    }
    // expireScan: scans the expire.
    function expireScan(nowMs) {
      if (scan && num(nowMs) !== null &&
          nowMs >= scan.deadlineMs) {
        var a = adapterById(scan.adapterId);
        if (a) a.discovering = false;
        scan = null;
        emit("scan-expired", null);
        return true;
      }
      return false;
    }
    // expireConfirm: confirms the expire.
    function expireConfirm(nowMs) {
      if (pendingConfirm && num(nowMs) !== null &&
          nowMs >= pendingConfirm.deadlineMs) {
        var d = deviceByAddress(pendingConfirm.address);
        if (d && d.pairState === "confirming") {
          d.pairState = "failed";
          d.paired = false;
          d.pairError = "confirmation-expired";
        }
        pendingConfirm = null;
        emit("pair-confirm-expired", d && d.address);
        return true;
      }
      return false;
    }

    var model = {
      // reportAdapters: reports the adapters.
      reportAdapters: function (rawList, nowMs) {
        if (!(rawList instanceof Array) ||
            rawList.length > MAX_ADAPTERS)
          return { ok: false, error: "bad-adapters" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var v = validateAdapter(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error,
              index: i };
          if (seen[v.adapter.id])
            return { ok: false, error: "duplicate-id",
              index: i };
          seen[v.adapter.id] = true;
          next.push(v.adapter);
        }
        adapters = next;
        if (!anyPowered()) {
          scan = null;
          devices.forEach(function (d) {
            d.connected = false;
          });
        }
        emit("adapters", null);
        return { ok: true,
          adapters: model.adapters() };
      },
      // adapters: returns the adapters.
      adapters: function () { return clone(adapters); },
      // Host discovery report: merges by address,
      // preferences (alias/trust/blocked/auto-connect)
      // survive re-reports. Blocked devices are kept
      // (so the block is remembered) but flagged.
      reportDevices: function (rawList, nowMs) {
        if (!(rawList instanceof Array) ||
            rawList.length > MAX_DEVICES)
          return { ok: false, error: "bad-devices" };
        var staged = devices.slice(0), added = 0;
        for (var i = 0; i < rawList.length; i++) {
          var address = rawList[i] &&
            normalizeAddress(rawList[i].address);
          var prior = null;
          for (var j = 0; j < staged.length; j++)
            if (staged[j].address === address)
              prior = staged[j];
          var v = validateDevice(rawList[i], nowMs,
            prior);
          if (v.error)
            return { ok: false, error: v.error,
              index: i };
          if (prior) {
            staged[staged.indexOf(prior)] = v.device;
          } else {
            if (staged.length >= MAX_DEVICES)
              return { ok: false, error: "devices-full",
                index: i };
            staged.push(v.device);
            added++;
          }
        }
        devices = staged;
        emit("devices", null);
        return { ok: true, added: added,
          devices: model.devices(nowMs) };
      },
      // devices: returns the devices.
      devices: function (nowMs, filter) {
        expireScan(nowMs);
        expireConfirm(nowMs);
        var list = devices.slice(0);
        if (filter && filter.pairedOnly)
          list = list.filter(function (d) {
            return d.paired;
          });
        if (filter && filter.connectedOnly)
          list = list.filter(function (d) {
            return d.connected;
          });
        if (filter && filter.kind)
          list = list.filter(function (d) {
            return d.kind === filter.kind;
          });
        // Connected first, then paired, then strongest
        // signal, then name: deterministic.
        list.sort(function (a, b) {
          if (a.connected !== b.connected)
            return a.connected ? -1 : 1;
          if (a.paired !== b.paired)
            return a.paired ? -1 : 1;
          var ra = a.rssi === null ? -999 : a.rssi;
          var rb = b.rssi === null ? -999 : b.rssi;
          if (ra !== rb) return rb - ra;
          var na = a.alias || a.name;
          var nb = b.alias || b.name;
          return na < nb ? -1 : (na > nb ? 1 : 0);
        });
        return list.map(function (d) {
          return deviceView(d, nowMs);
        });
      },
      // device: returns the device.
      device: function (address, nowMs) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        return d ? deviceView(d, nowMs) : null;
      },
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var next = clone(settings);
        if (patch.discoverable !== undefined)
          next.discoverable = !!patch.discoverable;
        if (patch.pairable !== undefined)
          next.pairable = !!patch.pairable;
        if (patch.discoverableTimeoutMs !== undefined) {
          var t = num(patch.discoverableTimeoutMs);
          if (t === null || t < 0 || t > 3600000)
            return { ok: false, error: "bad-timeout" };
          next.discoverableTimeoutMs = Math.round(t);
        }
        pushUndo();
        settings = next;
        emit("settings", null);
        return { ok: true, settings: clone(settings),
          intent: { type: "bluetooth-settings",
            settings: clone(settings) } };
      },
      // requestPower: requests the power.
      requestPower: function (adapterId, powered) {
        var a = adapterById(clean(adapterId, MAX_ID) ||
          "");
        if (!a) return { ok: false,
          error: "unknown-adapter" };
        return { ok: true, intent: {
          type: "bluetooth-power", adapterId: a.id,
          powered: !!powered } };
      },
      // requestScan: requests the scan.
      requestScan: function (nowMs, adapterId) {
        expireScan(nowMs);
        if (!anyPowered())
          return { ok: false, error: "adapter-off" };
        if (scan)
          return { ok: false, error: "already-scanning",
            deadlineMs: scan.deadlineMs };
        var a = adapterId ?
          adapterById(clean(adapterId, MAX_ID) || "") :
          adapters.filter(function (x) {
            return x.powered;
          })[0];
        if (!a || !a.powered)
          return { ok: false, error: "adapter-off" };
        var now = Math.round(num(nowMs) || 0);
        scan = { adapterId: a.id, startedMs: now,
          deadlineMs: now + scanTimeoutMs };
        a.discovering = true;
        emit("scan", a.id);
        return { ok: true, scan: clone(scan),
          intent: { type: "bluetooth-scan",
            adapterId: a.id,
            timeoutMs: scanTimeoutMs } };
      },
      // stopScan: stops the scan.
      stopScan: function () {
        if (!scan)
          return { ok: false, error: "not-scanning" };
        var a = adapterById(scan.adapterId);
        if (a) a.discovering = false;
        var id = scan.adapterId;
        scan = null;
        emit("scan-stop", id);
        return { ok: true, intent: {
          type: "bluetooth-scan-stop", adapterId: id } };
      },
      // scanState: scans the state.
      scanState: function (nowMs) {
        expireScan(nowMs);
        return scan ? clone(scan) : null;
      },
      // Pairing: model marks pairing + intent; host
      // reports back either a confirmation request
      // (numeric comparison) or a final result.
      requestPair: function (address, nowMs) {
        expireConfirm(nowMs);
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!anyPowered())
          return { ok: false, error: "adapter-off" };
        if (!settings.pairable)
          return { ok: false, error: "not-pairable" };
        if (d.blocked)
          return { ok: false, error: "device-blocked" };
        if (d.paired)
          return { ok: false, error: "already-paired" };
        if (d.pairState === "pairing" ||
            d.pairState === "confirming")
          return { ok: false, error: "already-pairing" };
        d.pairState = "pairing";
        d.pairError = null;
        emit("pair", d.address);
        return { ok: true,
          device: deviceView(d, nowMs),
          intent: { type: "bluetooth-pair",
            address: d.address } };
      },
      // reportPairConfirm: reports the pair confirm.
      reportPairConfirm: function (address, raw,
          nowMs) {
        raw = raw || {};
        var secret = secretFieldIn(raw);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (d.pairState !== "pairing")
          return { ok: false, error: "not-pairing" };
        var method = raw.method || "numeric-comparison";
        if (!inList(["numeric-comparison",
            "just-works"], method))
          return { ok: false, error: "bad-method" };
        var code = null;
        if (method === "numeric-comparison") {
          code = clean(raw.displayCode, 6);
          if (!code || !/^[0-9]{6}$/.test(code))
            return { ok: false,
              error: "bad-display-code" };
        }
        var now = Math.round(num(nowMs) || 0);
        d.pairState = "confirming";
        pendingConfirm = { address: d.address,
          displayCode: code, method: method,
          deadlineMs: now + confirmTimeoutMs };
        emit("pair-confirm", d.address);
        return { ok: true,
          confirmation: clone(pendingConfirm) };
      },
      // pendingConfirmation: returns the pending confirmation.
      pendingConfirmation: function (nowMs) {
        expireConfirm(nowMs);
        return pendingConfirm ?
          clone(pendingConfirm) : null;
      },
      // confirmPairing: confirms the pairing.
      confirmPairing: function (accept, nowMs) {
        expireConfirm(nowMs);
        if (!pendingConfirm)
          return { ok: false,
            error: "no-pending-confirmation" };
        var d = deviceByAddress(pendingConfirm.address);
        var address = pendingConfirm.address;
        pendingConfirm = null;
        if (d && !accept) {
          d.pairState = "failed";
          d.pairError = "rejected-by-user";
        }
        emit("pair-confirm-answer", address);
        return { ok: true, intent: {
          type: "bluetooth-pair-confirm",
          address: address, accept: !!accept } };
      },
      // reportPairResult: reports the pair result.
      reportPairResult: function (address, result,
          nowMs) {
        result = result || {};
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (pendingConfirm &&
            pendingConfirm.address === d.address)
          pendingConfirm = null;
        if (result.ok) {
          d.pairState = "paired";
          d.paired = true;
          d.pairError = null;
          if (result.trusted !== undefined)
            d.trusted = !!result.trusted;
        } else {
          d.pairState = "failed";
          d.paired = false;
          d.connected = false;
          d.pairError = clean(result.error, 200) ||
            "pairing-failed";
        }
        emit("pair-result", d.address);
        return { ok: true,
          device: deviceView(d, nowMs) };
      },
      // requestConnect: requests the connect.
      requestConnect: function (address) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!anyPowered())
          return { ok: false, error: "adapter-off" };
        if (d.blocked)
          return { ok: false, error: "device-blocked" };
        if (!d.paired)
          return { ok: false, error: "not-paired" };
        if (d.connected)
          return { ok: false,
            error: "already-connected" };
        return { ok: true, intent: {
          type: "bluetooth-connect",
          address: d.address } };
      },
      // requestDisconnect: requests the disconnect.
      requestDisconnect: function (address) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!d.connected)
          return { ok: false, error: "not-connected" };
        return { ok: true, intent: {
          type: "bluetooth-disconnect",
          address: d.address } };
      },
      // reportConnection: reports the connection.
      reportConnection: function (address, connected,
          nowMs) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        d.connected = !!connected && d.paired;
        if (d.connected) {
          d.lastConnectedMs =
            Math.round(num(nowMs) || 0);
          d.lastSeenMs = d.lastConnectedMs;
        }
        emit("connection", d.address);
        return { ok: true,
          device: deviceView(d, nowMs) };
      },
      // Forget removes the device record entirely;
      // confirmed because it destroys the bond record
      // the host holds.
      requestForget: function (address, opts) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!opts || opts.confirmed !== true)
          return { ok: false,
            error: "confirm-required" };
        devices = devices.filter(function (x) {
          return x.address !== d.address;
        });
        if (pendingConfirm &&
            pendingConfirm.address === d.address)
          pendingConfirm = null;
        emit("forget", d.address);
        return { ok: true, intent: {
          type: "bluetooth-forget",
          address: d.address } };
      },
      // setPreference: sets the preference.
      setPreference: function (address, patch) {
        var d = deviceByAddress(
          normalizeAddress(address) || "");
        if (!d) return { ok: false,
          error: "unknown-device" };
        if (!patch || typeof patch !== "object")
          return { ok: false, error: "not-an-object" };
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var alias = d.alias;
        if (patch.alias !== undefined)
          alias = patch.alias === null ? null :
            clean(patch.alias, MAX_NAME);
        if (patch.alias !== undefined &&
            patch.alias !== null && !alias)
          return { ok: false, error: "bad-alias" };
        pushUndo();
        d.alias = alias;
        if (patch.trusted !== undefined)
          d.trusted = !!patch.trusted;
        if (patch.autoConnect !== undefined)
          d.autoConnect = !!patch.autoConnect;
        if (patch.blocked !== undefined) {
          d.blocked = !!patch.blocked;
          if (d.blocked) d.connected = false;
        }
        emit("preference", d.address);
        return { ok: true, device: deviceView(d),
          intent: { type: "bluetooth-preference",
            address: d.address, alias: d.alias,
            trusted: d.trusted, blocked: d.blocked,
            autoConnect: d.autoConnect } };
      },
      // Paired + auto-connect + not blocked + not
      // already connected: what the host should try
      // when an adapter powers on.
      autoConnectPlan: function () {
        if (!anyPowered()) return [];
        return devices.filter(function (d) {
          return d.paired && d.autoConnect &&
            !d.blocked && !d.connected;
        }).map(function (d) { return d.address; });
      },
      // pruneStale: returns the prune stale.
      pruneStale: function (nowMs, maxAgeMs) {
        var now = Math.round(num(nowMs) || 0);
        var maxAge = clamp(Math.round(
          num(maxAgeMs) === null ? 300000 : maxAgeMs),
          0, 86400000);
        var before = devices.length;
        devices = devices.filter(function (d) {
          return d.paired || d.connected ||
            now - d.lastSeenMs <= maxAge;
        });
        emit("prune", null);
        return { ok: true,
          removed: before - devices.length };
      },
      // health: returns a health summary of the model state.
      health: function (nowMs) {
        expireScan(nowMs);
        expireConfirm(nowMs);
        var lowBattery = devices.filter(function (d) {
          return d.batteryPct !== null &&
            d.batteryPct <= 15;
        }).map(function (d) { return d.address; });
        var failed = devices.filter(function (d) {
          return d.pairState === "failed";
        }).map(function (d) { return d.address; });
        var score = 100 -
          (anyPowered() ? 0 : 40) -
          lowBattery.length * 5 - failed.length * 10;
        return { score: clamp(Math.round(score), 0, 100),
          adapters: adapters.length,
          poweredAdapters: adapters.filter(function (a) {
            return a.powered;
          }).length,
          devices: devices.length,
          paired: devices.filter(function (d) {
            return d.paired;
          }).length,
          connected: devices.filter(function (d) {
            return d.connected;
          }).length,
          scanning: !!scan,
          lowBattery: lowBattery,
          pairFailed: failed };
      },
      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { health: model.health(nowMs),
          settings: clone(settings) };
      },
      // view: builds the read-only view of the current state.
      // UI: bluetooth devices surface descriptor/view.
      view: function (nowMs) {
        return { adapters: model.adapters(),
          devices: model.devices(nowMs),
          settings: clone(settings),
          scan: model.scanState(nowMs),
          confirmation: model.pendingConfirmation(nowMs),
          health: model.health(nowMs),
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
        redoStack.push(prefsState());
        applyPrefs(undoStack.pop());
        emit("undo", null);
        return { ok: true, settings: clone(settings) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(prefsState());
        applyPrefs(redoStack.pop());
        emit("redo", null);
        return { ok: true, settings: clone(settings) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { adapters: adapters.map(function (a) {
            var c = clone(a);
            c.discovering = false;
            return c;
          }),
          devices: devices.map(function (d) {
            var c = clone(d);
            c.connected = false;
            if (c.pairState === "pairing" ||
                c.pairState === "confirming") {
              c.pairState = c.paired ? "paired" :
                "unpaired";
            }
            return c;
          }),
          settings: clone(settings),
          scanTimeoutMs: scanTimeoutMs,
          confirmTimeoutMs: confirmTimeoutMs };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.adapters instanceof Array) ||
            !(snap.devices instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        if (snap.adapters.length > MAX_ADAPTERS)
          errors.push("too-many-adapters");
        if (snap.devices.length > MAX_DEVICES)
          errors.push("devices-full");
        var nextAdapters = [], seenAdapters = {};
        snap.adapters.slice(0, MAX_ADAPTERS).forEach(
          function (raw, i) {
            var v = validateAdapter(raw);
            if (v.error) {
              errors.push(v.error + ":adapter:" + i);
              return;
            }
            if (seenAdapters[v.adapter.id]) {
              errors.push("duplicate-id:adapter:" + i);
              return;
            }
            seenAdapters[v.adapter.id] = true;
            v.adapter.discovering = false;
            nextAdapters.push(v.adapter);
          });
        var nextDevices = [], seenDevices = {};
        snap.devices.slice(0, MAX_DEVICES).forEach(
          function (raw, i) {
            var v = validateDevice(raw,
              raw && num(raw.lastSeenMs) !== null ?
                raw.lastSeenMs : nowMs, null);
            if (v.error) {
              errors.push(v.error + ":device:" + i);
              return;
            }
            if (seenDevices[v.device.address]) {
              errors.push("duplicate-address:device:" + i);
              return;
            }
            seenDevices[v.device.address] = true;
            // Live state never restores as live.
            v.device.connected = false;
            if (v.device.pairState === "pairing" ||
                v.device.pairState === "confirming") {
              v.device.pairState = v.device.paired ?
                "paired" : "unpaired";
              v.device.paired =
                v.device.pairState === "paired";
            }
            v.device.alias = clean(raw.alias, MAX_NAME);
            v.device.trusted = !!raw.trusted;
            v.device.blocked = !!raw.blocked;
            v.device.autoConnect =
              raw.autoConnect !== false;
            v.device.lastConnectedMs =
              num(raw.lastConnectedMs) === null ? null :
                Math.round(raw.lastConnectedMs);
            nextDevices.push(v.device);
          });
        var nextSettings = clone(settings);
        if (snap.settings &&
            typeof snap.settings === "object") {
          var sSecret = secretFieldIn(snap.settings);
          if (sSecret)
            errors.push("secret-field-refused:" +
              sSecret);
          nextSettings = { discoverable:
              !!snap.settings.discoverable,
            discoverableTimeoutMs: clamp(Math.round(
              num(snap.settings.discoverableTimeoutMs) ||
                180000), 0, 3600000),
            pairable: snap.settings.pairable !== false };
        }
        if (errors.length)
          return { ok: false, errors: errors };
        adapters = nextAdapters;
        devices = nextDevices;
        settings = nextSettings;
        scan = null;
        pendingConfirm = null;
        if (num(snap.scanTimeoutMs) !== null)
          scanTimeoutMs = clamp(Math.round(
            snap.scanTimeoutMs), 5000, 120000);
        if (num(snap.confirmTimeoutMs) !== null)
          confirmTimeoutMs = clamp(Math.round(
            snap.confirmTimeoutMs), 5000, 120000);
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

  return { createBluetooth: createBluetooth,
    KINDS: KINDS.slice(0),
    PAIR_STATES: PAIR_STATES.slice(0),
    SECRET_FIELDS: SECRET_FIELDS.slice(0),
    normalizeAddress: normalizeAddress };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = BluetoothDevicesModel;
if (typeof globalThis !== "undefined")
  globalThis.BluetoothDevicesModel =
    BluetoothDevicesModel;
