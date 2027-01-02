// Browser-door wiring tests: node runtime/web/web-shell.test.mjs
// Drives every control through the model wiring (dock swap,
// WM drag/resize/min/max/restore/close/snap, launcher,
// terminal, files, settings, sysinfo), the MOCK adapter, and
// the WebSocket NDJSON stub against a fake socket. No deps.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const DockModel = require("../shell/dock-model.js");
const WmModel = require("../shell/wm-model.js");
const AppsModel = require("../shell/apps-model.js");
const WebShell = require("./web-shell.js");

let n = 0;
function ok(cond, label) { n++; assert.ok(cond, label); }
function eq(a, b, label) { n++; assert.strictEqual(a, b, label); }
const tick = () => new Promise((r) => setTimeout(r, 5));

function freshShell() {
  return WebShell.createWebShell({ DockModel, WmModel, AppsModel,
    width: 1280, height: 800,
    services: WebShell.createMockServices() });
}

/* ---- boot + dock swap (R1) ---- */
{
  const sh = freshShell();
  await tick();
  let s = sh.state();
  eq(s.services.kind, "mock", "boots on labelled mock");
  eq(s.focused, "launcher", "launcher focused at boot");
  eq(s.dock.app, "launcher", "dock shows launcher set");
  ok(s.dock.icons.some((i) => i.id === "search"), "launcher dock icons");
  sh.openApp("terminal");
  s = sh.state();
  eq(s.dock.app, "terminal", "dock swaps to terminal set");
  ok(s.dock.icons.some((i) => i.id === "clear"), "terminal dock icons");
  sh.openApp("files"); await tick();
  s = sh.state();
  eq(s.dock.app, "files", "dock swaps to files set");
  ok(s.files.entries.some((e) => e.name === "Documents"),
    "mock files listed");
  ok(!s.files.entries.some((e) => e.name.startsWith(".")),
    "hidden files hidden by default");
  /* dock actions */
  sh.dockClick("hidden"); await tick();
  ok(sh.state().files.entries.some((e) => e.name === ".hidden-note"),
    "dock hidden toggle shows dotfiles");
  sh.openApp("launcher");
  sh.dockClick("open-terminal");
  eq(sh.state().focused, "terminal", "dock open-* focuses app");
  eq(sh.dockClick("nope"), null, "unknown dock id is a visible null");
  ok(sh.state().notice.includes("nope"), "dock miss is not silent");
}

/* ---- WM controls via pointer + direct control() ---- */
{
  const sh = freshShell(); await tick();
  sh.openApp("files"); await tick();
  const win = () => sh.state().windows.find((w) => w.id === "files");
  const x0 = win().x, y0 = win().y;
  /* drag by titlebar */
  sh.pointerDown(x0 + 80, y0 + 20);
  sh.pointerMove(x0 + 180, y0 + 90);
  sh.pointerUp(x0 + 180, y0 + 90);
  eq(win().x, x0 + 100, "drag moves window x");
  eq(win().y, y0 + 70, "drag moves window y");
  /* resize by SE edge */
  const w0 = win().w, h0 = win().h;
  sh.pointerDown(win().x + win().w - 2, win().y + win().h - 2);
  sh.pointerMove(win().x + win().w + 60, win().y + win().h + 40);
  sh.pointerUp(win().x + win().w + 60, win().y + win().h + 40);
  ok(win().w > w0 && win().h > h0, "SE resize grows window");
  /* control press: minimize centre is x+w-84, y+20 */
  const cx = win().x + win().w - 84, cy = win().y + 20;
  sh.pointerDown(cx, cy); sh.pointerUp(cx, cy);
  eq(win().minimized, true, "rocket control minimizes");
  eq(sh.state().dock.app, "launcher",
    "dock falls back to next focused app");
  sh.taskbarToggle("files");
  eq(win().minimized, false, "taskbar restores minimized");
  eq(sh.state().focused, "files", "restore focuses");
  /* maximize -> restore (double-ring) via control() */
  sh.control("files", "maximize");
  eq(win().maximized, true, "double-ring maximizes");
  eq(win().x, WebShell.DOCK_W, "maximized clears the dock");
  sh.control("files", "restore");
  eq(win().maximized, false, "double-ring restores");
  /* dblclick title toggles maximize */
  sh.dblClick(win().x + 80, win().y + 20);
  eq(win().maximized, true, "dblclick title maximizes");
  sh.dblClick(win().x + 80, win().y + 20);
  eq(win().maximized, false, "dblclick again restores");
  /* snap left by dragging to work edge, ghost first */
  sh.pointerDown(win().x + 80, win().y + 20);
  const mv = sh.pointerMove(WebShell.DOCK_W + 2, 200);
  ok(mv.preview && mv.preview.side === "left", "snap ghost arms");
  ok(sh.state().preview, "ghost in state for paint");
  sh.pointerUp(WebShell.DOCK_W + 2, 200);
  eq(win().snapped, "left", "release snaps left");
  sh.control("files", "close");
  eq(win().open, false, "square-disintegrating closes");
  sh.openApp("files"); await tick();
  eq(win().open, true, "reopen after close");
  /* taskbar toggle focused -> minimize */
  sh.taskbarToggle("files");
  eq(win().minimized, true, "taskbar toggle minimizes focused");
}

/* ---- launcher / terminal / files / settings / sysinfo ---- */
{
  const sh = freshShell(); await tick();
  eq(sh.launcherSearch("term")[0].name, "terminal",
    "launcher search ranks terminal");
  const intent = sh.launcherLaunch();
  eq(intent.name, "terminal", "Enter launches selected");
  eq(sh.state().focused, "terminal", "launch focuses window");
  sh.launcherSearch("zzz");
  eq(sh.launcherLaunch(), null, "no-match launch is null, not a guess");

  await sh.terminalRun("echo hello rustos"); await tick();
  ok(sh.state().terminal.lines.some((l) => l === "hello rustos"),
    "mock echo output lands in scrollback");
  ok(sh.state().terminal.status.includes("MOCK"),
    "terminal status badges MOCK");
  await sh.terminalRun("frobnicate"); await tick();
  ok(sh.state().terminal.lines.some((l) => l.includes("not a mock")),
    "unknown mock command fails visibly");
  eq(sh.state().terminal.status, "exit 127 (MOCK)",
    "mock exit code reported");
  sh.dockClick("clear");
  ok(!sh.state().terminal.lines.some((l) => l === "hello rustos"),
    "dock clear clears scrollback");

  sh.openApp("files"); await tick();
  const nav = sh.filesOpen("Documents"); await tick();
  eq(nav.type, "navigate", "opening a dir navigates");
  eq(sh.state().files.path, "/mock-home/Documents", "path moves");
  ok(sh.state().files.entries.some(
    (e) => e.name === "rustos-notes.txt"), "subdir listed");
  const open = sh.filesOpen("rustos-notes.txt");
  eq(open.type, "open-file", "file gives open-file intent");
  ok(sh.state().notice.includes("no opener"),
    "missing opener is stated, not faked");
  sh.filesUp(); await tick();
  eq(sh.state().files.path, "/mock-home", "up returns to root");
  eq(sh.filesUp(), null, "up at root stays (clamped)");

  sh.openApp("settings");
  const before = sh.state().settings.defs
    .find((d) => d.id === "clock-seconds").value;
  sh.settingsToggle("clock-seconds");
  eq(sh.state().settings.defs
    .find((d) => d.id === "clock-seconds").value, !before,
    "settings toggle flips");
  ok(sh.state().settings.dirty.includes("clock-seconds"),
    "dirty tracked");
  sh.settingsCycle("appearance");
  eq(sh.state().settings.defs
    .find((d) => d.id === "appearance").value, "light",
    "choice cycles");
  eq(sh.settingsSet("terminal-scrollback", 99999).value, 5000,
    "range clamps");
  eq(sh.settingsSet("nope", 1).ok, false, "unknown setting rejected");
  sh.settingsSave();
  eq(sh.state().settings.dirty.length, 0, "save clears dirty");
  ok(sh.state().settings.note.includes("not persisted"),
    "save honesty: in-page only");

  sh.openApp("sysinfo"); await tick();
  const sys = sh.state().system;
  eq(sys.info.hostname, "mock-rustos", "mock system.info");
  eq(sys.info.mock, true, "system.info labelled mock");
  ok(sys.seat && sys.seat.mock, "seat.info labelled mock");
}

/* ---- mock adapter contract ---- */
{
  const mock = WebShell.createMockServices();
  eq(mock.kind, "mock", "mock kind");
  await assert.rejects(mock.files.list("/nope"),
    /not_found: MOCK/, "mock missing folder rejects visibly"); n++;
  await assert.rejects(mock.call("identity.list", {}),
    /unknown_method/, "unimplemented method rejects, not faked"); n++;
  const run = await mock.process.run(["echo", "hi"]);
  ok(run.handle >= 1 && run.mock, "mock run returns handle");
}

/* ---- WebSocket NDJSON stub vs fake socket ---- */
class FakeWS {
  constructor(url) { this.url = url; this.sent = [];
    FakeWS.last = this; queueMicrotask(() => this.onopen()); }
  send(s) { this.sent.push(s); }
  close() { if (this.onclose) this.onclose(); }
  server(line) { this.onmessage({ data: line }); }
}
{
  const ws = WebShell.createWebSocketServices({
    url: "ws://example.invalid/rust-services",
    token: "test-token-not-real", WebSocketImpl: FakeWS });
  const connecting = ws.connect();
  await tick();
  const sock = FakeWS.last;
  eq(sock.sent.length, 1, "hello is the first frame");
  const hello = JSON.parse(sock.sent[0]);
  eq(hello.type, "hello", "hello type");
  eq(hello.v, 1, "hello version");
  eq(hello.token, "test-token-not-real", "token only in hello");
  ok(sock.sent[0].endsWith("\n"), "NDJSON line framing");
  sock.server(JSON.stringify({ ok: true,
    capabilities: ["files:read"], roots: ["/granted"] }) + "\n");
  const info = await connecting;
  eq(info.capabilities[0], "files:read", "hello reply surfaced");
  eq(ws.status(), "ready", "ready after hello");

  const listing = ws.files.list("/granted");
  await tick();
  const req = JSON.parse(sock.sent[1]);
  eq(req.type, "request", "request shape");
  eq(req.method, "files.list", "request method");
  eq(req.params.path, "/granted", "request params");
  /* batched NDJSON: event + reply in one message */
  sock.server(
    JSON.stringify({ type: "event", event: "process.output",
      data: { handle: 9, stream: "stdout",
        data_base64: WebShell.b64encode("hi\n") } }) + "\n" +
    JSON.stringify({ id: req.id, ok: true,
      result: { entries: [] } }) + "\n");
  eq((await listing).entries.length, 0, "batched reply resolves");

  const denied = ws.system.info();
  await tick();
  const req2 = JSON.parse(sock.sent[2]);
  sock.server(JSON.stringify({ id: req2.id, ok: false,
    error: { code: "denied", message: "no grant" } }) + "\n");
  await assert.rejects(denied, /denied: no grant/,
    "denial rejects with code: message"); n++;

  let gotEvent = null;
  ws.on("process.output", (d) => { gotEvent = d; });
  sock.server(JSON.stringify({ type: "event",
    event: "process.output",
    data: { handle: 9, data_base64: WebShell.b64encode("yo") } })
    + "\n");
  eq(WebShell.b64decode(gotEvent.data_base64), "yo",
    "events broadcast to handlers");
  ws.close();
  await assert.rejects(ws.system.info(), /not_connected/,
    "calls after close fail visibly"); n++;
}
/* hello refused + no-server + bad input all fail visibly */
{
  const ws = WebShell.createWebSocketServices({
    url: "ws://example.invalid/x", token: "bad",
    WebSocketImpl: FakeWS });
  const p = ws.connect(); await tick();
  FakeWS.last.server(JSON.stringify({ ok: false,
    error: { code: "denied", message: "bad token" } }) + "\n");
  await assert.rejects(p, /denied: bad token/, "hello refusal"); n++;
  ok(ws.status().startsWith("failed"), "refusal in status");

  class DeadWS { constructor() {
    queueMicrotask(() => this.onerror && this.onerror()); }
    send() {} close() {} }
  const dead = WebShell.createWebSocketServices({
    url: "ws://127.0.0.1:9/none", token: "t",
    WebSocketImpl: DeadWS });
  await assert.rejects(dead.connect(), /nothing answered/,
    "no server = visible failure, never fake-live"); n++;

  await assert.rejects(WebShell.createWebSocketServices({
    url: "http://x", token: "t", WebSocketImpl: FakeWS }).connect(),
    /ws:\/\//, "non-ws URL rejected"); n++;
  await assert.rejects(WebShell.createWebSocketServices({
    url: "ws://x", token: "", WebSocketImpl: FakeWS }).connect(),
    /never stored/, "empty token rejected"); n++;
}

/* ---- page contract: models reused, no token storage ---- */
{
  const html = readFileSync(new URL("./index.html", import.meta.url),
    "utf8");
  const js = readFileSync(new URL("./web-shell.js", import.meta.url),
    "utf8");
  for (const src of ["../shell/dock-model.js", "../shell/wm-model.js",
      "../shell/apps-model.js", "./web-shell.js"])
    ok(html.includes(src), "page loads " + src);
  ok(!/(localStorage|sessionStorage)\s*\.\s*(getItem|setItem|removeItem|clear)\s*\(/.test(html + js),
    "token (and everything) never touches web storage");
  ok(html.includes("MOCK SERVICES"), "mock badge in page");
  ok(html.includes("PIXEL_DELETE_B"), "settled close glyph reused");
  ok(html.includes("#3366FF") && html.includes("#8F00FF"),
    "settled control colours present");
  /* inline page script syntax-checks */
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1]);
  eq(scripts.length, 1, "one inline script");
  new Function(scripts[0].replace('"use strict";', ""));
  n++; /* parsed without throwing */
}

console.log("web-shell: " + n + " checks passed");
