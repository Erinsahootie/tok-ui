// Network / Wi-Fi / VPN model (rustos UI R47): pure
// JS, ES5. The host owns radios, DHCP, DNS, routes
// and tunnels: it reports interfaces, Wi-Fi scan
// results and connection/VPN state; this model
// validates and caps them, keeps saved-network and
// VPN-profile metadata, picks the default interface
// deterministically (connected, then metric, then
// kind priority), derives data-usage rates from
// counter deltas (resets handled), tracks captive-
// portal / limited / offline connectivity, and emits
// intents for the host seam: scan, connect,
// disconnect, forget, VPN connect/disconnect,
// airplane mode, DNS/proxy settings, diagnostics.
// Credentials never enter the model: any saved
// network, VPN profile, patch or snapshot carrying a
// secret-shaped field (password, passphrase, PSK,
// private key, token, ...) is refused outright, not
// stripped -- the host credential store answers the
// connect intents. No radio, DHCP or tunnel claim.
// Deterministic: callers pass nowMs, nothing reads a
// clock, validation never throws, caps explicit.
// Snapshot keeps saved networks/VPN profiles/
// settings/interfaces; live connections restore
// disconnected + stale (host must re-report), scan
// results and pending actions never restore, a bad
// restore rolls back.
var NetworkWifiVpnModel = (function () {
  var MAX_INTERFACES = 64, MAX_SCAN = 256;
  var MAX_SAVED = 256, MAX_VPNS = 128;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var MAX_SAMPLES = 720, MAX_DIAGNOSTICS = 100;
  var IFACE_KINDS = ["ethernet", "wifi", "cellular",
    "vpn", "loopback", "other"];
  var IFACE_STATES = ["connected", "connecting",
    "disconnected", "disabled", "unavailable"];
  var SECURITY = ["open", "wep", "wpa", "wpa2", "wpa3",
    "wpa2-enterprise", "wpa3-enterprise", "owe"];
  var VPN_PROTOCOLS = ["wireguard", "openvpn", "ipsec",
    "l2tp", "pptp", "other"];
  var VPN_STATES = ["connected", "connecting",
    "disconnected", "failed", "disabled"];
  var CONNECTIVITY = ["online", "limited",
    "captive-portal", "offline", "unknown"];
  var SECRET_FIELDS = ["password", "passwd",
    "passphrase", "psk", "presharedkey", "secret",
    "privatekey", "key", "token", "apikey",
    "credential", "credentials", "pin", "otp",
    "totp", "seed", "certificatepassword"];
  var KIND_PRIORITY = { ethernet: 0, wifi: 1,
    cellular: 2, vpn: 3, other: 4, loopback: 5 };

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
  // validIpv4: reports whether it is valid the ipv4.
  function validIpv4(s) {
    if (typeof s !== "string") return false;
    var parts = s.split(".");
    if (parts.length !== 4) return false;
    for (var i = 0; i < 4; i++) {
      if (!/^(0|[1-9][0-9]{0,2})$/.test(parts[i]))
        return false;
      if (Number(parts[i]) > 255) return false;
    }
    return true;
  }
  // validIpv6: reports whether it is valid the ipv6.
  function validIpv6(s) {
    if (typeof s !== "string" || s.length > 45)
      return false;
    if (!/^[0-9a-fA-F:]+$/.test(s)) return false;
    var halves = s.split("::");
    if (halves.length > 2) return false;
    // groups: returns the groups.
    function groups(part) {
      if (!part) return 0;
      var gs = part.split(":");
      for (var i = 0; i < gs.length; i++)
        if (!/^[0-9a-fA-F]{1,4}$/.test(gs[i])) return -1;
      return gs.length;
    }
    var left = groups(halves[0]);
    if (left < 0) return false;
    if (halves.length === 1) return left === 8;
    var right = groups(halves[1]);
    return right >= 0 && left + right < 8;
  }
  // validIp: reports whether it is valid the ip.
  function validIp(s) {
    return validIpv4(s) || validIpv6(s);
  }
  // validCidr: reports whether it is valid the cidr.
  function validCidr(s) {
    if (typeof s !== "string") return false;
    var at = s.lastIndexOf("/");
    if (at < 0) return validIp(s);
    var ip = s.slice(0, at), bits = s.slice(at + 1);
    if (!/^[0-9]{1,3}$/.test(bits)) return false;
    var n = Number(bits);
    if (validIpv4(ip)) return n <= 32;
    if (validIpv6(ip)) return n <= 128;
    return false;
  }
  // validHostname: reports whether it is valid the hostname.
  function validHostname(s) {
    return typeof s === "string" && s.length <= 253 &&
      /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/
        .test(s);
  }
  // validMac: reports whether it is valid the mac.
  function validMac(s) {
    return typeof s === "string" &&
      /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/.test(s);
  }
  // validSsid: reports whether it is valid the ssid.
  function validSsid(s) {
    // SSIDs are up to 32 bytes; model keeps printable
    // text only, control chars refuse the record.
    return typeof s === "string" && s.length >= 1 &&
      s.length <= 32 && !/[\x00-\x1f\x7f]/.test(s);
  }
  // signalBars: returns the signal bars.
  function signalBars(pct) {
    if (pct === null) return null;
    if (pct >= 80) return 4;
    if (pct >= 60) return 3;
    if (pct >= 40) return 2;
    if (pct >= 20) return 1;
    return 0;
  }

  // createNetwork: creates the network model with validated state and
  // intents.
  function createNetwork(opts) {
    opts = opts || {};
    var settings = {
      wifiEnabled: opts.wifiEnabled !== false,
      airplaneMode: !!opts.airplaneMode,
      vpnKillSwitch: !!opts.vpnKillSwitch,
      autoConnectWifi: opts.autoConnectWifi !== false,
      dnsMode: inList(["auto", "manual"], opts.dnsMode) ?
        opts.dnsMode : "auto",
      dnsServers: [],
      proxyMode: inList(["none", "auto", "manual"],
        opts.proxyMode) ? opts.proxyMode : "none",
      proxyHost: null, proxyPort: null
    };
    var interfaces = [], scan = [], saved = [], vpns = [];
    var connectivity = "unknown";
    var captivePortalUrl = null;
    var usageSamples = [], diagnostics = [];
    var pending = {};   // key -> action
    var stale = true, lastReportMs = null;
    var scanAtMs = null, scanning = false;
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            connectivity: connectivity, stale: stale });
        } catch (e) { /* host listener bug */ }
      }
    }
    // state: returns the current state.
    function state() {
      return { settings: clone(settings),
        saved: clone(saved), vpns: clone(vpns), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      settings = clone(s.settings);
      saved = clone(s.saved);
      vpns = clone(s.vpns);
      seq = Math.max(seq, s.seq || 0);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // ifaceById: returns the iface by id.
    function ifaceById(id) {
      for (var i = 0; i < interfaces.length; i++)
        if (interfaces[i].id === id) return interfaces[i];
      return null;
    }
    // savedById: returns the saved by id.
    function savedById(id) {
      for (var i = 0; i < saved.length; i++)
        if (saved[i].id === id) return saved[i];
      return null;
    }
    // vpnById: returns the vpn by id.
    function vpnById(id) {
      for (var i = 0; i < vpns.length; i++)
        if (vpns[i].id === id) return vpns[i];
      return null;
    }
    // validateInterface: validates the interface.
    function validateInterface(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      if (!id) return { error: "bad-id" };
      var kind = inList(IFACE_KINDS, raw.kind) ?
        raw.kind : "other";
      var ips = [];
      if (raw.ips !== undefined) {
        if (!(raw.ips instanceof Array) || raw.ips.length > 16)
          return { error: "bad-ips" };
        for (var i = 0; i < raw.ips.length; i++) {
          if (!validCidr(raw.ips[i]))
            return { error: "bad-ips" };
          if (ips.indexOf(raw.ips[i]) < 0)
            ips.push(raw.ips[i]);
        }
      }
      if (raw.gateway !== undefined &&
          raw.gateway !== null && !validIp(raw.gateway))
        return { error: "bad-gateway" };
      var dns = [];
      if (raw.dns !== undefined) {
        if (!(raw.dns instanceof Array) || raw.dns.length > 8)
          return { error: "bad-dns" };
        for (var d = 0; d < raw.dns.length; d++) {
          if (!validIp(raw.dns[d]))
            return { error: "bad-dns" };
          if (dns.indexOf(raw.dns[d]) < 0)
            dns.push(raw.dns[d]);
        }
      }
      if (raw.mac !== undefined && raw.mac !== null &&
          !validMac(raw.mac))
        return { error: "bad-mac" };
      var signal = num(raw.signalPct);
      if (raw.signalPct !== undefined &&
          raw.signalPct !== null &&
          (signal === null || signal < 0 || signal > 100))
        return { error: "bad-signal" };
      var rx = num(raw.rxBytes), tx = num(raw.txBytes);
      if ((raw.rxBytes !== undefined && raw.rxBytes !== null &&
            (rx === null || rx < 0)) ||
          (raw.txBytes !== undefined && raw.txBytes !== null &&
            (tx === null || tx < 0)))
        return { error: "bad-counters" };
      return { iface: { id: id,
        name: clean(raw.name, MAX_NAME) || id,
        kind: kind,
        state: inList(IFACE_STATES, raw.state) ?
          raw.state : "disconnected",
        ssid: raw.ssid === undefined || raw.ssid === null ?
          null : (validSsid(raw.ssid) ? raw.ssid : null),
        mac: raw.mac ? raw.mac.toLowerCase() : null,
        ips: ips, gateway: raw.gateway || null, dns: dns,
        signalPct: signal === null ? null :
          Math.round(signal),
        speedMbps: num(raw.speedMbps) === null ? null :
          clamp(Math.round(raw.speedMbps), 0, 1000000),
        metric: clamp(Math.round(num(raw.metric) === null ?
          100 : raw.metric), 0, 100000),
        rxBytes: rx === null ? 0 : Math.round(rx),
        txBytes: tx === null ? 0 : Math.round(tx),
        rxBps: 0, txBps: 0, counterReset: false,
        metered: !!raw.metered } };
    }
    // validateScanEntry: validates the scan entry.
    function validateScanEntry(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      if (!validSsid(raw.ssid)) return { error: "bad-ssid" };
      var security = raw.security || "wpa2";
      if (!inList(SECURITY, security))
        return { error: "bad-security" };
      var signal = num(raw.signalPct);
      if (signal === null || signal < 0 || signal > 100)
        return { error: "bad-signal" };
      var channel = num(raw.channel);
      if (raw.channel !== undefined && raw.channel !== null &&
          (channel === null || channel < 1 || channel > 233))
        return { error: "bad-channel" };
      if (raw.bssid !== undefined && raw.bssid !== null &&
          !validMac(raw.bssid))
        return { error: "bad-bssid" };
      return { entry: { ssid: raw.ssid,
        bssid: raw.bssid ? raw.bssid.toLowerCase() : null,
        security: security,
        signalPct: Math.round(signal),
        band: inList(["2.4", "5", "6"], raw.band) ?
          raw.band : null,
        channel: channel === null ? null :
          Math.round(channel),
        hidden: !!raw.hidden,
        enterprise: security.indexOf("enterprise") >= 0 } };
    }
    // validateSaved: validates the saved.
    function validateSaved(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      if (!validSsid(raw.ssid)) return { error: "bad-ssid" };
      var security = raw.security || "wpa2";
      if (!inList(SECURITY, security))
        return { error: "bad-security" };
      return { network: {
        id: clean(raw.id, MAX_ID) || "wifi" + (++seq),
        ssid: raw.ssid, security: security,
        autoConnect: raw.autoConnect !== false,
        hidden: !!raw.hidden, metered: !!raw.metered,
        priority: clamp(Math.round(num(raw.priority) || 0),
          -100, 100),
        // Identity label for enterprise networks; the
        // credential itself stays in the host store.
        identity: clean(raw.identity, 120) || "",
        lastConnectedMs: num(raw.lastConnectedMs) === null ?
          null : Math.round(raw.lastConnectedMs),
        createdMs: num(raw.createdMs) === null ?
          Math.round(num(nowMs) || 0) :
          Math.round(raw.createdMs) } };
    }
    // validateVpn: validates the vpn.
    function validateVpn(raw, nowMs) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var secret = secretFieldIn(raw);
      if (secret)
        return { error: "secret-field-refused:" + secret };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      var protocol = raw.protocol || "wireguard";
      if (!inList(VPN_PROTOCOLS, protocol))
        return { error: "bad-protocol" };
      var endpoint = clean(raw.endpoint, 253);
      if (endpoint && !validHostname(endpoint) &&
          !validIp(endpoint))
        return { error: "bad-endpoint" };
      var routes = [];
      if (raw.routes !== undefined) {
        if (!(raw.routes instanceof Array) ||
            raw.routes.length > 64)
          return { error: "bad-routes" };
        for (var i = 0; i < raw.routes.length; i++) {
          if (!validCidr(raw.routes[i]))
            return { error: "bad-routes" };
          if (routes.indexOf(raw.routes[i]) < 0)
            routes.push(raw.routes[i]);
        }
      }
      var dns = [];
      if (raw.dns !== undefined) {
        if (!(raw.dns instanceof Array) || raw.dns.length > 8)
          return { error: "bad-dns" };
        for (var d = 0; d < raw.dns.length; d++) {
          if (!validIp(raw.dns[d]))
            return { error: "bad-dns" };
          if (dns.indexOf(raw.dns[d]) < 0)
            dns.push(raw.dns[d]);
        }
      }
      return { vpn: {
        id: clean(raw.id, MAX_ID) || "vpn" + (++seq),
        name: name, protocol: protocol,
        endpoint: endpoint || "",
        port: num(raw.port) === null ? null :
          clamp(Math.round(raw.port), 1, 65535),
        autoConnect: !!raw.autoConnect,
        killSwitch: !!raw.killSwitch,
        splitTunnel: !!raw.splitTunnel,
        routes: routes, dns: dns,
        state: inList(VPN_STATES, raw.state) ?
          raw.state : "disconnected",
        sinceMs: num(raw.sinceMs) === null ? null :
          Math.round(raw.sinceMs),
        lastHandshakeMs: num(raw.lastHandshakeMs) ===
          null ? null : Math.round(raw.lastHandshakeMs),
        rxBytes: Math.round(clamp(num(raw.rxBytes) || 0,
          0, 1125899906842624)),
        txBytes: Math.round(clamp(num(raw.txBytes) || 0,
          0, 1125899906842624)),
        createdMs: num(raw.createdMs) === null ?
          Math.round(num(nowMs) || 0) :
          Math.round(raw.createdMs) } };
    }
    // ifaceView: returns the iface view.
    function ifaceView(i) {
      return { id: i.id, name: i.name, kind: i.kind,
        state: i.state, ssid: i.ssid, mac: i.mac,
        ips: i.ips.slice(0), gateway: i.gateway,
        dns: i.dns.slice(0), signalPct: i.signalPct,
        bars: signalBars(i.signalPct),
        speedMbps: i.speedMbps, metric: i.metric,
        rxBytes: i.rxBytes, txBytes: i.txBytes,
        rxBps: i.rxBps, txBps: i.txBps,
        counterReset: i.counterReset, metered: i.metered,
        pendingAction: pending["iface:" + i.id] || null };
    }
    // savedView: returns the saved view.
    function savedView(n) {
      var connected = interfaces.some(function (i) {
        return i.kind === "wifi" &&
          i.state === "connected" && i.ssid === n.ssid;
      });
      var seen = null;
      scan.forEach(function (s) {
        if (s.ssid === n.ssid &&
            (!seen || s.signalPct > seen.signalPct))
          seen = s;
      });
      return { id: n.id, ssid: n.ssid,
        security: n.security, autoConnect: n.autoConnect,
        hidden: n.hidden, metered: n.metered,
        priority: n.priority, identity: n.identity,
        lastConnectedMs: n.lastConnectedMs,
        createdMs: n.createdMs, connected: connected,
        inRange: !!seen,
        signalPct: seen ? seen.signalPct : null,
        bars: seen ? signalBars(seen.signalPct) : null };
    }
    // vpnView: returns the vpn view.
    function vpnView(v, nowMs) {
      return { id: v.id, name: v.name,
        protocol: v.protocol, endpoint: v.endpoint,
        port: v.port, autoConnect: v.autoConnect,
        killSwitch: v.killSwitch,
        splitTunnel: v.splitTunnel,
        routes: v.routes.slice(0), dns: v.dns.slice(0),
        state: v.state, sinceMs: v.sinceMs,
        lastHandshakeMs: v.lastHandshakeMs,
        handshakeAgeMs: v.lastHandshakeMs === null ||
          num(nowMs) === null ? null :
          Math.max(0, Math.round(nowMs) -
            v.lastHandshakeMs),
        rxBytes: v.rxBytes, txBytes: v.txBytes,
        pendingAction: pending["vpn:" + v.id] || null };
    }
    // defaultInterface: returns the default interface.
    function defaultInterface() {
      var candidates = interfaces.filter(function (i) {
        return i.state === "connected" &&
          i.kind !== "loopback";
      });
      if (settings.airplaneMode) return null;
      // Kill switch: with a kill-switch VPN expected but
      // down, nothing is the default route.
      var killExpected = vpns.some(function (v) {
        return v.killSwitch &&
          (v.state === "connecting" ||
            v.state === "failed" ||
            pending["vpn:" + v.id] === "connect");
      });
      var vpnUp = vpns.some(function (v) {
        return v.state === "connected" && !v.splitTunnel;
      });
      if ((settings.vpnKillSwitch || killExpected) &&
          !vpnUp && vpns.length)
        return null;
      candidates.sort(function (a, b) {
        if (a.metric !== b.metric) return a.metric - b.metric;
        var pa = KIND_PRIORITY[a.kind];
        var pb = KIND_PRIORITY[b.kind];
        if (pa !== pb) return pa - pb;
        return a.id < b.id ? -1 : 1;
      });
      return candidates.length ? candidates[0] : null;
    }
    // deriveConnectivity: derives the connectivity.
    function deriveConnectivity() {
      if (settings.airplaneMode) return "offline";
      var def = defaultInterface();
      if (!def) return interfaces.some(function (i) {
        return i.state === "connected" &&
          i.kind !== "loopback";
      }) ? "limited" : "offline";
      return connectivity === "captive-portal" ||
        connectivity === "limited" ? connectivity :
        "online";
    }

    var model = {
      // settings: returns the current settings.
      settings: function () { return clone(settings); },
      // setSettings: applies validated settings.
      setSettings: function (patch) {
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var next = clone(settings);
        if (patch.wifiEnabled !== undefined)
          next.wifiEnabled = !!patch.wifiEnabled;
        if (patch.airplaneMode !== undefined)
          next.airplaneMode = !!patch.airplaneMode;
        if (patch.vpnKillSwitch !== undefined)
          next.vpnKillSwitch = !!patch.vpnKillSwitch;
        if (patch.autoConnectWifi !== undefined)
          next.autoConnectWifi = !!patch.autoConnectWifi;
        if (patch.dnsMode !== undefined) {
          if (!inList(["auto", "manual"], patch.dnsMode))
            return { ok: false, error: "bad-dns-mode" };
          next.dnsMode = patch.dnsMode;
        }
        if (patch.dnsServers !== undefined) {
          if (!(patch.dnsServers instanceof Array) ||
              patch.dnsServers.length > 8)
            return { ok: false, error: "bad-dns" };
          for (var i = 0; i < patch.dnsServers.length; i++)
            if (!validIp(patch.dnsServers[i]))
              return { ok: false, error: "bad-dns" };
          next.dnsServers = patch.dnsServers.slice(0);
        }
        if (next.dnsMode === "manual" &&
            !next.dnsServers.length)
          return { ok: false, error: "dns-servers-required" };
        if (patch.proxyMode !== undefined) {
          if (!inList(["none", "auto", "manual"],
              patch.proxyMode))
            return { ok: false, error: "bad-proxy-mode" };
          next.proxyMode = patch.proxyMode;
        }
        if (patch.proxyHost !== undefined) {
          var host = patch.proxyHost === null ? null :
            clean(patch.proxyHost, 253);
          if (patch.proxyHost !== null &&
              (!host || (!validHostname(host) &&
                !validIp(host))))
            return { ok: false, error: "bad-proxy-host" };
          next.proxyHost = host;
        }
        if (patch.proxyPort !== undefined) {
          if (patch.proxyPort !== null &&
              (num(patch.proxyPort) === null ||
                patch.proxyPort < 1 ||
                patch.proxyPort > 65535))
            return { ok: false, error: "bad-proxy-port" };
          next.proxyPort = patch.proxyPort === null ? null :
            Math.round(patch.proxyPort);
        }
        if (next.proxyMode === "manual" &&
            (!next.proxyHost || !next.proxyPort))
          return { ok: false, error: "proxy-required" };
        pushUndo(); settings = next;
        if (settings.airplaneMode)
          connectivity = "offline";
        emit("settings", null);
        return { ok: true, settings: clone(settings),
          intent: { type: "network-settings",
            wifiEnabled: settings.wifiEnabled,
            airplaneMode: settings.airplaneMode,
            dnsMode: settings.dnsMode,
            dnsServers: settings.dnsServers.slice(0),
            proxyMode: settings.proxyMode,
            proxyHost: settings.proxyHost,
            proxyPort: settings.proxyPort } };
      },
      // reportInterfaces: reports the interfaces.
      reportInterfaces: function (rawList, nowMs) {
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_INTERFACES)
          return { ok: false, error: "too-many-interfaces" };
        var atMs = Math.round(num(nowMs) || 0);
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var v = validateInterface(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.iface.id])
            return { ok: false, error: "duplicate-id:" + i };
          seen[v.iface.id] = true;
          next.push(v.iface);
        }
        // Rates from counter deltas vs the prior report.
        var prevById = {};
        interfaces.forEach(function (p) {
          prevById[p.id] = p;
        });
        var dt = lastReportMs === null ? 0 :
          (atMs - lastReportMs) / 1000;
        next.forEach(function (iface) {
          var prev = prevById[iface.id];
          if (!prev || dt <= 0) return;
          if (iface.rxBytes < prev.rxBytes ||
              iface.txBytes < prev.txBytes) {
            iface.counterReset = true;
            return;
          }
          iface.rxBps = Math.round(
            (iface.rxBytes - prev.rxBytes) / dt);
          iface.txBps = Math.round(
            (iface.txBytes - prev.txBytes) / dt);
        });
        interfaces = next;
        stale = false; lastReportMs = atMs;
        var rxTotal = 0, txTotal = 0;
        interfaces.forEach(function (i) {
          if (i.kind === "loopback") return;
          rxTotal += i.rxBytes; txTotal += i.txBytes;
        });
        usageSamples.push({ atMs: atMs,
          rxBytes: rxTotal, txBytes: txTotal });
        if (usageSamples.length > MAX_SAMPLES)
          usageSamples.splice(0,
            usageSamples.length - MAX_SAMPLES);
        if (connectivity !== "captive-portal")
          connectivity = deriveConnectivity();
        emit("interfaces", null);
        return { ok: true, interfaces: interfaces.length,
          connectivity: connectivity,
          defaultInterface: model.defaultInterface() };
      },
      // interfaces: returns the interfaces.
      interfaces: function () {
        return interfaces.map(ifaceView);
      },
      // interfaceById: returns the interface by id.
      interfaceById: function (id) {
        var i = ifaceById(id);
        return i ? ifaceView(i) : null;
      },
      // defaultInterface: returns the default interface.
      defaultInterface: function () {
        var def = defaultInterface();
        return def ? ifaceView(def) : null;
      },
      // connectivity: returns the connectivity.
      connectivity: function () {
        return { state: connectivity,
          captivePortalUrl: captivePortalUrl,
          defaultInterface: model.defaultInterface(),
          stale: stale, lastReportMs: lastReportMs };
      },
      // reportConnectivity: reports the connectivity.
      reportConnectivity: function (stateName, opts) {
        opts = opts || {};
        if (!inList(CONNECTIVITY, stateName))
          return { ok: false, error: "bad-state" };
        connectivity = stateName;
        captivePortalUrl = stateName === "captive-portal" ?
          clean(opts.captivePortalUrl, 500) : null;
        emit("connectivity", null);
        return { ok: true, connectivity: connectivity,
          captivePortalUrl: captivePortalUrl };
      },
      // requestScan: requests the scan.
      requestScan: function () {
        if (!settings.wifiEnabled ||
            settings.airplaneMode)
          return { ok: false, error: "wifi-disabled" };
        if (scanning)
          return { ok: false, error: "scan-pending" };
        scanning = true;
        emit("scan-requested", null);
        return { ok: true, intent: { type: "wifi-scan" } };
      },
      // reportScan: reports the scan.
      reportScan: function (rawList, nowMs) {
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_SCAN)
          return { ok: false, error: "too-many-results" };
        var next = [];
        for (var i = 0; i < rawList.length; i++) {
          var v = validateScanEntry(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          next.push(v.entry);
        }
        // Strongest first; same SSID keeps every BSSID
        // (roaming candidates) but the view groups.
        next.sort(function (a, b) {
          if (b.signalPct !== a.signalPct)
            return b.signalPct - a.signalPct;
          return a.ssid < b.ssid ? -1 : 1;
        });
        scan = next; scanning = false;
        scanAtMs = Math.round(num(nowMs) || 0);
        emit("scan", null);
        return { ok: true, results: scan.length,
          scanAtMs: scanAtMs };
      },
      // scanResults: scans the results.
      scanResults: function () {
        var groups = {}, order = [];
        scan.forEach(function (entry) {
          if (!groups[entry.ssid]) {
            groups[entry.ssid] = [];
            order.push(entry.ssid);
          }
          groups[entry.ssid].push(entry);
        });
        return order.map(function (ssid) {
          var entries = groups[ssid];
          var best = entries[0];
          var savedNet = null;
          saved.forEach(function (n) {
            if (n.ssid === ssid) savedNet = n;
          });
          return { ssid: ssid, security: best.security,
            signalPct: best.signalPct,
            bars: signalBars(best.signalPct),
            band: best.band, channel: best.channel,
            accessPoints: entries.length,
            saved: !!savedNet,
            savedId: savedNet ? savedNet.id : null,
            connected: interfaces.some(function (i) {
              return i.kind === "wifi" &&
                i.state === "connected" &&
                i.ssid === ssid;
            }) };
        });
      },
      // savedNetworks: returns the saved networks.
      savedNetworks: function () {
        return saved.slice(0).sort(function (a, b) {
          if (b.priority !== a.priority)
            return b.priority - a.priority;
          return a.ssid < b.ssid ? -1 : 1;
        }).map(savedView);
      },
      // addSavedNetwork: adds the saved network.
      addSavedNetwork: function (raw, nowMs) {
        if (saved.length >= MAX_SAVED)
          return { ok: false, error: "saved-full" };
        var v = validateSaved(raw || {}, nowMs);
        if (v.error) return { ok: false, error: v.error };
        for (var i = 0; i < saved.length; i++) {
          if (saved[i].id === v.network.id)
            return { ok: false, error: "duplicate-id" };
          if (saved[i].ssid === v.network.ssid &&
              saved[i].security === v.network.security)
            return { ok: false, error: "already-saved",
              network: savedView(saved[i]) };
        }
        pushUndo(); saved.push(v.network);
        emit("saved-added", v.network.id);
        return { ok: true, network: savedView(v.network) };
      },
      // updateSavedNetwork: updates the saved network.
      updateSavedNetwork: function (id, patch, nowMs) {
        var n = savedById(id);
        if (!n) return { ok: false, error: "unknown-network" };
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var merged = clone(n);
        ["ssid", "security", "autoConnect", "hidden",
          "metered", "priority", "identity"].forEach(
          function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        var v = validateSaved(merged, nowMs);
        if (v.error) return { ok: false, error: v.error };
        v.network.createdMs = n.createdMs;
        v.network.lastConnectedMs = n.lastConnectedMs;
        pushUndo();
        saved[saved.indexOf(n)] = v.network;
        emit("saved-updated", id);
        return { ok: true, network: savedView(v.network) };
      },
      // requestConnectWifi: requests the connect wifi.
      requestConnectWifi: function (idOrSsid, opts) {
        opts = opts || {};
        if (!settings.wifiEnabled ||
            settings.airplaneMode)
          return { ok: false, error: "wifi-disabled" };
        var secret = secretFieldIn(opts);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var network = savedById(idOrSsid);
        var ssid = network ? network.ssid : idOrSsid;
        if (!validSsid(ssid))
          return { ok: false, error: "bad-ssid" };
        var seen = scan.filter(function (s) {
          return s.ssid === ssid;
        })[0] || null;
        var security = network ? network.security :
          seen ? seen.security : opts.security || "wpa2";
        if (!inList(SECURITY, security))
          return { ok: false, error: "bad-security" };
        if (pending["wifi:" + ssid])
          return { ok: false, error: "action-pending" };
        pending["wifi:" + ssid] = "connect";
        emit("wifi-connect-requested", ssid);
        // The host credential store supplies any
        // password; the intent carries none.
        return { ok: true, intent: {
          type: "wifi-connect", ssid: ssid,
          security: security,
          savedId: network ? network.id : null,
          needsCredential: security !== "open" &&
            security !== "owe" && !network,
          hidden: network ? network.hidden :
            !!opts.hidden } };
      },
      // reportWifiResult: reports the wifi result.
      reportWifiResult: function (ssid, ok, error, nowMs) {
        delete pending["wifi:" + ssid];
        if (ok) {
          saved.forEach(function (n) {
            if (n.ssid === ssid)
              n.lastConnectedMs =
                Math.round(num(nowMs) || 0);
          });
        }
        emit("wifi-result", ssid);
        return { ok: true, ssid: ssid, succeeded: !!ok,
          error: ok ? null :
            clean(error, 200) || "connect-failed" };
      },
      // requestDisconnectWifi: requests the disconnect wifi.
      requestDisconnectWifi: function () {
        var wifi = interfaces.filter(function (i) {
          return i.kind === "wifi" &&
            i.state === "connected";
        })[0];
        if (!wifi)
          return { ok: false, error: "not-connected" };
        emit("wifi-disconnect-requested", wifi.id);
        return { ok: true, intent: {
          type: "wifi-disconnect", interfaceId: wifi.id,
          ssid: wifi.ssid } };
      },
      // requestForgetNetwork: requests the forget network.
      requestForgetNetwork: function (id, opts) {
        opts = opts || {};
        var n = savedById(id);
        if (!n) return { ok: false, error: "unknown-network" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        pushUndo();
        saved = saved.filter(function (x) {
          return x.id !== id;
        });
        emit("saved-forgotten", id);
        return { ok: true, intent: {
          type: "wifi-forget", savedId: id, ssid: n.ssid } };
      },
      // vpns: returns the vpns.
      vpns: function (nowMs) {
        return vpns.map(function (v) {
          return vpnView(v, nowMs);
        });
      },
      // addVpn: adds the vpn.
      addVpn: function (raw, nowMs) {
        if (vpns.length >= MAX_VPNS)
          return { ok: false, error: "vpns-full" };
        var v = validateVpn(raw || {}, nowMs);
        if (v.error) return { ok: false, error: v.error };
        for (var i = 0; i < vpns.length; i++)
          if (vpns[i].id === v.vpn.id)
            return { ok: false, error: "duplicate-id" };
        pushUndo(); vpns.push(v.vpn);
        emit("vpn-added", v.vpn.id);
        return { ok: true, vpn: vpnView(v.vpn, nowMs) };
      },
      // updateVpn: updates the vpn.
      updateVpn: function (id, patch, nowMs) {
        var current = vpnById(id);
        if (!current)
          return { ok: false, error: "unknown-vpn" };
        if (current.state === "connected" ||
            current.state === "connecting")
          return { ok: false, error: "vpn-active" };
        patch = patch || {};
        var secret = secretFieldIn(patch);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        var merged = clone(current);
        ["name", "protocol", "endpoint", "port",
          "autoConnect", "killSwitch", "splitTunnel",
          "routes", "dns"].forEach(function (k) {
            if (patch[k] !== undefined) merged[k] = patch[k];
          });
        var v = validateVpn(merged, nowMs);
        if (v.error) return { ok: false, error: v.error };
        v.vpn.state = current.state;
        v.vpn.createdMs = current.createdMs;
        pushUndo();
        vpns[vpns.indexOf(current)] = v.vpn;
        emit("vpn-updated", id);
        return { ok: true, vpn: vpnView(v.vpn, nowMs) };
      },
      // removeVpn: removes the vpn.
      removeVpn: function (id, opts) {
        opts = opts || {};
        var v = vpnById(id);
        if (!v) return { ok: false, error: "unknown-vpn" };
        if (v.state === "connected" ||
            v.state === "connecting")
          return { ok: false, error: "vpn-active" };
        if (opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        pushUndo();
        vpns = vpns.filter(function (x) {
          return x.id !== id;
        });
        emit("vpn-removed", id);
        return { ok: true, intent: {
          type: "vpn-remove", id: id, name: v.name } };
      },
      // requestVpnConnect: requests the vpn connect.
      requestVpnConnect: function (id) {
        var v = vpnById(id);
        if (!v) return { ok: false, error: "unknown-vpn" };
        if (settings.airplaneMode)
          return { ok: false, error: "airplane-mode" };
        if (v.state === "connected")
          return { ok: false, error: "already-connected" };
        if (v.state === "disabled")
          return { ok: false, error: "vpn-disabled" };
        if (pending["vpn:" + id])
          return { ok: false, error: "action-pending" };
        pending["vpn:" + id] = "connect";
        v.state = "connecting";
        emit("vpn-connect-requested", id);
        return { ok: true, intent: {
          type: "vpn-connect", id: id, name: v.name,
          protocol: v.protocol, endpoint: v.endpoint,
          port: v.port, splitTunnel: v.splitTunnel,
          routes: v.routes.slice(0),
          dns: v.dns.slice(0),
          killSwitch: v.killSwitch } };
      },
      // requestVpnDisconnect: requests the vpn disconnect.
      requestVpnDisconnect: function (id) {
        var v = vpnById(id);
        if (!v) return { ok: false, error: "unknown-vpn" };
        if (v.state !== "connected" &&
            v.state !== "connecting")
          return { ok: false, error: "not-connected" };
        if (pending["vpn:" + id] === "disconnect")
          return { ok: false, error: "action-pending" };
        pending["vpn:" + id] = "disconnect";
        emit("vpn-disconnect-requested", id);
        return { ok: true, intent: {
          type: "vpn-disconnect", id: id, name: v.name } };
      },
      // reportVpnState: reports the vpn state.
      reportVpnState: function (id, stateName, report,
          nowMs) {
        var v = vpnById(id);
        if (!v) return { ok: false, error: "unknown-vpn" };
        if (!inList(VPN_STATES, stateName))
          return { ok: false, error: "bad-state" };
        report = report || {};
        var secret = secretFieldIn(report);
        if (secret)
          return { ok: false,
            error: "secret-field-refused:" + secret };
        delete pending["vpn:" + id];
        v.state = stateName;
        v.sinceMs = Math.round(num(nowMs) || 0);
        if (stateName === "connected") {
          v.lastHandshakeMs = num(report.handshakeMs) ===
            null ? v.sinceMs :
            Math.round(report.handshakeMs);
        }
        if (num(report.rxBytes) !== null)
          v.rxBytes = Math.round(clamp(report.rxBytes, 0,
            1125899906842624));
        if (num(report.txBytes) !== null)
          v.txBytes = Math.round(clamp(report.txBytes, 0,
            1125899906842624));
        emit("vpn-state", id);
        return { ok: true, vpn: vpnView(v, nowMs),
          connectivity: connectivity,
          defaultInterface: model.defaultInterface() };
      },
      // usage: prints usage for.
      usage: function (sinceMs) {
        var list = usageSamples.filter(function (s) {
          return sinceMs === undefined ||
            s.atMs >= sinceMs;
        });
        if (list.length < 2)
          return { samples: list.length, rxBytes: 0,
            txBytes: 0, resets: 0 };
        var rx = 0, tx = 0, resets = 0;
        for (var i = 1; i < list.length; i++) {
          if (list[i].rxBytes < list[i - 1].rxBytes ||
              list[i].txBytes < list[i - 1].txBytes) {
            resets++;
            continue;
          }
          rx += list[i].rxBytes - list[i - 1].rxBytes;
          tx += list[i].txBytes - list[i - 1].txBytes;
        }
        return { samples: list.length, rxBytes: rx,
          txBytes: tx, resets: resets,
          fromMs: list[0].atMs,
          toMs: list[list.length - 1].atMs };
      },
      // requestDiagnostic: requests the diagnostic.
      requestDiagnostic: function (kind, target) {
        if (!inList(["ping", "dns", "traceroute"], kind))
          return { ok: false, error: "bad-kind" };
        var cleanTarget = clean(target, 253);
        if (!cleanTarget ||
            (!validHostname(cleanTarget) &&
              !validIp(cleanTarget)))
          return { ok: false, error: "bad-target" };
        if (pending["diag:" + kind + ":" + cleanTarget])
          return { ok: false, error: "action-pending" };
        pending["diag:" + kind + ":" + cleanTarget] = kind;
        emit("diagnostic-requested", cleanTarget);
        return { ok: true, intent: {
          type: "network-diagnostic", kind: kind,
          target: cleanTarget } };
      },
      // reportDiagnostic: reports the diagnostic.
      reportDiagnostic: function (kind, target, result,
          nowMs) {
        result = result || {};
        delete pending["diag:" + kind + ":" + target];
        var entry = { id: "diag" + (++seq), kind: kind,
          target: clean(target, 253) || "",
          ok: result.ok !== false,
          latencyMs: num(result.latencyMs) === null ? null :
            clamp(Math.round(result.latencyMs), 0, 600000),
          detail: clean(result.detail, 300) || "",
          atMs: Math.round(num(nowMs) || 0) };
        diagnostics.push(entry);
        if (diagnostics.length > MAX_DIAGNOSTICS)
          diagnostics.splice(0,
            diagnostics.length - MAX_DIAGNOSTICS);
        emit("diagnostic", entry.target);
        return { ok: true, diagnostic: clone(entry) };
      },
      // diagnostics: returns the diagnostics.
      diagnostics: function () {
        return clone(diagnostics);
      },
      // stats: returns counts summarising the model state.
      stats: function (nowMs) {
        return { interfaces: interfaces.length,
          connected: interfaces.filter(function (i) {
            return i.state === "connected" &&
              i.kind !== "loopback";
          }).length,
          savedNetworks: saved.length,
          scanResults: scan.length, scanAtMs: scanAtMs,
          vpns: vpns.length,
          vpnsConnected: vpns.filter(function (v) {
            return v.state === "connected";
          }).length,
          connectivity: connectivity, stale: stale,
          usage: model.usage() };
      },
      // view: builds the read-only view of the current state.
      // UI: network wifi vpn surface descriptor/view.
      view: function (nowMs) {
        return { settings: clone(settings),
          connectivity: model.connectivity(),
          interfaces: model.interfaces(),
          scan: model.scanResults(),
          saved: model.savedNetworks(),
          vpns: model.vpns(nowMs),
          stats: model.stats(nowMs),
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
        redoStack.push(state());
        applyState(undoStack.pop());
        emit("undo", null);
        return { ok: true, settings: clone(settings) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, settings: clone(settings) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { settings: clone(settings),
          saved: clone(saved),
          // VPN live state is not persisted as live.
          vpns: vpns.map(function (v) {
            var c = clone(v);
            c.state = v.state === "disabled" ?
              "disabled" : "disconnected";
            c.sinceMs = null;
            return c;
          }),
          interfaces: interfaces.map(function (i) {
            var c = clone(i);
            c.state = i.state === "disabled" ?
              "disabled" : "disconnected";
            c.rxBps = 0; c.txBps = 0;
            return c;
          }),
          connectivity: "unknown",
          seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap, nowMs) {
        if (!snap || typeof snap !== "object" ||
            !(snap.saved instanceof Array) ||
            !(snap.vpns instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var topSecret = secretFieldIn(snap);
        if (topSecret)
          return { ok: false, errors: [
            "secret-field-refused:" + topSecret] };
        var errors = [];
        if (snap.saved.length > MAX_SAVED)
          errors.push("saved-full");
        if (snap.vpns.length > MAX_VPNS)
          errors.push("vpns-full");
        var nextSaved = [], seenSaved = {};
        snap.saved.slice(0, MAX_SAVED).forEach(
          function (raw, i) {
            var v = validateSaved(raw, nowMs);
            if (v.error) {
              errors.push(v.error + ":saved:" + i);
              return;
            }
            if (seenSaved[v.network.id]) {
              errors.push("duplicate-id:saved:" + i);
              return;
            }
            seenSaved[v.network.id] = true;
            nextSaved.push(v.network);
          });
        var nextVpns = [], seenVpns = {};
        snap.vpns.slice(0, MAX_VPNS).forEach(
          function (raw, i) {
            var v = validateVpn(raw, nowMs);
            if (v.error) {
              errors.push(v.error + ":vpn:" + i);
              return;
            }
            if (seenVpns[v.vpn.id]) {
              errors.push("duplicate-id:vpn:" + i);
              return;
            }
            seenVpns[v.vpn.id] = true;
            // A tunnel never restores as connected.
            v.vpn.state = v.vpn.state === "disabled" ?
              "disabled" : "disconnected";
            v.vpn.sinceMs = null;
            nextVpns.push(v.vpn);
          });
        var nextInterfaces = [], seenIfaces = {};
        var rawIfaces = snap.interfaces || [];
        if (!(rawIfaces instanceof Array)) {
          errors.push("bad-interfaces");
          rawIfaces = [];
        }
        if (rawIfaces.length > MAX_INTERFACES)
          errors.push("too-many-interfaces");
        rawIfaces.slice(0, MAX_INTERFACES).forEach(
          function (raw, i) {
            var v = validateInterface(raw);
            if (v.error) {
              errors.push(v.error + ":interface:" + i);
              return;
            }
            if (seenIfaces[v.iface.id]) {
              errors.push("duplicate-id:interface:" + i);
              return;
            }
            seenIfaces[v.iface.id] = true;
            v.iface.state = v.iface.state === "disabled" ?
              "disabled" : "disconnected";
            nextInterfaces.push(v.iface);
          });
        var nextSettings = clone(settings);
        if (snap.settings) {
          var secret = secretFieldIn(snap.settings);
          if (secret)
            errors.push("secret-field-refused:" + secret);
          var dnsServers = snap.settings.dnsServers || [];
          if (!(dnsServers instanceof Array) ||
              dnsServers.some(function (d) {
                return !validIp(d);
              }))
            errors.push("bad-dns");
          else {
            nextSettings = {
              wifiEnabled:
                snap.settings.wifiEnabled !== false,
              airplaneMode: !!snap.settings.airplaneMode,
              vpnKillSwitch: !!snap.settings.vpnKillSwitch,
              autoConnectWifi:
                snap.settings.autoConnectWifi !== false,
              dnsMode: inList(["auto", "manual"],
                snap.settings.dnsMode) ?
                snap.settings.dnsMode : "auto",
              dnsServers: dnsServers.slice(0, 8),
              proxyMode: inList(["none", "auto", "manual"],
                snap.settings.proxyMode) ?
                snap.settings.proxyMode : "none",
              proxyHost: clean(snap.settings.proxyHost,
                253),
              proxyPort: num(snap.settings.proxyPort) ===
                null ? null : clamp(Math.round(
                  snap.settings.proxyPort), 1, 65535)
            };
          }
        }
        if (errors.length)
          return { ok: false, errors: errors };
        settings = nextSettings;
        saved = nextSaved; vpns = nextVpns;
        interfaces = nextInterfaces;
        scan = []; scanAtMs = null; scanning = false;
        connectivity = "unknown";
        captivePortalUrl = null;
        usageSamples = []; diagnostics = [];
        pending = {}; stale = true; lastReportMs = null;
        seq = Math.max(seq, Math.round(num(snap.seq) || 0));
        undoStack = []; redoStack = [];
        emit("restore", null);
        return { ok: true, errors: [], stale: true };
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

  return { createNetwork: createNetwork,
    IFACE_KINDS: IFACE_KINDS.slice(0),
    SECURITY: SECURITY.slice(0),
    VPN_PROTOCOLS: VPN_PROTOCOLS.slice(0),
    CONNECTIVITY: CONNECTIVITY.slice(0),
    SECRET_FIELDS: SECRET_FIELDS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = NetworkWifiVpnModel;
if (typeof globalThis !== "undefined")
  globalThis.NetworkWifiVpnModel = NetworkWifiVpnModel;
