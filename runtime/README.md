# tok-ui component runtime v1

Stage 3 slice of the rustos web-component shell: one real
component — tok-ui structure + tok-js logic — talking to the
rust-services hardware layer, reacting to events, rendering
through the tok-ui draw list.

```
  component .js (tok-js)          component .tui (structure)
        |  services.call / ui.*          |
        +---------- prelude.js ----------+
                       |
              runtime.tok (Tok host)
              holds the token, frames NDJSON,
              routes replies + events, renders
                 |                    |
        Unix socket            tokui compiler
                 |              scene + draw + PPM
        rust-services daemon
        capability gate -> files/processes/system/seat
```

## Pieces

- `runtime.tok` — the host program, in Tok, embedding tok-js
  (`use "../../tok-js/js.tok"`). Owns the socket, the capability
  token, the settle loop, scripted-event dispatch, and rendering.
- `host_shim.c` — thin C shim. tok-js reaches its host only
  through externs (JIT trampoline, console, `pluto_host_call`),
  and a Tok host cannot define those itself (duplicate function),
  so the shim provides them and queues JS→host requests
  (ops 2000 = services.call, 2001 = ui.render) for the Tok host
  to drain. It owns no policy.
- `prelude.js` — eval'd before the component. Captures the
  `__tokHost` bridge in a closure and deletes the global, so
  component code sees only `services` and `ui`.
- `demo/files.tui` + `demo/files.js` — the demo component:
  system.info header, files.list of the granted root, a Run
  button that process.runs `/bin/echo` and streams the output
  into the panel. Its final frame renders to PPM/PNG when run
  (binaries are not in the repo; they regenerate).
- `tests/run_tests.py` — end-to-end: builds runtime + tokui +
  daemon, full-token and limited-token runs, denial path,
  bad-JS survival, bench. 28 checks.

## Component format

A component is a `.tui` structure (initial paint, ids the logic
binds to) plus a `.js` logic file. The logic registers a render
function returning `.tui` source built from state:

```js
var state = { files: [], status: "loading" };
ui.template(function () {
  return 'window "Files" { col pad=4 { label "' +
         ui.esc(state.status) + '" id=status } }';
});
services.call("files.list", { path: ui.root() }).then(function (r) {
  state.files = r.entries;
  state.status = r.entries.length + " entries";
  ui.update();               // state change -> re-render
});
ui.on("run-btn", "click", function () { /* ... */ });
```

## JS API (prelude)

- `services.call(method, params)` → Promise. Resolves with the
  result object; rejects with `Error("<code>: <message>")`.
  A capability denial is a rejection (`denied: ...`), never a
  crash — catch it and show it, like the demo does.
- `services.on(event, fn)` — daemon events, e.g.
  `process.output` `{handle, stream, data_base64}`,
  `process.exit` `{handle, code}`.
- `services.decodeText(b64)` — base64 decode (tok-js has no
  `atob` yet); process output and file reads arrive base64.
- `ui.template(fn)` — register render fn, render now.
  `ui.update()` re-renders after state changes.
  `ui.render(tui)` renders a source string directly.
- `ui.on(id, "click", fn)` — event handler by component id.
- `ui.setText(id, text)` / `ui.text(id, fallback)` — text
  overrides read back inside the template; setText re-renders.
- `ui.esc(s)` — escape a string for a `.tui "..."` literal.
- `ui.root()` / `ui.config()` — host-supplied config (the
  granted files root). Never the token.

## Security notes

- The capability token lives only in the host process. It is
  never eval'd into JS, never in config, never in a render.
  (It does arrive via `--token` argv, visible in `ps` — fine
  for bring-up, not for shipping; env/fd passing is later work.)
- Component JS cannot reach `__tokHost`: the prelude captures
  it and deletes the global before component code runs. The
  only crossings are `services.call` (capability-gated by the
  daemon) and `ui.render`.
- Denial behaviour: the daemon refuses, the Promise rejects,
  the component shows the error and keeps running. Verified
  end-to-end with a token lacking `process:run`.
- Bad component JS (syntax, throw, handler throw) is reported
  on stderr with the tok-js error kind; the host keeps serving
  and exits 0. A bad token is a host-fatal hello refusal, exit 1.

## Running it

```sh
bash build.sh # needs ../../tok-lang and ../../tok-js
              # (bash, in case the exec bit is missing)
# daemon (in the rustos clone):
cargo run --manifest-path ../../infektedpc/rustos/rust-services/Cargo.toml -- \
  --socket /tmp/svc.sock --config config.toml
./runtime --socket /tmp/svc.sock --token <token> \
  --root /granted/root --tui demo/files.tui --js demo/files.js \
  --out /tmp/frame --tokui ../tokui --click run-btn
```

Each render writes `PREFIX.frameN.tui/.scene.json/.draw.json/.ppm`
and prints a `frame N ...` line. `--click ID` (repeatable)
injects scripted clicks after the initial settle — the test
seam now, the real input seam later. Bench lines print
click→repaint ms (dispatch to frame written).

Measured in the sandbox: click→repaint median ~37 ms for the
demo (includes tokui subprocess compile + paint + the echo
process). Initial settle ~290 ms, dominated by the 250 ms
quiet window that lets trailing process events land.

## What is NOT here (yet)

- No real input devices: clicks are scripted (`--click`). The
  dispatch seam (`__rtDispatch(id, "click")`) is where seat
  input lands.
- No Pluto/compositor host: frames are PPM files, not scanout.
  The draw list is the same one a compositor host would paint.
- Rendering shells out to the `tokui` binary per frame. In-
  process rendering waits for tokui to become a library
  (its `main` and globals currently collide with an embedder).
- Single component, no component reuse/imports, no shell
  (launcher/taskbar/terminal are shell v1).
- No timers in JS yet (no setTimeout in the prelude); the host
  loop is settle-driven, not a frame clock.
- Token via argv (see security notes).
