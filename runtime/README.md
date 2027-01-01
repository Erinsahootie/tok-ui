# tok-ui component runtime and shell

This component implements stages 3 and 4 of the rustos
web-component shell. Components combine tok-ui structure with
tok-js logic, communicate with the rust-services hardware
layer, react to events, and render through the tok-ui draw
list. The runtime supports a single component or a complete
shell comprising taskbar, launcher, terminal, files, and
sysinfo components.

```
  components .js (tok-js)         components .tui (structure)
        |  services.call / ui.* / shell.*   |
        +---------- prelude.js -------------+
                       |
              runtime.tok (Tok host)
              holds the token, frames NDJSON,
              routes replies + events, owns
              open/focus/z-order, ticks timers,
              compiles + composites frames
                 |                    |
        Unix socket            tokui library object
                 |              (tokui_lib.tok --lib,
        rust-services daemon    own arena) compile +
        capability gate         composite in-process
        capability gate -> files/processes/system/seat
```

## Pieces

- `runtime.tok` — the host program, in Tok, embedding tok-js
  (`use "../../tok-js/js.tok"`). Owns the socket, the capability
  token, the settle loop, shell state, scripted-event dispatch,
  timer ticking, and rendering.
- `host_shim.c` — thin C shim. tok-js reaches its host only
  through externs (JIT trampoline, console, `pluto_host_call`),
  and a Tok host cannot define those itself (duplicate
  function), so the shim provides them and queues JS→host
  requests (ops 2000 = services.call, 2001 = ui.render per
  component, 2002 = shell action, 2003 = elapsed ms) for the
  Tok host to drain. It owns no policy.
- `prelude.js` — eval'd before any component. Captures the
  `__tokHost` bridge in a closure and deletes the global.
  Per-component contexts: the host wraps each component's
  source as `(function (services, ui, shell) { SRC })(...)`
  with that component's own handlers/texts/template, so
  components cannot see or clobber each other. Timers
  (setTimeout/setInterval) live here, driven by host ticks.
- `demo/files.tui` + `demo/files.js` — the reference demo
  component: system.info header, files.list, Run button
  streaming `/bin/echo` output. Also the shell's Files app.
- `demo/counter.{tui,js}` + `demo/badge.tui` +
  `demo/embed-demo.{tui,js}` — component imports demo: one
  counter component instantiated twice with independent
  state, plus a logic-free badge (see Component imports).
- `shell/` — shell v1 components (below) + `run_demo.py`.
- `tests/run_tests.py` — end-to-end: builds runtime + tokui +
  daemon; single-component full/limited token, denial, invalid-JS
  resilience; full shell session, limited-token shell denial,
  multi-component isolation + timers, component imports
  (embed instances/props/routing/cycle/missing; fast
  test-double daemon companion in `tests/test_imports.py`),
  token via env/fd,
  composite draw-list checks, pointer window management
  (drag/resize/minimize/maximize/snap/close), bench,
  in-process vs --shellout byte parity, purple focus ring,
  PTY terminal (Ctrl-C/ANSI/resize/exit-restart), multi-root,
  live mode against a simulated host (inspect, dispatch,
  pointer, tick, long session, disconnect) and against the
  production rust-shell-host (test-double scanout, seat
  input).

## Shell v1

`--shell DIR` runs five components at 960×640 (layout scales
with `--w/--h`): launcher left (260 wide), files right,
terminal/sysinfo overlapping windows (initially closed),
taskbar bottom (56 tall, pinned topmost). The host owns
open/focus/z-order; clicking a taskbar app opens or focuses
it, focus raises it. Each visible component compiles to its
own draw list at its region size; `tokui --composite` merges
them in z-order with offset + per-region clip into one frame
(`PREFIX.frameN.{tdl,draw.json,scene.json,ppm}`; the scene
JSON embeds each component's scene + region/z/open/focused).
Unchanged components are not recompiled. A component that
throws, denies, or fails to compile displays a visible error
and the shell continues operating.

- **Taskbar** (`shell/taskbar.*`): app buttons (primary =
  focused, ` *` = open), system summary (hostname + cpus,
  ellipsizes), clock (`shell.time()`, 1s interval, repaint
  on minute change).
- **Launcher** (`shell/launcher.*`): search input, grid of
  apps with icons (long labels wrap), image thumb from
  `ui.config().image` when the host supplies one. Typing
  filters, Enter opens first match, no-match is visible.
- **Terminal** (`shell/terminal.*`): one long-lived
  `/bin/sh` on an operating-system PTY (`process.run {pty:true}`):
  the shell owns prompt/editing/history/job control,
  keystrokes go via `process.input` (Ctrl-C = byte 0x03),
  merged `stream:"pty"` output renders with ANSI-strip +
  CR-overwrite + scrollback (500 lines), window resize
  sends `process.resize` (cols/rows from geometry at the
  12px monospace advance; resize takes effect on release/
  maximize/snap, when shell state broadcasts). Exit shows
  `[shell exited N]` + Restart relaunches. Capability
  denial is a visible line, no fallback (same gate); if
  PTY mode itself is refused (old daemon), it visibly
  falls back to a labelled command-at-a-time mode. Output is
  not simulated.
- **Sysinfo** (`shell/sysinfo.*`): system.info fields,
  seat.info attempt (denial visible), Refresh, clock.

Generic multi-component mode also exists:
`--component name:js:tui:x:y:w:h:open` (repeatable, max 8).

## Window management

Every component except the taskbar is a window; the host owns
geometry, focus and z-order (taskbar pinned topmost, work
area = viewport above the taskbar). Chrome is host-drawn
around each component layer as composite rect/ring items:
desktop background, shadow strips, muted-turquoise
(#2EB8A8, active-secondary) focus ring, dimmed title bar
when unfocused, snap ghost preview (muted turquoise),
violet (#8F00FF) agent flash/approval-card ring. The
title bar
itself is the component's own `window` primitive. Title text
is left-aligned and controls are right-aligned in Windows
order: solid blue rocket #3366FF for minimize, Violet square
for maximize, double-ring (blue front/Violet back) for
restore, and red pixel-delete B for close (centres
x+w-60/-40/-20, y+20 in a 40px bar; activation occurs on
release over the same control). The colour identity uses the
project vibrant palette: base #23232C, raised #2E2E38,
titlebar
depth Indigo #4B0082, active Vibrant Indigo #3C40C6,
hover Violet #8F00FF, focus muted turquoise #2EB8A8,
highlight Turquoise #40E0D0; see ../SPEC.md tokens.

Pointer interface (viewport pixels, origin top-left):
`--event pointer:down:X,Y`, `pointer:move:X,Y`,
`pointer:up:X,Y`, `pointer:dblclick:X,Y`. Hit-testing is
topmost-first; minimized/closed windows are never hit.
Title drag moves (grab offset kept, pointer capture,
clamped so the title bar stays reachable and out from under
the taskbar; a pure move recompiles nothing, only composite
offsets change). Edge/corner resize (6px handles, all 8,
min 200x140 or initial size if smaller, moving edge clamped
to the work area, content re-layouts at the new size;
disabled while maximized/snapped). Drag to left/right edge
snaps to that half, top edge maximizes, with a ghost
preview; dragging a snapped/maximized title unsnaps and
restores the pre-snap size. Double-click title toggles
maximize (explicit dblclick event, or two downs within
400ms/6px from a physical seat). Minimize hides the window
(taskbar shows `Title -`, focus falls to the topmost
visible window); taskbar click toggles
open/restore/minimize/focus; close clears the indicator and
the launcher reopens at the last geometry. Body/taskbar
pointer clicks dispatch to the control id under the point
(host reads the component's last scene boxes), so production
controls operate by coordinates. Cursor shape is named in
shell state + scene JSON (`default`, `pointer`, `move`,
`ew/ns/nwse/nesw-resize`) and logged per pointer event; no
cursor sprite is painted -- the seat host owns the cursor.
Physical seat input feeds the same `rt_pointer(kind,x,y)` calls
(kind 0 down, 1 move, 2 up, 3 dblclick) plus the existing
`__rtDispatch` for click/type/key.

## Component format

A component is a `.tui` structure (initial paint, ids the
logic binds to) plus a `.js` logic file registering a render
function returning `.tui` source built from state. See
`demo/files.js`. Component render source cap is 32 KiB
(arena capacity adjacent to tok-js globals is limited;
templates should remain compact).

## Component imports (embed / reuse)

A component can embed another component file — `.tui`
structure plus optional sibling `.js` logic — by path,
instantiate it more than once, and pass props. Two spellings,
same instances:

```js
// in the parent's .js (setup time, or in the template with a key)
var apples = ui.embed("counter.tui",
                      {key: "apples", label: "Apples", start: 2});
var pears  = ui.embed("counter.tui",
                      {key: "pears",  label: "Pears",  start: 5});
ui.template(function () {
  return 'window "Fruit" { col pad=4 gap=3 {' +
         apples.render() + pears.render() + ' } }';
});
```

```js
// declarative, inside any template source string:
'window "Fruit" { col pad=4 gap=3 {' +
'  embed "counter.tui" key=apples label="Apples" start=2' +
'  embed "badge.tui" key=note text="fresh"' +
'} }'
```

Semantics:

- Path resolves against the embedding component's directory
  (`../shared/counter.tui` works; absolute paths work). The
  `.tui` and the sibling `.js` are both optional individually
  (at least one must exist): logic-free components render
  their `.tui` with `{{prop}}` substitution (escaped inside
  strings, raw scalar outside, e.g. `slider {{value}}`;
  unknown props stay visible as `{{prop}}`). With logic, the
  `.js` is evaluated separately for each instance in its own
  `(services, ui, shell)` scope — closures are the instance
  state, fully independent between instances — and its
  template renders a fragment (`panel`/`col`/`row`…, not a
  `window`). Embedded fragments splice into the parent's
  render, so the 32 KiB render cap covers the complete tree.
- Props: the object minus `key` is the child's `ui.props`
  (declarative attrs become string/number/boolean props).
  Parent-owned: re-embedding with the same key replaces
  props, `instance.setProps({...})` merges and re-renders;
  child state survives both. Function props are the
  child→parent channel (`ui.props.onSave(...)`).
- Identity: instances are cached per parent by `key` (give
  one whenever embedding inside a template; without a key
  every `ui.embed` call creates a new instance, and a keyless
  declarative embed keys by occurrence). Ids inside an
  instance are namespaced in the scene —
  `main--apples--inc`, nested `main--outer--inner--inc` —
  while child code binds raw ids (`ui.on("inc", …)`,
  `ui.action("inc", …)`); clicks (scripted, pointer, agent
  act) route to the owning instance. That prefix space is
  reserved: a manually authored top-level id starting with an
  instance prefix routes there too.
- Errors are visible, never fatal: a missing file, an import
  cycle (`parent -> cycle-a -> cycle-b -> cycle-a`, detected
  on the lexical import chain; depth cap 16 backstops
  symlink aliases), invalid child logic with no template, or a
  throwing child template renders a `component error` panel
  in place of the instance and logs to stderr; siblings and
  the parent continue operating. `instance.error` carries the
  message. Diamond imports (two branches embedding the same
  file) are permitted; only ancestor cycles are refused.
- Child `services.on` / `shell.onState` receive broadcasts
  like top-level components, and child `ui.update()` /
  `ui.setText` re-render the root.
- Focus: clicking inside an instance,
  `instance.focus()` or the child's `ui.focus()` focuses
  it (one per root; clicking the root's own UI blurs).
  Typed input / keys then route to that instance's
  `ui.onInput` / `ui.onKey` instead of the root's;
  `Tab` / `Shift+Tab` cycle focusable instances (mounted,
  listening for input/keys/focus) then the root.
  `ui.onFocus` / `ui.onBlur` / `ui.focused()` /
  `instance.focused()` / `instance.blur()` observe/drive
  it. Focus is instance-granular.
- Slots: `ui.embed(path, {key, children:
  ".tui source", slots: {header: source}})`; the child
  splices them with `ui.slot()` / `ui.slot("header",
  fallbackSource)`, or `{{slot}}` / `{{slot:header}}` /
  `{{children}}` in a static `.tui`. Slot source is
  expanded/namespaced as the parent's, so slot ids route
  to the parent, not the child. `ui.hasSlot(name)`.
- Children blocks: declarative embed may
  carry slot content inline instead of JS string props:
  `embed "card.tui" key=card { slot header { label "H"
  id=head } label "default" slot footer { button "ok"
  id=ok } }`. Top-level content is the default slot,
  top-level `slot name { ... }` blocks are named slots
  (bare `slot { ... }` feeds the default too). Same
  semantics as children/slots props: parent ids, keyed
  state survives re-renders, block wins over same-named
  props, an empty block leaves the child fallback in place, and a
  repeated slot name replaces the earlier definition. Nested
  embeds with blocks are supported; braces in strings and
  comments do not end the block. An unclosed block produces
  a visible error panel while siblings continue operating. Slot blocks are top-level only.
- Scoped slots: a child passes data back
  into the parent's slot content, per occurrence:
  `ui.slot("row", fallback, {item: name, index: i})`
  (also `ui.slot("row", scope)`, `ui.slot(scope)` for
  the default slot, `ui.slot(null, fallback, scope)`).
  The parent writes `{{item}}` / `{{index}}` /
  `{{owner.name}}` placeholders in its children/slots
  source or children block; scalars substitute like
  `{{prop}}` (escaped in strings, raw token outside,
  unknown names stay visible). Call `ui.slot` during
  the child's template render — each call is one
  occurrence with its own scope and fallback, so a
  list splices the same slot once per row. Scoped ids
  (`id=pick-{{index}}`) stay the parent's. Static
  `.tui` `{{slot:name}}` has no scope.
- Unmount: `instance.unmount()` or
  `ui.unmount(key)` (idempotent; `ui.instance(key)`
  reaches declarative embeds). `ui.onUnmount` hooks run
  children-first, timers the instance created are
  cleared, and it drops out of routing, broadcasts and
  focus; `render()` is empty and `setProps`/`ui.update`
  no-op. The parent must also stop rendering it — a
  declarative embed left in the template re-creates it
  as a new instance at the next render. Re-embedding the same key after
  unmount creates a new instance with reset state.
- File reads go through host op 2005, reachable only via
  `ui.embed`: regular `.tui`/`.js` files up to 128 KiB,
  cached after first read (no file-watch). Components are
  trusted project shell code — an embedded `.js` is
  evaluated with the parent's services scope, same trust as
  the shell directory itself; this is not a
  capability-gated `files.read`, so never embed a path an
  untrusted party controls.

Demo: `--tui demo/embed-demo.tui --js demo/embed-demo.js`
(two counters + badge); focus/slots/unmount demo:
`--tui demo/focus-demo.tui --js demo/focus-demo.js`
(two `note.tui` instances); children-block demo:
`--tui demo/children-demo.tui --js demo/children-demo.js`
(`card.tui` header/default/footer slots); scoped-slot
demo: `--tui demo/scoped-demo.tui --js
demo/scoped-demo.js` (`rows.{tui,js}` per-row scope). Tests: `tests/test_imports.py`
(test-double daemon) plus a section in `tests/run_tests.py`.

## JS API (prelude)

- `services.call(method, params)` → Promise. Resolves with
  the result; rejects `Error("<code>: <message>")`. Denial
  is a rejection, not a crash; callers should handle and
  present the error.
- `services.on(event, fn)` — daemon events (broadcast to
  every component; filter by handle), e.g. `process.output`
  `{handle, stream, data_base64}`, `process.exit`.
- `services.decodeText(b64)` / `services.encodeText(s)` —
  base64 decode/encode (no `atob`/`btoa` yet; encode is
  UTF-8, for `process.input` keystrokes).
- `ui.embed(path, {key, ...props})` → instance
  `{key, path, props, idPrefix, error, render(),
  setProps(p)}`; `ui.props` / `ui.key` / `ui.path` in the
  child (Component imports, above).
- `ui.template(fn)` / `ui.update()` / `ui.render(tui)`;
  `ui.on(id, "click", fn)`; `ui.onInput(fn)` (typed text);
  `ui.onKey(fn)` (named keys: Enter, Backspace, ArrowUp…);
  `ui.setText/ui.text`, `ui.esc(s)`, `ui.escLines(s)`,
  `ui.root()` (first granted root), `ui.roots()` (all
  roots from repeated `--root`), `ui.config()`, `ui.name`.
- `shell.open(name)` / `shell.focus(name)` /
  `shell.close(name)` / `shell.minimize(name)` /
  `shell.restore(name)` / `shell.maximize(name)`;
  `shell.state()` →
  `{open, focused, cursor, ghost, components:[{name,title,
  open,focused,z,minimized,maximized,snapped,x,y,w,h}]}`;
  `shell.onState(fn)`; `shell.time()` `"HH:MM"`,
  `shell.clock()` `"HH:MM:SS"`, `shell.now()`, `shell.name`.
- `setTimeout/setInterval/clearTimeout/clearInterval` —
  host-ticked (`__rtTick`); intervals reschedule without
  burst catch-up. A future timer does not block settle.

## Security notes

- The capability token lives only in the host process, never
  in JS/config/renders. Pass it with `--token-env VAR` or
  `--token-fd N` (preferred; `--token` argv is visible in
  `ps`; use it only during initial development).
- Component JS cannot reach `__tokHost`: captured + deleted
  before component code runs. Crossings are `services.call`
  (capability-gated by the daemon), `ui.render`, and shell
  open/focus/close of named components.
- Denial: daemon refuses, Promise rejects, component shows
  the error, shell keeps running. Verified for files-panel
  Run, terminal commands, and seat.info.
- Invalid component JS (syntax error, thrown exception,
  handler exception, or invalid template) is reported on
  stderr. The component retains its last frame or displays
  an error panel, and the host exits with status 0. An
  invalid token causes a host-fatal hello refusal and exit
  status 1.

## Rendering: in-process library (fallback: --shellout)

Frames render in-process through the tokui library:
`../tokui_lib.tok` compiled with `tokc --lib` into a
standalone object with its own globals and 64 MiB arena,
linked beside the Tok host + shim (see `../tokui.h` for
the C ABI; SPEC.md "Library" for the model). It cannot be
a plain `use "../tokui.tok"`: tok-js pools alone are
~63 MiB of the host arena. The host calls
`tokui_compile` per changed component (scene/draw list
stored in the library's 8-slot component store, caps
65,536 scene / 524,288 draw-list bytes per component;
an oversize component retains the last valid frame or error
panel),
`tokui_comp_*` to composite layers + chrome in memory,
`tokui_paint` for the PPM. Frame files
(scene/draw/tdl/PPM + per-component tui/scene/tdl) are
still written for inspection, byte-identical to the
subprocess path (parity-tested). Compile errors are
returned as values with line numbers; an invalid component
is isolated in the same manner as in shell-out mode.

Fallback: `--shellout` (or `TOKUI_SHELLOUT=1`) renders
through the `tokui` binary (`--tokui PATH`, default
`../tokui`), as in the pre-library implementation. The same
files are produced, without per-component limits. `--tokui` alone does not
force shell-out.

## Live mode (rust-shell-host protocol v1)

`--live-socket PATH` connects to the rustos shell host
instead of exiting after scripted events: framed messages
(4-byte BE header length + JSON header + `payload_len`
bytes; runtime header cap 16 KiB, payload cap 16 MiB).
Runtime → host: `hello {width,height,focused}`, `frame
{seq,width,height,cursor_name,cursor_x,cursor_y,focused,
format:"rgba8",components:[...summary],payload_len}` +
RGBA8 payload (streamed from the library framebuffer in
row chunks, `tokui_rgba_rows`), and `state` replies to
`inspect` (component geometry/open/focused + `actions`:
control ids scanned from each scene — the dispatchable
surface; the current rust-shell-host logs and ignores
non-frame messages, while an agent host can consume state). Host →
runtime: `input` pointer (`rt_pointer` shape) and
dispatch (`__rtDispatch` fields; `event:"action"` is an
alias — an AI agent drives the desktop through exactly
the pointer-input interface, subject to the same
capability gate, with no privileged
path), `tick {advance_ms}` (drives the virtual clock and
timers; wall-clock elapsed time is not double-counted), `inspect`,
`shutdown` (clean exit 0). Hover pointer moves only send
a frame when the cursor name changes (host composites
the sprite; position rides the next frame header, and
scene JSON now carries `cursor_x/cursor_y` too). Live
mode writes no per-frame files, avoiding unbounded disk use
during long sessions, and requires in-process rendering
(`--shellout` is refused). Disconnect: reconnect with
hello + fresh frame, up to `--live-reconnect N` attempts
(default 5, 500 ms apart), then visible failure exit 3.
`--live-max-frames N` bounds a session (tests/demos).
Repeated `--root PATH` passes all granted roots
(`config.roots` / `ui.roots()`; first is legacy
`ui.root()`).

## Agent interface (AGENTIC A1)

`--agent-socket PATH` (live mode only) accepts one agent
principal at a time, NDJSON, `{"v":1,"id":N,"type":...}`.
Identity is verified against rust-services: the agent token
is presented to the daemon `hello` on a dedicated connection
held host-side (never in component JS, never stored); the
reply's principal, kind, capabilities, and `expires_at`
form the identity summary. These values are generated from
the actual grant set, not supplied by the agent. Only `agent`/`task` kinds are admitted.
That services connection stays open, so `identity.revoke`
(or expiry drop) terminates the agent session visibly.

- `hello {token}` → principal, kind, capabilities, expiry,
  budget, and the confused-deputy warning (below).
- `state.snapshot {max_bytes?}` (`shell:read`) → seq-numbered
  snapshot: focused, human cursor, agent driving/paused/
  acts, windows (geometry/open/focus/z/pinned) with actions
  (`{id,label,kind,derived}`; declared via `ui.action(id,
  {label,kind})` in the prelude, `kind:"secret"` marks a
  value that is never published — A1 publishes no values at
  all), tasks placeholder `[]`, principals (self only).
  Receipt: `{bytes, approx_tokens, truncated, resync}`;
  over `max_bytes` actions are dropped with
  `truncated:true`, never silently.
- `state.subscribe {since_seq}` (`shell:read`) → snapshot
  reply (resync flagged when `since_seq` is behind), then
  coalesced `state.diff` events (changed component names,
  seq, focused, agent driving/paused). Seq gap = re-snapshot.
- `act {component,action_id,event,payload}` /
  `act {event:"pointer",kind,x,y}` (`shell:act[:<comp>]`) —
  the same `__rtDispatch`/`rt_pointer` interface used by
  pointer input,
  attributed: per-agent cursor ring + control flash +
  badge overlay in the frame, receipt
  `{changed,acts_used,budget_left}`.
- `window {component,action,x,y,w,h}` (`shell:window`, or
  `shell:act:<comp>`) — open/focus/close/minimize/maximize/
  move/resize through the host WM.
- `audit.list {limit}` (`audit:read` own entries,
  `audit:read:all` all principals) — local shell audit.
- `ping`. Malformed/unknown → structured `invalid`, the
  connection remains open; an invalid, expired, or revoked hello → the
  daemon's code, connection closes, overlay shows it.

Visible by default: whenever an agent is connected the
frame carries a host-drawn overlay (top-right, above every
component; no component or agent can hide/move/dispatch to
it) — `AGENT <name>` badge, driving/paused state, plain-words
grant summary, denial/preemption/stop banner, and a red
**STOP** button. Human pointer-down on STOP terminates the agent session
immediately (stopped event, disconnect, and audit entry).
Any other human pointer-down preempts: agent dispatch
pauses (`--agent-preempt-ms`, default 5000), the agent gets
a `preempted` event, acts during the pause are denied
`preempted`. Rate (`--agent-rate`, default 20 acts/s) and
budget (`--agent-max-acts`, default 500) return
`rate_limited` / `budget_exceeded`, never silent drops.
Expiry is checked per act (`expired`, connection stays for
the re-request path). `shell.driver()` in components reads
which principal is driving (display only; policy is not
implemented in components).

Audit: rust-services has no `audit.append` yet, so shell
acts append to a local NDJSON audit (`--agent-audit PATH`)
in the AGENTIC §10 shape — seq, ts (Unix seconds; the
daemon provides an ISO timestamp), principal, act, component,
id, result, code, hash-chained (FNV-1a here; the daemon's
SHA-256 chain covers services calls including this hello).
Denials are first-class entries. In-memory ring: last 32.

**Confused-deputy limitation:** until A3 component manifests
are implemented, `shell:act:terminal` is approximately
equivalent to `process:run`. The terminal holds the session
grant, so an agent able to enter text in it can run commands.
The hello reply and overlay both disclose this limitation.
Treat this grant as equivalent to `process:run`.

Demo agent: `AGENT_TOKEN=... python3 agent/agent_demo.py
--socket PATH` (snapshot → subscribe → open Terminal →
PTY echo → deliberate out-of-scope denial → audit receipts).

Known limitations: one agent is supported at a time (multiple
agents are planned for A6). The agent interface is hosted in
the runtime until rust-shell-host provides its own
implementation; the specification assigns the socket to the
host, and the protocol remains the same. The overlay uses
library store slot 7 and therefore requires fewer than eight
components. Input values are not published in A1, and tasks
remain a placeholder in state until A4.

## Approvals and Settings (AGENTIC A2)

An agent that lacks a scope may request authorisation rather
than failing permanently: `request_scope {grants:[...], reason, ttl_secs?}`
(alias `grant.request`; `ttl_secs:"once"` for single-use,
seconds, or absent/null for session) is forwarded on the
agent's held rust-services connection as `grant.request`.
The daemon pushes `grant.requested` to `agent:approve`
holders; the runtime's approver connection
(`--human-token-env VAR` / `--human-token-fd N`, preferred
over `--human-token`; hello must hold `agent:approve`)
receives it and renders a host-drawn approval card above
every component. The card identifies the principal, lists the
exact grants with plain-language summaries generated by
tok-ui (`shell:act:terminal` is summarised as "drive Terminal
= RUN COMMANDS"; high-risk grants are flagged), and presents
the agent's reason labelled as agent-provided text, duration
choices Once / 15 min / 1 hour / Session (default 15 min;
a once request preselects Once), and Deny / Never /
Approve. The agent cannot dismiss the card, simulate
approval, or activate its controls (agent pointer input
within the card rectangle is denied; agent
dispatch to Settings `revoke*` actions is human-only even
with `shell:act:settings`). Human click sends
`grant.decide` on the approver connection; the server
enforces subset/narrowing, refuses self-approval, and
pushes `grant.decided` to the requester, which the
runtime applies live (badge rebuilds with expiry
countdown / `once`, approved store enforced in the same
gate as config grants, once consumed after the first
successful matching act). Deny, Never (standing denial:
identical re-request auto-denied in the `grant.request`
reply, no card), and timeout (card
`--agent-approval-timeout-ms`, default 300000 = daemon
pending default; timeout sends deny) are structured
`grant.decided` events and audit entries and are reported
explicitly. Re-request after a denial without a standing
restriction is rate-limited (daemon limit 60s;
`--agent-rerequest-ms` local mirror, default 60000). Expiry
processing removes the grant, emits `grant.expired`,
displays a "re-request" banner, and leaves the connection
open for the re-request path. `grant.list` on the agent interface returns
`{principal, grants:[{grant,source,expires_at,uses_left}]}`
(config + approved, server shape); snapshot/shell state
carry `pending_approval` (object or null), approved
grants, rate/budget. If the daemon has no grant flow
(unknown-method), shell grants fall back to a local card
labelled as such; server grants still need the daemon.
Tokens stay host-side only (agent + approver), never in
component JS; `token_sha256` daemon configs work
unchanged (the runtime only presents tokens).

Settings → Agents (`shell/settings.{tui,js}`, taskbar
"Agents", launcher "Settings - Agents") lists principals
(`identity.list`), live grants per principal
(`grant.list`, source/expiry/uses), pending approvals
(`grant.pending`), and the latest audit (`audit.list`),
with direct human-initiated revoke actions
(`identity.revoke`,
`grant.revoke` for approved grants) and budget/rate/badge
from shell state. Every panel shows its denial visibly
when the session principal lacks `agent:approve`.
Known limitation: components share session scope until A3
manifests are implemented, so Settings authority is determined
by the session token's grants. The shell session should be run
as the human principal.

Demo: `AGENT_TOKEN=... python3 agent/agent_demo.py
--socket PATH --request-terminal` requests
`shell:act:terminal` when denied and waits for the card
decision. Frames: `approval-card.png`,
`settings-agents.png`.

## Running it

```sh
bash build.sh # needs ../../tok-lang and ../../tok-js;
              # builds host + tokui library object + shim
# daemon (from a rustos checkout):
cargo run --manifest-path <rustos-checkout>/rust-services/Cargo.toml -- \
  --socket /tmp/svc.sock --config config.toml
# one component:
./runtime --socket /tmp/svc.sock --token-env TOK --root /granted/root \
  --tui demo/files.tui --js demo/files.js --out /tmp/frame \
  --tokui ../tokui --click run-btn
# the shell, scripted session:
./runtime --socket /tmp/svc.sock --token-env TOK --root /granted/root \
  --shell $PWD/shell --out /tmp/shell --tokui ../tokui \
  --clock 21:59:00 \
  --event type:launcher:term --event key:launcher:Enter \
  --event "type:terminal:echo hello-shell" \
  --event key:terminal:Enter \
  --event click:taskbar:app-files --event advance:61000
# or the packaged demo (builds everything, writes shell-demo.png):
python3 shell/run_demo.py
```

Live example (host first, then runtime connects):
```sh
# rust-shell-host serve (test-double scanout) with runtime_socket
# /tmp/host-runtime.sock + input_socket for seat NDJSON, then:
./runtime --socket /tmp/svc.sock --token-env TOK \
  --root /granted/root --root /tmp --shell $PWD/shell \
  --prelude $PWD/prelude.js --live-socket /tmp/host-runtime.sock
```

Events: `--event click:COMP:ID`, `type:COMP:TEXT`,
`key:COMP:KEY`, `advance:MS` (deterministic timer/clock
interface; `--clock HH:MM:SS` sets the base),
`pointer:down|move|up|dblclick:X,Y` (window management,
above). `--click ID` is the
legacy single-component form. This dispatch
(`__rtDispatch(comp,id,event,payload)`) is where physical seat
input is delivered; the rustos host invokes the same calls.

Measurements were obtained in a test environment under
variable load and should be treated as relative values. Before
the library implementation, median shell event-to-repaint time
was approximately 59-63 ms and pointer-move time was
approximately 61-62 ms with a tokui subprocess for each changed
component. In a back-to-back parity run using the same events,
the in-process median was 80 ms versus 153 ms for shell-out
under a load average of approximately 3-5 on 1.5 CPUs. The
subprocess creation and file I/O costs are eliminated; the
remaining cost comprises JS settling (25 ms poll granularity),
compilation and layout, compositing, and painting. Absolute
values should be re-measured on an unloaded reference system.

### riscv64-linux (rustos guest)

`build-riscv.sh` builds the same runtime as a static musl
riscv64-linux binary (tokc `--target riscv64-linux`,
512 MiB arena; tok-js interpreter-only — `host_shim.c`
`rt_jit_supported()` is 0 off x86-64 and `runtime.tok`
disables the JIT before `jsInit`, printing
`runtime: tok-js interpreter only (JIT off)`;
`TOK_UI_NO_JIT=1` forces off, `TOK_UI_JIT=1` forces on and
must not be enabled off x86-64). On the reference system:

```sh
cd /path/to/tok-ui/runtime
./build-riscv.sh
# uses /opt/riscv64-linux-musl-cross/bin/riscv64-linux-musl-gcc
# -march=rv64imfd -mabi=lp64d -O2 -static ... -lm
# -> ./tok-ui-runtime (static, no PT_INTERP)
```

Sibling checkouts `../../tok-lang` + `../../tok-js` are
needed (override `TOK_LANG`/`TOK_JS`); `RISCV_CC` overrides
the compiler, `RISCV_SYSROOT` switches to clang+ld.lld
against a musl sysroot when the gcc driver cannot run in the
test environment. Validation completed in the test
environment to date: the static binary builds, starts, and
serves under the bundled RV64 Linux emulator in tok-lang
(`tests/rv64_linux_emu.py`, not QEMU). Pending validation:
build on the reference system, install as
`/bin/tok-ui-runtime` in
the rustos initramfs, QEMU guest boot into the desktop
with rust-shell-host spawning it.

## Known limitations and exclusions

- This repository does not implement physical input devices:
  seat translation (evdev to host NDJSON) and scanout are
  rustos host responsibilities. Live mode has been validated
  against the production rust-shell-host with a test-double
  scanout in the test environment; physical-hardware
  validation is pending. A Pluto host integration has not yet
  been implemented.
- Per-component limits apply in-process (scene 65,536 / draw list
  524,288 bytes in the library store); --shellout has no
  such cap. One current draw list in the library,
  single-threaded.
- Component imports support slots and children, per-instance
  focus, unmount, declarative children blocks, and scoped
  slots (above). Per-field focus state is not yet included in
  the scene, and file-watch events are not implemented
  (imported files are cached at first read). Terminal rendering
  is line-based (ANSI sequences are stripped and CR overwrite
  is supported; alternate-screen and cursor addressing are not
  supported, so full-screen TUIs will not render correctly).
  Window management is host-side only: no cursor sprite is
  rendered, drag-from-maximized animation is not implemented,
  resize handles are non-visual 6px zones, and a long scripted
  session can exhaust the tok-js arena (timers operate at
  250ms intervals and static buffers are reduced to extend
  session capacity).
- Agent-interface limitations are listed at the end of its
  section above: one agent at a time, a runtime-hosted socket,
  a local FNV audit chain, and no published values or tasks
  yet. One approval card is displayed at a time, and the card
  requires fewer than seven components for slot 6.
- Scripted mode is settle-driven; live mode loops
  continuously on host input/ticks + services events.
  Runtime live header cap is 16 KiB (host allows 64 KiB;
  host headers are small. This interface inconsistency should
  be resolved if headers grow.) Host arena capacity is
  constrained by the tok-js pools: static buffers are reduced
  (scripted event list 16 KiB, roots 1 KiB) to accommodate
  live mode.
