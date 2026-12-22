# Changelog

tok-ui uses semantic versioning, bumped by stage (Tok family
convention): patch for fixes, minor for a feature stage,
major for breaking changes. `VERSION` is the single source
of truth; CLI `--version`, `tu_version()` /
`tokui_version()`, the Rust crate and pkg-config are checked
against it in tests. The Tok family is at 0.3.0
(2026-12-21; patch = small bugfixes, minor = bigger
features); tok-ui moved ahead to 0.4.0 for Round 1,
0.5.0 for Round 2, 0.6.0 for Round 3 and 0.7.0 for
drag-and-drop (bigger-feature rounds, like tok-tools
on 0.4.0).

## 0.7.0 — general drag-and-drop (2026-12-21)

- **Drag-and-drop** (Erin: "we should implement that"):
  `draggable` / `dropzone` flags on any node (both need
  `id=`, a node may be both for reorderable items),
  `drag-type=` / `drag-data=` payload, `accept=` type
  filter, `dragging` / `drop-over` static states.
  Native: Turquoise grip dots, dropzone outline,
  drop-over highlight, Violet dragging outline, live
  ghost panel at the pointer. Host session
  `tu_drag_begin/begin_at/move/drop/cancel`,
  source/target/type/data getters, `insert_index`,
  `apply_reorder` (sibling midpoint insert / container
  append + relayout), `tu_drop_*` last-drop record —
  mirrored in C ABI and Rust crate (`DragInfo`).
  HTML: HTML5 drag + keyboard pick-up/drop, DOM
  reorder, bubbling `tokui-drop` CustomEvent,
  aria-grabbed/dropeffect. Draggable/dropzone join
  focus order. Example `examples/drag.tui` (+ png/html).
  Tests: core 461 -> 476, Tok lib 104 -> 111, C lib
  45 -> 46. Honest partials: one payload type per
  node, no OS file drag-in, no drag auto-scroll,
  ghost is a labelled panel not a subtree snapshot.

## 0.6.0 — Round 3: split/caret/context-menu/tooltip-delay/scroll-input/tree/table host APIs + 12px window (2026-12-21)

- **Round 3: split pane, caret/selection, triggered
  context menu, tooltip delay, scroll input, tree/table
  host APIs** (42 primitives): `split ratio=32 dir=row|col
  { a b }` (8px handle, Turquoise grips, Violet hover;
  HTML separator handle with pointer-drag + arrow keys),
  `caret=`/`sel-start=`/`sel-end=` on input/textarea
  (Indigo selection, blinking Turquoise caret on the
  `tu_set_time` clock; HTML `setSelectionRange`),
  `contextmenu for=<id>` (hidden overlay, no layout space,
  right-click trigger in HTML, `tu_contextmenu_show/hide`),
  `tooltip delay=ms` (bubble waits for hover/focus + delay,
  layout space reserved; `tu_hover_begin/end`), wheel/
  touch/page scroll + scrollbar-thumb geometry
  (`tu_scroll_wheel/drag/page/by/thumb_y/thumb_h/
  to_thumb`), `tu_tree_toggle/set`, `tu_split_ratio/set/
  dir/handle`, stable numeric-aware `tu_table_sort`, and
  `tu_caret_set/caret/sel_start/sel_end/caret_at`. All
  mirrored in the C ABI (`tokui_*`) and Rust crate.
  Example `examples/round3.tui`. Core tests 413 -> 461,
  Tok lib 89 -> 104, C lib 36 -> 45. Honest partials:
  caret indices are byte offsets into `value=` (monospace
  measure), no IME/clipboard, no momentum scrolling, no
  colspan/rowspan, HTML split drag does not write back to
  a host, CPU raster still the reference painter.
- **Main window 12px + outline clipping fix** (Erin,
  2026-12-21): window/dialog radius 12px, floating or
  maximized (HTML `max` class) alike; a maximized
  window paints inset 2px and the grey outline is
  re-stroked after the titlebar and children paint
  (HTML 2px margin + inset box-shadow) so neither the
  viewport edge nor square content clips the curve. Dock keeps
  16px (`R_DOCK`).

## 0.5.0 — Round 2: data/a11y/animation/scroll widgets + rounded corners (2026-12-21)

- **Slightly rounded corners by default** (Erin, 2026-12-21):
  radius scale 6/8/12/16px (small/controls/panels/windows)
  native + HTML; table rows/selected cells inset rounded.

- **Data widgets** (41 primitives): `table`/`cell` (row head,
  semantic HTML, zebra), `tree`/`tnode` (open/sel, closed
  hides), `tooltip`, `contextmenu`/`sep`. Example
  `examples/data.tui`.
- **Accessibility + keyboard**: HTML roles/aria, `aria=`/
  `role=` props, roving tabindex, native `focused` ring,
  `tu_focus_next/prev/index_of_id` (Tok/C/Rust),
  `hide-under=`/`hide-over=`, `fg=`/`bg=#RRGGBB`.
  Example `examples/a11y.tui`.
- **Animation + states**: `tu_set_time(ms)`/`--time` clock,
  time-driven spinner + `phase=`, indeterminate bare
  `progress`, `hover`/`pressed` native+HTML, transitions,
  reduced-motion. Example `examples/states.tui`.
- **Scroll + virtual list**: `scroll y=` native scrollbar,
  clip-correct hit/focus, `vlist`/`list virtual` spacer
  HTML, `tu_scroll_*` (Tok/C/Rust). Example
  `examples/scroll.tui`. Combined: `examples/round2.tui`.
- Core tests 280 -> 411; runtime 174, imports 15, host
  contract 96 unchanged/green.

## 0.4.0 — form widgets, hit-test/focus, iOS + Android hosts, imports (2026-12-21)

- **Form widgets** (34 primitives): `checkbox`, `radio`,
  `select` (item children, `value=`/placeholder selection),
  `textarea` (`rows=`, wrapped value/placeholder), plus
  `disabled` on any control and `name=`/`value=`/
  `placeholder=` props (`checked` aliases `on`). HTML is real
  form elements — label-wrapped native inputs driven by
  `:checked`, `<select>`/`<option>`, switch-role toggle,
  slider/progress ARIA — native paint follows the identity
  state rule (greyed outline, Vibrant Indigo checked, dim
  disabled, turquoise select chevron). Select/radio-group
  mistakes are line-numbered compile errors. Also fixed: a
  leaf with `w=` but no `h=` collapsed to height −1
  (button/input/select/textarea); intrinsic height now stands.
  Example: `examples/form.tui`.

- **Hit-testing + focus order** (library API): native
  `tu_hit_test(x, y)` on the last compiled component —
  last `id=` candidate in paint order wins (deepest/
  topmost, later `stack` child covers earlier), half-open
  box, effective clip (viewport + scroll/overflow-clipping
  ancestors, the paint rule), unnamed nodes never block,
  window/dialog title controls synthetic at the runtime
  host's geometry (`tu_hit_control` 1/2/3 = minimize/
  maximize/close, id may be empty). Result via
  `tu_hit_id/kind/node/control/x/y/w/h/depth`; miss is a
  value, not an error; after `tu_parse_tdl`/composite
  (no node tree) every point misses. Focus order from the
  same walk: `tu_focus_count`, `tu_focus_id/kind/node(i)`
  for button/input/toggle/slider/tab/item/checkbox/radio/select/textarea with `id=`.
  Mirrored in the C ABI (`tokui_hit_*`, `tokui_focus_*` in
  tokui.h) and the Rust crate (`Tokui::hit_test ->
  Option<Hit>`, `Tokui::focusables`). Hosts (runtime, gist
  wrapper, Pluto chrome later) no longer scan scene JSON
  to dispatch clicks. Semantics in SPEC.md "Library".

- **iPhone/iPadOS host stage 1** (`hosts/ios_uikit.m`):
  UIKit host — UIWindow/UIView CGImage blit, touch/Pencil
  with stable ids, iPad indirect pointer, hardware keys
  (UIPress HID usages) + software-keyboard committed text
  (UIKeyInput), rotation/split-view/scale RESIZE, safe-area
  and keyboard-height insets, UIPasteboard clipboard,
  `ios/Info.plist` template. Host provides `main()`, app
  provides `tokui_ios_entry()`; `tokui_host_run` returns
  (UIKit owns the loop) and quit only delivers the QUIT
  event. Cursor/scroll/UIScene are stage 2. Proof:
  stub-UIKit-header syntax harness
  (`hosts/tests/run_ios_fake.sh`) + contract-test key
  checks; Xcode compile, signing and device run still owed.
  Demo `.app` waits on a Tok arm64-ios target.

- **Component imports / embed** (runtime): a component can
  embed another component file by path —
  `ui.embed("counter.tui", {key:"a", label:"Apples"})` in
  logic, or a declarative `embed "counter.tui" key=a
  label="Apples"` node in template source. Multiple
  instances with independent state (sibling `.js` evaluated
  fresh per instance), props via `ui.props` / `setProps` /
  `{{prop}}` substitution for logic-free `.tui`, ids
  namespaced per instance (`main--a--inc`) with click
  routing to the owning instance, visible error panels for
  import cycles and missing files. Demo in
  `runtime/demo/embed-demo.*`; tests in
  `runtime/tests/test_imports.py` + `run_tests.py`. Also
  fixes the runtime build against current tok-js/tokc
  (missing `tok_wasm_*`/`tok_jit_supported` host symbols,
  duplicate `tok_init` between host and `--lib` objects).

- **Android host stage 1** (`hosts/android_ndk.c`): pure-C
  NativeActivity host — RGBA_8888 surface blit (565 converts),
  resize + density scale, multi-touch, mouse/wheel, hardware
  keys (BACK = Escape) with synthesised text, clipboard via
  JNI ClipboardManager, manifest + CMake in `hosts/android/`.
  Soft-keyboard committed text and cursor are stage 2 (IME
  InputConnection shim / PointerIcon). Proof: fake-NDK
  sandbox harness, 84 checks (`hosts/tests/run_android_fake.sh`);
  real-NDK compile and device run still owed. Demo `.so`
  waits on a Tok aarch64-linux target.

- **Window control colours** (Erin, 2026-12-19): minimize
  vibrant blue line, maximize/unmaximize violet square
  outline, close red ring O — native + HTML alike.

- **Close control is a red ring** (Erin, 2026-12-18):
  window/dialog close is just a hollow red O — no X,
  no fill — native ring op and HTML border alike.

- **Vibrant identity colours** (Erin, 2026-12-18): tok-ui
  identity redone to Erin's vibrant set (Bright & Cool) —
  Violet #8F00FF, Indigo #4B0082, Turquoise #40E0D0,
  Vibrant Blue #0339F8, Vibrant Indigo #3C40C6 over cool
  greys, primitives -> semantics -> components, dark +
  light. Active = Vibrant Indigo fill, hover = Violet,
  focus/tab = muted turquoise, titlebar = Indigo depth;
  white text on dark, dark text on light (danger/ok/warn
  text now dark, AA). Pluto palette kept as documented
  legacy; PLUTO-PALETTE.md is the migration note for Pluto
  (Pluto tree untouched until Erin says).

- **Tok Mono everywhere** (Erin, 2026-12-16): the native
  rasterizer/shell now paint Tok Mono, our own font from
  RustyIDE (`docs/TOK-FONT.md`, c2360ec), replacing the 5×7
  bitmap font. Stroke source ported into `gen_font.py`, which
  generates `font.tok` (10×20px at scale 2, 15×30px heading);
  advance (12/18px), line steps, wrap and ellipsis measure are
  unchanged. All 95 printable glyphs pairwise-distinct at both
  scales (tested), dotted `0` / broken `|` / hooked `l` /
  barred `I` survive. Non-ASCII bytes paint a visible
  placeholder; `●` paints the identity dot. HTML/CSS font
  stack names `"Tok Mono"` first; no webfont embedded (not a
  TTF/OTF yet — that path lives RustyIDE-side).

## 0.3.0 — library packaging (2026-12-16)

- Packaged as a reusable library: `bash build.sh install
  [PREFIX]` (bin/tokui, lib/libtokui.a+.so, include/tokui.h,
  share/tok-ui/{components,shell,examples,docs},
  lib/pkgconfig/tokui.pc), uninstall, source dist tarball
  + sha256. Examples per audience (Tok/C/Rust/JS/agent);
  safe Rust crate at `crates/tokui`.
- Version everywhere: VERSION, `tokui --version`,
  `tu_version()`/`tokui_version()` (packed + string).
- tok-ui visual identity tokens (RustyIDE
  docs/TOK-UI-IDENTITY.md): greyed outline non-active,
  softer blue/purple active, vibrant hover (#3E88FF /
  #B44DFF), deep #161616, dark text on purple.

### Stages in this release

- Layout/style: 30 primitives, grid/flex, Pluto palette
  tokens, 4px spacing, HTML+CSS + native JSON scene.
- Draw list v1/v2 + CPU rasterizer (SDF corners, glyph
  atlas, SWAR blend, image_blit), binary `.tdl`.
- Text wrap/shrink with visible ellipsis; real images
  (PPM/PAM decoded in Tok, fit contain/cover/fill).
- Component runtime: .tui + tok-js logic, services.call
  capability Promises, token host-side, denial visible.
- Shell v1: taskbar/launcher/terminal/files/sysinfo,
  multi-component, timers, host focus/z-order.
- Window management: drag/resize/minimize/maximize/close,
  snap + ghost, right-side Windows controls (green line,
  yellow square outline, red circle+X), Pluto + purple.
- tokui as a library: `tu_*` Tok API, C ABI `--lib`
  object with own arena, in-memory composite + component
  store, `--shellout` fallback, byte-identical parity.
- Live mode + PTY terminal: rust-shell-host protocol v1
  framed RGBA, real `/bin/sh` PTY, multi-root grants.
- AGENTIC A1 "see it / stop it": agent door, structured
  state snapshot/diffs, scoped attributed dispatch,
  badge/cursor/STOP overlay, audit with visible denials.
- AGENTIC A2 "trust it": approval cards
  (Once/15m/1h/Session, Deny/Never), time-boxed grants,
  expiry + re-request, Settings → Agents with revoke.

## 0.2.0 — Tok family baseline

Stages 1+2 (layout, draw list, rasterizer) first pushed to
Erinsahootie/tok-ui; runtime/shell followed. Pre-0.3.0
history is in git, not reconstructed here.
