// Shell input demo (tok-ui 0.99.21-0.99.24):
//   node examples/shell-input-demo.mjs
// Gesture/touch, pen/tablet, gamepad navigation
// and voice control (host speech seam, no
// recording) feeding one intent stream, every
// intent checked against the registry. Sandbox
// proof of the models; real touch/pen/pad/mic
// hardware on Joel's box is still owed.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Gesture = require(
  "../runtime/shell/gesture-touch.js");
const Pen = require("../runtime/shell/pen-tablet.js");
const Pad = require(
  "../runtime/shell/gamepad-navigation.js");
const Voice = require(
  "../runtime/shell/voice-control.js");
const Intents = require(
  "../runtime/shell/intent-registry.js");

const seen = [];
function collect(label, result) {
  for (const intent of result.intents || []) {
    const v = Intents.validateIntent(intent);
    console.log(label, "->", intent.type,
      v.ok ? "" : "(INVALID " + v.errors + ")");
    seen.push(v.ok);
  }
}

// 0.99.21: tap, then a two-finger pinch.
const gesture = Gesture.createGestureTouch();
gesture.feed({ phase: "down", id: 1, x: 40, y: 40,
  nowMs: 0 });
collect("touch", gesture.feed({ phase: "up", id: 1,
  x: 41, y: 40, nowMs: 90 }));
gesture.feed({ phase: "down", id: 1, x: 100, y: 100,
  nowMs: 200 });
gesture.feed({ phase: "down", id: 2, x: 200, y: 100,
  nowMs: 210 });
collect("touch", gesture.feed({ phase: "move", id: 2,
  x: 280, y: 100, nowMs: 260 }));

// 0.99.22: pen stroke; palm touch rejected near pen.
const pen = Pen.createPenTablet();
pen.registerTablet({ id: "tablet", name: "Tablet",
  buttons: 1, buttonActions: ["undo"] });
collect("pen", pen.feed({ tabletId: "tablet",
  phase: "proximity-in", nowMs: 0 }));
console.log("palm touch rejected:", pen.touchRejected());
pen.feed({ tabletId: "tablet", phase: "down", x: 0,
  y: 0, pressure: 0.4, nowMs: 10 });
collect("pen", pen.feed({ tabletId: "tablet",
  phase: "up", x: 500, y: 312, pressure: 0.9,
  nowMs: 90 }));

// 0.99.23: pad drives a target grid.
const pad = Pad.createGamepadNav(
  { settings: { columns: 3 } });
pad.registerPad({ id: "pad", name: "Pad" });
pad.setTargets(["files", "terminal", "settings",
  "browser", "mail", "music"]);
const right = Array(17).fill(false);
right[15] = true;
collect("pad", pad.feed({ padId: "pad",
  buttons: right, axes: [0, 0], nowMs: 0 }));
const a = Array(17).fill(false);
a[0] = true;
pad.feed({ padId: "pad", buttons: Array(17).fill(false),
  axes: [0, 0], nowMs: 100 });
collect("pad", pad.feed({ padId: "pad", buttons: a,
  axes: [0, 0], nowMs: 200 }));

// 0.99.24: host transcript in, command out. The
// model records nothing; the host owns the mic.
const voice = Voice.createVoiceControl();
collect("voice", voice.startListening(
  { source: "push-to-talk", nowMs: 0 }));
const heard = voice.reportTranscript(
  { text: "open terminal", final: true,
    confidence: 0.92, nowMs: 400 });
collect("voice", heard);
console.log("voice matched:", heard.matched,
  "argument:", heard.argument);

const ok = seen.length >= 7 && seen.every(Boolean) &&
  heard.matched === "open-app";
console.log(ok
  ? "COMPLETED SUCCESS!!!" : "COMPLETELY FAILED!!!");
if (!ok) process.exit(1);
