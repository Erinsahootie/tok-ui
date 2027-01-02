import assert from "node:assert";
import { createRequire } from "node:module";
const R = createRequire(import.meta.url)("./rocky-shell-pieces.js");
let n = 0; const check = (name, fn) => { fn(); n++; console.log("ok", name); };

check("jiggle unmissable, lowFx halved, reduced still", () => {
  assert.equal(Math.abs(R.sample("jiggle", 0.25).rotateDeg), 16);
  assert.equal(Math.abs(R.sample("jiggle", 0.25, {lowFx:true}).rotateDeg), 8);
  assert.equal(R.sample("jiggle", 0.25, {reducedMotion:true}).rotateDeg, 0);
  assert.ok(R.sample("jiggle", 0.25).hop > 0.2);
});
check("heartbeat lub-dub + fill centre-out", () => {
  assert.ok(R.sample("heartbeat", 0.5).scale > R.sample("heartbeat", 0.125).scale);
  assert.equal(R.sample("fill", 1).fill, 1);
  assert.equal(R.sample("nope", 0).ok, false);
});
check("click-cycle full loop A B C down, A B C up", () => {
  const c = R.createCycle();
  let ws = [{id:"A",active:true},{id:"B"},{id:"C"}];
  const seq = [];
  for (let i = 0; i < 6; i++) {
    const r = c.click(ws); seq.push(r.action + r.id);
    ws = ws.map(w => ({...w, active:false,
      minimized: w.id === r.id ? r.action === "minimize" : w.minimized}));
  }
  assert.deepEqual(seq, ["minimizeA","minimizeB","minimizeC",
    "restoreA","restoreB","restoreC"]);
  assert.equal(R.createCycle().click([]).action, "launch");
  const s = R.createCycle();
  assert.equal(s.click([{id:"X"}]).action, "minimize");
  assert.equal(s.click([{id:"X",minimized:true}]).action, "restore");
});
check("guardian quiet: badge, jiggle urgent, ignore, queue", () => {
  const g = R.createGuardian();
  g.raise({kind:"disk",title:"Disk 90%",urgency:"warning"}, 0);
  let p = g.present(0, {});
  assert.equal(p.badge, 1); assert.equal(p.jiggle, false);
  assert.equal(p.modal, false); assert.equal(p.focusSteal, false);
  const r = g.raise({kind:"failed-units",pattern:"vpn.service",
    title:"Failed units",urgency:"urgent"}, 0);
  assert.equal(g.present(0, {}).jiggle, true);
  assert.equal(g.present(0, {fullscreen:true}).queued, true);
  g.ignore(r.id);
  assert.equal(g.present(0, {}).jiggle, false);
  assert.equal(g.raise({kind:"failed-units",pattern:"vpn.service",
    title:"Failed units",urgency:"urgent"}, 1).ignored, true);
  assert.equal(g.raise({kind:"x",token:"no"}, 0).ok, false);
});
check("touch morph content king, touch is mouse", () => {
  const t = R.touchLayout("touch"), d = R.touchLayout("desktop");
  assert.ok(t.targetPx >= 56 && t.dockAutohide && t.controlsAutohide);
  assert.equal(t.touchIsMouse, true); assert.equal(t.hoverZoom, false);
  assert.equal(d.dockAutohide, false);
});
check("engine badges, VM last resort only", () => {
  assert.equal(R.engineBadge("pe").badge, "Windows · Wine");
  assert.equal(R.engineBadge("macho").experimental, true);
  assert.equal(R.engineBadge("vm").vm, true);
  assert.equal(R.engineBadge("elf").vm, false);
});
console.log("\nrocky-shell-pieces: " + n + " checks ALL PASS");
