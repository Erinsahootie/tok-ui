# tok-ui

Version **0.99.99** — reusable library packaging: CLI,
`libtokui` (C ABI), Tok module, safe Rust crate
(`crates/tokui`), install layout + source tarball.

A small UI framework written in Tok for web and rustos targets. It
provides grid and flex layout in a compact, token-efficient
implementation. Theme tokens, light mode, radius/titlebar/spacing
metrics, and window-control side/style (`--mode`, `--metric`,
`--controls`) are configurable, with defaults provided for all settings.
Stage 1: structure + style + layout.
Stage 2: a formal draw list + CPU rasterizer. Stage 3: text
wrap/shrink and image decoding. Stage 4: component runtime +
shell with window management, rendering in-process through
the tokui library. The default theme is neutral. An alternate theme is
available by explicit opt-in (`tu_theme(1)`); it is not required. Its
palette comprises Violet #8F00FF, Indigo #4B0082,
Turquoise #40E0D0, Vibrant Blue #0339F8, Vibrant Indigo
#3C40C6 over neutral greys (#101014..#FFFFFF); active =
Vibrant Indigo fill, hover = Violet, focus/secondary =
muted turquoise #2EB8A8, titlebar depth = Indigo. Window title controls
are positioned on the right in Windows order: horizontal solid blue rocket #3366FF = minimize, blue-front/Violet-back double-ring =
maximize and restore, red square disintegrating
(pixel square, corner breaking away) = close. In rustos they animate
(rocket launch, ring orbit, and pixel dissolution); static hosts paint the resting glyph.

One source file compiles at build time to:

- **HTML + CSS** for the browser (semantic HTML, one stylesheet,
  theme tokens as CSS custom properties (neutral default; alternate
  theme by explicit opt-in; `--token name=#RRGGBB` overrides), dark +
  light)
- **A native scene** (JSON, layout resolved) for rustos/Pluto
- **A draw list** (JSON + compact binary `.tdl`): paint-only ops
  — `clip_push/pop`, `fill_rect`, `border_rect`, `glyph_blit`
  (shelf-packed glyph atlas travels with the list), `line`,
  `fill_circle`, `ring`, `image_blit` (RGBA pixels travel with
  the list, draw list v2; v1 files still paint) — that browser
  canvas, Pluto, the
  rustos framebuffer and RustV bare metal all paint the same
  way. The built-in CPU rasterizer in Tok (SDF corner coverage,
  source-over alpha blending) is the reference painter and
  paints it to PPM; `demo-canvas.html` replays the same ops on
  a browser canvas.

```tok-ui
window "rustos" {
  dock {
    button "Files" icon=folder primary
    button "Term" icon=term ghost
    spacer
    label "21:59" icon=clock dim
  }
}
```

47 primitives (row/col/grid/stack/split, panel/card/window/dock/menu/
dialog/tabs, button/label/input/toggle/slider/progress/badge/
icon/image/checkbox/radio/select/textarea, list/item,
heading/avatar/spinner/toast, table/cell/tree/tnode/tooltip/
contextmenu/sep/popover, accordion/section/stepper/richtext), a fixed set of 162 named icons drawn by
tok-ui itself (including documents, downloads, internet,
login, logout, bluetooth, refresh, back, forward, up, down,
unknown-file, tok, stop, pdf, epub, markdown and media
control (play, pause, prev, next, rewind, fastforward,
volume, mute, fullscreen, repeat, shuffle, record) and
file-type (exe, bin, deb, rpm, appimage, flatpak, snap,
msi, dmg, pkg, apk, jar, iso, archive, disk, torrent,
audio, video, image-file, text, word, spreadsheet,
presentation, csv, json, xml, code, script, html, css,
database, font, key, certificate, app, library, config,
log), window/shell, tray/hardware, file-explorer, action
and system-app glyphs, with icon states (`state=off/error/
warning/active/muted/disabled/charging/online/away/offline/
unread`, e.g. `icon wifi state=error`) and meter levels
(`level=0..100` for wifi/volume/battery/signal), with an
domain aliases (`net.wifi_off`, `pwr.battery_2`,
`app.files`), stable numeric icon ids with contiguous
level blocks, an alpha glyph-atlas export
(`tools/icon_atlas.py`), and an extension-to-icon mapping
in the
file-manager model;
see SPEC.md). Overlays (dialog, menu, contextmenu, tooltip,
select popup, popover) paint, hit-test and take focus in a
top-layer portal above their parents, escaping scroll
clipping; the overlay stack orders them and Escape closes
the top one only. A popover anchors to a named node
(`popover "Details" id=pop for=info side=bottom open { ... }`,
placement flips/clamps into the viewport, pointer down on
the anchor toggles it), a select paints its native option
popup (pointer down on a row picks it), and
`dialog ... modal` traps Tab focus inside, blocks pointer
input below it, and returns focus on close. Note: the
separate mockup builder palette still lists 42 primitives
and does not include popover or the widget promotions
(accordion/section/stepper/richtext) yet; its count is
stale relative to the current 47 primitives. Widget
promotions: `accordion { section "Title" id=s open { ... } }`
(single-open by default; `multiple` and `always-open`
variants), the integer number stepper
(`stepper "Quantity" id=qty min=0 max=10 step=1 value=3`,
optional `unit="%"` and `cyclic`), and rich-text runs
(`richtext "Hello **bold**, *italic*, ` + "`code`" + `, [docs](https://example.com)" id=rt`)
with selection. All three are keyboard/focus operable,
work inside overlays, and have HTML parity; see SPEC.md. A 4px
spacing scale, neutral theme tokens (alternate theme by explicit opt-in), and two bundled fonts:
Tok Mono (bundled font originating in RustyIDE; stroke data and bitmaps)
and Sightline (bundled screenshot-readable monospace font,
`fonts/Sightline.ttf`), selectable via `tu_set_font(0|1)` /
`--font tok-mono|sightline` at identical cells/advance so text
measures the same in both outputs and either font. Complete design
specification: [SPEC.md](SPEC.md).

## rustos UI development iterations (0.41.0–0.99.99)

R1 dynamic dock (`runtime/shell/dock*`, app-published icons,
in-app fallback), R2 WM chrome model (`wm-model.js`), R3 app
shells model (`apps-model.js`: launcher/terminal/files/
settings), R4 GPU shell demo
(`crates/tokui-wgpu/examples/rustos_shell.rs`, FPS + adapter
shown, explicit software-rendering labelling), R5 specified window controls
(rocket/double-ring/square-disintegrating native + HTML +
both wgpu examples; `controlAnimation()` launch/orbit/
dissolve frames), R6 dock auto-hide + Alt-Tab MRU models,
R7 notifications + clipboard-history models, R8 workspaces
+ tiling shortcuts model, R9 shell controller integration
(one pointer/key/tick interface over the R2/R6/R7/R8 models),
R10 tray/status + clock/calendar popover, R11 lock/session/
power intents (host verifier seam, no auth claim), R12
screenshot-region + accessibility settings models, R13
launcher frecency/recent + app-grid folders, R14 files
operations queue (copy/move/trash/rename intents,
conflicts, undo/redo), R15 terminal tabs/splits/search,
R16 settings search + per-app permissions (ask prompts,
not-requested deny), R17 media player queue/seek
(repeat/seeded shuffle, host decodes), R18 calendar
events/reminders (recurrence, agenda, snooze), R19
contacts/messages threads (drafts/unread/send-state,
no service claim), R20 software store/updates
(install intents, progress, held updates, rollback
seam), R21 photo gallery/albums (smart views/months,
selection batch, soft trash, viewer; host owns
files), R22 notes/tasks (pin/archive/search, due
buckets/recurrence/reminders, quick capture), R23
weather/clock world model (host forecast seam,
staleness/refresh intent, world clock, alarms/timer;
no fetch/DST claim), R24 generic browser
tabs/bookmarks/history (back/forward stacks, pinned,
unsafe-scheme refusal, private excluded; not Pluto,
host loads pages), R25 maps/places (saved places/
collections, viewport/bounds, nearby haversine, route +
location host seams; precise location never saved),
R26 mail inbox/compose (folders/threads/search, drafts,
reply/forward, send-state queue; no service claim),
R27 health/activity (daily goals/streaks, workouts,
sleep, vitals, sync seam; no sensor/medical claim),
R28 finance/budget (accounts, integer-cent transactions
+ splits/import dedupe, category budgets/forecast,
recurring due tick, savings goals; no bank claim),
R29 camera capture (host devices/permission seam,
photo timer + video pause/resume, recent captures;
no camera claim), R30 voice recorder (record/save/
playback seams, transcription queue with segments +
capped retry; no mic/ASR claim), R31 ebook library/
reader (ISBN-checked import dedupe, collections,
progress/bookmarks/highlights, typography, reading
goal/streak; host owns files), R32 games library
(install/update/session seams, achievements with
secret + progress, personal-best scores; no store
claim), R33 document editor (blocks/styled runs,
selection marks, split/merge, find/replace, comments,
outline, Markdown/HTML export seam; host owns files),
R34 spreadsheet (sparse sheets, safe formulas with
ranges/functions/cycle errors, copy/insert reference
rewriting, sort, CSV; host owns files), R35
presentation (layouts/elements/theme/notes, hidden
slides, presenter skipping hidden + timed tick; host
paints/presents), R36 drawing/paint layers (layer
stack visible/locked/opacity/blend, strokes/shapes,
hit-test, merge-down, flatten view; host paints
pixels), R37 code editor (files/tabs, cursor/selection
edits, indent/comment, find/replace, host diagnostics,
outline/breakpoints; host owns disk/LSP), R38
database/table browser (typed schema, PK/unique/FK,
query/aggregate, CSV, transaction seam, read-only SQL
intent guard; host owns storage), R39 PDF
viewer/annotations (navigation/zoom/outline, host-text
search, highlight/note annotations, bookmarks, form
values; host parses/renders), R40 video editor
timeline (assets/tracks/clips, overlap refusal,
split/trim/snap, playhead/range/loop tick, markers/
cues, export intent; host owns media/render), R41
audio editor waveform (host peaks, downsample/fade
envelope, normalise/mix-peak, solo/mute, selection
loop, record/export seams; host owns audio), R42 3D
scene editor (hierarchy/cycle refusal, transforms/
snap, materials/lights, camera orbit/zoom/frame,
keyframe sampling, import/export/render seams; host
owns meshes/GPU), R43 chat/social feed (channels/
roles, posts/threads/reactions/polls, moderation,
mute/block, unread/mentions, typing/presence expiry,
drafts + send queue; no service claim), R44 password
vault metadata (folders/tags/search, health/age
views, lock/auto-lock/backoff, audit; secrets are
not accepted and only ever move through host
crypto intents — never stored here), R45 file
manager dual-pane (tabs/history per pane, host
listings, sort/filter/search, range selection,
bookmarks/places, copy/move-to-other-pane conflict
preview, trash/rename/open intents; host owns the
filesystem), R46 system monitor/process (host
samples + process/service lists, history series,
counter-delta network rates, threshold alerts with
hysteresis/cooldown, process tree/top consumers,
protected-process action intents), R47 network/
Wi-Fi/VPN (interfaces/default-route pick, scan
grouping, saved networks, VPN profiles + kill
switch, usage/diagnostics; credentials refused,
host owns radios/tunnels), R48 backup/sync (jobs/
schedules/retention, run queue + progress/ETA,
restore points + prune plan, sync conflicts,
restore/verify intents; credentials refused, host
owns storage/transport)., R49 bluetooth/devices
(adapters/devices, scan session, pairing
confirmation, preferences; PINs/passkeys refused,
host owns radios), R50 display/monitors (outputs/
modes, logical-rect layout validation, staged
mirror/extend, apply + keep-changes revert window,
brightness/night-light; host modesets), R51
printers/scanners (capabilities/trays/supplies,
capability-validated print queue + scan jobs,
hold/cancel/retry; host owns drivers/spooler),
R52 accessibility assist (magnifier rect maths,
screen-reader speech queue with assertive
preemption, braille line, navigate intents; host/AT
speaks), R53 input devices/keyboard layouts
(host devices, active layout set + switching,
keyboard/pointer/touchpad/pen/gamepad settings,
chord bindings with conflict refusal; host owns
seat/keymaps), R54 sound/audio mixer (devices/
profiles, default fallback, master + per-app
streams with effective dB, routing rules, speaker/
mic test seams; host owns drivers/mixing), R55
users/accounts metadata only (users/groups/
sessions/policy/audit, create/delete/password
intents with host-prompt credential setup; secrets
not accepted, no auth claim), R56 updates/
firmware (components/available updates, version
ordering, check throttle, download/install queue
with power + signature gates, no cancel while
flashing, rollback/reboot seams; host fetches/
verifies/flashes), R57 storage/disks (partitions,
usage/health, mount/format/partition gates, no
cancel running format; host owns block devices,
encryption secrets refused), R58 virtual
machines/containers (capacity/overcommit,
lifecycle, port/share conflicts, snapshots,
autostart plan; host owns hypervisor/runtime),
R59 remote desktop/sharing (approval permission
subset, invite expiry, saved hosts/connect/
transfer gates; host owns transport/auth,
credentials refused, sharing restores off), R60
model registry/integration audit (R1-R60 index,
catalog/tree/docs consistency, 1.0 readiness
checklist — assessment: not ready for 1.0; host integration,
target-device validation, and an API-stability commitment remain
pending. The packed version cannot encode 0.100.0, so 0.99.x patch
releases remain in use pending a maintainer decision on 1.0).
Contracts/seams:
[docs/rustos-shell-models.md](docs/rustos-shell-models.md);
walkthrough `node examples/shell-models-demo.mjs`.
Tests: `node runtime/shell/shell-models.test.mjs`
(518/518 shell; core suite also 843/843,
counted separately),
`cargo run --example rustos_shell -- --selftest` (46/46),
`cargo run --example drag_window -- --selftest` (29/29).
Patch releases 0.99.1–0.99.99: host adapter and test-double host
harness, persistence adapter, view descriptors/.tui generator,
target-device validation script, and API audit
(docs/api-stability-audit.md), snapshot/restore for
dock-visibility/screenshot/switcher/controller,
intent vocabulary registry/validation, packed-version
proposal + compat helper (no breaking change), and a
runtime-host test harness simulating prelude
publishDock routing, snapshot restore for the last
snapshot-only models (apps/dock/notifications/
workspaces/wm), complete app-intent registrations
with a source audit (810 types), view descriptors
for windows/workspaces/clipboard, a seeded
10k-event stress harness (limits + deterministic
checksum + restore round-trip), a fuzz/property
harness for snapshot restore + intent validation
(including a regression test for a `__proto__` intent-type error), a
descriptor accessibility audit, an
i18n string-catalog model, and a theme-token editor model, a keyboard navigation/
focus-order model for descriptors (Tab/arrows/Home/
End/typeahead, dialog trap, per-surface focus memory,
nearest-survivor reconcile), drag-and-drop between
shell surfaces (typed items, effect negotiation,
partial-accept plans, keyboard pickup), a global
shell undo history (serializable payloads, groups,
coalescing, owner-blocker refusal), and a search/
command palette across the model registry, apps and
settings (ranked multi-token + source prefixes,
usage-aware, action descriptors), a gesture/touch
recogniser (tap/double-tap/long-press/swipe/pan/
pinch/rotate, palm rejection), a pen/tablet seam
(area-to-display mapping, pressure curves, tilt,
eraser, strokes as intents, palm rejection), gamepad
navigation (d-pad/stick grid focus, repeat, deadzone,
remappable buttons, capped rumble requests) and a
voice-control command grammar over a host speech seam
(no recording: host reports transcripts, exact +
trailing-slot matching, confirmation for destructive
commands, wake/push-to-talk posture), an animation/
timeline easing model (keyframes, cubic-bezier,
direction/fill/iterations, reduced motion, caller
clock), a layout constraint solver (linear eq/lte/gte
at required/strong/weak strength, hierarchical
projection, conflicts named), a data table/grid
virtualization model (local stable sort/filter/
selection, remote fetch windows to 10M rows, measured
row heights), a form validation/wizard model
(named validators, gated steps, branching, async-check
seam, password values never stored), a chart/graph
data model (line/bar/scatter/area/pie, linear/log/
time/category axes, nice ticks, min-max downsampling,
stacking, crosshair/zoom), a tree/outline editor
model (expand/collapse, range selection, tri-state
checks, filter, cycle-refused moves, rename sessions,
lazy-load seam), a rich text input/IME model
(normalized marked runs, pending marks, coalescing
undo, composition sessions, link allowlist) and a
date/time picker model (civil-date maths, month grid,
bounds/disabled/step validation, range swap, segment
editing), a color picker model (hex/rgb/hsl/hsv,
preview/commit, alternate-theme swatches, WCAG
contrast, eyedropper seam), an emoji/symbol picker
model (ranked search, skin tones, grid cursor,
recents/favourites), a font picker/typography model
(host families, missing-family fallback, variable
axes, CSS export, modular scale) and an alternate-theme icon picker/library model (gradient + orbit
dot, full-colour apps/places/devices vs symbolic
tray/status pinned, specified window-control glyphs),
a menu/context-menu model (submenu trees, toggles/
radio groups, typeahead, viewport-flipped
placement), a dialog/modal stack model (only the
top interactive, queue behind modal, focus trap +
return, non-dismissible refused by name, password
values never stored), a tooltip/popover model
(caller-clock show/hide delays, one tooltip,
stacked popovers, flip/clamp/arrow placement
solver), a tabs/accordion/carousel model
(manual/automatic activation, close survivor,
single/multiple accordion, autoplay pause on
hover/focus/hidden/reduced-motion, swipe), a
slider/range/stepper model (step-grid snap,
preview/commit drag with cancel revert, dual-thumb
min-gap clamp/push, typed input, hold repeat), a
progress/spinner/skeleton model (percent + ETA,
complete/error once, spinner show-delay and
caller-clock angle, skeleton blocks + timeout), a
badge/avatar/presence model (99+ limit, deterministic
initials/palette, image allowlist, presence expiry
ladder, group overflow) and a pagination/
breadcrumb/stepper-nav model (deterministic page
window, resize anchor, trail truncation, linear
step gate + finish), a toast/snackbar queue model
(priority stack + queue, dedupe coalescing,
hover-pause expiry, overflow drop), a rating/
review model (half-step ratings, hover preview,
validated drafts, helpful votes, flag-hidden
summaries), a tag/chip/token input model (slug/
email validators, paste split, ranked suggestions,
two-step backspace), a search/filter/sort bar
model (debounced query + MRU history, typed
filters, sort toggle, saved views, pure apply), a
kanban board model (WIP-limited columns, drag
preview/drop, keyboard moves, archive, filter), a
timeline/activity feed model (day groups, relative
times, unread/pin, reactions, cursor paging), a
map pins/clustering model (viewport bounds,
antimeridian wrap, grid clusters + expansion,
fit/nearest), a calendar scheduler drag model
(slot snap, resource lanes, repeat expansion,
named conflicts, drag move/resize), a gantt/
project timeline model (dependencies with lag,
auto-schedule cascade, critical path, baseline
variance), a mind map/graph editor model (rooted
tree, collapse, cross-links, tidy layout), a
flowchart/diagram model (typed nodes, validation
naming every problem, layered auto-layout) and a
whiteboard collaboration cursor model (presence,
sequenced cursors, follow, locks; no service), a
spreadsheet chart/pivot model (aggregations,
filters, drill-down, chart spec, CSV export), a
terminal multiplexer panes model (split tree,
layouts, directional focus, sync send; host
seam), a debugger UI model (state machine,
breakpoints, watches, request correlation; host
seam), a profiler/flame graph model (folded
stacks, flame layout, baseline compare; no
sampler), a git UI model (status/branches/log/
diff in, stage/commit/branch/sync/stash intents
out; host seam, credentialed remotes refused), a
package manager UI model (catalog, updates,
dependency-closure plan, transaction progress;
no package manager), a log viewer model (parse,
redact, filter, follow, histogram, export;
entries never snapshot), an API client model
(collections/environments, deterministic request
building, assertions; secret values refused,
auth by vault reference only), a markdown
editor/preview model (block/inline parse, outline,
tasks, diagnostics; raw HTML escaped and unsafe
link schemes refused), a regex tester model
(matches/groups/cases/replace/export; catastrophic
pattern shapes refused before compile), a
JSON/XML viewer-editor model (own parsers with
positions, duplicate-key/mismatched-tag errors,
path query/edit, schema-lite validation,
conversion losses named; DOCTYPE entities
refused), a diff/merge editor model (LCS
hunks, word pairing, strict patch apply,
three-way merge with named conflicts), a hex
editor model (capped bytes, rows/search/data
inspector, resize-guarded edits with undo,
hexdump/base64/C-array export), an archive
manager model (host-fed entries, traversal/
symlink-escape refusal, extract/create plans,
ratio guard, password values refused), a disk
image/ISO model (partition validation and
dry-run plans, protected partitions, ISO
read-only mount, confirm-gated burn refusing
system targets), a font/icon asset manager
model (library, coverage/fallback preview,
install plans, license-aware export, audit), a
calculator/converter model (own parser, no eval;
units, affine temperature, host-fed currency
rates, base conversion), a translator/dictionary
model (host seam; placeholder/glossary checks,
dictionary packs), a QR/barcode model (payloads,
check digits, QR capacity/render plan, EAN/UPC
bars; secrets redacted), a clipboard OCR queue
model (host seam; priority/dedupe queue, result
validation, entity extraction, redaction), an
RSS/feed reader model (host seam; subscriptions,
refresh plan, ingest dedupe, OPML; private feeds
metadata-only), a podcast/audiobook model (host
seam; chapters, caller-clock playback, queue,
download budget), a video call/meeting model
(host seam; recurrence, roster/waiting room,
tile layout, recording consent, quality grade)
a screen recording/stream model (host seam;
sources/scenes, record clock + markers, stream
ladder/health; stream keys refused), a shopping/
cart model (host seam; catalog/cart/wishlist,
integer-cent coupon/tax/shipping totals, checkout
plan + order flow; card secrets refused), a
travel/itinerary model (host seam; segments with
layover warnings, check-in alerts, budget,
checklists, ICS export; rooms/devices,
command/scene diff plans, rules with cooldowns; health records refused), a
habit/streak model (scheduled check-ins, grace/
freeze streaks, quiet-hours reminder plan), a
study/flashcards model (bounded SRS schedule,
review queue/undo, focus clock), a language
learning model (lessons/prerequisites, normalised
answers, host-scored speaking, XP anti-farming;
no proficiency claim), a music practice model
(pieces/sections, metronome schedule with
count-in/subdivisions/ramp/tap tempo, tuner
cents from host-reported frequency, attempt
logging; host plays and measures), a drawing
animation model (frame-by-frame projects,
layers, holds, onion skin, caller-clock
loop/ping-pong playback, render plan; host
paints/encodes), a game quest/inventory model
(collect objectives from current inventory,
stacks/weight/equipment, rewards once,
level/XP, host-fed shop) and a simulation/
particle playground model (seeded deterministic
emitters/attractors, fixed-step caller clock,
presets, checksum; host paints), a circuit/
electronics model (DC nodal solver, wire aliases,
probes, short/overcurrent warnings; host paints),
an astronomy/planetarium model (approximate
Kepler sky, observer alt/az, almanac scan, tours;
not navigation-grade), a chemistry/periodic
model (118 elements, formula/molar-mass,
exact-rational equation balancing, stoichiometry,
lab inventory) and a geography/quiz atlas model
(56-place snapshot atlas, haversine routes,
seeded quizzes, mastery), a physics/mechanics
model (point masses, springs, elastic collisions,
energy/momentum; no rigid-body claim), a math
graph/function model (safe expression parser,
sampling, derivative/integral/roots; numeric not
CAS), a history timeline atlas model (53-event
snapshot, lane layout, tours), an art/color
theory model (HSL/Lab, WCAG contrast, harmonies,
palettes/gradients), a biology/cell explorer
(organelles, DNA/Punnett, growth/enzyme/osmosis),
a geology/earth explorer (layers, rocks/Mohs,
plates, quake/time maths), a weather simulation
lab (dew point/fronts, seeded grid simulation, trend model;
educational, not flight dynamics), a robotics/arm
simulator (planar FK/IK, Jacobian, gravity torque,
waypoint programs; not for
flight), a marine navigation model (snapshot
ports, set/drift, dead reckoning, tide/clearance; not welfare advice)
an interior room designer (paint/flooring
quantities, layout overlap/clearance/walkway
validation, palettes, lighting, budget; the next version requires a
maintainer decision between packed-v2 encoding and a 1.0 release.
Production host integration and a target-device shell validation run on
HD 4600 remain pending; version 1.0 has not been released.

## Installation and quick start

```sh
bash build.sh install          # -> ~/.local (or: install PREFIX)
~/.local/bin/tokui --version   # tokui 0.99.99
~/.local/bin/tokui examples/hello.tui --html hello.html --ppm hello.ppm --w 480 --h 320
cc examples/hello.c -o hello \
  $(PKG_CONFIG_PATH=~/.local/lib/pkgconfig pkg-config --cflags --libs tokui)
```

Embedding per audience (Tok / C / Rust / JS component /
agent): [examples/README.md](examples/README.md).
Packaging, layout, seams: [PACKAGING.md](PACKAGING.md).
History: [CHANGELOG.md](CHANGELOG.md).

## Build and run (source tree)

```sh
bash build.sh         # CLI + libtokui.a/.so + demo (needs ../tok-lang)
./tokui demo.tui --html demo.html --scene demo.json --ppm demo.ppm --w 960 --h 640
python3 tests/run_tests.py
```

`tokui FILE.tui [--html OUT] [--scene OUT] [--ppm OUT]
[--w N] [--h N] [--check]` — compile errors are
`tokui: FILE: line N: MESSAGE`, exit 1.

Form widgets: `checkbox "Label" on`, `radio "Label" sel
name=group`, `select "Label" { item "Dark" sel item "Light" }`,
`textarea "Placeholder" rows=4 value="..."`, plus `disabled`
on any control and `name=`/`value=`/`placeholder=` props.
HTML emits semantic labelled form elements (`:checked`-driven
boxes, `<select>`/`<option>`, switch toggle); native paints
the same states (greyed outline unchecked, Vibrant Indigo
checked, dim disabled). See `examples/form.tui`.

Text: `label`/`heading` wrap by default (`wrap`/`nowrap`
flags override), controls ellipsize with a visible `...`,
children shrink proportionally (`shrink=0` rigid) instead of
overflowing. Layout constraints: `min-w`/`max-w`/`min-h`/
`max-h` clamp natural, fixed, grown and shrunk sizes (a
capped grower's excess redistributes; an explicit minimum
is a hard shrink floor), `x=`/`y=` place a child absolutely
inside a `stack` at its natural or fixed size, and
`row flex-wrap` / `col flex-wrap` break children into
lines/columns with per-line `grow`/`justify`/`align`.
For example `panel w=50 max-w=80 grow=1`,
`badge "3" x=120 y=40` inside a `stack`, and
`row flex-wrap gap=2 { ... }`. HTML emits the matching
`min-width`/`max-width`/`min-height`/`max-height`,
`position:absolute` and `flex-wrap:wrap` CSS. Invalid
combinations (minimum above maximum, `x=` outside a
`stack`, `flex-wrap` on a non-row/col) are line-numbered
compile errors. Images: `image "photo.jpg" fit=cover` decodes
PNG (pure Tok: inflate, filters, Adam7, palette/tRNS,
1/2/4/8/16-bit), GIF87a/89a (pure Tok LZW, interlace,
transparency/disposal, NETSCAPE loop; the frame at
`--time`/`tu_set_time` composites at decode, Round 23),
APNG (acTL/fcTL/fdAT, SOURCE/OVER blend, dispose
0/1/2, poster frame, same clock seam, Round 25),
JPEG baseline + progressive (pure Tok:
Huffman, integer IDCT, 4:4:4/4:2:2/4:2:0/grey, restart
markers, Adobe CMYK/YCCK, EXIF/eXIf orientation
honoured at decode), PPM
(P6/P3) / PAM (P7, alpha) in Tok at
compile time; `scale=bilinear` is the default filter
(area-averages on downscale, Round 22),
`scale=nearest` is the pixel-art opt-in; HTML embeds a BMP
data URI with matching `object-fit` + `image-rendering`.
Colour converts to sRGB at decode (Round 26
gAMA/cHRM/sRGB chunks; Round 27 ICC matrix profiles
applied, kind 4). GIF/APNG advance live on
`tu_set_time` after one compile (Round 28).
Missing or corrupt image files are line-numbered compile
errors.

Transitions and effects: `button "Save" transition=200
ease=ease-out` animates hover, pressed, focused, open,
checked and selected state paint on the host clock
(`tu_set_time(ms)`; CLI `--time MS`). Easings are `linear`,
`ease-out` (default) and `ease-in-out`. Overlay open fades
in; close is instant. Hosts and applications can set the
reduced-motion token (`tu_reduced_motion(1)`,
`tokui_reduced_motion(1)`, Rust `set_reduced_motion(true)`,
CLI `--reduced-motion`) so transitions, spinner and
indeterminate progress, caret blink and retained animated
images rest. Effects use `opacity=<0..100>`,
`shadow=<0..64>` blur pixels, `gradient=#RRGGBB-#RRGGBB`
(vertical) and `gradient-h=#RRGGBB-#RRGGBB` (horizontal),
for example `panel opacity=50 shadow=12
gradient=#2563EB-#0F766E { label "Gradient" }`. Native
opacity multiplies per-operation alpha; HTML uses CSS group
opacity. Shadow and gradient lower to existing alpha draw
operations, so the draw-list format is unchanged and the
wgpu painter needs no new op kind or shader branch. HTML
uses CSS transitions with the same duration and easing,
plus the `prefers-reduced-motion` media query.

Demo: [demo.tui](demo.tui) → [demo.html](demo.html) +
[demo.json](demo.json) + [demo.png](demo.png) (native render,
48 components, 84 scene ops, 554 draw ops, 1 image; the demo
image is generated by `make_demo_image.py`, no binary asset).
Benchmark (test environment): 1,102-component tree compiles to a scene in
~6.3 ms average (20 runs, startup included); demo paint
~7.5 ms/frame at 960×640.

Round 2 (0.5.0): `table { row head { cell } row
{ cell } }` (semantic HTML table, Indigo header, zebra),
`tree { tnode "src" open { tnode "main.tok" sel } }`
(closed hides subtree everywhere), `tooltip "hint" { button }`
(HTML hover/focus bubble; native bubble always painted above,
space reserved), `contextmenu { item sep item disabled }`.
Accessibility: roles/aria across HTML, `aria=`/`role=` props,
roving tab tabindex, `focused` flag paints the native
turquoise focus ring, `tu_focus_next/prev/index_of_id`
(Tok/C/Rust). Responsive/colour: `hide-under=600`/
`hide-over=900`, `fg=#RRGGBB`/`bg=#RRGGBB`. Animation:
`tu_set_time(ms)` clock (CLI `--time MS`) drives the native
spinner (800ms/turn, `phase=` offset) and indeterminate
`progress` (bare progress now slides; determinate unchanged);
`hover`/`pressed` flags paint Violet/Vibrant Indigo native +
HTML classes, 120ms CSS transitions, reduced-motion media
query. Scroll: `scroll h=200 y=60 id=feed { ... }` with native
scrollbar + clip-correct hit-test/focus, `vlist h=250
row-h=25 y=12500 { item ... }` virtualised (1000 items ->
13 scene ops; HTML spacer rows), `tu_scroll_max/y/content/to`
(Tok/C/Rust). Examples: `examples/round2.tui` (all of it,
`round2.png`), `data.tui`, `a11y.tui`, `states.tui`,
`scroll.tui`.

Round 3 (0.6.0): `split ratio=32 dir=row|col { a b }`
(draggable separator handle), `caret=`/`sel-start=`/
`sel-end=` on input/textarea (Indigo selection, blinking
Turquoise caret), `contextmenu for=<id>` (hidden overlay,
right-click trigger), `tooltip delay=ms` (hover timing),
wheel/touch/page scroll + thumb-drag APIs, tree toggle,
split ratio and stable table sort host APIs — all in
Tok/C/Rust. Example: `examples/round3.tui` (`round3.png`).

Round 4 (0.8.0): table `cell colspan=N`, momentum
scroll (`tu_scroll_fling` + per-frame `tu_scroll_tick`),
clipboard buffer + `tu_edit_copy/cut/paste/insert/
backspace`, IME composition seam (`tu_ime_*`, Turquoise
underlined preview) — Tok/C/Rust, HTML events.
Example: `examples/round4.tui` (`round4.png`).

Round 5 (0.9.0): PNG decode in pure Tok (CRC + inflate +
filters + Adam7; grey/RGB/palette/grey+alpha/RGBA at
1/2/4/8/16-bit, tRNS) and bilinear image scaling
(`scale=bilinear` default, `scale=nearest` opt-in;
premultiplied, scene/draw/`.tdl` byte 29/HTML/canvas
parity, legacy `.tdl` still nearest). Image table queries
`tu_image_w/h/alpha` — Tok/C/Rust. Example:
`examples/round5.tui` (`round5.png`; generate the art
with `examples/make_round5_image.py`).

Round 6 (0.10.0): table `cell rowspan=N` (occupancy
placement reserves the column in following rows, spanned
box/paint/sort-group/HTML `rowspan=`, overflow and
head/body-crossing are line-numbered errors) and a wgpu
GPU painter subset in `crates/tokui-wgpu` (same draw list,
SDF coverage in shader, adapter logged by name, explicit CPU fallback
when no adapter; scope and pending validation in
`docs/wgpu-painter.md`). Example: `examples/round6.tui`
(`round6.png`).

Round 7 (0.11.0): wgpu painter scale/offset + composite
regions — `Transform` (uniform scale 0.05..16 + origin,
validated, never approximated), `paint_at(clear=false)`
for shell layers, `render_layers`, transformed/clamped
scissor clips, SDF AA fringe scaled to one target pixel,
instance buffer cached in `prepare`. Example:
`examples/round7.tui` (chrome-shaped layer) +
`paint_tdl IN OUT 2 10 10`.

Round 8 (0.12.0): overscroll bounce — drag/fling past a
scroll bound rubber-bands at 1/3 rate (limit 24..72px),
`tu_scroll_release` + tick springs back, clamped offset
never leaves [0, max]; `tu_scroll_overscroll` Tok/C/Rust.
Example: `examples/round8.tui` (`round8.png`).

Round 9 (0.13.0): wgpu texture caching + dirty-rect
repaint — atlas/images cached by content hash across
`prepare` (LRU 64 / 32 MiB, `cache_stats()`), and
`paint_dirty` repaints only dirty rects of a retained
frame (scissored clear + repaint, batches outside draw
nothing; overlapping rects are an error). Example:
`examples/round9.tui` (`round9.png`).

Round 10 (0.14.0): embedded focus / slots / unmount
(runtime) — click-to-focus instances with typed input
routing + Tab cycling, `children`/`slots` projection
(slot ids stay the parent's), and `instance.unmount()`
(hooks children-first, timers cleared, routing dropped,
re-embed is fresh). Demo `runtime/demo/focus-demo.js`;
example `examples/round10.tui` (`round10.png`).

Round 11 (0.15.0): JPEG decode, pure Tok, no deps —
baseline DCT/Huffman (SOF0/SOF1), fixed-point integer
IDCT, any sampling 1..4/axis with nearest chroma
upsampling, grey/YCbCr/RGB/Adobe CMYK-YCCK, restart
markers, interleaved + single-component scans. Same
image pool as PNG, so fit/scale/draw-list/HTML/wgpu are
unchanged. Example: `examples/round11.tui`
(`round11.png`, art by stdlib-only
`make_round11_image.py`).

Round 12 (0.16.0): draw-list auto-diff dirty tracking
(tokui-wgpu) — `diff_dirty(old, new)` returns disjoint
dirty rects for `paint_dirty`; identical frames diff
empty, clip/atlas/image changes dirty their users,
scattered dust collapses to a full repaint. Hosts stop
hand-tracking changes. Example: `examples/round12.tui`
(`round12.png`).

Round 13 (0.17.0): CPU region repaint — the Tok CPU
painter takes the same dirty rects as wgpu
`paint_dirty`: `tu_dirty_add` + `tu_paint_dirty`
(C `tokui_paint_dirty`, Rust `Tokui::paint_dirty`)
clears each rect to transparent and replays only
intersecting ops scissored to clip ∩ dirty, outside
pixels untouched. Exact-cover coalescing; overlap is
an error with nothing painted; empty is a no-op.
Example: `examples/round13.tui` (`round13.png`).

Round 14 (0.18.0): declarative children-block syntax
(runtime) — an embed node carries slot content inline:
`embed "card.tui" key=card { slot header { ... }
label "default" slot footer { ... } }`. Top-level
content is the default slot, `slot name { ... }` named
slots; slot ids stay the parent's, nested embeds work
inside the block, unclosed block is a visible error
panel. No more JS string props for static children.
Demo `runtime/demo/children-demo.js` + `card.tui`;
example `examples/round14.tui` (`round14.png`).

Round 15 (0.19.0): scoped slots (runtime) — a child
passes data back into the parent's slot content, once
per occurrence: `ui.slot("row", fallback, {item, index})`
in the child, `{{item}}` / `{{index}}` / `{{owner.name}}`
placeholders in the parent's children/slots source or
children block (escaped in strings, raw token outside,
unknown names stay visible; per-occurrence fallback).
Lists splice one slot per row; slot ids (even scoped
`id=pick-{{index}}`) stay the parent's. Demo
`runtime/demo/scoped-demo.js` + `rows.{tui,js}`;
example `examples/round15.tui` (`round15.png`).

Round 16 (0.20.0): progressive JPEG decode, pure Tok —
SOF2 spectral-selection + successive-approximation
scans (DC first/refine, AC first/refine with EOBRUN
and correction bits, restart markers per scan, grey /
4:4:4 / 4:2:2 / 4:2:0 / CMYK), coefficients in i32
planes, IDCT once at EOI. Same image pool as PNG/
baseline JPEG. Example `examples/round16.tui`
(`round16.png`, art by `make_round16_image.py`).

Round 17 (0.21.0): browser chrome prototype seam —
tok-ui demonstration only; it is not Pluto. The Pluto bookmark dock
remains a prototype and is not integrated.
Host owns tabs/bookmarks/page/loading; chrome
(`runtime/demo/chrome.{tui,js}`) is a pure view
emitting intents, host answers via `setProps`.
Horizontal tabs, address draft editing, vertical
icon-only bookmark dock with edit mode, loading
line, page slot. Contract `docs/chrome-seam.md`;
host simulation `runtime/demo/chrome-demo.js`;
example `examples/round17.tui` (`round17.png`).

Round 18 (0.22.0): target-host validation preparation — one script and
checklist per pending validation in `hosts/proof/` (HD 4600 GPU adapter
identification, macOS, Windows, Android NDK, iOS SDK), with documented
blockers and a final assessment line.
Example `examples/round18.tui` (`round18.png`).

Round 19 (0.23.0): `rowspan=0`, the HTML span-to-end
form — a cell covers every remaining row of its
contiguous head/body section (head span stops at the
body), HTML emits `rowspan="0"` as authored, and table
sort pins a rowspan=0 body group last (it spans to the
end by definition). Example `examples/round19.tui`
(`round19.png`).

Round 20 (0.24.0): EXIF orientation honoured at JPEG
decode — APP1 TIFF IFD0 tag 0x0112, values 1..8, both
byte orders; pixels land in the pool already rotated/
flipped and the image size is the displayed size
(swapped for 5..8), so phone photos land upright with
no host logic. Malformed/out-of-range EXIF is ignored,
never an error. Example `examples/round20.tui`
(`round20.png`, art by `make_round20_image.py`).

Round 21 (0.25.0): PNG `eXIf` orientation — the bare
TIFF payload before IDAT, read by the same shared
parser as JPEG EXIF, same displayed-order pool write
and ignored-if-malformed/late/second rules. Example
`examples/round21.tui` (`round21.png`, art by
`make_round21_image.py`: stored 96x64, shown 64x96).

Round 22 (0.26.0): area-average downscale — bilinear
integrates each dst pixel's exact src footprint
(fractional edge weights, premultiplied, crop-clamped;
an upscale axis keeps its bilinear taps), so photo
thumbnails stop aliasing. Nearest and 1:1/upscale are
byte-identical. The wgpu painter binds a CPU-generated
mip chain for bilinear (nearest stays base-level
exact); when no adapter is available, an explicit error is reported and
the CPU painter is used. Example `examples/round22.tui`
(`round22.png`, art by `make_round22_image.py`).

Round 23 (0.27.0): GIF decode in pure Tok — LZW
(dictionary growth to 12-bit, clear codes), global/
local palettes, interlace, graphic-control
transparency and disposal 0–3, NETSCAPE2.0 loop
count. Animation is a pure function of the host
clock: the frame covering `--time MS` (CLI) /
`tu_time()` at compile time is composited onto the
logical-screen canvas, delay 0/1cs clamps to 100ms
(browser rule), infinite loops wrap, finite loops
hold the last frame. `tu_image_frames/duration/loop`
(Tok/C/Rust `image_animation`) report the totals.
Example `examples/round23.tui` (`round23.png`, art by
`make_round23_image.py`: 4 frames x 250ms).

Round 24 (0.28.0): accessibility tree export — the
native counterpart of the HTML ARIA output.
`tu_a11y_json()` (Tok/C/Rust `a11y_json`, CLI
`--a11y OUT.json`) emits `tok-ui-a11y` v1 JSON:
role/name/id/bounds/states/children per visible node
(role=/aria= honoured, checked/selected/expanded/
disabled, slider/progress values, table cell
row/col/spans, heading level 2). Decorative spacers
and unlabelled icons are omitted; hidden-at-width
nodes, closed-tree subtrees and unopened triggered
menus are pruned. Example `examples/round24.tui`
(`round24.png` + `round24-a11y.json`).

Round 25 (0.29.0): APNG animation on the Round 23
clock seam — acTL/fcTL/fdAT in pure Tok over the PNG
decoder (every colour type/depth/interlace per frame,
palette/tRNS included). The frame covering `--time`
composites onto a transparent canvas: SOURCE/OVER
blend, dispose leave/clear-rect/restore-previous,
fcTL-before-IDAT means IDAT is frame 0, otherwise the
default image is a poster and not part of the
animation. Delay is num/den seconds (den 0 = 100,
0 clamps to 100ms); num_plays 0 loops forever, n
plays then holds the last frame, reported through
`tu_image_frames/duration/loop` in GIF loop terms.
Draw-list JSON images now carry frames/duration/loop.
Example `examples/round25.tui` (`round25.png`, art by
`make_round25_image.py`: 4 frames x 250ms).

Round 26 (0.30.0): colour-management seam — the image
pool is sRGB and painters never see another space.
PNG `sRGB` chunk is identity (intent reported),
`gAMA`/`cHRM` convert at decode (integer fixed point:
decode LUT, primaries matrix, sRGB encode LUT;
Display P3 and linear-light PNGs land correct),
`iCCP` and JPEG APP2 ICC profiles are reported with
the gAMA/cHRM fallback conversion when present.
`tu_image_colour/gamma/intent` (Tok/C/Rust
`image_colour`) and draw-list JSON report the source.
Example `examples/round26.tui` (`round26.png`, art by
`make_round26_image.py`: one picture as sRGB, linear
and P3 panels that match after conversion).

Round 27 (0.31.0): ICC profile application — matrix
RGB profiles (PNG `iCCP` inflated in Tok, JPEG APP2
segments reassembled in sequence order) convert to
sRGB at decode: rXYZ/gXYZ/bXYZ columns through
Bradford D50→D65, rTRC/gTRC/bTRC `curv`
(identity/gamma/table) and `para` (types 0–4) tone
curves, integer fixed point, colour kind 4, header
rendering intent reported. LUT-only, CMYK, grey and
malformed profiles keep kind 3 with the Round 26
fallback — never an error. Example
`examples/round27.tui` (`round27.png`, art by
`make_round27_image.py`: sRGB vs P3-ICC vs
linear-ICC panels that match).

Round 28 (0.32.0): animation live advance — compile
once, then `tu_set_time(ms)` re-decodes retained
GIF/APNG source bytes (8 MiB pool) in place in the
image pool when the frame covering the clock
changes, forwards, backwards and across loop wraps;
finite loops hold the last frame. No recompile, no
file re-read, draw ops/layout/image indices never
move. `tu_image_frame(i)` (Tok/C/Rust `image_frame`)
reports the pooled frame. Example
`examples/round28.tui` (`round28.png` at `--time
500`: GIF + APNG frame 2 of 4, spinner same clock).

Round 29 (0.33.0): text shaping / bidi seam — UTF-8
cell measure (combining/ZWJ 0, wide/emoji 2, identity
dot 1), cluster-safe wrap/ellipsis, base direction
from `dir=ltr|rtl|auto` or first strong character,
RTL right-align + visual-order paint, scene/HTML/a11y
`dir`, `tu_text_cells/dir/visual` (Tok/C/Rust).
Example `examples/round29.tui` (`round29.png`).

Round 30 (0.34.0): drag-drop / a11y live events —
64-entry event queue (drag-start/over/drop/cancel/
reorder, focus, announce; monotonic seq) drained via
`tu_event_*` (Tok/C/Rust), `live=polite|assertive`
regions + `tu_announce`, `tu_focus_set`; HTML
dispatches `tokui-drag-*` and speaks drag state into
an aria-live region. Example `examples/round30.tui`
(`round30.png`, `round30-a11y.json`).

Round 31 (0.35.0): WebP lossless (VP8L) decode in
pure Tok — predictor / cross-colour / subtract-green
/ colour-indexing transforms, meta prefix codes,
LZ77 + colour cache, VP8X ICCP (matrix applied) and
EXIF orientation; draw JSON `format` +
`tu_image_format(_name)` (Tok/C/Rust). Lossy VP8
is a line-numbered error, never a placeholder
(animated lossless support was introduced in Round 34). Example `examples/round31.tui`
(`round31.png`, art by the pure-stdlib literal
encoder `make_round31_image.py`).

Round 32 (0.36.0): OS accessibility bridge seam —
`tu_a11y_bridge_json("atspi"|"uia"|"ax"|"generic")`
(tree with stable ids, platform role names, states,
values, supported actions + queued live events
translated to platform event names; CLI
`--a11y-bridge OUT [--a11y-platform NAME]`) and
actions back in: `tu_a11y_action` (press / toggle /
select / expand / collapse / increment / decrement /
focus) + `tu_a11y_set_value` (textbox / slider /
select), queueing activate/state events. The host
owns the actual AT-SPI/UIA/AX calls. Example
`examples/round32.tui` (`round32.png`,
`round32-bridge.json`).

Round 33 (0.37.0): non-ASCII glyphs + shaping seam —
Tok Mono paints Latin-1 + Latin Extended-A (base +
diacritic composed at atlas time), combining marks
composed onto their cluster (e + U+0301 = e-acute),
and common symbols/arrows natively, both scales.
`tu_glyph_supported` / `tu_text_missing` /
`tu_text_shape` (cluster JSON: cells/dir/glyph/
Arabic joining form/ligature flag) Tok/C/Rust report
to a host exactly which glyphs require host font support. Example
`examples/round33.tui` (`round33.png`).

Round 34 (0.38.0): animated WebP with lossless
frames — VP8X canvas + ANIM (background, loop) +
ANMF frame rects, alpha-blend/overwrite, dispose-
to-background, durations on the host clock
(`--time` / `tu_set_time` live advance, retained
source); format 7 `webp-anim`. Lossy VP8 frames
produce the specified error. Example
`examples/round34.tui` (`round34.png`, art by
`make_round34_image.py`, 4x250ms).

Round 35 (0.39.0): Greek + Cyrillic glyphs — Tok
Mono paints Greek (capitals/lowercase/final sigma,
tonos + diaeresis) and Cyrillic (А-я, Ё, Ukrainian
ЄІЇҐ) natively: true Latin lookalikes reuse the
ASCII bitmap, the rest procedural strokes, Cyrillic
lowercase small-limit form; combining marks compose
onto Greek/Cyrillic bases too. Example
`examples/round35.tui` (`round35.png`).

Round 36 (0.40.0): OpenType seam —
`tu_ot_features` / `tu_ot_feature_supported` /
`tu_text_kern` / `tu_text_ot(s, features)` (Tok/C/
Rust) return a JSON shaping plan (liga/dlig/kern/
frac/smcp/case/tnum/onum/zero; liga+kern default,
`-tag` disables) with substitute codepoints,
advance and `kern_after` per cluster for a host
shaper; ligature glyphs U+FB00..FB04 paint
natively. Example `examples/round36.tui`
(`round36.png`).

Armenian + Georgian glyphs (included in version 0.99.99):
Tok Mono paints Armenian (capitals, small, և
ligature, punctuation) and Georgian Mkhedruli +
Mtavruli capitals natively from stroke tables —
both LTR alphabets, no joining/shaping needed;
combining marks compose onto them. Example
`examples/glyphs-arm-geo.tui`. Placeholder coverage remains for CJK, Arabic, Indic, and Georgian archaic /
Asomtavruli / Nuskhuri.

Hebrew glyphs (included in version 0.99.99): Tok Mono
paints the 22 Hebrew letters + 5 final forms
(U+05D0..05EA) natively from stroke tables —
non-joining, strong-RTL, bidi seam reverses runs,
niqqud marks compose. Example
`examples/glyphs-hebrew.tui`. Placeholder coverage remains for CJK, Arabic, and Indic.

Text honesty (unreleased): caret, selection and edit
indices remain UTF-8 byte offsets into `value=`, now
snapped to grapheme-cluster boundaries (caret and
selection start down, selection end up), so a combining
sequence or ZWJ emoji sequence is one caret step, one
backspace (`tu_edit_backspace` / `tu_edit_delete`), and
one painted glyph; `tu_caret_move` /
`tu_caret_move_visual` step whole clusters, click
mapping and caret/selection paint measure painted cells
(mirrored under an RTL base), and HTML `data-caret` /
`data-sel-*` are UTF-16 units for `setSelectionRange`.
Scripts without native glyphs (CJK, Arabic, Indic,
emoji) paint placeholders unless the host registers
glyphs from its own font through the provider seam:
`tu_glyph_provider_set` caches host bitmaps by
codepoint+scale (512 pairs, 64 KiB of alpha, survives
compiles), `tu_missing_glyph_*` lists what the current
scene still lacks, and the C/Rust callback helpers
(`tokui_glyph_provider_fill_missing`,
`Tokui::fill_missing_glyphs`) run the host font
callback for exactly those pairs and refresh. No shaper
is built: lookup is per cluster base codepoint, Arabic
paints in the supplied form, and absent a provider
glyph the placeholder paints. Tok/C/Rust; see SPEC.md
"Text honesty additions" for the contract and limits.

## Known limitations

- The compiler alone has no reactivity; the runtime (below)
  binds ids/events/state through tok-js.
- Images are PNG/APNG/JPEG (baseline + progressive)/GIF/PPM/PAM/
  WebP lossless + animated-lossless (no arithmetic/
  lossless JPEG, no lossy WebP; WebP meta prefix
  groups limit
  128, side limit 1024; ICC
  matrix profiles applied, LUT/CMYK/grey profiles
  reported kind 3 with fallback, cHRM path has no
  chromatic adaptation; GIF/APNG live-advance needs
  the source retained in the 8 MiB pool and pool
  headroom for one scratch frame, else the compiled
  frame holds; image file limit 8 MiB);
  EXIF/eXIf orientation is IFD0-only.
  Limits 64 images / 524,288 pixels
  total. Bare `image` with no source remains a
  placeholder box.
- Text: Latin-1/Ext-A + symbols, Greek, Cyrillic,
  Armenian, Georgian, Hebrew and ligatures paint
  natively; no OpenType GSUB/GPOS table parsing
  (the OpenType seam is a plan: kern is plan-only,
  native paint stays monospace, dlig/case/onum
  substitutes are host-supplied) and no native CJK,
  Arabic or Indic glyphs (placeholder per cluster
  unless the host registers provider glyphs from its
  own font; `tu_text_missing` counts uncovered
  clusters, HTML/browser performs full shaping).
  Grapheme segmentation is a UAX #29 subset (no full
  Indic conjunct state machine); caret indices are
  byte offsets snapped to cluster boundaries. Live
  events queue for the host to drain into the
  Round 32 bridge seam; no AT-SPI/UIA/AX calls
  in-tree (host owns them; the OS host integration
  and lossy VP8 WebP are specified in SPEC as planned work and are not yet implemented).
- HTML line breaks match native at the compiled viewport
  (pre-broken lines); other sizes reflow on a best-effort basis.
- Responsive breakpoints (`stack-under=`, `drawer-under=`,
  `cols-sm=`/`cols-md=`, `hide-under=`/`hide-over=`) resolve
  natively at the compiled width and as media queries in
  HTML; below 600px touch targets grow to 44px and tab bars
  scroll. See SPEC, "Responsive breakpoints".
- Limits: 8,192 components, 32,768 scene ops, 131,072 draw ops,
  512 atlas glyphs, 256 KiB of text, viewport up to 1920×1200.
- Blending is true SWAR (R/B in 32-bit lanes of one i64, G
  same lane math; see SPEC) and requires a bitwise-capable Tok implementation.
  Canvas replay
  edge pixels differ slightly (browser anti-aliasing versus the project SDF implementation).
- Text measurement uses a monospace approximation in the browser (actual
monospace advance ≠ exactly 12px); boxes match, glyphs may differ
  by a few pixels.

Stage 3 / runtime + shell v1: `runtime/` hosts components
(.tui + tok-js logic) against the rust-services hardware
layer -- one component, or the shell: taskbar (clock, app
indicators, system summary), launcher (search/filter, image
thumb), terminal (scrollback, history, streamed
process.run output), files panel, sysinfo. Each component
has its own state; the host owns open/focus/z-order
(taskbar pinned top), compiles each visible component to a
draw list and composites them (offset + per-region clip)
into one frame, in-process through the tokui library
(`tokui_lib.tok --lib` object, own arena beside tok-js;
`--shellout` / `TOKUI_SHELLOUT=1` keeps the subprocess
path as fallback). services.call Promises
with capability denial as a visible rejection, timers
(setTimeout/setInterval, host-ticked), scripted
click/type/key/advance event injection, token via
env/fd/argv host-side only. Window
management is host-owned: pointer seam
(`--event pointer:down|move|up|dblclick:X,Y`) drives title
drag (capture/clamp, pure move recompiles nothing), edge
resize, right-side minimize/maximize/close controls,
taskbar toggle, edge snap with ghost preview; chrome
(shadow, RustyIDE-purple focus ring, dim title) is
composite rect/ring items around each component layer.
Demo:
`python3 runtime/shell/run_demo.py` -> runtime/shell-demo.png.
Terminal is a PTY-backed shell; live mode
(`--live-socket`) speaks the rust-shell-host protocol
(framed RGBA frames out, seat dispatch + ticks in,
inspect/state introspection) and is validated against the reference host
simulated-scanout interface in the test environment. Agent interface
(AGENTIC A1, `--agent-socket`): an agent principal
verified against rust-services drives the same desktop
through the same dispatch interface — structured state
snapshot/diffs (`shell:read`), scoped attributed acts
(`shell:act:<comp>`), badge/cursor/STOP overlay, human
preemption, hash-chained audit with visible denials.
A2 approvals: `request_scope` → host-drawn card
(Once/15m/1h/Session, Deny/Never/Approve, sharp-grant
warnings) → time-boxed grant, badge/expiry live, expiry
re-request; Settings → Agents lists principals/grants/
audit with human revoke. Demo:
`runtime/agent/agent_demo.py --request-terminal`.
Until A3 manifests,
`shell:act:terminal` ≈ `process:run`; the interface displays this
equivalence. Known integration limitations:
evdev seat translation + DRM scanout are rustos-side and
not validated on hardware; no alternate-screen TUI. Build/run
in runtime/README.md (`bash build.sh` if the executable bit is
missing). Remaining work: target-device validation and component
imports/reuse. (wgpu painter subset was introduced in Round 6;
host integration and target-device validation remain pending.)

Library API for hosts: `tokui.h` is the C ABI contract;
SPEC.md "Library" section has the model, buffer ownership,
limits and error model. Tok hosts `use "tokui.tok"` and call
the public `tu_*` API; Rust hosts use `crates/tokui`
(safe wrapper, `Tokui::compile/paint/composite`).
Interaction: `tu_hit_test(x, y)` / `tokui_hit_test` /
`Tokui::hit_test` reports the topmost `id=` node under a
point (kind, box, depth, window title controls included)
on the last compiled component, and `tu_focus_count` /
`tu_focus_id(i)` gives the focus order — hosts no longer
scan scene JSON themselves to dispatch clicks. Live
interaction is wired the same way: feed
`tu_pointer_move/down/up/leave` and hover/pressed paint,
per-field focus (ring in the scene) and tooltip timing
follow automatically; `tu_overlay_open` + `tu_escape()`
close the top dialog/menu/contextmenu/tooltip/select one
at a time; `tu_accel_register("ctrl+s", "save")` +
`tu_key(chord)` dispatch accelerators (normalised chords,
conflicts reported, never silently replaced), with
Escape-to-overlay and Tab focus movement built into the
same route. C and Rust hosts get the same calls as
`tokui_pointer_*`/`tokui_overlay_*`/`tokui_accel_*` and
`Tokui::pointer_*`/`overlay_*`/`accel_*`.

Project: tok-ui. Licence: GPL-3.0-or-later (see below).

## Platform hosts

Native windows for the same .tui app: Linux/Wayland, Windows
(Win32), macOS (Cocoa), Android (NDK NativeActivity) and
iPhone/iPadOS (UIKit) hosts behind a common contract
(`hosts/tokui_host.h`), with a shared demonstration application
(`hosts/host_demo.c`). Host contract v2 adds fullscreen
request/confirmed state, multi-monitor output geometry with
window placement, and native file dialogs (open/save, filters,
multiple selection, cancelled/unsupported results) across the
hosts, plus a matching core/runtime seam in Tok, the C ABI and
the Rust crate. Where a platform cannot provide a feature the
result is a plain unsupported code: Wayland and Android file
dialogs and iOS save are unsupported in this release, with the
reasons stated in [hosts/README.md](hosts/README.md). Android
validation currently uses a simulated-NDK test harness, and iOS
validation is a test-double-header syntax check. Neither
constitutes device validation, and no contract v2 behaviour is
target-validated yet; see [hosts/README.md](hosts/README.md)
and `hosts/proof/CHECKLISTS.md`.

## Licence

GPL-3.0-or-later (see LICENSE). Dependencies keep their own licences.

## Rocky shell components (version 0.99.99; not separately released)

`runtime/shell/rocky-shell-pieces.js` (+ test, 6 checks):
jiggle/heartbeat/fill/jump/spin/squish animation primitives
(deterministic sampling, lowFx + reduced-motion), click-cycle
window loop (minimize 1/2/3, restore one per click), guardian
warnings with low-interruption presentation (badge first, jiggle for urgent items only,
ignore-list, fullscreen queue, never modal/focus-steal), touch
mode morph (content-first layout: dock and window controls autohide,
56px targets, touch input uses pointer semantics), universal-amd64 engine badges
(native/Wine/Darling/DOS/web/Tok/Android/ARM, VM as final fallback).
The host is responsible for painting and enforcement; the model
determines state. Existing R1-R60 shell
(dock, launcher grid, window controls, badges, progress,
autohide, menus, toast, gesture-touch) unchanged.
