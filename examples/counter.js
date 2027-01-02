// Counter logic: state + template + actions. No services
// needed, so it runs under any capability token. Run with
// the component runtime (see examples/README.md).
var n = 0;
// render: renders the interface source for the current state.
// UI: links to count, dec, inc, reset.
function render() {
  return 'window "Counter" {\n' +
    '  col gap=3 pad=4 grow=1 {\n' +
    '    heading "' + n + '" id=count\n' +
    '    row gap=2 {\n' +
    '      button "-1" id=dec\n' +
    '      button "+1" primary id=inc\n' +
    '      button "Reset" ghost id=reset\n' +
    '    }\n' +
    '    label "clicks dispatch through the same door agents use" dim wrap\n' +
    '  }\n}\n';
}
ui.template(render);
ui.action("inc", { label: "+1", kind: "button" });
ui.action("dec", { label: "-1", kind: "button" });
ui.action("reset", { label: "Reset", kind: "button" });
ui.on("inc", "click", function () { n += 1; ui.update(); });
ui.on("dec", "click", function () { n -= 1; ui.update(); });
ui.on("reset", "click", function () { n = 0; ui.update(); });
