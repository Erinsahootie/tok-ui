# tok-ui component runtime + shell v1 + window management + in-process library rendering

Stage 3+4 slice of the rustos web-component shell: real
components — tok-ui structure + tok-js logic — talking to the
rust-services hardware layer, reacting to events, rendering
through the tok-ui draw list. One component, or a whole shell
of them: taskbar, launcher, terminal, files, sysinfo.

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
- `demo/files.tui` + `demo/files.js` — the original demo
  component: system.info header, files.list, Run button
  streaming `/bin/echo` output. Also the shell's Files app.
- `shell/` — shell v1 components (below) + `run_demo.py`.
- `tests/run_tests.py` — end-to-end: builds runtime + tokui +
  daemon; single-component full/limited token, denial, bad-JS
  survival; full shell session, limited-token shell denial,
  multi-component isolation + timers, token via env/fd,
  composite draw-list checks, pointer window management
  (drag/resize/minimize/maximize/snap/close), bench,
  in-process vs --shellout byte parity, purple focus ring.

## Shell v1

`--shell DIR` runs five components at 960×640 (layout scales
with `--w/--h`): launcher left (260 wide), files right,
terminal/sysinfo overlapping windows (closed at boot),
taskbar bottom (56 tall, pinned topmost). The host owns
open/focus/z-order; clicking a taskbar app opens or focuses
it, focus raises it. Each visible component compiles to its
own draw list at its region size; `tokui --composite` merges
them in z-order with offset + per-region clip into one frame
(`PREFIX.frameN.{tdl,draw.json,scene.json,ppm}`; the scene
JSON embeds each component's scene + region/z/open/focused).
Unchanged components are not recompiled. A component that
throws, denies, or fails to compile shows a visible error
and the shell keeps serving.

- **Taskbar** (`shell/taskbar.*`): app buttons (primary =
  focused, ` *` = open), system summary (hostname + cpus,
  ellipsizes), clock (`shell.time()`, 1s interval, repaint
  on minute change).
- **Launcher** (`shell/launcher.*`): search input, grid of
  apps with icons (long labels wrap), image thumb from
  `ui.config().image` when the host supplies one. Typing
  filters, Enter opens first match, no-match is visible.
- **Terminal** (`shell/terminal.*`): scrollback (last 14 of
  200 lines, wrap), prompt line, Run/Clear/Hist buttons,
  history with draft preservation, streamed output +
  `[exit N]`, denial as a visible line. Command-at-a-time:
  rust-services has no PTY/stdin yet, argv split is plain
  whitespace (no quoting). Never fakes output.
- **Sysinfo** (`shell/sysinfo.*`): system.info fields,
  seat.info attempt (denial visible), Refresh, clock.

Generic multi-component mode also exists:
`--component name:js:tui:x:y:w:h:open` (repeatable, max 8).

## Window management

Every component except the taskbar is a window; the host owns
geometry, focus and z-order (taskbar pinned topmost, work
area = viewport above the taskbar). Chrome is host-drawn
around each component layer as composite rect/ring items:
desktop background, shadow strips, RustyIDE-purple
(#CF7DFF) focus ring, dimmed title bar when unfocused,
snap ghost preview (Pluto blue #3E88FF). The title bar
itself is the component's own `window` primitive; title
text left, controls RIGHT in Windows order — green
horizontal line = minimize, yellow square outline =
maximize/unmaximize, red circle with X = close (centres
x+w-60/-40/-20, y+20 in a 40px bar; press acts on release
over the same control). House palette: Pluto base
#2E2E2E, hover #434343, divider/on-colour #C0C0C0, white
#FFFFFF, accent #3E88FF, secondary #A1C0EB, plus RustyIDE
purple #CF7DFF; no Ubuntu colours.

Pointer seam (viewport pixels, origin top-left):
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
400ms/6px from a real seat). Minimize hides the window
(taskbar shows `Title -`, focus falls to the topmost
visible window); taskbar click toggles
open/restore/minimize/focus; close clears the indicator and
the launcher reopens at the last geometry. Body/taskbar
pointer clicks dispatch to the control id under the point
(host reads the component's last scene boxes), so real
buttons work by coordinates. Cursor shape is named in
shell state + scene JSON (`default`, `pointer`, `move`,
`ew/ns/nwse/nesw-resize`) and logged per pointer event; no
cursor sprite is painted -- the seat host owns the cursor.
Real seat input feeds the same `rt_pointer(kind,x,y)` calls
(kind 0 down, 1 move, 2 up, 3 dblclick) plus the existing
`__rtDispatch` for click/type/key.

## Component format

A component is a `.tui` structure (initial paint, ids the
logic binds to) plus a `.js` logic file registering a render
function returning `.tui` source built from state. See
`demo/files.js`. Component render source cap is 32 KiB
(arena next to tok-js globals is tight; templates are small).

## JS API (prelude)

- `services.call(method, params)` → Promise. Resolves with
  the result; rejects `Error("<code>: <message>")`. Denial
  is a rejection, never a crash — catch it and show it.
- `services.on(event, fn)` — daemon events (broadcast to
  every component; filter by handle), e.g. `process.output`
  `{handle, stream, data_base64}`, `process.exit`.
- `services.decodeText(b64)` — base64 decode (no `atob` yet).
- `ui.template(fn)` / `ui.update()` / `ui.render(tui)`;
  `ui.on(id, "click", fn)`; `ui.onInput(fn)` (typed text);
  `ui.onKey(fn)` (named keys: Enter, Backspace, ArrowUp…);
  `ui.setText/ui.text`, `ui.esc(s)`, `ui.escLines(s)`,
  `ui.root()`, `ui.config()`, `ui.name`.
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
  `ps`, bring-up only).
- Component JS cannot reach `__tokHost`: captured + deleted
  before component code runs. Crossings are `services.call`
  (capability-gated by the daemon), `ui.render`, and shell
  open/focus/close of named components.
- Denial: daemon refuses, Promise rejects, component shows
  the error, shell keeps running. Verified for files-panel
  Run, terminal commands, and seat.info.
- Bad component JS (syntax, throw, handler throw, bad
  template) is reported on stderr; that component keeps its
  last frame or shows an error panel; host exits 0. A bad
  token is a host-fatal hello refusal, exit 1.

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
oversize keeps the last good frame or error panel),
`tokui_comp_*` to composite layers + chrome in memory,
`tokui_paint` for the PPM. Frame files
(scene/draw/tdl/PPM + per-component tui/scene/tdl) are
still written for inspection, byte-identical to the
subprocess path (parity-tested). Compile errors are
values with line numbers; a bad component is isolated
exactly as before.

Fallback: `--shellout` (or `TOKUI_SHELLOUT=1`) renders
through the `tokui` binary (`--tokui PATH`, default
`../tokui`) exactly as before the library stage — same
files, no per-component caps. `--tokui` alone does not
force shell-out.

## Running it

```sh
bash build.sh # needs ../../tok-lang and ../../tok-js;
              # builds host + tokui library object + shim
# daemon (in the rustos clone):
cargo run --manifest-path ../../infektedpc/rustos/rust-services/Cargo.toml -- \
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

Events: `--event click:COMP:ID`, `type:COMP:TEXT`,
`key:COMP:KEY`, `advance:MS` (deterministic timer/clock
seam; `--clock HH:MM:SS` sets the base),
`pointer:down|move|up|dblclick:X,Y` (window management,
above). `--click ID` is the
legacy single-component form. This dispatch
(`__rtDispatch(comp,id,event,payload)`) is where real seat
input lands — the rustos host feeds the same calls.

Measured in the sandbox (load varies a lot; treat as
relative): before the library stage, shell event→repaint
median was ~59-63 ms and pointer-move ~61-62 ms with a
tokui subprocess per changed component. In-process parity
run (same events both ways, back to back): in-process
median 80 ms vs shell-out 153 ms under load average ~3-5
on 1.5 CPUs — the subprocess spawn + file IO is gone, the
remaining cost is JS settle (25 ms poll granularity),
compile/layout, composite and paint. Re-measure on a
quiet box / Joel's box for absolute numbers.

## What is NOT here (yet)

- No real input devices: events are scripted. No
  Pluto/compositor/scanout host: frames are PPM + draw
  lists, the same lists a compositor host would paint.
  Wiring seat input + scanout is the rustos side's job.
- Per-component caps in-process (scene 65,536 / draw list
  524,288 bytes in the library store); --shellout has no
  such cap. One current draw list in the library,
  single-threaded.
- No component imports/reuse beyond files-as-app; no
  PTY/stdin for the terminal; no file-watch events. Window
  management is host-side only: no cursor sprite, no
  drag-from-maximized animation, resize handles are
  invisible 6px zones, and a long scripted session can
  still exhaust the tok-js arena (timers tick at 250ms and
  static buffers are sized down to stretch it).
- The host loop is settle-driven, not a frame clock: timers
  tick while settling and on scripted advance. A real host
  would tick continuously.
