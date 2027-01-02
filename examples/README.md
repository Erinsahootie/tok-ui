# tok-ui examples — embedding by audience

Version 0.99.99. Install first (`bash build.sh install`, default
`~/.local`), or work from the source tree. Full contract:
`../SPEC.md`; packaging: `../PACKAGING.md`.

## All-elements test application

- `all-elements.tui` — one application using every one of
  the 47 primitives at least once: window, tabs, scroll,
  layout (row/col/grid/stack/split, min/max sizing,
  absolute positioning, flex wrapping), surfaces
  (panel/card/dock/menu/dialog), controls, collections
  (list, sortable table, tree), overlays (popover,
  tooltip, context menu, toast), accordion/section,
  stepper, rich text, icon states and levels, and
  transition/opacity/shadow/gradient effects. A test
  asserts all 47 primitive kinds are present and the
  file compiles cleanly. Render it with:
  `./tokui examples/all-elements.tui --html /tmp/all-elements.html --ppm /tmp/all-elements.ppm --w 1280 --h 900`
  Preview: `all-elements.png`.
- `all-elements.tok` — the same application as a real
  native Tok program (no browser, no HTML): it uses
  `tokui.tok` in-process for compile/layout/paint/live
  interaction, and `all_elements_host.c` is the thin
  Wayland window shim over `hosts/linux_wayland.c`.
  Tabs, accordion, dock, dialog, toast, dark/light
  theme select, and the three titlebar controls
  (minimize rocket, maximize/restore double-ring,
  close red square disintegrating) all work natively. Build and
  run on Linux/Wayland:
  `sh examples/build-all-elements.sh`, then
  `./all-elements`. Headless wiring proof:
  `./all-elements --selftest`.

## Shell models (rustos UI R1-R56)

- `shell-models-demo.mjs` — deterministic walkthrough of
  the pure-JS shell models (specified controls and animation,
  dock auto-hide, Alt-Tab, notifications, clipboard
  history, workspaces/tiling, controller routing,
  tray/clock/calendar, lock/session/power,
  screenshot region, a11y settings, launcher
  frecency/folders, files ops queue, terminal
  tabs/splits/search, settings search/permissions, media queue/seek,
  calendar/reminders, contacts/messages, store/updates,
  gallery/albums, notes/tasks, weather/world clock,
  generic browser tabs/bookmarks/history, maps/places,
  mail inbox/compose, health/activity, finance/budget,
  camera capture, voice recorder/transcription,
  ebook library/reader, games library/achievements,
  document editor, spreadsheet, presentation,
  drawing/paint layers, code editor,
  database/table browser, PDF viewer/annotations,
  video editor timeline, audio editor waveform,
  3D scene editor, chat/social feed, password vault
  metadata, file manager dual-pane, system monitor/
  process, network/Wi-Fi/VPN, backup/sync, bluetooth/devices, display/
  monitors, printers/scanners, a11y assist
  magnifier/reader queue, input devices/layouts,
  sound/audio mixer, users/accounts metadata,
  updates/firmware):
  `node shell-models-demo.mjs` (contracts:
  `../docs/rustos-shell-models.md`; tests:
  `node ../runtime/shell/shell-models.test.mjs`)
- `host-harness-demo.mjs` / `runtime-host-harness-demo.mjs`
  — test-double host and simulated runtime publishDock
  routing (interface validation in a test environment;
  target-device validation pending)
- `stress-harness-demo.mjs` — seeded 10k-event model
  stress: limits, deterministic checksum, restore
  round-trip, timing report
- `fuzz-harness-demo.mjs` — seeded snapshot/intent
  mutation properties (never-throw, fixed point)
- `shell-quality-demo.mjs` — descriptor a11y audit,
  i18n catalog, alternate-theme editor demo
- `shell-interaction-demo.mjs` — keyboard focus over
  a shell descriptor, drag-drop between surfaces
  feeding global undo, command palette over
  registry+apps+settings
- `shell-input-demo.mjs` — gesture/touch, pen/tablet,
  gamepad navigation, voice control (host speech
  interface) feeding one registry-validated intent stream
- `shell-ui-demo.mjs` — animation timeline, layout
  constraints, data-grid virtualization, form
  wizard, chart/tree/rich-text/date/color/emoji/
  font/icon models, menu/context menu, dialog/
  modal stack, tooltip/popover, tabs/accordion/
  carousel, slider/range/stepper, progress/spinner/
  skeleton, badge/avatar/presence, pagination/
  breadcrumb/stepper-nav, toast/snackbar queue,
  rating/review, tag/chip/token input,
  search/filter/sort bar, kanban board,
  timeline/activity feed, map pins/clustering,
  calendar scheduler drag, gantt/project timeline,
  mind map/graph editor, flowchart/diagram,
  whiteboard collaboration, spreadsheet chart/
  pivot, terminal multiplexer panes, debugger UI
  profiler/flame graph, git UI, package manager
  UI, log viewer, API client, markdown/regex/
  JSON-XML/diff/hex/archive/disk/asset editors,
  calculator, translator, QR/barcode, OCR queue,
  RSS reader, podcast/audiobook, video meeting,
  screen recording/stream, shopping/cart, travel/
  itinerary, home
  automation, biology/cell, geology/earth,
  weather lab feeding
  one registry-validated
  intent stream

## Component authors (.tui + JS)

- `hello.tui` — static component:
  `tokui hello.tui --html hello.html --ppm hello.ppm --w 480 --h 320`
- `round3.tui` — split pane, caret/selection, triggered
  context menu, delayed tooltip, scroll feed:
  `tokui round3.tui --html round3.html --ppm round3.ppm --w 960 --h 640`
- `round4.tui` — table colspan, momentum scroll feed,
  clipboard/IME input:
  `tokui round4.tui --html round4.html --ppm round4.ppm --w 800 --h 520`
- `round5.tui` — PNG decode + bilinear vs nearest scaling,
  cover/contain (generate the art first, `*.png` is
  gitignored):
  `python3 make_round5_image.py && tokui round5.tui --html round5.html --ppm round5.ppm --w 800 --h 520`
- `round6.tui` — table rowspan (+ colspan block) and the
  wgpu painter note:
  `tokui round6.tui --html round6.html --ppm round6.ppm --w 800 --h 520`
  GPU paint validation: `cd ../crates/tokui-wgpu && cargo run
  --offline --example paint_tdl -- ../../demo.tdl out.ppm`
- `round7.tui` — chrome-shaped layer for wgpu
  scale/offset + composite (`paint_at(clear=false)`):
  `tokui round7.tui --html round7.html --ppm round7.ppm --w 800 --h 520`
  GPU scaled-paint validation: `cd ../crates/tokui-wgpu && cargo run
  --offline --example paint_tdl -- ../../demo.tdl out.ppm 2 10 10`
- `round8.tui` — overscroll bounce feed (drag/fling past
  a bound rubber-bands, release springs back):
  `tokui round8.tui --html round8.html --ppm round8.ppm --w 800 --h 520`
- `round9.tui` — wgpu texture cache + dirty-rect repaint
  (retained frame, status strip repaints alone):
  `tokui round9.tui --html round9.html --ppm round9.ppm --w 800 --h 520`
- `round10.tui` — embedded focus/slots/unmount illustration;
  live demo is `../runtime/demo/focus-demo.js`:
  `tokui round10.tui --html round10.html --ppm round10.ppm --w 800 --h 520`
- `round11.tui` — JPEG decode (pure Tok) + bilinear vs
  nearest (generate the art first, `*.jpg` is gitignored):
  `python3 make_round11_image.py && tokui round11.tui --html round11.html --ppm round11.ppm --w 800 --h 520`
- `round12.tui` — draw-list auto-diff dirty tracking
  illustration; the API is `diff_dirty` in `../crates/tokui-wgpu`:
  `tokui round12.tui --html round12.html --ppm round12.ppm --w 800 --h 520`
- `round13.tui` — CPU region repaint illustration; the API is
  `tu_dirty_add`/`tu_paint_dirty` (Tok), `tokui_paint_dirty`
  (C), `Tokui::paint_dirty` (Rust):
  `tokui round13.tui --html round13.html --ppm round13.ppm --w 800 --h 520`
- `round14.tui` — declarative children-block illustration; live
  demo is `../runtime/demo/children-demo.js` + `card.tui`:
  `tokui round14.tui --html round14.html --ppm round14.ppm --w 800 --h 520`
- `round15.tui` — scoped-slot illustration; live demo is
  `../runtime/demo/scoped-demo.js` + `rows.{tui,js}`:
  `tokui round15.tui --html round15.html --ppm round15.ppm --w 800 --h 520`
- `round16.tui` — progressive JPEG decode (pure Tok) +
  bilinear vs nearest (generate the art first):
  `python3 make_round16_image.py && tokui round16.tui --html round16.html --ppm round16.ppm --w 800 --h 520`
- `round17.tui` — browser-chrome prototype interface
  illustration (tabs, address bar, bookmark dock, loading;
  prototype and demonstration only, not a Pluto
  implementation; the dock is a prototype model in this
  context); live demo is
  `../runtime/demo/chrome-demo.js`, contract
  `../docs/chrome-seam.md`:
  `tokui round17.tui --html round17.html --ppm round17.ppm --w 800 --h 520`
- `round18.tui` — target-host validation preparation
  illustration; scripts
  + checklists in `../hosts/proof/`:
  `tokui round18.tui --html round18.html --ppm round18.ppm --w 800 --h 520`
- `round19.tui` — rowspan=0 span-to-section-end table
  (head span stops at the body, body span to the end):
  `tokui round19.tui --html round19.html --ppm round19.ppm --w 800 --h 520`
- `round20.tui` — EXIF orientation (stored 96x64, EXIF 6,
  displayed 64x96; generate the art first):
  `python3 make_round20_image.py && tokui round20.tui --html round20.html --ppm round20.ppm --w 800 --h 520`
- `round21.tui` — PNG eXIf orientation (stored 96x64,
  eXIf 6, displayed 64x96; generate the art first):
  `python3 make_round21_image.py && tokui round21.tui --html round21.html --ppm round21.ppm --w 800 --h 520`
- `round22.tui` — area-average downscale vs nearest
  (192x192 fine detail at 96x96; generate art first):
  `python3 make_round22_image.py && tokui round22.tui --html round22.html --ppm round22.ppm --w 800 --h 520`
- `round23.tui` — GIF decode + animation clock
  (4 frames x 250ms, loop forever; generate art first,
  `--time 500` shows the third frame):
  `python3 make_round23_image.py && tokui round23.tui --html round23.html --ppm round23.ppm --w 800 --h 520 --time 500`
- `round24.tui` — accessibility tree export
  (role/name/bounds/states JSON beside the paint):
  `tokui round24.tui --html round24.html --a11y round24-a11y.json --ppm round24.ppm --w 800 --h 520`
- `round25.tui` — APNG animation using the clock interface
  (4 frames x 250ms, loop forever; generate art first,
  `--time 500` shows the third frame):
  `python3 make_round25_image.py && tokui round25.tui --html round25.html --ppm round25.ppm --w 800 --h 520 --time 500`
- `round27.tui` — ICC profiles applied (sRGB vs
  P3-ICC vs linear-ICC panels match; generate art
  first: `python3 make_round27_image.py`).
- `round28.tui` — animation live advance (GIF +
  APNG frame 2 of 4 at `--time 500`; a host walks
  frames with `tu_set_time`, no recompile).
- `round29.tui` — text shaping / bidirectional-text interface (RTL/Hebrew/Arabic, CJK wide, combining; `round29.png`).
- `round30.tui` — drag-drop / a11y live events (live regions, drag cards + bin; `round30.png`, `round30-a11y.json`).
- `round31.tui` — WebP lossless VP8L decode (sample artwork; `round31.png`, regenerate art: `python3 make_round31_image.py`).
- `round32.tui` — OS accessibility bridge interface (AT-SPI/UIA/AX roles + actions; `round32.png`, `round32-bridge.json` via `--a11y-bridge`).
- `round33.tui` — non-ASCII glyphs and shaping interface (Latin-1/Ext-A, combining marks, symbols/arrows; `round33.png`).
- `round34.tui` — animated WebP, lossless frames (4 x 250ms, `--time 500` third frame; `round34.png`, regenerate art: `python3 make_round34_image.py`).
- `round35.tui` — Greek + Cyrillic glyphs (tonos/diaeresis/breve compose; `round35.png`).
- `round36.tui` — OpenType interface (liga/frac/smcp/kern plan, ligature glyphs paint; `round36.png`).
- `round26.tui` — colour-management interface (same bars
  as sRGB / linear gAMA / Display P3 cHRM; panels
  match after decode conversion; generate art first):
  `python3 make_round26_image.py && tokui round26.tui --html round26.html --ppm round26.ppm --w 800 --h 520`
- `form.tui` — checkbox/radio/select/textarea + disabled:
  `tokui form.tui --html form.html --ppm form.ppm --w 640 --h 700`
- `counter.tui` + `counter.js` — state, template, actions.
  Logic sees `services` / `ui` / `shell`; the capability
  token never enters JS, denial is a visible rejection.
  Run under the runtime against rust-services (see
  `../runtime/README.md`); installed shell components live in
  `share/tok-ui/shell/`, the files demo in
  `share/tok-ui/components/`.

## Tok hosts

```tok
use "tokui.tok"   // installed: share/tok-ui/tokui.tok
fn main() -> i64 !io {
  tu_init()
  st := tu_compile(src, "hello.tui", 480, 320)
  if st != 0 { eprint(tu_error()); ret 1 }
  tu_paint()
  writefile("hello.ppm", tu_ppm())
  ret 0
}
```

Public API is every `tu_*` function; output slices live in one
shared 8 MiB buffer, valid until the next output call.
One current component, single-threaded, errors are returned as values.

## C hosts

`hello.c` in this directory. Against an install:

```sh
PKG_CONFIG_PATH=~/.local/lib/pkgconfig \
  cc hello.c -o hello $(pkg-config --cflags --libs tokui)
./hello   # writes hello.ppm
```

`tokui.h` documents ownership, limits, threading (single),
and the composite/component-store APIs. The library object
owns its globals + a private 64 MiB arena, so it links into
hosts whose own arena is full. One library object per binary.

## Rust hosts

`crates/tokui` is a safe wrapper (no unsafe in the public
API): `Tokui::compile`, paint to PPM/RGBA rows, composite.
It builds the Tok object with tokc at build time — set
`TOK_LANG=/path/to/tok-lang` (or keep tok-lang as a sibling
checkout). See `crates/tokui/examples/hello.rs`.

## Agents

The agent-interface client is `runtime/agent/agent_demo.py`
(installed: `share/tok-ui/agent/`): identity and scoped
grants, state snapshot/diff, attributed dispatch through the
same interface as pointer input, visible denial, and host
STOP. Design reference: `AGENTIC.md` in the rustos-agentic
documentation set (not included in the tarball).
