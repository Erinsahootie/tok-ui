// Package manager UI model (tok-ui 0.99.62):
// pure JS, ES5, require()s nothing. NO PACKAGE
// MANAGER: a host (apt/dnf/pacman/flatpak/...)
// feeds the catalog and runs transactions; this
// is the UI state layer -- capped catalog,
// search/filter/sort, update detection by
// deterministic version compare, a dependency-
// closure plan (topological, conflicts named,
// held/pinned refused), size totals, and a
// transaction state machine fed by host
// progress. Source URLs carrying credentials
// are refused. Sources, pins and selections
// snapshot; the catalog and progress never do.
var PackageManagerUi = (function () {
  var MAX_PACKAGES = 5000, MAX_SOURCES = 32;
  var MAX_SELECTION = 500, MAX_DEPS = 128;
  var MAX_LOG = 200;
  var ID_RE = /^[a-z][a-z0-9-]{0,63}$/;
  var NAME_RE = /^[a-z0-9][a-z0-9+._-]{0,127}$/;
  var SECRET_KEY = new RegExp("pass(word)?|secret|" +
    "token|api[-_]?key|credential|private[-_]?key",
    "i");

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
  // cleanSourceUrl: returns the clean source url.
  function cleanSourceUrl(v) {
    if (typeof v !== "string" || !v ||
        v.length > 512 ||
        /[\s\u0000-\u001f\u007f]/.test(v))
      return null;
    var m = /^(https?|file):\/\/([^\/@]+@)?(.+)$/
      .exec(v);
    if (!m) return null;
    if (m[2] && m[2].indexOf(":") >= 0)
      return null;
    return v;
  }
  // Deterministic version compare: numeric runs
  // compare numerically, alpha runs lexically,
  // "~" sorts before everything (pre-release),
  // missing segments are zero. Not dpkg-exact;
  // the host stays the authority, this only
  // badges updates in the UI.
  function compareVersions(a, b) {
    a = String(a || "");
    b = String(b || "");
    if (a === b) return 0;
    // tokens: returns the tokens.
    function tokens(s) {
      var out = [], cur = "", kind = "";
      for (var i = 0; i < s.length; i++) {
        var c = s.charAt(i);
        var k = c >= "0" && c <= "9" ? "n"
          : c === "~" ? "~"
          : /[a-zA-Z]/.test(c) ? "a" : "";
        if (!k) {
          if (cur) out.push(cur);
          cur = ""; kind = "";
        } else if (k === "~") {
          if (cur) out.push(cur);
          out.push("~");
          cur = ""; kind = "";
        } else if (k === kind) cur += c;
        else {
          if (cur) out.push(cur);
          cur = c; kind = k;
        }
      }
      if (cur) out.push(cur);
      return out;
    }
    var pa = tokens(a), pb = tokens(b);
    var n = Math.max(pa.length, pb.length);
    for (var i = 0; i < n; i++) {
      var x = pa[i] || "0", y = pb[i] || "0";
      var xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
      if (xn && yn) {
        if (+x !== +y) return +x < +y ? -1 : 1;
      } else if (x !== y) {
        if (x.charAt(0) === "~") return -1;
        if (y.charAt(0) === "~") return 1;
        return x < y ? -1 : 1;
      }
    }
    return 0;
  }

  // createPackageManagerUi: creates the package manager ui model with
  // validated state and intents.
  function createPackageManagerUi(opts) {
    opts = isObj(opts) && !hasSecret(opts, 0)
      ? opts : {};
    var sources = [];
    var sourceById = Object.create(null);
    var packages = [];
    var byName = Object.create(null);
    var pins = Object.create(null); // name -> held|pinned
    var selection = Object.create(null);
    // name -> install|remove|upgrade
    var query = "", filter = "all", sortBy = "name";
    var txn = { state: "idle", plan: null,
      percent: 0, current: null, log: [],
      error: null };
    var stats = { catalogFeeds: 0, plans: 0,
      transactions: 0, invalid: 0 };
    var listeners = [];

    // invalid: builds a validation-failure result with an error code.
    function invalid(code, input, nowMs) {
      stats.invalid++;
      return { ok: false, error: code,
        intents: [{ type: "pkg-invalid",
          code: code,
          input: typeof input === "string"
            ? input.slice(0, 64) : null,
          atMs: num(nowMs) }] };
    }
    // defineSource: returns the define source.
    function defineSource(raw) {
      raw = isObj(raw) ? raw : {};
      var url = cleanSourceUrl(raw.url);
      if (!ID_RE.test(raw.id || "") || !url ||
          hasSecret(raw, 0))
        return invalid("bad-source", raw.id,
          raw.nowMs);
      if (!sourceById[raw.id] &&
          sources.length >= MAX_SOURCES)
        return invalid("sources-full", raw.id,
          raw.nowMs);
      var src = { id: raw.id,
        label: cleanText(raw.label, 64) || raw.id,
        url: url,
        suite: cleanText(raw.suite, 64) || null,
        enabled: raw.enabled !== false,
        trusted: !!raw.trusted };
      if (sourceById[src.id])
        sources[sources.indexOf(
          sourceById[src.id])] = src;
      else sources.push(src);
      sourceById[src.id] = src;
      return { ok: true, sourceId: src.id,
        intents: [{ type: "pkg-source",
          sourceId: src.id, action: "define",
          url: url, enabled: src.enabled,
          atMs: num(raw.nowMs) }] };
    }
    // sourceAction: returns the source action.
    function sourceAction(raw) {
      raw = isObj(raw) ? raw : {};
      var src = sourceById[raw.sourceId];
      if (!src)
        return invalid("bad-source", raw.sourceId,
          raw.nowMs);
      if (raw.action === "enable")
        src.enabled = true;
      else if (raw.action === "disable")
        src.enabled = false;
      else if (raw.action === "remove") {
        sources.splice(sources.indexOf(src), 1);
        delete sourceById[src.id];
      } else if (raw.action === "refresh") {
        // Intent only; host re-feeds the catalog.
      } else
        return invalid("bad-action", raw.action,
          raw.nowMs);
      return { ok: true, sourceId: src.id,
        action: raw.action,
        intents: [{ type: "pkg-source",
          sourceId: src.id, action: raw.action,
          url: src.url, enabled: src.enabled,
          atMs: num(raw.nowMs) }] };
    }
    // cleanPackage: returns the clean package.
    function cleanPackage(raw) {
      var p = isObj(raw) ? raw : {};
      if (!NAME_RE.test(p.name || ""))
        return null;
      // names: returns the names.
      function names(v) {
        if (v === undefined) return [];
        if (!Array.isArray(v) || v.length > MAX_DEPS)
          return null;
        var out = [];
        for (var i = 0; i < v.length; i++) {
          if (!NAME_RE.test(v[i] || ""))
            return null;
          if (out.indexOf(v[i]) < 0) out.push(v[i]);
        }
        out.sort();
        return out;
      }
      var deps = names(p.deps);
      var conflicts = names(p.conflicts);
      if (!deps || !conflicts) return null;
      var installed = p.installedVersion
        ? cleanText(p.installedVersion, 64) : null;
      var candidate = p.candidateVersion
        ? cleanText(p.candidateVersion, 64) : null;
      return { name: p.name,
        summary: cleanText(p.summary, 200),
        section: cleanText(p.section, 64) || null,
        license: cleanText(p.license, 64) || null,
        sourceId: ID_RE.test(p.sourceId || "")
          ? p.sourceId : null,
        installedVersion: installed,
        candidateVersion: candidate,
        updateAvailable: !!(installed && candidate &&
          compareVersions(candidate, installed) > 0),
        downloadBytes: clamp(Math.floor(
          num(p.downloadBytes) || 0), 0, 1e12),
        installedBytes: clamp(Math.floor(
          num(p.installedBytes) || 0), 0, 1e12),
        deps: deps, conflicts: conflicts,
        essential: !!p.essential,
        automatic: !!p.automatic };
    }
    // applyCatalog: applies the catalog.
    function applyCatalog(raw) {
      raw = isObj(raw) ? raw : {};
      if (hasSecret(raw, 0) ||
          !Array.isArray(raw.packages) ||
          raw.packages.length > MAX_PACKAGES)
        return invalid("bad-catalog", null,
          raw.nowMs);
      var next = [];
      var nextBy = Object.create(null);
      for (var i = 0; i < raw.packages.length; i++) {
        var p = cleanPackage(raw.packages[i]);
        if (!p || nextBy[p.name])
          return invalid("bad-package",
            isObj(raw.packages[i])
              ? raw.packages[i].name : null,
            raw.nowMs);
        next.push(p);
        nextBy[p.name] = p;
      }
      next.sort(function (a, b) {
        return a.name < b.name ? -1 : 1;
      });
      packages = next;
      byName = nextBy;
      Object.keys(selection).forEach(function (n) {
        if (!byName[n]) delete selection[n];
      });
      stats.catalogFeeds++;
      return { ok: true, packages: packages.length,
        installed: packages.filter(function (p) {
          return p.installedVersion;
        }).length,
        updates: packages.filter(function (p) {
          return p.updateAvailable;
        }).length, intents: [] };
    }
    // setView: sets the view.
    function setView(raw) {
      raw = isObj(raw) ? raw : {};
      if (raw.filter !== undefined) {
        if (["all", "installed", "available",
            "updates", "selected"]
            .indexOf(raw.filter) < 0)
          return invalid("bad-filter", raw.filter,
            raw.nowMs);
        filter = raw.filter;
      }
      if (raw.sortBy !== undefined) {
        if (["name", "size", "section"]
            .indexOf(raw.sortBy) < 0)
          return invalid("bad-sort", raw.sortBy,
            raw.nowMs);
        sortBy = raw.sortBy;
      }
      if (raw.query !== undefined)
        query = cleanText(raw.query, 128);
      return { ok: true,
        visible: visiblePackages().length,
        intents: [] };
    }
    // visiblePackages: reports whether it is visible the packages.
    function visiblePackages() {
      var q = query.toLowerCase();
      var out = packages.filter(function (p) {
        if (filter === "installed" &&
            !p.installedVersion)
          return false;
        if (filter === "available" &&
            p.installedVersion)
          return false;
        if (filter === "updates" &&
            !p.updateAvailable)
          return false;
        if (filter === "selected" && !selection[p.name])
          return false;
        return !q ||
          p.name.indexOf(q) >= 0 ||
          p.summary.toLowerCase().indexOf(q) >= 0;
      });
      out.sort(function (a, b) {
        if (sortBy === "size")
          return b.installedBytes - a.installedBytes ||
            (a.name < b.name ? -1 : 1);
        if (sortBy === "section")
          return String(a.section || "") <
            String(b.section || "") ? -1 :
            String(a.section || "") >
            String(b.section || "") ? 1 :
            (a.name < b.name ? -1 : 1);
        return a.name < b.name ? -1 : 1;
      });
      return out;
    }
    // select: selects an entry by id.
    function select(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action;
      if (action === "clear") {
        selection = Object.create(null);
        return { ok: true, selected: 0,
          intents: [{ type: "pkg-select",
            action: "clear", name: null,
            selected: 0, atMs: num(raw.nowMs) }] };
      }
      if (action === "upgrade-all") {
        var added = 0;
        packages.forEach(function (p) {
          if (p.updateAvailable && !pins[p.name] &&
              !selection[p.name] &&
              Object.keys(selection).length <
                MAX_SELECTION) {
            selection[p.name] = "upgrade";
            added++;
          }
        });
        return { ok: true, selected:
            Object.keys(selection).length,
          added: added,
          intents: [{ type: "pkg-select",
            action: "upgrade-all", name: null,
            selected: Object.keys(selection).length,
            atMs: num(raw.nowMs) }] };
      }
      var p = byName[raw.name];
      if (!p)
        return invalid("unknown-package", raw.name,
          raw.nowMs);
      if (["install", "remove", "upgrade",
          "deselect"].indexOf(action) < 0)
        return invalid("bad-action", action,
          raw.nowMs);
      if (action === "deselect")
        delete selection[p.name];
      else {
        if (pins[p.name] && action !== "remove")
          return invalid("held:" + pins[p.name],
            p.name, raw.nowMs);
        if (action === "install" &&
            p.installedVersion)
          return invalid("already-installed",
            p.name, raw.nowMs);
        if (action === "remove" &&
            !p.installedVersion)
          return invalid("not-installed", p.name,
            raw.nowMs);
        if (action === "remove" && p.essential &&
            !raw.confirm)
          return invalid("essential", p.name,
            raw.nowMs);
        if (action === "upgrade" &&
            !p.updateAvailable)
          return invalid("no-update", p.name,
            raw.nowMs);
        if (!selection[p.name] &&
            Object.keys(selection).length >=
              MAX_SELECTION)
          return invalid("selection-full", p.name,
            raw.nowMs);
        selection[p.name] = action;
      }
      return { ok: true, name: p.name,
        action: action,
        selected: Object.keys(selection).length,
        intents: [{ type: "pkg-select",
          action: action, name: p.name,
          selected: Object.keys(selection).length,
          atMs: num(raw.nowMs) }] };
    }
    // pinAction: pins the action.
    function pinAction(raw) {
      raw = isObj(raw) ? raw : {};
      if (!NAME_RE.test(raw.name || ""))
        return invalid("unknown-package", raw.name,
          raw.nowMs);
      var action = raw.action;
      if (action === "hold") pins[raw.name] = "held";
      else if (action === "pin")
        pins[raw.name] = "pinned";
      else if (action === "unhold" ||
          action === "unpin")
        delete pins[raw.name];
      else
        return invalid("bad-action", action,
          raw.nowMs);
      if (pins[raw.name] &&
          selection[raw.name] === "upgrade")
        delete selection[raw.name];
      return { ok: true, name: raw.name,
        state: pins[raw.name] || null,
        intents: [{ type: "pkg-pin",
          name: raw.name, action: action,
          state: pins[raw.name] || null,
          atMs: num(raw.nowMs) }] };
    }
    // Dependency-closure plan. Installs/upgrades
    // pull uninstalled deps in (marked automatic);
    // conflicts with installed-or-planned packages
    // and dependency cycles are named, not hidden;
    // removing a package others depend on names
    // the dependents. Order is topological with
    // name tie-breaks: same catalog + selection,
    // same plan, every time.
    function plan(raw) {
      raw = isObj(raw) ? raw : {};
      var names = Object.keys(selection).sort();
      if (!names.length)
        return invalid("empty-selection", null,
          raw.nowMs);
      var install = Object.create(null);
      var remove = Object.create(null);
      var problems = [];
      names.forEach(function (n) {
        if (selection[n] === "remove")
          remove[n] = 1;
        else install[n] = selection[n];
      });
      // Closure over deps of installs.
      var queue = Object.keys(install).sort();
      var automatic = Object.create(null);
      while (queue.length) {
        var cur = queue.shift();
        var pkg = byName[cur];
        if (!pkg) {
          problems.push("unknown:" + cur);
          continue;
        }
        pkg.deps.forEach(function (dep) {
          if (remove[dep]) {
            problems.push("dep-removed:" + cur +
              ">" + dep);
            return;
          }
          var dp = byName[dep];
          if (!dp) {
            problems.push("missing-dep:" + cur +
              ">" + dep);
            return;
          }
          if (!dp.installedVersion &&
              !install[dep]) {
            install[dep] = "install";
            automatic[dep] = 1;
            queue.push(dep);
          }
        });
        queue.sort();
      }
      Object.keys(install).sort().forEach(
        function (n) {
          var pkg = byName[n];
          if (!pkg) return;
          pkg.conflicts.forEach(function (other) {
            var op = byName[other];
            if (install[other] ||
                (op && op.installedVersion &&
                 !remove[other]))
              problems.push("conflict:" + n +
                ">" + other);
          });
          if (pins[n] && install[n] === "upgrade")
            problems.push("held:" + n);
        });
      Object.keys(remove).sort().forEach(
        function (n) {
          packages.forEach(function (p) {
            if (p.installedVersion &&
                !remove[p.name] &&
                p.deps.indexOf(n) >= 0)
              problems.push("needed-by:" + n +
                "<" + p.name);
          });
        });
      // Topological order (deps first), cycle named.
      var order = [];
      var state = Object.create(null);
      var cycle = null;
      // visit: returns the visit.
      function visit(n, stack) {
        if (state[n] === 2) return;
        if (state[n] === 1) {
          cycle = stack.concat([n]).join(">");
          return;
        }
        state[n] = 1;
        var pkg = byName[n];
        if (pkg)
          pkg.deps.slice().sort().forEach(
            function (dep) {
              if (install[dep])
                visit(dep, stack.concat([n]));
            });
        state[n] = 2;
        order.push(n);
      }
      Object.keys(install).sort().forEach(
        function (n) { visit(n, []); });
      if (cycle) problems.push("cycle:" + cycle);
      problems = problems.filter(function (p, i) {
        return problems.indexOf(p) === i;
      }).sort();
      var steps = order.map(function (n) {
        var pkg = byName[n];
        return { name: n, action: install[n],
          automatic: !!automatic[n],
          fromVersion: pkg.installedVersion,
          toVersion: pkg.candidateVersion,
          downloadBytes: pkg.downloadBytes,
          installedBytes: pkg.installedBytes };
      }).concat(Object.keys(remove).sort()
        .map(function (n) {
          var pkg = byName[n];
          return { name: n, action: "remove",
            automatic: false,
            fromVersion: pkg.installedVersion,
            toVersion: null, downloadBytes: 0,
            installedBytes: -pkg.installedBytes };
        }));
      var download = 0, delta = 0;
      steps.forEach(function (s) {
        download += s.downloadBytes;
        delta += s.action === "remove"
          ? s.installedBytes
          : s.installedBytes -
            (s.fromVersion
              ? byName[s.name].installedBytes : 0);
      });
      var result = { ok: problems.length === 0,
        steps: steps, problems: problems,
        downloadBytes: download,
        diskDeltaBytes: delta,
        installs: steps.filter(function (s) {
          return s.action === "install";
        }).length,
        upgrades: steps.filter(function (s) {
          return s.action === "upgrade";
        }).length,
        removals: Object.keys(remove).length };
      stats.plans++;
      txn.plan = result.ok ? result : null;
      txn.state = result.ok
        ? "awaiting-confirm" : "idle";
      result.intents = [{ type: "pkg-plan",
        ok: result.ok, steps: steps.length,
        problems: problems,
        downloadBytes: download,
        diskDeltaBytes: delta,
        atMs: num(raw.nowMs) }];
      return result;
    }
    // transactionAction: returns the transaction action.
    function transactionAction(raw) {
      raw = isObj(raw) ? raw : {};
      var action = raw.action;
      if (action === "confirm") {
        if (txn.state !== "awaiting-confirm" ||
            !txn.plan)
          return invalid("no-plan", null,
            raw.nowMs);
        if (!raw.confirm)
          return invalid("needs-confirm", null,
            raw.nowMs);
        txn.state = "running";
        txn.percent = 0;
        txn.log = [];
        txn.error = null;
        stats.transactions++;
      } else if (action === "cancel") {
        if (txn.state !== "awaiting-confirm" &&
            txn.state !== "running")
          return invalid("bad-state:" + txn.state,
            action, raw.nowMs);
        txn.state = "idle";
        txn.plan = null;
      } else if (action === "reset") {
        txn = { state: "idle", plan: null,
          percent: 0, current: null, log: [],
          error: null };
      } else
        return invalid("bad-action", action,
          raw.nowMs);
      return { ok: true, action: action,
        state: txn.state,
        steps: txn.plan ? txn.plan.steps : [],
        intents: [{ type: "pkg-transaction",
          action: action, state: txn.state,
          steps: txn.plan
            ? txn.plan.steps.length : 0,
          atMs: num(raw.nowMs) }] };
    }
    // Host progress: percent is monotonic, log is
    // capped (oldest named as dropped), terminal
    // states clear the selection on success only.
    function applyProgress(raw) {
      raw = isObj(raw) ? raw : {};
      if (txn.state !== "running")
        return invalid("bad-state:" + txn.state,
          null, raw.nowMs);
      var pct = num(raw.percent);
      if (pct !== null)
        txn.percent = Math.max(txn.percent,
          clamp(pct, 0, 100));
      if (raw.current !== undefined)
        txn.current = NAME_RE.test(raw.current || "")
          ? raw.current : null;
      var dropped = 0;
      if (typeof raw.logLine === "string" &&
          raw.logLine) {
        txn.log.push(cleanText(raw.logLine, 300));
        while (txn.log.length > MAX_LOG) {
          txn.log.shift();
          dropped++;
        }
      }
      if (raw.done) {
        txn.state = raw.error ? "failed" : "done";
        txn.error = raw.error
          ? cleanText(raw.error, 300) : null;
        if (!raw.error) {
          txn.percent = 100;
          selection = Object.create(null);
        }
        txn.plan = null;
        txn.current = null;
      }
      return { ok: true, state: txn.state,
        percent: txn.percent,
        current: txn.current, droppedLog: dropped,
        intents: [] };
    }
    // packageView: returns the package view.
    function packageView(p) {
      var v = clone(p);
      v.pin = pins[p.name] || null;
      v.selected = selection[p.name] || null;
      return v;
    }
    (Array.isArray(opts.sources) ? opts.sources : [])
      .forEach(defineSource);
    if (isObj(opts.pins))
      Object.keys(opts.pins).forEach(function (n) {
        if (NAME_RE.test(n) &&
            (opts.pins[n] === "held" ||
             opts.pins[n] === "pinned"))
          pins[n] = opts.pins[n];
      });
    return {
      defineSource: defineSource,
      sourceAction: sourceAction,
      applyCatalog: applyCatalog,
      setView: setView, select: select,
      pinAction: pinAction, plan: plan,
      transactionAction: transactionAction,
      applyProgress: applyProgress,
      compareVersions: compareVersions,
      // view: builds the read-only view of the current state.
      // UI: package manager ui surface descriptor/view.
      view: function () {
        return { sources: clone(sources),
          query: query, filter: filter,
          sortBy: sortBy,
          packages: visiblePackages()
            .map(packageView),
          total: packages.length,
          updates: packages.filter(function (p) {
            return p.updateAvailable &&
              !pins[p.name];
          }).length,
          selected: clone(selection),
          pins: clone(pins),
          transaction: clone(txn),
          stats: clone(stats) };
      },
      // descriptor: builds the interface descriptor for the current state.
      // UI: package manager ui surface descriptor/view.
      descriptor: function () {
        var kids = [{ kind: "label",
          label: packages.length + " packages, " +
            packages.filter(function (p) {
              return p.updateAvailable;
            }).length + " updates" }];
        visiblePackages().slice(0, 12)
          .forEach(function (p) {
            kids.push({ kind: "button",
              id: "pkg:" + p.name,
              label: p.name + " " +
                (p.candidateVersion ||
                 p.installedVersion || ""),
              icon: "package", ghost: true });
          });
        return { kind: "panel",
          id: "package-manager-ui",
          children: [{ kind: "col",
            children: kids }] };
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        return { version: 1,
          sources: clone(sources),
          pins: clone(pins),
          selection: clone(selection),
          query: query, filter: filter,
          sortBy: sortBy, stats: clone(stats) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!isObj(snap) || hasSecret(snap, 0) ||
            !Array.isArray(snap.sources))
          return { ok: false, error: "bad-snapshot" };
        sources = [];
        sourceById = Object.create(null);
        snap.sources.slice(0, MAX_SOURCES)
          .forEach(function (s) {
            if (isObj(s)) defineSource(s);
          });
        pins = Object.create(null);
        if (isObj(snap.pins))
          Object.keys(snap.pins).forEach(
            function (n) {
              if (NAME_RE.test(n) &&
                  (snap.pins[n] === "held" ||
                   snap.pins[n] === "pinned"))
                pins[n] = snap.pins[n];
            });
        selection = Object.create(null);
        if (isObj(snap.selection))
          Object.keys(snap.selection)
            .slice(0, MAX_SELECTION)
            .forEach(function (n) {
              if (NAME_RE.test(n) &&
                  ["install", "remove", "upgrade"]
                    .indexOf(snap.selection[n]) >= 0)
                selection[n] = snap.selection[n];
            });
        setView({ query: snap.query,
          filter: snap.filter, sortBy: snap.sortBy });
        txn = { state: "idle", plan: null,
          percent: 0, current: null, log: [],
          error: null };
        if (isObj(snap.stats))
          Object.keys(stats).forEach(function (k) {
            var n = num(snap.stats[k]);
            stats[k] = n !== null && n >= 0
              ? Math.floor(n) : 0;
          });
        return { ok: true,
          sources: sources.length,
          selected: Object.keys(selection).length };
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
  return { createPackageManagerUi:
    createPackageManagerUi,
    compareVersions: compareVersions };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = PackageManagerUi;
if (typeof globalThis !== "undefined")
  globalThis.PackageManagerUi = PackageManagerUi;
