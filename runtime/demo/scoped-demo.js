// Scoped-slot demo (Round 15): the rows component passes
// {item, index, owner} back into this parent's slot
// content. Declarative children block: {{count}} in the
// header, one button per row with a scoped id
// (pick-{{index}}) -- ids stay the parent's, so clicks
// land here with the row known from the id.
var picked = "none";
for (var i = 0; i < 3; i++) {
  (function (n) {
    ui.on("pick-" + n, "click", function () {
      picked = "row " + n;
      ui.update();
    });
  })(i);
}
ui.template(function () {
  return 'window "Scoped demo" { col pad=4 gap=3 {' +
    ' label "picked ' + picked + '" bold id=status' +
    ' embed "rows.tui" key=rows {' +
    '   slot header { label "header: {{count}} rows" bold id=head }' +
    '   slot row { button "{{index}}: {{item}} ({{owner.name}})" id=pick-{{index}} }' +
    ' }' +
    ' } }';
});
