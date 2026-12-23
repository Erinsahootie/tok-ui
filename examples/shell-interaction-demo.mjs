// Shell interaction demo (tok-ui 0.99.17-0.99.20):
//   node examples/shell-interaction-demo.mjs
// Keyboard focus over a real shell descriptor,
// drag-and-drop between surfaces feeding the
// global undo history, and the command palette
// searching registry + apps + settings together.
// Sandbox proof of the models; a host painting
// focus rings/ghosts and executing plans/actions
// on-box is still owed.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Dock = require("../runtime/shell/dock-model.js");
const View = require(
  "../runtime/shell/view-descriptors.js");
const Nav = require(
  "../runtime/shell/keyboard-navigation.js");
const DragDrop = require(
  "../runtime/shell/drag-drop-surfaces.js");
const Undo = require("../runtime/shell/undo-history.js");
const Palette = require(
  "../runtime/shell/command-palette.js");
const Apps = require("../runtime/shell/apps-model.js");
const Settings = require(
  "../runtime/shell/settings-permissions-model.js");
const Registry = require(
  "../runtime/shell/model-registry-model.js");

// 0.99.17: Tab through the painted descriptor.
const dock = Dock.createDock();
dock.publish("files", [
  { id: "files", title: "Files", icon: "folder" },
  { id: "term", title: "Terminal", icon: "term" }]);
dock.setActive("files");
const nav = Nav.createKeyboardNav();
nav.setTree(View.shellDescriptor({
  dock: dock.view(),
  tray: { items: [{ id: "wifi", kind: "wifi",
    label: "Wi-Fi" }], clock: "12:00" } }), "shell");
console.log("focus order:",
  nav.focusOrder().join(" -> "));
console.log("Tab ->", nav.handleKey("Tab").id,
  "| Tab ->", nav.handleKey("Tab").id,
  "| Enter activates",
  nav.handleKey("Enter").id);

// 0.99.18 + 0.99.19: drag a file onto the dock,
// record the transfer in the global undo history.
const dd = DragDrop.createDragDrop();
dd.registerSurface({ id: "files",
  accepts: ["text/uri-list"] });
dd.registerSurface({ id: "dock",
  accepts: ["text/uri-list", "application/x-app"],
  effects: ["copy", "link"] });
dd.begin({ source: "files", nowMs: 0, items: [
  { id: "notes.txt", type: "text/uri-list",
    label: "notes.txt", size: 128 } ] });
console.log("hover dock:",
  JSON.stringify(dd.hover({ target: "dock",
    nowMs: 10 }).effect));
const plan = dd.drop({ nowMs: 20 });
console.log("drop plan:", plan.source, "->",
  plan.target, plan.effect,
  "| removeFromSource:", plan.removeFromSource);
const history = Undo.createUndoHistory();
history.record({ owner: "dock",
  label: "pin notes.txt", nowMs: 20,
  undo: { kind: "transfer", ...plan.inverse },
  redo: { kind: "transfer", source: plan.source,
    target: plan.target, effect: plan.effect,
    itemIds: plan.inverse.itemIds } });
console.log("global undo would run:",
  JSON.stringify(history.peekUndo()),
  "| steps:",
  JSON.stringify(history.undo().steps));

// 0.99.20: one palette over everything.
const palette = Palette.createCommandPalette();
palette.fromApps(Apps.createLauncher());
palette.fromSettings(
  Settings.createSettingsPermissions());
palette.fromRegistry(Registry.createRegistry());
console.log("palette total:", palette.view().total,
  "entries");
for (const q of ["dock", "setting:dock", "term"])
  console.log("search", JSON.stringify(q), "->",
    palette.search(q).slice(0, 3)
      .map((r) => r.id).join(", "));
palette.open("dock hide");
const activated = palette.activate({ nowMs: 1000 });
console.log("activate ->",
  JSON.stringify(activated.action));

const ok = plan.ok && activated.ok &&
  nav.focusOrder().length > 0;
console.log(ok
  ? "COMPLETED SUCCESS!!!" : "COMPLETELY FAILED!!!");
if (!ok) process.exit(1);
