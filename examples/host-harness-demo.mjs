// Fake-host harness demo (tok-ui 0.99.1-0.99.3):
//   node examples/host-harness-demo.mjs
// Wires controller + dock + notifications + tray +
// launcher through the host adapter into a recording
// fake host, persists snapshots, and prints the .tui
// the view descriptors generate. This proves the seam
// in the sandbox; it is NOT on-box/host proof -- a real
// host on Joel's box with Erin's verdict stays owed.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Wm = require("../runtime/shell/wm-model.js");
const Spaces = require("../runtime/shell/workspaces-model.js");
const Notify = require("../runtime/shell/notifications-model.js");
const Dock = require("../runtime/shell/dock-model.js");
const Tray = require("../runtime/shell/tray-clock-model.js");
const Grid = require("../runtime/shell/launcher-grid-model.js");
const Controller = require("../runtime/shell/shell-controller-model.js");
const Host = require("../runtime/shell/host-adapter.js");
const Persist = require("../runtime/shell/persistence-adapter.js");
const Views = require("../runtime/shell/view-descriptors.js");

const wm = Wm.createWM({ work: { x: 0, y: 0, w: 1280, h: 800 } });
const spaces = Spaces.createWorkspaces({ count: 2 });
const notify = Notify.createNotifications();
const dock = Dock.createDock();
const tray = Tray.createTrayClock();
const grid = Grid.createLauncherGrid({ apps: [
  { name: "files", title: "Files", icon: "folder" },
  { name: "terminal", title: "Terminal", icon: "term" }] });
const controller = Controller.createShellController(
  { wm, workspaces: spaces, notifications: notify });
const host = Host.createFakeHost();
const adapter = Host.createHostAdapter({ host, controller, dock });

console.log("host validate:", JSON.stringify(adapter.validate()));
console.log("open:", JSON.stringify(adapter.dispatch(
  { kind: "open-window", id: "files", title: "Files",
    rect: { x: 10, y: 10, w: 400, h: 300 }, nowMs: 0 }).route));
console.log("dock click routed:",
  adapter.clickDock("terminal").routed.join(","));
adapter.dispatch({ kind: "key", key: "super+shift+n", nowMs: 10 });
console.log("dnd on host:", host.state.dnd,
  "repaints:", host.state.repaints,
  "stats:", JSON.stringify(adapter.stats()));

const store = Persist.createSnapshotStore({});
console.log("persist save:",
  JSON.stringify(store.save({ tray, launcher: grid }, 0)));
console.log("persist restore:", JSON.stringify(
  store.restoreInto({ tray: Tray.createTrayClock(),
    launcher: Grid.createLauncherGrid({ apps: [
      { name: "files", title: "Files" },
      { name: "terminal", title: "Terminal" }] }) })));

notify.push({ app: "mail", title: "Build done" }, 0);
console.log(Views.toTui(Views.shellDescriptor({
  dock: dock.view(), notifications: notify.view(),
  tray: tray.view(0, 0),
  launcher: grid.suggested(12, 0) })));
console.log("fake-host harness: seam proven in sandbox;" +
  " real host + on-box proof still owed");
