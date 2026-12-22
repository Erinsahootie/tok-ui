// Node logic test for drag-window.html (no DOM, no GL):
//   node examples/drag-window.test.mjs
// Extracts the <script> and drives the same pure state
// machine the Rust example selftests.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const html = readFileSync(new URL("./drag-window.html", import.meta.url), "utf8");
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
const sandbox = { module: { exports: {} }, console };
sandbox.exports = sandbox.module.exports;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);
const L = sandbox.module.exports;

let fails = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) fails++;
};
const DW = 1180, DH = 760;
const st = L.createState(DW, DH);
const centre = r => [r.x + r.w / 2, r.y + r.h / 2];
const click = (x, y) => {
  L.pointerDown(st, x, y, DW, DH);
  L.pointerUp(st, x, y, DW, DH);
};

// titlebar drag moves window, not orbit
const { x: x0, y: y0 } = st.win, yaw0 = st.yaw;
L.pointerDown(st, x0 + 60, y0 + 19, DW, DH);
L.pointerMove(st, x0 + 160, y0 + 79, DW, DH);
L.pointerUp(st, x0 + 160, y0 + 79, DW, DH);
check("titlebar drag moves window +100/+60",
  st.win.x - x0 === 100 && st.win.y - y0 === 60);
check("titlebar drag leaves orbit alone", st.yaw === yaw0);

// viewport drag orbits, window stays
const vp = L.viewportOf(st);
const wx = st.win.x, wy = st.win.y;
L.pointerDown(st, vp.x + 100, vp.y + 100, DW, DH);
L.pointerMove(st, vp.x + 200, vp.y + 50, DW, DH);
L.pointerUp(st, vp.x + 200, vp.y + 50, DW, DH);
check("viewport drag orbits yaw/pitch", st.yaw > yaw0 && st.pitch < 0.45);
check("orbit leaves window alone", st.win.x === wx && st.win.y === wy);

// buttons
const btn = hit => centre(L.buttonsOf(st).find(b => b.hit === hit));
click(...btn("PLUS")); click(...btn("PLUS")); click(...btn("MINUS"));
check("counter +/- = 1", st.counter === 1);
click(...btn("SHAPE"));
check("shape torus->cube", st.shape === "CUBE");
click(...btn("SHAPE")); click(...btn("SHAPE"));
check("shape cycles back to torus", st.shape === "TORUS");
const spin0 = st.spin;
click(...btn("SPIN"));
check("spin toggles", st.spin !== spin0);
click(...btn("STRESS"));
check("stress toggles on", st.stress === true);

// window controls
click(...centre(L.controlOf(st, 0)));
check("minimize collapses, no viewport",
  st.minimized && L.viewportOf(st) === null);
click(...centre(L.controlOf(st, 0)));
check("minimize again restores", !st.minimized && L.viewportOf(st));
const before = { ...st.win };
click(...centre(L.controlOf(st, 1)));
check("maximize fills desktop",
  st.maximized && st.win.w === DW - 20 && st.win.h === DH - 20);
click(...centre(L.controlOf(st, 1)));
check("maximize again restores rect",
  !st.maximized && JSON.stringify(st.win) === JSON.stringify(before));
click(...centre(L.controlOf(st, 2)));
check("close hides window", st.hidden === true);
click(...centre(L.reopenOf(DH)));
check("reopen shows window", st.hidden === false);

// clamp + zoom
L.pointerDown(st, st.win.x + 60, st.win.y + 19, DW, DH);
L.pointerMove(st, -5000, -5000, DW, DH);
L.pointerUp(st, -5000, -5000, DW, DH);
check("drag clamp keeps titlebar reachable",
  st.win.y >= 0 && st.win.x + st.win.w >= 90);
L.wheel(st, 100);
check("zoom clamps near", st.zoom >= 2.2);
L.wheel(st, -100);
check("zoom clamps far", st.zoom <= 8);

console.log(fails === 0
  ? "drag-window.html logic test: ALL PASS"
  : `drag-window.html logic test: ${fails} FAILURES`);
process.exit(fails === 0 ? 0 : 1);
