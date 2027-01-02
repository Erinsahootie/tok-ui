// Files panel: the runtime v1 demo component.
// Structure (.tui, generated from state) + logic (this file).
// On load: system.info header + files.list of the granted root.
// Run button: process.run /bin/echo, streamed output into the
// panel. A token without process:run gets a visible denial in
// the status line; the component keeps running.
var state = {
  sys: "loading system info",
  files: [],
  output: "",
  status: "loading"
};

// render: renders the interface source for the current state.
// UI: links to sys-line, run-btn, status, output.
function render() {
  var items = "";
  for (var i = 0; i < state.files.length; i++) {
    var f = state.files[i];
    items += '        item "' + ui.esc(f.name) + '"' +
             (f.kind === "dir" ? " icon=folder" : " icon=file") + "\n";
  }
  if (!state.files.length) items = '        item "(no files)"\n';
  return 'window "Files" {\n' +
    '  col gap=3 pad=4 grow=1 {\n' +
    '    label "' + ui.esc(state.sys) + '" dim id=sys-line\n' +
    '    panel grow=1 {\n' +
    '      label "Files" bold\n' +
    '      list {\n' + items + '      }\n' +
    '    }\n' +
    '    row gap=2 {\n' +
    '      button "Run echo" icon=term primary id=run-btn\n' +
    '      label "' + ui.esc(state.status) + '" id=status\n' +
    '    }\n' +
    '    panel {\n' +
    '      label "Output" bold\n' +
    '      label "' + ui.esc(state.output || "(nothing yet)") + '" id=output\n' +
    '    }\n' +
    '  }\n' +
    '}\n';
}

ui.template(render);

services.call("system.info", {}).then(function (info) {
  state.sys = info.hostname + "  kernel " + info.kernel +
              "  cpus " + info.cpu_count;
  ui.update();
}).catch(function (e) {
  state.sys = "system.info failed: " + e.message;
  ui.update();
});

services.call("files.list", { path: ui.root() }).then(function (r) {
  state.files = r.entries;
  state.status = r.entries.length + " entries in " + ui.root();
  ui.update();
}).catch(function (e) {
  state.status = "files.list failed: " + e.message;
  ui.update();
});

var runHandle = null;
services.on("process.output", function (data) {
  if (data.handle !== runHandle) return;
  state.output += services.decodeText(data.data_base64);
  ui.update();
});
services.on("process.exit", function (data) {
  if (data.handle !== runHandle) return;
  state.status = "exit " + data.code;
  ui.update();
});

ui.action("run-btn", { label: "Run echo", kind: "button" });
ui.on("run-btn", "click", function () {
  state.output = "";
  state.status = "running";
  ui.update();
  services.call("process.run",
    { argv: ["/bin/echo", "hello from rust-services"] }
  ).then(function (r) {
    runHandle = r.handle;
  }).catch(function (e) {
    // Capability denial lands here: visible, component survives.
    state.status = "run failed: " + e.message;
    state.output = "(denied)";
    ui.update();
  });
});
