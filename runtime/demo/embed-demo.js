// Embed demo: one counter component, two independent
// instances (ui.embed), plus a logic-free badge embedded
// declaratively in the template source. Clicking one
// counter's + / - never touches the other: state is per
// instance and ids are namespaced (main--apples--inc,
// main--pears--inc).
var apples = ui.embed("counter.tui",
                      { key: "apples", label: "Apples", start: 2 });
var pears = ui.embed("counter.tui",
                     { key: "pears", label: "Pears", start: 5 });

ui.template(function () {
  return 'window "Embed demo" { col pad=4 gap=3 {' +
    ' label "Two counters, one component" bold ' +
    apples.render() + ' ' + pears.render() +
    ' embed "badge.tui" key=note text="static .tui embed"' +
    ' } }';
});
