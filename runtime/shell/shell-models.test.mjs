// Node tests for the rustos shell models (R1 dock, R2 WM,
// R3 apps):  node runtime/shell/shell-models.test.mjs
// Pure logic, no host/DOM. Models are ES5 + module.exports
// guard, loaded here via createRequire.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const DockModel = require("./dock-model.js");
const WmModel = require("./wm-model.js");
const AppsModel = require("./apps-model.js");
const DockVisibilityModel =
  require("./dock-visibility-model.js");
const WindowSwitcherModel =
  require("./window-switcher-model.js");
const NotificationsModel =
  require("./notifications-model.js");
const ClipboardModel = require("./clipboard-model.js");
const WorkspacesModel = require("./workspaces-model.js");
const ShellControllerModel =
  require("./shell-controller-model.js");
const TrayClockModel = require("./tray-clock-model.js");
const FlipClock = require("./flip-clock.js");
const SessionPowerModel =
  require("./session-power-model.js");
const ScreenshotModel = require("./screenshot-model.js");
const A11yModel = require("./a11y-model.js");
const LauncherGridModel =
  require("./launcher-grid-model.js");
const FilesOpsModel = require("./files-ops-model.js");
const TerminalTabsModel =
  require("./terminal-tabs-model.js");
const SettingsPermissionsModel =
  require("./settings-permissions-model.js");
const MediaPlayerModel = require("./media-player-model.js");
const CalendarModel = require("./calendar-model.js");
const ContactsMessagesModel =
  require("./contacts-messages-model.js");
const SoftwareStoreModel =
  require("./software-store-model.js");
const GalleryModel = require("./gallery-model.js");
const NotesTasksModel =
  require("./notes-tasks-model.js");
const WeatherClockModel =
  require("./weather-clock-model.js");
const BrowserModel = require("./browser-model.js");
const MapsPlacesModel =
  require("./maps-places-model.js");
const MailModel = require("./mail-model.js");
const HealthActivityModel =
  require("./health-activity-model.js");
const FinanceBudgetModel =
  require("./finance-budget-model.js");
const CameraCaptureModel =
  require("./camera-capture-model.js");
const VoiceRecorderModel =
  require("./voice-recorder-model.js");
const EbookLibraryModel =
  require("./ebook-library-model.js");
const GamesLibraryModel =
  require("./games-library-model.js");
const DocumentEditorModel =
  require("./document-editor-model.js");
const SpreadsheetModel =
  require("./spreadsheet-model.js");
const PresentationModel =
  require("./presentation-model.js");
const DrawingPaintModel =
  require("./drawing-paint-model.js");
const CodeEditorModel =
  require("./code-editor-model.js");
const DatabaseTableModel =
  require("./database-table-model.js");
const PdfViewerModel =
  require("./pdf-viewer-model.js");
const VideoEditorModel =
  require("./video-editor-model.js");
const AudioEditorModel =
  require("./audio-editor-model.js");
const SceneEditorModel =
  require("./scene-editor-model.js");
const ChatFeedModel =
  require("./chat-feed-model.js");
const PasswordVaultModel =
  require("./password-vault-model.js");
const FileManagerModel =
  require("./file-manager-model.js");
const SystemMonitorModel =
  require("./system-monitor-model.js");
const NetworkWifiVpnModel =
  require("./network-wifi-vpn-model.js");
const BackupSyncModel =
  require("./backup-sync-model.js");
const BluetoothDevicesModel =
  require("./bluetooth-devices-model.js");
const DisplayMonitorsModel =
  require("./display-monitors-model.js");
const PrintersScannersModel =
  require("./printers-scanners-model.js");
const AccessibilityAssistModel =
  require("./a11y-assist-model.js");
const InputDevicesModel =
  require("./input-devices-model.js");
const SoundAudioModel =
  require("./sound-audio-model.js");
const UsersAccountsModel =
  require("./users-accounts-model.js");
const UpdatesFirmwareModel =
  require("./updates-firmware-model.js");
const StorageDisksModel =
  require("./storage-disks-model.js");
const VirtualizationModel =
  require("./virtualization-model.js");
const RemoteDesktopModel =
  require("./remote-desktop-model.js");
const ModelRegistryModel =
  require("./model-registry-model.js");
const HostAdapter = require("./host-adapter.js");
const PersistenceAdapter =
  require("./persistence-adapter.js");
const ViewDescriptors =
  require("./view-descriptors.js");
const IntentRegistry = require("./intent-registry.js");
const VersionCompat = require("./version-compat.js");
const RuntimeHostHarness =
  require("./runtime-host-harness.js");
const StressHarness = require("./stress-harness.js");
const FuzzHarness = require("./fuzz-harness.js");
const DescriptorA11yAudit =
  require("./descriptor-a11y-audit.js");
const I18nCatalog = require("./i18n-catalog.js");
const ThemeTokensEditor =
  require("./theme-tokens-editor.js");
const KeyboardNavigation =
  require("./keyboard-navigation.js");
const DragDropSurfaces =
  require("./drag-drop-surfaces.js");
const UndoHistory = require("./undo-history.js");
const CommandPalette =
  require("./command-palette.js");
const GestureTouch = require("./gesture-touch.js");
const PenTablet = require("./pen-tablet.js");
const GamepadNavigation =
  require("./gamepad-navigation.js");
const VoiceControl = require("./voice-control.js");
const AnimationTimeline =
  require("./animation-timeline.js");
const LayoutConstraints =
  require("./layout-constraints.js");
const DataGrid = require("./data-grid.js");
const FormWizard = require("./form-wizard.js");
const ChartGraph = require("./chart-graph.js");
const TreeOutline = require("./tree-outline.js");
const RichTextInput = require("./rich-text-input.js");
const DateTimePicker = require("./date-time-picker.js");
const ColorPicker = require("./color-picker.js");
const EmojiSymbolPicker =
  require("./emoji-symbol-picker.js");
const FontPicker = require("./font-picker.js");
const IconPicker = require("./icon-picker.js");
const MenuContext = require("./menu-context.js");
const DialogModal = require("./dialog-modal.js");
const TooltipPopover =
  require("./tooltip-popover.js");
const TabsAccordionCarousel =
  require("./tabs-accordion-carousel.js");
const SliderRangeStepper =
  require("./slider-range-stepper.js");
const ProgressSpinnerSkeleton =
  require("./progress-spinner-skeleton.js");
const BadgeAvatarPresence =
  require("./badge-avatar-presence.js");
const PaginationBreadcrumbStepperNav =
  require("./pagination-breadcrumb-stepper-nav.js");
const ToastSnackbarQueue =
  require("./toast-snackbar-queue.js");
const RatingReview = require("./rating-review.js");
const TagChipTokenInput =
  require("./tag-chip-token-input.js");
const SearchFilterSortBar =
  require("./search-filter-sort-bar.js");
const KanbanBoard = require("./kanban-board.js");
const TimelineActivityFeed =
  require("./timeline-activity-feed.js");
const MapPinsClustering =
  require("./map-pins-clustering.js");
const CalendarSchedulerDrag =
  require("./calendar-scheduler-drag.js");
const GanttProjectTimeline =
  require("./gantt-project-timeline.js");
const MindMapGraph = require("./mind-map-graph.js");
const FlowchartDiagram =
  require("./flowchart-diagram.js");
const WhiteboardCollaboration =
  require("./whiteboard-collaboration.js");
const SpreadsheetChartPivot =
  require("./spreadsheet-chart-pivot.js");
const TerminalMultiplexerPanes =
  require("./terminal-multiplexer-panes.js");
const DebuggerUi = require("./debugger-ui.js");
const ProfilerFlameGraph =
  require("./profiler-flame-graph.js");
const GitUi = require("./git-ui.js");
const PackageManagerUi =
  require("./package-manager-ui.js");
const LogViewer = require("./log-viewer.js");
const ApiClient = require("./api-client.js");
const MarkdownEditor =
  require("./markdown-editor.js");
const RegexTester = require("./regex-tester.js");
const JsonXmlEditor =
  require("./json-xml-editor.js");
const DiffMergeEditor =
  require("./diff-merge-editor.js");
const HexEditor = require("./hex-editor.js");
const ArchiveManager =
  require("./archive-manager.js");
const DiskImageModel =
  require("./disk-image.js");
const FontIconAssetManager =
  require("./font-icon-asset-manager.js");
const CalculatorConverter =
  require("./calculator-converter.js");
const TranslatorDictionary =
  require("./translator-dictionary.js");
const QrBarcode = require("./qr-barcode.js");
const ClipboardOcrQueue =
  require("./clipboard-ocr-queue.js");
const RssFeedReader = require("./rss-feed-reader.js");
const PodcastAudiobook =
  require("./podcast-audiobook.js");
const VideoCallMeeting =
  require("./video-call-meeting.js");
const ScreenRecordingStream =
  require("./screen-recording-stream.js");
const ShoppingCart = require("./shopping-cart.js");
const TravelItinerary =
  require("./travel-itinerary.js");
const HomeAutomation =
  require("./home-automation.js");
const HabitStreak = require("./habit-streak.js");
const StudyFlashcards =
  require("./study-flashcards.js");
const LanguageLearning =
  require("./language-learning.js");
const MusicPractice = require("./music-practice.js");
const DrawingAnimation =
  require("./drawing-animation.js");
const GameQuestInventory =
  require("./game-quest-inventory.js");
const SimulationParticle =
  require("./simulation-particle.js");
const CircuitElectronics =
  require("./circuit-electronics.js");
const AstronomyPlanetarium =
  require("./astronomy-planetarium.js");
const ChemistryPeriodic =
  require("./chemistry-periodic.js");
const GeographyQuizAtlas =
  require("./geography-quiz-atlas.js");
const PhysicsMechanics =
  require("./physics-mechanics.js");
const MathGraphExplorer =
  require("./math-graph-explorer.js");
const HistoryTimelineAtlas =
  require("./history-timeline-atlas.js");
const ArtColorStudio =
  require("./art-color-studio.js");
const BiologyCellExplorer =
  require("./biology-cell-explorer.js");
const GeologyEarthModel =
  require("./geology-earth-explorer.js");
const WeatherSimulationLab =
  require("./weather-simulation-lab.js");
const RoboticsArmSimulator =
  require("./robotics-arm-simulator.js");
const MarineNavigationModel =
  require("./marine-navigation.js");
const InteriorRoomDesigner =
  require("./interior-room-designer.js");


let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("PASS " + name);
}

// ---------------- R1 dock ----------------
check("dock: publish + setActive swaps content", () => {
  const d = DockModel.createDock();
  d.publish("pluto", [
    { id: "bm-1", title: "Example", desc: "example.com",
      icon: "star" },
    { id: "bm-2", title: "Docs", icon: "file" },
  ]);
  d.publish("paint", [
    { id: "brush", title: "Brush", desc: "Round brush",
      icon: "star" },
  ]);
  let v = d.setActive("pluto");
  assert.equal(v.source, "app");
  assert.deepEqual(v.icons.map(i => i.id), ["bm-1", "bm-2"]);
  v = d.setActive("paint");
  assert.deepEqual(v.icons.map(i => i.id), ["brush"]);
  assert.equal(d.activeApp(), "paint");
  assert.deepEqual(d.publishedApps(), ["pluto", "paint"]);
});

check("dock: fallback when active app published nothing", () => {
  const d = DockModel.createDock();
  const v = d.setActive("risky");
  assert.equal(v.source, "fallback");
  assert.ok(v.icons.some(i => i.id === "terminal"));
  const desk = d.setActive(null);
  assert.equal(desk.source, "fallback");
  assert.equal(desk.app, null);
});

check("dock: in-app fallback only when no OS dock", () => {
  const d = DockModel.createDock();
  d.publish("paint", [{ id: "brush", title: "Brush" }]);
  assert.equal(d.inAppView("paint").visible, false);
  assert.equal(d.inAppView("paint").source, "os");
  d.setOsDock(false);
  const own = d.inAppView("paint");
  assert.equal(own.visible, true);
  assert.equal(own.source, "app");
  const other = d.inAppView("risky");
  assert.equal(other.visible, true);
  assert.equal(other.source, "fallback");
});

check("dock: tooltip title + desc", () => {
  assert.equal(
    DockModel.tooltipFor({ title: "Files", desc: "Browse" }),
    "Files - Browse");
  assert.equal(DockModel.tooltipFor({ title: "Files", desc: "" }),
    "Files");
  const d = DockModel.createDock();
  d.publish("a", [{ id: "x", title: "X", desc: "why" }]);
  d.setActive("a");
  assert.equal(d.view().icons[0].tooltip, "X - why");
});

check("dock: click dispatch intent, disabled/editing null", () => {
  const d = DockModel.createDock();
  d.publish("pluto", [
    { id: "bm", title: "BM" },
    { id: "off", title: "Off", disabled: true },
  ]);
  d.setActive("pluto");
  assert.deepEqual(d.click("bm"), {
    type: "dock-click", app: "pluto", source: "app",
    id: "bm", dispatchId: "dock:pluto:bm",
  });
  assert.equal(d.click("off"), null);
  assert.equal(d.click("nope"), null);
  d.setEditing(true);
  assert.equal(d.click("bm"), null);
  d.setEditing(false);
  assert.ok(d.click("bm"));
  // Edit mode does not leak across an app switch.
  d.setEditing(true);
  d.setActive("other");
  assert.equal(d.editing(), false);
});

check("dock: validation, dedupe, unknown icon, caps", () => {
  const d = DockModel.createDock();
  const many = [];
  for (let i = 0; i < 30; i++)
    many.push({ id: "i" + i, title: "T" + i });
  const r = d.publish("app", many);
  assert.equal(r.ok, true);
  assert.equal(r.icons.length, DockModel.CAPS.maxIcons);
  assert.equal(r.dropped, 6);
  assert.ok(r.errors.some(e => e.includes("capped")));

  const r2 = d.publish("app2", [
    { id: "ok", title: "OK", icon: "not-an-icon" },
    { id: "ok", title: "Dupe" },
    { id: "bad id!", title: "Bad" },
    { id: "notitle", title: "  " },
    "junk",
    { id: "long", title: "x".repeat(100),
      desc: "y".repeat(200), badge: "123456789" },
  ]);
  assert.deepEqual(r2.icons.map(i => i.id), ["ok", "long"]);
  assert.equal(r2.icons[0].icon, "star"); // unknown -> star
  assert.ok(r2.errors.some(e => e.includes("unknown icon")));
  assert.ok(r2.errors.some(e => e.includes("duplicate")));
  assert.equal(r2.icons[1].title.length, 48);
  assert.equal(r2.icons[1].desc.length, 120);
  assert.equal(r2.icons[1].badge.length, 8);

  // Bad publish keeps the previous set.
  const before = d.iconsFor("app2").length;
  assert.equal(d.publish("bad app!", []).ok, false);
  assert.equal(d.publish("app2", null).ok, false);
  assert.equal(d.publish("app2", "not-a-list").ok, false);
  assert.equal(d.iconsFor("app2").length, before);
});

check("dock: unpublish falls back, app cap evicts", () => {
  const d = DockModel.createDock({ maxApps: 2 });
  d.publish("a", [{ id: "x", title: "X" }]);
  d.setActive("a");
  assert.equal(d.unpublish("a"), true);
  assert.equal(d.unpublish("a"), false);
  assert.equal(d.view().source, "fallback");
  d.publish("a", [{ id: "x", title: "X" }]);
  d.publish("b", [{ id: "x", title: "X" }]);
  d.publish("c", [{ id: "x", title: "X" }]);
  assert.equal(d.publishedApps().length, 2);
  assert.ok(!d.publishedApps().includes("b") ||
            !d.publishedApps().includes("a"));
});

check("dock: edit add/remove/move/update", () => {
  const d = DockModel.createDock();
  d.publish("paint", [
    { id: "brush", title: "Brush" },
    { id: "fill", title: "Fill" },
  ]);
  assert.equal(d.addIcon("paint",
    { id: "pick", title: "Picker" }, 1).ok, true);
  assert.deepEqual(d.iconsFor("paint").map(i => i.id),
    ["brush", "pick", "fill"]);
  assert.equal(d.addIcon("paint",
    { id: "pick", title: "Dupe" }).ok, false);
  assert.equal(d.moveIcon("paint", "fill", 0), true);
  assert.deepEqual(d.iconsFor("paint").map(i => i.id),
    ["fill", "brush", "pick"]);
  assert.equal(d.updateIcon("paint", "brush",
    { desc: "Soft", active: true }).ok, true);
  const brush = d.iconsFor("paint")
    .find(i => i.id === "brush");
  assert.equal(brush.tooltip, "Brush - Soft");
  assert.equal(brush.active, true);
  assert.equal(d.removeIcon("paint", "pick"), true);
  assert.equal(d.removeIcon("paint", "pick"), false);
  // Snapshot is a copy: mutating it cannot corrupt the dock.
  const snap = d.snapshot();
  snap.apps.paint[0].title = "HACKED";
  assert.notEqual(d.iconsFor("paint")[0].title, "HACKED");
});

// ---------------- R2 WM ----------------
function freshWM() {
  const wm = WmModel.createWM({ width: 960, height: 640,
    taskbarH: 56 }); // work area 960x584
  wm.open("files", { x: 100, y: 80, w: 480, h: 320 }, "Files");
  wm.open("terminal", { x: 200, y: 140, w: 480, h: 320 },
    "Terminal");
  return wm;
}

check("wm: open/focus/z stack + snapshot shape", () => {
  const wm = freshWM();
  assert.equal(wm.focusedId(), "terminal");
  assert.ok(wm.get("terminal").z > wm.get("files").z);
  wm.focus("files");
  assert.equal(wm.focusedId(), "files");
  assert.ok(wm.get("files").z > wm.get("terminal").z);
  const snap = wm.snapshot();
  assert.deepEqual(snap.open.sort(), ["files", "terminal"]);
  assert.equal(snap.focused, "files");
  const comp = snap.components.find(c => c.name === "files");
  assert.equal(comp.title, "Files");
  assert.equal(comp.snapped, "");
  assert.equal(comp.focused, true);
});

check("wm: control rects are Bright & Cool chrome", () => {
  // Rocket / double-ring maximize+restore / square
  // disintegrating close, 32px pitch.
  const win = { x: 100, y: 80, w: 480, h: 320 };
  const ctrls = WmModel.controlRects(win);
  assert.deepEqual(ctrls.map(c => c.kind),
    ["minimize", "maximize", "close"]);
  assert.deepEqual(ctrls.map(c => c.cx), [496, 528, 560]);
  assert.ok(ctrls.every(c => c.w === 32));
  assert.ok(ctrls.every(c => c.cy === 100 && c.h === 40));
  assert.equal(ctrls[0].shape, "rocket");
  assert.equal(ctrls[0].orientation, "horizontal");
  assert.equal(ctrls[0].color, "#3366FF");
  assert.equal(ctrls[0].fill, "#3366FF"); // solid
  assert.equal(ctrls[0].animation.name, "rocket-launch");
  assert.equal(ctrls[1].shape, "double-ring");
  assert.equal(ctrls[1].action, "maximize");
  assert.equal(ctrls[1].glyph.front.color, "#3366FF");
  assert.equal(ctrls[1].glyph.back.color, "#8F00FF");
  assert.equal(ctrls[2].shape, "pixel-delete");
  assert.equal(ctrls[2].variant, "B");
  assert.equal(ctrls[2].color, "#E5484D");
  assert.equal(ctrls[2].glyph.pixels.length, 15);
  assert.deepEqual(ctrls[2].glyph.pixels,
    WmModel.PIXEL_DELETE_B);
  assert.notEqual(ctrls[2].glyph.pixels,
    WmModel.PIXEL_DELETE_B); // copy, not alias
  // Maximized: middle cell is restore double-ring, kind
  // stays "maximize" so hit-testing is unchanged.
  const max = WmModel.controlRects(
    { x: 0, y: 0, w: 960, h: 584, maximized: true });
  assert.equal(max[1].kind, "maximize");
  assert.equal(max[1].action, "restore");
  assert.equal(max[1].shape, "double-ring");
  assert.equal(max[1].glyph.front.color, "#3366FF");
  assert.equal(max[1].glyph.back.color, "#8F00FF");
  assert.equal(max[1].animation.name, "planet-orbit");
  assert.equal(max[1].animation.loop, true);
  // Legacy numeric titlebarH + opts form both work, and
  // the wm instance reads maximized off the window.
  assert.equal(WmModel.controlRects(win, 36)[0].h, 36);
  const wm = freshWM();
  wm.maximize("terminal");
  assert.equal(wm.controlRects("terminal")[1].shape,
    "double-ring");
  assert.equal(wm.controlRects("nope"), null);
});

check("wm: control animation frames are deterministic", () => {
  const A = WmModel.controlAnimation;
  // Rocket: rest -> launched up-right, shrunk, faded.
  let f = A("minimize", 0);
  assert.deepEqual([f.dx, f.dy, f.scale, f.opacity, f.done],
    [0, 0, 1, 1, false]);
  f = A("minimize", 360);
  assert.deepEqual([f.dx, f.dy, f.opacity, f.done],
    [20, -16, 0, true]);
  assert.ok(f.scale < 1 && f.exhaust > 4);
  assert.deepEqual(A("minimize", 180), A("minimize", 180));
  assert.ok(A("minimize", 99999).done); // clamps
  assert.equal(A("minimize", -50).progress, 0);
  assert.equal(A("minimize", NaN).progress, 0);
  // Orbit: front lower-left at t=0, opposite after half a
  // turn, loops, back always opposite front.
  f = A("restore", 0);
  assert.equal(f.angleDeg, 135);
  assert.ok(f.front.dx < 0 && f.front.dy > 0);
  assert.equal(f.front.color, "#3366FF");
  assert.equal(f.back.color, "#8F00FF");
  const half = A("restore", 800);
  assert.ok(half.front.dx > 0 && half.front.dy < 0);
  assert.equal(half.back.dx, -half.front.dx);
  assert.deepEqual(A("restore", 1600).front, f.front);
  assert.equal(A("maximize", 0, { maximized: true }).name,
    "planet-orbit");
  assert.equal(A("maximize", 0).name, "planet-orbit");
  // Pixel dissolve: scatter grows, pixels vanish staggered.
  f = A("close", 0);
  assert.ok(f.pixels.every(p => p.opacity === 1 &&
    p.dx === 0 && p.dy === 0));
  const mid = A("close", 160);
  assert.ok(mid.pixels.some(p => p.opacity === 0));
  assert.ok(mid.pixels.some(p => p.opacity > 0));
  assert.ok(mid.pixels.every(p =>
    Math.abs(p.dx) + Math.abs(p.dy) > 0));
  f = A("close", 320);
  assert.ok(f.done && f.pixels.every(p => p.opacity === 0));
  // Reduced motion: one-shots instant, orbit rests.
  assert.ok(A("minimize", 0, { reducedMotion: true }).done);
  assert.ok(A("close", 0, { reducedMotion: true }).done);
  assert.equal(
    A("restore", 800, { reducedMotion: true }).angleDeg, 135);
  assert.equal(A("bogus", 0), null);
});

check("wm: hit test controls/titlebar/body/resize, topmost", () => {
  const wm = freshWM(); // terminal on top at 200,140 480x320
  assert.equal(wm.hitTest(660, 160).zone, "close");
  assert.equal(wm.hitTest(628, 160).zone, "maximize");
  assert.equal(wm.hitTest(596, 160).zone, "minimize");
  assert.equal(wm.hitTest(300, 160).zone, "titlebar");
  assert.equal(wm.hitTest(300, 300).zone, "body");
  assert.equal(wm.hitTest(680, 460).zone, "resize-se");
  assert.equal(wm.hitTest(202, 142).zone, "resize-nw");
  assert.equal(wm.hitTest(300, 142).zone, "resize-n");
  assert.equal(wm.hitTest(660, 142).zone, "close"); // ctrl wins
  assert.equal(wm.hitTest(680, 460).cursor, "nwse-resize");
  assert.equal(wm.hitTest(150, 100).id, "files"); // uncovered
  assert.equal(wm.hitTest(940, 570), null);        // desktop
  wm.minimize("terminal");
  assert.equal(wm.hitTest(300, 300).id, "files");
});

check("wm: drag moves, clamp keeps titlebar reachable", () => {
  const wm = freshWM();
  wm.pointerDown(300, 160);
  const moved = wm.pointerMove(400, 220);
  assert.equal(moved.type, "drag");
  wm.pointerUp(400, 220);
  assert.equal(wm.get("terminal").x, 300);
  assert.equal(wm.get("terminal").y, 200);
  // Drag far off-screen: titlebar stays reachable, never
  // under the taskbar (work bottom 584, titlebar 40).
  wm.pointerDown(400, 220);
  const clamped = wm.pointerMove(-5000, 5000);
  assert.ok(clamped.rect.x + clamped.rect.w >= 90,
    "90px of titlebar on-screen");
  assert.equal(clamped.rect.y, 584 - 40);
  wm.pointerMove(400, 220); // clear the armed snap ghost
  wm.pointerUp(400, 220);
  const w = wm.get("terminal");
  wm.move("terminal", 200, -100);
  assert.equal(wm.get("terminal").y, 0);
});

check("wm: resize edges, min size, work-area clamp", () => {
  const wm = freshWM();
  assert.equal(wm.resizeTo("terminal", "se", 800, 500), true);
  let w = wm.get("terminal");
  assert.deepEqual([w.w, w.h], [600, 360]);
  // Min size 200x140.
  wm.resizeTo("terminal", "e", 210, 500);
  assert.equal(wm.get("terminal").w, 200);
  wm.resizeTo("terminal", "s", 210, 150);
  assert.equal(wm.get("terminal").h, 140);
  // West edge moves origin, east stays put, clamped to work.
  wm.resizeTo("terminal", "w", -100, 150);
  w = wm.get("terminal");
  assert.equal(w.x, 0);
  assert.equal(w.x + w.w, 400);
  // North edge likewise.
  wm.resizeTo("terminal", "n", 0, -50);
  w = wm.get("terminal");
  assert.equal(w.y, 0);
  // Pointer resize session on the SE corner.
  const wm2 = freshWM();
  wm2.pointerDown(680, 460);
  wm2.pointerMove(720, 500);
  const end = wm2.pointerUp(720, 500);
  assert.equal(end.type, "resize-end");
  assert.deepEqual([wm2.get("terminal").w,
    wm2.get("terminal").h], [520, 360]);
});

check("wm: minimize/restore/maximize/close + focus fallback", () => {
  const wm = freshWM();
  wm.minimize("terminal");
  assert.equal(wm.focusedId(), "files");
  assert.equal(wm.get("terminal").minimized, true);
  wm.restore("terminal");
  assert.equal(wm.focusedId(), "terminal");
  assert.equal(wm.get("terminal").minimized, false);

  const before = wm.get("terminal");
  wm.maximize("terminal");
  let w = wm.get("terminal");
  assert.deepEqual([w.x, w.y, w.w, w.h], [0, 0, 960, 584]);
  assert.equal(wm.move("terminal", 10, 10), false);
  assert.equal(wm.resizeTo("terminal", "se", 100, 100), false);
  wm.toggleMaximize("terminal");
  w = wm.get("terminal");
  assert.deepEqual([w.x, w.y, w.w, w.h],
    [before.x, before.y, before.w, before.h]);

  wm.close("terminal");
  assert.equal(wm.get("terminal").open, false);
  assert.equal(wm.focusedId(), "files");
  wm.open("terminal"); // reopen at last geometry
  w = wm.get("terminal");
  assert.deepEqual([w.x, w.y, w.w, w.h],
    [before.x, before.y, before.w, before.h]);
  assert.equal(wm.focusedId(), "terminal");
});

check("wm: snap left/right, unsnap restores, drag unsnaps", () => {
  const wm = freshWM();
  const before = wm.get("terminal");
  wm.snap("terminal", "left");
  let w = wm.get("terminal");
  assert.deepEqual([w.x, w.y, w.w, w.h], [0, 0, 480, 584]);
  assert.equal(w.snapped, "left");
  wm.snap("terminal", "right");
  w = wm.get("terminal");
  assert.deepEqual([w.x, w.w], [480, 480]);
  wm.unsnap("terminal");
  w = wm.get("terminal");
  assert.deepEqual([w.x, w.y, w.w, w.h],
    [before.x, before.y, before.w, before.h]);
  // Dragging a snapped title unsnaps to pre-snap size.
  wm.snap("terminal", "left");
  wm.pointerDown(240, 20);
  wm.pointerMove(400, 60);
  wm.pointerUp(400, 60);
  w = wm.get("terminal");
  assert.equal(w.snapped, "");
  assert.deepEqual([w.w, w.h], [before.w, before.h]);
});

check("wm: drag-to-edge snap ghost applies on release", () => {
  const wm = freshWM();
  wm.pointerDown(300, 160);
  const drag = wm.pointerMove(2, 300);
  assert.equal(drag.preview.side, "left");
  assert.deepEqual(drag.preview.rect,
    { x: 0, y: 0, w: 480, h: 584 });
  assert.equal(wm.get("terminal").snapped, ""); // not yet
  const up = wm.pointerUp(2, 300);
  assert.equal(up.type, "snap");
  assert.equal(wm.get("terminal").snapped, "left");
  // Top edge maximizes.
  const wm2 = freshWM();
  wm2.pointerDown(300, 160);
  assert.equal(wm2.pointerMove(400, 2).preview.side,
    "maximize");
  wm2.pointerUp(400, 2);
  assert.equal(wm2.get("terminal").maximized, true);
});

check("wm: control press acts on release, cancel off-control", () => {
  const wm = freshWM();
  wm.pointerDown(660, 160);            // close press
  const cancel = wm.pointerUp(300, 300); // released on body
  assert.equal(cancel.type, "control-cancel");
  assert.equal(wm.get("terminal").open, true);
  wm.pointerDown(660, 160);
  assert.equal(wm.pointerUp(660, 160).zone, "close");
  assert.equal(wm.get("terminal").open, false);
  // Minimize + maximize controls, dblclick title.
  const wm2 = freshWM();
  wm2.pointerDown(596, 160);
  wm2.pointerUp(596, 160);
  assert.equal(wm2.get("terminal").minimized, true);
  wm2.restore("terminal");
  const dbl = wm2.dblClick(300, 160);
  assert.equal(dbl.maximized, true);
  assert.equal(wm2.dblClick(300, 300), null); // body: no-op
});

check("wm: taskbar toggle rule", () => {
  const wm = freshWM();
  assert.equal(wm.taskbarToggle("terminal"), "minimize");
  assert.equal(wm.taskbarToggle("terminal"), "restore");
  assert.equal(wm.taskbarToggle("files"), "focus");
  wm.close("files");
  assert.equal(wm.taskbarToggle("files"), "open");
});

// ---------------- R3 apps ----------------
check("launcher: search rank, selection, launch intent", () => {
  const l = AppsModel.createLauncher();
  assert.deepEqual(l.matches().map(a => a.name),
    ["files", "terminal", "sysinfo", "settings"]);
  l.setQuery("term");
  assert.deepEqual(l.matches().map(a => a.name), ["terminal"]);
  l.setQuery("system"); // title-prefix beats keywords
  assert.equal(l.matches()[0].name, "sysinfo");
  l.setQuery("agents grants"); // multi-token AND
  assert.deepEqual(l.matches().map(a => a.name), ["settings"]);
  l.setQuery("zzz");
  assert.deepEqual(l.matches(), []);
  assert.equal(l.launch(), null);
  l.setQuery("");
  l.moveSelection(1);
  assert.equal(l.launch().name, "terminal");
  assert.equal(l.launch("files").type, "launch");
  assert.equal(l.launch("nope"), null);
  // Key seam.
  l.setQuery("fi");
  assert.equal(l.handleKey("Enter").name, "files");
  l.handleKey("Backspace");
  assert.equal(l.query(), "f");
  l.handleKey("Escape");
  assert.equal(l.query(), "");
});

check("terminal: ANSI strip incl. split escape chunks", () => {
  assert.equal(
    AppsModel.stripAnsi("\x1b[1;31mred\x1b[0m plain"),
    "red plain");
  assert.equal(
    AppsModel.stripAnsi("\x1b]0;title\x07after"), "after");
  assert.equal(AppsModel.stripAnsi("a\x1b(Bb"), "ab");
  const t = AppsModel.createTerminal();
  t.feed("\x1b[32mhel");
  t.feed("lo\x1b[0");       // CSI split across chunks
  t.feed("m world\n");
  assert.deepEqual(t.lines(), ["hello world"]);
});

check("terminal: CR overwrite, BS, tab, scrollback cap", () => {
  const t = AppsModel.createTerminal({ maxLines: 3 });
  t.feed("progress 10%\rprogress 99%\n");
  assert.deepEqual(t.lines(), ["progress 99%"]);
  t.feed("abc\b\bXY\n");
  assert.equal(t.lines()[1], "aXY");
  t.feed("a\tb\n");
  assert.equal(t.lines()[2], "a       b");
  t.feed("one\ntwo\nthree\n");
  assert.equal(t.lines().length, 3);
  assert.equal(t.lines()[2], "three");
  assert.deepEqual(t.visible(2), ["three", ""]);
  t.clear();
  assert.deepEqual(t.visible(), [""]);
});

check("terminal: history draft, submit argv quoting", () => {
  const t = AppsModel.createTerminal();
  t.setInput("ls -la");
  assert.deepEqual(t.submit().argv, ["ls", "-la"]);
  t.setInput('echo "hi there" \'x y\' a\\ b');
  const intent = t.submit();
  assert.deepEqual(intent.argv,
    ["echo", "hi there", "x y", "a b"]);
  t.setInput("echo \"hi there\" 'x y' a\\ b");
  t.submit(); // consecutive duplicate not re-recorded
  assert.equal(t.history().length, 2);
  t.setInput("draft");
  assert.equal(t.historyUp(),
    'echo "hi there" \'x y\' a\\ b');
  assert.equal(t.historyUp(), "ls -la");
  assert.equal(t.historyUp(), "ls -la"); // stops at oldest
  assert.equal(t.historyDown(),
    'echo "hi there" \'x y\' a\\ b');
  assert.equal(t.historyDown(), "draft"); // draft restored
  assert.equal(t.submit().command, "draft");
  assert.equal(t.submit(), null); // empty input
  assert.deepEqual(AppsModel.geoColsRows(668, 380),
    { cols: 52, rows: 12 });
});

check("files: list/sort/filter/hidden/selection", () => {
  const f = AppsModel.createFiles({ root: "/home/erin" });
  f.setEntries([
    { name: "zeta.txt", kind: "file", size: 2048, mtime: 30 },
    { name: "Docs", kind: "dir" },
    { name: "alpha.txt", kind: "file", size: 10, mtime: 20 },
    { name: ".hidden", kind: "file", size: 1, mtime: 10 },
  ]);
  assert.deepEqual(f.list().map(e => e.name),
    ["Docs", "alpha.txt", "zeta.txt"]); // dirs first, no hidden
  assert.equal(f.list()[2].sizeText, "2 KiB");
  assert.equal(f.list()[0].icon, "folder");
  f.setSort("size", true);
  assert.deepEqual(f.list().map(e => e.name),
    ["Docs", "zeta.txt", "alpha.txt"]);
  f.setSort("name", false);
  f.setShowHidden(true);
  assert.equal(f.list()[1].name, ".hidden");
  f.setFilter("ALPHA");
  assert.deepEqual(f.list().map(e => e.name), ["alpha.txt"]);
  f.setFilter("");
  assert.equal(f.moveSelection(1).name, ".hidden");
  assert.equal(f.select("zeta.txt").selected, true);
});

check("files: navigate/open/up, root clamp, breadcrumbs", () => {
  const f = AppsModel.createFiles({ root: "/home/erin" });
  f.setEntries([{ name: "Docs", kind: "dir" },
    { name: "a.txt", kind: "file", size: 3 }]);
  assert.deepEqual(f.open("a.txt"),
    { type: "open-file", path: "/home/erin/a.txt",
      name: "a.txt" });
  const nav = f.open("Docs");
  assert.deepEqual(nav, { type: "navigate",
    path: "/home/erin/Docs" });
  assert.deepEqual(f.list(), []); // stale listing cleared
  assert.deepEqual(f.breadcrumbs().map(c => c.name),
    ["/home/erin", "Docs"]);
  f.setEntries([{ name: "b.txt", kind: "file" }]);
  assert.equal(f.up().path, "/home/erin");
  assert.equal(f.up(), null); // at root
  // Cannot escape the granted root.
  assert.equal(f.goTo("/etc/passwd").path, "/home/erin");
  assert.equal(f.goTo("../../etc").path, "/home/erin");
  assert.equal(f.open("missing"), null);
  assert.equal(AppsModel.normalizePath("/a/b/../c"), "/a/c");
  assert.equal(AppsModel.joinPath("/", "x"), "/x");
  assert.equal(AppsModel.formatSize(1536), "1.5 KiB");
});

check("settings: toggles/choice/range/dirty/persist", () => {
  const s = AppsModel.createSettings();
  assert.equal(s.get("appearance"), "dark");
  assert.equal(s.get("dock-autohide"), true);
  assert.deepEqual(s.toggle("dock-autohide"),
    { ok: true, value: false, changed: true });
  assert.equal(s.toggle("appearance").ok, false);
  assert.equal(s.set("appearance", "purple").ok, false);
  assert.equal(s.cycle("appearance").value, "light");
  assert.equal(s.set("terminal-scrollback", 99999).value, 5000);
  assert.equal(s.set("terminal-scrollback", 640).value, 600);
  assert.equal(s.set("nope", true).ok, false);
  assert.deepEqual(s.dirty().sort(),
    ["appearance", "dock-autohide", "terminal-scrollback"]);
  const snap = s.snapshot();
  s.markSaved();
  assert.deepEqual(s.dirty(), []);
  s.toggle("clock-seconds");
  s.reset();
  assert.equal(s.get("clock-seconds"), false);
  // Apply persisted values: invalid reported + skipped.
  const s2 = AppsModel.createSettings();
  const r = s2.apply({ appearance: "light",
    "dock-edit": "yes", bogus: 1 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.applied, ["appearance"]);
  assert.equal(r.errors.length, 2);
  assert.equal(s2.get("appearance"), "light");
  assert.deepEqual(s2.dirty(), []); // loaded = baseline
  assert.equal(snap.appearance, "light");
});

// ---------------- R6 dock auto-hide + Alt-Tab ----------------
check("autohide: edge reveal, hide delay, re-enter cancels", () => {
  const d = DockVisibilityModel.createDockVisibility({
    screenW: 1280, screenH: 800, size: 80,
    hideDelayMs: 600 });
  assert.equal(d.view().visible, true);
  // Pointer away: hide pending, not yet hidden.
  let v = d.pointerMove(640, 400, 1000);
  assert.equal(v.state, "hide-pending");
  assert.equal(v.hideAt, 1600);
  assert.equal(d.tick(1599).visible, true);
  v = d.tick(1600);
  assert.equal(v.visible, false);
  assert.equal(v.offsetPx, -80);
  assert.deepEqual(v.revealRect,
    { x: 0, y: 0, w: 4, h: 800 });
  // Away from edge stays hidden; edge strip reveals.
  assert.equal(d.pointerMove(640, 400, 2000).visible, false);
  v = d.pointerMove(2, 400, 2100);
  assert.equal(v.visible, true);
  assert.equal(v.reason, "edge");
  // Into the dock: held. Leave: deadline; re-enter cancels.
  assert.equal(d.pointerMove(40, 400, 2200).reason,
    "pointer-in-dock");
  d.pointerMove(640, 400, 2300);
  assert.equal(d.view().hideAt, 2900);
  d.pointerMove(40, 400, 2800);
  assert.equal(d.view().hideAt, null);
  assert.equal(d.tick(5000).visible, true);
});

check("autohide: pin, auto-hide off, dock focus hold it", () => {
  const d = DockVisibilityModel.createDockVisibility({
    hideDelayMs: 100 });
  d.pointerMove(640, 400, 0);
  d.tick(100);
  assert.equal(d.view().visible, false);
  assert.equal(d.setPinned(true, 200).state, "pinned");
  assert.equal(d.pointerMove(640, 400, 300).visible, true);
  assert.equal(d.tick(10000).visible, true);
  d.setPinned(false, 400);
  d.setAutoHide(false, 400);
  assert.equal(d.view().state, "always-visible");
  d.setAutoHide(true, 500);
  d.setDockFocused(true, 500);
  assert.equal(d.tick(10000).visible, true);
  d.setDockFocused(false, 600);
  assert.equal(d.tick(699).visible, true);
  assert.equal(d.tick(700).visible, false);
});

check("autohide: overlap mode hides only under focused win", () => {
  const d = DockVisibilityModel.createDockVisibility({
    hideMode: "overlap", size: 80, hideDelayMs: 200 });
  // No focused window: stays even with pointer away.
  d.pointerMove(640, 400, 0);
  assert.equal(d.tick(10000).visible, true);
  assert.equal(d.view().reason, "no-overlap");
  // Focused window clear of the dock: stays.
  d.setFocusedWindow({ x: 200, y: 0, w: 600, h: 600 }, 100);
  assert.equal(d.view().focusedOverlap, false);
  assert.equal(d.tick(10000).visible, true);
  // Maximized-style window under the dock: hides.
  d.setFocusedWindow({ x: 0, y: 0, w: 1280, h: 800 }, 200);
  assert.equal(d.view().focusedOverlap, true);
  assert.equal(d.tick(399).visible, true);
  assert.equal(d.tick(400).visible, false);
  // Edge reveal overlays it; leaving hides again.
  assert.equal(d.pointerMove(1, 400, 500).visible, true);
  d.pointerMove(640, 400, 600);
  assert.equal(d.tick(800).visible, false);
  // Focus moves clear: dock comes back on its own.
  assert.equal(
    d.setFocusedWindow({ x: 200, y: 0, w: 600, h: 600 }, 900)
      .visible, true);
  assert.equal(
    d.setFocusedWindow(null, 1000).visible, true);
});

check("autohide: reveal delay + right edge + validation", () => {
  const d = DockVisibilityModel.createDockVisibility({
    edge: "right", screenW: 1000, screenH: 600,
    size: 64, revealDelayMs: 150, hideDelayMs: 0,
    peekPx: 4 });
  d.pointerMove(500, 300, 0);
  assert.equal(d.tick(0).visible, false);
  assert.equal(d.view().offsetPx, 60); // slides right, peek
  let v = d.pointerMove(999, 300, 100);
  assert.equal(v.state, "reveal-pending");
  assert.equal(d.tick(249).visible, false);
  assert.equal(d.tick(250).visible, true);
  // Leaving the strip cancels a pending reveal.
  d.pointerMove(500, 300, 300);
  d.tick(300);
  d.pointerMove(999, 300, 400);
  d.pointerMove(500, 300, 450);
  assert.equal(d.tick(10000).visible, false);
  // Junk options clamp, never throw.
  const j = DockVisibilityModel.createDockVisibility({
    edge: "diagonal", size: 99999, hideDelayMs: -5 });
  assert.equal(j.view().edge, "left");
  assert.equal(j.view().size, 240);
});

check("switcher: MRU, alt-tab cycle, commit restores", () => {
  const s = WindowSwitcherModel.createWindowSwitcher();
  s.noteFocus("files", { title: "Files" });
  s.noteFocus("terminal", { title: "Terminal" });
  s.noteFocus("pluto", { title: "Pluto" });
  assert.deepEqual(s.mru(), ["pluto", "terminal", "files"]);
  s.noteFocus("files");
  assert.deepEqual(s.mru(), ["files", "pluto", "terminal"]);
  s.setMinimized("terminal", true);
  // First Alt-Tab selects previous; Tab again wraps on.
  let v = s.handleKey("alt-tab");
  assert.equal(v.active, true);
  assert.equal(v.selectedId, "pluto");
  assert.equal(v.originalId, "files");
  v = s.handleKey("alt-tab");
  assert.equal(v.selectedId, "terminal");
  v = s.handleKey("alt-shift-tab");
  assert.equal(v.selectedId, "pluto");
  s.handleKey("alt-tab"); // terminal again
  const intent = s.handleKey("alt-release");
  assert.deepEqual(intent, { type: "focus-window",
    id: "terminal", restore: true });
  assert.deepEqual(s.mru(), ["terminal", "files", "pluto"]);
  assert.equal(s.view().items[0].minimized, false);
  assert.equal(s.active(), false);
});

check("switcher: cancel, reverse begin, close mid-cycle", () => {
  const s = WindowSwitcherModel.createWindowSwitcher();
  s.setWindows([
    { id: "a", title: "A" }, { id: "b", title: "B" },
    { id: "c", title: "C", focused: true },
    { id: "gone", open: false },
  ]);
  assert.deepEqual(s.mru(), ["c", "a", "b"]);
  // Shift first: selects last in MRU.
  assert.equal(s.begin(-1).selectedId, "b");
  assert.deepEqual(s.handleKey("escape"),
    { type: "switch-cancel", id: "c" });
  assert.deepEqual(s.mru(), ["c", "a", "b"]); // untouched
  // Selected window closes mid-cycle: selection clamps.
  s.begin(1); // a
  s.cycle(1); // b
  s.remove("b");
  assert.equal(s.selectedId(), "a");
  assert.deepEqual(s.commit(),
    { type: "focus-window", id: "a", restore: false });
  // Single window + empty + junk keys.
  const one = WindowSwitcherModel.createWindowSwitcher();
  one.noteFocus("only");
  assert.equal(one.begin(1).selectedId, "only");
  assert.equal(one.commit().id, "only");
  const none = WindowSwitcherModel.createWindowSwitcher();
  assert.equal(none.begin(1), null);
  assert.equal(none.handleKey("alt-release"), null);
  assert.equal(none.handleKey("tab"), null);
  assert.equal(none.noteFocus(""), false);
  assert.equal(none.noteFocus(42), false);
});

// ---------------- R7 notifications + clipboard ----------------
check("notify: priority order, visible cap, promote", () => {
  const n = NotificationsModel.createNotifications({
    maxVisible: 2, defaultTtlMs: 5000 });
  n.push({ id: "a", app: "mail", title: "Low one",
    priority: "low" }, 0);
  n.push({ id: "b", title: "Normal" }, 0);
  let r = n.push({ id: "c", title: "High",
    priority: "high" }, 0);
  assert.equal(r.state, "visible");
  // High took a slot; low demoted back to queue.
  assert.deepEqual(n.view().visible.map(i => i.id),
    ["c", "b"]);
  assert.equal(n.view().queued, 1);
  n.dismiss("c", 100);
  assert.deepEqual(n.view().visible.map(i => i.id),
    ["b", "a"]); // promoted
  assert.equal(n.push({ title: "  " }, 0).ok, false);
  assert.equal(n.dismiss("nope", 0), false);
});

check("notify: TTL only while visible, sticky critical", () => {
  const n = NotificationsModel.createNotifications({
    maxVisible: 1, defaultTtlMs: 1000 });
  n.push({ id: "a", title: "A" }, 0);
  n.push({ id: "b", title: "B" }, 0); // queued, no TTL yet
  assert.deepEqual(n.tick(999).expired, []);
  assert.deepEqual(n.tick(1000).expired, ["a"]);
  // B became visible at 1000, expires at 2000, not 1000.
  assert.equal(n.view().visible[0].id, "b");
  assert.equal(n.view().visible[0].expiresAt, 2000);
  n.push({ id: "crit", title: "Fire",
    priority: "critical" }, 1500);
  assert.equal(n.view().visible[0].id, "crit");
  assert.equal(n.view().visible[0].expiresAt, null);
  assert.deepEqual(n.tick(999999).expired, []);
  n.dismiss("crit", 2000);
  // B banked 500ms remaining when demoted at 1500.
  assert.equal(n.view().visible[0].expiresAt, 2500);
});

check("notify: DND holds non-critical, release in order", () => {
  const n = NotificationsModel.createNotifications({
    maxVisible: 2, dnd: true });
  assert.equal(n.push({ id: "a", title: "A",
    priority: "high" }, 0).state, "held");
  n.push({ id: "b", title: "B" }, 0);
  assert.equal(n.push({ id: "c", title: "C",
    priority: "critical" }, 0).state, "visible");
  assert.equal(n.view().held, 2);
  assert.deepEqual(n.tick(999999).expired, []); // held safe
  const v = n.setDnd(false, 1000);
  assert.deepEqual(v.visible.map(i => i.id), ["c", "a"]);
  assert.equal(v.queued, 1);
  n.setDnd(true, 2000); // a/b held again, critical stays
  assert.deepEqual(n.view().visible.map(i => i.id), ["c"]);
  assert.equal(n.clear(null, 3000), 3);
  assert.equal(n.view().total, 0);
});

check("notify: actions, coalesce, queue cap eviction", () => {
  const n = NotificationsModel.createNotifications({
    maxVisible: 1, maxQueue: 2 });
  n.push({ id: "m", app: "mail", title: "Hi",
    dedupeKey: "mail:1",
    actions: [{ id: "open", label: "Open" },
      { id: "open", label: "Dupe" },
      { id: "later", label: "Later", keepOpen: true }] }, 0);
  assert.equal(n.view().visible[0].actions.length, 2);
  const again = n.push({ title: "Hi again",
    dedupeKey: "mail:1" }, 100);
  assert.equal(again.coalesced, true);
  assert.equal(again.count, 2);
  assert.equal(n.view().visible[0].title, "Hi again");
  assert.equal(n.act("m", "nope", 200), null);
  assert.deepEqual(n.act("m", "later", 200),
    { type: "notification-action", id: "m", app: "mail",
      actionId: "later" });
  assert.equal(n.view().total, 1); // keepOpen
  n.act("m", "open", 300);
  assert.equal(n.view().total, 0); // dismissed
  // Cap: 1 visible + 2 queued; low arrival dropped when
  // full of higher priority, critical evicts the low.
  n.push({ id: "v", title: "V", priority: "high" }, 0);
  n.push({ id: "q1", title: "Q1" }, 0);
  n.push({ id: "q2", title: "Q2", priority: "low" }, 0);
  assert.equal(n.push({ id: "q3", title: "Q3",
    priority: "low" }, 0).ok, false);
  const crit = n.push({ id: "crit", title: "C",
    priority: "critical" }, 0);
  assert.equal(crit.ok, true);
  assert.equal(crit.dropped, "q2");
});

check("clipboard: dedupe, pin-first, search, select", () => {
  const c = ClipboardModel.createClipboardHistory();
  const a = c.add("hello world", { nowMs: 1, app: "term" });
  c.add("Rust notes", { nowMs: 2 });
  const again = c.add("hello world", { nowMs: 3 });
  assert.equal(again.deduped, true);
  assert.equal(again.id, a.id);
  assert.equal(again.count, 2);
  assert.deepEqual(c.list().map(i => i.text),
    ["hello world", "Rust notes"]);
  const rust = c.list()[1];
  c.pin(rust.id);
  assert.deepEqual(c.list().map(i => i.text),
    ["Rust notes", "hello world"]); // pinned first
  assert.deepEqual(c.search("HELLO").map(i => i.id), [a.id]);
  assert.deepEqual(c.search("").length, 2);
  assert.deepEqual(c.search("zzz"), []);
  const intent = c.select(a.id, 10);
  assert.deepEqual(intent, { type: "clipboard-paste",
    id: a.id, text: "hello world" });
  assert.equal(c.select("nope"), null);
  // Clear keeps pinned by default.
  assert.equal(c.clear(), 1);
  assert.deepEqual(c.list().map(i => i.text), ["Rust notes"]);
  assert.equal(c.clear({ keepPinned: false }), 1);
  assert.deepEqual(c.list(), []);
});

check("clipboard: caps, sensitive, truncate, restore", () => {
  const c = ClipboardModel.createClipboardHistory({
    maxItems: 2, maxChars: 16 });
  assert.equal(c.add("   ").reason, "empty");
  assert.equal(c.add(42).reason, "not-text");
  assert.equal(c.add("hunter2",
    { sensitive: true }).reason, "sensitive");
  assert.deepEqual(c.list(), []); // never stored
  const big = c.add("x".repeat(100), { nowMs: 1 });
  assert.equal(big.truncated, true);
  assert.equal(c.list()[0].text.length, 16);
  assert.equal(c.list()[0].truncated, true);
  c.add("pinned one", { pinned: true, nowMs: 2 });
  c.add("third", { nowMs: 3 }); // evicts oldest unpinned
  assert.deepEqual(c.list().map(i => i.text),
    ["pinned one", "third"]);
  c.pin(c.list()[1].id);
  assert.equal(c.add("fourth").reason, "all-pinned");
  // Snapshot/restore round-trip + junk rejection.
  const snap = c.snapshot();
  const c2 = ClipboardModel.createClipboardHistory();
  assert.deepEqual(c2.restore(snap),
    { ok: true, loaded: 2 });
  // Both pinned by now: recency order within pinned.
  assert.deepEqual(c2.list().map(i => i.text),
    ["third", "pinned one"]);
  assert.equal(c2.restore(null).ok, false);
  assert.equal(c2.restore({ items: "no" }).ok, false);
});

// ---------------- R8 workspaces + tiling ----------------
check("workspaces: switch/move/follow/visibility", () => {
  const w = WorkspacesModel.createWorkspaces({
    count: 4, workArea: { x: 80, y: 0, w: 1200, h: 800 } });
  w.register("files", { x: 200, y: 100, w: 600, h: 400 });
  w.register("term", { x: 300, y: 150, w: 600, h: 400 },
    { workspace: 1, title: "Terminal" });
  assert.equal(w.activeIndex(), 0);
  assert.deepEqual(w.windowsOn().map(i => i.id), ["files"]);
  assert.equal(w.get("term").visible, false);
  assert.deepEqual(w.switchTo(1),
    { type: "workspace-switch", from: 0, to: 1, name: "2" });
  assert.equal(w.get("term").visible, true);
  assert.equal(w.switchTo(99), null);
  assert.equal(w.switchTo("nope"), null);
  // Move without follow: stays on 2, files leaves view.
  const mv = w.moveWindow("files", 2);
  assert.deepEqual([mv.from, mv.to, mv.followed], [0, 2, false]);
  assert.equal(w.activeIndex(), 1);
  assert.deepEqual(w.windowsOn().map(i => i.id), ["term"]);
  // Move with follow switches along.
  w.moveWindow("term", 2, { follow: true });
  assert.equal(w.activeIndex(), 2);
  assert.deepEqual(w.windowsOn().map(i => i.id).sort(),
    ["files", "term"]);
  assert.equal(w.next().to, 3);
  assert.equal(w.next().to, 0); // wraps
  assert.equal(w.prev().to, 3);
  assert.equal(w.moveWindow("ghost", 0), null);
  assert.equal(w.register("", {}), null);
});

check("workspaces: add/remove caps, windows rehome", () => {
  const w = WorkspacesModel.createWorkspaces({
    names: ["code", "chat"] });
  assert.deepEqual(w.workspaceNames(), ["code", "chat"]);
  w.register("a", {}, { workspace: "chat" });
  w.switchTo("chat");
  assert.equal(w.addWorkspace("chat"), -1); // dupe name
  assert.equal(w.addWorkspace("media"), 2);
  assert.equal(w.renameWorkspace(2, "code"), false);
  assert.equal(w.renameWorkspace(2, "play"), true);
  // Removing active workspace: window rehomes, active
  // falls to nearest survivor.
  assert.equal(w.removeWorkspace("chat"), true);
  assert.deepEqual(w.workspaceNames(), ["code", "play"]);
  assert.equal(w.get("a").workspace, 1);
  assert.equal(w.activeIndex(), 1);
  // Cap at 9, never remove the last.
  const many = WorkspacesModel.createWorkspaces({
    count: 99 });
  assert.equal(many.workspaceNames().length, 9);
  assert.equal(many.addWorkspace("extra"), -1);
  const one = WorkspacesModel.createWorkspaces({ count: 1 });
  assert.equal(one.removeWorkspace(0), false);
  assert.equal(one.next().to, 0);
});

check("tiling: halves/quarters/center exact geometry", () => {
  const w = WorkspacesModel.createWorkspaces({
    gap: 8, workArea: { x: 80, y: 0, w: 1200, h: 800 } });
  // Halves: 8 gap, (1200-24)/2=588 each, right absorbs.
  assert.deepEqual(w.tileRect("left"),
    { x: 88, y: 8, w: 588, h: 784 });
  assert.deepEqual(w.tileRect("right"),
    { x: 684, y: 8, w: 588, h: 784 });
  assert.equal(684 + 588 + 8, 80 + 1200); // fills exactly
  assert.deepEqual(w.tileRect("top-left"),
    { x: 88, y: 8, w: 588, h: 388 });
  assert.deepEqual(w.tileRect("br"),
    { x: 684, y: 404, w: 588, h: 388 });
  assert.deepEqual(w.tileRect("center"),
    { x: 320, y: 120, w: 720, h: 560 });
  assert.deepEqual(w.tileRect("maximize"),
    { x: 88, y: 8, w: 1184, h: 784 });
  assert.equal(w.tileRect("diagonal"), null);
  // Odd work width: right half absorbs the remainder.
  w.setWorkArea({ x: 0, y: 0, w: 1001, h: 801 });
  const l = w.tileRect("left"), r = w.tileRect("right");
  assert.equal(r.x + r.w + 8, 1001);
  assert.ok(r.w === l.w || r.w === l.w + 1);
});

check("tiling: restore geometry kept across re-tile", () => {
  const w = WorkspacesModel.createWorkspaces({
    workArea: { x: 0, y: 0, w: 1280, h: 800 } });
  const home = { x: 200, y: 100, w: 600, h: 400 };
  w.register("files", home);
  let t = w.tile("files", "left");
  assert.deepEqual(t.restoreRect, home);
  t = w.tile("files", "top-right"); // re-tile
  assert.deepEqual(t.restoreRect, home); // original kept
  assert.equal(w.get("files").tiled, "top-right");
  // Host drags do not move a tiled window.
  assert.equal(w.setRect("files",
    { x: 0, y: 0, w: 100, h: 100 }), false);
  const un = w.untile("files");
  assert.deepEqual(un.rect, home);
  assert.equal(w.get("files").tiled, "");
  assert.equal(w.untile("files"), null);
  assert.equal(w.tile("ghost", "left"), null);
  assert.equal(w.tile("files", "sideways"), null);
  // Work-area change recomputes tiled, clamps floating.
  w.tile("files", "right");
  w.register("term", { x: 5000, y: 5000, w: 600, h: 400 });
  assert.ok(w.get("term").rect.x + 600 <= 1280);
  w.setWorkArea({ x: 0, y: 0, w: 800, h: 600 });
  assert.deepEqual(w.get("files").rect, w.tileRect("right"));
});

check("workspaces: shortcut seam", () => {
  const w = WorkspacesModel.createWorkspaces({
    count: 4, workArea: { x: 0, y: 0, w: 1280, h: 800 } });
  w.register("files", { x: 100, y: 100, w: 600, h: 400 });
  assert.equal(w.handleShortcut("super+3", "files").to, 2);
  assert.equal(w.handleShortcut("super+9", "files"), null);
  assert.equal(
    w.handleShortcut("super+shift+1", "files").to, 0);
  assert.equal(w.activeIndex(), 2); // move, no follow
  assert.equal(w.handleShortcut("ctrl+alt+right").to, 3);
  assert.equal(w.handleShortcut("ctrl+alt+left").to, 2);
  assert.equal(
    w.handleShortcut("super+shift+right", "files").to, 1);
  assert.equal(w.handleShortcut("super+left", "files").zone,
    "left");
  assert.equal(w.handleShortcut("super+u", "files").zone,
    "top-left");
  assert.equal(w.handleShortcut("super+k", "files").zone,
    "bottom-right");
  assert.equal(w.handleShortcut("super+up", "files").zone,
    "maximize");
  assert.equal(w.handleShortcut("super+c", "files").zone,
    "center");
  assert.deepEqual(
    w.handleShortcut("super+down", "files").rect,
    { x: 100, y: 100, w: 600, h: 400 });
  assert.equal(w.handleShortcut("super+q", "files"), null);
  assert.equal(w.handleShortcut("alt+tab", "files"), null);
  assert.equal(w.handleShortcut(42, "files"), null);
  const v = w.view();
  assert.equal(v.workspaces.length, 4);
  assert.deepEqual(v.workspaces[1].windows, ["files"]);
});

// ---------------- prelude + dock component ----------------
check("prelude: shell.publishDock queues JSON shell action", () => {
  const queued = [];
  const sandbox = {
    console,
    __tokHost: (op, a, b, c) => {
      queued.push({ op, b, c });
      return 42;
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(
    readFileSync(new URL("../prelude.js", import.meta.url),
      "utf8"), sandbox);
  const ctx = sandbox.__rtCtx("pluto", "shell/pluto.js");
  const icons = [{ id: "bm", title: "BM", desc: "site",
    icon: "star" }];
  assert.equal(ctx.shell.publishDock(icons), 42);
  assert.equal(queued.length, 1);
  assert.equal(queued[0].op, 2002);
  assert.equal(queued[0].b, "pluto\tpublish-dock");
  assert.deepEqual(JSON.parse(queued[0].c),
    { app: "pluto", icons });
  // Invalid / oversize: -2, nothing queued.
  assert.equal(ctx.shell.publishDock("nope"), -2);
  const huge = Array.from({ length: 24 }, (_, i) => ({
    id: "i" + i, title: "x".repeat(200),
    desc: "y".repeat(200),
  }));
  assert.equal(ctx.shell.publishDock(huge), -2);
  assert.equal(queued.length, 1);
  assert.equal(ctx.shell.unpublishDock(), 42);
  assert.equal(queued[1].b, "pluto\tunpublish-dock");
  assert.equal(queued[1].c, "pluto");
});

function loadDock(props) {
  const handlers = {};
  const opened = [];
  let renderFn = null;
  const sandbox = {
    console,
    ui: {
      props,
      esc: s => String(s).replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"').replace(/[\r\n]+/g, " "),
      action: () => {},
      template: fn => { renderFn = fn; },
      on: (id, ev, fn) => { handlers[id + ":" + ev] = fn; },
      update: () => {},
    },
    shell: { open: name => opened.push(name) },
  };
  vm.createContext(sandbox);
  vm.runInContext(
    readFileSync(new URL("./dock.js", import.meta.url),
      "utf8"), sandbox);
  return { handlers, opened, render: () => renderFn() };
}

check("dock component: fallback renders + opens shell apps", () => {
  const d = loadDock({});
  const src = d.render();
  assert.ok(src.includes('tooltip "Files - Browse files"'));
  assert.ok(src.includes("icon=folder"));
  assert.ok(src.includes("fallback dock"));
  d.handlers["dock-1:click"](); // Files
  assert.deepEqual(d.opened, ["files"]);
});

check("dock component: app icons, click intent, edit intents", () => {
  const intents = [], removed = [];
  let added = 0;
  const d = loadDock({
    app: "paint",
    icons: [
      { id: "brush", title: "Brush", desc: "Round",
        icon: "star", active: true },
      { id: "bad", title: "Bad", icon: "nope" },
    ],
    onDockClick: i => intents.push(i),
    onRemove: id => removed.push(id),
    onAdd: () => { added++; },
  });
  const src = d.render();
  assert.ok(src.includes('tooltip "Brush - Round"'));
  assert.ok(src.includes("primary")); // active icon
  assert.ok(src.includes("icon=star")); // unknown icon -> star
  d.handlers["dock-0:click"]();
  // JSON compare: intent object comes from the vm realm.
  assert.deepEqual(JSON.parse(JSON.stringify(intents)),
    [{ type: "dock-click", app: "paint", source: "app",
      id: "brush", dispatchId: "dock:paint:brush" }]);
  // Edit mode: clicks do not dispatch; remove/add are intents.
  d.handlers["dock-edit:click"]();
  assert.ok(d.render().includes("id=dock-add"));
  d.handlers["dock-0:click"]();
  assert.equal(intents.length, 1);
  d.handlers["dock-del-0:click"]();
  assert.deepEqual(removed, ["brush"]);
  d.handlers["dock-add:click"]();
  assert.equal(added, 1);
});

// ---------------- R9 shell controller ----------------
function makeController() {
  const wm = WmModel.createWM({
    workArea: { x: 80, y: 0, w: 1200, h: 760 } });
  const dockVisibility =
    DockVisibilityModel.createDockVisibility({
      hideMode: "overlap", hideDelayMs: 600,
      screenW: 1280, screenH: 800 });
  const switcher = WindowSwitcherModel
    .createWindowSwitcher();
  const workspaces = WorkspacesModel.createWorkspaces({
    workArea: { x: 80, y: 0, w: 1200, h: 760 } });
  const notifications =
    NotificationsModel.createNotifications();
  const c = ShellControllerModel.createShellController({
    wm, dockVisibility, switcher, workspaces,
    notifications });
  return { c, wm, dockVisibility, switcher, workspaces,
    notifications };
}

check("controller: lifecycle syncs wm/spaces/switcher", () => {
  const { c, switcher, workspaces } = makeController();
  let r = c.dispatch({ kind: "open-window", id: "files",
    rect: { x: 200, y: 100, w: 600, h: 400 }, nowMs: 0 });
  assert.equal(r.handled, true);
  assert.equal(r.route, "controller");
  c.openWindow("term", { x: 300, y: 150, w: 600, h: 400 },
    null, 1);
  assert.deepEqual(switcher.mru(), ["term", "files"]);
  assert.equal(workspaces.get("files").workspace, 0);
  assert.equal(c.view().focusedId, "term");
  r = c.dispatch({ kind: "close-window", id: "term",
    nowMs: 2 });
  assert.equal(r.handled, true);
  assert.deepEqual(switcher.mru(), ["files"]);
  assert.equal(workspaces.get("term"), null);
  assert.equal(c.view().focusedId, "files");
  assert.equal(c.closeWindow("nope", 3).handled, false);
});

check("controller: pointer dock wins, wm drag routes", () => {
  const { c, dockVisibility } = makeController();
  c.openWindow("files", { x: 200, y: 100, w: 600, h: 400 },
    null, 0);
  // Inside the visible left dock (80px): dock, not WM.
  let r = c.pointerDown(10, 400, 0);
  assert.equal(r.route, "dock");
  assert.equal(r.intents[0].type, "dock-pointer");
  // Titlebar press + drag moves the window via WM.
  r = c.pointerDown(400, 120, 10);
  assert.equal(r.route, "wm");
  r = c.pointerMove(500, 200, 20);
  assert.equal(r.route, "wm");
  assert.ok(r.intents.some(i => i.type === "move" ||
    i.rect));
  r = c.pointerUp(500, 200, 30);
  assert.equal(r.handled, true);
  // Desktop press is unhandled, plain move feeds dock.
  assert.equal(c.pointerDown(1200, 700, 40).handled,
    false);
  assert.equal(c.pointerMove(1200, 700, 50).route, "dock");
  assert.ok(dockVisibility.view().dockRect.w === 80);
});

check("controller: key precedence switcher>ctrl>spaces", () => {
  const { c, wm } = makeController();
  c.openWindow("a", { x: 200, y: 100, w: 500, h: 300 },
    null, 0);
  c.openWindow("b", { x: 300, y: 150, w: 500, h: 300 },
    null, 1);
  // Alt-Tab cycle + commit focuses through the WM.
  let r = c.handleKey("alt-tab", 10);
  assert.equal(r.route, "switcher");
  r = c.handleKey("alt-release", 20);
  assert.equal(r.intents[0].type, "focus-window");
  assert.equal(wm.focusedId(), "a");
  // Escape only cancels a running cycle.
  assert.equal(c.handleKey("escape", 30).handled, false);
  c.handleKey("alt-tab", 40);
  r = c.handleKey("escape", 50);
  assert.equal(r.route, "switcher");
  assert.equal(wm.focusedId(), "a");
  // Controller bindings, then workspace shortcuts.
  r = c.handleKey("super+d", 60);
  assert.deepEqual(r.intents,
    [{ type: "dock-pin", pinned: true }]);
  r = c.handleKey("super+shift+n", 70);
  assert.deepEqual(r.intents, [{ type: "dnd", dnd: true }]);
  r = c.handleKey("super+left", 80);
  assert.equal(r.route, "workspaces");
  assert.ok(r.intents.some(i => i.type === "apply-rect" &&
    i.id === "a"));
  r = c.handleKey("super+2", 90);
  assert.ok(r.intents.some(i =>
    i.type === "workspace-visibility" &&
    i.visible.length === 0 && i.hidden.length === 2));
  // Plain keys are never eaten.
  assert.equal(c.handleKey("x", 100).handled, false);
  assert.equal(c.dispatch({ kind: "bogus" }).handled,
    false);
  assert.equal(c.dispatch(null).handled, false);
});

check("controller: notify + tick intents, omitted models", () => {
  const { c } = makeController();
  let r = c.dispatch({ kind: "notify",
    notification: { app: "mail", title: "Hi",
      ttlMs: 1000, actions: [{ id: "open" }] },
    nowMs: 0 });
  assert.equal(r.route, "notifications");
  const id = r.intents[0].id;
  r = c.notificationAction(id, "open", 10);
  assert.equal(r.intents[0].type, "notification-action");
  c.notify({ title: "Bye", ttlMs: 500 }, 0);
  r = c.tick(600);
  assert.ok(r.intents.some(i =>
    i.type === "notifications-expired"));
  assert.equal(c.notificationDismiss("nope", 0).handled,
    false);
  // Bare controller: everything unhandled, view nulls.
  const bare = ShellControllerModel
    .createShellController({});
  assert.equal(bare.handleKey("alt-tab", 0).handled,
    false);
  assert.equal(bare.pointerDown(1, 1, 0).handled, false);
  assert.equal(bare.view().wm, null);
  assert.equal(bare.tick(0).handled, true);
});

// ---------------- R10 tray + clock/calendar ----------------
check("tray: items priority, cap, overflow", () => {
  const t = TrayClockModel.createTrayClock(
    { maxVisible: 3 });
  t.setItem({ id: "a", label: "A", priority: 1 });
  t.setItem({ id: "b", label: "B", priority: 5 });
  t.setItem({ id: "c", label: "C", priority: 5 });
  t.setItem({ id: "d", label: "D", priority: -1 });
  let v = t.view();
  assert.deepEqual(v.items.map(i => i.id),
    ["b", "c", "a"]); // priority, insertion tie-break
  assert.equal(v.overflow, 1);
  assert.equal(t.setItem({ id: "" }).ok, false);
  for (let i = 0; i < 8; i++)
    t.setItem({ id: "x" + i, priority: 0 });
  assert.equal(t.setItem({ id: "over" }).reason,
    "tray-full"); // 12 stored cap
  assert.equal(t.removeItem("b"), true);
  assert.equal(t.removeItem("b"), false);
});

check("tray: battery/network/volume validation+states", () => {
  const t = TrayClockModel.createTrayClock();
  assert.equal(t.setBattery({ percent: "x" }).ok, false);
  let b = t.setBattery({ percent: 8, charging: false })
    .battery;
  assert.equal(b.state, "critical");
  assert.equal(b.level, 0);
  b = t.setBattery({ percent: 150, charging: true })
    .battery;
  assert.equal(b.percent, 100);
  assert.equal(b.state, "full");
  t.setBattery({ present: false });
  assert.equal(t.battery().state, "absent");
  assert.ok(!t.view().items.some(i => i.id === "battery"));
  assert.equal(t.setNetwork({ state: "weird" }).ok, false);
  let n = t.setNetwork({ state: "online", ssid: "Home",
    signal: 80 }).network;
  assert.equal(n.level, 4);
  n = t.setNetwork({ state: "offline", ssid: "Home" })
    .network;
  assert.equal(n.ssid, "");
  assert.equal(n.level, 0);
  let vol = t.setVolume({ percent: 20 }).volume;
  assert.equal(vol.state, "low");
  vol = t.stepVolume(60).volume;
  assert.equal(vol.percent, 80);
  assert.equal(vol.state, "high");
  t.setVolume({ muted: true });
  assert.equal(t.volume().state, "muted");
  vol = t.stepVolume(5).volume; // raise unmutes
  assert.equal(vol.muted, false);
  assert.equal(vol.percent, 85);
  assert.equal(t.setVolume({ percent: NaN }).ok, false);
});

check("tray: clock/date pure from epoch+offset", () => {
  const t = TrayClockModel.createTrayClock();
  // 2026-12-22T21:59:05Z
  const epoch = Date.UTC(2026, 11, 22, 21, 59, 5);
  assert.equal(t.formatClock(epoch, 0), "21:59");
  assert.equal(t.formatClock(epoch, -420), "14:59");
  assert.equal(t.dateLabel(epoch, 0), "Tue 2026-12-22");
  t.setClockPrefs({ hour12: true, seconds: true });
  assert.equal(t.formatClock(epoch, 0), "9:59:05 PM");
  assert.equal(t.formatClock(Date.UTC(2026, 0, 1, 0, 5),
    0), "12:05:00 AM");
  const snap = t.snapshot();
  const t2 = TrayClockModel.createTrayClock();
  t2.restore(snap);
  assert.equal(t2.formatClock(epoch, 0), "9:59:05 PM");
});

check("tray: calendar grid, week start, popover", () => {
  const t = TrayClockModel.createTrayClock();
  // Feb 2024 is a leap month; Feb 1 2024 = Thursday.
  let g = t.monthGrid(2024, 2, { weekStart: 0,
    today: { year: 2024, month: 2, day: 29 } });
  assert.equal(g.rows.length, 6);
  assert.equal(g.rows[0].length, 7);
  assert.deepEqual(g.weekdayNames.slice(0, 2),
    ["Sun", "Mon"]);
  const flat = g.rows.flat();
  assert.equal(flat.filter(c => c.inMonth).length, 29);
  assert.equal(flat.find(c => c.isToday).day, 29);
  assert.equal(flat[0].month, 1); // leading Jan cells
  g = t.monthGrid(2024, 2, { weekStart: 1 });
  assert.equal(g.weekdayNames[0], "Mon");
  assert.equal(g.rows.flat()
    .filter(c => c.inMonth).length, 29);
  assert.equal(t.monthGrid(2024, 13), null);
  // Popover: one at a time, unknown refused, esc closes.
  const epoch = Date.UTC(2026, 11, 22, 12, 0);
  assert.equal(t.openPopover("nope").ok, false);
  assert.equal(t.openPopover("calendar", epoch, 0).ok,
    true);
  assert.equal(t.view(epoch, 0).calendar.month, 12);
  t.setBattery({ percent: 50 });
  t.openPopover("battery");
  assert.equal(t.view().popover, "battery");
  assert.equal(t.handleKey("escape").popover, null);
  assert.equal(t.handleKey("escape"), null);
  t.togglePopover("calendar", epoch, 0);
  assert.equal(t.stepMonth(1).month, 1); // Dec -> Jan
  assert.equal(t.calendarView().year, 2027);
  assert.equal(t.selectDay(2027, 2, 29).ok, false);
  assert.equal(t.selectDay(2027, 1, 15).intent.type,
    "calendar-select");
  assert.equal(t.outsideClick().popover, null);
});

// ---------------- R11 session/power ----------------
check("session: lock, verifier seam, backoff", () => {
  // No verifier: intent out, host answers back.
  const s = SessionPowerModel.createSessionPower();
  assert.equal(s.requestUnlock("x", 0).reason,
    "not-locked");
  assert.equal(s.lock(0).intent.type, "lock-session");
  assert.equal(s.lock(0).reason, "already-locked");
  let r = s.requestUnlock("secret", 10);
  assert.equal(r.reason, "no-verifier");
  assert.equal(r.intent.type, "verify-credential");
  s.unlockFailed(20);
  s.unlockFailed(30);
  r = s.unlockFailed(40); // 3rd fail: 1s backoff
  assert.equal(r.backoffMs, 1000);
  assert.equal(r.retryAt, 1040);
  assert.equal(s.requestUnlock("x", 500).reason,
    "backoff");
  r = s.unlockFailed(2000); // 4th: 2s
  assert.equal(r.backoffMs, 2000);
  r = s.unlockVerified(5000);
  assert.equal(r.ok, true);
  assert.equal(s.view(5000).failures, 0);
  // With a verifier: checked here, never stored.
  const s2 = SessionPowerModel.createSessionPower({
    verify: c => c === "open-sesame" });
  s2.lock(0);
  assert.equal(s2.requestUnlock("nope", 0).reason,
    "bad-credential");
  assert.equal(s2.requestUnlock("open-sesame", 0).ok,
    true);
  assert.ok(!JSON.stringify(s2.snapshot())
    .includes("sesame"));
});

check("session: idle warn/lock/suspend, activity reset", () => {
  const s = SessionPowerModel.createSessionPower({
    idleTimeoutMs: 60000, warnBeforeMs: 10000 });
  s.noteActivity(0);
  assert.equal(s.view(40000).idleState, "active");
  assert.equal(s.view(55000).idleState, "warning");
  let r = s.tick(60000);
  assert.ok(r.intents.some(i =>
    i.type === "lock-session" && i.why === "idle"));
  assert.equal(s.locked(), true);
  assert.deepEqual(s.tick(120000).intents, []); // no refire
  s.unlockVerified(130000);
  s.noteActivity(140000);
  assert.deepEqual(s.tick(190000).intents, []);
  // Suspend flavour + idle off.
  const s2 = SessionPowerModel.createSessionPower({
    idleTimeoutMs: 30000, idleAction: "suspend" });
  s2.noteActivity(0);
  r = s2.tick(30000);
  assert.deepEqual(r.intents,
    [{ type: "power", action: "sleep", why: "idle" }]);
  assert.equal(s2.locked(), false);
  const s3 = SessionPowerModel.createSessionPower({
    idleTimeoutMs: 0 });
  s3.noteActivity(0);
  assert.deepEqual(s3.tick(99999999).intents, []);
  assert.equal(s3.view(0).idleState, "off");
});

check("session: power confirm flow + expiry", () => {
  const s = SessionPowerModel.createSessionPower({
    confirmTimeoutMs: 10000 });
  assert.equal(s.requestPower("explode", 0).ok, false);
  // Sleep is immediate, even locked.
  s.lock(0);
  assert.deepEqual(s.requestPower("sleep", 0).intent,
    { type: "power", action: "sleep" });
  s.unlockVerified(0);
  let r = s.requestPower("shutdown", 1000);
  assert.equal(r.needsConfirm, true);
  assert.equal(r.intent.type, "confirm-power");
  assert.equal(s.view(1000).pendingPower.action,
    "shutdown");
  assert.equal(s.cancelPower().cancelled, "shutdown");
  assert.equal(s.confirmPower(2000).reason, "no-pending");
  s.requestPower("restart", 3000);
  r = s.confirmPower(20000); // past 13s expiry
  assert.equal(r.reason, "confirm-expired");
  s.requestPower("logout", 30000);
  r = s.tick(45000); // tick expires the confirm
  assert.ok(r.intents.some(i =>
    i.type === "power-confirm-expired"));
  s.requestPower("shutdown", 50000);
  assert.deepEqual(s.confirmPower(51000).intent,
    { type: "power", action: "shutdown" });
  // Locking cancels a pending confirm; snapshot=prefs.
  s.requestPower("shutdown", 60000);
  s.lock(61000);
  assert.equal(s.view(61000).pendingPower, null);
  assert.deepEqual(Object.keys(s.snapshot()).sort(),
    ["confirmTimeoutMs", "idleAction", "idleTimeoutMs",
     "warnBeforeMs"]);
});

// ---------------- R12 screenshot + a11y ----------------
check("screenshot: region drag clamp/normalise/too-small", () => {
  const shot = ScreenshotModel.createScreenshot({
    screenW: 1280, screenH: 800 });
  shot.begin(500, 400);
  shot.drag(100, 100); // reverse drag normalises
  let r = shot.end();
  assert.equal(r.ok, true);
  assert.deepEqual(r.rect,
    { x: 100, y: 100, w: 400, h: 300 });
  assert.equal(r.intent.type, "capture");
  assert.equal(r.intent.mode, "region");
  assert.equal(shot.view().label, "400x300");
  // Clamp at screen edges.
  shot.begin(1200, 700);
  shot.drag(9999, 9999);
  assert.deepEqual(shot.end().rect,
    { x: 1200, y: 700, w: 80, h: 100 });
  // Stray click: too small, still selecting.
  shot.begin(10, 10);
  shot.drag(12, 12);
  r = shot.end();
  assert.equal(r.ok, false);
  assert.equal(r.reason, "too-small");
  assert.equal(shot.view().state, "selecting");
  shot.drag(110, 60);
  assert.equal(shot.end().ok, true);
  // Escape cancels with no intent.
  shot.begin(0, 0);
  assert.equal(shot.handleKey("escape").cancelled, true);
  assert.equal(shot.view().state, "idle");
  assert.equal(shot.capture().ok, false);
});

check("screenshot: aspect lock, window/full, move/resize", () => {
  const shot = ScreenshotModel.createScreenshot({
    screenW: 1280, screenH: 800, delayMs: 99999 });
  assert.equal(shot.view().delayMs, 10000); // clamped
  assert.equal(shot.setAspect("banana").ok, false);
  assert.equal(shot.setAspect("16:9").ok, true);
  shot.begin(0, 0);
  shot.drag(1600, 900); // clamps + keeps 16:9
  let r = shot.end();
  assert.equal(r.rect.w, 1280);
  assert.equal(r.rect.h, 720);
  assert.equal(r.intent.delayMs, 10000);
  shot.setAspect(null);
  r = shot.captureWindow({ x: 1200, y: 700, w: 400,
    h: 400 });
  assert.deepEqual(r.rect,
    { x: 880, y: 400, w: 400, h: 400 });
  assert.equal(r.intent.mode, "window");
  assert.equal(shot.captureWindow(null).ok, false);
  shot.moveBy(-9999, -9999);
  assert.deepEqual(shot.view().rect,
    { x: 0, y: 0, w: 400, h: 400 });
  shot.resizeTo(200, 100);
  assert.deepEqual(shot.capture().rect,
    { x: 0, y: 0, w: 200, h: 100 });
  r = shot.captureFullscreen();
  assert.deepEqual(r.rect,
    { x: 0, y: 0, w: 1280, h: 800 });
  assert.equal(r.intent.mode, "fullscreen");
});

check("a11y: validation, presets, persist seam", () => {
  const a = A11yModel.createA11ySettings();
  assert.equal(a.preset(), "default");
  let r = a.set("scale", 1.234);
  assert.equal(r.ok, true);
  assert.equal(a.get("scale"), 1.25); // 0.05 snap
  a.set("scale", 99);
  assert.equal(a.get("scale"), 2); // clamped
  r = a.setMany({ contrast: "loud", bogus: 1,
    reducedMotion: "yes" });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 3);
  assert.equal(a.get("contrast"), "normal"); // unapplied
  r = a.applyPreset("low-vision");
  assert.equal(r.ok, true);
  assert.equal(a.preset(), "low-vision");
  let v = a.view();
  assert.equal(v.focusRing.paintedWidthPx, 5); // 3*1.5
  assert.equal(v.focusRing.colorToken,
    "focusRingHighContrast");
  a.set("reducedMotion", true);
  assert.equal(a.preset(), "custom");
  assert.equal(a.view().animationScale, 0);
  assert.equal(a.applyPreset("nope").ok, false);
  // Persist seam round-trip + corrupt blob degrades.
  const json = a.serialize();
  const b = A11yModel.createA11ySettings();
  assert.equal(b.restoreJson(json).ok, true);
  assert.deepEqual(b.snapshot(), a.snapshot());
  assert.equal(b.restoreJson("{nope").ok, false);
  r = b.restore({ scale: "big", contrast: "high" });
  assert.equal(r.ok, false);
  assert.equal(b.get("scale"), 1); // default, not stale
  assert.equal(b.get("contrast"), "high");
  // Focus ring validation.
  assert.equal(a.set("focusRing",
    { width: 99, style: "wavy" }).ok, false);
  a.set("focusRing", { width: 99, style: "double" });
  assert.equal(a.get("focusRing").width, 4);
});


// ---------------- R13 launcher grid ----------------
check("launcher-grid: frecency decays, recent vs frequent", () => {
  const DAY = 24 * 3600 * 1000;
  const g = LauncherGridModel.createLauncherGrid({
    halfLifeMs: 7 * DAY,
    apps: [
      { name: "files", title: "Files", icon: "folder" },
      { name: "terminal", title: "Terminal", icon: "term" },
      { name: "pluto", title: "Pluto", icon: "star" },
      { name: "paint", title: "Paint", icon: "image" },
    ] });
  assert.equal(g.recordLaunch("nope", 0).ok, false);
  // Terminal: 4 launches 14 days ago (2 half-lives).
  for (let i = 0; i < 4; i++) g.recordLaunch("terminal", 0);
  // Files: 1 launch now. Pluto: 2 launches now.
  const now = 14 * DAY;
  assert.equal(g.recordLaunch("files", now).intent.type,
    "launch");
  g.recordLaunch("pluto", now + 1000);
  g.recordLaunch("pluto", now + 1000);
  assert.equal(g.score("terminal", now), 1); // 4 * 0.25
  assert.equal(g.score("pluto", now), 2);
  assert.deepEqual(g.frequent(3, now).map(a => a.name),
    ["pluto", "files", "terminal"]); // tie: recent first
  assert.deepEqual(g.recent(2, now).map(a => a.name),
    ["pluto", "files"]);
  // Pin beats frecency in suggested; never-launched last.
  g.pin("paint");
  assert.deepEqual(g.suggested(4, now).map(a => a.name),
    ["paint", "pluto", "files", "terminal"]);
  g.unpin("paint");
  assert.equal(g.suggested(1, now)[0].name, "pluto");
});

check("launcher-grid: folders, grid order, paging", () => {
  const g = LauncherGridModel.createLauncherGrid({
    apps: ["files", "terminal", "pluto", "paint", "music"]
      .map(n => ({ name: n, title: n })) });
  let r = g.createFolder("tools", "Tools",
    ["terminal", "nope"]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.skipped, ["nope"]);
  assert.equal(g.createFolder("tools", "Again").ok, false);
  g.moveToFolder("paint", "tools");
  // Top level: files, pluto, music, folder (appended).
  let v = g.view(0, 2, 2);
  assert.equal(v.pageCount, 1);
  assert.deepEqual(v.pages[0].map(i => i.kind + ":" +
    (i.name || i.id)),
    ["app:files", "app:pluto", "app:music",
     "folder:tools"]);
  assert.equal(v.pages[0][3].count, 2);
  assert.deepEqual(v.pages[0][3].preview.map(p => p.name),
    ["terminal", "paint"]);
  g.moveItem("folder", "tools", 0);
  g.moveInFolder("tools", "paint", 0);
  assert.deepEqual(g.openFolder("tools").folder.apps
    .map(a => a.name), ["paint", "terminal"]);
  // One folder at a time per app; unfile returns to grid.
  g.createFolder("web", "Web", []);
  g.moveToFolder("pluto", "web");
  g.moveToFolder("pluto", "tools");
  assert.deepEqual(g.folders().find(f => f.id === "web")
    .apps, []);
  assert.equal(g.moveToFolder("pluto", null).ok, true);
  assert.equal(g.renameFolder("tools", "  ").ok, false);
  assert.equal(g.renameFolder("tools", "Utilities").ok,
    true);
  r = g.deleteFolder("tools");
  assert.deepEqual(r.freed.sort(), ["paint", "terminal"]);
  assert.equal(g.view(0, 6, 4).openFolder, null);
  // Search surfaces folder members by folder title.
  g.createFolder("fun", "Fun stuff", ["music"]);
  assert.deepEqual(g.search("fun", 0).map(a => a.name),
    ["music"]);
  assert.equal(g.search("zzz", 0).length, 0);
});

check("launcher-grid: snapshot/restore validates", () => {
  const apps = [{ name: "a", title: "A" },
    { name: "b", title: "B" }, { name: "c", title: "C" }];
  const g = LauncherGridModel.createLauncherGrid({ apps });
  g.recordLaunch("b", 100);
  g.pin("c");
  g.createFolder("f", "F", ["a"]);
  g.moveItem("folder", "f", 0);
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  const h = LauncherGridModel.createLauncherGrid({ apps });
  assert.equal(h.restore(snap).ok, true);
  assert.deepEqual(h.suggested(3, 100).map(x => x.name),
    ["c", "b", "a"]);
  assert.deepEqual(h.view(100, 6, 4).pages[0]
    .map(i => i.kind + ":" + (i.name || i.id)),
    ["folder:f", "app:b", "app:c"]);
  const bad = h.restore({ events: [{ name: "ghost",
    atMs: 1 }], pins: ["ghost"],
    folders: [{ id: "x", title: "X", apps: ["ghost"] }],
    order: [{ kind: "app", id: "ghost" }] });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 3);
  // Nothing vanished from the grid despite the bad blob.
  const names = h.view(0, 6, 4).pages[0]
    .map(i => i.name || i.id);
  assert.ok(names.includes("b") && names.includes("c"));
});

// ---------------- R14 files ops ----------------
check("files-ops: queue, conflicts, rename/skip/replace", () => {
  const f = FilesOpsModel.createFileOps({
    root: "/home/erin", trashDir: "/home/erin/.trash" });
  assert.equal(f.enqueue({ op: "copy",
    sources: ["relative.txt"], destDir: "/home/erin" })
    .reason, "bad-source");
  assert.equal(f.enqueue({ op: "copy",
    sources: ["/etc/passwd"], destDir: "/home/erin" })
    .reason, "outside-root");
  assert.equal(f.enqueue({ op: "move",
    sources: ["/home/erin/a"], destDir: "/home/erin/a/b" })
    .reason, "dest-inside-source");
  // Conflict parks the op until resolved.
  let r = f.enqueue({ op: "copy",
    sources: ["/home/erin/notes.txt",
      "/home/erin/notes.txt", "/home/erin/photo.png"],
    destDir: "/home/erin/docs",
    existing: ["/home/erin/docs/notes.txt"] });
  assert.equal(r.status, "conflict");
  assert.deepEqual(r.conflicts, ["/home/erin/docs/notes.txt"]);
  assert.equal(f.startNext().reason, "empty");
  r = f.resolveConflict(r.id, "rename");
  assert.equal(r.ok, true);
  assert.equal(r.items[0].dst,
    "/home/erin/docs/notes (copy).txt");
  const started = f.startNext();
  assert.equal(started.intent.type, "file-op");
  assert.equal(started.intent.items.length, 2);
  assert.equal(f.startNext().reason, "busy");
  assert.equal(f.progress(started.intent.id, 50, 200)
    .progress, 0.25);
  assert.equal(f.complete(started.intent.id).canUndo, true);
  // Skip + replace policies report, never silently drop.
  r = f.enqueue({ op: "copy",
    sources: ["/home/erin/x.txt"],
    destDir: "/home/erin/docs", policy: "skip",
    existing: ["/home/erin/docs/x.txt"] });
  assert.deepEqual(r.skipped, ["/home/erin/docs/x.txt"]);
  const s2 = f.startNext();
  assert.equal(s2.intent.items.length, 0);
  f.complete(s2.intent.id);
  r = f.enqueue({ op: "copy",
    sources: ["/home/erin/y.txt"],
    destDir: "/home/erin/docs", policy: "replace",
    existing: ["/home/erin/docs/y.txt"] });
  assert.equal(f.startNext().intent.items[0].replace, true);
  f.fail(r.id, "disk full");
  assert.equal(f.view().history.at(-1).status, "failed");
});

check("files-ops: trash/move undo + redo, partial undo", () => {
  const f = FilesOpsModel.createFileOps({
    trashDir: "/trash" });
  assert.equal(f.undo().ok, false);
  let r = f.enqueue({ op: "trash",
    sources: ["/home/a.txt", "/home/b.txt"] });
  let s = f.startNext();
  assert.deepEqual(s.intent.items.map(i => i.dst),
    ["/trash/a.txt", "/trash/b.txt"]);
  // Partial: b failed, undo restores only a.
  f.complete(r.id, { "/home/b.txt": "failed" });
  assert.equal(f.view().history.at(-1).reason, "partial");
  r = f.undo(1000);
  assert.equal(r.ok, true);
  assert.deepEqual(r.items.map(i => i.src + ">" + i.dst),
    ["/trash/a.txt>/home/a.txt"]);
  s = f.startNext();
  f.complete(s.intent.id);
  assert.equal(f.view().canRedo, true);
  r = f.redo(2000);
  assert.deepEqual(r.items.map(i => i.dst), ["/trash/a.txt"]);
  f.cancel(r.id); // queued cancel drops it
  assert.equal(f.view().queue.length, 0);
  // Copy undo trashes the copies; rename undo renames back.
  r = f.enqueue({ op: "rename",
    sources: ["/home/old.txt"], newName: "new.txt" });
  s = f.startNext();
  assert.equal(s.intent.items[0].dst, "/home/new.txt");
  f.complete(r.id);
  r = f.undo(3000);
  assert.deepEqual(r.items.map(i => i.src + ">" + i.dst),
    ["/home/new.txt>/home/old.txt"]);
  // Pause blocks startNext; running cancel is an intent.
  f.pause();
  assert.equal(f.startNext().reason, "paused");
  f.resume();
  s = f.startNext();
  assert.equal(f.cancel(s.intent.id).intent.type,
    "file-op-cancel");
  f.fail(s.intent.id, "cancelled by user");
});

check("files-ops: snapshot/restore queued + undo stack", () => {
  const f = FilesOpsModel.createFileOps({ trashDir: "/t" });
  let r = f.enqueue({ op: "move", sources: ["/a/x"],
    destDir: "/b" });
  f.complete(f.startNext().intent.id);
  f.enqueue({ op: "copy", sources: ["/a/y"],
    destDir: "/b" });
  const snap = JSON.parse(JSON.stringify(f.snapshot()));
  const g = FilesOpsModel.createFileOps({ trashDir: "/t" });
  assert.equal(g.restore(snap).ok, true);
  assert.equal(g.view().queue.length, 1);
  assert.equal(g.view().queue[0].status, "queued");
  assert.equal(g.view().canUndo, true);
  assert.equal(g.restore({ queue: [{ op: "explode",
    items: [] }] }).ok, false);
  assert.equal(FilesOpsModel.copyName("a.txt", 2),
    "a (copy 2).txt");
  assert.equal(FilesOpsModel.copyName(".hidden", 1),
    ".hidden (copy)");
});

// ---------------- R15 terminal tabs ----------------
check("terminal-tabs: tabs, splits, layout, focus dir", () => {
  const t = TerminalTabsModel.createTerminalTabs();
  const a = t.openTab("main", "/home");
  assert.equal(a.intent.type, "terminal-spawn");
  const paneA = a.intent.paneId;
  const sp = t.split(paneA, "row", 0.5);
  assert.equal(sp.ok, true);
  const paneB = sp.paneId;
  const sp2 = t.split(paneB, "col", 0.25);
  const paneC = sp2.paneId;
  let lay = t.layout(null, 1000, 600);
  assert.equal(lay.panes.length, 3);
  assert.equal(lay.dividers.length, 2);
  const rect = id => lay.panes.find(p => p.paneId === id);
  assert.equal(rect(paneA).w, 498); // (1000-4)/2
  assert.equal(rect(paneB).x, 502);
  assert.equal(rect(paneB).h, 149); // (600-4)*0.25
  assert.equal(rect(paneC).y, 153);
  assert.equal(rect(paneC).focused, true);
  assert.equal(t.focusDirection("left").paneId, paneA);
  // Right lands on C (centre-aligned), up reaches B.
  assert.equal(t.focusDirection("right").paneId, paneC);
  assert.equal(t.focusDirection("up").paneId, paneB);
  assert.equal(t.focusDirection("down").paneId, paneC);
  assert.equal(t.focusDirection("down").ok, false);
  assert.equal(t.resizeSplit(sp.splitId, 0.99).ratio, 0.9);
  t.resizeSplit(sp.splitId, 0.5);
  // Close pane collapses; sibling expands to full height.
  assert.equal(t.closePane(paneC).focusPaneId, paneB);
  lay = t.layout(null, 1000, 600);
  assert.equal(rect(paneB).h, 600);
  const b = t.openTab("logs", "/var");
  assert.equal(t.view().activeId, b.tab.id);
  assert.equal(t.nextTab(1).id, a.tab.id); // wraps
  assert.equal(t.nextTab(-1).id, b.tab.id);
  t.moveTab(b.tab.id, 0);
  assert.deepEqual(t.view().tabs.map(x => x.id),
    [b.tab.id, a.tab.id]);
  assert.equal(t.closeTab(b.tab.id).activeId, a.tab.id);
});

check("terminal-tabs: search walk, activity, exit", () => {
  const t = TerminalTabsModel.createTerminalTabs();
  const a = t.openTab("main");
  const paneA = a.intent.paneId;
  const paneB = t.split(paneA, "row").paneId;
  t.feedLines(paneA,
    ["error: disk full", "ok", "Error again error"]);
  t.feedLines(paneB, "errorless\nan error here");
  let r = t.search("error");
  assert.equal(r.matches.length, 5);
  assert.equal(r.current.line, 0);
  assert.equal(t.view().tabs[0].focusPaneId, paneA);
  r = t.stepMatch(1);
  assert.equal(r.current.col, 0);
  r = t.stepMatch(1);
  assert.equal(r.current.col, 12); // 2nd on line 2
  assert.equal(t.stepMatch(-1).index, 1);
  // Whole-word drops "errorless"; case-sensitive drops cap.
  assert.equal(t.search("error", { wholeWord: true })
    .matches.length, 4);
  assert.equal(t.search("error", { caseSensitive: true })
    .matches.length, 4);
  assert.equal(t.search("zzz").matches.length, 0);
  assert.equal(t.stepMatch(1).ok, false);
  // Activity/bell only stick on unfocused panes.
  t.focusPane(paneA);
  t.noteActivity(paneB, true);
  let panes = t.view().tabs[0].panes;
  assert.equal(panes.find(p => p.paneId === paneB).bell,
    true);
  t.focusPane(paneB);
  panes = t.view().tabs[0].panes;
  assert.equal(panes.find(p => p.paneId === paneB).bell,
    false);
  t.noteExit(paneB, 130);
  assert.equal(t.view().tabs[0].panes
    .find(p => p.paneId === paneB).exited, 130);
  // Scrollback cap.
  const many = [];
  for (let i = 0; i < 600; i++) many.push("l" + i);
  assert.equal(t.feedLines(paneA, many).lineCount, 500);
});

check("terminal-tabs: snapshot/restore structure only", () => {
  const t = TerminalTabsModel.createTerminalTabs();
  const a = t.openTab("main", "/home");
  t.split(a.intent.paneId, "col", 0.3, "logs", "/var");
  t.openTab("other");
  t.selectTab(a.tab.id);
  const snap = JSON.parse(JSON.stringify(t.snapshot()));
  const u = TerminalTabsModel.createTerminalTabs();
  assert.equal(u.restore(snap).ok, true);
  assert.equal(u.view().tabs.length, 2);
  assert.equal(u.view().tabs[0].paneCount, 2);
  assert.equal(u.view().tabs[0].panes[0].lineCount, 0);
  assert.equal(u.view().activeId, u.view().tabs[0].id);
  const lay = u.layout(null, 800, 604);
  assert.equal(lay.panes[0].h, 180); // (604-4)*0.3
  assert.equal(u.restore({ tabs: "no" }).ok, false);
  assert.equal(u.restore({ tabs: [{ title: "x",
    root: { kind: "bogus" } }] }).ok, false);
  // Closing last pane closes tab; last tab leaves none.
  const v = TerminalTabsModel.createTerminalTabs();
  const only = v.openTab("only");
  assert.equal(v.closePane(only.intent.paneId).closedTab,
    only.tab.id);
  assert.equal(v.view().activeId, null);
});

// ---------------- R16 settings + permissions ----------------
check("settings-perms: settings search + validation", () => {
  const m = SettingsPermissionsModel
    .createSettingsPermissions();
  assert.ok(m.categories().includes("Dock"));
  assert.deepEqual(m.searchSettings("dock hide")
    .map(s => s.id), ["dock-autohide"]);
  assert.equal(m.searchSettings("theme")[0].id,
    "appearance");
  assert.equal(m.searchSettings("", "Dock").length, 2);
  assert.equal(m.searchSettings("zzz").length, 0);
  assert.equal(m.set("appearance", "sepia").ok, false);
  assert.equal(m.cycle("appearance").value, "light");
  assert.equal(m.set("terminal-scrollback", 99999).value,
    5000);
  assert.equal(m.set("terminal-scrollback", 1234).value,
    1200); // step snap
  assert.equal(m.toggle("appearance").ok, false);
  assert.deepEqual(m.dirty().sort(),
    ["appearance", "terminal-scrollback"]);
  m.markSaved();
  assert.deepEqual(m.dirty(), []);
});

check("settings-perms: ledger, not-requested deny, prompts", () => {
  const m = SettingsPermissionsModel
    .createSettingsPermissions();
  let r = m.registerApp("pluto", "Pluto",
    ["network", "clipboard", "teleport"], 0);
  assert.equal(r.ok, true);
  assert.deepEqual(r.unknown, ["teleport"]);
  // Undeclared permission can never be allowed.
  assert.deepEqual(m.check("pluto", "camera"),
    { decision: "deny", reason: "not-requested" });
  assert.equal(m.setPermission("pluto", "camera",
    "allow").reason, "not-requested");
  assert.equal(m.check("ghost", "network").reason,
    "unknown-app");
  // Ask queues one prompt; repeat joins as a waiter.
  r = m.request("pluto", "network", 100);
  assert.equal(r.decision, "ask");
  assert.equal(r.intent.type, "permission-prompt");
  const pid = r.prompt.id;
  r = m.request("pluto", "network", 200);
  assert.equal(r.prompt.id, pid);
  assert.equal(r.prompt.waiters, 2);
  // Allow-once answers waiters, ledger stays ask.
  r = m.resolvePrompt(pid, "allow-once", 300);
  assert.equal(r.result.decision, "allow");
  assert.equal(r.result.persisted, false);
  assert.equal(r.result.waiters, 2);
  assert.equal(m.check("pluto", "network").decision, "ask");
  // Allow-always persists; then request answers at once.
  const pid2 = m.request("pluto", "network", 400).prompt.id;
  m.resolvePrompt(pid2, "allow-always", 500);
  assert.equal(m.request("pluto", "network", 600).decision,
    "allow");
  assert.equal(m.resolvePrompt(pid2, "allow-once").ok,
    false);
  // Screenshot defaults deny even when requested.
  m.registerApp("shot", "Shot", ["screenshot"], 0);
  assert.equal(m.check("shot", "screenshot").decision,
    "deny");
  assert.ok(m.audit().some(e => e.kind === "resolve"));
});

check("settings-perms: revoke/reset/snapshot, no prompt revive", () => {
  const m = SettingsPermissionsModel
    .createSettingsPermissions();
  m.registerApp("paint", "Paint",
    ["files.write", "camera"], 0);
  m.setPermission("paint", "files.write", "allow", 1);
  m.set("clock-seconds", true);
  m.request("paint", "camera", 2); // pending prompt
  assert.equal(m.pendingPrompts().length, 1);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = SettingsPermissionsModel
    .createSettingsPermissions();
  assert.equal(n.restore(snap, 10).ok, true);
  assert.equal(n.get("clock-seconds"), true);
  assert.equal(n.check("paint", "files.write").decision,
    "allow");
  assert.equal(n.pendingPrompts().length, 0);
  assert.deepEqual(n.dirty(), []);
  // Revoke-all denies everything; reset restores defaults.
  n.revokeAll("paint", 20);
  assert.deepEqual(n.app("paint").counts,
    { allow: 0, ask: 0, deny: 2 });
  n.resetApp("paint", 30);
  assert.deepEqual(n.app("paint").counts,
    { allow: 0, ask: 2, deny: 0 });
  // Re-register keeps ledger for still-requested perms.
  n.setPermission("paint", "camera", "deny", 40);
  n.registerApp("paint", "Paint", ["camera"], 50);
  assert.equal(n.check("paint", "camera").decision, "deny");
  assert.equal(n.check("paint", "files.write").reason,
    "not-requested");
  assert.equal(n.searchPermissions("cam")[0].id, "camera");
});


// ---------------- R17 media player ----------------
check("media: queue, play order, repeat/shuffle", () => {
  const p = MediaPlayerModel.createMediaPlayer();
  assert.equal(p.enqueue({ id: "a", title: "A",
    durationMs: 10000 }).ok, true);
  p.enqueue({ id: "b", title: "B", durationMs: 5000 });
  p.enqueue({ id: "c", title: "C", durationMs: 5000 });
  assert.equal(p.enqueue({ id: "a", title: "dup",
    durationMs: 1 }).error, "duplicate-id");
  assert.equal(p.enqueue({ id: "x", title: "X",
    durationMs: -1 }).error, "bad-duration");
  assert.equal(p.play("a").intent.action, "play");
  p.enqueueNext({ id: "d", title: "D", durationMs: 1000 });
  assert.deepEqual(p.view().queue.map(q => q.id),
    ["a", "d", "b", "c"]);
  assert.equal(p.next().intent.id, "d");
  // Deterministic shuffle: same seed, same order, current first.
  const o1 = p.setShuffle(true, 42).order;
  const o2 = p.setShuffle(true, 42).order;
  assert.deepEqual(o1, o2);
  assert.equal(o1[0], "d");
  assert.deepEqual(o1.slice().sort(), ["a", "b", "c", "d"]);
  p.setShuffle(false);
  p.setRepeat("all");
  p.play("c");
  assert.equal(p.next().intent.id, "a"); // wraps
  p.setRepeat("off");
  p.play("c");
  assert.equal(p.next().error, "end-of-queue");
  assert.equal(p.remove("c").wasCurrent, true);
  assert.equal(p.view().state, "idle");
});

check("media: seek, tick, ended, volume/rate", () => {
  const p = MediaPlayerModel.createMediaPlayer();
  p.enqueue({ id: "a", title: "A", durationMs: 10000 });
  p.enqueue({ id: "b", title: "B", durationMs: 4000 });
  p.enqueue({ id: "live", title: "Live", durationMs: 0 });
  p.play("a");
  p.tick(0); p.tick(3000);
  assert.equal(p.view().positionMs, 3000);
  assert.equal(p.previous().restarted, undefined); // =3s: prev
  p.play("a"); p.tick(10000); p.tick(14000);
  assert.equal(p.previous().restarted, true); // >3s restart
  assert.equal(p.seekFraction(0.5).positionMs, 5000);
  assert.equal(p.seekBy(99999).positionMs, 10000); // clamp
  assert.equal(p.seekTo(-5).positionMs, 0);
  assert.equal(p.setBuffered(6000).bufferedMs, 6000);
  assert.equal(p.setRate(3).error, "bad-rate");
  p.setRate(2); p.tick(14000); p.tick(15000);
  assert.equal(p.view().positionMs, 2000); // 1s at 2x
  p.setRate(1);
  // Tick past the end advances to the next track.
  p.seekTo(9000); p.tick(15000);
  const r = p.tick(17000);
  assert.equal(p.view().current.id, "b");
  assert.equal(r.intent.action, "play");
  // Repeat-one restarts instead of advancing.
  p.setRepeat("one");
  assert.equal(p.noteEnded().intent.id, "b");
  p.setRepeat("off");
  p.play("live");
  assert.equal(p.seekTo(10).error, "unknown-duration");
  assert.equal(p.setVolume(150).volume, 100);
  assert.equal(p.toggleMute().intent.volume, 0);
  assert.equal(p.toggleMute().volume, 100);
  assert.equal(p.pause().ok, true);
  assert.equal(p.toggle().intent.action, "play");
});

check("media: snapshot restores paused, validates", () => {
  const p = MediaPlayerModel.createMediaPlayer();
  p.enqueue({ id: "a", title: "A", durationMs: 10000 });
  p.enqueue({ id: "b", title: "B", durationMs: 5000 });
  p.play("b"); p.seekTo(2000); p.setRepeat("all");
  p.setVolume(33);
  const snap = JSON.parse(JSON.stringify(p.snapshot()));
  const n = MediaPlayerModel.createMediaPlayer();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.view().state, "paused"); // never auto-play
  assert.equal(n.view().current.id, "b");
  assert.equal(n.view().positionMs, 2000);
  assert.equal(n.view().repeat, "all");
  assert.equal(n.view().volume, 33);
  const bad = n.restore({ queue: [{ id: "z" }],
    currentId: "ghost" });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.includes("unknown-current"));
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R18 calendar ----------------
check("calendar: events, recurrence, agenda, conflicts", () => {
  const c = CalendarModel.createCalendar();
  const D = 86400000, t0 = Date.UTC(2026, 11, 23, 9, 0);
  assert.equal(c.add({ id: "standup", title: "Standup",
    startMs: t0, endMs: t0 + 1800000, recur: "daily",
    reminders: [600000] }).ok, true);
  c.add({ id: "dentist", title: "Dentist",
    startMs: t0 + 900000, endMs: t0 + 3600000,
    location: "Clinic" });
  assert.equal(c.add({ id: "standup", title: "dup",
    startMs: t0 }).error, "duplicate-id");
  assert.equal(c.add({ id: "bad", title: "Bad",
    startMs: t0, endMs: t0 }).error, "bad-range");
  assert.equal(c.add({ id: "bad2", title: "Bad",
    startMs: t0, recur: "hourly" }).error, "bad-recur");
  const week = c.eventsInRange(t0 - D, t0 + 7 * D);
  assert.equal(week.occurrences.filter(
    o => o.id === "standup").length, 7);
  assert.equal(c.eventsInRange(t0, t0 + 400 * D).error,
    "range-too-wide");
  const agenda = c.agenda(t0 - 3600000, 2);
  assert.equal(agenda.days[0].date, "2026-12-23");
  assert.equal(agenda.days[0].events.length, 2);
  assert.equal(c.conflicts(t0, t0 + 1800000, "standup")
    .conflicts[0].id, "dentist");
  assert.equal(c.search("clin")[0].id, "dentist");
  assert.equal(c.nextUp(t0 - 1000, 1)
    .occurrences[0].id, "standup");
  // Monthly skips short months (Jan 31 -> no Feb).
  c.add({ id: "rent", title: "Rent",
    startMs: Date.UTC(2027, 0, 31, 9), recur: "monthly" });
  const occ = c.eventsInRange(Date.UTC(2027, 0, 1),
    Date.UTC(2027, 4, 1)).occurrences
    .filter(o => o.id === "rent");
  assert.deepEqual(occ.map(o =>
    new Date(o.startMs).getUTCMonth()), [0, 2]);
  assert.equal(c.update("dentist",
    { title: "Dentist (moved)" }).ok, true);
  assert.equal(c.get("dentist").title, "Dentist (moved)");
  assert.equal(c.remove("dentist").ok, true);
});

check("calendar: reminders fire once, snooze re-arms", () => {
  const c = CalendarModel.createCalendar();
  const t0 = Date.UTC(2026, 11, 23, 9, 0);
  c.add({ id: "call", title: "Call", startMs: t0,
    endMs: t0 + 3600000, reminders: [600000, 0] });
  assert.equal(c.tick(t0 - 660000).intents.length, 0);
  let r = c.tick(t0 - 600000);
  assert.equal(r.intents.length, 1);
  assert.equal(r.intents[0].type, "reminder");
  assert.equal(r.intents[0].remindBeforeMs, 600000);
  assert.equal(c.tick(t0 - 590000).intents.length, 0);
  // Snooze the 10-min reminder: fires again 5 min later.
  assert.equal(c.snooze("call", t0, 600000, 5, t0 - 590000).ok, true);
  r = c.tick(t0 - 290000);
  assert.equal(r.intents.length, 1);
  assert.equal(r.intents[0].snoozed, true);
  // At start, the 0-minute reminder fires.
  r = c.tick(t0);
  assert.equal(r.intents.length, 1);
  assert.equal(r.intents[0].remindBeforeMs, 0);
  // After the event ends nothing fires late.
  c.add({ id: "gone", title: "Gone", startMs: t0,
    endMs: t0 + 60000, reminders: [3600000] });
  assert.equal(c.tick(t0 + 7200000).intents.length, 0);
  assert.equal(c.snooze("gone", t0, 3600000, 5, t0).ok, true);
  c.add({ id: "norem", title: "NoRem", startMs: t0 });
  assert.equal(c.snooze("norem", t0, 0, 5, t0).error,
    "no-reminder");
});

check("calendar: snapshot/restore validates", () => {
  const c = CalendarModel.createCalendar(
    { tzOffsetMinutes: -420 });
  const t0 = Date.UTC(2026, 11, 23, 16, 0);
  c.add({ id: "a", title: "A", startMs: t0, allDay: true,
    recur: "weekly", reminders: [86400000] });
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  const n = CalendarModel.createCalendar();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.count(), 1);
  assert.equal(n.get("a").recur, "weekly");
  // 16:00 UTC at -7h is 09:00 local, same date.
  assert.equal(n.agenda(t0 - 3600000, 1).days[0].date,
    "2026-12-23");
  const bad = n.restore({ events: [{ id: "x" },
    { id: "y", title: "Y", startMs: t0 }] });
  assert.equal(bad.ok, false);
  assert.equal(n.count(), 1); // good one still landed
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R19 contacts/messages ----------------
check("contacts: handles, search, merge", () => {
  const m = ContactsMessagesModel.createContactsMessages();
  assert.equal(m.addContact({ id: "joel", name: "Joel",
    favourite: true, handles: [
      { kind: "email", value: "joel@example.com" },
      { kind: "phone", value: "+1 555 0100" }] }).ok, true);
  assert.equal(m.addContact({ id: "bad", name: "Bad",
    handles: [{ kind: "email", value: "nope" }] }).error,
    "bad-handle");
  const dup = m.addContact({ id: "j2", name: "Joel Two",
    handles: [{ kind: "email",
      value: "JOEL@example.com" }] });
  assert.equal(dup.error, "handle-in-use");
  assert.equal(dup.contactId, "joel");
  m.addContact({ id: "erin", name: "Erin", handles: [
    { kind: "handle", value: "@erin" }] });
  assert.equal(m.contacts()[0].id, "joel"); // favourite first
  assert.equal(m.searchContacts("555")[0].id, "joel");
  assert.equal(m.searchContacts("eri")[0].id, "erin");
  // Merge folds handles + thread participation.
  m.addContact({ id: "joel-old", name: "Joel (old)",
    handles: [{ kind: "handle", value: "@infektedpc" }] });
  m.createThread("t1", ["joel-old"]);
  m.receive("t1", "joel-old", "hi", 1000);
  assert.equal(m.mergeContacts("joel", "joel-old").ok, true);
  assert.equal(m.contact("joel-old"), null);
  assert.deepEqual(m.threads()[0].contactIds, ["joel"]);
  assert.equal(m.messages("t1")[0].from, "joel");
  assert.equal(m.contact("joel").handles.length, 3);
});

check("messages: send states, retry, unread/badge", () => {
  const m = ContactsMessagesModel.createContactsMessages();
  m.addContact({ id: "erin", name: "Erin" });
  m.addContact({ id: "joel", name: "Joel" });
  assert.equal(m.createThread("t", ["ghost"]).error,
    "unknown-contact");
  m.createThread("t", ["erin"]);
  m.createThread("g", ["erin", "joel"], "Group");
  m.setDraft("t", "hello there");
  const sent = m.send("t", undefined, 1000); // sends draft
  assert.equal(sent.intent.type, "message-send");
  assert.deepEqual(sent.intent.to, ["erin"]);
  assert.equal(m.threads().find(t => t.id === "t").draft, "");
  assert.equal(m.send("t", "   ", 1001).error, "empty-body");
  const mid = sent.message.id;
  assert.equal(m.markSent("t", mid, "delivered").ok, true);
  assert.equal(m.markSent("t", mid, "teleported").error,
    "bad-state");
  const s2 = m.send("t", "again", 2000);
  m.markSent("t", s2.message.id, "failed");
  assert.equal(m.retry("t", s2.message.id).attempts, 2);
  m.markSent("t", s2.message.id, "failed");
  m.retry("t", s2.message.id);
  m.markSent("t", s2.message.id, "failed");
  assert.equal(m.retry("t", s2.message.id).error,
    "attempts-exhausted");
  // Incoming: unread + badge, muted excluded from badge.
  assert.equal(m.receive("t", "joel", "yo", 3000).error,
    "not-a-participant");
  m.receive("t", "erin", "hi back", 3000);
  m.receive("g", "joel", "group hi", 4000);
  assert.equal(m.badgeCount(), 2);
  m.setThreadFlags("g", { muted: true, pinned: true });
  assert.equal(m.badgeCount(), 1);
  assert.equal(m.threads()[0].id, "g"); // pinned first
  assert.equal(m.markRead("t").marked, 1);
  assert.equal(m.badgeCount(), 0);
  assert.equal(m.searchMessages("group")[0].threadId, "g");
});

check("messages: snapshot, queued never auto-sends", () => {
  const m = ContactsMessagesModel.createContactsMessages();
  m.addContact({ id: "erin", name: "Erin" });
  m.createThread("t", ["erin"]);
  m.send("t", "queued one", 1000); // stays queued
  m.receive("t", "erin", "unread one", 2000);
  m.setDraft("t", "half typed");
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = ContactsMessagesModel.createContactsMessages();
  assert.equal(n.restore(snap).ok, true);
  const msgs = n.messages("t");
  assert.equal(msgs[0].state, "failed"); // retryable, not sent
  assert.equal(n.retry("t", msgs[0].id).ok, true);
  assert.equal(n.badgeCount(), 1);
  assert.equal(n.threads()[0].draft, "half typed");
  const bad = n.restore({ contacts: [{ id: "x" }],
    threads: [{ id: "t", contactIds: ["ghost"] }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R20 software store ----------------
check("store: catalog, search, updates, deps queue", () => {
  const s = SoftwareStoreModel.createSoftwareStore();
  assert.equal(SoftwareStoreModel
    .compareVersions("1.10.0", "1.9.9"), 1);
  assert.equal(SoftwareStoreModel
    .compareVersions("x", "1.0.0"), null);
  const r = s.setCatalog([
    { id: "lib", title: "Lib", version: "2.0.0",
      sizeBytes: 100, category: "system" },
    { id: "paint", title: "Paint", version: "1.2.0",
      sizeBytes: 500, category: "graphics", rating: 4.5,
      requires: ["lib"], installedVersion: "1.1.0" },
    { id: "term", title: "Terminal", version: "3.0.0",
      sizeBytes: 200, category: "system",
      installedVersion: "3.0.0" },
    { id: "bad", title: "Bad", version: "v1",
      sizeBytes: 1 }]);
  assert.equal(r.ok, false);
  assert.equal(r.count, 3);
  assert.deepEqual(s.categories(), ["graphics", "system"]);
  assert.equal(s.search("pai")[0].id, "paint");
  assert.deepEqual(s.updatesAvailable().map(a => a.id),
    ["paint"]);
  // Update queues the missing dependency first.
  assert.equal(s.update("paint", 0).ok, true);
  assert.deepEqual(s.jobs().map(j => j.appId + ":" + j.action),
    ["lib:install", "paint:update"]);
  assert.equal(s.update("paint", 0).error, "already-queued");
  assert.equal(s.install("term", 0).error,
    "already-installed");
  assert.equal(s.update("term", 0).error, "no-update");
  // Catalog refresh never clobbers install state.
  s.setCatalog([{ id: "term", title: "Terminal",
    version: "3.1.0", sizeBytes: 210, category: "system" }]);
  assert.equal(s.app("term").installedVersion, "3.0.0");
  assert.equal(s.app("term").updateAvailable, true);
});

check("store: job progress, fail keeps version, rollback", () => {
  const s = SoftwareStoreModel.createSoftwareStore();
  s.setCatalog([
    { id: "paint", title: "Paint", version: "1.2.0",
      sizeBytes: 500, installedVersion: "1.1.0" },
    { id: "term", title: "Terminal", version: "3.0.0",
      sizeBytes: 200, installedVersion: "2.0.0" }]);
  s.holdUpdate("term", true);
  const all = s.updateAll(0);
  assert.deepEqual(all.skippedHeld, ["term"]);
  assert.equal(all.queued.length, 1);
  const started = s.startNext();
  assert.equal(started.intent.type, "store-job");
  assert.equal(s.startNext().error, "job-active");
  const jid = started.job.id;
  assert.equal(s.progress(jid, "downloading", 250)
    .job.percent, 50);
  assert.equal(s.progress(jid, "downloading", 100)
    .job.percent, 50); // never backwards
  assert.equal(s.progress(jid, "flying", 1).error,
    "bad-phase");
  s.fail(jid, "network gone");
  assert.equal(s.app("paint").installedVersion, "1.1.0");
  assert.equal(s.history()[0].state, "failed");
  // Retry the update, complete it, then roll back + forth.
  s.update("paint", 10);
  const j2 = s.startNext().job.id;
  s.progress(j2, "verifying", 500);
  assert.equal(s.complete(j2).app.installedVersion, "1.2.0");
  assert.equal(s.app("paint").canRollback, true);
  assert.equal(s.rollback("paint", 20).job.toVersion,
    "1.1.0");
  s.complete(s.startNext().job.id);
  assert.equal(s.app("paint").installedVersion, "1.1.0");
  assert.equal(s.app("paint").previousVersion, "1.2.0");
  // Cancel: queued immediate, active via intent + confirm.
  s.holdUpdate("term", false);
  const tj = s.update("term", 30).job.id;
  assert.equal(s.cancel(tj).cancelled, true);
  const tj2 = s.update("term", 40).job.id;
  s.startNext();
  assert.equal(s.cancel(tj2).intent.type, "store-cancel");
  assert.equal(s.noteCancelled(tj2).ok, true);
  assert.equal(s.app("term").installedVersion, "2.0.0");
  // Uninstall refused while a dependent is installed.
  s.setCatalog([{ id: "lib", title: "Lib",
    version: "1.0.0", sizeBytes: 10,
    installedVersion: "1.0.0" },
    { id: "app", title: "App", version: "1.0.0",
      sizeBytes: 10, installedVersion: "1.0.0",
      requires: ["lib"] }]);
  assert.equal(s.uninstall("lib", 50).error, "required-by");
});

check("store: snapshot/restore, active requeues", () => {
  const s = SoftwareStoreModel.createSoftwareStore();
  s.setCatalog([
    { id: "paint", title: "Paint", version: "1.2.0",
      sizeBytes: 500, installedVersion: "1.1.0" }]);
  s.update("paint", 0);
  s.startNext(); // active at snapshot time
  const snap = JSON.parse(JSON.stringify(s.snapshot()));
  const n = SoftwareStoreModel.createSoftwareStore();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.app("paint").installedVersion, "1.1.0");
  assert.equal(n.jobs()[0].state, "queued"); // not mid-flight
  assert.equal(n.startNext().intent.action, "update");
  n.complete(n.jobs()[0].id);
  assert.equal(n.app("paint").installedVersion, "1.2.0");
  assert.equal(n.app("paint").previousVersion, "1.1.0");
  const bad = n.restore({ apps: [{ id: "x" }],
    jobs: [{ appId: "ghost", action: "install" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});


// ---------------- R21 photo gallery ----------------
check("gallery: views, months, search, paging", () => {
  const g = GalleryModel.createGallery();
  const r = g.addPhotos([
    { id: "a", uri: "/a.jpg", title: "Beach day",
      takenMs: Date.UTC(2026, 11, 2), width: 4000,
      height: 3000, sizeBytes: 900, favourite: true,
      rating: 5, tags: ["Sea", "family"] },
    { id: "b", uri: "/b.jpg", title: "Mountain",
      takenMs: Date.UTC(2026, 11, 20), sizeBytes: 100,
      tags: ["hike"] },
    { id: "c", uri: "/c.jpg", title: "Old beach",
      takenMs: Date.UTC(2026, 9, 1), tags: ["sea"] },
    { id: "a", uri: "/dup.jpg" },
    { id: "bad" }]);
  assert.equal(r.ok, false);
  assert.equal(r.added, 3);
  assert.deepEqual(g.view("all").map(p => p.id),
    ["b", "a", "c"]); // newest first
  assert.deepEqual(g.view("favourites").map(p => p.id),
    ["a"]);
  assert.deepEqual(g.byMonth().map(m => m.month + ":" +
    m.count), ["2026-12:2", "2026-10:1"]);
  assert.equal(g.search("sea")[0].id, "a");
  assert.deepEqual(g.tags().find(t => t.tag === "sea"),
    { tag: "sea", count: 2 });
  const page = g.page("all", "newest", 9, 2);
  assert.equal(page.page, 1); // clamped
  assert.equal(page.pages, 2);
  assert.equal(page.photos.length, 1);
  assert.equal(g.photo("a").aspect, 4000 / 3000);
  assert.equal(g.setRating("b", 9).rating, 5);
});

check("gallery: albums, selection, trash, viewer", () => {
  const g = GalleryModel.createGallery();
  g.addPhotos([
    { id: "a", uri: "/a.jpg", takenMs: 3000 },
    { id: "b", uri: "/b.jpg", takenMs: 2000 },
    { id: "c", uri: "/c.jpg", takenMs: 1000 }]);
  g.createAlbum("trip", "Trip");
  const add = g.addToAlbum("trip", ["a", "b", "a",
    "ghost"]);
  assert.equal(add.added, 2);
  assert.deepEqual(add.skipped, ["a", "ghost"]);
  assert.equal(g.album("trip").coverId, "a");
  g.setCover("trip", "b");
  assert.equal(g.moveInAlbum("trip", "b", 0)
    .album.photoIds[0], "b");
  assert.equal(g.setCover("trip", "c").error,
    "not-in-album");
  g.selectAll(["a", "c"]);
  assert.equal(g.batchTag("Keep").count, 2);
  assert.deepEqual(g.photo("c").tags, ["keep"]);
  g.batchFavourite(true);
  assert.equal(g.view("favourites").length, 2);
  const open = g.openViewer("b", ["b", "a", "c"]);
  assert.equal(open.intent.type, "gallery-open");
  assert.equal(g.viewerStep(1).viewer.id, "a");
  assert.equal(g.viewerStep(5).viewer.id, "c"); // clamp
  assert.equal(g.viewerState().hasNext, false);
  assert.equal(g.viewerZoom(99).zoom, 8);
  const rot = g.rotate("c", 1);
  assert.equal(rot.rotation, 90);
  assert.equal(rot.intent.type, "gallery-edit");
  assert.equal(g.rotate("c", -1).rotation, 0);
  // Trash hides everywhere; empty hands host the uris.
  g.trash(["c"]);
  assert.equal(g.count(), 2);
  assert.equal(g.viewerState(), null);
  assert.equal(g.restoreFromTrash(["c"]).restored, 1);
  g.trash(["c"]);
  const empty = g.emptyTrash();
  assert.deepEqual(empty.intent.uris, ["/c.jpg"]);
  assert.equal(g.photo("c"), null);
  g.deleteAlbum("trip");
  assert.equal(g.count(), 2); // photos survive
});

check("gallery: snapshot/restore validates", () => {
  const g = GalleryModel.createGallery();
  g.addPhotos([{ id: "a", uri: "/a.jpg", takenMs: 1,
    favourite: true }]);
  g.createAlbum("x", "X");
  g.addToAlbum("x", ["a"]);
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  const n = GalleryModel.createGallery();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.album("x").coverId, "a");
  assert.equal(n.photo("a").favourite, true);
  const bad = n.restore({ photos: [{ id: "p" }],
    albums: [{ id: "y", title: "Y",
      photoIds: ["ghost"] }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R22 notes/tasks ----------------
check("notes: pin, archive, search, trash unlinks", () => {
  const m = NotesTasksModel.createNotesTasks();
  m.addNote({ id: "n1", title: "Shopping",
    body: "milk and eggs", tags: ["home"] }, 1000);
  m.addNote({ id: "n2", title: "Ideas",
    body: "bright and cool", pinned: true }, 2000);
  m.addNote({ id: "n3", title: "Old", archived: true },
    3000);
  assert.deepEqual(m.notes("active").map(n => n.id),
    ["n2", "n1"]); // pinned first
  assert.deepEqual(m.notes("archived").map(n => n.id),
    ["n3"]);
  assert.equal(m.searchNotes("milk")[0].id, "n1");
  assert.equal(m.searchNotes("bright")[0].id, "n2");
  assert.equal(m.updateNote("n1", { title: " " }).error,
    "bad-title");
  m.addTask({ id: "t1", title: "Buy milk",
    noteId: "n1" }, 1000);
  assert.equal(m.note("n1").taskCount, 1);
  assert.equal(m.addTask({ id: "t2", title: "X",
    noteId: "ghost" }).error, "unknown-note");
  m.trashNote("n1");
  assert.equal(m.notes("active").length, 1);
  assert.equal(m.emptyNoteTrash().removed, 1);
  assert.equal(m.task("t1").noteId, null); // unlinked
});

check("tasks: quick capture, buckets, recurrence", () => {
  const m = NotesTasksModel.createNotesTasks();
  const now = Date.UTC(2026, 11, 23, 12, 0);
  const q = NotesTasksModel.parseQuick(
    "Call Joel #family !2 tomorrow", now);
  assert.equal(q.title, "Call Joel");
  assert.deepEqual(q.tags, ["family"]);
  assert.equal(q.priority, 2);
  assert.equal(q.dueMs, Date.UTC(2026, 11, 24) +
    86400000 - 1);
  assert.equal(NotesTasksModel.parseQuick("#only", now),
    null);
  m.quickAdd("Overdue thing !high today", now);
  m.addTask({ id: "late", title: "Late",
    dueMs: now - 2 * 86400000, priority: 1 }, now);
  m.addTask({ id: "later", title: "Later",
    dueMs: now + 3 * 86400000 }, now);
  m.addTask({ id: "someday", title: "Someday" }, now);
  assert.deepEqual(m.tasks("overdue", now).map(t => t.id),
    ["late"]);
  assert.equal(m.tasks("today", now).length, 1);
  assert.equal(m.badgeCount(now), 2);
  assert.equal(m.tasks("open", now)[0].id, "late");
  // Recurrence: completing spawns the next occurrence.
  m.addTask({ id: "daily", title: "Water plants",
    dueMs: now, repeat: "daily" }, now);
  const done = m.completeTask("daily", now);
  assert.equal(done.task.done, true);
  assert.equal(done.spawned.dueMs, now + 86400000);
  assert.equal(m.completeTask("daily", now).error,
    "already-done");
  assert.equal(NotesTasksModel.nextDue(
    Date.UTC(2026, 0, 31), "monthly"),
    Date.UTC(2026, 2, 31)); // Feb skipped
  assert.equal(m.clearCompleted().removed, 1);
});

check("tasks: reminder fires once, snooze, snapshot", () => {
  const m = NotesTasksModel.createNotesTasks();
  const now = Date.UTC(2026, 11, 23, 12, 0);
  m.addTask({ id: "t", title: "Ping",
    dueMs: now + 60000 }, now);
  assert.equal(m.tick(now).intents.length, 0);
  let r = m.tick(now + 60000);
  assert.equal(r.intents[0].type, "task-reminder");
  assert.equal(m.tick(now + 120000).intents.length, 0);
  m.snoozeTask("t", 5, now + 120000);
  r = m.tick(now + 120000 + 300000);
  assert.equal(r.intents.length, 1);
  assert.equal(r.intents[0].snoozed, true);
  m.completeTask("t", now + 500000);
  assert.equal(m.tick(now + 999999).intents.length, 0);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = NotesTasksModel.createNotesTasks();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.task("t").done, true);
  const bad = n.restore({ notes: [{ id: "x" }],
    tasks: [{ id: "y", title: "Y", noteId: "ghost" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.task("y").noteId, null);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R23 weather/clock ----------------
check("weather: forecast, units, stale refresh", () => {
  const w = WeatherClockModel.createWeatherClock();
  assert.equal(w.addLocation({ id: "x", name: "X",
    tzOffsetMinutes: 0, lat: 91, lon: 0 }).error,
    "bad-coords");
  w.addLocation({ id: "home", name: "Home",
    tzOffsetMinutes: -420 });
  const now = Date.UTC(2026, 11, 23, 12, 0);
  const r = w.setForecast("home", {
    updatedMs: now,
    current: { tempC: 20, feelsC: 19, cond: "clear",
      humidityPct: 140, windKph: 16 },
    hourly: [{ atMs: now + 3600000, tempC: 21,
        cond: "partly", precipPct: 10 },
      { atMs: now, tempC: 20, cond: "clear" },
      { atMs: now, tempC: 99, cond: "rain" },
      { atMs: "soon", tempC: 1 }],
    daily: [{ atMs: now, hiC: 10, loC: 22,
      cond: "weird" }] }, now);
  assert.equal(r.dropped, 1);
  const loc = w.location("home", now);
  assert.equal(loc.current.temp, 20);
  assert.equal(loc.current.humidityPct, 100);
  assert.equal(loc.hourly.length, 2); // deduped+sorted
  assert.equal(loc.daily[0].hi, 22); // hi/lo swapped
  assert.equal(loc.daily[0].label, "Unknown");
  assert.equal(loc.stale, false);
  w.setUnits("imperial");
  assert.equal(w.location("home", now).current.temp, 68);
  assert.equal(w.location("home", now).current.wind, 10);
  assert.equal(w.setUnits("kelvin").error, "bad-units");
  const later = now + 4 * 3600000;
  assert.deepEqual(w.staleLocations(later), ["home"]);
  const ask = w.requestRefresh(later);
  assert.equal(ask.intent.type, "weather-refresh");
  assert.equal(w.requestRefresh(later + 60000)
    .throttled, true);
  assert.equal(w.requestRefresh(later + 60000, true)
    .intent.type, "weather-refresh");
});

check("clock: world time, day offset, daylight", () => {
  const w = WeatherClockModel.createWeatherClock(
    { hour12: true });
  w.addLocation({ id: "home", name: "Home",
    tzOffsetMinutes: -420, sunriseMin: 420,
    sunsetMin: 1020 });
  w.addLocation({ id: "tokyo", name: "Tokyo",
    tzOffsetMinutes: 540 });
  const epoch = Date.UTC(2026, 11, 23, 5, 0);
  const home = w.timeAt("home", epoch);
  assert.equal(home.time, "10:00 PM");
  assert.equal(home.date, "2026-12-22");
  assert.equal(home.isDay, false);
  assert.equal(home.dayApprox, false); // host sunrise
  const tokyo = w.timeAt("tokyo", epoch);
  assert.equal(tokyo.time, "2:00 PM");
  assert.equal(tokyo.dayOffset, 1);
  assert.equal(tokyo.isDay, true);
  assert.equal(tokyo.dayApprox, true);
  assert.equal(WeatherClockModel.formatTime(epoch, 0),
    "05:00");
  assert.equal(w.worldClock(epoch).length, 2);
  w.removeLocation("home");
  assert.equal(w.homeId(), "tokyo");
});

check("clock: alarms once, snooze, timer, snapshot", () => {
  const w = WeatherClockModel.createWeatherClock();
  w.addLocation({ id: "home", name: "Home",
    tzOffsetMinutes: -420 });
  // Wed 2026-12-23 07:00 local (-7) = 14:00 UTC.
  w.addAlarm({ id: "wake", label: "Wake", hour: 7,
    minute: 0, days: [3] });
  assert.equal(w.addAlarm({ hour: 25, minute: 0 }).error,
    "bad-time");
  const tue = Date.UTC(2026, 11, 23, 5, 0);
  assert.equal(w.nextAlarm(tue).atMs,
    Date.UTC(2026, 11, 23, 14, 0));
  assert.equal(w.tick(tue).intents.length, 0);
  let r = w.tick(Date.UTC(2026, 11, 23, 14, 5));
  assert.equal(r.intents[0].type, "alarm");
  assert.equal(r.intents[0].lateMs, 300000);
  assert.equal(w.tick(Date.UTC(2026, 11, 23, 14, 6))
    .intents.length, 0); // once per occurrence
  w.snoozeAlarm("wake", 9, Date.UTC(2026, 11, 23, 14, 6));
  r = w.tick(Date.UTC(2026, 11, 23, 14, 15));
  assert.equal(r.intents[0].snoozed, true);
  w.startTimer(60000, "Tea", tue);
  assert.equal(w.timerState(tue + 30000).remainingMs,
    30000);
  r = w.tick(tue + 61000);
  assert.equal(r.intents[0].type, "timer-done");
  assert.equal(w.tick(tue + 62000).intents.length, 0);
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  const n = WeatherClockModel.createWeatherClock();
  assert.equal(n.restore(snap, tue).ok, true);
  assert.equal(n.timerState(tue), null); // never restores
  assert.equal(n.alarms()[0].label, "Wake");
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R24 browser model ----------------
check("browser: url rules, tabs, back/forward, reopen", () => {
  const b = BrowserModel.createBrowser();
  assert.equal(b.normalizeUrl("example.com/x").url,
    "https://example.com/x");
  assert.equal(b.normalizeUrl("localhost:8080/a").url,
    "http://localhost:8080/a");
  assert.equal(b.normalizeUrl("javascript:alert(1)")
    .error, "unsafe-scheme");
  assert.equal(b.normalizeUrl("file:///etc/passwd")
    .error, "unsafe-scheme");
  assert.equal(b.normalizeUrl("hello world").kind,
    "search");
  const t1 = b.openTab("example.com", 1000);
  assert.equal(t1.intent.type, "browser-navigate");
  const id = t1.tab.id;
  b.reportLoad(id, { title: "Example", done: true });
  assert.equal(b.tab(id).title, "Example");
  b.navigate(id, "example.com/docs", 2000);
  b.navigate(id, "example.com/api", 3000);
  assert.equal(b.back(id).tab.url,
    "https://example.com/docs");
  assert.equal(b.tab(id).canForward, true);
  // Navigating from mid-stack truncates forward.
  b.navigate(id, "example.org", 4000);
  assert.equal(b.tab(id).canForward, false);
  assert.equal(b.forward(id).error, "no-forward");
  assert.equal(b.navigate(id, "data:text/html,x").error,
    "unsafe-scheme");
  const pin = b.openTab("pinned.example", 5000,
    { pinned: true });
  assert.equal(b.tabs()[0].id, pin.tab.id); // front
  b.openTab("other.example", 6000);
  const activeBefore = b.activeTab().id;
  b.closeTab(activeBefore);
  assert.equal(b.activeTab().id, id); // neighbour left
  const reopened = b.reopenClosed(7000);
  assert.equal(reopened.tab.url,
    "https://other.example");
  assert.equal(b.cycleTab(1, 8000).ok, true);
  assert.equal(b.setZoom(id, 9).zoom, 5);
});

check("browser: bookmarks, history, suggestions", () => {
  const b = BrowserModel.createBrowser();
  const now = Date.UTC(2026, 11, 23, 12, 0);
  b.addFolder("dev", "Dev");
  const t = b.openTab("docs.example.com/guide", now);
  b.reportLoad(t.tab.id, { title: "Guide", done: true });
  const bm = b.bookmarkTab(t.tab.id, "dev", now);
  assert.equal(bm.ok, true);
  assert.equal(b.bookmarkTab(t.tab.id, "dev", now).error,
    "already-bookmarked");
  assert.equal(b.isBookmarked("docs.example.com/guide"),
    true);
  assert.equal(b.folders()[0].count, 1);
  b.deleteFolder("dev");
  assert.equal(b.bookmarks()[0].folderId, null);
  // History: visits count, private never recorded.
  b.navigate(t.tab.id, "news.example.com", now + 1000);
  b.navigate(t.tab.id, "docs.example.com/guide",
    now + 2000);
  const priv = b.openTab("secret.example", now,
    { private: true });
  assert.equal(b.bookmarkTab(priv.tab.id, null, now)
    .error, "private-tab");
  assert.equal(b.searchHistory("secret").length, 0);
  assert.equal(b.searchHistory("guide")[0].visits, 2);
  assert.equal(b.mostVisited(now + 3000)[0].url,
    "https://docs.example.com/guide");
  const sug = b.suggestions("docs");
  assert.equal(sug[0].source, "bookmark");
  assert.equal(b.clearHistory(now + 1500).removed, 1);
  assert.equal(b.searchHistory("guide").length, 0);
});

check("browser: snapshot excludes private, validates", () => {
  const b = BrowserModel.createBrowser();
  const t = b.openTab("example.com", 1000);
  b.navigate(t.tab.id, "example.com/two", 2000);
  b.openTab("secret.example", 3000, { private: true });
  b.addBookmark({ url: "example.com", title: "Ex" },
    1000);
  const snap = JSON.parse(JSON.stringify(b.snapshot()));
  assert.equal(snap.tabs.length, 1); // private excluded
  const n = BrowserModel.createBrowser();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.tabs().length, 1);
  assert.equal(n.activeTab().url,
    "https://example.com/two");
  assert.equal(n.activeTab().loading, false);
  assert.equal(n.activeTab().canBack, true);
  assert.equal(n.bookmarks().length, 1);
  assert.equal(n.searchHistory("secret").length, 0);
  const bad = n.restore({
    tabs: [{ stack: [{ url: "javascript:x" }],
      index: 0 }],
    history: [{ url: "file:///etc/passwd" }],
    bookmarks: [{ url: "data:x" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.activeTab().url, "about:blank");
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R25 maps/places model ----------------
check("maps: places, search, nearby, collections", () => {
  const m = MapsPlacesModel.createMapsPlaces();
  assert.equal(m.addPlace({ name: "Nowhere", lat: 91,
    lon: 0 }).error, "bad-coords");
  m.addCollection("food", "Food");
  const cafe = m.addPlace({ id: "cafe", name: "Cafe",
    lat: 40, lon: -105, category: "food",
    collectionId: "food", favourite: true,
    tags: ["coffee", "Coffee"] }, 1000);
  assert.equal(cafe.ok, true);
  assert.deepEqual(cafe.place.tags, ["coffee"]);
  assert.equal(m.addPlace({ name: "cafe", lat: 40,
    lon: -105 }).error, "duplicate-place");
  m.addPlace({ id: "park", name: "Riverside Park",
    lat: 40.01, lon: -105, category: "park" }, 1000);
  assert.equal(m.searchPlaces("caf")[0].id, "cafe");
  assert.equal(m.searchPlaces("coffee")[0].id, "cafe");
  const near = m.nearby({ lat: 40, lon: -105 }, 2000);
  assert.deepEqual(near.map(p => p.id), ["cafe", "park"]);
  assert.equal(near[1].compass, "N");
  assert.ok(near[1].distanceM > 1000 &&
    near[1].distanceM < 1200);
  assert.equal(m.collections()[0].count, 1);
  m.deleteCollection("food");
  assert.equal(m.place("cafe").collectionId, null);
  assert.equal(MapsPlacesModel.formatDistance(1500),
    "1.5 km");
  assert.equal(MapsPlacesModel.formatDistance(1500, true),
    "0.9 mi");
  const ask = m.requestSearch("pizza", 2000);
  assert.equal(ask.intent.type, "maps-search");
});

check("maps: viewport, location seam, route seam", () => {
  const m = MapsPlacesModel.createMapsPlaces();
  m.addPlace({ id: "home", name: "Home", lat: 40,
    lon: -105, category: "home" });
  m.addPlace({ id: "work", name: "Work", lat: 40.1,
    lon: -105, category: "work" });
  assert.equal(m.setViewport(40, 181, 99).viewport.lon,
    -179);
  assert.equal(m.viewport().zoom, 20);
  m.setViewport(40, -105, 12);
  assert.ok(m.bounds(2).north > 40);
  assert.equal(m.requestRoute("home", "work", "fly")
    .error, "bad-mode");
  const req = m.requestRoute("home", "work", "bike",
    [], 1000);
  assert.equal(req.intent.type, "maps-route");
  assert.ok(req.intent.straightLineM > 11000);
  assert.equal(m.route(1000).ready, false);
  const rep = m.reportRoute({ distanceM: 12500,
    durationS: 1800, summary: "River trail",
    steps: [{ text: "Head north", distanceM: 500 },
      { text: "" }, { text: "Arrive" }] }, 2000);
  assert.equal(rep.dropped, 1);
  assert.equal(rep.route.distance, "13 km");
  assert.equal(rep.route.etaMs, 2000 + 1800000);
  assert.equal(m.advanceStep().step.text, "Arrive");
  assert.equal(m.advanceStep().error, "at-end");
  assert.deepEqual(m.recents().map(p => p.id), ["work"]);
  const ask = m.requestLocation(10000);
  assert.equal(ask.intent.type, "maps-location-request");
  assert.equal(m.requestLocation(20000).throttled, true);
  m.reportLocation({ lat: 40.05, lon: -105,
    accuracyM: 12 }, 20000);
  assert.equal(m.location(20000).stale, false);
  assert.equal(m.location(200000).stale, true);
  assert.equal(m.place("work").distanceM > 5000, true);
});

check("maps: snapshot excludes location/route", () => {
  const m = MapsPlacesModel.createMapsPlaces(
    { units: "imperial" });
  m.addPlace({ id: "a", name: "A", lat: 1, lon: 2 },
    1000);
  m.selectPlace("a", 2000);
  m.reportLocation({ lat: 1, lon: 2 }, 2000);
  m.requestRoute({ lat: 1, lon: 2 }, "a", "walk");
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  assert.equal(snap.location, undefined);
  assert.equal(snap.route, undefined);
  const n = MapsPlacesModel.createMapsPlaces();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.units(), "imperial");
  assert.equal(n.place("a").selected, true);
  assert.equal(n.location(3000), null);
  assert.equal(n.route(3000), null);
  assert.deepEqual(n.recents().map(p => p.id), ["a"]);
  const bad = n.restore({ places: [{ name: "X",
    lat: 999, lon: 0 }], collections: [{ id: "c" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R26 mail model ----------------
check("mail: inbox, threads, search, badge, batch", () => {
  const mail = MailModel.createMail(
    { me: "Erin <erin@example.com>" });
  assert.equal(mail.receive({ from: "not-an-email",
    subject: "x" }).error, "bad-from");
  mail.receive({ id: "m1",
    from: "Joel <joel@example.com>",
    subject: "Trip", body: "Pack the charger",
    atMs: 1000,
    attachments: [{ name: "map.pdf", sizeBytes: 10 },
      { name: "huge.bin", sizeBytes: 999999999 }] });
  mail.receive({ id: "m2",
    from: "joel@example.com", subject: "Re: Trip",
    body: "And snacks", atMs: 2000 });
  mail.receive({ id: "m3", from: "ana@example.com",
    subject: "Invoice", body: "due", atMs: 3000 });
  assert.equal(mail.badgeCount(), 3);
  assert.equal(mail.message("m1").attachments.length, 1);
  const threads = mail.threads("inbox").threads;
  assert.equal(threads.length, 2);
  assert.equal(threads[1].count, 2); // Trip thread
  assert.equal(threads[1].unread, 2);
  assert.deepEqual(mail.thread("trip")
    .map(x => x.id), ["m1", "m2"]);
  assert.equal(mail.search("charger")[0].id, "m1");
  assert.equal(mail.search("joel").length, 2);
  mail.select("m1"); mail.select("m2");
  assert.equal(mail.batch("read").done, 2);
  assert.equal(mail.badgeCount(), 1);
  mail.batch("archive");
  assert.equal(mail.list("archive").messages.length, 2);
  assert.equal(mail.selectedIds().length, 0);
  mail.trash("m3");
  assert.equal(mail.deleteForever("m3").ok, true);
  assert.equal(mail.badgeCount(), 0);
  assert.equal(MailModel.threadKey("Re: Fwd: [2] Hi"),
    "[2] hi");
});

check("mail: compose, reply/forward, send queue", () => {
  const mail = MailModel.createMail(
    { me: "erin@example.com" });
  mail.receive({ id: "m1",
    from: "Joel <joel@example.com>",
    to: ["erin@example.com", "ana@example.com"],
    subject: "Plan", body: "Meet at noon", atMs: 1000 });
  const reply = mail.reply("m1", true, 2000);
  assert.equal(reply.ok, true);
  assert.equal(reply.draft.subject, "Re: Plan");
  assert.deepEqual(reply.draft.cc.map(a => a.email),
    ["ana@example.com"]);
  assert.ok(reply.draft.body.indexOf("> Meet at noon") >=
    0);
  const fwd = mail.forward("m1", 2000);
  assert.equal(fwd.draft.subject, "Fwd: Plan");
  assert.equal(mail.send(fwd.draft.id, 3000).error,
    "no-recipients");
  const bad = mail.updateDraft(fwd.draft.id,
    { to: ["nope", "sam@example.com",
      "sam@example.com"] }, 3000);
  assert.deepEqual(bad.badRecipients, ["nope"]);
  assert.equal(bad.draft.to.length, 1); // deduped
  const sent = mail.send(fwd.draft.id, 4000);
  assert.equal(sent.intent.type, "mail-send");
  assert.equal(sent.intent.attempt, 1);
  assert.equal(mail.reportSend(fwd.draft.id, "failed",
    5000).retryable, true);
  mail.send(fwd.draft.id, 6000);
  assert.equal(mail.reportSend(fwd.draft.id, "sent",
    7000).message.folderId, "sent");
  assert.equal(mail.outbox().length, 0);
  assert.equal(mail.discardDraft(reply.draft.id).ok,
    true);
});

check("mail: snapshot never auto-sends, validates", () => {
  const mail = MailModel.createMail(
    { me: "erin@example.com" });
  mail.addFolder("receipts", "Receipts");
  mail.receive({ id: "m1", from: "a@example.com",
    subject: "Hi", body: "x", atMs: 1000,
    folderId: "receipts" });
  const draft = mail.compose({ to: ["b@example.com"],
    subject: "Queued", body: "later" }, 2000).draft;
  mail.send(draft.id, 3000);
  const snap = JSON.parse(JSON.stringify(mail.snapshot()));
  const n = MailModel.createMail();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.message("m1").folderId, "receipts");
  assert.equal(n.message(draft.id).state, "failed");
  assert.equal(n.outbox().length, 1); // retryable only
  assert.equal(n.send(draft.id, 4000).intent.attempt, 2);
  const bad = n.restore({ messages: [{ from: "junk",
    subject: "x" }], folders: [{ id: "f" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R27 health/activity model ----------------
check("health: days, goals, streak, averages", () => {
  const h = HealthActivityModel.createHealthActivity(
    { tzOffsetMinutes: -420 });
  assert.equal(h.reportDay({ date: "2026-02-31",
    steps: 1 }).error, "bad-date");
  assert.equal(h.reportDay({ date: "2026-12-23",
    steps: -1 }).error, "bad-value");
  h.reportDay({ date: "2026-12-21", steps: 11000,
    distanceM: 9000, activeMinutes: 40 }, 1);
  h.reportDay({ date: "2026-12-22", steps: 12000,
    distanceM: 9500, activeMinutes: 45 }, 2);
  // Re-report replaces (host owns counting).
  h.reportDay({ date: "2026-12-23", steps: 3000 }, 3);
  const day = h.reportDay({ date: "2026-12-23",
    steps: 13000, distanceM: 10000,
    activeMinutes: 50 }, 4).day;
  assert.equal(day.steps, 13000);
  assert.equal(day.distance, "10 km");
  assert.equal(day.goals.steps.met, true);
  assert.equal(day.goals.steps.pct, 130);
  const now = Date.UTC(2026, 11, 23, 19, 0); // noon -7
  assert.equal(h.today(now).date, "2026-12-23");
  assert.equal(h.streak("steps", now).days, 3);
  assert.equal(h.averages(3, null, now)
    .averages.steps, 12000);
  assert.equal(h.history(5, null, now).days.length, 5);
  h.setUnits("imperial");
  assert.equal(h.today(now).distance, "6.21 mi");
  assert.equal(h.addWater(250, now).day.waterMl, 250);
  assert.equal(h.setGoals({ steps: -5 }).error,
    "bad-goal");
});

check("health: workouts, sleep, vitals, sync seam", () => {
  const h = HealthActivityModel.createHealthActivity(
    { tzOffsetMinutes: 0 });
  const t0 = Date.UTC(2026, 11, 23, 7, 0);
  assert.equal(h.reportWorkout({ kind: "fly",
    startMs: t0, endMs: t0 + 1 }).error, "bad-kind");
  h.reportWorkout({ id: "w1", kind: "run",
    startMs: t0, endMs: t0 + 1800000, distanceM: 5000,
    caloriesKcal: 300, avgHeartRate: 150 });
  const summary = h.workoutSummary(7, t0 + 3600000);
  assert.equal(summary.count, 1);
  assert.equal(summary.minutes, 30);
  assert.equal(summary.byKind.run, 1);
  const sleep = h.reportSleep({
    startMs: Date.UTC(2026, 11, 22, 23, 0),
    endMs: Date.UTC(2026, 11, 23, 7, 0),
    awakeMinutes: 30, deepMinutes: 90 }).sleep;
  assert.equal(sleep.minutes, 450);
  assert.equal(sleep.duration, "7h 30m");
  assert.equal(sleep.efficiencyPct, 94);
  assert.equal(h.day("2026-12-23").sleepMinutes, 450);
  assert.equal(h.reportVital("heartRate", 999, t0).error,
    "out-of-range");
  h.reportVital("restingHeartRate", 62,
    t0 - 10 * 86400000);
  h.reportVital("restingHeartRate", 60, t0);
  const trend = h.vitalTrend("restingHeartRate", 7, t0);
  assert.equal(trend.average, 60);
  assert.equal(trend.delta, -2);
  assert.equal(h.requestSync(t0).intent.type,
    "health-sync");
  assert.equal(h.requestSync(t0 + 60000).throttled,
    true);
});

check("health: snapshot round-trip validates", () => {
  const h = HealthActivityModel.createHealthActivity(
    { tzOffsetMinutes: -420, units: "imperial" });
  h.setGoals({ steps: 8000 });
  h.reportDay({ date: "2026-12-23", steps: 9000 }, 1);
  h.reportWorkout({ id: "w", kind: "walk",
    startMs: 1000, endMs: 61000 });
  h.reportVital("weightKg", 70.5, 2000);
  const snap = JSON.parse(JSON.stringify(h.snapshot()));
  const n = HealthActivityModel.createHealthActivity();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.goals().steps, 8000);
  assert.equal(n.day("2026-12-23").steps, 9000);
  assert.equal(n.workouts().length, 1);
  assert.equal(n.latestVital("weightKg").value, 70.5);
  const bad = n.restore({ days: [{ date: "nope" }],
    vitals: [{ kind: "heartRate", value: 9999 }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R28 finance/budget model ----------------
check("finance: accounts, txns, splits, import", () => {
  const f = FinanceBudgetModel.createFinanceBudget();
  f.addAccount({ id: "chk", name: "Checking",
    kind: "checking", openingCents: 100000 });
  f.addAccount({ id: "sav", name: "Savings",
    kind: "savings", openingCents: 50000 });
  assert.equal(f.addTransaction({ kind: "expense",
    accountId: "ghost", amountCents: 1 }).error,
    "unknown-account");
  assert.equal(f.addTransaction({ kind: "expense",
    accountId: "chk", amountCents: 12.5 }).error,
    "bad-amount"); // cents are integers
  const now = Date.UTC(2026, 11, 23, 12, 0);
  f.addTransaction({ kind: "income", accountId: "chk",
    amount: "2,000.00", category: "income",
    payee: "Payroll", atMs: now });
  const split = f.addTransaction({ kind: "expense",
    accountId: "chk", amountCents: 10000,
    category: "shopping", payee: "Store", atMs: now,
    splits: [{ category: "food", amountCents: 6000 },
      { category: "shopping", amountCents: 4000 }] });
  assert.equal(split.balanceCents, 290000);
  assert.equal(f.addTransaction({ kind: "expense",
    accountId: "chk", amountCents: 100,
    splits: [{ category: "food", amountCents: 50 },
      { category: "food", amountCents: 40 }] }).error,
    "bad-splits");
  f.addTransaction({ kind: "transfer", accountId: "chk",
    toAccountId: "sav", amountCents: 20000, atMs: now });
  assert.equal(f.accounts()[0].balanceCents, 270000);
  assert.equal(f.accounts()[1].balanceCents, 70000);
  assert.equal(f.netWorth().cents, 340000);
  const imp = f.importTransactions([
    { kind: "expense", accountId: "chk",
      amountCents: 500, category: "food",
      externalId: "bank-1", atMs: now },
    { kind: "expense", accountId: "chk",
      amountCents: 500, category: "food",
      externalId: "bank-1", atMs: now },
    { kind: "expense", accountId: "ghost",
      amountCents: 1 }], now);
  assert.equal(imp.added, 1);
  assert.equal(imp.duplicates, 1);
  assert.equal(imp.errors.length, 1);
  assert.equal(FinanceBudgetModel.parseMoney("1.234"),
    null);
  assert.equal(FinanceBudgetModel.formatMoney(-123456),
    "-USD 1,234.56");
});

check("finance: budgets, forecast, recurring, goals", () => {
  const f = FinanceBudgetModel.createFinanceBudget();
  f.addAccount({ id: "chk", name: "Checking",
    kind: "checking", openingCents: 0 });
  const dec10 = Date.UTC(2026, 11, 10, 12, 0);
  f.addTransaction({ kind: "income", accountId: "chk",
    amountCents: 300000, category: "income",
    atMs: dec10 });
  f.addTransaction({ kind: "expense", accountId: "chk",
    amountCents: 31000, category: "food", atMs: dec10 });
  const summary = f.monthSummary("2026-12");
  assert.equal(summary.netCents, 269000);
  assert.equal(summary.byCategory[0].category, "food");
  f.setBudget("food", 40000);
  const status = f.budgetStatus("2026-12");
  assert.equal(status.budgets[0].pct, 78);
  assert.equal(status.budgets[0].state, "ok");
  f.addTransaction({ kind: "expense", accountId: "chk",
    amountCents: 10000, category: "food", atMs: dec10 });
  assert.equal(f.budgetStatus("2026-12").overCount, 1);
  const fc = f.forecast(dec10);
  assert.equal(fc.elapsedDays, 10);
  assert.equal(fc.projectedExpenseCents, 127100);
  f.addRecurring({ id: "rent", name: "Rent",
    kind: "expense", accountId: "chk",
    amountCents: 120000, category: "housing",
    dayOfMonth: 31 });
  // 31st clamps to Feb 28 in 2027.
  assert.equal(f.nextDue("rent",
    Date.UTC(2027, 1, 1)), Date.UTC(2027, 1, 28));
  const due = f.tick(Date.UTC(2026, 11, 31, 1, 0));
  assert.equal(due.intents.length, 1);
  assert.equal(due.intents[0].type, "finance-due");
  assert.equal(f.tick(Date.UTC(2026, 11, 31, 2, 0))
    .intents.length, 0); // once per occurrence
  f.payRecurring("rent", Date.UTC(2026, 11, 31, 3, 0));
  assert.equal(f.monthSummary("2026-12")
    .expenseCents, 161000);
  f.addGoal({ id: "trip", name: "Trip",
    targetCents: 100000, currentCents: 25000 });
  const contrib = f.contribute("trip", 75000, dec10);
  assert.equal(contrib.reached, true);
  assert.equal(contrib.goal.pct, 100);
  assert.equal(f.requestSync(dec10).intent.type,
    "finance-sync");
  assert.equal(f.requestSync(dec10 + 1000).throttled,
    true);
});

check("finance: snapshot round-trip validates", () => {
  const f = FinanceBudgetModel.createFinanceBudget(
    { currency: "eur" });
  f.addAccount({ id: "chk", name: "Checking",
    kind: "checking", openingCents: 1000 });
  f.addTransaction({ kind: "expense", accountId: "chk",
    amountCents: 250, category: "food",
    externalId: "x1", atMs: Date.UTC(2026, 11, 1) });
  f.setBudget("food", 5000);
  f.addRecurring({ id: "rent", name: "Rent",
    kind: "expense", accountId: "chk",
    amountCents: 90000, dayOfMonth: 1 });
  f.tick(Date.UTC(2026, 11, 2));
  const snap = JSON.parse(JSON.stringify(f.snapshot()));
  const n = FinanceBudgetModel.createFinanceBudget();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.currency(), "EUR");
  assert.equal(n.accounts()[0].balanceCents, 750);
  assert.equal(n.budgetStatus("2026-12")
    .budgets[0].spentCents, 250);
  assert.equal(n.tick(Date.UTC(2026, 11, 2))
    .intents.length, 0); // fired keys restore
  assert.equal(n.importTransactions([{ kind: "expense",
    accountId: "chk", amountCents: 250,
    externalId: "x1" }]).duplicates, 1);
  const bad = n.restore({ accounts: [{ name: "X",
    kind: "vault" }],
    transactions: [{ kind: "expense",
      accountId: "ghost", amountCents: 1 }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R29 camera capture model ----------------
check("camera: devices, settings, timer photo", () => {
  const c = CameraCaptureModel.createCameraCapture();
  const rep = c.reportDevices([
    { id: "back", name: "Back", facing: "back",
      modes: ["photo", "video"], maxZoom: 8,
      hasFlash: true, hasTorch: true,
      resolutions: [{ w: 1920, h: 1080 },
        { w: 4032, h: 3024 }, { w: 10, h: 10 }] },
    { id: "front", name: "Front", facing: "front",
      modes: ["photo", "video"], maxZoom: 2 },
    { name: "no id" }]);
  assert.equal(rep.devices.length, 2);
  assert.equal(rep.errors.length, 1);
  assert.equal(rep.devices[0].resolutions[0].label,
    "4032x3024"); // sorted, tiny dropped
  assert.equal(c.setZoom(99).zoom, 8); // device clamp
  assert.equal(c.setExposure(0.3).exposure, 0.5);
  assert.equal(c.setResolution(800, 600).error,
    "bad-resolution");
  assert.equal(c.setResolution(1920, 1080).ok, true);
  assert.deepEqual(c.tapFocus(2, -1).focus, { x: 1, y: 0 });
  const denied = c.capturePhoto(1000);
  assert.equal(denied.error, "no-permission");
  assert.equal(denied.intent.type,
    "camera-permission-request");
  c.reportPermission(true);
  c.updateSettings({ timerS: 3, aspect: "16:9" });
  assert.equal(c.updateSettings({ timerS: 5 }).ok, false);
  const shot = c.capturePhoto(10000);
  assert.equal(shot.state, "countdown");
  assert.equal(c.tick(12000).intents.length, 0);
  assert.equal(c.tick(12000).countdownRemainingMs, 1000);
  const fired = c.tick(13000);
  assert.equal(fired.intents[0].type, "camera-capture");
  assert.equal(fired.intents[0].settings.aspect, "16:9");
  assert.equal(c.tick(14000).intents.length, 0); // once
  const saved = c.reportCapture(
    { id: fired.intents[0].id, uri: "/dcim/a.jpg",
      w: 1920, h: 1080, sizeBytes: 123 }, 13500);
  assert.equal(saved.capture.kind, "photo");
  assert.equal(c.recent().length, 1);
  assert.equal(c.toggleFavourite(saved.capture.id)
    .capture.favourite, true);
  assert.equal(c.switchFacing().device.id, "front");
  assert.equal(c.settings().mirrored, true);
  assert.equal(c.settings().zoom, 2); // reclamped
  assert.equal(c.setFlash("on").error, "no-flash");
});

check("camera: video pause/resume, cap auto-stop", () => {
  const c = CameraCaptureModel.createCameraCapture(
    { mode: "video", maxVideoMs: 60000 });
  c.reportDevices([{ id: "back", facing: "back",
    modes: ["photo", "video"] }]);
  c.reportPermission(true);
  assert.equal(c.capturePhoto(0).error, "wrong-mode");
  const start = c.startRecording(1000);
  assert.equal(start.intent.type, "camera-record-start");
  assert.equal(c.pauseRecording(11000).durationMs, 10000);
  c.resumeRecording(21000); // 10s paused, excluded
  const stop = c.stopRecording(31000);
  assert.equal(stop.durationMs, 20000);
  assert.equal(stop.duration, "0:20");
  const saved = c.reportRecording(
    { id: start.intent.id, uri: "/dcim/v.mp4",
      durationMs: 20000, w: 1920, h: 1080 }, 31500);
  assert.equal(saved.capture.duration, "0:20");
  assert.equal(c.view(32000).state, "idle");
  const capped = CameraCaptureModel.createCameraCapture(
    { mode: "video", maxVideoMs: 5000 });
  capped.reportDevices([{ id: "b", facing: "back",
    modes: ["video"] }]);
  capped.reportPermission(true);
  capped.startRecording(0);
  const tick = capped.tick(6000);
  assert.equal(tick.intents[0].type, "camera-record-stop");
  assert.equal(CameraCaptureModel.formatDuration(3661000),
    "1:01:01");
});

check("camera: snapshot never restores live state", () => {
  const c = CameraCaptureModel.createCameraCapture(
    { mode: "video" });
  c.reportDevices([{ id: "back", facing: "back",
    modes: ["photo", "video"], hasFlash: true }]);
  c.reportPermission(true);
  c.setFlash("on");
  c.startRecording(1000);
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  const n = CameraCaptureModel.createCameraCapture();
  n.reportDevices([{ id: "back", facing: "back",
    modes: ["photo", "video"], hasFlash: true }]);
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.view(2000).state, "idle");
  assert.equal(n.permission(), "unknown"); // host re-checks
  assert.equal(n.settings().flash, "on");
  assert.equal(n.settings().mode, "video");
  const bad = n.restore({ recent: [{ id: "x",
    kind: "photo" }] }); // no uri
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R30 voice recorder model ----------------
check("voice: record, save, library, playback", () => {
  const v = VoiceRecorderModel.createVoiceRecorder(
    { autoTranscribe: false });
  assert.equal(v.updateSettings({ format: "ogg" }).ok,
    false);
  assert.equal(v.updateSettings({ language: "en-us" })
    .settings.language, "en-US");
  const start = v.start(1000, "Ideas");
  assert.equal(start.intent.type, "voice-record-start");
  assert.equal(v.reportLevel(0.5).peakLevel, 0.5);
  assert.equal(v.reportLevel(2).clipping, true);
  v.pause(11000);
  v.resume(21000);
  const stop = v.stop(41000);
  assert.equal(stop.durationMs, 30000); // pause excluded
  const saved = v.reportSaved(start.id,
    { uri: "/voice/ideas.opus", sizeBytes: 999 }, 41500);
  assert.equal(saved.recording.status, "saved");
  assert.equal(saved.recording.duration, "0:30");
  v.setTags(start.id, ["work", "Work", "idea"]);
  assert.deepEqual(v.recording(start.id).tags,
    ["work", "idea"]);
  assert.equal(v.search("ideas")[0].id, start.id);
  assert.equal(v.requestTrim(start.id, 5000, 20000)
    .intent.durationMs, 15000);
  assert.equal(v.requestTrim(start.id, 20000, 5000).error,
    "bad-range");
  assert.equal(v.requestExport(start.id, "mp3")
    .intent.type, "voice-export");
  const play = v.play(start.id, 50000, 1.5);
  assert.equal(play.intent.type, "voice-play");
  assert.equal(v.tick(60000).playback.positionMs, 15000);
  v.pausePlayback(60000);
  assert.equal(v.seekPlayback(5000, 61000)
    .playback.positionMs, 5000);
  v.trash(start.id);
  assert.equal(v.list().length, 0);
  assert.equal(v.deleteForever(start.id).intent.type,
    "voice-delete");
});

check("voice: transcription queue, segments, retry", () => {
  const v = VoiceRecorderModel.createVoiceRecorder();
  v.addRecording({ id: "a", title: "A", uri: "/a.opus",
    durationMs: 60000, createdMs: 1 });
  v.addRecording({ id: "b", title: "B", uri: "/b.opus",
    durationMs: 30000, createdMs: 2 });
  assert.equal(v.enqueueTranscription("a", "xx-yy")
    .language, "xx-YY");
  v.enqueueTranscription("b");
  assert.equal(v.enqueueTranscription("a").error,
    "already-queued");
  const job = v.startNextTranscription(1000);
  assert.equal(job.intent.type, "voice-transcribe");
  assert.equal(v.startNextTranscription(1000).error, "busy");
  const done = v.reportTranscript("a", {
    segments: [
      { startMs: 0, endMs: 2000, text: "hello tok" },
      { startMs: 1000, endMs: 3000, text: "overlap" },
      { startMs: 2000, endMs: 4000, text: "bright" }] });
  assert.equal(done.droppedSegments, 1);
  assert.equal(done.recording.transcript,
    "hello tok bright");
  assert.equal(v.search("bright")[0].id, "a");
  const job2 = v.startNextTranscription(2000);
  assert.equal(job2.id, "b");
  const failed = v.reportTranscriptionError("b", "nope");
  assert.equal(failed.retryable, true);
  v.enqueueTranscription("b");
  assert.equal(v.cancelTranscription("b").ok, true);
  assert.equal(v.recording("b").transcriptState, "none");
  assert.equal(v.stats().transcribed, 1);
  assert.equal(VoiceRecorderModel.cleanLanguage("e!"),
    null);
});

check("voice: snapshot queues, never auto-starts", () => {
  const v = VoiceRecorderModel.createVoiceRecorder(
    { language: "pt-br" });
  v.addRecording({ id: "a", title: "A", uri: "/a.opus",
    durationMs: 10000, createdMs: 1 });
  v.addRecording({ id: "b", title: "B", uri: "/b.opus",
    durationMs: 10000, createdMs: 2 });
  v.enqueueTranscription("a");
  v.enqueueTranscription("b");
  v.startNextTranscription(1000); // a running
  const live = v.start(2000, "Live");
  const snap = JSON.parse(JSON.stringify(v.snapshot()));
  const n = VoiceRecorderModel.createVoiceRecorder();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.settings().language, "pt-BR");
  assert.equal(n.view(3000).state, "idle");
  assert.equal(n.recording(live.id).status, "interrupted");
  assert.deepEqual(n.transcriptionQueue().map(q => q.id),
    ["a", "b"]); // running one back at the front
  assert.equal(n.recording("a").transcriptState, "queued");
  const bad = n.restore({ recordings: [{ title: "X",
    durationMs: -1 }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R31 ebook library model ----------------
check("ebook: import dedupe, ISBN, collections, search",
  () => {
  const lib = EbookLibraryModel.createEbookLibrary();
  assert.equal(EbookLibraryModel.cleanIsbn(
    "978-0-306-40615-7"), "9780306406157");
  assert.equal(EbookLibraryModel.cleanIsbn(
    "9780306406158"), null); // bad checksum
  assert.equal(lib.addBook({ title: "Bad",
    isbn: "123" }).error, "bad-isbn");
  const imp = lib.importBooks([
    { id: "dune", title: "Dune", author: "Frank Herbert",
      series: "Dune", seriesIndex: 1, totalPages: 688,
      isbn: "9780441172719", tags: ["sci-fi"],
      externalId: "store-1" },
    { title: "Dune again", externalId: "store-1" },
    { id: "hobbit", title: "The Hobbit",
      author: "J R R Tolkien", totalPages: 310,
      tags: ["fantasy"], downloadState: "remote" }], 1000);
  assert.equal(imp.added, 2);
  assert.equal(imp.duplicates, 1);
  lib.createCollection("faves", "Favourites");
  lib.addToCollection("faves", "dune");
  assert.equal(lib.collection("faves").count, 1);
  assert.equal(lib.list({ collectionId: "faves" })[0].id,
    "dune");
  assert.equal(lib.search("herbert dune")[0].id, "dune");
  assert.equal(lib.openBook("hobbit", 2000).error,
    "not-downloaded");
  assert.equal(lib.requestDownload("hobbit")
    .intent.type, "ebook-download");
  lib.reportDownload("hobbit", { pct: 50 });
  assert.equal(lib.book("hobbit").downloadPct, 50);
  lib.reportDownload("hobbit",
    { state: "local", totalPages: 310 });
  assert.equal(lib.book("hobbit").downloadState, "local");
  lib.deleteCollection("faves");
  assert.deepEqual(lib.book("dune").collectionIds, []);
});

check("ebook: reader progress, marks, goal streak", () => {
  const lib = EbookLibraryModel.createEbookLibrary(
    { dailyGoalMinutes: 20 });
  lib.addBook({ id: "b", title: "Book", totalPages: 100 },
    0);
  const now = Date.UTC(2026, 11, 23, 12, 0);
  lib.reportReading(25, 10, now - 86400000);
  lib.reportReading(10, 20, now); // pace: 30p/35m
  assert.equal(lib.readingStats(now).streakDays, 1);
  lib.reportReading(15, 0, now);
  assert.equal(lib.readingStats(now).streakDays, 2);
  assert.equal(lib.readingStats(now).goalPct, 125);
  const opened = lib.openBook("b", now);
  assert.equal(opened.intent.type, "ebook-open");
  assert.equal(opened.book.status, "reading");
  const prog = lib.setProgress("b", 50, now + 1000);
  assert.equal(prog.book.pct, 50);
  assert.equal(prog.pagesLeft, 50);
  assert.ok(prog.minutesLeft > 0);
  lib.addBookmark("b", 50, "halfway", now);
  assert.equal(lib.addBookmark("b", 101).error, "bad-page");
  lib.addHighlight("b", { page: 50,
    quote: "bright and cool", colour: "violet",
    note: "theme" }, now);
  assert.equal(lib.searchHighlights("bright")[0].bookTitle,
    "Book");
  assert.equal(lib.updateSettings({ fontSize: 99,
    theme: "sepia" }).settings.fontSize, 40);
  assert.equal(lib.updateSettings({ theme: "neon" }).ok,
    false);
  const fin = lib.setProgress("b", 100, now + 2000);
  assert.equal(fin.justFinished, true);
  assert.equal(lib.setProgress("b", 100, now + 3000)
    .justFinished, false);
  assert.equal(lib.continueReading().length, 0);
  assert.equal(lib.closeBook(now + 3600000).ok, true);
});

check("ebook: snapshot restores, download fails safe",
  () => {
  const lib = EbookLibraryModel.createEbookLibrary(
    { theme: "sepia" });
  lib.createCollection("shelf", "Shelf");
  lib.addBook({ id: "a", title: "A", totalPages: 200,
    page: 40, downloadState: "remote" }, 1000);
  lib.addToCollection("shelf", "a");
  lib.requestDownload("a"); // downloading at snapshot
  lib.addBookmark("a", 40, "here", 1000);
  lib.addHighlight("a", { page: 40, quote: "line" }, 1000);
  const snap = JSON.parse(JSON.stringify(lib.snapshot()));
  const n = EbookLibraryModel.createEbookLibrary();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.settings().theme, "sepia");
  assert.equal(n.book("a").page, 40);
  assert.equal(n.book("a").pct, 20);
  assert.equal(n.book("a").downloadState, "failed");
  assert.equal(n.collection("shelf").count, 1);
  assert.equal(n.bookmarks("a").length, 1);
  assert.equal(n.highlights("a").length, 1);
  assert.equal(n.view(2000).openBookId, null);
  const bad = n.restore({ books: [{ title: "X",
    isbn: "9780306406158" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R32 games library model ----------------
check("games: library, install, update, session", () => {
  const g = GamesLibraryModel.createGamesLibrary();
  assert.equal(GamesLibraryModel.compareVersions(
    "1.10", "1.9"), 1);
  g.addGame({ id: "orbit", title: "Heartbreak Orbit",
    developer: "Clubhouse", genres: ["arcade"],
    platforms: ["linux", "riscv"], version: "1.0.0",
    latestVersion: "1.1.0", installState: "installed",
    sizeBytes: 5000 }, 1000);
  assert.equal(g.game("orbit").updateAvailable, true);
  g.addGame({ id: "almost", title: "Almost",
    genres: ["puzzle"], platforms: ["web"],
    installState: "not-installed" }, 2000);
  assert.equal(g.launch("almost", 3000).error,
    "not-installed");
  assert.equal(g.requestInstall("almost").intent.type,
    "game-install");
  g.reportInstall("almost", { pct: 40 });
  assert.equal(g.game("almost").installPct, 40);
  g.reportInstall("almost",
    { state: "installed", version: "2.0" });
  assert.equal(g.game("almost").version, "2.0");
  assert.equal(g.search("clubhouse orbit")[0].id, "orbit");
  g.createCollection("faves", "Favourites");
  g.addToCollection("faves", "orbit");
  assert.equal(g.list({ collectionId: "faves" }).length, 1);
  assert.equal(g.list({ platform: "riscv" }).length, 1);
  const launched = g.launch("orbit", 10000);
  assert.equal(launched.intent.type, "game-launch");
  assert.equal(g.launch("almost", 11000).error,
    "already-playing");
  const ended = g.reportSessionEnd("orbit",
    10000 + 90 * 60000);
  assert.equal(ended.sessionMinutes, 90);
  assert.equal(ended.game.playtime, "1h 30m");
  assert.equal(g.recentlyPlayed()[0].id, "orbit");
  assert.equal(g.requestUninstall("almost", false).error,
    "needs-confirm");
  assert.equal(g.requestUninstall("almost", true)
    .intent.type, "game-uninstall");
});

check("games: achievements, secret, scores", () => {
  const g = GamesLibraryModel.createGamesLibrary();
  g.addGame({ id: "orbit", title: "Orbit",
    installState: "installed" }, 0);
  const defs = g.defineAchievements("orbit", [
    { id: "first", title: "First Flight", points: 10 },
    { id: "collector", title: "Collector", points: 50,
      target: 100 },
    { id: "hidden", title: "True Ending", points: 100,
      secret: true }]);
  assert.equal(defs.added, 3);
  const locked = g.achievements("orbit")
    .filter(a => a.id === "hidden")[0];
  assert.equal(locked.title, "Secret achievement");
  const prog = g.reportAchievementProgress("orbit",
    "collector", 40, 1000);
  assert.equal(prog.achievement.pct, 40);
  assert.equal(prog.justUnlocked, false);
  // Progress never goes backwards.
  assert.equal(g.reportAchievementProgress("orbit",
    "collector", 10, 2000).achievement.progress, 40);
  const unlock = g.reportAchievementProgress("orbit",
    "collector", 100, 3000);
  assert.equal(unlock.justUnlocked, true);
  assert.equal(unlock.intent.type,
    "game-achievement-unlocked");
  assert.equal(g.unlockAchievement("orbit", "collector",
    4000).justUnlocked, false); // once only
  g.unlockAchievement("orbit", "hidden", 5000);
  assert.equal(g.recentUnlocks()[0].title, "True Ending");
  assert.equal(g.game("orbit").achievements.points, 150);
  assert.equal(g.game("orbit").achievements.pct, 67);
  assert.equal(g.reportScore("orbit", "endless", 500, 6000)
    .personalBest, true);
  assert.equal(g.reportScore("orbit", "endless", 300, 7000)
    .personalBest, false);
  assert.equal(g.personalBest("orbit", "endless").score,
    500);
  assert.equal(g.scoreHistory("orbit", "endless")[0].score,
    500);
});

check("games: snapshot, sync throttle, safe restore",
  () => {
  const g = GamesLibraryModel.createGamesLibrary();
  g.addGame({ id: "a", title: "A",
    installState: "installed", version: "1.0" }, 0);
  g.addGame({ id: "b", title: "B",
    installState: "not-installed" }, 0);
  g.defineAchievement("a", { id: "win", title: "Win",
    points: 25 });
  g.unlockAchievement("a", "win", 1000);
  g.reportScore("a", "default", 42, 1000);
  g.requestInstall("b"); // installing at snapshot
  g.launch("a", 2000);   // playing at snapshot
  assert.equal(g.requestSync(10000).intent.type,
    "game-save-sync");
  assert.equal(g.requestSync(20000).throttled, true);
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  const n = GamesLibraryModel.createGamesLibrary();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.nowPlaying(3000), null);
  assert.equal(n.game("b").installState, "failed");
  assert.equal(n.game("a").achievements.unlocked, 1);
  assert.equal(n.personalBest("a").score, 42);
  assert.equal(n.stats().achievements.points, 25);
  const bad = n.restore({ games: [{ title: "X",
    version: "banana" }],
    achievements: [{ gameId: "ghost", id: "x",
      title: "X" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R33 document editor model ----------------
check("document: blocks, marks, outline, export", () => {
  const d = DocumentEditorModel.createDocument(
    { title: "Notes", author: "Erin" });
  d.addBlock({ id: "h", kind: "heading1", text: "Hello" });
  d.addBlock({ id: "p", text: "bright and cool world" });
  d.addBlock({ id: "c", kind: "check-item",
    text: "ship it", checked: true });
  assert.equal(d.addBlock({ kind: "banner" }).error,
    "bad-kind");
  d.setSelection("p", 0, 6);
  assert.equal(d.toggleMark("bold").on, true);
  assert.equal(d.toggleMark("bold").on, false);
  d.toggleMark("bold");
  assert.equal(d.markdown(),
    "# Hello\n\n**bright** and cool world\n\n- [x] ship it");
  assert.deepEqual(d.outline(),
    [{ blockId: "h", level: 1, text: "Hello" }]);
  assert.equal(d.stats().words, 7);
  assert.equal(d.find("cool")[0].blockId, "p");
  assert.equal(d.replaceAll("cool", "violet").replaced, 1);
  assert.ok(d.plainText().includes("violet world"));
  assert.equal(d.requestExport("md").intent.type,
    "document-export");
  assert.equal(d.requestExport("exe").error, "bad-format");
  assert.equal(DocumentEditorModel.cleanLink(
    "javascript:alert(1)"), null);
});

check("document: split/merge, insert, undo/redo", () => {
  const d = DocumentEditorModel.createDocument();
  d.addBlock({ id: "a", text: "hello world" });
  const split = d.splitBlock("a", 5);
  assert.equal(d.block("a").text, "hello");
  assert.equal(split.block.text, " world");
  d.setSelection(split.block.id, 0, 1);
  d.insertText(" brave ");
  assert.equal(d.block(split.block.id).text,
    " brave world");
  d.mergeWithPrevious(split.block.id);
  assert.equal(d.blocks().length, 1);
  assert.equal(d.block("a").text, "hello brave world");
  d.undo();
  assert.equal(d.blocks().length, 2);
  d.redo();
  assert.equal(d.blocks().length, 1);
  d.addComment("a", "nice", 1000);
  assert.equal(d.stats().comments, 1);
  d.resolveComment(d.comments()[0].id);
  assert.equal(d.stats().comments, 0);
  assert.equal(d.requestSave(2000).intent.type,
    "document-save");
  d.reportSaved(2000);
  assert.equal(d.stats().dirty, false);
});

check("document: snapshot restores, bad restore rolls back",
  () => {
  const d = DocumentEditorModel.createDocument(
    { title: "Keep" });
  d.addBlock({ id: "a", kind: "quote", text: "stay" });
  d.addComment("a", "here", 1);
  d.updateSettings({ fontSize: 99 });
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  const n = DocumentEditorModel.createDocument();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Keep");
  assert.equal(n.block("a").kind, "quote");
  assert.equal(n.comments().length, 1);
  assert.equal(n.settings().fontSize, 32); // clamped
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ blocks: [{ kind: "banner" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.title(), "Keep"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R34 spreadsheet model ----------------
check("sheet: cells, formulas, errors, formats", () => {
  const s = SpreadsheetModel.createSpreadsheet();
  assert.deepEqual(SpreadsheetModel.parseAddress("BC12"),
    { col: 54, row: 11 });
  assert.equal(SpreadsheetModel.formatAddress(54, 11),
    "BC12");
  s.setCell("A1", 2); s.setCell("A2", 3);
  s.setCell("A3", "text");
  s.setCell("B1", "=SUM(A1:A2)*2+IF(A1<A2,10,0)");
  assert.equal(s.getCell("B1").value, 20);
  s.setCell("B2", "=AVERAGE(A1:A3)");
  assert.equal(s.getCell("B2").value, 2.5);
  s.setCell("B3", "=COUNT(A1:A3)+COUNTA(A1:A3)");
  assert.equal(s.getCell("B3").value, 5);
  s.setCell("C1", "=C1+1");
  assert.equal(s.getCell("C1").error, "#CYCLE!");
  s.setCell("C2", "=1/0");
  assert.equal(s.getCell("C2").error, "#DIV/0!");
  s.setCell("C3", "=NOPE(1)");
  assert.equal(s.getCell("C3").error, "#NAME!");
  s.setCell("D1", 0.25);
  s.setCellFormat("D1", "percent");
  assert.equal(s.getCell("D1").display, "25%");
  assert.equal(s.setCell("ZZZ99999", 1).error,
    "bad-address");
  assert.equal(s.stats().errors, 3);
});

check("sheet: copy refs, insert rows, sort, CSV", () => {
  const s = SpreadsheetModel.createSpreadsheet();
  s.setCell("A1", 1); s.setCell("A2", 2);
  s.setCell("B1", "=A1*10");
  s.copyRange("B1", "B2");
  assert.equal(s.getCell("B2").formula, "=A2*10");
  assert.equal(s.getCell("B2").value, 20);
  s.insertRows(0, 1);
  assert.equal(s.getCell("A2").value, 1);
  assert.equal(s.getCell("B2").formula, "=A2*10");
  assert.equal(s.getCell("B3").value, 20);
  s.deleteRows(0, 1);
  assert.equal(s.getCell("B1").value, 10);
  const csv = s.exportCsv();
  const t = SpreadsheetModel.createSpreadsheet();
  t.importCsv('name,score\n"a,b",5\n');
  assert.equal(t.getCell("A2").value, "a,b");
  assert.equal(t.getCell("B2").value, 5);
  assert.ok(csv.includes("10"));
  s.setCell("A5", 3); s.setCell("A6", 1);
  s.sortRange("A5:A6", 0);
  assert.equal(s.getCell("A5").value, 1);
  s.undo();
  assert.equal(s.getCell("A5").value, 3);
});

check("sheet: sheets, snapshot, bad restore rolls back",
  () => {
  const s = SpreadsheetModel.createSpreadsheet(
    { title: "Budget" });
  s.setCell("A1", "=1+2");
  const second = s.addSheet("Data").sheet;
  assert.equal(s.addSheet("data").error, "duplicate-name");
  s.setCell("A1", 42, second.id);
  assert.equal(s.getCell("A1", second.id).value, 42);
  assert.equal(s.requestExport("csv").intent.type,
    "sheet-export");
  const snap = JSON.parse(JSON.stringify(s.snapshot()));
  const n = SpreadsheetModel.createSpreadsheet();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.sheets().length, 2);
  assert.equal(n.getCell("A1",
    n.sheets()[0].id).value, 3);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ sheets: [{ cells:
    { "999,0": { input: "x" } } }] });
  assert.equal(bad.ok, false);
  assert.equal(n.sheets().length, 2); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R35 presentation model ----------------
check("deck: slides, layouts, elements, align", () => {
  const p = PresentationModel.createPresentation(
    { title: "Tok UI" });
  p.addSlide({ id: "two", layout: "title-body",
    title: "Models", body: "pure JS\ndeterministic" });
  assert.equal(p.outline()[1].title, "Models");
  assert.equal(p.slide("two").elements[1].bullets.length, 2);
  const shape = p.addElement("two", { kind: "shape",
    shape: "ellipse", x: 10, y: 10, w: 50, h: 50,
    fill: "#40e0d0" }).element;
  assert.equal(shape.fill, "#40E0D0");
  assert.equal(p.addElement("two",
    { kind: "video" }).error, "bad-kind");
  const other = p.addElement("two", { kind: "text",
    x: 200, y: 90, w: 50, h: 20, text: "x" }).element;
  p.alignElements("two", [shape.id, other.id], "top");
  assert.equal(p.slide("two").elements
    .filter(e => e.id === other.id)[0].y, 10);
  p.setTheme({ accent: "violet" });
  assert.equal(p.setTheme({ accent: "violet" }).error,
    "bad-colour");
  assert.equal(p.stats().slides, 2);
  assert.equal(p.search("deterministic")[0].id, "two");
  assert.equal(p.requestExport("pdf").intent.type,
    "presentation-export");
});

check("deck: presenter skips hidden, timed tick", () => {
  const p = PresentationModel.createPresentation(
    { title: "Deck" });
  p.addSlide({ id: "hidden", layout: "title",
    title: "Secret", hidden: true });
  p.addSlide({ id: "last", layout: "title", title: "End",
    durationMs: 5000, notes: "wrap up" });
  const start = p.startPresenting(0, 1000);
  assert.equal(start.intent.type, "presentation-start");
  assert.equal(start.view.total, 2);
  assert.equal(start.view.next.title, "End");
  const next = p.nextSlide(2000);
  assert.equal(next.view.current.title, "End");
  assert.equal(next.view.notes, "wrap up");
  assert.equal(next.view.isLast, true);
  assert.equal(p.tick(8000).ended, true);
  assert.equal(p.previousSlide(9000).view.current.title,
    "Deck");
  assert.equal(p.goToSlide(1, 9000).error, "bad-index");
  const end = p.endPresenting(11000);
  assert.equal(end.elapsedMs, 10000);
  assert.equal(p.isPresenting(), false);
});

check("deck: snapshot, undo, bad restore rolls back", () => {
  const p = PresentationModel.createPresentation(
    { title: "Keep", size: "4:3" });
  p.addSlide({ id: "a", layout: "blank" });
  p.startPresenting(0, 0);
  const snap = JSON.parse(JSON.stringify(p.snapshot()));
  const n = PresentationModel.createPresentation();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Keep");
  assert.equal(n.size().h, 750);
  assert.equal(n.slides().length, 2);
  assert.equal(n.isPresenting(), false); // never restores
  assert.equal(n.canUndo(), false);
  n.deleteSlide("a");
  assert.equal(n.slides().length, 1);
  n.undo();
  assert.equal(n.slides().length, 2);
  const bad = n.restore({ slides: [{ layout: "nope" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.title(), "Keep");
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R36 drawing/paint model ----------------
check("drawing: layers, strokes, shapes, hit test", () => {
  const r = DrawingPaintModel.createDrawing(
    { w: 800, h: 600 });
  const stroke = r.addStroke({ points: [
    { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 50, y: 50 }],
    colour: "#0339f8", width: 4 }).element;
  assert.equal(stroke.points.length, 2); // deduped
  assert.equal(stroke.colour, "#0339F8");
  const top = r.addLayer({ name: "Ink", opacity: 50,
    blend: "multiply" }).layer;
  const rect = r.addShape({ shape: "rect", x: 10, y: 10,
    w: 100, h: 80, fill: "#40E0D0" }).element;
  const hit = r.selectAt(20, 20);
  assert.equal(hit.selection.elementId, rect.id);
  assert.equal(hit.selection.layerId, top.id);
  const flat = r.flatten();
  assert.equal(flat.elements.length, 2);
  assert.equal(flat.elements[1].effectiveOpacity, 50);
  assert.equal(flat.elements[1].blend, "multiply");
  r.updateLayer(top.id, { visible: false });
  assert.equal(r.flatten().elements.length, 1);
  assert.equal(r.selectAt(20, 20).selection.elementId,
    stroke.id);
  assert.equal(r.addStroke({ points: [] }).error,
    "bad-points");
  assert.equal(r.requestExport("png").intent.type,
    "drawing-export");
});

check("drawing: locked, merge-down, move, palette", () => {
  const r = DrawingPaintModel.createDrawing();
  r.addShape({ id: "box", shape: "rect", x: 0, y: 0,
    w: 10, h: 10 });
  const top = r.addLayer({ name: "Top",
    opacity: 50 }).layer;
  r.addShape({ shape: "ellipse", x: 20, y: 20, w: 10,
    h: 10, opacity: 80 });
  const merged = r.mergeDown(top.id);
  assert.equal(merged.merged, 1);
  assert.equal(r.layers().length, 1);
  assert.equal(r.layer(r.layers()[0].id)
    .elementList[1].opacity, 40); // baked 80 * 50%
  r.moveElement(r.layers()[0].id, "box", 5, 7);
  assert.equal(r.selectAt(6, 8).selection.elementId,
    "box");
  r.updateLayer(r.layers()[0].id, { locked: true });
  assert.equal(r.addStroke({ points: [{ x: 1, y: 1 }] })
    .error, "layer-locked");
  assert.equal(r.deleteLayer(r.layers()[0].id).error,
    "last-layer");
  assert.equal(r.addPaletteColour("#123456").added, true);
  assert.equal(r.addPaletteColour("#123456").added, false);
  assert.equal(r.pickColourAt(6, 8).colour, "#8F00FF");
  r.undo(); // unlock (pick/palette are not undo steps)
  assert.equal(r.layers()[0].locked, false);
});

check("drawing: snapshot, bad restore rolls back", () => {
  const r = DrawingPaintModel.createDrawing(
    { title: "Art", w: 640, h: 480,
      background: "#101014" });
  r.addStroke({ points: [{ x: 1, y: 2 }, { x: 30, y: 40 }],
    tool: "pencil" });
  r.addLayer({ name: "Notes", locked: true });
  const snap = JSON.parse(JSON.stringify(r.snapshot()));
  const n = DrawingPaintModel.createDrawing();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Art");
  assert.equal(n.canvas().background, "#101014");
  assert.equal(n.layers().length, 2);
  assert.equal(n.layers()[1].locked, true);
  assert.equal(n.stats().points, 2);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ layers: [{ blend: "sparkle" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.title(), "Art"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R37 code editor model ----------------
check("code: files, edits, comment, find/replace", () => {
  const e = CodeEditorModel.createEditor();
  const f = e.openFile({ id: "main", path: "src/main.rs",
    text: "fn main() {\n    println!(\"hi\");\n}" }).file;
  assert.equal(f.language, "rust");
  assert.equal(e.openFile({ path: "src/main.rs" })
    .alreadyOpen, true);
  assert.equal(e.openFile({ path: "x.zzz",
    language: "cobol" }).error, "bad-language");
  assert.equal(CodeEditorModel.languageForPath("a.tok"),
    "tok");
  e.setCursor(1, 4);
  e.selectRange(1, 4, 1, 11);
  assert.equal(e.selectionText(), "println");
  e.insertText("eprintln");
  assert.ok(e.file("main").text.includes("eprintln!"));
  e.setCursor(0, 0);
  assert.equal(e.toggleComment().commented, true);
  assert.ok(e.file("main").text.startsWith("// fn main"));
  assert.equal(e.toggleComment().commented, false);
  assert.equal(e.findAll("MAIN").count, 1);
  assert.equal(e.replaceAll("hi", "bright").replaced, 1);
  assert.equal(e.outline()[0].name, "main");
  assert.equal(e.requestFormat().intent.type, "code-format");
  assert.equal(e.requestSave(1000).intent.type, "code-save");
});

check("code: diagnostics, marks, line ops, undo", () => {
  const e = CodeEditorModel.createEditor();
  e.openFile({ id: "a", path: "a.py",
    text: "x = 1\ny = 2\nz = 3" });
  e.setDiagnostics([
    { line: 2, col: 0, severity: "warning",
      message: "unused" },
    { line: 0, col: 0, severity: "error",
      message: "boom", source: "host-lsp" }]);
  assert.equal(e.diagnosticCounts().error, 1);
  assert.equal(e.nextDiagnostic("error").diagnostic.message,
    "boom");
  assert.equal(e.setDiagnostics([{ line: 0,
    severity: "fatal", message: "x" }]).error,
    "bad-severity");
  assert.equal(e.toggleMark("breakpoints", 1).on, true);
  assert.equal(e.toggleMark("breakpoints", 1).on, false);
  e.setCursor(0, 0);
  e.duplicateLine();
  assert.equal(e.file("a").lines, 4);
  e.moveLine(1);
  e.undo();
  assert.equal(e.file("a").lines, 4);
  e.setCursor(0, 0);
  e.indentLines(false);
  assert.ok(e.file("a").text.startsWith("  x = 1"));
  e.indentLines(true);
  assert.ok(e.file("a").text.startsWith("x = 1"));
  e.reportSaved(2000);
  assert.equal(e.stats().dirtyFiles, 0);
});

check("code: snapshot, bad restore rolls back", () => {
  const e = CodeEditorModel.createEditor();
  e.openFile({ id: "a", path: "a.tok",
    text: "fn go() {}" });
  e.toggleMark("bookmarks", 0);
  e.updateSettings({ tabSize: 99, wordWrap: true });
  const snap = JSON.parse(JSON.stringify(e.snapshot()));
  const n = CodeEditorModel.createEditor();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.file("a").language, "tok");
  assert.equal(n.file("a").bookmarks.length, 1);
  assert.equal(n.settings().tabSize, 8); // clamped
  assert.equal(n.settings().wordWrap, true);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ files: [{ path: "b.rs",
    language: "cobol" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.files().length, 1); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R38 database/table model ----------------
check("db: schema, constraints, query, aggregate", () => {
  const d = DatabaseTableModel.createDatabase(
    { name: "club" });
  d.addTable({ id: "users", name: "users", columns: [
    { name: "id", type: "integer", primaryKey: true },
    { name: "name", type: "text", notNull: true },
    { name: "score", type: "real", defaultValue: 0 },
    { name: "joined", type: "date" }] });
  assert.equal(d.insertRow("users",
    { id: 1, name: "Erin", score: 9.5,
      joined: "2026-12-23" }).ok, true);
  d.insertRow("users", { id: 2, name: "Joel", score: 7 });
  assert.equal(d.insertRow("users",
    { id: 1, name: "Dupe" }).error, "duplicate:id");
  assert.equal(d.insertRow("users",
    { id: 3, name: "X", joined: "2026-02-30" }).error,
    "bad-date:joined");
  assert.equal(d.insertRow("users",
    { id: 3, name: "X", nope: 1 }).error,
    "unknown-column:nope");
  const q = d.query("users", { filters: [
    { column: "score", op: "ge", value: 7 }],
    sort: { column: "score", dir: "desc" }, limit: 1 });
  assert.equal(q.total, 2);
  assert.equal(q.rows[0].name, "Erin");
  assert.equal(d.aggregate("users",
    { fn: "avg", column: "score" }).value, 8.25);
  assert.equal(d.requestQuery("SELECT * FROM users")
    .intent.type, "db-query");
  assert.equal(d.requestQuery("DELETE FROM users").error,
    "not-read-only");
  assert.equal(d.requestQuery("SELECT 1; DROP TABLE users")
    .error, "not-read-only");
});

check("db: foreign keys, CSV, transaction rollback", () => {
  const d = DatabaseTableModel.createDatabase();
  d.addTable({ name: "teams", columns: [
    { name: "id", type: "integer", primaryKey: true },
    { name: "name", type: "text", notNull: true }] });
  d.addTable({ name: "players", columns: [
    { name: "id", type: "integer", primaryKey: true },
    { name: "team_id", type: "integer",
      references: { table: "teams", column: "id" } },
    { name: "name", type: "text" }] });
  d.insertRow("teams", { id: 1, name: "Bright" });
  assert.equal(d.insertRow("players",
    { id: 1, team_id: 99, name: "Ghost" }).error,
    "foreign-key:team_id");
  const csv = 'id,name\n2,"Cool, Inc"\n';
  assert.equal(d.importCsv("teams", csv).imported, 1);
  assert.equal(d.rows("teams")[1].name, "Cool, Inc");
  assert.ok(d.exportCsv("teams").csv.includes('"Cool, Inc"'));
  assert.equal(d.importCsv("teams",
    "id,name\n1,Dupe\n").error, "duplicate:id");
  assert.equal(d.rows("teams").length, 2); // atomic
  d.beginTransaction();
  d.insertRow("players", { id: 1, team_id: 1,
    name: "Erin" });
  assert.equal(d.rows("players").length, 1);
  d.rollbackTransaction();
  assert.equal(d.rows("players").length, 0);
  d.beginTransaction();
  d.insertRow("players", { id: 1, team_id: 1,
    name: "Erin" });
  d.commitTransaction();
  d.undo(); // whole transaction is one undo step
  assert.equal(d.rows("players").length, 0);
});

check("db: snapshot, bad restore rolls back", () => {
  const d = DatabaseTableModel.createDatabase(
    { name: "keep" });
  d.addTable({ id: "t", name: "t", columns: [
    { name: "id", type: "integer", primaryKey: true },
    { name: "label", type: "text", unique: true }] });
  d.insertRow("t", { id: 1, label: "one" });
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  const n = DatabaseTableModel.createDatabase();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.name(), "keep");
  assert.equal(n.rows("t").length, 1);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ tables: [{ name: "bad name!",
    columns: [{ name: "id" }] }] });
  assert.equal(bad.ok, false);
  assert.equal(n.name(), "keep"); // rolled back
  assert.equal(n.rows("t").length, 1);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R39 PDF viewer model ----------------
check("pdf: navigation, zoom, outline, search", () => {
  const v = PdfViewerModel.createPdfViewer();
  assert.equal(v.goToPage(0).error, "no-document");
  const opened = v.openDocument(
    { id: "spec", title: "Spec", pageCount: 10,
      pages: [{ w: 612, h: 792, label: "i" }] },
    [{ title: "Intro", page: 0 },
     { title: "Models", page: 4, level: 1 }]);
  assert.equal(opened.intent.type, "pdf-open");
  assert.equal(v.goToLabel("i").page, 0);
  assert.equal(v.goToPage(99).page, 9); // clamped
  assert.equal(v.pageInfo().label, "10");
  v.setViewMode("two-page");
  v.goToPage(4);
  assert.deepEqual(v.visiblePages(), [4, 5]);
  assert.equal(v.nextPage().page, 6);
  assert.equal(v.setFit("fit-width", { w: 1224 }).zoom, 200);
  assert.equal(v.rotate(90).rotation, 90);
  assert.equal(v.rotate(45).error, "bad-rotation");
  v.setPageText(2, "bright and cool models");
  v.setPageText(5, "cool again, bright");
  assert.equal(v.findAll("bright").count, 2);
  assert.equal(v.nextHit().hit.page, 2);
  assert.equal(v.nextHit().hit.page, 5);
  assert.equal(v.outline()[1].title, "Models");
});

check("pdf: annotations, bookmarks, form, intents", () => {
  const v = PdfViewerModel.createPdfViewer();
  v.openDocument({ title: "Form", pageCount: 3 });
  const ann = v.addAnnotation({ kind: "highlight",
    page: 1, rect: { x: 100, y: 200, w: 300, h: 40 },
    colour: "turquoise", quote: "bright" }).annotation;
  assert.equal(ann.rect.w, 300);
  assert.equal(v.addAnnotation({ kind: "note", page: 1,
    rect: { x: 0, y: 0, w: 10, h: 10 } }).error,
    "bad-text");
  assert.equal(v.addAnnotation({ page: 99,
    rect: {} }).error, "bad-page");
  v.updateAnnotation(ann.id, { resolved: true });
  assert.equal(v.stats().unresolved, 0);
  assert.equal(v.toggleBookmark(1, "Key page").bookmarked,
    true);
  assert.equal(v.toggleBookmark(1).bookmarked, false);
  v.setFields([
    { name: "name", kind: "text", required: true },
    { name: "agree", kind: "checkbox" },
    { name: "size", kind: "choice",
      choices: ["s", "m", "l"] }]);
  assert.deepEqual(v.missingRequired(), ["name"]);
  assert.equal(v.setFieldValue("size", "xl").error,
    "bad-choice");
  v.setFieldValue("name", "Erin");
  v.setFieldValue("size", "m");
  assert.equal(v.missingRequired().length, 0);
  assert.equal(v.requestSave(1000).intent.type, "pdf-save");
  assert.equal(v.requestPrint({ copies: 2 })
    .intent.copies, 2);
  assert.equal(v.exportAnnotations().intent.type,
    "pdf-export-annotations");
  v.undo(); // size value
  assert.equal(v.fields()[2].value, null);
});

check("pdf: snapshot, bad restore rolls back", () => {
  const v = PdfViewerModel.createPdfViewer();
  v.openDocument({ title: "Keep", pageCount: 5 });
  v.goToPage(2);
  v.addAnnotation({ id: "a1", kind: "note", page: 2,
    rect: { x: 10, y: 10, w: 50, h: 50 },
    text: "check this" });
  v.toggleBookmark(2);
  v.setPageText(2, "secret search text");
  const snap = JSON.parse(JSON.stringify(v.snapshot()));
  const n = PdfViewerModel.createPdfViewer();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.document().title, "Keep");
  assert.equal(n.page(), 2);
  assert.equal(n.annotations().length, 1);
  assert.equal(n.bookmarks().length, 1);
  assert.equal(n.stats().pagesIndexed, 0); // host re-supplies
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ doc: { title: "X",
    pageCount: 2 }, annotations: [{ kind: "sparkle",
    page: 0, rect: {} }] });
  assert.equal(bad.ok, false);
  assert.equal(n.document().title, "Keep");
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R40 video editor model ----------------
check("video: tracks, clips, overlap, split, trim", () => {
  const v = VideoEditorModel.createVideoEditor(
    { title: "Demo", fps: 30 });
  const asset = v.addAsset({ id: "a1", name: "intro.mp4",
    kind: "video", durationMs: 10000 }).asset;
  const video = v.tracks()[0].id;
  const clip = v.addClip(video, { id: "c1",
    assetId: asset.id, startMs: 0,
    durationMs: 4000 }).clip;
  assert.equal(clip.name, "intro.mp4");
  assert.equal(v.addClip(video, { startMs: 2000,
    durationMs: 1000 }).error, "clip-overlap");
  assert.equal(v.addClip(video, { assetId: "a1",
    startMs: 4000, durationMs: 11000 }).error,
    "past-asset-end");
  const split = v.splitClip("c1", 1500);
  assert.equal(split.left.durationMs, 1500);
  assert.equal(split.right.sourceInMs, 1500);
  assert.equal(v.stats().clips, 2);
  const trimmed = v.trimClip(split.right.id, "end", -500);
  assert.equal(trimmed.clip.durationMs, 2000);
  assert.equal(v.project().durationMs, 3500);
  assert.equal(v.clipsAt(1000)[0].clip.id, "c1");
  assert.equal(v.requestExport("mp4").intent.type,
    "video-export");
  assert.equal(v.requestExport("avi").error, "bad-format");
  v.undo(); // trim
  assert.equal(v.project().durationMs, 4000);
});

check("video: playback tick, range loop, markers, cues",
  () => {
  const v = VideoEditorModel.createVideoEditor();
  const video = v.tracks()[0].id;
  v.addClip(video, { id: "c1", startMs: 0,
    durationMs: 10000 });
  v.setRange(2000, 5000);
  assert.equal(v.setRange(5000, 2000).error, "bad-range");
  v.setLoopRange(true);
  v.seek(2000);
  assert.equal(v.play().intent.type, "video-play");
  const ticked = v.tick(3500); // wraps inside 2s..5s
  assert.equal(ticked.playing, true);
  assert.equal(ticked.playheadMs, 2500);
  v.pause();
  assert.equal(v.tick(1000).playheadMs, 2500);
  const marker = v.addMarker({ atMs: 2000,
    label: "Chapter 1", chapter: true }).marker;
  assert.equal(v.markers(true)[0].id, marker.id);
  assert.equal(v.snap(2150), 2000);
  v.addCue({ startMs: 2000, endMs: 3500,
    text: "bright and cool" });
  assert.equal(v.addCue({ startMs: 3000, endMs: 4000,
    text: "overlap" }).error, "cue-overlap");
  assert.equal(v.cueAt(2500).text, "bright and cool");
  assert.equal(v.reportRenderProgress(50).render.pct, 50);
  assert.equal(v.reportRenderProgress(0, "done")
    .render.pct, 100);
});

check("video: snapshot, bad restore rolls back", () => {
  const v = VideoEditorModel.createVideoEditor(
    { title: "Keep", fps: 24, width: 1280, height: 720 });
  v.addAsset({ id: "a1", name: "song.wav", kind: "audio",
    durationMs: 60000 });
  const audio = v.tracks()[1].id;
  v.addClip(audio, { id: "music", assetId: "a1",
    startMs: 0, durationMs: 30000, volumePct: 80,
    effects: ["denoise"] });
  v.addMarker({ atMs: 0, label: "Start", chapter: true });
  v.play();
  const snap = JSON.parse(JSON.stringify(v.snapshot()));
  const n = VideoEditorModel.createVideoEditor();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Keep");
  assert.equal(n.project().fps, 24);
  assert.equal(n.clip("music").volumePct, 80);
  assert.equal(n.stats().chapters, 1);
  assert.equal(n.isPlaying(), false); // never restores
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ tracks: [{ kind: "video",
    clips: [{ startMs: 0, durationMs: 1000,
      effects: ["sparkle"] }] }] });
  assert.equal(bad.ok, false);
  assert.equal(n.title(), "Keep"); // rolled back
  assert.equal(n.restore(null).ok, false);
});



// ---------------- R41 audio editor model ----------------
check("audio: waveform, normalise, overlap, split", () => {
  const a = AudioEditorModel.createAudioEditor(
    { title: "Song", sampleRate: 48000 });
  assert.equal(a.setProject({ sampleRate: 12345 }).error,
    "bad-sample-rate");
  const track = a.tracks()[0].id;
  const clip = a.addClip(track, { id: "c1", startMs: 0,
    durationMs: 4000, peaks: [100, 500, 900, 200],
    fadeInMs: 1000 }).clip;
  assert.equal(clip.peaks.length, 4);
  assert.equal(a.addClip(track, { startMs: 2000,
    durationMs: 1000 }).error, "clip-overlap");
  assert.equal(a.addClip(track, { startMs: 4000,
    durationMs: 1000, peaks: ["loud"] }).error,
    "bad-peaks");
  assert.equal(a.addClip(track, { startMs: 4000,
    durationMs: 1000, fadeInMs: 900, fadeOutMs: 200 })
    .error, "bad-fade");
  // Fade envelope halves the first bucket centre.
  assert.deepEqual(a.waveform("c1", 4), [50, 500, 900, 200]);
  assert.equal(a.peakLevel("c1").rawPermille, 900);
  const norm = a.normaliseClip("c1", 891);
  assert.equal(norm.gainPct, 99);
  assert.equal(norm.effectivePermille, 891);
  assert.equal(a.mixPeak().clipping, false);
  const split = a.splitClip("c1", 2000);
  assert.deepEqual(split.left.peaks, [100, 500]);
  assert.deepEqual(split.right.peaks, [900, 200]);
  assert.equal(split.right.fadeInMs, 0);
  assert.equal(a.requestExport("wav").intent.type,
    "audio-export");
  assert.equal(a.requestExport("midi").error, "bad-format");
  a.undo(); // split
  assert.equal(a.stats().clips, 1);
});

check("audio: solo/mute mix, selection loop, record seam",
  () => {
  const a = AudioEditorModel.createAudioEditor();
  const t1 = a.tracks()[0].id;
  const t2 = a.addTrack({ name: "Vox" }).track.id;
  a.addClip(t1, { id: "music", startMs: 0,
    durationMs: 10000, peaks: [1200 - 200], gainPct: 150 });
  a.addClip(t2, { id: "vox", startMs: 0,
    durationMs: 10000, peaks: [500] });
  assert.equal(a.mixPeak().clipping, true); // 1000*1.5
  a.updateTrack(t2, { solo: true });
  assert.equal(a.mixPeak().effectivePermille, 500);
  assert.equal(a.clipsAt(100).length, 1);
  a.setSelection(2000, 5000);
  assert.equal(a.setSelection(5000, 2000).error,
    "bad-selection");
  a.setLoopSelection(true);
  a.seek(2000);
  assert.equal(a.play().intent.type, "audio-play");
  const ticked = a.tick(3500); // wraps inside 2s..5s
  assert.equal(ticked.playheadMs, 2500);
  a.pause();
  a.addLabel({ startMs: 2000, endMs: 5000, text: "chorus" });
  assert.equal(a.labelsAt(3000)[0].text, "chorus");
  assert.equal(a.reportLevel(1100).level.clipping, true);
  const rec = a.requestRecord(t2, 1000);
  assert.equal(rec.intent.type, "audio-record");
  assert.equal(a.requestRecord(t2, 1000).error,
    "already-recording");
  const landed = a.reportRecorded({ startMs: 10000,
    durationMs: 2000, peaks: [10, 20] });
  assert.equal(landed.ok, true);
  assert.equal(landed.clip.name, "Recording");
  assert.equal(a.isRecording(), false);
});

check("audio: snapshot, bad restore rolls back", () => {
  const a = AudioEditorModel.createAudioEditor(
    { title: "Keep", channels: 1, bitDepth: 16 });
  const track = a.tracks()[0].id;
  a.addClip(track, { id: "c1", startMs: 0,
    durationMs: 3000, peaks: [100, 200, 300],
    effects: ["reverb"] });
  a.addMarker({ atMs: 1000, label: "verse" });
  a.play();
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  const n = AudioEditorModel.createAudioEditor();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Keep");
  assert.equal(n.project().channels, 1);
  assert.deepEqual(n.clip("c1").peaks, [100, 200, 300]);
  assert.equal(n.isPlaying(), false); // never restores
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ tracks: [{ clips: [
    { startMs: 0, durationMs: 1000,
      effects: ["sparkle"] }] }] });
  assert.equal(bad.ok, false);
  assert.equal(n.title(), "Keep"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R42 3D scene editor model ----------------
check("scene: hierarchy, world transform, cycle refusal",
  () => {
  const s = SceneEditorModel.createSceneEditor(
    { title: "Room" });
  s.addObject({ id: "root", kind: "group",
    position: { x: 1, y: 0, z: 0 },
    scale: { x: 2, y: 1, z: 1 } });
  const box = s.addObject({ id: "box", kind: "box",
    parentId: "root", position: { x: 2, y: 1, z: 0 },
    material: { colour: "#40e0d0", opacityPct: 80 } })
    .object;
  assert.equal(box.material.colour, "#40E0D0");
  assert.equal(box.depth, 1);
  const world = s.worldTransform("box");
  assert.equal(world.position.x, 5); // 1 + 2*2
  assert.equal(world.scale.x, 2);
  assert.equal(s.addObject({ kind: "dragon" }).error,
    "bad-kind");
  assert.equal(s.addObject({ kind: "box",
    scale: { x: 0, y: 1, z: 1 } }).error, "bad-scale");
  assert.equal(s.addObject({ kind: "box",
    parentId: "ghost" }).error, "unknown-parent");
  assert.equal(s.reparent("root", "box").error,
    "parent-cycle");
  assert.equal(s.bounds().max.x, 6); // 5 + radius .5*2
  const dupe = s.duplicateObject("root");
  assert.equal(dupe.copied, 2); // subtree
  assert.equal(s.stats().objects, 4);
  assert.equal(s.deleteObject(dupe.object.id).error,
    "needs-confirm");
  assert.equal(s.deleteObject(dupe.object.id, true)
    .deleted, 2);
  s.undo(); // delete
  assert.equal(s.stats().objects, 4);
});

check("scene: selection snap, camera, keyframes", () => {
  const s = SceneEditorModel.createSceneEditor(
    { gridSize: 0.5, angleSnapDeg: 15 });
  s.addObject({ id: "a", kind: "sphere",
    position: { x: 0.2, y: 0, z: 0 } });
  s.addObject({ id: "b", kind: "light",
    light: { kind: "point", intensityPct: 200 } });
  assert.equal(s.object("b").light.intensityPct, 200);
  s.select("a");
  const moved = s.transformSelection(
    { move: { x: 0.4, y: 0, z: 0 },
      rotate: { x: 0, y: 20, z: 0 } });
  assert.equal(moved.objects[0].position.x, 0.5); // snapped
  assert.equal(moved.objects[0].rotation.y, 15); // snapped
  const before = s.cameraDistance();
  s.orbitCamera(90, 0);
  assert.equal(Math.abs(s.cameraDistance() - before) < 0.01,
    true);
  s.zoomCamera(2);
  assert.equal(Math.abs(s.cameraDistance() - before / 2)
    < 0.01, true);
  assert.equal(s.setCamera({ fovDeg: 999 }).error,
    "bad-fov");
  s.addKeyframe("a", "position",
    { atMs: 0, value: { x: 0, y: 0, z: 0 } });
  s.addKeyframe("a", "position",
    { atMs: 1000, value: { x: 10, y: 0, z: 0 } });
  assert.equal(s.sampleAt("a", 500).position.x, 5);
  assert.equal(s.addKeyframe("a", "colour",
    { atMs: 0 }).error, "bad-property");
  s.seek(0); s.play();
  assert.equal(s.tick(25000).playheadMs, 5000); // loop 10s
  assert.equal(s.requestExport("gltf").intent.type,
    "scene-export");
  assert.equal(s.requestExport("blend").error,
    "bad-format");
  const imported = s.reportImported([
    { id: "imp", kind: "mesh", meshRef: "chair.glb" }]);
  assert.equal(imported.imported, 1);
  assert.equal(s.reportImported([
    { id: "bad", kind: "mesh", parentId: "ghost" }])
    .error, "unknown-parent");
  assert.equal(s.object("bad"), null); // atomic
});

check("scene: snapshot, bad restore rolls back", () => {
  const s = SceneEditorModel.createSceneEditor(
    { title: "Keep", background: "#101014" });
  s.addObject({ id: "root", kind: "group" });
  s.addObject({ id: "kid", kind: "cone",
    parentId: "root" });
  s.addKeyframe("kid", "rotation",
    { atMs: 0, value: { x: 0, y: 0, z: 0 } });
  s.select("kid");
  const snap = JSON.parse(JSON.stringify(s.snapshot()));
  const n = SceneEditorModel.createSceneEditor();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.title(), "Keep");
  assert.equal(n.object("kid").depth, 1);
  assert.deepEqual(n.selection(), ["kid"]);
  assert.equal(n.keyframes("kid").rotation.length, 1);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ objects: [
    { id: "x", kind: "box", parentId: "y" },
    { id: "y", kind: "box", parentId: "x" }] });
  assert.equal(bad.ok, false); // parent cycle
  assert.equal(n.title(), "Keep"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R43 chat/social feed model ----------------
check("chat: channels, post queue, feed, mentions", () => {
  const c = ChatFeedModel.createChatFeed({ self: "erin" });
  const chan = c.createChannel({ id: "general",
    name: "general" });
  assert.equal(chan.channel.role, "owner");
  assert.equal(chan.intent.type, "chat-channel-create");
  c.addMember("general", { handle: "joel" });
  assert.equal(c.addMember("general", { handle: "joel" })
    .error, "already-member");
  const mine = c.post({ channelId: "general",
    text: "hi @joel #bright" }, 1000);
  assert.equal(mine.intent.type, "chat-send");
  assert.equal(mine.post.sendState, "queued");
  assert.deepEqual(mine.post.hashtags, ["bright"]);
  const theirs = c.receivePost({ id: "p2",
    channelId: "general", author: "joel",
    text: "yo @erin", atMs: 2000,
    replyTo: mine.post.id }, 2000);
  assert.equal(theirs.mention, true);
  assert.equal(c.unreadTotal(), 1);
  assert.equal(c.mentions().length, 1);
  assert.equal(c.thread(mine.post.id).length, 2);
  assert.equal(c.feed({ hashtag: "bright" }).total, 1);
  c.markRead("general");
  assert.equal(c.unreadTotal(), 0);
  c.reportSendResult(mine.post.id, false);
  assert.equal(c.retrySend(mine.post.id).intent.type,
    "chat-send");
  c.reportSendResult(mine.post.id, true);
  assert.equal(c.postById(mine.post.id).sendState, "sent");
  assert.equal(c.post({ channelId: "ghost", text: "x" },
    3000).error, "unknown-channel");
  assert.equal(c.post({ text: "   " }, 3000).error,
    "empty-post");
});

check("chat: reactions, poll, moderation, presence", () => {
  const c = ChatFeedModel.createChatFeed({ self: "erin" });
  c.createChannel({ id: "general", name: "general" });
  c.addMember("general", { handle: "joel" });
  const poll = c.post({ channelId: "general",
    text: "ship it?", poll: { options: ["yes", "no"] } },
    1000).post;
  c.vote(poll.id, 0, 2000);
  assert.equal(c.pollResults(poll.id).options[0].pct, 100);
  c.vote(poll.id, 1, 3000); // single-choice moves vote
  assert.equal(c.pollResults(poll.id).totalVotes, 1);
  assert.equal(c.pollResults(poll.id).options[1].votes, 1);
  assert.equal(c.toggleLike(poll.id).likeCount, 1);
  assert.equal(c.react(poll.id, "celebrate")
    .reactionCounts.celebrate, 1);
  assert.equal(c.react(poll.id, "sparkle").error,
    "bad-reaction");
  const spam = c.receivePost({ id: "spam",
    channelId: "general", author: "joel",
    text: "buy stuff", atMs: 4000 }, 4000).post;
  const report = c.reportPost(spam.id, "spam", 5000)
    .report;
  c.resolveReport(report.id, "hide");
  assert.equal(c.feed({ channelId: "general" }).total, 1);
  assert.equal(c.feed({ channelId: "general",
    includeHidden: true }).total, 2);
  c.setBlockedAuthor("joel", true);
  assert.equal(c.feed({ channelId: "general",
    includeHidden: true }).total, 1); // blocked filtered
  c.setBlockedAuthor("joel", false);
  c.reportTyping("general", "joel", 6000, 5000);
  assert.deepEqual(c.typing("general", 7000), ["joel"]);
  assert.deepEqual(c.typing("general", 12000), []); // expired
  c.setPresence("joel", "away", 12000, 5000);
  assert.equal(c.presenceOf("joel", 13000), "away");
  assert.equal(c.presenceOf("joel", 18000), "offline");
  c.setDraft("general", "draft text");
  assert.equal(c.draft("general"), "draft text");
  c.post({ channelId: "general", text: "sent" }, 19000);
  assert.equal(c.draft("general"), ""); // cleared on post
});

check("chat: snapshot, queued restores failed, rollback",
  () => {
  const c = ChatFeedModel.createChatFeed({ self: "erin" });
  c.createChannel({ id: "general", name: "general" });
  const mine = c.post({ channelId: "general",
    text: "keep me" }, 1000).post;
  c.receivePost({ id: "p2", channelId: "general",
    author: "joel", text: "reply", atMs: 2000,
    replyTo: mine.id }, 2000);
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  const n = ChatFeedModel.createChatFeed({ self: "erin" });
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.feed({ channelId: "general" }).total, 2);
  // In-flight send never restores as queued.
  assert.equal(n.postById(mine.id).sendState, "failed");
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ channels: [], posts: [
    { id: "x", author: "joel", text: "hi",
      channelId: "ghost" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.feed({ channelId: "general" }).total, 2);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R44 password vault model ----------------
check("vault: locked gate, metadata, secret refusal", () => {
  const v = PasswordVaultModel.createPasswordVault(
    { name: "Erin vault" });
  assert.equal(v.isLocked(), true);
  assert.equal(v.addEntry({ title: "GitHub" }, 0).error,
    "vault-locked");
  assert.equal(v.requestUnlock(0).intent.type,
    "vault-unlock");
  v.reportUnlocked(0);
  const folder = v.addFolder({ id: "dev", name: "Dev" }, 0)
    .folder;
  const added = v.addEntry({ id: "gh", title: "GitHub",
    origin: "github.com", username: "erin",
    folderId: folder.id, tags: ["Code"],
    strengthScore: 30, reused: true }, 1000);
  assert.equal(added.entry.origin, "https://github.com");
  assert.equal(added.entry.strength, "weak");
  assert.deepEqual(added.entry.tags, ["code"]);
  // Secrets are refused, never stripped-and-stored.
  assert.equal(v.addEntry({ title: "Bad",
    password: "hunter2" }, 1000).error,
    "secret-field-refused:password");
  assert.equal(v.updateEntry("gh",
    { totpSeed: "abc" }, 1000).error,
    "secret-field-refused:totpSeed");
  assert.equal(v.importMetadata([
    { title: "Ok" }, { title: "Bad", secret: "x" }], 1000)
    .error, "secret-field-refused:secret");
  assert.equal(v.stats(1000).entries, 1); // atomic import
  assert.equal(JSON.stringify(v.snapshot())
    .indexOf("hunter2"), -1);
  assert.equal(v.entries({ search: "git" }, 1000).total, 1);
  const health = v.health(1000);
  assert.deepEqual(health.weak, ["gh"]);
  assert.deepEqual(health.reused, ["gh"]);
  assert.equal(health.score, 0);
});

check("vault: secret intents, auto-lock, backoff", () => {
  const v = PasswordVaultModel.createPasswordVault(
    { autoLockMs: 60000, clipboardClearMs: 15000 });
  v.reportUnlocked(0);
  v.addEntry({ id: "gh", title: "GitHub",
    username: "erin" }, 0);
  const copy = v.requestCopy("gh", "password", 1000);
  assert.equal(copy.intent.type, "vault-copy");
  assert.equal(copy.intent.clearAfterMs, 15000);
  assert.equal(copy.value, undefined); // intent only
  assert.equal(v.requestCopy("gh", "username", 1000).value,
    "erin");
  assert.equal(v.requestReveal("gh", "totp", 1000)
    .intent.type, "vault-reveal");
  const gen = v.requestGenerate({ length: 24,
    entryId: "gh" }, 1000);
  assert.equal(gen.intent.type, "vault-generate");
  assert.equal(gen.intent.length, 24);
  assert.equal(v.requestGenerate({ length: 4,
    lower: false, upper: false, digits: false,
    symbols: false }, 1000).error, "bad-policy");
  const changed = v.reportSecretChanged("gh",
    { strengthScore: 95, reused: false, hasTotp: true },
    2000);
  assert.equal(changed.entry.strength, "excellent");
  assert.equal(changed.entry.passwordChangedMs, 2000);
  assert.equal(v.auditLog().some((a) =>
    a.action === "copy-requested"), true);
  // Activity at 1000/2000 pushed expiry to 62000.
  assert.equal(v.tick(61000).locked, false);
  const ticked = v.tick(63000);
  assert.equal(ticked.autoLocked, true);
  assert.equal(v.requestCopy("gh", "password", 63000)
    .error, "vault-locked");
  v.reportUnlockFailed(64000);
  v.reportUnlockFailed(64000);
  const third = v.reportUnlockFailed(64000);
  assert.equal(third.lockedUntilMs, 65000); // backoff
  assert.equal(v.requestUnlock(64500).error,
    "unlock-backoff");
  assert.equal(v.requestUnlock(66000).ok, true);
});

check("vault: snapshot restores locked, bad rolls back",
  () => {
  const v = PasswordVaultModel.createPasswordVault(
    { name: "Keep" });
  v.reportUnlocked(0);
  v.addFolder({ id: "dev", name: "Dev" }, 0);
  v.addEntry({ id: "gh", title: "GitHub",
    folderId: "dev", favourite: true }, 1000);
  const snap = JSON.parse(JSON.stringify(v.snapshot()));
  assert.equal(snap.locked, undefined); // no session saved
  const n = PasswordVaultModel.createPasswordVault();
  const restored = n.restore(snap, 2000);
  assert.equal(restored.ok, true);
  assert.equal(restored.locked, true); // always locked
  assert.equal(n.isLocked(), true);
  assert.equal(n.entry("gh", 2000).title, "GitHub");
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ folders: [], entries: [
    { id: "x", title: "Bad", password: "hunter2" }] },
    3000);
  assert.equal(bad.ok, false);
  assert.equal(n.entry("gh", 3000).title, "GitHub");
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("hunter2"), -1);
  assert.equal(n.restore(null).ok, false);
  // Trash-first delete, once unlocked again.
  n.reportUnlocked(4000);
  assert.equal(n.deleteEntry("gh", true, 4000).error,
    "trash-first");
  n.trashEntry("gh", 4000);
  assert.equal(n.deleteEntry("gh", true, 4000)
    .intent.type, "vault-entry-delete");
  n.undo();
  assert.equal(n.entry("gh", 4000).trashed, true);
});

// ---------------- R45 file manager dual-pane ----------------
check("files: dual panes, tabs, listing, selection", () => {
  const f = FileManagerModel.createFileManager({
    root: "/home/erin", leftPath: "/home/erin/docs",
    rightPath: "/home/erin/backup" });
  assert.equal(f.navigate("left", "/etc").error, "bad-path");
  const nav = f.navigate("left", "/home/erin/docs");
  assert.equal(nav.intent.type, "file-list");
  assert.equal(f.reportListing("left", [
    { name: "b.txt", kind: "file", sizeBytes: 20,
      modifiedMs: 2000, mime: "text/plain" },
    { name: "src", kind: "dir" },
    { name: "a.txt", kind: "file", sizeBytes: 10,
      modifiedMs: 1000 },
    { name: ".hidden", kind: "file", sizeBytes: 1 },
  ], 3000, nav.intent.requestId).ok, true);
  // Dirs first, hidden filtered, name order.
  assert.deepEqual(f.pane("left").current.entries
    .map((e) => e.name), ["src", "a.txt", "b.txt"]);
  assert.equal(f.reportListing("left", [
    { name: "x", kind: "file" },
    { name: "x", kind: "file" }], 3000).error,
    "duplicate-name:1");
  assert.equal(f.pane("left").current.total, 4); // atomic
  f.select("left", "a.txt");
  f.select("left", "b.txt", "range");
  assert.deepEqual(f.selection("left").map((e) => e.name),
    ["a.txt", "b.txt"]);
  assert.equal(f.pane("left").current.selectedBytes, 30);
  f.moveCursor("left", -1, true);
  assert.deepEqual(f.pane("left").current.selection,
    ["a.txt"]);
  f.setSearch("left", "b.t");
  assert.equal(f.pane("left").current.visible, 1);
  f.setSearch("left", "");
  const tab = f.addTab("right", "/home/erin/photos");
  assert.equal(tab.intent.type, "file-list");
  assert.equal(f.pane("right").tabs.length, 2);
  assert.equal(f.closeTab("right", tab.tabId).ok, true);
  f.addBookmark({ id: "docs", name: "Docs",
    path: "/home/erin/docs" });
  assert.equal(f.addBookmark({ path: "/home/erin/docs" })
    .error, "already-bookmarked");
  f.reportPlaces([{ id: "usb", name: "USB",
    path: "/home/erin/backup", kind: "removable",
    totalBytes: 1000, freeBytes: 250 }]);
  assert.equal(f.places()[0].usedPct, 75);
});

check("files: transfer conflicts, trash, rename, swap", () => {
  const f = FileManagerModel.createFileManager({
    root: "/home/erin", leftPath: "/home/erin/docs",
    rightPath: "/home/erin/backup" });
  f.reportListing("left", [
    { name: "a.txt", kind: "file", sizeBytes: 10 },
    { name: "sub", kind: "dir" }], 1000);
  f.reportListing("right", [
    { name: "a.txt", kind: "file", sizeBytes: 5 }], 1000);
  f.setActivePane("left");
  f.select("left", "a.txt");
  const blocked = f.requestTransfer("copy");
  assert.equal(blocked.blocked, true); // policy fail
  assert.deepEqual(blocked.conflicts,
    ["/home/erin/backup/a.txt"]);
  assert.equal(f.requestTransfer("move",
    { policy: "rename" }).intent.type, "file-move");
  assert.equal(f.requestTrash().error, "confirm-required");
  assert.equal(f.requestTrash({ confirmed: true })
    .intent.type, "file-trash");
  assert.equal(f.requestRename("a.txt", "sub").error,
    "name-exists");
  assert.equal(f.requestRename("a.txt", "c.txt")
    .intent.dst, "/home/erin/docs/c.txt");
  assert.equal(f.requestNewFolder("bad/name").error,
    "bad-name");
  assert.equal(f.openEntry("left", "sub").intent.type,
    "file-list");
  f.goBack("left");
  assert.equal(f.pane("left").current.path,
    "/home/erin/docs");
  const swapped = f.swapPanes();
  assert.equal(swapped.leftPath, "/home/erin/backup");
  assert.equal(f.activePane(), "right");
  const ops = f.reportOperation(
    { type: "file-copy", ok: true }, 2000);
  assert.equal(ops.intents.length, 2); // re-list both
  assert.equal(f.pane("left").current.stale, true);
});

check("files: snapshot stale restore, bad rolls back", () => {
  const f = FileManagerModel.createFileManager({
    root: "/home/erin", leftPath: "/home/erin/docs",
    rightPath: "/home/erin/backup" });
  f.reportListing("left", [
    { name: "a.txt", kind: "file", sizeBytes: 10 }], 1000);
  f.select("left", "a.txt");
  f.addBookmark({ id: "docs", path: "/home/erin/docs" });
  f.navigate("right", "/home/erin/photos"); // loading
  const snap = JSON.parse(JSON.stringify(f.snapshot()));
  const n = FileManagerModel.createFileManager(
    { root: "/home/erin" });
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.pane("left").current.path,
    "/home/erin/docs");
  assert.deepEqual(n.pane("left").current.selection,
    ["a.txt"]);
  // Loading never restores as loading.
  assert.equal(n.pane("right").current.loading, false);
  assert.equal(n.pane("right").current.stale, true);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ panes: {
    left: { tabs: [{ path: "/etc" }] },
    right: { tabs: [{ path: "/home/erin" }] } } });
  assert.equal(bad.ok, false);
  assert.equal(n.pane("left").current.path,
    "/home/erin/docs"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R46 system monitor ----------------
check("monitor: samples, rates, series, alerts", () => {
  const m = SystemMonitorModel.createSystemMonitor(
    { selfPid: 42, thresholds: { cpuPct: 90,
      cooldownMs: 0 } });
  const first = m.reportSample({ atMs: 1000,
    cpu: { perCore: [95, 85] }, loadAvg: [3, 2, 1],
    memory: { totalBytes: 1000, usedBytes: 950 },
    swap: { totalBytes: 100, usedBytes: 10 },
    disks: [{ mount: "/", totalBytes: 100,
      usedBytes: 95 }],
    network: [{ name: "eth0", rxBytes: 1000,
      txBytes: 500 }],
    battery: { pct: 10, state: "discharging" },
    temperatures: [{ label: "cpu", celsius: 70 }] });
  assert.equal(first.sample.cpuPct, 90);
  assert.deepEqual(first.alertsFired.map((a) => a.kind)
    .sort(), ["battery", "cpu", "disk", "memory"]);
  const second = m.reportSample({ atMs: 2000,
    cpu: { totalPct: 50 },
    memory: { totalBytes: 1000, usedBytes: 500 },
    disks: [{ mount: "/", totalBytes: 100,
      usedBytes: 50 }],
    battery: { pct: 50, state: "charging" },
    network: [{ name: "eth0", rxBytes: 3000,
      txBytes: 1500 }] });
  assert.equal(second.sample.netRxBps, 2000);
  assert.equal(second.sample.netTxBps, 1000);
  assert.equal(m.alerts().length, 0); // hysteresis clear
  assert.equal(m.reportSample({ atMs: 2000 }).error,
    "out-of-order");
  const reset = m.reportSample({ atMs: 3000,
    cpu: { totalPct: 10 },
    network: [{ name: "eth0", rxBytes: 10,
      txBytes: 10 }] });
  assert.equal(reset.sample.network[0].counterReset, true);
  assert.equal(reset.sample.netRxBps, 0); // never negative
  const series = m.series("cpuPct");
  assert.equal(series.peak, 90);
  assert.equal(series.points.length, 3);
  assert.equal(m.series("bogus").error, "bad-metric");
});

check("monitor: processes, tree, protected actions", () => {
  const m = SystemMonitorModel.createSystemMonitor(
    { selfPid: 42 });
  m.reportSample({ atMs: 1000, cpu: { totalPct: 50 },
    memory: { totalBytes: 10000, usedBytes: 5000 } });
  m.reportProcesses([
    { pid: 1, name: "init", cpuPct: 1, memBytes: 100 },
    { pid: 42, ppid: 1, name: "shell", cpuPct: 5,
      memBytes: 500 },
    { pid: 7, ppid: 1, name: "hog", user: "erin",
      cpuPct: 80, memBytes: 4000, threads: 8 },
    { pid: 8, ppid: 7, name: "hog-worker", cpuPct: 20,
      memBytes: 1000, state: "stopped" },
  ], 1000);
  assert.equal(m.processes({ sort: "cpu" })
    .processes[0].name, "hog");
  assert.equal(m.process(7).memPct, 40);
  assert.equal(m.processTree(1)[0].childrenList.length, 2);
  assert.equal(m.topConsumers(1).byMemory[0].pid, 7);
  assert.equal(m.requestProcessAction(1, "terminate")
    .error, "protected-process");
  assert.equal(m.requestProcessAction(42, "kill",
    { confirmed: true }).error, "protected-process");
  assert.equal(m.requestProcessAction(7, "kill").error,
    "confirm-required");
  assert.equal(m.requestProcessAction(7, "renice",
    { nice: 99 }).error, "bad-nice");
  assert.equal(m.requestProcessAction(8, "resume")
    .intent.type, "process-resume");
  m.reportProcessAction(8, true);
  assert.equal(m.process(8).state, "sleeping");
  assert.equal(m.requestProcessAction(7, "terminate")
    .intent.type, "process-terminate");
  assert.equal(m.requestProcessAction(7, "kill",
    { confirmed: true }).error, "action-pending");
  m.reportProcessAction(7, true);
  assert.equal(m.process(7), null);
  m.reportServices([
    { id: "net", name: "Network", state: "running",
      enabled: true },
    { id: "print", name: "Printing", state: "failed" },
  ], 1000);
  assert.equal(m.services({ failedOnly: true }).total, 1);
  assert.equal(m.requestServiceAction("net", "stop")
    .error, "confirm-required");
  assert.equal(m.requestServiceAction("print", "restart")
    .intent.type, "service-restart");
  m.reportServiceAction("print", true, "running", 2000);
  assert.equal(m.services().services
    .find((s) => s.id === "print").restarts, 1);
});

check("monitor: snapshot restores stale, bad rolls back",
  () => {
  const m = SystemMonitorModel.createSystemMonitor();
  m.reportSample({ atMs: 1000, cpu: { totalPct: 95 },
    memory: { totalBytes: 100, usedBytes: 10 } });
  m.reportProcesses([{ pid: 7, name: "hog" }], 1000);
  m.pinProcess("hog", true);
  m.requestProcessAction(7, "terminate");
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = SystemMonitorModel.createSystemMonitor();
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.latest().cpuPct, 95);
  assert.equal(n.health().stale, true); // history, not live
  assert.deepEqual(n.pinned(), ["hog"]);
  assert.equal(n.process(7).pendingAction, null);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ samples: [], processes: [
    { pid: 7, name: "a" }, { pid: 7, name: "b" }],
    services: [] });
  assert.equal(bad.ok, false);
  assert.equal(n.process(7).name, "hog"); // rolled back
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R47 network / wifi / vpn ----------------
check("network: interfaces, default route, usage", () => {
  const n = NetworkWifiVpnModel.createNetwork();
  n.reportInterfaces([
    { id: "wlan0", kind: "wifi", state: "connected",
      ssid: "Bright", ips: ["192.168.1.5/24"],
      gateway: "192.168.1.1", dns: ["1.1.1.1"],
      signalPct: 82, metric: 50,
      rxBytes: 1000, txBytes: 500 },
    { id: "eth0", kind: "ethernet", state: "connected",
      ips: ["10.0.0.2/24"], metric: 10,
      rxBytes: 0, txBytes: 0 },
    { id: "lo", kind: "loopback", state: "connected",
      ips: ["127.0.0.1/8"], metric: 0,
      rxBytes: 9999, txBytes: 9999 },
  ], 1000);
  assert.equal(n.defaultInterface().id, "eth0");
  assert.equal(n.connectivity().state, "online");
  assert.equal(n.interfaceById("wlan0").bars, 4);
  n.reportInterfaces([
    { id: "wlan0", kind: "wifi", state: "connected",
      ssid: "Bright", metric: 50,
      rxBytes: 3000, txBytes: 1500 },
    { id: "eth0", kind: "ethernet", state: "connected",
      metric: 10, rxBytes: 2000, txBytes: 1000 },
  ], 2000);
  assert.equal(n.interfaceById("wlan0").rxBps, 2000);
  assert.deepEqual(n.usage(), { samples: 2,
    rxBytes: 4000, txBytes: 2000, resets: 0,
    fromMs: 1000, toMs: 2000 });
  assert.equal(n.reportInterfaces([
    { id: "bad", kind: "wifi", ips: ["999.1.1.1/24"] }],
    3000).error, "bad-ips:0");
  n.reportConnectivity("captive-portal",
    { captivePortalUrl: "http://portal.example/" });
  assert.equal(n.connectivity().state, "captive-portal");
  assert.equal(n.setSettings({ dnsMode: "manual",
    dnsServers: ["9.9.9.9"] }).intent.type,
    "network-settings");
  assert.equal(n.setSettings({ dnsServers: ["nope"] })
    .error, "bad-dns");
});

check("network: wifi saved/scan, secret refusal", () => {
  const n = NetworkWifiVpnModel.createNetwork();
  assert.equal(n.addSavedNetwork(
    { ssid: "Bad", password: "hunter2" }).error,
    "secret-field-refused:password");
  n.addSavedNetwork({ id: "home", ssid: "Bright",
    security: "wpa3", priority: 10 }, 0);
  n.reportScan([
    { ssid: "Bright", security: "wpa3", signalPct: 60,
      band: "2.4", channel: 6,
      bssid: "aa:bb:cc:dd:ee:01" },
    { ssid: "Bright", security: "wpa3", signalPct: 85,
      band: "5", channel: 36,
      bssid: "aa:bb:cc:dd:ee:02" },
    { ssid: "Cafe", security: "open", signalPct: 40 },
  ], 1000);
  const results = n.scanResults();
  assert.equal(results[0].ssid, "Bright");
  assert.equal(results[0].accessPoints, 2);
  assert.equal(results[0].saved, true);
  const connect = n.requestConnectWifi("home");
  assert.equal(connect.intent.type, "wifi-connect");
  assert.equal(connect.intent.needsCredential, false);
  assert.equal(JSON.stringify(connect)
    .indexOf("hunter2"), -1);
  assert.equal(n.requestConnectWifi("Cafe")
    .intent.needsCredential, false); // open network
  n.reportWifiResult("Bright", true, null, 2000);
  assert.equal(n.savedNetworks()[0].lastConnectedMs, 2000);
  assert.equal(n.requestForgetNetwork("home").error,
    "confirm-required");
  assert.equal(n.requestForgetNetwork("home",
    { confirmed: true }).intent.type, "wifi-forget");
  n.setSettings({ airplaneMode: true });
  assert.equal(n.requestScan().error, "wifi-disabled");
  assert.equal(n.connectivity().state, "offline");
});

check("network: vpn kill switch, snapshot disconnected",
  () => {
  const n = NetworkWifiVpnModel.createNetwork();
  n.reportInterfaces([
    { id: "eth0", kind: "ethernet", state: "connected",
      metric: 10, rxBytes: 0, txBytes: 0 }], 1000);
  assert.equal(n.addVpn({ name: "Bad",
    privateKey: "abc" }).error,
    "secret-field-refused:privateKey");
  n.addVpn({ id: "wg", name: "Home",
    protocol: "wireguard", endpoint: "vpn.example.com",
    killSwitch: true, routes: ["10.0.0.0/8"],
    dns: ["10.0.0.1"] }, 0);
  assert.equal(n.defaultInterface().id, "eth0");
  assert.equal(n.requestVpnConnect("wg").intent.type,
    "vpn-connect");
  // Kill switch: no default route while tunnel is down.
  assert.equal(n.defaultInterface(), null);
  n.reportVpnState("wg", "connected",
    { rxBytes: 100, txBytes: 50 }, 2000);
  assert.equal(n.vpns(3000)[0].handshakeAgeMs, 1000);
  assert.equal(n.updateVpn("wg", { name: "X" }).error,
    "vpn-active");
  assert.equal(n.requestDiagnostic("ping",
    "example.com").intent.type, "network-diagnostic");
  assert.equal(n.requestDiagnostic("ping", "bad host!")
    .error, "bad-target");
  n.reportDiagnostic("ping", "example.com",
    { ok: true, latencyMs: 12 }, 3000);
  assert.equal(n.diagnostics()[0].latencyMs, 12);
  const snap = JSON.parse(JSON.stringify(n.snapshot()));
  const m = NetworkWifiVpnModel.createNetwork();
  assert.equal(m.restore(snap, 4000).ok, true);
  assert.equal(m.vpns()[0].state, "disconnected");
  assert.equal(m.interfaces()[0].state, "disconnected");
  assert.equal(m.connectivity().state, "unknown");
  assert.equal(m.canUndo(), false);
  const bad = m.restore({ saved: [
    { ssid: "X", password: "hunter2" }], vpns: [] });
  assert.equal(bad.ok, false);
  assert.equal(m.vpns().length, 1); // rolled back
  assert.equal(JSON.stringify(m.snapshot())
    .indexOf("hunter2"), -1);
});

// ---------------- R48 backup / sync ----------------
check("backup: jobs, patterns, run progress, snapshot",
  () => {
  const b = BackupSyncModel.createBackupSync();
  assert.equal(b.addJob({ name: "Bad", sources: ["/a"],
    destination: { label: "x" }, password: "no" }).error,
    "secret-field-refused:password");
  assert.equal(b.addJob({ name: "Loop",
    sources: ["/home/erin"],
    destination: { kind: "local",
      path: "/home/erin/backup" } }).error,
    "dest-inside-source");
  const added = b.addJob({ id: "docs", name: "Docs",
    sources: ["/home/erin/docs"],
    destination: { kind: "removable",
      path: "/media/backup/docs" },
    schedule: { kind: "interval", intervalMs: 3600000 },
    retention: { keepLast: 2 }, exclude: ["*.tmp"],
    encrypted: true }, 0);
  assert.equal(added.job.nextDueMs, 3600000);
  assert.equal(b.matchesPatterns("docs",
    "/home/erin/docs/a.tmp").backedUp, false);
  assert.equal(b.matchesPatterns("docs",
    "/home/erin/docs/a.txt").backedUp, true);
  const run = b.requestRun("docs", 1000);
  assert.equal(run.run.state, "running");
  assert.equal(run.intents[0].type, "backup-run");
  assert.equal(b.requestRun("docs", 1000).error,
    "already-active");
  b.reportProgress(run.run.id, { doneBytes: 500,
    totalBytes: 1000, doneFiles: 5, totalFiles: 10,
    currentFile: "/home/erin/docs/a.txt" }, 2000);
  const view = b.run(run.run.id, 3000);
  assert.equal(view.percent, 50);
  assert.equal(view.bytesPerSecond, 250);
  assert.equal(view.etaMs, 2000);
  const done = b.reportRunResult(run.run.id,
    { ok: true, verified: true,
      snapshot: { id: "s1", sizeBytes: 1000, files: 10 } },
    4000);
  assert.equal(done.run.state, "done");
  assert.equal(b.job("docs", 4000).lastSuccessMs, 4000);
  assert.equal(b.snapshots("docs")[0].id, "s1");
});

check("backup: schedule tick, retention, conflicts", () => {
  const b = BackupSyncModel.createBackupSync();
  b.addJob({ id: "docs", name: "Docs", mode: "sync",
    sources: ["/home/erin/docs"],
    destination: { kind: "network", label: "nas:docs" },
    schedule: { kind: "interval", intervalMs: 3600000 },
    retention: { keepLast: 2 } }, 0);
  assert.equal(b.tick(3599999).started.length, 0);
  const ticked = b.tick(3600000);
  assert.equal(ticked.started.length, 1);
  assert.equal(ticked.intents[0].type, "backup-run");
  b.reportRunResult(ticked.started[0].id,
    { ok: false, error: "nas unreachable" }, 3601000);
  assert.deepEqual(b.health(3601000).failedJobs, ["docs"]);
  b.reportSnapshots("docs", [
    { id: "s0", atMs: 0, sizeBytes: 900, files: 9 },
    { id: "s1", atMs: 1000, sizeBytes: 1000, files: 10,
      pinned: true },
    { id: "s2", atMs: 2000, sizeBytes: 1100, files: 11 },
  ]);
  const plan = b.retentionPlan("docs", 3000);
  assert.deepEqual(plan.prune.map((s) => s.id), ["s0"]);
  assert.equal(plan.reclaimBytes, 900);
  assert.equal(b.requestPrune("docs", 3000).error,
    "confirm-required");
  assert.equal(b.requestPrune("docs", 3000,
    { confirmed: true }).intent.type, "backup-prune");
  b.reportPruned("docs", ["s0", "s1"]); // pinned survives
  assert.deepEqual(b.snapshots("docs").map((s) => s.id),
    ["s2", "s1"]);
  b.reportConflicts("docs", [
    { id: "c1", path: "/home/erin/docs/a.txt",
      local: { sizeBytes: 10, modifiedMs: 2000 },
      remote: { sizeBytes: 9, modifiedMs: 1000 } }], 4000);
  assert.equal(b.conflicts("docs").length, 1);
  const resolved = b.resolveConflict("c1", "keep-both");
  assert.equal(resolved.intent.type,
    "sync-resolve-conflict");
  assert.equal(b.resolveConflict("c1", "keep-local")
    .error, "already-resolved");
  assert.equal(b.requestRestore("s2",
    { policy: "replace" }).error, "confirm-required");
  assert.equal(b.requestRestore("s2",
    { targetPath: "/home/erin/restore" }).intent.type,
    "backup-restore");
  b.reportDestination("docs",
    { totalBytes: 10000, freeBytes: 2500 }, 5000);
  assert.equal(b.job("docs", 5000)
    .destinationCapacity.usedPct, 75);
});

check("backup: snapshot interrupted, bad rolls back", () => {
  const b = BackupSyncModel.createBackupSync();
  b.addJob({ id: "docs", name: "Docs",
    sources: ["/home/erin/docs"],
    destination: { kind: "cloud", label: "cloud:docs" },
    schedule: { kind: "daily", atMinute: 180,
      tzOffsetMinutes: -420 } }, 0);
  const run = b.requestRun("docs", 1000);
  b.reportProgress(run.run.id,
    { doneBytes: 10, totalBytes: 100 }, 2000);
  const snap = JSON.parse(JSON.stringify(b.snapshot()));
  const n = BackupSyncModel.createBackupSync();
  assert.equal(n.restore(snap, 3000).ok, true);
  // Running work restores interrupted, never live.
  assert.equal(n.runs({}, 3000).runs[0].state,
    "interrupted");
  assert.equal(n.canUndo(), false);
  assert.equal(n.requestResumeRun(run.run.id, 4000)
    .intents[0].type, "backup-resume");
  const bad = n.restore({ jobs: [
    { name: "Bad", sources: ["/a"],
      destination: { label: "x" }, token: "abc" }],
    runs: [], snapshots: [] });
  assert.equal(bad.ok, false);
  assert.equal(n.jobs(4000).length, 1); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("abc"), -1);
  assert.equal(n.restore(null).ok, false);
});

// ---------------- R49 bluetooth / devices ----------------
check("bluetooth: scan, pair confirm, connect", () => {
  const b = BluetoothDevicesModel.createBluetooth();
  assert.equal(b.requestScan(0).error, "adapter-off");
  b.reportAdapters([{ id: "hci0", name: "Built-in",
    address: "00:11:22:33:44:55", powered: true }], 0);
  const scan = b.requestScan(1000);
  assert.equal(scan.intent.type, "bluetooth-scan");
  assert.equal(b.requestScan(2000).error,
    "already-scanning");
  b.reportDevices([
    { address: "aa-bb-cc-dd-ee-ff", name: "Headphones",
      kind: "headphones", rssi: -60, batteryPct: 80,
      services: ["110b", "a2dp-sink"] },
    { address: "11:22:33:44:55:66", name: "Mouse",
      kind: "mouse", rssi: -80 },
  ], 3000);
  const devs = b.devices(3000);
  assert.equal(devs[0].address, "AA:BB:CC:DD:EE:FF");
  assert.equal(devs[0].signalPct, 80);
  assert.equal(b.requestConnect(devs[0].address).error,
    "not-paired");
  assert.equal(b.requestPair(devs[0].address, 4000)
    .intent.type, "bluetooth-pair");
  assert.equal(b.reportPairConfirm(devs[0].address,
    { pin: "0000" }, 5000).error,
    "secret-field-refused:pin");
  const confirm = b.reportPairConfirm(devs[0].address,
    { method: "numeric-comparison",
      displayCode: "123456" }, 5000);
  assert.equal(confirm.confirmation.displayCode,
    "123456");
  assert.equal(b.confirmPairing(true, 6000).intent.type,
    "bluetooth-pair-confirm");
  b.reportPairResult(devs[0].address, { ok: true }, 7000);
  assert.equal(b.device(devs[0].address).paired, true);
  assert.deepEqual(b.autoConnectPlan(),
    ["AA:BB:CC:DD:EE:FF"]);
  assert.equal(b.requestConnect(devs[0].address)
    .intent.type, "bluetooth-connect");
  b.reportConnection(devs[0].address, true, 8000);
  assert.equal(b.health(8000).connected, 1);
  assert.deepEqual(b.autoConnectPlan(), []);
});

check("bluetooth: prefs, blocked, forget, undo", () => {
  const b = BluetoothDevicesModel.createBluetooth();
  b.reportAdapters([{ id: "hci0",
    address: "00:11:22:33:44:55" }], 0);
  b.reportDevices([{ address: "AA:BB:CC:DD:EE:FF",
    name: "Headphones", kind: "headphones",
    paired: true, connected: true }], 0);
  b.setPreference("AA:BB:CC:DD:EE:FF",
    { alias: "Erin cans", trusted: true });
  assert.equal(b.device("AA:BB:CC:DD:EE:FF")
    .displayName, "Erin cans");
  // Alias/trust survive a host re-report.
  b.reportDevices([{ address: "AA:BB:CC:DD:EE:FF",
    name: "Headphones", kind: "headphones",
    paired: true, connected: true, rssi: -55 }], 1000);
  assert.equal(b.device("AA:BB:CC:DD:EE:FF")
    .displayName, "Erin cans");
  b.setPreference("AA:BB:CC:DD:EE:FF",
    { blocked: true });
  assert.equal(b.device("AA:BB:CC:DD:EE:FF")
    .connected, false);
  assert.equal(b.requestConnect("AA:BB:CC:DD:EE:FF")
    .error, "device-blocked");
  b.undo();
  assert.equal(b.device("AA:BB:CC:DD:EE:FF")
    .blocked, false);
  assert.equal(b.requestForget("AA:BB:CC:DD:EE:FF")
    .error, "confirm-required");
  assert.equal(b.requestForget("AA:BB:CC:DD:EE:FF",
    { confirmed: true }).intent.type,
    "bluetooth-forget");
  assert.equal(b.devices().length, 0);
});

check("bluetooth: expiry, prune, snapshot rollback", () => {
  const b = BluetoothDevicesModel.createBluetooth(
    { scanTimeoutMs: 5000, confirmTimeoutMs: 5000 });
  b.reportAdapters([{ id: "hci0",
    address: "00:11:22:33:44:55" }], 0);
  b.requestScan(0);
  assert.equal(b.scanState(4999).adapterId, "hci0");
  assert.equal(b.scanState(5000), null);
  b.reportDevices([
    { address: "AA:BB:CC:DD:EE:FF", name: "Phones",
      kind: "headphones", paired: true,
      connected: true, batteryPct: 10 },
    { address: "11:22:33:44:55:66", name: "Old",
      kind: "other" },
  ], 1000);
  assert.deepEqual(b.health(1000).lowBattery,
    ["AA:BB:CC:DD:EE:FF"]);
  assert.equal(b.pruneStale(1000000).removed, 1);
  b.reportDevices([{ address: "22:33:44:55:66:77",
    name: "Keyboard", kind: "keyboard" }], 1000000);
  b.requestPair("22:33:44:55:66:77", 1000000);
  b.reportPairConfirm("22:33:44:55:66:77",
    { displayCode: "654321" }, 1000000);
  assert.equal(b.pendingConfirmation(1004999)
    .displayCode, "654321");
  assert.equal(b.pendingConfirmation(1005000), null);
  assert.equal(b.device("22:33:44:55:66:77").pairError,
    "confirmation-expired");
  const snap = JSON.parse(JSON.stringify(b.snapshot()));
  const n = BluetoothDevicesModel.createBluetooth();
  assert.equal(n.restore(snap, 2000000).ok, true);
  assert.equal(n.device("AA:BB:CC:DD:EE:FF")
    .connected, false);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ adapters: [], devices: [
    { address: "AA:BB:CC:DD:EE:FF", linkKey: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.devices().length, 2); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("abc"), -1);
});

// ---------------- R50 display / monitors ----------------
function displayFixture() {
  const d = DisplayMonitorsModel.createDisplay();
  d.reportOutputs([
    { id: "eDP-1", name: "Laptop", connector: "edp",
      primary: true,
      modes: [{ width: 1920, height: 1080,
        refreshHz: 60 }],
      currentMode: { width: 1920, height: 1080,
        refreshHz: 60 },
      x: 0, y: 0, scale: 1,
      physicalWidthMm: 310, physicalHeightMm: 174 },
    { id: "HDMI-1", name: "Desk", connector: "hdmi",
      modes: [{ width: 2560, height: 1440,
        refreshHz: 60 },
        { width: 1920, height: 1080, refreshHz: 60 }],
      currentMode: { width: 2560, height: 1440,
        refreshHz: 60 },
      x: 1920, y: 0, scale: 1.25,
      hdrCapable: true },
  ], 0);
  return d;
}

check("display: layout, stage, apply, keep", () => {
  const d = displayFixture();
  assert.equal(d.primary().id, "eDP-1");
  assert.equal(d.output("HDMI-1").logical.width, 2048);
  assert.equal(d.desktopSize().width, 1920 + 2048);
  assert.ok(d.output("eDP-1").dpi > 150);
  assert.deepEqual(d.problems(), []);
  assert.equal(d.stagePatch("HDMI-1",
    { currentMode: { width: 800, height: 600,
      refreshHz: 60 } }).error, "mode-not-supported");
  const overlap = d.stagePatch("HDMI-1", { x: 100 });
  assert.deepEqual(overlap.problems,
    ["overlap:eDP-1:HDMI-1"]);
  assert.equal(d.requestApply(1000).error,
    "layout-invalid");
  d.stageAutoArrange();
  assert.deepEqual(d.problems(), []);
  const applied = d.requestApply(2000);
  assert.equal(applied.intent.type, "display-apply");
  assert.equal(d.beginStaging().error, "apply-pending");
  assert.equal(d.reportApplied(true, null, 3000).ok,
    true);
  assert.equal(d.confirmKeep(4000).ok, true);
  assert.equal(d.pendingApply(4000), null);
  assert.equal(d.output("HDMI-1").x, 1920);
});

check("display: mirror, primary move, settings, undo",
  () => {
  const d = displayFixture();
  d.stagePatch("HDMI-1", { primary: true });
  assert.equal(d.stagedOutputs()
    .filter((o) => o.primary).length, 1);
  d.discardStaged();
  d.stageMirror();
  assert.deepEqual(d.problems(), []);
  assert.equal(d.stagedOutputs()[1].x, 0);
  d.discardStaged();
  assert.equal(d.stagePatch("eDP-1", { rotation: 90 })
    .output.logical.width, 1080);
  d.discardStaged();
  d.stagePatch("HDMI-1", { enabled: false });
  assert.equal(d.stagePatch("eDP-1",
    { enabled: false }).error, "last-enabled-output");
  d.discardStaged();
  assert.equal(d.setBrightness("eDP-1", 70).intent.type,
    "display-brightness");
  assert.equal(d.setSettings({ nightLight: true,
    nightLightTempK: 3000 }).intent.type,
    "display-night-light");
  assert.equal(d.setSettings({ nightLightTempK: 900 })
    .error, "bad-temp");
  d.undo();
  assert.equal(d.settings().nightLight, false);
});

check("display: apply timeout/failure revert, snapshot",
  () => {
  const d = displayFixture();
  d.stagePatch("HDMI-1", { scale: 1 });
  d.requestApply(0);
  d.reportApplied(true, null, 1000);
  assert.equal(d.output("HDMI-1").scale, 1);
  const ticked = d.tick(15000);
  assert.equal(ticked.reverted, true);
  assert.equal(ticked.intents[0].reason,
    "confirm-timeout");
  assert.equal(d.output("HDMI-1").scale, 1.25);
  d.stagePatch("HDMI-1", { hdr: true });
  d.requestApply(20000);
  assert.equal(d.reportApplied(false,
    "modeset failed", 21000).reverted, true);
  assert.equal(d.output("HDMI-1").hdr, false);
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  const n = DisplayMonitorsModel.createDisplay();
  assert.equal(n.restore(snap, 30000).ok, true);
  assert.equal(n.pendingApply(30000), null);
  assert.equal(n.desktopSize().width, 1920 + 2048);
  const bad = n.restore({ outputs: [
    { id: "X", connector: "hdmi", password: "no" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.outputs().length, 2); // rolled back
});

// ---------------- R51 printers / scanners ----------------
function printFixture() {
  const p = PrintersScannersModel.createPrintScan();
  p.reportPrinters([
    { id: "desk", name: "Desk Laser", state: "idle",
      connection: "network",
      capabilities: { color: false, duplex: true,
        papers: ["a4", "letter"] },
      trays: [{ id: "tray1", paper: "a4",
        levelPct: 60 }],
      supplies: [{ kind: "toner-black",
        levelPct: 10 }] },
    { id: "photo", name: "Photo Inkjet",
      state: "idle", connection: "usb",
      capabilities: { color: true, duplex: false,
        papers: ["a4", "photo-4x6"] },
      supplies: [{ kind: "ink-black", levelPct: 80 }] },
  ], 0);
  p.reportScanners([
    { id: "scan1", name: "Flatbed", state: "idle",
      capabilities: { sources: ["flatbed", "adf"],
        dpis: [150, 300, 600], color: true } },
  ], 0);
  return p;
}

check("print: defaults, capability validation, queue",
  () => {
  const p = printFixture();
  assert.equal(p.defaultPrinter().id, "desk");
  assert.deepEqual(p.printer("desk").lowSupplies,
    ["toner-black"]);
  assert.equal(p.submitPrint({ title: "Colour doc",
    pages: 2, settings: { colorMode: "color" } }, 0)
    .error, "color-not-supported");
  assert.equal(p.submitPrint({ printerId: "photo",
    title: "Duplex", pages: 2,
    settings: { duplex: true } }, 0).error,
    "duplex-not-supported");
  const a = p.submitPrint({ title: "Report", pages: 4,
    settings: { colorMode: "grayscale",
      duplex: true, copies: 2 } }, 1000);
  assert.equal(a.job.totalPages, 8);
  assert.equal(a.intent.type, "printer-print");
  const b = p.submitPrint({ title: "Urgent", pages: 1,
    settings: { colorMode: "mono" }, priority: 5 },
    2000);
  assert.deepEqual(p.queue().map((j) => j.id),
    [b.job.id, a.job.id]);
  p.holdJob(b.job.id);
  assert.deepEqual(p.queue().map((j) => j.id),
    [a.job.id]);
  p.releaseJob(b.job.id);
  p.reportJobProgress(a.job.id, { donePages: 4 }, 3000);
  assert.equal(p.job(a.job.id).percent, 50);
  assert.equal(p.job(a.job.id).state, "printing");
  assert.equal(p.cancelJob(a.job.id).error,
    "confirm-required");
  p.reportJobResult(a.job.id, { ok: true }, 4000);
  assert.equal(p.job(a.job.id).state, "done");
  assert.equal(p.job(a.job.id).percent, 100);
});

check("print: scan jobs, retry, test page, undo", () => {
  const p = printFixture();
  assert.equal(p.submitScan({ scannerId: "scan1",
    settings: { dpi: 200 } }, 0).error, "bad-dpi");
  assert.equal(p.submitScan({ scannerId: "scan1",
    settings: { source: "adf-duplex" } }, 0).error,
    "source-not-supported");
  const scan = p.submitScan({ scannerId: "scan1",
    title: "Receipts", pages: 3,
    settings: { source: "adf", dpi: 300,
      format: "pdf" } }, 1000);
  assert.equal(scan.intent.type, "scanner-scan");
  p.reportJobProgress(scan.job.id, { donePages: 1 },
    2000);
  assert.equal(p.job(scan.job.id).state, "scanning");
  p.reportJobResult(scan.job.id,
    { ok: true, outputPath: "/home/erin/scan.pdf" },
    3000);
  assert.equal(p.job(scan.job.id).outputPath,
    "/home/erin/scan.pdf");
  const job = p.submitPrint({ title: "Flaky", pages: 1,
    settings: { colorMode: "mono" } }, 4000);
  p.reportJobResult(job.job.id,
    { ok: false, error: "paper jam" }, 5000);
  assert.equal(p.retryJob(job.job.id, 6000).job.state,
    "queued");
  assert.equal(p.requestTestPage("desk").intent.type,
    "printer-test-page");
  p.setDefaultPrinter("photo");
  assert.equal(p.defaultPrinter().id, "photo");
  p.undo();
  assert.equal(p.defaultPrinter().id, "desk");
  assert.equal(p.setPrinterDefaults("desk",
    { paper: "legal" }).error, "paper-not-supported");
});

check("print: snapshot held/interrupted, rollback", () => {
  const p = printFixture();
  const printing = p.submitPrint({ title: "A", pages: 2,
    settings: { colorMode: "mono" } }, 0);
  p.reportJobProgress(printing.job.id,
    { donePages: 1 }, 1000);
  const queued = p.submitPrint({ title: "B", pages: 1,
    settings: { colorMode: "mono" } }, 2000);
  const snap = JSON.parse(JSON.stringify(p.snapshot()));
  const n = PrintersScannersModel.createPrintScan();
  assert.equal(n.restore(snap, 3000).ok, true);
  assert.equal(n.job(printing.job.id).state,
    "interrupted");
  assert.equal(n.job(queued.job.id).state, "held");
  assert.equal(n.defaultPrinter().id, "desk");
  assert.equal(n.releaseJob(queued.job.id).job.state,
    "queued");
  const bad = n.restore({ printers: [
    { id: "x", password: "hunter2-x" }], scanners: [],
    jobs: [] });
  assert.equal(bad.ok, false);
  assert.equal(n.printers().length, 2); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("hunter2-x"), -1);
});

// ---------------- R52 a11y assist ----------------
check("assist: magnifier rect, lens, zoom step", () => {
  const a = AccessibilityAssistModel.createAssist();
  a.setMagnifier({ enabled: true, zoom: 2 });
  const rect = a.magnifierRect(
    { width: 1920, height: 1080 }, { x: 0, y: 0 });
  assert.deepEqual(rect.source,
    { x: 0, y: 0, width: 960, height: 540 });
  const corner = a.magnifierRect(
    { width: 1920, height: 1080 },
    { x: 1920, y: 1080 });
  assert.deepEqual(corner.source,
    { x: 960, y: 540, width: 960, height: 540 });
  assert.equal(corner.focusInside, true);
  a.setMagnifier({ mode: "lens", lensWidth: 400,
    lensHeight: 300 });
  const lens = a.magnifierRect(
    { width: 1920, height: 1080 },
    { x: 960, y: 540 });
  assert.deepEqual(lens.source,
    { x: 860, y: 465, width: 200, height: 150 });
  assert.equal(a.zoomStep(2).magnifier.zoom, 2.5);
  assert.equal(a.setMagnifier({ zoom: "big" }).error,
    "bad-zoom");
  a.undo();
  assert.equal(a.magnifier().zoom, 2);
});

check("assist: speech queue priority + preemption", () => {
  const a = AccessibilityAssistModel.createAssist();
  assert.equal(a.announce({ text: "hi" }, 0).error,
    "reader-disabled");
  a.setReader({ enabled: true, rate: 1.5 });
  const first = a.announce({ text: "Window opened",
    source: "shell" }, 1000);
  assert.equal(first.intents[0].type, "reader-speak");
  assert.equal(first.intents[0].rate, 1.5);
  assert.equal(a.announce({ text: "Window opened",
    source: "shell" }, 1100).duplicate, true);
  a.announce({ text: "Polite note", source: "mail" },
    1200);
  a.announce({ text: "Saved", priority: "status",
    source: "editor" }, 1300);
  assert.deepEqual(a.queue().map((u) => u.priority),
    ["status", "polite"]);
  const alert = a.announce({ text: "Battery low",
    priority: "assertive", source: "power" }, 1400);
  assert.equal(alert.intents[0].type, "reader-stop");
  assert.equal(alert.intents[1].text, "Battery low");
  assert.equal(a.history(1)[0].outcome, "interrupted");
  const done = a.reportSpeechFinished(
    a.speaking().id, { ok: true }, 2000);
  assert.equal(done.intents[0].text, "Saved");
  a.pauseSpeech();
  a.reportSpeechFinished(a.speaking().id,
    { ok: true }, 3000);
  assert.equal(a.speaking(), null);
  assert.equal(a.resumeSpeech(4000).intents[1].text,
    "Polite note");
  assert.equal(a.cancelSpeech().cancelled, 1);
  assert.equal(a.health().queued, 0);
});

check("assist: braille, navigate, snapshot rollback",
  () => {
  const a = AccessibilityAssistModel.createAssist();
  a.setReader({ enabled: true, brailleEnabled: true,
    brailleCells: 10 });
  a.announce({ text: "Hello bright and cool world",
    source: "shell" }, 0);
  assert.equal(a.brailleLine(0).text, "Hello brig");
  assert.equal(a.brailleLine(0).hasMore, true);
  assert.equal(a.requestNavigate("sideways").error,
    "bad-direction");
  a.reportPosition({ app: "files", nodeId: "row-3",
    label: "Documents", role: "listitem" }, 1000);
  const nav = a.requestNavigate("next");
  assert.equal(nav.intent.type, "reader-navigate");
  assert.equal(nav.intent.from.nodeId, "row-3");
  a.announce({ text: "Queued note", source: "mail" },
    2000);
  a.reportSpeechFinished(a.speaking().id,
    { ok: true }, 2500);
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  const n = AccessibilityAssistModel.createAssist();
  assert.equal(n.restore(snap, 3000).ok, true);
  assert.equal(n.reader().enabled, true);
  // Pending speech + position never restore.
  assert.equal(n.speaking(), null);
  assert.deepEqual(n.queue(), []);
  assert.equal(n.position(), null);
  assert.ok(n.history().length >= 1);
  const bad = n.restore({ magnifier: { zoom: 2 },
    reader: { enabled: true, token: "abc" } });
  assert.equal(bad.ok, false);
  assert.equal(n.reader().enabled, true); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("abc"), -1);
});

// ---------------- R53 input devices / layouts ----------------
check("input: devices, layouts switch, settings", () => {
  const m = InputDevicesModel.createInput();
  assert.equal(m.currentLayout().id, "en-US");
  m.reportDevices([
    { id: "kbd1", name: "Keyboard", kind: "keyboard",
      connection: "usb", connected: true,
      capabilities: { buttons: 0 } },
    { id: "pad1", name: "Touchpad", kind: "touchpad",
      connection: "builtin", connected: true,
      batteryPct: 15,
      capabilities: { hasTouch: true } },
  ], 1000);
  assert.equal(m.health().hasKeyboard, true);
  assert.deepEqual(m.health().lowBattery, ["pad1"]);
  m.setDevicePreference("kbd1", { alias: "Erin keys" });
  m.reportDevices([
    { id: "kbd1", name: "Keyboard", kind: "keyboard",
      connection: "usb", connected: true },
  ], 2000);
  assert.equal(m.device("kbd1").displayName, "Erin keys");
  assert.equal(m.addLayout("de-DE").ok, true);
  assert.equal(m.addLayout("de-DE").error,
    "already-active");
  assert.equal(m.switchLayout("next").intent.type,
    "input-layout-switch");
  assert.equal(m.currentLayout().id, "de-DE");
  assert.equal(m.switchLayout("fr-FR").error,
    "not-active");
  assert.equal(m.removeLayout("de-DE").currentLayout,
    "en-US");
  assert.equal(m.removeLayout("en-US").error,
    "last-layout");
  assert.equal(m.setSettings({ pointer: { speed: 2 } })
    .error, "bad-pointer-speed");
  const set = m.setSettings({
    keyboard: { repeatRateHz: 40 },
    pointer: { speed: 0.5, primaryButton: "right" } });
  assert.equal(set.intent.type, "input-settings");
  m.undo();
  assert.equal(m.settings().pointer.speed, 0);
});

check("input: bindings conflict, chord resolve, events",
  () => {
  const m = InputDevicesModel.createInput();
  assert.equal(InputDevicesModel
    .normalizeChord("Shift+Super+S"), "shift+super+s");
  assert.equal(InputDevicesModel
    .normalizeChord("ctrl+ctrl+a"), null);
  assert.equal(m.resolveChord("super+space").action,
    "launcher");
  assert.equal(m.setBinding({ chord: "super+space",
    action: "terminal" }).error,
    "chord-conflict:launcher");
  assert.equal(m.setBinding({ chord: "super+space",
    action: "terminal", replace: true })
    .replaced.action, "launcher");
  assert.equal(m.setBinding({ chord: "super+e",
    action: "custom", customAction: "open-editor",
    scope: "files" }).ok, true);
  assert.equal(m.resolveChord("super+e", "files")
    .customAction, "open-editor");
  assert.equal(m.resolveChord("super+e"), null);
  m.reportDevices([{ id: "kbd1", name: "Keyboard",
    kind: "keyboard", connected: true }], 0);
  const ev = m.reportEvent({ kind: "key",
    deviceId: "kbd1", code: "L",
    modifiers: ["super"] }, 1000);
  assert.equal(ev.event.chord, "super+l");
  assert.equal(ev.binding.action, "lock-screen");
  assert.equal(m.reportEvent({ kind: "key",
    code: "a", pin: "1234" }, 1000).error,
    "secret-field-refused:pin");
  assert.equal(m.removeBinding("super+l").ok, true);
  m.resetBindings();
  assert.equal(m.resolveChord("super+l").action,
    "lock-screen");
});

check("input: snapshot disconnected, rollback", () => {
  const m = InputDevicesModel.createInput();
  m.reportDevices([{ id: "kbd1", name: "Keyboard",
    kind: "keyboard", connected: true }], 0);
  m.addLayout("en-GB");
  m.switchLayout("en-GB");
  m.reportEvent({ kind: "key", code: "a" }, 100);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = InputDevicesModel.createInput();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.device("kbd1").connected, false);
  assert.equal(n.currentLayout().id, "en-GB");
  assert.deepEqual(n.recentEvents(), []);
  assert.equal(n.canUndo(), false);
  const bad = n.restore({ devices: [
    { id: "x", name: "X", kind: "keyboard",
      capabilities: { pairingCode: "9999" } }],
    layouts: snap.layouts,
    activeLayouts: ["en-US"],
    currentLayout: "en-US" });
  assert.equal(bad.ok, false);
  assert.equal(n.devices().length, 1); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("9999"), -1);
});

// ---------------- R54 sound / audio mixer ----------------
function soundFixture() {
  const m = SoundAudioModel.createSound();
  m.reportDevices([
    { id: "spk", name: "Speakers", kind: "speaker",
      direction: "output", available: true,
      profiles: ["stereo", "surround"],
      activeProfile: "stereo",
      sampleRates: [44100, 48000],
      isDefaultOutput: true },
    { id: "cans", name: "Headphones",
      kind: "headphones", direction: "output",
      available: true, batteryPct: 10,
      sampleRates: [48000] },
    { id: "mic", name: "Mic", kind: "microphone",
      direction: "input", available: true,
      isDefaultInput: true },
  ], 0);
  return m;
}

check("sound: defaults, fallback, master, settings",
  () => {
  const m = soundFixture();
  assert.equal(m.defaultDevice("output").id, "spk");
  assert.equal(m.defaultDevice("input").id, "mic");
  assert.equal(m.setDefaultDevice("input", "spk")
    .error, "wrong-direction");
  assert.equal(m.setDefaultDevice("output", "cans")
    .intent.type, "audio-default-device");
  // Default vanishes: deterministic fallback + intent.
  const gone = m.reportDevices([
    { id: "spk", name: "Speakers", kind: "speaker",
      direction: "output", available: true,
      sampleRates: [48000] },
    { id: "mic", name: "Mic", kind: "microphone",
      direction: "input", available: true },
  ], 1000);
  assert.equal(m.defaults().output, "spk");
  assert.equal(gone.intents[0].reason,
    "default-unavailable");
  assert.equal(SoundAudioModel.volumeToDb(100), 0);
  assert.equal(SoundAudioModel.volumeToDb(0), null);
  assert.equal(SoundAudioModel.volumeToDb(50), -12);
  m.setMaster({ output: { volume: 50, muted: true } });
  assert.equal(m.master().output.db, null);
  const stepped = m.stepMasterVolume("output", 1);
  assert.equal(stepped.master.output.volume, 55);
  assert.equal(stepped.master.output.muted, false);
  assert.equal(m.setSettings({
    preferredSampleRate: 96000 }).error,
    "sample-rate-not-supported");
  m.undo();
  assert.equal(m.master().output.volume, 50);
});

check("sound: mixer streams, routing rules, tests",
  () => {
  const m = soundFixture();
  m.setMaster({ output: { volume: 80 } });
  m.setRule({ app: "pluto", deviceId: "cans" });
  const reported = m.reportStreams([
    { id: "s1", app: "pluto", title: "Video",
      deviceId: "spk", volume: 50, peakPct: 40 },
    { id: "s2", app: "chat", deviceId: "spk",
      volume: 100, peakPct: 120 },
  ], 0);
  assert.equal(reported.intents[0].type,
    "audio-route-stream");
  assert.equal(reported.intents[0].deviceId, "cans");
  assert.equal(m.stream("s1").effectiveVolume, 40);
  assert.equal(m.stream("s2").clipping, true);
  assert.deepEqual(m.health().clippingStreams, ["s2"]);
  m.setStreamMuted("s1", true);
  assert.equal(m.stream("s1").effectiveVolume, 0);
  m.setStreamVolume("s1", 25);
  assert.equal(m.stream("s1").muted, false);
  assert.equal(m.routeStream("s1", "mic").error,
    "wrong-direction");
  assert.equal(m.requestSpeakerTest("cans", "left")
    .intent.type, "audio-speaker-test");
  assert.equal(m.startMicTest(null, 1000).intent.type,
    "audio-mic-test-start");
  m.reportMicLevel(50, 1100);
  m.reportMicLevel(110, 1200);
  const done = m.stopMicTest();
  assert.equal(done.verdict, "clipping");
  assert.equal(done.test.peakPct, 110);
});

check("sound: snapshot unavailable, rollback", () => {
  const m = soundFixture();
  m.setDefaultDevice("output", "cans");
  m.reportStreams([{ id: "s1", app: "pluto",
    deviceId: "cans", volume: 50 }], 0);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = SoundAudioModel.createSound();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.device("cans").available, false);
  assert.equal(n.defaults().output, "cans");
  assert.deepEqual(n.streams(), []);
  const bad = n.restore({ devices: [
    { id: "x", name: "X", kind: "speaker",
      direction: "output", token: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.devices().length, 3); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("abc"), -1);
});

// ---------------- R55 users / accounts ----------------
function usersFixture() {
  const m = UsersAccountsModel.createUsers();
  m.reportGroups([
    { id: "admins", name: "Administrators" },
    { id: "dev", name: "Developers" },
  ]);
  m.reportUsers([
    { id: "u-erin", username: "erin",
      displayName: "Erin", kind: "admin", uid: 1000,
      groups: ["admins", "dev"],
      authMethods: ["password", "security-key"],
      passwordSet: true, passwordAgeDays: 30,
      twoFactorEnabled: true },
    { id: "u-joel", username: "joel",
      displayName: "Joel", kind: "standard", uid: 1001,
      groups: ["dev"], authMethods: ["password"],
      passwordSet: true, passwordAgeDays: 400 },
    { id: "u-guest", username: "guest",
      displayName: "Guest", kind: "guest" },
  ], 0);
  m.reportSessions([
    { id: "sess1", userId: "u-erin", state: "active",
      startedMs: 0 },
  ], "u-erin");
  return m;
}

check("users: metadata, create/delete intents, guards",
  () => {
  const m = usersFixture();
  assert.equal(m.currentUser().username, "erin");
  assert.equal(m.groups()[1].memberCount, 2);
  assert.equal(m.searchUsers("joe")[0].username, "joel");
  // Secrets refused on every door, never echoed.
  assert.equal(m.requestCreateUser({ username: "sam",
    password: "hunter2-x" }, 0).error,
    "secret-field-refused:password");
  assert.equal(m.reportUsers([{ id: "x",
    username: "x", kind: "standard",
    passwordHash: "deadbeef" }], 0).error,
    "secret-field-refused:passwordHash");
  const create = m.requestCreateUser({
    username: "sam", displayName: "Sam",
    kind: "standard", groups: ["dev"] }, 1000);
  assert.equal(create.intent.type, "user-create");
  assert.equal(create.intent.credentialSetup,
    "host-prompt");
  assert.equal(JSON.stringify(create)
    .indexOf("hunter2-x"), -1);
  const done = m.reportCreateResult(
    create.pending.id, { ok: true, user: {
      id: "u-sam", username: "sam", displayName: "Sam",
      kind: "standard", groups: ["dev"],
      passwordSet: true } }, 2000);
  assert.equal(done.user.username, "sam");
  assert.equal(m.requestDeleteUser("u-erin",
    { confirmed: true }, 3000).error, "current-user");
  assert.equal(m.requestDeleteUser("u-sam", {}, 3000)
    .error, "confirm-required");
  const del = m.requestDeleteUser("u-sam",
    { confirmed: true }, 3000);
  assert.equal(del.intent.type, "user-delete");
  assert.equal(m.reportDeleteResult(del.pending.id,
    { ok: true }, 4000).deleted, true);
  assert.equal(m.user("sam"), null);
});

check("users: patch guards, sessions, policy, health",
  () => {
  const m = usersFixture();
  assert.equal(m.requestUserPatch("u-erin",
    { kind: "standard" }, 0).error, "last-admin");
  assert.equal(m.requestUserPatch("u-joel",
    { displayName: "Joel B", groups: ["dev"] }, 0)
    .intent.type, "user-patch");
  assert.equal(m.requestPasswordChange("u-joel",
    { newPassword: "hunter2-x" }, 0).error,
    "secret-field-refused:newPassword");
  const pw = m.requestPasswordChange("u-joel", {}, 0);
  assert.equal(pw.intent.credentialSetup, "host-prompt");
  assert.equal(m.requestSwitchUser("u-guest", 0).error,
    "guest-disabled");
  assert.equal(m.requestSwitchUser("u-joel", 0)
    .intent.type, "user-switch");
  assert.equal(m.requestLogout("sess1",
    { unsavedWork: true }).error, "confirm-required");
  m.setPolicy({ passwordExpiryDays: 365,
    requireTwoFactorForAdmins: true,
    autologinUserId: "u-joel" }, 1000);
  const health = m.accountHealth();
  assert.ok(health.issues.some((i) =>
    i.issue === "password-expired" &&
    i.userId === "u-joel"));
  assert.equal(m.policy().autologinUserId, "u-joel");
  m.undo();
  assert.equal(m.policy().autologinUserId, null);
  assert.ok(m.auditLog().length >= 3);
});

check("users: snapshot sessions dropped, rollback",
  () => {
  const m = usersFixture();
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = UsersAccountsModel.createUsers();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.users().length, 3);
  assert.deepEqual(n.sessions(), []);
  assert.equal(n.currentUser(), null);
  assert.deepEqual(n.pendingOperations(), []);
  const badSnap = JSON.parse(JSON.stringify(snap));
  badSnap.users[0].pin = "1234";
  const bad = n.restore(badSnap, 2000);
  assert.equal(bad.ok, false);
  assert.equal(n.users().length, 3); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("1234"), -1);
});

// ---------------- R56 updates / firmware ----------------
function updatesFixture() {
  const m = UpdatesFirmwareModel.createUpdates();
  m.reportSystem({ osName: "rustos",
    osVersion: "1.2.0", architecture: "x86_64",
    diskFreeBytes: 10000000000 }, 0);
  m.reportComponents([
    { id: "os", name: "rustos", kind: "os",
      currentVersion: "1.2.0", rollbackAvailable: true,
      previousVersion: "1.1.0" },
    { id: "bios", name: "BIOS", kind: "firmware",
      currentVersion: "2.0", critical: true },
    { id: "gpu", name: "GPU driver", kind: "driver",
      currentVersion: "5.1" },
  ]);
  m.reportUpdates([
    { id: "os-1.3", componentId: "os", version: "1.3.0",
      severity: "security", sizeBytes: 500000000,
      releasedMs: 2000, requiresReboot: true,
      signatureVerified: true,
      checksumAlgorithm: "sha256" },
    { id: "bios-2.1", componentId: "bios",
      version: "2.1", severity: "critical",
      sizeBytes: 16000000, releasedMs: 3000,
      requiresReboot: true, minBatteryPct: 50,
      signatureVerified: true },
    { id: "gpu-5.0", componentId: "gpu",
      version: "5.0", severity: "feature",
      releasedMs: 1000 },
    { id: "os-beta", componentId: "os",
      version: "1.4.0-beta1", channel: "beta",
      severity: "feature", releasedMs: 4000 },
  ], 0);
  return m;
}

check("updates: versions, available, check throttle",
  () => {
  const C = UpdatesFirmwareModel.compareVersions;
  assert.equal(C("1.10", "1.9"), 1);
  assert.equal(C("2.0", "2.0-rc1"), 1);
  assert.equal(C("1.2", "1.2.0"), 0);
  assert.equal(C("banana", "1.0"), null);
  const m = updatesFixture();
  // Downgrade (gpu 5.0) and off-channel beta excluded;
  // critical first.
  assert.deepEqual(m.availableUpdates(0)
    .map((u) => u.id), ["bios-2.1", "os-1.3"]);
  assert.equal(m.queueUpdate("gpu-5.0", 0).error,
    "downgrade-refused");
  assert.equal(m.requestCheck(0).intent.type,
    "update-check");
  const checked = m.reportCheckResult(
    { ok: true, availableCount: 2 }, 1000);
  assert.deepEqual(checked.autoPlan,
    ["bios-2.1", "os-1.3"]);
  assert.equal(m.requestCheck(2000).error,
    "check-throttled");
  m.setHold("bios", true);
  assert.deepEqual(m.availableUpdates(0)
    .map((u) => u.id), ["os-1.3"]);
  m.undo();
  assert.equal(m.availableUpdates(0).length, 2);
  m.deferUpdate("os-1.3", 7, 0);
  assert.deepEqual(m.availableUpdates(1000)
    .map((u) => u.id), ["bios-2.1"]);
});

check("updates: download, firmware gates, install",
  () => {
  const m = updatesFixture();
  const q = m.queueUpdate("bios-2.1", 0);
  assert.equal(q.intent.type, "update-download");
  m.reportProgress("bios-2.1",
    { downloadedBytes: 8000000 }, 1000);
  assert.equal(m.update("bios-2.1").percent, 50);
  m.reportProgress("bios-2.1", { phase: "ready",
    downloadedBytes: 16000000 }, 2000);
  // No power report yet: gate refuses, not waves.
  assert.equal(m.requestInstall("bios-2.1",
    { confirmed: true }, 3000).error, "power-unknown");
  m.reportPower({ onAc: false, batteryPct: 40 });
  assert.equal(m.requestInstall("bios-2.1",
    { confirmed: true }, 3000).error,
    "insufficient-power");
  m.reportPower({ onAc: true, batteryPct: 40 });
  assert.equal(m.requestInstall("bios-2.1", {}, 3000)
    .error, "confirm-required");
  const install = m.requestInstall("bios-2.1",
    { confirmed: true }, 3000);
  assert.equal(install.update.phase, "flashing");
  assert.equal(m.cancelUpdate("bios-2.1", 4000).error,
    "cannot-cancel-flashing");
  const done = m.reportInstallResult("bios-2.1",
    { ok: true }, 5000);
  assert.equal(done.rebootRequired, true);
  assert.equal(m.component("bios").currentVersion,
    "2.1");
  assert.equal(m.requestReboot({}).error,
    "confirm-required");
  assert.equal(m.requestReboot({ confirmed: true })
    .intent.type, "update-reboot");
  assert.equal(m.requestRollback("bios",
    { confirmed: true }, 6000).intent.toVersion, "2.0");
});

check("updates: failure rollback, snapshot, secrets",
  () => {
  const m = updatesFixture();
  m.reportPower({ onAc: true });
  m.queueUpdate("os-1.3", 0);
  m.reportProgress("os-1.3", { phase: "ready" }, 1000);
  m.requestInstall("os-1.3", {}, 2000);
  const failed = m.reportInstallResult("os-1.3",
    { ok: false, error: "disk error" }, 3000);
  assert.equal(failed.rollbackIntent.type,
    "update-rollback");
  assert.equal(m.health(3000).failedOrInterrupted, 1);
  m.queueUpdate("bios-2.1", 4000);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const n = UpdatesFirmwareModel.createUpdates();
  assert.equal(n.restore(snap, 5000).ok, true);
  assert.equal(n.update("bios-2.1").phase,
    "interrupted");
  assert.equal(n.isChecking(), false);
  assert.equal(n.resumeUpdate("bios-2.1", 6000)
    .intent.resume, true);
  const bad = n.restore({ components: snap.components,
    updates: [{ id: "x", componentId: "os",
      version: "9.9", signingKey: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.updates().length, 4); // rolled back
  assert.equal(JSON.stringify(n.snapshot())
    .indexOf("abc"), -1);
});



// ---------------- R57 storage / disks ----------------
function storageFixture() {
  const m = StorageDisksModel.createStorage();
  const GB = 1000000000;
  m.reportDisks([
    { id: "nvme0", name: "Main", kind: "nvme",
      model: "FastDisk", sizeBytes: 500 * GB,
      system: true, smart: "ok", temperatureC: 45,
      wearPct: 20, partitions: [
        { id: "efi", label: "EFI", filesystem: "efi",
          sizeBytes: 1 * GB, usedBytes: GB / 2,
          mountPoint: "/boot/efi", boot: true,
          offsetBytes: 0 },
        { id: "root", label: "Root",
          filesystem: "ext4", sizeBytes: 400 * GB,
          usedBytes: 380 * GB, mountPoint: "/",
          system: true, offsetBytes: 1 * GB },
        { id: "vault", label: "Vault",
          filesystem: "luks", sizeBytes: 50 * GB,
          offsetBytes: 401 * GB },
      ] },
    { id: "usb0", name: "Stick", kind: "usb",
      sizeBytes: 32 * GB, removable: true,
      smart: "warn", partitions: [
        { id: "usb-data", label: "DATA",
          filesystem: "exfat", sizeBytes: 30 * GB,
          usedBytes: 3 * GB, mountPoint: "/media/data" },
        { id: "usb-free", label: "SPARE",
          filesystem: "fat32", sizeBytes: 2 * GB },
      ] },
  ], 0);
  return m;
}

check("storage: usage, health, validation", () => {
  const m = storageFixture();
  const usage = m.usage();
  assert.equal(usage.percent > 88 &&
    usage.percent < 90, true);
  assert.deepEqual(usage.lowSpace, ["root"]);
  assert.equal(m.disk("nvme0").unallocatedBytes,
    49000000000);
  const health = m.health(0);
  assert.equal(health.score, 80); // smart warn + low
  assert.deepEqual(health.issues.map((i) => i.kind),
    ["space-warn", "smart-warn"]);
  // Overlap / over-size / secret reports refused whole.
  assert.equal(m.reportDisks([{ id: "x", name: "X",
    kind: "ssd", sizeBytes: 100, partitions: [
      { id: "a", filesystem: "ext4", sizeBytes: 60,
        offsetBytes: 0 },
      { id: "b", filesystem: "ext4", sizeBytes: 60,
        offsetBytes: 50 }] }], 0).ok, false);
  assert.equal(m.reportDisks([{ id: "x", name: "X",
    kind: "ssd", sizeBytes: 100,
    passphrase: "hunter2" }], 0).ok, false);
  assert.equal(m.disks().length, 2); // unchanged
  assert.equal(JSON.stringify(m.snapshot())
    .indexOf("hunter2"), -1);
});

check("storage: mount/format/partition gates", () => {
  const m = storageFixture();
  assert.equal(m.requestUnmount("root", {}, 0).error,
    "system-partition");
  assert.equal(m.requestMount("vault", null, 0).error,
    "locked");
  const unlock = m.requestUnlock("vault", 0);
  assert.equal(unlock.intent.credentialSetup,
    "host-prompt");
  m.reportJob(unlock.job.id, { phase: "done" }, 100);
  assert.equal(m.requestFormat("usb-data",
    { filesystem: "ext4", confirmed: true,
      confirmName: "DATA" }, 0).error,
    "still-mounted");
  const un = m.requestUnmount("usb-data", {}, 0);
  assert.equal(un.intent.type, "storage-unmount");
  m.reportJob(un.job.id, { phase: "done" }, 100);
  // Host re-reports the unmount, then format needs
  // the typed label.
  const disks = m.snapshot().disks;
  disks[1].partitions[0].mountPoint = null;
  m.reportDisks(disks, 200);
  assert.equal(m.requestFormat("usb-data",
    { filesystem: "ext4" }, 300).error,
    "confirm-required");
  const fmt = m.requestFormat("usb-data",
    { filesystem: "ext4", confirmed: true,
      confirmName: "DATA", encrypt: true }, 300);
  assert.equal(fmt.intent.credentialSetup,
    "host-prompt");
  m.reportJob(fmt.job.id, { percent: 10 }, 400);
  assert.equal(m.cancelJob(fmt.job.id, 500).error,
    "cannot-cancel-format");
  const plan = m.planPartitionCreate("nvme0",
    { sizeBytes: 60000000000 });
  assert.equal(plan.error, "insufficient-unallocated");
  assert.equal(m.planPartitionResize("root",
    300000000000).error, "below-used");
  assert.equal(m.requestTrim("usb-data", 0).error,
    "not-solid-state");
  m.reportJob(fmt.job.id, { phase: "done" }, 550);
  assert.equal(m.requestEject("nvme0", 0).error,
    "not-removable");
  assert.equal(m.requestEject("usb0", 600)
    .intent.type, "storage-eject");
});

check("storage: snapshot restores stale", () => {
  const m = storageFixture();
  const trim = m.requestTrim("root", 0);
  assert.equal(trim.intent.type, "storage-trim");
  const snap = JSON.parse(JSON.stringify(
    m.snapshot()));
  const n = StorageDisksModel.createStorage();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.disk("nvme0").available, false);
  assert.equal(n.partition("root").mountPoint, null);
  assert.equal(n.job(trim.job.id).phase,
    "interrupted");
  assert.equal(n.health(1000).stale, true);
  assert.equal(n.requestMount("usb-free", null, 0)
    .error, "disk-unavailable");
  const bad = n.restore({ disks: [{ id: "x",
    name: "X", kind: "ssd", sizeBytes: 10,
    encryptionKey: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.disks().length, 2); // rolled back
});

// ---------------- R58 VMs / containers ----------------
function virtFixture() {
  const m = VirtualizationModel
    .createVirtualization();
  const GB = 1073741824;
  m.reportHost({ cpuCores: 4, ramBytes: 8 * GB,
    accel: "kvm", storageFreeBytes: 100 * GB }, 0);
  m.reportGuests([
    { id: "dev", name: "Dev VM", kind: "vm",
      image: "rustos.iso", os: "rustos", vcpus: 2,
      ramBytes: 2 * GB, diskBytes: 20 * GB,
      autostart: true,
      ports: [{ host: 2222, guest: 22 }],
      sharedFolders: [{ hostPath: "/home/erin/code",
        guestPath: "/code" }],
      snapshots: [{ id: "snap-a", name: "clean",
        createdMs: 0, sizeBytes: GB }] },
    { id: "web", name: "Web", kind: "container",
      image: "web:latest", vcpus: 1,
      ramBytes: 512 * 1048576, autostart: true,
      ports: [{ host: 8080, guest: 80 }] },
    { id: "big", name: "Zulu VM", kind: "vm",
      image: "big.iso", vcpus: 8,
      ramBytes: 7 * GB, autostart: true,
      ports: [{ host: 2222, guest: 22 }] },
  ], 0);
  return m;
}

check("virt: capacity, autostart, conflicts", () => {
  const m = virtFixture();
  const cap = m.capacity();
  assert.equal(cap.cpuCap, 8); // 4 cores x2 overcommit
  assert.equal(cap.ramCap, 7516192768);
  // big does not fit after dev+web and its port
  // collides with dev: skipped, named.
  const plan = m.autostartPlan();
  assert.deepEqual(plan.planned, ["dev", "web"]);
  assert.equal(plan.skipped[0].guestId, "big");
  const start = m.requestStart("dev", 1000);
  // With dev live, big no longer fits / port taken.
  assert.equal(m.requestStart("big", 1000).ok,
    false);
  assert.equal(start.intent.type, "vm-start");
  assert.equal(start.guest.state, "starting");
  m.reportState("dev", { state: "running" }, 2000);
  const stats = m.reportStats("dev",
    { cpuPct: 150, ramUsedBytes: 1073741824 }, 3000);
  assert.equal(stats.stats.cpuPct, 150);
  assert.equal(m.patchGuest("dev",
    { ramBytes: 4294967296 }).error, "guest-live");
  assert.equal(m.patchGuest("dev",
    { name: "Dev VM 2" }).ok, true);
  m.undo();
  assert.equal(m.guest("dev").name, "Dev VM");
});

check("virt: lifecycle, snapshots, secrets", () => {
  const m = virtFixture();
  m.requestStart("web", 0);
  m.reportState("web", { state: "running" }, 100);
  assert.equal(m.requestSuspend("web", 200).error,
    "containers-cannot-suspend");
  assert.equal(m.requestStop("web",
    { force: true }, 200).error, "confirm-required");
  assert.equal(m.requestStop("web", {}, 200)
    .intent.type, "container-stop");
  m.reportState("web", { state: "stopped" }, 300);
  const snap = m.requestSnapshot("dev", "before",
    400);
  assert.equal(snap.intent.type, "vm-snapshot-create");
  assert.equal(m.requestSnapshotRestore("dev",
    "snap-a", {}, 500).error, "confirm-required");
  assert.equal(m.requestSnapshotRestore("dev",
    "snap-a", { confirmed: true }, 500)
    .intent.type, "vm-snapshot-restore");
  assert.equal(m.requestCreate({ id: "evil",
    name: "Evil", kind: "vm", image: "x.iso",
    vcpus: 1, ramBytes: 1073741824,
    password: "hunter2" }, 600).error,
    "secret-field");
  assert.equal(JSON.stringify(m.snapshot())
    .indexOf("hunter2"), -1);
  const clone = m.requestClone("dev", "dev2", null,
    700);
  assert.equal(clone.guest.autostart, false);
  assert.equal(clone.guest.snapshots.length, 0);
  assert.equal(m.requestDelete("dev2", {}, 800)
    .error, "confirm-required");
  assert.equal(m.requestDelete("dev2",
    { confirmed: true, deleteDisks: true }, 800)
    .intent.deleteDisks, true);
});

check("virt: no-accel gate, snapshot restores stopped",
  () => {
  const m = virtFixture();
  m.requestStart("dev", 0);
  m.reportState("dev", { state: "running" }, 100);
  const snap = JSON.parse(JSON.stringify(
    m.snapshot()));
  const n = VirtualizationModel
    .createVirtualization();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.guest("dev").state, "stopped");
  assert.equal(n.guest("dev").stats, null);
  assert.equal(n.host().stale, true);
  n.reportHost({ cpuCores: 4,
    ramBytes: 8589934592, accel: "none" }, 2000);
  assert.equal(n.requestStart("dev", 2000).error,
    "no-acceleration");
  // Containers do not need acceleration.
  assert.equal(n.requestStart("web", 2000).ok, true);
  n.setSettings({ allowSoftwareVm: true });
  n.reportState("web", { state: "stopped" }, 3000);
  assert.equal(n.requestStart("dev", 3000).ok, true);
  const bad = n.restore({ guests: [{ id: "x",
    name: "X", kind: "vm", vcpus: 1,
    ramBytes: 1073741824, sshKey: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.guests().length, 3); // rolled back
});

// ---------------- R59 remote desktop ----------------
check("remote: approval subset, expiry, sharing off",
  () => {
  const m = RemoteDesktopModel.createRemoteDesktop();
  assert.equal(m.reportIncomingRequest(
    { id: "s1", peerName: "Joel" }, 0).error,
    "sharing-off");
  m.setSettings({ sharingEnabled: true,
    viewOnly: false, approvalTimeoutMs: 60000 }, 0);
  const req = m.reportIncomingRequest({ id: "s1",
    peerName: "Joel", device: "laptop",
    requestedPermissions: ["view", "control",
      "clipboard"] }, 0);
  assert.equal(req.needsApproval, true);
  // clipboard is policy-off, audio never requested:
  // neither can be granted.
  const ok = m.approveSession("s1",
    ["view", "control", "clipboard", "audio"], 1000);
  assert.deepEqual(ok.session.grantedPermissions,
    ["view", "control"]);
  m.reportIncomingRequest({ id: "s2",
    peerName: "Sam" }, 2000);
  const ticked = m.tick(70000);
  assert.equal(m.incomingSessions()
    .filter((s) => s.id === "s2")[0].state,
    "expired");
  assert.equal(ticked.intents[0].reason, "expired");
  const invite = m.requestInvite(70000);
  assert.equal(invite.intent.type,
    "remote-invite-create");
  assert.equal(JSON.stringify(m.snapshot())
    .indexOf("code"), -1);
  // Sharing off ends the live session + invite.
  const off = m.setSettings(
    { sharingEnabled: false }, 80000);
  assert.equal(off.intents[0].type,
    "remote-sharing-stop");
  assert.equal(m.incomingSessions()
    .filter((s) => s.id === "s1")[0].state, "ended");
  assert.equal(m.invite(80000), null);
  assert.equal(m.health(80000).score, 100);
});

check("remote: hosts, connect, transfer gates", () => {
  const m = RemoteDesktopModel.createRemoteDesktop();
  assert.equal(m.addHost({ id: "bad", name: "Bad",
    address: "user@host.example" }).error,
    "bad-address:bad");
  assert.equal(m.addHost({ id: "bad2", name: "Bad",
    address: "rdp://host.example" }).ok, false);
  assert.equal(m.addHost({ id: "ws", name: "Work",
    address: "ws.example", protocol: "rdp",
    username: "erin", password: "hunter2" }).error,
    "secret-field");
  m.addHost({ id: "ws", name: "Work",
    address: "WS.Example", protocol: "rdp",
    username: "erin", favorite: true }, 0);
  assert.equal(m.host("ws").address, "ws.example");
  assert.equal(m.host("ws").port, 3389);
  const conn = m.requestConnect("ws", 1000);
  assert.equal(conn.intent.credentialSetup,
    "host-prompt");
  assert.equal(m.requestConnect("ws", 1000).error,
    "already-connected");
  m.reportOutgoing({ state: "connected" }, 2000);
  assert.equal(m.host("ws").connectCount, 1);
  assert.equal(m.requestClipboardSync("to-remote",
    3000).error, "clipboard-disabled");
  m.setSettings({ outgoingClipboard: true });
  assert.equal(m.requestClipboardSync("to-remote",
    3000).intent.type, "remote-clipboard-sync");
  assert.equal(m.requestFileTransfer(
    { direction: "upload", fileName: "../x",
      sizeBytes: 10 }, 3000).error, "bad-file-name");
  assert.equal(m.requestFileTransfer(
    { direction: "upload", fileName: "big.iso",
      sizeBytes: 3000000000 }, 3000).error,
    "too-large");
  assert.equal(m.requestSendKeys("ctrl-alt-del",
    3000).intent.chord, "ctrl-alt-del");
  assert.equal(JSON.stringify(m.snapshot())
    .indexOf("hunter2"), -1);
});

check("remote: snapshot never resurrects sharing",
  () => {
  const m = RemoteDesktopModel.createRemoteDesktop();
  m.setSettings({ sharingEnabled: true,
    requireApproval: false }, 0);
  const req = m.reportIncomingRequest({ id: "s1",
    peerName: "Joel" }, 0);
  assert.equal(req.autoApproved, true);
  assert.equal(m.health(0).score < 100, true);
  m.addHost({ id: "ws", name: "Work",
    address: "ws.example" }, 0);
  const snap = JSON.parse(JSON.stringify(
    m.snapshot()));
  const n = RemoteDesktopModel.createRemoteDesktop();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.settings().sharingEnabled, false);
  assert.equal(n.incomingSessions().length, 0);
  assert.equal(n.outgoing(), null);
  assert.equal(n.hosts().length, 1);
  n.undo(); // no undo history after restore: no-op
  assert.equal(n.settings().sharingEnabled, false);
  const bad = n.restore({ hosts: [{ id: "x",
    name: "X", address: "x.example",
    pairingCode: "123456" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.hosts().length, 1); // rolled back
});

// ---------------- R60 registry / audit ----------------
function registryObservations() {
  const dir = new URL(".", import.meta.url)
    .pathname;
  const files = readdirSync(dir)
    .filter((f) => f.endsWith("-model.js")).sort();
  const sources = {};
  for (const f of files)
    sources[f] = readFileSync(dir + f, "utf8");
  const docs = readFileSync(
    dir + "../../docs/rustos-shell-models.md",
    "utf8");
  const docsRounds = [...docs.matchAll(
    /^## R(\d+) /gm)].map((x) => Number(x[1]));
  const version = readFileSync(
    dir + "../../VERSION", "utf8").trim();
  return { files, sources, docsRounds, version };
}

check("registry: catalog matches tree and docs", () => {
  const obs = registryObservations();
  const audit = ModelRegistryModel
    .auditCatalog(obs);
  assert.deepEqual(audit.failed, []);
  assert.equal(audit.entries, 61);
  assert.equal(audit.maxRound, 60);
  assert.equal(ModelRegistryModel.CATALOG
    .filter((e) => e.round === 57)[0].file,
    "storage-disks-model.js");
  // 0.99.99 / 9999 is the legacy-packed ceiling.
  assert.equal(obs.version, "0.99.99");
  assert.equal(ModelRegistryModel.packedVersion(
    obs.version), 9999);
  assert.equal(ModelRegistryModel.packedVersion(
    "0.99.100"), 10000); // would collide, not shipped
  assert.equal(ModelRegistryModel.packedVersion(
    "0.100.0"), 10000); // collides with 1.0.0
  assert.equal(ModelRegistryModel.packedVersion(
    "1.0.0"), 10000);
  const reg = ModelRegistryModel.createRegistry();
  assert.equal(reg.byCategory("system").length, 16);
  assert.equal(reg.search("remote")[0].round, 59);
  assert.equal(reg.register({ round: 61,
    file: "dock-model.js", global: "OtherModel",
    factory: "createOther", version: "0.99.0" })
    .error, "duplicate-entry");
});

check("registry: readiness is honest about 1.0", () => {
  const obs = registryObservations();
  const base = Object.assign({}, obs, {
    shellTestsPassed: 228, shellTestsTotal: 228,
    coreTestsPassed: 840, coreTestsTotal: 840,
    docsComplete: true, versionSweepClean: true });
  const notReady = ModelRegistryModel
    .readiness(base);
  assert.equal(notReady.readyFor1_0, false);
  assert.deepEqual(notReady.blockers,
    ["host-wiring", "on-box-proof",
     "api-stability-commitment"]);
  const ready = ModelRegistryModel.readiness(
    Object.assign({}, base, { hostWired: true,
      onBoxProof: true, apiFrozen: true }));
  assert.equal(ready.readyFor1_0, true);
  assert.equal(ready.verdict, "ready");
});

check("registry: audit names drift, snapshot", () => {
  const obs = registryObservations();
  const drift = ModelRegistryModel.auditCatalog(
    Object.assign({}, obs, {
      files: obs.files.concat(["mystery-model.js"]),
      docsRounds: obs.docsRounds
        .filter((r) => r !== 60) }));
  assert.equal(drift.ok, false);
  assert.equal(drift.failed.indexOf(
    "files-match-catalog") >= 0, true);
  assert.equal(drift.failed.indexOf(
    "docs-cover-rounds") >= 0, true);
  const reg = ModelRegistryModel.createRegistry();
  assert.equal(reg.register({ round: 61,
    file: "future-model.js", global: "FutureModel",
    factory: "createFuture", category: "system",
    version: "0.99.0", snapshot: true,
    subscribe: true }, 0).ok, true);
  const snap = JSON.parse(JSON.stringify(
    reg.snapshot()));
  const n = ModelRegistryModel.createRegistry();
  assert.equal(n.restore(snap, 1000).ok, true);
  assert.equal(n.byFile("future-model.js").round, 61);
  assert.equal(n.entries().length, 62);
  const bad = n.restore({ custom: [{ round: 62,
    file: "x-model.js", global: "XModel",
    factory: "createX", version: "0.99.0",
    token: "abc" }] });
  assert.equal(bad.ok, false);
  assert.equal(n.entries().length, 62);
});


// ------------- 0.99.1 host adapter -------------
check("host: validate names missing required", () => {
  const v = HostAdapter.validateHost({});
  assert.equal(v.ok, false);
  assert.deepEqual(v.missing, ["applyRect",
    "setVisibility", "focusWindow", "repaint"]);
  const fake = HostAdapter.createFakeHost();
  assert.equal(HostAdapter.validateHost(fake).ok, true);
});

check("host: fake host wiring controller+dock", () => {
  const wm = WmModel.createWM(
    { work: { x: 0, y: 0, w: 1280, h: 800 } });
  const spaces = WorkspacesModel.createWorkspaces(
    { count: 2 });
  const notify = NotificationsModel
    .createNotifications();
  const controller = ShellControllerModel
    .createShellController({ wm, workspaces: spaces,
      notifications: notify });
  const dock = DockModel.createDock();
  const host = HostAdapter.createFakeHost();
  const adapter = HostAdapter.createHostAdapter(
    { host, controller, dock });
  const open = adapter.dispatch({ kind: "open-window",
    id: "files", title: "Files",
    rect: { x: 10, y: 10, w: 400, h: 300 }, nowMs: 0 });
  assert.equal(open.handled, true);
  const click = adapter.clickDock("files");
  assert.equal(click.handled, true);
  assert.equal(host.state.dockClicks.length, 1);
  assert.equal(host.state.dockClicks[0].dispatchId,
    "dock:shell:files");
  const dnd = adapter.dispatch({ kind: "key",
    key: "super+shift+n", nowMs: 10 });
  assert.equal(host.state.dnd, true);
  assert.equal(dnd.unrouted.length, 0);
  assert.equal(host.state.repaints >= 3, true);
  assert.equal(adapter.stats().errors, 0);
});

check("host: unrouted + host throw never silent", () => {
  const host = HostAdapter.createFakeHost();
  delete host.onIntent;
  const seen = [];
  const adapter = HostAdapter.createHostAdapter(
    { host, onUnrouted: (i) => seen.push(i && i.type) });
  const r = adapter.handleIntents([
    { type: "mystery-intent" }, null,
    { type: "dock-pin", pinned: true }]);
  assert.equal(r.unrouted.length, 2);
  assert.deepEqual(r.routed, ["dock-pin"]);
  assert.equal(host.state.dockPinned, true);
  assert.equal(seen.length, 2);
  const boom = HostAdapter.createHostAdapter({
    host: { applyRect() { throw new Error("no"); },
      setVisibility() {}, focusWindow() {},
      repaint() {} } });
  const r2 = boom.handleIntents([{ type: "apply-rect",
    id: "w", rect: { x: 0, y: 0, w: 1, h: 1 } }]);
  assert.equal(r2.errors.length, 1);
  assert.equal(r2.unrouted.length, 1);
});

// ------------- 0.99.2 persistence -------------
check("persist: save/load/restore round-trip", () => {
  const tray = TrayClockModel.createTrayClock();
  tray.setClockPrefs({ hour12: true, seconds: true });
  const grid = LauncherGridModel.createLauncherGrid(
    { apps: [{ name: "files", title: "Files" }] });
  grid.pin("files");
  const store = PersistenceAdapter
    .createSnapshotStore({});
  const saved = store.save({ tray, launcher: grid },
    1234);
  assert.equal(saved.ok, true);
  assert.deepEqual(saved.saved, ["tray", "launcher"]);
  const tray2 = TrayClockModel.createTrayClock();
  const grid2 = LauncherGridModel.createLauncherGrid(
    { apps: [{ name: "files", title: "Files" }] });
  const rep = store.restoreInto(
    { tray: tray2, launcher: grid2 });
  assert.equal(rep.ok, true);
  assert.deepEqual(rep.restored.sort(),
    ["launcher", "tray"]);
  assert.equal(tray2.snapshot().hour12, true);
  assert.deepEqual(grid2.snapshot().pins, ["files"]);
});

check("persist: v1 migration + too-new refused", () => {
  const storage = PersistenceAdapter
    .createMemoryStorage();
  const store = PersistenceAdapter
    .createSnapshotStore({ storage });
  storage.set(store.key(), JSON.stringify(
    { tray: { hour12: true } }));
  const loaded = store.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.migratedFrom, 1);
  assert.equal(loaded.envelope.version, 2);
  storage.set(store.key(), JSON.stringify(
    { format: "tok-ui-snapshot", version: 99,
      models: {} }));
  assert.equal(store.load().reason,
    "version-too-new");
  storage.set(store.key(), "{not json");
  assert.equal(store.load().reason, "corrupt-json");
});

check("persist: secret refused, no-restore honest", () => {
  const store = PersistenceAdapter
    .createSnapshotStore({});
  const bad = store.save({ vault: { nested:
    { apiToken: "x" } } }, 0);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "secret-key");
  const dock = DockModel.createDock();
  const tray = TrayClockModel.createTrayClock();
  assert.equal(store.save({ dock, tray }, 0).ok, true);
  // 0.99.9: dock restores like tray now.
  const rep = store.restoreInto({
    dock: DockModel.createDock(),
    tray: TrayClockModel.createTrayClock() });
  assert.deepEqual(rep.restored.sort(),
    ["dock", "tray"]);
  assert.deepEqual(rep.skipped, []);
  // A snapshot-only stub still reports no-restore,
  // and a bare-boolean restore never reads restored.
  const stubStore = PersistenceAdapter
    .createSnapshotStore({});
  stubStore.save({ stub: { x: 1 },
    booly: { x: 2 } }, 0);
  const stubRep = stubStore.restoreInto({
    stub: { snapshot: () => ({ x: 1 }) },
    booly: { restore: () => true } });
  assert.deepEqual(stubRep.skipped,
    [{ name: "stub", reason: "no-restore" }]);
  assert.equal(stubRep.failed[0].reason,
    "restore-no-ok");
  // wm: a malformed snapshot fails by name;
  // restore(id) un-minimize is untouched (below).
  const wmStore = PersistenceAdapter
    .createSnapshotStore({});
  wmStore.save({ wm: { windows: [] } }, 0);
  const wmRep = wmStore.restoreInto(
    { wm: WmModel.createWM() });
  assert.equal(wmRep.restored.length, 0);
  assert.equal(wmRep.failed[0].reason,
    "bad-snapshot");
});

// ------------- 0.99.3 view descriptors -------------
check("view: dock/notifications descriptors + ids", () => {
  const dock = DockModel.createDock();
  const d = ViewDescriptors.dockDescriptor(dock.view());
  assert.equal(d.id, "dock");
  const kids = d.children[0].children;
  assert.equal(kids.some(
    (k) => k.id === "dock:files"), true);
  const notify = NotificationsModel
    .createNotifications();
  notify.push({ app: "mail", title: "Hi",
    actions: [{ id: "open", label: "Open" }] }, 0);
  notify.setDnd(true, 0);
  const n = ViewDescriptors
    .notificationsDescriptor(notify.view());
  const flat = JSON.stringify(n);
  assert.equal(flat.includes("notify:dnd"), true);
  assert.equal(flat.includes("no notifications") ||
    flat.includes("queued") ||
    flat.includes("Hi"), true);
});

check("view: tray/launcher + shell composition", () => {
  const tray = TrayClockModel.createTrayClock();
  tray.setItem({ id: "wifi", kind: "network",
    label: "WiFi", badge: "!" });
  const t = ViewDescriptors.trayDescriptor(
    tray.view(0, 0));
  const flat = JSON.stringify(t);
  assert.equal(flat.includes("tray:wifi"), true);
  assert.equal(flat.includes("tray:clock"), true);
  const grid = LauncherGridModel.createLauncherGrid(
    { apps: [{ name: "files", title: "Files",
      icon: "folder" }] });
  grid.pin("files");
  const shell = ViewDescriptors.shellDescriptor({
    launcher: grid.suggested(12, 0), tray: tray.view(0, 0) });
  assert.equal(shell.children[0].children.length, 2);
  const empty = ViewDescriptors.shellDescriptor(null);
  assert.equal(empty.id, "shell");
});

check("view: toTui escapes and hyphenates ids", () => {
  const src = ViewDescriptors.toTui(
    ViewDescriptors.notificationsDescriptor({
      dnd: false, queued: 0, held: 0,
      visible: [{ id: "n1", app: "mail",
        title: 'Say "hi" \\ now', body: "",
        priority: "normal", count: 1,
        actions: [{ id: "open", label: "Open" }] }] }));
  assert.equal(src.includes('Say \\"hi\\"'), true);
  assert.equal(src.includes("id=notify-n1-open"), true);
  assert.equal(src.includes("id=notify:"), false);
  const bad = ViewDescriptors.toTui(
    ViewDescriptors.dockDescriptor(null));
  assert.equal(bad.includes("dock unavailable"), true);
});

// ------------- 0.99.4 audit/proof docs -------------
check("audit: docs name blockers, no 1.0 claim", () => {
  const dir = new URL(".", import.meta.url).pathname;
  const audit = readFileSync(
    dir + "../../docs/api-stability-audit.md", "utf8");
  for (const needle of ["host integration",
      "target-device", "API-stability", "0.100.0",
      "not ready"])
    assert.equal(audit.includes(needle), true, needle);
  const proof = readFileSync(dir +
    "../../hosts/proof/proof-shell-host.sh", "utf8");
  assert.equal(proof.includes(
    "shell-models.test.mjs"), true);
  assert.equal(proof.includes("COMPLETED"), true);
});

check("audit: adapters stay out of model catalog", () => {
  const dir = new URL(".", import.meta.url).pathname;
  const files = readdirSync(dir);
  for (const f of ["host-adapter.js",
      "persistence-adapter.js",
      "view-descriptors.js", "intent-registry.js",
      "version-compat.js",
      "runtime-host-harness.js",
      "stress-harness.js", "fuzz-harness.js",
      "descriptor-a11y-audit.js", "i18n-catalog.js",
      "theme-tokens-editor.js",
      "keyboard-navigation.js",
      "drag-drop-surfaces.js", "undo-history.js",
      "command-palette.js", "gesture-touch.js",
      "pen-tablet.js", "gamepad-navigation.js",
      "voice-control.js", "animation-timeline.js",
      "layout-constraints.js", "data-grid.js",
      "form-wizard.js", "chart-graph.js",
      "tree-outline.js", "rich-text-input.js",
      "date-time-picker.js", "color-picker.js",
      "emoji-symbol-picker.js", "font-picker.js",
      "icon-picker.js", "menu-context.js",
      "dialog-modal.js", "tooltip-popover.js",
      "tabs-accordion-carousel.js"])
    assert.equal(files.includes(f), true, f);
  assert.equal(files.filter(
    (f) => f.endsWith("-model.js")).length, 61);
});

check("audit: end-to-end fake-host shell flow", () => {
  const dock = DockModel.createDock();
  const notify = NotificationsModel
    .createNotifications();
  const tray = TrayClockModel.createTrayClock();
  const host = HostAdapter.createFakeHost();
  const adapter = HostAdapter.createHostAdapter(
    { host, dock });
  adapter.clickDock("terminal");
  notify.push({ app: "mail", title: "Done" }, 0);
  const src = ViewDescriptors.toTui(
    ViewDescriptors.shellDescriptor({
      dock: dock.view(), notifications: notify.view(),
      tray: tray.view(0, 0) }));
  assert.equal(src.includes("button \"Terminal\""),
    true);
  assert.equal(host.state.dockClicks[0].id,
    "terminal");
  const store = PersistenceAdapter
    .createSnapshotStore({});
  assert.equal(store.save({ tray }, 0).ok, true);
});


// ------------- 0.99.5 snapshot asymmetry -------------
check("snap: dock-visibility round-trip, transient reset",
  () => {
  const d = DockVisibilityModel.createDockVisibility(
    { edge: "right", size: 96, pinned: true,
      hideMode: "overlap", hideDelayMs: 250 });
  d.pointerMove(1200, 400, 0);
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  const n = DockVisibilityModel.createDockVisibility();
  const r = n.restore(snap);
  assert.equal(r.ok, true);
  assert.equal(n.view().edge, "right");
  assert.equal(n.view().size, 96);
  assert.equal(n.view().pinned, true);
  assert.equal(n.view().hideMode, "overlap");
  assert.equal(n.view().hideAt, null);
  assert.equal(n.view().visible, true);
  assert.equal(n.restore(null).ok, false);
  assert.equal(n.restore([1]).ok, false);
});

check("snap: screenshot selection round-trip, drag idle",
  () => {
  const m = ScreenshotModel.createScreenshot(
    { aspect: "16:9", delayMs: 500 });
  m.begin(10, 10);
  m.drag(330, 190);
  assert.equal(m.end().ok, true);
  const n = ScreenshotModel.createScreenshot();
  assert.equal(n.restore(JSON.parse(JSON.stringify(
    m.snapshot()))).ok, true);
  assert.equal(n.view().state, "selected");
  assert.deepEqual(n.view().rect,
    { x: 10, y: 10, w: 320, h: 180 });
  assert.equal(n.view().delayMs, 500);
  assert.equal(n.capture().intent.type, "capture");
  // Mid-drag snapshot restores idle, never selecting.
  m.begin(0, 0);
  const n2 = ScreenshotModel.createScreenshot();
  n2.restore(m.snapshot());
  assert.equal(n2.view().state, "idle");
  assert.equal(n2.view().rect, null);
  assert.equal(n2.restore("nope").ok, false);
});

check("snap: switcher MRU round-trip, cycle never restores",
  () => {
  const w = WindowSwitcherModel.createWindowSwitcher();
  w.noteFocus("files", { title: "Files", app: "files" });
  w.noteFocus("term", { title: "Term", minimized: true });
  w.begin(1);
  assert.equal(w.active(), true);
  const n = WindowSwitcherModel.createWindowSwitcher();
  assert.equal(n.restore(JSON.parse(JSON.stringify(
    w.snapshot()))).ok, true);
  assert.deepEqual(n.mru(), ["term", "files"]);
  assert.equal(n.active(), false);
  assert.equal(n.view().items[0].minimized, true);
  assert.equal(n.view().items[1].title, "Files");
  assert.equal(n.restore({ windows: "no" }).ok, false);
  // Duplicate ids in a snapshot land once.
  n.restore({ windows: [{ id: "a" }, { id: "a" },
    { id: "b" }] });
  assert.deepEqual(n.mru(), ["a", "b"]);
});

check("snap: controller aggregate restore report honest",
  () => {
  const build = () => {
    const wm = WmModel.createWM(
      { work: { x: 0, y: 0, w: 1280, h: 800 } });
    const dockVis = DockVisibilityModel
      .createDockVisibility({ pinned: true });
    const switcher = WindowSwitcherModel
      .createWindowSwitcher();
    const spaces = WorkspacesModel
      .createWorkspaces({ count: 2 });
    const notify = NotificationsModel
      .createNotifications();
    return ShellControllerModel.createShellController(
      { wm, dockVisibility: dockVis, switcher,
        workspaces: spaces, notifications: notify });
  };
  const c = build();
  c.openWindow("files", { x: 0, y: 0, w: 300, h: 200 },
    "Files", 0);
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  assert.equal(snap.dockVisibility.pinned, true);
  assert.deepEqual(snap.switcher.mru, ["files"]);
  const n = build();
  const rep = n.restore(snap, 0);
  assert.equal(rep.ok, true);
  // 0.99.9: wm/workspaces/notifications restore too;
  // the whole controller snapshot comes back.
  assert.deepEqual(rep.restored.sort(),
    ["dockVisibility", "notifications", "switcher",
     "wm", "workspaces"]);
  assert.deepEqual(rep.skipped, []);
  assert.equal(n.restore({}).ok, false);
  assert.equal(n.restore(null).ok, false);
  // Persistence envelope carries the controller too.
  const store = PersistenceAdapter
    .createSnapshotStore({});
  assert.equal(store.save({ controller: c }, 0).ok, true);
  const rep2 = store.restoreInto({ controller: build() });
  assert.deepEqual(rep2.restored, ["controller"]);
});

// ------------- 0.99.6 intent registry -------------
check("intent: core vocabulary validates, fields checked",
  () => {
  assert.equal(IntentRegistry.CORE_TYPES.length, 35);
  assert.equal(IntentRegistry.types().length, 810);
  const ok = IntentRegistry.validateIntent(
    { type: "dock-click", app: "paint", id: "brush",
      dispatchId: "dock:paint:brush", futureField: 1 });
  assert.equal(ok.ok, true);
  assert.equal(ok.hostMethod, "dockClick");
  assert.deepEqual(ok.extraFields, ["futureField"]);
  const missing = IntentRegistry.validateIntent(
    { type: "apply-rect", id: "w" });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.errors, ["missing-field:rect"]);
  const wrong = IntentRegistry.validateIntent(
    { type: "dock-pin", pinned: "yes" });
  assert.deepEqual(wrong.errors,
    ["bad-field-kind:pinned"]);
  assert.equal(IntentRegistry.validateIntent(null).ok,
    false);
  const batch = IntentRegistry.validateIntents([
    { type: "dnd", dnd: true },
    { type: "capture", mode: "region",
      rect: { x: 0, y: 0, w: 8, h: 8 }, delayMs: 0 }]);
  assert.equal(batch.ok, true);
});

check("intent: unknown forward-compat + register rules",
  () => {
  const unknown = { type: "future-intent", x: 1 };
  assert.equal(IntentRegistry.validateIntent(unknown)
    .ok, false);
  const fwd = IntentRegistry.validateIntent(unknown,
    { allowUnknown: true });
  assert.equal(fwd.ok, true);
  assert.equal(fwd.known, false);
  const reg = IntentRegistry.createIntentRegistry();
  const entry = { type: "future-mail-send",
    owner: "mail", required: { id: "string" } };
  assert.equal(reg.registerIntent(entry).ok, true);
  assert.equal(reg.registerIntent(entry).idempotent,
    true);
  const clash = reg.registerIntent(
    { type: "future-mail-send", owner: "other",
      required: {} });
  assert.equal(clash.ok, false);
  assert.equal(reg.registerIntent({ type: "Bad Type",
    owner: "x" }).ok, false);
  assert.equal(reg.validateIntent(
    { type: "future-mail-send", id: "m1" }).ok, true);
  // Isolated instance is core-only until completed;
  // the default registry is complete (0.99.10).
  assert.equal(reg.has("mail-send"), false);
  assert.equal(IntentRegistry.has("mail-send"), true);
  assert.equal(reg.registerAppIntents().ok, true);
  assert.equal(reg.has("mail-send"), true);
});

check("intent: registry matches host adapter routes",
  () => {
  const audit = IntentRegistry.auditHostRoutes(
    HostAdapter.ROUTED_TYPES);
  assert.deepEqual(audit, { ok: true, missing: [],
    unrouted: [] });
  // focus-window now routes to the required
  // focusWindow host method instead of onIntent.
  const host = HostAdapter.createFakeHost();
  const adapter = HostAdapter.createHostAdapter({ host });
  const r = adapter.handleIntents(
    [{ type: "focus-window", id: "files" }]);
  assert.deepEqual(r.routed, ["focus-window"]);
  assert.equal(host.state.focused, "files");
  assert.equal(host.state.otherIntents.length, 0);
});

// ------------- 0.99.7 packed version proposal -------------
check("version: legacy refuses collision, v2 distinct",
  () => {
  assert.equal(VersionCompat.legacyPacked("0.99.8"),
    9908);
  assert.equal(VersionCompat.legacyPacked("1.0.0"),
    10000);
  // The collision the proposal exists for: refused,
  // never silently packed to 10000.
  assert.equal(VersionCompat.legacyPacked("0.100.0"),
    null);
  assert.equal(VersionCompat.legacyRepresentable(
    "0.100.0"), false);
  assert.equal(VersionCompat.packedV2("0.99.8"), 99008);
  assert.equal(VersionCompat.packedV2("0.100.0"),
    100000);
  assert.equal(VersionCompat.packedV2("1.0.0"), 1000000);
  assert.equal(VersionCompat.decodeV2(100000).version,
    "0.100.0");
});

check("version: compare + legacy decode ambiguity named",
  () => {
  assert.equal(VersionCompat.compareVersions(
    "0.100.0", "0.99.8"), 1);
  assert.equal(VersionCompat.compareVersions(
    "1.0.0", "0.100.0"), 1);
  assert.equal(VersionCompat.atLeast("0.99.8",
    "0.99.8"), true);
  assert.equal(VersionCompat.compareVersions("x",
    "0.99.8"), null);
  assert.equal(VersionCompat.parseVersion("01.2.3"),
    null);
  const d = VersionCompat.decodeLegacy(10000);
  assert.equal(d.version, "1.0.0");
  assert.equal(d.ambiguous, true);
  const conv = VersionCompat.convertLegacyToV2(9908);
  assert.deepEqual([conv.version, conv.packedV2,
    conv.ambiguous], ["0.99.8", 99008, false]);
  const dir = new URL(".", import.meta.url).pathname;
  const proposal = readFileSync(dir +
    "../../docs/version-encoding-proposal.md", "utf8");
  for (const needle of ["tu_version_packed_v2",
      "no breaking change", "Decision required"])
    assert.equal(proposal.includes(needle), true,
      needle);
});

// ------------- 0.99.8 runtime host harness -------------
check("harness: publish-dock queue + click dispatch back",
  () => {
  const dock = DockModel.createDock();
  const dispatched = [];
  const harness = RuntimeHostHarness
    .createRuntimeHostHarness({ dock,
      onDispatch: (app, id) => dispatched.push(id) });
  const r = harness.handleQueued({ op: 2002,
    b: "paint\tpublish-dock",
    c: JSON.stringify({ app: "paint", icons: [
      { id: "brush", title: "Brush", icon: "star" },
      { id: "bogus", title: "Bogus", icon: "nope" }] }) });
  assert.equal(r.ok, true);
  assert.equal(r.icons, 2);
  harness.setActive("paint");
  assert.deepEqual(dock.view().icons.map((i) => i.id),
    ["brush", "bogus"]);
  // Unknown icon name normalised by the dock model.
  assert.equal(dock.view().icons[1].icon, "star");
  const click = harness.clickDock("brush");
  assert.equal(click.ok, true);
  assert.equal(click.delivered, true);
  assert.deepEqual(dispatched, ["dock:paint:brush"]);
  assert.equal(IntentRegistry.validateIntent(
    click.intent).ok, true);
  assert.equal(harness.clickDock("missing").ok, false);
});

check("harness: spoof/unknown refused, never silent", () => {
  const dock = DockModel.createDock();
  const harness = RuntimeHostHarness
    .createRuntimeHostHarness({ dock });
  harness.handleShellAction("paint", "publish-dock",
    JSON.stringify({ app: "paint",
      icons: [{ id: "brush", title: "Brush" }] }));
  const spoof = harness.handleShellAction("notes",
    "publish-dock", JSON.stringify({ app: "paint",
      icons: [{ id: "x", title: "X" }] }));
  assert.equal(spoof.ok, false);
  assert.equal(spoof.reason, "app-mismatch");
  assert.deepEqual(dock.iconsFor("paint")
    .map((i) => i.id), ["brush"]);
  const steal = harness.handleShellAction("notes",
    "unpublish-dock", "paint");
  assert.equal(steal.ok, false);
  assert.equal(dock.iconsFor("paint").length, 1);
  const unknown = harness.handleShellAction("paint",
    "teleport", "");
  assert.equal(unknown.unrouted, true);
  assert.equal(harness.handleQueued({ op: 9999,
    b: "paint\topen", c: "" }).ok, false);
  const stats = harness.stats();
  assert.equal(stats.refused >= 3, true);
  assert.equal(stats.unrouted, 1);
});

check("harness: prelude publishDock end-to-end, two apps",
  () => {
  const queued = [];
  const sandbox = { console,
    __tokHost: (op, a, b, c) => {
      queued.push({ op, b, c });
      return queued.length;
    } };
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(
    new URL("../prelude.js", import.meta.url), "utf8"),
    sandbox);
  const paint = sandbox.__rtCtx("paint",
    "shell/paint.js");
  const notes = sandbox.__rtCtx("notes",
    "shell/notes.js");
  paint.shell.publishDock(
    [{ id: "brush", title: "Brush", icon: "star" }]);
  notes.shell.publishDock(
    [{ id: "new", title: "New note", icon: "file" }]);
  const dock = DockModel.createDock();
  const dispatched = [];
  const harness = RuntimeHostHarness
    .createRuntimeHostHarness({ dock,
      onDispatch: (app, id) =>
        dispatched.push(app + ":" + id) });
  assert.deepEqual(harness.drain(queued)
    .map((r) => r.ok), [true, true]);
  harness.setActive("paint");
  assert.equal(dock.view().source, "app");
  harness.clickDock("brush");
  assert.deepEqual(dispatched,
    ["paint:dock:paint:brush"]);
  harness.setActive("notes");
  assert.deepEqual(dock.view().icons.map((i) => i.id),
    ["new"]);
  notes.shell.unpublishDock();
  harness.drain(queued.slice(2));
  assert.equal(dock.view().source, "fallback");
  assert.equal(harness.stats().published, 2);
  assert.equal(harness.stats().unpublished, 1);
});


// ------------- 0.99.9 snapshot restore completion ----
check("snap: dock round-trip, editing never restores",
  () => {
  const d = DockModel.createDock();
  d.publish("paint", [
    { id: "brush", title: "Brush", icon: "star" },
    { id: "bogus", title: "Bogus", icon: "nope" }]);
  d.setActive("paint");
  d.setEditing(true);
  const n = DockModel.createDock();
  const r = n.restore(JSON.parse(JSON.stringify(
    d.snapshot())));
  assert.equal(r.ok, true);
  assert.equal(n.activeApp(), "paint");
  assert.equal(n.editing(), false);
  assert.deepEqual(n.view().icons.map((i) => i.id),
    ["brush", "bogus"]);
  assert.equal(n.view().icons[1].icon, "star");
  assert.equal(n.click("brush").dispatchId,
    "dock:paint:brush");
  // Bad sets dropped + counted, caps re-applied.
  const bad = n.restore({ active: "paint", apps: {
    "bad app!": [], paint: [{ id: "x", title: "X" },
      { id: "x", title: "Dup" }] },
    fallback: "nope" });
  assert.equal(bad.ok, true);
  assert.equal(bad.dropped >= 2, true);
  assert.deepEqual(n.iconsFor("paint")
    .map((i) => i.id), ["x"]);
  assert.equal(n.restore(null).ok, false);
  assert.equal(n.restore([1]).ok, false);
});

check("snap: notifications round-trip + expiry honesty",
  () => {
  const m = NotificationsModel.createNotifications(
    { maxVisible: 2 });
  m.push({ id: "a", app: "mail", title: "A",
    priority: "high", ttlMs: 5000,
    actions: [{ id: "open", label: "Open" }] }, 0);
  m.push({ id: "b", app: "chat", title: "B",
    priority: "critical" }, 0);
  m.push({ id: "c", app: "chat", title: "C" }, 0);
  const snap = JSON.parse(JSON.stringify(
    m.snapshot(1000)));
  const n = NotificationsModel.createNotifications(
    { maxVisible: 2 });
  const r = n.restore(snap, 1000);
  assert.equal(r.ok, true);
  assert.equal(r.loaded, 3);
  assert.equal(n.view().visible.length, 2);
  assert.equal(n.view().queued, 1);
  // Remaining TTL survived: a expires at 1000+4000.
  assert.deepEqual(n.tick(4999).expired, []);
  assert.deepEqual(n.tick(5000).expired, ["a"]);
  // Legacy snapshot (no remainingMs): a visible item
  // whose expiresAt passed while away is dropped.
  const legacy = { dnd: false, items: [
    { id: "old", app: "x", title: "Old",
      priority: "normal", state: "visible",
      expiresAt: 100, actions: [] },
    { id: "keep", app: "x", title: "Keep",
      priority: "critical", state: "visible",
      expiresAt: null, actions: [] }] };
  const n2 = NotificationsModel
    .createNotifications();
  const r2 = n2.restore(legacy, 1000);
  assert.equal(r2.expired, 1);
  assert.deepEqual(n2.view().visible
    .map((i) => i.id), ["keep"]);
  assert.equal(n2.restore({ items: "no" }).ok, false);
  // DND restores and holds non-critical.
  const dnd = NotificationsModel
    .createNotifications();
  dnd.restore({ dnd: true, items: [
    { id: "q", title: "Q", priority: "normal",
      state: "queued", actions: [] }] }, 0);
  assert.equal(dnd.view().held, 1);
});

check("snap: workspaces round-trip, tile recomputed",
  () => {
  const w = WorkspacesModel.createWorkspaces(
    { count: 3, gap: 8 });
  w.register("files", { x: 10, y: 10, w: 300,
    h: 200 }, { title: "Files", workspace: 1 });
  w.tile("files", "left");
  w.switchTo(1);
  const n = WorkspacesModel.createWorkspaces();
  const r = n.restore(JSON.parse(JSON.stringify(
    w.snapshot())));
  assert.equal(r.ok, true);
  assert.equal(n.activeIndex(), 1);
  assert.deepEqual(n.workspaceNames(),
    ["1", "2", "3"]);
  const win = n.get("files");
  assert.equal(win.tiled, "left");
  assert.deepEqual(win.rect, w.get("files").rect);
  assert.deepEqual(win.restoreRect,
    { x: 10, y: 10, w: 300, h: 200 });
  assert.equal(n.untile("files").rect.x, 10);
  // Hostile snapshot: dup ids, unknown zone, window
  // past the names -> active workspace, floating.
  const bad = n.restore({ active: 9, workspaces: [
    { name: "one" }, { name: "one" }],
    windows: [
      { id: "a", workspace: 7, tiled: "sideways",
        rect: { x: 0, y: 0, w: 100, h: 100 } },
      { id: "a", workspace: 0,
        rect: { x: 0, y: 0, w: 100, h: 100 } }] });
  assert.equal(bad.ok, true);
  assert.equal(bad.dropped >= 2, true);
  assert.equal(n.get("a").workspace, 0);
  assert.equal(n.get("a").tiled, "");
  assert.equal(n.restore("nope").ok, false);
});

check("snap: wm restore(snap) vs restore(id) both live",
  () => {
  const wm = WmModel.createWM({ workArea:
    { x: 0, y: 0, w: 1280, h: 800 } });
  wm.open("files", { x: 10, y: 10, w: 400, h: 300 },
    "Files");
  wm.open("term", { x: 60, y: 60, w: 400, h: 300 },
    "Term");
  wm.maximize("term");
  wm.minimize("files");
  wm.open("gone", { x: 0, y: 0, w: 200, h: 150 });
  wm.close("gone");
  const snap = JSON.parse(JSON.stringify(
    wm.snapshot()));
  const n = WmModel.createWM({ workArea:
    { x: 0, y: 0, w: 1280, h: 800 } });
  const r = n.restore(snap);
  assert.equal(r.ok, true);
  assert.equal(r.windows, 3);
  assert.equal(n.get("term").maximized, true);
  assert.deepEqual(
    [n.get("term").w, n.get("term").h], [1280, 800]);
  assert.equal(n.get("files").minimized, true);
  assert.equal(n.get("gone").open, false);
  assert.equal(n.focusedId(), "term");
  // Un-minimize by id still returns a bare boolean.
  assert.equal(n.restore("files"), true);
  assert.equal(n.get("files").minimized, false);
  assert.equal(n.focusedId(), "files");
  assert.equal(n.restore("missing"), false);
  // Stored focus closed/minimized -> fallback.
  const n2 = WmModel.createWM();
  n2.restore({ focused: "gone", components: [
    { name: "gone", open: false, z: 1,
      x: 0, y: 0, w: 200, h: 150 },
    { name: "live", open: true, z: 2,
      x: 0, y: 0, w: 200, h: 150 }] });
  assert.equal(n2.focusedId(), "live");
  assert.equal(n2.restore({ windows: [] }).ok, false);
  assert.equal(n2.restore(null), false);
});

check("snap: apps launcher/terminal/files/settings",
  () => {
  const launcher = AppsModel.createLauncher();
  launcher.setQuery("term");
  const l2 = AppsModel.createLauncher([]);
  assert.equal(l2.restore(JSON.parse(JSON.stringify(
    launcher.snapshot()))).ok, true);
  assert.equal(l2.query(), ""); // transient resets
  assert.equal(l2.apps().length, 4);
  assert.equal(l2.launch("terminal").type, "launch");

  const term = AppsModel.createTerminal(
    { maxLines: 3, maxHistory: 2 });
  term.feed("one\ntwo\nthree\nfour\npartial");
  term.type("ls");
  term.submit();
  term.type("draft");
  const t2 = AppsModel.createTerminal(
    { maxLines: 3, maxHistory: 2 });
  assert.equal(t2.restore(term.snapshot()).ok, true);
  assert.deepEqual(t2.lines(),
    ["two", "three", "four"]);
  assert.equal(t2.partial(), ""); // PTY state resets
  assert.deepEqual(t2.history(), ["ls"]);
  assert.equal(t2.input(), "draft");

  const files = AppsModel.createFiles(
    { root: "/home" });
  files.goTo("/home/docs");
  files.setSort("size", true);
  files.setFilter("rep");
  const f2 = AppsModel.createFiles({ root: "/home" });
  const fr = f2.restore(files.snapshot());
  assert.equal(fr.ok, true);
  assert.equal(fr.needsList, true);
  assert.equal(f2.path(), "/home/docs");
  assert.deepEqual(f2.list(), []); // stale listing gone
  assert.equal(f2.sort().by, "size");
  // Path outside the root clamps home.
  assert.equal(f2.restore({ path: "/etc" }).path,
    "/home");

  const settings = AppsModel.createSettings();
  settings.set("appearance", "light");
  const s2 = AppsModel.createSettings();
  assert.equal(s2.restore(settings.snapshot()).ok,
    true);
  assert.equal(s2.get("appearance"), "light");
  assert.deepEqual(s2.dirty(), []);
  const partial = s2.restore(
    { appearance: "plaid", "dock-edit": true });
  assert.equal(partial.ok, false);
  assert.deepEqual(partial.applied, ["dock-edit"]);
});

// ------------- 0.99.10 intent registrations ------------
check("intent: app registrations complete vs sources",
  () => {
  const dir = new URL(".", import.meta.url).pathname;
  const sources = {};
  for (const f of readdirSync(dir))
    if (f.endsWith("-model.js") ||
        ["gesture-touch.js", "pen-tablet.js",
          "gamepad-navigation.js",
          "voice-control.js", "animation-timeline.js",
          "layout-constraints.js", "data-grid.js",
          "form-wizard.js", "chart-graph.js",
          "tree-outline.js", "rich-text-input.js",
          "date-time-picker.js", "color-picker.js",
          "emoji-symbol-picker.js", "font-picker.js",
          "icon-picker.js", "menu-context.js",
          "dialog-modal.js", "tooltip-popover.js",
          "tabs-accordion-carousel.js",
          "slider-range-stepper.js",
          "progress-spinner-skeleton.js",
          "badge-avatar-presence.js",
          "pagination-breadcrumb-stepper-nav.js",
          "toast-snackbar-queue.js",
          "rating-review.js",
          "tag-chip-token-input.js",
          "search-filter-sort-bar.js",
          "kanban-board.js",
          "timeline-activity-feed.js",
          "map-pins-clustering.js",
          "calendar-scheduler-drag.js",
          "gantt-project-timeline.js",
          "mind-map-graph.js",
          "flowchart-diagram.js",
          "whiteboard-collaboration.js",
          "spreadsheet-chart-pivot.js",
          "terminal-multiplexer-panes.js",
          "debugger-ui.js",
          "profiler-flame-graph.js",
          "git-ui.js", "package-manager-ui.js",
          "log-viewer.js", "api-client.js",
          "markdown-editor.js", "regex-tester.js",
          "json-xml-editor.js",
          "diff-merge-editor.js", "hex-editor.js",
          "archive-manager.js",
          "disk-image.js",
          "font-icon-asset-manager.js",
          "calculator-converter.js",
          "translator-dictionary.js",
          "qr-barcode.js",
          "clipboard-ocr-queue.js",
          "rss-feed-reader.js",
          "podcast-audiobook.js",
          "video-call-meeting.js",
          "screen-recording-stream.js",
          "shopping-cart.js",
          "travel-itinerary.js",
          "home-automation.js",
          "habit-streak.js",
          "study-flashcards.js",
          "language-learning.js",
          "music-practice.js",
          "drawing-animation.js",
          "game-quest-inventory.js",
          "simulation-particle.js",
          "circuit-electronics.js",
          "astronomy-planetarium.js",
          "chemistry-periodic.js",
          "geography-quiz-atlas.js",
          "physics-mechanics.js",
          "math-graph-explorer.js",
          "history-timeline-atlas.js",
          "art-color-studio.js",
          "biology-cell-explorer.js",
          "geology-earth-explorer.js",
          "weather-simulation-lab.js",
          "robotics-arm-simulator.js",
          "marine-navigation.js",
          "interior-room-designer.js"]
          .includes(f))
      sources[f] = readFileSync(dir + f, "utf8");
  assert.equal(Object.keys(sources).length, 145);
  const audit = IntentRegistry.auditSources(sources);
  assert.deepEqual(audit.unregistered, []);
  assert.deepEqual(audit.stale, []);
  assert.deepEqual(audit.ownerMismatch, []);
  assert.deepEqual(audit.dynamicMissing, []);
  assert.equal(audit.ok, true);
  assert.equal(audit.observed, 808);
  assert.equal(audit.registered, 810);
  // Listener events are excluded, by name.
  for (const ev of ["query", "dispatch", "restore"])
    assert.equal(audit.eventsIgnored.includes(ev),
      true, ev);
  // Dynamic families validate like literal types.
  for (const t of ["file-copy", "process-kill",
      "service-restart", "vm-start",
      "container-snapshot-delete"])
    assert.equal(IntentRegistry.validateIntent(
      { type: t }).ok, true, t);
  assert.equal(IntentRegistry.APP_TYPES.length, 775);
  assert.equal(IntentRegistry.get("mail-send").owner,
    "mail");
});

check("intent: audit catches drift both ways", () => {
  const dir = new URL(".", import.meta.url).pathname;
  const sources = {};
  for (const f of readdirSync(dir))
    if (f.endsWith("-model.js"))
      sources[f] = readFileSync(dir + f, "utf8");
  // A new unregistered intent in a model fails.
  const grown = { ...sources,
    "mail-model.js": sources["mail-model.js"] +
      '\nvar x = { type: "mail-teleport" };\n' };
  const a1 = IntentRegistry.auditSources(grown);
  assert.equal(a1.ok, false);
  assert.deepEqual(a1.unregistered, ["mail-teleport"]);
  // A removed intent leaves a stale registration.
  const shrunk = { ...sources,
    "mail-model.js": sources["mail-model.js"]
      .replace(/mail-send/g, "mail-sent") };
  const a2 = IntentRegistry.auditSources(shrunk);
  assert.equal(a2.ok, false);
  assert.equal(a2.stale.includes("mail-send"), true);
  assert.equal(a2.unregistered.includes("mail-sent"),
    true);
});

// ------------- 0.99.11 view descriptors ----------------
check("view: windows descriptor + controls + tui", () => {
  const wm = WmModel.createWM({ workArea:
    { x: 0, y: 0, w: 1280, h: 800 } });
  wm.open("files", { x: 0, y: 0, w: 400, h: 300 },
    "Files");
  wm.open("term", { x: 50, y: 50, w: 400, h: 300 },
    "Term");
  wm.maximize("term");
  wm.minimize("files");
  const d = ViewDescriptors.windowsDescriptor(
    wm.snapshot());
  assert.equal(d.id, "windows");
  const flat = JSON.stringify(d);
  for (const needle of ["window:files",
      "window:files:minimize", "window:term:maximize",
      "window:term:close", '"restore"', "minimized",
      "maximized"])
    assert.equal(flat.includes(needle), true, needle);
  const src = ViewDescriptors.toTui(d);
  assert.equal(src.includes(
    'id=window-term-maximize'), true);
  assert.equal(ViewDescriptors
    .windowsDescriptor(null).children[0]
    .label, "windows unavailable");
  assert.equal(JSON.stringify(ViewDescriptors
    .windowsDescriptor([])).includes("no windows"),
    true);
});

check("view: workspaces + clipboard descriptors", () => {
  const ws = WorkspacesModel.createWorkspaces(
    { count: 3 });
  ws.register("files", { x: 0, y: 0, w: 300,
    h: 200 }, { title: "Files" });
  ws.register("term", { x: 0, y: 0, w: 300, h: 200 },
    { title: "Term", workspace: 2 });
  ws.tile("files", "left");
  const d = ViewDescriptors.workspacesDescriptor(
    ws.view());
  const flat = JSON.stringify(d);
  for (const needle of ["workspace:0", "workspace:2",
      "workspace-window:files", '"left"'])
    assert.equal(flat.includes(needle), true, needle);
  // Other-workspace windows are not listed.
  assert.equal(flat.includes("workspace-window:term"),
    false);

  const cb = ClipboardModel.createClipboardHistory();
  cb.add("hello world", { nowMs: 1 });
  cb.add("pinned thing", { nowMs: 2, pinned: true });
  const c = ViewDescriptors.clipboardDescriptor(
    cb.list());
  const cflat = JSON.stringify(c);
  assert.equal(cflat.includes("clipboard:c2"), true);
  assert.equal(cflat.includes('"pin"'), true);
  assert.equal(cflat.indexOf("pinned thing") <
    cflat.indexOf("hello world"), true);
  // Whole-shell tree carries the new surfaces.
  const shell = ViewDescriptors.shellDescriptor({
    windows: { components: [] },
    workspaces: ws.view(), clipboard: cb.list() });
  assert.deepEqual(
    shell.children[0].children.map((x) => x.id),
    ["windows", "workspaces", "clipboard"]);
  assert.equal(ViewDescriptors.toTui(c)
    .includes("id=clipboard-c2"), true);
});

// ------------- 0.99.12 stress harness ------------------
function stressModels() {
  return {
    dock: DockModel.createDock(),
    notifications: NotificationsModel
      .createNotifications(),
    clipboard: ClipboardModel
      .createClipboardHistory(),
    wm: WmModel.createWM({ workArea:
      { x: 0, y: 0, w: 1280, h: 800 } }),
    workspaces: WorkspacesModel.createWorkspaces(
      { count: 4 }),
    switcher: WindowSwitcherModel
      .createWindowSwitcher() };
}

check("stress: 10k events, caps held, deterministic",
  () => {
  let t = 0;
  const fakeClock = () => (t += 5);
  const report = StressHarness.runStress(
    stressModels(), { events: 10000, seed: 1,
      nowFn: fakeClock, fresh: stressModels() });
  assert.equal(report.ok, true);
  assert.equal(report.events, 10000);
  assert.deepEqual(report.errors, []);
  assert.equal(report.skipped, 0);
  const opTotal = Object.values(report.ops)
    .reduce((a, b) => a + b, 0);
  assert.equal(opTotal, 10000);
  for (const cap of report.caps)
    assert.equal(cap.ok, true, cap.name);
  // Caps were actually reached, not just respected.
  const byName = Object.fromEntries(
    report.caps.map((c) => [c.name, c.observed]));
  assert.equal(byName["dock-apps"], 32);
  assert.equal(byName["notifications-total"], 54);
  assert.equal(byName["clipboard-items"], 50);
  assert.equal(byName["workspaces"], 9);
  assert.deepEqual(report.restore.restored.sort(),
    ["clipboard", "dock", "notifications",
     "switcher", "wm", "workspaces"]);
  // Fake clock: whole timing report deterministic.
  assert.equal(report.elapsedMs, 5);
  assert.equal(report.eventsPerSec, 2000000);
  // Same seed, same checksum; other seed differs.
  const again = StressHarness.runStress(
    stressModels(), { events: 10000, seed: 1 });
  assert.equal(again.checksum, report.checksum);
  assert.equal(again.elapsedMs, null);
  assert.equal(again.eventsPerSec, null);
  const other = StressHarness.runStress(
    stressModels(), { events: 10000, seed: 2 });
  assert.notEqual(other.checksum, report.checksum);
});

check("stress: subset models + event clamp", () => {
  const report = StressHarness.runStress(
    { dock: DockModel.createDock() },
    { events: 500, seed: 7 });
  assert.equal(report.ok, true);
  assert.equal(report.skipped > 0, true);
  assert.equal(report.caps.length, 2);
  assert.equal(StressHarness.runStress({}, {})
    .events, 10000);
});

// ------------- 0.99.13 fuzz/property harness ----------
function fuzzEntries() {
  function entry(name, make, seedFn) {
    const m = make();
    if (seedFn) seedFn(m);
    return { name, make, snapshot: m.snapshot(1000) };
  }
  return [
    entry("dock", () => DockModel.createDock(),
      (m) => { m.publish("files",
        [{ id: "a", title: "Files", icon: "folder" }]);
        m.setActive("files"); }),
    entry("notifications",
      () => NotificationsModel.createNotifications(),
      (m) => m.push({ id: "n1", app: "x",
        title: "Hi", priority: "high" }, 10)),
    entry("clipboard",
      () => ClipboardModel.createClipboardHistory(),
      (m) => m.add("hello",
        { nowMs: 1, pinned: true })),
    entry("wm", () => WmModel.createWM(
      { workArea: { x: 0, y: 0, w: 1280, h: 800 } }),
      (m) => m.open("files",
        { x: 0, y: 0, w: 400, h: 300 }, "Files")),
    entry("workspaces",
      () => WorkspacesModel.createWorkspaces(
        { count: 3 }),
      (m) => m.register("files",
        { x: 0, y: 0, w: 300, h: 200 },
        { title: "Files" })),
    entry("switcher",
      () => WindowSwitcherModel.createWindowSwitcher(),
      (m) => m.noteFocus("files", { title: "Files" }))
  ];
}

check("fuzz: mutated snapshots never throw, fixed point",
  () => {
  const report = FuzzHarness.fuzzSnapshots(
    fuzzEntries(), { cases: 500, seed: 1 });
  assert.equal(report.ok, true,
    JSON.stringify(report.failures));
  assert.equal(report.total, 3000);
  assert.equal(report.threw, 0);
  assert.equal(report.shapeViolations, 0);
  assert.equal(report.fixedPointFailures, 0);
  // Both paths exercised: some accepted, some refused.
  assert.equal(report.accepted > 0, true);
  assert.equal(report.refused > 0, true);
  // Deterministic: same seed, same counts.
  const again = FuzzHarness.fuzzSnapshots(
    fuzzEntries(), { cases: 500, seed: 1 });
  assert.equal(again.accepted, report.accepted);
  assert.equal(again.refused, report.refused);
  // Input snapshot is never mutated.
  const entries = fuzzEntries();
  const before = JSON.stringify(entries[0].snapshot);
  FuzzHarness.fuzzSnapshots(entries,
    { cases: 50, seed: 3 });
  assert.equal(JSON.stringify(entries[0].snapshot),
    before);
});

check("fuzz: mutated intents + registry properties",
  () => {
  const report = FuzzHarness.fuzzIntents(
    IntentRegistry, { cases: 1000, seed: 1 });
  assert.equal(report.ok, true,
    JSON.stringify(report.failures));
  assert.equal(report.validChecked, 1000);
  assert.equal(report.mutatedAccepted > 0, true);
  assert.equal(report.mutatedRefused > 0, true);
});

check("fuzz find: proto intent types read as unknown",
  () => {
  // 0.99.13 fuzzing threw on type "__proto__"
  // (inherited entry); fixed in intent-registry.
  for (const t of ["__proto__", "constructor",
      "toString"]) {
    const r = IntentRegistry.validateIntent(
      { type: t, pane: 1 });
    assert.equal(r.ok, false, t);
    assert.equal(r.known, false, t);
    assert.equal(IntentRegistry.has(t), false, t);
    assert.equal(IntentRegistry.get(t), null, t);
  }
});

// ------------- 0.99.14 descriptor a11y audit ----------
check("a11y-audit: real shell descriptor passes", () => {
  const dock = DockModel.createDock();
  dock.publish("files", [{ id: "a", title: "Files",
    icon: "folder", badge: "2" }]);
  dock.setActive("files");
  const wm = WmModel.createWM(
    { workArea: { x: 0, y: 0, w: 1280, h: 800 } });
  wm.open("files", { x: 0, y: 0, w: 400, h: 300 },
    "Files");
  const cb = ClipboardModel.createClipboardHistory();
  cb.add("hello", { nowMs: 1 });
  const shell = ViewDescriptors.shellDescriptor({
    dock: dock.view(), windows: wm.snapshot(),
    clipboard: cb.list(),
    notifications: { visible: [{ id: "n1", app: "x",
      title: "Hi", body: "there",
      actions: [{ id: "open", label: "Open" }] }],
      queued: 0, held: 0 },
    tray: { items: [{ id: "wifi", kind: "wifi",
      label: "Wi-Fi" }], clock: "12:00",
      date: "today" },
    launcher: [{ name: "files", title: "Files",
      icon: "folder" }],
    workspaces: { active: 0,
      workspaces: [{ index: 0, name: "1",
        active: true, windows: ["files"] }],
      windows: [{ id: "files", title: "Files",
        workspace: 0 }] } });
  const audit = DescriptorA11yAudit
    .auditDescriptor(shell);
  assert.equal(audit.ok, true,
    JSON.stringify(audit.errors));
  assert.deepEqual(audit.warnings, []);
  assert.equal(audit.stats.focusable, 12);
  assert.equal(audit.focusOrder[0], "dock:a");
  assert.equal(audit.focusOrder.includes(
    "window:files:close"), true);
});

check("a11y-audit: catches blockers, never throws",
  () => {
  const bad = { kind: "col", children: [
    { kind: "button", label: "No id" },
    { kind: "button", id: "x:1" },
    { kind: "button", id: "x:1", label: "Dup",
      icon: "rocket" },
    { kind: "widget", id: "x:2", label: "?" },
    { kind: "button", id: "x:3", label: "Off",
      disabled: true },
    { kind: "label", label: "" } ] };
  const audit = DescriptorA11yAudit
    .auditDescriptor(bad);
  assert.equal(audit.ok, false);
  const rules = audit.errors.map((e) => e.rule);
  for (const rule of ["button-no-id",
      "button-no-name", "duplicate-id",
      "unknown-icon", "unknown-kind"])
    assert.equal(rules.includes(rule), true, rule);
  assert.equal(audit.warnings.some(
    (w) => w.rule === "empty-label"), true);
  // Disabled button is out of the focus order.
  assert.equal(audit.focusOrder.includes("x:3"),
    false);
  // Malformed input + cycles are findings.
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(null).ok, false);
  const cyclic = { kind: "col", children: [] };
  cyclic.children.push(cyclic);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(cyclic).errors
    .some((e) => e.rule === "cycle"), true);
  // Cross-surface duplicate ids fail combined.
  const both = DescriptorA11yAudit.auditSurfaces({
    a: { kind: "button", id: "same", label: "A" },
    b: { kind: "button", id: "same", label: "B" } });
  assert.equal(both.ok, false);
  assert.equal(both.surfaces.a.ok, true);
});

// ------------- 0.99.15 i18n catalog -------------------
check("i18n: fallback chain, plurals, placeholders",
  () => {
  const cat = I18nCatalog.createCatalog();
  assert.equal(cat.t("shell.dock.empty"),
    "no dock icons");
  assert.equal(cat.t("shell.windows.count",
    { count: 1 }), "1 window");
  assert.equal(cat.t("shell.windows.count",
    { count: 3 }), "3 windows");
  const reg = cat.registerLocale("es", {
    "shell.dock.empty": "sin iconos",
    "shell.windows.count": {
      one: "{count} ventana",
      other: "{count} ventanas" } });
  assert.equal(reg.ok, true);
  // es-MX falls back to es, untranslated to en.
  assert.equal(cat.t("shell.windows.count",
    { locale: "es-MX", count: 2 }), "2 ventanas");
  const fb = cat.format("shell.launcher.apps",
    { locale: "es" });
  assert.equal(fb.text, "apps");
  assert.equal(fb.fallback, true);
  assert.equal(fb.localeUsed, "en");
  // Missing key renders as itself and is recorded.
  const miss = cat.format("shell.nope");
  assert.equal(miss.ok, false);
  assert.equal(miss.text, "shell.nope");
  assert.deepEqual(cat.missingKeys(), ["shell.nope"]);
  // Missing var stays visible and is reported.
  const mv = cat.format("shell.launcher.results",
    { vars: {} });
  assert.equal(mv.text, "results for {query}");
  assert.deepEqual(mv.missingVars, ["query"]);
  assert.equal(cat.t("shell.launcher.results",
    { vars: { query: "files" } }),
    "results for files");
});

check("i18n: plural rules, direction, coverage/audit",
  () => {
  const pc = I18nCatalog.pluralCategory;
  assert.equal(pc("en", 1), "one");
  assert.equal(pc("fr", 0), "one");
  assert.equal(pc("ja", 1), "other");
  assert.equal(pc("ru", 1), "one");
  assert.equal(pc("ru", 3), "few");
  assert.equal(pc("ru", 5), "many");
  assert.equal(pc("ar", 0), "zero");
  assert.equal(pc("ar", 2), "two");
  assert.equal(pc("en", NaN), "other");
  assert.equal(I18nCatalog.direction("ar-EG"), "rtl");
  assert.equal(I18nCatalog.direction("es"), "ltr");
  const cat = I18nCatalog.createCatalog();
  cat.registerLocale("es",
    { "shell.dock.empty": "sin iconos" });
  const cov = cat.coverage("es");
  assert.equal(cov.total, 21);
  assert.equal(cov.translated, 1);
  assert.equal(cov.missing.length, 20);
  // Placeholder mismatch + unknown key are audit
  // findings; conflicting re-register is refused.
  cat.registerLocale("de", {
    "shell.launcher.results": "Ergebnisse",
    "shell.extra": "extra" });
  const audit = cat.audit();
  assert.equal(audit.ok, false);
  assert.equal(audit.problems.some((p) =>
    p.rule === "placeholder-mismatch"), true);
  assert.equal(audit.problems.some((p) =>
    p.rule === "not-in-default"), true);
  const conflict = cat.registerLocale("es",
    { "shell.dock.empty": "otra cosa" });
  assert.equal(conflict.ok, false);
  assert.deepEqual(conflict.conflicts,
    ["shell.dock.empty"]);
  assert.equal(cat.t("shell.dock.empty",
    { locale: "es" }), "sin iconos");
  // Snapshot/restore round-trip.
  const fresh = I18nCatalog.createCatalog(
    { withDefaults: false });
  assert.equal(fresh.restore(cat.snapshot()).ok,
    true);
  assert.equal(fresh.t("shell.dock.empty",
    { locale: "es" }), "sin iconos");
  assert.equal(fresh.restore({ nope: 1 }).ok, false);
});

// ------------- 0.99.16 theme tokens editor ------------
check("theme: BrightCool base passes contrast audit",
  () => {
  const th = ThemeTokensEditor.createThemeEditor();
  assert.equal(th.get("accent"), "#3C40C6");
  assert.equal(th.get("bg", "light"), "#F4F4F8");
  assert.equal(th.get("nope"), null);
  for (const mode of ["dark", "light"]) {
    const audit = th.audit(mode);
    assert.equal(audit.ok, true,
      mode + " " + JSON.stringify(audit.failing));
  }
  // Ratios match the SPEC table (independent check).
  const ratio = ThemeTokensEditor.contrastRatio;
  assert.equal(Math.round(
    ratio("#FFFFFF", "#23232C") * 100) / 100, 15.58);
  assert.equal(Math.round(
    ratio("#FFFFFF", "#8F00FF") * 100) / 100, 5.81);
  assert.equal(Math.round(
    ratio("#737382", "#23232C") * 100) / 100, 3.34);
  assert.deepEqual(th.dirty(), []);
  // Editor descriptor is a11y-clean.
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(th.descriptor()).ok, true);
});

check("theme: edit/undo/redo/reset + contrast warning",
  () => {
  const th = ThemeTokensEditor.createThemeEditor();
  const events = [];
  th.subscribe((e) => events.push(e.event));
  assert.equal(th.set("accent", "#abc").value,
    "#AABBCC");
  assert.deepEqual(th.dirty(), ["dark:accent"]);
  // Setting back to base clears the override.
  th.set("accent", "#3C40C6");
  assert.deepEqual(th.dirty(), []);
  // Unknown token / bad hex refused, not stored.
  assert.equal(th.set("nope", "#FFFFFF").ok, false);
  assert.equal(th.set("accent", "blue").ok, false);
  // Breaking contrast is allowed but reported.
  const bad = th.set("text", "#23232C");
  assert.equal(bad.ok, true);
  assert.equal(bad.warnings.some(
    (w) => w.fg === "text" && w.bg === "bg"), true);
  assert.equal(th.audit("dark").ok, false);
  assert.equal(th.undo().ok, true);
  assert.equal(th.audit("dark").ok, true);
  assert.equal(th.redo().ok, true);
  assert.equal(th.audit("dark").ok, false);
  th.reset();
  assert.deepEqual(th.dirty(), []);
  assert.equal(events.includes("token-set"), true);
});

check("theme: css/json export, import, snapshot", () => {
  const th = ThemeTokensEditor.createThemeEditor();
  th.set("accent", "#FF0000", "light");
  const css = th.exportCss();
  assert.equal(css.includes("--accent:#3C40C6"),
    true);
  assert.equal(css.includes(
    "@media (prefers-color-scheme:light)"), true);
  assert.equal(css.includes("--accent:#FF0000"),
    true);
  const fresh = ThemeTokensEditor.createThemeEditor();
  assert.equal(fresh.importJson(th.exportJson()).ok,
    true);
  assert.equal(fresh.get("accent", "light"),
    "#FF0000");
  // All-or-nothing import.
  const before = fresh.exportJson();
  assert.equal(fresh.importJson(JSON.stringify(
    { dark: { accent: "#00FF00", nope: "#FFFFFF" } }))
    .ok, false);
  assert.equal(fresh.exportJson(), before);
  assert.equal(fresh.importJson("not json").ok, false);
  const restored = ThemeTokensEditor
    .createThemeEditor();
  assert.equal(restored.restore(th.snapshot()).ok,
    true);
  assert.deepEqual(restored.dirty(),
    ["light:accent"]);
  assert.equal(restored.restore(null).ok, false);
});

// ------------- 0.99.17 keyboard navigation ------------
check("keyboard: focus order matches a11y audit, keys move",
  () => {
  const dock = DockModel.createDock();
  dock.publish("files", [{ id: "a", title: "Files",
    icon: "folder" }, { id: "b", title: "Terminal",
    icon: "term" }]);
  dock.setActive("files");
  const shell = ViewDescriptors.shellDescriptor({
    dock: dock.view(),
    tray: { items: [{ id: "wifi", kind: "wifi",
      label: "Wi-Fi" }], clock: "12:00" },
    launcher: [{ name: "files", title: "Files",
      icon: "folder" }] });
  const nav = KeyboardNavigation.createKeyboardNav();
  nav.setTree(shell, "shell");
  // Same order the 0.99.14 audit reports.
  assert.deepEqual(nav.focusOrder(),
    DescriptorA11yAudit.auditDescriptor(shell)
      .focusOrder);
  assert.equal(nav.handleKey("Tab").id, "dock:a");
  assert.equal(nav.handleKey("Tab").id, "dock:b");
  assert.equal(nav.handleKey("Tab",
    { shift: true }).id, "dock:a");
  assert.equal(nav.handleKey("End").id,
    nav.focusOrder().at(-1));
  const wrapped = nav.handleKey("Tab");
  assert.equal(wrapped.id, "dock:a");
  assert.equal(wrapped.wrapped, true);
  // Enter activates the focused id, host routes it.
  const act = nav.handleKey("Enter");
  assert.equal(act.action, "activate");
  assert.equal(act.id, "dock:a");
  assert.equal(nav.handleKey("F5").handled, false);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(nav.descriptor()).ok, true);
});

check("keyboard: trap, surface memory, reconcile, typeahead",
  () => {
  const nav = KeyboardNavigation.createKeyboardNav();
  const btn = (id, label, extra) =>
    Object.assign({ kind: "button", id, label },
      extra || {});
  nav.setSurfaces({
    dock: { kind: "col", children: [
      btn("dock:files", "Files"),
      btn("dock:term", "Terminal"),
      btn("dock:off", "Off", { disabled: true }),
      btn("dock:files", "Dupe") ] },
    dialog: { kind: "col", children: [
      btn("dialog:ok", "OK"),
      btn("dialog:cancel", "Cancel") ] } });
  assert.deepEqual(nav.focusOrder(),
    ["dock:files", "dock:term", "dialog:ok",
     "dialog:cancel"]);
  assert.equal(nav.diagnostics().some(
    (d) => d.rule === "duplicate-id"), true);
  assert.equal(nav.diagnostics().some(
    (d) => d.rule === "disabled-skipped"), true);
  nav.focus("dock:term");
  // Trap confines Tab and restores pre-trap focus.
  assert.equal(nav.setTrap("dialog").ok, true);
  assert.equal(nav.current().id, "dialog:ok");
  assert.equal(nav.next().id, "dialog:cancel");
  assert.equal(nav.next().id, "dialog:ok");
  assert.equal(nav.focus("dock:files").ok, false);
  assert.equal(nav.handleKey("Escape").id,
    "dock:term");
  assert.equal(nav.trapped(), null);
  // Surface memory: dialog remembers Cancel.
  nav.focus("dialog:cancel");
  nav.focusSurface("dock");
  assert.equal(nav.current().id, "dock:term");
  nav.focusSurface("dialog");
  assert.equal(nav.current().id, "dialog:cancel");
  // Typeahead cycles by first letter.
  nav.focus("dock:files");
  assert.equal(nav.handleKey("t",
    { nowMs: 1000 }).id, "dock:term");
  // Focused button vanishes: nearest survivor.
  nav.focus("dock:term");
  const r = nav.setSurfaces({
    dock: { kind: "col", children: [
      btn("dock:files", "Files") ] },
    dialog: { kind: "col", children: [
      btn("dialog:ok", "OK") ] } });
  assert.equal(r.movedFrom, "dock:term");
  assert.equal(nav.current().id, "dialog:ok");
  // Snapshot/restore drops unknown ids honestly.
  const snap = nav.snapshot();
  const fresh = KeyboardNavigation
    .createKeyboardNav();
  fresh.setSurfaces({ dock: { kind: "col",
    children: [btn("dock:files", "Files")] } });
  const restored = fresh.restore(snap);
  assert.equal(restored.ok, true);
  assert.equal(restored.dropped > 0, true);
  assert.equal(fresh.restore(null).ok, false);
});

check("keyboard: no-wrap edges, empty never throws", () => {
  const nav = KeyboardNavigation.createKeyboardNav(
    { wrap: false });
  assert.equal(nav.handleKey("Tab").ok, false);
  assert.equal(nav.handleKey("Enter").handled,
    false);
  nav.setTree(null, "x");
  assert.deepEqual(nav.focusOrder(), []);
  nav.setTree({ kind: "col", children: [
    { kind: "button", id: "a", label: "A",
      tabIndex: 5 },
    { kind: "button", id: "b", label: "B",
      tabIndex: -1 } ] }, "x");
  // Positive tabIndex reported, paint order kept;
  // negative removes from tab order.
  assert.deepEqual(nav.focusOrder(), ["a"]);
  assert.equal(nav.diagnostics().some((d) =>
    d.rule === "tabindex-positive-ignored"), true);
  nav.focus("a");
  assert.equal(nav.next().atEdge, true);
  assert.equal(nav.current().id, "a");
});

// ------------- 0.99.18 drag-drop surfaces -------------
check("dragdrop: negotiate effect, partial accept, plan",
  () => {
  const dd = DragDropSurfaces.createDragDrop();
  dd.registerSurface({ id: "files",
    accepts: ["text/uri-list"], effects: ["copy",
      "move"] });
  dd.registerSurface({ id: "dock",
    accepts: ["application/x-app", "text/*"],
    effects: ["copy", "link"] });
  const begin = dd.begin({ source: "files",
    effectAllowed: ["move", "copy"], nowMs: 0,
    items: [
      { id: "f1", type: "text/uri-list",
        label: "a.txt", size: 10 },
      { id: "f2", type: "image/png", label: "b.png" },
      { id: "f3", type: "text/plain", sensitive: true },
      { id: "f1", type: "text/plain" } ] });
  assert.equal(begin.ok, true);
  assert.equal(begin.items.length, 2);
  assert.equal(begin.rejected.some((r) =>
    r.error === "sensitive-refused"), true);
  assert.equal(begin.rejected.some((r) =>
    r.error === "duplicate-item"), true);
  // Dock takes text/* only, copy is the common
  // effect; the png is named rejected, not dropped.
  const hover = dd.hover({ target: "dock",
    nowMs: 10 });
  assert.equal(hover.ok, true);
  assert.equal(hover.effect, "copy");
  assert.equal(hover.accepted.length, 1);
  assert.equal(hover.rejected[0].id, "f2");
  const plan = dd.drop({ nowMs: 20 });
  assert.equal(plan.ok, true);
  assert.equal(plan.removeFromSource, false);
  assert.deepEqual(plan.inverse.itemIds, ["f1"]);
  assert.equal(dd.active(), null);
  assert.equal(dd.history().length, 1);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(dd.descriptor()).ok, true);
});

check("dragdrop: self/caps/effect refusals, expiry", () => {
  const dd = DragDropSurfaces.createDragDrop(
    { sessionMs: 1000 });
  dd.registerSurface({ id: "notes",
    accepts: ["text/plain"], effects: ["move"],
    maxBytes: 5 });
  dd.registerSurface({ id: "trash",
    accepts: ["*/*"], effects: ["move"] });
  assert.equal(dd.begin({ source: "nope",
    items: [{ id: "x", type: "text/plain" }] }).ok,
    false);
  dd.begin({ source: "notes", nowMs: 0,
    effectAllowed: ["copy"],
    items: [{ id: "n1", type: "text/plain",
      size: 99 }] });
  assert.equal(dd.hover({ target: "notes",
    nowMs: 1 }).error, "self-drop");
  // Copy-only drag onto move-only trash.
  assert.equal(dd.hover({ target: "trash",
    nowMs: 2 }).error, "no-common-effect");
  // Failed drop keeps the session live.
  assert.equal(dd.drop({ target: "trash",
    nowMs: 3 }).ok, false);
  assert.equal(dd.active().source, "notes");
  // Expiry on the caller clock cancels it.
  assert.equal(dd.tick(5000).reason, "expired");
  assert.equal(dd.active(), null);
  // Byte cap refuses the whole hover with numbers.
  dd.begin({ source: "trash", nowMs: 0,
    items: [{ id: "big", type: "text/plain",
      size: 99 }] });
  const capped = dd.hover({ target: "notes",
    nowMs: 1 });
  assert.equal(capped.error, "too-large");
  assert.equal(capped.maxBytes, 5);
  dd.cancel("test");
});

check("dragdrop: keyboard pickup cycle + snapshot", () => {
  const dd = DragDropSurfaces.createDragDrop();
  dd.registerSurface({ id: "clipboard",
    accepts: ["text/plain"] });
  dd.registerSurface({ id: "notes",
    accepts: ["text/plain"], effects: ["copy"] });
  dd.registerSurface({ id: "gallery",
    accepts: ["image/png"] });
  dd.pickUp({ source: "clipboard", nowMs: 0,
    items: [{ id: "c1", type: "text/plain",
      label: "hello" }] });
  // Cycle skips surfaces that would refuse.
  const hover = dd.cycleTarget(1, 10);
  assert.equal(hover.target, "notes");
  const plan = dd.drop({ nowMs: 20 });
  assert.equal(plan.keyboard, true);
  assert.equal(plan.effect, "copy");
  // Snapshot carries surfaces/history, never a
  // live session.
  dd.begin({ source: "notes", nowMs: 30,
    items: [{ id: "n1", type: "text/plain" }] });
  const fresh = DragDropSurfaces.createDragDrop();
  assert.equal(fresh.restore(dd.snapshot()).ok,
    true);
  assert.equal(fresh.surfaces().length, 3);
  assert.equal(fresh.active(), null);
  assert.equal(fresh.history().length, 1);
  // A secret-shaped field refuses the snapshot.
  assert.equal(fresh.restore({ surfaces: [
    { id: "x", accepts: ["text/plain"],
      token: "nope" } ] }).ok, false);
});

// ------------- 0.99.19 global undo history ------------
check("undo: global order, redo truncation, checkpoint",
  () => {
  const h = UndoHistory.createUndoHistory();
  const rec = (owner, label, nowMs) => h.record({
    owner, label, nowMs,
    undo: { kind: "revert", label },
    redo: { kind: "apply", label } });
  rec("files", "rename a.txt", 1);
  rec("theme", "accent colour", 2);
  assert.equal(h.peekUndo().label, "accent colour");
  h.markCheckpoint();
  assert.equal(h.isDirty(), false);
  const undone = h.undo();
  assert.equal(undone.owner, "theme");
  assert.equal(undone.steps[0].payload.kind,
    "revert");
  assert.equal(h.isDirty(), true);
  assert.equal(h.redo().label, "accent colour");
  h.undo();
  // New record truncates the redo branch, counted.
  const r = rec("dock", "pin terminal", 3);
  assert.equal(r.droppedRedo, 1);
  assert.equal(h.canRedo(), false);
  assert.deepEqual(h.list().map((e) => e.owner),
    ["files", "dock"]);
  // Secret-shaped payloads refuse outright.
  assert.equal(h.record({ owner: "x", label: "y",
    undo: { password: "hunter2" },
    redo: {} }).ok, false);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(h.descriptor()).ok, true);
});

check("undo: groups, coalescing, owner blockers", () => {
  const h = UndoHistory.createUndoHistory();
  h.record({ owner: "notes", label: "type",
    coalesceKey: "note:1", nowMs: 0,
    undo: { text: "" }, redo: { text: "h" } });
  const merged = h.record({ owner: "notes",
    label: "type", coalesceKey: "note:1",
    nowMs: 500, undo: { text: "h" },
    redo: { text: "hi" } });
  assert.equal(merged.coalesced, true);
  assert.equal(h.list().length, 1);
  // Original undo survives the merge.
  assert.equal(h.undo().steps[0].payload.text, "");
  assert.equal(h.redo().steps[0].payload.text,
    "hi");
  // A group is one step, payloads reversed on undo.
  h.beginGroup({ label: "move 2 files",
    owner: "files" });
  assert.equal(h.beginGroup({ label: "nested" })
    .ok, false);
  h.record({ owner: "files", label: "move a",
    undo: { file: "a" }, redo: { file: "a2" } });
  h.record({ owner: "files", label: "move b",
    undo: { file: "b" }, redo: { file: "b2" } });
  assert.equal(h.undo().error, "group-open");
  assert.equal(h.endGroup().groupSize, 2);
  const groupUndo = h.undo();
  assert.deepEqual(groupUndo.steps.map(
    (s) => s.payload.file), ["b", "a"]);
  h.redo();
  // Owner undo refuses under a newer entry.
  h.record({ owner: "theme", label: "dark mode",
    undo: {}, redo: {} });
  const blocked = h.undoFor("files");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, "blocked-by-newer");
  assert.equal(blocked.blockers[0].owner, "theme");
  assert.equal(h.undoFor("theme").ok, true);
  assert.equal(h.undoFor("files").ok, true);
  assert.equal(h.undoFor("nope").ok, false);
});

check("undo: cap eviction + snapshot round-trip", () => {
  const h = UndoHistory.createUndoHistory(
    { cap: 3 });
  for (let i = 1; i <= 5; i++)
    h.record({ owner: "x", label: "edit " + i,
      nowMs: i, undo: { i }, redo: { i } });
  assert.equal(h.stats().entries, 3);
  assert.equal(h.stats().evicted, 2);
  assert.equal(h.peekUndo().label, "edit 5");
  h.undo();
  const fresh = UndoHistory.createUndoHistory(
    { cap: 3 });
  assert.equal(fresh.restore(h.snapshot()).ok,
    true);
  assert.equal(fresh.canRedo(), true);
  assert.equal(fresh.redo().label, "edit 5");
  // Corrupt entries drop, counted; never throws.
  const bad = fresh.restore({ entries: [
    { owner: "x", label: "ok", undo: {}, redo: {} },
    { owner: "x", label: "bad",
      undo: { token: "t" }, redo: {} },
    null ], pointer: 9 });
  assert.equal(bad.dropped, 2);
  assert.equal(bad.entries, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.20 command palette ----------------
check("palette: registry+apps+settings one search", () => {
  const pal = CommandPalette.createCommandPalette();
  assert.equal(pal.fromApps(
    AppsModel.createLauncher()).added, 4);
  assert.equal(pal.fromSettings(
    SettingsPermissionsModel
      .createSettingsPermissions()).added, 8);
  assert.equal(pal.fromRegistry(
    ModelRegistryModel.createRegistry()).added, 61);
  assert.equal(pal.view().total, 73);
  // One query, every source ranked together.
  const dock = pal.search("dock");
  assert.equal(dock[0].id, "model:dock-model.js");
  assert.equal(dock.some((r) =>
    r.id === "setting:dock-autohide"), true);
  // Fuzzy noise stays out.
  assert.equal(dock.some((r) =>
    r.id === "setting:idle-lock-minutes"), false);
  // Source prefixes narrow the field.
  assert.equal(pal.search("setting:dock")
    .every((r) => r.source === "setting"), true);
  assert.equal(pal.search("app:term")[0].id,
    "app:terminal");
  assert.equal(pal.search("model:r60")[0].source,
    "model");
  // Multi-token: every token must match.
  assert.equal(pal.search("dock hide")[0].id,
    "setting:dock-autohide");
  assert.deepEqual(pal.search("dock zzznope"), []);
});

check("palette: open/move/activate, usage, disabled",
  () => {
  const pal = CommandPalette.createCommandPalette();
  pal.fromApps(AppsModel.createLauncher());
  pal.registerCommand({ id: "lock",
    title: "Lock screen", keywords: "session",
    shortcut: "Super+L" });
  assert.equal(pal.registerCommand({ id: "lock",
    title: "Dupe" }).ok, false);
  pal.registerCommand({ id: "off",
    title: "Unavailable thing", disabled: true });
  const opened = pal.open("term");
  assert.equal(opened.selectedId, "app:terminal");
  const act = pal.handleKey("Enter",
    { nowMs: 100000 });
  assert.equal(act.result.action.kind,
    "launch-app");
  assert.equal(act.result.action.name, "terminal");
  assert.equal(pal.isOpen(), false);
  // Usage lifts Terminal in the empty-query list.
  assert.equal(pal.search("", { nowMs: 100000 })[0]
    .id, "app:terminal");
  // Selection skips disabled; typing edits query.
  pal.open("");
  pal.setQuery("unavailable");
  assert.equal(pal.view().selectedId, null);
  assert.equal(pal.activate().ok, false);
  pal.handleKey("Escape");
  assert.equal(pal.isOpen(), false);
  pal.open("");
  pal.handleKey("l");
  pal.handleKey("o");
  assert.equal(pal.view().query, "lo");
  assert.equal(pal.view().selectedId,
    "command:lock");
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(pal.descriptor()).ok, true);
  // Secret-shaped commands refuse registration.
  assert.equal(pal.registerCommand({ id: "bad",
    title: "Bad", action: { kind: "command",
      apiKey: "nope" } }).ok, false);
});

check("palette: source replace + usage snapshot", () => {
  const pal = CommandPalette.createCommandPalette();
  pal.fromApps(AppsModel.createLauncher());
  pal.open("files");
  pal.activate({ nowMs: 5000 });
  const snap = pal.snapshot();
  // Replacing a source drops its old entries.
  pal.setSource("app", [{ id: "only",
    title: "Only app" }]);
  assert.equal(pal.view().total, 1);
  assert.deepEqual(pal.search("terminal"), []);
  pal.fromApps(AppsModel.createLauncher());
  const fresh = CommandPalette
    .createCommandPalette();
  fresh.fromApps(AppsModel.createLauncher());
  const restored = fresh.restore(snap);
  assert.equal(restored.ok, true);
  assert.equal(fresh.search("",
    { nowMs: 5000 })[0].id, "app:files");
  assert.equal(fresh.isOpen(), false);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(fresh.restore({ usage: {
    "app:ghost": { count: 3, lastAtMs: 1 } } })
    .dropped, 1);
});


// ------------- 0.99.21 gesture / touch -----------------
check("gesture: tap, double-tap, long-press, swipe",
  () => {
  const g = GestureTouch.createGestureTouch();
  const tap = (x, y, t) => {
    g.feed({ phase: "down", id: 1, x, y, nowMs: t });
    return g.feed({ phase: "up", id: 1, x, y,
      nowMs: t + 80 }).intents;
  };
  assert.equal(tap(10, 10, 0)[0].type, "gesture-tap");
  assert.equal(tap(12, 10, 200)[0].type,
    "gesture-double-tap");
  // Long-press is tick time, fires once, eats tap.
  g.feed({ phase: "down", id: 1, x: 50, y: 50,
    nowMs: 1000 });
  assert.deepEqual(g.tick(1400).intents, []);
  assert.equal(g.tick(1500).intents[0].type,
    "gesture-long-press");
  assert.deepEqual(g.tick(2000).intents, []);
  assert.deepEqual(g.feed({ phase: "up", id: 1,
    x: 50, y: 50, nowMs: 2100 }).intents, []);
  // Fast long travel: pan start/move/end + swipe.
  g.feed({ phase: "down", id: 1, x: 0, y: 0,
    nowMs: 3000 });
  const pan = g.feed({ phase: "move", id: 1, x: 60,
    y: 4, nowMs: 3050 }).intents;
  assert.equal(pan[0].phase, "start");
  const up = g.feed({ phase: "up", id: 1, x: 140,
    y: 6, nowMs: 3120 }).intents;
  assert.deepEqual(up.map((i) => i.type),
    ["gesture-pan", "gesture-swipe"]);
  assert.equal(up[1].direction, "right");
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(g.descriptor()).ok, true);
  for (const i of [...pan, ...up])
    assert.equal(IntentRegistry.validateIntent(i)
      .ok, true, i.type);
});

check("gesture: pinch/rotate, palm, caps, settings",
  () => {
  const g = GestureTouch.createGestureTouch();
  g.feed({ phase: "down", id: 1, x: 100, y: 100,
    nowMs: 0 });
  g.feed({ phase: "down", id: 2, x: 200, y: 100,
    nowMs: 10 });
  // Spread + turn: both recognisers report.
  const moved = g.feed({ phase: "move", id: 2,
    x: 200, y: 220, nowMs: 60 }).intents;
  assert.equal(moved.some((i) =>
    i.type === "gesture-pinch" && i.scale > 1), true);
  assert.equal(moved.some((i) =>
    i.type === "gesture-rotate" &&
    i.degrees > 30), true);
  // Two-finger lift is never a tap.
  assert.deepEqual(g.feed({ phase: "up", id: 2,
    x: 200, y: 220, nowMs: 80 }).intents, []);
  g.feed({ phase: "cancel", id: 1, x: 100, y: 100,
    nowMs: 90 });
  // Palm-sized contact rejected by name.
  const palm = g.feed({ phase: "down", id: 3,
    x: 0, y: 0, size: 200, nowMs: 100 });
  assert.equal(palm.rejected, "palm");
  assert.equal(palm.intents[0].reason,
    "palm-rejected");
  // Validation + caps never throw.
  assert.equal(g.feed(null).ok, false);
  assert.equal(g.feed({ phase: "down", id: 1,
    x: "x", y: 0, nowMs: 0 }).ok, false);
  assert.equal(g.setSettings({ tapMaxMs: 5 }).ok,
    false);
  assert.equal(g.setSettings({ nope: 1 }).ok, false);
  assert.equal(g.setSettings({ enabled: false }).ok,
    true);
  assert.equal(g.feed({ phase: "down", id: 1,
    x: 0, y: 0, nowMs: 200 }).ignored, "disabled");
});

check("gesture: snapshot keeps settings, not fingers",
  () => {
  const g = GestureTouch.createGestureTouch(
    { settings: { longPressMs: 800 } });
  g.feed({ phase: "down", id: 1, x: 0, y: 0,
    nowMs: 0 });
  g.feed({ phase: "up", id: 1, x: 0, y: 0,
    nowMs: 50 });
  g.feed({ phase: "down", id: 2, x: 9, y: 9,
    nowMs: 100 });
  const fresh = GestureTouch.createGestureTouch();
  assert.equal(fresh.restore(g.snapshot()).ok, true);
  assert.equal(fresh.view().settings.longPressMs,
    800);
  assert.equal(fresh.view().contacts, 0);
  assert.equal(fresh.view().counts.tap, 1);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(fresh.restore({ settings: {
    token: "x" } }).ok, false);
});

// ------------- 0.99.22 pen / tablet --------------------
check("pen: map, pressure curve, stroke intent", () => {
  const p = PenTablet.createPenTablet();
  assert.equal(p.registerTablet({ id: "wacom",
    name: "Wacom", buttons: 2,
    buttonActions: ["undo", "right-click"] }).ok,
    true);
  assert.equal(p.registerTablet({ id: "wacom" }).ok,
    false);
  // Area centre maps to display centre.
  assert.deepEqual(p.mapPoint("wacom", 500, 312.5),
    { ok: true, x: 960, y: 540, u: 0.5, v: 0.5 });
  // Rotation turns normalised space.
  p.configure("wacom", { rotation: 90 });
  assert.equal(p.mapPoint("wacom", 0, 0).x, 1920);
  const cfg = p.configure("wacom",
    { rotation: 0, curve: "soft" });
  assert.equal(cfg.intent.type, "pen-configure");
  assert.equal(IntentRegistry.validateIntent(
    cfg.intent).ok, true);
  assert.equal(p.configure("wacom",
    { curve: "squishy" }).ok, false);
  // Soft curve lifts mid pressure.
  assert.equal(p.applyPressure("wacom", 0.25) > 0.4,
    true);
  p.feed({ tabletId: "wacom",
    phase: "proximity-in", nowMs: 0 });
  assert.equal(p.touchRejected(), true);
  p.feed({ tabletId: "wacom", phase: "down", x: 0,
    y: 0, pressure: 0.5, tiltX: 120, nowMs: 10 });
  const done = p.feed({ tabletId: "wacom",
    phase: "up", x: 1000, y: 625, pressure: 1,
    nowMs: 110 }).intents[0];
  assert.equal(done.type, "pen-stroke");
  assert.equal(done.pointCount, 2);
  assert.equal(done.points[0].tiltX, 90); // clamped
  assert.deepEqual(done.bounds,
    { x: 0, y: 0, w: 1920, h: 1080 });
  assert.equal(IntentRegistry.validateIntent(done)
    .ok, true);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(p.descriptor()).ok, true);
});

check("pen: eraser, button, hover, cancel paths",
  () => {
  const p = PenTablet.createPenTablet();
  p.registerTablet({ id: "tab", eraser: false,
    buttons: 1, buttonActions: ["pan"] });
  // No eraser hardware: eraser end reads as tip.
  const hover = p.feed({ tabletId: "tab",
    phase: "move", x: 10, y: 10, tool: "eraser",
    nowMs: 0 }).intents[0];
  assert.equal(hover.type, "pen-hover");
  assert.equal(hover.tool, "tip");
  const btn = p.feed({ tabletId: "tab",
    phase: "button", index: 0, pressed: true,
    nowMs: 5 }).intents[0];
  assert.equal(btn.action, "pan");
  assert.equal(p.feed({ tabletId: "tab",
    phase: "button", index: 7, nowMs: 6 }).ok,
    false);
  // Proximity-out mid-stroke cancels, named.
  p.feed({ tabletId: "tab", phase: "down", x: 0,
    y: 0, pressure: 0.5, nowMs: 10 });
  const out = p.feed({ tabletId: "tab",
    phase: "proximity-out", nowMs: 20 }).intents;
  assert.deepEqual(out.map((i) => i.type),
    ["pen-stroke-cancelled", "pen-proximity"]);
  assert.equal(p.touchRejected(), false);
  assert.equal(p.feed({ tabletId: "ghost",
    phase: "down", x: 0, y: 0, nowMs: 0 }).ok,
    false);
  assert.equal(p.registerTablet({ id: "bad",
    apiKey: "x" }).ok, false);
});

check("pen: snapshot restores disconnected, no stroke",
  () => {
  const p = PenTablet.createPenTablet();
  p.registerTablet({ id: "tab", curve: "firm" });
  p.feed({ tabletId: "tab", phase: "down", x: 0,
    y: 0, pressure: 1, nowMs: 0 });
  p.feed({ tabletId: "tab", phase: "up", x: 10,
    y: 10, pressure: 1, nowMs: 10 });
  const fresh = PenTablet.createPenTablet();
  assert.equal(fresh.restore(p.snapshot()).ok, true);
  assert.equal(fresh.view().tablets[0].connected,
    false);
  assert.equal(fresh.view().tablets[0].curve, "firm");
  assert.equal(fresh.view().stats.strokes, 1);
  assert.equal(fresh.view().pen, null);
  assert.equal(fresh.restore({ tablets: "x" }).ok,
    false);
});

// ------------- 0.99.23 gamepad navigation --------------
check("gamepad: dpad grid, repeat, activate/back",
  () => {
  const gp = GamepadNavigation.createGamepadNav(
    { settings: { columns: 2 } });
  gp.registerPad({ id: "pad1", name: "Pad" });
  gp.setTargets(["a", { id: "b", disabled: true },
    "c", "d"]);
  const btn = (i) => {
    const b = Array(17).fill(false);
    if (i >= 0) b[i] = true;
    return b;
  };
  // Right skips disabled b, lands c.
  let r = gp.feed({ padId: "pad1", buttons: btn(15),
    axes: [0, 0], nowMs: 0 });
  assert.equal(r.intents[0].type,
    "gamepad-navigate");
  assert.equal(r.focusId, "c");
  // Held: no repeat before delay, repeat after.
  assert.deepEqual(gp.feed({ padId: "pad1",
    buttons: btn(15), axes: [0, 0], nowMs: 200 })
    .intents, []);
  r = gp.feed({ padId: "pad1", buttons: btn(15),
    axes: [0, 0], nowMs: 450 });
  assert.equal(r.intents[0].repeated, true);
  assert.equal(r.focusId, "d");
  gp.feed({ padId: "pad1", buttons: btn(-1),
    axes: [0, 0], nowMs: 500 });
  r = gp.feed({ padId: "pad1", buttons: btn(0),
    axes: [0, 0], nowMs: 600 });
  assert.equal(r.intents[0].type, "gamepad-activate");
  assert.equal(r.intents[0].focusId, "d");
  gp.feed({ padId: "pad1", buttons: btn(-1),
    axes: [0, 0], nowMs: 650 });
  r = gp.feed({ padId: "pad1", buttons: btn(1),
    axes: [0, 0], nowMs: 700 });
  assert.equal(r.intents[0].type, "gamepad-back");
  for (const i of r.intents)
    assert.equal(IntentRegistry.validateIntent(i)
      .ok, true, i.type);
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(gp.descriptor()).ok, true);
});

check("gamepad: stick deadzone, trigger, mapping",
  () => {
  const gp = GamepadNavigation.createGamepadNav();
  gp.registerPad({ id: "p" });
  gp.setTargets(["a", "b", "c"]);
  // Inside deadzone: nothing. Outside: navigate.
  assert.deepEqual(gp.feed({ padId: "p",
    buttons: [], axes: [0.1, 0], nowMs: 0 }).intents,
    []);
  const r = gp.feed({ padId: "p", buttons: [],
    axes: [0.9, 0.1], nowMs: 50 });
  assert.equal(r.intents[0].source, "stick");
  assert.equal(r.focusId, "b");
  gp.feed({ padId: "p", buttons: [], axes: [0, 0],
    nowMs: 100 });
  // Analog trigger past threshold pages.
  const trig = Array(17).fill(false);
  trig[7] = { pressed: false, value: 0.8 };
  const page = gp.feed({ padId: "p", buttons: trig,
    axes: [0, 0], nowMs: 150 }).intents[0];
  assert.equal(page.type, "gamepad-action");
  assert.equal(page.action, "page-down");
  // Remap A to menu; d-pad is not remappable.
  assert.equal(gp.setMapping({ a: "menu" }).ok,
    true);
  assert.equal(gp.setMapping(
    { "dpad-up": "menu" }).ok, false);
  assert.equal(gp.setMapping({ a: "explode" }).ok,
    false);
  // Rumble is a capped request intent.
  const rum = gp.rumble({ padId: "p",
    durationMs: 99999, intensity: 2 });
  assert.equal(rum.intent.durationMs, 2000);
  assert.equal(rum.intent.intensity, 1);
});

check("gamepad: disconnect unsticks, snapshot",
  () => {
  const gp = GamepadNavigation.createGamepadNav();
  gp.registerPad({ id: "p", name: "Pad" });
  gp.setTargets(["a", "b"]);
  const right = Array(17).fill(false);
  right[15] = true;
  gp.feed({ padId: "p", buttons: right,
    axes: [0, 0], nowMs: 0 });
  gp.disconnectPad("p");
  // Held direction died with the disconnect.
  assert.equal(gp.feed({ padId: "p", buttons: right,
    axes: [0, 0], nowMs: 1000 }).ignored,
    "disconnected");
  const fresh = GamepadNavigation.createGamepadNav();
  assert.equal(fresh.restore(gp.snapshot()).ok,
    true);
  assert.equal(fresh.view().pads[0].connected,
    false);
  assert.equal(fresh.view().focusId, null);
  assert.equal(fresh.view().counts.navigations, 1);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(gp.feed(null).ok, false);
});

// ------------- 0.99.24 voice control -------------------
check("voice: slot match, exact wins, no-match named",
  () => {
  const v = VoiceControl.createVoiceControl();
  assert.equal(v.reportTranscript({ text: "open x",
    final: true, nowMs: 0 }).ok, false);
  const start = v.startListening(
    { source: "push-to-talk", nowMs: 0 });
  assert.equal(start.intents[0].type,
    "voice-listen-start");
  // Interim never matches.
  assert.deepEqual(v.reportTranscript(
    { text: "open term", final: false, nowMs: 10 })
    .intents, []);
  const r = v.reportTranscript(
    { text: "Open Terminal!", final: true,
      confidence: 0.9, nowMs: 100 });
  assert.equal(r.matched, "open-app");
  assert.equal(r.argument, "terminal");
  assert.equal(r.intents[0].action.kind,
    "launch-app");
  assert.equal(IntentRegistry.validateIntent(
    r.intents[0]).ok, true);
  // Exact "open settings" beats the "open *" slot.
  v.startListening({ source: "manual", nowMs: 200 });
  assert.equal(v.reportTranscript(
    { text: "open settings", final: true,
      confidence: 0.9, nowMs: 300 }).matched,
    "open-settings");
  // Unknown + low confidence are named no-matches.
  v.startListening({ source: "manual", nowMs: 400 });
  const unknown = v.reportTranscript(
    { text: "make tea", final: true,
      confidence: 0.9, nowMs: 500 });
  assert.equal(unknown.intents[0].type,
    "voice-no-match");
  assert.equal(unknown.intents[0].reason,
    "unknown-phrase");
  v.startListening({ source: "manual", nowMs: 600 });
  assert.equal(v.reportTranscript(
    { text: "go back", final: true,
      confidence: 0.2, nowMs: 700 })
    .intents[0].reason, "low-confidence");
  assert.equal(DescriptorA11yAudit
    .auditDescriptor(v.descriptor()).ok, true);
});

check("voice: confirm flow, timeout, wake posture",
  () => {
  const v = VoiceControl.createVoiceControl();
  v.startListening({ source: "manual", nowMs: 0 });
  const ask = v.reportTranscript(
    { text: "lock screen", final: true,
      confidence: 0.95, nowMs: 100 });
  assert.equal(ask.needsConfirm, true);
  assert.equal(ask.intents[0].type,
    "voice-confirm-request");
  const yes = v.reportTranscript({ text: "yes",
    final: true, confidence: 0.9, nowMs: 200 });
  assert.equal(yes.intents[0].type, "voice-command");
  assert.equal(yes.intents[0].action.kind,
    "lock-screen");
  // Declining cancels, nothing runs.
  v.startListening({ source: "manual", nowMs: 300 });
  v.reportTranscript({ text: "lock screen",
    final: true, confidence: 0.95, nowMs: 400 });
  const no = v.reportTranscript({ text: "no",
    final: true, confidence: 0.9, nowMs: 500 });
  assert.equal(no.declined, true);
  assert.equal(no.intents.some((i) =>
    i.type === "voice-command"), false);
  // Listening window expires on the caller clock.
  v.startListening({ source: "manual", nowMs: 1000 });
  assert.deepEqual(v.tick(2000).intents, []);
  assert.equal(v.tick(9500).intents[0].reason,
    "timeout");
  assert.equal(v.view().state, "idle");
  // Wake mode: manual start refused, wake opens.
  v.setSettings({ mode: "wake-phrase" });
  assert.equal(v.startListening(
    { source: "manual", nowMs: 10000 }).ok, false);
  assert.equal(v.reportWake({ confidence: 0.1,
    nowMs: 10100 }).ignored, "low-confidence");
  assert.equal(v.reportWake({ confidence: 0.9,
    nowMs: 10200 }).ok, true);
  assert.equal(v.view().state, "listening");
});

check("voice: registry conflicts, snapshot privacy",
  () => {
  const v = VoiceControl.createVoiceControl();
  assert.equal(v.registerCommand({ id: "tea",
    phrases: ["make tea"],
    action: { kind: "command", id: "tea" } }).ok,
    true);
  const conflict = v.registerCommand({ id: "tea2",
    phrases: ["make tea"] });
  assert.equal(conflict.error, "phrase-conflict");
  assert.equal(conflict.owner, "tea");
  assert.equal(v.registerCommand({ id: "bad",
    phrases: ["x"], action: { kind: "command",
      apiKey: "x" } }).ok, false);
  v.startListening({ source: "manual", nowMs: 0 });
  v.reportTranscript({ text: "make tea",
    final: true, confidence: 0.9, nowMs: 100 });
  assert.equal(v.view().history.length, 1);
  const snap = v.snapshot();
  // Transcripts never snapshot.
  assert.equal(JSON.stringify(snap)
    .includes("make tea"), true); // phrase, not log
  assert.equal("history" in snap, false);
  const fresh = VoiceControl.createVoiceControl();
  assert.equal(fresh.restore(snap).ok, true);
  assert.equal(fresh.view().state, "idle");
  assert.deepEqual(fresh.view().history, []);
  assert.equal(fresh.view().commands.some((c) =>
    c.id === "tea" && !c.builtin), true);
  assert.equal(fresh.view().commands.some((c) =>
    c.id === "lock-screen" && c.builtin), true);
  assert.equal(fresh.restore(null).ok, false);
});


// ------------- 0.99.25 animation timeline --------------
check("animation: easing, keyframes, direction, fill",
  () => {
  assert.equal(AnimationTimeline.ease(
    "ease-out-quad", 0.5), 0.75);
  assert.equal(AnimationTimeline.ease(
    "cubic-bezier", 0.5, [0.42, 0, 0.58, 1]), 0.5);
  assert.equal(AnimationTimeline.ease(
    "cubic-bezier", 0.5, [2, 0, 0.58, 1]), null);
  assert.equal(AnimationTimeline.ease("step-end",
    0.999), 0);
  const a = AnimationTimeline
    .createAnimationTimeline();
  assert.equal(a.addTrack({ id: "fade",
    property: "opacity", durationMs: 1000,
    delayMs: 100, iterations: 2,
    direction: "alternate",
    keyframes: [
      { offset: 0, value: 0,
        easing: "ease-in-out-quad" },
      { offset: 0.5, value: 10, easing: "linear" },
      { offset: 1, value: 20 }] }).ok, true);
  // Before delay: fill forwards only, unpainted.
  assert.deepEqual(a.sample(50).values, []);
  assert.equal(a.sample(350).values[0].value, 5);
  // Second iteration runs alternate-reversed.
  assert.equal(a.sample(1350).values[0].value, 15);
  // After end, alternate lands back at start.
  assert.equal(a.sample(9999).values[0].value, 0);
  assert.equal(a.sample(9999).values[0].phase,
    "after");
  // Duplicate offsets and bad bezier refused.
  assert.equal(a.addTrack({ id: "dup",
    property: "x", durationMs: 10, keyframes: [
      { offset: 0, value: 0 },
      { offset: 0, value: 1 }] }).ok, false);
  assert.equal(a.addTrack({ id: "bez",
    property: "x", durationMs: 10, keyframes: [
      { offset: 0, value: 0, easing: {
        name: "cubic-bezier",
        points: [-1, 0, 1, 1] } },
      { offset: 1, value: 1 }] }).ok, false);
});

check("animation: play/tick/loop/finish on caller clock",
  () => {
  const a = AnimationTimeline
    .createAnimationTimeline({ settings:
      { loop: true } });
  a.addTrack({ id: "slide", property: "x",
    durationMs: 1000, keyframes: [
      { offset: 0, value: 0 },
      { offset: 1, value: 100 }] });
  assert.equal(a.play({ nowMs: 0 }).intents[0].type,
    "animation-frame");
  const tick = a.tick(2500);
  assert.deepEqual(tick.intents.map((i) => i.type),
    ["animation-looped", "animation-looped",
     "animation-frame"]);
  assert.equal(tick.positionMs, 500);
  assert.equal(tick.intents[2].values[0].value, 50);
  for (const intent of tick.intents)
    assert.equal(IntentRegistry
      .validateIntent(intent).ok, true);
  a.pause({ nowMs: 2600 });
  assert.equal(a.view().positionMs, 600);
  assert.deepEqual(a.tick(9999).intents, []);
  // Finite timeline finishes exactly once.
  const b = AnimationTimeline
    .createAnimationTimeline();
  b.addTrack({ id: "t", property: "y",
    durationMs: 500, keyframes: [
      { offset: 0, value: 0 },
      { offset: 1, value: 1 }] });
  b.play({ nowMs: 0 });
  const done = b.tick(600);
  assert.deepEqual(done.intents.map((i) => i.type),
    ["animation-frame", "animation-finished"]);
  assert.deepEqual(b.tick(700).intents, []);
  assert.equal(b.cancel({ nowMs: 800 })
    .intents[0].type, "animation-cancelled");
});

check("animation: reduced motion, snapshot paused",
  () => {
  const a = AnimationTimeline
    .createAnimationTimeline({ settings:
      { reducedMotion: true } });
  a.addTrack({ id: "fade", property: "opacity",
    durationMs: 2000, keyframes: [
      { offset: 0, value: 0 },
      { offset: 1, value: 1 }] });
  const played = a.play({ nowMs: 0 });
  assert.equal(played.reducedMotion, true);
  assert.equal(played.intents[0].values[0].value, 1);
  assert.equal(played.intents[1].type,
    "animation-finished");
  const snap = JSON.parse(JSON.stringify(
    a.snapshot()));
  const fresh = AnimationTimeline
    .createAnimationTimeline();
  assert.equal(fresh.restore(snap).ok, true);
  assert.equal(fresh.view().playing, false);
  assert.equal(fresh.view().positionMs, 2000);
  assert.equal(fresh.view().tracks.length, 1);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(fresh.setSettings(
    { playbackRate: 99 }).ok, false);
});

// ------------- 0.99.26 layout constraints --------------
check("layout: solve row with gap, fill, bounds",
  () => {
  const l = LayoutConstraints
    .createLayoutConstraints();
  l.addBox({ id: "side", w: 200, h: 600,
    minW: 120 });
  l.addBox({ id: "main", w: 400, h: 600,
    minW: 200 });
  l.pin("side-x", "side", "x", 0);
  l.pin("side-w", "side", "w", 200);
  l.gapAfter("gap", "side", "main", "x", 8);
  l.addConstraint({ id: "fill", relation: "eq",
    rhs: 800, terms: [{ box: "main", field: "x" },
      { box: "main", field: "w" }] });
  const solved = l.solve({ container:
    { w: 800, h: 600 }, nowMs: 0 });
  assert.equal(solved.ok, true);
  assert.deepEqual(solved.violations, []);
  const main = solved.rects.filter(
    (r) => r.id === "main")[0];
  assert.ok(Math.abs(main.x - 208) < 0.1, main);
  assert.ok(Math.abs(main.w - 592) < 0.1, main);
  assert.equal(solved.intents[0].type,
    "layout-apply");
  assert.equal(IntentRegistry.validateIntent(
    solved.intents[0]).ok, true);
  // Deterministic: same inputs, same rects.
  assert.deepEqual(l.solve({ nowMs: 1 }).rects,
    solved.rects);
});

check("layout: conflict named, weak yields, overflow",
  () => {
  const l = LayoutConstraints
    .createLayoutConstraints();
  l.addBox({ id: "a", w: 100, h: 50 });
  l.pin("w1", "a", "w", 100);
  l.pin("w2", "a", "w", 200);
  const conflict = l.solve({ nowMs: 0 });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.intents[0].type,
    "layout-conflict");
  assert.equal(conflict.intents[0].constraints
    .length >= 1, true);
  // Weak preference loses to a required pin
  // without failing the solve.
  const m = LayoutConstraints
    .createLayoutConstraints();
  m.addBox({ id: "b", w: 100, h: 50 });
  m.pin("need", "b", "w", 300);
  m.pin("want", "b", "w", 100, "weak");
  const solved = m.solve({ container:
    { w: 200, h: 100 }, nowMs: 0 });
  assert.equal(solved.ok, true);
  assert.ok(Math.abs(solved.rects[0].w - 300) < 1);
  assert.deepEqual(solved.overflow, ["b"]);
  assert.equal(solved.intents[1].type,
    "layout-overflow");
  // Bad terms refused, not thrown.
  assert.equal(m.addConstraint({ id: "bad",
    relation: "eq", rhs: 0, terms: [
      { box: "ghost", field: "w" }] }).ok, false);
  assert.equal(m.addConstraint({ id: "bad2",
    relation: "eq", rhs: 0, terms: [
      { box: "b", field: "w", coef: 0 }] }).ok,
    false);
});

check("layout: snapshot restores definition, re-solve",
  () => {
  const l = LayoutConstraints
    .createLayoutConstraints();
  l.addBox({ id: "a", w: 10, h: 10 });
  l.addBox({ id: "b", w: 10, h: 10 });
  l.equalSize("same", "a", "b", "x");
  l.solve({ nowMs: 0 });
  const snap = JSON.parse(JSON.stringify(
    l.snapshot()));
  const fresh = LayoutConstraints
    .createLayoutConstraints();
  assert.equal(fresh.restore(snap).ok, true);
  assert.equal(fresh.view().solution, null);
  assert.equal(fresh.view().boxes.length, 2);
  assert.equal(fresh.solve({ nowMs: 1 }).ok, true);
  assert.equal(fresh.removeBox("a")
    .droppedConstraints, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.27 data grid -----------------------
check("grid: window maths, measured heights, cursor",
  () => {
  const g = DataGrid.createDataGrid({ settings:
    { rowHeight: 20, overscan: 2 } });
  g.addColumn({ id: "name", title: "Name" });
  const rows = [];
  for (let i = 0; i < 1000; i++)
    rows.push({ id: "r" + i,
      cells: { name: "file" + i } });
  assert.equal(g.setRows(rows).rows, 1000);
  const scrolled = g.setScroll({ scrollTop: 2000,
    viewportHeight: 200, nowMs: 0 });
  assert.equal(scrolled.window.start, 98);
  assert.equal(scrolled.window.end, 112);
  assert.equal(scrolled.window.offsetY, 1960);
  assert.equal(scrolled.window.totalHeight, 20000);
  assert.equal(scrolled.intents[0].rowIds[0], "r98");
  assert.equal(IntentRegistry.validateIntent(
    scrolled.intents[0]).ok, true);
  // Measured height shifts later offsets.
  g.setMeasuredHeight({ index: 0, height: 120 });
  assert.equal(g.view().window.totalHeight, 20100);
  assert.equal(g.scrollToIndex({ index: 10,
    nowMs: 1 }).window.firstVisible, 10);
  const moved = g.moveCursor({ key: "end",
    nowMs: 2 });
  assert.equal(moved.cursor, 999);
  assert.equal(g.activate({ nowMs: 3 })
    .intents[0].id, "r999");
});

check("grid: stable sort, filter, selection range",
  () => {
  const g = DataGrid.createDataGrid();
  g.addColumn({ id: "name", title: "Name" });
  g.addColumn({ id: "size", title: "Size",
    columnType: "number" });
  g.setRows([
    { id: "a", cells: { name: "apple", size: 2 } },
    { id: "b", cells: { name: "berry", size: 1 } },
    { id: "c", cells: { name: "avocado",
      size: 2 } },
    { id: "d", cells: { name: "date",
      size: null } }]);
  g.setSort({ columnId: "size", direction: "desc",
    nowMs: 0 });
  // Ties keep insertion order, nulls last.
  assert.deepEqual(g.displayRows().map((r) => r.id),
    ["a", "c", "b", "d"]);
  g.setSort({ columnId: "size", nowMs: 1 });
  assert.equal(g.view().sort, null); // toggle off
  g.setFilter({ query: "av", nowMs: 2 });
  assert.deepEqual(g.displayRows().map((r) => r.id),
    ["c"]);
  g.setFilter({ query: "", filters: [
    { columnId: "size", op: "gte", value: 2 }],
    nowMs: 3 });
  assert.deepEqual(g.displayRows().map((r) => r.id),
    ["a", "c"]);
  g.setFilter({ filters: [], nowMs: 4 });
  g.select({ index: 0, nowMs: 5 });
  const range = g.select({ index: 2, range: true,
    nowMs: 6 });
  assert.deepEqual(range.selected, ["a", "b", "c"]);
  assert.equal(range.intents[0].type,
    "data-grid-selection");
  const col = g.setColumn({ id: "name", width: 9999,
    moveTo: 1, nowMs: 7 });
  assert.equal(col.column.width, 1200); // clamped
  assert.equal(g.view().columns[1].id, "name");
});

check("grid: remote fetch window, snapshot needs rows",
  () => {
  const g = DataGrid.createDataGrid({ settings:
    { rowHeight: 28, overscan: 4 } });
  g.addColumn({ id: "name", title: "Name" });
  assert.equal(g.setRemoteTotal(
    { total: 5000000 }).ok, true);
  const scrolled = g.setScroll(
    { scrollTop: 2800000, viewportHeight: 280,
      nowMs: 0 });
  assert.deepEqual(scrolled.intents.map((i) => i.type),
    ["data-grid-window", "data-grid-fetch"]);
  assert.equal(scrolled.intents[1].start,
    scrolled.window.start);
  assert.equal(scrolled.intents[0].rowIds, null);
  // Once the host feeds the range, no refetch.
  g.reportLoadedRange({ start: scrolled.window.start,
    end: scrolled.window.end });
  assert.equal(g.setScroll({ scrollTop: 2800000,
    viewportHeight: 280, nowMs: 1 }).intents.length,
    1);
  assert.equal(g.setRemoteTotal(
    { total: 99999999 }).ok, false);
  const snap = JSON.parse(JSON.stringify(
    g.snapshot()));
  const fresh = DataGrid.createDataGrid();
  const restored = fresh.restore(snap);
  assert.equal(restored.ok, true);
  assert.equal(restored.needsRows, true);
  assert.equal(fresh.view().count, 0);
  assert.equal(fresh.view().columns.length, 1);
});

// ------------- 0.99.28 form wizard ---------------------
check("form: validation codes, gated next, branching",
  () => {
  const f = FormWizard.createFormWizard({ fields: [
    { id: "name", label: "Name", validators: [
      { kind: "required" },
      { kind: "min-length", value: 2 }] },
    { id: "kind", label: "Kind", type: "select",
      options: ["home", "work"] },
    { id: "company", label: "Company",
      validators: [{ kind: "required" }] }],
    steps: [
      { id: "who", title: "Who",
        fieldIds: ["name", "kind"] },
      { id: "work", title: "Work",
        fieldIds: ["company"],
        visibleWhen: { field: "kind",
          equals: "work" } }] });
  const blocked = f.next({ nowMs: 0 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.intents[0].type,
    "form-invalid");
  assert.equal(blocked.intents[0].firstField,
    "name");
  f.setValue({ id: "name", value: "E" });
  assert.deepEqual(f.validateField("name"),
    ["min-length"]);
  f.setValue({ id: "name", value: "Erin" });
  f.setValue({ id: "kind", value: "home" });
  // Work step hidden for home: next has nowhere
  // to go, submit succeeds without company.
  assert.equal(f.next({ nowMs: 1 }).error,
    "last-step");
  assert.equal(f.submit({ nowMs: 2 }).ok, true);
  f.setValue({ id: "kind", value: "work" });
  assert.equal(f.next({ nowMs: 3 }).step, "work");
  assert.equal(f.back({ nowMs: 4 }).step, "who");
  assert.equal(f.goTo({ step: "work",
    nowMs: 5 }).ok, true);
});

check("form: async check seam blocks, then submits",
  () => {
  const f = FormWizard.createFormWizard({ fields: [
    { id: "email", label: "Email", type: "email",
      validators: [{ kind: "required" }],
      asyncCheck: "email-unique" }],
    steps: [{ id: "only", title: "Only",
      fieldIds: ["email"] }] });
  f.setValue({ id: "email", value: "not-mail" });
  assert.deepEqual(f.validateField("email"),
    ["email"]);
  const asked = f.setValue({ id: "email",
    value: "e@example.com", nowMs: 0 });
  assert.equal(asked.intents[0].type,
    "form-check-request");
  assert.equal(IntentRegistry.validateIntent(
    asked.intents[0]).ok, true);
  assert.equal(f.submit({ nowMs: 1 }).error,
    "check-pending");
  f.reportCheck({ id: "email", ok: false,
    code: "email-taken" });
  assert.deepEqual(f.validateField("email"),
    ["email-taken"]);
  f.setValue({ id: "email",
    value: "f@example.com", nowMs: 2 });
  f.reportCheck({ id: "email", ok: true });
  const done = f.submit({ nowMs: 3 });
  assert.equal(done.ok, true);
  assert.equal(done.intents[0].type, "form-submit");
  assert.equal(done.values.email, "f@example.com");
});

check("form: password never stored, snapshot clean",
  () => {
  const f = FormWizard.createFormWizard({ fields: [
    { id: "pw", label: "Password",
      type: "password", validators: [
        { kind: "required" },
        { kind: "min-length", value: 8 }] },
    { id: "pw2", label: "Again", type: "password",
      validators: [{ kind: "required" }] }] });
  // Confirm-password equality is the host
  // credential flow's job; the definition that
  // would need the secret here is refused.
  assert.equal(f.addField({ id: "pw3",
    type: "password", validators: [
      { kind: "matches-field", value: "pw" }] }).ok,
    false);
  f.setValue({ id: "pw", value: "short" });
  assert.deepEqual(f.validateField("pw"),
    ["min-length"]);
  f.setValue({ id: "pw", value: "correct horse" });
  f.setValue({ id: "pw2", value: "correct horse" });
  const done = f.submit({ nowMs: 0 });
  assert.equal(done.ok, true);
  assert.equal(done.intents[0].credentialSetup,
    true);
  assert.deepEqual(done.values, {});
  const snapText = JSON.stringify(f.snapshot());
  assert.equal(snapText.includes("correct"), false);
  assert.equal(JSON.stringify(f.view())
    .includes("correct"), false);
  const fresh = FormWizard.createFormWizard();
  assert.equal(fresh.restore(
    JSON.parse(snapText)).ok, true);
  assert.equal(fresh.view().fields[0].present,
    false);
  assert.equal(f.reset({ nowMs: 1 })
    .intents[0].type, "form-reset");
});


// ------------- 0.99.29 chart graph ---------------------
check("chart: stacked bars, ticks, crosshair, zoom",
  () => {
  const c = ChartGraph.createChartGraph(
    { kind: "bar", stacked: true });
  c.addSeries({ id: "a", label: "A",
    points: [[2, 3], [1, 2], [3, 1]] });
  c.addSeries({ id: "b", label: "B",
    points: [[1, 1], [2, 1], [3, 1]] });
  const laid = c.layout({ w: 640, h: 400,
    nowMs: 0 });
  assert.equal(laid.ok, true);
  // Shuffled input sorted; stacking sums at x.
  assert.deepEqual(laid.series[0].points
    .map((p) => p.x), [1, 2, 3]);
  assert.deepEqual(laid.series[1].points
    .map((p) => p.stackedY), [3, 4, 2]);
  assert.equal(laid.domain.yMin, 0); // zero floor
  assert.deepEqual(laid.yTicks.map((t) => t.value),
    [0, 1, 2, 3, 4]);
  assert.equal(laid.series[0].bars.length, 3);
  assert.equal(IntentRegistry.validateIntent(
    laid.intents[0]).ok, true);
  const cross = c.crosshair({ x: 2.1, nowMs: 1 });
  assert.deepEqual(cross.points.map((p) => p.y),
    [3, 1]);
  assert.equal(c.select({ seriesId: "a", index: 1,
    nowMs: 2 }).intents[0].type, "chart-selection");
  const zoomed = c.setZoom({ xMin: 1.5, xMax: 99,
    yMin: 0, yMax: 3, nowMs: 3 });
  assert.equal(zoomed.ok, true);
  assert.ok(zoomed.zoom.xMax < 99); // clamped
  assert.equal(c.setZoom({ xMin: 5, xMax: 1,
    yMin: 0, yMax: 1 }).error, "bad-zoom");
  assert.equal(c.setVisible({ id: "b",
    visible: false, nowMs: 4 }).intents[0].type,
    "chart-series-visibility");
  assert.equal(c.view().domain.yMax < 4.2, true);
});

check("chart: pie slices, log drops, downsample",
  () => {
  const pie = ChartGraph.createChartGraph(
    { kind: "pie" });
  pie.addSeries({ id: "p", points: [
    { x: 0, y: 1, label: "a" },
    { x: 1, y: 3, label: "b" },
    { x: 2, y: -2, label: "bad" }] });
  const slices = pie.layout({ w: 400, h: 400 })
    .series[0].slices;
  assert.deepEqual(slices.map((s) => s.pct),
    [25, 75]);
  assert.equal(slices[0].startDeg, -90);
  assert.equal(slices[1].endDeg, 270);
  assert.equal(pie.addSeries({ id: "q" }).error,
    "pie-one-series");
  const log = ChartGraph.createChartGraph(
    { yAxis: "log" });
  const added = log.addSeries({ id: "s",
    points: [[1, 10], [2, 0], [3, -5],
      [4, 1000]] });
  assert.equal(added.dropped, 2);
  assert.deepEqual(log.layout({ w: 400, h: 300 })
    .yTicks.map((t) => t.value), [10, 100, 1000]);
  // Min-max downsample keeps the spike.
  const pts = [];
  for (let i = 0; i < 1000; i++)
    pts.push([i, i === 500 ? 999 : 1]);
  const down = log.downsample(pts, 20);
  assert.ok(down.length <= 20);
  assert.equal(down.some((p) => p.y === 999), true);
  assert.deepEqual(ChartGraph.ticksFor(0, 97, 5,
    false), [0, 20, 40, 60, 80]);
});

check("chart: category axis, snapshot needs data",
  () => {
  const c = ChartGraph.createChartGraph(
    { kind: "line", xAxis: "category" });
  c.addSeries({ id: "s", points: [
    { x: "jan", y: 3 }, { x: "feb", y: 5 }] });
  const laid = c.layout({ w: 400, h: 300 });
  assert.deepEqual(laid.xTicks.map((t) => t.label),
    ["jan", "feb"]);
  c.select({ seriesId: "s", index: 1, nowMs: 0 });
  const snap = JSON.parse(JSON.stringify(
    c.snapshot()));
  assert.equal(JSON.stringify(snap)
    .includes('"y":5'), false); // data stays out
  const fresh = ChartGraph.createChartGraph();
  const restored = fresh.restore(snap);
  assert.equal(restored.ok, true);
  assert.equal(restored.needsData, true);
  assert.equal(restored.selectionDropped, true);
  assert.equal(fresh.view().series[0].pointCount, 0);
  assert.deepEqual(fresh.view().categories,
    ["jan", "feb"]);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(c.addSeries({ id: "s" }).error,
    "duplicate-id");
});

// ------------- 0.99.30 tree outline --------------------
check("tree: rows, keyboard, range select, filter",
  () => {
  const t = TreeOutline.createTreeOutline({
    nodes: [{ id: "root", label: "Root",
      expanded: true, children: [
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta", children: [
          { id: "b1", label: "Beta One" }] },
        { id: "c", label: "Gamma" }] }] });
  assert.deepEqual(t.visibleRows().map((r) => r.id),
    ["root", "a", "b", "c"]); // b collapsed
  t.select({ id: "b", nowMs: 0 });
  const expanded = t.moveCursor({ key: "right",
    nowMs: 1 });
  assert.equal(expanded.intents[0].type,
    "tree-expand");
  assert.deepEqual(t.visibleRows().map((r) => r.id),
    ["root", "a", "b", "b1", "c"]);
  assert.equal(t.moveCursor({ key: "down",
    nowMs: 2 }).cursor, "b1");
  assert.equal(t.moveCursor({ key: "left",
    nowMs: 3 }).cursor, "b"); // to parent
  t.select({ id: "a", nowMs: 4 });
  const range = t.select({ id: "c", range: true,
    nowMs: 5 });
  assert.deepEqual(range.selected,
    ["a", "b", "b1", "c"]);
  assert.equal(IntentRegistry.validateIntent(
    range.intents[0]).ok, true);
  // Filter keeps ancestors of matches.
  t.setFilter({ query: "one" });
  assert.deepEqual(t.visibleRows().map((r) => r.id),
    ["root", "b", "b1"]);
  t.setFilter({ query: "" });
  assert.equal(t.activate({ id: "a", nowMs: 6 })
    .intents[0].type, "tree-activate");
});

check("tree: checks tri-state, move cycle, edit",
  () => {
  const t = TreeOutline.createTreeOutline({
    checkboxes: true,
    nodes: [{ id: "root", label: "Root",
      expanded: true, children: [
        { id: "a", label: "Alpha" },
        { id: "b", label: "Beta" }] }] });
  t.setChecked({ id: "a", nowMs: 0 });
  const rows = t.visibleRows();
  assert.equal(rows[0].checked, "mixed");
  const all = t.setChecked({ id: "root",
    nowMs: 1 });
  assert.equal(all.checked, "checked");
  assert.equal(all.intents[0].type, "tree-check");
  assert.equal(t.moveNode({ id: "root",
    targetId: "a", position: "inside" }).error,
    "cycle");
  const moved = t.moveNode({ id: "b",
    targetId: "a", position: "before",
    nowMs: 2 });
  assert.equal(moved.intents[0].type, "tree-move");
  assert.deepEqual(t.view().rows.map((r) => r.id),
    ["root", "b", "a"]);
  t.beginEdit({ id: "a" });
  const edited = t.commitEdit({ label: "Alfa",
    nowMs: 3 });
  assert.equal(edited.intents[0].from, "Alpha");
  assert.equal(edited.intents[0].to, "Alfa");
  t.beginEdit({ id: "a" });
  assert.equal(t.commitEdit({ label: "  " }).error,
    "bad-label");
  t.cancelEdit();
});

check("tree: lazy load seam, snapshot round-trip",
  () => {
  const t = TreeOutline.createTreeOutline({
    nodes: [{ id: "dir", label: "Dir",
      hasChildren: true }] });
  const opened = t.setExpanded({ id: "dir",
    expanded: true, nowMs: 0 });
  assert.deepEqual(opened.intents.map((i) => i.type),
    ["tree-expand", "tree-load-request"]);
  // Second expand does not re-ask while pending.
  assert.equal(t.setExpanded({ id: "dir",
    expanded: true, nowMs: 1 }).intents.length, 1);
  const reported = t.reportChildren({ id: "dir",
    children: [{ id: "f1", label: "file.txt" },
      { id: "f1", label: "dupe" }] });
  assert.equal(reported.added, 1);
  assert.equal(reported.dropped, 1);
  assert.equal(t.reportChildren({ id: "dir",
    children: [] }).error, "no-pending-load");
  t.select({ id: "f1", nowMs: 2 });
  t.beginEdit({ id: "f1" });
  const snap = JSON.parse(JSON.stringify(
    t.snapshot()));
  const fresh = TreeOutline.createTreeOutline();
  assert.equal(fresh.restore(snap).ok, true);
  assert.deepEqual(fresh.visibleRows()
    .map((r) => r.id), ["dir", "f1"]);
  assert.equal(fresh.view().editing, null);
  assert.deepEqual(fresh.view().selected, ["f1"]);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.31 rich text / IME -----------------
check("rich: runs, marks toggle, pending marks",
  () => {
  const r = RichTextInput.createRichTextInput(
    { text: "hello world" });
  r.setSelection({ anchor: 6, focus: 11 });
  const bold = r.toggleMark({ mark: "bold",
    nowMs: 0 });
  assert.equal(bold.applied, true);
  assert.equal(IntentRegistry.validateIntent(
    bold.intents[0]).ok, true);
  assert.deepEqual(r.view().runs.map((x) => x.text),
    ["hello ", "world"]);
  assert.equal(r.view().runs[1].marks.bold, true);
  // Toggling a fully-bold range turns it off and
  // the runs merge back into one.
  assert.equal(r.toggleMark({ mark: "bold" })
    .applied, false);
  assert.equal(r.view().runs.length, 1);
  r.setSelection({ caret: 11 });
  const pending = r.toggleMark({ mark: "italic",
    nowMs: 1 });
  assert.equal(pending.pending.italic, true);
  r.insertText({ text: "!", nowMs: 2 });
  assert.equal(r.view().runs[1].text, "!");
  assert.equal(r.view().runs[1].marks.italic, true);
  // Link scheme allowlist.
  assert.equal(r.toggleMark({ mark: "link",
    href: "javascript:alert(1)" }).error,
    "bad-link");
  r.setSelection({ anchor: 0, focus: 5 });
  assert.equal(r.toggleMark({ mark: "link",
    href: "https://example.com" }).ok, true);
  assert.equal(r.view().runs[0].marks.link,
    "https://example.com");
});

check("rich: movement, delete, undo coalescing",
  () => {
  const r = RichTextInput.createRichTextInput(
    { text: "one two\nthree" });
  r.setSelection({ caret: 13 });
  assert.equal(r.moveCaret({ key: "word-left" })
    .focus, 8);
  assert.equal(r.moveCaret({ key: "line-start" })
    .focus, 8);
  assert.equal(r.moveCaret({ key: "left" }).focus,
    7);
  assert.equal(r.moveCaret({ key: "line-start" })
    .focus, 0);
  r.setSelection({ caret: 13 });
  r.insertText({ text: "!" });
  r.insertText({ text: "?" });
  assert.equal(r.view().text, "one two\nthree!?");
  r.undo({ nowMs: 0 }); // coalesced: both go
  assert.equal(r.view().text, "one two\nthree");
  r.redo({ nowMs: 1 });
  assert.equal(r.view().text, "one two\nthree!?");
  r.setSelection({ anchor: 0, focus: 3 });
  const copied = r.copySelection({ nowMs: 2 });
  assert.equal(copied.text, "one");
  assert.equal(copied.intents[0].type,
    "rich-text-copy");
  r.backspace({ nowMs: 3 });
  assert.equal(r.view().text, " two\nthree!?");
  assert.equal(r.undo({}).ok, true);
  assert.equal(r.view().text, "one two\nthree!?");
});

check("rich: IME composition, snapshot clean",
  () => {
  const r = RichTextInput.createRichTextInput(
    { text: "hi " });
  r.setSelection({ caret: 3 });
  assert.equal(r.compositionStart({ nowMs: 0 })
    .intents[0].phase, "start");
  r.compositionUpdate({ text: "ka", nowMs: 1 });
  assert.equal(r.view().text, "hi "); // preedit out
  assert.equal(r.view().composition.text, "ka");
  assert.equal(r.insertText({ text: "x" }).error,
    "composing");
  const snapMid = JSON.stringify(r.snapshot());
  assert.equal(snapMid.includes("ka"), false);
  const committed = r.compositionCommit(
    { text: "か", nowMs: 2 });
  assert.deepEqual(committed.intents
    .map((i) => i.type),
    ["rich-text-ime", "rich-text-change"]);
  assert.equal(r.view().text, "hi か");
  r.undo({}); // commit is one undo step
  assert.equal(r.view().text, "hi ");
  r.compositionStart({});
  r.compositionUpdate({ text: "zz" });
  assert.equal(r.compositionCancel({}).dropped,
    "zz");
  assert.equal(r.view().text, "hi ");
  const fresh = RichTextInput.createRichTextInput();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(r.snapshot()))).ok, true);
  assert.equal(fresh.view().text, "hi ");
  assert.equal(fresh.view().canUndo, false);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.32 date/time picker ----------------
check("datetime: civil maths, grid, bounds, step",
  () => {
  assert.equal(DateTimePicker.weekdayOf(1970, 1, 1),
    4); // Thursday
  assert.equal(DateTimePicker.weekdayOf(2026, 12, 23),
    3); // Wednesday
  assert.deepEqual(DateTimePicker.civilFromDays(
    DateTimePicker.daysFromCivil(2024, 2, 29)),
    { year: 2024, month: 2, day: 29 });
  assert.equal(DateTimePicker.daysInMonth(2026, 2),
    28);
  const d = DateTimePicker.createDateTimePicker({
    mode: "datetime", hourCycle: 12,
    minuteStep: 15, min: "2026-12-01T00:00:00",
    max: "2026-12-31T23:45:00",
    disabledWeekdays: [0] });
  const bad = d.setValue(
    { iso: "2026-12-23T13:07:00", nowMs: 0 });
  assert.equal(bad.error, "minute-step");
  assert.equal(bad.intents[0].type,
    "date-time-invalid");
  assert.equal(d.setValue(
    { iso: "2026-11-30T10:00:00" }).error,
    "before-min");
  assert.equal(d.setValue(
    { iso: "2026-12-06T10:00:00" }).error,
    "disabled-date"); // a Sunday
  const ok = d.setValue(
    { iso: "2026-12-23T13:15:00", nowMs: 1 });
  assert.equal(ok.ok, true);
  assert.equal(d.view().display, "2026-12-23 1:15 PM");
  assert.equal(IntentRegistry.validateIntent(
    ok.intents[0]).ok, true);
  const grid = d.monthGrid(2026, 12);
  assert.equal(grid.cells.length, 42);
  assert.equal(grid.cells[0].iso, "2026-11-30");
  assert.equal(grid.cells.filter((c) => c.inMonth)
    .length, 31);
  assert.equal(grid.cells.filter((c) => c.selected)
    [0].iso, "2026-12-23");
});

check("datetime: range swap, cursor keys, segments",
  () => {
  const d = DateTimePicker.createDateTimePicker(
    { mode: "range", weekStart: 0 });
  const first = d.pickDate({ iso: "2026-12-25",
    nowMs: 0 });
  assert.equal(first.pending, true);
  const done = d.pickDate({ iso: "2026-12-23",
    nowMs: 1 });
  assert.equal(done.start, "2026-12-23"); // swapped
  assert.equal(done.end, "2026-12-25");
  assert.equal(done.intents[0].nights, 2);
  assert.equal(d.view().display,
    "2026-12-23 to 2026-12-25");
  assert.equal(d.moveCursor({ key: "down",
    nowMs: 2 }).cursor, "2026-12-30");
  assert.equal(d.moveCursor({ key: "right",
    nowMs: 3 }).cursor, "2026-12-31");
  const moved = d.moveCursor({ key: "right",
    nowMs: 4 });
  assert.equal(moved.cursor, "2027-01-01");
  assert.equal(moved.intents[0].type,
    "date-time-view");
  const t = DateTimePicker.createDateTimePicker(
    { mode: "time", hourCycle: 12, minuteStep: 15 });
  t.setValue({ iso: "23:45:00" });
  assert.equal(t.view().display, "11:45 PM");
  t.setTime({ segment: "minute", delta: 1 });
  assert.equal(t.view().display, "11:00 PM"); // wraps
  t.setTime({ segment: "ampm" });
  assert.equal(t.view().display, "11:00 AM");
  t.setTime({ segment: "hour", delta: 1 });
  assert.equal(t.view().display, "12:00 AM");
});

check("datetime: parse strictness, snapshot restore",
  () => {
  const d = DateTimePicker.createDateTimePicker(
    { mode: "date", disabledDates: ["2026-12-25"] });
  assert.equal(d.setValue({ iso: "2026-02-29" })
    .error, "bad-iso"); // 2026 is not a leap year
  assert.equal(d.setValue({ iso: "23/12/2026" })
    .error, "bad-iso");
  assert.equal(d.setValue({ iso: "2026-12-25" })
    .error, "disabled-date");
  assert.equal(d.setValue({ iso: "2026-12-23",
    nowMs: 0 }).ok, true);
  d.setOpen({ open: true, nowMs: 1 });
  assert.equal(d.view().open, true);
  const snap = JSON.parse(JSON.stringify(
    d.snapshot()));
  const fresh = DateTimePicker.createDateTimePicker();
  assert.equal(fresh.restore(snap).ok, true);
  assert.equal(fresh.view().value.iso, "2026-12-23");
  assert.equal(fresh.view().open, false);
  assert.equal(fresh.setValue({ iso: "2026-12-25" })
    .error, "disabled-date");
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(d.moveMonth({ delta: 2, nowMs: 2 })
    .intents[0].type, "date-time-view");
});


// ------------- 0.99.33 color picker -------------------
check("color: parse formats, named, contrast", () => {
  assert.equal(ColorPicker.parseColor("#0f8").hex,
    "#00FF88");
  assert.equal(ColorPicker.parseColor(
    "rgb(3, 57, 248)").hex, "#0339F8");
  assert.equal(ColorPicker.parseColor(
    "hsl(258, 100%, 50%)").hex, "#4D00FF");
  assert.equal(ColorPicker.parseColor("violet").hex,
    "#8F00FF");
  assert.equal(ColorPicker.parseColor("#12"), null);
  assert.equal(ColorPicker.parseColor(
    "rgb(300, 0, 0)"), null);
  assert.equal(ColorPicker.contrast("#000000",
    "#FFFFFF"), 21);
  const c = ColorPicker.createColorPicker(
    { value: "#0339F8", background: "#FFFFFF" });
  assert.equal(c.view().contrast, 7.13);
  assert.equal(c.view().contrastGrades.aaa, true);
  assert.equal(c.setFormat({ format: "hsl" })
    .color.text, "hsl(227, 98%, 49%)");
  assert.equal(c.setFormat({ format: "plaid" })
    .error, "bad-format");
});

check("color: preview/commit/cancel, channels", () => {
  const c = ColorPicker.createColorPicker(
    { value: "vibrant-indigo" });
  const prev = c.setColor({ color: "turquoise",
    preview: true, nowMs: 0 });
  assert.equal(prev.intents[0].phase, "preview");
  assert.equal(c.view().color.hex, "#40E0D0");
  assert.equal(c.view().committed.hex, "#3C40C6");
  c.cancel({ nowMs: 1 });
  assert.equal(c.view().color.hex, "#3C40C6");
  c.setChannel({ channel: "r", value: 255 });
  const done = c.commit({ nowMs: 2 });
  assert.equal(done.intents[0].phase, "commit");
  assert.equal(IntentRegistry.validateIntent(
    done.intents[0]).ok, true);
  assert.equal(c.view().recent[0],
    c.view().committed.hex);
  assert.equal(c.setChannel({ channel: "z",
    value: 1 }).error, "bad-channel");
  const noAlpha = ColorPicker.createColorPicker(
    { allowAlpha: false });
  assert.equal(noAlpha.setColor(
    { color: "#FF000080" }).error,
    "alpha-not-allowed");
});

check("color: swatches, eyedropper, snapshot", () => {
  const c = ColorPicker.createColorPicker();
  assert.equal(c.view().swatches[0], "#8F00FF");
  assert.equal(c.pickSwatch({ index: 2 }).color.hex,
    "#40E0D0");
  assert.equal(c.addSwatch({ hex: "#123456" })
    .intents[0].type, "color-swatch");
  assert.equal(c.removeSwatch({ hex: "#123456" })
    .ok, true);
  assert.equal(c.reportEyedropper(
    { hex: "#000000" }).error,
    "eyedropper-not-pending");
  assert.equal(c.requestEyedropper({ nowMs: 0 })
    .intents[0].phase, "request");
  assert.equal(c.requestEyedropper({})
    .intents.length, 0); // asked once
  const sampled = c.reportEyedropper(
    { hex: "#2EB8A8", nowMs: 1 });
  assert.deepEqual(sampled.intents.map((i) => i.type),
    ["color-eyedropper", "color-change"]);
  c.setOpen({ open: true });
  const snap = JSON.parse(JSON.stringify(
    c.snapshot()));
  assert.equal(JSON.stringify(snap)
    .includes("preview"), false);
  const fresh = ColorPicker.createColorPicker();
  assert.equal(fresh.restore(snap).ok, true);
  assert.equal(fresh.view().committed.hex, "#40E0D0");
  assert.equal(fresh.view().open, false);
  assert.equal(fresh.view().previewing, false);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(c.harmonies().triadic.length, 3);
});

// ------------- 0.99.34 emoji/symbol picker ------------
check("emoji: search ranking, category, insert", () => {
  const e = EmojiSymbolPicker
    .createEmojiSymbolPicker();
  assert.ok(EmojiSymbolPicker.CATALOG_SIZE >= 72);
  assert.deepEqual(e.setQuery({ query: "rocket" })
    .entries.map((x) => x.id), ["rocket"]);
  const hearts = e.setQuery({ query: "heart" })
    .entries.map((x) => x.id);
  assert.equal(hearts[0], "heart-eyes");
  assert.ok(hearts.includes("violet-heart"));
  e.setQuery({ query: "" });
  const math = e.setCategory({ category: "math" });
  assert.ok(math.entries.every(
    (x) => x.category === "math"));
  assert.equal(e.setCategory({ category: "nope" })
    .error, "bad-category");
  e.setCategory({ category: null });
  const ins = e.insert({ id: "owl", nowMs: 0 });
  assert.equal(ins.intents[0].type, "emoji-insert");
  assert.equal(IntentRegistry.validateIntent(
    ins.intents[0]).ok, true);
  assert.equal(e.view().recent[0], "owl");
  assert.equal(e.insert({ id: "nope" }).error,
    "bad-entry");
});

check("emoji: skin tone, grid cursor, favourites",
  () => {
  const e = EmojiSymbolPicker
    .createEmojiSymbolPicker({ columns: 8 });
  assert.equal(e.setTone({ tone: "plaid" }).error,
    "bad-tone");
  e.setTone({ tone: "medium" });
  const ins = e.insert({ id: "thumbs-up" });
  assert.deepEqual(ins.intents[0].codepoints,
    [128077, 127997]);
  assert.equal(ins.intents[0].tone, "medium");
  // Non-toneable glyphs ignore the tone.
  assert.equal(e.insert({ id: "rocket" })
    .intents[0].tone, "none");
  assert.equal(e.moveCursor({ key: "right" })
    .cursor, 1);
  assert.equal(e.moveCursor({ key: "down" })
    .cursor, 9);
  assert.equal(e.moveCursor({ key: "activate" })
    .intents[0].type, "emoji-insert");
  const fav = e.toggleFavorite({ id: "owl",
    nowMs: 1 });
  assert.equal(fav.favorite, true);
  assert.equal(e.toggleFavorite({ id: "owl" })
    .favorite, false);
});

check("emoji: custom entries capped, snapshot", () => {
  const e = EmojiSymbolPicker
    .createEmojiSymbolPicker();
  const added = e.addEntries({ entries: [
    { id: "tok", glyph: "◆", name: "tok diamond",
      category: "symbols", keywords: "tok brand" },
    { id: "tok", glyph: "◆", name: "dupe",
      category: "symbols" },
    { id: "bad", glyph: "\u0001", name: "bad",
      category: "symbols" }] });
  assert.equal(added.added, 1);
  assert.equal(added.dropped, 2);
  e.toggleFavorite({ id: "tok" });
  e.setQuery({ query: "tok" });
  e.setOpen({ open: true });
  const fresh = EmojiSymbolPicker
    .createEmojiSymbolPicker();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(e.snapshot()))).ok, true);
  assert.equal(fresh.view().query, "");
  assert.equal(fresh.view().open, false);
  assert.deepEqual(fresh.view().favorites, ["tok"]);
  assert.equal(fresh.insert({ id: "tok" }).ok, true);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.35 font picker --------------------
check("font: typography validation all-or-nothing",
  () => {
  const f = FontPicker.createFontPicker();
  const ok = f.setTypography({ familyId: "tok-mono",
    size: 14, weight: 700, lineHeight: 1.5,
    align: "center", decorations: ["underline"],
    transform: "uppercase", nowMs: 0 });
  assert.equal(ok.ok, true);
  assert.equal(ok.typography.preview,
    "BRIGHT & COOL 123");
  assert.equal(IntentRegistry.validateIntent(
    ok.intents[0]).ok, true);
  // One bad field refuses the whole update.
  assert.equal(f.setTypography({ size: 20,
    weight: 500 }).error, "bad-weight");
  assert.equal(f.view().typography.size, 14);
  assert.equal(f.setTypography({ size: 2 }).error,
    "bad-size");
  assert.equal(f.setTypography(
    { familyId: "nope" }).error, "bad-family");
  assert.equal(f.setTypography(
    { style: "italic" }).error, "bad-style");
  assert.ok(f.css().includes('"Tok Mono"'));
  assert.ok(f.css().includes(
    "text-decoration: underline;"));
});

check("font: missing family fallback, search, scale",
  () => {
  const f = FontPicker.createFontPicker();
  assert.equal(f.addFamily({ id: "missing-serif",
    family: "Missing Serif", category: "serif",
    available: false, weights: [400, 700],
    styles: ["normal", "italic"] }).ok, true);
  const picked = f.selectFamily(
    { id: "missing-serif", nowMs: 0 });
  assert.equal(picked.ok, true);
  assert.equal(picked.intents[0].available, false);
  assert.equal(picked.typography.resolvedFamily,
    "System Serif");
  assert.deepEqual(picked.typography.stack,
    ["Missing Serif", "System Serif", "serif"]);
  assert.deepEqual(f.setQuery({ query: "mono" })
    .families.map((x) => x.id),
    ["tok-mono", "sightline", "system-mono"]);
  // Both house fonts are defaults and selectable.
  assert.deepEqual(FontPicker.DEFAULT_FAMILIES.slice(0, 2),
    ["tok-mono", "sightline"]);
  assert.equal(f.selectFamily({ id: "sightline" }).ok, true);
  assert.ok(f.css().includes("Sightline"));
  assert.equal(f.setQuery({ category: "plaid" })
    .error, "bad-category");
  assert.deepEqual(f.scale({ base: 16, ratio: 1.25,
    steps: 4 }).sizes, [12.8, 16, 20, 25]);
});

check("font: variable axes, library, snapshot", () => {
  const f = FontPicker.createFontPicker();
  f.addFamily({ id: "flex-sans", family: "Flex Sans",
    category: "sans", weights: [400, 700],
    styles: ["normal"],
    axes: { wght: { min: 100, max: 900 },
      wdth: { min: 50, max: 125 } } });
  f.selectFamily({ id: "flex-sans" });
  assert.equal(f.setTypography(
    { axes: { wght: 650, wdth: 90 } }).ok, true);
  assert.ok(f.css().includes(
    'font-variation-settings: "wdth" 90, "wght" 650;'));
  assert.equal(f.setTypography(
    { axes: { wght: 1000 } }).error, "bad-axes");
  f.toggleFavorite({ id: "flex-sans" });
  f.setOpen({ open: true });
  const fresh = FontPicker.createFontPicker();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(f.snapshot()))).ok, true);
  assert.equal(fresh.view().typography.familyId,
    "flex-sans");
  assert.equal(fresh.view().open, false);
  assert.deepEqual(fresh.view().favorites,
    ["flex-sans"]);
  assert.equal(fresh.removeFamily(
    { id: "flex-sans" }).ok, true);
  assert.equal(fresh.view().typography.familyId,
    "system-sans");
  assert.equal(fresh.removeFamily(
    { id: "tok-mono" }).error, "bad-family");
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.36 icon picker --------------------
check("icon: BrightCool styles pinned, coerced", () => {
  const i = IconPicker.createIconPicker();
  assert.ok(IconPicker.CATALOG_SIZE >= 40);
  const wifi = i.select({ id: "wifi",
    style: "full-color", nowMs: 0 });
  assert.equal(wifi.icon.style, "symbolic");
  assert.equal(wifi.icon.coercedFrom, "full-color");
  assert.equal(wifi.icon.gradient, null);
  const files = i.select({ id: "files",
    style: "symbolic" });
  assert.equal(files.icon.style, "full-color");
  assert.equal(files.icon.coercedFrom, "symbolic");
  assert.deepEqual(files.icon.gradient,
    ["#0339F8", "#3C40C6", "#8F00FF"]);
  assert.equal(files.icon.orbitDot, "#40E0D0");
  assert.equal(IntentRegistry.validateIntent(
    files.intents[0]).ok, true);
  // Window controls carry the settled glyphs.
  assert.equal(i.select({ id: "window-minimize" })
    .icon.glyph, "rocket");
  assert.equal(i.select({ id: "window-close" })
    .icon.glyph, "pixel-delete");
  assert.equal(i.select({ id: "nope" }).error,
    "bad-icon");
});

check("icon: search, appearance, favourites", () => {
  const i = IconPicker.createIconPicker();
  assert.deepEqual(i.setQuery({ query: "folder" })
    .icons.map((x) => x.id), ["files", "home"]);
  i.setQuery({ query: "", category: "window" });
  assert.equal(i.view().icons.length, 4);
  assert.equal(i.setQuery({ category: "plaid" })
    .error, "bad-category");
  const look = i.setAppearance({ size: 48,
    style: "symbolic", variant: "dark", nowMs: 0 });
  assert.equal(look.intents[0].type, "icon-change");
  assert.equal(i.setAppearance({ size: 17 }).error,
    "bad-size");
  const fav = i.toggleFavorite({ id: "files" });
  assert.equal(fav.favorite, true);
  i.select({ id: "files" });
  assert.equal(i.view().recent[0], "files");
  assert.equal(i.view().selected.size, 48);
});

check("icon: custom library paths, snapshot", () => {
  const i = IconPicker.createIconPicker();
  assert.equal(i.addIcon({ id: "my-app",
    label: "My App", category: "apps",
    path: "apps/my-app.svg" }).ok, true);
  for (const bad of ["../evil.svg", "/abs.svg",
      "https://x.test/a.svg", "a.exe"])
    assert.equal(i.addIcon({ id: "evil",
      label: "Evil", category: "apps",
      path: bad }).error, "bad-icon", bad);
  i.select({ id: "my-app", size: 64 });
  i.setQuery({ query: "my" });
  i.setOpen({ open: true });
  const fresh = IconPicker.createIconPicker();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(i.snapshot()))).ok, true);
  assert.equal(fresh.view().selected.id, "my-app");
  assert.equal(fresh.view().size, 64);
  assert.equal(fresh.view().query, "");
  assert.equal(fresh.view().open, false);
  assert.equal(fresh.removeIcon({ id: "my-app" })
    .ok, true);
  assert.equal(fresh.view().selected, null);
  assert.equal(fresh.removeIcon({ id: "files" })
    .error, "bad-icon");
  assert.equal(fresh.restore(null).ok, false);
});


// ------------- 0.99.37 menu/context menu -------------
check("menu: context open, placement flips, keys", () => {
  const m = MenuContext.createMenuContext({ menus: [
    { id: "file", label: "File", items: [
      { id: "new", label: "New", shortcut: "Ctrl+N" },
      { kind: "separator" },
      { id: "wrap", label: "Word Wrap",
        kind: "toggle", checked: true },
      { id: "view", label: "View", kind: "submenu",
        children: [
          { id: "grid", label: "Grid", kind: "radio",
            group: "mode", checked: true },
          { id: "list", label: "List", kind: "radio",
            group: "mode", checked: true },
          { id: "off", label: "Off", disabled: true }] },
      { id: "quit", label: "Quit", danger: true }] }] });
  const opened = m.openContext({ menuId: "file",
    targetId: "row-1", x: 700, y: 500, w: 220, h: 280,
    viewportW: 800, viewportH: 600, nowMs: 0 });
  assert.equal(opened.intents[0].type, "menu-open");
  assert.equal(IntentRegistry.validateIntent(
    opened.intents[0]).ok, true);
  assert.deepEqual(
    [opened.placement.x, opened.placement.y,
     opened.placement.flippedX,
     opened.placement.flippedY],
    [480, 220, true, true]);
  assert.equal(opened.activeId, "new");
  // Down skips the separator.
  assert.equal(m.key({ key: "down" }).activeId, "wrap");
  assert.equal(m.key({ key: "down" }).activeId, "view");
  const sub = m.key({ key: "right", nowMs: 1 });
  assert.equal(sub.opened, "view");
  assert.equal(sub.activeId, "grid");
  // Second checked radio was coerced off at define.
  const rows = m.view().open.items;
  assert.deepEqual(rows.map((r) => r.checked),
    [true, false, false]);
  assert.equal(m.key({ key: "down" }).activeId, "list");
  // Down wraps past the disabled row.
  assert.equal(m.key({ key: "down" }).activeId, "grid");
  // Escape pops one level, then closes.
  assert.equal(m.key({ key: "escape" }).activeId,
    "view");
  const closed = m.key({ key: "escape", nowMs: 2 });
  assert.equal(closed.intents[0].type, "menu-close");
  assert.equal(m.view().open, null);
});

check("menu: activate/check intents, typeahead", () => {
  const m = MenuContext.createMenuContext({ menus: [
    { id: "edit", items: [
      { id: "copy", label: "Copy" },
      { id: "cut", label: "Cut" },
      { id: "wrap", label: "Word Wrap",
        kind: "toggle" },
      { id: "paste", label: "Paste", danger: true }] }] });
  m.open({ menuId: "edit", nowMs: 0 });
  assert.equal(m.key({ key: "c", nowMs: 10 })
    .activeId, "cut");
  assert.equal(m.key({ key: "c", nowMs: 20 })
    .activeId, "copy");
  const toggled = m.activate({ id: "wrap",
    keepOpen: true, nowMs: 30 });
  assert.equal(toggled.intents[0].type, "menu-check");
  assert.equal(toggled.checked, true);
  assert.equal(toggled.closed, false);
  const act = m.activate({ id: "paste", nowMs: 40 });
  assert.equal(act.intents[0].type, "menu-activate");
  assert.equal(act.intents[0].danger, true);
  assert.equal(act.intents[1].type, "menu-close");
  assert.equal(IntentRegistry.validateIntent(
    act.intents[0]).ok, true);
  assert.equal(m.activate({ id: "copy" }).error,
    "not-open");
  assert.equal(m.openContext({ menuId: "edit" })
    .error, "bad-target");
});

check("menu: validation caps, snapshot", () => {
  const m = MenuContext.createMenuContext();
  assert.equal(m.define({ id: "bad", items: [
    { id: "x", label: "X" },
    { id: "x", label: "Dupe" }] }).error, "bad-menu");
  assert.equal(m.define({ id: "bad2", items: [
    { id: "r", label: "R", kind: "radio" }] })
    .error, "bad-menu");
  m.define({ id: "main", items: [
    { id: "wrap", label: "Wrap", kind: "toggle",
      checked: true },
    { id: "quit", label: "Quit" }] });
  m.open({ menuId: "main", nowMs: 0 });
  const fresh = MenuContext.createMenuContext();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot()))).ok, true);
  assert.equal(fresh.view().open, null);
  fresh.open({ menuId: "main" });
  assert.equal(fresh.view().open.items[0].checked,
    true);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(fresh.restore({ menus: "no" }).ok,
    false);
});

// ------------- 0.99.38 dialog/modal stack -------------
check("dialog: modal blocks, queue promotes", () => {
  const d = DialogModal.createDialogModal({ dialogs: [
    { id: "del", kind: "confirm", title: "Delete?",
      dismissible: false,
      buttons: [
        { id: "cancel", label: "Cancel",
          role: "cancel" },
        { id: "delete", label: "Delete",
          role: "danger" }] },
    { id: "done", kind: "alert", title: "Done" }] });
  const opened = d.open({ id: "del",
    returnFocusId: "file-row", nowMs: 0 });
  assert.equal(opened.intents[0].type, "dialog-open");
  assert.equal(IntentRegistry.validateIntent(
    opened.intents[0]).ok, true);
  assert.equal(opened.focusId, "cancel");
  const blocked = d.escape({ nowMs: 1 });
  assert.equal(blocked.error, "not-dismissible");
  assert.equal(blocked.intents[0].type,
    "dialog-blocked");
  assert.equal(d.backdrop({ nowMs: 1 }).error,
    "not-dismissible");
  // A second dialog queues behind the modal.
  assert.equal(d.open({ id: "done", nowMs: 2 })
    .queued, true);
  assert.deepEqual(d.view().queued, ["done"]);
  const closed = d.press({ buttonId: "cancel",
    nowMs: 3 });
  assert.equal(closed.returnFocusId, "file-row");
  assert.deepEqual(closed.intents.map((i) => i.type),
    ["dialog-close", "dialog-open"]);
  assert.equal(d.view().stack[0].id, "done");
  assert.equal(d.escape({ nowMs: 4 }).closed, true);
  assert.equal(d.view().stack.length, 0);
});

check("dialog: focus trap, prompt submit, secret", () => {
  const d = DialogModal.createDialogModal({ dialogs: [
    { id: "rename", kind: "prompt", title: "Rename",
      fields: [
        { id: "name", label: "Name", required: true,
          maxLength: 32 },
        { id: "pw", label: "Password",
          kind: "password" }] }] });
  d.open({ id: "rename", nowMs: 0 });
  assert.equal(d.view().stack[0].focusId, "name");
  assert.equal(d.key({ key: "tab" }).focusId, "pw");
  assert.equal(d.key({ key: "tab" }).focusId,
    "cancel");
  assert.equal(d.key({ key: "tab" }).focusId, "ok");
  assert.equal(d.key({ key: "tab" }).focusId, "name");
  assert.equal(d.key({ key: "shift-tab" }).focusId,
    "ok");
  const bad = d.submit({ nowMs: 1 });
  assert.equal(bad.error, "invalid-fields");
  assert.deepEqual(bad.errors,
    [{ id: "name", code: "required" }]);
  assert.equal(bad.focusId, "name");
  d.setValue({ id: "name", value: "notes.txt" });
  d.setValue({ id: "pw", value: "hunter2" });
  assert.equal(JSON.stringify(d.snapshot())
    .includes("hunter2"), false);
  assert.equal(d.view().stack[0].values.pw,
    "********");
  const done = d.key({ key: "enter", nowMs: 2 });
  assert.equal(done.intents[0].type, "dialog-submit");
  assert.deepEqual(done.values, { name: "notes.txt" });
  assert.deepEqual(done.credentialFields, ["pw"]);
  assert.equal(JSON.stringify(done.intents)
    .includes("hunter2"), false);
});

check("dialog: stacking, validation, snapshot", () => {
  const d = DialogModal.createDialogModal();
  assert.equal(d.define({ id: "bad", kind: "prompt",
    title: "No fields" }).error, "bad-dialog");
  assert.equal(d.define({ id: "bad2", title: "X",
    buttons: [
      { id: "a", label: "A", role: "primary" },
      { id: "b", label: "B", role: "primary" }] })
    .error, "bad-dialog");
  d.define({ id: "sheet", kind: "custom",
    title: "Sheet", modal: false });
  d.define({ id: "over", kind: "alert",
    title: "Over" });
  d.open({ id: "sheet", nowMs: 0 });
  const stacked = d.open({ id: "over", stack: true,
    nowMs: 1 });
  assert.equal(stacked.depth, 2);
  assert.deepEqual(d.view().stack.map(
    (s) => s.interactive), [false, true]);
  assert.equal(d.open({ id: "over" }).error,
    "dialog-open");
  const fresh = DialogModal.createDialogModal();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(d.snapshot()))).ok, true);
  assert.equal(fresh.view().stack.length, 0);
  assert.equal(fresh.view().dialogs.length, 2);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.39 tooltip/popover -------------
check("tooltip: delay show/hide on caller clock", () => {
  const t = TooltipPopover.createTooltipPopover({
    anchors: [
      { id: "save", text: "Save the file",
        side: "bottom" },
      { id: "help", text: "Help" }] });
  const geom = { anchorX: 100, anchorY: 100,
    anchorW: 40, anchorH: 20, viewportW: 800,
    viewportH: 600 };
  const req = t.requestShow(Object.assign(
    { id: "save", via: "hover", nowMs: 0 }, geom));
  assert.equal(req.pending, true);
  assert.equal(req.showAtMs, 400);
  assert.deepEqual(t.tick(399).visible, []);
  const shown = t.tick(400);
  assert.equal(shown.intents[0].type, "tooltip-show");
  assert.equal(IntentRegistry.validateIntent(
    shown.intents[0]).ok, true);
  assert.deepEqual(shown.visible, ["save"]);
  // Leaving before the delay cancels a pending show.
  t.requestShow(Object.assign(
    { id: "help", via: "hover", nowMs: 500 }, geom));
  t.requestHide({ id: "help", via: "hover",
    nowMs: 600 });
  assert.deepEqual(t.tick(2000).visible, ["save"]);
  // Hide delay, then gone.
  t.requestHide({ id: "save", via: "hover",
    nowMs: 2000 });
  assert.deepEqual(t.tick(2149).visible, ["save"]);
  const hid = t.tick(2150);
  assert.equal(hid.intents[0].type, "tooltip-hide");
  assert.deepEqual(hid.visible, []);
  // Long-press shows immediately.
  const lp = t.requestShow(Object.assign(
    { id: "help", via: "long-press", nowMs: 3000 },
    geom));
  assert.equal(lp.shown, true);
});

check("popover: placement flip, actions, escape", () => {
  const placed = TooltipPopover.place({
    anchorX: 100, anchorY: 10, anchorW: 40,
    anchorH: 20, w: 200, h: 64, viewportW: 800,
    viewportH: 600, side: "top" });
  assert.deepEqual(
    [placed.side, placed.flipped, placed.y,
     placed.arrow], ["bottom", true, 38, 100]);
  const clamped = TooltipPopover.place({
    anchorX: 760, anchorY: 300, anchorW: 40,
    anchorH: 20, w: 200, h: 64, viewportW: 800,
    viewportH: 600, side: "right" });
  assert.equal(clamped.side, "left");
  assert.equal(clamped.x, 552);
  const t = TooltipPopover.createTooltipPopover({
    anchors: [
      { id: "info", kind: "popover", title: "Details",
        text: "More here",
        actions: [
          { id: "open", label: "Open" },
          { id: "del", label: "Delete",
            danger: true }] }] });
  const opened = t.toggle({ id: "info", nowMs: 0,
    anchorX: 100, anchorY: 100, anchorW: 40,
    anchorH: 20, viewportW: 800, viewportH: 600 });
  assert.equal(opened.intents[0].type, "popover-open");
  // Hover-leave never hides a popover.
  assert.equal(t.requestHide({ id: "info",
    via: "hover", nowMs: 10 }).hidden, 0);
  const act = t.action({ id: "info",
    actionId: "open", nowMs: 20 });
  assert.deepEqual(act.intents.map((i) => i.type),
    ["popover-action", "popover-close"]);
  t.toggle({ id: "info", nowMs: 30,
    anchorX: 100, anchorY: 100, anchorW: 40,
    anchorH: 20, viewportW: 800, viewportH: 600 });
  assert.equal(t.escape({ nowMs: 40 }).hidden, 1);
  assert.equal(t.view().visible.length, 0);
});

check("tooltip: validation, snapshot, delays", () => {
  const t = TooltipPopover.createTooltipPopover();
  // Tooltips are never interactive.
  assert.equal(t.define({ id: "bad", text: "x",
    actions: [{ id: "a", label: "A" }] }).error,
    "bad-anchor");
  assert.equal(t.define({ id: "bad2" }).error,
    "bad-anchor");
  t.define({ id: "tip", text: "Hint" });
  t.setDelays({ showDelayMs: 100, hideDelayMs: 0 });
  t.requestShow({ id: "tip", via: "focus", nowMs: 0,
    anchorX: 0, anchorY: 100, anchorW: 10,
    anchorH: 10, viewportW: 800, viewportH: 600 });
  assert.deepEqual(t.tick(100).visible, ["tip"]);
  const fresh = TooltipPopover.createTooltipPopover();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(t.snapshot()))).ok, true);
  assert.deepEqual(fresh.view().visible, []);
  assert.equal(fresh.view().showDelayMs, 100);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.40 tabs/accordion/carousel ------
check("tabs: manual activation, close survivor, move",
  () => {
  const t = TabsAccordionCarousel
    .createTabsAccordionCarousel({ tabGroups: [
      { id: "docs", activation: "manual", tabs: [
        { id: "a", label: "A" },
        { id: "b", label: "B", disabled: true },
        { id: "c", label: "C" }] }] });
  // Arrow moves focus only under manual activation,
  // skipping the disabled tab.
  const moved = t.keyTab({ groupId: "docs",
    key: "right" });
  assert.equal(moved.focusId, "c");
  assert.equal(moved.selectedId, "a");
  const picked = t.keyTab({ groupId: "docs",
    key: "enter", nowMs: 0 });
  assert.equal(picked.intents[0].type, "tab-select");
  assert.equal(IntentRegistry.validateIntent(
    picked.intents[0]).ok, true);
  // Closing the selected tab picks the nearest
  // enabled survivor (left, past disabled b).
  const closed = t.closeTab({ groupId: "docs",
    id: "c", nowMs: 1 });
  assert.equal(closed.selectedId, "a");
  assert.equal(closed.intents[0].type, "tab-close");
  const order = t.moveTab({ groupId: "docs", id: "a",
    toIndex: 1, nowMs: 2 });
  assert.deepEqual(order.order, ["b", "a"]);
  assert.equal(order.intents[0].type, "tab-move");
  assert.equal(t.selectTab({ groupId: "docs",
    id: "b" }).error, "bad-tab");
});

check("accordion: single/multiple, collapsible gate",
  () => {
  const t = TabsAccordionCarousel
    .createTabsAccordionCarousel({ accordions: [
      { id: "faq", mode: "single", collapsible: false,
        sections: [
          { id: "s1", label: "One" },
          { id: "s2", label: "Two" }] },
      { id: "opts", mode: "multiple", sections: [
        { id: "x", label: "X" },
        { id: "y", label: "Y" }] }] });
  assert.deepEqual(t.view().accordions[0].openIds,
    ["s1"]);
  const blocked = t.toggleSection({ groupId: "faq",
    id: "s1" });
  assert.equal(blocked.blocked, true);
  assert.deepEqual(blocked.openIds, ["s1"]);
  const swapped = t.toggleSection({ groupId: "faq",
    id: "s2", nowMs: 0 });
  assert.equal(swapped.intents[0].type,
    "accordion-toggle");
  assert.deepEqual(swapped.openIds, ["s2"]);
  t.toggleSection({ groupId: "opts", id: "x" });
  assert.deepEqual(t.toggleSection({ groupId: "opts",
    id: "y" }).openIds, ["x", "y"]);
  assert.deepEqual(t.toggleSection({ groupId: "opts",
    id: "x" }).openIds, ["y"]);
  assert.equal(t.keyAccordion({ groupId: "faq",
    key: "down" }).focusId, "s1");
});

check("carousel: autoplay pause, swipe, snapshot", () => {
  const t = TabsAccordionCarousel
    .createTabsAccordionCarousel({ carousels: [
      { id: "hero", autoplayMs: 1000, loop: true,
        slides: [
          { id: "x", label: "X" },
          { id: "y", label: "Y" },
          { id: "z", label: "Z" }] },
      { id: "still", loop: false, slides: [
        { id: "p", label: "P" },
        { id: "q", label: "Q" }] }] });
  assert.deepEqual(t.tick(0).intents, []);
  assert.deepEqual(t.tick(999).intents, []);
  const adv = t.tick(1000);
  assert.equal(adv.intents[0].type, "carousel-change");
  assert.equal(adv.intents[0].via, "autoplay");
  assert.equal(adv.intents[0].index, 1);
  // Hover pauses autoplay outright.
  t.setCarouselState({ groupId: "hero", hover: true,
    nowMs: 1000 });
  assert.deepEqual(t.tick(9000).intents, []);
  // Small swipe snaps back, big swipe advances.
  assert.equal(t.swipeCarousel({ groupId: "hero",
    dx: -10 }).snapped, true);
  assert.equal(t.swipeCarousel({ groupId: "hero",
    dx: -80, nowMs: 9000 }).index, 2);
  // Non-looping carousel clamps at the end.
  assert.equal(t.nextSlide({ groupId: "still" })
    .index, 1);
  assert.equal(t.nextSlide({ groupId: "still" })
    .index, 1);
  assert.equal(t.prevSlide({ groupId: "hero" })
    .index, 1);
  const fresh = TabsAccordionCarousel
    .createTabsAccordionCarousel();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(t.snapshot()))).ok, true);
  assert.equal(fresh.view().carousels[0].index, 1);
  assert.equal(fresh.view().carousels[0].nextAtMs,
    null);
  assert.equal(fresh.restore(null).ok, false);
});


// ------------- 0.99.41 slider/range/stepper ------
check("slider: snap, drag preview/cancel, keys", () => {
  const s = SliderRangeStepper
    .createSliderRangeStepper({ sliders: [
      { id: "vol", min: 0, max: 10, step: 0.5,
        value: 3.24, unit: "dB",
        marks: [{ value: 0 }, { value: 5 },
          { value: 10, label: "Max" }] }] });
  // 3.24 snaps to the 0.5 grid; unit formats.
  assert.equal(s.view().sliders[0].value, 3);
  assert.equal(s.view().sliders[0].valueText,
    "3.0 dB");
  const drag = s.dragSlider({ id: "vol",
    phase: "start", fraction: 0.9, nowMs: 0 });
  assert.deepEqual(drag.intents.map((i) => i.type),
    ["slider-drag", "slider-change"]);
  assert.equal(drag.intents[1].phase, "preview");
  assert.equal(IntentRegistry.validateIntent(
    drag.intents[1]).ok, true);
  // Cancel reverts to the committed value.
  assert.equal(s.dragSlider({ id: "vol",
    phase: "cancel", nowMs: 1 }).value, 3);
  s.dragSlider({ id: "vol", phase: "start",
    fraction: 0.4, nowMs: 2 });
  assert.equal(s.dragSlider({ id: "vol",
    phase: "end", fraction: 0.4, nowMs: 3 })
    .value, 4);
  assert.equal(s.view().sliders[0].committed, 4);
  assert.equal(s.keySlider({ id: "vol",
    key: "page-up", nowMs: 4 }).value, 9);
  assert.equal(s.keySlider({ id: "vol",
    key: "home", nowMs: 5 }).value, 0);
  assert.equal(s.defineSlider({ id: "bad",
    min: 5, max: 5 }).error, "bad-slider");
  assert.equal(s.setSlider({ id: "vol",
    value: "loud" }).error, "bad-value");
});

check("range: min gap clamp vs push, nearest thumb",
  () => {
  const s = SliderRangeStepper
    .createSliderRangeStepper({ ranges: [
      { id: "clamp", min: 0, max: 100, step: 5,
        low: 20, high: 80, minGapSteps: 2 },
      { id: "push", min: 0, max: 100, step: 5,
        low: 20, high: 80, minGapSteps: 2,
        mode: "push" }] });
  // Clamp: low stops one gap below high.
  const c = s.setRange({ id: "clamp", thumb: "low",
    value: 95, nowMs: 0 });
  assert.deepEqual([c.low, c.high], [70, 80]);
  assert.equal(c.intents[0].type, "range-change");
  // Push: low shoves high along, gap preserved.
  const p = s.setRange({ id: "push", thumb: "low",
    value: 75, nowMs: 1 });
  assert.deepEqual([p.low, p.high], [75, 85]);
  // Drag picks the nearest thumb.
  const d = s.dragRange({ id: "push",
    fraction: 0.99, nowMs: 2 });
  assert.equal(d.thumb, "high");
  assert.equal(d.high, 100);
  assert.equal(s.keyRange({ id: "push",
    key: "tab" }).activeThumb, "low");
});

check("stepper: wrap, typed input, hold repeat, snap",
  () => {
  const s = SliderRangeStepper
    .createSliderRangeStepper({ steppers: [
      { id: "qty", min: 0, max: 5, value: 5,
        wrap: true },
      { id: "temp", min: 16, max: 30, step: 0.5,
        value: 20, unit: "C" }] });
  assert.equal(s.stepStepper({ id: "qty",
    direction: 1, nowMs: 0 }).value, 0);
  assert.equal(s.inputStepper({ id: "temp",
    text: "21.3 C", nowMs: 1 }).value, 21.5);
  assert.equal(s.inputStepper({ id: "temp",
    text: "warm" }).error, "bad-input");
  // Hold: immediate step, repeat after 400ms/80ms.
  s.holdStepper({ id: "temp", direction: 1,
    nowMs: 1000 });
  assert.deepEqual(s.tick(1399).intents, []);
  const reps = s.tick(1559);
  assert.equal(reps.intents.length, 2);
  assert.equal(reps.intents[0].via, "repeat");
  s.releaseStepper({ id: "temp" });
  assert.deepEqual(s.tick(9000).intents, []);
  const fresh = SliderRangeStepper
    .createSliderRangeStepper();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(s.snapshot()))).ok, true);
  assert.equal(fresh.view().steppers[1].value, 23);
  assert.equal(fresh.view().steppers[1].holding,
    false);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.42 progress/spinner/skeleton --
check("progress: percent, ETA, complete/error once",
  () => {
  const p = ProgressSpinnerSkeleton
    .createProgressSpinnerSkeleton({ progress: [
      { id: "dl", max: 200, label: "Download" },
      { id: "scan", indeterminate: true }] });
  p.updateProgress({ id: "dl", value: 50,
    nowMs: 0 });
  const mid = p.updateProgress({ id: "dl",
    value: 100, nowMs: 1000 });
  assert.equal(mid.percent, 50);
  assert.equal(mid.etaMs, 1000);
  const done = p.updateProgress({ id: "dl",
    value: 200, nowMs: 2000 });
  assert.deepEqual(done.intents.map((i) => i.type),
    ["progress-change", "progress-complete"]);
  assert.equal(IntentRegistry.validateIntent(
    done.intents[1]).ok, true);
  // Complete announces once per run.
  assert.equal(p.updateProgress({ id: "dl",
    value: 200, nowMs: 3000 }).intents.length, 1);
  p.updateProgress({ id: "dl", reset: true,
    nowMs: 4000 });
  const err = p.updateProgress({ id: "dl",
    value: 10, state: "error", message: "Disk full",
    nowMs: 5000 });
  assert.equal(err.intents[1].type,
    "progress-error");
  assert.equal(p.view().progress[1].percent, null);
  assert.equal(p.defineProgress({ id: "bad",
    max: 0 }).error, "bad-progress");
});

check("spinner: show delay, angle, reduced motion",
  () => {
  const p = ProgressSpinnerSkeleton
    .createProgressSpinnerSkeleton({ spinners: [
      { id: "sp", showDelayMs: 150, periodMs: 900 },
      { id: "calm", showDelayMs: 0,
        reducedMotion: true }] });
  // Fast work never flashes: no intent either way.
  p.setSpinner({ id: "sp", active: true, nowMs: 0 });
  assert.deepEqual(p.tick(149).intents, []);
  assert.equal(p.setSpinner({ id: "sp",
    active: false, nowMs: 100 }).intents.length, 0);
  p.setSpinner({ id: "sp", active: true, nowMs: 200 });
  const shown = p.tick(350);
  assert.equal(shown.intents[0].type,
    "spinner-state");
  // Half a period past the delay: 180 degrees.
  assert.equal(p.view(800).spinners[0].angle, 180);
  p.setSpinner({ id: "calm", active: true,
    nowMs: 0 });
  assert.equal(p.view(450).spinners[1].visible,
    true);
  assert.equal(p.view(450).spinners[1].angle, 0);
});

check("skeleton: blocks, timeout once, snapshot", () => {
  const p = ProgressSpinnerSkeleton
    .createProgressSpinnerSkeleton({ skeletons: [
      { id: "feed", timeoutMs: 1000, blocks: [
        { id: "ava", kind: "avatar" },
        { id: "body", kind: "text", lines: 3,
          widthPct: 80 }] }] });
  assert.deepEqual(p.tick(0).intents, []);
  assert.deepEqual(p.tick(999).intents, []);
  const timed = p.tick(1000);
  assert.equal(timed.intents[0].type,
    "skeleton-state");
  assert.equal(timed.intents[0].state, "timeout");
  assert.deepEqual(p.tick(5000).intents, []);
  assert.equal(p.view(400).skeletons[0].shimmer,
    0.25);
  const ready = p.setSkeleton({ id: "feed",
    state: "ready", nowMs: 6000 });
  assert.equal(ready.intents[0].state, "ready");
  assert.equal(p.defineSkeleton({ id: "bad",
    blocks: [{ id: "x", kind: "video" }] }).error,
    "bad-skeleton");
  const fresh = ProgressSpinnerSkeleton
    .createProgressSpinnerSkeleton();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(p.snapshot()))).ok, true);
  assert.equal(fresh.view().skeletons[0].state,
    "ready");
  assert.equal(fresh.view().skeletons[0].timedOut,
    false);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.43 badge/avatar/presence ------
check("badge: 99+ cap, zero hides, clear", () => {
  const b = BadgeAvatarPresence
    .createBadgeAvatarPresence({ badges: [
      { id: "mail", count: 120, label: "Mail" },
      { id: "dot", kind: "dot", tone: "success" },
      { id: "new", kind: "text", text: "NEW" }] });
  assert.equal(b.view().badges[0].display, "99+");
  const dec = b.updateBadge({ id: "mail",
    action: "decrement", by: 30, nowMs: 0 });
  assert.equal(dec.display, "90");
  assert.equal(dec.intents[0].type, "badge-change");
  assert.equal(IntentRegistry.validateIntent(
    dec.intents[0]).ok, true);
  const cleared = b.clearBadge({ id: "mail",
    nowMs: 1 });
  assert.equal(cleared.intents[0].type,
    "badge-clear");
  assert.equal(cleared.visible, false);
  assert.equal(b.view().badges[1].visible, true);
  assert.equal(b.updateBadge({ id: "new",
    text: "" }).visible, false);
});

check("avatar: initials, palette, image allowlist",
  () => {
  const b = BadgeAvatarPresence
    .createBadgeAvatarPresence({ avatars: [
      { id: "erin", name: "Erin Example" },
      { id: "joel", name: "Joel" }] });
  const v = b.view().avatars;
  assert.equal(v[0].initials, "EE");
  assert.equal(v[1].initials, "J");
  assert.equal(v[0].fallback, "initials");
  // Same id, same colour, every run.
  const again = BadgeAvatarPresence
    .createBadgeAvatarPresence({ avatars: [
      { id: "erin", name: "Erin Example" }] });
  assert.equal(again.view().avatars[0].color,
    v[0].color);
  assert.equal(b.setAvatarImage({ id: "erin",
    image: "https://cdn.example/erin.png",
    nowMs: 0 }).fallback, "image");
  assert.equal(b.setAvatarImage({ id: "erin",
    image: "javascript:alert(1).png" }).error,
    "bad-image");
  assert.equal(b.setAvatarImage({ id: "erin",
    image: "https://x.example/a.png?token=1" })
    .error, "bad-image");
  assert.equal(b.defineAvatar({ id: "bad",
    name: "" }).error, "bad-avatar");
});

check("presence: expiry ladder, group overflow, snap",
  () => {
  const b = BadgeAvatarPresence
    .createBadgeAvatarPresence({
      awayAfterMs: 1000, offlineAfterMs: 5000,
      avatars: [
        { id: "erin", name: "Erin" },
        { id: "joel", name: "Joel" },
        { id: "sam", name: "Sam" }],
      groups: [{ id: "team", maxVisible: 2,
        memberIds: ["erin", "joel", "sam"] }],
      badges: [{ id: "mail", count: 3 }] });
  b.setPresence({ id: "joel", status: "online",
    nowMs: 0 });
  b.setPresence({ id: "sam", status: "busy",
    nowMs: 0 });
  // Presence order: online, busy, offline.
  assert.deepEqual(b.view().groups[0].shownIds,
    ["joel", "sam"]);
  assert.equal(b.view().groups[0].overflowText,
    "+1");
  const away = b.tick(1000);
  assert.deepEqual(away.intents.map((i) => i.status),
    ["away", "away"]);
  assert.equal(away.intents[0].via, "expiry");
  const off = b.tick(5000);
  assert.deepEqual(off.intents.map((i) => i.status),
    ["offline", "offline"]);
  // Presence never snapshots; badges do.
  const fresh = BadgeAvatarPresence
    .createBadgeAvatarPresence();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(b.snapshot()))).ok, true);
  assert.equal(fresh.view().avatars[1].presence,
    "offline");
  assert.equal(fresh.view().badges[0].count, 3);
  assert.equal(fresh.restore(null).ok, false);
});

// ------- 0.99.44 pagination/breadcrumb/stepper ----
check("pagination: window, resize anchor, keys", () => {
  const n = PaginationBreadcrumbStepperNav
    .createPaginationBreadcrumbStepperNav({
      paginations: [{ id: "list", totalItems: 1000,
        pageSize: 10, page: 50 }] });
  assert.deepEqual(
    n.view().paginations[0].window,
    [1, "ellipsis", 49, 50, 51, "ellipsis", 100]);
  const next = n.goPage({ id: "list",
    action: "next", nowMs: 0 });
  assert.equal(next.page, 51);
  assert.equal(next.intents[0].type,
    "pagination-change");
  assert.equal(IntentRegistry.validateIntent(
    next.intents[0]).ok, true);
  // Page-size change keeps item 501 in view.
  const resized = n.setPagination({ id: "list",
    pageSize: 25, nowMs: 1 });
  assert.equal(resized.page, 21);
  assert.equal(resized.intents[0].rangeStart, 501);
  assert.equal(n.keyPagination({ id: "list",
    key: "end", nowMs: 2 }).page, 40);
  assert.equal(n.goPage({ id: "list",
    action: "next", nowMs: 3 }).page, 40);
  assert.equal(n.definePagination({ id: "bad",
    totalItems: -1 }).error, "bad-pagination");
});

check("breadcrumb: truncation, navigate, append/pop",
  () => {
  const n = PaginationBreadcrumbStepperNav
    .createPaginationBreadcrumbStepperNav({
      breadcrumbs: [{ id: "trail", maxVisible: 4,
        crumbs: [
          { id: "home", label: "Home", href: "/" },
          { id: "docs", label: "Docs" },
          { id: "guide", label: "Guide" },
          { id: "setup", label: "Setup" },
          { id: "keys", label: "Keys" }] }] });
  const v = n.view().breadcrumbs[0];
  assert.deepEqual(v.shown.map((c) => c.id),
    ["home", "ellipsis", "setup", "keys"]);
  assert.deepEqual(v.hiddenIds, ["docs", "guide"]);
  // Current crumb never navigates.
  assert.deepEqual(n.navigateBreadcrumb({
    id: "trail", crumbId: "keys" }).intents, []);
  const nav = n.navigateBreadcrumb({ id: "trail",
    crumbId: "guide", nowMs: 0 });
  assert.equal(nav.intents[0].type,
    "breadcrumb-navigate");
  assert.equal(nav.crumbs, 3);
  const app = n.updateBreadcrumb({ id: "trail",
    action: "append", nowMs: 1,
    crumb: { id: "api", label: "API",
      href: "/docs/api" } });
  assert.equal(app.currentId, "api");
  assert.equal(app.intents[0].type,
    "breadcrumb-change");
  assert.equal(n.updateBreadcrumb({ id: "trail",
    action: "append",
    crumb: { id: "evil", label: "Evil",
      href: "https://evil.example/" } }).error,
    "bad-crumb");
  assert.equal(n.updateBreadcrumb({ id: "trail",
    action: "pop", nowMs: 2 }).currentId, "guide");
});

check("stepper-nav: linear gate, finish, snapshot",
  () => {
  const n = PaginationBreadcrumbStepperNav
    .createPaginationBreadcrumbStepperNav({
      stepperNavs: [{ id: "wiz", steps: [
        { id: "one", label: "One" },
        { id: "two", label: "Two", optional: true },
        { id: "three", label: "Three" }] }] });
  // Linear: next blocked until step one completes.
  const blocked = n.goStep({ id: "wiz",
    action: "next", nowMs: 0 });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.intents[0].type,
    "stepper-nav-blocked");
  assert.equal(n.goStep({ id: "wiz",
    stepId: "three", nowMs: 1 }).blocked, true);
  n.setStepStatus({ id: "wiz", stepId: "one",
    status: "complete", nowMs: 2 });
  assert.equal(n.goStep({ id: "wiz",
    action: "next", nowMs: 3 }).activeId, "two");
  // Optional step may be passed incomplete.
  assert.equal(n.goStep({ id: "wiz",
    action: "next", nowMs: 4 }).activeId, "three");
  n.setStepStatus({ id: "wiz", stepId: "three",
    status: "complete", nowMs: 5 });
  const fin = n.goStep({ id: "wiz",
    action: "next", nowMs: 6 });
  assert.equal(fin.finished, true);
  assert.equal(fin.intents[0].type,
    "stepper-nav-change");
  assert.equal(n.goStep({ id: "wiz",
    action: "next", nowMs: 7 }).reason,
    "already-finished");
  assert.equal(n.goStep({ id: "wiz",
    action: "back", nowMs: 8 }).activeId, "two");
  const fresh = PaginationBreadcrumbStepperNav
    .createPaginationBreadcrumbStepperNav();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(n.snapshot()))).ok, true);
  assert.equal(fresh.view().stepperNavs[0].activeId,
    "two");
  assert.equal(fresh.restore(null).ok, false);
});


// ------------- 0.99.45 toast/snackbar queue -------
check("toast: priority queue, coalesce, promotion",
  () => {
  const t = ToastSnackbarQueue
    .createToastSnackbarQueue({ maxVisible: 2 });
  t.push({ id: "a", message: "Saved",
    kind: "success", nowMs: 0 });
  t.push({ id: "b", message: "Disk error",
    kind: "error", priority: "critical",
    action: { id: "undo", label: "Undo" },
    nowMs: 0 });
  const queued = t.push({ id: "c",
    message: "Later", dedupeKey: "sync",
    nowMs: 0 });
  assert.equal(queued.state, "queued");
  assert.equal(queued.intents[0].type,
    "toast-queued");
  // Visible order is priority, then age.
  assert.deepEqual(t.view(0).visible.map(
    (x) => x.id), ["b", "a"]);
  const again = t.push({ message: "Syncing",
    dedupeKey: "sync", nowMs: 100 });
  assert.equal(again.coalesced, true);
  assert.equal(again.count, 2);
  // Success expires at 4000; queued c promotes.
  const ticked = t.tick(4000);
  assert.deepEqual(ticked.intents.map((i) => i.type),
    ["toast-expire", "toast-show"]);
  assert.equal(IntentRegistry.validateIntent(
    ticked.intents[1]).ok, true);
  assert.deepEqual(t.view(4000).visible.map(
    (x) => x.id), ["b", "c"]);
  assert.equal(t.push({ message: "" }).error,
    "bad-toast");
});

check("toast: pause freezes, action, overflow drop",
  () => {
  const t = ToastSnackbarQueue
    .createToastSnackbarQueue({ maxVisible: 1,
      maxQueue: 1 });
  t.push({ id: "a", message: "Working",
    durationMs: 5000, nowMs: 0,
    action: { id: "open", label: "Open" } });
  t.push({ id: "b", message: "Queued low",
    priority: "low", nowMs: 0 });
  // Overflow drops the low queued item by name.
  const over = t.push({ id: "c",
    message: "Urgent", priority: "high",
    nowMs: 0 });
  assert.equal(over.droppedId, "b");
  assert.equal(over.intents[0].type, "toast-dismiss");
  assert.equal(over.intents[0].reason, "overflow");
  // Hover pause at 2000 freezes 3000 remaining.
  const paused = t.setPaused({ id: "a",
    paused: true, via: "hover", nowMs: 2000 });
  assert.equal(paused.remainingMs, 3000);
  assert.deepEqual(t.tick(99999).intents, []);
  t.setPaused({ id: "a", paused: false,
    nowMs: 100000 });
  assert.deepEqual(t.tick(102999).intents, []);
  const acted = t.act({ id: "a", nowMs: 103000 });
  assert.equal(acted.intents[0].type, "toast-action");
  assert.equal(acted.intents[1].type, "toast-show");
  assert.equal(acted.intents[1].id, "c");
});

check("snackbar: one slot, persistent, snapshot",
  () => {
  const t = ToastSnackbarQueue
    .createToastSnackbarQueue({ mode: "snackbar",
      maxVisible: 5 });
  assert.equal(t.view().maxVisible, 1);
  t.push({ id: "a", message: "Deleted",
    durationMs: 0, dismissible: false, nowMs: 0 });
  t.push({ id: "b", message: "Next", nowMs: 0 });
  assert.deepEqual(t.tick(999999).intents, []);
  assert.equal(t.dismiss({ id: "a" }).blocked, true);
  const gone = t.dismiss({ id: "a", force: true,
    nowMs: 1000 });
  assert.equal(gone.intents[1].id, "b");
  const fresh = ToastSnackbarQueue
    .createToastSnackbarQueue();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(t.snapshot()))).ok, true);
  assert.equal(fresh.view().visible[0].id, "b");
  assert.equal(fresh.view().visible[0].paused, false);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.46 rating/review --------------
check("rating: half snap, hover, toggle clear, keys",
  () => {
  const r = RatingReview.createRatingReview({
    ratings: [{ id: "stars", max: 5, step: 0.5,
      value: 3.24 }] });
  assert.equal(r.view().ratings[0].value, 3);
  const hover = r.hoverRating({ id: "stars",
    value: 4.5, nowMs: 0 });
  assert.equal(hover.intents[0].type, "rating-hover");
  assert.equal(r.view().ratings[0].shown, 4.5);
  assert.equal(r.view().ratings[0].value, 3);
  assert.deepEqual(r.view().ratings[0].cells.map(
    (c) => c.fill),
    ["full", "full", "full", "full", "half"]);
  const set = r.setRating({ id: "stars",
    value: 4.5, nowMs: 1 });
  assert.equal(set.intents[0].type, "rating-change");
  assert.equal(IntentRegistry.validateIntent(
    set.intents[0]).ok, true);
  // Clicking the current value toggles to zero.
  assert.equal(r.setRating({ id: "stars",
    value: 4.5, toggle: true, nowMs: 2 }).value, 0);
  assert.equal(r.keyRating({ id: "stars",
    key: "right", nowMs: 3 }).value, 0.5);
  assert.equal(r.keyRating({ id: "stars",
    key: "end", nowMs: 4 }).value, 5);
  assert.equal(r.setRating({ id: "stars",
    value: "lots" }).error, "bad-value");
});

check("review: draft errors, summary, flag hides",
  () => {
  const r = RatingReview.createRatingReview();
  const draft = r.validateDraft({ author: "",
    rating: 0, body: "short" });
  assert.deepEqual(draft.errors,
    ["author-required", "rating-required",
     "body-too-short"]);
  const sub = r.submitDraft({ id: "r1",
    targetId: "app", author: "Erin", rating: 5,
    body: "Great stuff, very fast",
    verified: true, atMs: 10, nowMs: 10 });
  assert.equal(sub.intents[0].type, "review-submit");
  r.addReview({ id: "r2", targetId: "app",
    author: "Joel", rating: 3,
    body: "Okay but rough edges", atMs: 20 });
  r.addReview({ id: "r3", targetId: "app",
    author: "Spam", rating: 5,
    body: "Buy my nonsense now", atMs: 30 });
  let s = r.summary("app");
  assert.equal(s.count, 3);
  assert.equal(s.average, 4.3);
  assert.deepEqual(s.distribution, [0, 0, 1, 0, 2]);
  assert.equal(s.recommendPct, 67);
  const flagged = r.flagReview({ id: "r3",
    reason: "spam", nowMs: 40 });
  assert.equal(flagged.intents[0].type, "review-flag");
  s = r.summary("app");
  assert.equal(s.count, 2);
  assert.equal(s.average, 4);
  assert.equal(s.flaggedCount, 1);
});

check("review: helpful once, sort/filter, snapshot",
  () => {
  const r = RatingReview.createRatingReview({
    ratings: [{ id: "stars", value: 4 }] });
  r.addReview({ id: "r1", targetId: "app",
    author: "Erin", rating: 5,
    body: "Great stuff, very fast",
    verified: true, atMs: 10 });
  r.addReview({ id: "r2", targetId: "app",
    author: "Joel", rating: 4,
    body: "Good, minor rough edges", atMs: 20 });
  const vote = r.voteHelpful({ id: "r2",
    voterId: "sam", nowMs: 0 });
  assert.equal(vote.intents[0].type,
    "review-helpful");
  assert.equal(r.voteHelpful({ id: "r2",
    voterId: "sam" }).duplicate, true);
  assert.deepEqual(r.listReviews({ targetId: "app" })
    .reviews.map((x) => x.id), ["r2", "r1"]);
  assert.deepEqual(r.listReviews({
    targetId: "app", sort: "highest",
    verifiedOnly: true }).reviews.map((x) => x.id),
    ["r1"]);
  r.hoverRating({ id: "stars", value: 1 });
  const fresh = RatingReview.createRatingReview();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(r.snapshot()))).ok, true);
  assert.equal(fresh.view().ratings[0].value, 4);
  assert.equal(fresh.view().ratings[0].hover, null);
  assert.equal(fresh.listReviews({ targetId: "app" })
    .reviews[0].helpful, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.47 tag/chip/token input -------
check("tag: paste split, slug normalise, dupes",
  () => {
  const g = TagChipTokenInput
    .createTagChipTokenInput({ fields: [
      { id: "tags", validator: "slug",
        suggestions: ["rust", "rustos", "tok"],
        maxVisible: 2 }] });
  const pasted = g.addTags({ id: "tags",
    text: "#Rust, tok; Rust, ,bad tag!",
    nowMs: 0 });
  assert.deepEqual(pasted.added,
    ["rust", "tok", "bad-tag"]);
  assert.deepEqual(pasted.rejected,
    [{ value: "rust", error: "duplicate" }]);
  assert.equal(pasted.intents[0].type, "tag-add");
  assert.equal(IntentRegistry.validateIntent(
    pasted.intents[0]).ok, true);
  const v = g.view().fields[0];
  assert.equal(v.overflowText, "+1");
  assert.equal(v.chips.length, 2);
  // Suggestions exclude tags already present.
  assert.deepEqual(g.setInput({ id: "tags",
    text: "ru" }).suggestions, ["rustos"]);
  assert.equal(g.acceptSuggestion({ id: "tags",
    nowMs: 1 }).value, "rustos");
  assert.equal(g.addTag({ id: "tags",
    value: "rust" }).error, "duplicate");
});

check("tag: email validator, edit/move/clear", () => {
  const g = TagChipTokenInput
    .createTagChipTokenInput({ fields: [
      { id: "to", validator: "email", maxTags: 3 }] });
  assert.equal(g.addTag({ id: "to",
    value: "not-an-email" }).error, "bad-email");
  g.addTag({ id: "to", value: "Erin@Example.COM",
    nowMs: 0 });
  g.addTag({ id: "to", value: "joel@example.com",
    nowMs: 1 });
  assert.deepEqual(g.view().fields[0].tags,
    ["erin@example.com", "joel@example.com"]);
  const edited = g.editTag({ id: "to", index: 1,
    value: "sam@example.com", nowMs: 2 });
  assert.equal(edited.intents[0].type, "tag-edit");
  assert.equal(edited.from, "joel@example.com");
  const moved = g.moveTag({ id: "to",
    fromIndex: 1, toIndex: 0, nowMs: 3 });
  assert.equal(moved.intents[0].type, "tag-move");
  assert.deepEqual(moved.tags,
    ["sam@example.com", "erin@example.com"]);
  const cleared = g.clearTags({ id: "to",
    nowMs: 4 });
  assert.equal(cleared.intents[0].type, "tag-clear");
  assert.equal(cleared.cleared, 2);
});

check("chip: two-step backspace, keys, snapshot",
  () => {
  const g = TagChipTokenInput
    .createTagChipTokenInput({ fields: [
      { id: "tags", tags: ["a", "b", "c"] }] });
  // First backspace focuses, second deletes.
  assert.equal(g.keyInput({ id: "tags",
    key: "backspace" }).focusIndex, 2);
  const del = g.keyInput({ id: "tags",
    key: "backspace", nowMs: 0 });
  assert.equal(del.intents[0].type, "tag-remove");
  assert.deepEqual(del.tags, ["a", "b"]);
  g.setInput({ id: "tags", text: "new" });
  const committed = g.keyInput({ id: "tags",
    key: "enter", nowMs: 1 });
  assert.equal(committed.value, "new");
  assert.equal(g.keyInput({ id: "tags",
    key: "left" }).focusIndex, 2);
  const fresh = TagChipTokenInput
    .createTagChipTokenInput();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot()))).ok, true);
  assert.deepEqual(fresh.view().fields[0].tags,
    ["a", "b", "new"]);
  assert.equal(fresh.view().fields[0].input, "");
  assert.equal(fresh.view().fields[0].focusIndex, -1);
  assert.equal(fresh.restore(null).ok, false);
});

// ------------- 0.99.48 search/filter/sort bar -----
check("search: debounce, history, suggestions",
  () => {
  const s = SearchFilterSortBar
    .createSearchFilterSortBar({ bars: [
      { id: "main", debounceMs: 200,
        terms: ["rustos", "rust", "tok"],
        sortOptions: [{ id: "name" }] }] });
  const pending = s.setQuery({ id: "main",
    query: "rust", nowMs: 0 });
  assert.equal(pending.pendingQuery, "rust");
  assert.deepEqual(s.tick(199).intents, []);
  const fired = s.tick(200);
  assert.equal(fired.intents[0].type, "search-query");
  assert.equal(fired.intents[0].via, "debounce");
  assert.equal(IntentRegistry.validateIntent(
    fired.intents[0]).ok, true);
  // History is MRU and deduped; suggestions rank
  // history first, prefix before substring.
  s.setQuery({ id: "main", query: "tok",
    commit: true, nowMs: 300 });
  s.setQuery({ id: "main", query: "rust",
    commit: true, nowMs: 400 });
  assert.deepEqual(s.view().bars[0].history,
    ["rust", "tok"]);
  assert.deepEqual(s.suggest({ id: "main",
    query: "ru" }).suggestions, ["rust", "rustos"]);
  assert.equal(s.keyBar({ id: "main",
    key: "escape", nowMs: 500 }).query, "");
});

check("search: typed filters, sort toggle, views",
  () => {
  const s = SearchFilterSortBar
    .createSearchFilterSortBar({ bars: [
      { id: "main", debounceMs: 0,
        fields: [
          { id: "kind", kind: "select",
            options: ["app", "doc"] },
          { id: "size", kind: "number",
            min: 0, max: 100 },
          { id: "pinned", kind: "bool" }],
        sortOptions: [{ id: "name" },
          { id: "size" }] }] });
  assert.equal(s.setFilter({ id: "main",
    fieldId: "kind", value: "game" }).error,
    "bad-filter");
  assert.equal(s.setFilter({ id: "main",
    fieldId: "size", value: 101 }).error,
    "bad-filter");
  const f = s.setFilter({ id: "main",
    fieldId: "kind", value: "app", nowMs: 0 });
  assert.equal(f.intents[0].type, "search-filter");
  s.setFilter({ id: "main", fieldId: "pinned",
    value: true, nowMs: 1 });
  assert.equal(s.view().bars[0].filterCount, 2);
  const sort = s.setSort({ id: "main",
    sortId: "name", toggle: true, nowMs: 2 });
  assert.equal(sort.direction, "desc");
  assert.equal(sort.intents[0].type, "search-sort");
  s.setQuery({ id: "main", query: "rust",
    nowMs: 3 });
  const saved = s.saveView({ id: "main",
    name: "Apps", nowMs: 4 });
  assert.equal(saved.intents[0].type, "search-view");
  s.clearBar({ id: "main", nowMs: 5 });
  assert.equal(s.view().bars[0].isDefault, true);
  const loaded = s.loadView({ id: "main",
    name: "Apps", nowMs: 6 });
  assert.equal(loaded.query, "rust");
  assert.equal(loaded.filters.length, 2);
  assert.equal(loaded.direction, "desc");
});

check("search: apply rows, nulls last, snapshot",
  () => {
  const s = SearchFilterSortBar
    .createSearchFilterSortBar({ bars: [
      { id: "main", debounceMs: 0,
        fields: [{ id: "kind", kind: "select",
          options: ["app", "doc"] }],
        sortOptions: [{ id: "size" },
          { id: "name" }],
        defaultSort: "size" }] });
  s.setQuery({ id: "main", query: "rust",
    nowMs: 0 });
  s.setFilter({ id: "main", fieldId: "kind",
    value: "app", nowMs: 1 });
  const rows = [
    { id: "1", name: "rustos shell", kind: "app",
      size: 3 },
    { id: "2", name: "rust doc", kind: "doc",
      size: 1 },
    { id: "3", name: "rust app", kind: "app",
      size: null },
    { id: "4", name: "tok app", kind: "app",
      size: 1 }];
  assert.deepEqual(s.apply({ id: "main", rows })
    .ids, ["1", "3"]);
  s.setSort({ id: "main", sortId: "size",
    direction: "desc", nowMs: 2 });
  // Nulls stay last even descending.
  assert.deepEqual(s.apply({ id: "main", rows })
    .ids, ["1", "3"]);
  s.saveView({ id: "main", name: "Apps",
    nowMs: 3 });
  const fresh = SearchFilterSortBar
    .createSearchFilterSortBar();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(s.snapshot()))).ok, true);
  assert.equal(fresh.view().bars[0].query, "rust");
  assert.equal(fresh.view().bars[0].filterCount, 1);
  assert.deepEqual(fresh.view().bars[0].savedViews,
    ["Apps"]);
  assert.equal(fresh.view().bars[0].pendingQuery,
    null);
  assert.equal(fresh.restore(null).ok, false);
});


// ------------- 0.99.49 kanban board --------------
check("kanban: wip limit blocks add and move", () => {
  const k = KanbanBoard.createKanbanBoard({
    boards: [{ id: "main", columns: [
      { id: "todo", wipLimit: 1 },
      { id: "doing", wipLimit: 1 },
      { id: "done" }],
      cards: [
        { id: "a", columnId: "todo", title: "Alpha",
          priority: "high", labels: ["Rust UI"],
          assignees: ["erin"], dueMs: 100 },
        { id: "b", columnId: "doing",
          title: "Beta" }] }] });
  const blockedAdd = k.addCard({ boardId: "main",
    id: "c", columnId: "todo", title: "Gamma",
    nowMs: 0 });
  assert.equal(blockedAdd.blocked, true);
  assert.equal(blockedAdd.error, "wip-limit");
  assert.equal(blockedAdd.intents[0].type,
    "kanban-card-add");
  assert.equal(IntentRegistry.validateIntent(
    blockedAdd.intents[0]).ok, true);
  const blockedMove = k.moveCard({ boardId: "main",
    cardId: "a", toColumnId: "doing", nowMs: 1 });
  assert.equal(blockedMove.blocked, true);
  assert.equal(blockedMove.intents[0].type,
    "kanban-card-move");
  // Card stayed put; labels normalised, overdue set.
  const todo = k.view(200).boards[0].columns[0];
  assert.deepEqual(todo.cards.map((c) => c.id), ["a"]);
  assert.deepEqual(todo.cards[0].labels, ["rust-ui"]);
  assert.equal(todo.cards[0].overdue, true);
  assert.equal(todo.full, true);
  assert.equal(k.addCard({ boardId: "main",
    id: "bad", columnId: "todo", title: "" }).error,
    "bad-card");
});

check("kanban: drag preview, drop, keyboard moves",
  () => {
  const k = KanbanBoard.createKanbanBoard({
    boards: [{ id: "main", columns: [
      { id: "todo" }, { id: "doing" }],
      cards: [
        { id: "a", columnId: "todo", title: "A" },
        { id: "b", columnId: "todo", title: "B" },
        { id: "c", columnId: "todo", title: "C" }] }] });
  k.beginDrag({ boardId: "main", cardId: "a" });
  const preview = k.updateDrag({ boardId: "main",
    toColumnId: "doing", toIndex: 0 });
  assert.equal(preview.wouldBlock, false);
  // Preview alone moves nothing.
  assert.equal(k.view().boards[0].columns[0].count, 3);
  const dropped = k.dropCard({ boardId: "main",
    nowMs: 0 });
  assert.equal(dropped.toColumnId, "doing");
  assert.equal(dropped.intents[0].via, "drag");
  assert.equal(k.keyCard({ boardId: "main",
    cardId: "c", key: "up", nowMs: 1 }).index, 0);
  assert.deepEqual(
    k.view().boards[0].columns[0].cards
      .map((c) => c.id), ["c", "b"]);
  assert.equal(k.keyCard({ boardId: "main",
    cardId: "c", key: "up" }).moved, false);
  assert.equal(k.keyCard({ boardId: "main",
    cardId: "b", key: "right", nowMs: 2 })
    .toColumnId, "doing");
});

check("kanban: filter, archive, column, snapshot",
  () => {
  const k = KanbanBoard.createKanbanBoard({
    boards: [{ id: "main", columns: [
      { id: "todo" }, { id: "done" }],
      cards: [
        { id: "a", columnId: "todo",
          title: "Fix shell", labels: ["bug"],
          assignees: ["erin"] },
        { id: "b", columnId: "todo",
          title: "Write docs", labels: ["docs"] }] }] });
  k.setFilter({ boardId: "main", label: "bug" });
  let col = k.view().boards[0].columns[0];
  assert.equal(col.count, 2);
  assert.equal(col.shownCount, 1);
  const upd = k.updateCard({ boardId: "main",
    cardId: "b", priority: "urgent", points: 5,
    nowMs: 0 });
  assert.equal(upd.intents[0].type,
    "kanban-card-update");
  const colRes = k.updateColumn({ boardId: "main",
    columnId: "done", action: "collapse",
    nowMs: 1 });
  assert.equal(colRes.intents[0].type,
    "kanban-column");
  const arch = k.removeCard({ boardId: "main",
    cardId: "a", action: "archive", nowMs: 2 });
  assert.equal(arch.intents[0].type,
    "kanban-card-remove");
  assert.equal(k.view().boards[0].archivedCount, 1);
  const fresh = KanbanBoard.createKanbanBoard();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(k.snapshot()))).ok, true);
  // Filter and drag never snapshot.
  assert.equal(fresh.view().boards[0].filter, null);
  assert.equal(fresh.view().boards[0].drag, null);
  assert.equal(fresh.view().boards[0].archivedCount, 1);
  assert.equal(fresh.view().boards[0].columns[1]
    .collapsed, true);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.50 timeline/activity feed ---------
check("timeline: order, day groups, relative, dupes",
  () => {
  const t = TimelineActivityFeed
    .createTimelineActivityFeed({
      feeds: [{ id: "main" }] });
  const day = 86400000;
  t.addEntry({ feedId: "main", id: "old",
    kind: "comment", actorId: "erin",
    title: "First", atMs: day, nowMs: day });
  const added = t.addEntry({ feedId: "main",
    id: "new", kind: "commit", actorId: "joel",
    title: "Shipped", atMs: day + 3600000,
    nowMs: day + 3600000 });
  assert.equal(added.intents[0].type,
    "timeline-entry");
  assert.equal(IntentRegistry.validateIntent(
    added.intents[0]).ok, true);
  // Out-of-order arrival still sorts by time.
  t.addEntry({ feedId: "main", id: "mid",
    kind: "status", actorId: "erin",
    title: "Middle", atMs: day + 60000 });
  assert.equal(t.addEntry({ feedId: "main",
    id: "mid", kind: "status", actorId: "erin",
    title: "Again", atMs: day }).duplicate, true);
  const listed = t.listEntries({ feedId: "main",
    nowMs: day + 3660000 });
  assert.deepEqual(listed.entries.map((e) => e.id),
    ["new", "mid", "old"]);
  assert.deepEqual(listed.groups,
    [{ day: "1970-01-02",
       entryIds: ["new", "mid", "old"] }]);
  assert.equal(listed.entries[0].relative, "1m ago");
  assert.equal(listed.unread, 3);
  assert.equal(t.addEntry({ feedId: "main",
    id: "bad", kind: "nope", actorId: "erin",
    title: "X", atMs: 0 }).error, "bad-entry");
});

check("timeline: read, pin, react once, paging", () => {
  const t = TimelineActivityFeed
    .createTimelineActivityFeed({
      feeds: [{ id: "main" }] });
  for (let i = 1; i <= 5; i++)
    t.addEntry({ feedId: "main", id: "e" + i,
      kind: "comment", actorId: "erin",
      title: "Entry " + i, atMs: i * 1000 });
  const page1 = t.listEntries({ feedId: "main",
    limit: 2, nowMs: 10000 });
  assert.deepEqual(page1.entries.map((e) => e.id),
    ["e5", "e4"]);
  assert.equal(page1.nextCursor, "e4");
  const page2 = t.listEntries({ feedId: "main",
    limit: 2, beforeId: page1.nextCursor,
    nowMs: 10000 });
  assert.deepEqual(page2.entries.map((e) => e.id),
    ["e3", "e2"]);
  const read = t.markRead({ feedId: "main",
    entryId: "e5", nowMs: 0 });
  assert.equal(read.intents[0].type, "timeline-read");
  assert.equal(read.unread, 4);
  const pin = t.pinEntry({ feedId: "main",
    entryId: "e1", nowMs: 1 });
  assert.equal(pin.intents[0].type, "timeline-pin");
  const react = t.reactEntry({ feedId: "main",
    entryId: "e1", actorId: "joel", kind: "heart",
    nowMs: 2 });
  assert.equal(react.intents[0].type,
    "timeline-react");
  assert.equal(react.count, 1);
  // Second tap by same actor toggles off.
  assert.equal(t.reactEntry({ feedId: "main",
    entryId: "e1", actorId: "joel", kind: "heart" })
    .count, 0);
  assert.equal(t.markRead({ feedId: "main",
    all: true, nowMs: 3 }).unread, 0);
});

check("timeline: filter, edit/remove, snapshot", () => {
  const t = TimelineActivityFeed
    .createTimelineActivityFeed({
      feeds: [{ id: "main" }] });
  t.addEntry({ feedId: "main", id: "a",
    kind: "comment", actorId: "erin",
    title: "Shell looks great", atMs: 1000 });
  t.addEntry({ feedId: "main", id: "b",
    kind: "commit", actorId: "joel",
    title: "Shell fix", atMs: 2000 });
  const filtered = t.setFilter({ feedId: "main",
    kind: "commit", nowMs: 0 });
  assert.equal(filtered.intents[0].type,
    "timeline-filter");
  assert.equal(filtered.total, 1);
  assert.deepEqual(t.view(3000).feeds[0].entries
    .map((e) => e.id), ["b"]);
  const edited = t.updateEntry({ feedId: "main",
    entryId: "a", title: "Shell looks bitchen",
    nowMs: 1 });
  assert.equal(edited.intents[0].action, "edit");
  t.pinEntry({ feedId: "main", entryId: "a" });
  const fresh = TimelineActivityFeed
    .createTimelineActivityFeed();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(t.snapshot()))).ok, true);
  // Filter never snapshots; pin and edit do.
  assert.equal(fresh.view(3000).feeds[0].filter, null);
  assert.deepEqual(fresh.view(3000).feeds[0]
    .pinnedIds, ["a"]);
  assert.equal(fresh.listEntries({ feedId: "main",
    query: "bitchen" }).total, 1);
  assert.equal(t.removeEntry({ feedId: "main",
    entryId: "b", nowMs: 2 }).intents[0].action,
    "remove");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.51 map pins/clustering ------------
check("map: clustering, expansion, selection", () => {
  const m = MapPinsClustering
    .createMapPinsClustering({ maps: [{
      id: "main", center: { lat: 40, lng: -105 },
      zoom: 10, pins: [
        { id: "a", lat: 40, lng: -105,
          label: "Alpha", category: "cafe" },
        { id: "b", lat: 40.01, lng: -105.01,
          label: "Beta", category: "cafe" },
        { id: "far", lat: 41, lng: -104,
          label: "Far" }] }] });
  const v = m.view().maps[0];
  assert.equal(v.visibleCount, 2);
  assert.equal(v.clusterCount, 1);
  assert.equal(v.clusters[0].count, 2);
  assert.deepEqual(v.clusters[0].pinIds, ["a", "b"]);
  const expanded = m.selectCluster({ mapId: "main",
    clusterId: v.clusters[0].id, nowMs: 0 });
  assert.equal(expanded.intents[0].type,
    "map-cluster");
  assert.equal(IntentRegistry.validateIntent(
    expanded.intents[0]).ok, true);
  assert.equal(expanded.zoom, 12);
  const sel = m.selectPin({ mapId: "main",
    pinId: "a", nowMs: 1 });
  assert.equal(sel.intents[0].type, "map-pin-select");
  assert.equal(m.view().maps[0].selectedId, "a");
  assert.equal(m.addPin({ mapId: "main", id: "bad",
    lat: 91, lng: 0, label: "Nope" }).error,
    "bad-pin");
});

check("map: viewport wrap, fit, filter, nearest",
  () => {
  const m = MapPinsClustering
    .createMapPinsClustering({ maps: [{
      id: "main", center: { lat: 0, lng: 179 },
      zoom: 3, pins: [
        { id: "east", lat: 0, lng: 179.5,
          label: "East cafe", category: "cafe" },
        { id: "west", lat: 0, lng: -179.5,
          label: "West park", category: "park" }] }] });
  // Bounds wrap the antimeridian; both pins visible.
  assert.equal(m.view().maps[0].bounds.wraps, true);
  assert.equal(m.view().maps[0].visibleCount, 2);
  const moved = m.setViewport({ mapId: "main",
    center: { lat: 95, lng: 190 }, zoom: 99,
    nowMs: 0 });
  assert.equal(moved.intents[0].type, "map-viewport");
  assert.equal(moved.center.lat, 85.0511);
  assert.equal(moved.center.lng, -170);
  assert.equal(moved.zoom, 20);
  // Past cluster zoom every pin stands alone.
  m.setViewport({ mapId: "main",
    center: { lat: 0, lng: 179.5 }, zoom: 16 });
  assert.equal(m.view().maps[0].clusterCount, 0);
  const near = m.nearest({ mapId: "main", lat: 0,
    lng: 179.4 });
  assert.equal(near.pin.id, "east");
  assert.ok(near.distanceKm < 20);
  m.setFilter({ mapId: "main", category: "park" });
  assert.equal(m.nearest({ mapId: "main", lat: 0,
    lng: 179.4 }).pin.id, "west");
  const fit = m.fitBounds({ mapId: "main",
    nowMs: 1 });
  assert.equal(fit.intents[0].via, "fit");
});

check("map: add/update/remove, hover, snapshot", () => {
  const m = MapPinsClustering
    .createMapPinsClustering({ maps: [{
      id: "main", center: { lat: 40, lng: -105 },
      zoom: 10 }] });
  const added = m.addPin({ mapId: "main", id: "a",
    lat: 40, lng: -105, label: "Alpha", nowMs: 0 });
  assert.equal(added.intents[0].type, "map-pin-add");
  assert.equal(added.intents[0].action, "add");
  assert.equal(m.updatePin({ mapId: "main", id: "a",
    label: "Alpha 2", nowMs: 1 })
    .intents[0].action, "update");
  m.selectPin({ mapId: "main", pinId: "a" });
  m.hoverPin({ mapId: "main", pinId: "a" });
  m.setFilter({ mapId: "main", query: "alpha" });
  const fresh = MapPinsClustering
    .createMapPinsClustering();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot()))).ok, true);
  assert.equal(fresh.view().maps[0].selectedId, "a");
  // Hover and filter never snapshot.
  assert.equal(fresh.view().maps[0].hoverId, null);
  assert.equal(fresh.view().maps[0].filter, null);
  const removed = m.removePin({ mapId: "main",
    pinId: "a", nowMs: 2 });
  assert.equal(removed.intents[0].type,
    "map-pin-remove");
  assert.equal(m.view().maps[0].selectedId, null);
  assert.equal(fresh.restore(null).ok, false);
});

// -------- 0.99.52 calendar scheduler drag ----------
const SCHED_DAY = Date.UTC(2026, 11, 23);
check("schedule: snap, repeat expansion, range", () => {
  const c = CalendarSchedulerDrag
    .createCalendarSchedulerDrag({ schedulers: [{
      id: "main", slotMinutes: 30, viewMode: "week",
      rangeStartMs: SCHED_DAY,
      resources: [{ id: "erin" }, { id: "joel" }],
      events: [{ id: "standup", title: "Standup",
        resourceId: "erin",
        startMs: SCHED_DAY + 9 * 3600000 + 7 * 60000,
        endMs: SCHED_DAY + 9 * 3600000 + 40 * 60000,
        repeat: { freq: "daily", count: 3 } }] }] });
  const v = c.view().schedulers[0];
  assert.equal(v.slotsPerDay, 48);
  assert.equal(v.events.length, 3);
  // Snapped out to the half-hour grid.
  assert.equal(v.events[0].startMs,
    SCHED_DAY + 9 * 3600000);
  assert.equal(v.events[0].endMs,
    SCHED_DAY + 10 * 3600000);
  assert.equal(v.events[2].startMs,
    SCHED_DAY + 2 * 86400000 + 9 * 3600000);
  const ranged = c.setRange({ schedulerId: "main",
    viewMode: "day", shiftDays: 1 });
  assert.equal(ranged.rangeStartMs,
    SCHED_DAY + 86400000);
  assert.equal(c.view().schedulers[0].events.length,
    1);
  assert.equal(c.addEvent({ schedulerId: "main",
    id: "bad", title: "", startMs: SCHED_DAY,
    endMs: SCHED_DAY + 3600000 }).error, "bad-event");
});

check("schedule: conflict blocks, lanes separate",
  () => {
  const c = CalendarSchedulerDrag
    .createCalendarSchedulerDrag({ schedulers: [{
      id: "main", slotMinutes: 15,
      rangeStartMs: SCHED_DAY,
      resources: [{ id: "erin" }, { id: "joel" }],
      events: [{ id: "a", title: "Focus",
        resourceId: "erin",
        startMs: SCHED_DAY + 9 * 3600000,
        endMs: SCHED_DAY + 10 * 3600000 }] }] });
  const clash = c.addEvent({ schedulerId: "main",
    id: "b", title: "Clash", resourceId: "erin",
    startMs: SCHED_DAY + 9 * 3600000 + 1800000,
    endMs: SCHED_DAY + 11 * 3600000, nowMs: 0 });
  assert.equal(clash.blocked, true);
  assert.deepEqual(clash.conflicts, ["a"]);
  assert.equal(clash.intents[0].type,
    "schedule-conflict");
  assert.equal(IntentRegistry.validateIntent(
    clash.intents[0]).ok, true);
  // Same time on another lane is fine; back-to-back
  // on the same lane is fine too.
  assert.equal(c.addEvent({ schedulerId: "main",
    id: "b", title: "Joel focus", resourceId: "joel",
    startMs: SCHED_DAY + 9 * 3600000,
    endMs: SCHED_DAY + 10 * 3600000 }).ok, true);
  const next = c.addEvent({ schedulerId: "main",
    id: "c", title: "Next", resourceId: "erin",
    startMs: SCHED_DAY + 10 * 3600000,
    endMs: SCHED_DAY + 11 * 3600000, nowMs: 1 });
  assert.equal(next.intents[0].type,
    "schedule-event-add");
  assert.deepEqual(next.conflicts, []);
});

check("schedule: drag move/resize, snapshot", () => {
  const c = CalendarSchedulerDrag
    .createCalendarSchedulerDrag({ schedulers: [{
      id: "main", slotMinutes: 30,
      rangeStartMs: SCHED_DAY,
      resources: [{ id: "erin" }, { id: "joel" }],
      events: [
        { id: "a", title: "Focus", resourceId: "erin",
          startMs: SCHED_DAY + 9 * 3600000,
          endMs: SCHED_DAY + 10 * 3600000 },
        { id: "b", title: "Busy", resourceId: "erin",
          startMs: SCHED_DAY + 11 * 3600000,
          endMs: SCHED_DAY + 12 * 3600000 }] }] });
  c.beginDrag({ schedulerId: "main", eventId: "a" });
  const preview = c.updateDrag({
    schedulerId: "main",
    startMs: SCHED_DAY + 11 * 3600000 + 10 * 60000 });
  // Preview snaps and names the clash, moves nothing.
  assert.equal(preview.drag.startMs,
    SCHED_DAY + 11 * 3600000);
  assert.equal(preview.wouldBlock, true);
  assert.deepEqual(preview.drag.conflicts, ["b"]);
  assert.equal(c.view().schedulers[0].events[0]
    .startMs, SCHED_DAY + 9 * 3600000);
  const dropped = c.dropEvent({ schedulerId: "main",
    nowMs: 0 });
  assert.equal(dropped.blocked, true);
  assert.equal(dropped.intents[0].type,
    "schedule-conflict");
  // Drag to a free lane/time commits as a move.
  c.beginDrag({ schedulerId: "main", eventId: "a" });
  c.updateDrag({ schedulerId: "main",
    startMs: SCHED_DAY + 13 * 3600000,
    resourceId: "joel" });
  const moved = c.dropEvent({ schedulerId: "main",
    nowMs: 1 });
  assert.equal(moved.intents[0].type,
    "schedule-event-move");
  assert.equal(moved.intents[0].via, "drag");
  assert.equal(moved.resourceId, "joel");
  const resized = c.resizeEvent({
    schedulerId: "main", eventId: "a", edge: "end",
    atMs: SCHED_DAY + 14 * 3600000 + 10 * 60000,
    nowMs: 2 });
  assert.equal(resized.intents[0].type,
    "schedule-event-resize");
  assert.equal(resized.endMs,
    SCHED_DAY + 14 * 3600000 + 1800000);
  c.beginDrag({ schedulerId: "main", eventId: "b" });
  const fresh = CalendarSchedulerDrag
    .createCalendarSchedulerDrag();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(c.snapshot()))).ok, true);
  // Drag never snapshots.
  assert.equal(fresh.view().schedulers[0].drag, null);
  assert.equal(fresh.view().schedulers[0]
    .totalEvents, 2);
  assert.equal(c.removeEvent({ schedulerId: "main",
    eventId: "b", nowMs: 3 }).intents[0].type,
    "schedule-event-remove");
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.53 gantt project timeline ----------
check("gantt: cascade, critical path, slack", () => {
  const g = GanttProjectTimeline
    .createGanttProjectTimeline({ projects: [{
      id: "main", todayDay: 103, tasks: [
        { id: "design", title: "Design",
          startDay: 100, durationDays: 5 },
        { id: "build", title: "Build",
          startDay: 100, durationDays: 5 },
        { id: "ship", title: "Ship",
          kind: "milestone", startDay: 110 },
        { id: "docs", title: "Docs",
          startDay: 100, durationDays: 2 }],
      deps: [
        { fromId: "design", toId: "build",
          lagDays: 1 },
        { fromId: "build", toId: "ship" }] }] });
  const v = g.view().projects[0];
  const byId = Object.fromEntries(
    v.tasks.map((t) => [t.id, t]));
  // Lag pushes build to 106, ship follows to 111.
  assert.equal(byId.build.startDay, 106);
  assert.equal(byId.ship.startDay, 111);
  assert.deepEqual(v.criticalPath,
    ["design", "build", "ship"]);
  assert.equal(byId.docs.slackDays, 9);
  assert.equal(byId.docs.critical, false);
  assert.equal(byId.design.atRisk, true);
  assert.equal(v.spanDays, 11);
  const prog = g.setProgress({ projectId: "main",
    taskId: "design", progress: 100, nowMs: 0 });
  assert.equal(prog.intents[0].type,
    "gantt-progress");
  assert.equal(IntentRegistry.validateIntent(
    prog.intents[0]).ok, true);
});

check("gantt: move cascades, baseline variance",
  () => {
  const g = GanttProjectTimeline
    .createGanttProjectTimeline({ projects: [{
      id: "main", tasks: [
        { id: "a", title: "A", startDay: 0,
          durationDays: 3 },
        { id: "b", title: "B", startDay: 3,
          durationDays: 2 }],
      deps: [{ fromId: "a", toId: "b" }] }] });
  g.setBaseline({ projectId: "main" });
  const moved = g.moveTask({ projectId: "main",
    taskId: "a", startDay: 2, nowMs: 0 });
  assert.deepEqual(moved.shifted, ["b"]);
  assert.equal(moved.intents[0].type,
    "gantt-task-move");
  const v = g.view().projects[0];
  assert.equal(v.tasks.find((t) => t.id === "b")
    .startVarianceDays, 2);
  // Cycle refused by name; chart unchanged.
  const cycle = g.addDependency({ projectId: "main",
    fromId: "b", toId: "a", nowMs: 1 });
  assert.equal(cycle.error, "dependency-cycle");
  assert.equal(cycle.intents[0].type,
    "gantt-invalid");
  // SS dependency: same start plus lag.
  g.addTask({ projectId: "main", id: "c",
    title: "C", startDay: 0, durationDays: 1 });
  const dep = g.addDependency({ projectId: "main",
    fromId: "a", toId: "c", kind: "ss", lagDays: 1,
    nowMs: 2 });
  assert.equal(dep.intents[0].type,
    "gantt-dependency");
  assert.equal(g.view().projects[0].tasks
    .find((t) => t.id === "c").startDay, 3);
});

check("gantt: no-auto violations, drag, snapshot",
  () => {
  const g = GanttProjectTimeline
    .createGanttProjectTimeline({ projects: [{
      id: "main", autoSchedule: false, tasks: [
        { id: "a", title: "A", startDay: 0,
          durationDays: 5 },
        { id: "b", title: "B", startDay: 2,
          durationDays: 2 }],
      deps: [{ fromId: "a", toId: "b" }] }] });
  assert.deepEqual(g.view().projects[0].violations,
    [{ fromId: "a", toId: "b", kind: "fs",
      lagDays: 0, shortByDays: 3 }]);
  g.beginDrag({ projectId: "main", taskId: "b" });
  g.updateDrag({ projectId: "main", startDay: 5 });
  assert.equal(g.view().projects[0].tasks
    .find((t) => t.id === "b").startDay, 2);
  const dropped = g.dropTask({ projectId: "main",
    nowMs: 0 });
  assert.equal(dropped.intents[0].via, "drag");
  assert.deepEqual(g.view().projects[0].violations,
    []);
  g.setFilter({ projectId: "main", query: "a" });
  g.beginDrag({ projectId: "main", taskId: "a" });
  const fresh = GanttProjectTimeline
    .createGanttProjectTimeline();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot()))).ok, true);
  // Drag and filter never snapshot.
  assert.equal(fresh.view().projects[0].drag, null);
  assert.equal(fresh.view().projects[0].filter, null);
  assert.equal(g.removeTask({ projectId: "main",
    taskId: "a", nowMs: 1 }).removedDeps, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.54 mind map graph ----------
check("mindmap: layout sides, collapse, navigate",
  () => {
  const m = MindMapGraph.createMindMapGraph({
    maps: [{ id: "main", nodes: [
      { id: "root", text: "Tok UI",
        parentId: null },
      { id: "ui", text: "UI", parentId: "root" },
      { id: "core", text: "Core",
        parentId: "root" },
      { id: "gantt", text: "Gantt",
        parentId: "ui" },
      { id: "flow", text: "Flow",
        parentId: "ui" }] }] });
  const v = m.view().maps[0];
  const byId = Object.fromEntries(
    v.nodes.map((n) => [n.id, n]));
  assert.equal(byId.ui.side, "right");
  assert.equal(byId.core.side, "left");
  assert.equal(byId.gantt.x, 360);
  assert.equal(byId.core.x, -180);
  assert.equal(v.maxDepth, 2);
  const collapsed = m.setCollapsed({ mapId: "main",
    nodeId: "ui", collapsed: true, nowMs: 0 });
  assert.equal(collapsed.intents[0].type,
    "mindmap-view");
  assert.equal(m.view().maps[0].visibleNodes, 3);
  m.selectNode({ mapId: "main", nodeId: "root" });
  assert.equal(m.navigate({ mapId: "main",
    direction: "child", nowMs: 1 }).nodeId, "ui");
  assert.equal(m.navigate({ mapId: "main",
    direction: "next", nowMs: 2 }).nodeId, "core");
  assert.equal(m.navigate({ mapId: "main",
    direction: "parent", nowMs: 3 }).nodeId,
    "root");
});

check("mindmap: add/reparent cycle/link/search",
  () => {
  const m = MindMapGraph.createMindMapGraph({
    maps: [{ id: "main", nodes: [
      { id: "root", text: "Root", parentId: null },
      { id: "a", text: "Alpha", parentId: "root" },
      { id: "b", text: "Beta", parentId: "root" },
      { id: "a1", text: "Alpha one",
        parentId: "a" }] }] });
  const added = m.addChild({ mapId: "main",
    id: "b1", text: "Beta one", parentId: "b",
    nowMs: 0 });
  assert.equal(added.intents[0].type,
    "mindmap-node-add");
  assert.equal(IntentRegistry.validateIntent(
    added.intents[0]).ok, true);
  // Reparenting under own descendant is a cycle.
  assert.equal(m.moveNode({ mapId: "main",
    nodeId: "a", parentId: "a1" }).error,
    "node-cycle");
  const moved = m.moveNode({ mapId: "main",
    nodeId: "a1", parentId: "b", nowMs: 1 });
  assert.equal(moved.intents[0].type,
    "mindmap-node-move");
  assert.equal(moved.intents[0].fromParentId, "a");
  const link = m.addLink({ mapId: "main",
    id: "x1", fromId: "a", toId: "b",
    label: "relates", nowMs: 2 });
  assert.equal(link.intents[0].type, "mindmap-link");
  assert.equal(m.addLink({ mapId: "main",
    id: "x2", fromId: "a", toId: "b" }).error,
    "bad-link");
  assert.deepEqual(m.setSearch({ mapId: "main",
    query: "alpha" }).hits, ["a", "a1"]);
  assert.equal(m.removeNode({ mapId: "main",
    nodeId: "root" }).error, "bad-node");
});

check("mindmap: edit session, remove, snapshot",
  () => {
  const m = MindMapGraph.createMindMapGraph({
    maps: [{ id: "main", nodes: [
      { id: "root", text: "Root", parentId: null },
      { id: "a", text: "Alpha", parentId: "root" },
      { id: "a1", text: "One", parentId: "a" }],
      links: [{ id: "l1", fromId: "a",
        toId: "root" }] }] });
  m.beginEdit({ mapId: "main", nodeId: "a" });
  const edited = m.commitEdit({ mapId: "main",
    text: "Alpha prime", nowMs: 0 });
  assert.equal(edited.intents[0].action, "update");
  m.setSearch({ mapId: "main", query: "alpha" });
  m.beginEdit({ mapId: "main", nodeId: "a1" });
  const fresh = MindMapGraph.createMindMapGraph();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot()))).ok, true);
  // Search and editing never snapshot.
  assert.equal(fresh.view().maps[0].search, "");
  assert.equal(fresh.view().maps[0].editingId, null);
  assert.equal(fresh.view().maps[0].nodes
    .find((n) => n.id === "a").text, "Alpha prime");
  const removed = m.removeNode({ mapId: "main",
    nodeId: "a", nowMs: 1 });
  assert.equal(removed.removed, 2);
  assert.equal(removed.removedLinks, 1);
  assert.equal(removed.intents[0].type,
    "mindmap-node-remove");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.55 flowchart diagram ----------
check("flow: valid chart, layout layers, routes",
  () => {
  const f = FlowchartDiagram.createFlowchartDiagram({
    diagrams: [{ id: "main", nodes: [
      { id: "start", kind: "start", label: "Start" },
      { id: "ok", kind: "decision", label: "OK?" },
      { id: "work", kind: "process",
        label: "Work" },
      { id: "end", kind: "end", label: "End" }],
      edges: [
        { id: "e1", fromId: "start", toId: "ok" },
        { id: "e2", fromId: "ok", toId: "work",
          label: "yes" },
        { id: "e3", fromId: "ok", toId: "end",
          label: "no" },
        { id: "e4", fromId: "work", toId: "end" }] }] });
  const v = f.validate({ diagramId: "main",
    nowMs: 0 });
  assert.equal(v.ok, true);
  assert.equal(v.intents[0].type, "flow-validation");
  assert.equal(IntentRegistry.validateIntent(
    v.intents[0]).ok, true);
  const laid = f.autoLayout({ diagramId: "main",
    nowMs: 1 });
  assert.equal(laid.layers, 3);
  const view = f.view().diagrams[0];
  const y = Object.fromEntries(
    view.nodes.map((n) => [n.id, n.y]));
  assert.ok(y.start < y.ok && y.ok < y.work);
  assert.ok(view.edges[0].route.length >= 2);
  assert.equal(view.valid, true);
});

check("flow: validation names every problem", () => {
  const f = FlowchartDiagram.createFlowchartDiagram({
    diagrams: [{ id: "main", nodes: [
      { id: "a", kind: "process", label: "A" },
      { id: "d", kind: "decision", label: "D?" },
      { id: "loop", kind: "process",
        label: "Loop" },
      { id: "orphan", kind: "process",
        label: "Orphan" }],
      edges: [
        { id: "e1", fromId: "a", toId: "d" },
        { id: "e2", fromId: "d", toId: "loop" },
        { id: "e3", fromId: "loop", toId: "loop" }] }] });
  const v = f.validate({ diagramId: "main",
    nowMs: 0 });
  assert.equal(v.ok, false);
  const codes = v.errors.map((e) => e.code);
  for (const code of ["no-start", "no-end",
      "decision-branch-unlabelled", "dead-end"])
    assert.equal(codes.includes(code), true, code);
  // Self-loop on a start node is refused outright.
  f.addNode({ diagramId: "main", id: "s",
    kind: "start", label: "S" });
  assert.equal(f.addEdge({ diagramId: "main",
    id: "bad", fromId: "s", toId: "s" }).error,
    "bad-edge");
  const edge = f.addEdge({ diagramId: "main",
    id: "e4", fromId: "s", toId: "a", nowMs: 1 });
  assert.equal(edge.intents[0].type, "flow-edge");
});

check("flow: snap move, drag, snapshot", () => {
  const f = FlowchartDiagram.createFlowchartDiagram({
    diagrams: [{ id: "main", nodes: [
      { id: "s", kind: "start", label: "S",
        x: 3, y: 7 },
      { id: "e", kind: "end", label: "E" }],
      edges: [{ id: "e1", fromId: "s",
        toId: "e" }] }] });
  // Coordinates snap to the 10px grid.
  assert.equal(f.view().diagrams[0].nodes[0].x, 0);
  assert.equal(f.view().diagrams[0].nodes[0].y, 10);
  f.beginDrag({ diagramId: "main", nodeId: "s" });
  f.updateDrag({ diagramId: "main", x: 104, y: 55 });
  const dropped = f.dropNode({ diagramId: "main",
    nowMs: 0 });
  assert.equal(dropped.intents[0].type,
    "flow-node-move");
  assert.deepEqual([dropped.x, dropped.y], [100, 60]);
  f.selectNode({ diagramId: "main", nodeId: "e" });
  f.beginDrag({ diagramId: "main", nodeId: "e" });
  const fresh = FlowchartDiagram
    .createFlowchartDiagram();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(f.snapshot()))).ok, true);
  // Selection and drag never snapshot.
  assert.equal(fresh.view().diagrams[0].selectedId,
    null);
  assert.equal(fresh.view().diagrams[0].drag, null);
  assert.equal(f.removeNode({ diagramId: "main",
    nodeId: "e", nowMs: 1 }).removedEdges, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.56 whiteboard collaboration ----------
check("board: presence, cursor seq, coalesce", () => {
  const w = WhiteboardCollaboration
    .createWhiteboardCollaboration({
      boards: [{ id: "main", localId: "erin" }] });
  const join = w.join({ boardId: "main",
    participantId: "erin", name: "Erin",
    local: true, nowMs: 0 });
  assert.equal(join.intents[0].type,
    "whiteboard-presence");
  assert.equal(IntentRegistry.validateIntent(
    join.intents[0]).ok, true);
  w.join({ boardId: "main", participantId: "joel",
    name: "Joel", nowMs: 0 });
  // Deterministic palette colour per participant.
  assert.equal(w.view().boards[0].people
    .find((p) => p.id === "joel").color,
    w.view().boards[0].people
      .find((p) => p.id === "joel").color);
  const cur = w.moveCursor({ boardId: "main",
    participantId: "joel", x: 10, y: 20, seq: 5,
    remote: true, nowMs: 100 });
  assert.equal(cur.intents[0].type,
    "whiteboard-cursor");
  // Stale remote sequence dropped, cursor unmoved.
  const stale = w.moveCursor({ boardId: "main",
    participantId: "joel", x: 99, y: 99, seq: 5,
    remote: true, nowMs: 110 });
  assert.equal(stale.stale, true);
  assert.equal(w.view().boards[0].people
    .find((p) => p.id === "joel").cursor.x, 10);
  // Local sub-pixel moves inside 16ms coalesce.
  w.moveCursor({ boardId: "main",
    participantId: "erin", x: 0, y: 0, nowMs: 200 });
  const coal = w.moveCursor({ boardId: "main",
    participantId: "erin", x: 1, y: 1, nowMs: 205 });
  assert.equal(coal.coalesced, true);
  assert.deepEqual(coal.intents, []);
  // Idle after 30s on the caller clock.
  const tick = w.tick({ boardId: "main",
    nowMs: 100 + 30000 });
  assert.equal(tick.intents.some((i) =>
    i.participantId === "joel" &&
    i.action === "idle"), true);
});

check("board: follow, locks, stroke bounds", () => {
  const w = WhiteboardCollaboration
    .createWhiteboardCollaboration({
      boards: [{ id: "main", localId: "erin" }] });
  w.join({ boardId: "main", participantId: "erin",
    local: true, nowMs: 0 });
  w.join({ boardId: "main", participantId: "joel",
    nowMs: 0 });
  w.moveCursor({ boardId: "main",
    participantId: "joel", x: 50, y: 60, seq: 1,
    remote: true, nowMs: 0 });
  const vp = w.setViewport({ boardId: "main",
    followId: "joel", zoom: 99, nowMs: 1 });
  assert.equal(vp.intents[0].type,
    "whiteboard-viewport");
  assert.equal(vp.viewport.zoom, 8);
  assert.deepEqual([vp.viewport.x, vp.viewport.y],
    [50, 60]);
  // Followed cursor drags the viewport with it.
  w.moveCursor({ boardId: "main",
    participantId: "joel", x: 70, y: 80, seq: 2,
    remote: true, nowMs: 2 });
  assert.equal(w.view().boards[0].viewport.x, 70);
  w.addObject({ boardId: "main", id: "note",
    kind: "sticky", text: "hi", x: 0, y: 0,
    participantId: "erin", nowMs: 3 });
  assert.equal(w.lockObject({ boardId: "main",
    objectId: "note", participantId: "erin",
    nowMs: 4 }).ok, true);
  const blocked = w.addObject({ boardId: "main",
    id: "note", text: "hijack",
    participantId: "joel", nowMs: 5 });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.lockedBy, "erin");
  const stroke = w.addStroke({ boardId: "main",
    id: "s1", authorId: "joel",
    points: [[0, 0], [0, 0], [10, 5], [10, 15]],
    nowMs: 6 });
  assert.equal(stroke.intents[0].type,
    "whiteboard-stroke");
  assert.equal(stroke.points, 3);
  assert.deepEqual(stroke.bounds,
    { x: 0, y: 0, w: 10, h: 15 });
});

check("board: snapshot keeps content, not people",
  () => {
  const w = WhiteboardCollaboration
    .createWhiteboardCollaboration({
      boards: [{ id: "main", localId: "erin",
        objects: [{ id: "note", kind: "sticky",
          text: "keep", x: 5, y: 5 }],
        strokes: [{ id: "s1",
          points: [[0, 0], [4, 4]] }] }] });
  w.join({ boardId: "main", participantId: "erin",
    local: true, nowMs: 0 });
  w.moveCursor({ boardId: "main",
    participantId: "erin", x: 9, y: 9, nowMs: 0 });
  w.setViewport({ boardId: "main", x: 3, y: 4,
    zoom: 2, followId: "erin", nowMs: 1 });
  const fresh = WhiteboardCollaboration
    .createWhiteboardCollaboration();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(w.snapshot()))).ok, true);
  const v = fresh.view().boards[0];
  // Cursors/presence/follow never snapshot.
  assert.deepEqual(v.people, []);
  assert.equal(v.followId, null);
  assert.equal(v.totalObjects, 1);
  assert.equal(v.totalStrokes, 1);
  assert.equal(v.viewport.zoom, 2);
  assert.equal(w.leave({ boardId: "main",
    participantId: "erin", nowMs: 2 })
    .intents[0].action, "leave");
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.57 spreadsheet chart pivot ----------
const pivotRows = [
  { region: "north", product: "a", amount: 10 },
  { region: "north", product: "b", amount: 30 },
  { region: "south", product: "a", amount: 5 },
  { region: "south", product: "b", amount: 15 },
  { region: "south", product: "b", amount: null }];
check("pivot: grid, totals, filters, percent", () => {
  const p = SpreadsheetChartPivot
    .createSpreadsheetChartPivot({ pivots: [{
      id: "sales", rows: pivotRows,
      rowFields: ["region"], colFields: ["product"],
      valueField: "amount", agg: "sum" }] });
  const r = p.compute({ pivotId: "sales", nowMs: 0 });
  assert.equal(r.intents[0].type, "pivot-result");
  assert.equal(IntentRegistry.validateIntent(
    r.intents[0]).ok, true);
  assert.deepEqual(r.grid.map((g) => g.cells),
    [[10, 30], [5, 15]]);
  assert.deepEqual(r.colTotals, [15, 45]);
  assert.equal(r.grandTotal, 60);
  // Blank values count as rows, not as zero sums.
  const counted = SpreadsheetChartPivot
    .createSpreadsheetChartPivot({ pivots: [{
      id: "c", rows: pivotRows,
      rowFields: ["region"], agg: "count",
      filters: [{ field: "product", op: "eq",
        value: "b" }] }] });
  assert.equal(counted.compute({ pivotId: "c" })
    .grandTotal, 3);
  const pct = SpreadsheetChartPivot
    .createSpreadsheetChartPivot({ pivots: [{
      id: "pct", rows: pivotRows,
      rowFields: ["region"], colFields: ["product"],
      valueField: "amount", agg: "sum",
      percentOf: "total" }] });
  assert.equal(pct.compute({ pivotId: "pct" })
    .grid[0].cells[1], 50);
  // Overlap and unknown fields refused by name.
  assert.equal(p.definePivot({ id: "x",
    rows: pivotRows, rowFields: ["region"],
    colFields: ["region"], valueField: "amount" })
    .error, "field-overlap");
  assert.equal(p.definePivot({ id: "y",
    rows: pivotRows, rowFields: ["nope"],
    valueField: "amount" }).error, "bad-fields");
});

check("pivot: chart spec, drill, export", () => {
  const p = SpreadsheetChartPivot
    .createSpreadsheetChartPivot({ pivots: [{
      id: "sales", rows: pivotRows,
      rowFields: ["region"], colFields: ["product"],
      valueField: "amount", agg: "sum",
      stacked: true }] });
  const chart = p.chartSpec({ pivotId: "sales",
    nowMs: 1 });
  assert.equal(chart.intents[0].type, "pivot-chart");
  assert.deepEqual(chart.categories,
    ["north", "south"]);
  assert.deepEqual(chart.series.map((s) => s.values),
    [[10, 5], [30, 15]]);
  assert.equal(chart.stacked, true);
  assert.deepEqual(chart.domain, { min: 5, max: 30 });
  const pie = p.chartSpec({ pivotId: "sales",
    chartKind: "pie" });
  assert.equal(pie.series.length, 1);
  assert.deepEqual(pie.notes,
    ["pie-first-series-only"]);
  const drill = p.drill({ pivotId: "sales",
    rowKey: ["south"], colKey: ["b"], nowMs: 2 });
  assert.equal(drill.intents[0].type, "pivot-drill");
  assert.deepEqual(drill.rowIds, [3, 4]);
  assert.equal(drill.value, 15);
  assert.equal(p.exportGrid({ pivotId: "sales" }).text,
    "region,a,b,Total\nnorth,10,30,40\n" +
    "south,5,15,20\nTotal,15,45,60");
});

check("pivot: snapshot keeps def, not drill", () => {
  const p = SpreadsheetChartPivot
    .createSpreadsheetChartPivot({ pivots: [{
      id: "sales", rows: pivotRows,
      rowFields: ["region"], colFields: ["product"],
      valueField: "amount", agg: "avg" }] });
  p.drill({ pivotId: "sales", rowKey: ["north"],
    colKey: ["a"] });
  const fresh = SpreadsheetChartPivot
    .createSpreadsheetChartPivot();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(p.snapshot()))).ok, true);
  const v = fresh.view().pivots[0];
  assert.equal(v.drill, null);
  assert.equal(v.grandTotal, 15);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.58 terminal multiplexer ----------
check("mux: split tree rects, focus, resize", () => {
  const m = TerminalMultiplexerPanes
    .createTerminalMultiplexerPanes({
      sessions: [{ id: "work" }] });
  const split = m.paneAction({ sessionId: "work",
    action: "split", dir: "h",
    newPaneId: "pane-2", nowMs: 0 });
  assert.equal(split.intents[0].type, "mux-pane");
  assert.equal(IntentRegistry.validateIntent(
    split.intents[0]).ok, true);
  m.paneAction({ sessionId: "work",
    paneId: "pane-2", action: "split", dir: "v",
    newPaneId: "pane-3" });
  const panes = m.view(80, 24).sessions[0]
    .windows[0].panes;
  assert.deepEqual(panes.map((p) => p.rect), [
    { x: 0, y: 0, w: 40, h: 24 },
    { x: 40, y: 0, w: 40, h: 12 },
    { x: 40, y: 12, w: 40, h: 12 }]);
  assert.equal(m.focusDirection({
    sessionId: "work", dir: "left", cols: 80,
    rows: 24 }).activePaneId, "pane-1");
  // No pane further left: named no-move, no intent.
  const stuck = m.focusDirection({
    sessionId: "work", dir: "left", cols: 80,
    rows: 24 });
  assert.equal(stuck.moved, false);
  assert.deepEqual(stuck.intents, []);
  m.paneAction({ sessionId: "work",
    paneId: "pane-1", action: "resize", delta: 0.1 });
  assert.equal(m.view(80, 24).sessions[0]
    .windows[0].panes[0].rect.w, 48);
  assert.equal(m.paneAction({ sessionId: "work",
    paneId: "pane-1", action: "close" }).panes, 2);
});

check("mux: layouts, zoom, sync send, activity",
  () => {
  const m = TerminalMultiplexerPanes
    .createTerminalMultiplexerPanes({
      sessions: [{ id: "work" }] });
  m.paneAction({ sessionId: "work", action: "split",
    dir: "h", newPaneId: "pane-2" });
  m.paneAction({ sessionId: "work",
    paneId: "pane-2", action: "split", dir: "h",
    newPaneId: "pane-3" });
  const laid = m.applyLayout({ sessionId: "work",
    layout: "even-h", cols: 90, rows: 24, nowMs: 1 });
  assert.equal(laid.intents[0].type, "mux-layout");
  assert.deepEqual(Object.keys(laid.rects).sort()
    .map((id) => laid.rects[id].w), [30, 30, 30]);
  m.paneAction({ sessionId: "work",
    paneId: "pane-2", action: "zoom" });
  assert.deepEqual(m.view(90, 24).sessions[0]
    .windows[0].panes.find((p) => p.id === "pane-2")
    .rect, { x: 0, y: 0, w: 90, h: 24 });
  m.windowAction({ sessionId: "work",
    windowId: "main", action: "sync",
    syncPanes: true });
  const sent = m.sendKeys({ sessionId: "work",
    text: "ls", keys: ["enter", "bogus"],
    nowMs: 2 });
  assert.equal(sent.intents.length, 3);
  assert.equal(sent.intents[0].type, "mux-send");
  assert.deepEqual(sent.intents[0].keys, ["enter"]);
  assert.equal(sent.intents[0].broadcast, true);
  // Activity on a background pane flags, select
  // clears.
  m.paneAction({ sessionId: "work",
    paneId: "pane-1", action: "bell" });
  assert.equal(m.view().sessions[0].windows[0]
    .panes.find((p) => p.id === "pane-1").bell, true);
  m.paneAction({ sessionId: "work",
    paneId: "pane-1", action: "select" });
  assert.equal(m.view().sessions[0].windows[0]
    .panes.find((p) => p.id === "pane-1").bell,
    false);
  assert.equal(m.paneAction({ sessionId: "work",
    action: "split", dir: "x",
    newPaneId: "pane-9" }).ok, false);
});

check("mux: snapshot keeps tree, not activity",
  () => {
  const m = TerminalMultiplexerPanes
    .createTerminalMultiplexerPanes({
      sessions: [{ id: "work", attached: true }] });
  m.paneAction({ sessionId: "work", action: "split",
    dir: "v", newPaneId: "pane-2", cwd: "/tmp" });
  m.paneAction({ sessionId: "work",
    paneId: "pane-1", action: "activity" });
  m.paneAction({ sessionId: "work",
    paneId: "pane-2", action: "zoom" });
  const fresh = TerminalMultiplexerPanes
    .createTerminalMultiplexerPanes();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot()))).ok, true);
  const w = fresh.view(80, 24).sessions[0].windows[0];
  assert.equal(w.panes.length, 2);
  assert.equal(w.zoomPaneId, null);
  assert.equal(w.panes[0].activity, false);
  assert.equal(w.panes[1].cwd, "/tmp");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.59 debugger UI ----------
function debugSession() {
  return DebuggerUi.createDebuggerUi({
    sessions: [{ id: "main", adapter: "lldb",
      config: { program: "/bin/app",
        envNames: ["HOME", "PATH"] },
      breakpoints: [{ id: "bp1",
        path: "src/main.rs", line: 10 }],
      watches: [{ id: "w1", expression: "x" }] }] });
}
check("debug: state machine refuses bad steps",
  () => {
  const d = debugSession();
  assert.equal(d.control({ sessionId: "main",
    action: "step-over" }).error, "bad-state:idle");
  const launch = d.sessionAction({
    sessionId: "main", action: "launch", nowMs: 0 });
  assert.equal(launch.intents[0].type,
    "debug-session");
  assert.equal(IntentRegistry.validateIntent(
    launch.intents[0]).ok, true);
  assert.deepEqual(launch.intents[0].envNames,
    ["HOME", "PATH"]);
  d.applyHostEvent({ sessionId: "main",
    event: "started" });
  assert.equal(d.view().sessions[0].state,
    "running");
  assert.equal(d.control({ sessionId: "main",
    action: "step-over" }).error,
    "bad-state:running");
  const paused = d.control({ sessionId: "main",
    action: "pause", nowMs: 1 });
  assert.equal(paused.intents[0].type,
    "debug-control");
  d.applyHostEvent({ sessionId: "main",
    event: "stopped", reason: "breakpoint",
    threadId: 1, hitBreakpointIds: ["bp1"],
    threads: [{ id: 1, name: "main", frames: [
      { id: 0, name: "main", path: "src/main.rs",
        line: 10 }] }] });
  const v = d.view().sessions[0];
  assert.equal(v.state, "paused");
  assert.equal(v.breakpoints[0].hitCount, 1);
  assert.equal(v.activeFrameId, 0);
  const step = d.control({ sessionId: "main",
    action: "step-over", nowMs: 2 });
  assert.equal(step.state, "running");
});

check("debug: breakpoints, watches, stale replies",
  () => {
  const d = debugSession();
  const bp = d.breakpointAction({
    sessionId: "main", action: "add", id: "bp2",
    kind: "function", target: "parse",
    condition: "n > 3", logMessage: "hit {n}",
    nowMs: 0 });
  assert.equal(bp.intents[0].type,
    "debug-breakpoint");
  assert.equal(d.breakpointAction({
    sessionId: "main", action: "toggle",
    breakpointId: "bp2" }).enabled, false);
  assert.equal(d.breakpointAction({
    sessionId: "main", action: "add", id: "bp3",
    path: "src/main.rs", line: 0 }).ok, false);
  d.sessionAction({ sessionId: "main",
    action: "launch" });
  d.applyHostEvent({ sessionId: "main",
    event: "started" });
  d.applyHostEvent({ sessionId: "main",
    event: "stopped", reason: "entry",
    threadId: 1, threads: [{ id: 1, name: "main",
      frames: [{ id: 0, name: "main",
        path: "src/main.rs", line: 1 }] }] });
  const ev = d.evaluate({ sessionId: "main",
    watchId: "w1", nowMs: 100 });
  assert.equal(ev.intents[0].type, "debug-evaluate");
  assert.equal(ev.intents[0].expression, "x");
  // Unknown request id: stale, dropped by name.
  assert.equal(d.applyHostEvent({
    sessionId: "main", event: "evaluate-result",
    requestId: "req-99", value: "1" }).stale, true);
  d.applyHostEvent({ sessionId: "main",
    event: "evaluate-result",
    requestId: ev.requestId, value: "42" });
  assert.equal(d.view().sessions[0].watches[0]
    .value, "42");
  // Pending requests expire on the caller clock.
  const ev2 = d.evaluate({ sessionId: "main",
    expression: "y", nowMs: 200 });
  assert.deepEqual(d.tick({ sessionId: "main",
    nowMs: 200 + 30000 }).expired, [ev2.requestId]);
});

check("debug: snapshot keeps bps, not host state",
  () => {
  const d = debugSession();
  d.sessionAction({ sessionId: "main",
    action: "launch" });
  d.applyHostEvent({ sessionId: "main",
    event: "started" });
  d.applyHostEvent({ sessionId: "main",
    event: "stopped", reason: "exception",
    exception: "panic: boom", threadId: 1,
    threads: [{ id: 1, name: "main", frames: [
      { id: 0, name: "main", path: "src/main.rs",
        line: 5 }] }] });
  assert.equal(d.view().sessions[0].exception,
    "panic: boom");
  const snap = JSON.stringify(d.snapshot());
  assert.equal(snap.includes("panic"), false);
  const fresh = DebuggerUi.createDebuggerUi();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  const v = fresh.view().sessions[0];
  assert.equal(v.state, "idle");
  assert.deepEqual(v.threads, []);
  assert.equal(v.breakpoints.length, 1);
  assert.equal(v.breakpoints[0].verified, false);
  assert.equal(v.watches[0].expression, "x");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.60 profiler flame graph ----------
check("flame: ingest, tree, top, hot path", () => {
  const f = ProfilerFlameGraph
    .createProfilerFlameGraph({
      profiles: [{ id: "base", target: "pluto" }] });
  const r = f.ingest({ profileId: "base", nowMs: 0,
    stacks: "main;parse;lex 30\n" +
      "main;parse;emit 10\nmain;run 60" });
  assert.equal(r.intents[0].type, "profile-result");
  assert.equal(IntentRegistry.validateIntent(
    r.intents[0]).ok, true);
  assert.equal(r.total, 100);
  assert.equal(r.topSelf.name, "run");
  const v = f.view().profiles[0];
  assert.deepEqual(v.top.slice(0, 2)
    .map((t) => [t.name, t.selfPercent]),
    [["run", 60], ["lex", 30]]);
  assert.deepEqual(v.hotPath.map((h) => h.name),
    ["main", "run"]);
  // Inclusive counts a recursive frame once.
  f.ingest({ profileId: "base", stacks: [
    { frames: ["a", "a", "b"], count: 10 }] });
  assert.equal(f.view().profiles[0].top
    .find((t) => t.name === "a").inclusive, 10);
  // Bad counts refused, never truncated silently.
  assert.equal(f.ingest({ profileId: "base",
    stacks: [{ frames: ["a"], count: 0 }] }).error,
    "bad-stacks");
  assert.equal(f.ingest({ profileId: "base",
    stacks: "a;b notanumber" }).error, "bad-stacks");
});

check("flame: layout, zoom, search, prune", () => {
  const f = ProfilerFlameGraph
    .createProfilerFlameGraph({
      profiles: [{ id: "base", stacks:
        "main;parse;lex 30\nmain;parse;emit 10\n" +
        "main;run 60" }] });
  const view = f.flameView({ profileId: "base",
    action: "search", query: "lex", nowMs: 1 });
  assert.equal(view.intents[0].type, "flame-view");
  assert.equal(view.matchedPercent, 30);
  const lex = view.rects.find((r) => r.name === "lex");
  assert.deepEqual([lex.x, lex.w, lex.depth],
    [0.1, 0.3, 3]);
  const zoom = f.flameView({ profileId: "base",
    action: "zoom", path: ["main", "parse"] });
  assert.equal(zoom.rects[0].name, "parse");
  assert.equal(zoom.rects[0].w, 1);
  assert.equal(f.flameView({ profileId: "base",
    action: "zoom", path: ["nope"] }).error,
    "bad-path");
  f.flameView({ profileId: "base", action: "reset" });
  const pruned = f.flameView({ profileId: "base",
    action: "min-percent", minPercent: 20 });
  assert.equal(pruned.prunedPercent, 10);
  assert.equal(pruned.rects.some(
    (r) => r.name === "emit"), false);
});

check("flame: compare, export, snapshot", () => {
  const f = ProfilerFlameGraph
    .createProfilerFlameGraph({ profiles: [
      { id: "base", stacks:
        "main;parse;lex 30\nmain;run 70" },
      { id: "cur", stacks:
        "main;parse;lex 10\nmain;run 90" }] });
  const cmp = f.compare({ baselineId: "base",
    currentId: "cur", nowMs: 0 });
  assert.equal(cmp.intents[0].type, "flame-compare");
  assert.deepEqual(cmp.movers.map(
    (m) => [m.name, m.deltaPp]),
    [["lex", -20], ["run", 20]]);
  assert.equal(cmp.regressions, 1);
  assert.equal(cmp.improvements, 1);
  assert.equal(f.exportProfile({ profileId: "base" })
    .text, "main;parse;lex 30\nmain;run 70");
  f.flameView({ profileId: "base", action: "search",
    query: "lex" });
  const fresh = ProfilerFlameGraph
    .createProfilerFlameGraph();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(f.snapshot()))).ok, true);
  const v = fresh.view().profiles[0];
  // Zoom/search never snapshot; samples do.
  assert.equal(v.search, "");
  assert.deepEqual(v.zoomPath, []);
  assert.equal(v.total, 100);
  assert.equal(fresh.restore(null).ok, false);
});



// ---------- 0.99.61 git UI ----------
function gitRepo() {
  const g = GitUi.createGitUi({ repos: [{
    id: "tok-ui", path: "/w/tok-ui",
    remotes: [{ name: "origin",
      url: "git@github.com:Erinsahootie/tok-ui.git" }] }] });
  g.applyStatus({ repoId: "tok-ui", branch: "main",
    ahead: 1, behind: 2,
    changes: [
      { path: "src/b.js", status: "modified",
        unstaged: true, additions: 2, deletions: 1 },
      { path: "src/a.js", status: "modified",
        staged: true, unstaged: false,
        additions: 5 },
      { path: "notes.txt", status: "untracked" }],
    branches: [{ name: "main", current: true },
      { name: "feat/x" }] });
  return g;
}

check("git: status, stage, commit intents", () => {
  const g = gitRepo();
  const v = g.view().repos[0];
  // Deterministic path order, honest counts.
  assert.deepEqual(v.changes.map((c) => c.path),
    ["notes.txt", "src/a.js", "src/b.js"]);
  assert.deepEqual(
    [v.counts.staged, v.counts.unstaged,
     v.counts.untracked], [1, 2, 1]);
  const staged = g.stageAction({ repoId: "tok-ui",
    action: "stage-all", nowMs: 0 });
  assert.equal(staged.intents[0].type, "git-stage");
  assert.equal(IntentRegistry.validateIntent(
    staged.intents[0]).ok, true);
  assert.deepEqual(staged.paths,
    ["notes.txt", "src/b.js"]);
  const commit = g.commitAction({ repoId: "tok-ui",
    message: "feat: git ui\n\nbody", nowMs: 1 });
  assert.equal(commit.intents[0].type, "git-commit");
  assert.equal(commit.subject, "feat: git ui");
  assert.equal(g.commitAction({ repoId: "tok-ui",
    message: "  " }).error, "empty-message");
  // Discard is destructive: confirm or refusal.
  assert.equal(g.stageAction({ repoId: "tok-ui",
    action: "discard", paths: ["src/b.js"] }).error,
    "needs-confirm");
  assert.equal(g.stageAction({ repoId: "tok-ui",
    action: "stage", paths: ["../etc"] }).error,
    "bad-path");
});

check("git: branch, sync, stash guards", () => {
  const g = gitRepo();
  // Dirty tree blocks checkout without confirm.
  assert.equal(g.branchAction({ repoId: "tok-ui",
    action: "checkout", name: "feat/x" }).error,
    "dirty-tree");
  assert.equal(g.branchAction({ repoId: "tok-ui",
    action: "create", name: "bad..name" }).error,
    "bad-branch");
  assert.equal(g.branchAction({ repoId: "tok-ui",
    action: "delete", name: "main",
    confirm: true }).error, "current-branch");
  // Force push: confirm, and lease only.
  assert.equal(g.syncAction({ repoId: "tok-ui",
    action: "push", force: true }).error,
    "needs-confirm");
  const push = g.syncAction({ repoId: "tok-ui",
    action: "push", force: true, confirm: true,
    nowMs: 2 });
  assert.equal(push.intents[0].type, "git-sync");
  assert.equal(push.intents[0].forceWithLease, true);
  assert.equal(JSON.stringify(push.intents)
    .includes('"force":'), false);
  g.applyLog({ repoId: "tok-ui", commits: [
      { sha: "abc1234def", subject: "one",
        author: "Erin", atMs: 10 }],
    stashes: [{ message: "wip", branch: "main" }] });
  assert.equal(g.view().repos[0].commits[0].short,
    "abc1234");
  assert.equal(g.stashAction({ repoId: "tok-ui",
    action: "drop", index: 0 }).error,
    "needs-confirm");
  assert.equal(g.stashAction({ repoId: "tok-ui",
    action: "pop", index: 0 }).intents[0].type,
    "git-stash");
  // Credentialed remote URLs refused, not stored.
  assert.equal(g.defineRepo({ id: "bad",
    path: "/w/bad", remotes: [{ name: "origin",
      url: "https://user:hunter2@example.org/r" }]
    }).error, "bad-remote");
});

check("git: diff parse, snapshot keeps draft only",
  () => {
  const g = gitRepo();
  const diff = g.applyDiff({ repoId: "tok-ui",
    path: "src/a.js",
    text: "diff --git a/src/a.js b/src/a.js\n" +
      "@@ -1,3 +1,3 @@ main\n ctx\n-old\n+new" });
  assert.deepEqual(
    [diff.hunks, diff.additions, diff.deletions],
    [1, 1, 1]);
  g.setDraft({ repoId: "tok-ui",
    message: "wip draft", signoff: true });
  const fresh = GitUi.createGitUi();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot()))).ok, true);
  const v = fresh.view().repos[0];
  assert.equal(v.draft.message, "wip draft");
  assert.equal(v.draft.signoff, true);
  // Host state never snapshots.
  assert.deepEqual(v.changes, []);
  assert.equal(v.branch, null);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.62 package manager UI ----------
function pkgCatalog() {
  const p = PackageManagerUi
    .createPackageManagerUi({ sources: [{
      id: "main",
      url: "https://deb.example.org/debian" }] });
  p.applyCatalog({ packages: [
    { name: "app", summary: "The app",
      candidateVersion: "2.0", downloadBytes: 100,
      installedBytes: 300, deps: ["lib"] },
    { name: "lib", candidateVersion: "1.0",
      downloadBytes: 10, installedBytes: 20 },
    { name: "old", installedVersion: "1.9",
      candidateVersion: "2.0", downloadBytes: 5,
      installedBytes: 50 },
    { name: "base", installedVersion: "3.0",
      candidateVersion: "3.0", installedBytes: 80,
      essential: true },
    { name: "uses-base", installedVersion: "1.0",
      candidateVersion: "1.0", deps: ["base"] }] });
  return p;
}

check("pkg: catalog, updates, version compare", () => {
  const p = pkgCatalog();
  assert.equal(p.view().updates, 1);
  assert.equal(PackageManagerUi
    .compareVersions("1.10", "1.9"), 1);
  assert.equal(PackageManagerUi
    .compareVersions("1.0~rc1", "1.0"), -1);
  assert.equal(PackageManagerUi
    .compareVersions("2.0", "2.0"), 0);
  p.setView({ filter: "updates" });
  assert.deepEqual(p.view().packages
    .map((x) => x.name), ["old"]);
  p.setView({ filter: "all", query: "the" });
  assert.deepEqual(p.view().packages
    .map((x) => x.name), ["app"]);
  // Credentialed source refused.
  assert.equal(p.defineSource({ id: "bad",
    url: "https://user:hunter2@example.org/" })
    .error, "bad-source");
});

check("pkg: plan closure, conflicts, transaction",
  () => {
  const p = pkgCatalog();
  p.select({ action: "install", name: "app" });
  p.select({ action: "upgrade", name: "old" });
  const plan = p.plan({ nowMs: 0 });
  assert.equal(plan.ok, true);
  assert.equal(plan.intents[0].type, "pkg-plan");
  assert.equal(IntentRegistry.validateIntent(
    plan.intents[0]).ok, true);
  // Deps first, automatic named, sizes totalled.
  assert.deepEqual(plan.steps.map((s) => s.name),
    ["lib", "app", "old"]);
  assert.equal(plan.steps[0].automatic, true);
  assert.equal(plan.downloadBytes, 115);
  assert.equal(p.transactionAction({
    action: "confirm" }).error, "needs-confirm");
  const run = p.transactionAction({
    action: "confirm", confirm: true, nowMs: 1 });
  assert.equal(run.intents[0].type,
    "pkg-transaction");
  p.applyProgress({ percent: 40, current: "lib" });
  // Percent never goes backwards.
  assert.equal(p.applyProgress({ percent: 10 })
    .percent, 40);
  const done = p.applyProgress({ done: true });
  assert.equal(done.state, "done");
  assert.deepEqual(p.view().selected, {});
});

check("pkg: held, essential, needed-by, snapshot",
  () => {
  const p = pkgCatalog();
  p.pinAction({ action: "hold", name: "old" });
  assert.equal(p.select({ action: "upgrade",
    name: "old" }).error, "held:held");
  assert.equal(p.view().updates, 0);
  assert.equal(p.select({ action: "remove",
    name: "base" }).error, "essential");
  p.select({ action: "remove", name: "base",
    confirm: true });
  const plan = p.plan({});
  assert.equal(plan.ok, false);
  assert.deepEqual(plan.problems,
    ["needed-by:base<uses-base"]);
  const fresh = PackageManagerUi
    .createPackageManagerUi();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(p.snapshot()))).ok, true);
  assert.equal(fresh.view().pins.old, "held");
  assert.equal(fresh.view().total, 0);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.63 log viewer ----------
check("log: parse, redact, continuation", () => {
  const l = LogViewer.createLogViewer({
    sources: [{ id: "app", kind: "service" }] });
  const r = l.ingest({ sourceId: "app", nowMs: 1000,
    text: "INFO start token=hunter2 ok\n" +
      "ERROR boom\n  at foo (x.js:1)\n" +
      '{"level":"warn","msg":"careful",' +
      '"apiKey":"zzz"}\n' +
      "plain line" });
  assert.equal(r.intents[0].type, "log-ingest");
  assert.equal(IntentRegistry.validateIntent(
    r.intents[0]).ok, true);
  assert.deepEqual([r.added, r.continued], [4, 1]);
  const v = l.view();
  assert.equal(JSON.stringify(v.entries)
    .includes("hunter2"), false);
  assert.equal(JSON.stringify(v.entries)
    .includes("zzz"), false);
  assert.equal(v.entries[1].continuation.length, 1);
  assert.deepEqual(
    [v.byLevel.info, v.byLevel.warn,
     v.byLevel.error], [2, 1, 1]);
  assert.equal(l.ingest({ sourceId: "nope",
    text: "x" }).error, "bad-source");
});

check("log: filter, follow, bookmark, export", () => {
  const l = LogViewer.createLogViewer({
    sources: [{ id: "app" }, { id: "sys" }] });
  l.ingest({ sourceId: "app", nowMs: 0,
    text: "INFO boot\nWARN slow disk\nERROR fail" });
  l.ingest({ sourceId: "sys", nowMs: 60000,
    text: "ERROR kernel" });
  const f = l.setFilter({ minLevel: "warn",
    nowMs: 1 });
  assert.equal(f.intents[0].type, "log-filter");
  assert.equal(f.visible, 3);
  assert.equal(l.setFilter({ query: "disk" })
    .visible, 1);
  assert.equal(l.setFilter({ query: "(",
    regex: true }).error, "bad-regex");
  l.setFilter({ minLevel: "trace", query: "",
    regex: false });
  l.followAction({ action: "pause" });
  l.ingest({ sourceId: "app", nowMs: 120000,
    text: "INFO later" });
  assert.equal(l.view().unseen, 1);
  const bm = l.bookmarkAction({ action: "add",
    entryId: 3 });
  assert.equal(bm.intents[0].type, "log-bookmark");
  const out = l.exportLog({ format: "text" });
  assert.equal(out.intents[0].type, "log-export");
  assert.equal(out.lines, 5);
  assert.equal(out.text.includes("ERROR [app] fail"),
    true);
  assert.equal(l.view({ bucketMs: 60000 })
    .histogram.length, 3);
});

check("log: ring eviction named, snapshot no entries",
  () => {
  const l = LogViewer.createLogViewer({
    maxEntries: 100, sources: [{ id: "app" }] });
  const lines = [];
  for (let i = 0; i < 120; i++)
    lines.push("INFO line " + i);
  const r = l.ingest({ sourceId: "app",
    lines: lines, nowMs: 0 });
  assert.equal(r.evicted, 20);
  assert.equal(l.view().total, 100);
  assert.equal(l.view().entries[0].message,
    "line 20");
  const snap = JSON.stringify(l.snapshot());
  assert.equal(snap.includes("line 119"), false);
  const fresh = LogViewer.createLogViewer();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().total, 0);
  assert.equal(fresh.view().sources.length, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.64 API client ----------
function apiClient() {
  const a = ApiClient.createApiClient();
  a.defineEnvironment({ id: "dev", active: true,
    vars: [{ name: "baseUrl",
        value: "https://api.example.org" },
      { name: "apiToken", secret: true }] });
  a.defineCollection({ id: "main",
    auth: { kind: "bearer", ref: "prod-token" },
    headers: [{ name: "Accept",
      value: "application/json" }],
    requests: [{ id: "list", method: "GET",
      url: "{{baseUrl}}/items",
      params: [{ name: "q", value: "a b" }],
      assertions: [
        { kind: "status", equals: 200 },
        { kind: "json-path", path: "$.count",
          equals: 2 },
        { kind: "duration", maxMs: 1000 }] }] });
  return a;
}

check("api: build, send intent, response asserts",
  () => {
  const a = apiClient();
  const sent = a.sendRequest({
    collectionId: "main", requestId: "list",
    nowMs: 0 });
  assert.equal(sent.ok, true);
  assert.equal(sent.intents[0].type, "api-request");
  assert.equal(IntentRegistry.validateIntent(
    sent.intents[0]).ok, true);
  assert.equal(sent.built.url,
    "https://api.example.org/items?q=a%20b");
  // Ref only in the intent, never a value.
  assert.equal(sent.intents[0].authRef,
    "prod-token");
  const resp = a.applyResponse({ seq: sent.seq,
    status: 200, durationMs: 42,
    headers: [
      { name: "Set-Cookie", value: "s=hunter2" },
      { name: "Content-Type",
        value: "application/json" }],
    body: '{"count":2}' });
  assert.equal(resp.intents[0].type, "api-response");
  assert.equal(resp.response.assertionsPassed, 3);
  assert.deepEqual(resp.response.droppedHeaders,
    ["Set-Cookie"]);
  assert.equal(JSON.stringify(a.view().history)
    .includes("hunter2"), false);
  assert.equal(a.applyResponse({ seq: sent.seq,
    status: 200 }).error, "unknown-seq");
});

check("api: secret refusal everywhere", () => {
  const a = apiClient();
  const cases = [
    a.defineCollection({ id: "b1", requests: [{
      id: "x", url: "https://h.example.org/",
      headers: [{ name: "Authorization",
        value: "Bearer abcdefgh" }] }] }),
    a.defineCollection({ id: "b2", requests: [{
      id: "x",
      url: "https://user:hunter2@h.example.org/" }] }),
    a.defineCollection({ id: "b3", requests: [{
      id: "x", url: "https://h.example.org/",
      params: [{ name: "api_key",
        value: "hunter2" }] }] }),
    a.defineCollection({ id: "b4", requests: [{
      id: "x", method: "POST",
      url: "https://h.example.org/",
      bodyKind: "json",
      body: '{"password":"hunter2"}' }] }),
    a.defineEnvironment({ id: "b5", vars: [{
      name: "apiToken", value: "hunter2" }] }),
    a.defineCollection({ id: "b6",
      auth: { kind: "bearer",
        ref: "not a ref value hunter2" },
      requests: [] })];
  for (const c of cases) {
    assert.equal(c.ok, false);
    assert.equal(c.error.indexOf("secret"), 0,
      c.error);
    assert.equal(JSON.stringify(c)
      .includes("hunter2"), false);
  }
  assert.equal(a.view().stats.refusals >= 6, true);
  assert.equal(JSON.stringify(a.snapshot())
    .includes("hunter2"), false);
});

check("api: export placeholder, snapshot round-trip",
  () => {
  const a = apiClient();
  const out = a.exportRequest({
    collectionId: "main", requestId: "list" });
  assert.equal(out.intents[0].type, "api-export");
  assert.equal(out.text.includes(
    "Authorization: Bearer ${prod-token}"), true);
  const sent = a.sendRequest({
    collectionId: "main", requestId: "list" });
  a.applyResponse({ seq: sent.seq, status: 500,
    body: "oops" });
  const snap = JSON.stringify(a.snapshot());
  // History/responses never snapshot.
  assert.equal(snap.includes("oops"), false);
  const fresh = ApiClient.createApiClient();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().activeEnvironmentId,
    "dev");
  assert.deepEqual(fresh.view().history, []);
  assert.equal(fresh.buildRequest({
    collectionId: "main", requestId: "list" })
    .built.url,
    "https://api.example.org/items?q=a%20b");
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.65 markdown editor ----------
function mdEditor() {
  const m = MarkdownEditor.createMarkdownEditor();
  m.openDocument({ id: "doc",
    text: "---\ntitle: Hi\n---\n# Hello World\n\n" +
      "Some **bold** [site](https://example.org) " +
      "[bad](javascript:alert(1))\n\n" +
      "- [ ] task one\n- [x] done\n\n" +
      "```js\ncode <x>\n```\n" });
  return m;
}

check("md: parse, outline, unsafe url refused", () => {
  const m = mdEditor();
  const p = m.preview({ nowMs: 0 });
  assert.equal(p.intents[0].type, "md-preview");
  assert.equal(IntentRegistry.validateIntent(
    p.intents[0]).ok, true);
  assert.deepEqual(p.outline.map(o => o.slug),
    ["hello-world"]);
  assert.deepEqual(p.frontmatter,
    [{ key: "title", value: "Hi" }]);
  assert.deepEqual(p.tasks, { done: 1, total: 2 });
  assert.equal(p.diagnostics.some(
    d => d.code === "unsafe-url"), true);
  const html = m.exportDocument({ format: "html" });
  assert.equal(html.intents[0].type, "md-export");
  assert.equal(html.text.includes("javascript:"),
    false);
  assert.equal(html.text.includes(
    "&lt;x&gt;"), true);
  assert.equal(html.text.includes(
    "<strong>bold</strong>"), true);
  const nav = m.navigate({ slug: "hello-world" });
  assert.equal(nav.intents[0].type, "md-navigate");
  assert.equal(nav.line, 4);
});

check("md: edit ops, task toggle, undo, dirty", () => {
  const m = mdEditor();
  const t = m.edit({ action: "toggle-task",
    line: 8 });
  assert.equal(t.intents[0].type, "md-edit");
  assert.equal(t.dirty, true);
  assert.equal(m.preview({}).tasks.done, 2);
  assert.equal(m.edit({ action: "link", start: 0,
    end: 3, url: "javascript:alert(1)" }).error,
    "unsafe-url");
  assert.equal(m.closeDocument({}).error,
    "unsaved-changes");
  m.edit({ action: "undo" });
  assert.equal(m.preview({}).tasks.done, 1);
  m.edit({ action: "save" });
  assert.equal(m.view().documents[0].dirty, false);
  assert.equal(m.edit({ action: "replace",
    start: 9999, end: 10000, text: "x" }).error,
    "bad-range");
});

check("md: snapshot round-trip, no derived blocks",
  () => {
  const m = mdEditor();
  const snap = JSON.stringify(m.snapshot());
  assert.equal(snap.includes("syncBlock"), false);
  const fresh = MarkdownEditor
    .createMarkdownEditor();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.preview({}).outline[0].slug,
    "hello-world");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.66 regex tester ----------
check("regex: matches, groups, cases, replace", () => {
  const r = RegexTester.createRegexTester();
  const set = r.setPattern({
    pattern: "(?<word>[a-z]+)([0-9]+)", flags: "i",
    subject: "abc123 def45" });
  assert.equal(set.intents[0].type, "regex-pattern");
  assert.deepEqual(set.groupNames, ["word"]);
  r.caseAction({ id: "hits", subject: "x1",
    expect: "match" });
  r.caseAction({ id: "miss", subject: "---",
    expect: "no-match" });
  const t = r.test({ nowMs: 0 });
  assert.equal(t.intents[0].type, "regex-test");
  assert.equal(IntentRegistry.validateIntent(
    t.intents[0]).ok, true);
  assert.equal(t.matches.length, 2);
  assert.deepEqual(t.matches[0].groups,
    ["abc", "123"]);
  assert.equal(t.matches[0].named.word, "abc");
  assert.equal(t.casesPassed, 2);
  const rep = r.replace({
    replacement: "$<word>-$2" });
  assert.equal(rep.intents[0].type, "regex-replace");
  assert.equal(rep.text, "abc-123 def-45");
  assert.equal(r.replace({ replacement: "$9" })
    .error, "unknown-group:9");
});

check("regex: catastrophic shapes refused by name",
  () => {
  const r = RegexTester.createRegexTester();
  for (const p of ["(a+)+$", "(.*)*", "(a|ab)+",
      ".*.*", "(a)\\1"]) {
    const res = r.setPattern({ pattern: p });
    assert.equal(res.ok, false, p);
    assert.equal(res.error.indexOf("dangerous-"),
      0, p + " " + res.error);
    assert.equal(res.intents[0].type,
      "regex-invalid");
  }
  assert.equal(r.view().stats.refusals, 5);
  assert.equal(r.setPattern({ pattern: "[a-" })
    .error, "bad-pattern");
  assert.equal(r.setPattern({ pattern: "a",
    flags: "g" }).error, "bad-flags");
});

check("regex: library, export, snapshot no subject",
  () => {
  const r = RegexTester.createRegexTester();
  r.setPattern({ pattern: "\\d{4}-\\d{2}",
    subject: "secret-subject 2026-12" });
  r.libraryAction({ action: "save", id: "date",
    label: "Date" });
  const out = r.exportLiteral({ target: "python" });
  assert.equal(out.intents[0].type, "regex-export");
  assert.equal(out.text.includes("re.compile"),
    true);
  const snap = JSON.stringify(r.snapshot());
  assert.equal(snap.includes("secret-subject"),
    false);
  const fresh = RegexTester.createRegexTester();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().library.length, 1);
  assert.equal(fresh.view().subjectLength, 0);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.67 JSON/XML editor ----------
check("data: JSON tree, query, edit, validate", () => {
  const j = JsonXmlEditor.createJsonXmlEditor();
  const open = j.openDocument({ id: "cfg",
    format: "json",
    text: JSON.stringify({ name: "tok",
      items: [{ id: 1 }, { id: 2 }] }) });
  assert.equal(open.intents[0].type,
    "data-document");
  assert.equal(open.tree.some(
    r => r.path === "$.items[1].id"), true);
  const q = j.query({ query: "$..id" });
  assert.equal(q.intents[0].type, "data-query");
  assert.deepEqual(q.results.map(r => r.value),
    [1, 2]);
  const e = j.edit({ action: "set",
    path: "$.name", value: "tok-ui" });
  assert.equal(e.intents[0].type, "data-edit");
  assert.equal(e.dirty, true);
  const v = j.validate({ schema: {
    required: ["name", "missing"],
    properties: { name: { kind: "string" } } } });
  assert.equal(v.intents[0].type, "data-validate");
  assert.equal(v.valid, false);
  assert.equal(v.errors[0].path, "$.missing");
  assert.equal(j.openDocument({ id: "dup",
    format: "json", text: '{"a":1,"a":2}' }).error,
    "duplicate-key:a");
});

check("data: XML query, convert, XXE refused", () => {
  const x = JsonXmlEditor.createJsonXmlEditor();
  x.openDocument({ id: "doc", format: "xml",
    text: "<root version=\"1\">" +
      "<item id=\"a\">one &amp; two</item>" +
      "<item id=\"b\">three</item></root>" });
  const q = x.query({
    query: "/root/item[@id='b']/text()" });
  assert.deepEqual(q.results,
    [{ path: "/root/item[2]/text()",
      value: "three" }]);
  assert.equal(x.query({ query: "//item" })
    .results.length, 2);
  const conv = x.format({ action: "convert" });
  assert.equal(conv.intents[0].type, "data-format");
  assert.equal(conv.text.includes('"@version"'),
    true);
  const xxe = x.openDocument({ id: "xxe",
    format: "xml",
    text: "<!DOCTYPE r [<!ENTITY x SYSTEM " +
      "\"file:///etc/passwd\">]><r>&x;</r>" });
  assert.equal(xxe.ok, false);
  assert.equal(xxe.error, "doctype-entity-refused");
  assert.equal(xxe.intents[0].type, "data-invalid");
  assert.equal(x.openDocument({ id: "mm",
    format: "xml", text: "<a><b></a>" }).error,
    "mismatched-tag:a-for-b");
});

check("data: format apply, snapshot round-trip",
  () => {
  const j = JsonXmlEditor.createJsonXmlEditor();
  j.openDocument({ id: "cfg", format: "json",
    text: '{"b":1,"a":2}' });
  const f = j.format({ action: "pretty",
    sortKeys: true, apply: true });
  assert.equal(f.applied, true);
  assert.equal(f.text.indexOf('"a"') <
    f.text.indexOf('"b"'), true);
  const snap = JSON.stringify(j.snapshot());
  const fresh = JsonXmlEditor
    .createJsonXmlEditor();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.query({ query: "$.a" })
    .results[0].value, 2);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.68 diff/merge editor ----------
check("diff: hunks, word pairing, navigate", () => {
  const d = DiffMergeEditor
    .createDiffMergeEditor();
  const c = d.compare({
    left: { label: "a.txt",
      text: "one\ntwo words\nthree\n" },
    right: { label: "b.txt",
      text: "one\ntwo terms\nthree\nfour\n" },
    options: { context: 1 } });
  assert.equal(c.intents[0].type, "diff-compare");
  assert.equal(IntentRegistry.validateIntent(
    c.intents[0]).ok, true);
  assert.deepEqual(c.stats,
    { adds: 2, dels: 1, same: 2 });
  const del = c.hunks[0].lines.find(
    l => l.kind === "del");
  assert.equal(del.words.some(
    w => w.kind === "del" && w.text === "words"),
    true);
  const nav = d.navigate({ action: "goto",
    index: 0 });
  assert.equal(nav.intents[0].type, "diff-hunk");
  assert.equal(d.compare({
    options: { ignoreCase: true } }).stats.dels,
    1);
});

check("diff: patch export, strict apply refused",
  () => {
  const d = DiffMergeEditor
    .createDiffMergeEditor();
  d.compare({
    left: { label: "a.txt", text: "one\ntwo\n" },
    right: { label: "b.txt",
      text: "one\nTWO\nthree\n" } });
  const p = d.exportPatch({});
  assert.equal(p.intents[0].type, "diff-export");
  assert.equal(p.text.includes("@@ -1,2 +1,3 @@"),
    true);
  const applied = d.applyPatch({ patch: p.text,
    text: "one\ntwo\n" });
  assert.equal(applied.intents[0].type,
    "diff-apply");
  assert.equal(applied.text, "one\nTWO\nthree\n");
  const drift = d.applyPatch({ patch: p.text,
    text: "one\nCHANGED\n" });
  assert.equal(drift.ok, false);
  assert.equal(drift.error, "patch-context:1");
  assert.equal(drift.intents[0].type,
    "diff-invalid");
});

check("diff: three-way merge, conflict, snapshot",
  () => {
  const d = DiffMergeEditor
    .createDiffMergeEditor();
  const clean = d.merge({
    base: { label: "base", text: "a\nb\nc\nd\ne\n" },
    ours: { label: "ours",
      text: "a\nB-ours\nc\nd\ne\n" },
    theirs: { label: "theirs",
      text: "a\nb\nc\nD-theirs\ne\n" },
    resetResolutions: true });
  assert.equal(clean.intents[0].type, "diff-merge");
  assert.equal(clean.clean, true);
  assert.equal(clean.text,
    "a\nB-ours\nc\nD-theirs\ne\n");
  const clash = d.merge({
    theirs: { label: "theirs",
      text: "a\nB-theirs\nc\nd\ne\n" },
    resetResolutions: true });
  assert.equal(clash.conflicts.length, 1);
  assert.equal(clash.text.includes(
    "<<<<<<< ours"), true);
  const res = d.resolve({
    conflictId: "conflict-1", choice: "theirs" });
  assert.equal(res.intents[0].type, "diff-resolve");
  assert.equal(res.text, "a\nB-theirs\nc\nd\ne\n");
  const snap = JSON.stringify(d.snapshot());
  assert.equal(snap.includes("aStart"), false);
  const fresh = DiffMergeEditor
    .createDiffMergeEditor();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.merge({}).unresolved, 0);
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.69 hex editor ----------
check("hex: open, rows, search, inspect", () => {
  const h = HexEditor.createHexEditor();
  const open = h.openDocument({ id: "fw",
    name: "fw.bin", text: "Hello tok tok" });
  assert.equal(open.intents[0].type, "hex-open");
  assert.equal(IntentRegistry.validateIntent(
    open.intents[0]).ok, true);
  const rows = h.rows({ count: 1 });
  assert.equal(rows.rows[0].cells[0], "48");
  assert.equal(rows.rows[0].ascii.startsWith(
    "Hello"), true);
  const found = h.search({ text: "tok" });
  assert.equal(found.intents[0].type, "hex-search");
  assert.deepEqual(found.hits, [6, 10]);
  const ins = h.inspect({ offset: 0 });
  assert.equal(ins.intents[0].type, "hex-inspect");
  assert.equal(ins.values.u8, 72);
  assert.equal(ins.values.u16be, 18533);
  assert.equal(ins.strings[0].text,
    "Hello tok tok");
  assert.equal(h.openDocument({ id: "bad",
    hex: "abc" }).error, "odd-hex-length");
  assert.equal(h.openDocument({ id: "bad2",
    bytes: [256] }).error, "bad-byte:0");
});

check("hex: edit guards, undo/redo, bookmark", () => {
  const h = HexEditor.createHexEditor();
  h.openDocument({ id: "a", bytes: [1, 2, 3, 4] });
  assert.equal(h.edit({ action: "insert",
    offset: 1, bytes: [9] }).error,
    "resize-refused");
  assert.equal(h.edit({ action: "overwrite",
    offset: 3, bytes: [9, 9] }).error,
    "overwrite-past-eof");
  const e = h.edit({ action: "overwrite",
    offset: 1, hex: "ff" });
  assert.equal(e.intents[0].type, "hex-edit");
  assert.equal(e.document.dirty, true);
  h.edit({ action: "xor", offset: 0, length: 4,
    value: 255 });
  assert.equal(h.exportDocument({ format: "hex" })
    .text, "fe00fcfb");
  h.edit({ action: "undo" });
  assert.equal(h.exportDocument({ format: "hex" })
    .text, "01ff0304");
  h.edit({ action: "redo" });
  assert.equal(h.exportDocument({ format: "hex" })
    .text, "fe00fcfb");
  h.edit({ action: "bookmark", offset: 2,
    label: "mid" });
  assert.equal(h.view().documents[0]
    .bookmarks[0].label, "mid");
  const r = HexEditor.createHexEditor();
  r.openDocument({ id: "r", text: "ab",
    allowResize: true });
  r.edit({ action: "insert", offset: 1,
    text: "X" });
  assert.equal(r.exportDocument({ format: "hex" })
    .text, "615862");
});

check("hex: export formats, snapshot round-trip",
  () => {
  const h = HexEditor.createHexEditor();
  h.openDocument({ id: "a", text: "Hello" });
  const dump = h.exportDocument({});
  assert.equal(dump.intents[0].type, "hex-export");
  assert.equal(dump.text.includes("|Hello|"), true);
  assert.equal(h.exportDocument(
    { format: "base64" }).text, "SGVsbG8=");
  assert.equal(h.exportDocument(
    { format: "c-array" }).text
    .includes("0x48"), true);
  assert.equal(h.exportDocument(
    { format: "nope" }).error, "bad-format");
  const snap = JSON.stringify(h.snapshot());
  assert.equal(snap.includes("ascii"), false);
  const fresh = HexEditor.createHexEditor();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.search({ text: "ell" })
    .hits[0], 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.70 archive manager ----------
check("archive: unsafe flagged, plan refuses", () => {
  const a = ArchiveManager.createArchiveManager();
  const open = a.openArchive({ id: "z",
    name: "z.zip", format: "zip", entries: [
      { path: "docs/a.txt", size: 100,
        compressedSize: 40, crc: "0123abcd" },
      { path: "../evil.txt", size: 10 },
      { path: "/abs.txt", size: 10 },
      { path: "link", kind: "symlink", size: 0,
        linkTarget: "../../etc/passwd" },
      { path: "docs/a.txt", size: 5 }] });
  assert.equal(open.intents[0].type,
    "archive-open");
  assert.equal(open.archive.unsafe, 4);
  const plan = a.planExtract({
    destination: "/tmp/out" });
  assert.equal(plan.intents[0].type,
    "archive-plan");
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.refused.length, 4);
  assert.equal(plan.refused[0].reason,
    "traversal");
  assert.equal(a.planExtract({
    destination: "/" }).error,
    "bad-destination");
  assert.equal(a.openArchive({ id: "s",
    format: "zip", entries: [],
    password: "hunter2" }).error,
    "secret-refused");
});

check("archive: extract job, confirm, progress",
  () => {
  const a = ArchiveManager.createArchiveManager();
  a.openArchive({ id: "z", format: "zip",
    entries: [{ path: "a.txt", size: 100,
      compressedSize: 50, crc: "0123abcd" }] });
  a.planExtract({ destination: "out",
    overwrite: "replace" });
  assert.equal(a.extract({ action: "start" })
    .error, "confirm-required");
  const start = a.extract({ action: "start",
    confirm: true });
  assert.equal(start.intents[0].type,
    "archive-extract");
  assert.equal(start.job.state, "running");
  a.extract({ action: "progress",
    doneBytes: 40, doneEntries: 0 });
  assert.equal(a.extract({ action: "progress",
    doneBytes: 10 }).error,
    "progress-regressed");
  const done = a.extract({ action: "complete" });
  assert.equal(done.job.doneBytes, 100);
  const enc = ArchiveManager
    .createArchiveManager();
  enc.openArchive({ id: "e", format: "7z",
    entries: [{ path: "s.txt", size: 10,
      encrypted: true }] });
  assert.equal(enc.planExtract({
    destination: "out" }).error,
    "password-ref-required");
  assert.equal(enc.planExtract({
    destination: "out",
    passwordRef: "vault-1" }).ok, true);
});

check("archive: create plan, verify, snapshot",
  () => {
  const a = ArchiveManager.createArchiveManager();
  a.openArchive({ id: "z", format: "zip",
    entries: [{ path: "big.bin", size: 1000000,
      compressedSize: 1000, crc: "0123abcd" }] });
  const v = a.verify({});
  assert.equal(v.intents[0].type,
    "archive-verify");
  assert.equal(v.valid, false);
  assert.equal(v.problems[0].code, "ratio-guard");
  assert.equal(a.planExtract({
    destination: "out" }).error, "ratio-guard");
  const create = a.planCreate({
    name: "backup.tar.gz", format: "tar.gz",
    level: 6, sources: [
      { path: "src/a.js", size: 1000 },
      { path: "src/a.log", size: 500 },
      { path: "build/x.o", size: 2000 }],
    exclude: ["*.log", "build/*"] });
  assert.equal(create.intents[0].type,
    "archive-create");
  assert.equal(create.included.length, 1);
  assert.equal(create.estimate, true);
  assert.equal(create.estimatedBytes, 390);
  assert.equal(a.planCreate({ name: "x.tar",
    format: "tar", encrypted: true,
    passwordRef: "v",
    sources: [{ path: "a", size: 1 }] }).error,
    "format-cannot-encrypt");
  const snap = JSON.stringify(a.snapshot());
  assert.equal(snap.includes("running"), false);
  const fresh = ArchiveManager
    .createArchiveManager();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().job.state, "idle");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.71 disk image / ISO ----------
check("disk: open, partition problems, free", () => {
  const d = DiskImageModel.createDiskImageModel();
  const open = d.openImage({ id: "img",
    name: "disk.img", format: "raw",
    sizeBytes: 67108864, sectorSize: 512,
    scheme: "gpt", partitions: [
      { id: "esp", number: 1, startSector: 2048,
        sectors: 4096, fs: "efi",
        flags: ["esp", "boot"] },
      { id: "root", number: 2, startSector: 6144,
        sectors: 65536, fs: "ext4",
        usedBytes: 1048576 }] });
  assert.equal(open.intents[0].type, "disk-open");
  assert.equal(open.problems.length, 0);
  const free = d.freeSpace({});
  assert.equal(free.totalFreeBytes > 0, true);
  const bad = DiskImageModel
    .createDiskImageModel();
  const clash = bad.openImage({ id: "b",
    format: "raw", sizeBytes: 16777216,
    sectorSize: 512, partitions: [
      { id: "p1", startSector: 2048,
        sectors: 8192, fs: "ext4" },
      { id: "p2", startSector: 4096,
        sectors: 8192, fs: "ext4" }] });
  assert.equal(clash.problems.some(
    p => p.code === "partition-overlap"), true);
});

check("disk: partition plans are dry-run gated",
  () => {
  const d = DiskImageModel.createDiskImageModel();
  d.openImage({ id: "img", format: "raw",
    sizeBytes: 67108864, sectorSize: 512,
    scheme: "gpt", partitions: [
      { id: "esp", number: 1, startSector: 2048,
        sectors: 4096, fs: "efi",
        flags: ["esp"] },
      { id: "root", number: 2, startSector: 6144,
        sectors: 32768, fs: "ext4",
        usedBytes: 8388608 }] });
  const create = d.planPartition({
    action: "create", sizeBytes: 8388608,
    fs: "btrfs", label: "data" });
  assert.equal(create.intents[0].type,
    "disk-partition");
  assert.equal(create.dryRun, true);
  assert.equal(create.steps[0].startBytes %
    1048576, 0);
  assert.equal(d.planPartition({ action: "delete",
    partitionId: "esp" }).error,
    "protected-partition");
  assert.equal(d.planPartition({ action: "resize",
    partitionId: "root",
    sizeBytes: 1048576 }).error,
    "shrink-below-used");
  const del = d.planPartition({ action: "delete",
    partitionId: "root" });
  assert.equal(del.destructive, true);
  assert.equal(del.requiresConfirm, true);
  assert.equal(d.view().images[0].partitions, 2);
});

check("disk: ISO mount/burn guards, snapshot", () => {
  const d = DiskImageModel.createDiskImageModel();
  d.openImage({ id: "iso", name: "live.iso",
    format: "iso", sizeBytes: 10485760,
    label: "TOK_LIVE", bootable: true,
    bootCatalog: true,
    checksum: "0123456789abcdef",
    files: [{ path: "boot/vmlinuz",
      size: 1000000 }] });
  assert.equal(d.mount({ mountPoint: "/mnt/iso",
    readOnly: false }).error, "iso-read-only");
  const m = d.mount({ mountPoint: "/mnt/iso" });
  assert.equal(m.intents[0].type, "disk-mount");
  assert.equal(m.readOnly, true);
  assert.equal(d.burn({ action: "plan",
    target: { id: "usb", capacityBytes: 1 } })
    .error, "image-mounted");
  d.mount({ action: "unmount" });
  assert.equal(d.burn({ action: "plan",
    target: { id: "sys", system: true,
      capacityBytes: 999999999 } }).error,
    "system-target-refused");
  assert.equal(d.burn({ action: "plan",
    target: { id: "usb",
      capacityBytes: 1000 } }).error,
    "target-too-small");
  const plan = d.burn({ action: "plan",
    target: { id: "usb",
      capacityBytes: 16777216 } });
  assert.equal(plan.intents[0].type, "disk-burn");
  assert.equal(d.burn({ action: "start",
    target: { id: "usb",
      capacityBytes: 16777216 } }).error,
    "confirm-required");
  d.burn({ action: "start", confirm: true,
    target: { id: "usb",
      capacityBytes: 16777216 } });
  d.burn({ action: "progress",
    doneBytes: 5000000 });
  assert.equal(d.burn({ action: "progress",
    doneBytes: 1 }).error, "progress-regressed");
  assert.equal(d.burn({ action: "complete",
    checksum: "ffffffffffffffff" }).error,
    "checksum-mismatch");
  const v = d.verify({
    checksum: "0123456789abcdef" });
  assert.equal(v.intents[0].type, "disk-verify");
  assert.equal(v.valid, true);
  const snap = JSON.stringify(d.snapshot());
  assert.equal(snap.includes("mountPoint"), false);
  const fresh = DiskImageModel
    .createDiskImageModel();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().images[0].mounted,
    false);
  assert.equal(fresh.view().job.state, "idle");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.72 font/icon assets ----------
check("asset: library, duplicates, inspect font",
  () => {
  const a = FontIconAssetManager
    .createFontIconAssetManager();
  const add = a.library({ action: "add-font",
    font: { family: "Tok Mono", weight: 400,
      format: "ttf", license: "ofl-1.1",
      monospace: true, sizeBytes: 100000,
      coverage: [[32, 126]] } });
  assert.equal(add.intents[0].type,
    "asset-library");
  assert.equal(a.library({ action: "add-font",
    font: { family: "Tok Mono", weight: 400,
      format: "ttf" } }).error, "duplicate-font");
  a.library({ action: "add-font", font: {
    family: "Fallback Sans", weight: 400,
    format: "otf", license: "mit",
    coverage: [[32, 255]] } });
  const ins = a.inspect({ id: "tok-mono-400-normal",
    sample: "Azé" });
  assert.equal(ins.intents[0].type,
    "asset-inspect");
  assert.equal(ins.preview.missing.length, 1);
  assert.equal(ins.preview.missing[0].codepoint,
    233);
  assert.deepEqual(
    ins.preview.missing[0].fallback,
    ["Fallback Sans"]);
  assert.equal(a.inspect({ id: "nope" }).error,
    "unknown-asset");
});

check("asset: icon inspect, install plan", () => {
  const a = FontIconAssetManager
    .createFontIconAssetManager();
  a.library({ action: "add-icon", icon: {
    theme: "Bright Cool", name: "folder-open",
    category: "places", format: "png",
    sizes: [16, 32, 64], style: "full-color",
    license: "gpl-3.0-or-later",
    sizeBytes: 5000 } });
  a.library({ action: "add-icon", icon: {
    theme: "Bright Cool", name: "audio-volume",
    category: "status", format: "svg",
    style: "symbolic", variants: ["dark"],
    license: "gpl-3.0-or-later" } });
  const ins = a.inspect({ kind: "icon",
    id: "bright-cool/folder-open", size: 24 });
  assert.equal(ins.preview.pickedSize, 32);
  assert.equal(ins.preview.exact, false);
  const sym = a.inspect({ kind: "icon",
    id: "bright-cool/audio-volume", size: 16,
    scheme: "light" });
  assert.equal(sym.preview.variant, "dark");
  assert.equal(a.installPlan({ scope: "system" })
    .error, "confirm-required");
  const plan = a.installPlan({ scope: "user" });
  assert.equal(plan.intents[0].type,
    "asset-install");
  assert.equal(plan.dryRun, true);
  assert.equal(plan.steps[plan.steps.length - 1]
    .op, "refresh-cache");
});

check("asset: export excludes, audit, snapshot",
  () => {
  const a = FontIconAssetManager
    .createFontIconAssetManager();
  a.library({ action: "add-font", font: {
    family: "Tok Mono", format: "woff2",
    license: "ofl-1.1", coverage: [[32, 126]] } });
  a.library({ action: "add-font", font: {
    family: "Secret Serif", format: "ttf",
    license: "proprietary",
    coverage: [[65, 90]] } });
  a.library({ action: "add-icon", icon: {
    theme: "Bright Cool", name: "Bad_Name",
    format: "png", sizes: [16],
    license: "unknown" } });
  const css = a.exportAssets({ format: "css" });
  assert.equal(css.intents[0].type, "asset-export");
  assert.equal(css.text.includes("Tok Mono"), true);
  assert.equal(css.text.includes("Secret"), false);
  assert.equal(css.excluded.length, 2);
  const audit = a.audit({});
  assert.equal(audit.intents[0].type, "asset-audit");
  const codes = audit.findings.map(f => f.code);
  assert.equal(codes.includes("unknown-license"),
    true);
  assert.equal(codes.includes("name-not-kebab"),
    true);
  assert.equal(codes.some(
    c => c.startsWith("missing-sizes:")), true);
  assert.equal(codes.includes("basic-latin-gap"),
    true);
  const snap = JSON.stringify(a.snapshot());
  assert.equal(snap.includes("findings"), false);
  const fresh = FontIconAssetManager
    .createFontIconAssetManager();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().fonts.length, 2);
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.73 calculator/converter ----------
check("calc: parser, functions, domain refusals",
  () => {
  const c = CalculatorConverter
    .createCalculatorConverter();
  const r = c.evaluate({ expression: "2+3*4^2" });
  assert.equal(r.intents[0].type, "calc-evaluate");
  assert.equal(r.value, 50);
  assert.equal(c.evaluate({
    expression: "sin(90)+sqrt(16)+3!" }).value, 11);
  assert.equal(c.evaluate({
    expression: "2pi" }).display.startsWith("6.283"),
    true);
  assert.equal(c.evaluate({ expression: "ans+1" })
    .value > 7, true);
  assert.equal(c.evaluate({ expression: "1/0" })
    .error, "divide-by-zero");
  assert.equal(c.evaluate({ expression: "sqrt(-1)" })
    .error, "domain:sqrt");
  assert.equal(c.evaluate({ expression: "171!" })
    .error, "domain:factorial");
  assert.equal(c.evaluate({ expression: "2+" })
    .ok, false);
  assert.equal(c.evaluate({ expression: "eval(1)" })
    .error, "unknown-function:eval");
  assert.equal(c.evaluate({
    expression: "(".repeat(40) + "1" +
      ")".repeat(40) }).error, "too-deep");
});

check("calc: converter units, temp, base, currency",
  () => {
  const c = CalculatorConverter
    .createCalculatorConverter();
  assert.equal(c.convert({ value: 1, from: "mile",
    to: "km" }).display.startsWith("1.609"), true);
  assert.equal(c.convert({ value: 100,
    from: "celsius", to: "fahrenheit" }).value, 212);
  assert.equal(c.convert({ value: -300,
    from: "celsius", to: "kelvin" }).error,
    "below-absolute-zero");
  assert.equal(c.convert({ value: 1, from: "kg",
    to: "liter" }).error,
    "category-mismatch:mass/volume");
  const base = c.convert({ kind: "base", text: "ff",
    fromBase: 16, toBase: 2 });
  assert.equal(base.intents[0].type, "calc-convert");
  assert.equal(base.display, "11111111");
  assert.equal(c.convert({ kind: "currency",
    value: 10, from: "USD", to: "EUR", nowMs: 0 })
    .error, "stale-rates");
  c.memoryOp({ action: "set-rates", base: "USD",
    rates: { EUR: 0.9 }, atMs: 0 });
  assert.equal(c.convert({ kind: "currency",
    value: 10, from: "USD", to: "EUR", nowMs: 1000 })
    .value, 9);
  assert.equal(c.convert({ kind: "currency",
    value: 10, from: "USD", to: "GBP", nowMs: 1000 })
    .error, "missing-rate:GBP");
});

check("calc: memory, history, export, snapshot",
  () => {
  const c = CalculatorConverter
    .createCalculatorConverter();
  c.evaluate({ expression: "6*7" });
  const mem = c.memoryOp({ action: "store",
    name: "answer" });
  assert.equal(mem.intents[0].type, "calc-memory");
  assert.equal(c.evaluate({
    expression: "answer+1" }).value, 43);
  assert.equal(c.memoryOp({ action: "store",
    name: "pi" }).error, "bad-register");
  c.memoryOp({ action: "add-unit", unit: "smoot",
    category: "length", factor: 1.7018 });
  assert.equal(c.convert({ value: 1, from: "smoot",
    to: "m" }).value, 1.7018);
  const hist = c.historyOp({ action: "list" });
  assert.equal(hist.intents[0].type, "calc-history");
  assert.equal(c.historyOp({ action: "clear" })
    .error, "confirm-required");
  const tape = c.exportTape({ format: "text" });
  assert.equal(tape.intents[0].type, "calc-export");
  assert.equal(tape.text.includes("6*7 = 42"), true);
  const fresh = CalculatorConverter
    .createCalculatorConverter();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(c.snapshot()))).ok, true);
  assert.equal(fresh.view().registers.answer, 42);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.74 translator/dictionary ----------
check("translate: request seam, placeholders, warnings",
  () => {
  const t = TranslatorDictionary
    .createTranslatorDictionary();
  t.glossaryOp({ action: "add", sourceLang: "en",
    targetLang: "es", source: "file",
    target: "archivo" });
  const req = t.request({
    text: "Open the file, {name}. See https://x.example",
    sourceLang: "en", targetLang: "es", nowMs: 0 });
  assert.equal(req.intents[0].type,
    "translate-request");
  assert.equal(req.detected.script, "latin");
  assert.equal(req.glossary.length, 1);
  const done = t.report({ requestId: req.requestId,
    translated: "Abre el fichero.",
    confidence: 0.4, nowMs: 1 });
  assert.equal(done.intents[0].type,
    "translate-result");
  const codes = done.warnings.map(w => w.code);
  assert.equal(codes.includes("placeholder-lost"),
    true);
  assert.equal(codes.includes("glossary-missed"),
    true);
  assert.equal(codes.includes("low-confidence"),
    true);
  assert.equal(t.request({ text: "hi",
    sourceLang: "en", targetLang: "en" }).error,
    "same-language");
  assert.equal(t.request({ text: "hi",
    sourceLang: "english!", targetLang: "es" })
    .error, "bad-source-lang");
});

check("translate: dictionary packs, lookup ranking",
  () => {
  const t = TranslatorDictionary
    .createTranslatorDictionary();
  const pack = t.dictionary({ action: "add-pack",
    lang: "en", name: "mini", entries: [
      { term: "hello", frequency: 100, senses: [{
        pos: "interjection",
        definition: "a greeting" }] },
      { term: "hell", frequency: 10, senses: [{
        pos: "noun", definition: "underworld" }] },
      { term: "helmet", frequency: 5, senses: [{
        pos: "noun", definition: "head cover" }] }] });
  assert.equal(pack.intents[0].type,
    "dictionary-lookup");
  assert.equal(t.dictionary({ action: "add-pack",
    lang: "en", entries: [{ term: "x", senses: [{
      definition: "y" }] }, { term: "X", senses: [{
      definition: "z" }] }] }).error,
    "duplicate-term:X");
  const exact = t.dictionary({ query: "hello" });
  assert.equal(exact.results[0].match, "exact");
  const prefix = t.dictionary({ query: "hel" });
  assert.equal(prefix.results[0].entry.term,
    "hello"); // frequency breaks prefix ties
  const fuzzy = t.dictionary({ query: "helo" });
  assert.equal(fuzzy.results.some(
    r => r.match === "fuzzy" &&
      r.entry.term === "hello"), true);
});

check("translate: queue timeout, history, snapshot",
  () => {
  const t = TranslatorDictionary
    .createTranslatorDictionary(
      { timeoutMs: 5000 });
  const secret = t.request({ text: "secret words",
    sourceLang: "en", targetLang: "fr",
    sensitive: true, nowMs: 0 });
  t.report({ requestId: secret.requestId,
    translated: "mots secrets", nowMs: 1 });
  assert.equal(t.view().history.length, 0);
  const req = t.request({ text: "good morning",
    sourceLang: "en", targetLang: "fr", nowMs: 0 });
  const ticked = t.tick({ nowMs: 6000 });
  assert.deepEqual(ticked.expired, [req.requestId]);
  assert.equal(t.report({ requestId: req.requestId,
    translated: "bonjour" }).error,
    "unknown-request");
  const req2 = t.request({ text: "thank you",
    sourceLang: "en", targetLang: "fr", nowMs: 0 });
  t.report({ requestId: req2.requestId,
    action: "fail", retry: true, nowMs: 1 });
  assert.equal(t.view().pending[0].attempts, 2);
  const hist = t.historyOp({ action: "list" });
  assert.equal(hist.intents[0].type,
    "translate-history");
  const gloss = t.glossaryOp({ action: "export",
    format: "tsv" });
  assert.equal(gloss.intents[0].type,
    "translate-glossary");
  const snap = JSON.stringify(t.snapshot());
  assert.equal(snap.includes("thank you"), false);
  const fresh = TranslatorDictionary
    .createTranslatorDictionary();
  assert.equal(fresh.restore(JSON.parse(snap)).ok,
    true);
  assert.equal(fresh.view().pending.length, 0);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.75 QR / barcode ----------
check("code: QR payloads, capacity, render plan",
  () => {
  const q = QrBarcode.createQrBarcode();
  const wifi = q.encode({ kind: "wifi",
    ssid: "Home;Net", security: "WPA",
    password: "hunter2hunter" });
  assert.equal(wifi.intents[0].type, "code-encode");
  assert.equal(wifi.payload.includes("Home\\;Net"),
    true);
  assert.equal(JSON.stringify(wifi.intents)
    .includes("hunter2"), false);
  assert.equal(q.encode({ kind: "wifi", ssid: "x",
    security: "WPA", password: "short" }).error,
    "password-too-short");
  assert.equal(q.encode({ kind: "otpauth",
    label: "a", secret: "JBSWY3DP" }).error,
    "secret-refused-vault-ref");
  const num = q.encode({ kind: "text",
    text: "1234567890", errorCorrection: "H" });
  assert.equal(num.mode, "numeric");
  assert.equal(num.version, 1);
  assert.equal(num.modules, 21);
  const dim = q.encode({ kind: "url",
    url: "http://example.com", foreground: "#eeeeee",
    background: "#ffffff", quietZone: 1 });
  assert.equal(dim.warnings.includes("insecure-http"),
    true);
  assert.equal(dim.warnings.includes("low-contrast"),
    true);
  assert.equal(dim.warnings.includes(
    "quiet-zone-small"), true);
  assert.equal(q.encode({ kind: "text",
    text: "x".repeat(300) }).error,
    "payload-exceeds-qr-v10-M");
});

check("code: check digits, bars, validate",
  () => {
  const q = QrBarcode.createQrBarcode();
  const done = q.validate({ symbology: "ean13",
    code: "590123412345" });
  assert.equal(done.intents[0].type, "code-validate");
  assert.equal(done.completeWith, "5901234123457");
  const enc = q.encode({ symbology: "ean13",
    code: "5901234123457" });
  assert.equal(enc.bars.length, 95);
  assert.equal(enc.bars.startsWith("101"), true);
  assert.equal(q.encode({ symbology: "ean13",
    code: "5901234123458" }).ok, false);
  const upc = q.validate({ symbology: "upca",
    code: "036000291452" });
  assert.equal(upc.check.valid, true);
  assert.equal(upc.check.normalized, "0036000291452");
  const isbn = q.validate({ symbology: "isbn10",
    code: "0306406152" });
  assert.equal(isbn.check.valid, true);
  assert.equal(isbn.check.normalized,
    "9780306406157");
  const c39 = q.validate({ symbology: "code39",
    code: "CODE39" });
  assert.equal(c39.check.valid, true);
  assert.equal(c39.check.checkDigit, "W");
});

check("code: decode, redacted history, export",
  () => {
  const q = QrBarcode.createQrBarcode();
  const dec = q.decode({ symbology: "qr",
    payload: "WIFI:T:nopass;S:Cafe;;",
    confidence: 0.9 });
  assert.equal(dec.intents[0].type, "code-decode");
  assert.equal(dec.parsed.ssid, "Cafe");
  assert.equal(dec.warnings.includes("open-wifi"),
    true);
  q.encode({ kind: "wifi", ssid: "Home",
    security: "WPA", password: "hunter2hunter" });
  const hist = q.historyOp({ action: "list" });
  assert.equal(hist.intents[0].type, "code-history");
  assert.equal(JSON.stringify(hist.entries)
    .includes("hunter2"), false);
  assert.equal(JSON.stringify(q.snapshot())
    .includes("hunter2"), false);
  assert.equal(q.exportCode({ format: "text" })
    .error, "confirm-required");
  q.encode({ symbology: "upca", code: "036000291452" });
  const svg = q.exportCode({ format: "svg-bars" });
  assert.equal(svg.intents[0].type, "code-export");
  assert.equal(svg.text.startsWith("<svg"), true);
  const fresh = QrBarcode.createQrBarcode();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(q.snapshot()))).ok, true);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.76 clipboard OCR queue ----------
check("ocr: enqueue, dedupe, dispatch plan",
  () => {
  const o = ClipboardOcrQueue
    .createClipboardOcrQueue({ maxConcurrent: 1 });
  assert.equal(o.enqueue({ source: "clipboard-image",
    ref: "clip:1", sensitive: true }).error,
    "sensitive-refused");
  const a = o.enqueue({ source: "clipboard-image",
    ref: "clip:1", width: 400, height: 300,
    contentHash: "0123456789abcdef", priority: 1,
    nowMs: 0 });
  assert.equal(a.intents[0].type, "ocr-enqueue");
  const dup = o.enqueue({ source: "screenshot",
    ref: "shot:2",
    contentHash: "0123456789abcdef", nowMs: 1 });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.jobId, a.jobId);
  o.enqueue({ source: "pdf-page", ref: "doc.pdf",
    page: 3, priority: 5, nowMs: 2 });
  const started = o.dispatch({ nowMs: 3 });
  assert.equal(started.intents[0].type,
    "ocr-dispatch");
  assert.equal(started.started.length, 1);
  assert.equal(started.started[0].source, "pdf-page");
  assert.equal(o.enqueue({ source: "file",
    ref: "x", mime: "image/gif" }).error, "bad-mime");
});

check("ocr: report, entities, cleanup, redaction",
  () => {
  const o = ClipboardOcrQueue
    .createClipboardOcrQueue();
  const a = o.enqueue({ source: "screenshot",
    ref: "shot:1", width: 800, height: 600,
    nowMs: 0 });
  o.dispatch({ nowMs: 1 });
  assert.equal(o.report({ jobId: a.jobId,
    action: "progress", progressPermille: 500 })
    .state, "running");
  assert.equal(o.report({ jobId: a.jobId,
    action: "progress", progressPermille: 100 })
    .error, "progress-regressed");
  const done = o.report({ jobId: a.jobId,
    text: "Informa-\ntion for a@b.example\n" +
      "call +1 555 123 4567, total $42.50",
    confidence: 0.9,
    blocks: [{ text: "line", confidence: 0.4,
      bbox: { x: 0, y: 0, w: 100, h: 20 } }] });
  assert.equal(done.intents[0].type, "ocr-complete");
  assert.equal(done.entities.emails[0],
    "a@b.example");
  assert.equal(done.entities.amounts[0], "$42.50");
  assert.equal(done.warnings.some(
    w => w.startsWith("low-confidence-blocks")),
    true);
  const out = o.exportText({ jobId: a.jobId,
    format: "text", redact: ["email", "phone"] });
  assert.equal(out.intents[0].type, "ocr-export");
  assert.equal(out.text.includes("Information"),
    true);
  assert.equal(out.text.includes("a@b.example"),
    false);
  assert.equal(out.text.includes("[phone]"), true);
});

check("ocr: retry backoff, timeout, snapshot privacy",
  () => {
  const o = ClipboardOcrQueue
    .createClipboardOcrQueue(
      { maxConcurrent: 2, timeoutMs: 10000 });
  const a = o.enqueue({ source: "clipboard-image",
    ref: "clip:9", nowMs: 0 });
  const b = o.enqueue({ source: "file",
    ref: "keep.png", keepText: true, nowMs: 0 });
  o.dispatch({ nowMs: 0 });
  const failed = o.report({ jobId: a.jobId,
    action: "fail", retry: true, error: "blurry",
    nowMs: 1000 });
  assert.equal(failed.state, "queued");
  assert.equal(failed.notBeforeMs, 6000);
  assert.equal(o.dispatch({ nowMs: 2000 })
    .started.length, 0);
  o.report({ jobId: b.jobId, text: "kept text",
    confidence: 0.95 });
  const ticked = o.queueOp({ action: "tick",
    nowMs: 20000 });
  assert.equal(ticked.intents[0].type, "ocr-queue");
  const snap = JSON.stringify(o.snapshot());
  assert.equal(snap.includes("kept text"), true);
  const fresh = ClipboardOcrQueue
    .createClipboardOcrQueue();
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(fresh.restore(null).ok, false);
  // Non-keepText done job: text gone, named.
  const o2 = ClipboardOcrQueue
    .createClipboardOcrQueue();
  const c = o2.enqueue({ source: "camera",
    ref: "cam:1", nowMs: 0 });
  o2.dispatch({ nowMs: 0 });
  o2.report({ jobId: c.jobId, text: "private words",
    confidence: 0.9 });
  const snap2 = JSON.stringify(o2.snapshot());
  assert.equal(snap2.includes("private words"),
    false);
  const fresh2 = ClipboardOcrQueue
    .createClipboardOcrQueue();
  assert.equal(fresh2.restore(JSON.parse(snap2))
    .needsReextract, 1);
});


// ---------- 0.99.77 RSS / feed reader ----------
check("feed: subscribe, secret refusal, refresh plan",
  () => {
  const f = RssFeedReader.createRssFeedReader();
  assert.equal(f.subscribe({
    url: "https://user:pass@example.com/feed" })
    .error, "url-credentials-refused");
  assert.equal(f.subscribe({
    url: "https://example.com/feed?token=abc" })
    .error, "url-secret-refused");
  const a = f.subscribe({
    url: "https://Example.com/feed/?utm_source=x",
    title: "Example", folder: "Tech", nowMs: 0 });
  assert.equal(a.intents[0].type, "feed-subscribe");
  assert.equal(a.feed.url, "https://example.com/feed");
  assert.equal(f.subscribe({
    url: "https://example.com/feed" }).error,
    "duplicate-feed");
  const priv = f.subscribe({
    url: "https://example.com/private.xml",
    title: "Private", isPrivate: true,
    vaultRef: "vault:feed", nowMs: 0 });
  assert.equal(priv.ok, true);
  const plan = f.refreshPlan({ nowMs: 1000 });
  assert.equal(plan.intents[0].type, "feed-refresh");
  assert.equal(plan.due, 2);
  assert.equal(plan.plan[1].url, null);
  assert.equal(plan.plan[1].vaultRef, "vault:feed");
});

check("feed: ingest dedupe, read/search, retention",
  () => {
  const f = RssFeedReader.createRssFeedReader(
    { retentionPerFeed: 10 });
  const a = f.subscribe({
    url: "https://example.com/feed", nowMs: 0 });
  const ing = f.ingest({ feedId: a.feed.id,
    nowMs: 10000, etag: '"v1"', entries: [
      { guid: "1", title: "Tok release",
        link: "https://example.com/a?utm_medium=x",
        summary: "<p>Hello &amp; welcome</p>",
        publishedMs: 9000, tags: ["Tok"] },
      { guid: "2", title: "Other post",
        summary: "plain", publishedMs: 8000 }] });
  assert.equal(ing.intents[0].type, "feed-ingest");
  assert.equal(ing.added, 2);
  const again = f.ingest({ feedId: a.feed.id,
    nowMs: 11000, entries: [
      { guid: "1", title: "Tok release (updated)",
        summary: "new", publishedMs: 9000 }] });
  assert.equal(again.updated, 1);
  assert.equal(again.added, 0);
  const found = f.readOp({ action: "search",
    query: "tok release" });
  assert.equal(found.intents[0].type, "feed-read");
  assert.equal(found.total, 1);
  assert.equal(found.entries[0].summary, "new");
  const starred = f.readOp({ action: "star",
    entryId: found.entries[0].id });
  assert.equal(starred.affected, 1);
  const marked = f.readOp({ action: "mark-all-read",
    feedId: a.feed.id });
  assert.equal(marked.affected, 2);
  assert.equal(marked.unread, 0);
  const org = f.organize({ action: "rename-folder",
    from: "Inbox", to: "Reading" });
  assert.equal(org.intents[0].type, "feed-organize");
  assert.equal(org.folders[0].name, "Reading");
});

check("feed: OPML export/import, snapshot privacy",
  () => {
  const f = RssFeedReader.createRssFeedReader();
  f.subscribe({ url: "https://example.com/feed",
    title: "A & B", folder: "Tech", nowMs: 0 });
  f.subscribe({ url: "https://example.com/secret.xml",
    title: "Private", isPrivate: true,
    vaultRef: "vault:feed", nowMs: 0 });
  const opml = f.exportFeeds({ format: "opml" });
  assert.equal(opml.intents[0].type, "feed-export");
  assert.equal(opml.excludedPrivate, 1);
  assert.equal(opml.text.includes("A &amp; B"), true);
  assert.equal(opml.text.includes("secret.xml"), false);
  const snap = JSON.stringify(f.snapshot());
  assert.equal(snap.includes("secret.xml"), false);
  const fresh = RssFeedReader.createRssFeedReader();
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsUrl, 1);
  assert.equal(fresh.restore(null).ok, false);
  const imp = fresh.exportFeeds({
    format: "import-opml",
    text: '<opml><body><outline text="New" ' +
      'xmlUrl="https://new.example/rss"/>' +
      '<outline text="Dup" ' +
      'xmlUrl="https://example.com/feed"/>' +
      "</body></opml>" });
  assert.equal(imp.imported, 1);
  assert.equal(imp.skipped, 1);
});

// ---------- 0.99.78 podcast / audiobook ----------
check("podcast: library, chapters, secret refusal",
  () => {
  const p = PodcastAudiobook.createPodcastAudiobook();
  assert.equal(p.library({ action: "subscribe",
    title: "Paid", feedUrl:
      "https://example.com/feed?token=abc" }).error,
    "url-secret-refused");
  const show = p.library({ action: "subscribe",
    title: "Show",
    feedUrl: "https://example.com/feed.xml" });
  assert.equal(show.intents[0].type,
    "podcast-library");
  const ing = p.library({ action: "ingest",
    showId: show.show.id, episodes: [
      { guid: "e1", title: "One",
        mediaUrl: "https://example.com/1.mp3",
        durationMs: 3600000, sizeBytes: 50000000,
        chapters: [{ startMs: 0, title: "Intro" },
          { startMs: 60000, title: "Main" }] },
      { guid: "bad", title: "Bad chapters",
        durationMs: 1000,
        chapters: [{ startMs: 500, title: "B" },
          { startMs: 100, title: "A" }] }] });
  assert.equal(ing.added, 1);
  assert.equal(ing.warnings[0], "chapter-order:1");
  const book = p.library({ action: "add-book",
    title: "A Book", author: "Author" });
  assert.equal(book.show.kind, "audiobook");
});

check("podcast: playback clock, queue, sleep timer",
  () => {
  const p = PodcastAudiobook.createPodcastAudiobook();
  const show = p.library({ action: "subscribe",
    title: "Show",
    feedUrl: "https://example.com/feed.xml" });
  p.library({ action: "ingest", showId: show.show.id,
    episodes: [
      { guid: "e1", title: "One", durationMs: 3600000,
        mediaUrl: "https://example.com/1.mp3",
        chapters: [{ startMs: 0, title: "Intro" },
          { startMs: 60000, title: "Main" }] },
      { guid: "e2", title: "Two", durationMs: 1800000,
        mediaUrl: "https://example.com/2.mp3" }] });
  const eps = p.library({ action: "list" }).episodes;
  const queued = p.queueOp({ action: "add",
    episodeId: eps[1].id });
  assert.equal(queued.intents[0].type, "podcast-queue");
  assert.equal(queued.totalRemainingMs, 1800000);
  const play = p.playback({ action: "play",
    episodeId: eps[0].id, rate: 2, nowMs: 0 });
  assert.equal(play.intents[0].type,
    "podcast-playback");
  const tick = p.playback({ action: "tick",
    nowMs: 30000 });
  assert.equal(tick.player.positionMs, 60000);
  assert.equal(tick.player.chapter, 1);
  p.playback({ action: "sleep", minutes: 1,
    nowMs: 30000 });
  const slept = p.playback({ action: "tick",
    nowMs: 90000 });
  assert.equal(slept.boundary, "sleep");
  assert.equal(slept.player.state, "paused");
  const bm = p.playback({ action: "bookmark",
    note: "good bit", nowMs: 90000 });
  assert.equal(bm.bookmarks.length, 1);
  assert.equal(p.playback({ action: "rate", rate: 9 })
    .error, "bad-rate");
});

check("podcast: download budget, export, snapshot",
  () => {
  const p = PodcastAudiobook.createPodcastAudiobook(
    { downloadBudgetBytes: 60000000 });
  const show = p.library({ action: "subscribe",
    title: "Show",
    feedUrl: "https://example.com/feed.xml" });
  p.library({ action: "ingest", showId: show.show.id,
    episodes: [
      { guid: "e1", title: "One", durationMs: 1000,
        sizeBytes: 50000000,
        mediaUrl: "https://example.com/1.mp3" },
      { guid: "e2", title: "Two", durationMs: 1000,
        sizeBytes: 50000000,
        mediaUrl: "https://example.com/2.mp3" }] });
  const plan = p.downloads({ action: "start" });
  assert.equal(plan.intents[0].type,
    "podcast-download");
  assert.equal(plan.plan.length, 1);
  assert.equal(plan.skipped[0].endsWith("over-budget"),
    true);
  const epId = plan.plan[0].episodeId;
  assert.equal(p.downloads({ action: "report",
    episodeId: epId, state: "progress",
    progressPermille: 500 }).ok, true);
  assert.equal(p.downloads({ action: "report",
    episodeId: epId, state: "progress",
    progressPermille: 100 }).error,
    "progress-regressed");
  const opml = p.exportLibrary({ format: "opml" });
  assert.equal(opml.intents[0].type, "podcast-export");
  assert.equal(opml.text.includes("feed.xml"), true);
  const fresh = PodcastAudiobook
    .createPodcastAudiobook();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(p.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsHostCheck, 1);
  assert.equal(restored.playerState, "idle");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.79 video call / meeting ----------
check("meeting: schedule recurrence, secret refusal",
  () => {
  const v = VideoCallMeeting.createVideoCallMeeting();
  assert.equal(v.schedule({ title: "Secret",
    startMs: 0, passcode: "123456" }).error,
    "secret-refused");
  assert.equal(v.schedule({ title: "Secret",
    startMs: 0,
    joinUrl: "https://meet.example/j?pwd=abc" })
    .error, "url-secret-refused");
  // 2026-12-23 is a Wednesday (UTC).
  const m = v.schedule({ title: "Standup",
    startMs: Date.UTC(2026, 11, 23, 15, 0),
    durationMinutes: 30, recurrence: "weekdays",
    waitingRoom: true, vaultRef: "vault:meet" });
  assert.equal(m.intents[0].type, "meeting-schedule");
  assert.equal(m.occurrences.length, 4);
  assert.equal(new Date(m.occurrences[3])
    .getUTCDay(), 1); // Fri -> Mon, weekend skipped
  const list = v.schedule({ action: "upcoming",
    nowMs: Date.UTC(2026, 11, 23) });
  assert.equal(list.upcoming[0].title, "Standup");
});

check("meeting: join, waiting room, roster, layout",
  () => {
  const v = VideoCallMeeting.createVideoCallMeeting();
  const m = v.schedule({ title: "Call", startMs: 0,
    waitingRoom: true });
  const joined = v.sessionOp({ action: "join",
    meetingId: m.meeting.id, selfId: "me",
    selfName: "Erin", nowMs: 0 });
  assert.equal(joined.intents[0].type,
    "meeting-session");
  assert.equal(joined.plan.joinMuted, true);
  const knock = v.roster({ action: "knock",
    participantId: "bob", name: "Bob", nowMs: 1 });
  assert.equal(knock.intents[0].type, "meeting-roster");
  assert.equal(knock.session.waiting.length, 1);
  const admit = v.roster({ action: "admit",
    participantId: "bob", nowMs: 2 });
  assert.equal(admit.session.participants.length, 2);
  const media = v.media({ action: "share-start",
    nowMs: 3 });
  assert.equal(media.intents[0].type, "meeting-media");
  assert.equal(media.layout.tiles[0].sharing, true);
  assert.equal(v.media({ action: "set-layout",
    layout: "speaker" }).layout.tiles.length, 1);
  const chat = v.chat({ action: "send",
    text: "hello all", nowMs: 4 });
  assert.equal(chat.intents[0].type, "meeting-chat");
  assert.equal(chat.messages.length, 1);
});

check("meeting: recording consent, quality, snapshot",
  () => {
  const v = VideoCallMeeting.createVideoCallMeeting();
  const m = v.schedule({ title: "Call", startMs: 0 });
  v.sessionOp({ action: "join",
    meetingId: m.meeting.id, selfId: "me", nowMs: 0 });
  v.roster({ action: "knock", participantId: "bob",
    name: "Bob", nowMs: 1 });
  const refused = v.media({ action: "record-start",
    nowMs: 2 });
  assert.equal(refused.error, "consent-missing");
  assert.deepEqual(refused.missing.sort(),
    ["bob", "me"]);
  v.media({ action: "record-consent", nowMs: 3 });
  v.media({ action: "record-consent",
    participantId: "bob", nowMs: 3 });
  assert.equal(v.media({ action: "record-start",
    nowMs: 4 }).recording, true);
  const q = v.media({ action: "quality",
    bitrateKbps: 80, packetLossPermille: 200,
    jitterMs: 120, rttMs: 700, nowMs: 5 });
  assert.equal(q.quality.grade, "poor");
  assert.equal(q.quality.hint, "audio-only-suggested");
  v.chat({ action: "send", text: "private words",
    nowMs: 6 });
  const snap = JSON.stringify(v.snapshot());
  assert.equal(snap.includes("private words"), false);
  const fresh = VideoCallMeeting
    .createVideoCallMeeting();
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsRejoin, true);
  assert.equal(restored.sessionState, "ended");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.80 screen recording / stream ----------
check("capture: sources, sensitive refusal, scene",
  () => {
  const c = ScreenRecordingStream
    .createScreenRecordingStream(
      { width: 1280, height: 720 });
  const src = c.sourceOp({ action: "host-report",
    sources: [
      { id: "scr", kind: "screen", title: "Main",
        width: 1280, height: 720 },
      { id: "mic", kind: "microphone", title: "Mic" },
      { id: "vault", kind: "window",
        title: "Password vault", sensitive: true }] });
  assert.equal(src.intents[0].type, "capture-source");
  assert.deepEqual(src.refusedSensitive, ["vault"]);
  assert.equal(src.sources.length, 2);
  assert.equal(c.sceneOp({ action: "create",
    name: "Bad", layers: [
      { sourceId: "scr", x: 100, y: 0, w: 1280,
        h: 720 }] }).error, "layer-out-of-bounds:0");
  const scene = c.sceneOp({ action: "create",
    name: "Main", layers: [
      { sourceId: "scr", x: 0, y: 0, w: 1280,
        h: 720 },
      { sourceId: "mic", x: 0, y: 0, w: 10, h: 10 }] });
  assert.equal(scene.intents[0].type, "capture-scene");
  assert.deepEqual(scene.warnings, []);
  c.sourceOp({ action: "exclude", title: "Main" });
  const plan = c.recordOp({ action: "plan",
    sceneId: scene.scene.id, nowMs: 0 });
  assert.equal(plan.warnings[0],
    "excluded-window-in-scene:scr");
});

check("capture: record clock, markers, finalize",
  () => {
  const c = ScreenRecordingStream
    .createScreenRecordingStream(
      { width: 1280, height: 720,
        countdownSeconds: 3 });
  c.sourceOp({ action: "host-report", sources: [
    { id: "scr", kind: "screen", title: "Main",
      width: 1280, height: 720 },
    { id: "mic", kind: "microphone", title: "Mic" }] });
  const scene = c.sceneOp({ action: "create",
    name: "Main", layers: [
      { sourceId: "scr", x: 0, y: 0, w: 1280,
        h: 720 },
      { sourceId: "mic", x: 0, y: 0, w: 10, h: 10 }] });
  const started = c.recordOp({ action: "start",
    sceneId: scene.scene.id, nowMs: 0 });
  assert.equal(started.intents[0].type,
    "capture-record");
  assert.equal(started.recording.state, "countdown");
  assert.equal(started.plan.estimateBytesPerMinute >
    0, true);
  const ticked = c.recordOp({ action: "tick",
    nowMs: 13000 });
  assert.equal(ticked.recording.state, "recording");
  assert.equal(ticked.recording.elapsedMs, 10000);
  c.recordOp({ action: "marker", label: "Intro",
    nowMs: 13000 });
  c.recordOp({ action: "pause", nowMs: 23000 });
  const resumed = c.recordOp({ action: "resume",
    nowMs: 60000 });
  assert.equal(resumed.recording.elapsedMs, 20000);
  assert.equal(c.recordOp({ action: "report",
    bytes: 1000, nowMs: 61000 }).ok, true);
  assert.equal(c.recordOp({ action: "report",
    bytes: 500, nowMs: 62000 }).error,
    "bytes-regressed");
  c.recordOp({ action: "stop", nowMs: 70000 });
  const done = c.recordOp({ action: "finalize",
    outputRef: "Videos/rec.mp4", bytes: 2000,
    nowMs: 71000 });
  assert.equal(done.recording.state, "done");
  const chapters = c.exportCapture({
    format: "chapters" });
  assert.equal(chapters.intents[0].type,
    "capture-export");
  assert.equal(chapters.text,
    "00:00:10 Intro\n");
});

check("capture: stream plan, key refusal, snapshot",
  () => {
  const c = ScreenRecordingStream
    .createScreenRecordingStream(
      { width: 1920, height: 1080 });
  c.sourceOp({ action: "host-report", sources: [
    { id: "scr", kind: "screen", title: "Main",
      width: 1920, height: 1080 }] });
  const scene = c.sceneOp({ action: "create",
    name: "Main", layers: [
      { sourceId: "scr", x: 0, y: 0, w: 1920,
        h: 1080 }] });
  assert.equal(c.streamOp({ action: "start",
    sceneId: scene.scene.id,
    destination: "rtmps://live.example.com/app",
    streamKey: "live_123" }).error,
    "secret-refused");
  assert.equal(c.streamOp({ action: "start",
    sceneId: scene.scene.id,
    destination:
      "rtmps://live.example.com/app?key=live_123" })
    .error, "url-secret-refused");
  const live = c.streamOp({ action: "start",
    sceneId: scene.scene.id,
    destination: "rtmps://live.example.com/app",
    vaultRef: "vault:stream-key", nowMs: 0 });
  assert.equal(live.intents[0].type, "capture-stream");
  assert.equal(live.plan.ladder.length, 3);
  assert.equal(live.plan.ladder[2].width, 960);
  const health = c.streamOp({ action: "health",
    bitrateKbps: 1000, droppedPermille: 200,
    rttMs: 4000, viewers: 42, nowMs: 1000 });
  assert.equal(health.stream.health.grade, "poor");
  assert.equal(health.stream.viewers, 42);
  const snap = JSON.stringify(c.snapshot());
  assert.equal(snap.includes("live_123"), false);
  const fresh = ScreenRecordingStream
    .createScreenRecordingStream(
      { width: 1920, height: 1080 });
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(restored.interrupted, true);
  assert.equal(restored.streamState, "interrupted");
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.81 shopping / cart ----------
check("shop: catalog, cart totals, coupon", () => {
  const s = ShoppingCart.createShoppingCart(
    { taxPermille: 100 });
  const cat = s.catalogOp({ action: "host-report",
    products: [
      { sku: "a", title: "Apple crate",
        category: "grocery", priceCents: 1000,
        stock: 5, tags: ["fruit"] },
      { sku: "b", title: "Book",
        category: "media", priceCents: 2000,
        stock: 2 }] });
  assert.equal(cat.intents[0].type, "shop-catalog");
  assert.equal(s.catalogOp({ action: "search",
    query: "fruit" }).products.length, 1);
  s.cartOp({ action: "add", sku: "a", qty: 2 });
  const added = s.cartOp({ action: "add",
    sku: "b" });
  assert.equal(added.intents[0].type, "shop-cart");
  assert.equal(added.totals.subtotalCents, 4000);
  const coupon = s.cartOp({ action: "coupon",
    kind: "percent", code: "save10",
    percentPermille: 100 });
  assert.equal(coupon.totals.discountCents, 400);
  assert.equal(coupon.totals.taxCents, 360);
  // 3600 taxable is under the 5000 free-shipping
  // line, so standard shipping applies.
  assert.equal(coupon.totals.shippingCents, 499);
  assert.equal(coupon.totals.totalCents, 4459);
  assert.equal(coupon.totals.totalDisplay,
    "USD 44.59");
});

check("shop: checkout secret refusal, order flow",
  () => {
  const s = ShoppingCart.createShoppingCart();
  s.catalogOp({ action: "host-report", products: [
    { sku: "a", title: "Apple", priceCents: 6000,
      stock: 3 }] });
  s.cartOp({ action: "add", sku: "a" });
  assert.equal(s.checkoutOp({ action: "place",
    city: "Denver", postalCode: "80202",
    country: "US", cardNumber: "4111",
    confirm: true }).error, "secret-refused");
  assert.equal(s.checkoutOp({ action: "place",
    city: "Denver", postalCode: "80202",
    country: "US",
    paymentMethodRef: "vault:card" }).error,
    "confirm-required");
  const placed = s.checkoutOp({ action: "place",
    city: "Denver", postalCode: "80202",
    country: "US", paymentMethodRef: "vault:card",
    confirm: true, nowMs: 0 });
  assert.equal(placed.intents[0].type,
    "shop-checkout");
  assert.equal(placed.order.totals.shippingCents,
    0); // over free-shipping threshold
  const id = placed.order.id;
  assert.equal(s.orderOp({ action: "host-report",
    orderId: id, state: "delivered" }).error,
    "bad-transition");
  s.orderOp({ action: "host-report", orderId: id,
    state: "paid", nowMs: 1 });
  s.orderOp({ action: "host-report", orderId: id,
    state: "shipped", trackingRef: "trk-1",
    nowMs: 2 });
  const delivered = s.orderOp({
    action: "host-report", orderId: id,
    state: "delivered", nowMs: 3 });
  assert.equal(delivered.intents[0].type,
    "shop-order");
  const ret = s.orderOp({ action: "return-plan",
    orderId: id, nowMs: 4 });
  assert.equal(ret.plan.refundCents, 6000);
});

check("shop: export, snapshot pending checkout",
  () => {
  const s = ShoppingCart.createShoppingCart();
  s.catalogOp({ action: "host-report", products: [
    { sku: "a", title: "Apple", priceCents: 1000,
      stock: 3 }] });
  s.cartOp({ action: "add", sku: "a", qty: 2 });
  s.cartOp({ action: "wish-add", sku: "a" });
  const plan = s.checkoutOp({ action: "plan",
    city: "Denver" });
  assert.deepEqual(plan.missing,
    ["postalCode", "country", "paymentMethodRef"]);
  const text = s.exportShop({ format: "cart-text" });
  assert.equal(text.intents[0].type, "shop-export");
  assert.equal(text.text.includes("2 x Apple"),
    true);
  const snap = JSON.stringify(s.snapshot());
  const fresh = ShoppingCart.createShoppingCart();
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsHostCheck, true);
  assert.equal(restored.orders, 0);
  assert.equal(fresh.view().totals.activeItems, 2);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.82 travel / itinerary ----------
check("travel: trip, segments, layover warnings",
  () => {
  const t = TravelItinerary.createTravelItinerary();
  assert.equal(t.tripOp({ action: "create",
    title: "Secret", startMs: 0, endMs: 1,
    passportNumber: "X123" }).error,
    "secret-refused");
  const trip = t.tripOp({ action: "create",
    title: "Denver trip", destination: "Denver",
    startMs: Date.UTC(2026, 11, 23),
    endMs: Date.UTC(2026, 11, 26),
    budgetCents: 100000 }).trip;
  const day = Date.UTC(2026, 11, 23);
  const f1 = t.segmentOp({ action: "add",
    tripId: trip.id, kind: "flight", title: "Out",
    from: "AAA", to: "BBB",
    startMs: day + 3600000,
    endMs: day + 7200000, bookingRef: "ABC123" });
  assert.equal(f1.intents[0].type,
    "travel-segment");
  const f2 = t.segmentOp({ action: "add",
    tripId: trip.id, kind: "flight", title: "On",
    from: "BBB", to: "CCC",
    startMs: day + 9000000,
    endMs: day + 12600000 });
  assert.equal(f2.warnings.some((w) =>
    w.startsWith("tight-layover:")), true);
  const days = t.segmentOp({ action: "days",
    tripId: trip.id });
  assert.equal(days.days["2026-12-23"].length, 2);
});

check("travel: alerts, budget, checklist", () => {
  const t = TravelItinerary.createTravelItinerary();
  const day = Date.UTC(2026, 11, 23);
  const trip = t.tripOp({ action: "create",
    title: "Trip", startMs: day,
    endMs: day + 86400000,
    budgetCents: 50000 }).trip;
  t.segmentOp({ action: "add", tripId: trip.id,
    kind: "flight", title: "Out", from: "AAA",
    to: "BBB", startMs: day + 86400000,
    endMs: day + 90000000, status: "booked" });
  const alerts = t.bookingOp({ action: "alerts",
    nowMs: day + 3600000 });
  assert.equal(alerts.intents[0].type,
    "travel-booking");
  assert.equal(alerts.alerts.some((a) =>
    a.kind === "check-in-open"), true);
  t.bookingOp({ action: "expense", tripId: trip.id,
    kind: "food", label: "Lunch",
    amountCents: 2500, nowMs: day });
  const budget = t.tripOp({ action: "budget",
    tripId: trip.id }).budget;
  assert.equal(budget.spentCents, 2500);
  assert.equal(budget.remainingCents, 47500);
  const list = t.checklistOp({ action: "template",
    tripId: trip.id });
  assert.equal(list.intents[0].type,
    "travel-checklist");
  assert.equal(list.items.some((i) =>
    i.label === "boarding-pass"), true);
  const toggled = t.checklistOp({
    action: "toggle", itemId: list.items[0].id });
  assert.equal(toggled.done, 1);
});

check("travel: export, snapshot refs + live state",
  () => {
  const t = TravelItinerary.createTravelItinerary();
  const day = Date.UTC(2026, 11, 23);
  const trip = t.tripOp({ action: "create",
    title: "Trip", destination: "Denver",
    startMs: day, endMs: day + 86400000 }).trip;
  const seg = t.segmentOp({ action: "add",
    tripId: trip.id, kind: "flight", title: "Out",
    from: "AAA", to: "BBB", startMs: day,
    endMs: day + 3600000, status: "booked",
    bookingRef: "ABC123" }).segment;
  t.bookingOp({ action: "host-report",
    segmentId: seg.id, status: "delayed",
    delayMinutes: 30, nowMs: day });
  const ics = t.exportTravel({ format: "ics",
    tripId: trip.id });
  assert.equal(ics.intents[0].type, "travel-export");
  assert.equal(ics.text.includes("BEGIN:VEVENT"),
    true);
  const snap = JSON.stringify(t.snapshot());
  assert.equal(snap.includes("ABC123"), false);
  const fresh = TravelItinerary
    .createTravelItinerary();
  const restored = fresh.restore(JSON.parse(snap));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsHostCheck, 1);
  assert.equal(fresh.segmentOp({ action: "list",
    tripId: trip.id }).segments[0].status,
    "booked"); // delayed never restores as live
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.84 home automation ----------
check("home: devices, command diff, secret refusal",
  () => {
  const h = HomeAutomation.createHomeAutomation();
  const room = h.deviceOp({ action: "room-add",
    name: "Kitchen" }).room;
  const report = h.deviceOp({
    action: "host-report", devices: [
      { id: "lamp", kind: "light", name: "Lamp",
        roomId: room.id,
        state: { on: false, brightness: 50 } },
      { id: "door", kind: "lock", name: "Door",
        state: { locked: true } }] });
  assert.equal(report.intents[0].type,
    "home-device");
  const plan = h.commandOp({ action: "plan",
    deviceId: "lamp", patch: { on: true,
      brightness: 50 } });
  assert.equal(plan.intents[0].type,
    "home-command");
  assert.deepEqual(plan.plan[0].patch,
    { on: true }); // unchanged brightness dropped
  assert.equal(h.commandOp({ action: "plan",
    deviceId: "lamp", patch: { locked: true } })
    .error, "unsupported-capability:locked");
  assert.equal(h.commandOp({ action: "plan",
    deviceId: "door", patch: { locked: false },
    pin: "1234" }).error, "secret-refused");
  assert.equal(h.commandOp({ action: "plan",
    deviceId: "door", patch: { locked: false } })
    .error, "confirm-required");
  const unlock = h.commandOp({ action: "apply",
    deviceId: "door", patch: { locked: false },
    confirm: true, nowMs: 0 });
  assert.equal(unlock.sensitive.length, 1);
  // Plan only: state changes on host report.
  assert.equal(h.deviceOp({ action: "list" })
    .devices.find((d) => d.id === "door")
    .state.locked, true);
});

check("home: scenes + rules with cooldown", () => {
  const h = HomeAutomation.createHomeAutomation();
  h.deviceOp({ action: "host-report", devices: [
    { id: "lamp", kind: "light", name: "Lamp",
      state: { on: false, brightness: 50 } },
    { id: "door", kind: "lock", name: "Door",
      state: { locked: true } },
    { id: "hall", kind: "sensor", name: "Hall",
      state: { motion: false } }] });
  const scene = h.sceneOp({ action: "create",
    name: "Evening", actions: [
      { deviceId: "lamp",
        patch: { on: true, brightness: 30 } }] });
  assert.equal(scene.intents[0].type, "home-scene");
  const applied = h.sceneOp({ action: "apply",
    sceneId: scene.scene.id, nowMs: 0 });
  assert.equal(applied.plan.length, 1);
  assert.equal(h.ruleOp({ action: "create",
    name: "Bad", trigger: { kind: "motion",
      deviceId: "hall" },
    actions: [{ deviceId: "door",
      patch: { locked: false } }] }).error,
    "sensitive-action-in-rule");
  const rule = h.ruleOp({ action: "create",
    name: "Hall light",
    trigger: { kind: "motion", deviceId: "hall" },
    actions: [{ deviceId: "lamp",
      patch: { on: true } }],
    cooldownMinutes: 10 });
  assert.equal(rule.intents[0].type, "home-rule");
  const fired = h.ruleOp({ action: "evaluate",
    nowMs: 0, event: { kind: "motion",
      deviceId: "hall", active: true } });
  assert.equal(fired.fired.length, 1);
  const held = h.ruleOp({ action: "evaluate",
    nowMs: 60000, event: { kind: "motion",
      deviceId: "hall", active: true } });
  assert.equal(held.fired.length, 0);
  assert.equal(held.held[0].endsWith(":cooldown"),
    true);
});

check("home: export, snapshot stale state", () => {
  const h = HomeAutomation.createHomeAutomation();
  const room = h.deviceOp({ action: "room-add",
    name: "Kitchen" }).room;
  h.deviceOp({ action: "host-report", devices: [
    { id: "lamp", kind: "light", name: "Lamp",
      roomId: room.id, state: { on: true,
        watts: 60, batteryPermille: 100 } }] });
  const list = h.deviceOp({ action: "list" });
  assert.equal(list.energy.wattsNow, 60);
  assert.deepEqual(list.lowBattery, ["lamp"]);
  const text = h.exportHome({ format: "summary" });
  assert.equal(text.intents[0].type, "home-export");
  assert.equal(text.text.includes("Kitchen: Lamp"),
    true);
  const fresh = HomeAutomation
    .createHomeAutomation();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(h.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.needsHostCheck, 1);
  assert.equal(fresh.view().devices[0].stale,
    true);
  assert.equal(fresh.restore(null).ok, false);
});


// ---------- 0.99.86 habit / streak ----------
check("habit: define, check-in amounts, undo", () => {
  const h = HabitStreak.createHabitStreak();
  const habit = h.habitOp({ action: "create",
    habit: { name: "Read", weekdays: [0, 1, 2, 3, 4],
      targetPerDay: 10, unit: "pages",
      graceDays: 1, startDate: "2026-12-21" } });
  assert.equal(habit.intents[0].type,
    "habit-define");
  const partial = h.checkinOp({
    habitId: habit.habit.id, date: "2026-12-21",
    amount: 4 });
  assert.equal(partial.intents[0].type,
    "habit-checkin");
  assert.equal(partial.done, false);
  const topped = h.checkinOp({
    habitId: habit.habit.id, date: "2026-12-21",
    amount: 6 });
  assert.equal(topped.checkin.amount, 10);
  assert.equal(topped.done, true);
  assert.equal(h.checkinOp({ action: "undo",
    habitId: habit.habit.id,
    date: "2026-12-21" }).ok, true);
  assert.equal(h.checkinOp({
    habitId: habit.habit.id,
    date: "2026-02-30" }).error, "bad-date");
});

check("habit: streak grace, at-risk, completion",
  () => {
  const h = HabitStreak.createHabitStreak();
  const habit = h.habitOp({ action: "create",
    habit: { name: "Read", weekdays: [0, 1, 2, 3, 4],
      targetPerDay: 10, graceDays: 1,
      startDate: "2026-12-21" } }).habit;
  for (const date of ["2026-12-21", "2026-12-22",
      "2026-12-24"])
    h.checkinOp({ habitId: habit.id, date,
      amount: 10 });
  const summary = h.streakOp({ habitId: habit.id,
    asOfDate: "2026-12-25" });
  assert.equal(summary.intents[0].type,
    "habit-streak");
  const s = summary.summaries[0];
  assert.equal(s.currentStreak, 3); // 23rd = grace
  assert.equal(s.graceUsed, 1);
  assert.equal(s.atRisk, true); // today pending
  assert.equal(s.completionPermille, 750);
  assert.equal(s.nextMilestone, 7);
  h.checkinOp({ action: "freeze",
    habitId: habit.id, date: "2026-12-25" });
  const frozen = h.streakOp({ habitId: habit.id,
    asOfDate: "2026-12-28" }).summaries[0];
  assert.equal(frozen.currentStreak, 3);
  assert.equal(frozen.atRisk, true);
});

check("habit: reminder quiet plan, export, snapshot",
  () => {
  const h = HabitStreak.createHabitStreak();
  const habit = h.habitOp({ action: "create",
    habit: { name: "Stretch",
      startDate: "2026-12-21" } }).habit;
  const reminder = h.reminderOp({ action: "create",
    habitId: habit.id, minutes: 60 });
  assert.equal(reminder.intents[0].type,
    "habit-reminder");
  const plan = h.reminderOp({ action: "plan",
    date: "2026-12-23", nowMinutes: 500 }).plan;
  assert.equal(plan[0].atMinutes, 420);
  assert.equal(plan[0].deferredForQuiet, true);
  assert.equal(plan[0].delivery, "host");
  h.checkinOp({ habitId: habit.id,
    date: "2026-12-23", amount: 1 });
  assert.equal(h.reminderOp({ action: "plan",
    date: "2026-12-23", nowMinutes: 500 })
    .plan.length, 0); // done today: no nag
  const text = h.exportHabits({ format: "summary",
    asOfDate: "2026-12-23" });
  assert.equal(text.intents[0].type, "habit-export");
  const fresh = HabitStreak.createHabitStreak();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(h.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.checkins, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.87 study / flashcards ----------
check("study: deck, import dedupe, search", () => {
  const s = StudyFlashcards.createStudyFlashcards();
  const deck = s.deckOp({ action: "create",
    name: "Bio" });
  assert.equal(deck.intents[0].type, "study-deck");
  const imported = s.cardOp({ action: "import",
    deckId: deck.deck.id, date: "2026-12-23",
    text: "Mitochondria\tPowerhouse\n" +
      "DNA | Genetic material\n" +
      "Mitochondria\tduplicate\n# comment\n" });
  assert.equal(imported.intents[0].type,
    "study-card");
  assert.equal(imported.imported, 2);
  assert.equal(imported.skipped, 1);
  assert.equal(s.cardOp({ action: "search",
    query: "genetic" }).cards.length, 1);
  assert.equal(s.deckOp({ action: "delete",
    deckId: deck.deck.id }).error,
    "confirm-required");
});

check("study: SRS grades, queue caps, undo", () => {
  const s = StudyFlashcards.createStudyFlashcards(
    { newPerDay: 1 });
  const deck = s.deckOp({ action: "create",
    name: "Bio" }).deck;
  s.cardOp({ action: "import", deckId: deck.id,
    date: "2026-12-23",
    text: "A\t1\nB\t2\n" });
  const queue = s.reviewOp({ action: "queue",
    deckId: deck.id, date: "2026-12-23" });
  assert.equal(queue.intents[0].type, "study-review");
  assert.equal(queue.queue.length, 1); // new cap
  assert.equal(queue.dueNew, 2);
  const started = s.reviewOp({ action: "start",
    deckId: deck.id, date: "2026-12-23" });
  assert.equal(started.review.current.back, null);
  assert.equal(s.reviewOp({ action: "grade",
    grade: "good" }).error, "not-revealed");
  s.reviewOp({ action: "reveal" });
  const graded = s.reviewOp({ action: "grade",
    grade: "good" });
  assert.equal(graded.card.intervalDays, 1);
  assert.equal(graded.card.dueDate, "2026-12-24");
  const undone = s.reviewOp({ action: "undo" });
  assert.equal(undone.review.remaining, 1);
  s.reviewOp({ action: "reveal" });
  const again = s.reviewOp({ action: "grade",
    grade: "again" });
  assert.equal(again.card.lapses, 1);
  assert.equal(again.card.easePermille, 2300);
  assert.equal(again.review.remaining, 1); // retry
  const stats = s.reviewOp({ action: "stats",
    deckId: deck.id, date: "2026-12-23" });
  assert.equal(stats.retentionPermille, 0);
  assert.equal(stats.forecast.length, 7);
});

check("study: focus clock, export, snapshot paused",
  () => {
  const s = StudyFlashcards.createStudyFlashcards();
  const deck = s.deckOp({ action: "create",
    name: "Bio" }).deck;
  s.cardOp({ action: "add", deckId: deck.id,
    date: "2026-12-23",
    card: { front: "A", back: "1" } });
  s.reviewOp({ action: "start", deckId: deck.id,
    date: "2026-12-23" });
  s.reviewOp({ action: "reveal" });
  const focus = s.sessionOp({ action: "start",
    focusMinutes: 1, breakMinutes: 1, cycles: 2,
    nowMs: 0 });
  assert.equal(focus.intents[0].type,
    "study-session");
  const ticked = s.sessionOp({ action: "tick",
    nowMs: 60000 });
  assert.equal(ticked.session.phase, "break");
  assert.equal(ticked.session.completedCycles, 1);
  const tsv = s.exportStudy({ format: "tsv",
    deckId: deck.id });
  assert.equal(tsv.intents[0].type, "study-export");
  assert.equal(tsv.text, "A\t1\n");
  const fresh = StudyFlashcards
    .createStudyFlashcards();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(s.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.reviewPaused, true);
  assert.equal(restored.focusPaused, true);
  // Revealed answer never restores revealed.
  assert.equal(fresh.view().review.revealed, false);
  assert.equal(fresh.view().review.current.back,
    null);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.88 language learning ----------
check("language: course, lesson prerequisites", () => {
  const l = LanguageLearning
    .createLanguageLearning();
  assert.equal(l.courseOp({ action: "create",
    targetLang: "es", nativeLang: "es" }).error,
    "bad-language");
  assert.equal(l.courseOp({ action: "create",
    targetLang: "es", nativeLang: "en",
    apiKey: "refused" }).error, "secret-refused");
  const course = l.courseOp({ action: "create",
    targetLang: "es", nativeLang: "en" });
  assert.equal(course.intents[0].type,
    "language-course");
  const first = l.lessonOp({ action: "add",
    courseId: course.course.id, title: "Greetings",
    exercises: [{ kind: "choice",
      prompt: "Hola means?",
      choices: ["Hello", "Bye"], answerIndex: 0 }] });
  assert.equal(first.intents[0].type,
    "language-lesson");
  const second = l.lessonOp({ action: "add",
    courseId: course.course.id, title: "Thanks",
    prerequisites: [first.lesson.id],
    exercises: [{ kind: "type",
      prompt: "Say thank you",
      accepted: ["gracias"] }] }).lesson;
  assert.equal(l.practiceOp({ action: "start",
    courseId: course.course.id, lessonId: second.id,
    date: "2026-12-23" }).error, "lesson-locked");
});

check("language: practice, host-scored speaking, XP",
  () => {
  const l = LanguageLearning
    .createLanguageLearning();
  const course = l.courseOp({ action: "create",
    targetLang: "es", nativeLang: "en" }).course;
  const lesson = l.lessonOp({ action: "add",
    courseId: course.id, title: "Greetings",
    exercises: [
      { kind: "choice", prompt: "Hola means?",
        choices: ["Hello", "Bye"], answerIndex: 0 },
      { kind: "type", prompt: "Say thank you",
        accepted: ["gracias"] },
      { kind: "speak", skill: "speaking",
        prompt: "Say hola" }] }).lesson;
  const started = l.practiceOp({ action: "start",
    courseId: course.id, lessonId: lesson.id,
    date: "2026-12-23" });
  assert.equal(started.intents[0].type,
    "language-practice");
  assert.equal(l.practiceOp({ action: "answer",
    choiceIndex: 0 }).correct, true);
  const wrong = l.practiceOp({ action: "answer",
    answer: "adios" });
  assert.equal(wrong.correct, false);
  assert.equal(wrong.expected, "gracias");
  assert.equal(l.practiceOp({ action: "answer" })
    .error, "host-score-required");
  assert.equal(l.practiceOp({ action: "answer",
    hostScorePermille: 800 }).correct, true);
  const retry = l.practiceOp({ action: "answer",
    answer: "¡GRACIAS!" });
  assert.equal(retry.correct, true);
  assert.equal(retry.session.state, "done");
  const progress = l.progressOp({
    courseId: course.id, asOfDate: "2026-12-23" });
  assert.equal(progress.intents[0].type,
    "language-progress");
  assert.equal(progress.summary.completedLessons, 1);
  assert.equal(progress.summary.totalXp, 30);
  assert.equal(progress.summary.goalMet, true);
  assert.equal(progress.summary.proficiencyClaim,
    null);
});

check("language: vocab schedule, export, snapshot",
  () => {
  const l = LanguageLearning
    .createLanguageLearning();
  const course = l.courseOp({ action: "create",
    targetLang: "fr", nativeLang: "en" }).course;
  const word = l.practiceOp({ action: "add-vocab",
    courseId: course.id, term: "chat",
    meaning: "cat", date: "2026-12-23" });
  assert.equal(word.intents[0].type,
    "language-practice");
  l.practiceOp({ action: "start", mode: "vocab",
    courseId: course.id, date: "2026-12-23" });
  const answered = l.practiceOp({
    action: "answer", answer: "Cat" });
  assert.equal(answered.correct, true);
  const listed = l.practiceOp({
    action: "list-vocab", courseId: course.id,
    date: "2026-12-24" });
  assert.equal(listed.vocab[0].dueDate,
    "2026-12-24");
  assert.equal(listed.vocab[0].intervalDays, 1);
  const tsv = l.exportLanguage({
    format: "vocab-tsv", courseId: course.id });
  assert.equal(tsv.intents[0].type,
    "language-export");
  assert.equal(tsv.text, "chat\tcat\n");
  const fresh = LanguageLearning
    .createLanguageLearning();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(l.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.vocab, 1);
  assert.equal(fresh.restore(null).ok, false);
});



// ---------- 0.99.89 music practice ----------
check("music: piece, metronome count-in/subdiv/ramp",
  () => {
  const m = MusicPractice.createMusicPractice();
  const piece = m.pieceOp({ action: "create",
    title: "Etude", instrument: "piano",
    targetBpm: 120,
    sections: [{ name: "A", bars: 8 },
      { name: "B", bars: 4, targetBpm: 132 }] });
  assert.equal(piece.intents[0].type, "music-piece");
  assert.equal(piece.piece.sections[1].targetBpm,
    132);
  m.metronomeOp({ action: "configure", bpm: 120,
    beatsPerBar: 4, subdivision: 2,
    countInBars: 1,
    ramp: { endBpm: 132, stepBpm: 6,
      everyBars: 1 } });
  m.metronomeOp({ action: "start", nowMs: 0 });
  const ticked = m.metronomeOp({ action: "tick",
    nowMs: 2000 });
  assert.equal(ticked.intents[0].type,
    "music-metronome");
  assert.equal(ticked.events.length, 9);
  assert.equal(ticked.events[0].click, "accent");
  assert.equal(ticked.events[0].countIn, true);
  assert.equal(ticked.events[1].click, "sub");
  assert.equal(ticked.events[8].countIn, false);
  // Tap tempo: 500ms gaps = 120 bpm.
  const tapped = m.metronomeOp({ action: "tap",
    tapsMs: [0, 500, 1000, 1500] });
  assert.equal(tapped.metronome.bpm, 120);
  assert.equal(m.metronomeOp({ action: "tap",
    tapsMs: [0] }).error, "need-two-taps");
});

check("music: tuner cents, host frequency required",
  () => {
  const m = MusicPractice.createMusicPractice();
  assert.equal(m.tunerOp({ action: "reading" })
    .error, "host-frequency-required");
  const sharp = m.tunerOp({ action: "reading",
    frequencyHz: 442 });
  assert.equal(sharp.intents[0].type, "music-tuner");
  assert.equal(sharp.tuner.last.cents, 8);
  assert.equal(sharp.tuner.last.direction, "sharp");
  assert.equal(sharp.tuner.last.inTune, false);
  const exact = m.tunerOp({ action: "reading",
    frequencyHz: 440 });
  assert.equal(exact.tuner.last.inTune, true);
  assert.equal(exact.tuner.last.stableStreak, 1);
  m.tunerOp({ action: "configure",
    targetNote: "Eb3" });
  const tone = m.tunerOp({ action: "tone-plan" });
  assert.equal(tone.tone.note, "D#3");
  assert.equal(tone.tone.delivery, "host");
  assert.equal(m.tunerOp({ action: "configure",
    targetNote: "H9" }).error, "bad-note");
});

check("music: session attempts, progress, snapshot",
  () => {
  const m = MusicPractice.createMusicPractice();
  const piece = m.pieceOp({ action: "create",
    title: "Etude", targetBpm: 120 }).piece;
  m.sessionOp({ action: "start", pieceId: piece.id,
    date: "2026-12-23", nowMs: 0 });
  const attempt = m.sessionOp({
    action: "log-attempt", bpm: 112,
    accuracyPermille: 940, mistakes: 2 });
  assert.equal(attempt.intents[0].type,
    "music-session");
  assert.equal(attempt.session.bestBpm, 112);
  m.sessionOp({ action: "log-attempt", bpm: 126,
    accuracyPermille: 800 });
  const progress = m.sessionOp({ action: "progress",
    pieceId: piece.id }).progress;
  assert.equal(progress.bestCleanBpm, 112);
  assert.equal(progress.targetReached, false);
  const csv = m.exportMusic({ format: "csv" });
  assert.equal(csv.intents[0].type, "music-export");
  assert.equal(csv.text.includes("112,940,2"), true);
  m.metronomeOp({ action: "start", nowMs: 0 });
  const fresh = MusicPractice.createMusicPractice();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.sessionPaused, true);
  assert.equal(restored.metronomePaused, true);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.90 drawing animation ----------
check("drawanim: project, frames, strokes, onion",
  () => {
  const d = DrawingAnimation
    .createDrawingAnimation();
  const project = d.projectOp({ action: "create",
    title: "Bounce", fps: 10 });
  assert.equal(project.intents[0].type,
    "drawanim-project");
  const stroked = d.frameOp({ action: "add-stroke",
    stroke: { points: [[0, 0], [10, 10]],
      color: "#8f00ff" } });
  assert.equal(stroked.intents[0].type,
    "drawanim-frame");
  assert.equal(stroked.current.strokes[0].color,
    "#8F00FF");
  d.frameOp({ action: "duplicate" });
  d.frameOp({ action: "add", hold: 3 });
  const view = d.frameOp({ action: "view" });
  assert.equal(view.frames.length, 3);
  assert.equal(view.totalDurationMs, 500);
  assert.deepEqual(view.onion.before, [1]);
  assert.equal(d.frameOp({ action: "add-stroke",
    stroke: { points: [] } }).error, "bad-points");
  d.frameOp({ action: "undo" });
  assert.equal(d.frameOp({ action: "view" })
    .frames.length, 2);
});

check("drawanim: layers lock, playback loop/pingpong",
  () => {
  const d = DrawingAnimation
    .createDrawingAnimation();
  d.projectOp({ action: "create", title: "Bounce",
    fps: 10, loopMode: "pingpong" });
  const layer = d.layerOp({ action: "add",
    name: "Ink" });
  assert.equal(layer.intents[0].type,
    "drawanim-layer");
  const ink = layer.layers[1];
  d.layerOp({ action: "update", layerId: ink.id,
    locked: true });
  assert.equal(d.frameOp({ action: "add-stroke",
    stroke: { layerId: ink.id,
      points: [[1, 1]] } }).error, "layer-locked");
  d.frameOp({ action: "duplicate" });
  d.frameOp({ action: "duplicate" });
  d.playbackOp({ action: "seek", frameIndex: 0 });
  d.playbackOp({ action: "play", nowMs: 0 });
  const ticked = d.playbackOp({ action: "tick",
    nowMs: 350 });
  assert.equal(ticked.intents[0].type,
    "drawanim-playback");
  assert.equal(ticked.playback.frameIndex, 1);
  assert.equal(ticked.playback.direction, -1);
  assert.equal(ticked.playback.loops, 1);
});

check("drawanim: export plan, snapshot paused", () => {
  const d = DrawingAnimation
    .createDrawingAnimation();
  d.projectOp({ action: "create", title: "Bounce",
    fps: 12 });
  d.frameOp({ action: "duplicate" });
  const plan = d.exportAnimation({
    format: "render-plan" });
  assert.equal(plan.intents[0].type,
    "drawanim-export");
  assert.equal(JSON.parse(plan.text).frames.length,
    2);
  d.playbackOp({ action: "play", nowMs: 0 });
  const fresh = DrawingAnimation
    .createDrawingAnimation();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(d.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.playbackPaused, true);
  assert.equal(fresh.view().frames, 2);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.91 game quest / inventory ----------
check("rpg: quest collect from real inventory", () => {
  const g = GameQuestInventory
    .createGameQuestInventory({ currency: 100 });
  g.inventoryOp({ action: "define-item",
    name: "Herb", kind: "material", value: 10 });
  const quest = g.questOp({ action: "define",
    title: "Gather herbs",
    objectives: [{ kind: "collect",
      targetId: "herb", required: 3 }],
    rewards: { xp: 120, currency: 20 } });
  assert.equal(quest.intents[0].type, "rpg-quest");
  g.questOp({ action: "accept",
    questId: quest.quest.id });
  g.inventoryOp({ action: "add", itemId: "herb",
    count: 3 });
  assert.equal(g.questOp({ action: "list" })
    .quests[0].state, "ready");
  // Selling one un-readies it: no phantom progress.
  g.shopOp({ action: "sell", itemId: "herb",
    count: 1 });
  assert.equal(g.questOp({ action: "list" })
    .quests[0].state, "active");
  g.inventoryOp({ action: "add", itemId: "herb",
    count: 1 });
  const done = g.questOp({ action: "turn-in",
    questId: quest.quest.id });
  assert.equal(done.quest.state, "completed");
  assert.equal(done.levelsGained, 1);
  assert.equal(done.character.level, 2);
  assert.equal(g.inventoryOp({ action: "list" })
    .inventory.stacks.length, 0);
  // Rewards grant exactly once.
  assert.equal(g.questOp({ action: "turn-in",
    questId: quest.quest.id }).ok, false);
});

check("rpg: inventory caps, equip stats, consumable",
  () => {
  const g = GameQuestInventory
    .createGameQuestInventory({ maxSlots: 2,
      capacityGrams: 1000 });
  g.inventoryOp({ action: "define-item",
    name: "Sword", kind: "weapon",
    equipSlot: "weapon", weightGrams: 800,
    stats: { attack: 7 } });
  g.inventoryOp({ action: "define-item",
    name: "Potion", kind: "consumable", heal: 30,
    weightGrams: 100 });
  const added = g.inventoryOp({ action: "add",
    itemId: "sword" });
  assert.equal(added.intents[0].type,
    "rpg-inventory");
  assert.equal(g.inventoryOp({ action: "add",
    itemId: "sword" }).error, "overweight");
  g.inventoryOp({ action: "equip", itemId: "sword" });
  assert.equal(g.characterOp({}).character.stats
    .attack, 12);
  g.characterOp({ action: "damage", amount: 40 });
  g.inventoryOp({ action: "add", itemId: "potion" });
  g.inventoryOp({ action: "use", itemId: "potion" });
  assert.equal(g.characterOp({}).character.health,
    90);
  assert.equal(g.characterOp({}).intents[0].type,
    "rpg-character");
});

check("rpg: shop buy/sell, export, snapshot", () => {
  const g = GameQuestInventory
    .createGameQuestInventory({ currency: 100 });
  g.inventoryOp({ action: "define-item",
    name: "Herb", kind: "material", value: 10 });
  g.shopOp({ action: "set-offers",
    offers: [{ itemId: "herb", price: 12,
      stock: 2 }] });
  const bought = g.shopOp({ action: "buy",
    itemId: "herb", count: 2 });
  assert.equal(bought.intents[0].type, "rpg-shop");
  assert.equal(bought.character.currency, 76);
  assert.equal(g.shopOp({ action: "buy",
    itemId: "herb" }).error, "out-of-stock");
  const sold = g.shopOp({ action: "sell",
    itemId: "herb", count: 1 });
  assert.equal(sold.character.currency, 81);
  const text = g.exportGame({ format: "summary" });
  assert.equal(text.intents[0].type, "rpg-export");
  const fresh = GameQuestInventory
    .createGameQuestInventory();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.stacks, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.92 simulation / particles ----------
check("particle: deterministic seeded checksum", () => {
  const run = () => {
    const s = SimulationParticle
      .createSimulationParticle({ seed: 42 });
    s.presetOp({ action: "apply",
      preset: "fountain" });
    return s.simOp({ action: "step", steps: 60 }).sim;
  };
  const a = run(), b = run();
  assert.equal(a.checksum, b.checksum);
  assert.equal(a.particles, b.particles);
  assert.equal(a.particles > 100, true);
  const other = SimulationParticle
    .createSimulationParticle({ seed: 7 });
  other.presetOp({ action: "apply",
    preset: "fountain" });
  assert.notEqual(other.simOp({ action: "step",
    steps: 60 }).sim.checksum, a.checksum);
});

check("particle: emitters, cap, tick accumulator",
  () => {
  const s = SimulationParticle
    .createSimulationParticle({ seed: 1,
      maxParticles: 50 });
  const scene = s.sceneOp({ action: "configure",
    gravityY: 0, edgeMode: "wrap" });
  assert.equal(scene.intents[0].type,
    "particle-scene");
  const emitter = s.emitterOp({ action: "add",
    name: "Jet", ratePerSec: 0, speed: 100 });
  assert.equal(emitter.intents[0].type,
    "particle-emitter");
  const burst = s.simOp({ action: "burst",
    count: 80, limit: 5 });
  assert.equal(burst.intents[0].type, "particle-sim");
  assert.equal(burst.spawned, 50); // cap held
  assert.equal(burst.sim.dropped, 30);
  assert.equal(burst.particles.length, 5);
  s.simOp({ action: "start", nowMs: 0 });
  const ticked = s.simOp({ action: "tick",
    nowMs: 160 });
  assert.equal(ticked.sim.steps, 10);
});

check("particle: presets, export, snapshot paused",
  () => {
  const s = SimulationParticle
    .createSimulationParticle({ seed: 99 });
  const applied = s.presetOp({ action: "apply",
    preset: "burst" });
  assert.equal(applied.intents[0].type,
    "particle-preset");
  assert.equal(applied.sim.particles, 200);
  assert.equal(s.presetOp({ action: "apply",
    preset: "nope" }).error, "unknown-preset");
  s.simOp({ action: "start", nowMs: 0 });
  const text = s.exportSimulation({
    format: "summary" });
  assert.equal(text.intents[0].type,
    "particle-export");
  const fresh = SimulationParticle
    .createSimulationParticle();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(s.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.simPaused, true);
  assert.equal(restored.particles, 200);
  assert.equal(restored.checksum,
    s.view().sim.checksum);
  assert.equal(fresh.restore(null).ok, false);
});



// ---------- 0.99.93 circuit / electronics ----------
check("circuit: divider solve + probe + wire alias",
  () => {
  const c = CircuitElectronics
    .createCircuitElectronics({
      preset: "voltage-divider" });
  const solved = c.solveOp({ nowMs: 0 });
  assert.equal(solved.intents[0].type,
    "circuit-solve");
  assert.equal(solved.ok, true);
  assert.equal(Math.abs(
    solved.solution.nodeVolts.mid - 6) < 0.001,
    true);
  const probe = c.probeOp({ action: "read" });
  assert.equal(probe.intents[0].type,
    "circuit-probe");
  assert.equal(Math.abs(probe.probes[0].reading - 6)
    < 0.001, true);
  // Wire alias merges nodes: shorting mid to gnd
  // pulls the probe to ~0 and warns on R1 power.
  const wire = c.wireOp({ action: "add",
    nodeA: "mid", nodeB: "gnd" });
  assert.equal(wire.intents[0].type, "circuit-wire");
  c.solveOp({});
  assert.equal(Math.abs(c.probeOp({ action: "read" })
    .probes[0].reading) < 0.001, true);
});

check("circuit: LED loop, switch, warnings, caps",
  () => {
  const c = CircuitElectronics
    .createCircuitElectronics({ preset: "led-loop" });
  const solved = c.solveOp({});
  const led = solved.solution.parts.filter(
    (part) => part.kind === "led")[0];
  assert.equal(Math.abs(led.milliamps - 15.625)
    < 0.01, true);
  assert.equal(led.brightnessPermille > 700, true);
  assert.equal(c.componentOp({ action: "add",
    kind: "wobble" }).error, "bad-kind");
  assert.equal(c.componentOp({ action: "add",
    kind: "resistor", ohms: 0 }).error, "bad-value");
  const sw = CircuitElectronics
    .createCircuitElectronics({
      preset: "switch-lamp" });
  const lampOn = sw.solveOp({}).solution.parts
    .filter((part) => part.kind === "lamp")[0];
  assert.equal(lampOn.milliamps > 400, true);
  const switchPart = sw.componentOp({
    action: "list" }).components.filter(
    (part) => part.kind === "switch")[0];
  sw.componentOp({ action: "toggle",
    componentId: switchPart.id });
  const lampOff = sw.solveOp({}).solution.parts
    .filter((part) => part.kind === "lamp")[0];
  assert.equal(lampOff.milliamps < 0.001, true);
  // A battery across a near-short warns.
  const short = CircuitElectronics
    .createCircuitElectronics();
  short.componentOp({ action: "add", kind: "battery",
    nodeA: "vcc", nodeB: "gnd", volts: 9 });
  short.componentOp({ action: "add", kind: "switch",
    nodeA: "vcc", nodeB: "gnd", closed: true });
  const shorted = short.solveOp({});
  assert.equal(shorted.solution.warnings.some(
    (w) => w.indexOf("short-circuit-risk") === 0),
    true);
});

check("circuit: presets, export, snapshot restore",
  () => {
  const c = CircuitElectronics
    .createCircuitElectronics();
  const applied = c.componentOp({ action: "preset",
    preset: "parallel-lamps" });
  assert.equal(applied.intents[0].type,
    "circuit-component");
  assert.equal(applied.components.length, 3);
  assert.equal(c.componentOp({ action: "preset",
    preset: "nope" }).error, "unknown-preset");
  const netlist = c.exportCircuit({
    format: "netlist" });
  assert.equal(netlist.intents[0].type,
    "circuit-export");
  assert.equal(netlist.text.includes(".end"), true);
  const fresh = CircuitElectronics
    .createCircuitElectronics();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(c.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.components, 3);
  assert.equal(restored.solved, true);
  assert.equal(fresh.restore(null).ok, false);
  assert.equal(c.componentOp({ action: "add",
    kind: "resistor", password: "hunter2" }).error,
    "secret-refused");
});

// ---------- 0.99.94 astronomy / planetarium ----------
check("astro: deterministic sky + observer", () => {
  const run = () => {
    const a = AstronomyPlanetarium
      .createAstronomyPlanetarium({});
    return a.skyOp({
      epochMs: Date.UTC(2026, 11, 23) }).sky;
  };
  const first = run(), second = run();
  assert.deepEqual(first.bodies, second.bodies);
  assert.equal(first.skyState, "night");
  assert.equal(first.bodies.length, 9);
  assert.equal(first.approximate, true);
  const a = AstronomyPlanetarium
    .createAstronomyPlanetarium({});
  const obs = a.observerOp({ action: "set",
    name: "Sydney", latitudeDeg: -33.87,
    longitudeDeg: 151.21 });
  assert.equal(obs.intents[0].type, "astro-observer");
  assert.equal(a.observerOp({ action: "set",
    latitudeDeg: 91 }).error, "bad-latitude");
  const sky = a.skyOp({
    epochMs: Date.UTC(2026, 11, 23) });
  assert.equal(sky.intents[0].type, "astro-sky");
  assert.notEqual(sky.sky.bodies[0].altitudeDeg,
    first.bodies[0].altitudeDeg);
});

check("astro: catalog, custom body, almanac, watch",
  () => {
  const a = AstronomyPlanetarium
    .createAstronomyPlanetarium({});
  const bodies = a.bodyOp({ action: "list" });
  assert.equal(bodies.intents[0].type, "astro-body");
  assert.equal(bodies.bodies.length, 10);
  const added = a.bodyOp({ action: "add-custom",
    name: "Test Rock", kind: "asteroid",
    periodDays: 1200, semiMajorAU: 2.2,
    eccentricity: 0.1 });
  assert.equal(added.ok, true);
  assert.equal(a.bodyOp({ action: "add-custom",
    name: "Test Rock", periodDays: 10,
    semiMajorAU: 1 }).error, "bad-name");
  assert.equal(a.bodyOp({ action: "watch",
    bodyId: "jupiter" }).watchlist.length, 1);
  const alm = a.skyOp({ action: "almanac",
    bodyId: "sun", epochMs: Date.UTC(2026, 11, 23) });
  assert.equal(alm.almanac.riseEpochMs !== null,
    true);
  assert.equal(alm.almanac.setEpochMs >
    alm.almanac.riseEpochMs, true);
  assert.equal(alm.almanac.transit.altitudeDeg > 10,
    true);
});

check("astro: tour, export, snapshot paused", () => {
  const a = AstronomyPlanetarium
    .createAstronomyPlanetarium({});
  const tour = a.tourOp({ action: "create",
    title: "Evening", stops: ["moon", "jupiter"] });
  assert.equal(tour.intents[0].type, "astro-tour");
  a.tourOp({ action: "start",
    tourId: tour.tour.id, nowMs: 0 });
  const next = a.tourOp({ action: "next",
    tourId: tour.tour.id, nowMs: 1 });
  assert.equal(next.tour.currentStop.bodyId,
    "jupiter");
  const text = a.exportSky({ format: "summary",
    epochMs: Date.UTC(2026, 11, 23) });
  assert.equal(text.intents[0].type, "astro-export");
  const fresh = AstronomyPlanetarium
    .createAstronomyPlanetarium({});
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(a.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.toursPaused, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.95 chemistry / periodic ----------
check("chem: 118 elements, config, compare", () => {
  const c = ChemistryPeriodic
    .createChemistryPeriodic();
  const all = c.elementOp({ action: "list" });
  assert.equal(all.intents[0].type, "chem-element");
  assert.equal(all.elements.length, 118);
  const iron = c.elementOp({ action: "view",
    element: "Fe" }).element;
  assert.equal(iron.atomicNumber, 26);
  assert.equal(iron.electronConfig.includes("3d6"),
    true);
  assert.equal(c.elementOp({ action: "filter",
    category: "noble" }).elements.length, 6);
  const cmp = c.elementOp({ action: "compare",
    element: "Na", other: "Cl" });
  assert.equal(cmp.bondHint, "mostly-ionic");
  assert.equal(c.elementOp({ action: "view",
    element: "Xx" }).error, "unknown-element");
});

check("chem: formula, hydrate, empirical, grams",
  () => {
  const c = ChemistryPeriodic
    .createChemistryPeriodic();
  const water = c.compoundOp({ formula: "H2O",
    grams: 36.03 });
  assert.equal(water.intents[0].type,
    "chem-compound");
  assert.equal(Math.abs(water.compound.molarMass -
    18.015) < 0.001, true);
  assert.equal(Math.abs(water.compound.moles - 2)
    < 0.001, true);
  const hydrate = c.compoundOp({
    formula: "CuSO4.5H2O" }).compound;
  assert.equal(hydrate.counts.H, 10);
  assert.equal(Math.abs(hydrate.molarMass - 249.68)
    < 0.05, true);
  const glucose = c.compoundOp({
    formula: "C6H12O6" }).compound;
  assert.equal(glucose.empiricalFormula, "CH2O");
  assert.equal(glucose.commonName, "glucose");
  assert.equal(c.compoundOp({ formula: "H2Xx" })
    .error, "bad-formula");
  assert.equal(c.compoundOp({ action: "save",
    formula: "NaCl" }).saved.length, 1);
});

check("chem: balance, stoichiometry, lab, snapshot",
  () => {
  const c = ChemistryPeriodic
    .createChemistryPeriodic();
  const balanced = c.reactionOp({
    equation: "CH4 + O2 -> CO2 + H2O" });
  assert.equal(balanced.intents[0].type,
    "chem-reaction");
  assert.equal(balanced.reaction.equation,
    "CH4 + 2O2 -> CO2 + 2H2O");
  assert.equal(c.reactionOp({
    equation: "H+ + OH- -> H2O" }).ok, true);
  assert.equal(c.reactionOp({
    equation: "H2 -> O2" }).error,
    "cannot-balance");
  const stoich = c.reactionOp({
    action: "stoichiometry",
    equation: "H2 + O2 -> H2O",
    amounts: { H2: 4, O2: 32 } });
  assert.equal(stoich.reaction.limitingReagent,
    "H2");
  const lab = c.labOp({ action: "add",
    formula: "HCl", grams: 100,
    hazards: ["corrosive"] });
  assert.equal(lab.intents[0].type, "chem-lab");
  assert.equal(lab.hazardEntries, 1);
  assert.equal(c.labOp({ action: "dilute",
    c1: 2, v1: 50, c2: 0.5 }).calc.v2, 200);
  assert.equal(c.labOp({ action: "ph",
    molarity: 0.01, kind: "acid" }).calc.ph, 2);
  const text = c.exportChem({ format: "csv" });
  assert.equal(text.intents[0].type, "chem-export");
  assert.equal(text.text.split("\n").length, 120);
  const fresh = ChemistryPeriodic
    .createChemistryPeriodic();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(c.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.lab, 1);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.96 geography / quiz atlas ----------
check("geo: catalog, distance, nearest, search",
  () => {
  const g = GeographyQuizAtlas
    .createGeographyQuizAtlas({});
  const all = g.placeOp({ action: "list" });
  assert.equal(all.intents[0].type, "geo-place");
  assert.equal(all.places.length, 56);
  const dist = g.placeOp({ action: "distance",
    fromId: "united-kingdom", toId: "france" });
  assert.equal(dist.distanceKm > 300 &&
    dist.distanceKm < 400, true);
  assert.equal(dist.compass, "SE");
  const near = g.placeOp({ action: "nearest",
    placeId: "france", limit: 3 });
  assert.equal(near.nearest.length, 3);
  assert.equal(near.nearest[0].distanceKm <=
    near.nearest[1].distanceKm, true);
  assert.equal(g.placeOp({ action: "search",
    query: "paris" }).places[0].name, "France");
  assert.equal(g.placeOp({ action: "filter",
    region: "Oceania" }).places.length, 2);
});

check("geo: atlas marks, route legs", () => {
  const g = GeographyQuizAtlas
    .createGeographyQuizAtlas({});
  const marked = g.atlasOp({ action: "mark",
    placeId: "japan", field: "visited" });
  assert.equal(marked.intents[0].type, "geo-atlas");
  assert.equal(marked.counts.visited, 1);
  g.atlasOp({ action: "route-add",
    placeId: "united-kingdom" });
  g.atlasOp({ action: "route-add",
    placeId: "france" });
  const routed = g.atlasOp({ action: "route-add",
    placeId: "italy" });
  assert.equal(routed.route.legs.length, 2);
  assert.equal(routed.route.totalKm > 1000, true);
  assert.equal(g.atlasOp({ action: "mark",
    placeId: "atlantis" }).error, "unknown-place");
});

check("geo: seeded quiz, mastery, snapshot paused",
  () => {
  const run = () => {
    const g = GeographyQuizAtlas
      .createGeographyQuizAtlas({});
    return g.quizOp({ action: "start",
      mode: "capital", count: 3, seed: 7,
      nowMs: 0 }).quiz.current;
  };
  assert.deepEqual(run(), run());
  const g = GeographyQuizAtlas
    .createGeographyQuizAtlas({});
  const started = g.quizOp({ action: "start",
    mode: "capital", count: 2, seed: 7, nowMs: 0 });
  assert.equal(started.intents[0].type, "geo-quiz");
  // Answer by picking the choice that the prompt
  // asks for, via a fresh deterministic replay is
  // brittle; instead answer index 0 and check the
  // bookkeeping either way, then finish.
  const first = g.quizOp({ action: "answer",
    choiceIndex: 0, nowMs: 1000 });
  assert.equal(first.quiz.answered, 1);
  assert.equal(typeof first.feedback.correct,
    "boolean");
  assert.equal(first.feedback.answer.length > 0,
    true);
  const fresh = GeographyQuizAtlas
    .createGeographyQuizAtlas({});
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.quizPaused, true);
  assert.equal(restored.placesSeen, 1);
  const progress = g.progressOp({ action: "view" });
  assert.equal(progress.intents[0].type,
    "geo-progress");
  assert.equal(progress.attempts, 1);
  const text = g.exportGeo({ format: "summary" });
  assert.equal(text.intents[0].type, "geo-export");
  assert.equal(fresh.restore(null).ok, false);
});



// ---------- 0.99.97 physics / mechanics ----------
check("phys: projectile, energy, determinism", () => {
  const run = () => {
    const p = PhysicsMechanics
      .createPhysicsMechanics();
    return p.simOp({ action: "advance",
      steps: 240 }).bodies[0];
  };
  assert.deepEqual(run(), run());
  const ball = run();
  assert.equal(ball.xM, 10);
  assert.ok(Math.abs(ball.yM - 5.325) < 0.01);
  assert.ok(Math.abs(ball.vyMps - 0.19) < 0.001);
  const p = PhysicsMechanics
    .createPhysicsMechanics();
  const before = p.measureOp({}).energy.totalJ;
  p.simOp({ action: "advance", steps: 240 });
  const after = p.measureOp(
    { action: "record", label: "apex-ish" });
  assert.equal(after.intents[0].type,
    "phys-measure");
  // Semi-implicit Euler at 240 Hz: near-conserved.
  assert.ok(Math.abs(after.energy.totalJ -
    before) < 1);
  assert.equal(after.measures.length, 1);
});

check("phys: elastic collision swaps velocities",
  () => {
  const p = PhysicsMechanics
    .createPhysicsMechanics();
  const preset = p.worldOp({ action: "preset",
    preset: "elastic-collision" });
  assert.equal(preset.intents[0].type,
    "phys-world");
  const sim = p.simOp({ action: "advance",
    steps: 480 });
  assert.equal(sim.intents[0].type, "phys-sim");
  assert.equal(sim.collisions >= 1, true);
  assert.equal(sim.bodies[0].vxMps, -3);
  assert.equal(sim.bodies[1].vxMps, 3);
  assert.equal(p.bodyOp({ action: "add",
    massKg: -1 }).error, "bad-body");
  assert.equal(p.bodyOp({ action: "add",
    massKg: 1, token: "x" }).error,
    "secret-refused");
});

check("phys: spring, snapshot paused, export", () => {
  const p = PhysicsMechanics
    .createPhysicsMechanics();
  p.worldOp({ action: "preset",
    preset: "spring-oscillator" });
  const e0 = p.measureOp({}).energy.totalJ;
  assert.equal(e0, 25);
  p.simOp({ action: "run", steps: 120 });
  const fresh = PhysicsMechanics
    .createPhysicsMechanics();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(p.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.simPaused, true);
  assert.equal(fresh.view().state, "paused");
  const text = p.exportPhys({ format: "csv" });
  assert.equal(text.intents[0].type, "phys-export");
  assert.equal(text.text.split("\n").length, 3);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.98 math graph / function ----------
check("math: parser, implicit mult, params", () => {
  const m = MathGraphExplorer
    .createMathGraphExplorer();
  const added = m.functionOp({ action: "add",
    id: "g", expression: "a*x^2+2x" });
  assert.equal(added.intents[0].type,
    "math-function");
  m.paramOp({ action: "set", name: "a",
    value: 3 });
  assert.equal(m.analysisOp({ action: "evaluate",
    functionId: "g", x: 2 }).y, 16);
  assert.equal(m.functionOp({ action: "add",
    expression: "evil(x)" }).ok, false);
  assert.equal(m.functionOp({ action: "add",
    expression: "x; process.exit()" }).ok, false);
  assert.equal(m.parseExpression(
    "sin(x)+pi").ok, true);
});

check("math: derivative, integral, roots, extrema",
  () => {
  const m = MathGraphExplorer
    .createMathGraphExplorer();
  m.functionOp({ action: "add", id: "sq",
    expression: "x^2-4" });
  assert.equal(m.analysisOp({
    action: "derivative", functionId: "sq",
    x: 3 }).derivative, 6);
  const integral = m.analysisOp({
    action: "integral", functionId: "sq",
    from: 0, to: 1 });
  assert.ok(Math.abs(integral.integral +
    11 / 3) < 1e-9);
  const roots = m.analysisOp({ action: "roots",
    functionId: "sq", xMin: -5, xMax: 5 });
  assert.deepEqual(roots.roots.map((r) => r.x),
    [-2, 2]);
  const extrema = m.analysisOp({
    action: "extrema", functionId: "sq",
    xMin: -5, xMax: 5 });
  assert.equal(extrema.extrema.length, 1);
  assert.equal(extrema.extrema[0].kind, "minimum");
  assert.ok(Math.abs(extrema.extrema[0].x) < 0.02);
});

check("math: sampling breaks, snapshot, export",
  () => {
  const m = MathGraphExplorer
    .createMathGraphExplorer();
  m.functionOp({ action: "clear" });
  m.functionOp({ action: "preset",
    preset: "reciprocal" });
  const graph = m.graphOp({ action: "sample",
    points: 401 });
  assert.equal(graph.intents[0].type,
    "math-graph");
  assert.ok(graph.series[0].segments.length >= 2);
  const fresh = MathGraphExplorer
    .createMathGraphExplorer();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot()))).ok, true);
  assert.equal(fresh.view().functions, 1);
  const text = m.exportMath({ format: "csv",
    points: 5 });
  assert.equal(text.intents[0].type,
    "math-export");
  assert.equal(text.text.split("\n").length, 6);
  assert.equal(fresh.restore(
    { functions: [{ expression: "nope(" }] }).ok,
    false);
});

// ---------- 0.99.99 history timeline atlas ----------
check("hist: catalog, search, era, filter", () => {
  const h = HistoryTimelineAtlas
    .createHistoryTimelineAtlas();
  const all = h.eventOp({ action: "list" });
  assert.equal(all.intents[0].type, "hist-event");
  assert.equal(all.events.length, 53);
  assert.equal(all.events[0].year, -10000);
  assert.equal(all.events[0].era, "prehistory");
  const moon = h.eventOp({ action: "search",
    query: "moon" });
  assert.equal(moon.events[0].title,
    "Apollo 11 Moon landing");
  const ancient = h.eventOp({ action: "filter",
    era: "ancient", minSignificance: 5 });
  assert.ok(ancient.events.length >= 3);
  assert.equal(h.eventOp({ action: "view",
    eventId: "atlantis" }).error,
    "unknown-event");
});

check("hist: layout lanes, density, contemporaries",
  () => {
  const h = HistoryTimelineAtlas
    .createHistoryTimelineAtlas();
  const layout = h.timelineOp({ action: "layout",
    fromYear: 1900, toYear: 2000 });
  assert.equal(layout.intents[0].type,
    "hist-timeline");
  assert.ok(layout.lanes >= 2);
  assert.ok(layout.items.every(
    (item) => item.lane < layout.lanes));
  const density = h.timelineOp(
    { action: "density" });
  assert.ok(density.eras.contemporary >= 10);
  const peers = h.timelineOp({
    action: "contemporaries",
    eventId: "apollo-11-moon-landing",
    windowYears: 15 });
  assert.ok(peers.contemporaries.some(
    (e) => e.title.includes("ARPANET")));
});

check("hist: marks, tour, snapshot paused, export",
  () => {
  const h = HistoryTimelineAtlas
    .createHistoryTimelineAtlas();
  const marked = h.atlasOp({ action: "mark",
    eventId: "apollo-11-moon-landing",
    field: "bookmarked" });
  assert.equal(marked.intents[0].type,
    "hist-atlas");
  assert.equal(marked.counts.bookmarked, 1);
  const tour = h.tourOp({ action: "start",
    fromYear: 1900, toYear: 2000,
    minSignificance: 5 });
  assert.equal(tour.intents[0].type, "hist-tour");
  assert.ok(tour.tour.total >= 3);
  h.tourOp({ action: "next" });
  const fresh = HistoryTimelineAtlas
    .createHistoryTimelineAtlas();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(h.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.tourPaused, true);
  const text = h.exportHist({ format: "csv" });
  assert.equal(text.intents[0].type,
    "hist-export");
  assert.equal(text.text.split("\n").length, 54);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.99 art / color theory ----------
check("art: parse, convert, contrast, nearest",
  () => {
  const a = ArtColorStudio.createArtColorStudio();
  const red = a.colorOp({ action: "parse",
    color: "#ff0000" });
  assert.equal(red.intents[0].type, "art-color");
  assert.equal(red.color.hsl.h, 0);
  assert.equal(red.nearest.name, "red");
  const white = a.colorOp({ action: "parse",
    color: "white" });
  assert.ok(Math.abs(white.color.lab.l - 100) <
    0.1);
  const contrast = a.colorOp({
    action: "contrast", foreground: "#000",
    background: "#fff" });
  assert.equal(contrast.ratio, 21);
  assert.equal(contrast.wcag.aaaNormal, true);
  assert.equal(a.colorOp({ action: "parse",
    color: "not-a-color" }).error, "bad-color");
});

check("art: harmonies, palette audit, mixing", () => {
  const a = ArtColorStudio.createArtColorStudio();
  const harmony = a.harmonyOp({
    color: "#ff0000", kind: "complementary",
    saveAs: "red-cyan" });
  assert.equal(harmony.intents[0].type,
    "art-harmony");
  assert.deepEqual(harmony.colors.map(
    (c) => c.hex), ["#FF0000", "#00FFFF"]);
  const audit = a.paletteOp({ action: "audit",
    paletteId: "red-cyan" });
  assert.equal(audit.intents[0].type,
    "art-palette");
  assert.equal(audit.audit.length, 2);
  const mixed = a.colorOp({ action: "mix",
    color: "#000000", withColor: "#ffffff",
    amount: 0.5 });
  assert.equal(mixed.color.hex, "#808080");
  const preset = a.paletteOp({ action: "preset",
    preset: "bright-cool" });
  assert.equal(preset.palette.colors.length, 5);
});

check("art: gradient spaces, vision, snapshot",
  () => {
  const a = ArtColorStudio.createArtColorStudio();
  const gradient = a.gradientOp({
    action: "create", name: "ink",
    stops: ["#000000", "#ffffff"], samples: 3 });
  assert.equal(gradient.intents[0].type,
    "art-gradient");
  assert.equal(gradient.samples[1].color.hex,
    "#808080");
  assert.ok(gradient.css.startsWith(
    "linear-gradient("));
  const lab = a.gradientOp({ space: "lab",
    stops: ["#ff0000", "#0000ff"], samples: 5 });
  assert.equal(lab.samples.length, 5);
  const sim = a.colorOp({
    action: "simulate-vision", color: "#ff0000",
    kind: "deuteranopia" });
  assert.equal(sim.approximate, true);
  assert.notEqual(sim.color.hex, "#FF0000");
  const fresh = ArtColorStudio
    .createArtColorStudio();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(a.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.gradients, 1);
  const text = a.exportArt({ format: "css" });
  assert.equal(text.intents[0].type, "art-export");
  assert.equal(fresh.restore(null).ok, false);
});



// ---------- 0.99.99 biology / cell explorer ----------
check("bio: cells, organelles, compare, layout", () => {
  const b = BiologyCellExplorer.createBiologyCellExplorer();
  const plant = b.cellOp({ action: "select", cellId: "plant" });
  assert.equal(plant.intents[0].type, "bio-cell");
  assert.equal(plant.cell.photosynthetic, true);
  const cmp = b.cellOp({ action: "compare", a: "plant", b: "animal" });
  assert.ok(cmp.compare.onlyA.includes("chloroplast"));
  assert.ok(cmp.compare.onlyB.includes("lysosome"));
  const layout = b.organelleOp({ action: "layout", cellId: "plant" });
  assert.equal(layout.intents[0].type, "bio-organelle");
  assert.equal(layout.layout[0].organelleId, "nucleus");
  assert.equal(layout.layout[0].xPermille, 500);
  assert.equal(b.cellOp({ action: "view", cellId: "atlantis" }).error,
    "unknown-cell");
});
check("bio: DNA, translation, ORF, Punnett", () => {
  const b = BiologyCellExplorer.createBiologyCellExplorer();
  const dna = b.geneticsOp({ action: "analyse", sequence: "ATGGCTTAA" });
  assert.equal(dna.intents[0].type, "bio-genetics");
  assert.equal(dna.protein, "MA*");
  assert.equal(dna.reverseComplement, "TTAAGCCAT");
  assert.equal(dna.longestOrf.protein, "MA");
  assert.equal(dna.gcPercent, 33.33);
  assert.equal(b.geneticsOp({ action: "mutation", from: "GCT",
    to: "TAA" }).effect, "nonsense");
  assert.deepEqual(b.geneticsOp({ action: "punnett", parentA: "Aa",
    parentB: "Aa" }).phenotypeRatio, { dominant: 3, recessive: 1 });
  assert.equal(b.geneticsOp({ action: "analyse", sequence: "ACGX" })
    .error, "bad-sequence");
});
check("bio: growth, enzyme, osmosis, snapshot", () => {
  const b = BiologyCellExplorer.createBiologyCellExplorer();
  const growth = b.simOp({ action: "growth", start: 100, rate: 0.5,
    capacity: 1000, steps: 40 });
  assert.equal(growth.intents[0].type, "bio-sim");
  assert.ok(growth.finalPopulation > 990 &&
    growth.finalPopulation <= 1000);
  assert.equal(b.simOp({ action: "enzyme", vmax: 100, km: 5 })
    .rateAtKm, 50);
  const osmosis = b.simOp({ action: "osmosis", inside: 1, outside: 2,
    cellId: "plant" });
  assert.equal(osmosis.tonicity, "hypertonic");
  assert.ok(osmosis.cellEffect.includes("plasmolysis"));
  b.cellOp({ action: "add", name: "Demo cell",
    organelleIds: ["nucleus", "ribosome"] });
  const fresh = BiologyCellExplorer.createBiologyCellExplorer();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(b.snapshot()))).ok, true);
  assert.equal(fresh.view().cells, 9);
  const text = b.exportBio({ format: "csv" });
  assert.equal(text.intents[0].type, "bio-export");
  assert.equal(text.text.split("\n").length, 10);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.99 geology / earth model ----------
check("earth: layers, depth, cross-section", () => {
  const g = GeologyEarthModel.createGeologyEarthModel();
  const deep = g.layerOp({ action: "at-depth", depthKm: 3000 });
  assert.equal(deep.intents[0].type, "earth-layer");
  assert.deepEqual(deep.atDepth.map((l) => l.id), ["outer-core"]);
  const section = g.layerOp({ action: "cross-section" });
  assert.equal(section.rings.length, 7);
  assert.ok(section.rings[0].innerPermille > 990);
  assert.equal(section.rings[6].innerPermille, 0);
  assert.equal(g.layerOp({ action: "pressure", depthKm: 6371 })
    .pressureGPa, 360);
  assert.equal(g.layerOp({ action: "at-depth", depthKm: 99999 })
    .error, "bad-depth");
});
check("earth: rocks, identify, Mohs, cycle", () => {
  const g = GeologyEarthModel.createGeologyEarthModel();
  const found = g.rockOp({ action: "identify",
    kind: "metamorphic", texture: "banded" });
  assert.equal(found.intents[0].type, "earth-rock");
  assert.equal(found.candidates[0].rock.id, "gneiss");
  const mohs = g.rockOp({ action: "mohs", hardness: 6.5 });
  assert.ok(mohs.scratches.includes("feldspar"));
  assert.ok(mohs.scratchedBy.includes("quartz"));
  assert.deepEqual(g.rockOp({ action: "cycle", from: "igneous",
    to: "sedimentary" }).path,
    ["igneous", "sediment", "sedimentary"]);
  assert.equal(g.rockOp({ action: "view", rockId: "unobtainium" })
    .error, "unknown-rock");
});
check("earth: plates, quakes, time, snapshot", () => {
  const g = GeologyEarthModel.createGeologyEarthModel();
  const boundary = g.plateOp({ action: "boundary",
    kind: "convergent" });
  assert.equal(boundary.intents[0].type, "earth-plate");
  assert.ok(boundary.detail.features.length >= 3);
  assert.equal(g.plateOp({ action: "classify", vx: -40, vy: 5 })
    .boundary, "convergent");
  const quake = g.quakeOp({ action: "magnitude", magnitude: 7,
    compareMagnitude: 6 });
  assert.equal(quake.intents[0].type, "earth-quake");
  assert.equal(quake.energyRatio, 31.623);
  assert.equal(g.quakeOp({ action: "distance", lagSeconds: 10 })
    .ruleOfThumbKm, 80);
  assert.equal(g.quakeOp({ action: "time", ma: 100 })
    .period.name, "Cretaceous");
  assert.equal(g.quakeOp({ action: "dating", halfLifeYears: 5730,
    remainingFraction: 0.25 }).ageYears, 11460);
  g.rockOp({ action: "mark", rockId: "granite" });
  const fresh = GeologyEarthModel.createGeologyEarthModel();
  assert.equal(fresh.restore(JSON.parse(
    JSON.stringify(g.snapshot()))).ok, true);
  assert.equal(fresh.view().collected, 1);
  const text = g.exportEarth({ format: "csv" });
  assert.equal(text.intents[0].type, "earth-export");
  assert.equal(text.text.split("\n").length, 19);
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.99 weather simulation lab ----------
check("wx: atmosphere, moisture, wind, fronts", () => {
  const w = WeatherSimulationLab.createWeatherSimulationLab();
  const moist = w.atmosphereOp({ action: "moisture", tempC: 20,
    relativeHumidity: 50 });
  assert.equal(moist.intents[0].type, "wx-atmosphere");
  assert.ok(Math.abs(moist.dewPointC - 9.25) < 0.1);
  assert.ok(moist.cloudBaseM > 1000);
  const wind = w.atmosphereOp({ action: "wind", windMs: 10,
    directionDeg: 225 });
  assert.equal(wind.compass, "SW");
  assert.equal(wind.beaufort, 5);
  const front = w.frontOp({ action: "passage", kind: "cold",
    tempBeforeC: 24 });
  assert.equal(front.intents[0].type, "wx-front");
  assert.equal(front.tempAfterC, 16);
  assert.equal(w.frontOp({ action: "pressure-system", system: "low",
    hemisphere: "north" }).rotation, "counterclockwise");
  assert.equal(w.frontOp({ action: "pressure-system", system: "low",
    hemisphere: "south" }).rotation, "clockwise");
});
check("wx: deterministic grid sim + snapshot", () => {
  const make = () => {
    const w = WeatherSimulationLab.createWeatherSimulationLab();
    w.simOp({ action: "preset", preset: "cold-front", seed: 7 });
    return w;
  };
  const a = make();
  const runA = a.simOp({ action: "run", steps: 20 });
  assert.equal(runA.intents[0].type, "wx-sim");
  assert.equal(runA.sim.steps, 20);
  const runB = make().simOp({ action: "run", steps: 20 });
  assert.equal(runB.sim.checksum, runA.sim.checksum);
  assert.ok(runA.sim.meanTempC < 8);
  const fresh = WeatherSimulationLab.createWeatherSimulationLab();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(a.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.simPaused, true);
  assert.equal(restored.sim.checksum, runA.sim.checksum);
  assert.equal(fresh.restore(null).ok, false);
});
check("wx: trend toy, flags, export", () => {
  const w = WeatherSimulationLab.createWeatherSimulationLab();
  const trend = w.forecastOp({ action: "trend",
    observations: [10, 12, 14], horizon: 2 });
  assert.equal(trend.intents[0].type, "wx-forecast");
  assert.deepEqual(trend.forecast.map((f) => f.tempC), [16, 18]);
  assert.equal(trend.toyModel, true);
  const flags = w.forecastOp({ action: "flags", observations: [
    { tempC: 36, pressureHpa: 1010 },
    { tempC: 37, pressureHpa: 1002 }] });
  assert.ok(flags.flags.includes("heat-flag"));
  assert.ok(flags.flags.includes("falling-pressure-flag"));
  w.simOp({ action: "preset", preset: "uniform" });
  const text = w.exportWx({ format: "summary" });
  assert.equal(text.intents[0].type, "wx-export");
  assert.ok(text.text.includes("toy"));
  assert.equal(w.forecastOp({ action: "trend", observations: [10] })
    .error, "need-observations");
});

// ---------- 0.99.99 robotics / arm simulator ----------
check("robot: presets, FK, analytic IK", () => {
  const r = RoboticsArmSimulator
    .createRoboticsArmSimulator();
  const loaded = r.armOp({ action: "preset",
    presetId: "tabletop" });
  assert.equal(loaded.intents[0].type, "robot-arm");
  assert.equal(loaded.arm.endEffector.x, 0.75);
  const fk = r.kinematicsOp({ action: "forward",
    anglesDeg: [90, -90] });
  assert.equal(fk.intents[0].type,
    "robot-kinematics");
  assert.deepEqual(fk.pose.endEffector,
    { x: 0.35, y: 0.4, reachM: 0.531507,
      toolAngleDeg: 0 });
  const ik = r.kinematicsOp({ action: "inverse",
    x: 0.4, y: 0.35, apply: true });
  assert.equal(ik.method, "analytic-two-link");
  assert.deepEqual(ik.anglesDeg, [0, 90]);
  assert.equal(r.kinematicsOp({ action: "inverse",
    x: 5, y: 0 }).reached, false);
  assert.equal(r.armOp({ action: "preset",
    presetId: "nope" }).error, "unknown-preset");
});
check("robot: CCD, Jacobian, torque, workspace", () => {
  const make = () => {
    const r = RoboticsArmSimulator
      .createRoboticsArmSimulator();
    r.armOp({ action: "preset", presetId: "bench" });
    return r;
  };
  const a = make().kinematicsOp({ action: "inverse",
    x: 0.4, y: 0.3 });
  const b = make().kinematicsOp({ action: "inverse",
    x: 0.4, y: 0.3 });
  assert.equal(a.method, "ccd");
  assert.equal(a.reached, true);
  assert.deepEqual(a.anglesDeg, b.anglesDeg);
  const r = make();
  r.armOp({ action: "preset", presetId: "tabletop" });
  const jac = r.kinematicsOp({ action: "jacobian",
    anglesDeg: [0, 90] });
  assert.ok(jac.jacobian.manipulability > 0.1);
  assert.equal(jac.jacobian.singular, false);
  assert.equal(r.kinematicsOp({ action: "jacobian",
    anglesDeg: [0, 0] }).jacobian.singular, true);
  const torque = r.kinematicsOp({ action: "torque",
    anglesDeg: [0, 0], payloadKg: 1 });
  assert.ok(Math.abs(torque.gravityTorquesNm[0] -
    14.2196) < 0.001);
  assert.equal(r.kinematicsOp({ action: "workspace",
    samples: 8 }).maxReachM, 0.75);
});
check("robot: program, safety, snapshot, export", () => {
  const r = RoboticsArmSimulator
    .createRoboticsArmSimulator();
  r.armOp({ action: "preset", presetId: "tabletop" });
  r.programOp({ action: "add-waypoint",
    name: "up", anglesDeg: [90, -90] });
  const wp = r.programOp({ action: "add-waypoint",
    name: "reach", x: 0.4, y: 0.35 });
  assert.equal(wp.intents[0].type, "robot-program");
  const traj = r.programOp({ action: "trajectory",
    fromAnglesDeg: [0, 0], toAnglesDeg: [90, 0],
    maxJointSpeedDegS: 90, easing: "linear",
    samples: 3 });
  assert.equal(traj.trajectory.durationSeconds, 1);
  assert.equal(traj.trajectory.samples.length, 3);
  r.safetyOp({ action: "add-obstacle", x: 0.2,
    y: 0, radiusM: 0.05 });
  const checkResult = r.safetyOp({ action: "check",
    anglesDeg: [0, 0], payloadKg: 0 });
  assert.equal(checkResult.intents[0].type,
    "robot-safety");
  assert.ok(checkResult.warnings.includes(
    "obstacle-intersection"));
  r.programOp({ action: "start" });
  r.programOp({ action: "step" });
  const fresh = RoboticsArmSimulator
    .createRoboticsArmSimulator();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(r.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.programPaused, true);
  assert.equal(restored.waypoints, 2);
  assert.equal(r.exportArm({ format: "csv" })
    .intents[0].type, "robot-export");
  assert.equal(r.armOp({ action: "view",
    token: "x" }).error, "secret-refused");
  assert.equal(fresh.restore(null).ok, false);
});

// ---------- 0.99.99 marine / navigation model ----------
check("marine: ports, compass, nearest", () => {
  const m = MarineNavigationModel
    .createMarineNavigationModel();
  assert.equal(m.view().ports, 18);
  const compass = m.portOp({ action: "compass",
    degrees: 45 });
  assert.equal(compass.intents[0].type,
    "marine-port");
  assert.equal(compass.compass, "NE");
  assert.equal(compass.reciprocalCompass, "SW");
  assert.equal(m.portOp({ action: "nearest",
    lat: 37.8, lon: -122.4 }).port.code, "SFO");
  assert.equal(m.portOp({ action: "view",
    code: "XXX" }).error, "unknown-port");
});
check("marine: legs, current, dead reckoning, fix", () => {
  const m = MarineNavigationModel
    .createMarineNavigationModel();
  const leg = m.routeOp({ action: "leg",
    from: "SFO", to: "LAX", boatSpeedKt: 8 });
  assert.equal(leg.intents[0].type, "marine-route");
  assert.ok(Math.abs(leg.distanceNm - 317.29) < 0.5);
  assert.equal(leg.compass, "SE");
  const current = m.routeOp({ action: "leg",
    courseDeg: 90, distanceNm: 60, boatSpeedKt: 6,
    currentSetDeg: 180, currentDriftKt: 2 });
  assert.ok(Math.abs(current.current.headingDeg -
    70.53) < 0.01);
  assert.ok(Math.abs(current.etaHours - 10.606) <
    0.01);
  const dr = m.routeOp({ action: "dead-reckoning",
    lat: 0, lon: 0, headingDeg: 90, speedKt: 60,
    hours: 1 });
  assert.ok(Math.abs(dr.position.lon - 0.999326) <
    0.0001);
  assert.equal(dr.position.lat, 0);
  const conv = m.routeOp({ action: "convert",
    trueCourseDeg: 90, variationDeg: -12 });
  assert.equal(conv.magneticCourseDeg, 102);
});
check("marine: voyage, tide, clearance, snapshot", () => {
  const m = MarineNavigationModel
    .createMarineNavigationModel();
  const voyage = m.voyageOp({ action: "create",
    name: "Coast hop", codes: ["SFO", "LAX", "SAN"],
    boatSpeedKt: 8, fuelLitresPerHour: 10,
    usableFuelLitres: 1000 });
  assert.equal(voyage.intents[0].type,
    "marine-voyage");
  assert.equal(voyage.voyage.fuelFeasible, true);
  m.voyageOp({ action: "start" });
  const tide = m.tideOp({ action: "height",
    code: "BOS", atHours: 0 });
  assert.equal(tide.intents[0].type, "marine-tide");
  assert.equal(tide.heightM, 1.45);
  const clearance = m.tideOp({ action: "clearance",
    tidalRangeM: 4, atHours: 6.21,
    chartedDepthM: 3, draftM: 2 });
  assert.equal(clearance.underKeelClearanceM, -1);
  assert.equal(clearance.aground, true);
  assert.equal(m.tideOp({ action: "anchor",
    depthM: 10, bowHeightM: 1, scopeRatio: 5 })
    .rodeLengthM, 55);
  assert.equal(m.tideOp({ action: "beaufort",
    windKt: 20 }).beaufort, 5);
  const fresh = MarineNavigationModel
    .createMarineNavigationModel();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(m.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.pausedVoyages, 1);
  assert.equal(m.exportVoyage({ format: "csv" })
    .intents[0].type, "marine-export");
  assert.equal(fresh.restore(null).ok, false);
});

// ------ 0.99.99 interior room designer ------
check("interior: items, doorway, TV distance", () => {
  const e = InteriorRoomDesigner
    .createInteriorRoomDesigner();
  assert.equal(e.view().items, 16);
  const seating = e.itemOp({ action: "filter",
    category: "seating" });
  assert.equal(seating.intents[0].type,
    "interior-item");
  assert.equal(seating.shown, 3);
  const door = e.itemOp({ action: "doorway",
    itemId: "sofa-3" });
  assert.equal(door.fitsUpright, false);
  assert.equal(door.diagonalM, 2.266);
  const tv = e.itemOp({ action: "tv-distance",
    diagonalInches: 55 });
  assert.equal(tv.minDistanceM, 1.67);
  assert.equal(tv.maxDistanceM, 2.27);
  assert.equal(e.itemOp({ action: "view",
    itemId: "nope" }).error, "unknown-item");
  assert.equal(e.itemOp({ action: "list",
    secret: "hunter2" }).error, "secret-refused");
});
check("interior: paint, flooring, lighting, rug",
  () => {
  const e = InteriorRoomDesigner
    .createInteriorRoomDesigner();
  const paint = e.roomOp({ action: "paint",
    widthM: 5, depthM: 4, openings: [
      { kind: "window", widthM: 2, heightM: 1.4 },
      { kind: "door", widthM: 0.9,
        heightM: 2.1 }] });
  assert.equal(paint.intents[0].type,
    "interior-room");
  assert.equal(paint.measure.netWallAreaSqm,
    40.31);
  assert.equal(paint.paintLitres, 8.06);
  assert.equal(paint.tins25L, 4);
  const floor = e.roomOp({ action: "flooring",
    widthM: 5, depthM: 4 });
  assert.equal(floor.flooringSqm, 22);
  assert.equal(floor.packs, 10);
  const light = e.roomOp({ action: "lighting",
    widthM: 5, depthM: 4, roomKind: "living" });
  assert.equal(light.targetLumens, 3000);
  assert.equal(light.bulbs800lm, 4);
  const rug = e.roomOp({ action: "rug",
    widthM: 5, depthM: 4, sofaWidthM: 2.1 });
  assert.equal(rug.suggestedWidthM, 2.5);
});
check("interior: layout, walkway, style, snapshot",
  () => {
  const e = InteriorRoomDesigner
    .createInteriorRoomDesigner();
  const t = e.layoutOp({ action: "template",
    kind: "living" });
  assert.equal(t.intents[0].type,
    "interior-layout");
  assert.equal(t.layout.analysis.valid, true);
  assert.equal(t.layout.analysis.seats, 4);
  assert.equal(t.layout.analysis.walkway
    .reachable, true);
  const blocked = e.layoutOp({ action: "create",
    name: "blocked", room: { widthM: 2,
      depthM: 2 }, placements: [
      { itemId: "wardrobe", x: 0, y: 0.8 },
      { itemId: "wardrobe", x: 0.5, y: 0.8 }] });
  assert.equal(blocked.layout.analysis.valid,
    false);
  assert.equal(blocked.layout.analysis.walkway
    .reachable, false);
  const palette = e.styleOp({ action: "palette",
    baseHex: "#3C40C6", kind: "triadic" });
  assert.equal(palette.intents[0].type,
    "interior-style");
  assert.deepEqual(palette.colors,
    ["#3C40C6", "#C63C40", "#40C63C"]);
  e.layoutOp({ action: "view",
    layoutId: "living-room" });
  e.layoutOp({ action: "run" });
  const fresh = InteriorRoomDesigner
    .createInteriorRoomDesigner();
  const restored = fresh.restore(JSON.parse(
    JSON.stringify(e.snapshot())));
  assert.equal(restored.ok, true);
  assert.equal(restored.pausedLayouts, 1);
  assert.equal(fresh.view().active.placements
    .length, 6);
  assert.equal(e.exportLayout({ format: "csv" })
    .intents[0].type, "interior-export");
  assert.equal(fresh.restore(null).ok, false);
});




















































// ------------- flip clock element (Erin 2026-12-23) -------------
check("flipclock: reference time, only changed digit flips", () => {
  const c = FlipClock.createFlipClock({});
  const t = Date.UTC(2026, 11, 23, 9, 41, 28);
  assert.equal(c.setTime(t, 0, 1000).label, "09:41:28");
  assert.equal(c.view(1000).flipping, false);
  assert.deepEqual(c.setTime(t + 1000, 0, 2000).changed, [5]);
  const top = c.view(2150).cards[5];
  assert.equal(top.phase, "top");
  assert.equal(top.topDigit, "8");
  assert.equal(top.staticTop, "9");
  const bottom = c.view(2450).cards[5];
  assert.equal(bottom.phase, "bottom");
  assert.equal(bottom.bottomDigit, "9");
  const rest = c.view(2600).cards[5];
  assert.equal(rest.flipping, false);
  assert.equal(rest.bottomDigit, "9");
  assert.equal(c.view(2600).a11y.role, "timer");
  assert.equal(c.view(2600).a11y.live, "off");
});
check("flipclock: geometry matches reference cards/colons", () => {
  const c = FlipClock.createFlipClock({});
  const g = c.geometry(760, 128);
  assert.equal(g.cards.length, 6);
  assert.equal(g.colons.length, 2);
  assert.equal(g.cards[0].splitY, 64);
  assert.equal(g.colons[0].dots.length, 2);
  assert.equal(g.cards[5].x + g.cards[5].w <= 760, true);
  assert.equal(c.view(0).colors.card, "#1a1a1a");
});
check("flipclock: 12h, no-seconds, reduced motion, snapshot", () => {
  const c = FlipClock.createFlipClock({ hour12: true,
    seconds: false, theme: "bright-cool",
    reducedMotion: true });
  c.setTime(Date.UTC(2026, 0, 1, 13, 5, 9), 0, 0);
  assert.equal(c.view(0).label, "1:05 PM");
  assert.equal(c.view(0).cards.length, 4);
  assert.equal(c.view(0).cards[0].blank, true);
  assert.equal(c.view(0).colors.colon, "#40e0d0");
  c.setTime(Date.UTC(2026, 0, 1, 13, 6, 9), 0, 100);
  assert.equal(c.view(100).flipping, false);
  const snap = JSON.parse(JSON.stringify(c.snapshot()));
  const n = FlipClock.createFlipClock({});
  assert.equal(n.restore(snap).ok, true);
  assert.equal(n.snapshot().theme, "bright-cool");
  assert.equal(n.restore(null).ok, false);
  assert.equal(n.setTime("nope", 0, 0).ok, false);
});


check("portal: popover descriptor audit + tui", () => {
  const tree = { kind: "col", children: [
    { kind: "button", id: "info", label: "Info" },
    { kind: "popover", id: "pop", label: "Details",
      for: "info", side: "bottom", open: true,
      children: [
        { kind: "label", label: "Anchored" },
        { kind: "button", id: "ok", label: "OK" }] }] };
  const audit = DescriptorA11yAudit.auditDescriptor(tree);
  assert.equal(audit.ok, true, JSON.stringify(audit.errors));
  assert.equal(DescriptorA11yAudit.KINDS
    .includes("popover"), true);
  const src = ViewDescriptors.toTui(tree);
  assert.equal(src.includes(
    'popover "Details" id=pop for=info side=bottom open {'),
    true, src);
  const bad = DescriptorA11yAudit.auditDescriptor(
    { kind: "popover", side: "diagonal" });
  const rules = bad.errors.map((e) => e.rule);
  assert.equal(rules.includes("popover-no-id"), true);
  assert.equal(rules.includes("popover-no-name"), true);
  assert.equal(rules.includes("popover-bad-side"), true);
});

check("widget: accordion/stepper/richtext descriptors", () => {
  const tree = { kind: "col", children: [
    { kind: "accordion", id: "faq", children: [
      { kind: "section", id: "ship", label: "Shipping",
        open: true,
        children: [{ kind: "label", label: "Ships" }] },
      { kind: "section", id: "ret", label: "Returns",
        children: [
          { kind: "button", id: "go", label: "Go" }] }] },
    { kind: "stepper", id: "qty", label: "Quantity",
      min: 0, max: 10, step: 1, value: 3 },
    { kind: "richtext", id: "rt",
      label: "Hello **bold**", selStart: 6, selEnd: 10 }] };
  const audit = DescriptorA11yAudit.auditDescriptor(tree);
  assert.equal(audit.ok, true, JSON.stringify(audit.errors));
  for (const k of ["accordion", "section", "stepper",
      "richtext"])
    assert.equal(DescriptorA11yAudit.KINDS.includes(k),
      true, k);
  // closed section child button is pruned from focus
  assert.deepEqual(audit.focusOrder,
    ["ship", "ret", "qty", "rt"]);
  const src = ViewDescriptors.toTui(tree);
  assert.equal(src.includes("accordion id=faq {"), true, src);
  assert.equal(src.includes(
    'section "Shipping" id=ship open {'), true, src);
  assert.equal(src.includes(
    'stepper "Quantity" id=qty min=0 max=10 step=1 value=3'),
    true, src);
  assert.equal(src.includes(
    'richtext "Hello **bold**" id=rt sel-start=6 sel-end=10'),
    true, src);
  const bad = DescriptorA11yAudit.auditDescriptor(
    { kind: "col", children: [
      { kind: "section", label: "X" },
      { kind: "stepper", label: "Q", min: 5, max: 5 },
      { kind: "richtext", label: "**open" },
      { kind: "accordion", children: [
        { kind: "label", label: "x" }] }] });
  const rules = bad.errors.map((e) => e.rule);
  for (const rule of ["section-outside-accordion",
      "section-no-id", "stepper-no-id",
      "stepper-bad-range", "richtext-no-id",
      "richtext-bad-markup",
      "accordion-child-not-section"])
    assert.equal(rules.includes(rule), true, rule);
});

console.log("\nshell-models: " + passed + " checks ALL PASS");
