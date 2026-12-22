// Note logic (Round 10 demo): typed input/keys arrive
// here only while this instance is focused (click inside
// it, instance.focus(), or Tab to it). ui.onUnmount runs
// when the parent unmounts it; its interval is cleared
// with it. Children source from the parent splices in at
// ui.slot() with the parent's ids intact.
var text = "";
var ticks = 0;
var focused = false;

setInterval(function () { ticks++; ui.update(); }, 1000);

ui.template(function () {
  return 'panel { col pad=3 gap=2 {' +
    ' label "' + ui.esc(ui.props.label || "Note") + ': ' +
      ui.esc(text) + '" bold id=body' +
    ' label "' + (focused ? "focused" : "not focused") +
      ' ticks ' + ticks + '" dim id=state' +
    ' button "focus me" id=focusme ' +
    ui.slot() +
    ' } }';
});

ui.onInput(function (t) { text += t; ui.update(); });
ui.onKey(function (key) {
  if (key === "Backspace") {
    text = text.slice(0, -1);
    ui.update();
  }
});
ui.onFocus(function () { focused = true; ui.update(); });
ui.onBlur(function () { focused = false; ui.update(); });
ui.onUnmount(function () {
  if (ui.props.onGone) ui.props.onGone(ui.key);
});
