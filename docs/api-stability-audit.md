# API stability audit and 1.0 blockers (0.99.99)

Status: **not ready for 1.0.0.** This audit is the
0.99.1–0.99.99 patch-release record against the three
blockers the R60 registry named. Patch releases reduce
blocker scope; they do not resolve them, and this document
does not assert 1.0 readiness. The packed version encoding
(major\*10000 + minor\*100 + patch) cannot represent
0.100.0 — it collides with 1.0.0 (10000) — so development
continues as 0.99.x patches pending a maintainer
decision on 1.0. **That ceiling has been reached:**
0.99.99 (packed 9999) is the last representable
0.99.x; 0.99.100 and 0.100.0 both pack to 10000 =
1.0.0, so neither was released; history and art share
the 0.99.99 ceiling patch, and the next release
requires a maintainer decision between packed-v2
and 1.0.

## Blocker 1: host integration

Previous state: 61 models emitted intents; every host had to
learn every intent vocabulary, and an unhandled intent
was a silent no-op.

Current state (0.99.1, `runtime/shell/host-adapter.js`):
one specified contract. A host implements `applyRect`,
`setVisibility`, `focusWindow`, `repaint` (required;
`validateHost` reports missing requirements) plus optional
`dockClick`, `notificationAction`, `setDockPinned`,
`setDnd`, `onIntent`. The adapter feeds the shell
controller, executes intents through the host, catches
host exceptions, and reports unrouted intents by name
— counted rather than dropped silently.
`createFakeHost()` and `examples/host-harness-demo.mjs` validate the interface
end-to-end (controller, dock, notifications, tray,
launcher) in node/tok-js with no display.

Validation pending: a **production** host (rustos shell /
wgpu example / tok-js prelude) driving the adapter, with
intents visibly executed. The test double does not
satisfy this requirement.
0.99.8 adds `runtime-host-harness.js`: the isolated-test
simulation of the runtime host branch (production prelude
publishDock queue drained into the dock model, click
dispatch routed back, app spoofing refused). It verifies
the routing contract; it is not the runtime.tok branch,
which continues to drop publish-dock actions.

Rendering (0.99.3 + 0.99.11,
`runtime/shell/view-descriptors.js`): dock /
notifications / tray / launcher / WM windows /
workspaces / clipboard `view()` data
describes into one descriptor tree and generates
`.tui` source the existing compiler paints. Ids are
namespaced (`dock:<id>`, `notify:<id>:<action>`,
`tray:<id>`, `launch:<name>`, `window:<id>[:action]`,
`workspace:<index>`, `clipboard:<id>`; `.tui` joins
with `-`
because the parser rejects `:` in ids). Generated
source was compile-checked with the tokui CLI in an
isolated test environment. Validation pending: a host
rendering descriptors at production size, followed by
maintainer visual review.

Persistence (0.99.2,
`runtime/shell/persistence-adapter.js`): one versioned
envelope (`tok-ui-snapshot` v2) over a
`get/set/remove` storage contract, v1/bare-map
migration on load, newer-version refusal, corrupt /
oversize / secret-key refusal, per-model restore
report. Validation pending: host selection of persistent
storage (file/settings key) and restart survival on the
target device.

## Blocker 2: target-device validation

`hosts/proof/proof-shell-host.sh` (0.99.4, extended
0.99.8 with the runtime-host harness example and
0.99.12 with the stress harness) is the one-command
script for the target device: version check, shell test
suite, test-double host harness, stress report (checksum
and timing retained as target-device evidence),
generated-`.tui` compile, and a result line in the script. Checklist
section added to `hosts/proof/CHECKLISTS.md`.
Isolated test runs validate the script only, not the
target device. This item remains incomplete until the
script is executed on the target device with evidence
retained and maintainer approval recorded. The HD 4600
GPU validation requirement (`proof-linux-hd4600.sh`)
is unchanged and remains pending.

## Blocker 3: API-stability commitment

Scope that 1.0 would freeze, audited in its current form:

- **Surface**: 61 model files (R1–R60 catalog in
  `model-registry-model.js`, unchanged by these patch
  releases — adapters are intentionally not `*-model.js`),
  each an ES5 IIFE global + `module.exports`, factory
  `createX`, deterministic (`nowMs` passed in, no clock
  or RNG reads), validation does not throw, explicit caps.
  Plus 39 adapter/UI modules (host / persistence / view
  descriptors / intent registry / version compat /
  runtime host harness / stress harness / fuzz
  harness / descriptor a11y audit / i18n catalog /
  theme tokens editor / keyboard navigation /
  drag-drop surfaces / undo history / command
  palette / gesture-touch / pen-tablet /
  gamepad-navigation / voice-control /
  animation-timeline / layout-constraints /
  data-grid / form-wizard / chart-graph /
  tree-outline / rich-text-input /
  date-time-picker / color-picker /
  emoji-symbol-picker / font-picker /
  icon-picker / menu-context / dialog-modal /
  tooltip-popover / tabs-accordion-carousel /
  slider-range-stepper / progress-spinner-skeleton /
  badge-avatar-presence /
  pagination-breadcrumb-stepper-nav /
  toast-snackbar-queue / rating-review /
  tag-chip-token-input / search-filter-sort-bar /
  kanban-board / timeline-activity-feed /
  map-pins-clustering / calendar-scheduler-drag /
  gantt-project-timeline / mind-map-graph /
  flowchart-diagram / whiteboard-collaboration /
  spreadsheet-chart-pivot /
  terminal-multiplexer-panes / debugger-ui /
  profiler-flame-graph / git-ui /
  package-manager-ui / log-viewer / api-client /
  markdown-editor / regex-tester /
  json-xml-editor / diff-merge-editor /
  hex-editor / archive-manager / disk-image /
  font-icon-asset-manager / calculator-converter /
  translator-dictionary / qr-barcode /
  clipboard-ocr-queue / rss-feed-reader /
  podcast-audiobook / video-call-meeting /
  screen-recording-stream / shopping-cart /
  habit-streak / study-flashcards /
  language-learning / music-practice /
  drawing-animation / game-quest-inventory /
  simulation-particle / circuit-electronics /
  astronomy-planetarium / chemistry-periodic /
  geography-quiz-atlas /
  physics-mechanics / math-graph-explorer /
  history-timeline-atlas / art-color-studio /
  biology-cell-explorer / geology-earth-explorer /
  with the same
  conventions. The four interaction adapters define
  no intent vocabulary: they return focus decisions,
  transfer plans, undo payloads and action
  descriptors for the host to route. The four input
  adapters (0.99.21-0.99.24) do define intents --
  gesture-*, pen-*, gamepad-*, voice-* -- registered
  and source-audited like the app models, as do the
  core UI models (0.99.25-0.99.99): animation-*,
  font-*, icon-*, menu-*, dialog-*, tooltip-*/
  popover-*, tab-*/accordion-*/carousel-*,
  slider-*/range-*/stepper-*/numeric-*,
  progress-*/spinner-*/skeleton-*/loading-*,
  badge-*/avatar-*/presence-*/identity-*,
  pagination-*/breadcrumb-*/stepper-nav-*/
  navigation-*, toast-*, rating-*/review-*,
  map-*, schedule-*, gantt-*, mindmap-*,
  flow-*, whiteboard-*, pivot-*, mux-*,
  debug-*, profile-*/flame-*, git-*, pkg-*,
  log-*, api-*, md-*, regex-*,
  data-*, diff-*, hex-*, archive-*,
  disk-*, asset-*, calc-*, translate-*/
  dictionary-*, code-*, ocr-*, feed-*,
  podcast-*, meeting-*, capture-*, shop-*,
  travel-*, home-*, habit-*, study-*, language-*,
  music-*, drawanim-*, rpg-*, particle-*,
  circuit-*, astro-*, chem-*, geo-*,
  phys-*, math-*, hist-*, art-*, bio-*, earth-*,
  wx-*, robot-*,
  marine-*,
  interior-*,
- **Intent vocabulary** is the primary API: hosts switch
  on `intent.type`. Freezing means new types are
  additive-only in 1.x and removals/renames wait for
  2.0. The host adapter's routed set is the minimum a
  host must handle; `onIntent` is the forward-compatibility
  extension point. 0.99.6 `intent-registry.js` specifies the core
  vocabulary (35 types, owner/field kinds/host
  method) with validation and a host-route audit;
  0.99.10 registers all 282 app-model intents beside
  it and `auditSources()` machine-checks completeness
  against the model sources in the shell suite
  (dynamic families expanded, listener events
  excluded by name). 0.99.21-0.99.24 add 25 input
  intents and 0.99.25-0.99.99 add 468 UI intents
  (775 app/input/UI, 810 total, 808 observed over
  61 models + 4 input adapters + 80 UI models =
  145 audited sources; 7 ceiling-sharing modules).
  The
  freeze
  commitment requires maintainer approval.
- **Snapshot asymmetry (closed 0.99.9)**: every model
  exposes `snapshot()`/`restore()` — the last
  five (`apps`, `dock`, `notifications`, `workspaces`,
  `wm`) were introduced in 0.99.9. Transient state never
  restores (pointer/drag/cycle, dock editing, launcher
  query, terminal partial, files listing — files
  reports `needsList`); controller restore reports
  restored/skipped/failed per sub-model and restores
  as a whole. `wm.restore(snap)` dispatches on
  argument type; `wm.restore(id)` remains un-minimize
  returning a boolean, and persistence/controller
  only count an explicit `{ok:true}`.
- **Versioning**: semver by stage (patch = fixes,
  minor = feature stage). At 1.0 the packed encoding
  requires a decision: it cannot represent 0.100.0 in its
  current form,
  and 1.100.0 would collide the same way. 0.99.7
  evaluates it (`docs/version-encoding-proposal.md` +
  `version-compat.js`): recommended additive
  `tu_version_packed_v2()` beside the legacy symbol,
  without redefining the meaning of the legacy value. No breaking
  change has been released; the decision requires
  maintainer approval and is the gating decision, since
  0.99.99/9999
  is the ceiling and no further 0.99.x exists.
- **Documentation and tests as contract**: shell suite
  (516/516 shell; core suite also 843/843,
  counted separately) +
  core suite counts, the registry audit (catalog versus
  tree versus documentation), the intent-source audit and the
  0.99.12 stress harness (seeded 10k events, caps
  reached and held, deterministic checksum, restore
  round-trip), the 0.99.13 fuzz harness (mutated
  snapshots/intents; it identified a `__proto__`
  intent-type throw in the registry, which was corrected), the
  0.99.14 descriptor a11y audit, the 0.99.15 i18n
  catalog audit, the 0.99.16 theme contrast
  audit, the 0.99.17-0.99.20 interaction models
  (focus order vs the a11y audit, drag negotiation,
  global undo order, palette ranking over the actual
  registry/apps/settings), the 0.99.21-0.99.24
  input models (gesture recognition, pen mapping/
  strokes, pad grid focus/repeat, voice grammar/
  confirmation) and the 0.99.25-0.99.99 UI models
  (easing/keyframes, hierarchical constraint
  solving, grid virtualization windows, form
  validation/wizard gating, chart axes/ticks/
  downsampling, tree rows/moves, rich-text runs/
  IME, civil date/time picking, colour/emoji/font/
  icon picking, menu trees, dialog stack, tooltip/
  popover placement, tabs/accordion/carousel,
  slider/range/stepper snap+drag, progress/spinner/
  skeleton clocks, badge/avatar/presence expiry,
  pagination/breadcrumb/stepper-nav gating,
  toast queue pause/overflow, rating/review
  summary, tag/chip validation, search bar
  debounce/apply, kanban WIP/drag, timeline
  grouping/unread, map clustering/viewport,
  scheduler snap/conflicts/drag, gantt
  cascade/critical path, mind-map layout/collapse,
  flowchart validation/layout, whiteboard
  presence/cursor sequencing, pivot grid/chart/
  drill, mux split-tree/focus/layout, debugger
  state machine/stale-reply drop, flame layout/
  compare, git confirm-gates/lease-only force,
  package plan closure/conflicts, log redaction/
  ring eviction, API secret refusal, markdown
  unsafe-URL refusal, regex catastrophic-shape
  refusal, XML DOCTYPE-entity refusal, diff
  strict patch apply + merge conflicts, hex
  resize/EOF guards, archive traversal/ratio
  guards, disk protected-partition/system-target
  guards, asset license/coverage audit, calc
  domain-error/host-rate refusal, translate
  placeholder/glossary warnings, code check-digit/
  secret-redaction, OCR queue privacy/redaction,
  feed canonical-dedupe/private-metadata, podcast
  chapter/playback/download-budget, meeting
  consent/quality, capture scene/record/stream
  secret refusal, shop integer-cent totals/card
  refusal, travel layover/alert/ref-privacy,
  recipe scaling/grocery/cook-pause, home
  sensitive-confirm/rule-bar/stale-restore,
  fitness progression/deload/volume/PR, habit
  study,
  SRS interval/queue-cap/undo, language
  prerequisite/host-scored-speaking/XP-decay,
  music metronome/tuner, drawing-animation
  playback, quest/inventory collect-from-stock,
  seeded particles, circuit DC nodal solve,
  approximate Kepler sky, chemistry exact
  balancing, geography seeded quiz/mastery,
  physics energy/collision, math parser/roots,
  history lanes/tours, art contrast/harmonies,
  biology DNA/Punnett, geology layers/rocks,
  weather grid simulation, space Hohmann/budgets,
  every emitted intent
  registry-valid)
  are the regression controls; after a freeze they should
  remain release gates.

Recommendation: do not freeze the API at this stage.
Resolve, in order, production host integration
(runtime.tok publish-dock branch or rustos/wgpu host),
target-device validation with maintainer approval, and
the packed-encoding decision. Following those steps,
1.0.0 can proceed as a planned release.
