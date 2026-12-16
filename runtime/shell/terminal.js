// Terminal: shell v1 command runner (~668x380 region).
// Type a command, Enter (or Run) executes it via
// services.call("process.run", {argv}); streamed
// process.output for our handle lands in the scrollback,
// process.exit appends "[exit N]". ArrowUp/ArrowDown (or the
// Hist buttons) walk command history, preserving the draft
// being typed. Clear empties the scrollback.
//
// Honest seams:
// - Command-at-a-time, NO PTY and NO stdin: a second command
//   cannot start while one is running (Run says so instead of
//   queueing), interactive programs cannot be fed input, and
//   there is no Ctrl-C / signal path. Output is whatever the
//   process writes to stdout/stderr, merged in arrival order.
// - No shell: argv is split on whitespace only. No quoting,
//   no pipes/redirection/globs/env expansion -- "echo a|b"
//   passes "a|b" as a literal argument. Use an explicit
//   interpreter argv (e.g. /bin/sh -c ...) if you need one,
//   subject to the capability token.
// - Scrollback keeps the last 200 lines, shows the last 14;
//   long lines wrap when the panel has height for it, but a
//   full 14-line scrollback shrinks/ellipsizes wrapping lines
//   to fit -- the cap is lines, not pixels.
// - A capability denial is a visible "denied: ..." line plus
//   status; the terminal stays usable for the next command.
var MAX_LINES = 200;   // stored scrollback lines
var SHOW_LINES = 14;   // rendered scrollback lines

var state = {
  lines: [
    "Type a command and press Enter.",
    "One command at a time; no PTY, no stdin."
  ],
  partial: "",       // streamed output not yet newline-ended
  input: "",
  status: "ready",
  running: false,
  handle: null,      // handle of the running process, if known
  awaiting: false,   // process.run called, handle not back yet
  pending: [],       // events seen while awaiting (see below)
  history: [],
  histIdx: -1,       // -1 = editing the current draft
  draft: ""
};

function pushLine(line) {
  state.lines.push(line);
  while (state.lines.length > MAX_LINES) state.lines.shift();
}

function render() {
  var shown = state.lines.slice(0);
  if (state.partial) shown.push(state.partial);
  if (shown.length > SHOW_LINES) {
    shown = shown.slice(shown.length - SHOW_LINES);
  }
  var out = 'window "Terminal" {\n  col gap=2 pad=2 grow=1 {\n' +
    '    panel grow=1 {\n';
  if (!shown.length) shown = [""];
  for (var i = 0; i < shown.length; i++) {
    // A single space keeps an empty line at full line height.
    out += '      label "' + ui.esc(shown[i] || " ") + '" wrap\n';
  }
  out += '    }\n' +
    '    label "> ' + ui.esc(state.input) + '_" wrap id=prompt-line\n' +
    '    row gap=2 align=center {\n' +
    '      button "Run" icon=term primary shrink=0 id=run-btn\n' +
    '      button "Clear" ghost shrink=0 id=clear-btn\n' +
    '      button "Hist up" ghost shrink=0 id=hist-up\n' +
    '      button "Hist down" ghost shrink=0 id=hist-down\n' +
    '      spacer\n' +
    '      label "' + ui.esc(state.status) +
      '" dim nowrap shrink=1 id=term-status\n' +
    '    }\n  }\n}\n';
  return out;
}

ui.template(render);

// --- output streaming -------------------------------------------------
// Events can arrive before the process.run Promise resolves
// with our handle (fast process, slow reply), and events for
// other components' processes may be broadcast here too. While
// awaiting our handle we buffer events; once it lands we
// replay only the ones that were ours and drop the rest.
function onOutput(data) {
  var text = services.decodeText(data.data_base64 || "");
  // Normalise for the bitmap font: drop CR, expand tabs.
  text = text.split("\r").join("").split("\t").join("    ");
  var buf = state.partial + text;
  var parts = buf.split("\n");
  state.partial = parts.pop();
  for (var i = 0; i < parts.length; i++) pushLine(parts[i]);
  ui.update();
}

function onExit(data) {
  if (state.partial) {
    pushLine(state.partial);
    state.partial = "";
  }
  var code = data.code === undefined ? "?" : data.code;
  pushLine("[exit " + code + "]");
  state.status = "exit " + code;
  state.running = false;
  state.handle = null;
  ui.update();
}

services.on("process.output", function (data) {
  if (!data) return;
  if (state.awaiting) {
    state.pending.push({ kind: "output", data: data });
  } else if (state.running && data.handle === state.handle) {
    onOutput(data);
  }
});
services.on("process.exit", function (data) {
  if (!data) return;
  if (state.awaiting) {
    state.pending.push({ kind: "exit", data: data });
  } else if (state.running && data.handle === state.handle) {
    onExit(data);
  }
});

// --- running ----------------------------------------------------------
function splitArgv(cmd) {
  var raw = cmd.split(" ");
  var argv = [];
  for (var i = 0; i < raw.length; i++) {
    // Tabs cannot be typed, but history/paste might hold them.
    var bits = raw[i].split("\t");
    for (var j = 0; j < bits.length; j++) {
      if (bits[j]) argv.push(bits[j]);
    }
  }
  return argv;
}

function run() {
  var cmd = state.input;
  var argv = splitArgv(cmd);
  if (!argv.length) return;  // empty command: no-op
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
  state.status = "running: " + argv[0];
  state.running = true;
  state.awaiting = true;
  state.pending = [];
  ui.update();

  services.call("process.run", { argv: argv }).then(function (r) {
    state.awaiting = false;
    state.handle = r && r.handle !== undefined && r.handle !== null
      ? r.handle : null;
    if (state.handle === null) {
      // No handle means no events can ever be matched to this
      // run; fail visibly instead of wedging in "running".
      state.pending = [];
      state.running = false;
      pushLine("process.run returned no handle");
      state.status = "process.run returned no handle";
      ui.update();
      return;
    }
    var pending = state.pending;
    state.pending = [];
    for (var i = 0; i < pending.length; i++) {
      if (pending[i].data.handle !== state.handle) continue;
      if (pending[i].kind === "output") onOutput(pending[i].data);
      else onExit(pending[i].data);
    }
    ui.update();
  }).catch(function (e) {
    // Capability denial lands here: visible line + status, and
    // the terminal is immediately usable again.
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

// --- editing + history --------------------------------------------------
function edited() {
  // Editing a recalled history line makes it the current draft.
  if (state.histIdx !== -1) state.histIdx = -1;
  state.draft = state.input;
}

function histUp() {
  if (!state.history.length) return;
  if (state.histIdx === -1) {
    state.draft = state.input;
    state.histIdx = state.history.length - 1;
  } else if (state.histIdx > 0) {
    state.histIdx--;
  }
  state.input = state.history[state.histIdx];
  ui.update();
}

function histDown() {
  if (state.histIdx === -1) return;
  if (state.histIdx < state.history.length - 1) {
    state.histIdx++;
    state.input = state.history[state.histIdx];
  } else {
    state.histIdx = -1;
    state.input = state.draft;
  }
  ui.update();
}

ui.onInput(function (text) {
  if (!text) return;
  state.input += text;
  edited();
  ui.update();
});

ui.onKey(function (key) {
  if (key === "Enter") {
    run();
  } else if (key === "Backspace") {
    if (state.input.length) {
      state.input = state.input.slice(0, state.input.length - 1);
      edited();
      ui.update();
    }
  } else if (key === "ArrowUp") {
    histUp();
  } else if (key === "ArrowDown") {
    histDown();
  } else if (key === "Escape") {
    state.input = "";
    edited();
    ui.update();
  }
});

ui.on("run-btn", "click", run);
ui.on("clear-btn", "click", function () {
  state.lines = [];
  state.partial = "";
  state.status = "cleared";
  ui.update();
});
ui.on("hist-up", "click", histUp);
ui.on("hist-down", "click", histDown);
