// Fuzz/property harness demo (tok-ui 0.99.13):
//   node examples/fuzz-harness-demo.mjs [cases]
// Seeded mutations of real snapshots fed to
// restore(), and mutated intents fed to
// validateIntent(): never-throw, result shape and
// snapshot fixed-point properties. Refusals are
// validation working; only throws/shape/fixed-
// point failures fail the report.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Dock = require("../runtime/shell/dock-model.js");
const Notify = require(
  "../runtime/shell/notifications-model.js");
const Clipboard = require(
  "../runtime/shell/clipboard-model.js");
const Wm = require("../runtime/shell/wm-model.js");
const Spaces = require(
  "../runtime/shell/workspaces-model.js");
const Switcher = require(
  "../runtime/shell/window-switcher-model.js");
const Registry = require(
  "../runtime/shell/intent-registry.js");
const Fuzz = require(
  "../runtime/shell/fuzz-harness.js");

function entry(name, make, seedFn) {
  const m = make();
  if (seedFn) seedFn(m);
  return { name, make, snapshot: m.snapshot(1000) };
}
const entries = [
  entry("dock", () => Dock.createDock(), (m) => {
    m.publish("files",
      [{ id: "a", title: "Files", icon: "folder" }]);
    m.setActive("files");
  }),
  entry("notifications",
    () => Notify.createNotifications(),
    (m) => m.push({ id: "n1", app: "x",
      title: "Hi", priority: "high" }, 10)),
  entry("clipboard",
    () => Clipboard.createClipboardHistory(),
    (m) => m.add("hello", { nowMs: 1, pinned: true })),
  entry("wm", () => Wm.createWM(
    { workArea: { x: 0, y: 0, w: 1280, h: 800 } }),
    (m) => m.open("files",
      { x: 0, y: 0, w: 400, h: 300 }, "Files")),
  entry("workspaces",
    () => Spaces.createWorkspaces({ count: 3 }),
    (m) => m.register("files",
      { x: 0, y: 0, w: 300, h: 200 },
      { title: "Files" })),
  entry("switcher",
    () => Switcher.createWindowSwitcher(),
    (m) => m.noteFocus("files", { title: "Files" }))
];

const cases = Number(process.argv[2]) || 500;
const report = Fuzz.runFuzz(
  { snapshots: entries, registry: Registry },
  { cases, seed: 1 });
console.log(JSON.stringify(report, null, 2));
console.log(report.ok
  ? "COMPLETED SUCCESS!!!"
  : "COMPLETELY FAILED!!!");
if (!report.ok) process.exit(1);
