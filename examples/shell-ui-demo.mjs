// Shell UI demo (tok-ui 0.99.25-0.99.99):
//   node examples/shell-ui-demo.mjs
// Animation timeline, layout constraints, data
// grid, form wizard, chart graph, tree outline,
// rich text/IME, date/time, color, emoji/symbol,
// font and Bright & Cool icon pickers, menu/
// context menu, dialog/modal stack, tooltip/
// popover, tabs/accordion/carousel, slider/
// range/stepper, progress/spinner/skeleton,
// badge/avatar/presence, pagination/
// breadcrumb/stepper-nav, toast/snackbar queue,
// rating/review, tag/chip/token input,
// search/filter/sort bar, kanban board,
// timeline/activity feed, map pins/clustering,
// calendar scheduler drag, gantt/project
// timeline, mind map/graph editor, flowchart/
// diagram, whiteboard collaboration, spreadsheet
// chart/pivot, terminal multiplexer panes,
// debugger UI, profiler/flame graph, git UI,
// package manager UI, log viewer, API client,
// markdown editor, regex tester, JSON/XML
// editor, diff/merge editor, hex editor,
// archive manager, disk image/ISO,
// font/icon asset manager, calculator/
// converter, translator/dictionary, QR/barcode,
// clipboard OCR queue, RSS/feed reader, podcast/
// audiobook, video call/meeting, screen
// recording/stream, shopping/cart, travel/
// itinerary, home
// automation, habit/
// streak, study/flashcards, language
// learning, music practice, drawing
// animation, game quest/inventory,
// simulation/particles, circuit/electronics,
// astronomy/planetarium, chemistry/periodic,
// geography/quiz atlas, physics/mechanics,
// math graph/function, history timeline atlas,
// art/color theory studio, biology/cell explorer,
// geology/earth explorer, weather simulation lab
// feeding
// one intent stream, every intent checked
// against the registry. Sandbox proof of the
// models; real host paint/input on Joel's box
// is still owed.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Animation = require(
  "../runtime/shell/animation-timeline.js");
const Layout = require(
  "../runtime/shell/layout-constraints.js");
const Grid = require("../runtime/shell/data-grid.js");
const Form = require("../runtime/shell/form-wizard.js");
const Chart = require("../runtime/shell/chart-graph.js");
const Tree = require("../runtime/shell/tree-outline.js");
const Rich = require(
  "../runtime/shell/rich-text-input.js");
const Picker = require(
  "../runtime/shell/date-time-picker.js");
const Color = require(
  "../runtime/shell/color-picker.js");
const Emoji = require(
  "../runtime/shell/emoji-symbol-picker.js");
const Font = require("../runtime/shell/font-picker.js");
const Icon = require("../runtime/shell/icon-picker.js");
const Menu = require("../runtime/shell/menu-context.js");
const Dialog = require(
  "../runtime/shell/dialog-modal.js");
const Tip = require(
  "../runtime/shell/tooltip-popover.js");
const Disclosure = require(
  "../runtime/shell/tabs-accordion-carousel.js");
const Numeric = require(
  "../runtime/shell/slider-range-stepper.js");
const Loading = require(
  "../runtime/shell/progress-spinner-skeleton.js");
const Identity = require(
  "../runtime/shell/badge-avatar-presence.js");
const Nav = require(
  "../runtime/shell/pagination-breadcrumb-stepper-nav.js");
const Toast = require(
  "../runtime/shell/toast-snackbar-queue.js");
const Rating = require(
  "../runtime/shell/rating-review.js");
const Tags = require(
  "../runtime/shell/tag-chip-token-input.js");
const Search = require(
  "../runtime/shell/search-filter-sort-bar.js");
const Kanban = require(
  "../runtime/shell/kanban-board.js");
const Timeline = require(
  "../runtime/shell/timeline-activity-feed.js");
const MapPins = require(
  "../runtime/shell/map-pins-clustering.js");
const Scheduler = require(
  "../runtime/shell/calendar-scheduler-drag.js");
const Gantt = require(
  "../runtime/shell/gantt-project-timeline.js");
const MindMap = require(
  "../runtime/shell/mind-map-graph.js");
const Flow = require(
  "../runtime/shell/flowchart-diagram.js");
const Board = require(
  "../runtime/shell/whiteboard-collaboration.js");
const Pivot = require(
  "../runtime/shell/spreadsheet-chart-pivot.js");
const Mux = require(
  "../runtime/shell/terminal-multiplexer-panes.js");
const Debug = require(
  "../runtime/shell/debugger-ui.js");
const Flame = require(
  "../runtime/shell/profiler-flame-graph.js");
const Git = require("../runtime/shell/git-ui.js");
const Pkg = require(
  "../runtime/shell/package-manager-ui.js");
const Log = require("../runtime/shell/log-viewer.js");
const Api = require("../runtime/shell/api-client.js");
const Md = require(
  "../runtime/shell/markdown-editor.js");
const Regex = require(
  "../runtime/shell/regex-tester.js");
const Data = require(
  "../runtime/shell/json-xml-editor.js");
const Diff = require(
  "../runtime/shell/diff-merge-editor.js");
const Hex = require(
  "../runtime/shell/hex-editor.js");
const Archive = require(
  "../runtime/shell/archive-manager.js");
const Disk = require(
  "../runtime/shell/disk-image.js");
const Assets = require(
  "../runtime/shell/font-icon-asset-manager.js");
const Calc = require(
  "../runtime/shell/calculator-converter.js");
const Translator = require(
  "../runtime/shell/translator-dictionary.js");
const Codes = require(
  "../runtime/shell/qr-barcode.js");
const Ocr = require(
  "../runtime/shell/clipboard-ocr-queue.js");
const Feed = require(
  "../runtime/shell/rss-feed-reader.js");
const Podcast = require(
  "../runtime/shell/podcast-audiobook.js");
const Meeting = require(
  "../runtime/shell/video-call-meeting.js");
const Capture = require(
  "../runtime/shell/screen-recording-stream.js");
const Shop = require(
  "../runtime/shell/shopping-cart.js");
const Travel = require(
  "../runtime/shell/travel-itinerary.js");
const Home = require(
  "../runtime/shell/home-automation.js");
const Habit = require(
  "../runtime/shell/habit-streak.js");
const Study = require(
  "../runtime/shell/study-flashcards.js");
const Language = require(
  "../runtime/shell/language-learning.js");
const Music = require(
  "../runtime/shell/music-practice.js");
const DrawAnim = require(
  "../runtime/shell/drawing-animation.js");
const Rpg = require(
  "../runtime/shell/game-quest-inventory.js");
const Particles = require(
  "../runtime/shell/simulation-particle.js");
const Circuit = require(
  "../runtime/shell/circuit-electronics.js");
const Astro = require(
  "../runtime/shell/astronomy-planetarium.js");
const Chem = require(
  "../runtime/shell/chemistry-periodic.js");
const Geo = require(
  "../runtime/shell/geography-quiz-atlas.js");
const Phys = require(
  "../runtime/shell/physics-mechanics.js");
const MathGraph = require(
  "../runtime/shell/math-graph-explorer.js");
const Hist = require(
  "../runtime/shell/history-timeline-atlas.js");
const Art = require(
  "../runtime/shell/art-color-studio.js");
const Bio = require(
  "../runtime/shell/biology-cell-explorer.js");
const Earth = require(
  "../runtime/shell/geology-earth-explorer.js");
const Wx = require(
  "../runtime/shell/weather-simulation-lab.js");
const Robot = require(
  "../runtime/shell/robotics-arm-simulator.js");
const Marine = require(
  "../runtime/shell/marine-navigation.js");
const Interior = require(
  "../runtime/shell/interior-room-designer.js");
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

// 0.99.25: fade + slide on the caller clock.
const anim = Animation.createAnimationTimeline();
anim.addTrack({ id: "fade", property: "opacity",
  durationMs: 1000, keyframes: [
    { offset: 0, value: 0, easing: "ease-out-quad" },
    { offset: 1, value: 1 }] });
anim.play({ nowMs: 0 });
const frame = anim.tick(500);
collect("animation", frame);
console.log("opacity at 500ms:",
  frame.intents[0].values[0].value);
collect("animation", anim.tick(1000));

// 0.99.26: sidebar pinned, main fills the rest.
const layout = Layout.createLayoutConstraints();
layout.addBox({ id: "side", w: 200, h: 600,
  minW: 120 });
layout.addBox({ id: "main", w: 400, h: 600,
  minW: 200 });
layout.pin("side-x", "side", "x", 0);
layout.pin("side-w", "side", "w", 200);
layout.gapAfter("gap", "side", "main", "x", 8);
layout.addConstraint({ id: "fill", relation: "eq",
  rhs: 800, terms: [{ box: "main", field: "x" },
    { box: "main", field: "w" }] });
const solved = layout.solve({ container:
  { w: 800, h: 600 }, nowMs: 0 });
collect("layout", solved);
console.log("rects:", JSON.stringify(solved.rects));

// 0.99.27: 100k remote rows, one window + fetch.
const grid = Grid.createDataGrid({ settings:
  { rowHeight: 28, overscan: 4 } });
grid.addColumn({ id: "name", title: "Name" });
grid.addColumn({ id: "size", title: "Size",
  columnType: "number" });
grid.setRemoteTotal({ total: 100000 });
collect("grid", grid.setSort({ columnId: "size",
  direction: "desc", nowMs: 0 }));
const scrolled = grid.setScroll(
  { scrollTop: 28000, viewportHeight: 280,
    nowMs: 1 });
collect("grid", scrolled);
console.log("window:", scrolled.window.start, "-",
  scrolled.window.end, "of", scrolled.window.count);

// 0.99.28: two-step form, password never stored.
const form = Form.createFormWizard({ fields: [
  { id: "name", label: "Name", validators: [
    { kind: "required" }] },
  { id: "pw", label: "Password", type: "password",
    validators: [{ kind: "required" },
      { kind: "min-length", value: 8 }] }],
  steps: [
    { id: "who", title: "Who", fieldIds: ["name"] },
    { id: "secret", title: "Secret",
      fieldIds: ["pw"] }] });
collect("form", form.next({ nowMs: 0 }));
form.setValue({ id: "name", value: "Erin" });
collect("form", form.next({ nowMs: 1 }));
form.setValue({ id: "pw", value: "correct horse" });
const submitted = form.submit({ nowMs: 2 });
collect("form", submitted);
console.log("submitted values:",
  JSON.stringify(submitted.values),
  "credentialSetup:",
  submitted.intents[0].credentialSetup);

// 0.99.29: stacked bars, crosshair, zoom.
const chart = Chart.createChartGraph(
  { kind: "bar", stacked: true, title: "Sales" });
chart.addSeries({ id: "a", label: "A",
  points: [[1, 2], [2, 3], [3, 1]] });
chart.addSeries({ id: "b", label: "B",
  points: [[1, 1], [2, 1], [3, 1]] });
const laid = chart.layout({ w: 640, h: 400,
  nowMs: 0 });
collect("chart", laid);
console.log("chart domain:", JSON.stringify(
  laid.domain), "ticks:",
  laid.yTicks.map((t) => t.value).join(","));
collect("chart", chart.crosshair({ x: 2, nowMs: 1 }));
collect("chart", chart.setZoom({ xMin: 1.5,
  xMax: 2.5, yMin: 0, yMax: 3, nowMs: 2 }));

// 0.99.30: outline expand, range select, edit.
const tree = Tree.createTreeOutline({
  checkboxes: true,
  nodes: [{ id: "root", label: "Project",
    expanded: true, children: [
      { id: "src", label: "src", children: [
        { id: "main", label: "main.tok" }] },
      { id: "docs", label: "docs" }] }] });
collect("tree", tree.setExpanded({ id: "src",
  expanded: true, nowMs: 0 }));
tree.select({ id: "src", nowMs: 1 });
collect("tree", tree.select({ id: "docs",
  range: true, nowMs: 2 }));
console.log("tree rows:", tree.visibleRows()
  .map((r) => r.id).join(","));
collect("tree", tree.setChecked({ id: "src",
  nowMs: 3 }));

// 0.99.31: bold a word, IME commit.
const rich = Rich.createRichTextInput(
  { text: "hello world" });
rich.setSelection({ anchor: 6, focus: 11 });
collect("rich", rich.toggleMark({ mark: "bold",
  nowMs: 0 }));
rich.setSelection({ caret: 11 });
collect("rich", rich.compositionStart(
  { nowMs: 1 }));
collect("rich", rich.compositionUpdate(
  { text: "ka", nowMs: 2 }));
collect("rich", rich.compositionCommit(
  { text: "か", nowMs: 3 }));
console.log("rich text:", rich.view().text,
  "runs:", rich.view().runs.length);

// 0.99.32: range pick (reversed), month grid.
const picker = Picker.createDateTimePicker(
  { mode: "range", disabledWeekdays: [0] });
collect("picker", picker.pickDate(
  { iso: "2026-12-25", nowMs: 0 }));
collect("picker", picker.pickDate(
  { iso: "2026-12-23", nowMs: 1 }));
console.log("picker range:", picker.view().display,
  "grid cells:", picker.monthGrid(2026, 12)
    .cells.length);

// 0.99.33: preview then commit a Bright & Cool
// swatch; contrast against white.
const color = Color.createColorPicker(
  { value: "#0339F8", background: "#FFFFFF" });
collect("color", color.setColor(
  { color: "violet", preview: true, nowMs: 0 }));
collect("color", color.commit({ nowMs: 1 }));
console.log("color:", color.view().color.hex,
  "contrast:", color.view().contrast);

// 0.99.34: search, skin tone, insert.
const emoji = Emoji.createEmojiSymbolPicker();
collect("emoji", emoji.setQuery(
  { query: "rocket", nowMs: 0 }));
emoji.setQuery({ query: "" });
emoji.setTone({ tone: "medium" });
collect("emoji", emoji.insert(
  { id: "thumbs-up", nowMs: 1 }));
console.log("emoji recent:", emoji.view().recent[0]);

// 0.99.35: Tok Mono typography + CSS export.
const font = Font.createFontPicker();
collect("font", font.setTypography(
  { familyId: "tok-mono", size: 14, weight: 700,
    nowMs: 0 }));
console.log("font css first line:",
  font.css().split("\n")[0]);

// 0.99.36: status icons stay symbolic, apps stay
// full-colour Bright & Cool.
const icon = Icon.createIconPicker();
collect("icon", icon.select(
  { id: "wifi", style: "full-color", nowMs: 0 }));
collect("icon", icon.select(
  { id: "files", style: "symbolic", nowMs: 1 }));
console.log("icon gradient:",
  icon.view().selected.gradient.join(" -> "));

// 0.99.37: context menu against a row, submenu
// radio pick closes it.
const menu = Menu.createMenuContext({ menus: [
  { id: "file", items: [
    { id: "open", label: "Open" },
    { id: "view", label: "View", kind: "submenu",
      children: [
        { id: "grid", label: "Grid", kind: "radio",
          group: "mode", checked: true },
        { id: "list", label: "List", kind: "radio",
          group: "mode" }] },
    { id: "quit", label: "Quit", danger: true }] }] });
collect("menu", menu.openContext({ menuId: "file",
  targetId: "row-1", x: 700, y: 500, w: 220, h: 280,
  viewportW: 800, viewportH: 600, nowMs: 0 }));
menu.key({ key: "down" });
collect("menu", menu.key({ key: "right", nowMs: 1 }));
collect("menu", menu.activate({ id: "list",
  nowMs: 2 }));
console.log("menu closed:", menu.view().open === null);

// 0.99.38: non-dismissible confirm queues the
// rename prompt behind it; submit keeps the
// password value out of the intent.
const dialog = Dialog.createDialogModal({ dialogs: [
  { id: "del", kind: "confirm", title: "Delete?",
    dismissible: false },
  { id: "rename", kind: "prompt", title: "Rename",
    fields: [
      { id: "name", label: "Name", required: true },
      { id: "pw", label: "Password",
        kind: "password" }] }] });
collect("dialog", dialog.open({ id: "del",
  returnFocusId: "file-row", nowMs: 0 }));
collect("dialog", dialog.escape({ nowMs: 1 }));
dialog.open({ id: "rename", nowMs: 2 });
collect("dialog", dialog.press(
  { buttonId: "cancel", nowMs: 3 }));
dialog.setValue({ id: "name", value: "notes.txt" });
dialog.setValue({ id: "pw", value: "hunter2" });
const submittedDialog = dialog.submit({ nowMs: 4 });
collect("dialog", submittedDialog);
console.log("dialog values:",
  JSON.stringify(submittedDialog.values),
  "credentialFields:",
  submittedDialog.credentialFields.join(","));

// 0.99.39: tooltip after its delay, then a
// popover action.
const tip = Tip.createTooltipPopover({ anchors: [
  { id: "save", text: "Save the file",
    side: "bottom" },
  { id: "info", kind: "popover", title: "Details",
    text: "More here",
    actions: [{ id: "open", label: "Open" }] }] });
const geom = { anchorX: 100, anchorY: 100,
  anchorW: 40, anchorH: 20, viewportW: 800,
  viewportH: 600 };
tip.requestShow(Object.assign(
  { id: "save", via: "hover", nowMs: 0 }, geom));
collect("tooltip", tip.tick(400));
collect("popover", tip.toggle(Object.assign(
  { id: "info", nowMs: 500 }, geom)));
collect("popover", tip.action({ id: "info",
  actionId: "open", nowMs: 600 }));
console.log("tooltip visible:",
  tip.view().visible.map((o) => o.id).join(","));

// 0.99.40: tab pick, accordion swap, carousel
// autoplay advance.
const disclosure = Disclosure
  .createTabsAccordionCarousel({
    tabGroups: [{ id: "docs", tabs: [
      { id: "a", label: "A" },
      { id: "b", label: "B" }] }],
    accordions: [{ id: "faq", sections: [
      { id: "s1", label: "One" },
      { id: "s2", label: "Two" }] }],
    carousels: [{ id: "hero", autoplayMs: 1000,
      slides: [
        { id: "x", label: "X" },
        { id: "y", label: "Y" }] }] });
collect("tabs", disclosure.selectTab(
  { groupId: "docs", id: "b", nowMs: 0 }));
collect("accordion", disclosure.toggleSection(
  { groupId: "faq", id: "s2", nowMs: 1 }));
disclosure.tick(0);
collect("carousel", disclosure.tick(1000));
console.log("carousel slide:",
  disclosure.view().carousels[0].slideId);


// 0.99.41: slider commit, range push, stepper wrap.
const numeric = Numeric.createSliderRangeStepper({
  sliders: [{ id: "vol", min: 0, max: 10,
    step: 0.5, value: 3, unit: "dB" }],
  ranges: [{ id: "price", min: 0, max: 100,
    step: 5, low: 20, high: 80, minGapSteps: 2,
    mode: "push" }],
  steppers: [{ id: "qty", min: 0, max: 5, value: 5,
    wrap: true }] });
collect("slider", numeric.setSlider({ id: "vol",
  value: 7.5, nowMs: 0 }));
collect("range", numeric.setRange({ id: "price",
  thumb: "low", value: 75, nowMs: 1 }));
collect("stepper", numeric.stepStepper({ id: "qty",
  direction: 1, nowMs: 2 }));
console.log("numeric:", numeric.view().sliders[0]
  .valueText, numeric.view().ranges[0].highText,
  numeric.view().steppers[0].value);

// 0.99.42: progress completes, spinner shows after
// its delay, skeleton times out by name.
const loading = Loading
  .createProgressSpinnerSkeleton({
    progress: [{ id: "dl", max: 200 }],
    spinners: [{ id: "sp", showDelayMs: 150 }],
    skeletons: [{ id: "feed", timeoutMs: 1000,
      blocks: [{ id: "ava", kind: "avatar" },
        { id: "body", kind: "text", lines: 3 }] }] });
loading.updateProgress({ id: "dl", value: 100,
  nowMs: 0 });
collect("progress", loading.updateProgress({
  id: "dl", value: 200, nowMs: 1000 }));
loading.setSpinner({ id: "sp", active: true,
  nowMs: 0 });
collect("spinner", loading.tick(150));
collect("skeleton", loading.tick(1150));
console.log("loading:", loading.view(1000)
  .progress[0].state, loading.view(1000)
  .spinners[0].visible, loading.view(1000)
  .skeletons[0].timedOut);

// 0.99.43: badge cap, presence expiry, group +N.
const identity = Identity
  .createBadgeAvatarPresence({
    badges: [{ id: "mail", count: 120 }],
    avatars: [{ id: "erin", name: "Erin Example" },
      { id: "joel", name: "Joel" },
      { id: "sam", name: "Sam" }],
    groups: [{ id: "team", maxVisible: 2,
      memberIds: ["erin", "joel", "sam"] }] });
collect("badge", identity.updateBadge({ id: "mail",
  action: "increment", nowMs: 0 }));
collect("presence", identity.setPresence({
  id: "joel", status: "online", nowMs: 0 }));
collect("presence", identity.tick(300000));
console.log("identity:",
  identity.view().badges[0].display,
  identity.view().avatars[0].initials,
  identity.view().groups[0].overflowText);

// 0.99.44: page window, breadcrumb navigate,
// linear stepper gate then finish path.
const nav = Nav
  .createPaginationBreadcrumbStepperNav({
    paginations: [{ id: "list", totalItems: 1000,
      pageSize: 10, page: 50 }],
    breadcrumbs: [{ id: "trail", crumbs: [
      { id: "home", label: "Home", href: "/" },
      { id: "docs", label: "Docs" },
      { id: "keys", label: "Keys" }] }],
    stepperNavs: [{ id: "wiz", steps: [
      { id: "one", label: "One" },
      { id: "two", label: "Two" }] }] });
collect("pagination", nav.goPage({ id: "list",
  action: "next", nowMs: 0 }));
collect("breadcrumb", nav.navigateBreadcrumb({
  id: "trail", crumbId: "docs", nowMs: 1 }));
collect("stepper-nav", nav.goStep({ id: "wiz",
  action: "next", nowMs: 2 }));
nav.setStepStatus({ id: "wiz", stepId: "one",
  status: "complete", nowMs: 3 });
collect("stepper-nav", nav.goStep({ id: "wiz",
  action: "next", nowMs: 4 }));
console.log("nav:", nav.view().paginations[0].page,
  nav.view().breadcrumbs[0].currentId,
  nav.view().stepperNavs[0].activeId);


// 0.99.45: toast queue promotes after expiry.
const toast = Toast.createToastSnackbarQueue(
  { maxVisible: 1 });
collect("toast", toast.push({ id: "saved",
  message: "Saved", kind: "success", nowMs: 0 }));
collect("toast", toast.push({ id: "sync",
  message: "Syncing", dedupeKey: "sync",
  nowMs: 0 }));
collect("toast", toast.tick(4000));
console.log("toast:",
  toast.view(4000).visible[0].id);

// 0.99.46: rating set, review summary derived.
const rating = Rating.createRatingReview({
  ratings: [{ id: "stars", max: 5, step: 0.5 }] });
collect("rating", rating.setRating({ id: "stars",
  value: 4.5, nowMs: 0 }));
collect("review", rating.submitDraft({ id: "r1",
  targetId: "app", author: "Erin", rating: 5,
  body: "Great stuff, very fast",
  verified: true, atMs: 0, nowMs: 0 }));
console.log("rating:", rating.view().ratings[0].value,
  rating.summary("app").average);

// 0.99.47: paste tags, suggestion accepted.
const tags = Tags.createTagChipTokenInput({
  fields: [{ id: "tags", validator: "slug",
    suggestions: ["rust", "rustos", "tok"] }] });
collect("tag", tags.addTags({ id: "tags",
  text: "#Rust, tok", nowMs: 0 }));
tags.setInput({ id: "tags", text: "ru" });
collect("tag", tags.acceptSuggestion({ id: "tags",
  nowMs: 1 }));
console.log("tags:", tags.view().fields[0].tags
  .join(","));

// 0.99.48: debounced query, filter, apply rows.
const search = Search.createSearchFilterSortBar({
  bars: [{ id: "main", debounceMs: 200,
    fields: [{ id: "kind", kind: "select",
      options: ["app", "doc"] }],
    sortOptions: [{ id: "name" }] }] });
search.setQuery({ id: "main", query: "rust",
  nowMs: 0 });
collect("search", search.tick(200));
collect("search", search.setFilter({ id: "main",
  fieldId: "kind", value: "app", nowMs: 201 }));
const applied = search.apply({ id: "main", rows: [
  { id: "1", name: "rustos shell", kind: "app" },
  { id: "2", name: "rust doc", kind: "doc" }] });
console.log("search:", applied.ids.join(","));

// 0.99.49: card added under WIP, dragged across.
const kanban = Kanban.createKanbanBoard({
  boards: [{ id: "main", columns: [
    { id: "todo", wipLimit: 2 }, { id: "doing" }],
    cards: [{ id: "a", columnId: "todo",
      title: "Alpha" }] }] });
collect("kanban", kanban.addCard({ boardId: "main",
  id: "b", columnId: "todo", title: "Beta",
  nowMs: 0 }));
kanban.beginDrag({ boardId: "main", cardId: "a" });
kanban.updateDrag({ boardId: "main",
  toColumnId: "doing", toIndex: 0 });
collect("kanban", kanban.dropCard({
  boardId: "main", nowMs: 1 }));
console.log("kanban:",
  kanban.view().boards[0].columns[1].cards[0].id);

// 0.99.50: entry lands, read clears the badge.
const timeline = Timeline.createTimelineActivityFeed({
  feeds: [{ id: "main" }] });
collect("timeline", timeline.addEntry({
  feedId: "main", id: "e1", kind: "commit",
  actorId: "joel", title: "Shipped",
  atMs: 3600000, nowMs: 3600000 }));
collect("timeline", timeline.markRead({
  feedId: "main", entryId: "e1", nowMs: 3660000 }));
console.log("timeline:",
  timeline.view(3660000).feeds[0].unread);

// 0.99.51: nearby pins cluster, cluster expands.
const mapPins = MapPins.createMapPinsClustering({
  maps: [{ id: "main",
    center: { lat: 40, lng: -105 }, zoom: 10,
    pins: [
      { id: "a", lat: 40, lng: -105, label: "Alpha" },
      { id: "b", lat: 40.01, lng: -105.01,
        label: "Beta" }] }] });
const clusterId =
  mapPins.view().maps[0].clusters[0].id;
collect("map", mapPins.selectCluster({
  mapId: "main", clusterId, nowMs: 0 }));
collect("map", mapPins.selectPin({ mapId: "main",
  pinId: "a", nowMs: 1 }));
console.log("map:", mapPins.view().maps[0].zoom,
  mapPins.view().maps[0].selectedId);

// 0.99.52: event snapped, dragged to a free slot.
const day = Date.UTC(2026, 11, 23);
const scheduler = Scheduler
  .createCalendarSchedulerDrag({ schedulers: [{
    id: "main", slotMinutes: 30,
    rangeStartMs: day, resources: [{ id: "erin" }] }] });
collect("schedule", scheduler.addEvent({
  schedulerId: "main", id: "focus", title: "Focus",
  resourceId: "erin",
  startMs: day + 9 * 3600000 + 7 * 60000,
  endMs: day + 10 * 3600000, nowMs: 0 }));
scheduler.beginDrag({ schedulerId: "main",
  eventId: "focus" });
scheduler.updateDrag({ schedulerId: "main",
  startMs: day + 13 * 3600000 });
collect("schedule", scheduler.dropEvent({
  schedulerId: "main", nowMs: 1 }));
console.log("schedule:",
  scheduler.view().schedulers[0].events[0].startMs -
    day);

// 0.99.53: dependency cascades, critical path.
const gantt = Gantt.createGanttProjectTimeline({
  projects: [{ id: "main", tasks: [
    { id: "design", title: "Design", startDay: 0,
      durationDays: 3 },
    { id: "build", title: "Build", startDay: 0,
      durationDays: 2 }],
    deps: [{ fromId: "design", toId: "build" }] }] });
collect("gantt", gantt.moveTask({ projectId: "main",
  taskId: "design", startDay: 1, nowMs: 0 }));
collect("gantt", gantt.setProgress({
  projectId: "main", taskId: "design",
  progress: 100, nowMs: 1 }));
console.log("gantt:",
  gantt.view().projects[0].criticalPath.join(","),
  gantt.view().projects[0].tasks
    .find((t) => t.id === "build").startDay);

// 0.99.54: branch added, collapsed, cross-linked.
const mind = MindMap.createMindMapGraph({
  maps: [{ id: "main", nodes: [
    { id: "root", text: "Tok UI", parentId: null },
    { id: "ui", text: "UI", parentId: "root" }] }] });
collect("mindmap", mind.addChild({ mapId: "main",
  id: "gantt", text: "Gantt", parentId: "ui",
  nowMs: 0 }));
collect("mindmap", mind.addLink({ mapId: "main",
  id: "x1", fromId: "gantt", toId: "root",
  nowMs: 1 }));
console.log("mindmap:",
  mind.view().maps[0].visibleNodes,
  mind.view().maps[0].nodes
    .find((n) => n.id === "gantt").x);

// 0.99.55: decision chart validates, auto-lays out.
const flow = Flow.createFlowchartDiagram({
  diagrams: [{ id: "main", nodes: [
    { id: "s", kind: "start", label: "Start" },
    { id: "d", kind: "decision", label: "OK?" },
    { id: "e", kind: "end", label: "End" }],
    edges: [
      { id: "e1", fromId: "s", toId: "d" },
      { id: "e2", fromId: "d", toId: "e",
        label: "yes" },
      { id: "e3", fromId: "d", toId: "d",
        label: "retry" }] }] });
collect("flow", flow.validate({ diagramId: "main",
  nowMs: 0 }));
collect("flow", flow.autoLayout({ diagramId: "main",
  nowMs: 1 }));
console.log("flow:", flow.view().diagrams[0].valid);

// 0.99.56: presence, sequenced cursor, follow.
const board = Board.createWhiteboardCollaboration({
  boards: [{ id: "main", localId: "erin" }] });
collect("board", board.join({ boardId: "main",
  participantId: "erin", name: "Erin", local: true,
  nowMs: 0 }));
collect("board", board.join({ boardId: "main",
  participantId: "joel", name: "Joel", nowMs: 0 }));
collect("board", board.moveCursor({ boardId: "main",
  participantId: "joel", x: 40, y: 50, seq: 1,
  remote: true, nowMs: 1 }));
collect("board", board.setViewport({ boardId: "main",
  followId: "joel", nowMs: 2 }));
console.log("board:",
  board.view().boards[0].viewport.x,
  board.view().boards[0].people.length);

// 0.99.57: pivot grid feeds a chart spec.
const pivot = Pivot.createSpreadsheetChartPivot({
  pivots: [{ id: "sales", rows: [
    { region: "north", product: "a", amount: 10 },
    { region: "north", product: "b", amount: 30 },
    { region: "south", product: "a", amount: 5 },
    { region: "south", product: "b", amount: 15 }],
    rowFields: ["region"], colFields: ["product"],
    valueField: "amount", agg: "sum" }] });
collect("pivot", pivot.compute({ pivotId: "sales",
  nowMs: 0 }));
collect("pivot", pivot.chartSpec({ pivotId: "sales",
  nowMs: 1 }));
console.log("pivot:",
  pivot.view().pivots[0].grandTotal);

// 0.99.58: split panes, directional focus, send.
const mux = Mux.createTerminalMultiplexerPanes({
  sessions: [{ id: "work" }] });
collect("mux", mux.paneAction({ sessionId: "work",
  action: "split", dir: "h", newPaneId: "pane-2",
  nowMs: 0 }));
collect("mux", mux.focusDirection({
  sessionId: "work", dir: "left", cols: 80,
  rows: 24, nowMs: 1 }));
collect("mux", mux.sendKeys({ sessionId: "work",
  text: "ls", keys: ["enter"], nowMs: 2 }));
console.log("mux:",
  mux.view(80, 24).sessions[0].windows[0]
    .activePaneId);

// 0.99.59: launch, breakpoint stop, evaluate.
const debug = Debug.createDebuggerUi({
  sessions: [{ id: "main",
    config: { program: "/bin/app" },
    breakpoints: [{ id: "bp1",
      path: "src/main.rs", line: 10 }],
    watches: [{ id: "w1", expression: "x" }] }] });
collect("debug", debug.sessionAction({
  sessionId: "main", action: "launch", nowMs: 0 }));
debug.applyHostEvent({ sessionId: "main",
  event: "started" });
debug.applyHostEvent({ sessionId: "main",
  event: "stopped", reason: "breakpoint",
  threadId: 1, hitBreakpointIds: ["bp1"],
  threads: [{ id: 1, name: "main", frames: [
    { id: 0, name: "main", path: "src/main.rs",
      line: 10 }] }] });
collect("debug", debug.evaluate({
  sessionId: "main", watchId: "w1", nowMs: 1 }));
console.log("debug:",
  debug.view().sessions[0].state);

// 0.99.60: folded stacks in, flame + compare out.
const flame = Flame.createProfilerFlameGraph({
  profiles: [{ id: "base" }, { id: "cur" }] });
collect("flame", flame.ingest({ profileId: "base",
  stacks: "main;parse;lex 30\nmain;run 70",
  nowMs: 0 }));
collect("flame", flame.ingest({ profileId: "cur",
  stacks: "main;parse;lex 10\nmain;run 90",
  nowMs: 1 }));
collect("flame", flame.compare({
  baselineId: "base", currentId: "cur", nowMs: 2 }));
console.log("flame:",
  flame.view().profiles[0].top[0].name);

// 0.99.61: host status in, stage/commit intents out.
const git = Git.createGitUi({ repos: [{
  id: "tok-ui", path: "/w/tok-ui",
  remotes: [{ name: "origin",
    url: "git@github.com:Erinsahootie/tok-ui.git" }] }] });
git.applyStatus({ repoId: "tok-ui", branch: "main",
  changes: [{ path: "src/a.js", status: "modified",
    staged: true, unstaged: false }] });
collect("git", git.commitAction({ repoId: "tok-ui",
  message: "feat: demo", nowMs: 0 }));
collect("git", git.syncAction({ repoId: "tok-ui",
  action: "push", nowMs: 1 }));
console.log("git:", git.view().repos[0].branch);

// 0.99.62: catalog in, dependency plan out.
const pkg = Pkg.createPackageManagerUi({
  sources: [{ id: "main",
    url: "https://deb.example.org/debian" }] });
pkg.applyCatalog({ packages: [
  { name: "app", candidateVersion: "2.0",
    downloadBytes: 100, installedBytes: 300,
    deps: ["lib"] },
  { name: "lib", candidateVersion: "1.0",
    downloadBytes: 10, installedBytes: 20 }] });
collect("pkg", pkg.select({ action: "install",
  name: "app", nowMs: 0 }));
collect("pkg", pkg.plan({ nowMs: 1 }));
console.log("pkg:", pkg.view().transaction.state);

// 0.99.63: lines in (redacted), filter/export out.
const log = Log.createLogViewer({
  sources: [{ id: "app", kind: "service" }] });
collect("log", log.ingest({ sourceId: "app",
  nowMs: 0,
  text: "INFO start token=hunter2\nERROR boom" }));
collect("log", log.setFilter({ minLevel: "error",
  nowMs: 1 }));
console.log("log:", log.view().byLevel.error);

// 0.99.64: request built, secret refused, ref only.
const api = Api.createApiClient();
api.defineEnvironment({ id: "dev", active: true,
  vars: [{ name: "baseUrl",
      value: "https://api.example.org" },
    { name: "apiToken", secret: true }] });
api.defineCollection({ id: "main",
  auth: { kind: "bearer", ref: "prod-token" },
  requests: [{ id: "list", method: "GET",
    url: "{{baseUrl}}/items",
    assertions: [{ kind: "status", equals: 200 }] }] });
const apiSent = api.sendRequest({
  collectionId: "main", requestId: "list",
  nowMs: 0 });
collect("api", apiSent);
collect("api", api.applyResponse({ seq: apiSent.seq,
  status: 200, durationMs: 12,
  body: '{"count":2}' }));
console.log("api:", api.view().history[0].status);


// 0.99.65: markdown in, safe preview out.
const md = Md.createMarkdownEditor();
md.openDocument({ id: "doc",
  text: "# Hello\n\n- [x] done\n- [ ] todo\n" });
collect("md", md.preview({ nowMs: 0 }));
collect("md", md.exportDocument({
  format: "html", nowMs: 1 }));
console.log("md:", md.view().documents[0].words);

// 0.99.66: pattern tested, danger refused.
const regex = Regex.createRegexTester();
collect("regex", regex.setPattern({
  pattern: "(?<word>[a-z]+)([0-9]+)",
  subject: "abc123 def45", nowMs: 0 }));
collect("regex", regex.test({ nowMs: 1 }));
console.log("regex:",
  regex.view().lastMatches);

// 0.99.67: JSON queried, XML converted.
const data = Data.createJsonXmlEditor();
data.openDocument({ id: "cfg", format: "json",
  text: '{"items":[{"id":1},{"id":2}]}' });
collect("data", data.query({
  query: "$..id", nowMs: 0 }));
collect("data", data.format({
  action: "convert", rootName: "cfg", nowMs: 1 }));
console.log("data:",
  data.view().documents[0].nodes);

// 0.99.68: diff, patch, clean merge.
const diff = Diff.createDiffMergeEditor();
collect("diff", diff.compare({
  left: { label: "a.txt", text: "one\ntwo\n" },
  right: { label: "b.txt",
    text: "one\nTWO\n" }, nowMs: 0 }));
collect("diff", diff.merge({
  base: { label: "base", text: "a\nb\nc\n" },
  ours: { label: "ours", text: "a\nB\nc\n" },
  theirs: { label: "theirs",
    text: "a\nb\nC\n" },
  resetResolutions: true, nowMs: 1 }));
console.log("diff:", diff.view().hunks);

// 0.99.69: bytes in, rows/search/inspect out.
const hex = Hex.createHexEditor();
collect("hex", hex.openDocument({ id: "fw",
  text: "Hello tok", nowMs: 0 }));
collect("hex", hex.search({ text: "tok",
  nowMs: 1 }));
collect("hex", hex.inspect({ offset: 0,
  nowMs: 2 }));
console.log("hex:", hex.rows({ count: 1 })
  .rows[0].ascii.trim());

// 0.99.70: entries in, safe extract plan out.
const archive = Archive.createArchiveManager();
collect("archive", archive.openArchive({
  id: "z", format: "zip", nowMs: 0, entries: [
    { path: "a.txt", size: 100,
      compressedSize: 50, crc: "0123abcd" },
    { path: "../evil.txt", size: 1 }] }));
collect("archive", archive.planExtract({
  destination: "/tmp/out", nowMs: 1 }));
console.log("archive:",
  archive.view().archives[0].unsafe);

// 0.99.71: ISO in, mount + burn plan out.
const disk = Disk.createDiskImageModel();
collect("disk", disk.openImage({ id: "iso",
  format: "iso", sizeBytes: 10485760,
  label: "TOK_LIVE", bootable: true,
  bootCatalog: true, nowMs: 0 }));
collect("disk", disk.mount({
  mountPoint: "/mnt/iso", nowMs: 1 }));
disk.mount({ action: "unmount" });
collect("disk", disk.burn({ action: "plan",
  target: { id: "usb", capacityBytes: 16777216 },
  nowMs: 2 }));
console.log("disk:", disk.verify({}).valid);

// 0.99.72: assets in, coverage/audit out.
const assets = Assets
  .createFontIconAssetManager();
collect("asset", assets.library({
  action: "add-font", nowMs: 0, font: {
    family: "Tok Mono", format: "ttf",
    license: "ofl-1.1", coverage: [[32, 126]] } }));
collect("asset", assets.library({
  action: "add-icon", nowMs: 1, icon: {
    theme: "Bright Cool", name: "folder-open",
    format: "svg", license: "gpl-3.0-or-later" } }));
collect("asset", assets.inspect({
  id: "tok-mono-400-normal", sample: "Az",
  nowMs: 2 }));
collect("asset", assets.audit({ nowMs: 3 }));
console.log("asset:", assets.view().themes[0]);


// 0.99.73: expression + conversion on the tape.
const calc = Calc.createCalculatorConverter();
collect("calc", calc.evaluate({
  expression: "2+3*4^2", nowMs: 0 }));
collect("calc", calc.convert({ value: 100,
  from: "celsius", to: "fahrenheit", nowMs: 1 }));
console.log("calc:", calc.view().display);

// 0.99.74: host seam -- request out, result in.
const translator = Translator
  .createTranslatorDictionary();
const trReq = translator.request({
  text: "Hello {name}", sourceLang: "en",
  targetLang: "es", nowMs: 0 });
collect("translate", trReq);
collect("translate", translator.report({
  requestId: trReq.requestId,
  translated: "Hola {name}", confidence: 0.9,
  nowMs: 1 }));
translator.dictionary({ action: "add-pack",
  lang: "en", entries: [{ term: "hello",
    senses: [{ pos: "interjection",
      definition: "a greeting" }] }] });
collect("dictionary", translator.dictionary({
  query: "hello", nowMs: 2 }));
console.log("translate:",
  translator.view().history[0].translated);

// 0.99.75: Wi-Fi QR plan + EAN bars, secrets out
// of intents/history.
const codes = Codes.createQrBarcode();
collect("code", codes.encode({ kind: "wifi",
  ssid: "Home", security: "WPA",
  password: "hunter2hunter", nowMs: 0 }));
collect("code", codes.encode({ symbology: "ean13",
  code: "5901234123457", nowMs: 1 }));
collect("code", codes.validate({
  symbology: "isbn10", code: "0306406152",
  nowMs: 2 }));
console.log("code:", codes.view().history.length,
  "entries, secret in snapshot:",
  JSON.stringify(codes.snapshot())
    .includes("hunter2"));

// 0.99.76: clipboard image ref in, host OCR out.
const ocr = Ocr.createClipboardOcrQueue();
const ocrJob = ocr.enqueue({
  source: "clipboard-image", ref: "clip:1",
  width: 800, height: 600, nowMs: 0 });
collect("ocr", ocrJob);
collect("ocr", ocr.dispatch({ nowMs: 1 }));
collect("ocr", ocr.report({ jobId: ocrJob.jobId,
  text: "Mail a@b.example, total $42.50",
  confidence: 0.9, nowMs: 2 }));
collect("ocr", ocr.exportText({
  jobId: ocrJob.jobId, format: "text",
  redact: ["email"], nowMs: 3 }));
console.log("ocr:", ocr.view().jobs[0].state,
  "text in snapshot:",
  JSON.stringify(ocr.snapshot())
    .includes("a@b.example"));


// 0.99.77: feed subscribe/refresh/ingest/read.
const feed = Feed.createRssFeedReader();
const feedSub = feed.subscribe({
  url: "https://example.com/feed.xml",
  title: "Example", folder: "Tech", nowMs: 0 });
collect("feed", feedSub);
collect("feed", feed.refreshPlan({ nowMs: 1 }));
collect("feed", feed.ingest({
  feedId: feedSub.feed.id, nowMs: 2, entries: [
    { guid: "1", title: "Tok news",
      summary: "<p>Hello</p>", publishedMs: 1 }] }));
collect("feed", feed.readOp({ action: "search",
  query: "tok", nowMs: 3 }));
console.log("feed:", feed.view().unread, "unread");

// 0.99.78: podcast library/playback/queue/download.
const podcast = Podcast.createPodcastAudiobook();
const show = podcast.library({ action: "subscribe",
  title: "Show",
  feedUrl: "https://example.com/pod.xml", nowMs: 0 });
collect("podcast", show);
collect("podcast", podcast.library({
  action: "ingest", showId: show.show.id,
  episodes: [{ guid: "e1", title: "One",
    mediaUrl: "https://example.com/1.mp3",
    durationMs: 3600000, sizeBytes: 1000,
    chapters: [{ startMs: 0, title: "Intro" }] }],
  nowMs: 1 }));
const epId = podcast.library({ action: "list" })
  .episodes[0].id;
collect("podcast", podcast.queueOp({ action: "add",
  episodeId: epId, nowMs: 2 }));
collect("podcast", podcast.playback({
  action: "play", episodeId: epId, nowMs: 3 }));
collect("podcast", podcast.downloads({
  action: "plan", nowMs: 4 }));
console.log("podcast:", podcast.view().player.state);

// 0.99.79: meeting schedule/join/roster/media/chat.
const meeting = Meeting.createVideoCallMeeting();
const meet = meeting.schedule({ title: "Standup",
  startMs: 0, waitingRoom: true, nowMs: 0 });
collect("meeting", meet);
collect("meeting", meeting.sessionOp({
  action: "join", meetingId: meet.meeting.id,
  selfId: "me", selfName: "Erin", nowMs: 1 }));
collect("meeting", meeting.roster({
  action: "knock", participantId: "bob",
  name: "Bob", nowMs: 2 }));
collect("meeting", meeting.roster({
  action: "admit", participantId: "bob", nowMs: 3 }));
collect("meeting", meeting.media({
  action: "share-start", nowMs: 4 }));
collect("meeting", meeting.chat({ action: "send",
  text: "hello", nowMs: 5 }));
console.log("meeting:",
  meeting.view().session.participants.length,
  "participants");

// 0.99.80: capture sources/scene/record/stream.
const capture = Capture
  .createScreenRecordingStream(
    { width: 1280, height: 720 });
collect("capture", capture.sourceOp({
  action: "host-report", nowMs: 0, sources: [
    { id: "scr", kind: "screen", title: "Main",
      width: 1280, height: 720 },
    { id: "mic", kind: "microphone",
      title: "Mic" }] }));
const scene = capture.sceneOp({ action: "create",
  name: "Main", nowMs: 1, layers: [
    { sourceId: "scr", x: 0, y: 0, w: 1280,
      h: 720 },
    { sourceId: "mic", x: 0, y: 0, w: 10, h: 10 }] });
collect("capture", scene);
collect("capture", capture.recordOp({
  action: "start", sceneId: scene.scene.id,
  nowMs: 2 }));
collect("capture", capture.streamOp({
  action: "plan", sceneId: scene.scene.id,
  destination: "rtmps://live.example.com/app",
  vaultRef: "vault:stream-key", nowMs: 3 }));
collect("capture", capture.exportCapture({
  format: "chapters", nowMs: 4 }));
console.log("capture:",
  capture.view().recording.state);


// 0.99.81: shopping catalog/cart/checkout/order.
const shop = Shop.createShoppingCart(
  { taxPermille: 100 });
collect("shop", shop.catalogOp({
  action: "host-report", nowMs: 0, products: [
    { sku: "a", title: "Apple crate",
      priceCents: 6000, stock: 3 }] }));
collect("shop", shop.cartOp({ action: "add",
  sku: "a", nowMs: 1 }));
collect("shop", shop.checkoutOp({ action: "plan",
  city: "Denver", postalCode: "80202",
  country: "US", paymentMethodRef: "vault:card",
  nowMs: 2 }));
const shopOrder = shop.checkoutOp({
  action: "place", city: "Denver",
  postalCode: "80202", country: "US",
  paymentMethodRef: "vault:card", confirm: true,
  nowMs: 3 });
collect("shop", shopOrder);
collect("shop", shop.orderOp({
  action: "host-report",
  orderId: shopOrder.order.id, state: "paid",
  nowMs: 4 }));
collect("shop", shop.exportShop({
  format: "orders-text", nowMs: 5 }));
console.log("shop:", shop.view().orders[0].state);

// 0.99.82: travel trip/segments/alerts/checklist.
const travel = Travel.createTravelItinerary();
const tripDay = Date.UTC(2026, 11, 23);
const trip = travel.tripOp({ action: "create",
  title: "Denver trip", destination: "Denver",
  startMs: tripDay, endMs: tripDay + 86400000,
  budgetCents: 50000, nowMs: 0 });
collect("travel", trip);
const flight = travel.segmentOp({ action: "add",
  tripId: trip.trip.id, kind: "flight",
  title: "Out", from: "AAA", to: "BBB",
  startMs: tripDay + 86400000,
  endMs: tripDay + 90000000, status: "booked",
  nowMs: 1 });
collect("travel", flight);
collect("travel", travel.bookingOp({
  action: "alerts", nowMs: tripDay + 3600000 }));
collect("travel", travel.checklistOp({
  action: "template", tripId: trip.trip.id,
  nowMs: 2 }));
collect("travel", travel.exportTravel({
  format: "text", tripId: trip.trip.id,
  nowMs: 3 }));
console.log("travel:", travel.view().segments,
  "segments");

// 0.99.84: home devices/command/scene/rule.
const home = Home.createHomeAutomation();
const kitchen = home.deviceOp({
  action: "room-add", name: "Kitchen", nowMs: 0 });
collect("home", kitchen);
collect("home", home.deviceOp({
  action: "host-report", nowMs: 1, devices: [
    { id: "lamp", kind: "light", name: "Lamp",
      roomId: kitchen.room.id,
      state: { on: false, brightness: 50 } },
    { id: "hall", kind: "sensor", name: "Hall",
      state: { motion: false } }] }));
collect("home", home.commandOp({ action: "plan",
  deviceId: "lamp", patch: { on: true },
  nowMs: 2 }));
const evening = home.sceneOp({ action: "create",
  name: "Evening", nowMs: 3, actions: [
    { deviceId: "lamp",
      patch: { on: true, brightness: 30 } }] });
collect("home", evening);
collect("home", home.sceneOp({ action: "apply",
  sceneId: evening.scene.id, nowMs: 4 }));
const hallRule = home.ruleOp({ action: "create",
  name: "Hall light", nowMs: 5,
  trigger: { kind: "motion", deviceId: "hall" },
  actions: [{ deviceId: "lamp",
    patch: { on: true } }] });
collect("home", hallRule);
collect("home", home.ruleOp({ action: "evaluate",
  nowMs: 6, event: { kind: "motion",
    deviceId: "hall", active: true } }));
collect("home", home.exportHome({
  format: "summary", nowMs: 7 }));
console.log("home:", home.view().devices.length,
  "devices");

// 0.99.86: habit define/check-in/streak/reminder.
const habits = Habit.createHabitStreak();
const read = habits.habitOp({ action: "create",
  nowMs: 0, habit: { name: "Read",
    weekdays: [0, 1, 2, 3, 4], targetPerDay: 10,
    unit: "pages", graceDays: 1,
    startDate: "2026-12-21" } });
collect("habit", read);
for (const date of ["2026-12-21", "2026-12-22",
    "2026-12-24"])
  collect("habit", habits.checkinOp({
    habitId: read.habit.id, date, amount: 10,
    nowMs: 1 }));
collect("habit", habits.streakOp({
  habitId: read.habit.id, asOfDate: "2026-12-25",
  nowMs: 2 }));
collect("habit", habits.reminderOp({
  action: "create", habitId: read.habit.id,
  minutes: 60, nowMs: 3 }));
collect("habit", habits.reminderOp({
  action: "plan", date: "2026-12-25",
  nowMinutes: 500, nowMs: 4 }));
collect("habit", habits.exportHabits({
  format: "summary", asOfDate: "2026-12-25",
  nowMs: 5 }));
console.log("habit:", habits.streakOp({
  habitId: read.habit.id,
  asOfDate: "2026-12-25" }).summaries[0]
  .currentStreak, "day streak");

// 0.99.87: study deck/cards/review/focus.
const study = Study.createStudyFlashcards();
const bio = study.deckOp({ action: "create",
  name: "Bio", nowMs: 0 });
collect("study", bio);
collect("study", study.cardOp({ action: "import",
  deckId: bio.deck.id, date: "2026-12-23",
  text: "Mitochondria\tPowerhouse\nDNA\tGenetic\n",
  nowMs: 1 }));
collect("study", study.reviewOp({ action: "start",
  deckId: bio.deck.id, date: "2026-12-23",
  nowMs: 2 }));
collect("study", study.reviewOp({ action: "reveal",
  nowMs: 3 }));
collect("study", study.reviewOp({ action: "grade",
  grade: "good", nowMs: 4 }));
collect("study", study.sessionOp({ action: "start",
  focusMinutes: 25, nowMs: 0 }));
collect("study", study.exportStudy({
  format: "tsv", deckId: bio.deck.id, nowMs: 5 }));
console.log("study:", study.view().cards, "cards");

// 0.99.88: language course/lesson/practice.
const language = Language.createLanguageLearning();
const spanish = language.courseOp({
  action: "create", targetLang: "es",
  nativeLang: "en", nowMs: 0 });
collect("language", spanish);
const greetings = language.lessonOp({
  action: "add", courseId: spanish.course.id,
  title: "Greetings", nowMs: 1,
  exercises: [
    { kind: "choice", prompt: "Hola means?",
      choices: ["Hello", "Bye"], answerIndex: 0 },
    { kind: "speak", skill: "speaking",
      prompt: "Say hola" }] });
collect("language", greetings);
collect("language", language.practiceOp({
  action: "start", courseId: spanish.course.id,
  lessonId: greetings.lesson.id,
  date: "2026-12-23", nowMs: 2 }));
collect("language", language.practiceOp({
  action: "answer", choiceIndex: 0, nowMs: 3 }));
collect("language", language.practiceOp({
  action: "answer", hostScorePermille: 800,
  nowMs: 4 }));
collect("language", language.progressOp({
  courseId: spanish.course.id,
  asOfDate: "2026-12-23", nowMs: 5 }));
collect("language", language.exportLanguage({
  format: "summary", nowMs: 6 }));
console.log("language:", language.progressOp({
  courseId: spanish.course.id,
  asOfDate: "2026-12-23" }).summary.totalXp, "XP");



// 0.99.89: music piece/metronome/tuner/session.
const music = Music.createMusicPractice();
const etude = music.pieceOp({ action: "create",
  title: "Etude", targetBpm: 120, nowMs: 0 });
collect("music", etude);
collect("music", music.metronomeOp({
  action: "configure", bpm: 120, countInBars: 1,
  nowMs: 1 }));
collect("music", music.metronomeOp({
  action: "start", nowMs: 0 }));
collect("music", music.metronomeOp({
  action: "tick", nowMs: 500 }));
collect("music", music.tunerOp({
  action: "reading", frequencyHz: 440, nowMs: 2 }));
collect("music", music.sessionOp({
  action: "start", pieceId: etude.piece.id,
  date: "2026-12-23", nowMs: 0 }));
collect("music", music.sessionOp({
  action: "log-attempt", bpm: 112,
  accuracyPermille: 940, nowMs: 3 }));
collect("music", music.exportMusic({
  format: "summary", nowMs: 4 }));
console.log("music:", music.view().pieces, "pieces");

// 0.99.90: drawing animation frames/playback.
const drawAnim = DrawAnim.createDrawingAnimation();
collect("drawanim", drawAnim.projectOp({
  action: "create", title: "Bounce", fps: 10,
  nowMs: 0 }));
collect("drawanim", drawAnim.frameOp({
  action: "add-stroke", nowMs: 1,
  stroke: { points: [[0, 0], [10, 10]] } }));
collect("drawanim", drawAnim.frameOp({
  action: "duplicate", nowMs: 2 }));
collect("drawanim", drawAnim.layerOp({
  action: "add", name: "Ink", nowMs: 3 }));
collect("drawanim", drawAnim.playbackOp({
  action: "play", nowMs: 0 }));
collect("drawanim", drawAnim.playbackOp({
  action: "tick", nowMs: 150 }));
collect("drawanim", drawAnim.exportAnimation({
  format: "summary", nowMs: 4 }));
console.log("drawanim:", drawAnim.view().frames,
  "frames");

// 0.99.91: game quest/inventory/shop.
const rpg = Rpg.createGameQuestInventory(
  { currency: 100 });
collect("rpg", rpg.inventoryOp({
  action: "define-item", name: "Herb",
  kind: "material", value: 10, nowMs: 0 }));
const gather = rpg.questOp({ action: "define",
  title: "Gather", nowMs: 1,
  objectives: [{ kind: "collect", targetId: "herb",
    required: 2 }],
  rewards: { xp: 120, currency: 20 } });
collect("rpg", gather);
collect("rpg", rpg.questOp({ action: "accept",
  questId: gather.quest.id, nowMs: 2 }));
collect("rpg", rpg.inventoryOp({ action: "add",
  itemId: "herb", count: 2, nowMs: 3 }));
collect("rpg", rpg.questOp({ action: "turn-in",
  questId: gather.quest.id, nowMs: 4 }));
collect("rpg", rpg.characterOp({ nowMs: 5 }));
collect("rpg", rpg.shopOp({ action: "list",
  nowMs: 6 }));
collect("rpg", rpg.exportGame({
  format: "summary", nowMs: 7 }));
console.log("rpg: level", rpg.view().character.level);

// 0.99.92: simulation/particle playground.
const particles = Particles
  .createSimulationParticle({ seed: 42 });
collect("particle", particles.presetOp({
  action: "apply", preset: "fountain", nowMs: 0 }));
collect("particle", particles.sceneOp({
  action: "view", nowMs: 1 }));
collect("particle", particles.emitterOp({
  action: "list", nowMs: 2 }));
collect("particle", particles.simOp({
  action: "step", steps: 30, nowMs: 3 }));
collect("particle", particles.exportSimulation({
  format: "summary", nowMs: 4 }));
console.log("particle:",
  particles.view().sim.particles, "particles,",
  particles.view().sim.checksum);

// 0.99.93: circuit/electronics DC solver.
const circuit = Circuit.createCircuitElectronics({
  preset: "voltage-divider" });
collect("circuit", circuit.componentOp({
  action: "list", nowMs: 0 }));
collect("circuit", circuit.wireOp({
  action: "list", nowMs: 1 }));
collect("circuit", circuit.solveOp({ nowMs: 2 }));
collect("circuit", circuit.probeOp({
  action: "read", nowMs: 3 }));
collect("circuit", circuit.exportCircuit({
  format: "summary", nowMs: 4 }));
console.log("circuit: mid",
  circuit.probeOp({ action: "read" })
    .probes[0].reading, "V");

// 0.99.94: astronomy/planetarium sky.
const astro = Astro.createAstronomyPlanetarium({});
collect("astro", astro.bodyOp({
  action: "list", nowMs: 0 }));
collect("astro", astro.observerOp({
  action: "view", nowMs: 1 }));
collect("astro", astro.skyOp({
  epochMs: Date.UTC(2026, 11, 23), nowMs: 2 }));
const astroTour = astro.tourOp({ action: "create",
  title: "Evening", stops: ["moon", "jupiter"],
  nowMs: 3 });
collect("astro", astroTour);
collect("astro", astro.exportSky({
  format: "summary",
  epochMs: Date.UTC(2026, 11, 23), nowMs: 4 }));
console.log("astro:", astro.view().skyState,
  astro.view().bodies, "bodies");

// 0.99.95: chemistry/periodic table.
const chem = Chem.createChemistryPeriodic();
collect("chem", chem.elementOp({
  action: "view", element: "Fe", nowMs: 0 }));
collect("chem", chem.compoundOp({
  formula: "C6H12O6", nowMs: 1 }));
collect("chem", chem.reactionOp({
  equation: "CH4 + O2 -> CO2 + H2O", nowMs: 2 }));
collect("chem", chem.labOp({ action: "list",
  nowMs: 3 }));
collect("chem", chem.exportChem({
  format: "summary", nowMs: 4 }));
console.log("chem:", chem.view().elements,
  "elements");

// 0.99.96: geography/quiz atlas.
const geo = Geo.createGeographyQuizAtlas({});
collect("geo", geo.placeOp({ action: "search",
  query: "paris", nowMs: 0 }));
collect("geo", geo.atlasOp({ action: "mark",
  placeId: "france", field: "visited", nowMs: 1 }));
collect("geo", geo.quizOp({ action: "start",
  mode: "capital", count: 3, seed: 7, nowMs: 2 }));
collect("geo", geo.progressOp({ action: "view",
  nowMs: 3 }));
collect("geo", geo.exportGeo({
  format: "summary", nowMs: 4 }));
console.log("geo:", geo.view().places, "places,",
  geo.view().quiz.current.prompt);

// 0.99.97: physics/mechanics simulator.
const phys = Phys.createPhysicsMechanics();
collect("phys", phys.worldOp({
  action: "preset", preset: "projectile",
  nowMs: 0 }));
collect("phys", phys.bodyOp({ action: "list",
  nowMs: 1 }));
collect("phys", phys.simOp({ action: "advance",
  steps: 240, nowMs: 2 }));
collect("phys", phys.measureOp({
  action: "record", label: "1s", nowMs: 3 }));
collect("phys", phys.exportPhys({
  format: "summary", nowMs: 4 }));

// 0.99.98: math graph/function explorer.
const mathGraph = MathGraph
  .createMathGraphExplorer();
collect("math", mathGraph.functionOp({
  action: "add", id: "sq",
  expression: "x^2-4", nowMs: 0 }));
collect("math", mathGraph.paramOp({
  action: "list", nowMs: 1 }));
collect("math", mathGraph.graphOp({
  action: "sample", points: 101, nowMs: 2 }));
collect("math", mathGraph.analysisOp({
  action: "roots", functionId: "sq",
  xMin: -5, xMax: 5, nowMs: 3 }));
collect("math", mathGraph.exportMath({
  format: "summary", nowMs: 4 }));
console.log("math:", mathGraph.view().functions,
  "functions");

// 0.99.99: history timeline atlas.
const hist = Hist.createHistoryTimelineAtlas();
collect("hist", hist.eventOp({ action: "search",
  query: "moon", nowMs: 0 }));
collect("hist", hist.atlasOp({ action: "mark",
  eventId: "apollo-11-moon-landing",
  field: "bookmarked", nowMs: 1 }));
collect("hist", hist.timelineOp({
  action: "layout", fromYear: 1900,
  toYear: 2000, nowMs: 2 }));
collect("hist", hist.tourOp({ action: "start",
  fromYear: 1900, toYear: 2000,
  minSignificance: 5, nowMs: 3 }));
collect("hist", hist.exportHist({
  format: "summary", nowMs: 4 }));
console.log("hist:", hist.view().events, "events");

// 0.99.99: art/color theory studio (ceiling
// patch: 0.99.100 would pack to 10000 = 1.0.0).
const art = Art.createArtColorStudio();
collect("art", art.colorOp({ action: "set",
  color: "#2563EB", nowMs: 0 }));
collect("art", art.harmonyOp({
  kind: "triadic", saveAs: "demo-triad",
  nowMs: 1 }));
collect("art", art.paletteOp({ action: "audit",
  paletteId: "demo-triad", nowMs: 2 }));
collect("art", art.gradientOp({
  action: "create", name: "demo",
  stops: ["#2563EB", "#8F00FF", "#00E0D0"],
  space: "lab", samples: 9, nowMs: 3 }));
collect("art", art.exportArt({ format: "css",
  nowMs: 4 }));
console.log("art:", art.view().current.hex,
  art.view().palettes, "palettes");


// 0.99.99 ceiling patch, shared: biology/cell.
const cellLab = Bio.createBiologyCellExplorer();
collect("bio", cellLab.cellOp({ action: "select",
  cellId: "plant", nowMs: 0 }));
collect("bio", cellLab.organelleOp({
  action: "layout", cellId: "plant", nowMs: 1 }));
collect("bio", cellLab.geneticsOp({
  action: "analyse", sequence: "ATGGCTTAA",
  nowMs: 2 }));
collect("bio", cellLab.simOp({ action: "osmosis",
  inside: 1, outside: 2, cellId: "plant",
  nowMs: 3 }));
collect("bio", cellLab.exportBio({
  format: "summary", nowMs: 4 }));
console.log("bio:", cellLab.view().cells, "cells,",
  cellLab.view().organelles, "organelles");

// 0.99.99 ceiling patch, shared: geology/earth.
const earth = Earth.createGeologyEarthModel();
collect("earth", earth.layerOp({
  action: "at-depth", depthKm: 3000, nowMs: 0 }));
collect("earth", earth.rockOp({
  action: "identify", kind: "metamorphic",
  texture: "banded", nowMs: 1 }));
collect("earth", earth.plateOp({
  action: "boundary", kind: "convergent",
  nowMs: 2 }));
collect("earth", earth.quakeOp({
  action: "magnitude", magnitude: 7, nowMs: 3 }));
collect("earth", earth.exportEarth({
  format: "summary", nowMs: 4 }));
console.log("earth:", earth.view().layers,
  "layers,", earth.view().rocks, "rocks");

// 0.99.99 ceiling patch, shared: weather lab.
const wx = Wx.createWeatherSimulationLab();
collect("wx", wx.atmosphereOp({
  action: "moisture", tempC: 20,
  relativeHumidity: 50, nowMs: 0 }));
collect("wx", wx.frontOp({ action: "passage",
  kind: "cold", tempBeforeC: 24, nowMs: 1 }));
collect("wx", wx.simOp({ action: "preset",
  preset: "cold-front", seed: 7, nowMs: 2 }));
collect("wx", wx.simOp({ action: "run",
  steps: 20, nowMs: 3 }));
collect("wx", wx.forecastOp({ action: "trend",
  observations: [10, 12, 14], horizon: 2,
  nowMs: 4 }));
collect("wx", wx.exportWx({ format: "summary",
  nowMs: 5 }));
console.log("wx:", wx.view().sim.steps,
  "steps, mean", wx.view().sim.meanTempC + "C");

// 0.99.99 ceiling patch, shared: robotics arm.
const robot = Robot.createRoboticsArmSimulator();
collect("robot", robot.armOp({ action: "preset",
  presetId: "tabletop", nowMs: 0 }));
collect("robot", robot.kinematicsOp({
  action: "inverse", x: 0.4, y: 0.35,
  apply: true, nowMs: 1 }));
collect("robot", robot.programOp({
  action: "add-waypoint", name: "up",
  anglesDeg: [90, -90], nowMs: 2 }));
collect("robot", robot.programOp({
  action: "start", nowMs: 3 }));
collect("robot", robot.safetyOp({ action: "check",
  payloadKg: 0, nowMs: 4 }));
collect("robot", robot.exportArm({
  format: "summary", nowMs: 5 }));
console.log("robot:", robot.view().joints,
  "joints, waypoints", robot.view().waypoints);

// 0.99.99 ceiling patch, shared: marine model.
const marine = Marine.createMarineNavigationModel();
collect("marine", marine.portOp({ action: "view",
  code: "SFO", nowMs: 0 }));
collect("marine", marine.routeOp({ action: "leg",
  from: "SFO", to: "LAX", boatSpeedKt: 8,
  nowMs: 1 }));
collect("marine", marine.voyageOp({
  action: "create", name: "Coast hop",
  codes: ["SFO", "LAX", "SAN"], boatSpeedKt: 8,
  fuelLitresPerHour: 10, usableFuelLitres: 1000,
  nowMs: 2 }));
collect("marine", marine.tideOp({ action: "height",
  code: "BOS", atHours: 0, nowMs: 3 }));
collect("marine", marine.exportVoyage({
  format: "summary", nowMs: 4 }));
console.log("marine:", marine.view().ports,
  "ports,", marine.view().voyages, "voyages");

// 0.99.99 ceiling patch, shared: interior designer.
const interior =
  Interior.createInteriorRoomDesigner();
collect("interior", interior.itemOp({
  action: "tv-distance", diagonalInches: 55,
  nowMs: 0 }));
collect("interior", interior.roomOp({
  action: "paint", widthM: 5, depthM: 4,
  openings: [{ kind: "window", widthM: 2,
    heightM: 1.4 }], nowMs: 1 }));
collect("interior", interior.layoutOp({
  action: "template", kind: "living", nowMs: 2 }));
collect("interior", interior.styleOp({
  action: "palette", baseHex: "#3C40C6",
  kind: "triadic", nowMs: 3 }));
collect("interior", interior.exportLayout({
  format: "summary", nowMs: 4 }));
console.log("interior:", interior.view().items,
  "items,", interior.view().layouts, "layouts");



const ok = seen.length >= 80 && seen.every(Boolean) &&
  solved.ok && submitted.ok && laid.ok &&
  rich.view().text === "hello worldか" &&
  picker.view().display ===
    "2026-12-23 to 2026-12-25" &&
  color.view().color.hex === "#8F00FF" &&
  emoji.view().recent[0] === "thumbs-up" &&
  font.view().typography.family === "Tok Mono" &&
  icon.view().selected.style === "full-color" &&
  menu.view().open === null &&
  submittedDialog.values.name === "notes.txt" &&
  !JSON.stringify(submittedDialog.intents)
    .includes("hunter2") &&
  tip.view().visible.length === 1 &&
  disclosure.view().tabGroups[0].selectedId === "b" &&
  disclosure.view().accordions[0].openIds[0] ===
    "s2" &&
  disclosure.view().carousels[0].slideId === "y" &&
  numeric.view().sliders[0].value === 7.5 &&
  numeric.view().ranges[0].high === 85 &&
  numeric.view().steppers[0].value === 0 &&
  loading.view().progress[0].state === "complete" &&
  loading.view().skeletons[0].timedOut === true &&
  identity.view().badges[0].display === "99+" &&
  identity.view().groups[0].overflowText === "+1" &&
  nav.view().paginations[0].page === 51 &&
  nav.view().breadcrumbs[0].currentId === "docs" &&
  nav.view().stepperNavs[0].activeId === "two" &&
  toast.view(4000).visible[0].id === "sync" &&
  rating.summary("app").average === 5 &&
  tags.view().fields[0].tags.join(",") ===
    "rust,tok,rustos" &&
  applied.ids.join(",") === "1" &&
  kanban.view().boards[0].columns[1].cards[0].id ===
    "a" &&
  timeline.view(3660000).feeds[0].unread === 0 &&
  mapPins.view().maps[0].zoom === 12 &&
  mapPins.view().maps[0].selectedId === "a" &&
  scheduler.view().schedulers[0].events[0]
    .startMs === day + 13 * 3600000 &&
  gantt.view().projects[0].tasks
    .find((t) => t.id === "build").startDay === 4 &&
  mind.view().maps[0].visibleNodes === 3 &&
  flow.view().diagrams[0].valid === true &&
  board.view().boards[0].viewport.x === 40 &&
  pivot.view().pivots[0].grandTotal === 60 &&
  mux.view(80, 24).sessions[0].windows[0]
    .panes.length === 2 &&
  debug.view().sessions[0].state === "paused" &&
  flame.view().profiles[0].top[0].name === "run" &&
  git.view().repos[0].counts.staged === 1 &&
  pkg.view().transaction.plan.steps.length === 2 &&
  log.view().visible === 1 &&
  !JSON.stringify(log.view()).includes("hunter2") &&
  api.view().history[0].status === 200 &&
  md.preview({}).tasks.done === 1 &&
  regex.view().lastMatches === 2 &&
  data.query({ query: "$..id" })
    .results.length === 2 &&
  diff.merge({}).clean === true &&
  hex.search({ text: "tok" }).hits[0] === 6 &&
  archive.view().archives[0].unsafe === 1 &&
  disk.verify({}).valid === true &&
  assets.audit({}).total === 0 &&
  calc.view().display === "212" &&
  translator.view().history[0].translated ===
    "Hola {name}" &&
  !JSON.stringify(codes.snapshot())
    .includes("hunter2") &&
  ocr.view().jobs[0].state === "done" &&
  feed.view().unread === 1 &&
  podcast.view().player.state === "playing" &&
  meeting.view().session.participants.length === 2 &&
  capture.view().recording.state === "recording" &&
  shop.view().orders[0].state === "paid" &&
  travel.view().segments === 1 &&
  home.view().devices.length === 2 &&
  habits.view().checkins === 3 &&
  study.view().cards === 2 &&
  language.view().lessons === 1 &&
  music.view().attempts === 1 &&
  drawAnim.view().frames === 2 &&
  rpg.view().character.level === 2 &&
  particles.view().sim.particles > 0 &&
  Math.abs(circuit.probeOp({ action: "read" })
    .probes[0].reading - 6) < 0.001 &&
  astro.view().bodies === 10 &&
  astro.view().skyState === "night" &&
  chem.view().elements === 118 &&
  geo.view().places === 56 &&
  geo.view().quiz.state === "active" &&
  phys.view().steps === 240 &&
  mathGraph.view().functions === 2 &&
  hist.view().events === 53 &&
  hist.view().tour.state === "active" &&
  art.view().palettes === 1 &&
  art.view().gradients === 1 &&
  cellLab.view().selectedCell === "plant" &&
  cellLab.view().organelles === 18 &&
  earth.view().rocks === 18 &&
  earth.view().plates === 12 &&
  wx.view().sim.steps === 20 &&
  wx.view().sim.state === "running" &&
  robot.view().joints === 2 &&
  robot.view().program.state === "running" &&
  marine.view().ports === 18 &&
  marine.view().active.fuelFeasible === true &&
  interior.view().items === 16 &&
  interior.view().active.analysis.seats === 4 &&
  interior.view().active.analysis.valid === true &&
  !JSON.stringify(ocr.snapshot())
    .includes("a@b.example") &&
  !JSON.stringify(api.snapshot())
    .includes("hunter2") &&
  !JSON.stringify(form.snapshot())
    .includes("correct");
console.log(ok
  ? "COMPLETED SUCCESS!!!" : "COMPLETELY FAILED!!!");
if (!ok) process.exit(1);