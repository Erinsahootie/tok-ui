# rustos browser interface v1 (web-component shell, stage 4 client)

This package provides the same desktop interface as the
hardware shell in a browser tab: a left vertical OS dock that
changes according to the focused application (R1), window
manager windows with drag, eight-edge resize, snap ghost, and
minimize/maximize/restore/close controls using the specified
glyphs (R2), and launcher, terminal, files, settings, and
system panels (R3). State is maintained in the existing
pure-JS models in `../shell/`; this folder adds only the
browser host and services interface, without duplicating the
models.

## Access

No build step or server is required for the prototype desktop:

```sh
# From the tok-ui checkout, open the file directly:
xdg-open runtime/web/index.html
# Alternatively, serve the repository root with any static
# server and visit:
#   /runtime/web/index.html
python3 -m http.server 8000
```

`index.html` loads `../shell/dock-model.js`, `wm-model.js`,
`apps-model.js` and `./web-shell.js` by relative path, which
is why it is located in `runtime/web/` rather than
`examples/`: the models remain single-sourced and the page
works from
`file://` or any static host that serves the checkout.

## Implementation status

- **Implemented:** all desktop behaviour — dock publish/swap, WM
  geometry/focus/snap, launcher ranking, terminal scrollback/
  history, files navigation clamping, settings validation.
  These are the same models mirrored by the hardware shell.
- **Test double (labelled MOCK in the page, at the top right,
  and in every result):** the default services adapter.
  `system.info`, `seat.info`, `files.list` (using a sample
  `/mock-home` tree), and `process.run` (`echo`, `help`,
  `uname`, `whoami`, and `pwd` only) are answered in-page. No
  host system is attached; the page does not access a local
  filesystem or execute operating-system commands. Settings
  "Save" is retained only within the page and is labelled
  accordingly.
- **Protocol-compatible stub:** the WebSocket transport in
  `web-shell.js` (`createWebSocketServices`). It uses the
  rust-services NDJSON message formats `runtime.tok`/`prelude.js`
  already use — `hello` with the user-entered capability
  token first, then `{v:1,id,type:"request",method,params}`,
  `{id,ok,result|error{code,message}}` replies,
  `{type:"event",event,data}` pushes (`process.output`
  carries `data_base64`). The token is typed into a password
  field, cleared from the DOM on Connect, held only in a
  closure until hello is framed, then discarded. It is not
  embedded in the page and is not written to web storage. There is **no
  rust-services WebSocket interface yet**, so Connect fails
  visibly (status line in the panel) and the desktop remains
  on the labelled MOCK adapter. This is an expected current
  limitation, not a defect in the page.

## Services interface

Both transports implement a common adapter interface (see the
`web-shell.js` header): `system.info()`, `files.list(path)`,
`process.run(argv, opts)` / `input(handle, text)` /
`resize(handle, cols, rows)`, `seat.info()`, `on(event, fn)`,
`call(method, params)`, `status()`, `close()`. Promises
reject as `Error("<code>: <message>")`, matching
`prelude.js` `services.call`, so denials are presented rather
than causing a failure. Transition from the test double to a
live service uses `shell.setServices(ws)` after a successful
hello; if the hello reply carries
`roots`, the first becomes the Files root.

## Planned integration (rustos services)

A WebSocket interface in front of rust-services should accept
a socket, read one NDJSON `hello` line, verify the token with
the same capability gate as the Unix socket (remote scope
should be narrower, with stage 4 login and reduced grants),
then relay
request, reply, and event lines unchanged. The client above
requires no protocol change when that integration is
implemented; only the URL entered by the user changes.
Decisions pending maintainer approval include TLS and
authentication beyond the token, origin policy, whether
`process.run {pty:true}` may be granted remotely (the terminal
remains command-at-a-time until that decision is implemented),
and the granted root or roots returned in the hello reply.

## Tests

```sh
node runtime/web/web-shell.test.mjs   # 90 checks, no dependencies
```

Exercises every control through the wiring (dock swap/actions,
drag/resize/min/max/restore/close/snap/dblclick, launcher,
terminal, files, settings, sysinfo), the test-double
contract, and the WebSocket stub against a test-double socket
(hello-first,
batched NDJSON, denial, refusal, no-server failure), plus
page-contract checks (models loaded, no web-storage use, and
inline script parsing). Screenshot validation is not available
in the test environment because browser tooling is unavailable;
visual validation on a physical device remains pending.
