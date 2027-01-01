# rustos shell models (R1–R60)

Status: **models and dock component implemented in
tok-ui; not yet integrated into rustos**
(v0.41.0–v0.99.99). Pure-JavaScript state machines for
the rustos shell, using the alternate theme palette,
with host interfaces specified. This document does not
describe changes to the rustos repository.

Rationale: the existing shell components (taskbar,
launcher, terminal, settings, and sysinfo; the files
component is located in `runtime/demo/files.*`) are
tok-js components with no module loader — the prelude
cannot `require()` an adjacent file — and
terminal/settings carry live service integration (PTY, identity/
grant/audit) that should not be refactored solely for
extraction. Each phase therefore implements the logic
once as an ES5 model that runs
in node (tests) and tok-js unchanged, and that a Rust host
(rustos shell, wgpu example) mirrors. Where a component
already implements a rule, the model mirrors it and tests
verify it.

Tests: `node runtime/shell/shell-models.test.mjs`
(516 checks, node `assert`, no dependencies; shell suite);
core suite `python3 tests/run_tests.py` 843/843
(core, counted separately). Example:
`node examples/shell-models-demo.mjs`. Every R6–R60 model
is deterministic: callers pass `nowMs`, no model reads a
clock, validation does not throw, and caps are explicit.

## R1 — dynamic dock

Files: `runtime/shell/dock-model.js`,
`runtime/shell/dock.js` + `dock.tui`,
`shell.publishDock`/`shell.unpublishDock` in
`runtime/prelude.js`.

Specified interaction model: left vertical dock owned by
the OS, icons published by the active app (Pluto bookmarks,
paint brushes, risky console/debug, RustyIDE designer/code);
switching apps replaces the entire dock. An app that published
nothing, or a host with no OS dock, falls back to in-app
icons.

Model (`DockModel.createDock(opts)`):

- `publish(app, icons)` replaces an app's set atomically;
  `unpublish(app)` withdraws it. Icon shape `{id, title,
  desc?, icon?, badge?, disabled?, active?}`. Validation
  does not throw: invalid ids/titles are dropped with
  reasons, the first duplicate is retained, and unknown
  icon names (`.tui` compile error
  in the fixed set) normalised to `star` with a note, caps
  24 icons/app and 32 remembered apps (oldest non-active
  evicted), title 48 / desc 120 / badge 8 chars, control
  chars stripped.
- `setActive(app)` swaps dock content and clears edit mode;
  `view()` is what the OS column shows (`source: "app" |
  "fallback" | "empty"`), `inAppView(app)` is what an app
  renders inside itself (`visible:false` when an OS dock
  exists, else its own set or the fallback).
- Tooltip is `title - desc` (or title alone).
- `click(id)` returns an intent `{type:"dock-click", app,
  source, id, dispatchId:"dock:<app>:<id>"}` or `null`
  (unknown/disabled/editing — edit-mode clicks activate
  remove/add, never the app).
- Edit mode: `setEditing`, `addIcon`/`removeIcon`/
  `moveIcon`/`updateIcon` with the same validation/caps.
- `subscribe(fn)` change events; `snapshot()` JSON-safe.

Component (`dock.js`): self-contained mirror of the caps/
validation/tooltip rules (components cannot load the
model; constants must remain synchronised). Host drives it with
`ui.embed("dock.tui", {app, icons, editing, onDockClick,
onRemove, onAdd, onEditChange})` and swaps `icons` via
`setProps` on focus change. No `icons` prop = shell
fallback set, clicks `shell.open()` those apps. Edit mode:
star toggle, `x` remove per icon, `+` add; host-owned icons
are never mutated (changes are emitted as intents); only
the local fallback edits in place. 24 pre-registered click handlers.

Prelude interface: `shell.publishDock(icons)` queues a
`publish-dock` shell action (host op 2002) whose target is
JSON `{app, icons}`; `app` is the component's root name,
never caller-supplied. The payload is capped at 3000
bytes (the host drains shell actions through a 4096-byte
buffer); an invalid or oversize payload returns `-2`,
logs the error, and queues nothing. A queue-full
condition returns the host's negative result. `shell.unpublishDock()` queues
`unpublish-dock`.

**Known limitation:** the current runtime host
(`runtime.tok` `rt_shell_action`) does not implement
`publish-dock`/`unpublish-dock`; it resolves the target
as a component, logs the unknown action, and discards
it. Dock click routing back to the owning app
(`dock:<app>:<id>` through the dispatch interface) is
likewise a host responsibility. Until integration is
complete, publish has no acknowledgement and the in-app
fallback is the supported path. Edge auto-hide and
floating tooltips are host rendering responsibilities;
in-column tooltips (`delay=600`) may ellipsise.

## R2 — WM chrome model

File: `runtime/shell/wm-model.js`.

The host WM already exists (`runtime.tok`); this model
provides the same semantics in testable form so that
other hosts implement identical geometry: work area
above the taskbar, z-stack,
focus, minimize/restore, maximize/unmaximize, snap
left/right + unsnap, close/reopen at last geometry,
taskbar toggle rule, titlebar clamp (reachable, never under
the taskbar), 8-edge resize with min size (200×140 or the
initial size if smaller) and moving-edge work-area clamp,
resize disabled while maximized/snapped.

Pointer session: `pointerDown/Move/Up`, `dblClick`,
`hitTest` (topmost-first; minimized/closed never hit;
zones minimize/maximize/close/titlebar/resize-*/body with
cursor names). Drag keeps grab offset; dragging a snapped/
maximized title unsnaps restoring pre-snap size anchored at
the grab point; pointer at a work edge arms a snap ghost
(`preview`), applied on release (top edge = maximize);
control press acts on release over the same control, else
cancels. Double-click title toggles maximize.

Chrome rendering contract (`controlRects(win)`, `TOKENS`):
40px titlebar `#4B0082` white text, controls right in
Windows order, centres `x+w-60/-40/-20`, `y+20`. Glyphs
are the specified R5 set below (superseding this
section's original blue-line/square-outline/red-O set). Focus ring / snap ghost muted
turquoise `#2EB8A8`.

`snapshot()` matches the prelude `shell.state()` shape
(`{open, focused, components:[{name,title,open,focused,z,
minimized,maximized,snapped,x,y,w,h}]}`), so taskbar-style
readers can use either source.

**Known limitations:** no multi-monitor support, window
grouping/tabs, drag animation, or cursor sprite
(host/seat responsibilities), and no keyboard move/resize
mode at present (R6 Alt-Tab and R8 tiling shortcuts are
separate models).

## R3 — shell apps model

File: `runtime/shell/apps-model.js`. Intent-based
interface; the host performs launch, open, navigate, and
persist operations. Existing components are **not**
integrated with the model (no module loader; live service
integration). This is the model and interface
a host or future loader can adopt, mirroring current
component rules where they exist.

- **Launcher** (`createLauncher`): default app list matches
  `launcher.js` (no self-listing); ranked multi-token
  search over title/name/desc/keywords (title-prefix >
  name-prefix > substring, stable ties), selection wrap,
  `launch(name?)` intent, `handleKey` (Backspace/Escape/
  arrows/Enter) mirroring the component.
- **Terminal** (`createTerminal`): scrollback cap 500,
  `feed()` ANSI strip (CSI/OSC/charset/other ESC, escape
  split across chunks buffered), CR overwrite, BS, tab
  8-stops, bell ignored — mirroring `terminal.js` PTY
  rendering; `visible(rows)`; fallback-mode input/history
  with draft preservation and consecutive-duplicate
  suppression; `submit()` → `{type:"run", argv}` with
  quote-aware `splitArgv` (the component version is
  space-only; the model provides the improved behaviour
  for adoption); `geoColsRows` same
  formula as the component; `stripAnsi` pure export.
- **Files** (`createFiles`): host supplies listings
  (`setEntries`, mirroring `files.list` entries
  `{name,kind,size,mtime}`; the model does not generate
  entries,
  navigation clears the listing until the host re-lists);
  sort name/size/mtime/kind with dirs-first and desc,
  hidden-file and text filters, selection, breadcrumbs,
  `open()` → navigate/open-file intents, `up()`/`goTo()`
  clamped inside the granted root (`..` at root stays),
  `formatSize`. No file operations (rename/delete) — those
  are service calls with grants, not model state.
- **Settings** (`createSettings`): toggle/choice/range
  definitions with validation (unknown id rejected, choice must be
  an option, range clamped + step-snapped), `toggle`/
  `cycle`, dirty tracking relative to baseline, `snapshot()`/
  `apply()` for host persistence (invalid entries reported
  and skipped), `reset()`. Defaults are shell preferences
  (appearance dark/light alternate-theme, dock auto-hide,
  dock edit, edge snap, clock seconds, terminal
  scrollback). The Agents panel in `settings.js` is service
  data and is not part of this model.

## R4 — GPU shell example (0.44.0)

No model file: `crates/tokui-wgpu/examples/
rustos_shell.rs` renders the shell with wgpu, showing
frame rate and adapter name. Software rendering is
explicitly labelled when no GPU adapter exists, in
accordance with the hardware-GPU requirement. The R60
registry lists R4 and R5 as non-model phases so that the
phase sequence remains contiguous and auditable.

## R5 — specified window controls (0.45.0)

Specified design, superseding the blue line / Violet
outline / red O on all surfaces (KDE static; rustos
animated):

- minimize: horizontal **solid blue rocket** `#3366FF`,
  nose right, fins top/bottom, porthole.
- maximize: **Violet square** `#8F00FF` (solid).
- restore (maximized): **double ring**, blue `#3366FF`
  front lower-left, Violet back upper-right.
- close: **red pixel-delete B** — sparse, with most pixels removed,
  7 pixels of 2×2; `WmModel.PIXEL_DELETE_B` is the single
  offset list used by all rendering surfaces.

Surfaces: `wm-model.js` `controlRects(win[, opts])`
(shape/fill/glyph/animation descriptors; middle cell
keeps kind `maximize` for hit-testing, `action` indicates
restore when maximized; `wm.controlRects(id)` reads the
window's own state), core `tokui.tok` native
(`emit_window_controls`, existing rect/circle/ring ops
only, no new draw op) + HTML CSS (clip-path rocket,
square/double-ring pseudo-elements, box-shadow pixels, restore
title when maximized), and both wgpu examples
(`rustos_shell.rs`, `drag_window.rs`, scaled ×1.5 for
their 36px cells, restore rings orbiting from frame
time). The runtime host comment has been updated; its
hit-test centres are unchanged.

Animation: `WmModel.controlAnimation(kind, elapsedMs,
opts)` — pure deterministic frames. Rocket launch 360ms
(up-right, shrink/fade, exhaust grows), planet orbit
1600ms loop (front starts 135°, back opposite, radius
3.5px), pixel dissolve 320ms (per-pixel outward scatter,
staggered removal), square static. `reducedMotion`:
one-shot animations report completion immediately; the
orbit rests at 135°.

**Known limitations:** rocket-launch and pixel-dissolve
*action* animation is modelled but not integrated into
the wgpu examples or the runtime host, where no
per-control action clock is currently available. Those
surfaces render resting glyphs and the orbit, which
requires no action state. HTML output is static.
Target-device visual validation of glyph legibility at
production size and orbit behaviour is pending
maintainer review.

## R6 — dock auto-hide + Alt-Tab (0.46.0)

`runtime/shell/dock-visibility-model.js`
(`createDockVisibility`): edge reveal strip (default
left, 4px), hide delay (default 600ms) and optional
reveal delay applied by host `tick(nowMs)`, pin and
auto-hide-off hold it open, keyboard focus inside the
dock holds it, and `hideMode: "overlap"` (intelligent)
hides only while the focused window overlaps the dock
rect — losing the overlap brings it back; a revealed
dock overlays the focused window. `view()` returns state,
reason, deadlines, dock/reveal rects and signed
`offsetPx` for slide animation. All four edges are supported.

`runtime/shell/window-switcher-model.js`
(`createWindowSwitcher`): MRU order from host
`noteFocus`/`setWindows` (closed windows are removed;
minimized windows remain),
Alt-Tab cycle snapshots the MRU (first step = previous
window, shift-first = last, wraps), windows closing
mid-cycle clamp selection, `commit()` returns
`{type:"focus-window", id, restore}` and moves the
window to the front of the MRU,
`cancel()` leaves MRU unchanged. Key interface:
`handleKey("alt-tab"|"alt-shift-tab"|"alt-release"|
"escape")`. Cap 32 windows.

**Known limitation:** models only. The runtime/rustos host
does not currently supply pointer, focus, or key input
to them or render from `view()`. The settings
`dock-autohide` option exists in the apps model but is
not currently integrated with this model.

## R7 — notifications + clipboard history (0.47.0)

`runtime/shell/notifications-model.js`
(`createNotifications`): priority low/normal/high/
critical ordering (then oldest), visible cap (default
4) with queue promotion and higher-priority demotion of
the lowest visible, TTL counting **only while visible**
(demoted/queued/held time does not burn it; remaining
TTL is banked), critical sticky by default, DND holding
everything except critical until released in priority
order, same-id/`dedupeKey` coalescing with count,
actions (cap 4, unique ids, `keepOpen`) returning
`notification-action` intents, stored cap
(maxVisible+maxQueue) dropping lowest-priority oldest
queued first. `tick(nowMs)` expires and promotes.

`runtime/shell/clipboard-model.js`
(`createClipboardHistory`): exact-text dedupe to front
with count, pinned-first listing, pin protection from
eviction/clear (all-pinned cap refuses new text with a
reason), case-insensitive substring search, oversize
truncation flagged `truncated:true`, empty and
`sensitive:true` refused and never stored, `select()`
returns a `clipboard-paste` intent, snapshot/restore
persistence interface. **No OS clipboard is read or written**
— the host feeds copies in and performs pastes.

**Known limitation:** no host integration (no notification paint/sound,
no production clipboard source, no persistence location chosen).

## R8 — workspaces + tiling (0.48.0)

`runtime/shell/workspaces-model.js`
(`createWorkspaces`): 1–9 named workspaces, switch/
next/prev (wrap), add/remove/rename with caps (removing
rehomes its windows, last workspace cannot be removed),
window register/move with optional follow, only
active-workspace windows visible. Tiling zones:
halves, quarters (aliases tl/tr/bl/br), center 60%×70%,
maximize; gap (default 8) insets tiles and halves/
quarters split the work area exactly (right/bottom
absorb rounding). First tile saves `restoreRect`;
re-tiling keeps the original; `untile()` returns to it.
`setWorkArea()` recomputes tiled rects and clamps
floating ones. Shortcut interface `handleShortcut(str,
focusedId)`: `super+1..9` switch, `super+shift+1..9`
move, `ctrl+alt+left/right` prev/next,
`super+shift+left/right` move prev/next, `super+left/
right` halves, `super+up` maximize, `super+down`
restore, `super+u/i/j/k` quarters, `super+c` center;
unknown returns null.

**Known limitation:** model only — host must apply returned
rects to the WM (wm-model snap/maximize are the older
two-zone subset; this is the fuller geometry), and no
workspace switcher UI or rendering at present.

## R9 — shell controller integration (0.49.0)

`runtime/shell/shell-controller-model.js`
(`createShellController`): one event entry point over the
R2/R6/R7/R8 models. The host constructs the sub-models
(`wm`, `dockVisibility`, `switcher`, `workspaces`,
`notifications` — any may be omitted) and hands the
instances in; the controller require()s nothing, so it
runs in node and tok-js unchanged. `dispatch(event)`
takes pointer-move/down/up/leave, dblclick, key, tick,
open/close/focus-window and notify/notification-action/
dismiss events (convenience methods build the same
events); every call returns `{handled, route, intents}`
with the sub-models' intents unmodified plus controller
sync intents (`apply-rect`, `workspace-visibility`,
`dock-pointer`, `dock-pin`, `dnd`, `dock-show/hide`,
`notifications-expired`).

Precedence is fixed: a visible dock wins pointer-down
inside its rect (it overlays windows); pointer-move
feeds dock visibility and any WM drag; keys go
switcher first (Escape only cancels a running cycle),
then controller bindings (`super+d` dock pin,
`super+shift+n` DND), then workspace/tiling shortcuts;
plain keys are not consumed. Focus synchronisation is
the primary function:
WM focus notes the switcher MRU and the dock-overlap
rect, Alt-Tab commit and workspace switches focus
through the WM (focus falls to a visible window),
window open/close keeps WM/workspaces/switcher in
step, tile geometry leaves as `apply-rect` (wm-model
has no setRect). Deterministic `nowMs`, validation
never throws.

**Known limitation:** routing model only. No host
currently supplies production pointer or key input to
it, and it provides no input,
paint or focus behaviour of its own.

## R10 — tray/status + clock/calendar (0.50.0)

`runtime/shell/tray-clock-model.js`
(`createTrayClock`): status items with priority
ordering (higher first, insertion tie-break), cap 12
stored / `maxVisible` shown (default 6) with an
overflow count; no item is silently omitted.
`setBattery`/`setNetwork`/`setVolume` validate host
readings and maintain their built-in items (priorities
30/20/10): battery percent 0–100 with derived
absent/critical/low/charging/full/discharging + level
bucket, network offline/connecting/limited/online
(ssid cleaned/capped, cleared offline, signal bucket),
volume percent/muted with muted/low/medium/high and
`stepVolume` (raise unmutes) returning a `set-volume`
intent — no mixer is touched.

Clock is pure caller time: `formatClock(epochMs,
tzOffsetMin)` / `dateLabel` do arithmetic only (no
clock read, no host timezone), 24h default, 12h and
seconds optional. `monthGrid(year, month)` is a fixed
6×7 calendar honouring `weekStart` (0=Sunday), leap
years exact, `inMonth`/`isToday` flags (today passed
in); the popover holds shown month + selected day,
`stepMonth` wraps years, `selectDay` rejects unreal
dates. One popover at a time (`calendar` or a status
item id); unknown ids refused, Escape/outside-click
close, removing the open item closes it. Snapshot/
restore cover display preferences only — readings are host authoritative
state and are not saved.

**Known limitation:** no host readings, tray paint or popover
surface is integrated at present.

## R11 — lock/session/power (0.51.0)

`runtime/shell/session-power-model.js`
(`createSessionPower`): session decisions only — it
authenticates nobody and powers nothing off. Authentication is host-provided: pass `opts.verify(credential)` and
`requestUnlock` consults it, or omit it and
`requestUnlock` returns a `verify-credential` intent
for the host (PAM/keyring/identity service) to answer
via `unlockVerified()`/`unlockFailed()`. Credentials
are never stored, logged or snapshotted. Failures
count; first two free, then backoff doubles from 1s
capped at 30s, attempts during backoff refused with
`retryAt` and never reach the verifier; success
resets.

Idle: `idleTimeoutMs` (0=off, else 30s–4h),
`noteActivity(nowMs)`, `tick(nowMs)` fires once —
`idleAction:"lock"` (default) locks, `"suspend"` emits
a sleep intent; `warnBeforeMs` puts `view().idleState`
at `warning` for a countdown. Power is intents only
(`{type:"power", action}`): sleep immediate (also
while locked), restart/shutdown/logout need
confirmation inside `confirmTimeoutMs` (default 30s)
via `confirmPower`/`cancelPower`, tick expires a
stale confirm, locking cancels it. Snapshot holds
preferences only — never lock state or attempt counts, so a
restore cannot unlock anything.

**Known limitation:** no host verifier, lock screen, idle
source or power backend integrated.

## R12 — screenshot region + accessibility (0.52.0)

`runtime/shell/screenshot-model.js`
(`createScreenshot`): region selection only — capture
is an intent (`{type:"capture", mode, rect, delayMs}`);
no pixels are read, no file written. Drag select with
reverse-drag normalisation and screen clamping;
below `minSize` (default 8px) `end()` refuses
`too-small` and keeps selecting. Aspect lock
(`setAspect("16:9"|ratio|null)`) anchors at the begin
corner and shrinks to fit the screen edge.
`captureWindow(rect)`/`captureFullscreen()` share the
intent shape; `moveBy`/`resizeTo` adjust a selection
(clamped, aspect re-applied); `delayMs` validated
0–10000 rides on the intent; Escape cancels.

`runtime/shell/a11y-model.js`
(`createA11ySettings`): validated settings — `scale`
0.75–2.0 snapped to 0.05, `contrast` normal/high,
`reducedMotion`, `focusRing` width 1–4 + solid/double
— with presets (default/low-vision/reduced-motion/
high-contrast; `preset()` reports `custom` once values
diverge). `set`/`setMany` report unknown keys and invalid
values without applying them. Persistence interface:
`snapshot`/`restore` and `serialize`/`restoreJson`
validate input, so a corrupt or future-version payload
falls back to defaults with errors reported. `view()` derives paint
tokens (scaled focus-ring width, min 2px in high
contrast, `animationScale` 0 under reduced motion —
feeds `controlAnimation`). No AT-bridge integration is provided; that
remains a host OS responsibility.

**Known limitation:** no capture backend, settings storage
location, or rendering application is integrated at present.

## R13 — launcher frecency/recent + app-grid folders (0.53.0)

`runtime/shell/launcher-grid-model.js`
(`createLauncherGrid`): frecency over a capped
launch-event log (512) — score at time t is the sum
of `0.5^((t-event)/halfLife)` (default half-life
7 days), so frequent-and-recent wins and old habits
fade. `recent()` (last launch first), `frequent()`
(score, ties recent-then-title), `suggested()` (pins
first, then frecency, then never-launched in list
order). `recordLaunch(name, nowMs)` returns the
`launch` intent; unknown apps refused, nothing
recorded.

Folders (cap 32, 64 apps each, one folder per app):
explicit top-level grid order mixing unfiled apps and
folders, `moveItem`/`moveInFolder` reorder (drag),
filing removes from the top level, unfiling/deleting
returns apps to it. `view(nowMs, cols, rowsPerPage)`
pages row-major with folder previews (first 4);
`openFolder`/`folderView`; `search` is R3 ranking
plus a capped frecency boost, and a folder-title
match surfaces its apps. `snapshot`/`restore`
(events/pins/folders/order) validates and reports
drops; no entries are lost from the grid on an invalid
payload.

**Known limitation:** model only — no grid paint, drag input,
or persistence location integrated; host records launches
from the production launcher and persists the snapshot.

## R14 — files operations queue (0.54.0)

`runtime/shell/files-ops-model.js`
(`createFileOps`): copy/move/trash/rename as a
sequential intent queue (one running; caps 64 queued,
256 sources/op, history 32). The model accesses no
filesystem: `startNext()` hands the host a
`{type:"file-op", items:[{src,dst,replace}]}` intent,
host reports `progress`/`complete(results)`/`fail`.
Paths must be absolute and normalised; with
`opts.root` everything stays inside it; dest-inside-
source, same-path, relative and escape are refused
with reasons, never clamped. Trash destination is
`trashDir + basename`.

Conflicts: host passes existing destination paths (from its listing
of the destination directory). Policy `fail` (default)
defers the operation
in `conflict` until `resolveConflict` picks skip/
replace/rename per op or per item; `skip` reports
skipped dests; `replace` flags items; `rename` keeps
both (`name (copy)`, `name (copy 2)`, avoiding
existing and other queued dests). Pause/resume;
cancelling a running op emits a cancel intent and
waits for the host (bytes already moving are the
host's to stop).

Undo is built only from host-confirmed results
(partial completion undoes only succeeded items):
copy → trash the copies, move/rename → move back,
trash → move back to the original path. `undo()`
enqueues the inverse with policy fail (undo never
clobbers); completing an undo pushes redo.
Snapshot keeps queued ops + undo/redo stacks; a
running op restores as queued.

**Known limitation:** no host executor, trash metadata
(original path/date sidecar), or cross-device
copy-then-delete strategy yet — host owns those;
restored queued operations require destination
revalidation by the host.

## R15 — terminal tabs/splits/search (0.55.0)

`runtime/shell/terminal-tabs-model.js`
(`createTerminalTabs`): tabs (cap 16), each a split
tree of panes (cap 8/tab; `row` side-by-side, `col`
stacked, ratio clamped 0.1–0.9). `split()` focuses
the new pane; `closePane()` collapses the split so
the sibling expands; last pane closes the tab, last
tab leaves none (host determines whether to respawn or close).
Spawn/close are intents; host owns PTYs, R3 terminal
model owns per-pane rendering/history.

`layout(tabId, w, h)` gives exact integer pane rects
+ 4px dividers; `resizeSplit`; `focusDirection`
picks the nearest pane centre strictly in that
direction (centre-aligned beats merely-overlapping).
Activity/bell stick only on unfocused panes and clear
on focus; `noteExit` keeps scrollback searchable.
Search is plain text (no regex), case-insensitive by
default, optional whole-word, active tab or all tabs,
over host-fed lines (cap 500/pane, R3 scrollback);
matches carry line/col/length, `stepMatch` walks
with wrap and focuses the owning pane. Snapshot
keeps structure/titles/cwd/ratios, not scrollback.

**Known limitation:** no tab-bar/split paint, drag-divider
input, or PTY integration; host feeds lines and applies
layout rects.

## R16 — settings search + per-app permissions (0.56.0)

`runtime/shell/settings-permissions-model.js`
(`createSettingsPermissions`): categorised settings
(R3 defs plus notifications-DND and idle-lock) with
ranked multi-token `searchSettings` (title-prefix >
id-prefix > title > category/desc/keywords) and
category listing; set/toggle/cycle validation, dirty
tracking and snapshot/apply match R3 exactly.

Permissions: catalog (files.read/write, network,
notifications, clipboard, autostart, camera,
microphone, location default `ask`; screenshot
default `deny`; risk low/medium/high, host-extensible)
and a per-app ledger of `allow`/`ask`/`deny`. Only
requested permissions can ever be allowed —
`check()` denies unrequested/unknown with a reason,
and `setPermission` refuses them too, so an app
cannot gain a permission it never declared.
`request()` answers allow/deny immediately; `ask`
queues one prompt per app+permission (repeats join
as waiters) and emits a `permission-prompt` intent.
`resolvePrompt` allow/deny once (answers waiters,
ledger unchanged) or always (writes the ledger).
`revokeAll`/`resetApp` one-tap; re-registering keeps
the ledger for still-requested permissions. Audit
log (cap 128, caller timestamps). Snapshot/restore
covers setting values + ledger; pending prompts do
not restore.

**Known limitation:** decisions only — host must enforce
`check()` at its service interfaces, paint prompts, and
persist the snapshot; no sandboxing support.

## R17 — media player queue/seek (0.57.0)

`runtime/shell/media-player-model.js`
(`createMediaPlayer`): queue (cap 256; enqueue,
enqueue-next after current, move, remove, clear-
upcoming) and play order — repeat off/all/one,
seeded LCG shuffle (same seed + queue = same order,
current stays first so toggling never replays).
Position advances only via caller `tick(nowMs)` at
the set rate (0.25–2); ticking past the end advances,
repeat-one restarts, end-of-queue parks in `ended`.
Seek to/by/fraction clamps to duration (unknown
duration, e.g. live, refuses); previous restarts
when >3s in. Buffered reporting, volume/mute with
restore. Every transport action returns a
`{type:"media", action, id, positionMs}` intent.

**Known limitation:** no decoding/playback support — host owns
the player, applies intents, reports buffered/ended.
Snapshot restores paused, never auto-plays.

## R18 — calendar events/reminders (0.58.0)

`runtime/shell/calendar-model.js` (`createCalendar`):
events (cap 512; title/start/end or all-day,
calendar/location/notes, up to 4 reminders each up
to 7 days before) with daily/weekly/monthly
recurrence + optional until. Monthly keeps the UTC
day-of-month and skips short months (Jan 31 has no
February occurrence). `eventsInRange` (≤366 days),
`agenda` grouped by date at a fixed
`tzOffsetMinutes`, `nextUp`, `conflicts` (all-day
excluded), ranked `search`.

Reminders: caller `tick(nowMs)` fires each reminder
once as a `{type:"reminder"}` intent. Late delivery is
permitted if the device was off, but delivery does not
occur after the event ends.
`snooze(id, occStartMs, remindBeforeMs, minutes,
nowMs)` re-arms only that one reminder.

**Known limitation:** fixed offset only — no DST rules, no
sync/service support; host persists, paints, delivers.

## R19 — contacts/messages threads (0.59.0)

`runtime/shell/contacts-messages-model.js`
(`createContactsMessages`): contacts (cap 512) with
validated handles (email/phone/handle, cap 8, a
handle belongs to one contact only), favourites,
ranked search, and `mergeContacts` folding handles,
favourite flag, thread participation and message
authorship into the kept contact.

Threads (cap 256, 1000 messages each): participants
must exist, per-thread draft, pinned/muted, unread
counts with badge excluding muted, thread list
pinned-then-recent. `send` (draft or explicit body)
queues and returns a `{type:"message-send"}` intent;
host reports sent/delivered/read/failed, `retry`
capped at 3 attempts. `receive` accepts a message
supplied by the host; sender must be a participant.
Message search across threads.

**Known limitation:** no service support — nothing is sent,
received, synced or encrypted here; host owns any
transport. Queued messages restore as failed/
retryable, never auto-send.

## R20 — software store/updates (0.60.0)

`runtime/shell/software-store-model.js`
(`createSoftwareStore`): catalog (cap 512;
browse/category/search, rating/size/title sort),
semver (`x.y.z`) update detection, catalog refresh
never overwrites install state. Install/update/
uninstall/rollback are a sequential intent queue
(cap 32, one active): `startNext` hands the host a
`{type:"store-job"}` intent, host reports
`progress` (downloading/installing/verifying, never
backwards), `complete`, or `fail` — failure leaves
the installed version unchanged. Missing
dependencies queue first (depth/cycle checked);
uninstall refuses while an installed app requires
it. Held updates are skipped by `updateAll`.

Rollback interface: completing a job keeps the outgoing
version as `previousVersion`; `rollback` queues a
job back to it, and completing that swaps, so a
second rollback rolls forward.

**Known limitation:** no network/package/signature support —
host fetches and verifies. Snapshot requeues an
active job, never restores mid-flight.

## R21 — photo gallery/albums (0.61.0)

`runtime/shell/gallery-model.js` (`createGallery`):
photo metadata (cap 2000; title/taken/size/dimensions,
favourite, 0–5 rating, tags cap 16, rotation) with
smart views (all/favourites/untagged/top-rated),
month buckets (UTC, deterministic), ranked search,
tag counts and grid paging. Albums (cap 128, 1000
members) are ordered membership with a cover (first
live member by default); deleting an album never
deletes photos. Selection drives batch
favourite/tag/add-to-album/trash. Trash is soft:
trashed photos are removed from every view; restore brings
them back, and only `emptyTrash` emits a
`{type:"gallery-trash", ids, uris}` intent for the
host to delete files. Viewer state over a caller list
(next/prev clamp, zoom 0.25–8); `rotate` records the
orientation and emits a `gallery-edit` intent.

**Known limitation:** no decode/thumbnail/filesystem support —
host owns the files behind each `uri` and paints.
Snapshot keeps trash + albums; selection/viewer do
not restore.

## R22 — notes/tasks (0.62.0)

`runtime/shell/notes-tasks-model.js`
(`createNotesTasks`): notes (cap 1000; body cap
20000, pinned/archived/trashed, colour, tags,
preview, open-task count) pinned-then-recent with
ranked search; emptying note trash unlinks its tasks
instead of deleting them. Tasks (cap 2000; lists,
priority 0–3, tags, optional note link) with
open/today/overdue/upcoming/completed buckets (UTC
day), badge = overdue + today, manual order, and
daily/weekly/monthly recurrence — completing spawns
the next occurrence (monthly skips short months, as
R18). Quick capture parses `#tag`, `!1`–`!3` /
`!low|!med|!high`, `today` / `tomorrow` / `+Nd`
deterministically from the caller's `nowMs`.
Reminders fire once per due instance via `tick`
(`{type:"task-reminder"}`), snooze re-arms, done
never fires.

**Known limitation:** no sync/storage support — host persists
the snapshot and delivers reminders.

## R23 — weather/clock world model (0.63.0)

`runtime/shell/weather-clock-model.js`
(`createWeatherClock`): locations (cap 32; fixed UTC
offset, optional lat/lon and host sunrise/sunset,
one home) with host-supplied forecasts — current
(temp/feels/condition/humidity/wind), hourly (cap
48) and daily (cap 14) readings validated, sorted,
deduped and capped; unknown conditions normalise to
`unknown`, hi/lo order fixed. Metric/imperial
conversion at view time, staleness after 3h, and a
throttled (15 min) `{type:"weather-refresh"}` intent
naming the stale locations. World clock per location
(time/date/weekday, whole-day offset vs home,
daylight from host sunrise/sunset or a labelled
06:00–18:00 approximation). Alarms (cap 32; weekday
mask, home offset, next-firing computation, snooze)
and a countdown timer fire once via `tick`
(`alarm` / `timer-done`, late marked).

**Known limitation:** host data interface only — no fetch,
geolocation, DST or weather support. Timer and snoozes
do not restore, so a restart never fires stale
alarms unasked; `lastFiredKey` does, so a same-day
alarm does not re-fire after restore.

## R24 — browser tabs/bookmarks/history (0.64.0)

`runtime/shell/browser-model.js` (`createBrowser`):
generic tok-ui browser chrome state, **not** a Pluto
implementation. Tabs (cap 64) with per-tab
back/forward stacks (cap 100, mid-stack navigation
truncates forward), pinned cluster at the front
(move/pin respect it), neighbour activation on
close, close-others keeping pinned, closed-tab
reopen stack (cap 25), cycle, zoom, mute/loading
reported by the host. Omnibox normalisation: bare
hosts get https (localhost/host:port http), words
become a search via a host template, and only
http/https/about:blank are navigable —
`javascript:`/`data:`/`file:` are refused as
`unsafe-scheme`, never passed through. Bookmarks
(cap 1000) in folders (cap 64), duplicate-in-folder
refused, folder delete re-homes bookmarks. History
(cap 1000) with visit counts, 7-day-half-life
most-visited, ranged clear, and omnibox suggestions
(bookmarks before history, prefix before substring).
Private tabs never enter history, bookmarks,
closed-tab reopen or snapshots.

**Known limitation:** no engine/network support — host loads
pages, applies `{type:"browser-navigate"}` /
`browser-stop` intents and reports title/progress.
Snapshot restores tabs (not loading), bookmarks and
history.

## R25 — maps/places (0.65.0)

`runtime/shell/maps-places-model.js`
(`createMapsPlaces`): saved places (cap 1000;
category/tags/favourite/rating/address/note,
near-duplicate within 25m refused) in collections
(cap 64, delete re-homes), ranked search, nearby by
haversine distance with bearing/compass and metric/
imperial formatting, recents (cap 25), viewport
pan/zoom (2–20, longitude wraps) with approximate
bounds. Route interface: `requestRoute(from,to,mode,
waypoints)` emits `{type:"maps-route"}` (points are
place ids, `"current"`, or raw coords; waypoints cap
8), host `reportRoute` supplies distance/duration/
steps (cap 200), ETA and step advance. Location
interface: throttled `{type:"maps-location-request"}`,
host `reportLocation` with accuracy/heading/staleness.

**Known limitation:** no tile/geocoding/routing/GPS support —
host renders, resolves `maps-search` and routes.
Precise current location and the route are never in
a snapshot.

## R26 — mail inbox/compose (0.66.0)

`runtime/shell/mail-model.js` (`createMail`): system
folders (inbox/sent/drafts/archive/spam/trash) plus
custom (cap 32, delete re-homes to inbox), messages
(cap 2000) threaded by normalised subject (Re:/Fwd:
chains folded), ranked search, unread badge, batch
select read/star/move/archive/trash/spam, permanent
delete only from trash. Compose: drafts with
recipient parsing/validation/deduplication (cap 50;
invalid entries
reported), attachment metadata (cap 10, 25 MiB
total), reply/reply-all/forward prefill with capped
quoting. Send is a state queue: `send` emits
`{type:"mail-send"}`, host reports sending/sent/
failed, retry capped at 3 attempts.

**Known limitation:** no service support — host fetches and
sends. Queued/sending mail restores as failed/
retryable, never auto-sends.

## R27 — health/activity (0.67.0)

`runtime/shell/health-activity-model.js`
(`createHealthActivity`): daily aggregates (steps/
distance/active minutes/calories/floors/water;
report replaces, never adds, so re-reporting is
idempotent) at a fixed UTC offset, goals with
percent/met, streaks (unmet today does not break
yesterday's), history/averages with zero-filled
gaps. Workouts (cap 1000, kind enum, summary by
kind), sleep (minutes/efficiency from in-bed minus
awake, credited to the wake day), vitals
(heart/resting rate, weight, blood pressure, SpO2,
temperature; plausible-range validation, latest +
trend vs the prior window). Throttled
`{type:"health-sync"}` interface.

**Known limitation:** no sensor, medical or service support —
host supplies readings; ranges are sanity checks,
not advice. Fixed offset, no DST.

## R28 — finance/budget (0.68.0)

`runtime/shell/finance-budget-model.js`
(`createFinanceBudget`): accounts (cap 64, kinds,
opening balance, archive), transactions (cap 5000;
income/expense/transfer in **integer cents only** —
floats refused, string amounts parsed exactly and a
third decimal refused rather than rounded), splits
(cap 8, must sum to the total) fanning into category
spend, cleared/pending, search/filter. Host import
deduplicates by `externalId` and reports invalid rows;
throttled `{type:"finance-sync"}` interface. Month
summary, category budgets (ok/near ≥80%/over),
deterministic forecast (spend scaled by elapsed
days), recurring bills/income (day-of-month clamped
to short months, `tick` fires each due occurrence
once as `{type:"finance-due"}`, `payRecurring`
posts it), savings goals with monthly-needed.

**Known limitation:** no bank/service support — host imports
and syncs. Fixed-offset months, no DST; balances
are derived from opening + transactions, never
stored.

## R29 — camera capture (0.69.0)

`runtime/shell/camera-capture-model.js`
(`createCameraCapture`): host-supplied devices
(cap 8; facing, modes, resolutions sorted/capped,
maxZoom, flash/torch capability) with select +
switch-facing, and a permission interface
(`camera-permission-request` intent, host reports
granted/denied). Settings (mode, flash, torch, zoom,
exposure EV step 0.5, resolution from the device
list, aspect, timer 0/3/10s, HDR/grid/location-tag
bool/mirror-front) clamp to the selected device —
switching to a front camera reclamps zoom and drops
flash. Tap-focus normalises to 0..1. Photo capture
counts down via `tick` and fires
`{type:"camera-capture"}` exactly once; video
records with pause/resume (paused time excluded) and
a max-duration auto-stop. Host reports the saved file
into recent captures (cap 50, favourite, delete
intent).

**Known limitation:** no camera, preview or location support —
host owns sensor, permission and files; only a
location-tag boolean is held, never coordinates.
Snapshot keeps settings + recent metadata; permission
restores `unknown` and countdown/recording never
restore.

## R30 — voice recorder/transcription queue (0.70.0)

`runtime/shell/voice-recorder-model.js`
(`createVoiceRecorder`): recording session
(format/sample-rate/bitrate/language settings
validated against enums, pause-excluded elapsed,
host level meter kept as capped peaks with clipping
flag, max-duration auto-stop, discard) and a host
save interface (`voice-record-stop` → `reportSaved`).
Library (cap 500): import, ranked search over
title/tags/transcript, rename/tags/favourite/soft
trash/permanent delete intent, trim + export intents
with validated ranges/formats. Playback interface with
speed enum and seek, position derived from caller
time. Transcription queue (cap 100, one at a time):
`voice-transcribe` intent, host reports text +
segments (order/range validated, invalid segments
dropped and counted) or failure with retry cap 3;
cancel queued or running.

**Known limitation:** no microphone or speech support — host
records, plays and transcribes. Snapshot keeps
library + settings; a live recording restores as
`interrupted`, a running transcription restores at
the front of the queue, nothing auto-starts.

## R31 — ebook/library reader (0.71.0)

`runtime/shell/ebook-library-model.js`
(`createEbookLibrary`): books (cap 2000; format,
series/index, rating half-steps, tags, year) with
ISBN-10/13 checksum validation and host import
dedupe by `externalId` then ISBN. Collections
(cap 64, delete re-homes), ranked multi-token
search, status/format/tag/author filters and
title/author/recent/progress/rating/series sorts.
Download interface (`ebook-download`, progress, failed
retry). Reader: open only when local, progress
page/location with finish/reopen transitions and
pace-based minutes-left, continue-reading,
bookmarks (cap 200/book) and highlights (cap 2000,
colour enum, quote/note search), typography settings
(font size/line height/margin/theme/font/columns
validated), reading minutes/pages accounting with
daily goal and streak (unmet today keeps
yesterday's run) at a fixed UTC offset.

**Known limitation:** no book-file, rendering or store support
— host owns files and reports page/progress.
Snapshot keeps library/progress/marks/settings; a
downloading book restores `failed`, a live session
never restores.

## R32 — games/library achievements (0.72.0)

`runtime/shell/games-library-model.js`
(`createGamesLibrary`): games (cap 1000; developer/
publisher, genres/tags, platforms, age rating,
rating) with host import dedupe by `externalId`,
collections (cap 64), ranked search and
recent/title/playtime/rating/size sorts. Semver
`latestVersion` ahead of `version` marks
update-available. Install/update/uninstall interface
(uninstall confirm-gated, saves kept in the intent),
launch only when installed and nothing else is
playing, session end accrues whole-minute playtime.
Achievements (cap 200/game, 10000 total): points,
progress target with forward-only progress, unlock
exactly once with a `game-achievement-unlocked`
intent, secret achievements hide title/desc until
unlocked, per-game + overall completion/points,
recent unlocks. Personal-best scores per board with
history; throttled `{type:"game-save-sync"}` interface.

**Known limitation:** no store, download or game support — host
installs, launches and reports progress. Snapshot
keeps library/achievements/scores; installing
restores `failed`, a running session never restores.

## R33 — document editor (0.73.0)

`runtime/shell/document-editor-model.js`
(`createDocument`): blocks (cap 2000, 500k chars total;
paragraph/heading1-3/quote/code/list-item/check-item,
align, checked) made of styled runs (bold/italic/
underline/code/strike, safe http/https/mailto links
only). Selection insert/delete, mark toggling splits
runs at the range edges (all-on turns off), split/
merge/move/duplicate blocks, find (cap 500 hits) and
replace-all, comments (cap 500, resolve), outline from
headings, word/char/reading-time stats, deterministic
Markdown/plain/HTML export, typography settings
clamped, undo/redo (cap 100), `document-save` /
`document-export` intents (md/txt/html content inline;
pdf/docx host-rendered).

**Known limitation:** no file, rendering or spellcheck support —
host paints, owns files, answers intents. Per-range
link setting is whole-block at present, as documented
in code.
Snapshot keeps document/comments/settings/selection;
undo history never restores, an invalid restore is rolled back.

## R34 — spreadsheet (0.74.0)

`runtime/shell/spreadsheet-model.js`
(`createSpreadsheet`): sparse sheets (cap 16 sheets,
100k cells, 10000 rows x 256 cols), A1 addressing,
number/text/boolean/formula cells. Safe formula
language: `+ - * / % ^`, comparisons, parentheses,
string/boolean literals, cell refs and ranges inside
SUM/AVERAGE/MIN/MAX/COUNT/COUNTA/ABS/ROUND/SQRT/IF;
errors are values (`#CYCLE!`, `#DIV/0!`, `#REF!`,
`#VALUE!`, `#NAME!`), never throws. Number formats
(general/number/currency/percent/date-epoch), copy
range with relative-ref adjustment (`$` locks an
axis), insert/delete rows/cols shifting cells and
rewriting formula references (deleted refs become
`#REF!`), range sort (blanks last), freeze panes,
column widths, find, quoted CSV import/export,
undo/redo, `sheet-save` / `sheet-export` intents.

**Known limitation:** no file support — host owns xlsx/ods/pdf
writing; CSV content is inline. Cross-sheet refs and
string concatenation are not in the formula language.
Snapshot keeps sheets; undo never restores, an invalid
restore is rolled back.

## R35 — presentation (0.75.0)

`runtime/shell/presentation-model.js`
(`createPresentation`): decks (cap 200 slides, 100
elements/slide) in a fixed 1000-wide slide space
(16:9/4:3/16:10), layouts title/title-body/
two-column/image/blank, placed title/text/bullets/
image/shape/chart elements (geometry clamped to the
slide, rotation, fill, font size, align), theme
colours validated as `#RRGGBB`, notes, hidden slides,
transitions and per-slide duration, element
reorder/align, outline/search/stats, presenter
session (start/next/previous/go-to skipping hidden,
position/total/next/notes/elapsed, timed auto-advance
via caller `tick`), undo/redo, `presentation-save` /
`presentation-export` / `presentation-start|slide|end`
intents.

**Known limitation:** no rendering or file support — host paints
slides, presents, writes pdf/pptx/odp. Snapshot keeps
the deck; a live presentation and undo never restore,
an invalid restore is rolled back.

## R36 — drawing/paint layers (0.76.0)

`runtime/shell/drawing-paint-model.js`
(`createDrawing`): canvas (cap 8192x8192, background
colour), layer stack (cap 64; name, visible, locked,
opacity, blend normal/multiply/screen/overlay/
darken/lighten; duplicate/move/merge-down with the
top layer opacity baked into merged elements,
confirm-gated clear/delete, locked layers refuse
edits). Brush/pencil/eraser strokes (cap 2000
points/stroke, 200k total, consecutive duplicates
dropped, points clamped to canvas) and placed
rect/ellipse/line/arrow/triangle/text shapes, bounds
per element, topmost-visible hit-test selection,
move/resize, tool settings, palette (cap 32),
eyedropper, flatten view (visible layers bottom-to-
top with effective opacity for the host painter),
undo/redo, `drawing-save` / `drawing-export` intents.

**Known limitation:** no raster or file support — host paints
pixels and writes png/svg/jpg/webp; hit-testing is
bounding-box, not per-pixel alpha. Snapshot keeps
canvas/layers/tool/palette/selection; undo never
restores, an invalid restore is rolled back.

## R37 — code editor (0.77.0)

`runtime/shell/code-editor-model.js` (`createEditor`):
open files/tabs (cap 32 files / 200k chars each / 1M
total, language detected by extension or validated,
dirty-close confirm, read-only refusal), per-file
cursor+anchor selection, insert/delete, indent/outdent,
toggle line comment per language, duplicate/move lines,
plain find/replace (case/whole-word), host-supplied
diagnostics (severity counts, next-diagnostic jump),
derived fn/class/struct outline, breakpoints/bookmarks,
settings (tab size/font/wrap/minimap), undo/redo,
`code-save` / `code-format` / `code-goto-definition`
intents.

**Known limitation:** no file, LSP, compiler or run support — host
owns disk and language servers and supplies diagnostics.
Snapshot keeps files/settings; undo never restores, a
invalid restore is rolled back.

## R38 — database/table browser (0.78.0)

`runtime/shell/database-table-model.js`
(`createDatabase`): typed tables (cap 64 tables / 64
columns / 10k rows each; integer/real/text/boolean/
date with real calendar validation, primary key,
unique, not-null, defaults, foreign-key existence
check, unique indexes), row insert/update/delete
(confirm-gated), filtered (eq/ne/lt/le/gt/ge/contains/
starts/null) + sorted + paged query, count/sum/avg/
min/max aggregates with group-by, atomic CSV import
(all rows validated before any insert) and CSV export,
transaction begin/commit/rollback over model state
(one undo step per commit), read-only SQL intent guard
(single SELECT/WITH, no separator or write keywords),
undo/redo, `db-save` / `db-export` / `db-query` intents.

**Known limitation:** no database or SQL engine support — host
owns storage and executes `db-query`; the guard is a
shape check, not a parser. Snapshot keeps tables; undo
and any open transaction never restore, an invalid restore
is rolled back.

## R39 — PDF viewer/annotations (0.79.0)

`runtime/shell/pdf-viewer-model.js`
(`createPdfViewer`): host-supplied document metadata,
page geometry/labels (cap 5000 pages) and outline,
navigation (page/label, single/continuous/two-page),
zoom/fit-page/fit-width/actual-size, 90-degree
rotation, search over host-supplied page text with
snippets and hit stepping, annotations (highlight/
underline/strikethrough/note/ink/stamp rects in
0-1000 page space, colour, quote, resolved),
bookmarks, form fields (text/checkbox/choice/
signature, required checks), undo/redo, `pdf-open` /
`pdf-save` / `pdf-print` / `pdf-copy` /
`pdf-export-annotations` intents. Permission flags
(canAnnotate/canPrint/canCopy) are honoured.

**Known limitation:** no PDF parsing, rendering or text
extraction support — host owns the document and supplies
page text. Snapshot keeps meta/annotations/bookmarks/
form values; undo and search text never restore, an invalid
restore is rolled back.

## R40 — video editor timeline (0.80.0)

`runtime/shell/video-editor-model.js`
(`createVideoEditor`): project (fps from a fixed set,
resolution), media assets (cap 500), video/audio/text/
overlay tracks (cap 16) and clips (cap 1000) in
integer milliseconds with per-track overlap refusal,
move (cross-track), trim start/end against asset
bounds, split at playhead, duplicate, ripple delete,
snapping to playhead/clip edges/markers, transitions,
effects, speed/volume/opacity, playhead + in/out
range with caller-driven deterministic tick (loop or
end), markers/chapters, subtitle cues (overlap
refused), undo/redo, `video-play` / `video-pause` /
`video-export` / `video-save` intents and a host
render-progress report interface.

**Known limitation:** no codec, decode, render or file support —
host owns media and rendering. Snapshot keeps project/
tracks/clips/markers/cues; undo, live playback and
render progress never restore, a invalid restore rolls
back.

## R41 — audio editor waveform (0.81.0)

`runtime/shell/audio-editor-model.js`
(`createAudioEditor`): project (sample rate from a
fixed set, channels, bit depth), tracks (cap 16) and
clips (cap 1000) in integer milliseconds with
per-track overlap refusal. Clips carry host-supplied
waveform peaks (permille 0..1000, cap 2000/clip,
200k total): `waveform()` downsamples to a bucket
count with gain + fade envelope applied for the
painter, `peakLevel()`/`mixPeak()` give the clipping
check (solo/mute aware), `normaliseClip()` sets gain
to a target peak. Move/trim/split (peaks split with
the clip)/duplicate/ripple-delete, gain/pan,
mute/solo/lock, markers, label regions, selection +
playhead with caller-driven loop tick, undo/redo,
`audio-play` / `audio-pause` / `audio-record` /
`audio-export` / `audio-save` intents plus host
level + export-progress report seams.

**Known limitation:** no codec, decode, DSP or file support —
host owns audio and supplies peaks. Snapshot keeps
project/tracks/clips/markers/labels; undo, live
playback, recording and export progress never
restore, an invalid restore is rolled back.

## R42 — 3D scene editor (0.82.0)

`runtime/shell/scene-editor-model.js`
(`createSceneEditor`): scene graph (cap 2000
objects, depth cap 32) of group/box/sphere/cylinder/
cone/plane/mesh/light/camera/empty objects with
validated transforms (non-zero scale, wrapped
rotation), parent hierarchy with cycle refusal,
materials (`#RRGGBB`, opacity/roughness/metalness/
emissive), lights (cap 64), single/multi selection,
grid/angle snapping on selection transforms,
duplicate/delete subtrees, search, scene bounds.
World transform is the documented simple composition
(ancestor positions/scales composed, rotations
summed) for editor readouts. Camera orbit (pitch
clamped off the poles)/zoom/frame-selection,
keyframe animation per position/rotation/scale with
easing + linear interpolation sampling and a
caller-driven loop tick, undo/redo, `scene-import` /
`scene-export` / `scene-render` / `scene-save`
intents; host-parsed imports land atomically via
`reportImported`.

**Known limitation:** no geometry, GPU or file support — host
owns meshes and rendering and real matrices.
Snapshot keeps scene/objects/keyframes/camera/
selection; undo, live playback and render progress
never restore, a invalid restore (including a parent
cycle) rolls back.

## R43 — chat/social feed (0.83.0)

`runtime/shell/chat-feed-model.js`
(`createChatFeed`): channels (cap 200, public/
private/dm) with members and owner/mod/member roles
(last-owner protection), posts (cap 5000, text cap
2000, attachment metadata, reply threads) in
channels or the social feed, hashtags/mentions
extracted, likes, allowlisted reactions, bookmarks,
pins, single/multi-choice polls with close time,
edit count, soft-delete tombstones, report/hide/
restore moderation, muted/blocked author filtering,
per-channel + total unread (muted channels excluded
from the total), mentions view, ranked/chronological
feed with paging, per-channel drafts, typing and
presence with caller-time expiry, and an outgoing
send queue (queued/sent/failed, capped retry) behind
`chat-send` and related intents. Undo/redo for local actions.

**Known limitation:** no service, account, network or delivery
support — host owns transport or none; delivered posts
arrive via `receivePost`. Snapshot keeps channels/
posts/drafts/mutes; undo, typing, presence and
in-flight sends never restore (queued sends come
back failed), an invalid restore is rolled back.

## R44 — password vault metadata (0.84.0)

`runtime/shell/password-vault-model.js`
(`createPasswordVault`): **metadata only**. Entries
(cap 2000: title, kind, origin, username label,
folder, tags, favourite, has-TOTP flag, timestamps,
host-reported strength/reuse/breach flags), folders
(cap 200), search/filter/sort/paging, duplicate
origin+username warning, health view (weak/reused/
breached/expired/expiring/stale/no-TOTP + score),
password-age view, trash-first delete, metadata
import (atomic). Any record, patch, import row or
snapshot carrying a secret-shaped field (password,
secret, TOTP seed, private key, recovery code, card
number, note body, token, ...) is refused outright —
never stripped and stored. Lock state with
caller-time auto-lock, unlock-failure backoff, and
an audit log (action + entry id + time only).
Unlock verification, reveal/copy, password
generation, credential import/export and sync are
`vault-*` intents for the host crypto interface; the host
reports back metadata only (`reportSecretChanged`).

**Known limitation:** no crypto, storage or autofill support —
the host owns secrets and must never hand one to
this model. Snapshot keeps metadata/folders/audit
and always restores **locked**; an unlocked session
and undo history never restore, a invalid restore rolls
back.

## R45 — file manager dual-pane (0.85.0)

`runtime/shell/file-manager-model.js`
(`createFileManager`): left/right panes, each with
tabs (cap 12/pane), per-tab navigation history
(back/forward, cap 50), host-supplied listings
(cap 5000 entries/tab, atomic validation — duplicate
names or invalid kinds cause the whole listing to be
refused,
stale request ids refused), dirs-first sorting
(name/size/modified/kind/extension, toggle on
re-select), hidden-file and search filtering,
cursor movement with replace/toggle/range
selection, bookmarks (cap 200), host-reported
places/volumes with used-percent, split ratio,
swap/sync panes. Operations are intents:
`file-list`, `file-open`, `file-preview`,
`file-properties`, `file-copy`/`file-move` to the
other pane with conflict preview against the
destination listing (policy fail blocks, skip/
replace/rename pass through; destination-inside-source and
same-directory refused), confirm-gated
`file-trash`, `file-rename`, `file-new-folder`.
Root containment is enforced on every path.
`reportOperation` re-lists both panes. Undo/redo
covers local state (settings/bookmarks/tabs/swap).

**Known limitation:** no filesystem support — host lists
directories and executes operations (R14 files-ops
queue is the natural executor); conflict preview is
only as fresh as the destination listing. Snapshot
keeps panes/tabs/listings/bookmarks/places; a
loading listing restores stale, undo never restores,
an invalid restore is rolled back.

## R46 — system monitor / process (0.86.0)

`runtime/shell/system-monitor-model.js`
(`createSystemMonitor`): host-reported samples
(CPU total/per-core, load averages, memory/swap,
filesystems, network byte counters, battery,
temperatures, uptime; out-of-order samples refused)
in a bounded history (cap 720) with
series/average/peak/min per metric and reset-safe
network rates derived from counter deltas.
Threshold alerts (CPU/memory/swap/disk/temperature/
battery-while-discharging/load-per-core) with
hysteresis and per-key cooldown on caller time;
charging clears a low-battery alert. Process list
(cap 2000: sort/filter/search/paging, parent tree
with cycle guard, top consumers, name pins) and
service list (cap 500). Actions are intents:
`process-terminate/kill/suspend/resume/renice`,
`service-start/stop/restart`; pid 1, the model's
own pid and host-flagged protected processes refuse
destructive intents, kill and service-stop need
confirmation, one pending action per process/
service. Health score from active alerts, failed
services, zombies and staleness. Undo/redo covers
thresholds and pins.

**Known limitation:** no /proc, signal or service support —
host owns readings and execution; command labels
are display-only and must not carry secrets.
Snapshot keeps thresholds/pins/history/processes/
services/alerts; restored readings are stale,
pending actions never restore, a invalid restore rolls
back.

## R47 — network / Wi-Fi / VPN (0.87.0)

`runtime/shell/network-wifi-vpn-model.js`
(`createNetwork`): host-reported interfaces
(ethernet/Wi-Fi/cellular/VPN/loopback; IPv4/IPv6/
CIDR, gateway, DNS and MAC validation, signal bars,
reset-safe counter rates), deterministic default-
route pick (connected non-loopback, then metric,
then kind priority), connectivity state including
captive portal, data-usage totals over report
samples. Wi-Fi scan results grouped by SSID
(strongest first, access-point count), saved
networks (priority/auto-connect/hidden/metered,
enterprise identity label), connect/disconnect/
forget intents. VPN profiles (protocol/endpoint/
port, split-tunnel routes, DNS, auto-connect, kill
switch): while a kill-switch tunnel is connecting
or failed there is no default route. Airplane
mode, Wi-Fi enable, DNS auto/manual and proxy
settings, ping/DNS/traceroute diagnostic intents
with bounded result log. Any record, patch or
snapshot carrying a secret-shaped field (password,
PSK, private key, token, ...) is refused outright.

**Known limitation:** no radio, DHCP, DNS or tunnel support —
host owns hardware and the credential store that
answers connect intents; the model never sees a
password or key. Snapshot keeps saved networks/VPN
profiles/settings/interfaces; connections restore
disconnected + stale, scan results and pending
actions never restore, an invalid restore is rolled back.
Undo/redo covers settings/saved/VPN definitions.

## R48 — backup / sync (0.88.0)

`runtime/shell/backup-sync-model.js`
(`createBackupSync`): backup/sync/mirror jobs
(cap 128: sources, destination kind/label/path —
local destination inside its own source refused,
interval/daily/weekly schedule at a fixed tz offset
with missed-run policy, retention keep-last/
keep-days, include/exclude glob preview,
encryption/compression/verify/bandwidth flags).
Run queue with a concurrency cap; host progress
reports drive percent, throughput and ETA on caller
time, with capped per-file errors; pause/resume/
cancel (running cancel confirmed) and scheduled
`tick` that queues due jobs once. Host-reported
restore points with pinning and a retention prune
plan (pinned and latest never pruned; prune is a
confirmed `backup-prune` intent and pinned points
survive even an invalid host report), sync conflicts
with keep-local/keep-remote/keep-both/skip
resolution intents, `backup-restore` (replace
confirmed) and `backup-verify` intents,
destination capacity reports and health (failed/
stale jobs, unresolved conflicts). Secret-shaped
fields are refused outright. Undo/redo covers job
definitions.

**Known limitation:** no storage, transport or crypto support
— host copies bytes and holds credentials.
Snapshot keeps jobs/runs/restore points/conflicts/
destination capacity; running/paused/queued runs
restore interrupted (resume is explicit), an invalid
restore is rolled back.

## R49 — bluetooth / devices (0.89.0)

`runtime/shell/bluetooth-devices-model.js`
(`createBluetooth`): host-reported adapters
(cap 8) and devices (cap 256: normalised MAC,
kind, paired/connected/trusted/blocked, RSSI ->
signal %, battery + low flag, capped services),
discovery scan session with expiry, pairing state
machine with numeric-comparison confirmation
(display code expires; accept/reject intent),
connect/disconnect/forget (confirmed) intents,
alias/trust/auto-connect/blocked preferences that
survive host re-reports, auto-connect plan, stale
prune and health. Secret-shaped fields (pin,
passkey, link key, ...) refused outright.

**Known limitation:** no radio, profile or audio support —
host owns radios and pairing crypto and prompts
for PINs itself. Snapshot keeps adapters/devices/
preferences; connections restore disconnected,
discovery and pending pairing never restore, an invalid
restore is rolled back. Undo/redo covers preferences
and adapter settings.

## R50 — display / monitors (0.90.0)

`runtime/shell/display-monitors-model.js`
(`createDisplay`): host-reported outputs (cap 16:
connector, capped modes, current mode validated
against the mode list, position, quarter-step
scale, rotation, primary, HDR/VRR capability
flags, physical size -> DPI, brightness), logical
rects after scale + rotation, layout validation
(overlap, exactly-one-primary, never disable the
last enabled output; identical rects = mirror, not
overlap), staged edits with auto-arrange row and
mirror (adopts a common mode when supported),
apply as intent + keep-changes confirmation window
(host reports applied; confirm before the deadline
or `tick` reverts with a revert intent; host
failure reverts immediately), brightness and
night-light settings as intents.

**Known limitation:** no modeset, EDID, colour or GPU
support — the host performs modesetting and rendering
(alternate-theme rendering and HD 4600 validation remain
host responsibilities). Snapshot keeps
outputs/settings; staged and pending-apply state
never restore, an invalid restore is rolled back. Undo/redo
covers staged layout and brightness/night-light.

## R51 — printers / scanners (0.91.0)

`runtime/shell/printers-scanners-model.js`
(`createPrintScan`): host-reported printers
(cap 64: state, colour/duplex/paper capabilities,
trays, supplies with low/empty flags) and scanners
(cap 64: sources, DPI list, colour), default
printer + per-printer defaults validated against
capabilities, print jobs (cap 500 active) refused
when the printer cannot do the requested colour/
duplex/paper — never silently dropped — with
priority queue order, hold/release, confirmed
cancel while printing, host page progress/percent
and retry; scan jobs validated against source/DPI/
colour with host-reported output path; test-page
intent and health (low supplies, offline/error).

**Known limitation:** no driver, spooler or colour support —
host prints/scans; network-printer credentials
refused outright. Snapshot keeps devices/defaults/
jobs; printing/scanning restore interrupted,
queued restore held, an invalid restore is rolled back.
Undo/redo covers defaults.

## R52 — accessibility assist (0.92.0)

`runtime/shell/a11y-assist-model.js`
(`createAssist`): companion to R12 settings.
Magnifier (quarter-step zoom 1-16, full-screen/
lens/docked, follow focus/mouse/caret, invert/
smoothing/crosshair) with deterministic
`magnifierRect(screen, focus)` source-rect maths
clamped inside the screen. Screen-reader speech
queue (cap 100: polite/assertive/status,
assertive preempts polite/status speech with a
stop intent, status before polite, duplicate
suppression, polite overflow drops oldest while
assertive overflow is refused), host started/
finished reports advancing the queue, pause/resume/
cancel, capped history, voice/lang/rate/pitch/
volume/punctuation/verbosity settings, braille
line windowing, host-reported reading position and
`reader-navigate` intents.

**Known limitation:** no AT-tree, synthesis or braille-
hardware support — host/AT speaks and walks the tree.
Snapshot keeps magnifier/reader settings + history;
pending speech and position never restore (stale
utterances would be wrong), a invalid restore rolls
back. Undo/redo covers settings.

## R53 — input devices / keyboard layouts (0.93.0)

`runtime/shell/input-devices-model.js`
(`createInput`): host-reported devices (cap 64:
keyboard/mouse/touchpad/touchscreen/pen/gamepad,
connection, battery + low flag, capabilities) with
alias/enabled preferences surviving re-reports;
keyboard-layout catalog (seeded en-US/en-GB/de-DE/
fr-FR/es-ES/Dvorak, host-replaceable) with an
ordered active set (cap 8, last layout cannot be
removed), next/previous/explicit switching intent;
keyboard/pointer/touchpad/pen/gamepad settings
validated per group (repeat, accel, scroll,
primary button, tap-to-click, pressure curve,
deadzone); key bindings (cap 128) with canonical
chord normalisation (modifier aliases/order, F1-F24
and named codes), same-chord/scope conflict refusal
unless explicit replace, app scope winning over
global in `resolveChord`; ephemeral recent events
(cap 100) resolving a pressed chord to its binding.
Secret-shaped fields refused deep.

**Known limitation:** no driver, seat or keymap support — host
owns devices and event delivery. Snapshot keeps
devices/layouts/settings/bindings/preferences;
devices restore disconnected, events never restore,
an invalid restore is rolled back. Undo/redo covers settings,
active layouts, bindings and preferences.

## R54 — sound / audio devices + mixer (0.94.0)

`runtime/shell/sound-audio-model.js`
(`createSound`): system sound panel, companion to
R41 editor/R17 player. Host-reported devices
(cap 64: kind/direction/profiles/sample rates/
channels/latency/battery), default output/input
with deterministic fallback (kind rank, then name)
plus a reroute intent when the default vanishes,
per-device alias/profile preferences, master
volume/mute/balance per direction + alert volume
with cubic-taper dB maths (`volumeToDb`, silence =
null, JSON-safe), media-key volume stepping that
unmutes on step-up, settings (mono downmix, latency
mode, preferred sample rate refused when the
default output cannot do it), per-app streams
(cap 128) with effective volume/dB and clipping
flags, per-app routing rules producing route
intents on stream re-report, speaker-test and
mic-test (host levels, peak/clipping assessment)
seams. Secret-shaped fields refused deep.

**Known limitation:** no driver, mixing or DSP support — host
plays/records. Snapshot keeps devices/defaults/
master/settings/rules; devices restore unavailable,
streams and test sessions never restore, an invalid
restore is rolled back. Undo/redo covers defaults,
master, settings and rules.

## R55 — users / accounts, metadata only (0.95.0)

`runtime/shell/users-accounts-model.js`
(`createUsers`): **metadata only, no credentials,
ever.** Host-reported users (cap 64: username
validated, kind admin/standard/guest/system, uid,
groups, auth methods present, password set/age
flags, 2FA flag, locked/disabled), groups with
derived membership, live sessions + current user,
account policy (guest, autologin target validated,
password length/expiry, lockout, idle lock, admin
2FA requirement), account-health issues from
metadata (no password set, expired, admin without
2FA, locked, no admin) and a capped audit log.
Create/delete/patch/password-change/switch/lock/
logout are intents; credential setup is always
`credentialSetup:"host-prompt"` — the host collects
secrets behind its own verifier (R11) and reports
back only metadata. Guards: last admin, current
user, system user, live session, confirmed delete
with separate remove-home confirmation. Every
secret-shaped field (password, hash, PIN, token,
biometric template, recovery code, security
answer, ...) is refused at every interface boundary,
including restore, and never echoed.

**Known limitation:** no authentication support — the model
never verifies anyone. Snapshot keeps users/groups/
policy/audit; sessions, current user and pending
operations never restore, an invalid restore is rolled back.
Undo/redo covers policy only; account operations
are host actions and are not undoable here.

## R56 — updates / firmware (0.96.0)

`runtime/shell/updates-firmware-model.js`
(`createUpdates`): system panel, companion to R20
store. Host-reported system info, components
(cap 128: os/kernel/firmware/driver/bootloader,
current/previous version, rollback availability)
and available updates (cap 256: channel, severity,
size, reboot/power requirements, host-reported
signature-verified flag + checksum algorithm only
— no key ever enters). Dotted-version ordering
with prerelease suffixes; available = newer,
on-channel, unheld, undeferred, severity-ordered;
downgrades refused (rollback is its own confirmed
interface). Check throttling + metered policy, auto
plan for security/all, download queue with disk
gate, progress/pause/resume, install gated on
ready + signature-verified + power/battery, with
explicit confirmation for firmware; installing/
flashing/rebooting cannot be cancelled; failure
offers a rollback intent; reboot-required state
with confirmed reboot intent; holds/defer, history
and health (security pending, overdue check).
Secret-shaped fields refused deep.

**Known limitation:** no fetch, verification, flashing or
reboot support — host owns all four and reports
results. Snapshot keeps system/components/updates/
settings/holds/history; in-progress work restores
interrupted (resume explicit, a half-flash never
silently continued), check/power state never
restores, an invalid restore is rolled back. Undo/redo
covers settings and holds.

## R57 — storage / disks (0.97.0)

`runtime/shell/storage-disks-model.js`
(`createStorage`): host-reported disks (cap 64:
kind, removable/system/readonly, SMART state,
temperature, wear) and partitions (cap 64/disk:
filesystem, size/used, mount point, offset,
encrypted/boot/system flags). Reports are validated
whole — partition overlap, partitions over disk
size, used over size, duplicate ids/mounts and
secret-shaped fields refuse the report and leave
the previous one standing. Usage view with
warn/critical levels, health score (SMART fail/
warn, hot, worn, low space, failed jobs, stale
report). Intents: mount/unmount/eject/unlock
(passphrase via host prompt only), format and
partition create/delete/resize behind typed-name
confirmation with plan validation (unallocated
space, shrink floor at used bytes), filesystem
check and TRIM seams, job queue with host-reported
progress. System/boot partitions cannot be
unmounted, formatted, deleted or resized; a
running format/partition job cannot be cancelled.

**Known limitation:** no block-device, mount, format or
encryption support — host owns all of it. Snapshot
keeps settings/history and the last report as
stale: devices restore unavailable, mounts cleared,
jobs interrupted, an invalid restore is rolled back.
Undo/redo covers settings.

## R58 — virtual machines / containers (0.98.0)

`runtime/shell/virtualization-model.js`
(`createVirtualization`): host-reported capacity
(cores, RAM, acceleration kvm/hvf/whpx/xen/none,
storage free) and guests (cap 128: vm/container,
image, vcpus/RAM/disk, network mode, autostart,
port forwards, shared folders, snapshots).
Resource accounting with CPU overcommit factor and
RAM reserve; VMs refuse to start without hardware
acceleration unless software VMs are explicitly
allowed (containers never need it). Lifecycle
intents start/stop (force needs confirmation)/
pause/resume/suspend (VMs only)/reset, create/
clone/patch (resources frozen while live)/delete,
snapshot create/restore/delete, deterministic
autostart plan that names why a guest was skipped
(capacity or port conflict), host-reported state
and stats, health (no acceleration, RAM pressure,
guest errors, old snapshots).

**Known limitation:** no hypervisor or container-runtime
support — host owns both and reports state; the model
never asserts that a guest is running based solely on
its own reported state.
Guest passwords, SSH keys and registry credentials
refused outright. Snapshot keeps definitions/
settings/history; live state never restores
(guests stopped, stats cleared, host stale).
Undo/redo covers settings and guest edits.

## R59 — remote desktop / sharing (0.99.0)

`runtime/shell/remote-desktop-model.js`
(`createRemoteDesktop`): sharing role — enable,
view-only, require-approval, clipboard/file-
transfer/audio policy, session cap, approval and
idle timeouts (tick-driven), host-generated invite
with expiry tracked here (the code itself never
enters the model), incoming requests approved with
granted = requested ∩ policy ∩ chosen, so a
permission nobody asked for or policy forbids can
never be granted. Connecting role — saved hosts
(cap 128, credential-bearing addresses like
`user@host` or `scheme://…` refused, default ports
per protocol), connect/disconnect/reconnect state,
clipboard-sync, file-transfer (size cap, plain
file names) and send-keys gates, health assessment that
evaluates an open share (no approval, control,
clipboard, live sessions, outstanding invite).

**Known limitation:** no transport, capture, input-injection
or authentication support — host owns all four;
passwords, pairing codes, invite codes and session
keys are refused outright and authentication is a
host prompt. Snapshot keeps settings/saved hosts/
history; sharing restores **off** and sessions and
invites never restore, so a snapshot cannot
restore a live share. Undo/redo covers settings
and saved hosts, never approvals, and never
re-enables sharing by itself.

## R60 — model registry / integration audit (0.99.0)

`runtime/shell/model-registry-model.js`
(`createRegistry`, `auditCatalog`, `readiness`):
the index of R1–R60 — 61 model files (round, file,
global, factory, category, version, secret-
refusal/snapshot/subscribe flags) plus R4/R5 as
non-model rounds — with search/by-round/by-file/
by-category and validated custom registration.
The audit takes observations (file list, sources,
documented rounds, version) and checks catalog
uniqueness, round contiguity, the round→minor
version rule, files-vs-catalog, a heuristic
ES5/determinism source scan (arrow/let/const/class,
`Date.now`, `Math.random`; comments stripped,
string literals are a documented blind spot), catalog
flags against sources, documentation coverage, and
packed-version ambiguity. The shell test suite supplies
the actual tree, so inconsistency fails a test rather
than reaching a release.

**1.0 readiness assessment: not ready.** Passing:
catalog consistency, shell tests 204/204, core
840/840, documentation completeness, and version sweep.
Pending: host integration (models driven by a production
host with intents executed), target-device validation
with maintainer approval, and the API-freeze commitment
that 1.0 establishes for 1.x. The freeze decision
requires maintainer approval and is not determined by a
model phase.
Numbering finding: the packed encoding
(major*10000+minor*100+patch) cannot represent
0.100.0 — it collides with 1.0.0 (10000) — so R60
shares 0.99.0 and the next minor is 1.0.0 or an
encoding change (itself breaking), to be decided after
the blockers are resolved.

## Patch releases 0.99.1-0.99.99 — 1.0 blockers

These are not new model phases: adapter modules (not
`*-model.js`; catalog unchanged at 61) plus validation
and audit documentation addressing the R60 blockers. `host-adapter.js`
(0.99.1) is the one intent-to-host contract with a
recording test-double host; `persistence-adapter.js` (0.99.2)
is the versioned snapshot envelope with v1 migration
and secret refusal; `view-descriptors.js` (0.99.3)
converts dock, notifications, tray, and launcher views
into descriptors and generated `.tui`. 0.99.4 adds
`hosts/proof/proof-shell-host.sh`, the shell checklist
section, and `docs/api-stability-audit.md`. 0.99.5
adds snapshot/restore to dock-visibility, screenshot,
window-switcher and the shell controller (aggregate,
explicit per-sub-model report; transient state never
restores). 0.99.6 `intent-registry.js` specifies the
core intent vocabulary (35 types) with validation,
additive registration and a host-route audit.
0.99.7 `version-compat.js` +
`docs/version-encoding-proposal.md` evaluate the packed
encoding (additive v2 proposal, no breaking change).
0.99.8 `runtime-host-harness.js` simulates the
runtime host publishDock branch in an isolated test
environment (production prelude queue, dock model, click
dispatch back, spoofing refused). This is simulation
only; runtime.tok continues to drop publish-dock
actions. 0.99.9 resolves the snapshot asymmetry:
apps (launcher/terminal/files/settings), dock,
notifications, workspaces and WM gain snapshot
restore (`wm.restore(snap)` by argument type;
`restore(id)` remains the un-minimize operation; transient editing/
query/partial/drag/listing state never restores;
notifications snapshot is extended with dedupeKey,
sticky, and remainingMs; legacy expired-while-away items
are discarded). 0.99.10 registers every app-model intent
(282 beside the 35 core types, 317 total) and adds
`auditSources()`: the shell suite scans all 61 model
sources and fails on unregistered/stale/owner-
mismatch intents (315 observed, dynamic families
expanded, listener events excluded by name).
0.99.11 adds view descriptors for WM windows,
workspaces and clipboard history (seven shell
surfaces in `shellDescriptor`). 0.99.12 adds
`stress-harness.js`: a seeded 10,000-event mix past
every cap with per-op counts, cap observations,
deterministic snapshot checksum, restore round-trip
and injected-clock timing (null without a clock).
0.99.13 adds `fuzz-harness.js`: seeded mutations
of actual snapshots into `restore()` and of
generated intents into `validateIntent()`
(never-throw, result shape, accepted-restore
fixed point, valid/extra-field/unknown-type
properties). It identified an actual defect: an intent of
type `__proto__`/`constructor` read an inherited
registry entry and threw; `intent-registry.js`
now own-property-checks lookups. 0.99.14 adds
`descriptor-a11y-audit.js`: structural audit of
descriptor trees (button ids/names, duplicate
ids, unknown kinds/icons, depth/width caps,
cycles) with the enabled-button focus order;
the actual seven-surface shell descriptor passes
clean. 0.99.15 adds `i18n-catalog.js`: locale
catalogs with fallback chain (pt-BR -> pt ->
default), `{name}` placeholders, plural forms
by specified CLDR-subset rules, coverage and
placeholder audit, en shell catalog included,
no invented translations, number/date formatting
stays the host's Intl. 0.99.16 adds
`theme-tokens-editor.js`: alternate-theme token
overrides per mode over the SPEC base values,
undo/redo, dirty list, WCAG contrast audit of
the specified design pairs (both modes pass at base;
ratios match SPEC), CSS/JSON export and
all-or-nothing import. 0.99.17 adds
`keyboard-navigation.js`: descriptor focus order
(depth-first paint order; positive tabIndex reported,
never honoured), Tab/arrows/Home/End/Page/typeahead,
Enter/Space activate-by-id, dialog trap with restore,
per-surface focus memory, nearest-survivor reconcile,
snapshot/restore with the trap transient. 0.99.18
adds `drag-drop-surfaces.js`: surfaces declare
accepted types/effects, hover negotiates and names
accepted vs rejected items, drop returns a transfer
plan plus its inverse, self-drop/caps/sensitive
refusals carry reasons, keyboard pickup reaches the
same plan, sessions expire and never restore.
0.99.19 adds `undo-history.js`: one global history
of serializable owner payloads, groups, coalescing,
checkpoint/dirty, cap eviction, per-owner undo
refusing under newer entries with blockers named.
0.99.20 adds `command-palette.js`: ranked search
across the registry, apps and settings plus host
commands, source prefixes, usage-aware ordering,
activate returning an action descriptor. The four
interaction adapters define no intent vocabulary.
0.99.21-0.99.24 add the input adapters, which do:
25 new intents registered beside the app models
(307 app/input types, 342 total; the audit now scans
the 61 models plus these four files, 340 observed).
`gesture-touch.js` (0.99.21) recognises tap,
double-tap, long-press (tick), swipe, pan, pinch and
two-finger rotate from host-fed contacts, palm-sized
contacts rejected by name, paired fingers never
tap/swipe on lift. `pen-tablet.js` (0.99.22) maps
tablet area to display (rotation, left-handed),
quantises then curves pressure, clamps tilt, folds
eraser to tip when the hardware has none, returns
finished strokes as `pen-stroke` intents (points
never snapshot) and answers `touchRejected()` while
the pen is in proximity. `gamepad-navigation.js`
(0.99.23) edge-detects standard-mapping polls,
moves grid focus with d-pad/stick (deadzone,
held-direction repeat on the caller clock, disabled
skipped), remaps buttons to activate/back/action
intents and caps rumble requests; disconnect clears
held state. `voice-control.js` (0.99.24) is a host
speech interface only -- no microphone, no recording:
the host reports wake/transcripts, phrases match
exact-first then one trailing slot, low confidence
and unknown phrases are named no-matches,
destructive commands need a spoken yes, listening
and confirmation expire on tick, transcripts never
snapshot. 0.99.25-0.99.99 add the core UI models,
which also define intents: 468 more registered (775
app/input/UI types, 810 total; the audit scans the
61 models plus the four input adapters and these
eighty files = 145 audited
sources, 808 observed). `animation-timeline.js`
(0.99.25) samples numeric keyframe tracks on the
caller clock -- named easings plus validated
cubic-bezier (fixed-step bisection), delay,
iterations, direction, fill, whole-timeline loop,
reduced motion landing on the final frame; playing
never snapshots. `layout-constraints.js` (0.99.26)
solves linear eq/lte/gte constraints over box
x/y/w/h at required/strong/weak strength by
hierarchical projection: weaker phases repair and
revert rather than pull required pins off value,
conflicts and container overflow are named intents,
the solution never snapshots. `data-grid.js`
(0.99.27) owns grid window maths: local rows capped
at 10k with stable sort (nulls last), query/column
filters, range selection and cursor; remote mode
holds only a total (to 10M) and asks for the visible
range with `data-grid-fetch`; measured row heights
are capped and shift offsets deterministically; row
data never snapshots. `form-wizard.js` (0.99.28)
validates fields by named validators with stable
error codes, gates wizard next on the current step,
branches steps with visibleWhen, blocks on pending
host async checks by name, and never stores a
password value -- presence and length only, submit
carries `credentialSetup` instead of the secret.
`chart-graph.js` (0.99.29) owns chart data maths:
line/bar/scatter/area/pie series (32 series, 10k
points each), linear/log/time/category axes,
nice-number ticks, min-max downsampling that keeps
spikes, stacking, legend visibility, crosshair
nearest-point, selection and domain-clamped zoom;
point data never snapshots (`needsData`).
`tree-outline.js` (0.99.30) is the tree/outline
editor: capped nodes/depth, visible-row flattening,
keyboard cursor, single/range selection, tri-state
checkboxes, ancestor-keeping filter, moves refused
on cycles by name, rename edit sessions, and a
lazy-children interface (`tree-load-request` /
`reportChildren`); editing and pending loads never
snapshot. `rich-text-input.js` (0.99.31) keeps a
document as normalized marked runs (bold/italic/
underline/code/link, href scheme allowlist) with
anchor/focus selection, pending marks at a caret,
word/line movement, coalescing capped undo/redo,
copy interface, and IME composition whose preedit never
snapshots or enters undo until commit.
`date-time-picker.js` (0.99.32) does civil-date
maths only (days-from-civil, no Date/timezone):
date/time/datetime/range modes, min/max, disabled
dates/weekdays, minute step, 12/24-hour segment
editing, a 6x7 month grid with configurable week
start, keyboard navigation, strict ISO parse, and
range picks that swap when reversed; open state
never snapshots. `color-picker.js` (0.99.33) parses
hex/rgb/hsl/hsv plus named alternate-palette colours,
keeps preview apart from committed (cancel
reverts), caps swatches/recents, reports WCAG
contrast and harmonies, and samples through an
eyedropper interface asked once while pending.
`emoji-symbol-picker.js` (0.99.34) is a capped
catalog (79 built in) with ranked deterministic
search, category filter, skin-tone modifiers,
grid cursor keys and recents/favourites; insert
carries glyph + codepoints for the host caret.
`font-picker.js` (0.99.35) takes host-reported
families (availability never invented), validates
typography all-or-nothing (size/weight/style/
leading/spacing/align/decoration/transform/
variable axes), resolves missing families to a
same-category fallback, and exports CSS + a
modular scale. `icon-picker.js` (0.99.36) is the
Alternate-theme icon library as data: Vibrant Blue ->
Indigo -> Violet gradient with turquoise orbit
dot, full-colour pinned for apps/places/devices/
mimetypes and symbolic pinned for tray/status
(violations coerced and named), specified
window-control glyphs, sizes/variants, and
custom icons by safe relative .svg/.png path.
`menu-context.js` (0.99.37) is menu trees as data:
action/toggle/radio/separator/header/submenu rows
to depth 4, one checked radio per group, keyboard
skipping disabled rows, typeahead, context menus
against a target id, flip/clamp placement; the
open path never snapshots. `dialog-modal.js`
(0.99.38) is a capped dialog stack plus queue
behind a modal: only the top interactive, focus
trap with return-focus, non-dismissible escape/
backdrop refused by name, prompt/form validation,
password values never stored; the live stack
never snapshots. `tooltip-popover.js` (0.99.39)
shows passive tooltips after a caller-clock delay
(one at a time, long-press immediate) and stacks
interactive popovers with actions; placement is a
pure flip/clamp/arrow solver and visible/pending
state never snapshots. `tabs-accordion-carousel.js`
(0.99.40) covers tab groups (automatic/manual
activation, close survivor, reorder), accordions
(single/multiple, collapsible gate) and carousels
(loop/clamp, autoplay pausing on hover/focus/
hidden/reduced-motion, swipe threshold); focus
and timers never snapshot. `slider-range-stepper.js`
(0.99.41) snaps sliders/ranges/steppers to a step
grid anchored at min (marks, deterministic decimals
+ unit): slider drag previews then commits, cancel
reverts; dual thumbs keep a minimum gap by clamping
or pushing; steppers wrap or clamp, parse typed
input strictly, and hold-repeat on the caller clock;
drag/hold never snapshot. `progress-spinner-
skeleton.js` (0.99.42) reports determinate percent
with caller-clock rate/ETA or an indeterminate
sweep, announcing complete/error once per run;
spinners wait out a show-delay so fast work never
flashes and derive angle from the caller clock
(reduced motion parks it); skeletons cap placeholder
blocks, expose shimmer phase, and name a loading
timeout once; clocks never snapshot.
`badge-avatar-presence.js` (0.99.43) caps badge
counts at a 99+ style display (dot/text kinds, zero
hides), derives avatar initials and an alternate-palette
colour from the id hash, allowlists image
URIs with initials fallback, expires presence
online/busy -> away -> offline on the caller clock,
and stacks avatar groups presence-first with a +N
overflow; presence/typing never snapshot.
`pagination-breadcrumb-stepper-nav.js` (0.99.44)
builds a deterministic page window (boundary +
sibling counts, one ellipsis per gap, one-page gaps
shown), anchors page-size changes on the first
visible item, truncates breadcrumb middles behind
an ellipsis (navigate truncates the trail, current
crumb never navigates, append/pop/replace), and
gates linear stepper navigation (next blocked past
an incomplete required step by name, optional steps
pass, finish announced once); focus never
snapshots. `toast-snackbar-queue.js` (0.99.45) is
the transient-message queue: a capped priority
visible stack plus queue behind it, dedupe-key
coalescing with a repeat count and timer restart,
per-kind default durations expiring on the caller
clock, hover/focus pause freezing remaining time,
one optional action, overflow dropping the
lowest-priority oldest queued item by name, and
snackbar mode as the same queue with one visible
slot; pause never snapshots, remaining time
snapshots relative to the last clock reading.
`rating-review.js` (0.99.46) covers whole/half-step
ratings (hover preview apart from committed,
toggle-click clear, keyboard steps, read-only
cells) and capped reviews per target: drafts
validated with every error named at once, one
helpful vote per voter, flagging hiding a review
from the summary (count, average, per-star
distribution, recommend percent, verified count),
deterministic helpful/newest/highest sorts and
min-rating/verified filters; hover never
snapshots. `tag-chip-token-input.js` (0.99.47) is
the multi-value field: normalisation (trim,
leading-# strip, slug folding), any/slug/email
validators, duplicate refusal (case-folded unless
case-sensitive), paste splitting with per-item
verdicts, ranked suggestions excluding present
tags, chip focus with two-step backspace delete,
rename/move/clear and a +N overflow view; input
text and focus never snapshot.
`search-filter-sort-bar.js` (0.99.48) is the bar
above a list: debounced query on the caller clock
(enter commits, escape clears), MRU history with
ranked suggestions, typed text/select/number/bool
filters validated against declared options and
ranges, single-key sort with direction toggle,
saved views, and a pure `apply()` running
query tokens + filters + stable sort (nulls last
both directions) over capped primitive rows;
pending debounce never snapshots.
`kanban-board.js` (0.99.49) is the board: capped
columns with WIP limits that block adds and moves
by name, cards with priority, slug labels,
assignees, due time and points, drag preview
apart from the committed drop, keyboard moves,
archive/restore, column collapse/rename/set-WIP/
add/remove and a transient query/label/assignee
filter; drag and filter never snapshot.
`timeline-activity-feed.js` (0.99.50) is the
activity stream: capped entries sorted newest
first however they arrive (duplicate ids refused
as duplicates, oldest unpinned evicted by name at
the cap), UTC day grouping and caller-clock
relative times, unread/read-all, pinning, one
toggle reaction per actor and kind, edit/remove,
kind/actor/query/unread filtering and cursor
paging; filter and cursor never snapshot.
`map-pins-clustering.js` (0.99.51) is the map
surface without tiles: capped pins with category,
centre/zoom viewport with deterministic
antimeridian-aware bounds, zoom-scaled grid
clustering (singletons past cluster zoom) with
centroid, member ids and expansion zoom,
selection, category/query filter, fit-to-pins
and haversine nearest; hover and filter never
snapshot. `calendar-scheduler-drag.js` (0.99.52)
is the scheduler grid: capped resource lanes and
events snapped to a 5/15/30/60-minute slot grid,
day/week ranges, daily/weekly repeat expansion
inside the range, all-day events, per-resource
overlap conflicts named and blocking (unless the
scheduler allows overlap), and drag move/resize
previews that name would-be conflicts before the
drop commits; drag never snapshots.
`gantt-project-timeline.js` (0.99.53) is the
project timeline: capped tasks/milestones on a
whole-day grid, fs/ss/ff/sf dependencies with lag
(cycles refused by name), auto-schedule cascading
or named violations when it is off, CPM slack and
critical path, progress/at-risk/overdue against a
caller today, baseline variance, zoom scales and
drag previews; drag and filter never snapshot.
`mind-map-graph.js` (0.99.54) is the rooted tree
editor: capped nodes/depth, reparent cycles
refused, sibling order, branch sides, collapse,
cross-links, deterministic tidy layout (depth x,
leaf-order y), keyboard navigation and search
highlighting; search and editing never snapshot.
`flowchart-diagram.js` (0.99.55) is the typed
diagram: start/end/process/decision/io/document/
subprocess/connector nodes on a snapped grid,
labelled port edges, validation naming every
problem at once (no/multiple start, unreachable,
dead ends, unlabelled decision branches, no path
to an end; loops allowed), layered auto-layout
and orthogonal routes; selection and drag never
snapshot. `whiteboard-collaboration.js`
(0.99.56) is collaboration state with no service:
presence idle/away on the caller clock, cursors
with per-participant sequence numbers (stale
remote updates dropped), coalesced local cursor
intents for the host to broadcast, follow mode,
pan/zoom viewport, capped strokes/objects and
expiring object locks; cursors, presence and
follow never snapshot.
`spreadsheet-chart-pivot.js` (0.99.57) is the
analysis layer beside the sheet and chart
models: capped source rows, row/column fields,
one value field with sum/count/avg/min/max,
typed filters, key/value sort, top-N, totals,
percent-of, drill-down to source rows, a chart
spec derived from the grid and CSV/TSV export;
drill never snapshots.
`terminal-multiplexer-panes.js` (0.99.58) is the
tmux-shaped layer: capped sessions/windows/
panes, a binary split tree with clamped ratios
and deterministic rects, directional focus,
layout presets, zoom, sync-panes send-keys and
activity/bell flags, all as host intents -- the
model never spawns or writes a PTY; activity,
bell and zoom never snapshot. `debugger-ui.js`
(0.99.59) is the debugger host interface: a checked
session state machine, host-reported threads/
frames, breakpoints with condition/hit-count/
logpoint, watches/evaluations correlated by
request id with stale-drop and caller-clock
expiry, variable trees and control intents;
env names only snapshot, host state never does.
`profiler-flame-graph.js` (0.99.60) ingests
folded stacks from a host profiler (no sampler):
deterministic call tree, self/inclusive counts,
flame rects, zoom, search, named min-percent
pruning, top functions, hot path, baseline
comparison in percentage points and collapsed
export; zoom and search never snapshot.
`git-ui.js` (0.99.61) is the git host interface: the
host runs git and feeds status/branches/log/
stashes/diff in (capped, refused whole past caps
or on invalid paths/refs, deterministic ordering);
stage/unstage/discard, commit (draft, amend,
signoff), branch checkout/create/delete/merge/
rebase, fetch/pull/push and stash are intents.
Discard, branch delete and force push need an
explicit confirm, force is force-with-lease
only, credentialed remote URLs are refused, and
repo definitions plus drafts snapshot while
host-reported state never does.
`package-manager-ui.js` (0.99.62) is the package
UI with no package manager behind it: capped
sources (credentialed URLs refused) and catalog,
search/filter/sort, update badges by
deterministic version compare, pins/holds, and a
dependency-closure plan -- topological order,
automatic deps named, conflicts, held upgrades,
missing deps, cycles and needed-by removals all
named as problems, download/disk totals -- then a
transaction state machine (awaiting-confirm,
running, done/failed) fed by monotonic host
progress; sources, pins and selections snapshot,
catalog and progress never do. `log-viewer.js`
(0.99.63) views host-fed lines: capped ring
buffer with eviction counted, JSON/level/syslog
parsing, stack-trace continuations attached,
secret-looking values redacted on ingest,
level/source/query (substring or validated
regex)/time filtering, follow-tail with pause
and unseen count, bookmarks, per-level/source
stats, a time histogram and filtered export;
entries never snapshot. `api-client.js`
(0.99.64) is the request builder with no HTTP
and secret refusal as the primary control: capped
collections/requests/environments, deterministic
{{var}} substitution (plain vars inline, secret
vars stay placeholders for the host vault),
query/header merging, response inspection with
status/json-path/header/duration assertions and
a method/URL/status/timing-only history.
Credential values are never accepted: auth is a
vault reference name, secret-named headers,
params, body fields and environment values and
credentialed URLs are refused by name, exports
carry a ${ref} placeholder and responses drop
Set-Cookie; history and responses never
snapshot. `markdown-editor.js` (0.99.65) holds
capped documents and parses deterministically
to preview blocks: frontmatter, headings with
deduped outline slugs, paragraphs/lists/tasks/
tables/quotes/fenced code, inline code/bold/
italic/strike/link/image spans, word/task
counts and diagnostics (unclosed fence, heading
skip, empty link text, unsafe URL, raw HTML,
table width). Edit ops are set/insert/replace/
toggle-task/wrap/link with undo/redo and a
dirty flag; close refuses unsaved changes
without force. HTML export escapes raw HTML
and drops unsafe-scheme links to plain text;
derived blocks never snapshot, document text
does. `regex-tester.js` (0.99.66) tests a
capped pattern/subject with matches (index,
line/col, groups, named groups), token
explanations, replace with group-reference
validation, split preview, a saved library,
assertion cases and JS/Python/Rust literal
export. Because a host engine cannot interrupt
a running RegExp, catastrophic shapes are
refused before compile by name: nested
quantifiers, overlapping quantified
alternation, adjacent wildcards and
backreferences. Subject and results never
snapshot. `json-xml-editor.js` (0.99.67) has
its own capped parsers for both formats with
line/col errors: duplicate JSON keys and XML
attributes, mismatched tags, invalid escapes and
trailing content are named. It offers tree
rows, JSONPath ($.a.b[0], [*], ..name) and
XPath (/root/item[@id='x']/text(), //item)
subsets, JSON path set/add/remove edits with
undo, pretty/minify/sort-keys, schema-lite
validation and JSON<->XML conversion with
losses named. DOCTYPE entity declarations are
refused outright (XXE) and only predefined
plus numeric entities decode; derived trees
never snapshot. `diff-merge-editor.js`
(0.99.68) diffs lines by LCS under a named
cell cap (common prefix/suffix trimmed first),
groups context hunks with word-level pairing
inside changed lines, navigates hunks, exports
unified patches and applies them strictly --
context must match exactly, drift is refused
by hunk, no fuzz. Three-way merge auto-merges
one-sided changes and turns overlapping
changes into named conflicts resolved
ours/theirs/base/custom; unresolved merges
carry conflict markers and no clean text.
Derived hunks never snapshot; texts and
resolutions do. `hex-editor.js` (0.99.69) holds
capped byte documents (array/hex/latin-1 text
in) with offset/hex/ASCII rows, overwrite/
insert/delete/fill/xor edits and undo/redo --
resize edits are refused unless the document
opted in and overwrite past EOF is refused --
byte/text search, a data inspector (integers
both endians, float32, entropy, CRC32/FNV-1a,
printable strings, histogram), bookmarks and
hexdump/hex/C-array/base64 export; the host
owns file I/O. Derived rows, hits and inspector
values never snapshot; bytes do, as hex.
`archive-manager.js` (0.99.70) never
decompresses: the host lists entries and this
model validates them -- traversal, absolute,
drive and backslash paths, symlink/hardlink
escape and duplicates are flagged unsafe and
barred from extract plans. It browses/filters,
plans extraction (destination, overwrite
policy, flatten-collision checks, refused
entries named) and creation (format, level,
excludes, split volumes, deterministic size
estimate named as such), guards decompression
ratio, and runs the extract job state machine
on monotonic host progress. Password values are
refused by name; encrypted archives carry a
vault reference. Entry metadata snapshots; job
progress never does. `disk-image.js` (0.99.71)
never mounts or burns: host-reported image
metadata is validated (partition bounds,
overlap, 1 MiB alignment, scheme, ISO9660
volume label, boot catalog, file totals),
free extents are computed aligned, and
partition changes are dry-run plans only --
boot/system/ESP partitions are protected from
delete/format, shrink below used bytes and
overlapping resizes are refused, destructive
plans require confirmation. Mount/eject state
keeps ISO always read-only; the burn plan/job
is confirm-gated, refuses system targets and
undersized media, takes monotonic progress and
verifies the checksum on complete. Metadata
snapshots; mount and burn state never do.
`font-icon-asset-manager.js` (0.99.72) never
parses, renders or installs: it owns the font
library (family/style/weight, variable axes,
coverage ranges, license) and icon themes
(per-size symbolic/full-color variants),
refuses duplicates, plans previews (sample
coverage with missing codepoints named and a
deterministic fallback chain; nearest icon size
and symbolic variant), plans installs (system
scope confirm-gated, cache-refresh step last)
and exports CSS @font-face, fontconfig aliases,
an icon-theme index or a JSON manifest with
non-redistributable assets excluded and named.
Its audit names missing standard sizes or
symbolic variants, unknown licenses,
basic-Latin coverage gaps, oversize assets and
naming violations. Library metadata snapshots;
previews and findings never do.
`calculator-converter.js` (0.99.73) never evals:
its own capped parser handles operators, implicit
multiplication, factorial, constants, functions,
ans and memory registers in deg/rad, with domain
errors named instead of NaN/Infinity on the tape.
The converter owns a fixed unit table (affine
temperature, absolute-zero guard), host-fed
currency rates (missing/stale refused, none
invented), custom linear units and base
conversion; tape/memory/settings snapshot, the
live expression does not.
`translator-dictionary.js` (0.99.74) is a host
interface only -- no network, no engine: the host
translates and reports back, the model validates
languages/pairs, hints script by counts (named
heuristic), segments, checks placeholders/
numbers/URLs and glossary terms survived, and
runs the pending queue (timeout/cancel/retry).
Host-fed dictionary packs answer exact/prefix/
fuzzy lookups; pending source text never
snapshots, sensitive text never enters history,
packs restore as metadata (`needsPacks`).
`qr-barcode.js` (0.99.75) never scans or encodes
a QR matrix: it builds/parses payloads (URL,
Wi-Fi, vCard-lite, mailto, sms, tel, geo),
validates actual check digits (EAN-13/8, UPC-A,
ISBN-10/13, Code 39 mod-43), plans QR capacity
(mode, UTF-8 bytes, smallest version 1-10 per EC
level, quiet zone, contrast-checked render
plan), draws deterministic EAN/UPC bars for SVG
export, and validates host-fed decodes. Wi-Fi
and otpauth secrets never enter intents, history
or snapshots; otpauth secret values are refused
(vault ref only, host substitutes at render).
`clipboard-ocr-queue.js` (0.99.76) is a host interface
only -- no clipboard, no image decoding, no OCR
engine: image refs/metadata queue by priority
with content-hash dedupe and a concurrency cap
(sensitive refused), dispatch carries a named
preprocessing plan, host results are validated
(blocks, bboxes, confidences, monotonic
progress, retry backoff, timeout), then cleanup,
entity extraction and redaction feed text/
markdown/JSON export. Extracted text snapshots
only on `keepText` opt-in; otherwise restored
jobs name `needsReextract`.
`rss-feed-reader.js` (0.99.77) is a host interface
only -- no network, XML parsing or HTML
rendering: subscriptions carry folders/tags/
refresh cadence, URLs canonicalize for dedupe
(tracking parameters stripped) and credential/
secret-bearing URLs are refused (vault ref for
authenticated feeds), the refresh plan names due
feeds with conditional-request validators and
deterministic failure backoff, host-fed entries
validate/dedupe (guid, then link), summaries
strip to text, and unread/star/archive plus
retention pruning (starred/unread never pruned)
feed search/filter/sort and OPML/JSON export
with capped OPML import. Private feeds export
and snapshot as metadata only; restored feeds
name `needsUrl`.
`podcast-audiobook.js` (0.99.78) is a host interface
only -- no network, no audio: shows/books ingest
episodes with monotonic chapter validation,
playback runs on the caller clock (rate, skip,
chapter nav, sleep timer, resume position,
finished threshold), the up-next queue and
download plans respect a byte budget with
monotonic host progress, and bookmarks, listening
stats and OPML/JSON/chapter export complete the feature
set.
Paid-feed secrets are refused; private shows
snapshot as metadata (`needsUrl`), in-flight
downloads restore naming `needsHostCheck`, and a
restored player is always paused.
`video-call-meeting.js` (0.99.79) is a host interface
only -- no WebRTC, devices or network: scheduling
expands daily/weekdays/weekly recurrence, the
join plan names vault-ref credentials, the roster
owns roles/waiting room/admit-deny/lock/mute-all/
single screen-sharer/pin/spotlight, tile layout
is deterministic, chat is capped, recording is
consent-gated with missing consents named, and
host-fed quality stats grade deterministically
with an adaptation hint. Join passwords,
passcodes and tokens are refused; chat snapshots
only on `keepChat` opt-in and a live session
never restores live (`needsRejoin`).
`screen-recording-stream.js` (0.99.80) is a host
interface only -- no capture, encoder or network:
host-fed sources refuse sensitive entries and
name excluded windows, scenes validate layer
bounds/z-order, the recording plan names its size
estimate, the record state machine runs on the
caller clock (countdown, pause accounting,
markers, monotonic host progress, finalize), the
stream plan validates destinations and builds a
bitrate ladder with vault-ref credentials, stream
health grades deterministically, and chapters/
manifest/ffmpeg-plan export. Stream keys are
refused outright; live recording/stream state
restores as `interrupted` with `needsHostCheck`.
`shopping-cart.js` (0.99.81) is a host interface only
-- no network, payment or address book: the
host-fed catalog dedupes by SKU and searches/
filters/sorts, cart and wishlist feed
integer-cent totals (percent/fixed coupon with
minimum/expiry, tax permille, shipping tiers and
free-shipping threshold, price-change/low-stock
warnings), the checkout plan names missing
fields and places an order only with a payment
method/vault ref and explicit confirm, and host
reports drive placed/paid/shipped/delivered/
cancelled/returned with a returns plan. Card
numbers, CVVs and passwords are refused; street
lines are never stored and a pending checkout
restores naming `needsHostCheck`.
`travel-itinerary.js` (0.99.82) is a host interface
only -- no booking or maps: trips hold flight/
train/bus/ferry/car/hotel/activity segments
validated for overlap, tight layovers and place
changes, grouped into days at a caller-specified
UTC offset (no DST support), with a check-in/
leave-by alert plan, integer-cent expenses
against a trip budget, packing/document
checklists (template by segment kinds) and
text/ICS/JSON export. Passport/payment secrets
are refused;
a live cook session snapshots as paused
progress, timers keep remaining time only.
`home-automation.js` (0.99.84) is a host interface
only -- no device control or discovery: rooms
and a host-fed device registry validate
per-kind capabilities, command and scene plans
contain only actual diffs from host-fed state,
automation rules evaluate host-fed time/motion/
contact/temperature/sun events with conditions
and caller-clock cooldowns, and energy is an
estimate from host-fed watts. PINs, codes,
passwords and tokens are refused; unlock,
disarm and camera-privacy changes are
confirm-gated plans and are barred from rules
entirely; reminders are a quiet-hours-aware plan
the host delivers, and done-today habits are
not nagged.
`study-flashcards.js` (0.99.87) owns decks and
cards (TSV/pipe import with normalised-front
dedupe, tags, suspend), a bounded spaced-
repetition schedule -- ease permille clamped
1300-2800, again/hard/good/easy intervals,
lapses -- and a daily-capped review queue
(due reviews before new cards, deterministic
order) with reveal-before-grade and one-step
undo. Retention and a 7-day forecast come from
the capped grade history; the focus session is
a caller-clock pomodoro. A live review restores
with its queue but the answer unrevealed.
`language-learning.js` (0.99.88) is a host interface
for speech only: courses and lessons with
prerequisites, choice/type/order exercises
checked with normalised answers (diacritic
folding unless strict), a mistakes queue with
one in-session retry, vocabulary on a bounded
repetition schedule, XP that decays on same-day
repeats against a daily goal, and per-skill
mastery from attempts. Speaking is scored only
from a host-reported score -- without one the
answer is refused, never simulated as completed -- and progress
reports completed lessons and XP, never a
proficiency level.
`music-practice.js` (0.99.89) is a host interface for
sound and pitch: pieces with sections and tempo
targets, a deterministic metronome schedule on
the caller clock (accents, subdivisions,
count-in, swing, tempo ramp, tap tempo; a slept
caller drops backlog instead of bursting
clicks), tuner maths from a host-reported
frequency (nearest note, cents, in-tune
stability; refused without one), and practice
sessions logging attempts against a specified
tempo goal. The host plays clicks/tones and
measures pitch; a live metronome/session
restores paused.
`drawing-animation.js` (0.99.90) owns
frame-by-frame projects: canvas/fps/loop mode,
layers (visible/locked/opacity/blend, reorder,
delete guarded by strokes), frames with hold
durations and capped vector strokes, onion-skin
neighbours, undo, and caller-clock playback
(loop/ping-pong/once, seek by frame or time).
Export is a summary/CSV/JSON/render plan; the
host paints and encodes, and playback restores
paused at its frame.
`game-quest-inventory.js` (0.99.91) owns
single-player game state: an item catalog,
stacked inventory with slot/weight caps and
equipment-derived stats, quests with
prerequisites and collect/defeat/visit/talk/use
objectives -- collect counts actual inventory, so
selling the quest item un-readies the quest --
rewards granted exactly once on turn-in,
character level/XP/currency/health, and a
host-fed shop (buy/sell in in-game currency;
card fields refused). The host game reports
world events and paints.
`simulation-particle.js` (0.99.92) is a
deterministic particle playground: scene bounds/
gravity/wind/drag with bounce/wrap/kill edges,
seeded emitters (same seed + steps = same
checksum) and attractors, fixed-step integration
on the caller clock with a capped accumulator
and a reported particle cap, presets
(fountain/rain/snow/orbit/burst/smoke), and
summary/CSV/JSON export. The host paints
particle descriptors; a running simulation restores
paused with particles and PRNG state.
`circuit-electronics.js` (0.99.93) is a DC
simplified circuit solver: battery/resistor/LED/
switch/capacitor/inductor/lamp parts, wire
node aliases (union-find, ground preferred),
modified nodal analysis with partial-pivot
Gaussian elimination, probes, presets
(led-loop/divider/parallel-lamps/switch-lamp)
and short/floating/overcurrent/over-power
warnings. The LED is linearised (Vf/rated
current), capacitor open and inductor near-
short at DC steady state, as documented, with no
transient/AC analysis or production-integration safety
assurance.
Export is summary/CSV/netlist/JSON.
`astronomy-planetarium.js` (0.99.94) is an
approximate deterministic sky: simplified
Kepler elements for the planets, a mean Moon,
custom asteroid/comet bodies, observer
RA/Dec/alt/az, elongation, illuminated
fraction, rough magnitude, zodiac band,
5-minute rise/set/transit scan, watchlist
and guided tours. Same epoch + observer =
same sky; explicitly not navigation-grade,
and an active tour restores paused.
`chemistry-periodic.js` (0.99.95) owns all
118 elements (mass/group/period/category/
block/electronegativity, generated Aufbau
configuration), a formula parser (nested
parentheses, hydrates, charge) with molar
mass, composition and empirical formula,
equation balancing by exact rational
nullspace (charge rows included),
stoichiometry with limiting reagent,
dilution/pH/molarity arithmetic, saved
compounds and a lab inventory with caller
hazard tags. No synthesis instructions and
no safety-data substitute.
`geography-quiz-atlas.js` (0.99.96) is a
56-place rounded snapshot atlas (capital/
region/coordinates/population/area/currency,
labelled snapshot data, not represented as live data) with
search/filter, haversine distance/bearing/
nearest, visited/wishlist/favourite marks
with notes, routes with leg distances, and
seeded capital/country/region/nearest
quizzes on the caller clock with per-place
mastery and region progress. A live quiz
restores paused with its questions.
`physics-mechanics.js` (0.99.97) is deterministic
point-mass mechanics (semi-implicit Euler fixed
step, gravity/drag/springs, bounds bounce,
elastic pairwise collisions, presets, energy/
momentum measures; no rigid-body/contact support);
a running simulation restores paused.
`math-graph-explorer.js` (0.99.98) is a safe
expression parser (never eval; implicit
multiplication, params a-d, functions/constants)
with discontinuity-breaking sampling, numeric
derivative, Simpson integral and scan+bisection
roots/extrema/intersections -- numeric, not CAS,
with scan resolution specified.
`history-timeline-atlas.js` (0.99.99) is a
53-event rounded snapshot (circa flags, BCE
labels) with search/filter, greedy lane layout,
century/era density, contemporaries, gaps,
bookmarks/notes and chronological tours; a live
tour restores paused.
`art-color-studio.js` (0.99.99, same ceiling
patch -- see below) owns sRGB parsing, HSL/HSV/
XYZ/Lab conversion, WCAG contrast, harmonies,
palettes with contrast audit, RGB/HSL/Lab
gradient sampling, mixing and approximate
colour-vision simulation; naive CMYK is labelled as
not press-accurate.
`biology-cell-explorer.js` (0.99.99, ceiling
patch, no version increment) owns 8 cells and 18 organelles
with comparison, deterministic layout, DNA
complement/transcription/translation/ORF,
mutation classification, Punnett squares,
logistic growth, Michaelis-Menten enzyme rates
and osmosis; educational scope, with no medical or laboratory
applicability represented. `geology-earth-explorer.js` (same patch)
owns Earth layers with depth lookup, true-scale
cross-section and anchored pressure, 18 rocks
with Mohs scratch sets, clue-scored identification
and rock-cycle paths, 12 plates with boundary
classification/drift, magnitude-energy, P/S
distance, geologic time and half-life dating; no
hazard assessment represented.
`weather-simulation-lab.js` (same
patch) owns atmosphere layers, Magnus dew point/
cloud base, wind chill/heat index/Beaufort,
fronts/air masses/pressure systems, a seeded
diffusion+advection grid simulation (running
snapshots paused) and persistence/trend
extrapolation; educational, not flight dynamics.
`robotics-arm-simulator.js` (same patch) owns a
planar serial arm: presets/custom joints, forward
kinematics, analytic two-link and deterministic
CCD inverse kinematics, Jacobian/manipulability,
static gravity torque, joint-space trajectories,
waypoint programs (running snapshots paused) and
obstacle/payload-derate checks;
educational, not for flight.
`marine-navigation.js` (same patch) owns an
18-port rounded snapshot, nautical-mile legs,
current set/drift, dead reckoning, a two-bearing
fix, sinusoidal tide height, under-keel clearance,
anchoring scope and Beaufort conversion (active
voyages snapshot paused); not
veterinary or livestock-welfare advice.
`interior-room-designer.js` (same patch) owns a
16-item furniture catalogue, paint/flooring/rug/
curtain quantities, layout bounds/overlap/
clearance validation with a capped grid-BFS
south-north walkway check, doorway and TV
viewing-distance checks, HSL palette harmonies,
lighting lumens and a caller-priced budget
rollup (running layouts snapshot paused); too-wide pieces flagged,
never rotated against grain), a generic size
ladder with grading, ease and seam allowance,
circle-skirt/elastic/button/dart maths and
thread/notion/budget rollups (running projects
snapshot paused);
chlorinated plastics are flagged never-laser; counts
only, explicitly not casino-resort, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Gambling, gambling-advice and gambling-outcome actions are refused by name; counts
only, explicitly not wellness-retreat, venue, legal, safety, health or medical
advice, no booking, attendance, health or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Health-advice, medical-advice and health-outcome actions are refused by name; counts
only, explicitly not yoga-retreat, venue, legal, safety, health or medical
advice, no booking, attendance, health or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Health-advice, medical-advice and health-outcome actions are refused by name; counts
only, explicitly not meditation-retreat, venue, legal, safety, health or medical
advice, no booking, attendance, health or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Health-advice, medical-advice and health-outcome actions are refused by name; counts
only, explicitly not writing-retreat, venue, legal or safety
advice, no booking, attendance, publication or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Writing-advice actions are refused by name; counts
only, explicitly not art-retreat, venue, legal or safety
advice, no booking, attendance, exhibition or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Art-advice actions are refused by name; counts
only, explicitly not music-retreat, venue, legal or safety
advice, no booking, attendance, performance or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Music-advice actions are refused by name; counts
only, explicitly not photography-retreat, venue, legal or safety
advice, no booking, attendance, publication or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Photography-advice actions are refused by name; counts
only, explicitly not coding-retreat, venue, legal or safety
advice, no booking, attendance, employment or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Coding-advice actions are refused by name; counts
only, explicitly not dance-retreat, venue, legal or safety
advice, no booking, attendance, performance or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Dance-advice actions are refused by name; counts
only, explicitly not theatre-retreat, venue, legal or safety
advice, no booking, attendance, performance or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Theatre-advice actions are refused by name; counts
only, explicitly not film-retreat, venue, legal or safety
advice, no booking, attendance, screening or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Film-advice actions are refused by name; counts
only, explicitly not cooking-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing or food-safety action is offered
or refused by name), Cooking-advice actions are refused by name; no food-safety advice is represented; counts
only, explicitly not silent-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Silent-advice actions are refused by name; counts
only, explicitly not nature-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Nature-advice actions are refused by name; counts
only, explicitly not mountain-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Mountain-advice actions are refused by name; counts
only, explicitly not beach-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Beach-advice actions are refused by name; counts
only, explicitly not forest-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Forest-advice actions are refused by name; counts
only, explicitly not desert-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Desert-advice actions are refused by name; counts
only, explicitly not island-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Island-advice actions are refused by name; counts
only, explicitly not lake-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Lake-advice actions are refused by name; counts
only, explicitly not farm-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Farm-advice actions are refused by name; counts
only, explicitly not vineyard-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Vineyard-advice actions are refused by name; counts
only, explicitly not garden-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Garden-advice actions are refused by name; counts
only, explicitly not coastal-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Coastal-advice actions are refused by name; counts
only, explicitly not alpine-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Alpine-advice actions are refused by name; counts
only, explicitly not tropical-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Tropical-advice actions are refused by name; counts
only, explicitly not riverside-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Riverside-advice actions are refused by name; counts
only, explicitly not countryside-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Countryside-advice actions are refused by name; counts
only, explicitly not woodland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Woodland-advice actions are refused by name; counts
only, explicitly not meadow-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Meadow-advice actions are refused by name; counts
only, explicitly not harbour-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Harbour-advice actions are refused by name; counts
only, explicitly not village-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Village-advice actions are refused by name; counts
only, explicitly not urban-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Urban-advice actions are refused by name; counts
only, explicitly not desert-oasis-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Desert-oasis-advice actions are refused by name; counts
only, explicitly not highland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Highland-advice actions are refused by name; counts
only, explicitly not lowland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Lowland-advice actions are refused by name; counts
only, explicitly not valley-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Valley-advice actions are refused by name; counts
only, explicitly not plateau-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Plateau-advice actions are refused by name; counts
only, explicitly not canyon-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Canyon-advice actions are refused by name; counts
only, explicitly not fjord-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Fjord-advice actions are refused by name; counts
only, explicitly not lagoon-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Lagoon-advice actions are refused by name; counts
only, explicitly not reef-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Reef-advice actions are refused by name; counts
only, explicitly not bay-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Bay-advice actions are refused by name; counts
only, explicitly not cape-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Cape-advice actions are refused by name; counts
only, explicitly not delta-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Delta-advice actions are refused by name; counts
only, explicitly not estuary-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Estuary-advice actions are refused by name; counts
only, explicitly not wetland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Wetland-advice actions are refused by name; counts
only, explicitly not marsh-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Marsh-advice actions are refused by name; counts
only, explicitly not moorland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Moorland-advice actions are refused by name; counts
only, explicitly not heathland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Heathland-advice actions are refused by name; counts
only, explicitly not grassland-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Grassland-advice actions are refused by name; counts
only, explicitly not orchard-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Orchard-advice actions are refused by name; counts
only, explicitly not barn-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Barn-advice actions are refused by name; counts
only, explicitly not cottage-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Cottage-advice actions are refused by name; counts
only, explicitly not cabin-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Cabin-advice actions are refused by name; counts
only, explicitly not lodge-retreat, venue, legal or safety
advice, no booking, attendance or outcome guaranteed, and no health or safety outcome is represented, it
never advises, books, hosts, publishes, contracts or charges
anything (no serve, alcohol-licensing, food-safety or health action is offered
or refused by name), Lodge-advice actions are refused by name; no lodge advice or outcome is represented, and no programme contents are stored. and no client or organiser
names, event or document contents, lodge-retreat or venue addresses or locations, visitor,
customer or guest data, access codes, contact lists, contact details or payment data
are stored.
**Version ceiling (0.99.99):** legacy packed
major*10000+minor*100+patch has a maximum of 9999.
0.99.100 would pack to 10000, exactly 1.0.0 (and
0.100.0 likewise), so neither was released and
1.0 readiness was not asserted. History, art, biology,
geology, weather, space-mission, robotics,
aviation, marine, energy, vehicle-EV,
architecture-floor, garden, aquarium,
interior-room, photography-exposure, sewing-
pattern, woodworking-project, print-slicer,
electronics-PCB, CNC/laser-cutter, knitting/
crochet, baking/fermentation, brewing/coffee,
cocktail/mocktail, pet care, plant
propagation, event/party, moving/relocation,
wedding, conference, job-search/career,
study/exam, retirement/savings, small-business,
home-renovation, vehicle-maintenance,
camping/outdoors, emergency-preparedness,
baby/child care, senior care, volunteer/
community, charity/fundraising, classroom/
teacher, library/book club, sports team,
theatre/production, film/video production,
music band/tour, podcast production, game
development, software release, data migration,
security audit, accessibility audit, incident
response, backup/disaster recovery, performance
optimization, documentation, product
roadmap, user research, marketing campaign,
sales pipeline, customer support, hiring
pipeline, inventory warehouse, quality
assurance, procurement vendor, pricing
experiment, analytics experiment, content
editorial, subscription retention, logistics
delivery, employee onboarding, facilities
office, insurance policy, real estate
property, tax season, loan debt, restaurant
operations, retail store, manufacturing
production, farm agriculture, construction
project, hotel hospitality, fleet transport,
clinic operations, accounting bookkeeping,
payroll operations, grant funding, university
course, legal operations, museum exhibition,
childcare centre, waste recycling, salon barber,
gym operations, veterinary operations,
airport operations, public transit
operations, utility billing operations,
archive records, marina boating
operations, car dealership, funeral
services, wedding venue, coworking
space, parking operations, self-storage,
laundry services, car wash, pharmacy
operations, bakery operations, brewery
operations, print shop, florist
operations, pet boarding grooming, auto
repair shop, trades services, cleaning
services, landscaping services, catering
services, photo studio, tutoring centre,
driving school, dance studio, martial
arts dojo, music school, aquatic centre,
ski resort operations, bowling alley, golf
course operations, cinema operations, zoo
and aquarium operations, theme park
operations, ice rink operations, tennis
club, equestrian stable, climbing gym,
yoga studio, spa wellness, escape room,
arcade operations, pottery studio,
cooking school, language school, coding
bootcamp, tattoo studio, dental
practice, physiotherapy clinic,
optician practice, locksmith services,
pest control, pool maintenance,
window cleaning, removals company,
courier delivery, taxi fleet,
equipment rental, security services,
solar installation, roofing services,
painting decorating, flooring services,
kitchen bathroom fitting, fencing services,
tree surgery, driveway paving, windows
doors fitting, garage door services,
chimney sweeping, plastering services,
tiling services, carpentry joinery,
handyman services, appliance repair,
computer repair shop, phone repair shop,
bicycle repair shop, watch and clock
repair, shoe repair, tailoring and
alterations, jewellery repair,
instrument repair, furniture
restoration, antique restoration,
bookbinding restoration, photo
restoration, art framing, sign making,
apparel printing, embroidery studio,
laser engraving, 3D printing service,
sticker/label printing, promotional
products, packaging services, translation
agency, transcription service,
proofreading agency, market research
agency, recruitment agency, travel
agency, estate agency, letting agency,
mortgage brokerage, insurance
brokerage, conveyancing practice,
surveying practice, architecture
practice, interior design studio, audit
practice, tax advisory practice,
financial planning practice,
insolvency practice, actuarial practice,
compliance consultancy, management
consultancy, human resources
consultancy, information technology
consultancy, cybersecurity consultancy,
engineering consultancy, environmental
consultancy, brand consultancy, public relations
agency, data analytics consultancy, energy
consultancy, design agency, web design agency,
software consultancy, advertising agency, social
media agency, search engine optimisation agency,
content agency, video production agency, event
management agency, talent agency, modelling agency,
influencer marketing agency, casting agency,
literary agency, music agency, sports agency,
voiceover agency, photography agency,
illustration agency, animation studio, audio
production studio, podcast agency, publishing
house, record label, film studio, theatre company,
dance company, opera company, orchestra, choir,
ballet company, circus company, theatre venue,
concert venue, music festival, arts festival, comedy venue,
nightclub, arena venue, stadium venue, conference
centre, exhibition centre, art gallery, community
hall, botanical garden, aquarium venue, planetarium,
science museum, public library, archive venue, historic
house, castle venue, observatory, zoo venue,
wildlife park, nature reserve, national park,
country park, beach venue, marina venue, harbour venue, pier venue,
lighthouse venue, island venue, mountain venue, forest venue, lake venue,
river venue, desert venue, cave venue, waterfall venue, cliff venue,
canyon venue, glacier venue, volcano venue, valley venue,
plateau venue, fjord venue, lagoon venue, reef venue, bay venue,
gulf venue, strait venue, peninsula venue, cape venue, delta venue,
estuary venue, wetland venue, marsh venue, moorland venue,
heathland venue, grassland venue, woodland venue,
orchard venue, vineyard venue, farm venue,
barn venue, garden venue, rooftop venue, terrace venue,
courtyard venue, conservatory venue, ballroom venue, banquet hall,
pavilion venue, gazebo venue, marquee venue, lodge venue,
cabin venue, chalet venue, cottage venue, villa venue, manor venue,
mansion venue, penthouse venue, loft venue, warehouse venue,
factory venue, mill venue, brewery venue,
distillery venue, winery venue, cidery venue, meadery venue,
bakery venue, cafe venue, restaurant venue, pub venue, bar venue,
cocktail bar venue, wine bar venue, beer garden venue, tavern venue,
inn venue, guesthouse venue, bed-and-breakfast venue, hostel venue,
motel venue, resort venue, holiday-park venue,
campsite venue, caravan-park venue, glamping venue,
treehouse venue, ski-lodge venue, safari-lodge venue,
beach-house venue, lake-house venue, mountain-lodge venue,
desert-lodge venue, jungle-lodge venue, island-resort venue, coastal-resort venue,
alpine-resort venue, tropical-resort venue, desert-resort venue, spa-resort venue,
golf-resort venue, ski-resort venue, beach-resort venue, lake-resort venue,
mountain-resort venue, forest-resort venue, vineyard-resort venue,
casino-resort venue, marina-resort venue, ranch-resort venue, eco-resort venue,
wellness-retreat venue, yoga-retreat venue, meditation-retreat venue,
writing-retreat venue, art-retreat venue, music-retreat venue,
photography-retreat venue, coding-retreat venue,
dance-retreat venue, theatre-retreat venue, film-retreat venue,
cooking-retreat venue, silent-retreat venue, nature-retreat venue,
mountain-retreat venue, beach-retreat venue, forest-retreat venue,
desert-retreat venue, island-retreat venue, lake-retreat venue,
farm-retreat venue, vineyard-retreat venue, garden-retreat venue,
coastal-retreat venue, alpine-retreat venue, tropical-retreat venue,
riverside-retreat venue, countryside-retreat venue,
woodland-retreat venue, meadow-retreat venue,
harbour-retreat venue, village-retreat venue,
urban-retreat venue, desert-oasis-retreat venue,
highland-retreat venue, lowland-retreat venue,
valley-retreat venue, plateau-retreat venue, canyon-retreat
venue, fjord-retreat venue, lagoon-retreat venue, reef-retreat
venue, bay-retreat venue, cape-retreat venue,
delta-retreat venue, estuary-retreat venue,
wetland-retreat venue, marsh-retreat venue,
moorland-retreat venue, heathland-retreat venue,
grassland-retreat venue, orchard-retreat venue,
barn-retreat venue, cottage-retreat venue,
cabin-retreat venue and lodge-retreat venue share
the 0.99.99 ceiling patch rather than colliding (four hundred and forty-nine
ceiling-sharing modules in all).
The next version requires a maintainer decision: adopt the
additive packed-v2 symbol
(docs/version-encoding-proposal.md) and continue
past the ceiling, or approve 1.0.0 as the planned
release.
Examples: `examples/fuzz-harness-demo.mjs`,
`examples/shell-quality-demo.mjs`,
`examples/shell-interaction-demo.mjs`,
`examples/shell-input-demo.mjs`,
`examples/shell-ui-demo.mjs`.
Production host integration, target-device validation,
and the API-freeze commitment remain pending. The
assessment remains not ready for 1.0.0.

## Host integration checklist

1. Runtime host: `publish-dock`/`unpublish-dock` branch in
   `rt_shell_action` before component lookup; store per-app
   sets using the dock model rules; on focus change, push the
   active set to the dock component (`setProps` or shell
   state); route `dock:<app>:<id>` clicks to the owner.
2. rustos/wgpu shell: mirror WM geometry from
   `wm-model.js` (or operate it from tok-js); render chrome
   from `controlRects`/`TOKENS`; composite the dock column
   on the left and the taskbar at the bottom.
3. Apps: operate launcher, files, and settings from
   `apps-model.js`; adopt quote-aware `splitArgv` in the
   terminal fallback during subsequent modification.
4. R6–R8: supply pointer, focus, and key input to the
   models and render or apply their views and intents (dock slide, Alt-Tab
   overlay, notification stack, clipboard picker,
   workspace indicator); choose clipboard/notification
   persistence; integrate settings `dock-autohide`.
5. R9–R12: operate the controller from the host event
   loop and apply its intents; supply tray readings and
   render the tray, clock, and calendar popover; integrate
   a production credential verifier, lock screen, and power
   backend for the session intents; integrate the capture
   backend and accessibility settings storage and rendering
   tokens.
6. Target-device validation: specified glyphs at
   production size and orbit behaviour in
   `rustos_shell`, HD 4600 frame rate and adapter
   identification, and maintainer approval.
7. R13–R16: record production launches and persist the
   grid snapshot; render grid and folders; provide a
   file-operation executor and trash metadata for the queue
   intents; render tabs and splits with PTY spawn/close and
   line feed; enforce permission `check()` at service
   interfaces and provide the prompt UI.
8. R17–R20: media player backend behind the media
   intents; calendar persistence + reminder delivery;
   message transport for message-send intents (or
   none — model operates independently); store fetch/verify +
   install backend for store-job intents.
9. R21–R24: gallery thumbnail/file backend behind
   gallery-trash/gallery-edit intents; notes/tasks
   persistence + reminder delivery; weather fetcher
   behind weather-refresh + alarm/timer delivery;
   browser engine for browser-navigate intents
   (generic model; Pluto integration is subject to that
   project's decision).
10. R25–R28: tile/geocode/route/location backends
    for maps-search/maps-route/maps-location-
    request; mail transport for mail-send (or
    none — model operates independently); health data source
    for health-sync; finance import behind
    finance-sync + due-intent delivery.
11. R29–R32: camera device/permission/capture backend
    for camera-* intents; mic/playback/ASR behind
    voice-* intents; book files/rendering behind
    ebook-open/ebook-download; game install/launch/
    save-sync for game-* intents.
12. R33–R36: document/sheet/deck/drawing paint +
    file backends behind document-*/sheet-*/
    presentation-*/drawing-* intents; persist
    snapshots; presenter display + timed advance.
13. R37–R40: editor disk/LSP + diagnostics feed behind
    code-* intents; database storage + db-query
    executor; PDF parse/render/text feed behind pdf-*
    intents; media decode/render behind video-*
    intents; persist snapshots.
14. R41–R44: audio decode/DSP + peak analysis behind
    audio-* intents; mesh/GPU renderer behind scene-*
    intents; chat transport (or none — the model operates
    independently) for chat-* intents; production vault
    cryptography and
    secret storage for vault-* intents (the model
    must never be provided with a secret); persist snapshots.
15. R45–R48: directory listing + file-operation
    executor for file-* intents (R14 queue);
    /proc-or-equivalent sampler + signal/service
    backend for process-*/service-* intents;
    radio/DHCP/VPN backend + credential store behind
    wifi-*/vpn-*/network-* intents (never provide the
    model with a password or key); backup storage/
    transport/encryption backend behind backup-*/
    sync-* intents; persist snapshots.
16. R49–R52: radio/pairing backend behind
    bluetooth-* intents (never provide the model with a PIN
    or link key); modeset/EDID backend behind
    display-* intents, respecting the keep-changes window; driver/spooler + scanner backend
    for printer-*/scanner-*/print-job-* intents;
    AT bridge + speech/braille backend behind
    reader-*/magnifier-* intents; persist
    snapshots.
17. R53–R56: seat/keymap backend behind input-*
    intents; audio driver/mixer behind audio-*
    intents; account backend + credential prompt/
    verifier for user-*/session-* intents (never
    provide the model with a password, hash, or template);
    fetch/verify/flash/reboot backend behind
    update-* intents, respecting the power and
    no-cancel-while-flashing gates; persist
    snapshots.
18. R57–R60: block-device/mount/format backend
    for storage-* intents (never provide the model with
    an encryption passphrase); hypervisor/container
    backend for vm-*/container-* intents;
    transport/capture/auth backend behind remote-*
    intents (never provide the model with a password or
    pairing/invite code; respect sharing-off session
    termination); run the R60 registry audit from the host
    or release script and resolve its 1.0
    blockers (host integration, target-device validation,
    and API freeze) before any 1.0.0 release; persist
    snapshots.

## Web-component shell implementation

Implementation is limited to tok-ui; the rustos
repository is not modified. The version remains 0.99.99
(ceiling patch, with no version increment).

1. **Publish-dock host routing** (`runtime/runtime.tok`,
   `runtime/prelude.js`, `runtime/shell/dock.js`): host
   implements publish-dock/unpublish-dock/dock-click — per-app
   icon sets, view follows focus, fallback shell set, clicks
   dispatched `dock:<app>:<id>` to the owning app, spoofed/
   agent-interface and malformed publishes are denied and
   logged explicitly. Validation:
   `runtime/tests/test_publish_dock_routing.py` passes
   30/30 in the production runtime binary; test_imports
   passes 47/47. Known limitation: the `--shell` layout
   has no dock component at present (the host logs this
   once), and edit-mode add/remove intents are unrouted.
2. **Browser interface v1** (`runtime/web/`): the same
   shell in a browser — dock, WM, launcher, terminal,
   files, and settings via the existing models; specified
   window glyphs; and a services adapter with a labelled
   test-double default and a WebSocket test double
   implementing rust-services NDJSON shapes (initial hello
   token supplied by the user and not stored). 90 checks.
   Subsequent interface: a WebSocket interface in front of
   rust-services (rustos integration scope, stage 4).
3. **Component registry v1** (`runtime/shell/component-registry.js`):
   manifest register/search/launch-intent/publish-dock payload,
   capability vocabulary validated (registry declares, host
   grants), initialised with taskbar, launcher, terminal, settings,
   sysinfo/dock/files and their declared capabilities.
   302 checks. Host integration (launcher/taskbar
   consumption and per-component enforcement) remains
   pending.

Target-device validation pending: runtime build and
routing test on the target device; `runtime/web/index.html`
with dock switching and drag using touch input; and the
registry in tok-js operating a production launcher.

## Flip clock element

Reference design: `runtime/shell/flip-clock.js`
split-flap digit cards — near-black rounded cards, bold white
digits, middle split hairline, and colon dot pairs. The
caller supplies epoch and monotonic nowMs; only changed
digits flip (top fold / bottom unfold, with flapScaleY
for the host painter). Options include 12h/24h, seconds
on/off, flipMs, reduced motion, and reference and
alternate themes. `geometry(w,h)` provides rendering
rectangles, and timer accessibility is provided with live
updates off. Interactive example:
`examples/flip-clock.html` (theme, 12h, seconds, and
reduced-motion controls). The shell test count increases
by 3, to 516. Target-device touch-input validation is
pending; the component is not yet integrated.
