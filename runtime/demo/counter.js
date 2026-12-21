// Counter logic: evaluated fresh per embedded instance, so
// every instance has its own count. ui.props carries the
// parent's props; ui.on ids are raw ("inc") -- the prelude
// namespaces them per instance in the scene and routes
// clicks back here. ui.update() re-renders the root.
var count = Number(ui.props.start) || 0;

ui.template(function () {
  return 'panel { col pad=3 gap=2 {' +
    ' label "' + ui.esc(ui.props.label || "Count") + ': ' +
      count + '" bold id=count' +
    ' row gap=2 { button "-" id=dec' +
    ' button "+" primary id=inc } } }';
});

ui.action("inc", { label: "Increment", kind: "button" });
ui.action("dec", { label: "Decrement", kind: "button" });
ui.on("inc", "click", function () { count++; ui.update(); });
ui.on("dec", "click", function () { count--; ui.update(); });
