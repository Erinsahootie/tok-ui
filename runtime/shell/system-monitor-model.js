// System monitor / process model (rustos UI R46):
// pure JS, ES5. The host owns every reading: it
// reports samples (CPU total + per-core, load,
// memory/swap, filesystems, network counters,
// battery, temperatures, uptime) and process/service
// lists; this model validates and caps them, keeps a
// bounded sample history with series/average/peak
// views, derives network rates from counter deltas
// (counter resets handled, never negative), evaluates
// threshold alerts with hysteresis + cooldown on
// caller time, and ranks/filters/searches processes
// with a parent tree. Process actions (terminate,
// kill, suspend, resume, renice) and service actions
// (start/stop/restart) are intents for the host seam;
// pid 1, host-flagged protected processes and the
// model's own pid refuse destructive intents, kill
// needs explicit confirmation. No /proc, signal or
// service claim. Deterministic: callers pass nowMs
// in each sample, nothing reads a clock, validation
// never throws, caps explicit. Snapshot keeps
// thresholds/pins/history/processes/services; live
// state restores stale, pending actions never
// restore, a bad restore rolls back.
var SystemMonitorModel = (function () {
  var MAX_SAMPLES = 720, MAX_PROCESSES = 2000;
  var MAX_SERVICES = 500, MAX_DISKS = 64;
  var MAX_INTERFACES = 64, MAX_CORES = 256;
  var MAX_SENSORS = 64, MAX_ALERTS = 200;
  var MAX_HISTORY = 100, MAX_ID = 64, MAX_NAME = 120;
  var PROCESS_STATES = ["running", "sleeping", "disk",
    "stopped", "zombie", "idle", "unknown"];
  var SERVICE_STATES = ["running", "stopped", "failed",
    "starting", "stopping", "unknown"];
  var SORT_COLUMNS = ["cpu", "memory", "name", "pid",
    "threads", "started"];
  var ACTIONS = ["terminate", "kill", "suspend",
    "resume", "renice"];
  var SERVICE_ACTIONS = ["start", "stop", "restart"];
  var METRICS = ["cpuPct", "memPct", "swapPct",
    "load1", "netRxBps", "netTxBps", "batteryPct",
    "tempMaxC"];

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
  // pct: returns the pct.
  function pct(v) {
    return v === null ? null :
      Math.round(clamp(v, 0, 100) * 10) / 10;
  }
  // bytes: returns the bytes.
  function bytes(v) {
    return v === null ? null :
      Math.round(clamp(v, 0, 1125899906842624));
  }

  // createSystemMonitor: creates the system monitor model with validated
  // state and intents.
  function createSystemMonitor(opts) {
    opts = opts || {};
    var selfPid = num(opts.selfPid) === null ? null :
      Math.round(opts.selfPid);
    var thresholds = {
      cpuPct: 90, memPct: 90, swapPct: 80,
      diskPct: 90, tempC: 85, batteryPct: 15,
      loadPerCore: 2, cooldownMs: 60000,
      hysteresis: 5
    };
    if (opts.thresholds) {
      var t = opts.thresholds;
      ["cpuPct", "memPct", "swapPct", "diskPct"].forEach(
        function (k) {
          if (num(t[k]) !== null)
            thresholds[k] = clamp(t[k], 1, 100);
        });
      if (num(t.tempC) !== null)
        thresholds.tempC = clamp(t.tempC, 30, 150);
      if (num(t.batteryPct) !== null)
        thresholds.batteryPct = clamp(t.batteryPct, 1, 99);
      if (num(t.loadPerCore) !== null)
        thresholds.loadPerCore =
          clamp(t.loadPerCore, 0.1, 64);
      if (num(t.cooldownMs) !== null)
        thresholds.cooldownMs =
          clamp(Math.round(t.cooldownMs), 0, 86400000);
      if (num(t.hysteresis) !== null)
        thresholds.hysteresis = clamp(t.hysteresis, 0, 50);
    }
    var samples = [];       // validated sample views
    var processes = [], services = [];
    var alerts = [];        // active + recent, capped
    var alertState = {};    // key -> {active,lastFiredMs}
    var pinned = [];        // process names watched
    var selectedPid = null;
    var pending = {};       // pid/service -> action
    var stale = true, lastSampleMs = null;
    var seq = 0;
    var undoStack = [], redoStack = [], listeners = [];

    // emit: notifies subscribers of a state change.
    function emit(kind, id) {
      for (var i = 0; i < listeners.length; i++) {
        try {
          listeners[i]({ kind: kind, id: id || null,
            stale: stale, alerts: activeAlerts().length });
        } catch (e) { /* host listener bug */ }
      }
    }
    // state: returns the current state.
    function state() {
      return { thresholds: clone(thresholds),
        pinned: pinned.slice(0), seq: seq };
    }
    // applyState: applies a validated state object.
    function applyState(s) {
      thresholds = clone(s.thresholds);
      pinned = s.pinned.slice(0);
      seq = Math.max(seq, s.seq || 0);
    }
    // pushUndo: pushes the current state onto the undo stack.
    function pushUndo() {
      undoStack.push(state());
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    // processByPid: returns the process by pid.
    function processByPid(pid) {
      for (var i = 0; i < processes.length; i++)
        if (processes[i].pid === pid) return processes[i];
      return null;
    }
    // serviceById: returns the service by id.
    function serviceById(id) {
      for (var i = 0; i < services.length; i++)
        if (services[i].id === id) return services[i];
      return null;
    }
    // validateProcess: validates the process.
    function validateProcess(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var pid = num(raw.pid);
      if (pid === null || pid < 0 || pid > 4194304 ||
          Math.round(pid) !== pid)
        return { error: "bad-pid" };
      var name = clean(raw.name, MAX_NAME);
      if (!name) return { error: "bad-name" };
      var ppid = num(raw.ppid);
      if (raw.ppid !== undefined && raw.ppid !== null &&
          (ppid === null || ppid < 0))
        return { error: "bad-ppid" };
      var cpu = num(raw.cpuPct);
      if (raw.cpuPct !== undefined && raw.cpuPct !== null &&
          (cpu === null || cpu < 0 || cpu > 100 * MAX_CORES))
        return { error: "bad-cpu" };
      var mem = num(raw.memBytes);
      if (raw.memBytes !== undefined &&
          raw.memBytes !== null && (mem === null || mem < 0))
        return { error: "bad-memory" };
      return { process: {
        pid: pid, ppid: ppid === null ? null :
          Math.round(ppid),
        name: name,
        user: clean(raw.user, 64) || "",
        state: inList(PROCESS_STATES, raw.state) ?
          raw.state : "unknown",
        cpuPct: cpu === null ? 0 :
          Math.round(cpu * 10) / 10,
        memBytes: bytes(mem) || 0,
        threads: clamp(Math.round(num(raw.threads) || 1),
          1, 100000),
        nice: clamp(Math.round(num(raw.nice) || 0),
          -20, 19),
        startedMs: num(raw.startedMs) === null ? null :
          Math.round(raw.startedMs),
        protected: !!raw.protected || pid === 1 ||
          (selfPid !== null && pid === selfPid),
        // Display label only; host should not pass a
        // command line carrying secrets.
        command: clean(raw.command, 240) || "" } };
    }
    // validateService: validates the service.
    function validateService(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var id = clean(raw.id, MAX_ID);
      var name = clean(raw.name, MAX_NAME) || id;
      if (!id) return { error: "bad-id" };
      return { service: { id: id, name: name,
        state: inList(SERVICE_STATES, raw.state) ?
          raw.state : "unknown",
        enabled: !!raw.enabled,
        pid: num(raw.pid) === null ? null :
          Math.round(raw.pid),
        sinceMs: num(raw.sinceMs) === null ? null :
          Math.round(raw.sinceMs),
        restarts: clamp(Math.round(num(raw.restarts) || 0),
          0, 1000000),
        description: clean(raw.description, 240) || "" } };
    }
    // validateSample: validates the sample.
    function validateSample(raw) {
      if (!raw || typeof raw !== "object")
        return { error: "not-an-object" };
      var atMs = num(raw.atMs);
      if (atMs === null || atMs < 0)
        return { error: "bad-time" };
      var cpu = raw.cpu || {};
      var cpuPct = num(cpu.totalPct);
      if (cpu.totalPct !== undefined &&
          cpu.totalPct !== null &&
          (cpuPct === null || cpuPct < 0 || cpuPct > 100))
        return { error: "bad-cpu" };
      var perCore = [];
      if (cpu.perCore !== undefined) {
        if (!(cpu.perCore instanceof Array) ||
            cpu.perCore.length > MAX_CORES)
          return { error: "bad-cores" };
        for (var i = 0; i < cpu.perCore.length; i++) {
          var c = num(cpu.perCore[i]);
          if (c === null || c < 0 || c > 100)
            return { error: "bad-cores" };
          perCore.push(Math.round(c * 10) / 10);
        }
      }
      if (cpuPct === null && perCore.length)
        cpuPct = perCore.reduce(function (a, b) {
          return a + b;
        }, 0) / perCore.length;
      var load = [null, null, null];
      if (raw.loadAvg !== undefined) {
        if (!(raw.loadAvg instanceof Array) ||
            raw.loadAvg.length > 3)
          return { error: "bad-load" };
        for (var l = 0; l < raw.loadAvg.length; l++) {
          if (raw.loadAvg[l] === null) continue;
          var lv = num(raw.loadAvg[l]);
          if (lv === null || lv < 0 || lv > 100000)
            return { error: "bad-load" };
          load[l] = Math.round(lv * 100) / 100;
        }
      }
      var mem = raw.memory || {};
      var memTotal = bytes(num(mem.totalBytes));
      var memUsed = bytes(num(mem.usedBytes));
      if (memTotal !== null && memUsed !== null &&
          memUsed > memTotal)
        return { error: "bad-memory" };
      var swap = raw.swap || {};
      var swapTotal = bytes(num(swap.totalBytes));
      var swapUsed = bytes(num(swap.usedBytes));
      if (swapTotal !== null && swapUsed !== null &&
          swapUsed > swapTotal)
        return { error: "bad-swap" };
      var disks = [];
      if (raw.disks !== undefined) {
        if (!(raw.disks instanceof Array) ||
            raw.disks.length > MAX_DISKS)
          return { error: "bad-disks" };
        for (var d = 0; d < raw.disks.length; d++) {
          var rd = raw.disks[d] || {};
          var mount = clean(rd.mount, 240);
          var dTotal = bytes(num(rd.totalBytes));
          var dUsed = bytes(num(rd.usedBytes));
          if (!mount || dTotal === null || dUsed === null ||
              dUsed > dTotal)
            return { error: "bad-disks" };
          disks.push({ mount: mount,
            device: clean(rd.device, 120) || "",
            fsType: clean(rd.fsType, 40) || "",
            totalBytes: dTotal, usedBytes: dUsed,
            freeBytes: dTotal - dUsed,
            usedPct: dTotal ?
              Math.round(1000 * dUsed / dTotal) / 10 : 0,
            readOnly: !!rd.readOnly });
        }
      }
      var interfaces = [];
      if (raw.network !== undefined) {
        if (!(raw.network instanceof Array) ||
            raw.network.length > MAX_INTERFACES)
          return { error: "bad-network" };
        for (var n = 0; n < raw.network.length; n++) {
          var rn = raw.network[n] || {};
          var iname = clean(rn.name, 64);
          var rx = num(rn.rxBytes), tx = num(rn.txBytes);
          if (!iname || rx === null || tx === null ||
              rx < 0 || tx < 0)
            return { error: "bad-network" };
          interfaces.push({ name: iname,
            rxBytes: Math.round(rx),
            txBytes: Math.round(tx),
            rxBps: 0, txBps: 0, counterReset: false });
        }
      }
      var battery = null;
      if (raw.battery !== undefined && raw.battery !== null) {
        var bp = num(raw.battery.pct);
        if (bp === null || bp < 0 || bp > 100)
          return { error: "bad-battery" };
        battery = { pct: pct(bp),
          state: inList(["charging", "discharging",
            "full", "unknown"], raw.battery.state) ?
            raw.battery.state : "unknown",
          minutesLeft: num(raw.battery.minutesLeft) ===
            null ? null : clamp(Math.round(
              raw.battery.minutesLeft), 0, 100000) };
      }
      var sensors = [];
      if (raw.temperatures !== undefined) {
        if (!(raw.temperatures instanceof Array) ||
            raw.temperatures.length > MAX_SENSORS)
          return { error: "bad-temperatures" };
        for (var s = 0; s < raw.temperatures.length; s++) {
          var rs = raw.temperatures[s] || {};
          var label = clean(rs.label, 80);
          var temp = num(rs.celsius);
          if (!label || temp === null || temp < -50 ||
              temp > 200)
            return { error: "bad-temperatures" };
          sensors.push({ label: label,
            celsius: Math.round(temp * 10) / 10 });
        }
      }
      var tempMax = null;
      sensors.forEach(function (s) {
        if (tempMax === null || s.celsius > tempMax)
          tempMax = s.celsius;
      });
      return { sample: {
        atMs: Math.round(atMs),
        cpuPct: pct(cpuPct), perCore: perCore,
        cores: perCore.length || null,
        loadAvg: load,
        memTotalBytes: memTotal, memUsedBytes: memUsed,
        memPct: memTotal && memUsed !== null ?
          Math.round(1000 * memUsed / memTotal) / 10 : null,
        swapTotalBytes: swapTotal,
        swapUsedBytes: swapUsed,
        swapPct: swapTotal && swapUsed !== null ?
          Math.round(1000 * swapUsed / swapTotal) / 10 :
          (swapTotal === 0 ? 0 : null),
        disks: disks, network: interfaces,
        netRxBps: 0, netTxBps: 0,
        battery: battery, temperatures: sensors,
        tempMaxC: tempMax,
        uptimeMs: num(raw.uptimeMs) === null ? null :
          clamp(Math.round(raw.uptimeMs), 0,
            3155760000000) } };
    }
    // deriveRates: derives the rates.
    function deriveRates(prev, sample) {
      if (!prev) return;
      var dt = (sample.atMs - prev.atMs) / 1000;
      if (dt <= 0) return;
      var prevByName = {};
      prev.network.forEach(function (i) {
        prevByName[i.name] = i;
      });
      sample.network.forEach(function (iface) {
        var old = prevByName[iface.name];
        if (!old) return;
        if (iface.rxBytes < old.rxBytes ||
            iface.txBytes < old.txBytes) {
          iface.counterReset = true;
          iface.rxBps = 0; iface.txBps = 0;
          return;
        }
        iface.rxBps = Math.round(
          (iface.rxBytes - old.rxBytes) / dt);
        iface.txBps = Math.round(
          (iface.txBytes - old.txBytes) / dt);
        sample.netRxBps += iface.rxBps;
        sample.netTxBps += iface.txBps;
      });
    }
    // activeAlerts: returns the active alerts.
    function activeAlerts() {
      return alerts.filter(function (a) { return a.active; });
    }
    // evaluateAlert: returns the evaluate alert.
    function evaluateAlert(key, kind, value, limit,
        direction, atMs, label) {
      if (value === null || value === undefined) return null;
      var st = alertState[key] ||
        { active: false, lastFiredMs: null };
      alertState[key] = st;
      var breached = direction === "above" ?
        value >= limit : value <= limit;
      var cleared = direction === "above" ?
        value < limit - thresholds.hysteresis :
        value > limit + thresholds.hysteresis;
      if (breached && !st.active) {
        if (st.lastFiredMs !== null &&
            atMs - st.lastFiredMs < thresholds.cooldownMs)
          return null;
        st.active = true; st.lastFiredMs = atMs;
        var alert = { id: "alert" + (++seq), key: key,
          kind: kind, label: label, value: value,
          limit: limit, atMs: atMs, active: true,
          acknowledged: false, clearedMs: null };
        alerts.push(alert);
        if (alerts.length > MAX_ALERTS)
          alerts.splice(0, alerts.length - MAX_ALERTS);
        return alert;
      }
      if (st.active && cleared) {
        st.active = false;
        for (var i = alerts.length - 1; i >= 0; i--)
          if (alerts[i].key === key && alerts[i].active) {
            alerts[i].active = false;
            alerts[i].clearedMs = atMs;
            break;
          }
      }
      return null;
    }
    // evaluateAlerts: returns the evaluate alerts.
    function evaluateAlerts(sample) {
      var fired = [];
      // add: adds.
      function add(a) { if (a) fired.push(clone(a)); }
      add(evaluateAlert("cpu", "cpu", sample.cpuPct,
        thresholds.cpuPct, "above", sample.atMs, "CPU"));
      add(evaluateAlert("memory", "memory", sample.memPct,
        thresholds.memPct, "above", sample.atMs, "Memory"));
      add(evaluateAlert("swap", "swap", sample.swapPct,
        thresholds.swapPct, "above", sample.atMs, "Swap"));
      sample.disks.forEach(function (d) {
        add(evaluateAlert("disk:" + d.mount, "disk",
          d.usedPct, thresholds.diskPct, "above",
          sample.atMs, "Disk " + d.mount));
      });
      add(evaluateAlert("temp", "temperature",
        sample.tempMaxC, thresholds.tempC, "above",
        sample.atMs, "Temperature"));
      if (sample.battery)
        // Charging/full clears a low-battery alert
        // without firing a new one.
        add(evaluateAlert("battery", "battery",
          sample.battery.state === "discharging" ?
            sample.battery.pct : 100,
          thresholds.batteryPct,
          "below", sample.atMs, "Battery"));
      if (sample.loadAvg[0] !== null && sample.cores)
        add(evaluateAlert("load", "load",
          Math.round(100 * sample.loadAvg[0] /
            sample.cores) / 100,
          thresholds.loadPerCore, "above", sample.atMs,
          "Load per core"));
      return fired;
    }
    // processView: returns the process view.
    function processView(p) {
      var children = processes.filter(function (c) {
        return c.ppid === p.pid;
      }).length;
      return { pid: p.pid, ppid: p.ppid, name: p.name,
        user: p.user, state: p.state, cpuPct: p.cpuPct,
        memBytes: p.memBytes,
        memPct: samples.length &&
          samples[samples.length - 1].memTotalBytes ?
          Math.round(1000 * p.memBytes /
            samples[samples.length - 1].memTotalBytes) / 10 :
          null,
        threads: p.threads, nice: p.nice,
        startedMs: p.startedMs, protected: p.protected,
        command: p.command, children: children,
        pinned: pinned.indexOf(p.name) >= 0,
        selected: p.pid === selectedPid,
        pendingAction: pending["pid:" + p.pid] || null };
    }
    // serviceView: returns the service view.
    function serviceView(s) {
      return { id: s.id, name: s.name, state: s.state,
        enabled: s.enabled, pid: s.pid,
        sinceMs: s.sinceMs, restarts: s.restarts,
        description: s.description,
        pendingAction: pending["service:" + s.id] || null };
    }

    var model = {
      // thresholds: returns the thresholds.
      thresholds: function () { return clone(thresholds); },
      // setThresholds: sets the thresholds.
      setThresholds: function (patch) {
        patch = patch || {};
        var next = clone(thresholds);
        var keys = ["cpuPct", "memPct", "swapPct",
          "diskPct"];
        for (var i = 0; i < keys.length; i++) {
          if (patch[keys[i]] !== undefined) {
            if (num(patch[keys[i]]) === null ||
                patch[keys[i]] < 1 || patch[keys[i]] > 100)
              return { ok: false, error: "bad-threshold" };
            next[keys[i]] = patch[keys[i]];
          }
        }
        if (patch.tempC !== undefined) {
          if (num(patch.tempC) === null ||
              patch.tempC < 30 || patch.tempC > 150)
            return { ok: false, error: "bad-threshold" };
          next.tempC = patch.tempC;
        }
        if (patch.batteryPct !== undefined) {
          if (num(patch.batteryPct) === null ||
              patch.batteryPct < 1 ||
              patch.batteryPct > 99)
            return { ok: false, error: "bad-threshold" };
          next.batteryPct = patch.batteryPct;
        }
        if (patch.loadPerCore !== undefined) {
          if (num(patch.loadPerCore) === null ||
              patch.loadPerCore < 0.1 ||
              patch.loadPerCore > 64)
            return { ok: false, error: "bad-threshold" };
          next.loadPerCore = patch.loadPerCore;
        }
        if (patch.cooldownMs !== undefined) {
          if (num(patch.cooldownMs) === null)
            return { ok: false, error: "bad-threshold" };
          next.cooldownMs = clamp(
            Math.round(patch.cooldownMs), 0, 86400000);
        }
        if (patch.hysteresis !== undefined) {
          if (num(patch.hysteresis) === null)
            return { ok: false, error: "bad-threshold" };
          next.hysteresis = clamp(patch.hysteresis, 0, 50);
        }
        pushUndo(); thresholds = next;
        emit("thresholds", null);
        return { ok: true, thresholds: clone(thresholds) };
      },
      // reportSample: reports the sample.
      reportSample: function (raw) {
        var v = validateSample(raw);
        if (v.error) return { ok: false, error: v.error };
        var sample = v.sample;
        if (lastSampleMs !== null &&
            sample.atMs <= lastSampleMs)
          return { ok: false, error: "out-of-order" };
        deriveRates(samples[samples.length - 1], sample);
        samples.push(sample);
        if (samples.length > MAX_SAMPLES)
          samples.splice(0, samples.length - MAX_SAMPLES);
        lastSampleMs = sample.atMs; stale = false;
        var fired = evaluateAlerts(sample);
        emit("sample", null);
        return { ok: true, sample: clone(sample),
          alertsFired: fired,
          activeAlerts: activeAlerts().length };
      },
      // reportProcesses: reports the processes.
      reportProcesses: function (rawList, nowMs) {
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_PROCESSES)
          return { ok: false, error: "too-many-processes" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var v = validateProcess(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.process.pid])
            return { ok: false,
              error: "duplicate-pid:" + i };
          seen[v.process.pid] = true;
          next.push(v.process);
        }
        processes = next;
        if (selectedPid !== null && !processByPid(selectedPid))
          selectedPid = null;
        Object.keys(pending).forEach(function (k) {
          if (k.indexOf("pid:") === 0 &&
              !processByPid(Number(k.slice(4))))
            delete pending[k];
        });
        emit("processes", null);
        return { ok: true, processes: processes.length,
          atMs: Math.round(num(nowMs) || 0) };
      },
      // reportServices: reports the services.
      reportServices: function (rawList, nowMs) {
        if (!(rawList instanceof Array))
          return { ok: false, error: "not-a-list" };
        if (rawList.length > MAX_SERVICES)
          return { ok: false, error: "too-many-services" };
        var next = [], seen = {};
        for (var i = 0; i < rawList.length; i++) {
          var v = validateService(rawList[i]);
          if (v.error)
            return { ok: false, error: v.error + ":" + i };
          if (seen[v.service.id])
            return { ok: false, error: "duplicate-id:" + i };
          seen[v.service.id] = true;
          next.push(v.service);
        }
        services = next;
        emit("services", null);
        return { ok: true, services: services.length,
          atMs: Math.round(num(nowMs) || 0) };
      },
      // latest: returns the latest.
      latest: function () {
        return samples.length ?
          clone(samples[samples.length - 1]) : null;
      },
      // series: returns the series.
      series: function (metric, limit) {
        if (!inList(METRICS, metric))
          return { ok: false, error: "bad-metric" };
        var cap = clamp(Math.round(
          num(limit) === null ? MAX_SAMPLES : limit),
          1, MAX_SAMPLES);
        var points = samples.slice(-cap).map(function (s) {
          var value = metric === "batteryPct" ?
            (s.battery ? s.battery.pct : null) :
            metric === "load1" ? s.loadAvg[0] : s[metric];
          return { atMs: s.atMs, value: value };
        });
        var values = points.filter(function (p) {
          return p.value !== null;
        }).map(function (p) { return p.value; });
        return { ok: true, metric: metric, points: points,
          average: values.length ? Math.round(100 *
            values.reduce(function (a, b) { return a + b; },
              0) / values.length) / 100 : null,
          peak: values.length ?
            Math.max.apply(null, values) : null,
          min: values.length ?
            Math.min.apply(null, values) : null };
      },
      // processes: returns the processes.
      processes: function (query) {
        query = query || {};
        var sort = inList(SORT_COLUMNS, query.sort) ?
          query.sort : "cpu";
        var dir = query.dir === "asc" ? 1 : -1;
        var q = clean(query.search, 120);
        q = q ? q.toLowerCase() : "";
        var list = processes.filter(function (p) {
          if (query.state && p.state !== query.state)
            return false;
          if (query.user && p.user !== query.user)
            return false;
          if (query.pinnedOnly &&
              pinned.indexOf(p.name) < 0) return false;
          if (!q) return true;
          return p.name.toLowerCase().indexOf(q) >= 0 ||
            p.user.toLowerCase().indexOf(q) >= 0 ||
            String(p.pid) === q ||
            p.command.toLowerCase().indexOf(q) >= 0;
        });
        list.sort(function (a, b) {
          var r = 0;
          if (sort === "cpu") r = a.cpuPct - b.cpuPct;
          else if (sort === "memory")
            r = a.memBytes - b.memBytes;
          else if (sort === "name")
            r = a.name.toLowerCase() < b.name.toLowerCase() ?
              -1 : 1;
          else if (sort === "pid") r = a.pid - b.pid;
          else if (sort === "threads")
            r = a.threads - b.threads;
          else if (sort === "started")
            r = (a.startedMs || 0) - (b.startedMs || 0);
          if (!r) r = a.pid - b.pid;
          return r * dir;
        });
        var offset = clamp(Math.round(
          num(query.offset) || 0), 0, list.length);
        var limit = clamp(Math.round(
          num(query.limit) === null ? 200 : query.limit),
          1, MAX_PROCESSES);
        return { total: list.length, offset: offset,
          sort: sort, dir: dir === 1 ? "asc" : "desc",
          processes: list.slice(offset, offset + limit)
            .map(processView) };
      },
      // process: returns the process.
      process: function (pid) {
        var p = processByPid(pid);
        return p ? processView(p) : null;
      },
      // processTree: returns the process tree.
      processTree: function (rootPid) {
        var byParent = {};
        processes.forEach(function (p) {
          var key = p.ppid === null ? "none" : p.ppid;
          if (!byParent[key]) byParent[key] = [];
          byParent[key].push(p);
        });
        // build: builds.
        function build(p, depth, seen) {
          if (seen[p.pid] || depth > 64)
            return { pid: p.pid, name: p.name,
              cycle: true, children: [] };
          seen[p.pid] = true;
          // kids: returns the kids.
          var kids = (byParent[p.pid] || []).slice(0)
            .sort(function (a, b) { return a.pid - b.pid; })
            .map(function (c) {
              return build(c, depth + 1, seen);
            });
          delete seen[p.pid];
          var view = processView(p);
          view.depth = depth; view.childrenList = kids;
          return view;
        }
        if (rootPid !== undefined && rootPid !== null) {
          var root = processByPid(rootPid);
          return root ? [build(root, 0, {})] : [];
        }
        var roots = processes.filter(function (p) {
          return p.ppid === null || !processByPid(p.ppid);
        }).sort(function (a, b) { return a.pid - b.pid; });
        return roots.map(function (p) {
          return build(p, 0, {});
        });
      },
      // topConsumers: returns the top consumers.
      topConsumers: function (limit) {
        var cap = clamp(Math.round(
          num(limit) === null ? 5 : limit), 1, 50);
        return { byCpu: model.processes(
            { sort: "cpu", limit: cap }).processes,
          byMemory: model.processes(
            { sort: "memory", limit: cap }).processes };
      },
      // selectProcess: selects the process.
      selectProcess: function (pid) {
        if (pid !== null && !processByPid(pid))
          return { ok: false, error: "unknown-process" };
        selectedPid = pid;
        emit("selection", pid);
        return { ok: true, selectedPid: selectedPid };
      },
      // pinProcess: pins the process.
      pinProcess: function (name, pinnedFlag) {
        var cleanName = clean(name, MAX_NAME);
        if (!cleanName)
          return { ok: false, error: "bad-name" };
        var at = pinned.indexOf(cleanName);
        if (pinnedFlag === false) {
          if (at < 0) return { ok: true, pinned:
            pinned.slice(0) };
          pushUndo(); pinned.splice(at, 1);
        } else {
          if (at >= 0) return { ok: true, pinned:
            pinned.slice(0) };
          if (pinned.length >= 200)
            return { ok: false, error: "pins-full" };
          pushUndo(); pinned.push(cleanName);
        }
        emit("pins", null);
        return { ok: true, pinned: pinned.slice(0) };
      },
      // pinned: returns the pinned.
      pinned: function () { return pinned.slice(0); },
      // requestProcessAction: requests the process action.
      requestProcessAction: function (pid, action, opts) {
        opts = opts || {};
        if (!inList(ACTIONS, action))
          return { ok: false, error: "bad-action" };
        var p = processByPid(pid);
        if (!p)
          return { ok: false, error: "unknown-process" };
        if (pending["pid:" + pid])
          return { ok: false, error: "action-pending" };
        if (p.protected && action !== "resume")
          return { ok: false, error: "protected-process" };
        if (action === "kill" && opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        if (action === "suspend" && p.state === "stopped")
          return { ok: false, error: "already-stopped" };
        if (action === "resume" && p.state !== "stopped")
          return { ok: false, error: "not-stopped" };
        var nice = null;
        if (action === "renice") {
          if (num(opts.nice) === null ||
              opts.nice < -20 || opts.nice > 19)
            return { ok: false, error: "bad-nice" };
          nice = Math.round(opts.nice);
        }
        pending["pid:" + pid] = action;
        emit("process-action", pid);
        return { ok: true, intent: {
          type: "process-" + action, pid: pid,
          name: p.name, nice: nice } };
      },
      // reportProcessAction: reports the process action.
      reportProcessAction: function (pid, ok, error) {
        var action = pending["pid:" + pid] || null;
        delete pending["pid:" + pid];
        var p = processByPid(pid);
        if (ok && p) {
          if (action === "suspend") p.state = "stopped";
          if (action === "resume") p.state = "sleeping";
          if ((action === "terminate" || action === "kill"))
            processes = processes.filter(function (x) {
              return x.pid !== pid;
            });
          if (selectedPid === pid && !processByPid(pid))
            selectedPid = null;
        }
        emit("process-action-result", pid);
        return { ok: true, pid: pid, action: action,
          succeeded: !!ok,
          error: ok ? null :
            clean(error, 200) || "failed" };
      },
      // services: returns the services.
      services: function (query) {
        query = query || {};
        var q = clean(query.search, 120);
        q = q ? q.toLowerCase() : "";
        var list = services.filter(function (s) {
          if (query.state && s.state !== query.state)
            return false;
          if (query.failedOnly && s.state !== "failed")
            return false;
          if (!q) return true;
          return s.id.toLowerCase().indexOf(q) >= 0 ||
            s.name.toLowerCase().indexOf(q) >= 0;
        }).sort(function (a, b) {
          return a.name.toLowerCase() <
            b.name.toLowerCase() ? -1 : 1;
        });
        return { total: list.length,
          services: list.map(serviceView) };
      },
      // requestServiceAction: requests the service action.
      requestServiceAction: function (id, action, opts) {
        opts = opts || {};
        if (!inList(SERVICE_ACTIONS, action))
          return { ok: false, error: "bad-action" };
        var s = serviceById(id);
        if (!s) return { ok: false, error: "unknown-service" };
        if (pending["service:" + id])
          return { ok: false, error: "action-pending" };
        if (action === "start" && s.state === "running")
          return { ok: false, error: "already-running" };
        if (action === "stop" && s.state === "stopped")
          return { ok: false, error: "already-stopped" };
        if (action === "stop" && opts.confirmed !== true)
          return { ok: false, error: "confirm-required" };
        pending["service:" + id] = action;
        emit("service-action", id);
        return { ok: true, intent: {
          type: "service-" + action, id: id,
          name: s.name } };
      },
      // reportServiceAction: reports the service action.
      reportServiceAction: function (id, ok, state, nowMs) {
        var action = pending["service:" + id] || null;
        delete pending["service:" + id];
        var s = serviceById(id);
        if (s && ok) {
          s.state = inList(SERVICE_STATES, state) ? state :
            action === "stop" ? "stopped" : "running";
          s.sinceMs = Math.round(num(nowMs) || 0);
          if (action === "restart") s.restarts++;
        } else if (s && !ok) {
          s.state = "failed";
        }
        emit("service-action-result", id);
        return { ok: true, id: id, action: action,
          succeeded: !!ok,
          service: s ? serviceView(s) : null };
      },
      // alerts: returns the alerts.
      alerts: function (includeCleared) {
        return clone(alerts.filter(function (a) {
          return includeCleared || a.active;
        }));
      },
      // acknowledgeAlert: returns the acknowledge alert.
      acknowledgeAlert: function (id) {
        for (var i = 0; i < alerts.length; i++)
          if (alerts[i].id === id) {
            alerts[i].acknowledged = true;
            emit("alert-ack", id);
            return { ok: true, alert: clone(alerts[i]) };
          }
        return { ok: false, error: "unknown-alert" };
      },
      // health: returns a health summary of the model state.
      health: function () {
        var latest = samples[samples.length - 1] || null;
        var failedServices = services.filter(function (s) {
          return s.state === "failed";
        }).length;
        var zombies = processes.filter(function (p) {
          return p.state === "zombie";
        }).length;
        var score = 100;
        score -= activeAlerts().length * 15;
        score -= failedServices * 10;
        score -= Math.min(20, zombies * 2);
        if (stale) score -= 10;
        return { score: clamp(Math.round(score), 0, 100),
          stale: stale, lastSampleMs: lastSampleMs,
          activeAlerts: activeAlerts().length,
          failedServices: failedServices,
          zombies: zombies,
          cpuPct: latest ? latest.cpuPct : null,
          memPct: latest ? latest.memPct : null,
          diskMaxPct: latest && latest.disks.length ?
            Math.max.apply(null, latest.disks.map(
              function (d) { return d.usedPct; })) : null };
      },
      // stats: returns counts summarising the model state.
      stats: function () {
        var cpu = 0, mem = 0;
        processes.forEach(function (p) {
          cpu += p.cpuPct; mem += p.memBytes;
        });
        return { samples: samples.length,
          processes: processes.length,
          services: services.length,
          runningServices: services.filter(function (s) {
            return s.state === "running";
          }).length,
          failedServices: services.filter(function (s) {
            return s.state === "failed";
          }).length,
          processCpuPct: Math.round(cpu * 10) / 10,
          processMemBytes: mem,
          pinned: pinned.length,
          activeAlerts: activeAlerts().length,
          stale: stale, lastSampleMs: lastSampleMs };
      },
      // view: builds the read-only view of the current state.
      // UI: system monitor surface descriptor/view.
      view: function () {
        return { latest: model.latest(),
          thresholds: clone(thresholds),
          health: model.health(), stats: model.stats(),
          top: model.topConsumers(5),
          alerts: model.alerts(false),
          selectedPid: selectedPid,
          canUndo: model.canUndo(),
          canRedo: model.canRedo() };
      },
      // requestRefresh: requests the refresh.
      requestRefresh: function () {
        return { ok: true, intent: {
          type: "system-refresh",
          includeProcesses: true,
          includeServices: true } };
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
        return { ok: true, thresholds: clone(thresholds),
          pinned: pinned.slice(0) };
      },
      // redo: redoes the last undone change.
      redo: function () {
        if (!redoStack.length)
          return { ok: false, error: "nothing-to-redo" };
        undoStack.push(state());
        applyState(redoStack.pop());
        emit("redo", null);
        return { ok: true, thresholds: clone(thresholds),
          pinned: pinned.slice(0) };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { thresholds: clone(thresholds),
          pinned: pinned.slice(0),
          samples: clone(samples),
          processes: clone(processes),
          services: clone(services),
          alerts: clone(alerts),
          selectedPid: selectedPid,
          lastSampleMs: lastSampleMs, seq: seq };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            !(snap.samples instanceof Array) ||
            !(snap.processes instanceof Array) ||
            !(snap.services instanceof Array))
          return { ok: false, errors: ["not-an-object"] };
        var errors = [];
        if (snap.samples.length > MAX_SAMPLES)
          errors.push("too-many-samples");
        if (snap.processes.length > MAX_PROCESSES)
          errors.push("too-many-processes");
        if (snap.services.length > MAX_SERVICES)
          errors.push("too-many-services");
        var nextSamples = [], lastAt = null;
        snap.samples.slice(-MAX_SAMPLES).forEach(
          function (raw, i) {
            // Rebuild through the sample validator from
            // the stored shape's source fields.
            var v = validateSample({
              atMs: raw && raw.atMs,
              cpu: { totalPct: raw && raw.cpuPct,
                perCore: raw && raw.perCore },
              loadAvg: raw && raw.loadAvg,
              memory: { totalBytes: raw &&
                  raw.memTotalBytes,
                usedBytes: raw && raw.memUsedBytes },
              swap: { totalBytes: raw &&
                  raw.swapTotalBytes,
                usedBytes: raw && raw.swapUsedBytes },
              disks: raw && raw.disks,
              network: raw && raw.network,
              battery: raw && raw.battery,
              temperatures: raw && raw.temperatures,
              uptimeMs: raw && raw.uptimeMs });
            if (v.error) {
              errors.push(v.error + ":sample:" + i);
              return;
            }
            if (lastAt !== null && v.sample.atMs <= lastAt) {
              errors.push("out-of-order:sample:" + i);
              return;
            }
            deriveRates(nextSamples[nextSamples.length - 1],
              v.sample);
            lastAt = v.sample.atMs;
            nextSamples.push(v.sample);
          });
        var nextProcesses = [], seenPids = {};
        snap.processes.slice(0, MAX_PROCESSES).forEach(
          function (raw, i) {
            var v = validateProcess(raw);
            if (v.error) {
              errors.push(v.error + ":process:" + i);
              return;
            }
            if (seenPids[v.process.pid]) {
              errors.push("duplicate-pid:process:" + i);
              return;
            }
            seenPids[v.process.pid] = true;
            nextProcesses.push(v.process);
          });
        var nextServices = [], seenServices = {};
        snap.services.slice(0, MAX_SERVICES).forEach(
          function (raw, i) {
            var v = validateService(raw);
            if (v.error) {
              errors.push(v.error + ":service:" + i);
              return;
            }
            if (seenServices[v.service.id]) {
              errors.push("duplicate-id:service:" + i);
              return;
            }
            seenServices[v.service.id] = true;
            nextServices.push(v.service);
          });
        var nextPinned = [];
        if (snap.pinned instanceof Array)
          snap.pinned.slice(0, 200).forEach(function (n) {
            var c = clean(n, MAX_NAME);
            if (c && nextPinned.indexOf(c) < 0)
              nextPinned.push(c);
          });
        if (errors.length)
          return { ok: false, errors: errors };
        var priorThresholds = thresholds;
        thresholds = clone(priorThresholds);
        if (snap.thresholds) {
          var applied = model.setThresholds(
            snap.thresholds);
          if (applied.ok) undoStack.pop();
          else thresholds = priorThresholds;
        }
        samples = nextSamples;
        processes = nextProcesses;
        services = nextServices;
        pinned = nextPinned;
        alerts = (snap.alerts instanceof Array ?
          snap.alerts : []).slice(-MAX_ALERTS)
          .filter(function (a) {
            return a && clean(a.id, MAX_ID) &&
              clean(a.kind, 40);
          }).map(function (a) {
            return { id: a.id, key: clean(a.key, 120) || a.id,
              kind: a.kind,
              label: clean(a.label, 120) || a.kind,
              value: num(a.value), limit: num(a.limit),
              atMs: Math.round(num(a.atMs) || 0),
              active: !!a.active,
              acknowledged: !!a.acknowledged,
              clearedMs: num(a.clearedMs) === null ? null :
                Math.round(a.clearedMs) };
          });
        alertState = {};
        alerts.forEach(function (a) {
          if (a.active)
            alertState[a.key] = { active: true,
              lastFiredMs: a.atMs };
        });
        selectedPid = seenPids[snap.selectedPid] ?
          snap.selectedPid : null;
        lastSampleMs = lastAt;
        // Restored readings are history, not live.
        stale = true;
        pending = {};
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

  return { createSystemMonitor: createSystemMonitor,
    PROCESS_STATES: PROCESS_STATES.slice(0),
    SERVICE_STATES: SERVICE_STATES.slice(0),
    METRICS: METRICS.slice(0) };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = SystemMonitorModel;
if (typeof globalThis !== "undefined")
  globalThis.SystemMonitorModel = SystemMonitorModel;
