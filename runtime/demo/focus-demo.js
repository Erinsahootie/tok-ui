// Focus/slots/unmount demo (Round 10): two note instances
// with parent-owned slot content. Clicking a note focuses
// it and typed input lands there; Tab cycles a -> b ->
// root; "unmount a" runs its onUnmount hook, clears its
// timer and removes it; "remount a" embeds a fresh one.
var gone = "";
var pings = 0;
var showA = true;
var rootText = "";

// makeNote: builds a note entry.
// UI: links to ping-, status, toggle-a.
function makeNote(key, label) {
  return ui.embed("note.tui", {
    key: key,
    label: label,
    // onGone: returns the on gone.
    // UI: links to ping-, status, toggle-a.
    onGone: function (k) { gone = k; },
    children: 'button "ping parent" id=ping-' + key
  });
}
var a = makeNote("a", "Alpha");
var b = makeNote("b", "Beta");

ui.on("ping-a", "click", function () { pings++; ui.update(); });
ui.on("ping-b", "click", function () { pings++; ui.update(); });
ui.on("toggle-a", "click", function () {
  if (showA) {
    a.unmount();
    showA = false;
  } else {
    a = makeNote("a", "Alpha");
    showA = true;
  }
  ui.update();
});
ui.onInput(function (t) { rootText += t; ui.update(); });

ui.template(function () {
  return 'window "Focus demo" { col pad=4 gap=3 {' +
    ' label "pings ' + pings + ' gone ' + (gone || "-") +
      ' root ' + ui.esc(rootText) + '" bold id=status' +
    (showA ? a.render() : ' label "Alpha unmounted" dim') +
    b.render() +
    ' button "' + (showA ? "unmount a" : "remount a") +
      '" id=toggle-a' +
    ' } }';
});
