# Changelog

tok-ui uses semantic versioning: patch releases for fixes,
minor releases for feature stages, and major releases for
breaking changes. `VERSION` is the single source
of truth; CLI `--version`, `tu_version()` /
`tokui_version()`, the Rust crate and pkg-config are checked
against it in tests. The Tok family is at 0.3.0
(2026-12-21; patch releases for small fixes and minor
releases for larger features); tok-ui advanced to 0.4.0 for Round 1,
0.5.0 for Round 2, 0.6.0 for Round 3, 0.7.0 for
drag-and-drop, 0.8.0 for Round 4, 0.9.0 for Round 5,
0.10.0 for Round 6, 0.11.0 for Round 7, 0.12.0 for
Round 8, 0.13.0 for Round 9, 0.14.0 for Round 10,
0.15.0 for Round 11, 0.16.0 for Round 12 and
0.17.0 for Round 13, 0.18.0 for Round 14,
0.19.0 for Round 15, 0.20.0 for Round 16,
0.21.0 for Round 17, 0.22.0 for Round 18,
0.23.0 for Round 19, 0.24.0 for Round 20,
0.25.0 for Round 21, 0.26.0 for Round 22,
0.27.0 for Round 23, 0.28.0 for Round 24 and
0.29.0 for Round 25, 0.30.0 for Round 26,
0.31.0 for Round 27, 0.32.0 for Round 28,
0.33.0 for Round 29, 0.34.0 for Round 30,
0.35.0 for Round 31, 0.36.0 for Round 32,
0.37.0 for Round 33, 0.38.0 for Round 34,
0.39.0 for Round 35, 0.40.0 for Round 36,
0.41.0-0.88.0 for rustos UI R1-R48 (larger feature releases,
0.89.0-0.92.0 for rustos UI R49-R52,
0.93.0-0.96.0 for rustos UI R53-R56,
0.97.0-0.99.0 for rustos UI R57-R60 (R60 shares
0.99.0: the 1.0 audit conclusion was not ready, and
the packed version encoding cannot represent
0.100.0), as with tok-tools on 0.4.0). Releases
0.99.1-0.99.99 are patch releases addressing the
remaining 1.0 readiness items.

## Unreleased — file-manager Dolphin-style layout (2027-01-02)

- Dolphin layout, exact: centred title, one location
  row (back, forward, view mode, breadcrumb location
  bar, Split, search, hamburger), flat
  Places/Remote/Recent/Devices sidebar, icon grid as
  the default view, slim status bar, neutral dark
  palette sampled from the reference screenshot (flat
  near-black view, blue selection). There is no
  File/Edit/View menu bar and no toolbar above the
  folder view: the hamburger menu is the only menu and
  carries every action in Dolphin order with submenus
  (Create New, Select All, Edit, Undo Trash, Filter,
  New Tab, Open Terminal, Show Hidden Files, Sort By,
  View Mode, Zoom, Show Panels, Open, Go, Configure,
  Help, Quit; LibreOffice Writer/Calc/Impress/Draw
  items only when the matching desktop entry is
  installed). Right-click carries Copy, Paste, Find,
  Open Terminal Here (starts in the current folder)
  and Run in Terminal. Properties has General,
  Sharing & Security (Run as program executable
  toggle) and Customize tabs. The details pane shows
  preview and metadata for the selection.
- Sidebar rows line up: Places/Remote/Recent/Devices
  entries are left-aligned (`align=start nowrap` on
  button/tab pins icon+text to the left edge in native
  paint and HTML), so every icon sits in one column
  regardless of label length and labels never wrap.
- Layout fix: triggered contextmenus and the titlebar
  row no longer add column gaps, so a window with many
  menus no longer loses that height at the bottom.
  New `tu_rect_center(id)` host API returns the centre
  of a visible element (or -2 when present but hidden)
  so hosts can locate controls without pixel scans.

## Unreleased — file-manager window drag (2027-01-02)

- Dragging the file-manager window by its titlebar
  works again: the tab-bar row spans the whole band
  between app icon and window controls, so a press on
  the empty band hit-tested as the row and never
  returned the host move code. A press hitting only
  the row is now empty band (return 2); tab buttons
  inside it still keep their clicks. Selftest checks
  both.

## Unreleased — file-manager selftest fixture (2027-01-02)

- `./file-manager --selftest` with no path argument now
  builds its own isolated fixture in a temp folder
  (trash, bookmarks, thumbnails and the opener
  redirected with it) instead of running the fixture
  stages against the real home folder, where missing
  fixture entries failed in cascade, file operations
  mutated real files, and an empty details-pane path
  trapped in `fm_basename`. Passing a fixture folder
  still runs against that folder.

## Unreleased — glyph coverage anti-aliasing (2027-01-02)

- Text no longer paints from 1-bit centre-sampled bitmaps.
  Both house fonts ship one packed 4-bit signed-distance
  field per glyph (exact stroke distance for Tok Mono,
  distance transform of the supersampled outline for
  Sightline) with stem darkening; every size samples it
  bilinearly into the glyph atlas, so per-frame blitting
  is unchanged and total font tables are smaller than the
  old bitmaps. Composed and script glyphs get matching
  edge coverage. Non-fixed sizes (`size=1/4`) render
  whole, sharp glyphs; previously they cropped the
  scale-2 bitmap. Explicit-size line height now fits
  the glyph cell, descenders included.

## Unreleased — style and comment audit (2027-01-02)

- Shared code/design style guide (`docs/STYLE.md`):
  corporate documentation, no personal names, every
  function commented, UI-link comments naming the
  `.tui` element a function drives. Core sources and
  example applications are at 100 percent function
  comment coverage; `tools/style_audit.py` checks it.

## Unreleased — truncated-label tooltips (2027-01-02)

- Tab and button labels that ellipsise show the full
  text in a hover/focus tooltip bubble natively and via
  `title`/`data-full` in HTML (re-checked on hover after
  a browser resize). Fitting labels get no tooltip.

## Unreleased — responsive breakpoints (2027-01-02)

- `stack-under=N` on row/split, `drawer-under=N` on
  panel/card/col (overlay drawer with scrim, Escape and
  outside-click close, `button drawer-for=<id>` toggle,
  `tu_drawer_open/toggle` + C ABI), `cols-sm=`/`cols-md=`
  on grid, `stack-sm`/`drawer-sm` shorthands for 600px.
  Native layout resolves at compiled width; HTML emits
  deduplicated media rules. Below 600px interactive
  controls are at least 44px high and tab bars scroll.
- File manager sidebar is a drawer below 600px with a
  hamburger toggle; split panes stack. All-elements grid
  and split reflow at phone/tablet widths.

## Unreleased — depth: inset wells, raised overlays (2027-01-01)

- Neutral contrast pass completed with a depth model:
  view panes are inset wells with a darker-than-background
  gradient (darkest at the top, inner-shadow edge, bottom
  lip); `panel` is the lighter chrome/sidebar surface and
  the new `panel inset` / `card inset` flag marks a well
  (file-manager view pane and breadcrumb track). Lists,
  trees, scroll views, tables and fields are wells;
  cards, menus, context menus, popovers, dialogs, toasts,
  the dock and resting buttons are raised over soft
  shadows. Same gradient direction in dark and light,
  native and HTML; six new overridable depth tokens.
- File-manager toolbar is icon-only: every action is a
  40px icon button with a tooltip and an accessible name,
  no visible text labels. View > Toolbar labels turns
  the text back on (default off).
- Every main window shows its app icon in the top-left
  corner (`icon=` on `window`, generic fallback). A
  `row titlebar` places its children in the titlebar
  band after the app icon; the file manager's folder
  tabs live there, window controls stay right, and the
  empty band remains the drag region (the application
  returns 2 for an empty-band press and the host starts
  the compositor move, so tabs keep their clicks).
  Right-clicking the app icon (hit control 4) opens
  Focus / Move / Bring forward / Push back, wired to
  `tokui_host_window_op`; Move is a real interactive
  request, focus/stacking report unsupported where the
  compositor owns them.

## Unreleased — file manager layout, split and details panes (2027-01-01)

- `examples/file-manager.tok` / `examples/file-manager.tui`:
  the file manager is redesigned around folder tabs at
  the top, a breadcrumb bar with filter and search, a
  sectioned sidebar (Home, Pinned, Drives with folder
  tree, bookmarks, Cloud Drives, Network, Tags,
  Settings pinned at the bottom), and one toolbar (New
  menu, cut/copy/paste/rename/share/open-with/trash/
  delete/undo, Extract, sort menu, view switch, Split
  and Info toggles). The default is a single pane with
  a details list (Name / Tag / Date modified, the Tag
  cell carrying type and size) over its status bar.
  The Split menu adds a second independent pane
  (thumbnails, list or details) behind a draggable
  divider, each pane with its own folder, history,
  tabs, view, sort, filter, search, selection and
  status bar, with copy/move between panes by
  clipboard and drag and drop. The Info toggle adds a
  details pane with a thumbnail preview and metadata
  for the selection. Share copies selected paths to
  the system clipboard; Extract, Cloud Drives, Network
  and Tags report honestly that they are not supported
  yet. Settings (theme, hidden files, reverse sort,
  thumbnails) moves into a dialog from the sidebar.
  Preview renders accept `--size`, `--view`, `--split`,
  `--info` and `--select`; `examples/file-manager.png`
  shows the single-pane layout and
  `examples/file-manager-split.png` the split layout
  with thumbnails and the details pane.

## Unreleased — file manager stage 2 (2027-01-01)

- `examples/file-manager.tok`: the file manager grows
  from read-only browsing to real filesystem operations
  through the host shim: breadcrumbs and path entry
  (Ctrl+L), folder tabs with per-tab history, sidebar
  places (including Trash) and persistent bookmarks,
  multi-selection, recursive name search, sorting by
  name/size/date/type with reverse, cut/copy/paste
  with a name-conflict dialog, rename, new folder/file,
  move-to-trash (freedesktop layout) with undo,
  permanent delete with confirmation, properties
  (permissions, owner, inode, folder contents),
  open with `xdg-open` or a chosen installed/custom
  application, drag and drop inside the window, a
  status bar with selection size and free space, and
  the standard keyboard shortcuts. Picture files show
  real thumbnails in the icon view and properties
  sheet, decoded by runtime-detected system tools
  (ffmpeg, ImageMagick, gdk-pixbuf-thumbnailer, djxl,
  dwebp, rsvg-convert, heif-convert, avifdec,
  dcraw/exiftool for RAW embedded previews) covering
  JPEG, PNG, GIF, BMP, TIFF, WebP (lossy, lossless,
  animated first frame), SVG, AVIF, HEIC/HEIF, ICO,
  PPM/PNM, TGA, QOI and JPEG XL (`.jxl`/`.jpegplus`),
  cached in the XDG thumbnail cache with an honest
  icon fallback. Destructive actions
  ask first; the root and home directory are refused
  as targets. `examples/file-manager.tui` mirrors the
  layout; `docs/file-manager.md` documents features,
  limits and known gaps. The build now uses
  `--arena-mib 128`. Headless proof:
  `./file-manager --selftest <fixture>` (real file
  operations inside the fixture, isolated trash and
  config via `FM_TRASH_DIR` / `FM_CONFIG_DIR`).

## Unreleased — clubhouse client stage 4 (2027-01-01)

- `examples/clubhouse.tok`: a native clubhouse client
  over the Wayland host (no browser/HTML), following
  the file-manager, settings and terminal host pattern.
  It talks to the clubhouse HTTP JSON API (`GET
  /whoami`, `GET /rooms`, `GET/POST
  /rooms/:id/messages`, `GET /tasks`, `GET /locks`)
  and generates the `examples/clubhouse.tui` layout
  from the responses: rooms list, messages view, send
  message (posting, then re-fetching the room), task
  board grouped open / claimed / done, and gate / lane
  lock status. Configuration is `TOK_CLUBHOUSE_URL`
  and `TOK_CLUBHOUSE_TOKEN` from the environment, or
  `url=` / `token=` lines in
  `~/.config/tok-ui/clubhouse.conf` (environment wins
  per value; a file-held token requires mode 0600).
  The token stays inside the host shim and is never
  compiled in, displayed, or logged; redirects are not
  followed. `https://` servers need a libcurl build.
  With no token or server configured, with an
  unsupported configuration, with `--offline`, or when
  a live fetch fails, the application shows a clearly
  labelled offline demo fixture with sending disabled;
  demo data is never mixed with live data or presented
  as live. Headless proofs: `--selftest` (offline
  demo, forced offline), `--selftest-live` (live event
  path; posts one message to the first room, for
  fixture servers), `--show`, `--send`, and `--ppm`.
  Build: `examples/build-clubhouse.sh`.

## Unreleased — terminal stage 4 (2027-01-01)

- `examples/terminal.tok` / `terminal_host.c` /
  `terminal.tui`: tabbed terminal (up to eight
  independent shell sessions, each with its own
  scrollback, history, directory, title and exit
  status), scrollback search with highlighting and
  prev/next navigation, line selection by mouse drag or
  keyboard with copy/paste (paste inserted, never run;
  multi-line paste cut to its first line), font family
  (Tok Mono / Sightline) and size, six colour schemes,
  visual and audible bell toggles, resize reflow with
  pseudo-terminal size reporting, shell integration
  (OSC 0/2 title, OSC 7 directory, BEL, per-command
  exit status), persisted preferences
  (`$XDG_CONFIG_HOME/tok-ui/terminal.conf`, atomic,
  mode 0600), Ctrl+Shift+T/W/C/V/F/A and
  Ctrl+PageUp/PageDown shortcuts, right-click menu, and
  http/https/mailto link detection with Ctrl+click
  opening. Transparency is explicitly not offered (the
  host buffer is opaque) and the preferences panel says
  so. The assistant and its confirm-before-run gate are
  unchanged. New `size=` text prop in `tokui.tok`
  (glyph scale 1..4; measure, wrap, line step, paint
  and HTML font-size follow it; defaults unchanged).
  Build now uses `--arena-mib 96`. Documentation and
  the feature comparison with xfce4-terminal, including
  honest gaps (no VT cell grid, no SGR rendering, no
  full-screen programs), are in `docs/terminal.md`.
  Self-test: 145 checks through the real event path.

## Unreleased — terminal stage 3 (2027-01-01)

- `examples/terminal.tok`: a native terminal application
  over the Wayland host (no browser/HTML), following the
  file-manager and settings host pattern. It runs a real
  shell session (`$SHELL`, otherwise `/bin/sh`) on a
  pseudo-terminal via `forkpty` when available, with a
  labelled plain-pipe fallback, and generates the
  `examples/terminal.tui` layout from the session:
  scrollback, command input with history recall,
  shell-reported working directory, last exit status,
  clear, copy scrollback, restart, and dark/light
  select. It is a command-at-a-time terminal, not a full
  terminal emulator: ANSI sequences are stripped,
  full-screen programs are unsupported, and commands
  time out after 20 seconds with interruption and
  labelled session restart. The assistant panel is
  local-first: explain-last-error, suggest-command,
  summarize-output, and plain-language drafting run on
  deterministic local heuristics, labelled as such, with
  nothing sent anywhere. An optional endpoint
  (`TOK_UI_AI_URL`, optional `TOK_UI_AI_KEY` bearer key
  from the environment only) is contacted only on an
  explicit assistant request; `https://` needs a libcurl
  build, and any endpoint failure falls back to the
  labelled local result. Suggestions never run
  automatically: a confirmation dialog shows the exact
  command, with a destructive-command warning, and only
  its Run button executes it. Headless proofs:
  `--selftest` (real shell, local heuristics forced),
  `--run`, `--draft`, `--explain`, `--show`, and
  `--ppm`. Build: `examples/build-terminal.sh`.

## Unreleased — settings stage 2 (2027-01-01)

- `examples/settings.tok`: a native settings
  application over the Wayland host (no browser/HTML),
  following the all-elements host pattern. It loads a
  persisted `key=value` configuration file
  (`$XDG_CONFIG_HOME/tok-ui/settings.conf`, otherwise
  `~/.config/tok-ui/settings.conf`), generates the
  `examples/settings.tui` layout from it (appearance
  dark/light/auto and theme selects, font radio group,
  font-size slider, notifications and reduced-motion
  toggles, text fields), applies every committed
  change live, and writes each commit back atomically
  through `examples/settings_host.c`. Reset defaults
  is confirmed in a modal dialog; unknown keys are
  ignored and invalid values are counted, not fatal.
  Headless proofs: `--selftest` (event-path checks and
  persistence round trips against a seeded fixture;
  the real configuration file is never touched),
  `--show`, and `--ppm`. Build:
  `examples/build-settings.sh`.

## Unreleased — file manager stage 1 (2027-01-01)

- `examples/file-manager.tok`: a native file manager
  over the Wayland host (no browser/HTML), following
  the all-elements host pattern. It reads a real
  directory (home folder by default) through two
  read-only host queries in
  `examples/file_manager_host.c`, generates the
  `examples/file-manager.tui` layout from the listing
  (places + folder tree, Details table / List / Icons
  view tabs, context menu, properties/error dialogs,
  dark/light and sort selects, filter, hidden-files
  toggle, back/forward/up/home/refresh), and maps
  extensions to icons with the file-manager model's
  mapping. Stage 1 is read-only: opening a folder
  navigates, opening a file shows properties; nothing
  is written or launched. Headless proofs:
  `--selftest` (event-path checks; a fixture folder
  argument runs the full navigation suite), `--list`,
  and `--ppm`. Build: `examples/build-file-manager.sh`.

## Unreleased — window controls (2027-01-01)

- Close is a red square disintegrating: a pixel square
  whose bottom-right corner breaks into drifting pixels
  (not an X), native + HTML + wm-model + wgpu examples.
- Maximize and restore are both the blue-front /
  Violet-back double ring.
- Titlebar controls use a comfortable 32px pitch
  (centres x+w-84/-52/-20) with matching hit targets,
  replacing the cramped 20px cells.
- Titlebar follows dark/light mode (native + HTML).
- Direct manipulation: checkbox/radio/toggle/slider
  (click + drag), list/menu item select, tree node
  select/expand, table header sort + cell select, in
  native pointer handling and HTML script alike.
- Native scrolling: wheel/trackpad over a scrollable
  (`tu_pointer_scroll`), scrollbar thumb drag and track
  paging; the Wayland host scales axis values to pixels
  and accumulates fractions instead of truncating.

## Unreleased — native all-elements app (2027-01-01)

- `examples/all-elements.tok`: the all-elements test
  application as a real native Tok program over the
  Wayland host (no browser/HTML), with a headless
  `--selftest` driving simulated clicks through the
  same event path.
- Native tab pages: `tab for=<page-id>` now hides and
  shows pages in the native scene (HTML parity),
  pointer down on a tab selects it, `tu_tab_select` /
  `tokui_tab_select` select by id, and relayout
  re-measures so shown pages do not keep the squeezed
  zero box cached while hidden. Portal overlays on an
  unselected page no longer paint or hit.
- `tu_set_text` / `tokui_set_text`: in-place node text
  replacement for status/toast lines.
- Dark/light: HTML select values `dark`/`light`/`auto`
  now switch `data-mode` (light variables plus a
  `tokui-mode` event; auto follows the OS scheme);
  native `tu_mode` relayouts the live scene.
- Window controls work: HTML titlebar controls are
  real buttons (minimize collapses, maximize/restore
  toggles, close hides with a reopen button); hosts
  gain `tokui_host_minimize` /
  `tokui_host_maximize_toggle` (Wayland implemented,
  other hosts return unsupported).

## Unreleased — host contract v2 (2027-01-01)

Fullscreen, multi-monitor geometry and native file
dialogs across the platform hosts, with a matching
core/runtime seam. Version remains 0.99.99; 47
primitives, unchanged.

- All-elements test application
  (`examples/all-elements.tui`, preview
  `examples/all-elements.png`): every one of the 47
  primitives used at least once, with a test asserting
  all 47 kinds are present and compilation is clean.

- Contract (`hosts/tokui_host.h`, additive over v1):
  plain status codes (0 ok, -1 unsupported, -2
  invalid, -3 busy, -4 not ready, -5 failed,
  -6 cancelled), capability bitmask, and
  `TOKUI_EV_FULLSCREEN` / `TOKUI_EV_OUTPUTS` /
  `TOKUI_EV_FILE_DIALOG` events. Unsupported is a
  code, never a silent no-op or fake success.
- Fullscreen is a request on a chosen output with
  confirmed state (windowed / fullscreen /
  pending-enter / pending-exit); the platform's
  confirmed state wins, including refusals and user
  exits. Outputs list up to 16 displays (logical
  bounds/work area, scale, primary/current, name)
  with a placement query; facts a platform does not
  expose are stated in the data (Wayland
  `has_position = 0`, no primary output). The file
  dialog is asynchronous and single-flight (open/save,
  multiple open-only, portable filter spelling
  `"Images|*.png;*.jpg|Text|*.txt"`, ok paths /
  cancelled / unsupported / failed).
- Per host: Wayland `xdg_toplevel` fullscreen
  (configure-confirmed) and `wl_output` geometry,
  dialog unsupported (no Wayland dialog protocol;
  xdg-desktop-portal not implemented). Windows
  borderless fullscreen with style/rect restore,
  `EnumDisplayMonitors` with per-monitor DPI and work
  areas, common-dialog open/save (link `comdlg32`).
  macOS `toggleFullScreen` delegate-confirmed (moves
  to the requested screen first), `NSScreen` geometry
  flipped to top-left origin, `NSOpenPanel` /
  `NSSavePanel`. Android immersive window flag and
  the single activity display, dialog unsupported
  (Storage Access Framework needs a Java
  activity-result shim). iOS status-bar /
  home-indicator hiding, `UIScreen.screens`,
  document-picker open with security-scoped paths
  held until the next request; save unsupported
  (export needs a source file).
- Core/runtime seam with the same codes and states:
  `tu_host_*` (Tok), `tokui_*` (C ABI; scale in
  thousandths, dialog strings staged, one-call
  `tokui_file_dialog_request_full` helper) and Rust
  `Tokui::host_*` / `fullscreen_*` / `outputs` /
  `window_placement` / `file_dialog_*`. The host
  reports capabilities and confirmed truth;
  application logic requests and polls. No capability
  reported means unsupported. Dialog results stay
  readable until explicitly cleared (requesting
  before that is busy), stale result ids are ignored,
  and sealing ok with no paths seals failed.
- Demonstration application: F11 toggles fullscreen,
  Ctrl+O opens the dialog, v2 events log to stderr.
- Validation: contract logic and state machines are
  pinned in the core suite (1668 passed, 0 failed;
  host contract 166 checks,
  Tok/C/Rust seam tests, Android fake-NDK harness
  50+49+48, iOS stub-header syntax check).
  Windows/macOS were syntax-checked against minimal
  stub headers in the test environment, not the
  production SDKs; the Wayland host against installed
  wayland-client headers with an xdg-shell
  generated-header stub. No v2 behaviour is
  target-validated yet: `hosts/proof/CHECKLISTS.md`
  carries the per-host items owed on target hardware.
- Also corrected: the shell-models audit-docs check
  now expects the current corporate wording of
  `docs/api-stability-audit.md` ("host integration",
  "target-device", "API-stability") instead of the
  pre-standardisation terms, at the same strength.

## Unreleased — widget promotions (2027-01-01)

47 primitives. Three shell-model widgets are promoted
to primitives: `accordion`/`section` (kinds 44-45),
the integer number `stepper` (kind 46) and `richtext`
runs (kind 47). Version remains 0.99.99.

- Accordion: `accordion { section "Title" id=s open
  { ... } }`, single-open and collapsible by default,
  with `multiple` and `always-open` (non-collapsible)
  variants. Closed section children are pruned from
  layout, paint, hit-testing, focus, HTML visibility
  and the accessibility tree. Header pointer toggle;
  Enter/Space toggle, Down/Up/Home/End header movement.
  Host `tu_accordion_open/toggle/set` (id names a
  section). HTML heading/button headers with
  `aria-expanded`, hidden region bodies, and a script
  implementing the mode rules.
- Stepper: `stepper "Quantity" id=qty min=0 max=10
  step=1 value=3`, optional `unit="%"` and `cyclic`
  wrap. Values snap to the step grid anchored at `min`
  and clamp to [min, max]; `step` must divide
  `max-min`. Pointer zones, Right/Up/Left/Down,
  PageUp/PageDown and Home/End keys, strict typed
  input via `tu_stepper_input`, host
  `tu_stepper_value/can/set/step/input`. HTML buttons
  plus a number input with `aria-valuenow` sync;
  accessibility role `spinbutton`. Integer values
  only; no hold-to-repeat.
- Richtext: `richtext "Hello **bold**, *italic*,
  `code`, [docs](https://example.com)" id=rt` with
  plain-text caret/selection (`sel-start=`/`sel-end=`
  byte offsets, grapheme-snapped). Bold/italic paint
  as dilated/sheared glyph variants, code on a filled
  background, links coloured and underlined; scene
  text ops carry a `marks` array. Pointer caret/drag
  selection, Left/Right/Shift/Home/End keys, host
  `tu_richtext_text/copy` plus the caret APIs. HTML
  semantic `strong`/`em`/`code`/`a` runs. Display and
  selection only: no editing, pending marks, undo/redo,
  IME composition or underline mark.
- All three work inside overlays (top-layer paint,
  hit-test and focus; modal trap included), and the
  descriptor validator/generator/audit accept the new
  descriptor kinds with structural, range and markup
  checks. Note: the separate mockup builder palette
  still lists 42 primitives and does not include
  popover or these promotions yet; its count is stale
  relative to the current 47 primitives.

## Unreleased — grapheme editing and host glyph provider (2027-01-01)

Caret, selection and edit indices remain UTF-8 byte
offsets into `value=`, now snapped to grapheme-cluster
boundaries on entry (caret and selection start down,
selection end up), so stored positions keep their
meaning and no operation splits a combining sequence,
a ZWJ emoji sequence or a UTF-8 sequence. Segmentation
is a UAX #29 subset: combining marks (including Indic
vowel signs by block pattern, variation selectors,
skin-tone modifiers, tag characters, keycap), ZWJ
chains, virama/coeng conjuncts, regional-indicator
pairs, Hangul jamo sequences, prepend, and CRLF; the
full Indic conjunct state machine is not implemented.
Cells are summed per cluster, and caret, selection,
IME-preview and click mapping measure painted cells
(mirrored under an RTL base direction) instead of
bytes. New APIs, mirrored in the C ABI and the Rust
crate: `tu_caret_move` / `tu_caret_move_visual`
(whole-cluster movement, selection collapse),
`tu_edit_delete` (forward cluster delete; backspace
now deletes a whole cluster), and
`tu_text_graphemes/next/prev/snap`. HTML
`data-caret`/`data-sel-*` are now UTF-16 code-unit
indices for `setSelectionRange`, converted from the
byte indices (ASCII unchanged).

Host glyph provider: scripts without native glyphs
(CJK, Arabic, Indic, emoji) paint placeholders unless
the host registers bitmaps rasterised from its own
font. `tu_glyph_provider_set(cp, scale, metrics,
alpha)` caches by codepoint+scale (512 pairs, 64 KiB
of alpha, survives compiles, replacement and
remove/clear supported, hit/miss counters);
`tu_missing_glyph_count/cp/scale` lists the pairs the
current scene still paints as placeholders, and
`tu_glyph_provider_refresh` repaints without a
recompile. Provider ink travels through the existing
glyph atlas and `glyph_blit` ops, so draw lists and
`.tdl` files carry it and no painter changes. The
provider callback runs host-side (the core never calls
back into host code): C hosts use
`tokui_glyph_provider_fn` with the
`tokui_glyph_provider_register_all` /
`tokui_glyph_provider_fill_missing` header helpers,
Rust hosts pass a closure to
`Tokui::register_glyph_provider` /
`Tokui::fill_missing_glyphs`, Tok hosts loop over
their own fn value. No shaper is built: lookup is per
cluster base codepoint at one scale, Arabic paints in
the supplied form, combining marks are not composed
onto provider bitmaps, and a declined or absent glyph
falls back to the placeholder. `tu_text_missing` now
counts clusters with neither native nor provider
coverage, and `tu_text_shape` / `tu_text_ot` report
glyph `host` where a provider glyph will paint.
Version remains 0.99.99.

## Unreleased — transitions and effects (2027-01-01)

State transitions are available through
`transition=<0..5000>` milliseconds and
`ease=linear|ease-out|ease-in-out` (default `ease-out`),
driven by the `tu_set_time(ms)` host clock. Hover, pressed,
focused, disabled, open, on/checked and selected state paint
blends between signatures; reversal continues from the
displayed blend, overlay open fades in, and overlay close is
instant. HTML parity uses CSS transitions through a
`--t-trans` custom property, retaining the previous 120 ms
default for components without `transition=`.

The reduced-motion token can be set by hosts and
applications through `tu_reduced_motion`,
`tu_token("reduced-motion", value)`, the C ABI
`tokui_reduced_motion`, the Rust crate
`set_reduced_motion(bool)`, or the CLI `--reduced-motion`
flag. When enabled, transitions are instant and spinner,
indeterminate progress, caret blink and retained animated
images rest; HTML also honours `prefers-reduced-motion` and
emits an unconditional rest rule when the token is set
before generation.

Opacity, shadow and gradient effects are included after
assessment across the native scene, draw list, HTML and
wgpu lowering. `opacity=<0..100>` multiplies native
per-operation alpha for a subtree and emits CSS group
opacity in HTML. `shadow=<0..64>` emits a scene shadow op
and lowers to expanding alpha `fill_rect` layers; HTML
emits `box-shadow`. `gradient=#RRGGBB-#RRGGBB` and
`gradient-h=#RRGGBB-#RRGGBB` set a vertical or horizontal
base-fill gradient on components with a rect fill and lower
to colour-lerped alpha strips; state fills replace the
gradient. No new draw-list op kind is added, the `.tdl`
format is unchanged, and the wgpu painter requires no
shader, instance-layout or op-kind change. Version remains
0.99.99.

## Unreleased — overlay portal (2027-01-01)

43 primitives. New `popover` primitive (kind 43), promoted
from the shell tooltip-popover/dialog-modal models:
`popover "Title" id=pop for=anchor side=top|bottom|left|right
open { ... }` reserves no layout space, anchors to the named
node (or its flow position without `for=`), and placement
uses the model solver (preferred side, flip only when it
overflows and the opposite fits, clamp with 4px viewport
padding, 8px gap, arrow kept 12px from the panel edges).
Pointer down on the anchor toggles it, pointer down outside
closes it, and it joins the overlay stack, so Escape closes
the top overlay only. The select popup is native now:
pointer down on the control (or `open` in source, or
Enter/Space while focused) paints the option rows in the top
layer, flipping above the control near the viewport bottom;
pointer down on a row picks it and closes, Up/Down move the
chosen row, and `tu_select_open/index/value/pick/pick_value`
read and set the choice. `dialog ... modal` traps focus:
Tab/Shift+Tab cycle inside the top modal, focus starts
inside on open and returns to the previous field on close,
and pointer input below the modal is swallowed. All overlays
(dialog, menu, contextmenu, tooltip bubble, select popup,
popover) paint, hit-test, focus and drag in a top-layer
portal pass after the flow tree, clipped only by the
viewport, so they escape scroll/overflow clipping and sit
above parents and later siblings; stack order decides
between overlays. HTML parity: fixed-position popover with
the same placement solver in the page script, anchor
`aria-haspopup`/`aria-expanded`, outside-click and Escape
close; modal dialog `aria-modal` plus a Tab trap; select
keeps the browser popup with `aria-haspopup="listbox"` and
`aria-expanded` reflecting the native state. Accessibility
export reports popover as a dialog, expanded state for
select/popover, and modal state for dialogs. New host APIs
are mirrored in the C ABI and the Rust crate
(`tu_popover_open/side/toggle`, `tu_select_*`, `tu_modal_id`;
`tu_key` returns 4 for select popup keys). The descriptor
validator and generator accept `popover`. Note: the separate
mockup builder palette still lists 42 primitives and does not
include popover yet; its count is stale. Version remains
0.99.99.

## Unreleased — layout constraints (2027-01-01)

Size constraints, absolute stack placement and flex-wrap
added to the layout engine. `min-w`/`max-w`/`min-h`/`max-h`
(px) clamp natural and fixed size, `grow` distribution
(a capped grower's excess redistributes to the remaining
growers, then to `justify`), shrink (an explicit minimum
is a hard floor; intrinsic minimums still yield),
cross-axis stretch, grid tracks, stack fill, split panes
and the root box. Width clamps re-derive height, so
wrapped text reflows, single-line text ellipsizes at the
capped width, and image aspect is preserved. Scroll
content follows clamped child heights; a virtual-list
item `min-h`/`max-h` contradicting the uniform `row-h`
is a compile error. A `stack` child with `x=` and/or `y=`
is placed at that offset from the content-box origin at
its natural or fixed size (negative offsets clip to the
stack box); other stack children fill as before.
`row flex-wrap` / `col flex-wrap` (flag or
`flex-wrap=wrap|nowrap`) break children greedily into
lines/columns with `gap` on both axes and per-line
`grow`/`justify`/`align`; overflow lines clip rather
than shrink. HTML parity: `min-width`/`max-width`/
`min-height`/`max-height`, `position:absolute` with
`left`/`top`, and `flex-wrap:wrap` inline styles.
Invalid values (negative or over-range constraints,
minimum above maximum, `x=` outside a `stack`,
`flex-wrap` on a non-row/col or table row) are
line-numbered compile errors. Version remains 0.99.99.

## Unreleased — live interaction wiring (2027-01-01)

Hosts no longer track hover/pressed/focused flags or
recompile to paint them: `tu_pointer_move/down/up/leave`
drive hover and pressed paint from the hit node (pressed
only while the pointer stays over it), pointer down
focuses the field under it (blur elsewhere), and
`tu_focus_set`/`tu_focus_set_id`/`tu_focus_advance` paint
the per-field focus ring in the scene, op carrying the
field id. Pointer entry starts a tooltip's `delay=`
clock. An overlay stack (`tu_overlay_open/close/is_open/
count/top_id`) covers dialog, menu, contextmenu, tooltip
and select; `tu_escape()` closes the top one only and
returns its id. A small accelerator registry
(`tu_accel_register/unregister/dispatch`, cap 64, survives
compiles) normalises chords (`"Shift+Ctrl+S"` ==
`"ctrl+shift+s"`), reports conflicts instead of replacing
bindings, and `tu_key(chord)` routes Escape-to-overlay,
then accelerators, then Tab/Shift+Tab focus movement.
HTML parity: live `:hover`/`:active`/`:focus-visible`
paint, snapshot classes for live state, and an Escape
script that closes the top overlay only. C ABI
(`tokui_pointer_*`, `tokui_overlay_*`, `tokui_accel_*`,
`tokui_key`) and the Rust crate mirror the Tok API.
Version remains 0.99.99.

## Unreleased — host validation preparation (2027-01-01)

Linux/Wayland host stage 2 implemented: clipboard
selection (`wl_data_device`, UTF-8 text, inbound and
outbound), named cursors (wayland-cursor theme surface),
integer output scaling (`wl_output` scale; device-px
frame buffer, RESIZE, and pointer events), and key
repeat (`wl_keyboard` repeat_info with a timerfd).
Fractional scaling and drag-and-drop remain
unimplemented. Pure decision helpers (cursor names,
clipboard MIME rank, scale clamp, repeat timing) are in
`hosts/tokui_host.h` and unit-tested in the host contract
tests. Target-device validation is pending:
`hosts/proof/proof-linux-wayland.sh` builds and runs the
interactive `hosts/proof/wayland_probe.c` (no libtokui
object needed) with plain `PROBE PASS/FAIL` lines and a
matching checklist section; compile-only mode is
explicitly labelled and validates no compositor
behaviour.

wgpu target-device validation harness added:
`crates/tokui-wgpu/examples/gpu_validate.rs` renders
synthetic known scenes (hardware-adapter check, identity,
scale/composite, clip, glyph, image, timed offscreen
renders) with plain verdict lines, and
`hosts/proof/proof-linux-hd4600.sh` now runs it first,
then diffs the GPU paint against the CPU reference
painter pixel-by-pixel (`hosts/proof/ppm_diff.py`), then
the scaled paint and crate tests. No target-device
validation is claimed by this entry; version remains
0.99.99.

## Unreleased — icon states and OS icon set (2027-01-01)

Icon states added: `state=` (`normal`, `off`, `error`,
`warning`, `active`, `muted`, `disabled`, `charging`,
`online`, `away`, `offline`, `unread`; aliases `on`,
`disconnected`, `greyed`/`grayed`) and `level=0..100` on
`icon` nodes and nodes carrying `icon=` — for example
`icon wifi state=off`, `icon wifi state=error`,
`icon battery level=15 state=charging`,
`button "Wi-Fi" icon=wifi state=error`. Off/muted paint dim
with a diagonal slash, error a danger badge with white
cross, warning a warn triangle badge, active the accent
token, disabled/greyed the dim token, charging a warn bolt,
presence states a status dot, unread an accent dot. Level
drives wifi arcs, volume arcs, battery fill (danger/warn
thresholds) and signal bars. State/level ride in the native
scene, draw list and HTML (`state-*` classes, inline SVG
overlays, same theme tokens).

Domain aliases (`domain.name_state`, e.g. `net.wifi_off`,
`pwr.battery_2`, `shell.notifications_unread`, `app.files`)
canonicalise to the short names, which keep working.
Stable numeric icon ids (`icon_id` in scene output):
canonical 0..161, contiguous level blocks wifi 162..166,
battery 167..171, volume 172..175, signal 176..180.
`tools/icon_atlas.py` exports a 16-column padded alpha
glyph atlas (sizes 20/24) with a JSON manifest of pixel
rects and UVs for runtime tinting; vector draw operations
remain the source of truth.

Seventy-six named icons added (162 total): `mic`, `camera`,
`lock`, `unlock`, `eye`, `battery`, `signal`, `sync`,
`upload`, `warning`, `headphones`; window/shell `minimize`,
`maximize`, `restore`, `close`, `launcher`, `task-view`,
`widgets`, `split-left`, `split-right`, `snap-layout`, `pin`;
tray/hardware `ethernet`, `airplane`, `vpn`, `saver`,
`sleep`, `restart`, `shutdown`, `brightness`, `moon`,
`quick-settings`; file explorer `desktop`, `pictures`,
`videos`, `trash-full`, `drive`, `ssd`, `usb`, `optical`,
`network`, `cloud`, `new-folder`, `cut`, `copy`, `paste`,
`rename`, `share`, `properties`, `chevron`; actions
`remove`, `edit`, `save`, `undo`, `redo`, `filter`, `sort`,
`radio`, `kebab`, `meatball`, `hamburger`, `expand`,
`collapse`, `shield`, `info`, `error`, `success`, `help`,
`loading`; system apps `monitor`, `editor`, `calculator`,
`calendar`, `alarm`, `screenshot`, `browser`. Drawn by
tok-ui itself in native draw operations and HTML inline
SVG, consistent 24-unit grid and 2-unit stroke, theme-token
colours, legible at 16px. No version change; version
remains 0.99.99.

## Unreleased — standard icon set (2027-01-01)

Sixty-seven named icons added to the fixed icon set (86 total):
`documents`, `downloads`, `internet`, `login`, `logout`,
`bluetooth`, `refresh`, `back`, `forward`, `up`, `down`,
`unknown` (unrecognised file type), `tok` (`.tok` file),
`stop`, `pdf`, `epub`, `markdown`, and the media controls
`play`, `pause`, `prev`, `next`, `rewind`, `fastforward`,
`volume`, `mute`, `fullscreen`, `repeat`, `shuffle` and
`record`; and the file-type icons `exe`, `bin`, `deb`,
`rpm`, `appimage`, `flatpak`, `snap`, `msi`, `dmg`,
`pkg`, `apk`, `jar`, `iso`, `archive`, `disk`,
`torrent`, `audio`, `video`, `image-file`, `text`,
`word`, `spreadsheet`, `presentation`, `csv`, `json`,
`xml`, `code`, `script`, `html`, `css`, `database`,
`font`, `key`, `certificate`, `app`, `library`,
`config` and `log`. The file-manager model gains an
extension-to-icon mapping (`iconForName` / `EXT_ICONS`,
130 extensions, compound archive suffixes included,
`unknown` fallback). Icons are drawn by
tok-ui itself in native draw operations and HTML inline
SVG, use theme-token colours, and paint dim when disabled.
No API or version change; version remains 0.99.99.

## Unreleased — documentation standardization (2027-01-01)

Documentation revised to remove personal attribution and
internal terminology, standardize release-status and
validation language, and describe the alternate theme in
neutral terms. No API or version change; version remains
0.99.99.

## Unreleased — remaining configuration restrictions removed (2026-12-31)

Native light mode (`--mode light`, `tu_mode(1)`,
`tokui_mode(1)`; dark remains the default and
accent/token overrides are preserved), metric tokens (`--metric name=PX`,
`tu_metric`/`tokui_metric`: radius-small/control/panel/
window/dock, titlebar-height, spacing density unit —
gap/pad/defaults scale), window controls side+style
(`--controls left,plain`, `tu_controls`/`tokui_controls`;
right-side bundled glyphs remain the default, and the
left option mirrors the order),
`white` colour token. HTML emits metric CSS vars and
uses them; native layout/paint/hit-test follow titlebar
height and control side. Unknown or out-of-range values are rejected.
Shell runtime palettes remain a shell-level selection of
the alternate theme, not a tok-ui requirement. Version
remains 0.99.99 (version-encoding maximum).

## Unreleased — configurable defaults (2026-12-29)

Neutral default theme introduced. The alternate theme is
available as an opt-in selection through the numeric theme
API (`tu_theme(1)`, `tokui_theme(1)`); any token may be
overridden (`--token name=#RRGGBB`, `tu_token`,
`tokui_token`), and unknown theme or token names are
refused. HTML CSS variables, scrollbar colours, and
window-control colours are emitted from the active tokens.
Documentation no longer presents a specific visual identity
as a requirement; historical entries below that describe the
alternate theme as the default are superseded in that
respect and retained as release history. Version remains
0.99.99 (version-encoding maximum).

## 0.99.97-0.99.99 — 1.0 readiness patch releases (2026-12-23)

- 0.99.99 maximum-version patch (no version change): both bundled
  fonts in tok-ui. Tok Mono
  remains the default (id 0); Sightline (2026-12-16)
  added as id 1: `fonts/Sightline.ttf` v1.1 +
  `fonts/SIGHTLINE-NOTES.md`, `gen_sightline.py` rasterizes
  it into `sightline.tok` at Tok Mono's cells/advance
  (10x20/15x30, 12/18px) so layout never moves. Select via
  `tu_set_font(0|1)` / `font_select(id)` / CLI
  `--font tok-mono|sightline`; atlas resets on switch.
  Shell font-picker defaults list both; HTML mono stack is
  `"Tok Mono","Sightline",ui-monospace,...`. Tests: Sightline
  94 printable distinct at both scales, confusables unlike,
  bitmaps differ from Tok Mono. Specimen:
  `examples/fonts-specimen.png`. Release status: not yet published.

- 0.99.99 maximum-version patch (no version change):
  Removed all 445 non-visual domain "planner" models
  from runtime/shell (venue/retreat planners are
  outside the visual scope of the toolkit; audit found that
  all 445 *-planner.js files used the same
  counts/arithmetic template, 175 of them for
  venue/retreat). The planner files, their
  2670 intent registrations, 1335 shell checks, and
  demonstration sections were removed, as were the
  corresponding documentation catalogue clauses.
  Shell suite 1851 -> 516 checks, intent registry
  3480 -> 810 types (775 app/input/UI, 808 observed
  over 145 audited sources). Remaining 169 shell
  modules are shell/app/widget/editor models.
  Release status: not yet published.
- 0.99.99 maximum-version patch (no version change):
  digital flip clock UI element (reference time
  09:41:28) — `runtime/shell/flip-clock.js`
  split-flap digit cards (near-black cards, white
  digits, middle split hairline, colon dot pairs),
  caller-time only, only changed digits flip
  (top fold / bottom unfold phases + flapScaleY),
  12h/24h, seconds on/off, reduced motion,
  reference and alternate themes, geometry()
  paint rects, timer accessibility (live announcements off). Interactive
  `examples/flip-clock.html`. Shell tests +3.
- 0.99.99 maximum-version patch (no version change):
  Hebrew glyphs in the Tok Mono painter
  (`tokui.tok` stroke tables): 22 letters + 5
  final forms paint natively, strong-RTL, bidirectional
  processing reverses runs, niqqud marks compose;
  `tu_glyph_supported`/`tu_text_missing` agree.
  Example `examples/glyphs-hebrew.tui`. CJK,
  Arabic and Indic remain placeholder.
- 0.99.99 maximum-version patch (no version change):
  Armenian + Georgian glyphs in the Tok Mono
  painter (`tokui.tok` stroke tables): Armenian
  capitals/small/և/punctuation and Georgian
  Mkhedruli + Mtavruli capitals paint natively,
  strong-LTR direction, combining marks compose;
  `tu_glyph_supported`/`tu_text_missing` agree.
  Example `examples/glyphs-arm-geo.tui`. CJK,
  Arabic, Indic and Georgian archaic /
  Asomtavruli / Nuskhuri remain placeholder.
- 0.99.99 maximum-version patch (no version change):
  Pluto chrome priority (tabs and toolbar prioritized
  over canvas) —
  `runtime/shell/pluto-chrome.js` adapter integrates
  BrowserModel host state to the chrome interface:
  props() (tabs/active/address/loading/canBack/
  canForward/starred/bookmarks/overflow past the
  12-handler dispatch cap) and on* intent handlers
  forwarding page-load intents to the host;
  refusals visible via status()/lastError(), unsafe
  schemes never forwarded. Tests
  `runtime/shell/pluto-chrome.test.mjs` 30/30.
  No Pluto source files were modified; the bookmark dock
  remains a prototype in Pluto and is not yet integrated.

- 0.99.97 `runtime/shell/physics-mechanics.js`:
  physics/mechanics simulator, point masses only
  (no rigid-body/contact or safety claim);
  semi-implicit Euler fixed step, gravity, drag,
  springs with damping, bounds bounce, elastic
  pairwise collisions, presets (projectile,
  orbit, spring oscillator, bounce box, elastic
  collision, pendulum bob), energy/momentum
  measures; a running simulation snapshots paused.
- 0.99.98 `runtime/shell/math-graph-explorer.js`:
  math graph/function explorer, safe recursive-
  descent parser (never eval; implicit
  multiplication, parameters a-d, constants and
  common functions), discontinuity-breaking
  sampling, viewport/trace, numeric derivative
  with tangent, Simpson integral, scan+bisection
  roots/extrema/intersections -- numeric, not
  CAS, scan resolution stated.
- 0.99.99 `runtime/shell/history-timeline-atlas.js`
  + `runtime/shell/art-color-studio.js`
  (maximum-version patch; see below): 53-event rounded history
  snapshot (circa flags, BCE labels, no scholarly
  claim) with search/filter, lane layout,
  density, contemporaries, gaps, bookmarks/notes
  and tours (live tour snapshots paused); and an
  art/color theory studio (hex/rgb/hsl parsing,
  HSL/HSV/XYZ/Lab, WCAG contrast, harmonies,
  palettes/audit, RGB/HSL/Lab gradients, mixing,
  approximate colour-vision simulation, naive
  CMYK labelled not-a-press-claim).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/biology-cell-explorer.js` (8 cells,
  18 organelles, compare/layout, DNA complement/
  transcription/translation/ORF, mutation effect,
  Punnett, logistic growth, Michaelis-Menten,
  osmosis; learning-grade, no medical/lab claim),
  `runtime/shell/geology-earth-explorer.js` (Earth
  layers/depth/cross-section/anchored pressure,
  18 rocks + Mohs + clue identification + rock-
  cycle paths, 12 plates/boundary classification,
  magnitude-energy, P/S distance, geologic time,
  half-life dating; no hazard claim),
  `runtime/shell/weather-simulation-lab.js`
  (atmosphere layers, Magnus dew point/cloud base,
  wind chill/heat index/Beaufort, fronts/air
  masses/pressure systems, seeded deterministic
  diffusion+advection grid simulation that snapshots
  paused, persistence/trend toy; explicitly not a
  forecast or warning service) and
  `runtime/shell/space-mission-planner.js`
  (13 bodies, circular/elliptical orbits, Hohmann
  + synodic period, rocket equation, mission
  phase/delta-v templates with margin, consumables/
  power/light-time budgets; educational two-body
  maths, not flight dynamics).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/robotics-arm-simulator.js`
  (planar serial arm: presets/custom joints, FK,
  analytic two-link + deterministic CCD IK,
  Jacobian/manipulability, static gravity torque,
  joint-space trajectories, waypoint programs that
  snapshot paused, obstacle/payload-derate checks;
  not robot control, not safety-rated),
  `runtime/shell/aviation-flight-planner.js`
  (18-airport rounded snapshot, great-circle legs,
  wind triangle, runway wind components, fuel/
  reserve budgets, density altitude, climb/glide,
  generic weight-and-balance; not for flight, no
  live weather/NOTAM/POH claim),
  `runtime/shell/marine-navigation.js` (18-port
  rounded snapshot, nautical-mile legs, current
  set/drift, dead reckoning, two-bearing fix,
  sinusoidal tide height, under-keel clearance,
  anchoring scope, Beaufort; not for navigation)
  and `runtime/shell/energy-grid-planner.js`
  (9-source illustrative catalogue, deterministic
  demand profiles, merit-order dispatch, reserve
  margin, N-1 check, radial feeder I2R losses,
  battery storage simulation, solar/wind sizing
  and simple payback; not grid operations or
  electrical-safety tooling).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/vehicle-ev-trip-planner.js`
  (10 generic vehicle classes, consumption vs
  speed/temperature/payload/wind/elevation,
  tapering DC charge curve with cold derate,
  greedy charge-stop planning with lookahead to
  the next charger, home off-peak scheduling,
  V2L and toy battery-fade estimates; caller
  distances/chargers only -- not navigation,
  routing, live charger or tariff tooling).
  Astronomy telescope planning was not chosen:
  astronomy-planetarium already covers the sky
  (explicitly no telescope control).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/architecture-floor-planner.js`
  (12 room types, measure/daylight heuristics,
  footprint plans with overlap/completeness
  warnings, shelf auto-layout, Blondel stair,
  wall/joist/roof/slab arithmetic, material and
  caller-rate cost estimates; sketch only, not
  architecture, structural or code advice),
  `runtime/shell/garden-planner.js` (16-plant
  illustrative catalogue, spacing-grid bed layout,
  soil/compost/mulch volumes, companion/rotation/
  sun/pH warnings, succession sowings, day-step
  growth that snapshots paused, watering and
  frost-offset maths; not agronomy advice),
  `runtime/shell/aquarium-planner.js` (14-species
  illustrative catalogue, rect/cylinder/hex tank
  volume and equipment heuristics, stocking and
  common-range compatibility, water-change
  dilution, ammonia/CO2/hardness arithmetic,
  day-step nitrate balance that snapshots paused;
  not veterinary or welfare advice) and
  `runtime/shell/interior-room-designer.js`
  (16-item furniture catalogue, paint/flooring/
  rug/curtain quantities, layout bounds/overlap/
  clearance validation with grid-BFS walkway,
  doorway and TV-distance checks, HSL palettes,
  lighting lumens, caller-priced budget; sketch
  only, measure the real room).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/photography-exposure-planner.js`
  (8 sensors, 12 scene EVs, EV/equivalent/solve-
  any-leg, ND, bracketing, flash guide number,
  FOV/DOF/hyperfocal/diffraction, handheld and
  astro heuristics, caller-altitude sun phases,
  shot-plan storage/battery; not camera control
  or ephemeris),
  `runtime/shell/sewing-pattern-planner.js`
  (16 fabrics, yardage/shrink/stretch, shelf-
  packed cutting layouts with on-fold halves,
  size ladder/grading, ease/seam allowance,
  circle skirt, elastic, buttons, thread/notions
  and caller-priced budget; make a toile),
  `runtime/shell/woodworking-project-planner.js`
  (16 species, board feet/weight, moisture
  movement, 1D first-fit-decreasing cut packing
  with kerf, miter/polygon angles, shelf-sag beam
  estimate, box/drawer dims, glue/clamp/finish/
  grit/squareness; not a load rating) and
  `runtime/shell/print-slicer-planner.js`
  (12 filaments, 8 printers, shell/infill/support
  extrusion estimates with flow-capped time,
  build-volume fit over rotations, scaling, spool/
  cost/energy, job queues, e-steps/flow/shrink/
  temp-tower calibration maths; estimates only --
  no mesh, toolpaths, G-code or printer control).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/electronics-pcb-planner.js`
  (8 stackups, 12 packages, panel layout,
  IPC-2221-style trace current/width, resistance,
  microstrip impedance approximation, via/annular
  ring, placement overlap/off-board validation,
  BOM/power rollups, fab-limit and assembly
  estimates; not EDA, DRC or safety compliance),
  `runtime/shell/cnc-laser-cutter-planner.js`
  (12 materials, 8 machines, feed/speed and
  chip-load maths, laser energy density, kerf
  compensation, deterministic shelf nesting,
  cut-time, endmill/stepover/tab helpers;
  chlorinated plastics flagged never-laser; no
  toolpaths, G-code or machine control),
  `runtime/shell/knitting-crochet-planner.js`
  (12 yarns, 12 stitches, gauge/resize/swatch
  maths, balls and substitution by metres,
  even shaping distribution, repeat/hat/circle/
  buttonhole/sleeve maths, piece plans with
  yardage/cost/time; the swatch owns the gauge)
  and `runtime/shell/baking-fermentation-planner.js`
  (12 flours, 10 preferments, baker's-percentage
  scaling, blend protein, desired-dough-temp
  water maths, Q10 ferment/yeast scaling, starter
  feeding/builds, pan scaling, bake loss and
  backwards schedules; no food-safety claim).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/brewing-coffee-planner.js`
  (12 beans, 10 brew methods, ratio/dose/water,
  extraction yield from TDS, dilution, rough
  caffeine arithmetic, altitude boiling point,
  freshness windows, roast loss/development and
  dial-in rules; coffee only, no health claim),
  `runtime/shell/cocktail-mocktail-planner.js`
  (16 ingredients, 10 drink styles, ABV/dilution
  arithmetic, batch scaling, sugar-acid balance,
  syrup strength, ice/glassware/shopping rollups
  and zero-proof swaps; blood-alcohol estimates
  refused by name, mocktails first-class),
  `runtime/shell/pet-care-planner.js` (12
  terrestrial species, 10 care tasks, caller-
  ration food/water, schedules, budgets, weight
  trends, sitter/travel/introduction planning;
  not veterinary advice, medication dosing
  refused by name) and
  `runtime/shell/plant-propagation-planner.js`
  (12 plants, 8 methods, cuttings-needed,
  rooting timelines, tray grids, soil-mix
  volumes, humidity vent ramps, light DLI,
  division yield and triage codes; garden owns
  beds, no toxicity claim).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/event-party-planner.js` (12
  event types, 10 venue shapes, RSVP ranges,
  catering/seating, budgets, supplies, layout
  and weather fallback; no guest contacts
  stored),
  `runtime/shell/moving-relocation-planner.js`
  (12 home sizes, 10 box shapes, packing
  volume/weight, declutter, truck trips,
  crew/route maths, move timelines; no
  addresses stored),
  `runtime/shell/wedding-planner.js` (12
  ceremony styles, 11 vendor categories with
  illustrative budget shares, RSVP/seating/
  meals, run-of-day, savings/payments; no
  contacts, legal questions refused) and
  `runtime/shell/conference-planner.js` (12
  session formats, 10 room layouts, agenda
  fit, overlap checks, capacity and catering/
  badge/wifi/power rollups; no attendee data).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/job-search-career-planner.js`
  (12 role families, 10 application channels,
  funnel/pace/follow-up cadence, skill-match
  coverage, interview prep load, offer
  comparison/negotiation/commute/runway maths;
  no contacts stored, no auto-apply, legal
  questions refused),
  `runtime/shell/study-exam-planner.js` (12
  subjects, 10 study methods, topic coverage,
  weighted time allocation, focus sessions,
  spaced-review offsets, countdown/taper,
  needed-score/mock-trend/guessing/pace maths;
  flashcards owns decks, exam answers and
  grade guarantees refused),
  `runtime/shell/retirement-savings-planner.js`
  (10 vehicles, 8 asset mixes, compound/
  required/years-to/real-return arithmetic,
  fee drag, withdrawal/annuity/income-gap/
  longevity estimates; arithmetic only, not
  financial or tax advice, no account storage)
  and `runtime/shell/small-business-planner.js`
  (12 venture types, 10 cost categories,
  break-even/margin/pricing/cash-flow/loan/
  payroll, reorder/capacity/coverage/LTV
  maths; no customer data, legal/tax questions
  refused).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/home-renovation-planner.js` (12
  project types, 10 trade/material categories,
  area/contingency estimates, paint/tile/material
  quantities, crew/drying/waste/room maths;
  sketch only, permit/code/structural questions
  refused, no address stored),
  `runtime/shell/vehicle-maintenance-planner.js`
  (12 service tasks, 10 systems, due-by-km/months
  status, fuel/tyre-wear/cost-per-km/reserve
  maths, schedule and unit conversions; reminders
  only, diagnosis/repair refused, no VIN/plate),
  `runtime/shell/camping-outdoors-planner.js` (12
  trip styles, 10 gear categories, food/water/
  fuel quantities, pack-weight/pace/battery maths,
  tent/checklist helpers; no location or route
  stored, live weather/wildlife refused) and
  `runtime/shell/emergency-preparedness-planner.js`
  (12 scenarios, 10 supply categories, water/food/
  battery/solar quantities, rotation/reserve/
  expiry arithmetic; planning only, medical and
  official-guidance questions refused, no address,
  contact or document number stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/baby-child-care-planner.js` (12
  age stages, 10 supply categories, change-supply/
  laundry/bag/budget/adult-ratio arithmetic;
  planning only, medical/feeding/developmental
  questions refused, no child data stored),
  `runtime/shell/senior-care-planner.js` (12
  support styles, 10 help categories, check-in/
  visit/meal-count/transport/rota arithmetic;
  planning only, medical/care-assessment
  questions refused, no personal data stored),
  `runtime/shell/volunteer-community-planner.js`
  (12 roles, 10 programme categories, shift-hour/
  coverage/training/retention/mileage maths;
  safeguarding/eligibility decisions refused, no
  volunteer data stored) and
  `runtime/shell/charity-fundraising-planner.js`
  (12 campaign types, 10 cost categories, goal/
  average-gift/fee/match/ticket/monthly-giver
  maths; legal/tax questions refused, no donor
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/classroom-teacher-planner.js`
  (12 lesson formats, 10 resource categories,
  copies/marking-load/group/timetable-fit/
  ratio/homework-window maths; safeguarding/
  assessment decisions refused, no pupil data
  stored),
  `runtime/shell/library-book-club-planner.js`
  (12 club formats, 10 programme categories,
  discussion-slot/reading-pace/copies/
  loan-window/shelf maths; copyright/legal
  questions refused, no member data stored),
  `runtime/shell/sports-team-planner.js` (12
  sports, 10 cost categories, training-slot/
  rotation/fixture/travel/kit/points maths;
  medical/selection decisions refused, no
  player data stored) and
  `runtime/shell/theatre-production-planner.js`
  (12 production formats, 10 cost categories,
  rehearsal-slot/runtime/cast/ticket/set/
  cue maths; licensing/safety questions
  refused, no performer data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/film-video-production-planner.js`
  (12 production formats, 10 cost categories,
  shoot-day/shooting-ratio/storage/call-sheet/
  edit-queue/deliverable maths; licensing/
  safety questions refused, no performer data
  stored),
  `runtime/shell/music-band-tour-planner.js`
  (12 tour formats, 10 cost categories, gig-
  slot/setlist/ticket/merch/drive-leg/split-
  check maths; contract/safety questions
  refused, no fan data stored),
  `runtime/shell/podcast-production-planner.js`
  (12 show formats, 10 cost categories,
  episode-slot/runtime/edit-time/download/
  sponsor/backlog maths; copyright/legal
  questions refused, no guest or listener
  data stored) and
  `runtime/shell/game-development-planner.js`
  (12 project formats, 10 cost categories,
  milestone-slot/burn/build-size/frame-budget/
  playtest/localisation maths; licensing/legal
  questions refused, no player data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/software-release-planner.js` (12
  release types, 10 gate categories, freeze-burn/
  changelog/rollout-ladder/artifact/test-matrix/
  rollback-window maths; planning only -- never
  builds, signs, publishes or ships, no signing
  key or user data stored),
  `runtime/shell/data-migration-planner.js` (12
  migration types, 10 work categories, transfer-
  time/row-throughput/downtime-window/checksum-
  sample/dual-write-lag/storage maths; never
  connects, moves a row or executes a cutover, no
  connection string or row data stored),
  `runtime/shell/security-audit-planner.js` (12
  audit scopes, 10 control categories, coverage/
  finding-burn/severity-weighted/retest/sample/
  dependency-backlog maths over counts only; no
  scanning, probing, credential testing or secret
  or finding-content storage, not a compliance
  claim) and
  `runtime/shell/accessibility-audit-planner.js`
  (12 audit scopes, 10 criteria categories,
  coverage/issue-burn/severity-weighted/sample/
  WCAG contrast-ratio/retest maths; distinct from
  accessibility settings and the descriptor audit, no
  conformance certification, no user data stored),
  `runtime/shell/incident-response-planner.js` (12
  incident types, 10 playbook categories, MTTR/
  error-budget/escalation/drill/on-call/severity
  maths over counts only; never pages, notifies
  or attributes, no incident/customer contents
  stored, not an SLA claim),
  `runtime/shell/backup-disaster-recovery-planner.js`
  (12 backup types, 10 recovery categories, RPO/
  RTO/retention/backup-window/restore-test/copy
  maths; never backs up, restores or deletes, no
  backup contents or key stored, not a recovery
  guarantee),
  `runtime/shell/performance-optimization-planner.js`
  (12 workloads, 10 bottleneck categories, Amdahl/
  latency-budget/throughput/cache/queueing/
  regression maths; never profiles, tunes or
  applies a change, no profile/user contents
  stored, estimates not a benchmark claim) and
  `runtime/shell/documentation-planner.js` (12 doc
  types, 10 audience categories, coverage/
  freshness/review-burn/reading-time/translation/
  link-sample maths; never writes or publishes,
  no document/reader contents stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/product-roadmap-planner.js` (12
  initiative types, 10 product areas, capacity/
  RICE/milestone-burn/dependency/scope-fit/
  horizon maths; never publishes or commits a
  date, no customer data stored),
  `runtime/shell/user-research-planner.js` (12
  study types, 10 segment categories, sessions/
  funnel/margin/coding/incentive maths; never
  recruits, contacts or identifies anyone, no
  personal data stored),
  `runtime/shell/marketing-campaign-planner.js`
  (12 campaign types, 10 channel categories,
  funnel/cost-per-result/pacing/break-even/
  creative/frequency maths; never sends,
  publishes or buys ads, no audience data
  stored) and
  `runtime/shell/sales-pipeline-planner.js` (12
  deal types, 10 stage categories, weighted/
  coverage/conversion/cycle-time/quota-gap/
  activity maths; never contacts anyone, no
  customer data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/customer-support-planner.js`
  (12 support types, 10 channel categories,
  queue-load/first-response/SLA-breach-risk/
  deflection/agent-capacity/backlog-burn/
  satisfaction-margin maths; never sends a
  reply or closes a ticket, no customer data
  stored),
  `runtime/shell/hiring-pipeline-planner.js` (12
  role families, 10 stage categories, funnel/
  time-to-fill/interviewer-load/offer-accept/
  sourcing-mix/capacity maths; never contacts,
  identifies or rejects anyone, counts only),
  `runtime/shell/inventory-warehouse-planner.js`
  (12 item classes, 10 location categories,
  reorder-point/safety-stock/days-of-cover/ABC/
  pick-pack/shrinkage maths; never places an
  order or ships, no supplier data stored) and
  `runtime/shell/quality-assurance-planner.js`
  (12 test types, 10 defect categories,
  coverage/escape-rate/defect-density/
  regression-burn/flaky-rate/release-gate maths;
  distinct from software-release and
  accessibility/security audit planners, never
  ships, signs off or certifies, no customer
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/procurement-vendor-planner.js`
  (12 purchase types, 10 vendor categories,
  total-cost-of-ownership/lead-time-risk/spend-
  concentration/renewal-runway/savings-vs-
  baseline/approval-load maths; distinct from
  inventory-warehouse and small-business, never
  places an order, signs a contract or pays, no
  vendor contacts, account/bank numbers or
  contract terms stored),
  `runtime/shell/pricing-experiment-planner.js`
  (12 pricing models, 10 segment categories,
  margin/elasticity-from-caller-observations/
  break-even-volume/discount-volume/price-
  ladder-gaps/rough sample-size maths; caller
  numbers only, no market-data claim, never sets
  or publishes a price, no customer names,
  negotiated prices or payment data stored),
  `runtime/shell/analytics-experiment-planner.js`
  (12 experiment types, 10 metric categories,
  rough sample-size/power/sequential-look/
  segment-balance/guardrail-drift/runtime maths,
  rough/educational not a significance
  guarantee; distinct from user-research, never
  launches, stops or ships, no user ids,
  personal data or raw event contents stored)
  and `runtime/shell/content-editorial-planner.js`
  (12 content types, 10 channel categories,
  pipeline-throughput/cadence-fit/review-load/
  reuse-ratio/calendar-gaps/effort-reach maths;
  distinct from documentation and marketing-
  campaign, never publishes or sends, no
  secret-shaped draft contents or author contact
  details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/subscription-retention-planner.js`
  (12 plan types, 10 segment categories,
  churn-rate/cohort-survival/rough-lifetime-
  value/save-offer-break-even/dunning-recovery/
  expansion-vs-contraction/trial-conversion
  maths; distinct from sales-pipeline and
  finance/budget, never cancels, charges,
  refunds or contacts, counts only, no customer
  names, contact details, payment data or
  account ids stored),
  `runtime/shell/logistics-delivery-planner.js`
  (12 shipment types, 10 lane categories,
  transit-time/capacity-utilisation/on-time-
  rate/cost-per-unit/consolidation-savings/
  exception-rate maths; distinct from
  moving/relocation and travel itinerary, never
  books, ships or tracks live, no live-tracking
  or map claim, no exact addresses, customer
  names or tracking credentials stored),
  `runtime/shell/employee-onboarding-planner.js`
  (12 role families, 10 stage categories,
  ramp-time/buddy-mentor-load/checklist-
  completion/cohort-capacity/time-to-first-
  output maths; distinct from hiring-pipeline
  pre-offer and classroom, never hires, fires
  or contacts, counts only, no employee names,
  contact, personal/health data or individual
  salaries stored) and
  `runtime/shell/facilities-office-planner.js`
  (12 space types, 10 service categories,
  seat-utilisation/meeting-demand/cleaning-
  maintenance-load/energy-per-seat/move-churn
  maths; distinct from architecture floor
  sketch and home renovation, never books,
  contracts or certifies safety, no exact
  addresses, access codes, security layouts or
  employee names stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/insurance-policy-planner.js`
  (12 policy types, 10 coverage categories,
  premium-annualisation/deductible-break-even/
  coverage-gap/renewal-runway/rough-claim-
  frequency/coverage-per-premium maths;
  arithmetic only, no advice claim, never buys,
  cancels or files a claim, no policy numbers,
  names, addresses, health or payment data
  stored),
  `runtime/shell/real-estate-property-planner.js`
  (12 property types, 10 cost categories,
  mortgage-amortisation/rough-rent-vs-buy/
  rental-yield/maintenance-reserve/vacancy-
  loss/price-per-area maths; caller numbers
  only, no valuation claim, never buys, sells
  or lists, no exact addresses, owner/tenant
  names or account numbers stored),
  `runtime/shell/tax-season-planner.js`
  (12 return types, 10 document categories,
  document-completion/deadline-runway/
  estimated-payment/deduction-total/preparer-
  load/estimated-paid-share maths; explicitly
  not tax advice, counts and caller arithmetic
  only, never files or pays, no tax ids, names,
  addresses, document contents or bank details
  stored) and
  `runtime/shell/loan-debt-planner.js`
  (12 loan types, 10 strategy categories,
  amortisation-summary/avalanche-vs-snowball-
  payoff-order/extra-payment-interest-saved/
  debt-to-income/refinance-break-even/credit-
  utilisation maths; distinct from finance/
  budget and retirement-savings, arithmetic
  only, never borrows, pays or applies, no
  account numbers, names, creditor contacts or
  credentials stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/restaurant-operations-planner.js`
  (12 venue types, 10 cost categories,
  covers-per-service/table-turn-time/food-cost-
  percent/labour-ratio/waste-rate/break-even-
  covers maths; distinct from recipe/meal and
  event planners, arithmetic only, no food-
  safety claim, never orders, books or pays, no
  customer names, payment data, supplier account
  numbers or exact addresses stored),
  `runtime/shell/retail-store-planner.js`
  (12 store types, 10 department categories,
  sales-per-area/conversion-rate/basket-size/
  shrink-rate/stock-turn/staffing-vs-footfall
  maths; distinct from shopping cart and
  inventory-warehouse, never sells, orders or
  pays, no customer names, payment data, exact
  addresses or security details stored),
  `runtime/shell/manufacturing-production-planner.js`
  (12 process types, 10 station categories,
  cycle-time-throughput/OEE-from-caller-rates/
  bottleneck-load/scrap-rework-rate/changeover-
  loss/takt-time maths; distinct from quality-
  assurance planner, arithmetic only, no safety
  claim, never starts machines, orders or ships,
  no trade-secret fields, customer names, exact
  plant addresses or credentials stored) and
  `runtime/shell/farm-agriculture-planner.js`
  (12 crop types, 10 input categories, yield-
  per-area/seed-fertiliser-quantities/
  irrigation-volume/labour-per-area/break-even-
  yield/harvest-window-fit maths; distinct from
  home-scale garden planner, caller arithmetic
  only, no agronomy advice claim, never buys or
  sells, no exact field locations, buyer
  contacts or account numbers stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/construction-project-planner.js`
  (12 project types, 10 trade categories,
  earned-value-variance/crew-load/material-
  quantities/milestone-runway/contingency-
  drawdown/schedule-slip maths; distinct from
  home-renovation and architecture-floor
  planners, caller arithmetic only, no
  engineering claim, never contracts or
  permits, no exact site addresses, client
  names, account numbers or security details
  stored),
  `runtime/shell/hotel-hospitality-planner.js`
  (12 property types, 10 department categories,
  occupancy/revenue-per-available-room/average-
  stay/housekeeping-load/cancellation/break-
  even-occupancy maths; distinct from travel
  itinerary and event planners, never books or
  charges, no guest names, payment data, exact
  addresses or access codes stored),
  `runtime/shell/fleet-transport-planner.js`
  (12 vehicle types, 10 route categories,
  utilisation/cost-per-distance/fuel-per-trip/
  maintenance-runway/driver-hours/downtime
  maths; distinct from vehicle-maintenance and
  logistics-delivery planners, no safety claim,
  never dispatches or drives, no exact
  locations, driver names, plates, VINs or
  credentials stored) and
  `runtime/shell/clinic-operations-planner.js`
  (12 service types, 10 resource categories,
  slot-utilisation/wait-time/room-load/no-show/
  staff-ratio/backlog-clearance maths; distinct
  from health/activity and senior/baby care,
  counts and caller arithmetic only, explicitly
  not medical advice, never diagnoses, treats,
  prescribes or books, no patient names, health
  data, records or insurance numbers stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/accounting-bookkeeping-planner.js`
  (12 entity types, 10 account categories,
  trial-balance/receivables-and-payables-aging/
  close-checklist/reconciliation/month-end-load
  maths; distinct from finance/budget and
  tax-season planners, arithmetic and counts only,
  explicitly not accounting advice, never posts,
  files or pays, no account numbers, names, bank
  details, credentials or transaction contents
  stored),
  `runtime/shell/payroll-operations-planner.js`
  (12 pay types, 10 deduction categories,
  gross-to-net/overtime-premium/pay-period-
  calendar/employer-loading/correction-rate/
  pay-run-load maths; distinct from hiring and
  onboarding planners, caller numbers only, no
  tax-table claim, never pays or files, no
  employee names, bank details, tax ids or
  individual salary records stored),
  `runtime/shell/grant-funding-planner.js`
  (12 funder types, 10 cost categories, budget-
  totals/match-funding/burn-rate/reporting-
  runway/indirect-cost/outcome-rate maths;
  distinct from charity/fundraising planner,
  caller arithmetic only, not financial advice,
  never applies or submits, no applicant names,
  account numbers, unpublished proposal contents
  or credentials stored) and
  `runtime/shell/university-course-planner.js`
  (12 course types, 10 assessment categories,
  credit-load/grading-load/room-utilisation/
  prerequisite-depth/timetable-clash/staff-ratio
  maths; distinct from classroom/teacher and
  study/exam planners, counts and caller
  arithmetic only, not academic advice, never
  enrols, grades or admits, no student names,
  records, grades of individuals or contact
  details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/legal-operations-planner.js`
  (12 matter types, 10 task categories,
  deadline-runway/document-review-load/
  billable-ratio/matter-aging/outside-counsel-
  spend/intake-throughput maths; counts and
  caller arithmetic only, explicitly not legal
  advice, never files or signs, no client
  names, case contents, privileged material,
  account numbers or credentials stored),
  `runtime/shell/museum-exhibition-planner.js`
  (12 exhibition types, 10 gallery categories,
  visitor-throughput/dwell-time/install-load/
  loan-items/ticket-break-even/exhibit-aging
  maths; distinct from event and theatre
  planners, counts and caller arithmetic only,
  never books or charges, no lender names,
  exact storage locations, security details or
  valuation records stored),
  `runtime/shell/childcare-centre-planner.js`
  (12 room types, 10 activity categories,
  staff-ratio/enrolment-capacity/meal-supply/
  waitlist-aging/fee-break-even/attendance
  maths; distinct from baby/child home care
  and classroom planners, counts only, no
  childcare advice claim, never enrols or
  charges, no child names, dates of birth,
  health data, parent contacts or addresses
  stored) and
  `runtime/shell/waste-recycling-planner.js`
  (12 stream types, 10 facility categories,
  diversion/contamination/collection-load/
  cost-per-tonne/capacity-runway/load-aging
  maths; distinct from facilities-office and
  logistics planners, no environmental claim,
  never collects or contracts, no exact
  addresses, customer names, account numbers
  or security details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/salon-barber-planner.js`
  (12 service types, 10 station categories,
  chair-utilisation/throughput/rebooking/
  retail-attach/break-even/booking-aging
  maths; distinct from small-business and
  event planners, counts and caller
  arithmetic only, never books or charges,
  no client names, contact details, payment
  data or health data stored),
  `runtime/shell/gym-operations-planner.js`
  (12 facility types, 10 class categories,
  member-capacity/class-fill/churn/
  equipment-load/break-even/membership-aging
  maths; distinct from fitness/workout
  planner, operations counts only, no
  medical or fitness claim, never enrols or
  charges, no member names, health data,
  payment data or access codes stored),
  `runtime/shell/veterinary-operations-planner.js`
  (12 service types, 10 resource categories,
  slot-utilisation/wait-time/kennel-room-
  load/no-show/supply/backlog-aging maths;
  distinct from pet-care and clinic-
  operations planners, counts only,
  explicitly not veterinary advice, never
  diagnoses, treats, prescribes or books,
  no owner names, animal records, contact
  details or payment data stored) and
  `runtime/shell/airport-operations-planner.js`
  (12 terminal types, 10 resource
  categories, gate-utilisation/turnaround/
  throughput/stand-occupancy/delay-bucket/
  flight-aging maths; distinct from
  aviation flight and fleet-transport
  planners, counts and caller arithmetic
  only, no safety or live-flight claim,
  never dispatches or books, no passenger
  names, exact security details,
  credentials or manifest contents stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/public-transit-operations-planner.js`
  (12 mode types, 10 route categories,
  headway-vehicles/load-factor/on-time/
  cost-per-passenger/frequency-capacity/
  service-aging maths; distinct from
  fleet-transport and travel itinerary
  planners, counts and caller arithmetic
  only, no safety or live-service claim,
  never dispatches or books, no passenger
  names, exact security details or
  credentials stored),
  `runtime/shell/utility-billing-operations-planner.js`
  (12 utility types, 10 account categories,
  bill-arithmetic/arrears-aging/meter-read/
  estimated-actual-variance/collection-load/
  average-bill maths; distinct from
  energy-grid and accounting planners,
  arithmetic only, never bills, charges or
  disconnects, no customer names, addresses,
  account numbers, payment data or meter
  ids stored),
  `runtime/shell/archive-records-planner.js`
  (12 collection types, 10 format
  categories, digitisation-throughput/
  storage-volume/retention-review/
  retrieval-load/preservation-condition/
  accession-aging maths; distinct from
  library/book-club and documentation
  planners, counts and caller arithmetic
  only, never destroys or releases, no
  donor names, exact storage locations,
  security details or restricted contents
  stored) and
  `runtime/shell/marina-boating-operations-planner.js`
  (12 facility types, 10 berth categories,
  berth-occupancy/launch-retrieval/fuel-dock/
  maintenance-backlog/break-even-occupancy/
  berth-aging maths; distinct from marine
  navigation planner, counts and caller
  arithmetic only, no safety or navigation
  claim, never books or charges, no owner
  names, exact security details, payment
  data or vessel registration ids stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/car-dealership-planner.js`
  (12 lot types, 10 department categories,
  inventory-turn/days-supply/test-drive-
  conversion/service-bay-utilisation/
  gross-per-unit/stock-aging maths;
  distinct from retail-store and vehicle-
  maintenance planners, counts and caller
  arithmetic only, never sells or
  finances, no customer names, payment or
  credit data, VINs or exact addresses
  stored),
  `runtime/shell/funeral-services-planner.js`
  (12 service types, 10 facility
  categories, chapel-utilisation/
  arrangement-load/merchandise-attach/
  break-even-services/average-attendance/
  booking-aging maths; distinct from
  event planner, counts only, never books
  or charges, no family names, deceased
  records, contact details, payment data
  or exact addresses stored),
  `runtime/shell/wedding-venue-planner.js`
  (12 venue types, 10 package categories,
  date-occupancy/guest-capacity/catering-
  quantities/break-even-events/enquiry-
  conversion/booking-aging maths;
  distinct from wedding planner (couple
  side) and event planner, counts and
  caller arithmetic only, never books or
  charges, no couple or guest names,
  contact details, payment data or exact
  addresses stored) and
  `runtime/shell/coworking-space-planner.js`
  (12 space types, 10 membership
  categories, desk-office-occupancy/
  meeting-room-utilisation/churn/revenue-
  per-desk/break-even-occupancy/
  membership-aging maths; distinct from
  facilities-office planner (own office),
  counts and caller arithmetic only,
  never leases or charges, no member
  names, payment data, access codes or
  exact addresses stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/parking-operations-planner.js`
  (12 facility types, 10 space categories,
  occupancy/turnover/revenue-per-space/
  permit-casual-mix/break-even-occupancy/
  space-aging maths; distinct from
  facilities-office and fleet planners,
  counts and caller arithmetic only, never
  books, charges or fines, no plate
  numbers, owner names, payment data or
  exact security details stored),
  `runtime/shell/self-storage-planner.js`
  (12 unit types, 10 size categories,
  unit-occupancy/move-churn/revenue-per-
  area/delinquency-aging/break-even-
  occupancy/unit-aging maths; distinct
  from inventory-warehouse planner, counts
  and caller arithmetic only, never
  leases, charges or auctions, no customer
  names, unit contents, access codes,
  payment data or exact addresses stored),
  `runtime/shell/laundry-services-planner.js`
  (12 service types, 10 machine
  categories, machine-utilisation/load-
  throughput/turnaround-time/chemical-
  water-quantities/break-even-loads/
  order-aging maths; distinct from
  retail-store planner, counts and caller
  arithmetic only, never books or charges,
  no environmental claim, no customer
  names, contact details, payment data or
  exact addresses stored) and
  `runtime/shell/car-wash-planner.js`
  (12 wash types, 10 bay categories,
  bay-utilisation/throughput/water-
  chemical-quantities/membership-churn/
  break-even-washes/booking-aging maths;
  distinct from car-dealership planner,
  counts and caller arithmetic only, never
  books or charges, no environmental
  claim, no customer names, plate numbers,
  payment data or exact addresses stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/pharmacy-operations-planner.js`
  (12 service types, 10 station
  categories, queue-throughput/wait-time/
  shelf-stock-cover/counselling-room-
  utilisation/break-even-scripts/queue-
  aging maths; distinct from clinic-
  operations planner, counts and caller
  arithmetic only, explicitly not medical
  or pharmaceutical advice, never
  dispenses, prescribes or advises, no
  patient names, prescription contents,
  health data, insurance numbers or
  payment data stored),
  `runtime/shell/bakery-operations-planner.js`
  (12 product types, 10 station
  categories, oven-utilisation/batch-
  throughput/ingredient-quantities/waste-
  stale-rate/break-even-loaves/order-
  aging maths; distinct from baking/
  fermentation (home) and restaurant-
  operations planners, counts and caller
  arithmetic only, never orders or
  charges, no food-safety claim, no
  customer names, payment data, supplier
  account numbers or exact addresses
  stored),
  `runtime/shell/brewery-operations-planner.js`
  (12 vessel types, 10 process
  categories, tank-utilisation/batch-
  cycle/ingredient-quantities/packaging-
  throughput/break-even-volume/batch-
  aging maths; distinct from
  manufacturing-production planner,
  operations arithmetic only, never brews
  or sells, no customer names, account
  numbers, exact addresses or trade-
  secret fields stored) and
  `runtime/shell/print-shop-planner.js`
  (12 job types, 10 machine categories,
  press-utilisation/job-throughput/paper-
  ink-quantities/turnaround-counts/break-
  even-jobs/job-aging maths; distinct
  from printers/scanners model (device)
  and content-editorial planner, counts
  and caller arithmetic only, never
  prints or charges, no customer names,
  document contents, payment data or
  exact addresses stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/florist-operations-planner.js`
  (12 arrangement types, 10 station
  categories, bench-utilisation/order-
  throughput/stem-flower-quantities/
  waste-rate/break-even-orders/order-
  aging maths; distinct from retail-store
  and wedding-venue planners, counts and
  caller arithmetic only, never orders
  or charges, no customer names,
  recipient addresses, card-message
  contents or payment data stored),
  `runtime/shell/pet-boarding-grooming-planner.js`
  (12 service types, 10 facility
  categories, kennel-occupancy/grooming-
  station-utilisation/booking-throughput/
  supply-quantities/break-even-bookings/
  booking-aging maths; distinct from
  veterinary-operations and pet-care
  planners, counts and caller arithmetic
  only, explicitly not veterinary
  advice, never books or charges, no
  owner names, animal records, contact
  details, payment data or exact
  addresses stored),
  `runtime/shell/auto-repair-shop-planner.js`
  (12 service types, 10 bay categories,
  bay-utilisation/job-throughput/parts-
  quantities/comeback-rework-rate/break-
  even-jobs/job-aging maths; distinct
  from car-dealership and vehicle-
  maintenance planners, counts and
  caller arithmetic only, never repairs
  or charges, no safety claim, no
  customer names, plate or VIN numbers,
  payment data or exact addresses
  stored) and
  `runtime/shell/trades-services-planner.js`
  (12 trade types, 10 job categories,
  crew-utilisation/callout-throughput/
  materials-quantities/first-time-fix-
  rate/break-even-jobs/job-aging maths;
  distinct from construction-project and
  facilities-office planners, counts and
  caller arithmetic only, never
  dispatches or charges, no safety or
  licensing claim, no customer names,
  exact addresses, access codes or
  payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/cleaning-services-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/supply-
  quantities/re-clean-rate/break-even-jobs/
  job-aging maths; distinct from
  facilities-office and trades-services
  planners, counts and caller arithmetic
  only, never books or charges, no
  environmental-certification claim, no
  customer names, exact addresses, access
  codes or payment data stored),
  `runtime/shell/landscaping-services-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/visit-throughput/
  material-quantities/seasonal-load/break-
  even-visits/job-aging maths; distinct
  from garden and farm-agriculture
  planners, counts and caller arithmetic
  only, never books or charges, no
  agronomy or environmental-certification
  claim, no customer names, exact
  addresses, access codes or payment data
  stored),
  `runtime/shell/catering-services-planner.js`
  (12 event types, 10 station categories,
  covers-throughput/food-quantities/staff-
  ratio/waste-rate/break-even-covers/
  booking-aging maths; distinct from
  restaurant-operations and wedding-venue
  planners, counts and caller arithmetic
  only, never books or charges, no
  food-safety claim, no customer or guest
  names, exact addresses, payment data or
  dietary or health data stored) and
  `runtime/shell/photo-studio-planner.js`
  (12 session types, 10 station categories,
  studio-utilisation/session-throughput/
  editing-load/print-quantities/break-even-
  sessions/booking-aging maths; distinct
  from photography-exposure planner and
  gallery model, counts and caller
  arithmetic only, never books or charges,
  no client names, image contents, contact
  details, payment data or exact addresses
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/tutoring-centre-planner.js`
  (12 subject types, 10 tutor categories,
  tutor-utilisation/session-throughput/
  student-tutor-ratio/room-utilisation/
  break-even-sessions/booking-aging maths;
  distinct from classroom/teacher and
  university-course planners, counts and
  caller arithmetic only, never enrols or
  charges, no academic-advice claim, no
  student names, records, individual
  grades, contact details or payment data
  stored),
  `runtime/shell/driving-school-planner.js`
  (12 lesson types, 10 instructor
  categories, instructor-utilisation/
  lesson-throughput/vehicle-load/pass-rate/
  break-even-lessons/booking-aging maths;
  distinct from fleet-transport planner,
  counts and caller arithmetic only, never
  books or charges, no licensing or safety
  claim, no learner names, licence numbers,
  contact details, payment data or exact
  addresses stored),
  `runtime/shell/dance-studio-planner.js`
  (12 class types, 10 instructor
  categories, studio-utilisation/class-
  fill-rate/enrolment-churn/rehearsal-load/
  break-even-classes/enrolment-aging maths;
  distinct from gym-operations and theatre
  planners, counts and caller arithmetic
  only, never enrols or charges, no medical
  claim, no student names, health data,
  contact details or payment data stored)
  and `runtime/shell/martial-arts-dojo-planner.js`
  (12 discipline types, 10 instructor
  categories, mat-utilisation/class-fill-
  rate/grading-load/membership-churn/break-
  even-members/membership-aging maths;
  distinct from gym-operations and sports-
  team planners, counts and caller
  arithmetic only, never enrols or charges,
  no medical or safety claim, no student
  names, health data, contact details or
  payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/music-school-planner.js`
  (12 instrument types, 10 teacher
  categories, teacher-utilisation/lesson-
  throughput/room-utilisation/enrolment-
  churn/break-even-lessons/enrolment-aging
  maths; distinct from music-practice and
  tutoring-centre planners, counts and
  caller arithmetic only, never enrols or
  charges, no student names, records,
  contact details or payment data stored),
  `runtime/shell/aquatic-centre-planner.js`
  (12 pool types, 10 programme categories,
  lane-utilisation/class-fill-rate/
  lifeguard-ratio/chemical-quantities/
  break-even-visits/membership-aging
  maths; distinct from gym-operations
  planner, counts and caller arithmetic
  only, never enrols or charges, no safety
  claim, no member names, health data,
  contact details or payment data stored),
  `runtime/shell/ski-resort-operations-planner.js`
  (12 lift types, 10 department categories,
  lift-utilisation/lift-throughput/piste-
  grooming-load/rental-fleet-utilisation/
  break-even-skier-days/booking-aging
  maths; distinct from hotel-hospitality
  planner, counts and caller arithmetic
  only, never books or charges, no safety
  or weather claim, no guest names,
  payment data or exact security details
  stored) and
  `runtime/shell/bowling-alley-planner.js`
  (12 lane types, 10 league categories,
  lane-utilisation/game-throughput/league-
  fill/supply-quantities/break-even-games/
  booking-aging maths; distinct from
  event-party and sports-team planners,
  counts and caller arithmetic only, never
  books or charges, no customer names,
  contact details or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/golf-course-operations-planner.js`
  (12 course types, 10 department categories,
  tee-time-utilisation/round-throughput/
  maintenance-load/cart-fleet-utilisation/
  break-even-rounds/booking-aging maths;
  distinct from landscaping-services and
  sports-team planners, counts and caller
  arithmetic only, never books or charges,
  no environmental-certification claim, no
  member names, guest names, contact
  details, payment data or exact security
  details stored),
  `runtime/shell/cinema-operations-planner.js`
  (12 screen types, 10 programme categories,
  screen-utilisation/seat-occupancy/
  screening-throughput/concession-attach-
  rate/break-even-admissions/booking-aging
  maths; distinct from film-video-production
  and event-party planners, counts and
  caller arithmetic only, never books or
  charges, no licensing claim, no customer
  names, contact details, payment data or
  exact security details stored),
  `runtime/shell/zoo-aquarium-operations-planner.js`
  (12 habitat types, 10 department
  categories, visitor-throughput/keeper-
  ratio/feed-quantities/enclosure-
  maintenance-load/break-even-visits/
  membership-aging maths; distinct from
  museum-exhibition and veterinary-
  operations planners, counts and caller
  arithmetic only, never books or charges,
  no animal-welfare or veterinary advice,
  no member names, contact details, payment
  data, exact security/storage details or
  animal records stored) and
  `runtime/shell/theme-park-operations-planner.js`
  (12 ride types, 10 department categories,
  ride-throughput/queue-load/staff-ratio/
  maintenance-backlog/break-even-visits/
  booking-aging maths; distinct from
  event-party and hotel-hospitality
  planners, counts and caller arithmetic
  only, never books or charges, no safety
  claim, no guest names, contact details,
  payment data or exact security details
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/ice-rink-operations-planner.js`
  (12 rink types, 10 programme categories,
  ice-time-utilisation/session-throughput/
  resurfacing-load/rental-fleet-utilisation/
  break-even-visits/booking-aging maths;
  distinct from aquatic-centre and ski-
  resort-operations planners, counts and
  caller arithmetic only, never books or
  charges, no safety claim, no customer
  names, payment data or exact security
  details stored),
  `runtime/shell/tennis-club-planner.js`
  (12 court types, 10 programme categories,
  court-utilisation/match-throughput/
  coaching-load/membership-churn/break-
  even-members/booking-aging maths;
  distinct from gym-operations and sports-
  team planners, counts and caller
  arithmetic only, never books or charges,
  no member names, contact details or
  payment data stored),
  `runtime/shell/equestrian-stable-planner.js`
  (12 stable types, 10 service categories,
  stall-occupancy/lesson-throughput/feed-
  bedding-quantities/arena-utilisation/
  break-even-boarders/booking-aging maths;
  distinct from farm-agriculture and pet-
  boarding-grooming planners, counts only,
  never books or charges, no veterinary
  advice, no owner names, animal records,
  contact details, payment data or exact
  addresses stored) and
  `runtime/shell/climbing-gym-planner.js`
  (12 wall types, 10 programme categories,
  wall-utilisation/climber-throughput/
  route-setting-load/rental-gear-
  utilisation/break-even-visits/
  membership-aging maths; distinct from
  gym-operations planner, counts and
  caller arithmetic only, never books or
  charges, no safety claim, no member
  names, health data, payment data or
  exact security details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/yoga-studio-planner.js`
  (12 class types, 10 instructor categories,
  studio-utilisation/class-fill-rate/
  enrolment-churn/workshop-load/break-
  even-classes/enrolment-aging maths;
  distinct from gym-operations and dance-
  studio planners, counts and caller
  arithmetic only, never enrols or charges,
  no health claim, no student names, health
  data, contact details or payment data
  stored),
  `runtime/shell/spa-wellness-planner.js`
  (12 treatment types, 10 room categories,
  room-utilisation/appointment-throughput/
  therapist-load/supply-quantities/break-
  even-appointments/booking-aging maths;
  distinct from salon-barber and clinic-
  operations planners, counts and caller
  arithmetic only, never books or charges,
  no health claim, no client names, health
  data, contact details or payment data
  stored),
  `runtime/shell/escape-room-planner.js`
  (12 room types, 10 theme categories,
  room-utilisation/session-throughput/
  reset-load/success-rate/break-even-
  sessions/booking-aging maths; distinct
  from theme-park-operations and event-
  party planners, counts and caller
  arithmetic only, never books or charges,
  no safety claim, no customer names,
  payment data, exact security details or
  puzzle-solution details stored) and
  `runtime/shell/arcade-operations-planner.js`
  (12 machine types, 10 zone categories,
  machine-utilisation/play-throughput/
  prize-stock-quantities/maintenance-
  backlog/break-even-plays/membership-
  aging maths; distinct from bowling-
  alley and games-library planners, counts
  and caller arithmetic only, never books
  or charges, no customer names, payment
  data or exact security details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/pottery-studio-planner.js`
  (12 class types, 10 station categories,
  wheel-station-utilisation/kiln-load/clay-
  glaze-quantities/enrolment-churn/break-
  even-classes/enrolment-aging maths;
  distinct from drawing/paint model and
  dance-studio planner, counts and caller
  arithmetic only, never enrols or charges,
  no student names, contact details or
  payment data stored),
  `runtime/shell/cooking-school-planner.js`
  (12 class types, 10 station categories,
  station-utilisation/class-throughput/
  ingredient-quantities/waste-rate/break-
  even-classes/enrolment-aging maths;
  distinct from catering-services and
  recipe/meal planners, counts and caller
  arithmetic only, never enrols or charges,
  no food-safety claim, no student names,
  dietary or health data of individuals,
  contact details or payment data stored),
  `runtime/shell/language-school-planner.js`
  (12 course types, 10 teacher categories,
  teacher-utilisation/class-fill-rate/
  enrolment-churn/room-utilisation/break-
  even-classes/enrolment-aging maths;
  distinct from language-learning model
  and tutoring-centre planner, counts and
  caller arithmetic only, never enrols or
  charges, no student names, records,
  contact details or payment data stored)
  and `runtime/shell/coding-bootcamp-planner.js`
  (12 track types, 10 instructor categories,
  instructor-utilisation/cohort-throughput/
  project-review-load/completion-rate/
  break-even-cohorts/enrolment-aging maths;
  distinct from university-course and game-
  development planners, counts and caller
  arithmetic only, never enrols or charges,
  no employment-outcome claim, no student
  names, records, contact details or
  payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/tattoo-studio-planner.js`
  (12 style types, 10 station categories,
  station-utilisation/appointment-throughput/
  supply-quantities/artist-load/break-even-
  appointments/booking-aging maths; distinct
  from salon-barber and spa-wellness planners,
  counts and caller arithmetic only, never
  books or charges, no health claim, no client
  names, health data, contact details, payment
  data or design contents stored),
  `runtime/shell/dental-practice-planner.js`
  (12 service types, 10 surgery categories,
  chair-utilisation/appointment-throughput/
  recall-backlog/supply-quantities/break-even-
  appointments/booking-aging maths; distinct
  from clinic-operations planner, counts only,
  explicitly not dental or medical advice,
  never treats, prescribes or books, no
  patient names, health or dental records,
  contact details, payment or insurance data
  stored),
  `runtime/shell/physiotherapy-clinic-planner.js`
  (12 service types, 10 room categories,
  room-utilisation/appointment-throughput/
  therapist-load/equipment-load/break-even-
  appointments/booking-aging maths; distinct
  from clinic-operations and spa-wellness
  planners, counts only, explicitly not
  medical advice, never treats, prescribes or
  books, no patient names, health records,
  contact details, payment or insurance data
  stored) and
  `runtime/shell/optician-practice-planner.js`
  (12 service types, 10 station categories,
  testing-room-utilisation/appointment-
  throughput/frame-lens-stock-cover/lab-job-
  backlog/break-even-appointments/booking-
  aging maths; distinct from clinic-operations
  and retail-store planners, counts only,
  explicitly not medical advice, never
  prescribes or books, no patient names,
  prescription contents, health records,
  contact details or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/locksmith-services-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/callout-throughput/
  parts-quantities/response-time-buckets/
  break-even-jobs/job-aging maths; distinct
  from trades-services planner, counts
  only, not security advice, never
  dispatches or charges, no customer
  names, exact addresses, access codes,
  key codes or payment data stored),
  `runtime/shell/pest-control-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/visit-throughput/
  treatment-quantities/re-visit-rate/
  break-even-visits/job-aging maths;
  distinct from cleaning-services and
  landscaping-services planners, counts
  only, no health or environmental claim,
  never books or charges, no customer
  names, exact addresses, access codes or
  payment data stored),
  `runtime/shell/pool-maintenance-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/visit-throughput/
  chemical-quantities/equipment-backlog/
  break-even-visits/job-aging maths;
  distinct from aquatic-centre and
  cleaning-services planners, counts
  only, caller numbers only, not dosing
  advice, no safety claim, never books
  or charges, no customer names, exact
  addresses, access codes or payment
  data stored) and
  `runtime/shell/window-cleaning-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/supply-
  quantities/re-clean-rate/break-even-
  jobs/job-aging maths; distinct from
  cleaning-services planner, counts only,
  no safety claim, never books or
  or charges, no customer names, exact
  addresses, access codes or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/removals-company-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/
  vehicle-material-quantities/damage-
  claim-rate/break-even-jobs/job-aging
  maths; distinct from moving-relocation
  and logistics-delivery planners, counts
  only, never books or charges, no
  customer names, exact addresses,
  access codes, inventory contents or
  payment data stored),
  `runtime/shell/courier-delivery-planner.js`
  (12 service types, 10 rider categories,
  rider-utilisation/drop-throughput/
  on-time-buckets/failed-delivery-rate/
  break-even-drops/parcel-aging maths;
  distinct from logistics-delivery
  planner, counts only, no live-tracking
  claim, never dispatches or charges, no
  customer names, exact addresses,
  parcel contents, tracking credentials
  or payment data stored),
  `runtime/shell/taxi-fleet-planner.js`
  (12 vehicle types, 10 driver categories,
  vehicle-utilisation/trip-throughput/
  dead-mile-ratio/wait-time-buckets/
  break-even-trips/booking-aging maths;
  distinct from fleet-transport and
  public-transit planners, counts only,
  never dispatches or charges, no
  passenger or driver names, exact
  locations, plate numbers or payment
  data stored) and
  `runtime/shell/equipment-rental-planner.js`
  (12 equipment types, 10 depot
  categories, fleet-utilisation/rental-
  throughput/maintenance-backlog/damage-
  rate/break-even-rentals/rental-aging
  maths; distinct from inventory-
  warehouse and self-storage planners,
  counts only, no safety claim, never
  rents or charges, no customer names,
  exact addresses, payment data or
  security details stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/security-services-planner.js`
  (12 service types, 10 officer
  categories, officer-utilisation/
  patrol-shift-throughput/incident-rate/
  response-time-buckets/break-even-
  shifts/contract-aging maths; distinct
  from facilities-office planner, counts
  only, no security-outcome claim, never
  dispatches or charges, no client
  names, exact addresses, access codes,
  patrol routes or payment data stored),
  `runtime/shell/solar-installation-planner.js`
  (12 system types, 10 crew categories,
  crew-utilisation/install-throughput/
  panel-inverter-quantities/generation-
  estimate/break-even-installs/job-aging
  maths; distinct from energy-grid and
  trades-services planners, counts only,
  caller yield numbers only, no safety or
  generation guarantee, never installs
  or charges, no customer names, exact
  addresses, account numbers or payment
  data stored),
  `runtime/shell/roofing-services-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/
  material-quantities/rework-rate/break-
  even-jobs/job-aging maths; distinct
  from construction-project and trades-
  services planners, counts only, no
  safety claim, never books or charges,
  no customer names, exact addresses,
  access codes or payment data stored)
  and
  `runtime/shell/painting-decorating-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/paint-
  quantities/rework-rate/break-even-
  jobs/job-aging maths; distinct from
  home-renovation and trades-services
  planners, counts only, never books or
  charges, no customer names, exact
  addresses, access codes or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/flooring-services-
  planner.js` (12 service types, 10 crew
  categories, crew-utilisation/job-
  throughput/material-quantities/rework-
  rate/break-even-jobs/job-aging maths;
  distinct from home-renovation and trades-
  services planners, counts only, never
  books or charges, no customer names, exact
  addresses, access codes or payment data
  stored),
  `runtime/shell/kitchen-bathroom-fitting-
  planner.js` (12 project types, 10 crew
  categories, crew-utilisation/job-
  throughput/unit-fixture-quantities/snag-
  rework-rate/break-even-jobs/job-aging
  maths; distinct from construction-project
  and trades-services planners, counts only,
  no safety claim, never books or charges,
  no customer names, exact addresses, access
  codes or payment data stored),
  `runtime/shell/fencing-services-
  planner.js` (12 fence types, 10 crew
  categories, crew-utilisation/job-
  throughput/post-panel-quantities/rework-
  rate/break-even-jobs/job-aging maths;
  distinct from landscaping-services and
  trades-services planners, counts only,
  never books or charges, no customer names,
  exact addresses, access codes or payment
  data stored),
  and
  `runtime/shell/tree-surgery-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/waste-
  volume-quantities/re-visit-rate/break-
  even-jobs/job-aging maths; distinct from
  landscaping-services planner, counts only,
  no safety or environmental claim, never
  books or charges, no customer names, exact
  addresses, access codes or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/driveway-paving-planner.js`
  (12 surface types, 10 crew categories,
  crew-utilisation/job-throughput/material-
  quantities/rework-rate/break-even-jobs/
  job-aging maths; distinct from
  construction-project and landscaping-
  services planners, counts only, never books
  or charges, no customer names, exact
  addresses, access codes or payment data
  stored),
  `runtime/shell/windows-doors-fitting-
  planner.js` (12 product types, 10 crew
  categories, crew-utilisation/job-
  throughput/unit-quantities/snag-rework-
  rate/break-even-jobs/job-aging maths;
  distinct from kitchen-bathroom-fitting and
  trades-services planners, counts only, no
  compliance claim, never books or charges,
  no customer names, exact addresses, access
  codes or payment data stored),
  `runtime/shell/garage-door-services-
  planner.js` (12 door types, 10 crew
  categories, crew-utilisation/job-
  throughput/parts-quantities/callout-rate/
  break-even-jobs/job-aging maths; distinct
  from locksmith-services and trades-services
  planners, counts only, no safety claim,
  never books or charges, no customer names,
  exact addresses, access codes or payment
  data stored),
  and
  `runtime/shell/chimney-sweeping-planner.js`
  (12 service types, 10 crew categories,
  crew-utilisation/job-throughput/supply-
  quantities/re-visit-rate/break-even-jobs/
  job-aging maths; distinct from cleaning-
  services and trades-services planners,
  counts only, no safety claim, never books
  or charges, no customer names, exact
  addresses, access codes or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/plastering-services-
  planner.js` (12 service types, 10 crew
  categories, crew-utilisation/job-
  throughput/material-quantities/rework-
  rate/break-even-jobs/job-aging maths;
  distinct from painting-decorating and
  trades-services planners, counts only,
  never books or charges, no customer
  names, exact addresses, access codes or
  payment data stored),
  `runtime/shell/tiling-services-
  planner.js` (12 service types, 10 crew
  categories, crew-utilisation/job-
  throughput/tile-quantities/rework-rate/
  break-even-jobs/job-aging maths; distinct
  from flooring-services and kitchen-
  bathroom-fitting planners, counts only,
  never books or charges, no customer
  names, exact addresses, access codes or
  payment data stored),
  `runtime/shell/carpentry-joinery-
  planner.js` (12 service types, 10 crew
  categories, crew-utilisation/job-
  throughput/timber-quantities/rework-
  rate/break-even-jobs/job-aging maths;
  distinct from woodworking-project and
  trades-services planners, counts only,
  no safety claim, never books or charges,
  no customer names, exact addresses,
  access codes or payment data stored),
  and
  `runtime/shell/handyman-services-
  planner.js` (12 service types, 10 crew
  categories, crew-utilisation/job-
  throughput/parts-quantities/re-visit-
  rate/break-even-jobs/job-aging maths;
  distinct from trades-services planner,
  counts only, no safety claim, never
  books or charges, no customer names,
  exact addresses, access codes or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/appliance-repair-
  planner.js` (12 appliance types, 10
  technician categories, technician-
  utilisation/job-throughput/parts-
  quantities/first-time-fix-rate/break-
  even-jobs/job-aging maths; distinct from
  trades-services and handyman-services
  planners, counts only, no safety claim,
  never repairs or charges, no customer
  names, exact addresses, access codes,
  payment data or appliance serial
  numbers stored),
  `runtime/shell/computer-repair-shop-
  planner.js` (12 service types, 10
  technician categories, bench-
  utilisation/job-throughput/parts-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from
  system-monitor and package-manager
  models, counts only, never repairs or
  charges, no customer names, device
  contents, passwords or credentials,
  payment data or exact addresses
  stored),
  `runtime/shell/phone-repair-shop-
  planner.js` (12 service types, 10
  technician categories, bench-
  utilisation/job-throughput/parts-
  quantities/same-day-rate/break-even-
  jobs/job-aging maths; distinct from
  computer-repair-shop planner, counts
  only, never repairs or charges, no
  customer names, device contents,
  passcodes or credentials, IMEI or
  serial numbers or payment data stored),
  and
  `runtime/shell/bicycle-repair-shop-
  planner.js` (12 service types, 10
  mechanic categories, stand-utilisation/
  job-throughput/parts-quantities/
  turnaround-rate/break-even-jobs/job-
  aging maths; distinct from retail-store
  and vehicle-maintenance planners, counts
  only, no safety claim, never repairs or
  charges, no customer names, contact
  details, payment data or frame serial
  numbers stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/watch-clock-repair-
  planner.js` (12 service types, 10
  technician categories, bench-
  utilisation/job-throughput/parts-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from
  retail-store planner, counts only, never
  repairs, charges or gives valuation
  advice, no customer names, contact
  details, payment data, item serial
  numbers or exact security details
  stored),
  `runtime/shell/shoe-repair-planner.js`
  (12 service types, 10 bench categories,
  bench-utilisation/job-throughput/
  material-quantities/turnaround-rate/
  break-even-jobs/job-aging maths;
  distinct from retail-store planner,
  counts only, never repairs or charges,
  no customer names, contact details or
  payment data stored),
  `runtime/shell/tailoring-alterations-
  planner.js` (12 service types, 10 tailor
  categories, tailor-utilisation/job-
  throughput/fabric-notions-quantities/
  fitting-load/break-even-jobs/job-aging
  maths; distinct from sewing-pattern
  planner, counts only, never books or
  charges, no customer names, body
  measurements of individuals, contact
  details or payment data stored),
  and
  `runtime/shell/jewellery-repair-
  planner.js` (12 service types, 10 bench
  categories, bench-utilisation/job-
  throughput/materials-quantities/
  turnaround-rate/break-even-jobs/job-
  aging maths; distinct from retail-store
  planner, counts only, never repairs,
  charges or gives valuation advice, no
  customer names, contact details,
  payment data, exact security details or
  item valuation records stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/instrument-repair-
  planner.js` (12 service types, 10
  technician categories, bench-
  utilisation/job-throughput/parts-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from
  music-school and retail-store planners,
  counts only, never repairs, charges or
  gives valuation advice, no customer
  names, contact details, payment data or
  item serial numbers stored),
  `runtime/shell/furniture-restoration-
  planner.js` (12 service types, 10
  workshop categories, bench-
  utilisation/job-throughput/materials-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from
  carpentry-joinery planner, counts only,
  never restores, charges or gives
  valuation advice, no customer names,
  exact addresses, contact details,
  payment data or item valuation records
  stored),
  `runtime/shell/antique-restoration-
  planner.js` (12 service types, 10
  workshop categories, bench-
  utilisation/job-throughput/materials-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from
  museum-exhibition and archive-records
  planners, counts only, never restores,
  charges or gives valuation or
  authentication advice, no customer
  names, contact details, payment data,
  exact security details or valuation or
  provenance records stored),
  and
  `runtime/shell/bookbinding-restoration-
  planner.js` (12 service types, 10
  bindery categories, bench-utilisation/
  job-throughput/materials-quantities/
  turnaround-rate/break-even-jobs/job-
  aging maths; distinct from archive-
  records and print-shop planners, counts
  only, never restores, charges or gives
  valuation advice, no customer names,
  contact details, payment data or
  document contents stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/photo-restoration-
  planner.js` (12 service types, 10 studio
  categories, workstation-utilisation/job-
  throughput/print-material-
  quantities/turnaround-rate/break-even-
  jobs/job-aging maths; distinct from photo-
  studio and archive-records planners,
  counts only, never restores or charges, no
  customer names, image contents, contact
  details or payment data stored),
  `runtime/shell/art-framing-planner.js` (12
  service types, 10 workshop categories,
  bench-utilisation/job-throughput/moulding-
  glass-quantities/turnaround-rate/break-
  even-jobs/job-aging maths; distinct from
  retail-store planner, counts only, never
  frames, charges or gives valuation advice,
  no customer names, contact details,
  payment data or artwork valuation records
  stored),
  `runtime/shell/sign-making-planner.js` (12
  sign types, 10 workshop categories, bench-
  utilisation/job-throughput/material-
  quantities/install-load/break-even-
  jobs/job-aging maths; distinct from print-
  shop planner, counts only, never makes,
  installs or charges, no customer names,
  exact addresses, contact details, payment
  data or artwork/logo contents stored),
  and `runtime/shell/apparel-printing-
  planner.js` (12 garment types, 10 print
  categories, press-utilisation/job-
  throughput/ink-thread-quantities/misprint-
  rate/break-even-jobs/job-aging maths;
  distinct from print-shop and tailoring-
  alterations planners, counts only, never
  prints or charges, no customer names,
  contact details, payment data or design
  contents stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/embroidery-studio-
  planner.js` (12 garment types, 10 machine
  categories, machine-utilisation/job-
  throughput/thread-quantities/mis-stitch-
  rate/break-even-jobs/job-aging maths;
  distinct from apparel-printing and
  tailoring-alterations planners, counts
  only, never stitches or charges, no
  customer names, contact details, payment
  data or design contents stored),
  `runtime/shell/laser-engraving-
  planner.js` (12 material types, 10
  machine categories, machine-
  utilisation/job-throughput/material-
  quantities/rework-rate/break-even-jobs/
  job-aging maths; distinct from CNC/laser
  cutter and sign-making planners, counts
  only, never engraves, charges or
  certifies safety, no safety claim or
  machine control, no customer names,
  contact details, payment data or design
  contents stored),
  `runtime/shell/printing-3d-service-
  planner.js` (12 material types, 10
  printer categories, printer-
  utilisation/job-throughput/filament-
  resin-quantities/failure-rate/break-even-
  jobs/job-aging maths; distinct from print
  slicer and manufacturing-production
  planners, counts only, never prints or
  charges, no G-code or machine control,
  no customer names, contact details,
  payment data or model/design contents
  stored), and
  `runtime/shell/sticker-label-printing-
  planner.js` (12 product types, 10 press
  categories, press-utilisation/job-
  throughput/material-quantities/misprint-
  rate/break-even-jobs/job-aging maths;
  distinct from print-shop and apparel-
  printing planners, counts only, never
  prints or charges, no customer names,
  contact details, payment data or design
  contents stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/promotional-products-
  planner.js` (12 product types, 10
  decoration categories, station-
  utilisation/job-throughput/blank-ink-
  quantities/misprint-rate/break-even-
  jobs/job-aging maths; distinct from
  apparel-printing and sticker/label-
  printing planners, counts only, never
  prints or charges, no customer names,
  contact details, payment data or
  design/logo contents stored),
  `runtime/shell/packaging-services-
  planner.js` (12 service types, 10 line
  categories, line-utilisation/job-
  throughput/carton-film-quantities/
  damage-rate/break-even-jobs/job-aging
  maths; distinct from inventory-
  warehouse and logistics-delivery
  planners, counts only, never packs or
  charges, no customer names, exact
  addresses, product contents or payment
  data stored),
  `runtime/shell/translation-agency-
  planner.js` (12 language-pair types, 10
  service categories, translator-
  utilisation/word-throughput/revision-
  load/turnaround-counts/break-even-jobs/
  job-aging maths; distinct from
  translator/dictionary model and
  language-school planner, counts only,
  no translation-quality claim, never
  translates or charges, no customer
  names, document contents, contact
  details or payment data stored), and
  `runtime/shell/transcription-service-
  planner.js` (12 service types, 10
  transcriber categories, transcriber-
  utilisation/audio-minute-throughput/
  accuracy-check-load/turnaround-counts/
  break-even-jobs/job-aging maths;
  distinct from voice-recorder model,
  counts only, never transcribes or
  charges, no customer names,
  audio/transcript contents, contact
  details or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/proofreading-agency-
  planner.js` (12 service types, 10 editor
  categories, editor-utilisation/word-
  throughput/revision-load/turnaround-
  counts/break-even-jobs/job-aging maths;
  distinct from content-editorial and
  documentation planners, counts only,
  document text never stored, never edits
  or charges, no customer names, document
  contents, contact details or payment
  data stored),
  `runtime/shell/market-research-agency-
  planner.js` (12 study types, 10 analyst
  categories, analyst-utilisation/
  respondent-throughput/coding-load/
  report-load/break-even-studies/study-
  aging maths; distinct from user-research
  planner, counts only, never recruits,
  contacts or charges, no participant
  names/data, transcripts, recordings,
  customer names or payment data stored),
  `runtime/shell/recruitment-agency-
  planner.js` (12 sector types, 10
  consultant categories, consultant-
  utilisation/placement-throughput/
  shortlist-load/fill-rate/break-even-
  placements/vacancy-aging maths; distinct
  from hiring-pipeline planner, counts
  only, never contacts, identifies,
  charges or background-checks, no
  candidate names, resumes, contact
  details, demographic/health data, client
  names or payment data stored), and
  `runtime/shell/travel-agency-planner.js`
  (12 trip types, 10 consultant
  categories, consultant-utilisation/
  booking-throughput/itinerary-load/
  amendment-rate/break-even-bookings/
  booking-aging maths; distinct from
  travel itinerary and hotel-hospitality
  planners, counts only, no live fare or
  availability claim, never books or
  charges, no traveller names, passport/
  document numbers, contact details,
  payment data or exact itineraries
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/estate-agency-
  planner.js` (12 property types, 10
  negotiator categories, negotiator-
  utilisation/viewing-throughput/listing-
  load/sale-agreed-rate/break-even-sales/
  listing-aging maths; distinct from
  real-estate-property planner, counts
  only, no valuation claim, never lists,
  sells or charges, no seller/buyer
  names, exact addresses, contact details
  or payment data stored),
  `runtime/shell/letting-agency-
  planner.js` (12 property types, 10
  manager categories, manager-
  utilisation/tenancy-throughput/
  maintenance-ticket-load/arrears-aging-
  buckets/break-even-tenancies/tenancy-
  aging maths; distinct from real-estate-
  property and estate-agency planners,
  counts only, never lets or charges, no
  tenant/landlord names, exact addresses,
  contact details or payment/bank data
  stored),
  `runtime/shell/mortgage-brokerage-
  planner.js` (12 case types, 10 adviser
  categories, adviser-utilisation/case-
  throughput/document-check-load/
  completion-rate/break-even-cases/case-
  aging maths; distinct from loan-debt
  planner, counts only, not financial or
  mortgage advice, never advises, applies
  or charges, no client names, income or
  financial records, account numbers,
  contact details or payment data
  stored), and
  `runtime/shell/insurance-brokerage-
  planner.js` (12 policy types, 10 broker
  categories, broker-utilisation/quote-
  throughput/renewal-load/claim-support-
  load/break-even-policies/renewal-aging
  maths; distinct from insurance-policy
  planner, counts only, not insurance
  advice, never advises, sells or
  charges, no client names, policy
  numbers, health data, contact details
  or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/conveyancing-practice-
  planner.js` (12 case types, 10
  conveyancer categories, conveyancer-
  utilisation/case-throughput/document-
  check-load/completion-rate/break-even-
  cases/case-aging maths; distinct from
  legal-operations and estate-agency
  planners, counts only, not legal
  advice, never advises, files or
  charges, no client names, exact
  addresses, case contents, account
  numbers, contact details or payment
  data stored),
  `runtime/shell/surveying-practice-
  planner.js` (12 survey types, 10
  surveyor categories, surveyor-
  utilisation/survey-throughput/report-
  load/turnaround-rate/break-even-
  surveys/job-aging maths; distinct from
  real-estate-property planner, counts
  only, no valuation or survey-advice
  claim, never surveys or charges, no
  client names, exact addresses, contact
  details, payment data or report
  contents stored),
  `runtime/shell/architecture-practice-
  planner.js` (12 project types, 10
  architect categories, architect-
  utilisation/project-throughput/
  drawing-package-load/revision-load/
  break-even-projects/project-aging
  maths; distinct from architecture
  floor and construction-project
  planners, counts only, no engineering
  or compliance claim, never designs,
  submits or charges, no client names,
  exact addresses, contact details,
  payment data or design contents
  stored), and
  `runtime/shell/interior-design-studio-
  planner.js` (12 project types, 10
  designer categories, designer-
  utilisation/project-throughput/
  sourcing-load/install-load/break-even-
  projects/project-aging maths; distinct
  from interior room designer, counts
  only, never designs or charges, no
  client names, exact addresses, contact
  details or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/audit-practice-
  planner.js` (12 engagement types, 10
  auditor categories, auditor-
  utilisation/engagement-throughput/
  evidence-check-load/review-load/break-
  even-engagements/engagement-aging
  maths; distinct from accounting-
  bookkeeping planner, counts only, not
  audit or accounting advice, never
  audits, signs off or charges, no
  client names, financial records,
  account numbers, contact details or
  payment data stored),
  `runtime/shell/tax-advisory-practice-
  planner.js` (12 case types, 10 adviser
  categories, adviser-utilisation/case-
  throughput/document-check-load/
  filing-deadline-load/break-even-cases/
  case-aging maths; distinct from tax-
  season planner, counts only, not tax
  advice, never advises, files or
  charges, no client names, tax ids,
  financial records, contact details or
  payment data stored),
  `runtime/shell/financial-planning-
  practice-planner.js` (12 case types,
  10 planner categories, planner-
  utilisation/case-throughput/review-
  load/document-check-load/break-even-
  cases/case-aging maths; distinct from
  retirement-savings and loan-debt
  planners, counts only, not financial
  advice, never advises, invests or
  charges, no client names, financial
  records, account numbers, contact
  details or payment data stored), and
  `runtime/shell/insolvency-practice-
  planner.js` (12 case types, 10
  practitioner categories, practitioner-
  utilisation/case-throughput/creditor-
  claim-load/asset-realisation-load/
  break-even-cases/case-aging maths;
  distinct from legal-operations and
  accounting-bookkeeping planners,
  counts only, not legal or financial
  advice, never advises, files or
  charges, no client or creditor names,
  financial records, account numbers,
  contact details or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/actuarial-practice-planner.js`
  (12 case types, 10 actuary categories,
  actuary-utilisation/case-throughput/data-
  check-load/review-load/break-even-cases/case-
  aging
  maths; distinct from insurance-brokerage and
  financial-planning-practice planners, counts
  only, not actuarial, financial or insurance
  advice, never advises, certifies, signs off or
  charges, no client-name,
  member/policy-identifier, financial-record,
  contact or payment data stored),
  `runtime/shell/compliance-consultancy-planner.js`
  (12 case types, 10 consultant categories,
  consultant-utilisation/case-
  throughput/document-check-load/review-
  load/break-even-cases/case-aging
  maths; distinct from legal-operations and
  audit-practice planners, counts only, not
  legal, regulatory or compliance advice or
  certification, never advises, certifies,
  attests or charges, no client-name,
  case/evidence-content, access-credential,
  contact or payment data stored),
  `runtime/shell/management-consultancy-planner.js`
  (12 engagement types, 10 consultant
  categories,
  consultant-utilisation/engagement-
  throughput/data-check-load/review-load/break-
  even-engagements/engagement-aging
  maths; distinct from small-business and
  project planners, counts only, not business,
  financial or legal advice, no outcome
  guaranteed, never advises, implements or
  charges, no client-name,
  strategy/document-content, financial-record,
  contact or payment data stored),
  `runtime/shell/human-resources-consultancy-planner.js`
  (12 case types, 10 consultant categories,
  consultant-utilisation/case-throughput/document-
  check-load/review-load/break-even-cases/case-
  aging
  maths; distinct from hiring-pipeline,
  employee-onboarding and payroll-operations
  planners, counts only, not employment, legal
  or HR advice, never advises, hires,
  disciplines or charges, no
  client/employee-name, personnel-record,
  contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/information-technology-consultancy-planner.js`
  (12 engagement types, 10 consultant categories,
  consultant-utilisation/engagement-throughput/
  document-check-load/review-load/break-even-
  engagements/engagement-aging maths; distinct
  from software-release, computer-repair-shop and
  security-audit planners, counts only, not
  information-technology, security or legal
  advice, no implementation or outcome
  guaranteed, never advises, implements, accesses
  or charges, no client-name,
  system/network-detail, credential/access-code,
  contact or payment data stored),
  `runtime/shell/cybersecurity-consultancy-planner.js`
  (12 assessment-support case types, 10 consultant
  categories, consultant-utilisation/case-
  throughput/document-check-load/review-load/
  break-even-cases/case-aging maths; distinct
  from security-audit, security-services and
  compliance-consultancy planners, counts only,
  not security, legal or compliance advice or
  certification, no testing or exploitation,
  never advises, tests, exploits, accesses,
  certifies or charges, no client-name,
  vulnerability/finding-content,
  credential/access-code, network-detail, contact
  or payment data stored),
  `runtime/shell/engineering-consultancy-planner.js`
  (12 project/case types, 10 engineer categories,
  engineer-utilisation/case-throughput/document-
  check-load/review-load/break-even-cases/case-
  aging maths; distinct from
  architecture-practice, surveying-practice and
  construction-project planners, counts only, not
  engineering, design, safety or compliance
  advice, never advises, designs, certifies, signs
  off or charges, no client-name, site-address,
  drawing/calculation-content, contact or payment
  data stored),
  `runtime/shell/environmental-consultancy-planner.js`
  (12 assessment-support case types, 10 consultant
  categories, consultant-utilisation/case-
  throughput/document-check-load/review-load/
  break-even-cases/case-aging maths; distinct
  from waste-recycling and
  compliance-consultancy planners, counts only,
  not environmental, legal or compliance advice,
  no impact determination, never advises,
  assesses, certifies or charges, no client-name,
  site-address/location, sampling/report-content,
  contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/brand-consultancy-planner.js`
  (12 engagement types, 10 consultant categories,
  consultant-utilisation/engagement-throughput/
  document-check-load/review-load/break-even-
  engagements/engagement-aging maths; distinct
  from marketing-campaign and content-editorial
  planners, counts only, not branding, marketing
  or legal advice, no outcome guaranteed, never
  advises, designs, publishes, launches or
  charges, no client-name,
  brand/strategy/document-content,
  audience/customer-data, contact or payment data
  stored),
  `runtime/shell/public-relations-agency-planner.js`
  (12 campaign/case types, 10 practitioner
  categories, practitioner-utilisation/case-
  throughput/document-check-load/review-load/break-
  even-cases/case-aging maths; distinct from
  marketing-campaign and content-editorial
  planners, counts only, not public-relations,
  legal or reputation advice, no placement or
  outcome guaranteed, never advises, publishes,
  places or charges, no client-name,
  release/statement-content,
  journalist/contact-list, contact or payment data
  stored),
  `runtime/shell/data-analytics-consultancy-planner.js`
  (12 engagement types, 10 analyst categories,
  analyst-utilisation/engagement-throughput/data-
  check-load/review-load/break-even-engagements/
  engagement-aging maths; distinct from
  analytics-experiment and pricing-experiment
  planners, counts only, not data, statistical or
  business advice, no insight or outcome
  guaranteed, never advises, analyses, accesses
  or charges, no client-name,
  dataset/record-content, credential/access-code,
  contact or payment data stored),
  `runtime/shell/energy-consultancy-planner.js`
  (12 assessment-support case types, 10 consultant
  categories, consultant-utilisation/case-
  throughput/document-check-load/review-load/break-
  even-cases/case-aging maths; distinct from
  energy-grid, solar-installation,
  utility-billing-operations and
  environmental-consultancy planners, counts
  only, not energy, engineering, financial or
  compliance advice, no savings or generation
  guaranteed, never advises, designs, installs,
  certifies or charges, no client-name,
  site-address, meter/account-identifier,
  usage-record, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/design-agency-planner.js`
  (12 project types, 10 designer categories,
  designer-utilisation/project-throughput/
  document-check-load/review-load/break-even-
  projects/project-aging maths; distinct from
  brand-consultancy, interior-design-studio and
  art-framing planners, counts only, not design,
  legal or accessibility advice, no outcome
  guaranteed, never advises, designs, publishes,
  launches or charges, no client-name,
  design/artwork/document-content,
  audience/customer-data, contact or payment data
  stored),
  `runtime/shell/web-design-agency-planner.js`
  (12 project types, 10 practitioner categories,
  practitioner-utilisation/project-throughput/
  document-check-load/review-load/break-even-
  projects/project-aging maths; distinct from
  design-agency, software-release and
  information-technology-consultancy planners,
  counts only, not web, accessibility, security or
  legal advice, no build, host, launch or outcome
  guaranteed, never advises, designs, builds,
  hosts, launches, accesses or charges, no
  client-name, site/domain/account-identifier,
  credential/access-code, content/analytics-data,
  contact or payment data stored),
  `runtime/shell/software-consultancy-planner.js`
  (12 engagement types, 10 consultant categories,
  consultant-utilisation/engagement-throughput/
  document-check-load/review-load/break-even-
  engagements/engagement-aging maths; distinct
  from information-technology-consultancy,
  software-release and data-analytics-consultancy
  planners, counts only, not software, security or
  legal advice, no implementation or outcome
  guaranteed, never advises, implements, accesses,
  deploys or charges, no client-name,
  codebase/system/network-detail,
  credential/access-code, contact or payment data
  stored),
  `runtime/shell/advertising-agency-planner.js`
  (12 campaign types, 10 practitioner categories,
  practitioner-utilisation/campaign-throughput/
  document-check-load/review-load/break-even-
  campaigns/campaign-aging maths; distinct from
  marketing-campaign, brand-consultancy and
  public-relations-agency planners, counts only,
  not advertising, marketing or legal advice, no
  placement or performance guaranteed, never
  advises, creates, places, publishes, launches or
  charges, no client-name, creative/copy-content,
  audience/customer-data, media-account-
  identifier, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/social-media-agency-planner.js`
  (12 campaign types, 10 practitioner categories,
  practitioner-utilisation/campaign-
  throughput/document-check-load/review-
  load/break-even-campaigns/campaign-aging maths;
  distinct from marketing-campaign, advertising-
  agency and public-relations-agency planners,
  counts only, not social-media, marketing or
  legal advice, no reach, engagement or outcome
  guaranteed, never advises, creates, posts,
  publishes, launches, accesses or charges, no
  client-name, account-handle/identifier,
  credential/access-code, post/message-content,
  audience/customer-data, contact or payment data
  stored),
  `runtime/shell/search-engine-optimisation-agency-planner.js`
  (12 engagement types, 10 practitioner
  categories, practitioner-utilisation/engagement-
  throughput/document-check-load/review-
  load/break-even-engagements/engagement-aging
  maths; distinct from web-design-agency, data-
  analytics-consultancy and marketing-campaign
  planners, counts only, not SEO, marketing or
  legal advice, no ranking, traffic or outcome
  guaranteed, never advises, optimises, publishes,
  accesses or charges, no client-name,
  site/domain/account-identifier,
  credential/access-code, analytics/search-data,
  contact or payment data stored),
  `runtime/shell/content-agency-planner.js`
  (12 project types, 10 practitioner categories,
  practitioner-utilisation/project-
  throughput/document-check-load/review-
  load/break-even-projects/project-aging maths;
  distinct from content-editorial, proofreading-
  agency and translation-agency planners, counts
  only, not content, marketing or legal advice, no
  publication or outcome guaranteed, never
  advises, writes, edits, publishes, launches or
  charges, no client-name,
  manuscript/copy/document-content,
  audience/customer-data, contact or payment data
  stored),
  `runtime/shell/video-production-agency-planner.js`
  (12 project types, 10 practitioner categories,
  practitioner-utilisation/project-
  throughput/document-check-load/review-
  load/break-even-projects/project-aging maths;
  distinct from film-video-production, podcast-
  production and advertising-agency planners,
  counts only, not production, legal or safety
  advice, no delivery or outcome guaranteed, never
  advises, films, edits, publishes, launches or
  charges, no client/performer-name,
  footage/script/document-content, location-
  address, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/event-management-agency-planner.js`
  (12 event types, 10 practitioner categories,
  practitioner-utilisation/event-throughput/
  document-check-load/review-load/break-even-
  events/event-aging maths; distinct from
  event-party, conference, wedding-venue and
  theatre-production planners, counts only, not
  event, legal or safety advice, no attendance,
  delivery or outcome guaranteed, never advises,
  organises, books, publishes, launches or charges,
  no client/guest-name, venue-address,
  guest/contact-list, access-code, contact or
  payment data stored),
  `runtime/shell/talent-agency-planner.js`
  (12 engagement types, 10 practitioner
  categories, practitioner-utilisation/engagement-
  throughput/document-check-load/review-load/break-
  even-engagements/engagement-aging maths; distinct
  from recruitment-agency, music-band-tour and
  theatre-production planners, counts only, not
  talent, employment or legal advice, no booking or
  outcome guaranteed, never advises, represents,
  books, contracts or charges, no
  client/performer-name, contract/document-content,
  contact-list, contact or payment data stored),
  `runtime/shell/modelling-agency-planner.js`
  (12 service types, 10 practitioner categories,
  practitioner-utilisation/service-throughput/
  document-check-load/review-load/break-even-
  services/service-aging maths; distinct from
  talent-agency, photo-studio and advertising-
  agency planners, counts only, not modelling,
  employment, legal or safeguarding advice, no
  booking or outcome guaranteed, never advises,
  represents, books, contracts or charges, no
  client/model-name, image/portfolio-content,
  body-measurement, contact-list, contact or
  payment data stored),
  `runtime/shell/influencer-marketing-agency-planner.js`
  (12 campaign types, 10 practitioner categories,
  practitioner-utilisation/campaign-throughput/
  document-check-load/review-load/break-even-
  campaigns/campaign-aging maths; distinct from
  social-media-agency, advertising-agency and
  marketing-campaign planners, counts only, not
  influencer, marketing or legal advice, no reach,
  engagement or sales guaranteed, never advises,
  creates, posts, publishes, launches, accesses or
  charges, no client/creator-name, account-
  handle/identifier, credential/access-code,
  post/message-content, audience/customer-data,
  contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/casting-agency-planner.js`
  (12 engagement types, 10 practitioner
  categories, practitioner-utilisation/engagement-
  throughput/document-check-load/review-load/break-
  even-engagements/engagement-aging maths; distinct
  from talent-agency, modelling-agency, film-video-
  production and theatre-production planners, counts
  only, not casting, employment, legal or
  safeguarding advice, no booking or outcome
  guaranteed, never advises, casts, books, contracts
  or charges, no client/performer-name, headshot/
  showreel/document-content, contact-list, contact
  or payment data stored),
  `runtime/shell/literary-agency-planner.js`
  (12 service types, 10 practitioner categories,
  practitioner-utilisation/service-throughput/
  document-check-load/review-load/break-even-
  services/service-aging maths; distinct from
  content-agency, content-editorial and
  proofreading-agency planners, counts only, not
  literary, publishing or legal advice, no
  publication or outcome guaranteed, never advises,
  represents, submits, contracts, publishes or
  charges, no client/author-name, manuscript/
  proposal/contract-content, contact-list, contact
  or payment data stored),
  `runtime/shell/music-agency-planner.js`
  (12 engagement types, 10 practitioner
  categories, practitioner-utilisation/engagement-
  throughput/document-check-load/review-load/break-
  even-engagements/engagement-aging maths; distinct
  from talent-agency, music-band-tour, music-school
  and podcast-production planners, counts only, not
  music, employment or legal advice, no booking,
  release or outcome guaranteed, never advises,
  represents, books, contracts, releases, publishes
  or charges, no client/artist-name, recording/
  lyric/contract-content, contact-list, contact or
  payment data stored),
  `runtime/shell/sports-agency-planner.js`
  (12 engagement types, 10 practitioner
  categories, practitioner-utilisation/engagement-
  throughput/document-check-load/review-load/break-
  even-engagements/engagement-aging maths; distinct
  from talent-agency, sports-team and gym-operations
  planners, counts only, not sports, employment,
  legal or medical advice, no contract, performance
  or outcome guaranteed, never advises, represents,
  books, contracts or charges, no client/athlete-
  name, contract/medical/performance-record,
  contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/voiceover-agency-planner.js` (12
  engagement types, 10 practitioner categories,
  practitioner-utilisation/engagement-
  throughput/document-check-load/review-load/break-
  even-engagements/engagement-aging maths; distinct
  from talent-agency, casting-agency and podcast-
  production planners, counts only, not voiceover,
  employment or legal advice, no booking or outcome
  guaranteed, never advises, represents, books,
  contracts, records or charges, no
  client/performer-name, script/recording/document-
  content, contact-list, contact or payment data
  stored),
  `runtime/shell/photography-agency-planner.js` (12
  service types, 10 practitioner categories,
  practitioner-utilisation/service-
  throughput/document-check-load/review-load/break-
  even-services/service-aging maths; distinct from
  photo-studio, photography-exposure and modelling-
  agency planners, counts only, not photography,
  legal or safeguarding advice, no booking or
  outcome guaranteed, never advises, books, shoots,
  edits, publishes or charges, no client/model-name,
  image/portfolio-content, location-address,
  contact-list, contact or payment data stored),
  `runtime/shell/illustration-agency-planner.js` (12
  service types, 10 practitioner categories,
  practitioner-utilisation/service-
  throughput/document-check-load/review-load/break-
  even-services/service-aging maths; distinct from
  design-agency, art-framing and content-agency
  planners, counts only, not illustration, design or
  legal advice, no commission, publication or
  outcome guaranteed, never advises, commissions,
  draws, publishes, launches or charges, no
  client/artist-name, artwork/portfolio/document-
  content, contact-list, contact or payment data
  stored),
  `runtime/shell/animation-studio-planner.js` (12
  project types, 10 practitioner categories,
  practitioner-utilisation/project-
  throughput/document-check-load/review-load/break-
  even-projects/project-aging maths; distinct from
  drawing-animation, video-production-agency, film-
  video-production and game-development planners,
  counts only, not animation, production or legal
  advice, no delivery or outcome guaranteed, never
  advises, animates, edits, publishes, launches or
  charges, no client/artist-name,
  artwork/footage/script/document-content, contact-
  list, contact or payment data stored),
  `runtime/shell/audio-production-studio-planner.js` (12
  project types, 10 practitioner categories, practitioner-
  utilisation/project-throughput/document-check-load/review-
  load/break-even-projects/project-aging maths; distinct
  from audio-editor, podcast-production, music-agency and
  voiceover-agency planners, counts only, not audio,
  production or legal advice, no delivery or outcome
  guaranteed, never advises, records, mixes, masters,
  publishes, releases or charges, no client/artist-name,
  recording/script/document-content, contact-list, contact
  or payment data stored),
  `runtime/shell/podcast-agency-planner.js` (12 engagement
  types, 10 practitioner categories, practitioner-
  utilisation/engagement-throughput/document-check-
  load/review-load/break-even-engagements/engagement-aging
  maths; distinct from podcast-production, content-agency
  and advertising-agency planners, counts only, not podcast,
  marketing or legal advice, no audience, sponsorship or
  outcome guaranteed, never advises, represents, books,
  records, publishes, launches or charges, no
  client/host/guest-name, recording/script/document-content,
  audience/customer, contact-list, contact or payment data
  stored),
  `runtime/shell/publishing-house-planner.js` (12 service
  types, 10 practitioner categories, practitioner-
  utilisation/service-throughput/document-check-load/review-
  load/break-even-services/service-aging maths; distinct
  from literary-agency, content-editorial and content-agency
  planners, counts only, not publishing, editorial or legal
  advice, no publication, sales or outcome guaranteed, never
  advises, acquires, edits, publishes, launches, contracts
  or charges, no client/author-name,
  manuscript/proposal/contract-content, sales/customer,
  contact-list, contact or payment data stored),
  `runtime/shell/record-label-planner.js` (12 project types,
  10 practitioner categories, practitioner-
  utilisation/project-throughput/document-check-load/review-
  load/break-even-projects/project-aging maths; distinct
  from music-agency, music-band-tour and audio-production-
  studio planners, counts only, not music, business or legal
  advice, no release, sales or outcome guaranteed, never
  advises, signs, records, releases, publishes, contracts or
  charges, no client/artist-name, recording/lyric/contract-
  content, sales/audience, contact-list, contact or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/film-studio-planner.js` (12 project types, 10
  practitioner categories,
  practitioner-utilisation/project-
  throughput/document-check-load/review-load/break-even-
  projects/project-aging
  maths; distinct from film-video-production,
  video-production-agency, animation-studio and casting-agency
  planners, counts only, not film, production, legal or safety
  advice, no release, delivery or outcome guaranteed, never
  advises, films, edits, publishes, releases, contracts or
  charges, no client/performer-name,
  footage/script/document-content, location-address, contact-list,
  contact or payment data stored),
  `runtime/shell/theatre-company-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from theatre-production, talent-agency,
  casting-agency and event-management-agency planners, counts
  only, not theatre, production, legal or safety advice, no
  performance, audience or outcome guaranteed, never advises,
  casts, rehearses, performs, publishes, contracts or charges, no
  client/performer-name, script/document-content, venue-address,
  audience/customer, contact-list, contact or payment data
  stored),
  `runtime/shell/dance-company-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from dance-studio, theatre-company and
  talent-agency planners, counts only, not dance, production,
  legal, medical or safety advice, no performance, audience or
  outcome guaranteed, never advises, casts, rehearses, performs,
  publishes, contracts or charges, no client/dancer-name,
  choreography/document-content, venue-address, audience/customer,
  contact-list, contact or payment data stored),
  `runtime/shell/opera-company-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from theatre-company, music-agency and
  music-band-tour planners, counts only, not opera, music,
  production, legal or safety advice, no performance, audience or
  outcome guaranteed, never advises, casts, rehearses, performs,
  publishes, contracts or charges, no client/performer-name,
  score/script/document-content, venue-address, audience/customer,
  contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/orchestra-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from opera-company, music-agency, music-band-tour and music-school
  planners, counts only, not orchestra, music, production, legal or safety
  advice, no performance, audience or outcome guaranteed, never
  advises, casts, rehearses, performs, publishes, contracts or charges,
  no client/performer-name, score/document-content, venue-address, audience/customer, contact-list, contact or payment data
  stored),
  `runtime/shell/choir-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from opera-company, orchestra and music-school
  planners, counts only, not choir, music, production, legal or safety
  advice, no performance, audience or outcome guaranteed, never
  advises, auditions, rehearses, performs, publishes, contracts or charges,
  no client/singer-name, score/document-content, venue-address, audience/customer, contact-list, contact or payment data
  stored),
  `runtime/shell/ballet-company-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from dance-company, dance-studio and theatre-company
  planners, counts only, not ballet, dance, production, legal, medical or safety
  advice, no performance, audience or outcome guaranteed, never
  advises, casts, rehearses, performs, publishes, contracts or charges,
  no client/dancer-name, choreography/document-content, venue-address, audience/customer, contact-list, contact or payment data
  stored),
  `runtime/shell/circus-company-planner.js` (12 production types,
  10 practitioner categories,
  practitioner-utilisation/production-
  throughput/document-check-load/review-load/break-even-
  productions/production-aging
  maths; distinct from theatre-company, event-management-agency and theme-park-operations
  planners, counts only, not circus, production, legal, animal-welfare or safety
  advice, no performance, audience or outcome guaranteed, never
  advises, casts, rehearses, performs, publishes, contracts or charges,
  no client/performer-name, routine/document-content, venue-address, audience/customer, contact-list, contact or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/theatre-venue-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  theatre-company, theatre-production, event-management-agency and
  wedding-venue planners, counts only, not theatre, venue, legal or
  safety advice, no booking, audience or outcome guaranteed, never
  advises, books, performs, publishes, contracts or charges, no
  client/performer-name, script/document-content, venue-address,
  audience/customer, access-code, contact-list, contact or payment
  data stored),
  `runtime/shell/concert-venue-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  theatre-venue, music-band-tour, music-agency and event-management-
  agency planners, counts only, not concert, venue, legal or safety
  advice, no booking, audience or outcome guaranteed, never advises,
  books, performs, publishes, contracts or charges, no
  client/performer-name, setlist/document-content, venue-address,
  audience/customer, access-code, contact-list, contact or payment
  data stored),
  `runtime/shell/music-festival-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  concert-venue, music-band-tour and event-management-agency
  planners, counts only, not festival, music, legal or safety
  advice, no attendance, lineup or outcome guaranteed, never
  advises, books, performs, publishes, launches, contracts or
  charges, no client/performer-name, lineup/document-content, site-
  address, audience/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/arts-festival-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  music-festival, museum-exhibition, theatre-company and event-
  management-agency planners, counts only, not arts, festival, legal
  or safety advice, no attendance, exhibition or outcome guaranteed,
  never advises, books, exhibits, performs, publishes, launches,
  contracts or charges, no client/artist-name, artwork/document-
  content, site-address, audience/customer, access-code, contact-
  list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/comedy-venue-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  theatre-venue, concert-venue and event-management-agency
  planners, counts only, not comedy, venue, legal or safety
  advice, no booking, audience or outcome guaranteed, never
  advises, books, performs, publishes, contracts or charges, no
  client/performer-name, script/document-content, venue-address,
  audience/customer, access-code, contact-list, contact or payment
  data stored),
  `runtime/shell/nightclub-planner.js` (12 event/service
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  concert-venue, comedy-venue and event-management-agency
  planners, counts only, not nightclub, venue, legal, safety or
  alcohol-licensing advice, no attendance or outcome guaranteed,
  never advises, books, performs, publishes, contracts or charges,
  no client/performer-name, setlist/document-content, venue-
  address, audience/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/arena-venue-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  concert-venue, theatre-venue, sports-team and event-management-
  agency planners, counts only, not arena, venue, legal or safety
  advice, no booking, audience or outcome guaranteed, never
  advises, books, performs, publishes, contracts or charges, no
  client/performer-name, event/document-content, venue-address,
  audience/customer, access-code, contact-list, contact or payment
  data stored),
  `runtime/shell/stadium-venue-planner.js` (12 event/production
  types, 10 practitioner categories, practitioner-
  utilisation/production-throughput/document-check-load/review-
  load/break-even-productions/production-aging maths; distinct from
  arena-venue, sports-team, concert-venue and event-management-
  agency planners, counts only, not stadium, venue, legal or safety
  advice, no booking, audience or outcome guaranteed, never
  advises, books, performs, publishes, contracts or charges, no
  client/performer-name, event/document-content, venue-address,
  audience/customer, access-code, contact-list, contact or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/conference-centre-planner.js` (12 event/service types,
  10 practitioner categories, practitioner-utilisation/event-
  throughput/document-check-load/review-load/break-even-events/event-
  aging maths; distinct from conference, event-management-agency, hotel-
  hospitality and coworking-space planners, counts only, not conference,
  venue, legal or safety advice, no booking, attendance or outcome
  guaranteed, never advises, books, hosts, publishes, contracts or
  charges, no client/speaker-name, programme/document-content, venue-
  address, attendee/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/exhibition-centre-planner.js` (12 event/service types,
  10 practitioner categories, practitioner-utilisation/event-
  throughput/document-check-load/review-load/break-even-events/event-
  aging maths; distinct from museum-exhibition, conference-centre and
  event-management-agency planners, counts only, not exhibition, venue,
  legal or safety advice, no booking, attendance or outcome guaranteed,
  never advises, books, exhibits, hosts, publishes, contracts or
  charges, no client/exhibitor-name, exhibit/document-content, venue-
  address, visitor/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/art-gallery-planner.js` (12 exhibition/service types,
  10 practitioner categories, practitioner-utilisation/exhibition-
  throughput/document-check-load/review-load/break-even-
  exhibitions/exhibition-aging maths; distinct from museum-exhibition,
  arts-festival, art-framing and illustration-agency planners, counts
  only, not art, gallery, valuation, legal or safety advice, no
  exhibition, sales or outcome guaranteed, never advises, exhibits,
  sells, values, publishes, contracts or charges, no client/artist-name,
  artwork/document-content, gallery-address, visitor/customer, access-
  code, contact-list, contact or payment data stored),
  `runtime/shell/community-hall-planner.js` (12 event/service types, 10
  practitioner categories, practitioner-utilisation/event-
  throughput/document-check-load/review-load/break-even-events/event-
  aging maths; distinct from conference-centre, wedding-venue, event-
  management-agency and coworking-space planners, counts only, not
  community, venue, legal or safety advice, no booking, attendance or
  outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges, no client/organiser-name, event/document-content, hall-
  address, attendee/customer, access-code, contact-list, contact or
  payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/botanical-garden-planner.js` (12 event/service types,
  10 practitioner categories, practitioner-utilisation/event-
  throughput/document-check-load/review-load/break-even-events/event-
  aging maths; distinct from garden, landscaping-services, museum-
  exhibition
  and zoo-aquarium-operations planners, counts only, not botanical,
  gardening, environmental, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  exhibits, publishes, contracts or charges, no client/organiser-name,
  collection/document-content, garden-address, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/aquarium-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-
  load/break-even-events/event-aging
  maths; distinct from aquarium, zoo-aquarium-operations and
  veterinary-operations planners, counts only, not aquarium,
  animal-welfare, veterinary, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  exhibits, publishes, contracts or charges, no client/organiser-name,
  animal/collection/document-content, venue-address, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/planetarium-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-
  load/break-even-events/event-aging
  maths; distinct from astronomy-planetarium, museum-exhibition and
  space-mission planners, counts only, not astronomy, planetarium, legal
  or safety advice, no booking, attendance or outcome guaranteed, never
  advises, books, hosts, exhibits, publishes, contracts or charges, no
  client/organiser-name, show/document-content, venue-address,
  visitor/customer, access-code, contact-list, contact or payment data
  stored),
  `runtime/shell/science-museum-planner.js` (12 exhibition/service
  types, 10 practitioner categories, practitioner-utilisation/exhibition-
  throughput/document-check-load/review-load/break-even-
  exhibitions/exhibition-aging maths; distinct from museum-exhibition,
  planetarium, art-gallery and
  arts-festival planners, counts only, not science, museum, legal or
  safety advice, no exhibition, attendance or outcome guaranteed, never
  advises, books, exhibits, hosts, publishes, contracts or charges, no
  client/organiser-name, exhibit/document-content, museum-address,
  visitor/customer, access-code, contact-list, contact or payment
  data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/public-library-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from library-book-club, archive-records and
  community-hall planners, counts only, not library, education, legal or
  safety advice, no booking, attendance or outcome guaranteed, never
  advises, books, hosts, lends, publishes, contracts or charges, no
  client/member-name, borrowing/collection/document-content,
  library-address, visitor/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/archive-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from archive-records, public-library and
  museum-exhibition planners, counts only, not archive, records, legal or
  safety advice, no booking, access or outcome guaranteed, never advises,
  books, hosts, grants access, publishes, contracts or charges, no
  client/researcher-name, archive/record/document-content, venue-address,
  visitor/customer, access-code, contact-list, contact or payment data
  stored),
  `runtime/shell/historic-house-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from museum-exhibition, wedding-venue, community-hall
  and art-gallery planners, counts only, not heritage, venue, legal or
  safety advice, no booking, attendance or outcome guaranteed, never
  advises, books, hosts, exhibits, publishes, contracts or charges, no
  client/organiser-name, collection/document-content, house-address,
  visitor/customer, access-code, contact-list, contact or payment data
  stored),
  `runtime/shell/castle-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from historic-house, wedding-venue,
  event-management-agency and community-hall planners, counts only, not
  castle, heritage, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts, exhibits, publishes,
  contracts or charges, no client/organiser-name,
  collection/document-content, castle-address, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/observatory-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from planetarium, astronomy-planetarium,
  science-museum and space-mission planners, counts only, not astronomy,
  observatory, legal or safety advice, no booking, attendance or outcome
  guaranteed, never advises, books, hosts, exhibits, publishes,
  contracts or charges, no client/organiser-name,
  observation/show/document-content, venue-address, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/zoo-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from zoo-aquarium-operations, aquarium-venue and
  veterinary-operations planners, counts only, not zoo, animal-welfare,
  veterinary, legal or safety advice, no booking, attendance or outcome
  guaranteed, never advises, books, hosts, exhibits, publishes,
  contracts or charges, no client/organiser-name,
  animal/collection/document-content, venue-address, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/wildlife-park-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from zoo-venue, zoo-aquarium-operations,
  nature-reserve and veterinary-operations planners, counts only, not
  wildlife, animal-welfare, veterinary, environmental, legal or safety
  advice, no booking, attendance or outcome guaranteed, never advises,
  books, hosts, exhibits, publishes, contracts or charges, no
  client/organiser-name, animal/collection/document-content,
  park-address, visitor/customer, access-code, contact-list, contact or
  payment data stored),
  `runtime/shell/nature-reserve-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from botanical-garden, wildlife-park,
  environmental-consultancy and landscaping-services planners, counts
  only, not nature, environmental, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  exhibits, publishes, contracts or charges, no client/organiser-name,
  habitat/collection/document-content, reserve-address/location,
  visitor/customer, access-code, contact-list, contact or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/national-park-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from nature-reserve, wildlife-park, botanical-garden
  and environmental-consultancy planners, counts only, not
  national-park, environmental, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  exhibits, publishes, contracts or charges, no client/organiser-name,
  habitat/collection/document-content, park-address/location,
  visitor/customer, access-code, contact-list, contact or payment data
  stored),
  `runtime/shell/country-park-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, nature-reserve, community-hall and
  landscaping-services planners, counts only, not country-park,
  environmental, legal or safety advice, no booking, attendance or
  outcome guaranteed, never advises, books, hosts, exhibits, publishes,
  contracts or charges, no client/organiser-name,
  habitat/collection/document-content, park-address/location,
  visitor/customer, access-code, contact-list, contact or payment data
  stored),
  `runtime/shell/beach-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wedding-venue, event-management-agency,
  aquatic-centre and marina-boating-operations planners, counts only,
  not beach, venue, environmental, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, beach-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/marina-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from marina-boating-operations, beach-venue,
  wedding-venue and event-management-agency planners, counts only, not
  marina, venue, boating, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts, berths, publishes,
  contracts or charges, no client/organiser-name,
  vessel/event/document-content, marina-address/location,
  visitor/customer, access-code, contact-list, contact or payment data
  stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/harbour-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from marina-venue, marina-boating-operations,
  beach-venue and event-management-agency planners, counts only, not
  harbour, venue, boating, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts, berths,
  publishes, contracts or charges, no client/organiser-name,
  vessel/event/document-content, harbour-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/pier-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, harbour-venue, wedding-venue and
  event-management-agency planners, counts only, not
  pier, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, pier-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/lighthouse-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from historic-house, beach-venue, pier-venue and
  event-management-agency planners, counts only, not
  lighthouse, heritage, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts, exhibits,
  publishes, contracts or charges, no client/organiser-name,
  collection/document-content, lighthouse-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/island-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, national-park, wedding-venue and
  event-management-agency planners, counts only, not
  island, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, island-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/mountain-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, country-park, wedding-venue and
  event-management-agency planners, counts only, not
  mountain, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, mountain-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/forest-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, nature-reserve, wedding-venue and
  event-management-agency planners, counts only, not
  forest, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, forest-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/lake-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, marina-venue, wedding-venue and
  event-management-agency planners, counts only, not
  lake, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, lake-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/river-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lake-venue, harbour-venue, wedding-venue and
  event-management-agency planners, counts only, not
  river, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, river-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/desert-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, country-park, wedding-venue and
  event-management-agency planners, counts only, not
  desert, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, desert-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cave-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, nature-reserve, wedding-venue and
  event-management-agency planners, counts only, not
  cave, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, cave-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/waterfall-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from river-venue, lake-venue, national-park and
  event-management-agency planners, counts only, not
  waterfall, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, waterfall-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cliff-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, mountain-venue, wedding-venue and
  event-management-agency planners, counts only, not
  cliff, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, cliff-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/canyon-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, desert-venue, cliff-venue and
  event-management-agency planners, counts only, not
  canyon, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, canyon-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/glacier-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from mountain-venue, national-park, ski-resort-operations and
  event-management-agency planners, counts only, not
  glacier, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, glacier-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/volcano-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, mountain-venue, geology-earth and
  event-management-agency planners, counts only, not
  volcano, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, volcano-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/valley-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from mountain-venue, forest-venue, wedding-venue and
  event-management-agency planners, counts only, not
  valley, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, valley-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/plateau-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from mountain-venue, valley-venue, national-park and
  event-management-agency planners, counts only, not
  plateau, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, plateau-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/fjord-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from harbour-venue, lake-venue, national-park and
  event-management-agency planners, counts only, not
  fjord, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, fjord-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/lagoon-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, lake-venue, island-venue and
  event-management-agency planners, counts only, not
  lagoon, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, lagoon-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/reef-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, island-venue, aquarium-venue and
  event-management-agency planners, counts only, not
  reef, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, reef-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/bay-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, harbour-venue, lagoon-venue and
  event-management-agency planners, counts only, not
  bay, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, bay-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/gulf-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from bay-venue, island-venue, national-park and
  event-management-agency planners, counts only, not
  gulf, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, gulf-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/strait-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from harbour-venue, fjord-venue, island-venue and
  event-management-agency planners, counts only, not
  strait, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, strait-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/peninsula-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, island-venue, cliff-venue and
  event-management-agency planners, counts only, not
  peninsula, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, peninsula-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/cape-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from peninsula-venue, cliff-venue, lighthouse-venue and
  event-management-agency planners, counts only, not
  cape, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, cape-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/delta-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from river-venue, estuary-venue, national-park and
  event-management-agency planners, counts only, not
  delta, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, delta-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/estuary-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from river-venue, harbour-venue, delta-venue and
  event-management-agency planners, counts only, not
  estuary, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, estuary-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/wetland-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from nature-reserve, lagoon-venue, estuary-venue and
  event-management-agency planners, counts only, not
  wetland, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, wetland-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/marsh-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wetland-venue, estuary-venue, nature-reserve and
  event-management-agency planners, counts only, not
  marsh, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, marsh-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/moorland-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from national-park, country-park, heathland-venue and
  event-management-agency planners, counts only, not
  moorland, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, moorland-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/heathland-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from moorland-venue, nature-reserve, country-park and
  event-management-agency planners, counts only, not
  heathland, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, heathland-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/grassland-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from country-park, nature-reserve, heathland-venue and
  event-management-agency planners, counts only, not
  grassland, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, grassland-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/woodland-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from forest-venue, nature-reserve, country-park and
  event-management-agency planners, counts only, not
  woodland, venue, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, woodland-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/orchard-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from farm-agriculture, botanical-garden, wedding-venue and
  event-management-agency planners, counts only, not
  orchard, venue, agricultural, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, orchard-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/vineyard-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from orchard-venue, farm-agriculture, brewery-operations and
  event-management-agency planners, counts only, not
  vineyard, venue, agricultural, alcohol-licensing, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, vineyard-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/farm-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from farm-agriculture, orchard-venue, wedding-venue and
  event-management-agency planners, counts only, not
  farm, venue, agricultural, animal-welfare, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, farm-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/barn-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from farm-venue, wedding-venue, event-management-agency and
  community-hall planners, counts only, not
  barn, venue, agricultural, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, barn-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/garden-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden, botanical-garden, wedding-venue and
  event-management-agency planners, counts only, not
  garden, venue, gardening, environmental, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, garden-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/rooftop-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wedding-venue, event-management-agency, hotel-hospitality and
  coworking-space planners, counts only, not
  rooftop, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, rooftop-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/terrace-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from rooftop-venue, garden-venue, wedding-venue and
  event-management-agency planners, counts only, not
  terrace, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, terrace-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/courtyard-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden-venue, terrace-venue, wedding-venue and event-management-agency planners, counts only, not
  courtyard, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, courtyard-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/conservatory-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden-venue, botanical-garden, wedding-venue and event-management-agency planners, counts only, not
  conservatory, venue, gardening, environmental, legal or safety advice,
  no booking, attendance or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, conservatory-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/ballroom-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wedding-venue, hotel-hospitality, event-management-agency and community-hall planners, counts only, not
  ballroom, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, ballroom-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/banquet-hall-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from ballroom-venue, wedding-venue, catering-services and event-management-agency planners, counts only, not
  banquet, venue, food-safety, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts, caters,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, hall-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/pavilion-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden-venue, conservatory-venue, wedding-venue and
  event-management-agency planners, counts only, not
  pavilion, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, pavilion-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/gazebo-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden-venue, pavilion-venue, wedding-venue and
  event-management-agency planners, counts only, not
  gazebo, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, gazebo-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/marquee-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wedding-venue, event-management-agency, community-hall and
  garden-venue planners, counts only, not
  marquee, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts, erects,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, marquee-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hotel-hospitality, wedding-venue and
  event-management-agency planners, counts only, not
  lodge, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, lodge-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cabin-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, hotel-hospitality, wedding-venue and
  event-management-agency planners, counts only, not
  cabin, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, cabin-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/chalet-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cabin-venue, lodge-venue, ski-resort-operations and
  event-management-agency planners, counts only, not
  chalet, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, chalet-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cottage-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cabin-venue, historic-house, wedding-venue and
  event-management-agency planners, counts only, not
  cottage, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, cottage-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/villa-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cottage-venue, hotel-hospitality, wedding-venue and
  event-management-agency planners, counts only, not
  villa, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, villa-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/manor-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from historic-house, villa-venue, wedding-venue and
  event-management-agency planners, counts only, not
  manor, venue, heritage, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, manor-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/mansion-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from manor-venue, villa-venue, wedding-venue and
  event-management-agency planners, counts only, not
  mansion, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, mansion-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/penthouse-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from rooftop-venue, hotel-hospitality, wedding-venue and
  event-management-agency planners, counts only, not
  penthouse, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, penthouse-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/loft-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from penthouse-venue, coworking-space, wedding-venue and
  event-management-agency planners, counts only, not
  loft, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, loft-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/warehouse-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inventory-warehouse, loft-venue, event-management-agency and
  coworking-space planners, counts only, not
  warehouse, venue, legal or safety advice, no booking, attendance
  or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, warehouse-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/factory-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from manufacturing-production, warehouse-venue and
  event-management-agency planners, counts only, not
  factory, venue, industrial, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, factory-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/mill-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from factory-venue, historic-house, wedding-venue and
  event-management-agency planners, counts only, not
  mill, venue, heritage, legal or safety advice, no booking,
  attendance or outcome guaranteed, never advises, books, hosts,
  publishes, contracts or charges, no client/organiser-name,
  event/document-content, mill-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/brewery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from brewery-operations, vineyard-venue, wedding-venue and
  event-management-agency planners, counts only, not
  brewery, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books,
  hosts, brews, publishes, contracts or charges, no
  client/organiser-name,
  event/document-content, brewery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/distillery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from brewery-venue, brewery-operations, wedding-venue and event-management-agency planners, counts only, not
  distillery, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books,
  hosts, distills, publishes, contracts or charges, no
  client/organiser-name,
  event/document-content, distillery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/winery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from vineyard-venue, brewery-venue, wedding-venue and event-management-agency planners, counts only, not
  winery, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books,
  hosts, ferments, publishes, contracts or charges, no
  client/organiser-name,
  event/document-content, winery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cidery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from orchard-venue, brewery-venue, winery-venue and event-management-agency planners, counts only, not
  cidery, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books,
  hosts, ferments, publishes, contracts or charges, no
  client/organiser-name,
  event/document-content, cidery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/meadery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from brewery-venue, winery-venue, cidery-venue and event-management-agency planners, counts only, not
  meadery, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books,
  hosts, ferments, publishes, contracts or charges, no
  client/organiser-name,
  event/document-content, meadery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/bakery-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from bakery-operations, cafe-venue, wedding-venue and event-management-agency planners, counts only, not
  bakery, venue, food-safety, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, bakes, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, bakery-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cafe-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from bakery-venue, restaurant-operations, brewing-coffee and event-management-agency planners, counts only, not
  cafe, venue, food-safety, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, cafe-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/restaurant-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from restaurant-operations, cafe-venue, banquet-hall and event-management-agency planners, counts only, not
  restaurant, venue, food-safety, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, caters, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, restaurant-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored) and
  `runtime/shell/pub-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from brewery-venue, nightclub, wedding-venue and event-management-agency planners, counts only, not
  pub, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, pub-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/bar-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from pub-venue, nightclub, cocktail-mocktail and event-management-agency planners, counts only, not
  bar, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, bar-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cocktail-bar-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from bar-venue, cocktail-mocktail, nightclub and event-management-agency planners, counts only, not
  cocktail-bar, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, mixes, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, cocktail-bar-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/wine-bar-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from winery-venue, bar-venue, restaurant-venue and event-management-agency planners, counts only, not
  wine-bar, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, wine-bar-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/beer-garden-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from pub-venue, brewery-venue, garden-venue and event-management-agency planners, counts only, not
  beer-garden, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, beer-garden-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/tavern-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from pub-venue, bar-venue, historic-house and event-management-agency planners, counts only, not
  tavern, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, tavern-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/inn-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hotel-hospitality, tavern-venue, wedding-venue and event-management-agency planners, counts only, not
  inn, venue, alcohol-licensing, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, inn-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/guesthouse-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inn-venue, hotel-hospitality, cottage-venue and event-management-agency planners, counts only, not
  guesthouse, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, guesthouse-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/bed-and-breakfast-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from guesthouse-venue, inn-venue, cottage-venue and event-management-agency planners, counts only, not
  bed-and-breakfast, venue, food-safety, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, serves, publishes, contracts
  or charges, no client/organiser-name,
  event/document-content, bed-and-breakfast-address/location, visitor/customer,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/hostel-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inn-venue, guesthouse-venue, bed-and-breakfast-venue, hotel-hospitality and event-management-agency planners, counts only, not
  hostel, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, hostel-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/motel-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inn-venue, guesthouse-venue, bed-and-breakfast-venue, hotel-hospitality and event-management-agency planners, counts only, not
  motel, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, motel-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inn-venue, guesthouse-venue, bed-and-breakfast-venue, hotel-hospitality and event-management-agency planners, counts only, not
  resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/holiday-park-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from inn-venue, guesthouse-venue, bed-and-breakfast-venue, hotel-hospitality and event-management-agency planners, counts only, not
  holiday-park, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, holiday-park-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/campsite-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hostel-venue, motel-venue, resort-venue, holiday-park-venue,
  camping-outdoors and event-management-agency planners, counts only, not
  campsite, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, campsite-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/caravan-park-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hostel-venue, motel-venue, resort-venue, holiday-park-venue,
  camping-outdoors and event-management-agency planners, counts only, not
  caravan-park, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, caravan-park-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/glamping-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hostel-venue, motel-venue, resort-venue, holiday-park-venue,
  camping-outdoors and event-management-agency planners, counts only, not
  glamping, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, glamping-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/treehouse-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from hostel-venue, motel-venue, resort-venue, holiday-park-venue,
  camping-outdoors and event-management-agency planners, counts only, not
  treehouse, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, treehouse-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/ski-lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, beach-venue, lake-venue, campsite-venue,
  glamping-venue, ski-resort-operations and event-management-agency planners, counts only, not
  ski-lodge, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, ski-lodge-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/safari-lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, beach-venue, lake-venue, campsite-venue,
  glamping-venue, ski-resort-operations and event-management-agency planners, counts only, not
  safari-lodge, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, safari-lodge-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/beach-house-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, beach-venue, lake-venue, campsite-venue,
  glamping-venue, ski-resort-operations and event-management-agency planners, counts only, not
  beach-house, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, beach-house-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/lake-house-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, beach-venue, lake-venue, campsite-venue,
  glamping-venue, ski-resort-operations and event-management-agency planners, counts only, not
  lake-house, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, lake-house-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/mountain-lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, mountain-venue, desert-venue, island-venue,
  resort-venue, ski-lodge-venue, safari-lodge-venue and
  event-management-agency planners, counts only, not
  mountain-lodge, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, mountain-lodge-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/desert-lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, mountain-venue, desert-venue, island-venue,
  resort-venue, ski-lodge-venue, safari-lodge-venue and
  event-management-agency planners, counts only, not
  desert-lodge, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, desert-lodge-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/jungle-lodge-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, mountain-venue, desert-venue, island-venue,
  resort-venue, ski-lodge-venue, safari-lodge-venue and
  event-management-agency planners, counts only, not
  jungle-lodge, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, jungle-lodge-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/island-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, mountain-venue, desert-venue, island-venue,
  resort-venue, ski-lodge-venue, safari-lodge-venue and
  event-management-agency planners, counts only, not
  island-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, island-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/coastal-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, island-resort-venue, desert-venue,
  desert-lodge-venue, mountain-lodge-venue and
  event-management-agency planners, counts only, not
  coastal-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, coastal-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/alpine-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, island-resort-venue, desert-venue,
  desert-lodge-venue, mountain-lodge-venue and
  event-management-agency planners, counts only, not
  alpine-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, alpine-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/tropical-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, island-resort-venue, desert-venue,
  desert-lodge-venue, mountain-lodge-venue and
  event-management-agency planners, counts only, not
  tropical-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, tropical-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/desert-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, island-resort-venue, desert-venue,
  desert-lodge-venue, mountain-lodge-venue and
  event-management-agency planners, counts only, not
  desert-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, desert-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/spa-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, coastal-resort-venue, beach-venue,
  spa-wellness, golf-course-operations, ski-resort-operations and
  event-management-agency planners, counts only, not
  spa-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, spa-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/golf-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, coastal-resort-venue, beach-venue,
  spa-wellness, golf-course-operations, ski-resort-operations and
  event-management-agency planners, counts only, not
  golf-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, golf-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/ski-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, coastal-resort-venue, beach-venue,
  spa-wellness, golf-course-operations, ski-resort-operations and
  event-management-agency planners, counts only, not
  ski-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, ski-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/beach-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, coastal-resort-venue, beach-venue,
  spa-wellness, golf-course-operations, ski-resort-operations and
  event-management-agency planners, counts only, not
  beach-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, beach-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/lake-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, lake-venue, mountain-venue,
  forest-venue, vineyard-venue, winery-venue and
  event-management-agency planners, counts only, not
  lake-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, lake-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/mountain-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, lake-venue, mountain-venue,
  forest-venue, vineyard-venue, winery-venue and
  event-management-agency planners, counts only, not
  mountain-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, mountain-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/forest-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, lake-venue, mountain-venue,
  forest-venue, vineyard-venue, winery-venue and
  event-management-agency planners, counts only, not
  forest-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, forest-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/vineyard-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, lake-venue, mountain-venue,
  forest-venue, vineyard-venue, winery-venue and
  event-management-agency planners, counts only, not
  vineyard-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, vineyard-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/casino-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, marina-venue, arcade-operations and
  event-management-agency planners, counts only, not
  casino-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), gambling/gambling-advice/gambling-outcome refused by name, no client/organiser-name,
  event/document-content, casino-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/marina-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, marina-venue, marina-boating-operations and
  event-management-agency planners, counts only, not
  marina-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, marina-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/ranch-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, farm-venue, barn-venue and
  event-management-agency planners, counts only, not
  ranch-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, ranch-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/eco-resort-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from resort-venue, glamping-venue, campsite-venue and
  event-management-agency planners, counts only, not
  eco-resort, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), no client/organiser-name,
  event/document-content, eco-resort-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/wellness-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from spa-wellness, spa-resort-venue, resort-venue and
  event-management-agency planners, counts only, not
  wellness-retreat, venue, legal, safety, health or medical advice, no
  booking, attendance, health or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), health-advice/medical-advice/health-outcome refused by name, no client/organiser-name,
  event/document-content, wellness-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/yoga-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from yoga-studio, spa-wellness, resort-venue and
  event-management-agency planners, counts only, not
  yoga-retreat, venue, legal, safety, health or medical advice, no
  booking, attendance, health or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), health-advice/medical-advice/health-outcome refused by name, no client/organiser-name,
  event/document-content, yoga-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/meditation-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from yoga-studio, spa-wellness, resort-venue and
  event-management-agency planners, counts only, not
  meditation-retreat, venue, legal, safety, health or medical advice, no
  booking, attendance, health or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), health-advice/medical-advice/health-outcome refused by name, no client/organiser-name,
  event/document-content, meditation-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/writing-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from literary-agency, publishing-house, library-book-club and
  event-management-agency planners, counts only, not
  writing-retreat, venue, legal or safety advice, no
  booking, attendance, publication or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), writing-advice refused by name, no client/organiser-name,
  event/document-content, writing-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/art-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from art-gallery, art-framing, art-color-studio and
  event-management-agency planners, counts only, not
  art-retreat, venue, legal or safety advice, no
  booking, attendance, exhibition or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), art-advice refused by name, no client/organiser-name,
  event/document-content, art-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/music-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from music-agency, music-school, music-festival and
  event-management-agency planners, counts only, not
  music-retreat, venue, legal or safety advice, no
  booking, attendance, performance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), music-advice refused by name, no client/organiser-name,
  event/document-content, music-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/photography-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from photography-agency, photo-studio, photography-exposure and
  event-management-agency planners, counts only, not
  photography-retreat, venue, legal or safety advice, no
  booking, attendance, publication or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), photography-advice refused by name, no client/organiser-name,
  event/document-content, photography-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/coding-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from coding-bootcamp, software-consultancy, software-release and
  event-management-agency planners, counts only, not
  coding-retreat, venue, legal or safety advice, no
  booking, attendance, employment or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), coding-advice refused by name, no client/organiser-name,
  event/document-content, coding-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- 0.99.99 maximum-version patch (no version change):
  `runtime/shell/dance-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from dance-studio, dance-company and
  event-management-agency planners, counts only, not
  dance-retreat, venue, legal or safety advice, no
  booking, attendance, performance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), dance-advice refused by name, no client/organiser-name,
  event/document-content, dance-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/theatre-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from theatre-company, theatre-venue,
  theatre-production and event-management-agency planners, counts only, not
  theatre-retreat, venue, legal or safety advice, no
  booking, attendance, performance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), theatre-advice refused by name, no client/organiser-name,
  event/document-content, theatre-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/film-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from film-studio, film-video-production and
  event-management-agency planners, counts only, not
  film-retreat, venue, legal or safety advice, no
  booking, attendance, screening or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), film-advice refused by name, no client/organiser-name,
  event/document-content, film-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/cooking-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cooking-school, catering-services and
  event-management-agency planners, counts only, not
  cooking-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety action offered), cooking-advice refused by name, no food-safety advice claimed, no client/organiser-name,
  event/document-content, cooking-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/silent-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wellness-retreat-venue, meditation-retreat-venue and event-management-agency
  planners, counts only, not
  silent-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), silent-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, silent-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/nature-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from nature-reserve, wellness-retreat-venue and event-management-agency
  planners, counts only, not
  nature-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), nature-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, nature-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/mountain-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from mountain-venue, mountain-lodge-venue, mountain-resort-venue, wellness-retreat-venue and event-management-agency
  planners, counts only, not
  mountain-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), mountain-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, mountain-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  `runtime/shell/beach-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from beach-venue, beach-house-venue, beach-resort-venue, wellness-retreat-venue and event-management-agency
  planners, counts only, not
  beach-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), beach-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, beach-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/forest-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from forest-venue, forest-resort-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  forest-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), forest-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, forest-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/desert-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from desert-venue, desert-lodge-venue, desert-resort-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  desert-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), desert-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, desert-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/island-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from island-venue, island-resort-venue, beach-retreat-venue and event-management-agency
  planners, counts only, not
  island-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), island-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, island-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/lake-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lake-venue, lake-house-venue, lake-resort-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  lake-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), lake-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, lake-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/farm-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from farm-venue, farm-agriculture, nature-retreat-venue and event-management-agency
  planners, counts only, not
  farm-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), farm-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, farm-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/vineyard-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from vineyard-venue, vineyard-resort-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  vineyard-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), vineyard-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, vineyard-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/garden-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from garden-venue, botanical-garden, nature-retreat-venue and event-management-agency
  planners, counts only, not
  garden-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), garden-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, garden-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/coastal-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from coastal-resort-venue, beach-retreat-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  coastal-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), coastal-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, coastal-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/alpine-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from alpine-resort-venue, mountain-retreat-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  alpine-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), alpine-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, alpine-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/tropical-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from tropical-resort-venue, island-retreat-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  tropical-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), tropical-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, tropical-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/riverside-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from river-venue, lake-retreat-venue, nature-retreat-venue and event-management-agency
  planners, counts only, not
  riverside-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), riverside-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, riverside-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/countryside-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from farm-retreat-venue, nature-retreat-venue, garden-retreat-venue and event-management-agency
  planners, counts only, not
  countryside-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), countryside-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, countryside-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/woodland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from woodland-venue, forest-retreat-venue, countryside-retreat-venue and event-management-agency
  planners, counts only, not
  woodland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), woodland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, woodland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/meadow-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from grassland-venue, countryside-retreat-venue, garden-retreat-venue and event-management-agency
  planners, counts only, not
  meadow-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), meadow-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, meadow-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/harbour-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from harbour-venue, coastal-retreat-venue, beach-retreat-venue and event-management-agency
  planners, counts only, not
  harbour-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), harbour-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, harbour-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/village-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from countryside-retreat-venue, community-hall, garden-retreat-venue and event-management-agency
  planners, counts only, not
  village-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), village-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, village-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/urban-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from village-retreat-venue, harbour-retreat-venue, community-hall and event-management-agency
  planners, counts only, not
  urban-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), urban-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, urban-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/desert-oasis-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from desert-retreat-venue, desert-venue, desert-lodge-venue, desert-resort-venue and event-management-agency
  planners, counts only, not
  desert-oasis-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), desert-oasis-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, desert-oasis-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/highland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from plateau-venue, valley-venue, mountain-retreat-venue, alpine-retreat-venue and event-management-agency
  planners, counts only, not
  highland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), highland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, highland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/lowland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from valley-venue, plateau-venue, meadow-retreat-venue, countryside-retreat-venue and event-management-agency
  planners, counts only, not
  lowland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), lowland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, lowland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/valley-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from valley-venue, highland-retreat-venue, lowland-retreat-venue, countryside-retreat-venue and event-management-agency
  planners, counts only, not
  valley-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), valley-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, valley-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/plateau-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from plateau-venue, highland-retreat-venue, mountain-retreat-venue, alpine-retreat-venue and event-management-agency
  planners, counts only, not
  plateau-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), plateau-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, plateau-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/canyon-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from canyon-venue, highland-retreat-venue, desert-retreat-venue, mountain-retreat-venue and event-management-agency
  planners, counts only, not
  canyon-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), canyon-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, canyon-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/fjord-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from fjord-venue, highland-retreat-venue, coastal-retreat-venue, harbour-retreat-venue and event-management-agency
  planners, counts only, not
  fjord-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), fjord-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, fjord-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/lagoon-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lagoon-venue, coastal-retreat-venue, beach-retreat-venue, harbour-retreat-venue and event-management-agency
  planners, counts only, not
  lagoon-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), lagoon-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, lagoon-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/reef-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from reef-venue, coastal-retreat-venue, island-retreat-venue, tropical-retreat-venue and event-management-agency
  planners, counts only, not
  reef-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), reef-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, reef-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/bay-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from bay-venue, coastal-retreat-venue, harbour-retreat-venue, beach-retreat-venue and event-management-agency
  planners, counts only, not
  bay-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), bay-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, bay-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/cape-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cape-venue, coastal-retreat-venue, harbour-retreat-venue, highland-retreat-venue and event-management-agency
  planners, counts only, not
  cape-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), cape-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, cape-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/delta-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from delta-venue, estuary-retreat-venue, wetland-retreat-venue,
  marsh-retreat-venue and event-management-agency
  planners, counts only, not
  delta-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), delta-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, delta-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/estuary-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from estuary-venue, delta-retreat-venue, wetland-retreat-venue,
  marsh-retreat-venue and event-management-agency
  planners, counts only, not
  estuary-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), estuary-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, estuary-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/wetland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from wetland-venue, delta-retreat-venue, estuary-retreat-venue,
  marsh-retreat-venue and event-management-agency
  planners, counts only, not
  wetland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), wetland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, wetland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/marsh-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from marsh-venue, delta-retreat-venue, estuary-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  marsh-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), marsh-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, marsh-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/moorland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from moorland-venue, heathland-retreat-venue,
  grassland-retreat-venue, orchard-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  moorland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), moorland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, moorland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/heathland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from heathland-venue, moorland-retreat-venue,
  grassland-retreat-venue, orchard-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  heathland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), heathland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, heathland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/grassland-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from grassland-venue, moorland-retreat-venue,
  heathland-retreat-venue, orchard-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  grassland-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), grassland-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, grassland-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/orchard-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from orchard-venue, moorland-retreat-venue,
  heathland-retreat-venue, grassland-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  orchard-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), orchard-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, orchard-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored),
  and `runtime/shell/barn-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from barn-venue, cottage-retreat-venue,
  cabin-retreat-venue, lodge-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  barn-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), barn-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, barn-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
  and `runtime/shell/cottage-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cottage-venue, barn-retreat-venue,
  cabin-retreat-venue, lodge-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  cottage-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), cottage-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, cottage-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
  and `runtime/shell/cabin-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from cabin-venue, barn-retreat-venue,
  cottage-retreat-venue, lodge-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  cabin-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), cabin-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, cabin-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
  and `runtime/shell/lodge-retreat-venue-planner.js` (12 event/service types, 10
  practitioner categories,
  practitioner-utilisation/event-throughput/document-check-load/review-load/break-even-events/event-aging
  maths; distinct from lodge-venue, barn-retreat-venue,
  cottage-retreat-venue, cabin-retreat-venue,
  wetland-retreat-venue and event-management-agency
  planners, counts only, not
  lodge-retreat, venue, legal or safety advice, no
  booking, attendance or outcome guaranteed, never advises, books, hosts, publishes, contracts
  or charges (no serve/alcohol-licensing/food-safety/health action offered), lodge-advice refused by name, no health or safety outcome claimed, no client/organiser-name,
  event/document-content, lodge-retreat-address/location, venue-address/location, visitor/customer/guest,
  access-code, contact-list, contact or payment data stored).
- **Version ceiling:** legacy packed
  major*10000+minor*100+patch reaches 9999 at
  0.99.99. 0.99.100 would pack to 10000, exactly
  1.0.0 (0.100.0 likewise), so it was NOT
  released and 1.0.0 status was not claimed; the extra
  modules share the 0.99.99 maximum-version patch instead
  of colliding. The next version requires maintainer
  approval of either an additive packed-v2 symbol
  (docs/version-encoding-proposal.md) or a
  deliberate 1.0.0 release. 2718 new intents registered
  across the section (3445 app/input/UI, 3480 total,
  3478 observed over 61 models + 4 input adapters
  + 525 UI models = 590 audited sources; the last
  four hundred and forty-nine modules share the
  maximum-version patch).
  `examples/shell-ui-demo.mjs` integrates all
  five hundred and twenty-five UI models. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  1848/1848 (shell),
  core 843/843 (core, counted separately).

## 0.99.93-0.99.96 — 1.0 readiness patch releases (2026-12-23)

- 0.99.93 `runtime/shell/circuit-electronics.js`:
  circuit/electronics simulator, no renderer,
  SPICE, transient/AC, or physical-wiring safety
  claim; battery/resistor/LED/switch/capacitor/
  inductor/lamp parts with caps, wire node
  aliases, modified nodal analysis (partial-
  pivot Gaussian elimination), probes, presets
  and short/floating/overcurrent/over-power
  warnings; LED linearised, capacitor open /
  inductor near-short at DC steady state;
  summary/CSV/netlist/JSON export.
- 0.99.94 `runtime/shell/astronomy-planetarium.js`:
  astronomy/planetarium, approximate and not
  navigation-grade; simplified Kepler planets,
  mean Moon, custom bodies, observer place,
  caller-epoch RA/Dec/alt/az, elongation/phase,
  rough magnitude, rise/set/transit scan,
  watchlist and guided tours; an active tour
  snapshots paused.
- 0.99.95 `runtime/shell/chemistry-periodic.js`:
  chemistry/periodic table, no synthesis
  instructions or safety-data substitute; all
  118 elements with generated electron
  configuration, formula parser (parentheses/
  hydrates/charge), molar mass/composition/
  empirical formula, exact-rational equation
  balancing, stoichiometry with limiting
  reagent, dilution/pH arithmetic, saved
  compounds and lab inventory with hazard tags.
- 0.99.96 `runtime/shell/geography-quiz-atlas.js`:
  geography/quiz atlas, rounded snapshot data
  with no live claim; 56 places, search/filter,
  haversine distance/bearing/nearest,
  collections with notes, routes, seeded
  capital/country/region/nearest quizzes on
  the caller clock, per-place mastery; a live
  quiz snapshots paused. 24 new intents
  registered in `intent-registry.js` (727
  app/input/UI, 762 total) and `auditSources()`
  now scans the 61 models plus the four input
  adapters and seventy-two UI models (760
  observed). `examples/shell-ui-demo.mjs` integrates
  all seventy-two UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell
  tests 489/489, core 840/840.

## 0.99.89-0.99.92 — 1.0 readiness patch releases (2026-12-23)

- 0.99.89 `runtime/shell/music-practice.js`:
  music practice/metronome/tuner, host interface
  only for sound and pitch -- no synthesis,
  microphone or pitch detection; pieces with
  sections and tempo targets, a deterministic
  caller-clock metronome (accents, subdivisions,
  count-in, swing, tempo ramp, tap tempo, slept
  backlog dropped not burst), tuner maths from
  a host-reported frequency (nearest note,
  cents, in-tune stability, refused without
  one), practice sessions with attempt logging
  and progress against a stated tempo goal, and
  summary/CSV/JSON export; a live
  metronome/session snapshots paused.
- 0.99.90 `runtime/shell/drawing-animation.js`:
  drawing animation frames, no rasteriser or
  encoder; projects (canvas, fps, loop mode),
  layers (visible/locked/opacity/blend,
  reorder, stroke-guarded delete), frames with
  hold durations and capped vector strokes,
  onion-skin neighbours, undo, deterministic
  caller-clock playback (loop/ping-pong/once,
  seek by frame or time), and
  summary/CSV/JSON/render-plan export for the
  host to paint and encode; playback snapshots
  paused at its frame.
- 0.99.91 `runtime/shell/game-quest-inventory.js`:
  game quest/inventory, no engine, networking
  or payments; item catalog, stacked inventory
  with slot/weight caps and equipment-derived
  stats, quests with prerequisites and
  collect/defeat/visit/talk/use objectives
  (collect counts real inventory, so selling
  the quest item un-readies the quest), rewards
  granted exactly once, character
  level/XP/currency/health/mana, a host-fed
  shop in in-game currency, and export; card
  fields refused.
- 0.99.92 `runtime/shell/simulation-particle.js`:
  simulation/particle playground, no renderer
  and no physical-accuracy claim; scene
  gravity/wind/drag with bounce/wrap/kill
  edges, seeded deterministic emitters (same
  seed + steps = same checksum) and attractors,
  fixed-step caller-clock integration with a
  capped accumulator and a reported particle
  cap, presets (fountain/rain/snow/orbit/
  burst/smoke), and summary/CSV/JSON export;
  a running simulation snapshots paused with its
  particles and PRNG state. 24 new intents
  registered in `intent-registry.js` (703
  app/input/UI, 738 total) and `auditSources()`
  now scans the 61 models plus the four input
  adapters and sixty-eight UI models (736
  observed). `examples/shell-ui-demo.mjs` integrates
  all sixty-eight UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell
  tests 477/477, core 840/840.

## 0.99.85-0.99.88 — 1.0 readiness patch releases (2026-12-23)

- 0.99.85 `runtime/shell/fitness-workout-planner.js`:
  fitness/workout planner, no sensors and no
  medical advice; exercise library with caller
  avoid-tag warnings, weekly plans with bounded
  progression/deload arithmetic, caller-clock
  session set logging with volume, personal
  records and very-hard/volume-jump warnings,
  progress against a stated weekly goal, and
  summary/CSV/JSON export; diagnoses, medication
  and other health-record fields refused, a live
  session snapshots paused with elapsed time
  only.
- 0.99.86 `runtime/shell/habit-streak.js`:
  habit/streak, no notifications and no clock;
  build/quit habits on scheduled weekdays with
  per-day targets, same-day check-ins that add
  up, skip/freeze preserving a streak without
  counting, grace days consumed before a miss
  breaks it, today-pending at-risk, longest run,
  28-day completion and next milestone as of a
  stated date, a quiet-hours-aware reminder plan
  the host delivers (done-today never nagged),
  and summary/CSV/JSON export.
- 0.99.87 `runtime/shell/study-flashcards.js`:
  study/flashcards, no network or generated
  content; decks with daily caps, TSV/pipe card
  import with normalised-front dedupe, a bounded
  spaced-repetition schedule (ease permille
  1300-2800, again/hard/good/easy intervals,
  lapses), a deterministic daily-capped review
  queue with reveal-before-grade and one-step
  undo, retention and 7-day forecast, a
  caller-clock focus session, and TSV/markdown/
  JSON export; a live review restores with its
  queue but the answer unrevealed.
- 0.99.88 `runtime/shell/language-learning.js`:
  language learning, host interface only for speech
  -- no translation, dictionary, TTS or ASR;
  courses/lessons with prerequisites, choice/
  type/order exercises checked with normalised
  answers (diacritic folding unless strict), a
  mistakes queue with one in-session retry,
  vocabulary on a bounded repetition schedule,
  XP with same-day anti-farming decay against a
  daily goal, per-skill mastery from attempts,
  and summary/vocabulary-TSV/JSON export; speaking is
  scored only from a host-reported score (refused
  without one and never fabricated), API keys/tokens
  rejected, and progress never claims a
  proficiency level. 24 new intents registered in
  `intent-registry.js` (679 app/input/UI, 714
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  sixty-four UI models (712 observed).
  `examples/shell-ui-demo.mjs` integrates all
  sixty-four UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell
  tests 465/465, core 840/840.

## 0.99.81-0.99.84 — 1.0 readiness patch releases (2026-12-23)

- 0.99.81 `runtime/shell/shopping-cart.js`:
  shopping/cart, host interface only -- no network,
  payment or address book; host-fed catalog
  (SKU dedupe, search/filter/sort), cart/
  wishlist/save-for-later, integer-cent totals
  (percent/fixed coupon with minimum/expiry,
  tax permille, shipping tiers/free threshold,
  price-change/low-stock warnings), checkout
  plan + confirm-gated place by payment-method/
  vault ref, order transitions fed by host
  reports, returns plan and cart/order export;
  card numbers/CVVs/passwords refused, street
  lines never stored, pending checkout restores
  naming `needsHostCheck`.
- 0.99.82 `runtime/shell/travel-itinerary.js`:
  travel/itinerary, host interface only -- no
  booking or maps; trips with flight/train/bus/
  ferry/car/hotel/activity segments (overlap,
  tight-layover and place-change warnings, day
  grouping at a caller-stated UTC offset, no
  DST claim), check-in/leave-by alert plan,
  integer-cent expenses vs trip budget,
  packing/document checklists with kind-based
  templates, and text/ICS/JSON export; passport/
  payment secrets refused, booking refs snapshot
  only on `keepRefs`, delayed/checked-in status
  restores as booked (`needsHostCheck`).
- 0.99.83 `runtime/shell/recipe-meal-planner.js`:
  recipe/meal planner, no network or nutrition
  database (host-fed per-serving nutrition or
  none); library with milliunit ingredients so
  serving scaling is exact, tags/allergens with
  avoid-list warnings, search/filter and
  plain-text import, two-week meal plan,
  grocery aggregation across planned recipes
  minus the pantry, cook mode on the caller
  clock (step checks, capped timers, pause/
  resume) and markdown/grocery/JSON export;
  live cook progress snapshots paused, timers
  keep remaining time only.
- 0.99.84 `runtime/shell/home-automation.js`:
  home automation, host interface only -- no device
  control, discovery or network; rooms and a
  host-fed device registry with per-kind
  capability validation, command/scene plans
  as diffs from host-fed state, automation
  rules on host-fed time/motion/contact/
  temperature/sun events with conditions and
  caller-clock cooldowns, energy estimate from
  host-fed watts, capped history and export;
  PINs/codes/passwords/tokens refused, unlock/
  disarm/camera-privacy confirm-gated and
  barred from rules, device state restores
  stale (`needsHostCheck`), pending commands
  never restore. 24 new intents registered in
  `intent-registry.js` (655 app/input/UI, 690
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and sixty
  UI models (688 observed).
  `examples/shell-ui-demo.mjs` integrates all sixty
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 449/449, core 840/840.

## 0.99.77-0.99.80 — 1.0 readiness patch releases (2026-12-23)

- 0.99.77 `runtime/shell/rss-feed-reader.js`:
  RSS/feed reader, host interface only -- no network,
  XML parsing or HTML rendering; subscriptions
  with folders/tags/refresh cadence, canonical-URL
  dedupe (tracking parameters stripped),
  credential/secret-bearing URLs refused (vault
  ref for authenticated feeds), due-feed refresh
  plan with conditional-request validators and
  deterministic failure backoff, host-fed ingest
  validation/dedupe, HTML-to-text summaries,
  unread/star/archive, retention pruning that
  never drops starred/unread, search/filter/sort,
  OPML export/import and JSON export; private
  feeds export/snapshot as metadata only and
  restore naming `needsUrl`.
- 0.99.78 `runtime/shell/podcast-audiobook.js`:
  podcast/audiobook, host interface only -- no network
  or audio; shows/books with episode/chapter
  ingest (monotonic chapters validated), playback
  state on the caller clock (rate/skip/chapter
  nav/sleep timer/resume/finished threshold),
  up-next queue, download plans under a byte
  budget with monotonic host progress, bookmarks,
  listening stats and OPML/JSON/chapter export;
  paid-feed secrets refused, private shows
  snapshot as metadata (`needsUrl`), in-flight
  downloads restore as `needsHostCheck`, restored
  player always paused.
- 0.99.79 `runtime/shell/video-call-meeting.js`:
  video call/meeting, host interface only -- no
  WebRTC, devices or network; scheduling with
  daily/weekdays/weekly recurrence expansion,
  join plan, roster (roles, waiting room,
  admit/deny, lock, mute-all, single
  screen-sharer, pin/spotlight), deterministic
  tile layout, capped chat/reactions, recording
  consent gating (missing consents named), and
  host-fed quality stats graded with an
  adaptation hint; join passwords/passcodes/
  tokens refused (vault ref only), chat snapshots
  only on `keepChat`, a live session never
  restores live (`needsRejoin`).
- 0.99.80 `runtime/shell/screen-recording-stream.js`:
  screen recording/stream, host interface only -- no
  capture, encoder or network; host-fed source
  registry (sensitive sources refused, excluded
  windows named), scene layers with bounds/
  z-order validation, recording plan with named
  size estimate, record state machine on the
  caller clock (countdown, pause accounting,
  markers, monotonic host progress, finalize),
  stream plan (destination validation, bitrate
  ladder, vault-ref credentials), host-fed stream
  health grading, and chapter/manifest/ffmpeg-plan
  export; stream keys refused outright, live
  recording/stream never restores live
  (`interrupted`, `needsHostCheck`). 25 new
  intents registered in `intent-registry.js` (631
  app/input/UI, 666 total) and `auditSources()`
  now scans the 61 models plus the four input
  adapters and fifty-six UI models (664 observed).
  `examples/shell-ui-demo.mjs` integrates all fifty-six
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 441/441, core 840/840.

## 0.99.73-0.99.76 — 1.0 readiness patch releases (2026-12-23)

- 0.99.73 `runtime/shell/calculator-converter.js`:
  calculator/converter, no eval -- own capped
  recursive-descent parser (operators, implicit
  multiplication, factorial, constants, named
  functions, ans/memory registers, deg/rad),
  domain errors named (divide-by-zero, sqrt/log,
  factorial range, overflow), unit table
  (length/mass/volume/time/data/speed/area/
  energy/pressure/angle, affine temperature with
  absolute-zero guard), host-fed currency rates
  (missing/stale refused, none invented), custom
  linear units, integer base conversion, tape
  history and text/JSON/CSV export; tape, memory,
  settings, custom units and rates snapshot, the
  live expression does not.
- 0.99.74 `runtime/shell/translator-dictionary.js`:
  translator/dictionary, host interface only -- no
  network or engine, host translates and reports
  back; language/pair validation, script detection
  hint (named heuristic), segmentation,
  placeholder/number/URL preservation and glossary
  warnings on host results, pending queue with
  timeout/cancel/retry, host-fed dictionary packs
  with exact/prefix/fuzzy lookup, history/
  favorites and glossary TSV/JSON export; pending
  source text never snapshots, sensitive text
  never enters history, packs restore as metadata
  (`needsPacks`).
- 0.99.75 `runtime/shell/qr-barcode.js`: QR/barcode,
  no camera or QR matrix encoder -- payload
  builders/parsers (URL, Wi-Fi, vCard-lite, mailto,
  sms, tel, geo), real check digits (EAN-13/8,
  UPC-A, ISBN-10/13, Code 39 mod-43), QR capacity
  planning (mode, UTF-8 bytes, smallest version
  1-10 per EC level, modules, quiet zone,
  contrast-checked render plan), deterministic
  EAN/UPC bars + SVG export, host-fed decode
  validation; Wi-Fi/otpauth secrets never enter
  intents, history or snapshots, otpauth secret
  values refused (vault ref only).
- 0.99.76 `runtime/shell/clipboard-ocr-queue.js`:
  clipboard OCR/text-extraction queue, host interface
  only -- no clipboard access, image decoding or
  OCR engine; image refs/metadata in (sensitive
  refused), priority queue with content-hash
  dedupe, concurrency cap, monotonic progress,
  retry backoff and timeout on the caller clock,
  preprocessing plan named as a plan, result
  validation (blocks/bboxes/confidences),
  deterministic cleanup, entity extraction,
  redaction before text/markdown/JSON export;
  extracted text snapshots only on `keepText`
  opt-in, otherwise restored jobs name
  `needsReextract`. 24 new intents registered in
  `intent-registry.js` (606 app/input/UI, 641
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  fifty-two UI models (639 observed).
  `examples/shell-ui-demo.mjs` integrates all fifty-two
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 429/429, core 840/840.

## 0.99.69-0.99.72 — 1.0 readiness patch releases (2026-12-23)

- 0.99.69 `runtime/shell/hex-editor.js`: hex
  editor, no file I/O -- capped byte documents
  (array/hex/latin-1 text), offset/hex/ASCII
  rows, overwrite/insert/delete/fill/xor edits
  with undo/redo (resize refused unless the
  document opted in, overwrite past EOF
  refused), byte/text search, data inspector
  (ints both endians, float32, entropy,
  CRC32/FNV-1a, printable strings), bookmarks,
  hexdump/hex/C-array/base64 export; derived
  rows/hits/inspector never snapshot, bytes do.
- 0.99.70 `runtime/shell/archive-manager.js`:
  archive manager, no decompression -- host-fed
  entries validated (traversal/absolute/drive/
  backslash paths, symlink escape and duplicates
  flagged unsafe and barred from extract plans),
  browse/filter, extract plans (overwrite policy,
  flatten collisions), create plans (level,
  excludes, split volumes, named size estimate),
  zip-bomb ratio guard and a monotonic-progress
  extract job; password values refused (vault
  ref only), job progress never snapshots.
- 0.99.71 `runtime/shell/disk-image.js`: disk
  image/ISO, no mounting or burning -- partition
  bounds/overlap/alignment validation, aligned
  free extents, dry-run partition plans (boot/
  system/ESP protected, shrink-below-used
  refused, destructive confirm-gated), ISO9660
  label/boot-catalog checks, mount state with
  ISO always read-only, confirm-gated burn job
  refusing system targets and undersized media
  with checksum verify on complete; mount/burn
  state never snapshots.
- 0.99.72 `runtime/shell/font-icon-asset-manager.js`:
  font/icon asset manager, no parsing/render/
  install -- font library (weight/style/variable
  axes/coverage/license) and icon themes
  (per-size symbolic/full-color), duplicates
  refused, preview planning (missing codepoints
  named, deterministic fallback chain, nearest
  icon size/variant), install plans (system
  confirm-gated), CSS/fontconfig/icon-theme/
  manifest export with non-redistributable
  assets excluded and named, and an audit
  (missing sizes/variants, unknown licenses,
  basic-Latin gaps, oversize, naming); previews
  and findings never snapshot. 24 new intents
  registered in `intent-registry.js` (578
  app/input/UI, 617 total) and `auditSources()`
  now scans the 61 models plus the four input
  adapters and forty-eight UI models (615
  observed). `examples/shell-ui-demo.mjs` integrates
  all forty-eight UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  417/417, core 840/840.

## 0.99.65-0.99.68 — 1.0 readiness patch releases (2026-12-23)

- 0.99.65 `runtime/shell/markdown-editor.js`:
  markdown editor/preview, no renderer -- capped
  documents, deterministic block/inline parse
  (frontmatter, outline slugs, tasks, tables,
  fenced code), diagnostics, edit ops with undo
  and dirty/close guards, scroll-sync block and
  HTML/text/TOC export; raw HTML is escaped and
  unsafe link schemes refused, derived blocks
  never snapshot.
- 0.99.66 `runtime/shell/regex-tester.js`: regex
  tester, catastrophic-shape refusal -- capped
  pattern/subject/matches, groups/named/line-col,
  token explanations, replace/split, library,
  assertion cases and JS/Python/Rust literal
  export; nested quantifiers, overlapping
  alternation, adjacent wildcards and
  backreferences are refused before compile,
  subject/results never snapshot.
- 0.99.67 `runtime/shell/json-xml-editor.js`:
  JSON/XML viewer-editor, own parsers -- line/col
  errors with duplicate keys/attrs and mismatched
  tags named, tree rows, JSONPath/XPath subsets,
  JSON path edits with undo, pretty/minify/
  sort-keys, schema-lite validation and
  JSON<->XML conversion with losses named;
  DOCTYPE entities refused (XXE), derived trees
  never snapshot.
- 0.99.68 `runtime/shell/diff-merge-editor.js`:
  diff/merge editor -- LCS line diff under a
  named cell cap, context hunks with word
  pairing, hunk navigation, unified patch export
  and strict context-exact apply (drift refused
  by hunk, no fuzz), three-way merge with
  one-sided auto-merge and named conflicts
  resolved using local/remote/base/custom selections; derived
  hunks never snapshot. 26 new intents registered
  in `intent-registry.js` (558 app/input/UI, 593
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  forty-four UI models (591 observed).
  `examples/shell-ui-demo.mjs` integrates all
  forty-four UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  405/405, core 840/840.

## 0.99.61-0.99.64 — 1.0 readiness patch releases (2026-12-23)

- 0.99.61 `runtime/shell/git-ui.js`: git UI,
  host interface -- capped repos/changes/branches/
  commits/stashes fed by the host, deterministic
  ordering, diff parsing, commit draft and
  stage/commit/branch/sync/stash intents;
  discard, branch delete and force push are
  confirm-gated, force is force-with-lease
  only, credentialed remote URLs refused, and
  host-reported state never snapshots.
- 0.99.62 `runtime/shell/package-manager-ui.js`:
  package manager UI, no package manager --
  capped sources/catalog, search/filter/sort,
  update detection by deterministic version
  compare, pins/holds, a dependency-closure
  plan (topological, conflicts/held/missing/
  cycle/needed-by named, size totals) and a
  transaction state machine fed by monotonic
  host progress; catalog/progress never
  snapshot.
- 0.99.63 `runtime/shell/log-viewer.js`: log
  viewer, no log source -- capped ring buffer
  with eviction counted, JSON/level/syslog
  parsing, stack continuations, secret values
  redacted on ingest, level/source/query/time
  filtering, follow-tail pause, bookmarks,
  histogram and filtered export; entries never
  snapshot.
- 0.99.64 `runtime/shell/api-client.js`: API
  client/request model, no HTTP, secret
  refusal -- capped collections/requests/
  environments, deterministic {{var}} request
  building, response assertions and a
  secret-free history; credential values are
  refused by name (auth is a vault reference,
  secret headers/params/body/env values and
  credentialed URLs never stored, Set-Cookie
  dropped, exports carry a placeholder).
  24 new intents registered in
  `intent-registry.js` (532 app/input/UI, 567
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  forty UI models (565 observed).
  `examples/shell-ui-demo.mjs` integrates all
  forty UI models into one
  registry-validated intent stream. Packed
  version corrected to the stated formula
  (9964; it had lagged at 9956). Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  393/393, core 840/840.

## 0.99.57-0.99.60 — 1.0 readiness patch releases (2026-12-23)

- 0.99.57 `runtime/shell/spreadsheet-chart-pivot.js`:
  spreadsheet chart/pivot -- capped source rows,
  row/column fields with one value field and
  sum/count/avg/min/max, typed filters, key/value
  sort, top-N, totals and percent-of, drill-down
  to the source rows behind a cell, a chart spec
  derived from the grid (pie names its
  first-series-only cut) and CSV/TSV export;
  drill never snapshots.
- 0.99.58 `runtime/shell/terminal-multiplexer-panes.js`:
  terminal multiplexer panes, host interface -- capped
  sessions/windows/panes, a binary split tree
  with clamped ratios and deterministic rects,
  directional focus by rect adjacency, layout
  presets (even/main/tiled), zoom, sync-panes
  send-keys broadcast and activity/bell flags;
  the model never spawns or writes a PTY, and
  activity/bell/zoom never snapshot.
- 0.99.59 `runtime/shell/debugger-ui.js`:
  debugger UI, host interface -- checked session state
  machine (bad transitions refused by name),
  host-reported threads/frames, breakpoints with
  condition/hit-count/logpoint, watches and
  evaluations correlated by request id (stale
  replies dropped, pending expires on the caller
  clock), variable trees and control intents;
  launch config snapshots env names only, never
  values, and host state never snapshots.
- 0.99.60 `runtime/shell/profiler-flame-graph.js`:
  profiler/flame graph, no sampler -- folded
  stacks ingested with caps refused by name,
  deterministic call tree with self/inclusive
  counts (recursion counted once), flame layout
  rects, zoom, search highlighting, min-percent
  pruning named, top functions, hot path,
  baseline-vs-current movers in percentage
  points and collapsed-stack export; zoom and
  search never snapshot.
  24 new intents registered in
  `intent-registry.js` (508 app/input/UI, 543
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  thirty-six UI models (541 observed).
  `examples/shell-ui-demo.mjs` integrates all
  thirty-six UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  381/381, core 840/840.

## 0.99.53-0.99.56 — 1.0 readiness patch releases (2026-12-23)

- 0.99.53 `runtime/shell/gantt-project-timeline.js`:
  gantt/project timeline -- capped tasks and
  milestones on a whole-day grid, fs/ss/ff/sf
  dependencies with lag and cycle refusal,
  auto-schedule cascading (named violations when
  off), CPM slack/critical path, progress and
  at-risk/overdue against a caller today, baseline
  variance, zoom scales and drag previews; drag
  and filter never snapshot.
- 0.99.54 `runtime/shell/mind-map-graph.js`:
  mind map/graph editor -- one rooted capped tree
  (depth cap, reparent cycles refused by name),
  sibling order, branch sides, collapse,
  cross-links, deterministic tidy layout, keyboard
  navigation and search highlighting; search and
  editing never snapshot.
- 0.99.55 `runtime/shell/flowchart-diagram.js`:
  flowchart/diagram -- capped typed nodes
  (start/end/process/decision/io/document/
  subprocess/connector) on a snapped grid,
  labelled port edges, validation naming every
  problem at once (no/multiple start, unreachable,
  dead ends, unlabelled decision branches, no
  path to an end; loops allowed), layered
  auto-layout and orthogonal routes; selection
  and drag never snapshot.
- 0.99.56 `runtime/shell/whiteboard-collaboration.js`:
  whiteboard collaboration cursors, no service --
  presence idle/away on the caller clock, cursors
  with per-participant sequence numbers (stale
  remote updates dropped, local moves coalesced
  for the host to broadcast), follow mode,
  pan/zoom viewport, capped strokes/objects and
  expiring object locks; cursors, presence and
  follow never snapshot.
  24 new intents registered in
  `intent-registry.js` (484 app/input/UI, 519
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  thirty-two UI models (513 observed).
  `examples/shell-ui-demo.mjs` integrates all
  thirty-two UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  369/369, core 840/840.

## 0.99.49-0.99.52 — 1.0 readiness patch releases (2026-12-23)

- 0.99.49 `runtime/shell/kanban-board.js`:
  kanban board -- capped columns with WIP limits
  blocking adds/moves by name, cards with
  priority, slug labels, assignees, due time and
  points, drag preview apart from the committed
  drop, keyboard moves, archive/restore, column
  collapse/rename/set-WIP/add/remove and a
  transient query/label/assignee filter; drag
  and filter never snapshot.
- 0.99.50 `runtime/shell/timeline-activity-feed.js`:
  timeline/activity feed -- capped entries sorted
  newest first however they arrive, duplicate
  refusal, oldest-unpinned eviction by name, UTC
  day grouping, caller-clock relative times,
  unread/read-all, pinning, one toggle reaction
  per actor/kind, edit/remove, kind/actor/query/
  unread filtering and cursor paging; filter and
  cursor never snapshot.
- 0.99.51 `runtime/shell/map-pins-clustering.js`:
  map pins/clustering -- capped categorised pins,
  centre/zoom viewport with deterministic
  antimeridian-aware bounds, zoom-scaled grid
  clustering with centroid/member ids/expansion
  zoom (singletons past cluster zoom), selection,
  category/query filter, fit-to-pins and
  haversine nearest; hover and filter never
  snapshot.
- 0.99.52 `runtime/shell/calendar-scheduler-drag.js`:
  calendar scheduler drag -- capped resource
  lanes and events snapped to a 5/15/30/60-minute
  slot grid, day/week ranges, daily/weekly repeat
  expansion, all-day events, per-resource overlap
  conflicts named and blocking unless overlap is
  allowed, and drag move/resize previews naming
  would-be conflicts before the drop; drag never
  snapshots.
  24 new intents registered in
  `intent-registry.js` (460 app/input/UI, 495
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  twenty-eight UI models (493 observed).
  `examples/shell-ui-demo.mjs` integrates all
  twenty-eight UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  357/357, core 840/840.

## 0.99.45-0.99.48 — 1.0 readiness patch releases (2026-12-23)

- 0.99.45 `runtime/shell/toast-snackbar-queue.js`:
  toast/snackbar queue -- capped priority visible
  stack (5) plus queue (32) with priority-ordered
  promotion, dedupe-key coalescing (repeat count,
  timer restart), per-kind default durations
  expiring on the caller clock (persistent at 0),
  hover/focus pause freezing remaining time, one
  optional action per toast, overflow dropping
  the lowest-priority oldest queued item by name,
  and snackbar mode as the same queue with one
  visible slot; pause never snapshots, remaining
  time snapshots relative to the last clock read.
- 0.99.46 `runtime/shell/rating-review.js`:
  rating/review -- whole/half-step ratings with
  hover preview apart from the committed value,
  toggle-click clear, keyboard steps and read-only
  cells; capped reviews per target with draft
  validation naming every error at once, one
  helpful vote per voter, flagging that hides a
  review from the summary (count, average,
  per-star distribution, recommend percent), and
  deterministic sort/filter; hover never snapshots.
- 0.99.47 `runtime/shell/tag-chip-token-input.js`:
  tag/chip/token input -- normalisation (trim,
  leading-# strip, slug folding), any/slug/email
  validators, duplicate refusal, paste splitting
  with per-item verdicts, ranked suggestions
  excluding present tags, chip focus with
  two-step backspace delete, rename/move/clear
  and a +N overflow view; input text and chip
  focus never snapshot.
- 0.99.48 `runtime/shell/search-filter-sort-bar.js`:
  search/filter/sort bar -- debounced query on
  the caller clock (enter commits, escape
  clears), MRU history with ranked suggestions,
  typed text/select/number/bool filters validated
  against declared options/ranges, single-key
  sort with direction toggle, saved views, and a
  pure apply() running query tokens + filters +
  stable sort (nulls last) over capped primitive
  rows; pending debounce never snapshots.
  24 new intents registered in
  `intent-registry.js` (436 app/input/UI, 471
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and
  twenty-four UI models (469 observed).
  `examples/shell-ui-demo.mjs` integrates all
  twenty-four UI models into one
  registry-validated intent stream. Release status
  unchanged: **not ready for 1.0.0**. Shell tests
  345/345, core 840/840.

## 0.99.41-0.99.44 — 1.0 readiness patch releases (2026-12-23)

- 0.99.41 `runtime/shell/slider-range-stepper.js`:
  slider/range/stepper -- step-grid snap anchored
  at min with marks and deterministic decimals +
  unit formatting; slider drag preview/commit with
  cancel revert and orientation/inverted keys;
  dual-thumb ranges keep a minimum gap by clamping
  or pushing the other thumb, nearest-thumb drag;
  steppers wrap or clamp, parse typed input
  strictly (unit suffix allowed), and hold-repeat
  on the caller clock (400ms delay, 80ms interval,
  capped per tick); drag/hold never snapshot.
- 0.99.42 `runtime/shell/progress-spinner-skeleton.js`:
  progress/spinner/skeleton -- determinate percent
  with caller-clock rate/ETA or indeterminate
  sweep, complete/error announced once per run,
  pause/resume and reset; spinners wait out a
  show-delay so fast work never flashes, derive
  angle from the caller clock, and remain stationary under
  reduced motion; skeletons cap placeholder blocks
  (text/title/avatar/image/rect/button), expose
  shimmer phase, and name a loading timeout once;
  clocks/angles/shimmer never snapshot.
- 0.99.43 `runtime/shell/badge-avatar-presence.js`:
  badge/avatar/presence -- count badges with a 99+
  style display cap (dot/text kinds, zero hides,
  clear), avatars with deterministic initials and
  alternate-theme palette colour from the id hash,
  image URI allowlist (https/relative, image
  extensions, no secret query) with initials
  fallback, presence online/away/busy/offline
  expiring away then offline on the caller clock,
  and presence-ordered avatar groups with +N
  overflow; presence/typing never snapshot.
- 0.99.44 `runtime/shell/pagination-breadcrumb-stepper-nav.js`:
  pagination/breadcrumb/stepper-nav -- deterministic
  page window (boundary + sibling counts, one
  ellipsis per gap, one-page gaps shown), page-size
  change anchored on the first visible item;
  breadcrumbs with middle truncation, navigate
  truncating the trail (current crumb never
  navigates), append/pop/replace and route-href
  allowlist; linear stepper navigation blocking
  next/goto past an incomplete required step by
  name, optional steps pass, finish announced
  once; focus never snapshots.
  22 new intents registered in
  `intent-registry.js` (412 app/input/UI, 447
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and twenty
  UI models (445 observed).
  `examples/shell-ui-demo.mjs` integrates all twenty
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 333/333, core 840/840.

## 0.99.37-0.99.40 — 1.0 readiness patch releases (2026-12-23)

- 0.99.37 `runtime/shell/menu-context.js`:
  menu/context menu -- capped menu trees (32
  menus, 64 rows/level, depth 4, 512 rows) with
  action/toggle/radio/separator/header/submenu
  rows, one checked radio per group coerced at
  define, keyboard navigation skipping disabled
  rows, typeahead on the caller clock, context
  menus opened against a target id, and
  deterministic flip/clamp placement; open path/
  active/typeahead never snapshot.
- 0.99.38 `runtime/shell/dialog-modal.js`:
  dialog/modal stack -- alert/confirm/prompt/
  form/custom definitions, capped stack (8) plus
  a queue (16) behind a modal, only the top
  interactive, focus trap with return-focus,
  escape/backdrop refused by name when not
  dismissible, prompt/form validation before
  submit, and password values never stored in a
  snapshot or submit intent (presence only);
  stack/queue/values/focus never snapshot.
- 0.99.39 `runtime/shell/tooltip-popover.js`:
  tooltip/popover -- passive tooltips after a
  caller-clock delay on hover/focus (immediate
  on long-press), one tooltip at a time,
  interactive popovers stacked to 4 with capped
  actions, hover-leave never hides a popover,
  escape/outside closes dismissible overlays,
  and a pure flip/clamp/arrow placement solver;
  visible/pending never snapshot.
- 0.99.40 `runtime/shell/tabs-accordion-carousel.js`:
  tabs/accordion/carousel -- tab groups with
  automatic/manual activation, orientation-aware
  keys, closable tabs with nearest-survivor
  selection and reorder; accordions single or
  multiple, collapsible or one-always-open;
  carousels loop or clamp with caller-clock
  autoplay pausing on hover/focus/hidden/
  reduced-motion and a swipe threshold; focus/
  hover/timers never snapshot.
  22 new intents registered in
  `intent-registry.js` (390 app/input/UI, 425
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and sixteen
  UI models (423 observed).
  `examples/shell-ui-demo.mjs` integrates all sixteen
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 321/321, core 840/840.

## 0.99.33-0.99.36 — 1.0 readiness patch releases (2026-12-23)

- 0.99.33 `runtime/shell/color-picker.js`:
  color picker -- hex (3/4/6/8), rgb/rgba,
  hsl/hsla and named alternate-theme colours,
  preview vs commit with cancel revert, channel
  editing (r/g/b/a/h/s/l/v), capped swatches
  (64, alternate-theme defaults) and recents (24),
  WCAG contrast grades against a caller
  background, harmonies, and an eyedropper interface
  (request out, host reports back, asked once
  while pending); preview/open/pending never
  snapshot.
- 0.99.34 `runtime/shell/emoji-symbol-picker.js`:
  emoji/symbol picker -- 79-entry built-in
  catalog (smileys/people/animals/food/activity/
  travel/objects/symbols/arrows/math/currency/
  punctuation) plus host entries capped at 512,
  ranked deterministic multi-token search,
  category filter, skin-tone modifiers for
  toneable emoji, grid cursor keys with activate
  insert, capped recents (32)/favourites (64);
  query/category/cursor/open never snapshot.
- 0.99.35 `runtime/shell/font-picker.js`: font
  picker/typography -- host-reported families
  capped at 128 (availability is the host's
  claim), search/category filter, favourites,
  all-or-nothing typography validation (size,
  weight offered by the family, style, line
  height, letter spacing, alignment, decoration,
  transform, variable axes within declared
  ranges), missing families resolve to a
  same-category fallback and say so, CSS export
  and a modular type scale; query/open never
  snapshot.
- 0.99.36 `runtime/shell/icon-picker.js`: alternate-
  theme icon picker/library -- 44 built-in icons
  with the Vibrant Blue -> Indigo -> Violet
  gradient and turquoise orbit dot, full-colour
  pinned for apps/places/devices/mimetypes and
  symbolic pinned for tray/status (a violating
  style is coerced and named in the intent),
  specified window-control glyphs (rocket /
  Violet square / double-ring / pixel-delete),
  sizes and dark/light symbolic variants, search,
  favourites/recents, custom icons by safe
  relative .svg/.png path only; query/category/
  open never snapshot.
  21 new intents registered in
  `intent-registry.js` (368 app/input/UI, 403
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and twelve
  UI models (401 observed).
  `examples/shell-ui-demo.mjs` integrates all twelve
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 309/309, core 840/840.

## 0.99.29-0.99.32 — 1.0 readiness patch releases (2026-12-23)

- 0.99.29 `runtime/shell/chart-graph.js`:
  chart/graph data model -- line/bar/scatter/
  area/pie series (32 series, 10k points each,
  100k total), linear/log/time/category axes,
  nice-number ticks (1/2/5 steps, log decades),
  deterministic min-max downsampling that keeps
  spikes, stacking with a zero baseline, legend
  visibility, crosshair nearest-point, selection
  and domain-clamped zoom; layout maps points
  into a caller plot rect at 2dp and the host
  paints. Point data never snapshots
  (`needsData` on restore).
- 0.99.30 `runtime/shell/tree-outline.js`:
  tree/outline editor -- capped nodes (5000) and
  depth (32), visible-row flattening, keyboard
  cursor (arrows/Home/End/Page), single/range/
  toggle selection, tri-state checkboxes,
  ancestor-keeping filter, before/after/inside
  moves with cycles refused by name, rename
  edit sessions, and a lazy-children interface
  (`tree-load-request` out, `reportChildren`
  back, asked once); editing and pending loads
  never snapshot.
- 0.99.31 `runtime/shell/rich-text-input.js`:
  rich text input/IME -- normalized marked runs
  (bold/italic/underline/code/link, href scheme
  allowlist refusing `javascript:`), anchor/focus
  selection, pending marks at a caret, word/line
  movement, capped undo/redo with insert
  coalescing, plain-text copy interface, and IME
  composition (start/update/commit/cancel) whose
  preedit never snapshots and enters undo only
  as the committed edit.
- 0.99.32 `runtime/shell/date-time-picker.js`:
  date/time picker -- civil-date maths only
  (days-from-civil; no Date, timezone or locale),
  date/time/datetime/range modes, min/max bounds,
  disabled dates/weekdays, minute step, 12/24-
  hour segment editing with wrap, 6x7 month grid
  with configurable week start, keyboard cursor,
  strict ISO parse/format with named invalid
  codes, and range picks that swap when reversed;
  open state never snapshots.
  22 new intents registered in
  `intent-registry.js` (347 app/input/UI, 382
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and eight
  UI models (380 observed).
  `examples/shell-ui-demo.mjs` integrates all eight
  UI models into one registry-validated intent
  stream. Release status unchanged: **not ready for
  1.0.0**. Shell tests 297/297, core 840/840.

## 0.99.25-0.99.28 — 1.0 readiness patch releases (2026-12-23)

- 0.99.25 `runtime/shell/animation-timeline.js`:
  animation/timeline easing model -- numeric
  keyframe tracks, named easings plus validated
  cubic-bezier (fixed 24-step bisection), delay,
  iterations (incl. infinite), direction, fill,
  whole-timeline loop, playback rate, reduced
  motion ends on the final frame; caller clock
  only, values rounded to 6dp, playing never
  snapshots. Intents: `animation-frame`,
  `animation-finished`, `animation-looped`,
  `animation-cancelled`.
- 0.99.26 `runtime/shell/layout-constraints.js`:
  layout constraint solver -- linear eq/lte/gte
  constraints over box x/y/w/h at required /
  strong / weak strength, solved by hierarchical
  projection (weaker phases repair stronger
  constraints and revert rather than pull a
  required pin off value; the naive single-loop
  equilibrium bug is pinned by test), min/max
  bounds, pin/gapAfter/equalSize builders,
  conflicts and container overflow named as
  intents, solution never snapshots.
- 0.99.27 `runtime/shell/data-grid.js`: data
  table/grid virtualization -- local rows (10k
  cap) with stable sort (nulls last both ways),
  query/column filters, range selection, cursor
  keys, column resize/reorder/hide; remote mode
  holds a total to 10M rows and requests the
  visible range with `data-grid-fetch`; measured
  row heights capped at 2048 and shift window
  offsets deterministically; row data never
  snapshots (`needsRows` on restore).
- 0.99.28 `runtime/shell/form-wizard.js`: form
  validation/wizard -- named validators with
  stable error codes (required, length, range,
  one-of, pattern, matches-field, type checks),
  gated next / free back / forward-jump checks,
  optional steps, visibleWhen branching, host
  async-check interface blocking by name, and password
  fields that never store their value (presence +
  length only; confirm-password definitions
  refused, submit carries `credentialSetup`).
  18 new intents registered in
  `intent-registry.js` (325 app/input/UI, 360
  total) and `auditSources()` now scans the 61
  models plus the four input adapters and four
  UI models (358 observed).
  `examples/shell-ui-demo.mjs` integrates all four
  into one registry-validated intent stream.
  Release status unchanged: **not ready for 1.0.0**.
  Shell tests 285/285, core 840/840.

## 0.99.21-0.99.24 — 1.0 readiness patch releases (2026-12-23)

- 0.99.21 `runtime/shell/gesture-touch.js`:
  gesture/touch recogniser over host-fed contacts
  -- tap, double-tap, long-press on tick, swipe
  with direction/velocity, pan start/move/end,
  pinch scale and two-finger rotate with step
  thresholds, palm-sized contacts rejected by
  name, paired fingers never tap/swipe on lift,
  settings validated by range, counts snapshot,
  live contacts never restore.
- 0.99.22 `runtime/shell/pen-tablet.js`: pen/
  tablet interface -- tablet registry, area-to-display
  mapping (rotation, left-handed), pressure
  quantised to hardware levels then curved
  (linear/soft/firm), tilt clamped, eraser folds
  to tip without the hardware, barrel-button
  actions, finished strokes returned as
  `pen-stroke` intents (points never snapshot),
  proximity-out cancels a stroke by name,
  `touchRejected()` palm interface, tablets restore
  disconnected.
- 0.99.23 `runtime/shell/gamepad-navigation.js`:
  gamepad shell navigation -- standard-mapping
  poll edge detection, d-pad/stick grid focus
  (columns, wrap, disabled skipped), radial
  deadzone, analog-trigger threshold, held-
  direction repeat on the caller clock,
  remappable buttons to activate/back/action
  intents, capped rumble requests, disconnect
  clears held state, pads restore disconnected.
- 0.99.24 `runtime/shell/voice-control.js`:
  voice-control command grammar over a host
  speech interface -- no microphone, no recording;
  the host reports wake/transcripts and answers
  `voice-listen-start/stop`, `voice-command`,
  `voice-confirm-request`, `voice-no-match` and
  `voice-speak` intents. Exact phrases beat one
  trailing-slot capture, phrase conflicts named,
  confidence floor, destructive commands need a
  spoken yes, wake-phrase posture refuses manual
  starts, listening/confirmation expire on tick,
  transcripts and pending state never snapshot.
  Unlike 0.99.17-0.99.20 these four mint intents:
  25 registered in `intent-registry.js` (307
  app/input, 342 total) and `auditSources()` now
  scans the 61 models plus the four input
  adapters (340 observed). The audit caught a
  ternary after `type:` reading as intent types
  `start`/`move`; the pan phase is computed
  before the intent object. Two test-caught
  fixes: a pinch finger's lift fired a swipe
  (paired contacts excluded) and pen button
  index 0 read as missing (falsy-zero).
  `examples/shell-input-demo.mjs` integrates all four
  into one registry-validated intent stream.
  Release status unchanged: **not ready for 1.0.0**.
  Shell tests 273/273, core 840/840.

## 0.99.17-0.99.20 — 1.0 readiness patch releases (2026-12-23)

- 0.99.17 `runtime/shell/keyboard-navigation.js`:
  keyboard navigation / focus-order model for view
  descriptors -- depth-first paint order is tab
  order (positive tabIndex reported, never honoured),
  Tab/Shift-Tab/arrows/Home/End/Page keys, Enter/
  Space activate-by-id, typeahead on a caller clock,
  dialog trap with pre-trap focus restore,
  per-surface focus memory, nearest-survivor
  reconcile when a repaint removes the focused
  button, diagnostics for disabled/duplicate/id-less
  buttons, snapshot/restore (trap never restores).
  Focus order matches the 0.99.14 accessibility audit on the
  real shell descriptor.
- 0.99.18 `runtime/shell/drag-drop-surfaces.js`:
  drag-and-drop between shell surfaces -- surfaces
  declare accepted item types (exact/prefix/wildcard)
  and effects, hover negotiates copy/move/link and
  names accepted vs rejected items, drop returns a
  transfer plan with its inverse for undo, self-drop
  and item/byte caps refuse with reasons,
  sensitive/secret-shaped items refuse at pickup,
  keyboard pickup/cycle/drop reaches the same plan,
  sessions expire on a caller clock and never
  restore.
- 0.99.19 `runtime/shell/undo-history.js`: global
  shell undo history over serializable owner payload
  descriptors (no closures, snapshots survive) --
  strict global order, redo truncation counted,
  groups undo as one reversed step, coalescing keeps
  the original undo, cap eviction counted,
  checkpoint/dirty tracking, per-owner undo refuses
  under newer entries and names the blockers,
  secret-shaped payloads refused.
- 0.99.20 `runtime/shell/command-palette.js`:
  search/command palette across the model registry
  (61 entries), launcher apps and settings (73 with
  the defaults) plus host commands -- ranked
  multi-token search (exact/prefix/word/substring/
  word-initial subsequence), `app:`/`setting:`/
  `model:`/`cmd:` source prefixes, usage-aware
  empty-query order, selection skips disabled,
  activate returns an action descriptor for the
  host to route, usage snapshot/restore (query and
  open state transient).
  `examples/shell-interaction-demo.mjs` integrates
  0.99.17-0.99.20 together. Release status unchanged:
  **not ready for 1.0.0**. Shell tests 261/261,
  core 840/840.

## 0.99.13-0.99.16 — 1.0 readiness patch releases (2026-12-23)

- 0.99.13 `runtime/shell/fuzz-harness.js` +
  `examples/fuzz-harness-demo.mjs`: seeded
  mutations of recorded snapshots into `restore()`
  (type flips, deleted/renamed keys, invalid and
  oversize values, whole-snapshot invalid data) and of
  generated intents into `validateIntent()`.
  Properties: never throws, stated result shape,
  accepted restore is a snapshot fixed point,
  generated-valid intents validate, extra fields
  reported not fatal, unknown-type discipline.
  Test environment: 3,000 snapshot cases + 1,000 intent
  cases, all properties held after one defect
  was fixed -- an intent of type `__proto__` /
  `constructor` read an inherited registry entry
  and threw; `intent-registry.js` lookups are now
  own-property-checked (`has`/`get` too).
- 0.99.14 `runtime/shell/descriptor-a11y-audit.js`:
  structural accessibility audit of view
  descriptor trees -- button ids/accessible
  names, duplicate ids, unknown kinds/icons,
  depth/width caps, cycles, tooltip-only and
  long-label warnings -- with the enabled-button
  focus order. The seven-surface
  `shellDescriptor` passes (12 focusable
  in the test fixture). Structural only; AT-SPI/
  screen-reader validation remains host and target-device
  work.
- 0.99.15 `runtime/shell/i18n-catalog.js`: string
  catalog model -- locale registration with
  conflict refusal, fallback chain (pt-BR -> pt
  -> default), `{name}` placeholders (missing
  var stays visible + reported), plural forms by
  stated CLDR-subset rules, text direction,
  coverage + placeholder audit, snapshot/restore.
  English shell catalog for the descriptor surfaces
  included; no invented translations; number/date
  formatting remains the host's Intl responsibility.
- 0.99.16 `runtime/shell/theme-tokens-editor.js`:
  alternate-theme token editor model over the
  SPEC dark/light base values -- per-mode
  overrides, undo/redo, dirty list, WCAG contrast
  audit of the specified colour pairs (both modes pass
  at base and ratios match SPEC; non-compliant edits are
  allowed but reported in `set()` warnings),
  CSS/JSON export, all-or-nothing import,
  editor descriptor (accessibility audit passes).
  `examples/shell-quality-demo.mjs` covers
  0.99.14-0.99.16. Release status unchanged: **not ready
  for 1.0.0**. Shell tests 249/249, core 840/840.

## 0.99.9-0.99.12 — 1.0 readiness patch releases (2026-12-23)

- 0.99.9 snapshot asymmetry resolved: `apps`
  (launcher catalog, terminal scrollback/history/
  draft, files path+sort/filter with needsList,
  settings via apply), `dock`, `notifications`
  (enriched snapshot: dedupeKey/sticky/remainingMs;
  legacy visible items past expiresAt drop as
  expired-while-away), `workspaces` (gap/workArea,
  tile geometry recomputed) and `wm` gain snapshot
  restore. `wm.restore(snap)` dispatches on argument
  type; `restore(id)` is still un-minimize returning
  a boolean, so neither meaning changes. Transient
  state never restores (dock editing, launcher query,
  terminal partial/escape, WM drag, files listing).
  Controller/persistence restore now report the whole
  set restored; both forward `nowMs`.
- 0.99.10 intent registry complete: all 282 app-model
  intents registered (owner + observed fields) beside
  the 35 core types — 317 total in the default
  registry; `createIntentRegistry()` remains isolated
  core-only until `registerAppIntents()`.
  `auditSources()` scans the 61 model sources
  (comment lines stripped, listener-event literals
  excluded by name, ternary branches counted, dynamic
  families file-copy/move, process-*, service-*,
  vm-*/container-* expanded) and reports
  unregistered/stale/owner-mismatch; the shell suite
  feeds it the live tree (315 observed).
- 0.99.11 view descriptors for the remaining shell
  surfaces: WM windows (z order, specified control
  actions, closed dim), workspaces (strip + active
  windows), clipboard history (pinned first, preview
  labels); `shellDescriptor` carries all seven
  surfaces, ids namespaced window:/workspace:/
  clipboard:, `.tui` generation unchanged.
- 0.99.12 `runtime/shell/stress-harness.js` +
  `examples/stress-harness-demo.mjs`: seeded event
  mix (default 10,000) drives dock/notifications/
  clipboard/WM/workspaces/switcher past their caps;
  report carries per-op counts, exceptions, cap
  observations (all reached, all held), deterministic
  snapshot checksum, restore round-trip into fresh
  instances, and timing from an injected clock (null
  without one, never fabricated). Test environment run:
  10,000 events, caps held, checksum cea5a494.
  Release status unchanged: **not ready for 1.0.0**.
  Shell tests 239/239, core 840/840.

## 0.99.5-0.99.8 — 1.0 readiness patch releases (2026-12-23)

- 0.99.5 snapshot asymmetry: `dock-visibility`,
  `screenshot`, `window-switcher` and the shell
  controller gain `snapshot()`/`restore()` (config /
  finished selection / MRU / aggregate with explicit
  per-sub-model report; transient pointer, drag and
  Alt-Tab cycle state never restores). Registry
  snapshot flags corrected. Remaining snapshot-only:
  apps/dock/notifications/workspaces (+ wm, whose
  restore(id) is un-minimize).
- 0.99.6 `runtime/shell/intent-registry.js`: core
  shell intent vocabulary (35 types: owner, required/
  optional field kinds, host method), validation with
  forward-compat unknown handling, additive
  registration with conflict refusal, host-route audit
  (which caught `focus-window` unrouted in the host
  adapter; now routes to required `focusWindow`).
  App-model intents are registered programmatically, not copied manually.
- 0.99.7 `runtime/shell/version-compat.js` +
  `docs/version-encoding-proposal.md`: packed-version
  proposal (additive `tu_version_packed_v2()`,
  major*1000000+minor*1000+patch) with compat helper
  (compare/atLeast, legacy refusal past 99, v2 decode,
  ambiguity-named legacy conversion). No released
  symbol or packed value changes; adoption requires
  maintainer approval as part of the 1.0 release decision.
- 0.99.8 `runtime/shell/runtime-host-harness.js` +
  `examples/runtime-host-harness-demo.mjs`: test environment
  simulation of the runtime host branch, using the production
  prelude
  `shell.publishDock` queue (op 2002) drained into the
  dock model, active-app swap, click dispatchId routed
  back to the owner, payload-app spoofing is rejected.
  Simulation only: runtime.tok still drops
  publish-dock; production-host integration and
  target-device validation remain pending.
  Release status unchanged: **not ready for 1.0.0**.
  Shell tests 228/228, core 840/840.

## 0.99.1-0.99.4 — 1.0 readiness patch releases (2026-12-23)

- 0.99.1 `runtime/shell/host-adapter.js`: host
  adapter contract (required applyRect/setVisibility/
  focusWindow/repaint, optional dock/notification/
  pin/DND/onIntent), intent routing with unrouted
  reporting, host-exception capture, recording test-double
  host; `examples/host-harness-demo.mjs` integrates
  controller+dock+notifications+tray+launcher.
- 0.99.2 `runtime/shell/persistence-adapter.js`:
  versioned snapshot envelope (v2) over get/set/remove
  storage, v1/bare-map migration, too-new/corrupt/
  oversize/secret-key refusal, per-model restore
  report (snapshot-only models named, wm restore(id)
  never misread as snapshot restore).
- 0.99.3 `runtime/shell/view-descriptors.js`: dock/
  notifications/tray/launcher view descriptors +
  `.tui` source generator (namespaced ids, escaping,
  icon fallback); generated source compile-checked.
- 0.99.4 `hosts/proof/proof-shell-host.sh` + shell
  checklist section + `docs/api-stability-audit.md`
  (readiness items, snapshot asymmetry, packed-encoding
  decision pending). Release status unchanged: **not
  ready for 1.0.0** — production-host integration,
  target-device validation, and the API-freeze commitment
  remain pending. Adapters are
  not `*-model.js`, so the R1-R60 catalog (61 files)
  is unchanged. Shell tests 216/216.

## 0.99.0 — rustos UI R59+R60: remote desktop, registry/audit (2026-12-23)

- `runtime/shell/remote-desktop-model.js` (R59):
  sharing policy (view-only/approval/clipboard/
  file-transfer/audio, session + idle limits),
  incoming requests approved with a permission
  subset that can never exceed requested ∩ policy,
  host-generated invite expiry, saved hosts with
  credential-bearing addresses refused, connect/
  clipboard/file-transfer/send-keys gates. Host
  owns transport/capture/auth; passwords, pairing
  and invite codes refused outright. Sharing
  restores off, sessions never restore.
- `runtime/shell/model-registry-model.js` (R60):
  R1-R60 catalog (61 model files + R4/R5 non-model
  rounds), consistency audit against the observed
  tree/sources/docs/version, and a 1.0 readiness
  checklist. Release status: **not ready for 1.0.0** —
  host integration, target-device validation, and the
  API-freeze commitment remain pending. The packed version encoding
  (major*10000+minor*100+patch) cannot represent
  0.100.0 (it collides with 1.0.0), so R60 shares
  0.99.0 until the 1.0 release is approved.
  Shell tests 204/204.

## 0.98.0 — rustos UI R58: VMs/containers (2026-12-23)

- `runtime/shell/virtualization-model.js`:
  host capacity/acceleration, VM + container
  guests, resource accounting with CPU overcommit
  and RAM reserve, lifecycle state machine,
  port-forward/shared-folder conflict refusal,
  snapshots, autostart plan, health. Host owns
  hypervisor/runtime; guest passwords/SSH keys
  refused. Live state never restores.
  Shell tests 198/198.

## 0.97.0 — rustos UI R57: storage/disks (2026-12-23)

- `runtime/shell/storage-disks-model.js`:
  host-reported disks/partitions (overlap/over-
  size/duplicate-mount validation), usage + SMART/
  wear/temperature/low-space health, mount/
  unmount/eject/unlock intents, format and
  partition create/delete/resize plans behind
  typed confirmation, check/TRIM seams, job queue
  (running format/partition jobs cannot cancel).
  System/boot partitions protected. Host owns
  block devices; encryption secrets refused.
  Devices restore unavailable. Shell tests 195/195.

## 0.96.0 — rustos UI R56: updates/firmware (2026-12-23)

- `runtime/shell/updates-firmware-model.js`:
  system/components/available updates, dotted
  version ordering (downgrades refused), check
  throttle + metered policy, download/install
  queue with disk/power/signature gates, firmware
  confirmation, no cancel while flashing, rollback
  + reboot seams, holds/defer/history/health.
  Host fetches/verifies/flashes; signing keys and
  credentials refused. In-progress restores
  interrupted. Shell tests 192/192.

## 0.95.0 — rustos UI R55: users/accounts (2026-12-23)

- `runtime/shell/users-accounts-model.js`: account
  metadata only — users/groups/sessions/policy/
  audit/health; create/delete/patch/password/
  switch/lock/logout intents with host-prompt
  credential setup; last-admin/current/system
  guards. Passwords, hashes, PINs, tokens and
  biometric templates refused outright, never
  stored or echoed; no auth claim. Sessions never
  restore. Shell tests 189/189.

## 0.94.0 — rustos UI R54: sound/audio mixer (2026-12-23)

- `runtime/shell/sound-audio-model.js`: output/
  input devices with profiles/sample rates,
  default selection with deterministic fallback,
  master + per-app stream mixer (effective volume/
  dB, clipping), routing rules, speaker/mic test
  seams. Host owns drivers/mixing; credentials
  refused. Devices restore unavailable, streams
  never restore. Shell tests 186/186.

## 0.93.0 — rustos UI R53: input devices/layouts (2026-12-23)

- `runtime/shell/input-devices-model.js`: host
  keyboards/mice/touchpads/pens/gamepads with
  preferences, keyboard-layout catalog + ordered
  active set and switching, keyboard/pointer/
  touchpad/pen/gamepad settings, chord bindings
  with conflict refusal and scope resolution,
  ephemeral event view. Host owns seat/keymaps;
  secrets refused. Devices restore disconnected.
  Shell tests 183/183.

## 0.92.0 — rustos UI R52: accessibility assistance (2026-12-23)

- `runtime/shell/a11y-assist-model.js`: magnifier
  (zoom/mode/follow, deterministic source-rect
  maths) + screen-reader speech queue (priorities,
  assertive preemption, pause/cancel/history,
  braille line, navigate intents). Host/AT speaks;
  pending speech never restores. Shell tests
  180/180.

## 0.91.0 — rustos UI R51: printers/scanners (2026-12-23)

- `runtime/shell/printers-scanners-model.js`:
  printers/scanners with capabilities/trays/
  supplies, default + per-printer defaults,
  capability-validated print queue (priority/hold/
  cancel/progress/retry) and scan jobs. Host owns
  drivers/spooler; credentials refused. Printing
  restores interrupted, queued held. Shell tests
  177/177.

## 0.90.0 — rustos UI R50: display/monitors (2026-12-23)

- `runtime/shell/display-monitors-model.js`:
  outputs/modes, logical-rect layout validation
  (overlap/primary/last-enabled), staged mirror/
  extend/auto-arrange, apply intent with
  keep-changes confirmation + timeout/failure
  revert, brightness/night-light. Host modesets;
  pending apply never restores. Shell tests
  174/174.

## 0.89.0 — rustos UI R49: bluetooth/devices (2026-12-23)

- `runtime/shell/bluetooth-devices-model.js`:
  adapters/devices, discovery scan session,
  pairing with numeric-comparison confirmation,
  connect/disconnect/forget intents, alias/trust/
  auto-connect/blocked preferences, stale prune,
  health. PINs/passkeys/link keys refused; host
  owns radios. Connections restore disconnected.
  Shell tests 171/171.

## 0.88.0 — rustos UI R48: backup/sync (2026-12-23)

- `runtime/shell/backup-sync-model.js`: backup/sync/
  mirror jobs (sources, destination, interval/daily/
  weekly schedule with fixed tz offset, retention
  keep-last/keep-days, include/exclude glob preview,
  encryption/compression/verify/bandwidth flags),
  run queue with concurrency cap + host progress
  (percent, throughput, ETA, capped errors),
  pause/resume/cancel, host restore points with
  retention prune plan (pinned/latest never pruned,
  confirmed prune intent), sync conflicts with
  resolution intents, restore/verify intents,
  destination capacity + health. Secret-shaped
  fields refused outright; host owns storage/
  transport/crypto. Running runs restore
  interrupted. Shell tests 168/168.

## 0.87.0 — rustos UI R47: network/Wi-Fi/VPN (2026-12-23)

- `runtime/shell/network-wifi-vpn-model.js`:
  interfaces (IP/CIDR/gateway/DNS/MAC validation,
  counter-delta rates), deterministic default-route
  pick, connectivity incl. captive portal, Wi-Fi
  scan grouping by SSID, saved networks, VPN
  profiles (routes/DNS/split-tunnel/kill switch —
  no default route while a kill-switch tunnel is
  down), data-usage totals, diagnostics intents,
  DNS/proxy settings. Credentials refused outright;
  host owns radios/DHCP/tunnels. Connections
  restore disconnected + stale. Shell tests 165/165.

## 0.86.0 — rustos UI R46: system monitor/process (2026-12-23)

- `runtime/shell/system-monitor-model.js`: host
  samples (CPU/per-core/load, memory/swap, disks,
  network counters with reset-safe rates, battery,
  temperatures, uptime), bounded history with
  series/average/peak, threshold alerts with
  hysteresis + cooldown, process list (sort/filter/
  search, parent tree, top consumers, pins) and
  service list; terminate/kill/suspend/resume/
  renice + service start/stop/restart intents with
  pid-1/self/protected refusal and kill/stop
  confirmation. No /proc or signal claim; restored
  readings are stale. Shell tests 162/162.

## 0.85.0 — rustos UI R45: file manager dual-pane (2026-12-23)

- `runtime/shell/file-manager-model.js`: left/right
  panes with tabs, navigation history, host-supplied
  listings (atomic validation, stale-request
  refusal), dirs-first sorting, hidden/search
  filtering, cursor + replace/toggle/range
  selection, bookmarks, host places/volumes, split
  ratio, swap/sync panes, copy/move-to-other-pane
  with conflict preview, trash (confirm-gated)/
  rename/new-folder/open/preview/properties
  intents. Host owns the filesystem (R14 queue
  behind transfers). Loading listings restore
  stale. Shell tests 159/159.

## 0.84.0 — rustos UI R44: password vault metadata (2026-12-23)

- `runtime/shell/password-vault-model.js`: metadata
  only — entries/folders/tags/search, host-reported
  strength/reuse/breach health + age/expiry views,
  lock/auto-lock/unlock backoff, audit log. Secret-
  shaped fields are refused outright, never stored;
  unlock/reveal/copy/generate/import/export/sync are
  host-crypto intents, snapshot always restores
  locked. No crypto claim. Shell tests 156/156.

## 0.83.0 — rustos UI R43: chat/social feed (2026-12-23)

- `runtime/shell/chat-feed-model.js`: channels with
  members/roles, posts/threads/reactions/likes/
  bookmarks/pins/polls, hashtags/mentions, edit +
  tombstone delete, report/hide moderation,
  mute/block filtering, unread/mentions, typing/
  presence expiry, drafts, send queue with capped
  retry, undo/redo. No service claim; queued sends
  restore failed. Shell tests 153/153.

## 0.82.0 — rustos UI R42: 3D scene editor (2026-12-23)

- `runtime/shell/scene-editor-model.js`: object
  hierarchy (cycle/depth refusal), transforms with
  grid/angle snap, materials/lights, selection,
  camera orbit/zoom/frame, keyframe interpolation
  sampling + loop tick, bounds, import/export/render
  intents, undo/redo. Host owns meshes/GPU; no
  geometry claim. Shell tests 150/150.

## 0.81.0 — rustos UI R41: audio editor waveform (2026-12-23)

- `runtime/shell/audio-editor-model.js`: tracks/clips
  in integer ms, host-supplied waveform peaks with
  downsample + fade envelope, normalise/mix-peak
  clipping check, gain/pan/mute/solo, markers/labels,
  selection loop tick, record/level/export seams,
  undo/redo. Host owns audio; no codec/DSP claim.
  Shell tests 147/147.

## 0.80.0 — rustos UI R40: video editor timeline (2026-12-23)

- `runtime/shell/video-editor-model.js`: project
  (fps/resolution), media assets, video/audio/text/
  overlay tracks and clips in integer ms (per-track
  overlap refusal, move/trim/split/duplicate/ripple
  delete, snapping to playhead/edges/markers),
  transitions/effects/volume/opacity/speed, playhead
  + in/out range with deterministic loop tick,
  markers/chapters, subtitle cues, export intent +
  host render-progress interface, undo/redo. Host owns
  media/render; no codec claim. Shell tests 144/144.

## 0.79.0 — rustos UI R39: PDF viewer/annotations (2026-12-23)

- `runtime/shell/pdf-viewer-model.js`: host-supplied
  document/page geometry and outline, navigation
  (label/two-page/continuous), zoom/fit/rotation,
  search over host-supplied page text, annotations
  (highlight/underline/note/ink rects, resolved),
  bookmarks, form-field values with required checks,
  print/save/copy intents, undo/redo. Host parses and
  renders; no PDF claim. Shell tests 141/141.

## 0.78.0 — rustos UI R38: database/table browser (2026-12-23)

- `runtime/shell/database-table-model.js`: typed
  tables (integer/real/text/boolean/date, primary
  key/unique/not-null/defaults, foreign-key check,
  indexes), row CRUD, filtered/sorted/paged query,
  aggregates/group-by, atomic CSV import + export,
  transaction begin/commit/rollback interface, read-only
  SQL intent guard, undo/redo. Host owns storage; no
  SQL engine claim. Shell tests 138/138.

## 0.77.0 — rustos UI R37: code editor (2026-12-23)

- `runtime/shell/code-editor-model.js`: open
  files/tabs (language by extension, dirty-close
  confirm), per-file cursor/selection, insert/delete,
  indent/outdent, toggle comment, duplicate/move
  lines, plain find/replace, host-supplied diagnostics
  with next-error jump, derived outline,
  breakpoints/bookmarks, settings, save/format/
  goto-definition intents, undo/redo. Host owns disk
  and language servers. Shell tests 135/135.

## 0.76.0 — rustos UI R36: drawing/paint layers (2026-12-23)

- `runtime/shell/drawing-paint-model.js`: canvas +
  layer stack (cap 64; visible/locked/opacity/blend,
  duplicate/move/merge-down with opacity baked in,
  confirm-gated clear/delete), brush/pencil/eraser
  strokes (point dedupe + caps) and placed shapes/text,
  bounds + topmost-visible hit-test, selection
  move/resize, tool/palette/eyedropper, flatten view
  with effective opacity, undo/redo, save/export
  intents. Host paints pixels; no raster/file claim.
  Shell tests 132/132.

## 0.75.0 — rustos UI R35: presentation (2026-12-23)

- `runtime/shell/presentation-model.js`: decks (cap
  200 slides) in 1000-wide slide space, layouts
  (title/title-body/two-column/image/blank), placed
  title/text/bullets/image/shape/chart elements,
  theme/size validation, notes/hidden/transitions,
  align/reorder, outline/search, presenter session
  skipping hidden slides with timed auto-advance tick,
  undo/redo, save/export intents. Host paints/presents.
  Shell tests 129/129.

## 0.74.0 — rustos UI R34: spreadsheet (2026-12-23)

- `runtime/shell/spreadsheet-model.js`: sparse sheets
  (cap 16 sheets / 100k cells), A1 addressing, safe
  formula language (arithmetic/compare, refs/ranges,
  SUM/AVERAGE/MIN/MAX/COUNT/COUNTA/ABS/ROUND/SQRT/IF,
  #CYCLE!/#DIV/0!/#REF!/#VALUE!/#NAME!), number
  formats, copy with relative-ref adjustment,
  insert/delete rows/cols rewriting references, sort,
  freeze/widths, CSV import/export, undo/redo,
  save/export intents. Host owns files.
  Shell tests 126/126.

## 0.73.0 — rustos UI R33: document editor (2026-12-23)

- `runtime/shell/document-editor-model.js`: blocks
  (cap 2000; heading/quote/code/list/check) of styled
  runs, selection insert/delete, mark toggling with
  run splitting, safe-link validation, split/merge/
  move/duplicate, find/replace, comments, outline,
  word/reading stats, Markdown/plain/HTML export,
  typography settings, undo/redo, save/export intents.
  Host owns files/rendering. Shell tests 123/123.

## 0.72.0 — rustos UI R32: games library/achievements (2026-12-23)

- `runtime/shell/games-library-model.js`: library
  (cap 1000) + collections, ranked search/sorts,
  semver update detection, install/update/uninstall
  interface (confirmation-gated, saved data retained), launch/session
  playtime, achievements (per-game cap 200; progress
  forward-only, secret titles hidden until unlock,
  points/completion), personal-best scores, throttled
  save-sync interface. No store claim; installing restores
  failed, a running session never restores.
  Shell tests 120/120.

## 0.71.0 — rustos UI R31: ebook/library reader (2026-12-23)

- `runtime/shell/ebook-library-model.js`: books
  (cap 2000) with ISBN-10/13 checksum validation and
  host import dedupe by externalId/ISBN, collections,
  ranked search/sorts, download interface, reader progress
  (finish/reopen, pace-based minutes-left), bookmarks
  + highlights with search, typography settings,
  daily reading goal/streak. Host owns files/rendering;
  downloading restores failed. Shell tests 117/117.

## 0.70.0 — rustos UI R30: voice recorder/transcription (2026-12-23)

- `runtime/shell/voice-recorder-model.js`: recording
  session (pause-excluded elapsed, level peaks,
  max-duration auto-stop), host save interface, recordings
  library (search/tags/favourite/trash, trim/export
  intents), playback speed/seek interface, transcription
  queue (one at a time, validated segments, retry
  cap 3, cancel). No mic/ASR claim; running work
  restores queued/interrupted. Shell tests 114/114.

## 0.69.0 — rustos UI R29: camera capture (2026-12-23)

- `runtime/shell/camera-capture-model.js`: host
  device/permission interface, settings clamped to the
  selected device (mode/flash/torch/zoom/exposure/
  resolution/aspect/timer), tap-focus, photo countdown
  firing once via tick, video pause/resume + cap
  auto-stop, recent captures (cap 50). No camera or
  location claim; permission and live capture state
  never restore. Shell tests 111/111.

## 0.68.0 — rustos UI R28: finance/budget (2026-12-23)

- `runtime/shell/finance-budget-model.js`: accounts,
  integer-cent income/expense/transfer transactions
  (splits must sum, string money parsing refuses a
  third decimal), host import dedupe by externalId,
  month summary, category budgets (ok/near/over) +
  deterministic forecast, recurring bills/income with
  short-month-clamped due dates and fire-once tick
  intents, savings goals. No bank/service claim;
  throttled finance-sync interface. Packed version fixed
  to match the string (6800 = 0.68.0; it had lagged
  at 6000). Shell tests 108/108.

## 0.67.0 — rustos UI R27: health/activity (2026-12-23)

- `runtime/shell/health-activity-model.js`: daily
  aggregates (replace-not-add, host owns counting),
  goals/streaks/averages/history at a fixed UTC
  offset, workouts + summary, sleep minutes/
  efficiency, vitals plausible-range validation +
  trend vs prior window, throttled health-sync interface.
  No sensor/medical/service claim. Shell tests
  105/105.

## 0.66.0 — rustos UI R26: mail inbox/compose (2026-12-23)

- `runtime/shell/mail-model.js`: system + custom
  folders, threads by normalised subject, ranked
  search, unread badge, batch select ops, drafts
  with recipient validation/dedupe, reply/reply-all/
  forward prefill with quoting, attachment metadata
  caps, send-state queue (queued/sending/sent/failed,
  retry cap 3). Mail-send intents only — no service
  claim; queued restores failed, never auto-sends.
  Shell tests 102/102.

## 0.65.0 — rustos UI R25: maps/places (2026-12-23)

- `runtime/shell/maps-places-model.js`: saved places
  (categories/tags/favourites/rating, near-duplicate
  refusal) in collections, viewport pan/zoom/bounds,
  ranked search, nearby by haversine with bearing/
  compass, recents, route-request + host-result interface
  (steps/ETA), throttled location-request interface.
  No tile/geocoding/routing/GPS claim; precise
  location and route never enter a snapshot.
  Shell tests 99/99.

## 0.64.0 — rustos UI R24: browser tabs/bookmarks/history (2026-12-23)

- `runtime/shell/browser-model.js`: generic tok-ui
  browser chrome (not Pluto): tabs with back/forward
  stacks, pinned cluster, closed-tab reopen, omnibox
  normalisation refusing unsafe schemes, bookmarks in
  folders, history visit counts + most-visited,
  suggestions; private tabs excluded from history/
  snapshot. Host loads pages. Shell tests 96/96.

## 0.63.0 — rustos UI R23: weather/clock world model (2026-12-23)

- `runtime/shell/weather-clock-model.js`: locations
  with fixed offsets, host-supplied forecast interface
  (current/hourly/daily validation, units, staleness,
  throttled refresh intent), world clock with day
  offset/daylight, alarms + timer tick. No fetch/DST
  claim. Shell tests 93/93.

## 0.62.0 — rustos UI R22: notes/tasks (2026-12-23)

- `runtime/shell/notes-tasks-model.js`: notes
  (pin/archive/tags/search/trash), tasks (lists,
  priority, due buckets/badge, recurrence spawning
  next occurrence, reminder tick + snooze),
  deterministic quick-capture parser. Host persists.
  Shell tests 90/90.

## 0.61.0 — rustos UI R21: photo gallery/albums (2026-12-23)

- `runtime/shell/gallery-model.js`: photo metadata,
  smart views/month buckets/search/paging, albums
  with cover + ordered membership, selection batch
  ops, soft trash with host delete intent, viewer
  state + rotate edit intent. Host owns files.
  Shell tests 87/87.

## 0.60.0 — rustos UI R20: software store/updates (2026-12-23)

- `runtime/shell/software-store-model.js`: catalog
  browse/search/categories, semver update detection,
  dependency-first install/update/uninstall intent
  queue (one active, progress never backwards, cancel
  queued/active), held updates + update-all, failed
  jobs leave the installed version untouched,
  previous-version rollback interface (rollback swaps).
  Host fetches/verifies. Shell tests 84/84.

## 0.59.0 — rustos UI R19: contacts/messages (2026-12-23)

- `runtime/shell/contacts-messages-model.js`: contacts
  with validated, globally-unique handles, favourites,
  search, merge (handles + threads fold); threads with
  drafts, unread/badge (muted excluded), pinned,
  send-state queued/sent/delivered/read/failed with
  capped retry. Message-send intents only — no
  service/transport claim; queued restores failed.
  Shell tests 81/81.

## 0.58.0 — rustos UI R18: calendar/reminders (2026-12-23)

- `runtime/shell/calendar-model.js`: events (all-day,
  location/calendar/notes), daily/weekly/monthly
  recurrence expansion (monthly skips short months),
  range/agenda/next-up/conflicts/search, reminders
  fire once via caller tick (late ok, never after
  end) with per-reminder snooze. Fixed tz offset, no
  DST or sync claim. Shell tests 78/78.

## 0.57.0 — rustos UI R17: media player queue/seek (2026-12-23)

- `runtime/shell/media-player-model.js`: queue
  (enqueue-next/move/remove/clear-upcoming), play
  order with repeat off/all/one and seeded
  deterministic shuffle (current stays first),
  caller-tick position, seek clamp/by/fraction,
  buffered, rate, volume/mute; media intents, host
  decodes. Snapshot restores paused. Shell tests 75/75.

## 0.56.0 — rustos UI R16: settings search + permissions (2026-12-22)

- `runtime/shell/settings-permissions-model.js`:
  categorised settings with ranked multi-token search
  + R3 validation/dirty/persistence interface; per-app
  permission ledger (allow/ask/deny, only requested
  permissions can be allowed, undeclared = deny),
  ask-prompt queue with allow/deny once/always,
  revoke-all/reset, audit log. Host enforces.
  Shell tests 72/72.

## 0.55.0 — rustos UI R15: terminal tabs/splits/search (2026-12-22)

- `runtime/shell/terminal-tabs-model.js`: tabs with
  split-tree panes (geometry/dividers, ratio clamp,
  close collapses), focus-direction by pane centre,
  activity/bell/exit flags, plain-text scrollback
  search (case/whole-word, match walk with wrap);
  spawn/close intents, host owns PTYs.
  Shell tests 69/69.

## 0.54.0 — rustos UI R14: files operations queue (2026-12-22)

- `runtime/shell/files-ops-model.js`: sequential
  copy/move/trash/rename intent queue, root
  containment + dest-inside-source refusal, conflict
  policies (fail parks/resolve, skip, replace,
  rename keep-both), progress, pause/cancel,
  partial-aware undo/redo from host-confirmed
  results. No filesystem touched. Shell tests 66/66.

## 0.53.0 — rustos UI R13: launcher frecency + folders (2026-12-22)

- `runtime/shell/launcher-grid-model.js`: frecency
  (launch-event log, 7-day half-life decay),
  recent/frequent/suggested with pins, app-grid
  folders (one folder per app, explicit top-level
  order, paging, folder-aware search), snapshot/
  restore validation. Shell tests 63/63.

## 0.52.0 — rustos UI R12: screenshot region and accessibility (2026-12-22)

- `runtime/shell/screenshot-model.js`: drag region
  select (normalise/clamp/too-small), aspect lock
  anchored + edge-shrunk, window/fullscreen modes,
  move/resize, delay — capture intent only, no pixels.
- `runtime/shell/a11y-model.js`: scale/contrast/
  reduced-motion/focus-ring validation, presets,
  snapshot/serialize persistence interface, paint tokens.
  Shell tests 60/60.

## 0.51.0 — rustos UI R11: lock/session/power (2026-12-22)

- `runtime/shell/session-power-model.js`: lock/unlock
  with host verifier interface (no auth claim, credentials
  never stored), failure backoff 1s doubling to 30s,
  idle warn/lock/suspend via caller tick, sleep
  immediate + restart/shutdown/logout confirm intents
  with expiry. Shell tests 57/57.

## 0.50.0 — rustos UI R10: tray/status + clock/calendar (2026-12-22)

- `runtime/shell/tray-clock-model.js`: status items
  priority/cap/overflow, battery/network/volume
  validation + derived states maintaining built-in
  items, pure epoch+offset clock/date, 6x7 calendar
  grid with week start, one-at-a-time popover.
  Shell tests 54/54.

## 0.49.0 — rustos UI R9: shell controller integration (2026-12-22)

- `runtime/shell/shell-controller-model.js`: one
  dispatch interface over WM/dock-visibility/switcher/
  workspaces/notifications (instances injected, any
  omittable), fixed pointer/key precedence, focus/MRU/
  dock-overlap sync, apply-rect + workspace-visibility
  intents, deterministic nowMs, no host claim.
  Shell tests 50/50.

## 0.48.0 — rustos UI R8: workspaces + tiling (2026-12-22)

- `runtime/shell/workspaces-model.js`: 1-9 named
  workspaces, switch/move/follow, add/remove/rename caps
  with window rehoming, tile halves/quarters/center/
  maximize with exact gap geometry, restoreRect kept
  across re-tile, work-area recompute, shortcut interface
  (super+1..9, super+arrows/u/i/j/k/c, ctrl+alt+arrows).
  Model only; host applies rects. Shell tests 46/46.

## 0.47.0 — rustos UI R7: notifications + clipboard (2026-12-22)

- `runtime/shell/notifications-model.js`: priority queue,
  visible cap + promotion/demotion, TTL only while
  visible, DND (critical bypass), coalesce by id/
  dedupeKey, actions intents, queue-cap eviction.
- `runtime/shell/clipboard-model.js`: history only, no OS
  clipboard claim; dedupe, pin-first + pin protection,
  search, sensitive refused, truncation flagged,
  snapshot/restore interface. Shell tests 41/41.

## 0.46.0 — rustos UI R6: dock auto-hide + Alt-Tab (2026-12-22)

- `runtime/shell/dock-visibility-model.js`: edge reveal,
  hide/reveal delays via host tick, pin, dock-focus hold,
  overlap (intelligent) hide mode, slide offset.
- `runtime/shell/window-switcher-model.js`: Alt-Tab MRU
  cycle snapshot, commit/cancel, minimized restore
  intent, key interface. Shell tests 35/35.

## 0.45.0 — rustos UI R5: specified window controls (2026-12-22)

- Window controls applied consistently: minimize
  horizontal solid blue rocket #3366FF, maximize Violet
  square, restore blue-front/Violet-back double-ring,
  close red pixel-delete B (sparse form, one
  7-pixel list). wm-model descriptors +
  `controlAnimation()` launch/orbit/dissolve frames
  (reduced-motion aware); core native + HTML glyphs;
  both wgpu examples (orbit integrated, launch/dissolve
  action animation modelled, not yet host-integrated).
  Shell tests 29/29, core suite 840/840,
  rustos_shell selftest 46/46, drag_window 29/29.
  Target-device glyph validation is pending.

## 0.44.0 — rustos UI R4: GPU shell demonstration (2026-12-22)

- `crates/tokui-wgpu/examples/rustos_shell.rs`: alternate-
  theme desktop, left dynamic dock that changes tools by active app
  (Pluto/paint/risky/RustyIDE/launcher/terminal/files/settings),
  8 draggable/resizable/focus-stacked windows, blue minimize
  line, Violet maximize outline, red close ring, FPS and
  adapter indicator,
  explicit software/no-adapter labelling. Selftest 44/44.
  Target-device HD 4600 validation is pending:
  `cargo run --release --example
  rustos_shell` in `crates/tokui-wgpu`.

## 0.43.0 — rustos UI R3: app shells model (2026-12-22)

- `runtime/shell/apps-model.js`: launcher ranked search,
  terminal ANSI/CR/scrollback/history/argv, files
  sort/filter/nav intents, settings validation, dirty state, and persistence
  interface. Existing live components not reintegrated (no module
  loader); contracts in `docs/rustos-shell-models.md`.

## 0.42.0 — rustos UI R2: WM chrome model (2026-12-22)

- `runtime/shell/wm-model.js`: drag/resize 8-edge/focus/z,
  min/max/restore/close/snap/ghost, titlebar clamp, taskbar
  toggle, alternate-theme control rects/tokens, snapshot shape
  matching `shell.state()`.

## 0.41.0 — rustos UI R1: dynamic dock (2026-12-22)

- `runtime/shell/dock-model.js` + `dock.{js,tui}`: left
  vertical OS-owned dock, app-published icons swap on active
  app, tooltip title+desc, click dispatch `dock:<app>:<id>`,
  edit add/remove/move, in-app fallback off rustos.
- `shell.publishDock/unpublishDock` in prelude (queued,
  capped, app cannot publish over another). Host
  publish-dock routing is not yet integrated; the fallback
  is available.
- Shell model tests 28/28 (`node
  runtime/shell/shell-models.test.mjs`).

## 0.40.1 — Draggable 3D GPU demonstration (2026-12-22)

- Native `crates/tokui-wgpu/examples/drag_window.rs`: draggable
  alternate-theme tok-ui window, lit 3D torus/cube/particles via
  wgpu, orbit/zoom, SHAPE/SPIN/STRESS controls, FPS and adapter name shown,
  explicit software/no-adapter labelling. Selftest 29/29.
- `examples/drag-window.html` WebGL tablet preview (labelled, not
  tok-ui wgpu) + node test 18/18. Target-device HD 4600
  validation is pending.

## 0.40.0 — Round 36: OpenType interface (2026-12-22)

- **Shaping plan, not GSUB/GPOS parsing**:
  `tu_ot_features()` (tag/default/paint list),
  `tu_ot_feature_supported(tag)`,
  `tu_text_kern(a, b)` (thousandths of a cell) and
  `tu_text_ot(s, features)` JSON plan — per cluster
  feature (liga/dlig/kern/frac/smcp/case/tnum/onum/
  zero/none), substitute codepoint, advance cells
  (consumed ligature/fraction clusters advance 0),
  `kern_after`, glyph native/placeholder. Feature
  string comma/space separated, `-tag`/`tag=0`
  disables; liga+kern default on. Tok/C/Rust
  (`ot_features`/`ot_feature_supported`/`text_kern`/
  `text_ot`). Ligature glyphs U+FB00..FB04
  (ff/fi/fl/ffi/ffl) paint natively; frac 1/4-1/2-3/4
  and smcp substitutes are native glyphs.
  Example `examples/round36.tui`.
- Tests: suite 830 -> 839, Tok lib 188 -> 193,
  C 86 -> 88. Known limitations: kern is plan-only (native
  paint stays monospace), dlig/case/onum substitutes
  host-supplied (subst 0), no font file read, no
  Arabic/Indic shaping (placeholder + missing).

## 0.39.0 — Round 35: Greek + Cyrillic glyphs (2026-12-22)

- **Tok Mono paints Greek + Cyrillic**: Greek
  capitals/lowercase/final sigma + tonos/diaeresis
  (incl. ΐ/ΰ double mark), Cyrillic А-я + Ё +
  Ukrainian ЄІЇҐ. True Latin lookalikes reuse the
  ASCII bitmap (Alpha=A, Ve=B, En=H — same shape,
  documented cross-script collision), the rest are
  procedural strokes in canonical 10x20 coords;
  Cyrillic lowercase is the small-cap form except
  а/е/о/р/с/у/х. Combining marks compose onto
  Greek/Cyrillic bases (key 0x120000+base*16+mark),
  so α + U+0301 paints ά. `tu_glyph_supported` /
  `tu_text_missing` / `tu_text_shape` report the
  new coverage unchanged in shape. Example
  `examples/round35.tui`.
- Tests: suite 820 -> 830, Tok lib 186 -> 188,
  C 85 -> 86; Greek/Cyrillic/tonos atlas bitmaps
  pairwise distinct within each set, none
  placeholder, both examples compile. Known limitations:
  no CJK/Arabic/Hebrew/Armenian/Georgian or Greek
  Extended polytonic glyphs yet.

## 0.38.0 — Round 34: animated WebP, lossless frames (2026-12-22)

- **ANIM/ANMF decode in pure Tok**: VP8X canvas,
  background colour, loop count (plays; reported
  APNG-style plays-1, 0 = forever), frame rects
  (x/y stored halved), durations (0 clamps to
  100ms), blend (alpha-over vs overwrite) and
  dispose-to-background flags. The frame covering
  the host clock composites (CLI `--time`, the
  GIF/APNG interface); retained source live-advances on
  `tu_set_time` (Round 28 interface, no recompile).
  VP8L core factored out (`wp_decode_l`) and shared
  with the still path; ICCP/EXIF apply to the
  composited canvas. Format 7 = `webp-anim`
  (`tu_image_format(_name)` Tok/C/Rust, draw JSON).
  Example `examples/round34.tui` (4x250ms,
  `make_round34_image.py` pure-stdlib encoder;
  PIL/libwebp reads it back, 4 frames).
- Tests: suite 808 -> 820, Tok lib 183 -> 186,
  C 83 -> 85; libwebp animated fixture decodes,
  constructed blend/dispose/loop/finished-hold
  pixel-exact. Known limitation: lossy VP8 frames (and
  ALPH) are the explicit line-numbered error when
  the clock needs them; frame cap 256.

## 0.37.0 — Round 33: non-ASCII glyphs + shaping interface (2026-12-22)

- **Tok Mono past ASCII**: Latin-1 letters/symbols,
  Latin Extended-A, and common punctuation/symbols/
  arrows (EUR/GBP/YEN, (c)/(r)/TM, fractions,
  guillemets, dashes, quotes, arrows, check/cross,
  star/heart/suits, math signs) paint natively --
  base bitmap + diacritic composed at atlas time
  into the cell headroom, symbols procedural in
  canonical 10x20 coords, both scales. Combining
  marks (U+0300..U+0328 set: grave/acute/circumflex/
  tilde/diaeresis/ring/cedilla/macron/breve/caron/
  double-acute/ogonek/dot/slash) compose onto their
  cluster base: e + U+0301 paints the precomposed
  e-acute glyph, byte-identical in the atlas.
- **Shaping interface queries** Tok/C/Rust:
  `tu_glyph_supported(cp)`, `tu_text_missing(s)`
  (clusters needing a host font), `tu_text_shape(s)`
  JSON cluster list (off/len/cp/cells/dir/glyph
  native|placeholder/joining isolated|initial|
  medial|final for Arabic-script/ligature flag for
  fi/fl/ff starts). Example `examples/round33.tui`.
- Tests: suite 796 -> 808, Tok lib 179 -> 183,
  C 81 -> 83; Latin-1 + Ext-A atlas bitmaps
  pairwise distinct (<=2 collisions allowed, none
  placeholder) at label scale, heading scale too.
  Known limitations: no OpenType GSUB/GPOS and no Greek/
  Cyrillic/CJK/Arabic/Hebrew glyphs natively yet --
  those clusters paint the placeholder and report
  `missing`; hosts and browsers provide shaping.

## 0.36.0 — Round 32: OS accessibility bridge interface (2026-12-22)

- **Bridge JSON out**: `tu_a11y_bridge_json(platform)`
  for atspi/uia/ax/generic — Round 24 tree with stable
  ids, platform role names (mapping table +
  `tu_a11y_platform_role` query), states/values,
  supported actions per node, and queued live events
  translated to platform event names. CLI
  `--a11y-bridge OUT [--a11y-platform NAME]`.
- **Actions in**: `tu_a11y_action` (press/toggle/
  select/expand/collapse/increment/decrement/focus)
  and `tu_a11y_set_value` (textbox/slider/select)
  mutate the live tree, repaint, and queue new
  activate/state/focus events. Tok/C/Rust. Example
  `examples/round32.tui` (+ html/png/bridge json).
- Tests: suite 780 -> 796, Tok lib 170 -> 179,
  C 77 -> 81. Known limitation: no AT-SPI/UIA/AX OS calls
  in-tree; the host bridge owns them.

## 0.35.0 — Round 31: WebP lossless VP8L (2026-12-22)

- **Pure-Tok VP8L decoder**: all four transforms
  (predictor/cross-colour/subtract-green/colour-
  indexing), meta prefix codes (cap 128 groups),
  colour cache, LZ77 + plane distances; VP8X
  containers with ICCP matrix profiles applied
  (kind 4, else kind 3) and EXIF orientation.
  Draw JSON `"format"` + `tu_image_format(_name)`
  Tok/C/Rust (5 = WebP). Lossy VP8 / animated WebP
  are explicit line-numbered errors. Example
  `examples/round31.tui` (pure-stdlib literal VP8L
  encoder for the art).
- Tests: suite 764 -> 780, Tok lib 169 -> 170,
  C 76 -> 77; libwebp fixtures pixel-exact
  (predictor/cross-colour/subtract-green/palette/
  cache/LZ77/VP8X-ICC/EXIF). Known limitations: side cap
  1024, meta groups cap 128.

## 0.34.0 — Round 30: drag-drop and accessibility live events (2026-12-22)

- **Live event queue** (ring of 64, monotonic seq):
  drag-start / drag-over (target change only) / drop /
  drag-cancel / reorder from the host drag session,
  focus from `tu_focus_set`, announce from
  `tu_announce(id, text)`. `tu_event_count/kind/seq/
  source/target/text/assertive/clear` Tok/C/Rust
  (`events()` -> `Vec<LiveEvent>`); drain + clear,
  seq tells new from seen across compiles (queue
  clears on compile). `live=polite|assertive|off`
  prop: HTML `aria-live`, accessibility JSON `live` field,
  assertive honoured by announce. HTML drag script
  dispatches `tokui-drag-start/over/cancel` (+ the
  existing `tokui-drop`) and speaks drag state into
  an injected aria-live region. Example
  `examples/round30.tui` (+ html/png/accessibility JSON).
- Tests: suite 753 -> 764, Tok lib 164 -> 169,
  C 74 -> 76. Known limitations: announce text is the latest
  only (older announce events keep kind/source/
  assertive, text reads current), no OS screen-reader
  bridge in-tree (host drains the queue).

## 0.33.0 — Round 29: text shaping / bidi interface (2026-12-22)

- **UTF-8 cell measure**: combining marks, variation
  selectors and ZWJ chains 0 cells, East-Asian wide +
  emoji 2, everything else 1 (the U+25CF circular marker
  is 1 cell, previously 3 bytes). Wrap/ellipsis break on
  cluster boundaries, never inside a sequence; invalid
  bytes are 1 cell each. **Bidi interface**: base direction
  from `dir=ltr|rtl|auto` or first strong character
  (Hebrew/Arabic = RTL), RTL lines right-align by
  default, glyphs paint in visual run order (UAX#9
  subset: neutrals and digits attach, RTL runs reversed,
  run order reversed under RTL base). Scene text ops
  carry `dir:"rtl"`, HTML emits `dir=` + `[dir=rtl]`
  CSS, and accessibility JSON carries `dir`. Queries
  `tu_text_cells/dir/visual` Tok/C/Rust
  (`text_cells/text_is_rtl/text_visual`). Example
  `examples/round29.tui` (+ html/png).
- Tests: suite 740 -> 753, Tok lib 160 -> 164,
  C 72 -> 74. Known limitations: no OpenType shaping (Arabic
  joining/ligatures) and no non-ASCII glyphs in Tok
  Mono yet — clusters paint one placeholder glyph
  natively; HTML/browser shapes for real. Caret/
  selection indices stay byte indices into value=.

## 0.32.0 — Round 28: animation live advance (2026-12-22)

- **Compile once, `tu_set_time` walks the frames.**
  Animated GIF/APNG images retain their source bytes
  in a static 8 MiB pool at compile; when the clock
  leaves the interval the pooled frame covers,
  `tu_set_time` re-decodes that image in place
  (forwards, backwards, across loop wraps; finished
  finite loops hold the last frame). Draw ops,
  layout and image indices never move; a failed
  re-decode or missing pool headroom keeps the old
  frame. `tu_image_frame` Tok/C/Rust
  (`image_frame`) reports the pooled frame index.
  Example `examples/round28.tui` (+ html/png at
  `--time 500`).
- Tests: suite 729 -> 740, Tok lib
  155 -> 160, C 68 -> 72. Known limitations: sources over the
  retained-pool budget hold the compiled frame
  (advance by recompile, the previous interface); `.tdl`
  images are not retained.

## 0.31.0 — Round 27: ICC profile application (2026-12-22)

- **Matrix RGB ICC profiles convert to sRGB at
  decode, colour kind 4.** PNG `iCCP` inflated in
  Tok (soft failure, never a compile error), JPEG
  APP2 `ICC_PROFILE` segments reassembled in
  sequence order. rXYZ/gXYZ/bXYZ columns through
  Bradford D50->D65, rTRC/gTRC/bTRC `curv`
  (identity/gamma/table) and `para` (types 0-4),
  integer fixed point; header rendering intent
  reported. LUT-only, CMYK, grey and malformed
  profiles keep kind 3 with the Round 26 gAMA/cHRM
  fallback (PNG) or as-stored pixels (JPEG).
  Example `examples/round27.tui` (+ html/png;
  `make_round27_image.py` sRGB/P3-ICC/linear-ICC
  panels match, max diff 3/255).
- Tests: suite 715 -> 729, Tok lib 154 -> 155, C 67 -> 68.
  Known limitations: no per-intent LUT rendering (matrix
  path is relative-colorimetric), 1 MiB profile
  cap, grey images do not take RGB profiles.

## 0.30.0 — Round 26: colour-management interface (2026-12-22)

- **Pool pixels are sRGB; painters unchanged.** PNG
  precedence: iCCP (kind 3, reported not applied,
  gAMA/cHRM fallback conversion when present) > sRGB
  chunk (kind 1, identity, intent reported) >
  gAMA/cHRM (kind 2, converted at decode) > assumed
  sRGB (kind 0; GIF/PPM/PAM, JPEG without APP2 ICC;
  JPEG ICC_PROFILE is kind 3). Integer fixed-point
  conversion: decode LUT (gAMA 0.45..0.46 = sRGB TRC,
  else pure power), cHRM primaries matrix Q12 (grey
  neutral), sRGB encode LUT, Q16 log2/exp2.
  `tu_image_colour/gamma/intent` Tok/C/Rust
  (`image_colour`); draw JSON images carry
  colour/gamma/intent. Malformed/late colour chunks
  ignored, first valid wins. Example
  `examples/round26.tui` (+ html/png;
  `make_round26_image.py` sRGB/linear/P3 panels).
- Tests: suite 702 -> 715, Tok lib 153 -> 154,
  C 66 -> 67. Known limitations: ICC not applied, no Bradford
  adaptation, 16-bit high byte before conversion.

## 0.29.0 — Round 25: APNG animation (2026-12-22)

- **APNG decode in pure Tok** (acTL/fcTL/fdAT over the
  Round 5 PNG decoder): sequence validation, frame
  rects, all colour types/depths/interlace per frame,
  split data chunks. fcTL before IDAT = IDAT is
  frame 0; otherwise the default image is a poster,
  not part of the animation. Blend SOURCE/OVER,
  dispose leave/clear-rect/restore-previous, eXIf
  orientation once on the composited canvas. The
  frame covering the host clock at compile time
  composites (CLI `--time`, the Round 23 GIF interface);
  delay num/den (den 0 = 100, 0ms clamps to 100ms),
  num_plays 0 forever / n plays then hold last,
  reported via `tu_image_frames/duration/loop` in
  GIF loop terms. Draw-list JSON images carry
  frames/duration/loop (additive; .tdl unchanged).
  Example `examples/round25.tui` (+ html/png;
  `make_round25_image.py` 4 frames x 250ms).
- Tests: suite 679 -> 702, Tok lib 152 -> 153,
  C 65 -> 66. Known limitations: advance by recompile at a
  new clock time, later frames chunk-validated not
  decoded, no colour management (unchanged).

## 0.28.0 — Round 24: accessibility tree export (2026-12-22)

- **Native accessibility tree JSON** (`tok-ui-a11y` v1):
  `tu_a11y_json()` Tok / `tokui_a11y_json()` C /
  `Tokui::a11y_json` Rust / CLI `--a11y OUT.json`.
  Role/name/id/bounds/states/children per visible
  node (role=/aria= honoured, checked/selected/
  expanded/disabled, values, table row/col/spans,
  heading level 2); decorative and hidden-at-width/
  closed-tree/unopened-menu nodes pruned; root null
  after parse_tdl/composite. Example
  `examples/round24.tui` (+ html/png/accessibility JSON).
- Tests: core 673 -> 679, Tok lib 152, C 65 (Round
  23+24 checks together: 149 -> 152, 62 -> 65).
  Known limitations: static snapshot per compile, no live
  regions/focus events, layout groups retained.
- Packed version corrected to the documented formula
  (2800 = 0.28.0; it had drifted to 2400).

## 0.27.0 — Round 23: GIF decode + animation clock (2026-12-22)

- **GIF87a/89a decode in pure Tok**: LZW (12-bit
  dictionary growth, clear codes), global/local
  palettes, interlace, transparency, disposal 0-3,
  NETSCAPE2.0 loop. The frame covering the host
  clock at compile time composites onto the logical
  screen (CLI `--time` sets it before compiling);
  delay 0/1cs clamps to 100ms, infinite loops wrap,
  finite loops hold the last frame.
  `tu_image_frames/duration/loop` Tok/C/Rust report
  totals (stills 1/0/-1). Example
  `examples/round23.tui` (+ html/png;
  `make_round23_image.py` 4 frames x 250ms).
- Tests: core -> 673 (noise full-buffer vs the
  Python encoder, interlace+local palette,
  transparency, disposal 2/3, time/loop selection,
  corrupt errors, example); cross-checked against
  PIL-encoded GIFs in the test environment (noise + animated
  loop) — not a test dependency. Known limitations: advance
  by recompile at a new clock time (tu_set_time
  alone does not re-decode), disposal 2 clears to
  transparent, no colour management (unchanged).

## 0.26.0 — Round 22: area-average downscale (2026-12-22)

- **Bilinear downscale area-averages** (CPU reference
  painter): each dst pixel integrates its exact src
  footprint with fractional edge weights, separable
  with an upscale axis's bilinear taps, premultiplied
  (transparent RGB cannot bleed), clamped to the src
  crop. Nearest, 1:1 and pure upscale byte-identical.
  **wgpu painter**: bilinear textures carry a
  CPU-generated premultiplied mip chain (`mip_chain`/
  `mip_levels`/`mip_chain_bytes`; cache bytes include
  mips), linear sampler + shader derivatives pick the
  level; nearest binds a base-level-only view (lod
  clamp 0), glyph atlas single-level. No adapter is
  still an explicit typed error; the host falls back to
  CPU, and software rendering is never selected silently. Example
  `examples/round22.tui` (+ html/png;
  `make_round22_image.py` 192x192 fine detail shown
  96x96 both filters).
- Tests: core 644 -> 651 (checker average vs nearest
  alias, 1:1 identity, fractional 48->32 footprint,
  anamorphic, premultiplied alpha, round22 example),
  tokui-wgpu 13 -> 14 (mip chain/levels/bytes/odd
  dims/premultiplied headless; test environment adapter tests
  assert the explicit no-adapter fallback). Known limitations: GPU
  mip approximates the CPU exact average (odd-dim
  fold, crop-edge bleed possible); HD 4600 validation is pending.

## 0.25.0 — Round 21: PNG eXIf orientation (2026-12-22)

- **PNG `eXIf` orientation honoured at decode** (pure
  Tok): bare TIFF payload before IDAT through the new
  shared `exif_orient` parser (JPEG APP1 refactored
  onto it, behaviour unchanged) — IFD0 tag 0x0112,
  1..8, II/MM, bounds-checked. Displayed-order pool
  write, displayed size swapped for 5..8, alpha and
  Adam7 scatter compose. Malformed/out-of-range,
  late (after IDAT) or second eXIf ignored with
  pixels as stored, never an error; first valid wins.
  Example `examples/round21.tui` (+ html/png;
  `make_round21_image.py`: stored 96x64, eXIf 6,
  displayed 64x96).
- Tests: core 629 -> 644 (all 8 orientations
  full-buffer vs Python transform, big-endian,
  bad-magic/9/truncated/late ignored, first-wins,
  round21 example). Known limitations: IFD0 only, no colour
  management (unchanged).

## 0.24.0 — Round 20: EXIF orientation (2026-12-22)

- **EXIF orientation honoured at JPEG decode** (pure
  Tok): APP1 `Exif\0\0` TIFF IFD0 tag 0x0112, values
  1..8, both byte orders (II/MM), every offset bounds-
  checked against the segment. Pixels land in the image
  pool already rotated/flipped and `img_w`/`img_h` are
  the displayed size (swapped for 5..8), so fit/scale,
  draw list, HTML embed and wgpu upload need no
  orientation logic — phone photos land upright like in
  a browser. Malformed, out-of-range or non-Exif APP1
  (XMP) is ignored with pixels as stored, never an
  error; first valid Exif APP1 wins. Baseline and
  progressive both (orientation applies at pool
  write-out). Example `examples/round20.tui` (+ html/
  png; `make_round20_image.py` inserts EXIF 6 into the
  Round 11 art: stored 96x64, displayed 64x96).
- Tests: core 614 -> 629 (all 8 orientations full-
  buffer vs the Python transform of the as-stored
  decode, big-endian TIFF, bad-magic/9/0/XMP ignored,
  first-wins, round20 example). Known limitations: IFD0 only
  (no EXIF sub-IFD/thumbnail), no colour management
  (unchanged), PNG eXIf not read.

## 0.23.0 — Round 19: rowspan=0 (2026-12-22)

- **Table `rowspan=0`, the HTML span-to-end form**:
  a cell covers every remaining row of its contiguous
  head/body section — a head span stops at the body, a
  body span runs to the last row, and adding a row
  grows the span. Authored value is kept (`n_rspan`,
  HTML emits `rowspan="0"`); `table_place` resolves the
  effective span (`n_erspan`) that placement, heights
  (incl. `h=` deficit distribution), paint deferral,
  hit test and sort all read, so rowspan=0 can never
  overflow or cross sections. `rowspan=-1`/13+ and
  non-cell rowspan=0 are line-numbered errors (range
  message now `0..12`). Table sort pins a rowspan=0
  body group last — it spans to the end by definition,
  sorting it up would cover rows it never covered;
  groups before it sort normally. Example
  `examples/round19.tui` (+ html/png).
- Tests: core 605 -> 614, Tok lib 147 -> 149 (body/
  head section ends, colspan+rowspan=0 block, last-row
  rowspan=0 as plain cell, error cases, hit height,
  sort pinning, round19 example). Known limitations: sections
  are contiguous head/body runs (interleaved head rows
  form separate sections, as authored); sort key of a
  pinned group has no effect by construction.

## 0.22.0 — Round 18: target-host validation preparation (2026-12-22)

- **Validation preparation for each pending target-host
  check** (`hosts/proof/`): one script and checklist per
  host — `proof-linux-hd4600.sh` (wgpu rendering on the
  reference system; the adapter must identify as HD 4600,
  and NO ADAPTER, llvmpipe, or SwiftShader is a failed
  validation result, not a pass),
  `proof-macos.sh`, `proof-windows.ps1`/`.cmd`,
  `proof-android.sh` (production NDK compilation; device
  demonstration blocked on the missing aarch64 libtokui
  object), `proof-ios.sh` (production SDK compilation, device and
  simulator; signed-device validation blocked on signing
  team and
  arm64 libtokui). Prerequisites checked first,
  compile-only validation labelled and opt-in
  (`TOKUI_PROOF_COMPILE_ONLY=1`), every script ends
  `COMPLETED SUCCESS!!!` / `COMPLETELY FAILED!!!`.
  `hosts/proof/README.md` matrix + `CHECKLISTS.md`
  evidence fields; iOS `Info.plist` version updated
  0.12.0 -> 0.22.0. Example `examples/round18.tui`
  (+ html/png); dist/install now include `hosts/proof/`
  and `docs/chrome-seam.md`.
- Tests: core 602 -> 605 (round17/18 examples +
  validation-preparation suite), static checks 36/36
  (`hosts/tests/test_proof_prep.py`; no target-host
  validation is claimed).
  Test-environment execution of the HD 4600 script reports
  failure through the explicit no-adapter fallback; this is
  the expected result and is not a pass. Known limitations:
  no target host was available in the test environment, and
  device and reference-system validation remain pending.

## 0.21.0 — Round 17: chrome prototype interface (2026-12-22)

- **Browser chrome prototype interface, tok-ui
  demonstration only** (`runtime/demo/chrome.{tui,js}`,
  contract `docs/chrome-seam.md`): this is not a Pluto
  implementation. The Pluto bookmark dock remains a
  prototype and is not yet integrated, and no Pluto source
  code was modified. Host owns tabs/history/bookmarks/page/
  loading; chrome is a pure view emitting intents
  (`onTab`/`onCloseTab`/`onNewTab`/`onNavigate`/
  `onBookmark`/`onAddBookmark`/`onRemoveBookmark`/
  `onNav`/`onStar`), host answers via `setProps`.
  Horizontal tabs with close/new, address draft
  editing (click, type, Backspace, Enter/Go,
  Escape cancels), back/forward disabled from props,
  vertical icon-only bookmark dock (initial badge,
  tooltip title+desc, hide/show auto-hide simulation,
  edit/save star with remove + add), loading label +
  progress, page slot. Host simulation
  `runtime/demo/chrome-demo.{js,tui}`; example
  `examples/round17.tui` (+ html/png).
- Tests: runtime imports 39 -> 48 (included demonstration
  intents end-to-end, address draft/Escape, loading +
  page slot props). Known limitations: 12 tab/bookmark
  dispatch cap stated, no favicon fetch, delayed
  dock tooltips ellipsize natively when shown (HTML
  carries full text), loading overlay/address
  gradient are host-composited paint, not chrome.

## 0.20.0 — Round 16: progressive JPEG (2026-12-22)

- **Progressive JPEG decode, pure Tok** (SOF2, beside
  baseline SOF0/SOF1): spectral-selection and
  successive-approximation scans — DC first/refine,
  AC first (run/size of Al-shifted coefficients, EOBRUN,
  ZRL), AC refinement (new coefficients at 1<<Al,
  correction bits, EOBRUN correction-only blocks),
  restart markers reset prediction+EOBRUN per scan,
  DHT/DQT redefinition between scans, DC scans need
  only the DC table / AC only the AC table. Coefficients
  accumulate in i32 planes (MCU-padded block grid, cap
  4,194,304 entries); dequantize + integer IDCT once at
  EOI into the baseline planes/pool (fit, scale, draw
  list, HTML, wgpu unchanged). Grey, 4:4:4/4:2:2/
  4:2:0/4:1:1, Adobe CMYK/YCCK; nearest chroma as
  baseline. A component with no DC scan at EOI is a
  truncated-frame error. Example `examples/round16.tui`
  (+ html/png; libjpeg art embedded by
  `make_round16_image.py`).
- Tests: core 595 -> 602 (libjpeg progressive fixtures
  444/420/grey/restart/CMYK + the old progressive-error
  fixture now decoding, truncated-progressive error,
  round16 example). Known limitations: arithmetic/lossless/
  12-bit/hierarchical still errors; EOI required.

## 0.19.0 — Round 15: scoped slots (2026-12-22)

- **Scoped slots** (runtime prelude): child passes data
  into parent slot content per occurrence —
  `ui.slot("row", fallback, {item, index})` /
  `ui.slot("row", scope)` / `ui.slot(scope)` /
  `ui.slot(null, fallback, scope)`; parent source
  (children/slots props or children block) reads
  `{{item}}`/`{{index}}`/`{{owner.name}}` placeholders
  (scalar substitution like `{{prop}}`, escaped in
  strings, raw outside, unknown visible, dotted lookup
  also for props). Substituted before parent expansion/
  namespacing, so scoped ids (`id=pick-{{index}}`) stay
  the parent's. One occurrence per `ui.slot` call in
  the child's template render, each with its own scope
  + fallback — lists splice per row. Demo
  `runtime/demo/scoped-demo.js` + `rows.{tui,js}`;
  example `examples/round15.tui` (+ html/png).
- Tests: runtime imports 33 -> 39 (included demonstration click,
  JS-embed items/escaping/dotted, scoped fallback,
  default-slot two scopes). Known limitations: static
  `{{slot:name}}` unscoped, scalar scope values only.

## 0.18.0 — Round 14: declarative children blocks (2026-12-22)

- **Children-block syntax for declarative embed**
  (runtime prelude): `embed "card.tui" key=card {
  slot header { label "H" id=head } label "default"
  slot footer { button "ok" id=ok } }` — top-level
  block content is the default slot, top-level
  `slot name { ... }` blocks are named slots (bare
  `slot { ... }` feeds the default). Identical
  semantics to `ui.embed` children/slots props: slot
  ids stay the parent's and route there, keyed state
  survives re-renders, content re-renders with the
  parent template. Block wins over same-named props;
  empty block leaves the child fallback; repeated slot
  name replaces. Nested embeds with their own blocks
  work inside slot content; braces in strings/comments
  don't end the block; unclosed block renders a
  visible error panel (siblings keep running).
  Demo `runtime/demo/children-demo.js` + `card.tui`;
  example `examples/round14.tui` (+ html/png).
- Tests: runtime imports 26 -> 33 (named/default slots,
  parent-id routing, braces in strings/comments, nested
  embed in slot, included demonstration, unclosed-block panel).
  Core suite 595/595 after Rounds 13+14. Known limitations: slot
  blocks top-level only, no scoped-slot props.

## 0.17.0 — Round 13: CPU region repaint (2026-12-22)

- **CPU dirty-rect repaint, matching wgpu `paint_dirty`**:
  `tu_dirty_reset/add/count` stage up to 64 rects
  (cleared on compile/parse_tdl, bad sizes rejected),
  `tu_paint_dirty()` clears each rect to transparent in
  the retained framebuffer and replays only intersecting
  paint ops scissored to clip-stack ∩ dirty; ops outside
  never dispatch, pixels outside untouched byte-for-byte.
  `tu_paint_region(x,y,w,h)` one-rect form; fully-outside
  rects no-op. Exact-cover coalescing (contained drop,
  edge-sharing merge — cleared area never grows);
  still-overlapping rects return -1, nothing painted;
  empty staging 0; success returns op dispatches. The
  same `diff_dirty` rects now feed CPU or GPU hosts.
  C ABI `tokui_dirty_*`/`tokui_paint_dirty`/
  `tokui_paint_region`; Rust `Tokui::paint_dirty`/
  `paint_region` with `Error::DirtyRects`.
  Example `examples/round13.tui` (+ html/png).
- Tests: lib Tok +13 checks, C ABI +6, Rust crate
  region-repaint asserts (region == full paint, outside
  == old frame, overlap error paints nothing, rich-scene
  idempotence). Known limitations: host still retains the frame
  and supplies rects (auto-diff is wgpu-side), glyph/
  image ops dispatch whole when intersecting (scissored
  per pixel, not sub-rect cropped).

## 0.16.0 — Round 12: draw-list auto-diff dirty tracking (2026-12-22)

- **`diff_dirty(old, new) -> FrameDiff`** (tokui-wgpu):
  hosts stop hand-tracking frame changes; the disjoint
  dirty rects feed `paint_dirty` directly. Common
  prefix/suffix trim + indexwise middle compare,
  effective bounds include clip-stack context (mirror
  of `lower`), atlas changes dirty every glyph, image
  changes dirty that image's blits, viewport change is
  a full repaint, identical frames diff empty.
  Overlapping bounds merge to bounding boxes; >64 rects
  or >60% viewport area collapses to one full rect.
  `op_bounds(op)` exposed; `FrameDiff` carries rects,
  full flag, changed-op count, dirty area.
  Conservative-sound, never exact-minimal: insertions
  dirty the shifted tail's bounds. Example
  `examples/round12.tui` (+ html/png).
- Tests: tokui-wgpu 11 -> 13 (auto-diff + texture
  identity, headless; GPU tests still assert the explicit
  no-adapter fallback in the test environment — no GPU-rendering claim is made, HD 4600 validation remains pending). Known limitations: no LCS
  alignment, host still owns frame retention, CPU
  painter has no region-repaint entry point yet.

## 0.15.0 — Round 11: JPEG decode, pure Tok (2026-12-22)

- **JPEG baseline decode, pure Tok, no external deps**:
  marker walk (APPn/COM skipped, Adobe APP14 transform
  honoured), DQT (8/16-bit), DHT canonical Huffman,
  DRI/RSTn restart markers, FF00 stuffing, DC prediction
  + AC run/size, dequantize + separable fixed-point
  integer IDCT (cos table scaled 8192, no floats).
  SOF0 + SOF1, 8-bit, sampling 1..4 per axis (4:4:4,
  4:2:2, 4:2:0, 4:1:1, grey), nearest chroma
  upsampling, interleaved and single-component scans.
  Colour: grey, YCbCr (JFIF), RGB (Adobe transform 0 /
  R,G,B ids), Adobe YCCK/CMYK. Decoded RGBA is stored in
  the PNG image pool: fit, `scale=bilinear|nearest`,
  draw list, HTML BMP embed and wgpu upload unchanged.
- Example `examples/round11.tui` (+ html/png; art from
  stdlib-only `make_round11_image.py`, `*.jpg`
  gitignored like `*.png`). Tests: core 560 -> 575
  (libjpeg fixtures embedded: 4:4:4/4:2:0/grey/restart/
  CMYK/solid within tolerance of libjpeg, scale parity,
  HTML embed, progressive/12-bit/truncated errors).
  Known limitations: progressive (SOF2), arithmetic/lossless,
  12-bit and hierarchical JPEG are line-numbered
  compile errors; no colour management, EXIF
  orientation ignored, nearest-neighbour (not triangle-filtered)
  chroma upsampling.

## 0.14.0 — Round 10: embedded focus/slots/unmount (2026-12-22)

- **Embedded focus** (runtime prelude): click inside an
  instance / `instance.focus()` / `ui.focus()` focuses it
  (one per root, root click blurs); empty-id input/key
  dispatches route to its `ui.onInput`/`ui.onKey`, else
  the root; Tab/Shift+Tab cycle focusable instances then
  root; `ui.onFocus`/`ui.onBlur`/`ui.focused()`.
- **Slots**: `ui.embed` `children`/`slots` props spliced
  by `ui.slot()`/`ui.slot("name", fallback)` or static
  `{{slot}}`/`{{slot:name}}`; slot ids stay the parent's.
- **Unmount**: `instance.unmount()`/`ui.unmount(key)`,
  idempotent, `ui.onUnmount` children-first, instance
  timers cleared, dropped from routing/broadcasts/focus;
  re-embed same key = fresh. Parent stops rendering it
  (declarative embed left in template re-creates fresh).
- Demo `runtime/demo/focus-demo.js` + `note.tui`;
  example `examples/round10.tui` (+ html/png). Tests:
  runtime imports 18 -> 26. Known limitations: no declarative
  children-block syntax, instance-granular focus (no
  per-field scene focus state). JPEG remained pending at this stage
  (embedded focus, slots, and unmount were prioritized).

## 0.13.0 — Round 9: wgpu texture cache + dirty-rect (2026-12-22)

- **Texture caching**: atlas/image textures cached in
  `Gpu` by content key (dims + format tag + length +
  FNV-1a/SipHash of uploaded premultiplied bytes), LRU
  64 entries / 32 MiB, oversize never cached;
  `cache_stats()` / `clear_texture_cache()`. Unchanged
  re-`prepare` uploads nothing; changed pixels are a
  different key, never stale.
- **Dirty-rect repaint**: `paint_dirty` repaints only
  dirty rects of a host-retained frame (scissored
  replace-blend clear to transparent, then intersecting
  batches scissored to clip ∩ dirty; outside batches
  draw nothing). `coalesce_dirty` exact-cover merges,
  `plan_dirty` headless plan; overlapping/non-positive
  rects are typed errors, empty dirty `Ok(0)`. Draw list
  must repaint the dirty region fully. Example
  `examples/round9.tui` (+ html/png).
- Tests: tokui-wgpu 8 -> 11 (coalesce/plan + LRU
  headless; dirty+cache on a physical adapter, explicit
  no-adapter fallback asserted in the test environment — no GPU-rendering claim is made, HD 4600 validation remains pending). Known limitations: host
  owns frame retention + dirty tracking, no draw-list
  auto-diffing.

## 0.12.0 — Round 8: overscroll bounce (2026-12-22)

- **Overscroll**: drag/fling past a scroll bound
  rubber-bands at 1/3 rate (cap 24..72px, third of the
  viewport), clamped offset and thumb remain within documented bounds,
  `tu_scroll_overscroll` / `tu_scroll_release` (Tok/C/
  Rust), tick springs back (~90ms), flinging reads 1
  through the spring, manual scroll cancels, stop snaps
  back. Short content and virtual lists included.
  Example `examples/round8.tui` (+ html/png).
- Tests: core 551 -> 560 (Tok lib 126 -> 133, C lib
  54 -> 56). Packed version fixed 900 -> 1200 (stale
  since 0.9.0). Known limitations: vertical only, HTML native
  overscroll, no pull-to-refresh hook.

## 0.11.0 — Round 7: wgpu scale/offset + composite (2026-12-22)

- **Transform + paint_at**: uniform scale (0.05..16,
  validated) + origin into any target size, `clear=false`
  composite layers, `render_rgba_at`/`render_layers`,
  transformed/clamped scissor clips (`transform_clip`),
  SDF AA fringe = one target pixel, glyphs nearest-texel.
  Instance buffer cached in `prepare` (was per-paint).
  `paint_tdl IN OUT SCALE OX OY` demonstration; example
  `examples/round7.tui` (chrome-shaped layer).
- Tests: tokui-wgpu 6 -> 8 (transform/clip headless;
  scaled+composite render on a physical adapter, explicit
  no-adapter fallback asserted in the test environment — no GPU-rendering claim is made, HD 4600 validation remains pending). Known limitations: no
  rotation/non-uniform, textures re-upload per prepare,
  no dirty-rect repaint.

## 0.10.0 — Round 6: table rowspan + wgpu painter (2026-12-22)

- **Table rowspan**: `cell rowspan=1..12` with occupancy
  placement (reserved column in following rows, following
  cells shift right, colspan+rowspan blocks, `h=` deficit
  distributes across the span, `w=` fixes the reserved
  column, spanned paint after row backgrounds), group
  sort in `tu_table_sort` (span never torn apart, covering
  cell answers sort lookup), HTML `rowspan="N"`.
  Line-numbered errors: past the last row, crossing
  head/body. Example `examples/round6.tui` (+ html/png).
- **wgpu painter subset** (`crates/tokui-wgpu`, scope in
  `docs/wgpu-painter.md`): `.tdl` v1/v2 parser with Tok
  caps/rejections, instanced-quad lowering, one pipeline,
  fragment SDF coverage matching the CPU formula, glyph
  atlas + premultiplied image textures, clip scissors,
  adapter logged by name/backend, explicit typed error +
  CPU fallback when no adapter (hardware-GPU requirement).
  Test environment: compile + tests + WGSL validation + fallback;
  target-device HD 4600 rendering validation is pending.
- Tests: core suite 551 passed (11 new r6 checks), Tok
  lib 126 (2 new), C lib 54, cargo tokui 1+1 doc,
  tokui-wgpu 6. Known limitations: no rowspan=0, sort keys
  a group by its first row, wgpu target must equal
  viewport (no scale/composite yet), textures re-upload
  per prepare, non-sRGB target required for CPU bytes.

## 0.9.0 — Round 5: PNG decode + bilinear scaling (2026-12-22)

- **PNG decode, pure Tok, no external deps**: chunk walk
  with CRC-32 verification, zlib/DEFLATE inflate (stored,
  fixed- and dynamic-Huffman, Adler-32 verified), all
  five scanline filters, Adam7 interlace. Colour types
  0/2/3/4/6 at every allowed bit depth (1/2/4/8/16);
  16-bit keeps the high byte, sub-byte grey scales to
  0-255, tRNS honoured (0/2/3), PLTE for palette.
  Ancillary chunks ignored (no colour management), APNG
  default frame only, unknown critical chunks / preset
  dictionary / interlace >1 / files >8 MiB are
  line-numbered compile errors. Same caps as PPM/PAM
  (64 images, 1024px/side, 524,288px total); decoded
  pixels travel in the draw list like before.
- **Bilinear scaling**: `image ... scale=bilinear`
  (default) / `scale=nearest` (pixel-art opt-in, the previous
  behaviour). Premultiplied 2x2 blend, edge-clamped to
  the src rect, exact at 1:1. Filter rides scene +
  draw JSON (`"scale"`), `.tdl` byte 29 (0 nearest =
  legacy value, so old files paint unchanged; 1
  bilinear; >1 rejected), HTML `image-rendering:
  auto/pixelated`, canvas smoothing; compositing
  preserves it.
- **Image table queries**: `tu_image_w/h/alpha(i)`
  (C `tokui_image_*`, Rust `images()`/`image_size(i)`).
  Example `examples/round5.tui` (+ html/png, art from
  `examples/make_round5_image.py`). Tests: suite
  492 -> 538, Tok lib 120 -> 124, C lib 49 -> 54,
  cargo 1+1 doc. Known limitations: no JPEG, no PNG colour
  management, APNG first/default frame only, bilinear
  is point-sampled (big downscales alias, no mipmaps).

## 0.8.0 — Round 4: colspan/momentum/clipboard/IME (2026-12-22)

- **Table colspan**: `cell colspan=1..12`, span-aware
  layout/sort, HTML `colspan=`; rowspan remains pending.
- **Momentum scroll**: `tu_scroll_fling/tick/velocity/
  flinging/stop` (Tok/C/Rust), ~325ms decay, terminating at
  bounds, manual scroll cancels; no bounce.
- **Clipboard + edit ops**: core clipboard buffer
  (host syncs OS), `tu_edit_copy/cut/paste/insert/
  backspace`, `tu_value`; byte indices.
- **IME interface**: `tu_ime_begin/update/commit/cancel`,
  Turquoise underlined composition preview at caret;
  HTML `tokui-ime`/`tokui-clipboard` events.
  Example `examples/round4.tui` (+ html/png).
  Tests: core 476 -> 492, Tok lib 111 -> 120, C lib
  46 -> 49, cargo 1+1. Known limitations: no rowspan,
  no overscroll bounce, OS clipboard/IME ownership is
  the host's, composition overlays instead of reflowing.

## 0.7.0 — general drag-and-drop (2026-12-21)

- **Drag-and-drop**:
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
  45 -> 46. Known limitations: one payload type per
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
  Tok lib 89 -> 104, C lib 36 -> 45. Known limitations:
  caret indices are byte offsets into `value=` (monospace
  measure), no IME/clipboard, no momentum scrolling, no
  colspan/rowspan, HTML split drag does not write back to
  a host, CPU raster still the reference painter.
- **Main window 12px + outline clipping fix**
  (2026-12-21): window/dialog radius 12px, floating or
  maximized (HTML `max` class) alike; a maximized
  window paints inset 2px and the grey outline is
  re-stroked after the titlebar and children paint
  (HTML 2px margin + inset box-shadow) so neither the
  viewport edge nor square content clips the curve. Dock keeps
  16px (`R_DOCK`).

## 0.5.0 — Round 2: data/accessibility/animation/scroll widgets + rounded corners (2026-12-21)

- **Slightly rounded corners by default** (2026-12-21):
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
  contract 96 unchanged and passing.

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
  (button/input/select/textarea); intrinsic height is preserved.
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
  event. Cursor, scroll, and UIScene are stage 2.
  Validation: test-double UIKit-header syntax harness
  (`hosts/tests/run_ios_fake.sh`) and contract-test key
  checks; Xcode compilation, signing, and device validation
  remain pending. The demonstration `.app` depends on a Tok
  arm64-ios target.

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
  InputConnection shim / PointerIcon). Validation:
  test-double NDK harness in the test environment, 84 checks
  (`hosts/tests/run_android_fake.sh`); production NDK
  compilation and device validation remain pending. The
  demonstration `.so` depends on a Tok aarch64-linux target.

- **Window control colours** (2026-12-19): minimize
  vibrant blue line, maximize/unmaximize violet square
  outline, close red ring O — native + HTML alike.

- **Close control is a red ring** (2026-12-18):
  window/dialog close is a hollow red ring, without an X,
  no fill — native ring op and HTML border alike.

- **Specified palette colours** (2026-12-18): the tok-ui
  palette was revised to the specified colour set —
  Violet #8F00FF, Indigo #4B0082, Turquoise #40E0D0,
  Vibrant Blue #0339F8, and Vibrant Indigo #3C40C6 over
  neutral grey tones, primitives -> semantics -> components, dark +
  light. Active = Vibrant Indigo fill, hover = Violet,
  focus/tab = muted turquoise, titlebar = Indigo depth;
  white text on dark, dark text on light (danger/ok/warn
  text dark, AA). Pluto palette retained as documented
  legacy; PLUTO-PALETTE.md is the migration note for Pluto
  (the Pluto source tree was not modified pending maintainer
  approval).

- **Tok Mono throughout** (2026-12-16): the native
  rasterizer and shell paint Tok Mono, the bundled font
  originating in RustyIDE (`docs/TOK-FONT.md`, c2360ec),
  replacing the 5×7
  bitmap font. Stroke source ported into `gen_font.py`, which
  generates `font.tok` (10×20px at scale 2, 15×30px heading);
  advance (12/18px), line steps, wrap and ellipsis measure are
  unchanged. All 95 printable glyphs pairwise-distinct at both
  scales (tested), dotted `0` / broken `|` / hooked `l` /
  barred `I` survive. Non-ASCII bytes paint a visible
  placeholder; `●` paints the circular marker. HTML/CSS font
  stack names `"Tok Mono"` first; no webfont embedded (not a
  TTF/OTF yet — that implementation is maintained in
  RustyIDE).

## 0.3.0 — library packaging (2026-12-16)

- Packaged as a reusable library: `bash build.sh install
  [PREFIX]` (bin/tokui, lib/libtokui.a+.so, include/tokui.h,
  share/tok-ui/{components,shell,examples,docs},
  lib/pkgconfig/tokui.pc), uninstall, source dist tarball
  + sha256. Examples per audience (Tok/C/Rust/JS/agent);
  safe Rust crate at `crates/tokui`.
- Version everywhere: VERSION, `tokui --version`,
  `tu_version()`/`tokui_version()` (packed + string).
- tok-ui visual design tokens (RustyIDE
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
- AGENTIC A1 (visibility and stop controls): agent interface, structured
  state snapshot/diffs, scoped attributed dispatch,
  badge/cursor/STOP overlay, audit with visible denials.
- AGENTIC A2 (approval controls): approval cards
  (Once/15m/1h/Session, Deny/Never), time-boxed grants,
  expiry + re-request, Settings → Agents with revoke.

## 0.2.0 — Tok family baseline

Stages 1 and 2 (layout, draw list, rasterizer) were first
published to the project repository; runtime and shell
followed. Pre-0.3.0 history is retained in version control
and is not reconstructed here.
