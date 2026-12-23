// rustos shell models demo (R5-R60): node
// examples/shell-models-demo.mjs
// Deterministic walk through the pure-JS shell models --
// no host, no DOM, no clock reads (times are passed in).
// The same model files run unchanged in tok-js.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Wm = require("../runtime/shell/wm-model.js");
const DockVis = require(
  "../runtime/shell/dock-visibility-model.js");
const Switcher = require(
  "../runtime/shell/window-switcher-model.js");
const Notify = require(
  "../runtime/shell/notifications-model.js");
const Clip = require("../runtime/shell/clipboard-model.js");
const Spaces = require(
  "../runtime/shell/workspaces-model.js");
const Controller = require(
  "../runtime/shell/shell-controller-model.js");
const Tray = require("../runtime/shell/tray-clock-model.js");
const Session = require(
  "../runtime/shell/session-power-model.js");
const Shot = require("../runtime/shell/screenshot-model.js");
const A11y = require("../runtime/shell/a11y-model.js");
const Grid = require(
  "../runtime/shell/launcher-grid-model.js");
const FileOps = require(
  "../runtime/shell/files-ops-model.js");
const TermTabs = require(
  "../runtime/shell/terminal-tabs-model.js");
const SetPerms = require(
  "../runtime/shell/settings-permissions-model.js");
const Media = require("../runtime/shell/media-player-model.js");
const Cal = require("../runtime/shell/calendar-model.js");
const Chat = require(
  "../runtime/shell/contacts-messages-model.js");
const Store = require(
  "../runtime/shell/software-store-model.js");
const Gallery = require(
  "../runtime/shell/gallery-model.js");
const NotesTasks = require(
  "../runtime/shell/notes-tasks-model.js");
const WeatherClock = require(
  "../runtime/shell/weather-clock-model.js");
const Browser = require(
  "../runtime/shell/browser-model.js");
const Maps = require(
  "../runtime/shell/maps-places-model.js");
const Mail = require("../runtime/shell/mail-model.js");
const Health = require(
  "../runtime/shell/health-activity-model.js");
const Finance = require(
  "../runtime/shell/finance-budget-model.js");
const Camera = require(
  "../runtime/shell/camera-capture-model.js");
const Voice = require(
  "../runtime/shell/voice-recorder-model.js");
const Ebook = require(
  "../runtime/shell/ebook-library-model.js");
const Games = require(
  "../runtime/shell/games-library-model.js");
const Doc = require(
  "../runtime/shell/document-editor-model.js");
const Sheet = require(
  "../runtime/shell/spreadsheet-model.js");
const Deck = require(
  "../runtime/shell/presentation-model.js");
const Draw = require(
  "../runtime/shell/drawing-paint-model.js");
const Code = require(
  "../runtime/shell/code-editor-model.js");
const Db = require(
  "../runtime/shell/database-table-model.js");
const Pdf = require(
  "../runtime/shell/pdf-viewer-model.js");
const Video = require(
  "../runtime/shell/video-editor-model.js");
const Audio = require(
  "../runtime/shell/audio-editor-model.js");
const Scene = require(
  "../runtime/shell/scene-editor-model.js");
const Feed = require(
  "../runtime/shell/chat-feed-model.js");
const Vault = require(
  "../runtime/shell/password-vault-model.js");
const FileMgr = require(
  "../runtime/shell/file-manager-model.js");
const Monitor = require(
  "../runtime/shell/system-monitor-model.js");
const Network = require(
  "../runtime/shell/network-wifi-vpn-model.js");
const Backup = require(
  "../runtime/shell/backup-sync-model.js");
const Bluetooth = require(
  "../runtime/shell/bluetooth-devices-model.js");
const Display = require(
  "../runtime/shell/display-monitors-model.js");
const PrintScan = require(
  "../runtime/shell/printers-scanners-model.js");
const Assist = require(
  "../runtime/shell/a11y-assist-model.js");
const Input = require(
  "../runtime/shell/input-devices-model.js");
const Sound = require(
  "../runtime/shell/sound-audio-model.js");
const Users = require(
  "../runtime/shell/users-accounts-model.js");
const Updates = require(
  "../runtime/shell/updates-firmware-model.js");
const Storage = require(
  "../runtime/shell/storage-disks-model.js");
const Virt = require(
  "../runtime/shell/virtualization-model.js");
const Remote = require(
  "../runtime/shell/remote-desktop-model.js");
const Registry = require(
  "../runtime/shell/model-registry-model.js");

// R5: settled controls + animation frames.
const ctrls = Wm.controlRects(
  { x: 0, y: 0, w: 960, h: 584, maximized: true });
console.log("controls:", ctrls.map(c =>
  c.action + "=" + c.shape + " " + c.color).join(", "));
console.log("rocket @180ms:", Wm.controlAnimation(
  "minimize", 180));
console.log("orbit @400ms front:", Wm.controlAnimation(
  "restore", 400).front);
console.log("dissolve @160ms pixels visible:",
  Wm.controlAnimation("close", 160).pixels
    .filter(p => p.opacity > 0).length, "of 7");

// R6: dock auto-hide (overlap mode) + Alt-Tab MRU.
const dock = DockVis.createDockVisibility({
  hideMode: "overlap", hideDelayMs: 600 });
dock.setFocusedWindow({ x: 0, y: 0, w: 1280, h: 800 }, 0);
dock.pointerMove(640, 400, 0);
console.log("dock under maximized window @600ms:",
  dock.tick(600).state);
console.log("dock edge reveal:",
  dock.pointerMove(1, 400, 700).state);
const sw = Switcher.createWindowSwitcher();
sw.noteFocus("files"); sw.noteFocus("terminal");
sw.noteFocus("pluto");
sw.handleKey("alt-tab"); sw.handleKey("alt-tab");
console.log("alt-tab commit:", sw.handleKey("alt-release"));

// R7: notifications (DND) + clipboard history.
const n = Notify.createNotifications({ dnd: true });
n.push({ app: "mail", title: "New mail" }, 0);
n.push({ title: "Disk full", priority: "critical" }, 0);
console.log("notify DND visible/held:",
  n.view().visible.map(i => i.title), n.view().held);
const clip = Clip.createClipboardHistory();
clip.add("cargo run --example rustos_shell", { nowMs: 1 });
clip.add("bright and cool", { nowMs: 2, pinned: true });
console.log("clipboard:", clip.list().map(i => i.text));

// R8: workspaces + tiling shortcuts.
const ws = Spaces.createWorkspaces({
  workArea: { x: 80, y: 0, w: 1200, h: 800 } });
ws.register("files", { x: 200, y: 100, w: 600, h: 400 });
console.log("super+left:", ws.handleShortcut(
  "super+left", "files").rect);
console.log("super+down restores:", ws.handleShortcut(
  "super+down", "files").rect);
console.log("super+2:", ws.handleShortcut("super+2", "files"));

// R9: one controller door over WM/dock/switcher/spaces/
// notifications.
const ctl = Controller.createShellController({
  wm: Wm.createWM({ workArea: { x: 80, y: 0, w: 1200,
    h: 760 } }),
  dockVisibility: DockVis.createDockVisibility({
    hideMode: "overlap" }),
  switcher: Switcher.createWindowSwitcher(),
  workspaces: Spaces.createWorkspaces({
    workArea: { x: 80, y: 0, w: 1200, h: 760 } }),
  notifications: Notify.createNotifications(),
});
ctl.openWindow("files", { x: 200, y: 100, w: 600, h: 400 },
  null, 0);
ctl.openWindow("term", { x: 300, y: 150, w: 600, h: 400 },
  null, 1);
console.log("controller dock press:",
  ctl.pointerDown(10, 400, 2).route);
console.log("controller super+left intents:",
  ctl.handleKey("super+left", 3).intents
    .map(i => i.type));
ctl.handleKey("alt-tab", 4);
console.log("controller alt-tab commit:",
  ctl.handleKey("alt-release", 5).intents[0]);

// R10: tray readings + clock/calendar popover.
const tray = Tray.createTrayClock();
tray.setBattery({ percent: 18, charging: false });
tray.setNetwork({ state: "online", ssid: "Home",
  signal: 75 });
tray.setVolume({ percent: 40 });
const epoch = Date.UTC(2026, 11, 22, 21, 59, 0);
console.log("tray:", tray.view(epoch, -420).items
  .map(i => i.id + "=" + i.label),
  tray.formatClock(epoch, -420),
  tray.dateLabel(epoch, -420));
tray.openPopover("calendar", epoch, -420);
console.log("calendar:", tray.view(epoch, -420).calendar
  .monthName, tray.view(epoch, -420).calendar.rows
  .flat().find(c => c.isToday));

// R11: lock/backoff/idle/power intents (no auth claim).
const session = Session.createSessionPower({
  idleTimeoutMs: 60000 });
session.noteActivity(0);
console.log("idle lock:", session.tick(60000).intents);
console.log("unlock w/o verifier:",
  session.requestUnlock("x", 61000).intent);
session.unlockFailed(62000);
console.log("power confirm:",
  session.requestPower("shutdown", 63000).intent.type);

// R12: screenshot region intent + a11y settings.
const shot = Shot.createScreenshot({ screenW: 1280,
  screenH: 800 });
shot.setAspect("16:9");
shot.begin(0, 0);
shot.drag(1280, 900);
console.log("capture intent:", shot.end().intent);
const a11y = A11y.createA11ySettings();
a11y.applyPreset("low-vision");
console.log("a11y:", a11y.view(), a11y.serialize());

// R13: launcher frecency/recent + folders.
const grid = Grid.createLauncherGrid({ apps: [
  { name: "files", title: "Files", icon: "folder" },
  { name: "terminal", title: "Terminal", icon: "term" },
  { name: "pluto", title: "Pluto", icon: "star" },
  { name: "paint", title: "Paint", icon: "image" }] });
grid.recordLaunch("terminal", 0);
grid.recordLaunch("terminal", 1000);
grid.recordLaunch("pluto", 2000);
grid.createFolder("tools", "Tools", ["terminal"]);
console.log("suggested:",
  grid.suggested(3, 3000).map(a => a.name),
  "grid:", grid.view(3000, 6, 4).pages[0]
    .map(i => i.kind + ":" + (i.name || i.id)));

// R14: files ops queue, conflict rename, trash undo.
const ops = FileOps.createFileOps({
  root: "/home/erin", trashDir: "/home/erin/.trash" });
const queued = ops.enqueue({ op: "copy",
  sources: ["/home/erin/notes.txt"],
  destDir: "/home/erin/docs",
  existing: ["/home/erin/docs/notes.txt"] });
console.log("copy conflict:", queued.status,
  queued.conflicts);
ops.resolveConflict(queued.id, "rename");
console.log("file-op intent:", ops.startNext().intent);
ops.complete(queued.id);
const trashed = ops.enqueue({ op: "trash",
  sources: ["/home/erin/old.txt"] });
ops.complete(ops.startNext().intent.id);
console.log("trash undo:", ops.undo(4000).items);

// R15: terminal tabs/splits/search.
const tabs = TermTabs.createTerminalTabs();
const main = tabs.openTab("main", "/home/erin");
const logs = tabs.split(main.intent.paneId, "row", 0.6,
  "logs", "/var/log");
tabs.feedLines(main.intent.paneId,
  ["build ok", "error: one test failed"]);
tabs.feedLines(logs.paneId, ["error: disk almost full"]);
console.log("term layout:", tabs.layout(null, 1000, 600)
  .panes.map(p => p.paneId + "@" + p.x + "," + p.y +
    " " + p.w + "x" + p.h));
console.log("term search error:",
  tabs.search("error").matches
    .map(m => m.paneId + ":" + m.line + ":" + m.col));

// R16: settings search + per-app permissions prompt.
const sp = SetPerms.createSettingsPermissions();
console.log("settings search 'dock hide':",
  sp.searchSettings("dock hide").map(s => s.id));
sp.registerApp("pluto", "Pluto", ["network"], 0);
const ask = sp.request("pluto", "network", 100);
console.log("permission prompt:", ask.prompt);
console.log("resolve allow-always:",
  sp.resolvePrompt(ask.prompt.id, "allow-always", 200)
    .result, sp.check("pluto", "camera"));

// R17: media queue/seek/repeat/shuffle (host decodes).
const player = Media.createMediaPlayer();
player.enqueue({ id: "a", title: "Song A", durationMs: 180000 });
player.enqueue({ id: "b", title: "Song B", durationMs: 120000 });
player.play("a"); player.tick(0); player.tick(30000);
console.log("media:", player.view().state,
  player.view().positionMs + "ms",
  "seek 50% ->", player.seekFraction(0.5).positionMs,
  "shuffle(42):", player.setShuffle(true, 42).order);

// R18: calendar recurrence + reminder intent.
const cal = Cal.createCalendar({ tzOffsetMinutes: -420 });
const t0 = Date.UTC(2026, 11, 23, 16, 0);
cal.add({ id: "standup", title: "Standup", startMs: t0,
  endMs: t0 + 1800000, recur: "daily", reminders: [600000] });
console.log("calendar agenda:",
  cal.agenda(t0 - 3600000, 2).days.map(d =>
    d.date + ":" + d.events.length));
console.log("reminder:", cal.tick(t0 - 600000).intents);

// R19: contacts/messages (no service claim).
const chat = Chat.createContactsMessages();
chat.addContact({ id: "erin", name: "Erin", handles: [
  { kind: "handle", value: "@erin" }] });
chat.createThread("t", ["erin"]);
console.log("message intent:",
  chat.send("t", "bright and cool", 1000).intent);
chat.receive("t", "erin", "hi back", 2000);
console.log("badge:", chat.badgeCount(),
  "threads:", chat.threads().map(t => t.title));

// R20: store update queue, progress, rollback seam.
const store = Store.createSoftwareStore();
store.setCatalog([{ id: "paint", title: "Paint",
  version: "1.2.0", sizeBytes: 500,
  installedVersion: "1.1.0" }]);
store.update("paint", 0);
const job = store.startNext();
console.log("store job:", job.intent,
  "progress:", store.progress(job.job.id,
    "downloading", 250).job.percent + "%");
store.complete(job.job.id);
console.log("store paint:", store.app("paint").installedVersion,
  "rollback to:", store.app("paint").previousVersion);

// R21: gallery albums/views/viewer (host owns files).
const gallery = Gallery.createGallery();
gallery.addPhotos([
  { id: "a", uri: "/photos/beach.jpg", title: "Beach",
    takenMs: Date.UTC(2026, 11, 2), favourite: true,
    tags: ["sea"] },
  { id: "b", uri: "/photos/peak.jpg", title: "Peak",
    takenMs: Date.UTC(2026, 11, 20), tags: ["hike"] }]);
gallery.createAlbum("trip", "Trip");
gallery.addToAlbum("trip", ["a", "b"]);
console.log("gallery months:",
  gallery.byMonth().map(m => m.month + ":" + m.count),
  "album cover:", gallery.album("trip").coverId,
  "viewer:", gallery.openViewer("b").intent);

// R22: notes/tasks quick capture + reminder tick.
const nt = NotesTasks.createNotesTasks();
const ntNow = Date.UTC(2026, 11, 23, 12, 0);
nt.addNote({ id: "n1", title: "Ideas",
  body: "bright and cool", pinned: true }, ntNow);
console.log("quick add:",
  nt.quickAdd("Call Joel #family !2 tomorrow", ntNow)
    .task);
nt.addTask({ id: "ping", title: "Ping",
  dueMs: ntNow + 60000 }, ntNow);
console.log("task reminder:",
  nt.tick(ntNow + 60000).intents,
  "badge:", nt.badgeCount(ntNow));

// R23: weather host-data seam + world clock + alarm.
const wc = WeatherClock.createWeatherClock(
  { hour12: true });
wc.addLocation({ id: "home", name: "Home",
  tzOffsetMinutes: -420 });
wc.addLocation({ id: "tokyo", name: "Tokyo",
  tzOffsetMinutes: 540 });
wc.setForecast("home", { updatedMs: ntNow,
  current: { tempC: 20, cond: "clear", windKph: 16 },
  hourly: [], daily: [] }, ntNow);
console.log("weather home:",
  wc.location("home", ntNow).current,
  "world:", wc.worldClock(ntNow)
    .map(c => c.name + " " + c.time));
wc.addAlarm({ id: "wake", label: "Wake", hour: 7,
  minute: 0, days: [3] });
console.log("next alarm:", wc.nextAlarm(ntNow));

// R24: generic browser tabs/bookmarks/history.
const browser = Browser.createBrowser();
const btab = browser.openTab("example.com", ntNow);
browser.reportLoad(btab.tab.id,
  { title: "Example", done: true });
browser.navigate(btab.tab.id, "example.com/docs",
  ntNow + 1000);
console.log("browser back:", browser.back(btab.tab.id)
  .intent, "suggestions:", browser.suggestions("exa"));
browser.bookmarkTab(btab.tab.id, null, ntNow);
console.log("bookmarks:", browser.bookmarks(),
  "most visited:", browser.mostVisited(ntNow + 2000)
    .map(h => h.url + " x" + h.visits));

// R25: maps/places (host tiles/routes/location).
const maps = Maps.createMapsPlaces();
maps.addPlace({ id: "cafe", name: "Cafe", lat: 40,
  lon: -105, category: "food", favourite: true });
maps.addPlace({ id: "park", name: "Riverside Park",
  lat: 40.01, lon: -105, category: "park" });
console.log("maps nearby:",
  maps.nearby({ lat: 40, lon: -105 }, 2000)
    .map(p => p.name + " " + p.distance + " " +
      p.compass));
console.log("route intent:",
  maps.requestRoute("cafe", "park", "walk").intent);

// R26: mail inbox/compose (no service; host sends).
const mail = Mail.createMail(
  { me: "erin@example.com" });
mail.receive({ id: "m1",
  from: "Joel <joel@example.com>", subject: "Trip",
  body: "Pack the charger", atMs: ntNow });
console.log("mail badge:", mail.badgeCount(),
  "threads:", mail.threads("inbox").threads
    .map(t => t.subject + " x" + t.count));
const reply = mail.reply("m1", false, ntNow);
console.log("reply draft:", reply.draft.subject,
  "send intent:",
  mail.send(reply.draft.id, ntNow).intent.type);

// R27: health/activity (host readings; no sensor claim).
const health = Health.createHealthActivity(
  { tzOffsetMinutes: -420 });
health.reportDay({ date: "2026-12-23", steps: 12345,
  distanceM: 9500, activeMinutes: 48 }, ntNow);
health.reportSleep({
  startMs: Date.UTC(2026, 11, 23, 6, 0),
  endMs: Date.UTC(2026, 11, 23, 13, 30),
  awakeMinutes: 20 });
console.log("health today:", health.today(ntNow).steps,
  "steps, sleep", health.today(ntNow).sleep,
  "streak", health.streak("steps", ntNow).days);

// R28: finance/budget (integer cents; host imports).
const finance = Finance.createFinanceBudget();
finance.addAccount({ id: "chk", name: "Checking",
  kind: "checking", openingCents: 100000 });
finance.addTransaction({ kind: "expense",
  accountId: "chk", amount: "42.50", category: "food",
  payee: "Market", atMs: ntNow });
finance.setBudget("food", 40000);
console.log("finance balance:",
  finance.accounts()[0].balance, "food budget:",
  finance.budgetStatus(null, ntNow).budgets[0]);

// R29: camera capture (host devices/permission/files).
const camera = Camera.createCameraCapture();
camera.reportDevices([
  { id: "back", name: "Back", facing: "back",
    modes: ["photo", "video"], maxZoom: 8,
    hasFlash: true, hasTorch: true,
    resolutions: [{ w: 4032, h: 3024 }] },
  { id: "front", name: "Front", facing: "front",
    modes: ["photo", "video"], maxZoom: 2 }]);
camera.reportPermission(true);
camera.setZoom(2);
const camShot = camera.capturePhoto(ntNow);
camera.reportCapture({ id: camShot.intent.id,
  uri: "/dcim/demo.jpg", w: 4032, h: 3024 }, ntNow);
console.log("camera shot:", camera.view(ntNow).lastCapture,
  "switch:", camera.switchFacing().device.id);

// R30: voice recorder + transcription queue (host mic/ASR).
const voice = Voice.createVoiceRecorder(
  { autoTranscribe: true });
const rec = voice.start(ntNow, "Demo note");
voice.reportLevel(0.6);
voice.stop(ntNow + 30000);
voice.reportSaved(rec.id,
  { uri: "/voice/demo.opus", sizeBytes: 12345 },
  ntNow + 30500);
const transcribe = voice.startNextTranscription(ntNow);
voice.reportTranscript(rec.id,
  { text: "bright and cool demo" });
console.log("voice:", voice.recording(rec.id).duration,
  "transcript:", voice.recording(rec.id).transcript,
  "job was:", transcribe.intent.type);

// R31: ebook library/reader (host files/rendering).
const ebook = Ebook.createEbookLibrary();
ebook.importBooks([
  { id: "dune", title: "Dune", author: "Frank Herbert",
    totalPages: 688, isbn: "9780441172719",
    tags: ["sci-fi"] }], ntNow);
ebook.openBook("dune", ntNow);
ebook.setProgress("dune", 172, ntNow + 60000);
ebook.addHighlight("dune", { page: 172,
  quote: "bright and cool", colour: "violet" }, ntNow);
console.log("ebook:", ebook.book("dune").title,
  ebook.book("dune").pct + "%",
  "continue:", ebook.continueReading().map(b => b.id));

// R32: games library/achievements (host installs/launches).
const games = Games.createGamesLibrary();
games.addGame({ id: "orbit", title: "Heartbreak Orbit",
  genres: ["arcade"], platforms: ["linux", "riscv"],
  version: "1.0.0", installState: "installed" }, ntNow);
games.defineAchievements("orbit", [
  { id: "first", title: "First Flight", points: 10 },
  { id: "hidden", title: "True Ending", points: 100,
    secret: true }]);
games.launch("orbit", ntNow);
const unlock = games.unlockAchievement("orbit", "first",
  ntNow + 60000);
games.reportSessionEnd("orbit", ntNow + 90 * 60000);
console.log("games:", games.game("orbit").playtime,
  "unlock:", unlock.intent.title,
  "stats:", games.stats());

// R33: document editor (blocks/marks; host owns files).
const doc = Doc.createDocument({ title: "Notes" });
doc.addBlock({ kind: "heading1", text: "Bright & Cool" });
doc.addBlock({ id: "body", text: "pure JS models" });
doc.setSelection("body", 0, 4);
doc.toggleMark("bold");
console.log("document:", doc.markdown().replace(/\n/g, " | "),
  doc.stats());

// R34: spreadsheet formulas (host owns files).
const sheet = Sheet.createSpreadsheet({ title: "Budget" });
sheet.setCell("A1", 40); sheet.setCell("A2", 2);
sheet.setCell("B1", "=SUM(A1:A2)");
console.log("sheet B1:", sheet.getCell("B1"),
  "csv:", sheet.exportCsv());

// R35: presentation + presenter (host paints/presents).
const deck = Deck.createPresentation({ title: "Tok UI" });
deck.addSlide({ layout: "title-body", title: "Models",
  body: "document\nsheet\ndeck\ndrawing",
  notes: "office round" });
deck.startPresenting(0, ntNow);
console.log("deck:", deck.outline(),
  "next:", deck.presenterView(ntNow).next.title);

// R36: drawing layers (host paints pixels).
const draw = Draw.createDrawing({ title: "Sketch" });
draw.addStroke({ points: [{ x: 0, y: 0 }, { x: 80, y: 60 }],
  colour: "#8F00FF", width: 6 });
draw.addLayer({ name: "Ink", opacity: 50, blend: "multiply" });
draw.addShape({ shape: "ellipse", x: 40, y: 30, w: 90,
  h: 60, fill: "#40E0D0" });
console.log("drawing:", draw.layers(),
  "flatten:", draw.flatten().elements.length, "elements");

// R37: code editor (host owns disk/LSP).
const editor = Code.createEditor();
editor.openFile({ path: "src/main.tok",
  text: "fn main() {\n  print(\"bright\")\n}" });
editor.setDiagnostics([{ line: 1, col: 2,
  severity: "warning", message: "demo diagnostic" }]);
console.log("code:", editor.files(),
  "outline:", editor.outline(),
  "diagnostics:", editor.diagnosticCounts());

// R38: database/table browser (host owns storage).
const db = Db.createDatabase({ name: "club" });
db.addTable({ name: "projects", columns: [
  { name: "id", type: "integer", primaryKey: true },
  { name: "name", type: "text", notNull: true },
  { name: "score", type: "real", defaultValue: 0 }] });
db.importCsv("projects", "id,name,score\n1,tok-ui,9.5\n2,pluto,8\n");
console.log("db:", db.query("projects",
  { sort: { column: "score", dir: "desc" } }).rows,
  "avg:", db.aggregate("projects",
    { fn: "avg", column: "score" }).value);

// R39: PDF viewer/annotations (host parses/renders).
const pdf = Pdf.createPdfViewer();
pdf.openDocument({ title: "tok-ui spec", pageCount: 12 },
  [{ title: "Shell models", page: 4 }]);
pdf.goToPage(4);
pdf.addAnnotation({ kind: "highlight", page: 4,
  rect: { x: 80, y: 120, w: 420, h: 36 },
  colour: "turquoise", quote: "pure JS" });
console.log("pdf:", pdf.pageInfo(),
  "annotations:", pdf.annotations().length,
  "print:", pdf.requestPrint().intent.type);

// R40: video editor timeline (host owns media/render).
const video = Video.createVideoEditor({ title: "Demo" });
video.addAsset({ id: "intro", name: "intro.mp4",
  kind: "video", durationMs: 8000 });
video.addClip(video.tracks()[0].id,
  { assetId: "intro", startMs: 0, durationMs: 5000 });
video.addMarker({ atMs: 0, label: "Start", chapter: true });
video.addCue({ startMs: 500, endMs: 2500,
  text: "bright and cool" });
console.log("video:", video.project(),
  "export:", video.requestExport("mp4").intent);

// R41: audio editor waveform (host owns audio/peaks).
const audio = Audio.createAudioEditor({ title: "Demo" });
audio.addClip(audio.tracks()[0].id,
  { id: "take", startMs: 0, durationMs: 4000,
    peaks: [100, 500, 900, 200], fadeInMs: 1000 });
console.log("audio waveform:", audio.waveform("take", 4),
  "normalise:", audio.normaliseClip("take", 891),
  "export:", audio.requestExport("wav").intent.type);

// R42: 3D scene editor (host owns meshes/GPU).
const scene = Scene.createSceneEditor({ title: "Demo" });
scene.addObject({ id: "root", kind: "group",
  position: { x: 1, y: 0, z: 0 } });
scene.addObject({ id: "box", kind: "box",
  parentId: "root", position: { x: 2, y: 0, z: 0 },
  material: { colour: "#40E0D0" } });
scene.addKeyframe("box", "position",
  { atMs: 0, value: { x: 0, y: 0, z: 0 } });
scene.addKeyframe("box", "position",
  { atMs: 1000, value: { x: 10, y: 0, z: 0 } });
console.log("scene world:", scene.worldTransform("box"),
  "sample@500ms:", scene.sampleAt("box", 500).position,
  "export:", scene.requestExport("gltf").intent.type);

// R43: chat/social feed (no service; host transport).
const feed = Feed.createChatFeed({ self: "erin" });
feed.createChannel({ id: "general", name: "general" });
feed.addMember("general", { handle: "joel" });
const hello = feed.post({ channelId: "general",
  text: "hi @joel #bright" }, 1000);
feed.receivePost({ id: "reply", channelId: "general",
  author: "joel", text: "yo @erin", atMs: 2000,
  replyTo: hello.post.id }, 2000);
console.log("chat feed:", feed.feed(
  { channelId: "general" }).total, "posts, mentions:",
  feed.mentions().length, "unread:", feed.unreadTotal());

// R44: password vault metadata (secrets never enter
// the model; host crypto answers vault-* intents).
const vault = Vault.createPasswordVault({ name: "Demo" });
console.log("vault locked add:",
  vault.addEntry({ title: "GitHub" }, 0).error);
vault.reportUnlocked(0);
vault.addEntry({ id: "gh", title: "GitHub",
  origin: "github.com", username: "erin",
  strengthScore: 95, hasTotp: true }, 1000);
console.log("vault secret refused:",
  vault.addEntry({ title: "Bad", password: "nope" }, 1000)
    .error,
  "copy intent:", vault.requestCopy("gh", "password", 1000)
    .intent,
  "health:", vault.health(1000).score);


// R45: file manager dual-pane (host lists/executes).
const fileMgr = FileMgr.createFileManager({
  root: "/home/erin", leftPath: "/home/erin/docs",
  rightPath: "/home/erin/backup" });
fileMgr.reportListing("left", [
  { name: "notes.txt", kind: "file", sizeBytes: 120 },
  { name: "src", kind: "dir" }], 1000);
fileMgr.reportListing("right", [
  { name: "notes.txt", kind: "file", sizeBytes: 90 }],
  1000);
fileMgr.select("left", "notes.txt");
console.log("files left:",
  fileMgr.pane("left").current.entries
    .map((e) => e.name),
  "copy blocked:", fileMgr.requestTransfer("copy").blocked,
  "rename policy:",
  fileMgr.requestTransfer("copy",
    { policy: "rename" }).intent.type);

// R46: system monitor/process (host reports readings).
const monitor = Monitor.createSystemMonitor(
  { selfPid: 42 });
monitor.reportSample({ atMs: 1000,
  cpu: { perCore: [70, 50] }, loadAvg: [2, 1, 1],
  memory: { totalBytes: 10000, usedBytes: 6000 },
  network: [{ name: "eth0", rxBytes: 1000,
    txBytes: 500 }] });
monitor.reportSample({ atMs: 2000,
  cpu: { totalPct: 55 },
  memory: { totalBytes: 10000, usedBytes: 6200 },
  network: [{ name: "eth0", rxBytes: 5000,
    txBytes: 2500 }] });
monitor.reportProcesses([
  { pid: 1, name: "init", cpuPct: 1, memBytes: 100 },
  { pid: 7, ppid: 1, name: "compiler", cpuPct: 80,
    memBytes: 3000 }], 2000);
console.log("monitor cpu:", monitor.latest().cpuPct,
  "net rx B/s:", monitor.latest().netRxBps,
  "top:", monitor.topConsumers(1).byCpu[0].name,
  "init terminate:",
  monitor.requestProcessAction(1, "terminate").error);

// R47: network/wifi/vpn (host radios/tunnels; no
// credentials ever enter the model).
const network = Network.createNetwork();
network.addSavedNetwork({ id: "home", ssid: "Bright",
  security: "wpa3" }, 0);
network.reportScan([{ ssid: "Bright",
  security: "wpa3", signalPct: 85, band: "5",
  channel: 36 }], 1000);
network.reportInterfaces([
  { id: "wlan0", kind: "wifi", state: "connected",
    ssid: "Bright", ips: ["192.168.1.5/24"],
    signalPct: 85, metric: 50,
    rxBytes: 1000, txBytes: 500 }], 1000);
network.addVpn({ id: "wg", name: "Home",
  protocol: "wireguard", endpoint: "vpn.example.com",
  killSwitch: true }, 0);
console.log("network default:",
  network.defaultInterface().id,
  "connectivity:", network.connectivity().state,
  "secret refused:", network.addSavedNetwork(
    { ssid: "Bad", password: "nope" }).error,
  "vpn intent:", network.requestVpnConnect("wg")
    .intent.type,
  "kill-switch default:", network.defaultInterface());

// R48: backup/sync (host copies bytes; credentials
// stay in the host store).
const backup = Backup.createBackupSync();
backup.addJob({ id: "docs", name: "Docs",
  sources: ["/home/erin/docs"],
  destination: { kind: "removable",
    path: "/media/backup/docs" },
  schedule: { kind: "interval", intervalMs: 3600000 },
  retention: { keepLast: 2 }, exclude: ["*.tmp"],
  encrypted: true }, 0);
const backupRun = backup.requestRun("docs", 1000);
backup.reportProgress(backupRun.run.id,
  { doneBytes: 500, totalBytes: 1000, doneFiles: 5,
    totalFiles: 10 }, 2000);
console.log("backup run:", backup.run(backupRun.run.id,
  3000).percent + "%",
  "eta ms:", backup.run(backupRun.run.id, 3000).etaMs,
  "intent:", backupRun.intents[0].type);
backup.reportRunResult(backupRun.run.id,
  { ok: true, verified: true,
    snapshot: { id: "snap1", sizeBytes: 1000,
      files: 10 } }, 4000);
console.log("backup health:", backup.health(4000).score,
  "restore points:", backup.snapshots("docs").length,
  "next due:", backup.job("docs", 4000).nextDueMs);

// R49: bluetooth/devices (host radios/pairing crypto;
// PINs/passkeys never enter the model).
const bluetooth = Bluetooth.createBluetooth();
bluetooth.reportAdapters([{ id: "hci0",
  name: "Built-in", address: "00:11:22:33:44:55",
  powered: true }], 0);
bluetooth.requestScan(1000);
bluetooth.reportDevices([{ address: "aa-bb-cc-dd-ee-ff",
  name: "Headphones", kind: "headphones", rssi: -60,
  batteryPct: 80 }], 2000);
bluetooth.requestPair("AA:BB:CC:DD:EE:FF", 3000);
bluetooth.reportPairConfirm("AA:BB:CC:DD:EE:FF",
  { displayCode: "123456" }, 4000);
console.log("bluetooth confirm code:",
  bluetooth.pendingConfirmation(4000).displayCode,
  "signal:", bluetooth.devices(4000)[0].signalPct + "%",
  "pin refused:", bluetooth.reportPairConfirm(
    "AA:BB:CC:DD:EE:FF", { pin: "0000" }, 4000).error);
bluetooth.confirmPairing(true, 5000);
bluetooth.reportPairResult("AA:BB:CC:DD:EE:FF",
  { ok: true }, 6000);
console.log("bluetooth paired:",
  bluetooth.device("AA:BB:CC:DD:EE:FF").paired,
  "auto-connect:", bluetooth.autoConnectPlan());

// R50: display/monitors (host modesets; staged layout
// + keep-changes confirmation window).
const display = Display.createDisplay();
display.reportOutputs([
  { id: "eDP-1", name: "Laptop", connector: "edp",
    primary: true,
    modes: [{ width: 1920, height: 1080,
      refreshHz: 60 }], x: 0, y: 0, scale: 1 },
  { id: "HDMI-1", name: "Desk", connector: "hdmi",
    modes: [{ width: 2560, height: 1440,
      refreshHz: 60 },
      { width: 1920, height: 1080, refreshHz: 60 }],
    x: 1920, y: 0, scale: 1.25 }], 0);
console.log("display desktop:",
  display.desktopSize().width + "x" +
    display.desktopSize().height,
  "primary:", display.primary().id,
  "problems:", display.problems());
display.stagePatch("HDMI-1", { x: 100 });
console.log("display overlap staged:",
  display.problems());
display.stageAutoArrange();
const displayApply = display.requestApply(1000);
display.reportApplied(true, null, 2000);
console.log("display apply intent:",
  displayApply.intent.type,
  "kept:", display.confirmKeep(3000).ok);

// R51: printers/scanners (host drivers/spooler;
// capability-invalid jobs refused, never dropped).
const printScan = PrintScan.createPrintScan();
printScan.reportPrinters([{ id: "desk",
  name: "Desk Laser", state: "idle",
  connection: "network",
  capabilities: { color: false, duplex: true,
    papers: ["a4", "letter"] },
  supplies: [{ kind: "toner-black", levelPct: 10 }] }],
  0);
printScan.reportScanners([{ id: "scan1",
  name: "Flatbed", state: "idle",
  capabilities: { sources: ["flatbed", "adf"],
    dpis: [150, 300, 600], color: true } }], 0);
const printJob = printScan.submitPrint(
  { title: "Report", pages: 4,
    settings: { colorMode: "grayscale", duplex: true,
      copies: 2 } }, 1000);
printScan.reportJobProgress(printJob.job.id,
  { donePages: 4 }, 2000);
console.log("print job:", printJob.job.id,
  printScan.job(printJob.job.id).percent + "%",
  "colour refused:", printScan.submitPrint(
    { title: "Colour", pages: 1,
      settings: { colorMode: "color" } }, 2000).error,
  "low supplies:",
  printScan.printer("desk").lowSupplies);
const scanJob = printScan.submitScan(
  { scannerId: "scan1", title: "Receipts", pages: 3,
    settings: { source: "adf", dpi: 300 } }, 3000);
console.log("scan intent:", scanJob.intent.type,
  "health:", printScan.health().score);

// R52: a11y assist (magnifier rect maths + reader
// speech queue; host/AT speaks, model never claims to).
const assist = Assist.createAssist();
assist.setMagnifier({ enabled: true, zoom: 2 });
console.log("magnifier source:",
  JSON.stringify(assist.magnifierRect(
    { width: 1920, height: 1080 },
    { x: 1920, y: 1080 }).source));
assist.setReader({ enabled: true, rate: 1.5,
  brailleEnabled: true, brailleCells: 10 });
assist.announce({ text: "Window opened",
  source: "shell" }, 1000);
assist.announce({ text: "Polite note", source: "mail" },
  1100);
const assistAlert = assist.announce(
  { text: "Battery low", priority: "assertive",
    source: "power" }, 1200);
console.log("reader preempt intents:",
  assistAlert.intents.map((i) => i.type).join(","),
  "braille:", assist.brailleLine(0).text,
  "queued:", assist.queue().length);

// R53: input devices/layouts (host seat/keymaps;
// bindings resolve chords, secrets refused).
const input = Input.createInput();
input.reportDevices([
  { id: "kbd1", name: "Keyboard", kind: "keyboard",
    connection: "usb", connected: true },
  { id: "pad1", name: "Touchpad", kind: "touchpad",
    connection: "builtin", connected: true,
    batteryPct: 15 }], 0);
input.addLayout("de-DE");
console.log("input layout switch:",
  input.switchLayout("next").intent.layoutId,
  "health:", input.health().score,
  "low battery:", input.health().lowBattery);
console.log("input chord super+l:",
  input.resolveChord("super+l").action,
  "conflict:",
  input.setBinding({ chord: "super+space",
    action: "terminal" }).error);

// R54: sound/audio mixer (host drivers/mixing;
// defaults fall back deterministically).
const sound = Sound.createSound();
sound.reportDevices([
  { id: "spk", name: "Speakers", kind: "speaker",
    direction: "output", available: true,
    sampleRates: [48000], isDefaultOutput: true },
  { id: "cans", name: "Headphones",
    kind: "headphones", direction: "output",
    available: true },
  { id: "mic", name: "Mic", kind: "microphone",
    direction: "input", available: true,
    isDefaultInput: true }], 0);
sound.setMaster({ output: { volume: 80 } });
sound.reportStreams([{ id: "s1", app: "pluto",
  title: "Video", deviceId: "spk", volume: 50,
  peakPct: 40 }], 0);
console.log("sound default:", sound.defaults().output,
  "stream effective:",
  sound.stream("s1").effectiveVolume + "%",
  sound.stream("s1").effectiveDb + "dB",
  "speaker test:",
  sound.requestSpeakerTest("cans", "left")
    .intent.type);

// R55: users/accounts metadata only (no credentials
// ever; host prompt collects secrets itself).
const users = Users.createUsers();
users.reportGroups([{ id: "admins",
  name: "Administrators" }]);
users.reportUsers([
  { id: "u-erin", username: "erin",
    displayName: "Erin", kind: "admin",
    groups: ["admins"], authMethods: ["password"],
    passwordSet: true, twoFactorEnabled: true },
  { id: "u-joel", username: "joel",
    displayName: "Joel", kind: "standard",
    authMethods: ["password"], passwordSet: true,
    passwordAgeDays: 400 }], 0);
users.reportSessions([{ id: "sess1",
  userId: "u-erin", state: "active" }], "u-erin");
console.log("users current:",
  users.currentUser().username,
  "create intent:",
  users.requestCreateUser({ username: "sam" }, 0)
    .intent.credentialSetup,
  "secret refused:",
  users.requestCreateUser({ username: "sam2",
    password: "nope" }, 0).error);

// R56: updates/firmware (host fetches/verifies/
// flashes; power + confirmation gates, no keys here).
const updates = Updates.createUpdates();
updates.reportSystem({ osName: "rustos",
  osVersion: "1.2.0", diskFreeBytes: 10000000000 }, 0);
updates.reportComponents([
  { id: "os", name: "rustos", kind: "os",
    currentVersion: "1.2.0", rollbackAvailable: true,
    previousVersion: "1.1.0" },
  { id: "bios", name: "BIOS", kind: "firmware",
    currentVersion: "2.0" }]);
updates.reportUpdates([
  { id: "os-1.3", componentId: "os", version: "1.3.0",
    severity: "security", sizeBytes: 500000000,
    requiresReboot: true, signatureVerified: true },
  { id: "bios-2.1", componentId: "bios",
    version: "2.1", severity: "critical",
    sizeBytes: 16000000, minBatteryPct: 50,
    signatureVerified: true }], 0);
console.log("updates available:",
  updates.availableUpdates(0).map((u) => u.id)
    .join(","),
  "health:", updates.health(0).score);
updates.queueUpdate("bios-2.1", 0);
updates.reportProgress("bios-2.1",
  { phase: "ready", downloadedBytes: 16000000 }, 1000);
console.log("firmware install gate (no power report):",
  updates.requestInstall("bios-2.1",
    { confirmed: true }, 2000).error);
updates.reportPower({ onAc: true });
console.log("firmware flashing:",
  updates.requestInstall("bios-2.1",
    { confirmed: true }, 2000).update.phase,
  "cancel refused:",
  updates.cancelUpdate("bios-2.1", 3000).error);

// R57: storage/disks (host owns block devices;
// format needs typed confirmation, secrets refused).
const storage = Storage.createStorage();
const GB = 1000000000;
storage.reportDisks([
  { id: "nvme0", name: "Main", kind: "nvme",
    sizeBytes: 500 * GB, system: true, smart: "ok",
    partitions: [
      { id: "root", label: "Root", filesystem: "ext4",
        sizeBytes: 400 * GB, usedBytes: 380 * GB,
        mountPoint: "/", system: true },
      { id: "vault", label: "Vault",
        filesystem: "luks", sizeBytes: 50 * GB }] },
  { id: "usb0", name: "Stick", kind: "usb",
    sizeBytes: 32 * GB, removable: true,
    smart: "warn", partitions: [
      { id: "usb-data", label: "DATA",
        filesystem: "exfat", sizeBytes: 30 * GB,
        usedBytes: 3 * GB,
        mountPoint: "/media/data" }] }], 0);
console.log("storage usage %:", storage.usage().percent,
  "low:", storage.usage().lowSpace.join(","),
  "health:", storage.health(0).score);
console.log("storage root unmount:",
  storage.requestUnmount("root", {}, 0).error,
  "vault unlock:",
  storage.requestUnlock("vault", 0)
    .intent.credentialSetup);

// R58: VMs/containers (host owns hypervisor/runtime;
// resource + port gates, autostart plan).
const virt = Virt.createVirtualization();
const GiB = 1073741824;
virt.reportHost({ cpuCores: 4, ramBytes: 8 * GiB,
  accel: "kvm", storageFreeBytes: 100 * GiB }, 0);
virt.reportGuests([
  { id: "dev", name: "Dev VM", kind: "vm",
    image: "rustos.iso", vcpus: 2,
    ramBytes: 2 * GiB, autostart: true,
    ports: [{ host: 2222, guest: 22 }] },
  { id: "web", name: "Web", kind: "container",
    image: "web:latest", vcpus: 1,
    ramBytes: 512 * 1048576, autostart: true,
    ports: [{ host: 8080, guest: 80 }] }], 0);
console.log("virt autostart:",
  virt.autostartPlan().planned.join(","),
  "cpu cap:", virt.capacity().cpuCap);
console.log("virt start dev:",
  virt.requestStart("dev", 1000).intent.type);

// R59: remote desktop (host owns transport/auth;
// granted permissions never exceed requested+policy).
const remote = Remote.createRemoteDesktop();
remote.setSettings({ sharingEnabled: true,
  viewOnly: false }, 0);
remote.reportIncomingRequest({ id: "s1",
  peerName: "Joel",
  requestedPermissions: ["view", "control",
    "clipboard"] }, 0);
console.log("remote granted:",
  remote.approveSession("s1",
    ["view", "control", "clipboard", "audio"], 1000)
    .session.grantedPermissions.join(","));
remote.addHost({ id: "ws", name: "Work",
  address: "ws.example", username: "erin" }, 0);
console.log("remote connect:",
  remote.requestConnect("ws", 1000)
    .intent.credentialSetup,
  "credential address refused:",
  Remote.cleanAddress("user@ws.example"));

// R60: registry/audit (index + consistency +
// 1.0 readiness; blockers named, not waved).
const registry = Registry.createRegistry();
console.log("registry entries:",
  registry.entries().length,
  "rounds to:", registry.audit({}).maxRound);
const readiness = registry.readiness({
  shellTestsPassed: 228, shellTestsTotal: 228,
  coreTestsPassed: 840, coreTestsTotal: 840,
  docsComplete: true, versionSweepClean: true });
console.log("1.0 ready:", readiness.readyFor1_0,
  "blockers:", readiness.blockers.join(","));
