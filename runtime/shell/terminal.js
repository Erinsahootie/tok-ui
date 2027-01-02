// Terminal: real PTY shell (rust-services process.run
// {pty:true}). One long-lived /bin/sh owns the prompt, line
// editing, history and job control; keystrokes go through
// process.input (Ctrl-C is byte 0x03, the line discipline
// signals the foreground group), merged stream:"pty" output
// is rendered with ANSI/CR handling, and window resize sends
// process.resize (cols/rows from geometry at the 12px
// monospace advance). Scrollback keeps the last 500 lines.
//
// Fallback: if the daemon refuses PTY mode itself (error
// code invalid/internal, e.g. an older rust-services), the
// terminal visibly drops to command-at-a-time argv mode and
// says so in the status line. A capability denial is NOT a
// fallback trigger -- it would deny there too; it shows as a
// visible denied line and Restart retries the PTY.
var MAX_LINES = 500;

var state = {
  lines: [],
  partial: "",        // current line, CR-overwritable
  cursor: 0,          // write column within partial
  status: "starting /bin/sh (pty)...",
  mode: "pty",        // pty | fallback | denied | exited
  handle: null,
  pid: null,
  awaiting: false,
  pending: [],
  cols: 52,
  rows: 12,
  // fallback command-at-a-time state
  input: "",
  history: [],
  histIdx: -1,
  draft: "",
  running: false
};

// pushLine: appends a line to the transcript.
// UI: links to prompt-line, ctrlc-btn, clear-btn, restart-btn, term-status.
function pushLine(line) {
  state.lines.push(line);
  while (state.lines.length > MAX_LINES) state.lines.shift();
}

// geoColsRows: returns terminal columns and rows for the geometry.
// UI: links to prompt-line, ctrlc-btn, clear-btn, restart-btn, term-status.
function geoColsRows(w, h) {
  var cols = Math.floor((w - 44) / 12);
  var rows = Math.floor((h - 128) / 20);
  if (cols < 20) cols = 20;
  if (cols > 200) cols = 200;
  if (rows < 4) rows = 4;
  if (rows > 60) rows = 60;
  return { cols: cols, rows: rows };
}

// render: renders the interface source for the current state.
// UI: links to prompt-line, ctrlc-btn, clear-btn, restart-btn, term-status.
function render() {
  var shown = state.lines.slice(0);
  shown.push(state.partial + "_");
  if (shown.length > state.rows) {
    shown = shown.slice(shown.length - state.rows);
  }
  var out = 'window "Terminal" {\n  col gap=2 pad=2 grow=1 {\n' +
    '    panel grow=1 {\n';
  for (var i = 0; i < shown.length; i++) {
    out += '      label "' + ui.esc(shown[i] || " ") +
      '" nowrap shrink=1\n';
  }
  out += '    }\n';
  if (state.mode === "fallback") {
    out += '    label "> ' + ui.esc(state.input) +
      '_" wrap id=prompt-line\n';
  }
  out += '    row gap=2 align=center {\n' +
    '      button "Ctrl-C" ghost shrink=0 id=ctrlc-btn\n' +
    '      button "Clear" ghost shrink=0 id=clear-btn\n' +
    '      button "Restart" ghost shrink=0 id=restart-btn\n' +
    '      spacer\n' +
    '      label "' + ui.esc(state.status) +
      '" dim nowrap shrink=1 id=term-status\n' +
    '    }\n  }\n}\n';
  return out;
}

ui.action("prompt-line", { label: "Terminal input", kind: "input" });
ui.action("ctrlc-btn", { label: "Ctrl-C", kind: "button" });
ui.action("clear-btn", { label: "Clear", kind: "button" });
ui.action("restart-btn", { label: "Restart shell", kind: "button" });
ui.template(render);

// --- PTY output: ANSI strip, CR overwrite, BS, tab, bell ---
function feedText(text) {
  var i = 0;
  while (i < text.length) {
    var ch = text[i];
    var code = text.charCodeAt(i);
    if (code === 27) {
      // ESC [ ... final byte (@-~) : CSI, strip (SGR etc.)
      // ESC ] ... BEL or ESC \ : OSC, strip. Other ESC x: strip.
      if (text[i + 1] === "[") {
        i += 2;
        while (i < text.length) {
          var c = text.charCodeAt(i);
          i++;
          if (c >= 64 && c <= 126) break;
        }
        continue;
      }
      if (text[i + 1] === "]") {
        i += 2;
        while (i < text.length && text.charCodeAt(i) !== 7) {
          if (text.charCodeAt(i) === 27 &&
              text[i + 1] === "\\") { i++; break; }
          i++;
        }
        i++;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch === "\n") {
      pushLine(state.partial);
      state.partial = "";
      state.cursor = 0;
    } else if (ch === "\r") {
      state.cursor = 0;
    } else if (code === 8) {
      if (state.cursor > 0) state.cursor--;
    } else if (ch === "\t") {
      // next: returns the next entry.
      var next = (Math.floor(state.cursor / 8) + 1) * 8;
      while (state.cursor < next) writeChar(" ");
    } else if (code === 7) {
      // bell: ignore
    } else if (code >= 32 && code !== 127) {
      writeChar(ch);
    }
    i++;
  }
  ui.update();
}
// writeChar: writes one character to the terminal grid.
function writeChar(ch) {
  if (state.cursor < state.partial.length) {
    state.partial = state.partial.slice(0, state.cursor) + ch +
      state.partial.slice(state.cursor + 1);
  } else {
    while (state.partial.length < state.cursor) {
      state.partial += " ";
    }
    state.partial += ch;
  }
  state.cursor++;
}

// onOutput: handles shell output arriving from the host.
// UI: terminal element events.
function onOutput(data) {
  feedText(services.decodeText(data.data_base64 || ""));
}
// onExit: handles the shell process exiting.
// UI: terminal element events.
function onExit(data) {
  var code = data.code === undefined || data.code === null
    ? "?" : data.code;
  if (state.mode === "fallback") {
    pushLine("[exit " + code + "]");
    state.status = "fallback exit " + code;
    state.running = false;
    state.handle = null;
    ui.update();
    return;
  }
  pushLine("[shell exited " + code + " -- Restart to relaunch]");
  state.status = "shell exited " + code;
  state.mode = "exited";
  state.handle = null;
  state.pid = null;
  ui.update();
}

services.on("process.output", function (data) {
  if (!data) return;
  if (state.awaiting) {
    state.pending.push({ kind: "output", data: data });
  } else if (state.handle !== null &&
             data.handle === state.handle) {
    onOutput(data);
  }
});
services.on("process.exit", function (data) {
  if (!data) return;
  if (state.awaiting) {
    state.pending.push({ kind: "exit", data: data });
  } else if (state.handle !== null &&
             data.handle === state.handle) {
    onExit(data);
  }
});

// adoptHandle: adopts a host session handle.
function adoptHandle(r) {
  state.awaiting = false;
  state.handle = r && r.handle !== undefined && r.handle !== null
    ? r.handle : null;
  state.pid = r && r.pid !== undefined ? r.pid : null;
  if (state.handle === null) {
    state.pending = [];
    pushLine("process.run returned no handle");
    state.status = "process.run returned no handle";
    state.mode = "exited";
    ui.update();
    return false;
  }
  var pending = state.pending;
  state.pending = [];
  for (var i = 0; i < pending.length; i++) {
    if (pending[i].data.handle !== state.handle) continue;
    if (pending[i].kind === "output") onOutput(pending[i].data);
    else onExit(pending[i].data);
  }
  ui.update();
  return true;
}

// startPty: starts the pseudo-terminal session through the host.
function startPty() {
  state.mode = "pty";
  state.awaiting = true;
  state.pending = [];
  state.status = "starting /bin/sh (pty)...";
  ui.update();
  services.call("process.run", {
    argv: ["/bin/sh"], pty: true,
    cols: state.cols, rows: state.rows
  }).then(function (r) {
    if (adoptHandle(r)) {
      // no pid in rendered text: frame parity across runs
      state.status = "pty " + state.cols + "x" + state.rows;
      ui.update();
    }
  }).catch(function (e) {
    state.awaiting = false;
    state.pending = [];
    var msg = e && e.message ? e.message : "process.run failed";
    if (msg.indexOf("denied:") === 0) {
      // Capability denial: visible, no fallback (same gate).
      state.mode = "denied";
      pushLine(msg);
      state.status = msg;
      ui.update();
      return;
    }
    // PTY itself unavailable (old daemon): labelled fallback.
    state.mode = "fallback";
    pushLine("PTY unavailable (" + msg + ")");
    pushLine("Fallback: command-at-a-time, no stdin.");
    state.status = "fallback (no PTY)";
    ui.update();
  });
}

// sendInput: sends the input.
function sendInput(text) {
  if (state.handle === null) return;
  services.call("process.input", {
    handle: state.handle,
    data_base64: services.encodeText(text)
  }).catch(function (e) {
    var msg = e && e.message ? e.message : "input failed";
    state.status = msg;
    ui.update();
  });
}

// --- fallback command-at-a-time (labelled, see header) ---
function splitArgv(cmd) {
  var bits = cmd.split(" "), argv = [];
  for (var i = 0; i < bits.length; i++) {
    var sub = bits[i].split("\t");
    for (var j = 0; j < sub.length; j++) {
      if (sub[j]) argv.push(sub[j]);
    }
  }
  return argv;
}
// runFallback: runs the fallback.
function runFallback() {
  var cmd = state.input;
  var argv = splitArgv(cmd);
  if (!argv.length) return;
  if (state.running) {
    state.status = "already running; wait for exit";
    ui.update();
    return;
  }
  state.history.push(cmd);
  state.input = "";
  state.draft = "";
  state.histIdx = -1;
  pushLine("$ " + cmd);
  state.status = "fallback running: " + argv[0];
  state.running = true;
  state.awaiting = true;
  state.pending = [];
  ui.update();
  services.call("process.run", { argv: argv }).then(function (r) {
    adoptHandle(r);
  }).catch(function (e) {
    state.awaiting = false;
    state.pending = [];
    state.running = false;
    state.handle = null;
    var msg = e && e.message ? e.message : "process.run failed";
    pushLine(msg);
    state.status = msg;
    ui.update();
  });
}

// --- geometry: cols/rows follow window size ---
shell.onState(function (st) {
  for (var i = 0; i < st.components.length; i++) {
    var c = st.components[i];
    if (c.name !== "terminal") continue;
    var g = geoColsRows(c.w, c.h);
    if (g.cols !== state.cols || g.rows !== state.rows) {
      state.cols = g.cols;
      state.rows = g.rows;
      if (state.mode === "pty" && state.handle !== null) {
        services.call("process.resize", {
          handle: state.handle,
          cols: state.cols, rows: state.rows
        }).then(function () {
          state.status = "pty " + state.cols + "x" +
            state.rows;
          ui.update();
        }).catch(function () { /* status stays; resize is best-effort visible via stty */ });
      }
      ui.update();
    }
  }
});

// --- input ---
ui.onInput(function (text) {
  if (!text) return;
  if (state.mode === "pty") { sendInput(text); return; }
  if (state.mode === "fallback") {
    state.input += text;
    if (state.histIdx !== -1) state.histIdx = -1;
    state.draft = state.input;
    ui.update();
  }
});

var KEY_BYTES = {
  Enter: "\r", Backspace: "\x7f", Tab: "\t", Escape: "\x1b",
  ArrowUp: "\x1b[A", ArrowDown: "\x1b[B",
  ArrowRight: "\x1b[C", ArrowLeft: "\x1b[D",
  Home: "\x1b[H", End: "\x1b[F", Delete: "\x1b[3~",
  PageUp: "\x1b[5~", PageDown: "\x1b[6~",
  "ctrl+c": "\x03", "Ctrl-C": "\x03", "ctrl+d": "\x04",
  "Ctrl-D": "\x04", "ctrl+z": "\x1a", "Ctrl-Z": "\x1a",
  "ctrl+l": "\x0c", "Ctrl-L": "\x0c", "ctrl+a": "\x01",
  "ctrl+e": "\x05", "ctrl+u": "\x15", "ctrl+k": "\x0b",
  "ctrl+w": "\x17", "ctrl+r": "\x12"
};

ui.onKey(function (key) {
  if (state.mode === "pty") {
    var bytes = KEY_BYTES[key];
    if (bytes !== undefined) sendInput(bytes);
    return;
  }
  if (state.mode !== "fallback") return;
  if (key === "Enter") runFallback();
  else if (key === "Backspace") {
    state.input = state.input.slice(0,
      Math.max(0, state.input.length - 1));
    state.draft = state.input;
    ui.update();
  } else if (key === "ArrowUp") {
    if (state.history.length) {
      if (state.histIdx === -1) {
        state.draft = state.input;
        state.histIdx = state.history.length - 1;
      } else if (state.histIdx > 0) state.histIdx--;
      state.input = state.history[state.histIdx];
      ui.update();
    }
  } else if (key === "ArrowDown") {
    if (state.histIdx !== -1) {
      if (state.histIdx < state.history.length - 1) {
        state.histIdx++;
        state.input = state.history[state.histIdx];
      } else {
        state.histIdx = -1;
        state.input = state.draft;
      }
      ui.update();
    }
  } else if (key === "Escape") {
    state.input = "";
    state.draft = "";
    state.histIdx = -1;
    ui.update();
  }
});

ui.on("ctrlc-btn", "click", function () {
  if (state.mode === "pty") sendInput("\x03");
});
ui.on("clear-btn", "click", function () {
  state.lines = [];
  if (state.mode === "pty") sendInput("\x0c");
  else state.partial = "";
  state.status = state.mode === "pty"
    ? state.status : "cleared";
  ui.update();
});
ui.on("restart-btn", "click", function () {
  if (state.handle !== null) {
    var h = state.handle;
    state.handle = null;
    services.call("process.kill", { handle: h })
      .catch(function () {});
  }
  state.lines = [];
  state.partial = "";
  state.cursor = 0;
  startPty();
});

startPty();
