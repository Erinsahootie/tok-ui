// Stress harness demo (tok-ui 0.99.12):
//   node examples/stress-harness-demo.mjs [events]
// 10,000 seeded events (default) drive dock /
// notifications / clipboard / WM / workspaces /
// switcher past their caps; prints the timing +
// caps + checksum report and the snapshot/restore
// round-trip verdict. Sandbox timing is sandbox
// timing -- run this on Joel's box for box numbers.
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
const Stress = require(
  "../runtime/shell/stress-harness.js");

function build() {
  return {
    dock: Dock.createDock(),
    notifications: Notify.createNotifications(),
    clipboard: Clipboard.createClipboardHistory(),
    wm: Wm.createWM({ workArea:
      { x: 0, y: 0, w: 1280, h: 800 } }),
    workspaces: Spaces.createWorkspaces({ count: 4 }),
    switcher: Switcher.createWindowSwitcher()
  };
}

const events = Number(process.argv[2]) || 10000;
const report = Stress.runStress(build(), {
  events, seed: 1, nowFn: () => Date.now(),
  fresh: build() });
console.log(JSON.stringify(report, null, 2));
console.log(report.ok
  ? "stress harness: caps held, restore round-trip ok"
  : "stress harness: FAILED (see report)");
if (!report.ok) process.exit(1);
