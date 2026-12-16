# tok-ui component runtime + shell v1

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
        Unix socket            tokui compiler
                 |              per component, then
        rust-services daemon   --composite (offset+clip)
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
  composite draw-list checks, bench. 56 checks.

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
  `shell.close(name)`; `shell.state()` →
  `{open, focused, components:[{name,title,open,focused,z}]}`;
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

## Running it

```sh
bash build.sh # needs ../../tok-lang and ../../tok-js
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
seam; `--clock HH:MM:SS` sets the base). `--click ID` is the
legacy single-component form. This dispatch
(`__rtDispatch(comp,id,event,payload)`) is where real seat
input lands — the rustos host feeds the same calls.

Measured in the sandbox: single-component click→repaint
median ~34 ms; shell event→repaint median ~59 ms (changed
component compile + composite paint of 960×640; includes
the 25 ms settle poll granularity). Initial shell settle
~340 ms, dominated by the quiet window.

## What is NOT here (yet)

- No real input devices: events are scripted. No
  Pluto/compositor/scanout host: frames are PPM + draw
  lists, the same lists a compositor host would paint.
  Wiring seat input + scanout is the rustos side's job.
- Rendering shells out to `tokui` per changed component per
  frame. In-process rendering waits for tokui to become a
  library (its `main`/globals collide with an embedder).
- No component imports/reuse beyond files-as-app; no window
  dragging/resizing (host regions are fixed layout); no
  PTY/stdin for the terminal; no file-watch events.
- The host loop is settle-driven, not a frame clock: timers
  tick while settling and on scripted advance. A real host
  would tick continuously.
