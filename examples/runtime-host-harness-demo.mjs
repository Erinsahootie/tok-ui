// Runtime host harness demo (tok-ui 0.99.8):
//   node examples/runtime-host-harness-demo.mjs
// Loads the real prelude.js in a vm, lets two
// components publishDock() through the queued shell
// action (op 2002), drains that queue into the
// sandbox host harness + dock model, swaps the active
// app, and routes a dock click back to its owner.
// This simulates the host branch runtime.tok still
// owes; it is NOT real-host or on-box proof.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
const require = createRequire(import.meta.url);
const Dock = require("../runtime/shell/dock-model.js");
const Harness =
  require("../runtime/shell/runtime-host-harness.js");
const Intents =
  require("../runtime/shell/intent-registry.js");

const queued = [];
const sandbox = {
  console,
  __tokHost: (op, a, b, c) => {
    queued.push({ op, b, c });
    return queued.length;
  },
};
vm.createContext(sandbox);
vm.runInContext(readFileSync(
  new URL("../runtime/prelude.js", import.meta.url),
  "utf8"), sandbox);

const paint = sandbox.__rtCtx("paint", "shell/paint.js");
const notes = sandbox.__rtCtx("notes", "shell/notes.js");
paint.shell.publishDock([
  { id: "brush", title: "Brush", icon: "star" },
  { id: "fill", title: "Fill", icon: "image" }]);
notes.shell.publishDock([
  { id: "new", title: "New note", icon: "file" }]);

const dock = Dock.createDock();
const dispatched = [];
const harness = Harness.createRuntimeHostHarness({
  dock,
  onDispatch: (app, dispatchId) =>
    dispatched.push(dispatchId + " -> " + app),
});
console.log("drain:", JSON.stringify(
  harness.drain(queued).map((r) => r.ok)));
harness.setActive("paint");
console.log("dock for paint:",
  dock.view().icons.map((i) => i.id).join(","));
const click = harness.clickDock("brush");
console.log("click valid intent:",
  Intents.validateIntent(click.intent).ok,
  "dispatched:", dispatched.join("; "));
harness.setActive("notes");
console.log("dock for notes:",
  dock.view().icons.map((i) => i.id).join(","));
// A component cannot publish over another app's dock.
const spoof = harness.handleShellAction("notes",
  "publish-dock", JSON.stringify({ app: "paint",
    icons: [{ id: "x", title: "X" }] }));
console.log("spoof refused:", spoof.ok === false,
  spoof.reason);
notes.shell.unpublishDock();
harness.drain(queued.slice(2));
console.log("after unpublish, dock source:",
  dock.view().source, "stats:",
  JSON.stringify(harness.stats()));
console.log("runtime-host harness: publishDock " +
  "routing simulated in sandbox; real runtime host " +
  "branch + on-box proof still owed");
