// Children-block demo (Round 14): declarative embed with
// a children block -- named header/footer slots plus
// default-slot content, no JS string props. The ping
// button inside the block keeps the parent's id, so its
// click lands here; the count label re-renders through
// the block on every update. A nested declarative embed
// (badge) lives inside the default slot.
var pings = 0;
ui.on("ping", "click", function () { pings++; ui.update(); });
ui.template(function () {
  return 'window "Children demo" { col pad=4 gap=3 {' +
    ' label "pings ' + pings + '" bold id=status' +
    ' embed "card.tui" key=card {' +
    '   slot header { label "header from parent" bold id=head }' +
    '   label "default slot, pings ' + pings + '" id=body' +
    '   embed "badge.tui" key=note text="nested in slot"' +
    '   slot footer { button "ping parent" id=ping primary }' +
    ' }' +
    ' } }';
});
