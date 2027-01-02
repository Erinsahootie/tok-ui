// Shell apps model (rustos UI R3): pure JS state machines
// for launcher / terminal / files / settings.
//
// Why models, not edits to the components: launcher.js,
// terminal.js and settings.js are tok-js components with no
// module loader (the prelude cannot require() a sibling), and
// terminal/settings carry live service wiring (PTY process,
// identity/grant/audit calls) that must not be churned for a
// model extraction. So R3 lands the logic once here -- node +
// tok-js compatible (ES5) -- with the wiring seam documented
// in docs/rustos-shell-models.md: a host (rustos shell, wgpu
// example, future prelude module loader) drives these and
// renders; components keep their current behaviour until a
// loader exists. Where a component already implements a rule
// (terminal ANSI/CR, launcher substring filter, history
// draft), the model mirrors it and tests pin it, so the two
// cannot silently drift in behaviour that matters.
//
// Everything here is intent-in / intent-out: launch, open,
// navigate and setting changes return plain objects; the
// host performs them (shell.open, files.list, persistence).
// Nothing fakes a service result.
var AppsModel = (function () {
  var TOKENS = {
    surface: "#23232C", raised: "#2E2E38",
    titlebar: "#4B0082", active: "#3C40C6",
    hover: "#8F00FF", highlight: "#40E0D0",
    focusRing: "#2EB8A8", outline: "#737382",
    text: "#FFFFFF", muted: "#BEBEC9", danger: "#E5484D"
  };
  var ICONS = ["folder", "file", "term", "clock", "wifi",
    "gear", "search", "home", "star", "plus", "x", "check",
    "trash", "music", "image", "user", "bell", "power",
    "arrow",
    "documents", "downloads", "internet", "login",
    "logout", "bluetooth", "refresh", "back",
    "forward", "up", "down", "unknown",
    "tok", "stop", "pdf", "epub", "markdown",
    "play", "pause", "prev", "next", "rewind", "fastforward", "volume", "mute", "fullscreen", "repeat", "shuffle", "record",
    "exe", "bin", "deb", "rpm", "appimage",
    "flatpak", "snap", "msi", "dmg", "pkg",
    "apk", "jar", "iso", "archive", "disk",
    "torrent", "audio", "video", "image-file", "text",
    "word", "spreadsheet", "presentation", "csv", "json",
    "xml", "code", "script", "html", "css",
    "database", "font", "key", "certificate", "app",
    "library", "config", "log", "mic", "camera", "lock", "unlock", "eye", "battery", "signal", "sync", "upload", "warning", "headphones", "minimize", "maximize", "restore", "close", "launcher", "task-view", "widgets", "split-left", "split-right", "snap-layout", "pin", "ethernet", "airplane", "vpn", "saver", "sleep", "restart", "shutdown", "brightness", "moon", "quick-settings", "desktop", "pictures", "videos", "trash-full", "drive", "ssd", "usb", "optical", "network", "cloud", "new-folder", "cut", "copy", "paste", "rename", "share", "properties", "chevron", "remove", "edit", "save", "undo", "redo", "filter", "sort", "radio", "kebab", "meatball", "hamburger", "expand", "collapse", "shield", "info", "error", "success", "help", "loading", "monitor", "editor", "calculator", "calendar", "alarm", "screenshot", "browser"];;

  // cleanText: returns trimmed, control-character-free text capped in
  // length, or null.
  function cleanText(v, max) {
    var s = String(v == null ? "" : v)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/^\s+|\s+$/g, "");
    return s.length > max ? s.slice(0, max) : s;
  }
  // isIcon: reports whether a value is a valid icon name.
  function isIcon(name) {
    for (var i = 0; i < ICONS.length; i++)
      if (ICONS[i] === name) return true;
    return false;
  }
  // emitTo: notifies one listener list of a state change.
  function emitTo(listeners, ev) {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](ev); } catch (e) { /* listener's bug */ }
    }
  }
  // subscribe: subscribes a listener to state changes.
  function subscribe(listeners, fn) {
    listeners.push(fn);
    return function () {
      var at = listeners.indexOf(fn);
      if (at >= 0) listeners.splice(at, 1);
    };
  }

  // ---------------- launcher ----------------
  // Same list launcher.js shows (it does not list itself).
  var DEFAULT_APPS = [
    { name: "files", title: "Files", icon: "folder",
      desc: "Browse files", keywords: "folder documents" },
    { name: "terminal", title: "Terminal", icon: "term",
      desc: "Shell", keywords: "console shell prompt" },
    { name: "sysinfo", title: "System information and seat",
      icon: "gear", desc: "Host and seat",
      keywords: "system cpu hostname seat" },
    { name: "settings", title: "Settings - Agents",
      icon: "gear", desc: "Principals, grants, audit",
      keywords: "agents grants audit principals" }
  ];

  // normalizeApp: normalizes the app.
  function normalizeApp(raw) {
    if (!raw || typeof raw.name !== "string" || !raw.name)
      return null;
    return { name: raw.name,
      title: cleanText(raw.title || raw.name, 64),
      desc: cleanText(raw.desc, 120),
      keywords: cleanText(raw.keywords, 120),
      icon: isIcon(raw.icon) ? raw.icon : "star" };
  }

  // createLauncher: creates the launcher model with validated state and
  // intents.
  function createLauncher(apps) {
    var list = [], seen = {};
    var src = apps || DEFAULT_APPS;
    for (var i = 0; i < src.length && list.length < 64; i++) {
      var app = normalizeApp(src[i]);
      if (app && !seen[app.name]) {
        seen[app.name] = true;
        list.push(app);
      }
    }
    var query = "";
    var selected = 0; // index into matches()
    var listeners = [];

    // Ranked multi-token match: every token must hit title,
    // name, desc or keywords; title-prefix beats name-prefix
    // beats substring. Ties keep list order (stable).
    function score(app, tokens) {
      var title = app.title.toLowerCase();
      var name = app.name.toLowerCase();
      var hay = title + " " + name + " " +
        app.desc.toLowerCase() + " " +
        app.keywords.toLowerCase();
      var total = 0;
      for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (hay.indexOf(t) < 0) return -1;
        if (title.indexOf(t) === 0) total += 4;
        else if (name.indexOf(t) === 0) total += 3;
        else if (title.indexOf(t) >= 0) total += 2;
        else total += 1;
      }
      return total;
    }
    // matches: reports whether an entry matches a query.
    function matches() {
      var tokens = query.toLowerCase().split(/\s+/)
        .filter(function (t) { return t.length > 0; });
      var scored = [];
      for (var i = 0; i < list.length; i++) {
        var s = tokens.length ? score(list[i], tokens) : 0;
        if (s >= 0) scored.push({ app: list[i], s: s, i: i });
      }
      scored.sort(function (a, b) {
        return b.s - a.s || a.i - b.i;
      });
      var out = [];
      for (var j = 0; j < scored.length; j++)
        out.push({ name: scored[j].app.name,
          title: scored[j].app.title, desc: scored[j].app.desc,
          icon: scored[j].app.icon,
          selected: j === selected });
      return out;
    }
    // clampSelected: clamps the selected.
    function clampSelected() {
      var n = matches().length;
      if (selected >= n) selected = Math.max(0, n - 1);
      if (selected < 0) selected = 0;
    }

    var launcher = {
      // apps: returns the apps.
      apps: function () { return matches(); },
      matches: matches,
      // query: returns the query.
      query: function () { return query; },
      // setQuery: sets the search query.
      setQuery: function (q) {
        query = String(q == null ? "" : q).slice(0, 128);
        selected = 0;
        emitTo(listeners, { type: "query", query: query });
        return matches();
      },
      // type: returns the type.
      type: function (text) {
        return launcher.setQuery(query + String(text || ""));
      },
      // selectedIndex: indexes the selected.
      selectedIndex: function () { return selected; },
      // moveSelection: moves the selection.
      moveSelection: function (delta) {
        var n = matches().length;
        if (!n) { selected = 0; return null; }
        selected = ((selected + delta) % n + n) % n;
        return matches()[selected];
      },
      // select: selects an entry by id.
      select: function (name) {
        var found = matches();
        for (var i = 0; i < found.length; i++) {
          if (found[i].name === name) {
            selected = i;
            return found[i];
          }
        }
        return null;
      },
      // Launch intent for the host (shell.open(name)). With
      // no name: the selected match (Enter). Unknown name or
      // no matches: null, never a guess.
      launch: function (name) {
        var target = null;
        if (name) {
          for (var i = 0; i < list.length; i++)
            if (list[i].name === name) target = list[i];
        } else {
          var found = matches();
          if (found.length) target = found[selected];
        }
        if (!target) return null;
        var intent = { type: "launch", name: target.name,
          title: target.title };
        emitTo(listeners, intent);
        return intent;
      },
      // Key seam mirroring launcher.js (typing via type()).
      // Returns a launch intent on Enter, else null.
      handleKey: function (key) {
        if (key === "Backspace") {
          if (query.length)
            launcher.setQuery(query.slice(0, -1));
        } else if (key === "Escape") {
          if (query) launcher.setQuery("");
        } else if (key === "ArrowDown") {
          launcher.moveSelection(1);
        } else if (key === "ArrowUp") {
          launcher.moveSelection(-1);
        } else if (key === "Enter") {
          return launcher.launch();
        }
        return null;
      },
      // Snapshot/restore (0.99.9): the app catalog is
      // the state; query/selection are transient and
      // reset on restore (a restored launcher opens
      // unfiltered, like a fresh one).
      snapshot: function () {
        return { apps: list.map(function (a) {
          return { name: a.name, title: a.title,
            desc: a.desc, keywords: a.keywords,
            icon: a.icon };
        }) };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap) ||
            !Array.isArray(snap.apps))
          return { ok: false, reason: "bad-snapshot" };
        var next = [], nextSeen = {}, dropped = 0;
        for (var i = 0; i < snap.apps.length; i++) {
          var app = normalizeApp(snap.apps[i]);
          if (!app || nextSeen[app.name] ||
              next.length >= 64) { dropped++; continue; }
          nextSeen[app.name] = true;
          next.push(app);
        }
        list = next;
        seen = nextSeen;
        query = "";
        selected = 0;
        emitTo(listeners, { type: "restore",
          count: list.length });
        return { ok: true, apps: list.length,
          dropped: dropped,
          snapshot: launcher.snapshot() };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) { return subscribe(listeners, fn); }
    };
    clampSelected();
    return launcher;
  }

  // ---------------- terminal ----------------
  // ANSI strip as a pure function. Unlike terminal.js's
  // inline version this also drops charset/designate and
  // other ESC sequences; feed() below additionally survives
  // an escape split across output chunks.
  function stripAnsi(text) {
    var s = String(text == null ? "" : text);
    var out = "", i = 0;
    while (i < s.length) {
      if (s.charCodeAt(i) === 27) {
        var next = s.charAt(i + 1);
        if (next === "[") {          // CSI ... final @-~
          i += 2;
          while (i < s.length) {
            var c = s.charCodeAt(i++);
            if (c >= 64 && c <= 126) break;
          }
        } else if (next === "]") {   // OSC ... BEL or ESC \
          i += 2;
          while (i < s.length && s.charCodeAt(i) !== 7) {
            if (s.charCodeAt(i) === 27 &&
                s.charAt(i + 1) === "\\") { i++; break; }
            i++;
          }
          i++;
        } else if (next === "(" || next === ")" ||
                   next === "*" || next === "+") {
          i += 3;                    // charset designate
        } else {
          i += 2;                    // ESC x
        }
        continue;
      }
      out += s.charAt(i);
      i++;
    }
    return out;
  }

  // Quote-aware argv split for command-at-a-time fallback
  // (terminal.js splitArgv is space-only; this is the model
  // the fallback should adopt -- quotes/backslash honoured,
  // unterminated quote takes the rest, never throws).
  function splitArgv(cmd) {
    var s = String(cmd == null ? "" : cmd);
    var argv = [], cur = "", quote = null, has = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (quote) {
        if (ch === quote) quote = null;
        else if (ch === "\\" && quote === '"' &&
                 i + 1 < s.length) cur += s.charAt(++i);
        else cur += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch; has = true;
      } else if (ch === "\\" && i + 1 < s.length) {
        cur += s.charAt(++i); has = true;
      } else if (ch === " " || ch === "\t") {
        if (has || cur) { argv.push(cur); cur = ""; has = false; }
      } else {
        cur += ch; has = true;
      }
    }
    if (has || cur) argv.push(cur);
    return argv;
  }

  // Window geometry -> PTY size (terminal.js formula).
  function geoColsRows(w, h) {
    var cols = Math.floor((w - 44) / 12);
    var rows = Math.floor((h - 128) / 20);
    cols = Math.max(20, Math.min(200, cols));
    rows = Math.max(4, Math.min(60, rows));
    return { cols: cols, rows: rows };
  }

  // createTerminal: creates the terminal model with validated state and
  // intents.
  function createTerminal(opts) {
    opts = opts || {};
    var maxLines = opts.maxLines || 500;
    var maxHistory = opts.maxHistory || 100;
    var lines = [];       // committed scrollback
    var partial = "";     // current line (CR-overwritable)
    var cursor = 0;       // write column in partial
    var pendingEsc = "";  // escape split across feed() chunks
    var history = [];
    var histIdx = -1;
    var draft = "";
    var input = "";
    var listeners = [];

    // pushLine: appends a line to the transcript.
    function pushLine(line) {
      lines.push(line);
      while (lines.length > maxLines) lines.shift();
    }
    // writeChar: writes one character to the terminal grid.
    function writeChar(ch) {
      if (cursor < partial.length) {
        partial = partial.slice(0, cursor) + ch +
          partial.slice(cursor + 1);
      } else {
        while (partial.length < cursor) partial += " ";
        partial += ch;
      }
      cursor++;
    }
    // Length of the escape sequence at s[i] (ESC), or -1 when
    // the chunk ends mid-sequence (caller buffers the tail).
    function escLength(s, i) {
      if (i + 1 >= s.length) return -1;
      var next = s.charAt(i + 1);
      if (next === "[") {
        for (var j = i + 2; j < s.length; j++) {
          var c = s.charCodeAt(j);
          if (c >= 64 && c <= 126) return j - i + 1;
        }
        return -1;
      }
      if (next === "]") {
        for (var k = i + 2; k < s.length; k++) {
          if (s.charCodeAt(k) === 7) return k - i + 1;
          if (s.charCodeAt(k) === 27) {
            if (k + 1 >= s.length) return -1;
            if (s.charAt(k + 1) === "\\") return k - i + 2;
          }
        }
        return -1;
      }
      if (next === "(" || next === ")" || next === "*" ||
          next === "+")
        return i + 2 < s.length ? 3 : -1;
      return 2;
    }

    var term = {
      // Feed raw PTY output text (already base64-decoded by
      // the host/component). ANSI stripped, CR overwrites,
      // BS moves back, tab to next 8-stop, bell ignored.
      feed: function (text) {
        var s = pendingEsc + String(text == null ? "" : text);
        pendingEsc = "";
        var i = 0;
        while (i < s.length) {
          var ch = s.charAt(i);
          var code = s.charCodeAt(i);
          if (code === 27) {
            var len = escLength(s, i);
            if (len < 0) { pendingEsc = s.slice(i); break; }
            i += len;
            continue;
          }
          if (ch === "\n") {
            pushLine(partial);
            partial = ""; cursor = 0;
          } else if (ch === "\r") {
            cursor = 0;
          } else if (code === 8) {
            if (cursor > 0) cursor--;
          } else if (ch === "\t") {
            // next: returns the next entry.
            var next = (Math.floor(cursor / 8) + 1) * 8;
            while (cursor < next) writeChar(" ");
          } else if (code === 7) {
            // bell: ignore
          } else if (code >= 32 && code !== 127) {
            writeChar(ch);
          }
          i++;
        }
        emitTo(listeners, { type: "output" });
        return term.visible();
      },
      // pushLine: appends a line to the transcript.
      pushLine: function (line) {
        pushLine(String(line == null ? "" : line));
      },
      // lines: returns the lines.
      lines: function () { return lines.slice(0); },
      // partial: returns the partial.
      partial: function () { return partial; },
      // cursor: returns the cursor.
      cursor: function () { return cursor; },
      // Lines to paint: scrollback + partial, last `rows`.
      visible: function (rows) {
        var shown = lines.slice(0);
        shown.push(partial);
        if (rows && shown.length > rows)
          shown = shown.slice(shown.length - rows);
        return shown;
      },
      // clear: clears.
      clear: function () {
        lines = []; partial = ""; cursor = 0;
        emitTo(listeners, { type: "clear" });
      },
      // Command history (fallback mode; PTY mode the shell
      // owns it). submit() records + returns argv intent.
      input: function () { return input; },
      // setInput: sets the input.
      setInput: function (text) {
        input = String(text == null ? "" : text);
        if (histIdx !== -1) histIdx = -1;
        draft = input;
        return input;
      },
      // type: returns the type.
      type: function (text) {
        return term.setInput(input + String(text || ""));
      },
      // backspace: returns the backspace.
      backspace: function () {
        return term.setInput(input.slice(0, -1));
      },
      // submit: returns the submit.
      submit: function () {
        var cmd = input;
        var argv = splitArgv(cmd);
        if (!argv.length) return null;
        if (!history.length ||
            history[history.length - 1] !== cmd)
          history.push(cmd);
        while (history.length > maxHistory) history.shift();
        input = ""; draft = ""; histIdx = -1;
        var intent = { type: "run", command: cmd, argv: argv };
        emitTo(listeners, intent);
        return intent;
      },
      // history: returns the change history.
      history: function () { return history.slice(0); },
      // historyUp: returns the history up.
      historyUp: function () {
        if (!history.length) return input;
        if (histIdx === -1) {
          draft = input;
          histIdx = history.length - 1;
        } else if (histIdx > 0) histIdx--;
        input = history[histIdx];
        return input;
      },
      // historyDown: returns the history down.
      historyDown: function () {
        if (histIdx === -1) return input;
        if (histIdx < history.length - 1) {
          histIdx++;
          input = history[histIdx];
        } else {
          histIdx = -1;
          input = draft;
        }
        return input;
      },
      // Snapshot/restore (0.99.9): scrollback, command
      // history and the typed-but-unsubmitted input
      // restore; the partial output line, cursor and
      // any split escape are transient (the PTY that
      // owned them is gone) and reset. Lines/history
      // re-cap to this terminal's limits, last wins.
      snapshot: function () {
        return { lines: lines.slice(0),
          history: history.slice(0), input: input };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        var dropped = 0;
        var nextLines = [];
        var rawLines = Array.isArray(snap.lines)
          ? snap.lines : [];
        for (var i = 0; i < rawLines.length; i++) {
          if (typeof rawLines[i] !== "string") {
            dropped++;
            continue;
          }
          nextLines.push(rawLines[i].slice(0, 4096));
        }
        if (nextLines.length > maxLines) {
          dropped += nextLines.length - maxLines;
          nextLines = nextLines.slice(
            nextLines.length - maxLines);
        }
        lines = nextLines;
        var nextHist = [];
        var rawHist = Array.isArray(snap.history)
          ? snap.history : [];
        for (var j = 0; j < rawHist.length; j++) {
          if (typeof rawHist[j] !== "string" ||
              !rawHist[j]) { dropped++; continue; }
          nextHist.push(rawHist[j].slice(0, 1024));
        }
        if (nextHist.length > maxHistory) {
          dropped += nextHist.length - maxHistory;
          nextHist = nextHist.slice(
            nextHist.length - maxHistory);
        }
        history = nextHist;
        input = typeof snap.input === "string"
          ? snap.input.slice(0, 1024) : "";
        draft = input;
        histIdx = -1;
        partial = "";
        cursor = 0;
        pendingEsc = "";
        emitTo(listeners, { type: "restore",
          lines: lines.length });
        return { ok: true, lines: lines.length,
          history: history.length, dropped: dropped,
          snapshot: term.snapshot() };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) { return subscribe(listeners, fn); }
    };
    return term;
  }

  // ---------------- files ----------------
  // Lexical path handling only; listing/reading is the host
  // service (files.list under a granted root). Navigation
  // can never escape the root: ".." at the root stays.
  function normalizePath(path) {
    var abs = String(path || "").charAt(0) === "/";
    var parts = String(path || "").split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p === "" || p === ".") continue;
      if (p === "..") {
        if (out.length) out.pop();
        // at root: stay (no escape above "/")
      } else out.push(p);
    }
    return (abs ? "/" : "") + out.join("/") || (abs ? "/" : ".");
  }
  // joinPath: joins the path.
  function joinPath(base, name) {
    if (String(name).charAt(0) === "/")
      return normalizePath(name);
    return normalizePath(
      (base === "/" ? "" : base) + "/" + name);
  }
  // formatSize: formats the size.
  function formatSize(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n < 0) return "";
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024)
      return (Math.round(n / 102.4) / 10) + " KiB";
    if (n < 1024 * 1024 * 1024)
      return (Math.round(n / 104857.6) / 10) + " MiB";
    return (Math.round(n / 107374182.4) / 10) + " GiB";
  }

  // createFiles: creates the files model with validated state and
  // intents.
  function createFiles(opts) {
    opts = opts || {};
    var root = normalizePath(opts.root || "/");
    var path = root;
    var entries = [];
    var sortBy = "name";       // name | size | mtime | kind
    var sortDesc = false;
    var dirsFirst = true;
    var showHidden = false;
    var filter = "";
    var selected = 0;
    var listeners = [];

    // withinRoot: returns the within root.
    function withinRoot(p) {
      if (root === "/") return true;
      return p === root || p.indexOf(root + "/") === 0;
    }
    // setEntries: sets the entries.
    function setEntries(list) {
      entries = [];
      var src = list || [];
      for (var i = 0; i < src.length && entries.length < 2000;
           i++) {
        var e = src[i];
        if (!e || typeof e.name !== "string" || !e.name ||
            e.name.indexOf("/") >= 0) continue;
        entries.push({ name: e.name,
          kind: e.kind === "dir" ? "dir" : "file",
          size: isFinite(Number(e.size)) ? Number(e.size) : null,
          mtime: isFinite(Number(e.mtime))
            ? Number(e.mtime) : null });
      }
      selected = 0;
      return entries.length;
    }
    // visibleEntries: reports whether it is visible the entries.
    function visibleEntries() {
      var out = [];
      var q = filter.toLowerCase();
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        if (!showHidden && e.name.charAt(0) === ".") continue;
        if (q && e.name.toLowerCase().indexOf(q) < 0) continue;
        out.push(e);
      }
      out.sort(function (a, b) {
        if (dirsFirst && a.kind !== b.kind)
          return a.kind === "dir" ? -1 : 1;
        var cmp = 0;
        if (sortBy === "size")
          cmp = (a.size || 0) - (b.size || 0);
        else if (sortBy === "mtime")
          cmp = (a.mtime || 0) - (b.mtime || 0);
        else if (sortBy === "kind")
          cmp = a.kind < b.kind ? -1 : (a.kind > b.kind ? 1 : 0);
        if (!cmp) {
          var an = a.name.toLowerCase(), bn = b.name.toLowerCase();
          cmp = an < bn ? -1 : (an > bn ? 1 : 0);
        }
        return sortDesc ? -cmp : cmp;
      });
      return out;
    }
    // decorate: returns the decorate.
    function decorate(list) {
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        out.push({ name: e.name, kind: e.kind,
          icon: e.kind === "dir" ? "folder" : "file",
          size: e.size, sizeText: e.kind === "dir"
            ? "" : formatSize(e.size),
          mtime: e.mtime, path: joinPath(path, e.name),
          selected: i === selected });
      }
      return out;
    }

    var files = {
      // root: returns the root.
      root: function () { return root; },
      // path: returns the path.
      path: function () { return path; },
      // breadcrumbs: returns the breadcrumbs.
      breadcrumbs: function () {
        var rel = root === "/" ? path.slice(1)
          : path.slice(root.length).replace(/^\//, "");
        var crumbs = [{ name: root, path: root }];
        if (rel) {
          var parts = rel.split("/"), acc = root;
          for (var i = 0; i < parts.length; i++) {
            acc = joinPath(acc, parts[i]);
            crumbs.push({ name: parts[i], path: acc });
          }
        }
        return crumbs;
      },
      // Host supplies the listing for the current path
      // (files.list); the model never invents entries.
      setEntries: function (list) {
        var n = setEntries(list);
        emitTo(listeners, { type: "entries", path: path,
          count: n });
        return files.list();
      },
      // list: builds a descriptor list node.
      list: function () { return decorate(visibleEntries()); },
      // setSort: sets the sort.
      setSort: function (by, desc, dirs) {
        if (by === "name" || by === "size" ||
            by === "mtime" || by === "kind") sortBy = by;
        if (desc != null) sortDesc = !!desc;
        if (dirs != null) dirsFirst = !!dirs;
        selected = 0;
        return files.list();
      },
      // sort: sorts.
      sort: function () {
        return { by: sortBy, desc: sortDesc,
          dirsFirst: dirsFirst };
      },
      // setFilter: sets the active filter.
      setFilter: function (q) {
        filter = String(q == null ? "" : q).slice(0, 128);
        selected = 0;
        return files.list();
      },
      // setShowHidden: sets the show hidden.
      setShowHidden: function (on) {
        showHidden = !!on;
        selected = 0;
        return files.list();
      },
      // moveSelection: moves the selection.
      moveSelection: function (delta) {
        var list = visibleEntries();
        if (!list.length) { selected = 0; return null; }
        selected = Math.max(0, Math.min(list.length - 1,
          selected + delta));
        return decorate(list)[selected];
      },
      // select: selects an entry by id.
      select: function (name) {
        var list = visibleEntries();
        for (var i = 0; i < list.length; i++) {
          if (list[i].name === name) {
            selected = i;
            return decorate(list)[i];
          }
        }
        return null;
      },
      // Open an entry: dir -> navigate intent (host lists
      // the new path, then setEntries), file -> open intent
      // (host decides the opener). No name = selected.
      open: function (name) {
        var list = visibleEntries();
        var entry = null;
        if (name) {
          for (var i = 0; i < list.length; i++)
            if (list[i].name === name) entry = list[i];
        } else if (list.length) entry = list[selected];
        if (!entry) return null;
        var target = joinPath(path, entry.name);
        if (entry.kind === "dir") {
          path = target;
          entries = []; // until host lists; never stale
          selected = 0;
          var nav = { type: "navigate", path: path };
          emitTo(listeners, nav);
          return nav;
        }
        var intent = { type: "open-file", path: target,
          name: entry.name };
        emitTo(listeners, intent);
        return intent;
      },
      // up: returns the up.
      up: function () {
        if (path === root) return null;
        path = normalizePath(path + "/..");
        if (!withinRoot(path)) path = root;
        entries = [];
        selected = 0;
        var nav = { type: "navigate", path: path };
        emitTo(listeners, nav);
        return nav;
      },
      // goTo: returns the go to.
      goTo: function (target) {
        var p = normalizePath(
          String(target).charAt(0) === "/"
            ? target : joinPath(path, target));
        if (!withinRoot(p)) p = root; // clamp, never escape
        path = p;
        entries = [];
        selected = 0;
        var nav = { type: "navigate", path: path };
        emitTo(listeners, nav);
        return nav;
      },
      // Snapshot/restore (0.99.9): path + sort/filter
      // preferences restore; the entry listing never
      // does -- it is host service data and stale
      // after a restart, so restore clears it and
      // reports needsList for the host to re-list
      // (the navigate rule). A path outside this
      // instance's root clamps to the root.
      snapshot: function () {
        return { root: root, path: path,
          sortBy: sortBy, sortDesc: sortDesc,
          dirsFirst: dirsFirst,
          showHidden: showHidden, filter: filter };
      },
      // restore: restores state from a snapshot, validating every field.
      restore: function (snap) {
        if (!snap || typeof snap !== "object" ||
            Array.isArray(snap))
          return { ok: false, reason: "bad-snapshot" };
        var target = normalizePath(
          typeof snap.path === "string" && snap.path
            ? snap.path : root);
        path = withinRoot(target) ? target : root;
        if (snap.sortBy === "name" ||
            snap.sortBy === "size" ||
            snap.sortBy === "mtime" ||
            snap.sortBy === "kind")
          sortBy = snap.sortBy;
        if (snap.sortDesc !== undefined)
          sortDesc = !!snap.sortDesc;
        if (snap.dirsFirst !== undefined)
          dirsFirst = !!snap.dirsFirst;
        if (snap.showHidden !== undefined)
          showHidden = !!snap.showHidden;
        filter = typeof snap.filter === "string"
          ? snap.filter.slice(0, 128) : "";
        entries = [];
        selected = 0;
        emitTo(listeners, { type: "restore",
          path: path });
        return { ok: true, path: path,
          needsList: true,
          snapshot: files.snapshot() };
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) { return subscribe(listeners, fn); }
    };
    if (opts.entries) setEntries(opts.entries);
    return files;
  }

  // ---------------- settings ----------------
  // Toggle/choice/range definitions; values validated on
  // set, unknown ids rejected, dirty tracked against the
  // loaded baseline. Persistence is the host's: it reads
  // snapshot(), stores it, and apply()s it next boot.
  // (settings.js Agents panel is service data, not this;
  // these are shell preferences.)
  var DEFAULT_SETTINGS = [
    { id: "appearance", title: "Appearance", kind: "choice",
      desc: "Bright & Cool, dark or light",
      options: ["dark", "light"], value: "dark" },
    { id: "dock-autohide", title: "Dock auto-hide",
      kind: "toggle", desc: "Left dock hides until edge hover",
      value: true },
    { id: "dock-edit", title: "Dock edit mode",
      kind: "toggle", desc: "Show add/remove on dock icons",
      value: false },
    { id: "snap-windows", title: "Edge snap",
      kind: "toggle", desc: "Drag to an edge snaps the window",
      value: true },
    { id: "clock-seconds", title: "Clock seconds",
      kind: "toggle", desc: "Taskbar clock shows HH:MM:SS",
      value: false },
    { id: "terminal-scrollback", title: "Terminal scrollback",
      kind: "range", desc: "Lines kept", min: 100, max: 5000,
      step: 100, value: 500 }
  ];

  // createSettings: creates the settings model with validated state and
  // intents.
  function createSettings(defs) {
    var order = [], byId = {}, values = {}, baseline = {};
    var listeners = [];
    var src = defs || DEFAULT_SETTINGS;
    for (var i = 0; i < src.length; i++) {
      var d = src[i];
      if (!d || typeof d.id !== "string" || !d.id ||
          byId[d.id]) continue;
      var def = { id: d.id,
        title: cleanText(d.title || d.id, 64),
        desc: cleanText(d.desc, 120),
        kind: (d.kind === "choice" || d.kind === "range")
          ? d.kind : "toggle",
        options: d.options ? d.options.slice(0) : null,
        min: d.min, max: d.max, step: d.step || 1 };
      byId[def.id] = def;
      order.push(def.id);
      var v = validate(def, d.value);
      values[def.id] = v.ok ? v.value : defaultFor(def);
      baseline[def.id] = values[def.id];
    }
    // defaultFor: returns the default for.
    function defaultFor(def) {
      if (def.kind === "choice")
        return def.options && def.options.length
          ? def.options[0] : "";
      if (def.kind === "range") return def.min || 0;
      return false;
    }
    // validate: validates.
    function validate(def, value) {
      if (def.kind === "toggle") {
        if (typeof value !== "boolean")
          return { ok: false, error: def.id + " wants boolean" };
        return { ok: true, value: value };
      }
      if (def.kind === "choice") {
        var opts = def.options || [];
        for (var i = 0; i < opts.length; i++)
          if (opts[i] === value) return { ok: true, value: value };
        return { ok: false,
          error: def.id + ": not an option: " + String(value) };
      }
      var n = Number(value);
      if (!isFinite(n))
        return { ok: false, error: def.id + " wants a number" };
      if (def.min != null && n < def.min) n = def.min;
      if (def.max != null && n > def.max) n = def.max;
      if (def.step > 1)
        n = Math.round(n / def.step) * def.step;
      return { ok: true, value: n };
    }

    var settings = {
      // defs: returns the defs.
      defs: function () {
        var out = [];
        for (var i = 0; i < order.length; i++) {
          var d = byId[order[i]];
          out.push({ id: d.id, title: d.title, desc: d.desc,
            kind: d.kind, options: d.options
              ? d.options.slice(0) : null,
            min: d.min, max: d.max, step: d.step,
            value: values[d.id],
            dirty: values[d.id] !== baseline[d.id] });
        }
        return out;
      },
      // get: returns.
      get: function (id) {
        return byId[id] ? values[id] : undefined;
      },
      // set: sets.
      set: function (id, value) {
        var def = byId[id];
        if (!def)
          return { ok: false, error: "unknown setting: " + id };
        var v = validate(def, value);
        if (!v.ok) return v;
        var changed = values[id] !== v.value;
        values[id] = v.value;
        if (changed)
          emitTo(listeners, { type: "setting", id: id,
            value: v.value });
        return { ok: true, value: v.value, changed: changed };
      },
      // toggle: toggles.
      toggle: function (id) {
        var def = byId[id];
        if (!def || def.kind !== "toggle")
          return { ok: false,
            error: "not a toggle: " + id };
        return settings.set(id, !values[id]);
      },
      // Cycle a choice (dock/settings row click).
      cycle: function (id) {
        var def = byId[id];
        if (!def || def.kind !== "choice" || !def.options)
          return { ok: false, error: "not a choice: " + id };
        var at = def.options.indexOf(values[id]);
        return settings.set(id,
          def.options[(at + 1) % def.options.length]);
      },
      // dirty: reports whether it needs repainting.
      dirty: function () {
        var out = [];
        for (var i = 0; i < order.length; i++)
          if (values[order[i]] !== baseline[order[i]])
            out.push(order[i]);
        return out;
      },
      // Mark current values saved (host persisted them).
      markSaved: function () {
        for (var i = 0; i < order.length; i++)
          baseline[order[i]] = values[order[i]];
      },
      // reset: resets.
      reset: function () {
        for (var i = 0; i < order.length; i++)
          values[order[i]] = baseline[order[i]];
        emitTo(listeners, { type: "reset" });
      },
      // snapshot: returns a serialisable snapshot of the state for the host
      // to persist.
      snapshot: function () {
        var out = {};
        for (var i = 0; i < order.length; i++)
          out[order[i]] = values[order[i]];
        return out;
      },
      // Load persisted values: unknown/invalid entries are
      // reported and skipped, never applied. Becomes the
      // new baseline (it came from storage).
      apply: function (obj) {
        var errors = [], applied = [];
        if (!obj || typeof obj !== "object")
          return { ok: false, errors: ["not an object"],
            applied: [] };
        for (var id in obj) {
          var r = settings.set(id, obj[id]);
          if (r.ok) applied.push(id);
          else errors.push(r.error);
        }
        settings.markSaved();
        return { ok: errors.length === 0, errors: errors,
          applied: applied };
      },
      // Snapshot restore (0.99.9): the persistence
      // door over apply() -- same validation and
      // baseline rule; ok is false when any entry
      // was refused, with the applied set named.
      restore: function (snap) {
        var r = settings.apply(snap);
        r.snapshot = settings.snapshot();
        return r;
      },
      // subscribe: subscribes a listener to state changes.
      subscribe: function (fn) { return subscribe(listeners, fn); }
    };
    return settings;
  }

  return { createLauncher: createLauncher,
    createTerminal: createTerminal, createFiles: createFiles,
    createSettings: createSettings, stripAnsi: stripAnsi,
    splitArgv: splitArgv, geoColsRows: geoColsRows,
    normalizePath: normalizePath, joinPath: joinPath,
    formatSize: formatSize, DEFAULT_APPS: DEFAULT_APPS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS, TOKENS: TOKENS };
})();

if (typeof module !== "undefined" && module.exports)
  module.exports = AppsModel;
if (typeof globalThis !== "undefined")
  globalThis.AppsModel = AppsModel;
