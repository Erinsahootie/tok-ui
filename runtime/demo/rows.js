// Rows logic (Round 15 scoped slots): one `row` slot
// occurrence per item, each with its own scope. The
// fallback shows the same placeholders when the parent
// provides no row slot.
var items = ui.props.items || [
  { name: "violet", owner: "Alpha" },
  { name: "turquoise", owner: "Beta" },
  { name: "vibrant blue", owner: "Alpha" }
];
ui.template(function () {
  var out = 'panel { col pad=3 gap=2 { ' +
    ui.slot("header", 'label "{{count}} rows" bold',
            { count: items.length });
  for (var i = 0; i < items.length; i++) {
    out += ui.slot("row",
      'label "{{index}}: {{item}} ({{owner.name}})"',
      { item: items[i].name, index: i,
        owner: { name: items[i].owner } });
  }
  return out + ' } }';
});
